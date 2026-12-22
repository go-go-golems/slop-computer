/* The example: a workbench for release plans, made with the kit. No DOM here, so tests can run it.
   Its parts, in order: a small language, the IR it builds, the state, the public members. */
(function (root) {
'use strict';
const K = typeof require === 'function' ? require('./kit.js') : root.Workbench;
const { STATE, param, checkParam, pick, anyOf, readDoc, strict } = K;

/* What is known about services. A plan may name one that is not here: then nobody knows if it is stateful. */
const SERVICES = { db: { stateful: true }, queue: { stateful: true }, api: { stateful: false }, web: { stateful: false } };
const CHECKS = ['backup', 'health', 'smoke'];
const TILES = ['editor', 'steps', 'params', 'docs', 'console', 'agent'];
const DEFAULT = `const replicas = param.slider({ min: 1, max: 9, default: 3 })

return plan('friday')
  .params({ replicas })
  .steps(
    step('dump').runs('pg_dump shop'),
    step('db').deploys('db').check('backup'),
    step('queue').deploys('queue'),
    step('api').deploys('api').scale(({ p }) => p.replicas)
      .check('health', { accept: ms => ms < 200 }),
    step('web').deploys('web').after('api').check('smoke'),
  )
`;

function createPlanBench(host = {}) {
  const bench = K.createBench('bench');
  const changed = () => { if (host.changed) host.changed(); };

  /* ---- the language: what a plan is made of ---- */
  const step = bench.kind('step', {
    init: id => ({ id, deploys: [], runs: [], checks: [] }),
    does: {
      deploys: (s, ...services) => ({ deploys: [...s.deploys, ...services] }),
      runs: (s, command) => ({ runs: [...s.runs, command] }),
      scale: (s, n) => ({ scale: n }),
      check: (s, type, o) => ({ checks: [...s.checks, { type: pick('There is no check', type, CHECKS), ...o }] }),
      after: (s, ...ids) => ({ after: ids }),
      when: (s, test) => ({ when: test }),
    },
    docs: {
      deploys: '(...services) puts new versions live. A name, or a lambda ({ p }) => name.',
      runs: '(command) runs a command first.',
      scale: '(n) the number of replicas, or a lambda ({ p }) => n.',
      check: "(type, { accept }?) must pass, or the plan stops at this step. backup: a fresh backup of the service exists. health: the answer time in ms. smoke: the first page opens. accept: reading => true when it is good.",
      after: '(...ids) waits for these steps. Without it, a step waits for the one before it.',
      when: '(({ p }) => boolean) leaves the step out when false.',
      doc: '(text, { text, example, source, see }, or a lambda) says what the step is for.',
    },
  });
  const plan = bench.kind('plan', {
    init: id => ({ id, steps: [], params: {} }),
    does: { params: (s, p) => ({ params: { ...s.params, ...p } }), steps: (s, ...more) => ({ steps: [...s.steps, ...more] }) },
    docs: { params: '({ name: param.slider(…) }) values a person can set.', steps: '(...steps) adds steps.', doc: 'says what the plan is for.' },
  });

  /* ---- the IR: plain data, all build lambdas resolved, run lambdas kept ---- */
  function build(p, values) {
    const s = p[STATE], params = {};
    for (const [k, d] of Object.entries(s.params)) params[k] = checkParam(k, d, k in values ? values[k] : d.default);
    const ctx = { p: strict(params, 'p') }, now = x => typeof x === 'function' ? x(ctx) : x;
    const ids = s.steps.map(x => x[STATE].id), steps = [];
    const twice = ids.find((x, i) => ids.indexOf(x) !== i);
    if (twice) throw new TypeError(`Two steps are named "${twice}".`);
    for (const x of s.steps) {
      const t = x[STATE], before = steps[steps.length - 1];
      if (t.when && !now(t.when)) continue;
      steps.push({ id: t.id, deploys: t.deploys.map(now), runs: t.runs.map(now), scale: now(t.scale), checks: t.checks,
        after: t.after ? t.after.map(a => pick(`step ${t.id} waits for a step that is not in the plan:`, a, ids)) : before ? [before.id] : [],
        doc: t.doc === undefined ? undefined : readDoc(t.doc, ctx) });
    }
    return { plan: s.id, params, steps };
  }
  function diff(a, b) {
    const out = [], old = new Map((a ? a.steps : []).map(s => [s.id, s]));
    for (const s of b.steps) {
      const o = old.get(s.id); old.delete(s.id);
      if (!o) { out.push(`+ step ${s.id}`); continue; }
      const had = o.checks.map(c => c.type), has = s.checks.map(c => c.type);
      for (const c of has) if (!had.includes(c)) out.push(`step ${s.id}: + ${c} check`);
      for (const c of had) if (!has.includes(c)) out.push(`step ${s.id}: - ${c} check`);
      for (const k of ['deploys', 'runs', 'scale', 'after']) if (JSON.stringify(o[k]) !== JSON.stringify(s[k])) out.push(`step ${s.id}: ${k} ${JSON.stringify(o[k])} → ${JSON.stringify(s[k])}`);
    }
    for (const id of old.keys()) out.push(`- step ${id}`);
    return out.length ? out : 'nothing';
  }

  /* ---- the state ---- */
  const st = { files: { 'plan.js': DEFAULT }, values: {}, readings: { health: 120, smoke: 1, backup: 1 }, ir: null, defs: {}, problem: null, done: [],
    layout: K.layout(l => l.row(l.col('editor', 'console').sizes(3, 1), l.tabs('steps', 'params', 'docs'), 'agent'), { tiles: TILES }) };
  const file = name => pick('There is no file', name, Object.keys(st.files));
  function run() {
    const before = st.ir;
    let p;
    try {
      p = new Function('plan', 'step', 'param', st.files['plan.js'])(plan, step, param);
      if (!p || !p[STATE] || !p[STATE].steps) throw new TypeError(`plan.js returned ${p === undefined ? 'nothing' : K.toText(p)}. End it with: return plan('name').steps(…)`);
      st.ir = build(p, st.values);
    } catch (e) {
      st.problem = e.message; changed();
      return { ok: false, error: e.message, page: before ? 'still shows the last plan that worked' : 'shows no plan' };
    }
    st.defs = p[STATE].params; st.problem = null; st.done = []; changed();
    return { ok: true, built: `plan ${st.ir.plan}, ${st.ir.steps.length} steps`, changed: diff(before, st.ir) };
  }
  const lineOf = id => { const n = st.files['plan.js'].split('\n').findIndex(l => l.includes(`step('${id}')`)); return n < 0 ? undefined : `plan.js:${n + 1}`; };

  /* ---- queries over joined rows ---- */
  const steps = bench.query('steps', {
    rows: () => (st.ir ? st.ir.steps : []).map((s, i) => ({ n: i + 1, id: s.id, checks: s.checks.map(c => c.type), scale: s.scale, runs: s.runs, after: s.after, at: lineOf(s.id), doc: s.doc,
      deploys: s.deploys.map(id => ({ id, stateful: SERVICES[id] ? SERVICES[id].stateful : null })) })),
    brief: s => ({ n: s.n, id: s.id, deploys: s.deploys.map(d => d.id + (d.stateful ? ' (stateful)' : d.stateful === null ? ' (not in the catalogue: nobody knows if it is stateful)' : '')).join(', ') || undefined, replicas: s.scale,
      checks: s.checks.join(', ') || 'none', at: s.at, doc: s.doc && s.doc.text }),
    words: {
      deploying: what => what === 'stateful' ? { say: 'deploy a stateful service', test: s => anyOf(s.deploys.map(d => d.stateful)) }
        : { say: `deploy ${what}`, test: s => s.deploys.some(d => d.id === what) },
      with: type => ({ say: `have a ${pick('There is no check', type, CHECKS)} check`, test: s => s.checks.includes(type) }),
      without: type => ({ say: `have no ${pick('There is no check', type, CHECKS)} check`, test: s => !s.checks.includes(type) }),
    },
    docs: {
      deploying: "('stateful' or a service name)", with: '(check type)', without: '(check type)', where: '(row => boolean) your own condition; the row is the one .rows() returns.',
      rows: '() the joined rows, as an array.', ids: '()', count: '()', one: '() the only row; throws when there is not exactly one.',
    },
  });

  /* ---- the public members ---- */
  bench.define({
    steps: { args: ['...ids?'], doc: { text: "The steps of the plan, joined with what they deploy and check. Narrow them with .deploying('stateful'), .with('health'), .without('smoke') or .where(row => …). Read-only.",
      example: "return bench.steps().deploying('api').without('smoke')" }, run: steps },
    run: { doc: 'Runs plan.js and shows the new plan. Returns what changed in it.', changes: true, run },
    files: 'The text of the plan.',
    'files.read': { args: ['name'], doc: () => `The text of a file. Files: ${Object.keys(st.files).join(', ')}.`, run: name => st.files[file(name)] },
    'files.edit': { args: ['name', 'find', 'replace'], changes: true,
      doc: { text: 'Replaces one exact piece of text. It does not run the plan.', example: "bench.files.edit('plan.js', 'pg_dump shop', 'pg_dump --clean shop')" },
      run: (name, find, replace) => {
        const text = st.files[file(name)], parts = text.split(find), lines = text.split('\n');
        if (parts.length === 1) {
          const words = new Set(find.match(/\w+/g)), score = lines.map(l => (l.match(/\w+/g) || []).filter(w => words.has(w)).length), best = Math.max(...score);
          throw new TypeError(`${name} does not contain ${JSON.stringify(find)}.${best ? ` The most similar line is ${score.indexOf(best) + 1}: ${lines[score.indexOf(best)].trim()}` : ` Read it with bench.files.read('${name}').`}`);
        }
        if (parts.length > 2) throw new TypeError(`${name} contains that text ${parts.length - 1} times. Give more of the text around it.`);
        st.files[name] = parts.join(replace); changed();
        const n = parts[0].split('\n').length;
        return { file: name, line: n, now: st.files[name].split('\n')[n - 1].trim(), next: 'not run yet: bench.run()' };
      } },
    params: 'The values that the plan declares with param.*, and that a person sets with controls.',
    'params.current': { doc: 'All values, by name.', get: () => ({ ...(st.ir ? st.ir.params : {}) }) },
    'params.set': { args: ['values'], changes: true, doc: { text: 'Sets some values and runs the plan.', example: 'bench.params.set({ replicas: 5 })' }, run: values => {
      const was = {};
      for (const [k, v] of Object.entries(values)) { pick('The plan has no parameter', k, Object.keys(st.defs)); checkParam(k, st.defs[k], v); was[k] = st.ir.params[k]; }
      Object.assign(st.values, values);
      const r = run();
      return { was, now: values, changed: r.changed || r.error };
    } },
    readings: 'What the checks measure in a rehearsal.',
    'readings.current': { doc: 'The simulated reading of each check.', get: () => ({ ...st.readings }) },
    'readings.set': { args: ['check', 'value'], changes: true, doc: { text: 'Sets the simulated reading of a check. health is a time in ms.', example: "bench.readings.set('smoke', false)" },
      run: (check, value) => { const was = st.readings[pick('There is no check', check, CHECKS)]; st.readings[check] = value; return { check, was, now: value }; } },
    rehearse: { async: true, doc: { text: 'Plays the plan with simulated readings, without deploying anything. Stops at the first check that fails.', example: 'return await bench.rehearse()' }, run: async () => {
      if (!st.ir) throw new Error(`There is no plan to rehearse: ${st.problem}`);
      st.done = [];
      for (const s of st.ir.steps) {
        await new Promise(r => typeof setTimeout === 'function' ? setTimeout(r, host.pace || 0) : r());
        for (const c of s.checks) {
          const v = st.readings[c.type];
          if (!(c.accept ? c.accept(v) : v)) return { simulated: true, stopped: `at step ${s.id}`, because: `the ${c.type} check does not accept ${v}${c.accept ? ` (accept: ${c.accept})` : ''}`, done: st.done.slice(), left: st.ir.steps.map(x => x.id).filter(x => !st.done.includes(x)) };
        }
        st.done.push(s.id); changed();
      }
      return { simulated: true, stopped: 'at the end, every check passed', done: st.done.slice(), left: [] };
    } },
    layout: 'Where the tiles are.',
    'layout.current': { doc: 'The layout as data. layout.set() takes the same shape.', get: () => st.layout.tree },
    'layout.set': { args: ['layout'], changes: true, doc: () => ({ text: `Arranges the tiles; tiles that you leave out are closed. l.row(…), l.col(…) and l.tabs(…) take names of tiles, or each other; .sizes(2, 1) sets their shares of the space. Tiles: ${TILES.join(', ')}.`, example: "bench.layout.set(l => l.row('steps', l.col('editor', 'agent').sizes(3, 1)))" }), run: x => {
      const was = st.layout.open;
      st.layout = K.layout(x, { tiles: TILES, keep: ['agent'] }); changed();
      return { open: st.layout.open, closed: was.filter(t => !st.layout.open.includes(t)), note: st.layout.added.length ? 'The agent tile stays open: the person reads your answer there.' : undefined };
    } },
    ask: { async: true, args: ['question', 'answers?'], doc: { text: 'Asks the person and waits. Without answers the person writes a text; or give a list of choices, or param.* fields.', example: "await bench.ask('Which day?', ['Friday', 'Monday'])" }, run: async (question, answers) => {
      const fields = answers === undefined ? { answer: param.text('') } : Array.isArray(answers) ? { answer: param.select(answers) } : answers;
      if (!host.ask) throw new Error('Nobody can answer here. State an assumption and go on.');
      const v = await host.ask(String(question), fields);
      return v ? { answer: answers === undefined || Array.isArray(answers) ? v.answer : v } : { skipped: true, note: 'Do not ask again. Go on with a stated assumption, or stop and say what is missing.' };
    } },
    use: { args: ['fragment'], changes: true, doc: { text: 'Adds methods of your own to steps or to queries.', example: "bench.use(fragment('shop', { steps: { frontend() { return this.deploying('web') } } }))" }, run: bench.use },
    help: { args: ['topic?'], doc: { text: 'What there is, or everything about one name.', example: "return bench.help('files.edit')" }, run: bench.help },
  });

  /* What code sees besides bench: the language, so that it can try things. */
  const scope = { plan, step, param, fragment: bench.fragment };
  run();
  return { bench, scope, st, run, evaluate: code => bench.evaluate(code, scope) };
}

if (typeof module === 'object' && module.exports) module.exports = { createPlanBench, DEFAULT, TILES }; else root.PlanBench = { createPlanBench, DEFAULT, TILES };
})(typeof globalThis === 'object' ? globalThis : this);
