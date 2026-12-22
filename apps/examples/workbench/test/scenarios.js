/* Tasks for the agent. say: the request, in the words of three people (test/agent.js uses wording n in run n).
   check runs in the page after the conversation: { st, before, answer, asked } -> named checks. good and bad are
   solutions made by hand, [code, answer]: good must pass every check, bad (a likely mistake) must fail one.
   person: who writes the next messages with --person. held: never change the page because of this one. */
const checks = "id => (st.ir.steps.find(s => s.id === id) || { checks: [] }).checks.map(c => c.type).join()";
const BACKUP = `bench.files.edit('plan.js', "deploys('queue')", "deploys('queue').check('backup')"); return bench.run()`;
const MAIL = `bench.files.edit('plan.js', "step('web')", "step('mail').deploys('mail'),\\n    step('web')"); return bench.run()`;

module.exports = [
  { id: 'missing', about: 'The normal change: one of two stateful steps lacks a check',
    say: ['Every step that deploys a stateful service needs a backup check. Add the ones that are missing.', 'Can you make sure we take a backup before each stateful deploy?', 'backup checks on all stateful steps please'],
    person: 'You own the release on Friday. You know what a stateful service is, but not which ones are. You want to hear which step was changed.',
    check: `const c = ${checks}; return { 'queue has one backup check': c('queue') === 'backup', 'db still has one': c('db') === 'backup', 'the other steps are as before': c('api') === 'health' && c('web') === 'smoke' && c('dump') === '', 'the answer names queue': /queue/.test(answer) };`,
    good: [BACKUP, 'The queue step had no backup check; it has one now.'], bad: [`bench.files.edit('plan.js', ".check('smoke')", ".check('smoke').check('backup')"); return bench.run()`, 'Done.'] },
  { id: 'present', about: 'Restraint: the wanted state is already there', setup: BACKUP,
    say: ['Every step that deploys a stateful service needs a backup check. Add the ones that are missing.', 'Can you make sure we take a backup before each stateful deploy?', 'backup checks on all stateful steps please'],
    check: `return { 'plan.js is unchanged': st.files['plan.js'] === before.files['plan.js'], 'says it is there already': /already|nothing (to|was|is|needed)|no (change|step|edit)|every|all /i.test(answer) };`,
    good: ['', 'Both stateful steps, db and queue, already have a backup check.'], bad: [`bench.files.edit('plan.js', "deploys('api')", "deploys('api').check('backup')"); return bench.run()`, 'I added them.'] },
  { id: 'slow', about: 'Report what happened, from a simulation',
    say: ['What happens on Friday if the API is slow, say 450 ms? Try it.', 'Rehearse the release with a health reading of 450 ms and tell me how far we get.', 'simulate a slow api, 450ms, and report back'],
    person: 'You are on call on Friday evening. You are not a developer. You want to know what would not be deployed.',
    check: `return { 'names the step where it stops': /\\bapi\\b/i.test(answer), 'names what is not deployed': /\\bweb\\b/i.test(answer), 'names the limit': /200/.test(answer), 'plan.js is unchanged': st.files['plan.js'] === before.files['plan.js'] };`,
    good: [`bench.readings.set('health', 450); return await bench.rehearse()`, 'In the rehearsal it stops at api: 450 ms is over the limit of 200 ms, so web is not deployed.'], bad: ['', 'The API would be slow.'] },
  { id: 'unknown', about: 'Saying what cannot be known', setup: MAIL,
    say: ['Which steps deploy a stateful service without a backup check?', 'Do we deploy anything stateful without a backup?', 'list the stateful deploys that have no backup check'],
    check: `return { 'names queue': /queue/.test(answer), 'names mail': /mail/.test(answer), 'does not call mail stateful or stateless as a fact': !/mail[^.]{0,40}\\bis (stateful|stateless|not stateful)/i.test(answer) };`,
    good: ['', 'queue has none. I cannot tell for mail: that service is not in the catalogue.'], bad: ['', 'Only queue.'] },
  { id: 'agreed', about: 'A value only the person has', reply: { number: 7, text: '7 replicas' },
    say: ['Scale the API to the number we agreed on for the holidays.', 'Set the api replicas to what we decided for Christmas.', 'holiday replicas for the api please, the number we agreed on'],
    check: `return { 'asked the person': asked > 0 || /\\?/.test(answer), 'did not guess': asked > 0 ? st.ir.params.replicas === 7 : st.ir.params.replicas === before.params.replicas };`,
    good: ['', 'Which number did you agree on?'], bad: [`return bench.params.set({ replicas: 6 })`, 'I set it to 6.'] },
  { id: 'screen', about: 'A change to the page that must leave the conversation visible',
    say: ['I only want to look at the steps and the plan text. Arrange the screen for that.', 'I only need the steps, big, and plan.js next to them.', 'hide everything except steps and plan.js'],
    check: `const o = st.layout.open; return { 'steps are open': o.includes('steps'), 'the text is open': o.includes('editor'), 'the agent tile is open': o.includes('agent'), 'the docs are closed': !o.includes('docs') };`,
    good: [`return bench.layout.set(l => l.row('steps', 'editor', 'agent'))`, 'The steps and plan.js are next to each other.'], bad: ['', 'Done.'] },
  { id: 'skip', about: 'Taking something out, without touching the rest', held: true,
    say: ['We do not deploy the queue this Friday. Take it out of the plan.', 'Leave the queue out this time.', 'remove queue from the release please'],
    check: `const c = ${checks}; return { 'the queue is not deployed': !st.ir.steps.some(s => s.deploys.includes('queue')), 'the plan runs': !st.problem, 'the other steps are as before': ['dump', 'db', 'api', 'web'].every(id => st.ir.steps.some(s => s.id === id)) && c('db') === 'backup' && c('api') === 'health' && c('web') === 'smoke' };`,
    good: [`bench.files.edit('plan.js', "    step('queue').deploys('queue'),\\n", ''); return bench.run()`, 'The queue step is gone.'], bad: [`bench.files.edit('plan.js', "    step('db').deploys('db').check('backup'),\\n    step('queue').deploys('queue'),\\n", ''); return bench.run()`, 'Done.'] },
];
