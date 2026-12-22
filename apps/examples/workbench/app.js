/* The page: the agent's prompt, and the tiles that show a plan. Every tile reads and changes the plan through the
   same members as the agent. The tiles that any workbench can use are in panel.js. */
(function () {
'use strict';
const { toText } = Workbench, { el, button, paramsTile, docsTile, consoleTile, createAgent } = Panel;

let dock = null, drawn = null, agent = null;
const { bench, scope, st, evaluate } = PlanBench.createPlanBench({
  pace: 250,
  changed: () => { if (!dock) return; if (st.layout.tree !== drawn) dock.draw(drawn = st.layout.tree); dock.refresh(); },
  ask: (question, fields) => agent.ask(question, fields),
});
const api = bench.api;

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

agent = createAgent({ bench, scope, system: RULES, context: now, placeholder: 'Ask about the plan, or ask for a change' });
const tiles = {
  editor: { title: 'plan.js', create(t) {
    const area = el('textarea', { className: 'code', spellcheck: false, ariaLabel: 'plan.js' }), msg = el('span', { className: 'bad grow' });
    t.append(area, el('div', { className: 'line' }, msg, button('Run', () => { st.files['plan.js'] = area.value; api.run(); })));
    t.sync = () => { if (document.activeElement !== area) area.value = st.files['plan.js']; msg.textContent = st.problem || ''; };
  }, draw: t => t.sync() },
  steps: { title: 'Steps', create() {}, draw(t) {
    const what = s => [...s.runs, ...s.deploys.map(d => 'deploys ' + d.id + (d.stateful ? ' (stateful)' : '') + (s.scale ? ' × ' + s.scale : ''))].join(', ');
    t.replaceChildren(
      el('ol', { className: 'steps' }, ...api.steps().rows().map(s => el('li', { className: st.done.includes(s.id) ? 'done' : '' }, el('b', { textContent: s.id }), ' ', what(s),
        el('div', { className: 'mute', textContent: s.checks.length ? 'checks: ' + s.checks.join(', ') : 'no checks' })))),
      el('div', { className: 'line' }, button('Rehearse', async () => { const r = await api.rehearse(); t.append(el('pre', { textContent: toText(r) })); }, true)));
  } },
  params: paramsTile({ defs: () => st.defs, values: () => api.params.current, set: v => api.params.set(v) }),
  docs: docsTile(bench),
  console: consoleTile(evaluate, "return bench.steps().without('backup')"),
  agent: agent.tile,
};

dock = createDock(document.getElementById('dock'), tiles);
dock.draw(drawn = st.layout.tree);
/* For test/agent.js, not for the agent. snapshot() is what a scenario's check gets as before. */
window.PAGE = { bench, st, evaluate, log: agent.log, get busy() { return agent.busy; }, get asking() { return agent.asking; },
  snapshot: () => ({ files: { ...st.files }, params: { ...st.ir.params } }) };
})();
