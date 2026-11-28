/* The Grove agent: one tool, eval, over the workbench API (wb) and the research API (lab, research).
   Threads per preset; recorded threads from presets are replayed at load, so their steps show real results.
   On slop the conversation is an agent session (claude.use('agent'), slop help sample-to-agent): one per
   thread, tier and effort, kept on the server, which runs the tool loop; this page runs eval and keeps its
   own record of the steps. Without the agent capability (claude.ai) it falls back to sample, which gets the
   whole thread on every message. */
(function () {
'use strict';
const { h, md, hl, ui } = GroveUI;
const G = Grove;
const App = window.GroveApp;
const store = App.store;

const S = { byPreset: {}, settings: store.get('agentSettings', { mode: 'auto', tier: 'default', effort: '' }), busy: false, ctl: null,
  model: undefined, agent: null, sample: null, sessions: new Map(), sys: null, cur: null, off: null, prefill: '' };
const pid = () => App.preset?.id || '-';
const T = () => S.byPreset[pid()] || (S.byPreset[pid()] = { list: [], active: null });
const newThread = (title = 'New thread') => ({ id: 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), title, turns: [] });
function persist() {
  const t = T(); const keep = t.list.filter(x => !x.recorded).map(x => ({ id: x.id, title: x.title, stopped: x.stopped || undefined, turns: x.turns.slice(-30).map(u => u.role === 'user' ? u : { role: 'agent', text: u.text, note: u.note, steps: (u.steps || []).map(s => ({ code: s.code, result: (s.result || '').slice(0, 3000), error: s.error, ms: s.ms, changed: s.changed, reverted: s.reverted })) }) }));
  store.set('threads.' + pid(), keep); store.set('agentSettings', S.settings);
}

// ------------------------------------------------------------------ eval
const WRITERS = ['question', 'link', 'direction', 'record', 'correct', 'withdraw', 'adopt', 'run', 'matrix'];
function guard(api, ro, label = 'lab') {
  if (!ro) return api;
  return new Proxy(api, { get(t, k) { if (WRITERS.includes(k)) return () => { throw new G.GroveError(`read-only mode: ${label}.${String(k)}() is off`, 'say what you would change instead'); }; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
}
function fmt(v) { return typeof v === 'string' ? v : G.yaml(v).replace(/^\n/, ''); }
async function runEval(code, o = {}) {
  const lab = App.lab; const logs = [];
  const cons = { log: (...a) => logs.push(a.map(fmt).join(' ')), warn: (...a) => logs.push('warn: ' + a.map(fmt).join(' ')), error: (...a) => logs.push('error: ' + a.map(fmt).join(' ')) };
  const wb = App.wb(o.readOnly); wb._actor = 'agent';
  const scope = {
    lab: guard(lab.api('agent'), o.readOnly),
    research: (actor) => guard(lab.api('agent').research(actor || 'agent'), o.readOnly, 'research'),
    wb, ui, views: lab.views, harness: G.harness, yaml: G.yaml, console: cons, log: cons.log,
  };
  const names = Object.keys(scope);
  const t0 = performance.now(); let value, error = null;
  try {
    const fn = new Function(...names, '"use strict";\nreturn (async () => {\n' + code + '\n})();\n//# sourceURL=agent-eval.js');
    value = await Promise.race([fn(...names.map(k => scope[k])), new Promise((_, rej) => setTimeout(() => rej(new Error('eval timed out after 25 s')), 25000))]);
  } catch (e) { error = e; }
  const ms = Math.round(performance.now() - t0);
  let text;
  if (error) {
    const m = String(error.stack || '').match(/agent-eval\.js:(\d+)/);
    const line = m ? ` (line ${Math.max(1, +m[1] - 4)})` : '';
    text = `${error.name || 'Error'}: ${error.message}${error.fix ? `\n  fix: ${error.fix}` : ''}${line}`;
  } else {
    const v = value === undefined ? '(no value returned: use return)' : fmt(value);
    text = logs.length ? 'logs:\n' + logs.join('\n') + '\n---\n' + v : v;
  }
  if (text.length > 9000) text = text.slice(0, 9000) + `\n… cut (${text.length} chars). Return less: pick fields, slice arrays.`;
  return { text, error: !!error, ms };
}

// ------------------------------------------------------------------ prompt
function instructions() {
  return `You are the general agent inside Grove, a research workbench. A lab is a tree of questions, append-only records of work (question, attempt, result, review, decision), links between questions that each carry a reason, directions (who pointed the work where), runs of research agents, and matrices that give one brief to several agent configurations. The person you help sees these views: ${Object.keys(App.VIEWS).join(', ')}.

You have one tool, eval: it runs an async JavaScript function body in the page and returns the value as YAML, plus anything you console.log. Its scope:
- lab: the research API (layers 1 to 3) acting as you, the actor 'agent'. People and the coordinator use the same API.
- research(actor): the narrower surface a research agent gets inside its own session (node, find, records, links, brief, record, correct, link, question, events). Use it to act as a research agent, or to check what one can do.
- wb: the workbench: state, views, show, select, layout, dock (move a view beside or into another tile), highlight, filter, pin and unpin widgets, notes, the clock, presets, link.
- ui: the widget DSL for wb.pin; views: Markdown views for lab.render; harness: harness specs for runs and matrices.

Rules of the lab:
- Records are never edited. Fix one with lab.correct(id, fields).
- You cannot adopt a decision or move a question to its settled state. Propose a decision record and give the person a link: [adopt r12](lab:adopt?q=T3b&d=r12).
- A link needs a reason, a result an outcome, a review a target and a verdict, a decision an action and a basis.
- Runs and matrices in this page are simulated; the clock drives them: wb.clock.advance(minutes).
- The lab in this page is rebuilt from its preset every time the page loads, while this conversation is kept. Changes from an earlier visit may be gone: check the lab before you rely on them.

How to work:
- Look before you change: wb.state(), lab.find(…), lab.node(id), lab.records({ question, kind }). Keep results small: pick fields, slice arrays, map to short objects.
- After you change the lab, show the person where: wb.select(id), wb.show(view), wb.highlight(ids), or pin a widget with wb.pin(ui.card(…).body(…), { title, anchor }).
- In Ask mode the person approves each eval; in Read-only mode writes are refused: say what you would do instead.
- Answer in a few short paragraphs of Markdown. Name questions and records by id, give numbers with units, and include lab: links the person can click: [T3b](lab:select?id=T3b), [r12](lab:record?id=r12), [the runs](lab:show?view=runs), [adopt r12](lab:adopt?q=T3b&d=r12), [ask](lab:ask?q=…).

${window.GROVE_REFERENCE || ''}`;
}
function context() {
  const L = App.lab, S2 = L.S, p = App.preset;
  const counts = {}; for (const k of S2.order) { const s = S2.questions[k].state; counts[s] = (counts[s] || 0) + 1; }
  const waiting = S2.order.map(k => [k, L.flags(k).filter(f => f !== 'running')]).filter(([, f]) => f.length).map(([k, f]) => `${k} ${f.join(', ')}`);
  const lines = [
    `preset: ${p.id} ${p.title} (${p.group}) · ${p.about}`,
    `clock: ${L.when()} (${App.playing ? 'running' : 'paused'}, ${App.speed} min/s)`,
    `lab: ${S2.order.length} questions (${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}), ${S2.records.length} records, ${S2.links.length} links, ${S2.runs.length} runs (${S2.runs.filter(r => r.state === 'running').length} running), ${S2.matrices.length} matrices, ${S2.widgets.length} widgets`,
    `states: ${Object.keys(S2.config.states).join(', ')} · settled state: ${S2.config.settled} · people: ${S2.config.people.join(', ')}`,
  ];
  if (waiting.length) lines.push('waiting for a person: ' + waiting.slice(0, 10).join('; '));
  const sel = Object.entries(App.sel).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`); if (sel.length) lines.push('selection: ' + sel.join(', '));
  lines.push('visible views: ' + App.visible().join(', '));
  if (App.hl.size) lines.push('highlighted: ' + [...App.hl].join(', '));
  const ev = S2.events.slice(-5).map(e => `${L.when(e.t)} ${e.actor}: ${e.text}`); if (ev.length) lines.push('last events:\n  ' + ev.join('\n  '));
  return '[context: the lab and the workbench now]\n' + lines.join('\n') + '\n[/context]';
}
const agentText = t => [...(t.steps || []).map(s => `[eval${s.reverted ? ', later reverted' : ''}] ${String(s.code).split('\n')[0].slice(0, 100)} → ${String(s.result || '').replace(/\s+/g, ' ').slice(0, 160)}`), t.text || '(no answer)'].join('\n');
function toTurns(th) {
  const out = [];
  for (const t of th.turns) {
    if (t.role === 'user') out.push({ role: 'user', content: t.text });
    else out.push({ role: 'assistant', content: agentText(t) });
  }
  while (out.length && out[out.length - 1].role === 'assistant') out.pop();
  if (!out.length) return out;
  const last = out.length - 1; out[last] = { role: 'user', content: context() + '\n' + out[last].content };
  out[0] = { role: 'user', content: instructions() + '\n---\n' + out[0].content };
  const merged = []; for (const t of out) { if (merged.length && merged[merged.length - 1].role === t.role) merged[merged.length - 1].content += '\n\n' + t.content; else merged.push(Object.assign({}, t)); }
  return merged;
}
// 'agent' (a session on the server), 'sample' (claude.ai, or a server without agent) or null
async function getModel() {
  if (S.model !== undefined) return S.model;
  const use = window.claude && window.claude.use ? n => window.claude.use(n).catch(() => null) : async () => null;
  try { S.agent = await use('agent'); if (!S.agent) S.sample = await use('sample'); } catch { /* neither */ }
  S.model = S.agent ? 'agent' : S.sample ? 'sample' : null;
  if (S.agent) { try { const lim = await S.agent.limits(); if (lim && lim.available === false) S.off = 'Claude is not available for you here: no model access, or no budget left this month.'; } catch { /* ask on send */ } }
  if (!S.model) S.off = 'Claude is not available in this view, so the agent cannot run. Everything else in the workbench works, and the recorded threads show what it does.';
  render(); return S.model;
}
// claude.ai's codes and slop's (slop help capability-agent, "Errors")
const OFF = { not_granted: 'Claude is not allowed for this page.', sampling_disabled: 'Claude is not available for this account.', not_declared: 'This page no longer asks for Claude.', capability_disabled: 'Claude is unavailable in this view.', tools_unavailable: 'This view cannot run the agent’s tool.', capability_removed: 'This app version cannot run the agent.',
  permission_denied: 'You have no model access on this server; an admin can turn it on.', unavailable: 'This server has no model backend.' };
const NOTE = { cancelled: 'Stopped.', rate_limited: 'Too many requests just now; try again in a little while.', prompt_too_large: 'The conversation is too long. Start a new thread.', refused: 'Claude declined this request.', empty_completion: 'Claude produced no answer; ask for less at a time.',
  run_active: 'An answer is still running in this thread, perhaps in another tab. Wait for it, or stop it there.', quota_exceeded: 'Your model budget for this month is used up.',
  session_expired: 'This page’s view expired: reload the page.', session_not_found: 'This conversation was deleted on the server: start a new thread.' };

// ------------------------------------------------------------------ the eval tool
// Registered once, when a session opens, and run for whichever message is in flight (S.cur).
const evalTool = {
  name: 'eval',
  description: 'Run an async JavaScript function body in the Grove workbench with lab (research API), research(actor), wb (workbench), ui (widgets), views and harness in scope. Returns the value as YAML plus console.log output. Use return.',
  inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'the body of an async function; return what you want to see' } }, required: ['code'] },
  execute: (input, c) => S.cur ? runStep(S.cur, input, c) : Promise.reject(new Error('no message of this thread is running in this page')),
};
async function runStep(cur, { code }, c = {}) {
  const turn = cur.turn;
  code = String(code || '');
  const step = { code, result: null, running: true, ms: 0, snapshot: App.lab.snapshot() };
  turn.steps.push(step); render();
  if (S.settings.mode === 'ask') {
    step.asking = true; render();
    const ok = await new Promise(res => {
      step.resolve = res;
      cur.ctl.signal.addEventListener('abort', () => res(false));
      if (c.signal) c.signal.addEventListener('abort', () => res(false));   // the call timed out or the run stopped
    });
    step.asking = false; step.resolve = null;
    if (!ok) { step.running = false; step.error = true; step.result = 'The person declined this step.'; render(); return 'Declined by the person. Ask what they want instead, or explain the change without running it.'; }
  }
  const r = await runEval(code, { readOnly: S.settings.mode === 'read' });
  step.running = false; step.result = r.text; step.error = r.error; step.ms = r.ms; step.changed = App.lab.snapshot() !== step.snapshot;
  render(); App.refresh();
  return r.text;
}

// ------------------------------------------------------------------ sessions (the agent capability)
function hash(t) { let x = 5381; for (let i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return (x >>> 0).toString(36); }
function fitBytes(t, max) { const enc = new TextEncoder(); while (enc.encode(t).length > max) t = '…' + t.slice(Math.ceil(t.length * 0.1)); return t; }
// One session per thread, tier and effort (fixed when a session opens), and version of the instructions:
// a new version starts a new server conversation, which gets the thread's earlier turns once.
async function session(th) {
  if (!S.sys) { const text = instructions(); S.sys = { text, v: hash(text) }; }
  const key = ['grove', pid(), th.id, S.settings.tier, S.settings.effort || 'auto', S.sys.v].join(':');
  let e = S.sessions.get(key);
  if (e) return e;
  S.sessions.forEach(o => o.s.close()); S.sessions.clear();   // one event stream: the thread being used
  const o = { title: 'Grove · ' + th.title, system: S.sys.text, modelTier: S.settings.tier, toolTimeout: 30 * 60000, tools: [evalTool] };
  if (S.settings.effort) o.effort = S.settings.effort;
  const s = await S.agent.open(key, o);
  e = { s, fresh: s.fresh, primed: false };
  S.sessions.set(key, e);
  return e;
}
async function sendAgent(th, text, cur) {
  const e = await session(th);
  let ctx = context();
  if (th.stopped) ctx = '[the person stopped the previous request; do not continue it]\n' + ctx;
  if (e.fresh && !e.primed) {   // a new session for a thread with history: its earlier turns, once
    const earlier = th.turns.slice(0, -2).map(t => (t.role === 'user' ? 'Person: ' + t.text : 'Agent: ' + agentText(t))).join('\n\n');
    if (earlier) ctx = '[earlier in this thread]\n' + earlier.slice(-20000) + '\n\n' + ctx;
  }
  const r = await e.s.send(text, { context: fitBytes(ctx, 60000), signal: cur.ctl.signal, onText: ({ text: t }) => { cur.turn.text = t; render(); } });
  e.primed = true; th.stopped = false;
  return r;
}
function sendSample(th, cur) {
  const opts = { signal: cur.ctl.signal, modelTier: S.settings.tier, tools: [evalTool], onText: ({ text }) => { cur.turn.text = text; render(); } };
  if (S.settings.effort) opts.effort = S.settings.effort;
  return S.sample(toTurns(th), opts);
}
window.addEventListener('pagehide', () => S.sessions.forEach(o => o.s.close()));

async function send(text) {
  text = String(text || '').trim(); if (!text || S.busy) return;
  const model = await getModel();
  const t = T(); let th = t.list.find(x => x.id === t.active);
  if (!th || th.recorded) { th = newThread(); t.list.push(th); t.active = th.id; }
  if (!model) { S.off = S.off || 'Claude is not available here, so the agent is off. Everything else in the workbench works.'; render(); return; }
  th.turns.push({ role: 'user', text }); if (th.title === 'New thread') th.title = text.slice(0, 36);
  const turn = { role: 'agent', text: '', steps: [], pending: true }; th.turns.push(turn);
  S.busy = true; if (S.composer) S.composer.value = ''; render(); persist();
  const ctl = S.ctl = new AbortController();
  const cur = S.cur = { turn, ctl };
  try {
    const res = model === 'agent' ? await sendAgent(th, text, cur) : await sendSample(th, cur);
    turn.text = res.text || turn.text; if (res.truncated) turn.note = 'The answer hit the round or length limit: ask for less at a time.';
  } catch (e) {
    const code = e && e.code;
    if (code === 'cancelled' && model === 'agent') th.stopped = true;   // the stopped message stays in the conversation
    if (OFF[code]) { S.off = OFF[code]; turn.note = OFF[code]; }
    else turn.note = NOTE[code] || ('Interrupted: ' + (e && (e.message || e.code) || e));
    if (code === 'refused') turn.text = ''; else if (e && e.text) turn.text = e.text;
    if (!turn.text && !turn.steps.length) turn.error = true;
  }
  S.cur = null; turn.pending = false; S.busy = false; S.ctl = null; render(); persist(); App.refresh();
}
function revert(turn, i) {
  const s = turn.steps[i]; if (!s.snapshot) { App.toast('This step’s snapshot is gone (reloaded page)', true); return; }
  App.lab.restore(s.snapshot);
  for (let j = i; j < turn.steps.length; j++) turn.steps[j].reverted = true;
  App.toast('Reverted the lab to before that step'); render(); persist();
}

// ------------------------------------------------------------------ recorded threads (presets)
async function loadPreset(P) {
  S.byPreset[P.id] = { list: [], active: null };
  const t = S.byPreset[P.id];
  for (const R of P.threads || []) {
    const th = Object.assign(newThread(R.title), { recorded: true });
    t.list.push(th);
    for (const u of R.turns) {
      if (u.user != null) { th.turns.push({ role: 'user', text: u.user }); continue; }
      const turn = { role: 'agent', text: u.answer || '', steps: [] };
      th.turns.push(turn);
      for (const code of u.steps || []) {
        const snap = App.lab.snapshot();
        const r = await runEval(App.dedent(code), {});
        turn.steps.push({ code: App.dedent(code), result: r.text, error: r.error, ms: r.ms, snapshot: snap, changed: App.lab.snapshot() !== snap });
      }
      if (u.after) try { u.after({ lab: App.you, wb: App.wb(false) }); } catch (e) { console.error(e); }
    }
  }
  for (const saved of store.get('threads.' + P.id, [])) t.list.push(saved);
  t.active = t.list.length ? t.list[0].id : null;
  if (!t.list.length) { const n = newThread(); t.list.push(n); t.active = n.id; }
  render();
}

// ------------------------------------------------------------------ view
const V = {};
function mount(el) {
  V.threads = h('div', { class: 'threads' });
  const seg = (label, key, opts) => {
    const wrap = h('div', { class: 'seg sm' }, opts.map(([v, l, tip]) => h('button', { class: S.settings[key] === v ? 'on' : null, title: tip, onclick: () => { S.settings[key] = v; persist(); [...wrap.children].forEach((b, i) => b.classList.toggle('on', opts[i][0] === v)); renderMeta(); } }, l)));
    return [h('span', { class: 'l' }, label), wrap];
  };
  V.set = h('div', { class: 'agent-set' },
    seg('Mode', 'mode', [['auto', 'Auto', 'runs each step'], ['ask', 'Ask', 'you approve each step'], ['read', 'Read-only', 'no writes to the lab']]),
    seg('Model', 'tier', [['quick', 'Fast'], ['default', 'Balanced'], ['complex', 'Deep']]),
    seg('Thinking', 'effort', [['', 'Auto'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High']]));
  V.off = h('div', { class: 'agent-off', hidden: true });
  V.log = h('div', { class: 'agent-log' });
  V.ta = S.composer = h('textarea', { placeholder: 'Ask the agent: “set up a matrix for T6 with five cells”, “why is T2 disputed?”, “pin a chart of the open questions”', 'aria-label': 'message to the agent' });
  V.ta.value = S.prefill || '';
  V.ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(V.ta.value); } });
  V.meta = h('span', { class: 'meta' });
  V.send = h('button', { class: 'btn primary sm', onclick: () => S.busy ? S.ctl?.abort() : send(V.ta.value) }, 'Send');
  el.append(h('div', { class: 'agent' }, V.threads, V.set, V.off, V.log, h('div', { class: 'composer' }, V.ta, h('div', { class: 'row' }, V.meta, V.send))));
  getModel();
  render();
  return { update() { renderMeta(); } };
}
function renderMeta() {
  if (!V.meta) return;
  V.meta.textContent = 'Enter sends · Shift+Enter for a new line · ' + ({ auto: 'steps run as they come', ask: 'you approve each step', read: 'read-only' }[S.settings.mode]) + (S.model === 'agent' ? ' · kept on the server' : '');
  V.send.textContent = S.busy ? 'Stop' : 'Send'; V.send.classList.toggle('danger', S.busy); V.send.classList.toggle('primary', !S.busy);
  V.send.disabled = !S.busy && !!S.off && S.model === null;
}
function render() {
  if (!V.log || !App.preset) return;
  const t = T();
  V.threads.replaceChildren(...t.list.map(th => h('div', { class: 'th' + (th.id === t.active ? ' on' : '') },
    h('button', { title: th.recorded ? 'recorded with the preset: its steps ran when the preset loaded' : th.title, onclick: () => { t.active = th.id; render(); } }, (th.recorded ? '● ' : '') + th.title),
    th.recorded ? null : h('button', { class: 'x', title: 'Close this thread', disabled: S.busy, onclick: () => { t.list = t.list.filter(x => x !== th); if (!t.list.length) t.list.push(newThread()); if (t.active === th.id) t.active = t.list[0].id; persist(); render(); } }, '×'))),
    h('button', { class: 'new', disabled: S.busy, onclick: () => { const n = newThread(); t.list.push(n); t.active = n.id; render(); V.ta.focus(); } }, '+ New'));
  V.off.hidden = !S.off; V.off.replaceChildren(h('b', null, 'The agent is off here.'), S.off || '');
  const th = t.list.find(x => x.id === t.active);
  const items = [];
  if (th && th.recorded) items.push(h('div', { class: 'recorded' }, 'Recorded with this preset. Its steps ran against this lab when the preset loaded, so the results are real; the answers were written then. + New starts a live thread.'));
  if (!th || !th.turns.length) {
    const sug = (App.preset.suggestions || []).concat(['Summarise this lab: what is settled, what is open, and what waits for me', 'Pin a widget that shows questions by state']).slice(0, 6);
    items.push(h('div', null, h('p', { class: 'empty', style: { marginBottom: '10px' } }, 'Ask for a change and the agent reads and writes the lab, drives the workbench and pins widgets. It works through one tool, ', h('b', null, 'eval'), ', with the API in the Reference.'),
      h('div', { class: 'sugg' }, sug.map(s => h('button', { disabled: !!S.off, onclick: () => send(s) }, s)))));
  }
  if (th) th.turns.forEach(u => {
    if (u.role === 'user') { items.push(h('div', { class: 'msg user' }, h('div', { class: 'whohd' }, 'You'), h('div', { class: 'body' }, u.text))); return; }
    const m = h('div', { class: 'msg bot' + (u.error ? ' error' : '') }, h('div', { class: 'whohd' }, 'Agent', u.pending ? h('span', { class: 'thinking' }, u.steps.some(s => s.running) ? 'Working' : 'Thinking') : null));
    (u.steps || []).forEach((s, i) => m.append(stepEl(u, s, i)));
    if (u.text) m.append(h('div', { class: 'answer', html: md(u.text) }));
    if (u.note) m.append(h('div', { class: 'note' }, u.note));
    items.push(m);
  });
  const atBottom = V.log.scrollHeight - V.log.scrollTop - V.log.clientHeight < 40;
  V.log.replaceChildren(...items);
  if (atBottom || S.busy) V.log.scrollTop = V.log.scrollHeight;
  renderMeta();
}
function stepEl(turn, s, i) {
  const cls = 'step' + (s.asking ? ' ask' : s.running ? ' run' : '') + (s.error ? ' err' : '') + (s.reverted ? ' reverted' : '');
  const d = h('details', { class: cls, open: s.asking ? true : null },
    h('summary', null, h('span', { class: 'dot' }), h('span', { class: 'nm' }, 'eval'), h('span', { class: 'first' }, String(s.code).split('\n').find(l => l.trim()) || ''), h('span', { class: 'ms' }, s.asking ? 'waiting for you' : s.running ? '…' : s.ms + ' ms')),
    h('div', { class: 'tb' }, h('pre', { class: 'src', html: hl(s.code) }),
      s.asking ? h('div', { class: 'actions' }, h('button', { class: 'btn primary sm', onclick: () => s.resolve && s.resolve(true) }, 'Run this step'), h('button', { class: 'btn sm', onclick: () => s.resolve && s.resolve(false) }, 'Decline')) : null,
      s.result != null ? h('pre', { class: 'res' + (s.error ? ' bad' : '') }, s.result) : null,
      s.changed && !s.reverted && s.snapshot ? h('div', null, h('button', { class: 'linkbtn', onclick: () => revert(turn, i) }, 'revert the lab to before this step')) : null));
  return d;
}

window.GroveAgent = { mount, loadPreset, runEval, prefill(q) { S.prefill = q; if (S.composer) { S.composer.value = q; S.composer.focus(); } }, send, instructions, context, state: S };
})();
