/* The page: the agent's prompt, the tile that shows a plan, and what a person can do. Every tile reads and changes the
   plan through the same members as the agent. The parts that any workbench can use are in dock.js, shell.js, panel.js. */
(function () {
'use strict';
const { toText } = Workbench, { h, icon, yamlBlock, store, NAMES } = UI, { createShell, toggle } = Shell, { editorTile, paramsTile, docsTile, consoleTile, createAgent } = Panel;

let shell = null, drawn = null, agent = null, rehearsal = null, playing = 0;
const { bench, scope, st, arrange, evaluate } = PlanBench.createPlanBench({ pace: 250, changed: () => show(), ask: (question, fields) => agent.ask(question, fields) });
const api = bench.api;
NAMES.add('bench'); NAMES.add('plan'); NAMES.add('step');

/* The examples here must not be solutions of test/scenarios.js: node test/agent.js --prove looks for that. */
const RULES = () => `You work in a page for release plans. The person sees the plan as text, as steps and as a rehearsal. A plan is a JavaScript file, plan.js:

${PlanBench.DEFAULT}
You act with one tool, run_js: the body of an async function with bench, plan, step, param and fragment in scope.
${bench.index()}
(* changes something. bench.help('files.edit') has the details of a name.)

- Steps deploy services, and some services are stateful. Ask bench.steps(), do not guess: return bench.steps().deploying('api').without('smoke')
- To change the plan, edit plan.js and run it: bench.files.edit('plan.js', "pg_dump shop", "pg_dump --clean shop"); return bench.run()
- If what the person wants is already there, say so, name what shows it, and stop.
- If a value only the person can know is missing, use bench.ask().
- Every fact in your answer comes from a result of this conversation. A rehearsal is simulated: say so.
- Answer in a few short sentences.`;
const now = () => toText({ problem: st.problem || 'none', params: api.params.current, steps: st.ir ? st.ir.steps.map(s => s.id) : [], openTiles: st.layout.open });

agent = createAgent({ bench, scope, system: RULES, context: now, placeholder: 'Ask about the plan, or ask for a change', hello: {
  title: 'Ask about this release', text: 'The agent reads and changes the plan with the same functions as you. You see each piece of code it runs.',
  examples: ['What does this plan deploy, and in which order?', 'What happens if the smoke test fails?', 'Show me the documentation next to the text'] } });

/* ---- what a person can do ---- */
let auto = store.get('auto', true), soon = 0;
const write = text => { st.files['plan.js'] = text; clearTimeout(soon); if (auto) soon = setTimeout(() => api.run(), 500); };
const rehearse = async () => { playing++; rehearsal = null; show(); try { const plan = st.ir, r = await api.rehearse(); if (plan === st.ir) rehearsal = { plan, r }; } finally { playing--; show(); } };
const actions = {
  run: { title: 'Run', desc: 'Read plan.js again', key: 'Mod+Enter', icon: 'play', primary: true, run: () => { clearTimeout(soon); api.run(); } },
  rehearse: { title: 'Rehearse', desc: 'Play the plan with simulated readings', key: 'Alt+R', off: () => !st.ir || playing > 0, run: rehearse },
};
const status = () => st.problem ? { level: 'err', text: '1 problem', note: st.problem, tile: 'editor' } : playing ? { level: 'run', text: 'Rehearsing…', tile: 'steps' } : { level: 'ok', text: `${st.ir.steps.length} step${st.ir.steps.length === 1 ? '' : 's'}`, tile: 'steps' };

/* ---- the tiles ---- */
const stepsTile = { title: 'Steps', icon: 'list', desc: 'The plan, in the order it runs', create() {}, draw(t) {
  const what = s => [...s.runs, ...s.deploys.map(d => 'deploys ' + d.id + (s.scale ? ' × ' + s.scale : ''))].join(', ');
  const r = rehearsal && rehearsal.plan === st.ir ? rehearsal.r : null;
  t.replaceChildren(h('ol', { class: 'steps' }, api.steps().rows().map(s => h('li', { class: st.done.includes(s.id) ? 'done' : '' }, h('span', { class: 'no' }, st.done.includes(s.id) ? '✓' : s.n),
    h('span', { class: 'sx' }, h('span', { class: 'stt' }, s.id), h('span', { class: 'sm' }, h('code', null, what(s)), s.deploys.some(d => d.stateful) ? h('span', { class: 'chip r' }, 'stateful') : null, s.checks.length ? s.checks.map(c => h('span', { class: 'chip b' }, c)) : 'no checks'))))),
    h('div', { class: 'arow' }, h('button', { class: 'btn', type: 'button', disabled: playing > 0 || !st.ir, onclick: rehearse }, icon('play'), 'Rehearse')), r ? yamlBlock(toText(r)) : '');
} };
const tiles = {
  editor: editorTile({ title: 'plan.js', text: () => st.files['plan.js'], write, problem: () => st.problem }),
  steps: stepsTile,
  params: paramsTile({ defs: () => st.defs, values: () => api.params.current, set: v => api.params.set(v) }),
  docs: docsTile(bench),
  console: consoleTile(evaluate, "return bench.steps().without('backup')"),
  agent: agent.tile,
};

/* ---- the frame ---- */
function show() {
  if (!shell) return;
  store.set('layouts', Object.fromEntries(Object.entries(st.layouts).filter(([, l]) => l.own)));
  if (st.layout.tree !== drawn) { store.set('layout', drawn = st.layout.tree); shell.draw(drawn); } else shell.refresh();
}
Object.assign(st.layouts, store.get('layouts', {}));
try { const last = store.get('layout', null); if (last) arrange(last); } catch (e) { console.warn('the layout of the last visit is not usable:', e.message); }
shell = createShell({
  top: document.getElementById('top'), dock: document.getElementById('dock'), brand: ['plans', 'bench'], tiles, actions, status,
  controls: [toggle('Run as I type', auto, on => { store.set('auto', auto = on); if (on) api.run(); })],
  layouts: { all: () => st.layouts, use: name => { arrange(st.layouts[name].tree); show(); }, save: name => api.layout.save(name) },
  arranged: tree => { arrange(tree); store.set('layout', drawn = st.layout.tree); },
});
show();

/* For test/agent.js, not for the agent. snapshot() is what a scenario's check gets as before. */
window.PAGE = { bench, st, evaluate, log: agent.log, get busy() { return agent.busy; }, get asking() { return agent.asking; },
  snapshot: () => ({ files: { ...st.files }, params: { ...st.ir.params } }) };
})();
