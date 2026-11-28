/* Grove core: the research API, layers 1 to 3, over an in-memory lab.
   Layer 1: questions, append-only records, links with reasons, directions, adoption, views, check.
   Layer 2: harnesses, briefs, runs (simulated in this page), collect, resume.
   Layer 3: matrices of runs on one question, a hidden evaluator, ranking, merge, scores.
   No DOM. The workbench (app.js) and the agent (agent.js) both call this. */
(function (global) {
'use strict';

// ------------------------------------------------------------------ errors
class GroveError extends Error {
  constructor(message, fix, name) { super(message); this.name = name || 'GroveError'; if (fix) this.fix = fix; }
  toString() { return `${this.name}: ${this.message}${this.fix ? `\n  fix: ${this.fix}` : ''}`; }
}
const lev = (a, b) => {
  a = String(a).toLowerCase(); b = String(b).toLowerCase();
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; }
  }
  return d[b.length];
};
const near = (k, list) => {
  const best = list.map(x => [lev(k, x), x]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.max(2, Math.floor(String(k).length / 3)) ? best[1] : null;
};
const unknown = (what, k, list, fix) => {
  const n = near(k, list);
  return new GroveError(`no ${what} '${k}'${n ? `; did you mean '${n}'?` : ''}`, fix || (list.length <= 14 ? `${what}s: ${list.join(', ')}` : undefined), 'LookupError');
};

// ------------------------------------------------------------------ helpers
const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = seed => { let a = hash(seed); return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const minutes = v => {
  if (typeof v === 'number') return v;
  const m = String(v || '').match(/^(\d+(?:\.\d+)?)\s*(m|min|h|d)?$/);
  if (!m) throw new GroveError(`cannot read a duration from '${v}'`, "use minutes (90) or '90m', '4h', '2d'");
  return +m[1] * ({ h: 60, d: 1440 }[m[2]] || 1);
};
const pad = (n, w = 2) => String(n).padStart(w, '0');

const DEFAULT_CONFIG = {
  name: 'lab',
  states: { open: 'no result yet', partial: 'some results, more to do', settled: 'settled by an adopted decision', background: 'context only' },
  initial: 'open', settled: 'settled', reopened: 'open', settleBy: 'decision',
  outcomes: ['proof', 'counterexample', 'computation', 'implementation', 'design', 'partial', 'dead_end'],
  verdicts: ['supports', 'reproduced', 'challenged'],
  fields: [],
  people: ['you'],
  agents: {
    agent: { provider: 'Anthropic', name: 'Claude', client: 'Grove workbench agent' },
    coordinator: { provider: 'Anthropic', name: 'Claude Opus 5.5', client: 'Claude Code (coordinator)' },
  },
  t0: '2026-11-27T08:00:00Z',
};
const KINDS = ['question', 'attempt', 'result', 'review', 'decision'];
const QFIELDS = ['parent', 'title', 'state', 'summary', 'next', 'source', 'issue'];

// harness catalogue: who runs it, and how long a session usually takes (minutes) in this simulation
const HARNESS = {
  codex: { client: 'Codex CLI', provider: 'OpenAI', time: { low: [4, 7], medium: [10, 16], high: [12, 25], xhigh: [18, 40], default: [10, 16] } },
  claude: { client: 'Claude Code subagent', provider: 'Anthropic', time: { default: [80, 100], low: [40, 60], medium: [60, 90], high: [80, 110], xhigh: [90, 120] } },
  pi: { client: 'Pi + LunaRoute', provider: 'via LunaRoute', time: { default: [70, 118], high: [85, 118], xhigh: [70, 110], max: [90, 118] } },
  sim: { client: 'simulated agent', provider: 'none', time: { default: [5, 20] } },
};
const harness = {};
for (const k of Object.keys(HARNESS)) harness[k] = (model, effort, opts) => Object.assign({ kind: k, model: model || k, effort: effort || 'default' }, opts || {});
harness.list = () => Object.keys(HARNESS).map(k => ({ kind: k, client: HARNESS[k].client, provider: HARNESS[k].provider, minutes: HARNESS[k].time.default.join('–') }));

// ------------------------------------------------------------------ the lab
function createLab(config) {
  const S = {
    config: Object.assign(clone(DEFAULT_CONFIG), clone(config || {})),
    questions: {}, order: [], links: [], directions: {}, records: [], withdrawn: {}, adopted: {},
    runs: [], matrices: [], events: [], widgets: [], notes: '', clock: 0, seq: 0, rseq: 0, version: 0,
  };
  const listeners = new Set();
  let queued = false;
  const bump = () => { S.version++; if (!queued) { queued = true; Promise.resolve().then(() => { queued = false; listeners.forEach(f => { try { f(S.version); } catch (e) { console.error(e); } }); }); } };
  const isPerson = a => S.config.people.includes(a);
  const ev = (actor, type, text, ref) => { S.events.push({ t: S.clock, actor, type, text, ref }); bump(); };
  const qOr = (id, what = 'question') => { const q = S.questions[id]; if (!q) throw unknown(what, id, S.order); return q; };
  const rec = id => { const r = S.records.find(x => x.id === id); if (!r) throw unknown('record', id, S.records.slice(-12).map(x => x.id), 'records are named r01, r02, …: lab.records() lists them'); return r; };
  const successor = id => S.records.find(x => x.supersedes === id);
  const current = id => { let r = rec(id), n; while ((n = successor(r.id))) r = n; return r; };
  const isCurrent = r => !successor(r.id) && !S.withdrawn[r.id];
  const byIds = r => (r.by || []).map(b => b.id);
  let reader = null; const rd = () => reader || (reader = api('grove'));

  // -------------------------------------------------------------- time
  const t0 = () => new Date(S.config.t0).getTime();
  const when = (m = S.clock) => {
    const d = new Date(t0() + m * 60000);
    return d.toLocaleString('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' }) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  };

  // -------------------------------------------------------------- derived
  function flags(id) {
    const f = [];
    const recs = S.records.filter(r => r.question === id && isCurrent(r));
    const challenged = recs.filter(r => r.kind === 'review' && r.verdict === 'challenged');
    for (const c of challenged) {
      const later = recs.find(r => r.kind === 'review' && r.target === c.target && r.verdict !== 'challenged' && r.seq > c.seq);
      const tgt = S.records.find(r => r.id === c.target);
      const tgtSuperseded = tgt && (successor(tgt.id) || S.withdrawn[tgt.id]);
      if (!later && !tgtSuperseded) { f.push('disputed'); break; }
    }
    const d = S.adopted[id] && S.records.find(r => r.id === S.adopted[id]);
    if (d && (d.basis || []).some(b => successor(b) || S.withdrawn[b])) f.push('fresh-review-needed');
    if (S.runs.some(r => r.question === id && r.state === 'running')) f.push('running');
    const pending = S.records.filter(r => r.question === id && r.kind === 'decision' && isCurrent(r) && S.adopted[id] !== r.id && r.seq > (S.records.find(x => x.id === S.adopted[id])?.seq || -1));
    if (pending.length) f.push('decision-waiting');
    return f;
  }
  const children = id => S.order.filter(k => S.questions[k].parent === id);
  function nodeView(id) {
    const q = qOr(id);
    const o = Object.assign({}, clone(q));
    Object.defineProperties(o, {
      flags: { value: flags(id), enumerable: true },
      adopted: { value: S.adopted[id] || null, enumerable: true },
      children: { value: () => children(id).map(k => nodeView(k)) },
      records: { value: (f) => rd().records(Object.assign({ question: id }, f || {})) },
      links: { value: () => S.links.filter(l => l.origin === id || l.target === id).map(clone) },
      directions: { value: () => Object.values(S.directions).filter(d => (d.questions || []).includes(id)).map(clone) },
      runs: { value: () => S.runs.filter(r => r.question === id).map(runView) },
      path: { value: () => { const p = []; let k = id; while (k) { p.unshift(k); k = S.questions[k]?.parent; } return p; } },
    });
    return o;
  }

  // -------------------------------------------------------------- views (markdown)
  const stateLine = q => `**${q.state}**${S.adopted[q.id] ? ` · settled by ${S.adopted[q.id]}` : ''}${flags(q.id).length ? ` · ${flags(q.id).join(', ')}` : ''}`;
  const views = {
    tree: (o = {}) => () => {
      const roots = o.root ? [o.root] : S.order.filter(k => !S.questions[k].parent);
      const out = [];
      const walk = (k, pre, last, top) => {
        const q = S.questions[k];
        out.push(`${top ? '' : pre + (last ? '└─ ' : '├─ ')}${q.id}  ${q.title}  · ${q.state}`);
        const kids = children(k);
        kids.forEach((c, i) => walk(c, top ? '' : pre + (last ? '   ' : '│  '), i === kids.length - 1, false));
      };
      roots.forEach(r => walk(r, '', true, true));
      return '```text\n' + out.join('\n') + '\n```';
    },
    page: () => (id) => {
      const q = qOr(id); const n = nodeView(id);
      const L = [`# ${q.id} · ${q.title}`, stateLine(q)];
      if (q.summary) L.push(q.summary);
      if (q.parent) L.push(`Parent · [${q.parent} · ${S.questions[q.parent].title}](lab:select?id=${q.parent})`);
      for (const f of S.config.fields) if (q[f] != null && q[f] !== '') L.push(`**${f}**` + (Array.isArray(q[f]) ? '\n' + q[f].map(x => '- ' + x).join('\n') : ` · ${q[f]}`));
      if (q.next) L.push(`**Next** · ${q.next}`);
      const kids = children(id); if (kids.length) L.push('## Questions under it\n' + kids.map(k => `- [${k} · ${S.questions[k].title}](lab:select?id=${k}) · ${S.questions[k].state}`).join('\n'));
      const links = n.links(); if (links.length) L.push('## Relevant work\n' + links.map(l => `- ${l.origin === id ? id : `[${l.origin}](lab:select?id=${l.origin})`} **${l.verb}** ${l.target === id ? id : `[${l.target}](lab:select?id=${l.target})`} · ${l.reason}${l.source ? ` (${l.source})` : ''}`).join('\n'));
      const dirs = n.directions(); if (dirs.length) L.push('## Where the direction came from\n' + dirs.map(d => `- ${d.person} · ${d.date || ''} · ${d.role || ''}${d.quote ? ` · “${d.quote}”` : d.title ? ` · ${d.title}` : ''}`).join('\n'));
      const rs = rd().records({ question: id }); if (rs.length) L.push('## Contribution log\n' + rs.map(r => `- [${r.id}](lab:record?id=${r.id}) ${r.title} · ${r.kind}${r.outcome ? ' · ' + r.outcome : ''}${r.verdict ? ' · ' + r.verdict : ''}${r.action ? ' · ' + r.action : ''} · ${byIds(r).join(', ')}`).join('\n'));
      return L.join('\n\n');
    },
    directions: () => () => Object.values(S.directions).map(d => `## ${d.title || d.id}\n${d.person} · ${d.role || ''} · ${d.date || ''}\n\n${d.quote ? `“${d.quote}”\n\n` : ''}${d.account || ''}\n\n${(d.questions || []).map(k => `[${k}](lab:select?id=${k})`).join(' · ')}`).join('\n\n'),
    table: (o = {}) => () => {
      const cols = o.columns || ['id', 'title', 'state'];
      const rows = S.order.map(k => S.questions[k]).filter(q => !o.where || o.where(nodeView(q.id)));
      return `| ${cols.join(' | ')} |\n| ${cols.map(() => '---').join(' | ')} |\n` + rows.map(q => `| ${cols.map(c => String(Array.isArray(q[c]) ? q[c].length : (q[c] ?? '—')).replace(/\|/g, '/')).join(' | ')} |`).join('\n');
    },
  };

  // -------------------------------------------------------------- runs (layer 2)
  function runView(r) {
    const o = clone(r);
    Object.defineProperties(o, {
      collect: { value: (opts) => collect(r.id, opts) },
      resume: { value: (opts) => resume(r.id, opts) },
      stop: { value: (why) => stopRun(r.id, why) },
    });
    return o;
  }
  const runRef = id => { const r = S.runs.find(x => x.id === id || x.ticket === id); if (!r) throw unknown('run', id, S.runs.map(x => x.ticket || x.id)); return r; };
  function simMinutes(h, seed) {
    const t = (HARNESS[h.kind] || HARNESS.sim).time; const [a, b] = t[h.effort] || t.default;
    return Math.round(a + rng(seed)() * (b - a));
  }
  function startRun(actor, q, o) {
    qOr(q);
    const h = typeof o.harness === 'string' ? harness[o.harness]?.(o.model, o.effort) : o.harness;
    if (!h || !HARNESS[h.kind]) throw new GroveError(`run needs a harness`, "harness: harness.codex('gpt-6.2-astra', 'medium'), harness.claude('opus'), harness.pi('glm-5.3', 'high') or harness.sim()");
    const id = 'run-' + pad(S.runs.length + 1, 3);
    const exp = o.expect || {};
    const r = {
      id, question: q, ticket: o.ticket || id, matrix: o.matrix || null, letter: o.letter || null,
      harness: h.kind, model: h.model, effort: h.effort, base: o.base || 'main', policy: o.policy || null,
      brief: typeof o.brief === 'string' ? o.brief.slice(0, 4000) : null, cap: o.cap ? minutes(o.cap) : null,
      state: 'running', started: S.clock, minutes: exp.minutes ?? simMinutes(h, id + q), progress: 0,
      lines: { add: 0, del: 0, target: exp.lines || [Math.round(60 + rng(id)() * 600), Math.round(10 + rng(id + 'd')() * 60)] },
      commits: 0, cutAt: exp.cut ? (exp.cutAt ?? 21) : null, cutWhy: exp.cut || null,
      expect: exp, by: actor, turns: 1, records: [], collect: o.collect !== false,
    };
    if (r.cap && r.minutes > r.cap) { r.cutAt = r.cap; r.cutWhy = 'cap'; }
    S.runs.push(r);
    ev(actor, 'run', `started ${r.ticket} on ${q}: ${h.kind} ${h.model}${h.effort !== 'default' ? ' ' + h.effort : ''}`, r.id);
    return runView(r);
  }
  function advanceRuns() {
    for (const r of S.runs) {
      if (r.state !== 'running') continue;
      const el = S.clock - r.started;
      const end = r.cutAt != null ? Math.min(r.cutAt, r.minutes) : r.minutes;
      r.progress = Math.min(1, el / r.minutes);
      r.lines.add = Math.round(r.lines.target[0] * Math.min(1, el / r.minutes));
      r.lines.del = Math.round(r.lines.target[1] * Math.min(1, el / r.minutes));
      r.commits = Math.floor(Math.min(1, el / r.minutes) * (r.expect.commits || 8));
      if (el >= end) {
        if (r.cutAt != null && r.cutAt <= r.minutes) {
          r.state = 'cut'; r.ended = r.started + r.cutAt;
          if (r.cutWhy === 'stream') { r.commits = 0; r.lines.add = 0; r.lines.del = 0; }
          ev('grove', 'run', `${r.ticket} cut after ${Math.round(r.cutAt)} min: ${r.cutWhy === 'stream' ? 'upstream stream failed before completion' : 'time cap reached'}`, r.id);
        } else {
          r.state = 'done'; r.ended = r.started + r.minutes; r.progress = 1; r.lines.add = r.lines.target[0]; r.lines.del = r.lines.target[1];
          ev('grove', 'run', `${r.ticket} finished in ${Math.round(r.minutes)} min · +${r.lines.add} −${r.lines.del}`, r.id);
          if (r.collect) collect(r.id);
        }
      }
    }
    for (const m of S.matrices) maybeEvaluate(m);
  }
  function collect(id, o = {}) {
    const r = runRef(id);
    if (r.state === 'running') throw new GroveError(`${r.ticket} is still running (${Math.round(r.progress * 100)}%)`, 'wait, or advance the clock: wb.clock.advance(30)');
    const x = r.expect.result || {};
    const hk = HARNESS[r.harness];
    const kind = o.kind || (r.state === 'cut' ? 'attempt' : 'result');
    const fields = {
      title: x.title || `${r.ticket}: report`, outcome: kind === 'result' ? (x.outcome || 'implementation') : undefined,
      phase: kind === 'attempt' ? (r.state === 'cut' ? 'abandoned' : 'reported') : undefined,
      source: x.source || `ttmp/${r.ticket}/reference/02-report.md`, revision: `${r.ticket.toLowerCase()}@${(hash(r.id + r.turns) % 0xfffffff).toString(16)}`,
      by: [{ id: r.ticket, roles: x.roles || ['implementation', 'report'] }], ai_use: 'used',
      tools: [{ kind: 'model', provider: hk.provider, name: r.model, client: hk.client, effort: r.effort, contribution: x.contribution || 'filled from the report', check: x.check || 'filled from the report’s tests' }],
      claims: x.claims, body: x.body,
      run: { id: r.id, minutes: Math.round((r.ended ?? S.clock) - r.started), commits: r.commits, lines: `+${r.lines.add} −${r.lines.del}` },
    };
    const rr = api_internal.record(r.ticket, kind, r.question, fields, true);
    r.records.push(rr.id); r.collected = true;
    return rr;
  }
  function resume(id, o = {}) {
    const r = runRef(id);
    if (r.state === 'running') throw new GroveError(`${r.ticket} is running; resume it when it ends`);
    r.state = 'running'; r.turns++; r.started = S.clock; r.minutes = o.minutes ?? Math.max(3, Math.round(r.minutes * 0.3)); r.cutAt = null; r.progress = 0;
    r.lines.target = o.lines || [Math.round(r.lines.target[0] * 0.2) + 10, Math.round(r.lines.target[1] * 0.2) + 4];
    if (o.result) r.expect.result = Object.assign({}, r.expect.result, o.result);
    ev(r.by, 'run', `resumed ${r.ticket} (turn ${r.turns})${o.prompt ? ' with ' + o.prompt : ''}`, r.id);
    return runView(r);
  }
  function stopRun(id, why) { const r = runRef(id); if (r.state !== 'running') return runView(r); r.state = 'stopped'; r.ended = S.clock; ev(r.by, 'run', `stopped ${r.ticket}${why ? ': ' + why : ''}`, r.id); return runView(r); }

  // -------------------------------------------------------------- matrices (layer 3)
  function matrixBuilder(actor, q) {
    qOr(q);
    const spec = { question: q, cells: [], tickets: null, brief: null, base: 'main', policy: null, cap: null, evaluate: null, rank: null, approve: 'you' };
    const cellsApi = {
      codex: (model, effort, expect) => { spec.cells.push({ harness: harness.codex(model, effort), expect }); return cellsApi; },
      claude: (model, expect, effort) => { spec.cells.push({ harness: harness.claude(model, effort), expect }); return cellsApi; },
      pi: (model, effort, expect) => { spec.cells.push({ harness: harness.pi(model, effort), expect }); return cellsApi; },
      sim: (model, expect) => { spec.cells.push({ harness: harness.sim(model), expect }); return cellsApi; },
    };
    const b = {
      brief(s) { spec.brief = s; return b; }, base(s) { spec.base = s; return b; }, policy(s) { spec.policy = s; return b; }, cap(c) { spec.cap = c; return b; },
      cells(fn) { fn(cellsApi); return b; },
      blind(o = {}) { spec.tickets = o.tickets || null; spec.seed = o.seed ?? 1; return b; },
      evaluate(name, o = {}) { spec.evaluate = Object.assign({ name }, o); return b; },
      rank(o = {}) { spec.rank = o; return b; },
      merge(o = {}) { spec.approve = o.approve || 'you'; return b; },
      print() { return `matrix ${q} · base ${spec.base} · ${spec.cells.length} cells${spec.cap ? ' · cap ' + spec.cap : ''}\n` + spec.cells.map((c, i) => `  ${String.fromCharCode(65 + i)} ${c.harness.kind} ${c.harness.model} ${c.harness.effort}`).join('\n') + (spec.evaluate ? `\nevaluator: ${spec.evaluate.name}` : ''); },
      launch() {
        if (!spec.cells.length) throw new GroveError('a matrix needs cells', ".cells(c => c.codex('gpt-6.2-sol', 'medium').claude('opus'))");
        const id = 'm' + (S.matrices.length + 1);
        const m = { id, question: q, spec: clone(Object.assign({}, spec, { brief: spec.brief ? String(spec.brief).slice(0, 4000) : null })), runs: [], state: 'running', launched: S.clock, by: actor, evaluated: false, merged: null };
        S.matrices.push(m);
        ev(actor, 'matrix', `launched matrix ${id} on ${q}: ${spec.cells.length} cells`, id);
        spec.cells.forEach((c, i) => {
          const letter = String.fromCharCode(65 + i);
          const ticket = spec.tickets ? spec.tickets.replace('{letter}', letter) : `${q}-${letter}`;
          const r = startRun(actor, q, { harness: c.harness, ticket, letter, matrix: id, base: spec.base, policy: spec.policy, brief: spec.brief, cap: spec.cap, expect: c.expect });
          m.runs.push(r.id);
        });
        return matrixView(m);
      },
    };
    return b;
  }
  function maybeEvaluate(m) {
    if (m.evaluated) return;
    const rs = m.runs.map(id => S.runs.find(r => r.id === id));
    if (rs.some(r => r.state === 'running')) return;
    m.state = 'finished';
    if (!m.spec.evaluate) { m.evaluated = true; ev('grove', 'matrix', `matrix ${m.id}: all cells ended`, m.id); bump(); return; }
    m.evaluated = true; m.state = 'evaluated';
    const E = m.spec.evaluate;
    for (const r of rs) {
      const res = r.records.map(id => S.records.find(x => x.id === id)).find(x => x && x.kind === 'result');
      if (!res) continue;
      const metrics = clone(r.expect?.metrics) || {};
      const ok = metrics.exact !== false && !(E.require || []).some(k => metrics[k] === false);
      api_internal.record('coordinator', 'review', m.question, {
        target: res.id, verdict: ok ? 'reproduced' : 'challenged',
        title: `${E.name}: ${Object.entries(metrics).map(([k, v]) => `${k} ${typeof v === 'number' ? v + (E.units?.[k] || '') : v}`).join(', ') || 'checked'}`,
        source: E.source || `evaluators/${E.name}`, by: [{ id: E.name, roles: ['hidden evaluation, committed before launch'] }], ai_use: 'none', metrics,
      }, true);
    }
    ev('grove', 'matrix', `matrix ${m.id} evaluated by ${E.name}`, m.id);
  }
  function results(m) {
    const rk = m.spec.rank || {};
    const rows = m.runs.map(id => S.runs.find(r => r.id === id)).map(r => {
      const res = r.records.map(i => S.records.find(x => x.id === i)).find(x => x && x.kind === 'result');
      const rev = res && S.records.find(x => x.kind === 'review' && x.target === res.id && isCurrent(x));
      return { letter: r.letter, ticket: r.ticket, cell: `${r.harness}/${r.model}/${r.effort}`, state: r.state, minutes: Math.round((r.ended ?? S.clock) - r.started), result: res?.id || null, review: rev?.id || null, verdict: rev?.verdict || null, ...(rev?.metrics || {}) };
    });
    const ok = row => row.result && row.verdict !== 'challenged' && (rk.require || []).every(k => row[k] !== false && row[k] != null);
    const by = rk.by, dir = rk.dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => (ok(b) - ok(a)) || (by ? dir * ((a[by] ?? -Infinity) - (b[by] ?? -Infinity)) : 0));
    rows.forEach((r, i) => { r.rank = ok(r) ? i + 1 : null; });
    return rows;
  }
  function matrixView(m) {
    const o = { id: m.id, question: m.question, state: m.state, cells: m.spec.cells.length, evaluator: m.spec.evaluate?.name || null, merged: m.merged };
    Object.defineProperties(o, {
      results: { value: () => results(m) },
      status: { value: () => m.runs.map(id => { const r = S.runs.find(x => x.id === id); return { letter: r.letter, ticket: r.ticket, cell: `${r.harness}/${r.model}/${r.effort}`, state: r.state, progress: Math.round(r.progress * 100) + '%' }; }) },
      top: { value: () => { const row = results(m).find(r => r.rank === 1); if (!row) throw new GroveError(`matrix ${m.id} has no eligible result yet`, 'wait for the evaluator, or check results() for challenged cells'); return Object.assign({}, row, { merge: (who) => mergeRow(m, row, who) }); } },
      print: { value: () => [`matrix ${m.id} on ${m.question} · ${m.state}`, ...results(m).map(r => `  ${r.letter} ${r.cell.padEnd(34)} ${r.state.padEnd(8)} ${String(r.minutes).padStart(4)} min  ${r.verdict || ''} ${Object.keys(m.spec.evaluate?.units || {}).map(k => r[k] != null ? k + ' ' + r[k] : '').join(' ')}`)].join('\n') },
    });
    return o;
  }
  function mergeRow(m, row, who) {
    const d = api_internal.record(who || 'coordinator', 'decision', m.question, { action: 'resolve', basis: [row.result, row.review].filter(Boolean), title: `Merge ${row.ticket}`, body: `Ranked first of ${m.spec.cells.length} by ${m.spec.rank?.by || 'the evaluator'}.` }, true);
    m.merged = row.ticket; m.decision = d.id;
    ev(who || 'coordinator', 'matrix', `proposed merging ${row.ticket}; adoption is yours`, d.id);
    return d;
  }

  // -------------------------------------------------------------- the API, bound to an actor
  const api_internal = {
    record(actor, kind, question, fields, internal) {
      if (!KINDS.includes(kind)) throw unknown('record kind', kind, KINDS);
      fields = Object.assign({}, fields || {});
      if (!fields.title) throw new GroveError(`a ${kind} record needs a title`, `lab.record('${kind}', '${question}', { title: '…', … })`);
      let qid = question;
      if (kind === 'question') {
        if (question) qOr(question, 'parent question');
        qid = fields.id || ('Q' + pad(++S.seq, 2));
        if (S.questions[qid]) throw new GroveError(`question ${qid} exists`, 'give a new id');
        S.questions[qid] = { id: qid, parent: question || null, title: fields.title, state: S.config.initial, summary: fields.criterion || fields.summary || '' };
        S.order.push(qid);
      } else qOr(question);
      if (kind === 'result' && !S.config.outcomes.includes(fields.outcome)) throw unknown('outcome', fields.outcome, S.config.outcomes);
      if (kind === 'review') {
        if (!S.config.verdicts.includes(fields.verdict)) throw unknown('verdict', fields.verdict, S.config.verdicts);
        if (!fields.target) throw new GroveError('a review needs a target', "target: the id of the result it reviews, e.g. target: 'r07' (or the question id with a revision, for a note reviewed as it stood)");
        if (fields.target !== question) { const t = rec(fields.target); if (t.question !== question) throw new GroveError(`review target ${t.id} is on ${t.question}, not ${question}`); }
      }
      if (kind === 'decision') {
        if (!['resolve', 'reopen'].includes(fields.action)) throw unknown('decision action', fields.action, ['resolve', 'reopen']);
        if (!Array.isArray(fields.basis) || !fields.basis.length) throw new GroveError('a decision needs a basis', "basis: ['r07', 'r09'] (a result and a supporting review)");
        fields.basis.forEach(rec);
      }
      const agent = !isPerson(actor);
      const r = Object.assign({ id: 'r' + pad(++S.rseq), seq: S.rseq, kind, question: qid, at: S.clock, actor }, fields);
      if (!r.by) r.by = [{ id: actor, roles: fields.roles || [] }];
      if (!r.ai_use) r.ai_use = agent ? 'used' : 'none';
      if (agent && !r.tools && S.config.agents[actor]) r.tools = [Object.assign({ kind: 'model' }, S.config.agents[actor])];
      delete r.roles;
      S.records.push(r);
      ev(actor, 'record', `${kind} ${r.id} on ${qid}: ${r.title}`, r.id);
      return clone(r);
    },
  };

  function api(actor) {
    const person = isPerson(actor);
    const A = {
      get actor() { return actor; },
      config: () => clone(S.config),
      // ---- layer 1
      question(id, fields = {}) {
        if (typeof id !== 'string' || !id) throw new GroveError('a question needs an id', "lab.question('T6', { title: '…' })");
        for (const k of Object.keys(fields)) if (!QFIELDS.includes(k) && !S.config.fields.includes(k)) throw unknown('question field', k, QFIELDS.concat(S.config.fields), `fields: ${QFIELDS.concat(S.config.fields).join(', ')} (extra fields come from grove.open(…, { fields }))`);
        if (fields.state && !(fields.state in S.config.states)) throw unknown('state', fields.state, Object.keys(S.config.states));
        if (fields.state === S.config.settled && S.questions[id]?.state !== S.config.settled && !(person && S.config.settleBy === 'curation')) throw new GroveError(`a question becomes ${S.config.settled} only through an adopted decision`, person ? `record a decision with a result and an independent review as its basis, then call lab.adopt('${id}', decisionId)` : `propose a decision record and hand the person a link: [adopt](lab:adopt?q=${id}&d=…)`, 'SettleError');
        if (fields.parent) qOr(fields.parent, 'parent question');
        const q = S.questions[id];
        if (!q) {
          if (!fields.title) throw new GroveError(`new question ${id} needs a title`);
          S.questions[id] = Object.assign({ id, parent: null, title: '', state: S.config.initial }, clone(fields));
          S.order.push(id);
          ev(actor, 'question', `added ${id}: ${fields.title}`, id);
        } else {
          Object.assign(q, clone(fields));
          ev(actor, 'question', `updated ${id}: ${Object.keys(fields).join(', ')}`, id);
        }
        return nodeView(id);
      },
      link(origin, verb, target, o = {}) {
        qOr(origin); qOr(target);
        if (!verb) throw new GroveError('a link needs a verb', "lab.link('T3b', 'extends', 'T3', { reason, source })");
        if (!o.reason) throw new GroveError(`link ${origin} -${verb}-> ${target} has no reason`, "{ reason: 'why it holds, one sentence', source: 'where it is shown' }", 'LinkError');
        const ex = S.links.find(l => l.origin === origin && l.verb === verb && l.target === target);
        if (ex) Object.assign(ex, { reason: o.reason, source: o.source || ex.source });
        else S.links.push({ origin, verb, target, reason: o.reason, source: o.source || null, by: actor, at: S.clock });
        ev(actor, 'link', `${origin} ${verb} ${target}`, origin);
        return { origin, verb, target, reason: o.reason, source: o.source || null };
      },
      direction(id, o = {}) {
        if (!o.person) throw new GroveError('a direction needs the person who gave it', "{ person: 'you', date, role, quote or title, questions: [...] }");
        (o.questions || []).forEach(k => qOr(k));
        S.directions[id] = Object.assign({ id }, clone(o));
        ev(actor, 'direction', `${o.person}: ${o.title || o.quote || id}`, id);
        return clone(S.directions[id]);
      },
      record(kind, question, fields) { return api_internal.record(actor, kind, question, fields); },
      correct(id, fields = {}) {
        const old = rec(id);
        const s = successor(id);
        if (s) throw new GroveError(`${id} is already superseded by ${s.id}`, `correct ${current(id).id}, the current version`, 'CorrectionConflict');
        const base = clone(old); for (const k of ['id', 'seq', 'at', 'actor', 'supersedes']) delete base[k];
        const r = api_internal.record(actor, old.kind, old.question, Object.assign(base, fields, { supersedes: id, by: fields.by || [{ id: actor, roles: ['correction'] }] }));
        return r;
      },
      withdraw(id, why) { rec(id); if (!why) throw new GroveError('say why the record is withdrawn'); S.withdrawn[id] = { why, by: actor, at: S.clock }; ev(actor, 'record', `withdrew ${id}: ${why}`, id); return { id, withdrawn: why }; },
      adopt(question, decisionId) {
        const q = qOr(question);
        if (!person) throw new GroveError(`only a person adopts a decision; ${actor} can propose one`, `hand it to the person with a link: [adopt ${decisionId}](lab:adopt?q=${question}&d=${decisionId})`, 'PermissionError');
        const d = current(decisionId);
        if (d.kind !== 'decision' || d.question !== question) throw new GroveError(`${decisionId} is not a decision on ${question}`);
        if (d.action === 'resolve') {
          const basis = d.basis.map(b => S.records.find(x => x.id === b));
          const ok = basis.some(v => v && v.kind === 'review' && ['supports', 'reproduced'].includes(v.verdict) && isCurrent(v) && (() => {
            const res = S.records.find(x => x.id === v.target);
            return res && res.kind === 'result' && isCurrent(res) && d.basis.includes(res.id) && !byIds(res).some(i => byIds(v).includes(i));
          })());
          if (!ok) throw new GroveError(`decision ${d.id} cannot resolve ${question}`, 'cite the result and a supporting review by a different contributor', 'DecisionError');
        }
        S.adopted[question] = d.id;
        q.state = d.action === 'resolve' ? S.config.settled : S.config.reopened;
        ev(actor, 'adopt', `adopted ${d.id} on ${question} → ${q.state}`, d.id);
        return nodeView(question);
      },
      node: nodeView,
      find(f) {
        const all = S.order.map(nodeView);
        if (!f) return all;
        if (typeof f === 'function') return all.filter(n => { try { return f(n); } catch { return false; } });
        return all.filter(n => Object.entries(f).every(([k, v]) => k === 'flag' ? n.flags.includes(v) : Array.isArray(v) ? v.includes(n[k]) : n[k] === v));
      },
      records(f = {}) {
        let rs = S.records.filter(r => f.all || isCurrent(r));
        for (const [k, v] of Object.entries(f)) if (k !== 'all' && k !== 'last') rs = rs.filter(r => k === 'by' ? byIds(r).includes(v) || r.actor === v : Array.isArray(v) ? v.includes(r[k]) : r[k] === v);
        if (f.last) rs = rs.slice(-f.last);
        return rs.map(r => { const o = clone(r); delete o.seq; o.when = when(r.at); if (S.withdrawn[r.id]) o.withdrawn = S.withdrawn[r.id].why; const s2 = successor(r.id); if (s2) o.superseded_by = s2.id; return o; });
      },
      record_: rec,
      links(f = {}) { return S.links.filter(l => Object.entries(f).every(([k, v]) => l[k] === v)).map(clone); },
      directions() { return Object.values(S.directions).map(clone); },
      events(f = {}) { let e = S.events; if (f.type) e = e.filter(x => x.type === f.type); if (f.actor) e = e.filter(x => x.actor === f.actor); return e.slice(-(f.last || 30)).map(x => Object.assign({ when: when(x.t) }, x)); },
      as(other) { return api(other); },
      research(other) { return researchApi(other || actor); },
      render(view, arg) { if (typeof view !== 'function') throw new GroveError('render takes a view', "lab.render(views.page(), 'T3b') or lab.render(views.tree({ root: 'R' }))"); return view(arg); },
      check() {
        const P = [];
        for (const l of S.links) if (!l.reason) P.push({ level: 'error', where: `${l.origin} -${l.verb}-> ${l.target}`, message: 'link has no reason' });
        for (const k of S.order) { const q = S.questions[k]; if (!(q.state in S.config.states)) P.push({ level: 'error', where: k, message: `unknown state '${q.state}'`, fix: `states: ${Object.keys(S.config.states).join(', ')}` }); if (q.parent && !S.questions[q.parent]) P.push({ level: 'error', where: k, message: `parent ${q.parent} is missing` }); }
        for (const r of S.records) if (r.ai_use === 'used' && !(r.tools || []).length) P.push({ level: 'error', where: r.id, message: 'ai_use is used but no tools are disclosed' });
        for (const k of S.order) for (const f of flags(k)) if (f === 'disputed' || f === 'fresh-review-needed') P.push({ level: 'warning', where: k, message: f });
        for (const [q, d] of Object.entries(S.adopted)) if (!S.records.find(r => r.id === d)) P.push({ level: 'error', where: q, message: `adopted decision ${d} is missing` });
        return P;
      },
      // ---- layer 2
      brief(q, o = {}) {
        const n = nodeView(q); const L = [`## ${n.id} · ${n.title}  (${n.state})`, `Path: ${n.path().join(' › ')}`];
        if (n.summary) L.push(n.summary);
        for (const f of S.config.fields) if (n[f] != null && n[f] !== '') L.push(`### ${f}\n` + (Array.isArray(n[f]) ? n[f].map(x => '- ' + x).join('\n') : n[f]));
        if (n.next) L.push(`### Next\n${n.next}`);
        const ls = n.links(); if (ls.length) L.push('### Related\n' + ls.map(l => `- ${l.origin} ${l.verb} ${l.target} · ${l.reason}`).join('\n'));
        const ds = n.directions(); if (ds.length) L.push('### Direction\n' + ds.map(d => `- ${d.person}${d.date ? ', ' + d.date : ''}: ${d.quote ? '“' + d.quote + '”' : d.title}`).join('\n'));
        const dead = A.records({ question: q }).filter(r => r.outcome === 'dead_end' || r.phase === 'abandoned');
        L.push('### Already tried, do not repeat\n' + (dead.length ? dead.map(r => `- ${r.title} (${r.id})`).join('\n') : '- (none recorded)'));
        if (o.fixed) L.unshift(String(o.fixed));
        return L.join('\n\n');
      },
      run(q, o = {}) { return startRun(actor, q, o); },
      runs(f = {}) { const out = S.runs.filter(r => Object.entries(f).every(([k, v]) => Array.isArray(v) ? v.includes(r[k]) : r[k] === v)).map(runView); Object.defineProperty(out, 'print', { value: () => out.map(r => `${r.ticket.padEnd(12)} ${(r.harness + '/' + r.model + '/' + r.effort).padEnd(34)} ${r.state.padEnd(8)} ${String(Math.round((r.ended ?? S.clock) - r.started)).padStart(4)} min  +${r.lines.add} −${r.lines.del}`).join('\n') }); return out; },
      // ---- layer 3
      matrix(q) { return matrixBuilder(actor, q); },
      matrices() { return S.matrices.map(matrixView); },
      scores(f = {}) {
        const out = [];
        for (const m of S.matrices) { if (f.question && m.question !== f.question) continue; for (const r of results(m)) out.push(Object.assign({ matrix: m.id, question: m.question }, r)); }
        return out;
      },
    };
    return A;
  }
  // the narrower surface a research agent gets in its own session
  function researchApi(actor) {
    const A = api(actor);
    const R = {};
    for (const k of ['node', 'find', 'records', 'links', 'brief', 'record', 'correct', 'link', 'question', 'events']) R[k] = A[k];
    Object.defineProperty(R, 'actor', { value: actor, enumerable: true });
    return new Proxy(R, { get(t, k) { if (k in t || typeof k === 'symbol') return t[k]; throw new GroveError(`a research agent's session has no '${String(k)}'`, `it has: ${Object.keys(t).join(', ')}. Runs, matrices, directions and adoption belong to the coordinator and to people`, 'PermissionError'); } });
  }

  const lab = {
    S, api, views, harness, when, flags, current, isPerson, bump,
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
    tick(dm) { if (!(dm > 0)) return S.clock; S.clock += dm; advanceRuns(); bump(); return S.clock; },
    snapshot() { return JSON.stringify(S); },
    restore(json) { const o = JSON.parse(json); for (const k of Object.keys(S)) delete S[k]; Object.assign(S, o); bump(); },
    log(actor, type, text, ref) { ev(actor, type, text, ref); },
  };
  return lab;
}

// ------------------------------------------------------------------ YAML for the agent
function yaml(v, depth = 0, seen = new WeakSet()) {
  const ind = '  '.repeat(depth);
  const scalar = x => {
    if (x === null || x === undefined) return 'null';
    if (typeof x === 'number') return Number.isFinite(x) ? String(Math.round(x * 1e5) / 1e5) : String(x);
    if (typeof x === 'boolean') return String(x);
    if (typeof x === 'function') return `[function ${x.name || ''}]`.replace(' ]', ']');
    if (typeof x === 'string') {
      if (x.includes('\n')) return '|\n' + x.split('\n').map(l => ind + '  ' + l).join('\n');
      return /^[\w .,:/()+\-·×→%'’]{0,120}$/.test(x) && x.trim() === x && x !== '' && !/^(true|false|null|-?\d)/.test(x) ? x : JSON.stringify(x);
    }
    return null;
  };
  const s = scalar(v); if (s !== null) return s;
  if (seen.has(v)) return '[circular]';
  if (depth > 5) return Array.isArray(v) ? `[array ${v.length}]` : '{…}';
  seen.add(v);
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    if (v.every(x => typeof x === 'number')) return '[' + v.slice(0, 64).map(scalar).join(', ') + (v.length > 64 ? `, … ${v.length - 64} items` : '') + ']';
    const items = v.slice(0, 60).map(x => {
      const y = yaml(x, depth + 1, seen);
      if (x && typeof x === 'object' && !Array.isArray(x) && y.includes('\n')) return ind + '- ' + y.trimStart();
      return ind + '- ' + y.trimStart();
    });
    if (v.length > 60) items.push(ind + `# … ${v.length - 60} more`);
    return '\n' + items.join('\n');
  }
  if (v instanceof Map) return yaml(Object.fromEntries(v), depth, seen);
  if (v instanceof Set) return yaml([...v], depth, seen);
  const keys = Object.keys(v);
  if (!keys.length) return '{}';
  const lines = keys.slice(0, 80).map(k => {
    const y = yaml(v[k], depth + 1, seen);
    return y.startsWith('\n') ? `${ind}${k}:${y}` : `${ind}${k}: ${y}`;
  });
  if (keys.length > 80) lines.push(ind + `# … ${keys.length - 80} more keys`);
  return (depth ? '\n' : '') + lines.join('\n');
}

global.Grove = { createLab, GroveError, yaml, harness, minutes, rng, hash, near };
})(typeof window !== 'undefined' ? window : globalThis);
