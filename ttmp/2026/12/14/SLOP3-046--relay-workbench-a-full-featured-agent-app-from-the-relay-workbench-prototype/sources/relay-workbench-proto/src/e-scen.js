/* ---------- sample data ---------- */
const ROWS = [
  { month: '2026-07', revenue: 182000, cost: 121000 }, { month: '2026-08', revenue: 194500, cost: 125300 },
  { month: '2026-09', revenue: 201200, cost: 131900 }, { month: '2026-10', revenue: 219800, cost: 134400 },
  { month: '2026-11', revenue: 236100, cost: 140700 }];
const SOURCES = [
  { title: 'Operational transforms in practice', domain: 'notes.example.com', url: 'https://notes.example.com/ot-in-practice' },
  { title: 'CRDTs for local-first apps', domain: 'localfirst.example.org', url: 'https://localfirst.example.org/crdts' },
  { title: "Last-write-wins is fine, until it isn't", domain: 'blog.example.net', url: 'https://blog.example.net/lww' }];

const MORT1 = `// Mortgage calculator · v1
// Written in the eval() grammar: params, value lambdas, ui builders.

const principal = param.slider('principal', { min: 50_000, max: 1_000_000, step: 5_000, value: 400_000 })
const rate = param.slider('rate', { min: 0.5, max: 10, step: 0.05, value: 6.25 }).unit('%')
const years = param.select('years', [10, 15, 20, 30]).value(30)

const monthly = $ => {
  const r = $.rate / 100 / 12, n = $.years * 12
  return $.principal * r / (1 - (1 + r) ** -n)
}

const schedule = $ => {
  const r = $.rate / 100 / 12, pay = monthly($)
  let balance = $.principal
  return Array.from({ length: $.years }, (_, y) => {
    let principal = 0, interest = 0
    for (let m = 0; m < 12; m++) {
      const i = balance * r
      principal += pay - i
      interest += i
      balance -= pay - i
    }
    return { year: y + 1, principal, interest, balance }
  })
}

export default ui.stack(
  ui.h1('Mortgage calculator'),
  ui.controls(principal, rate, years),
  ui.row(
    ui.stat('Monthly payment', monthly),
    ui.stat('Total interest', $ => monthly($) * $.years * 12 - $.principal),
    ui.stat('Paid off in', $ => \`\${$.years} yr\`),
  ),
  ui.bars(schedule)
    .x('year')
    .y('principal', 'interest')
    .label(r => r.balance)
    .title('Paid each year'),
)`;
const MORT2 = `// Mortgage calculator · v2
// Written in the eval() grammar: params, value lambdas, ui builders.

const usd = { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }
const principal = param.slider('principal', { min: 50_000, max: 1_000_000, step: 5_000, value: 400_000 }).format(usd)
const rate = param.slider('rate', { min: 0.5, max: 12, step: 0.05, value: 6.25 }).unit('%')
const years = param.select('years', [10, 15, 20, 30]).value(30)
const extra = param.slider('extra', { min: 0, max: 2_000, step: 50, value: 0 }).format(usd)

const monthly = $ => {
  const r = $.rate / 100 / 12, n = $.years * 12
  return $.principal * r / (1 - (1 + r) ** -n)
}

const schedule = $ => {
  const r = $.rate / 100 / 12, pay = monthly($) + $.extra
  let balance = $.principal
  const rows = []
  for (let y = 0; y < $.years && balance > 0; y++) {
    let principal = 0, interest = 0
    for (let m = 0; m < 12 && balance > 0; m++) {
      const i = balance * r
      const p = Math.min(pay - i, balance)
      principal += p
      interest += i
      balance -= p
    }
    rows.push({ year: y + 1, principal, interest, balance })
  }
  return rows
}

export default ui.stack(
  ui.h1('Mortgage calculator'),
  ui.controls(principal, rate, years, extra),
  ui.row(
    ui.stat('Monthly payment', $ => monthly($) + $.extra).format(usd),
    ui.stat('Total interest', $ => schedule($).reduce((s, r) => s + r.interest, 0)).format(usd),
    ui.stat('Paid off in', $ => \`\${schedule($).length} yr\`),
  ),
  ui.bars(schedule)
    .x('year')
    .y('principal', 'interest')
    .label(r => r.balance)
    .format(usd)
    .title('Paid each year'),
)`;
const DASH = `// Project health · v1
fragment('staleness', {
  on: 'env.object',
  attrs: { staleDays: { get: o => Math.floor((Date.now() - o.updatedAt) / 864e5) } },
})

const projects = await env.projects.list()

const health = dag('health')
  .input('project', param.select('project', projects.map(p => p.name)).value('Q1 launch'))
  .input('window', param.slider('window', { min: 7, max: 90, step: 7, value: 30 }).unit('days'))
  .node('objects', async ({ project }) => env.library.where({ project }).all())
    .cache({ ttl: '2m' })
  .node('stale', ({ objects, window }) => objects.filter(o => o.staleDays > window))
  .node('byType', ({ objects, stale }) => ['doc', 'artifact', 'chat'].map(type => ({
    type,
    active: objects.filter(o => o.type === type).length,
    idle: stale.filter(o => o.type === type).length,
  })))
  .node('score', ({ objects, stale }) => 1 - stale.length / objects.length)

export default ui.stack(
  ui.h1('Project health'),
  ui.controls(health.inputs),
  ui.row(
    ui.stat('Objects', $ => $.health.objects.length),
    ui.stat('Idle', $ => $.health.stale.length),
    ui.stat('Health', $ => \`\${Math.round($.health.score * 100)}%\`),
  ),
  ui.bars(live($ => $.health.byType)).x('type').y('active', 'idle').title('Objects by type'),
  ui.table(live($ => $.health.stale))
    .columns(c => [c.title, c.type, c.owner, c.staleDays.label('Days idle')])
    .sort('staleDays', 'desc')
    .density('compact'),
)`;
const latest = kind => [...S.objs.values()].filter(o => o.type === 'artifact' && o.kind === kind).pop();
const chartW = () => ({ rows: ROWS, x: 'month', ys: ['revenue', 'cost'], labels: ['revenue', 'cost'] });

/* ---------- scenarios ---------- */
const SCENARIOS = [
  { id: 'quick', group: 'Basics', title: 'Quick answer', blurb: 'plain streamed markdown, no tools', prompt: "What's the difference between a tile and a tab here?",
    async run(a) {
      await a.say(a.pick([
        `A **tab** is one view: a transcript, an artifact, a doc, a widget, the library or the event log. A **tile** is a region of the dock that holds a strip of tabs and shows one of them at a time.

- Drag a tab onto another tile's strip to move it there.
- Drag it onto a tile's edge to split that tile and give the tab its own region.
- Drag the 1 px line between tiles to resize; double-click the line to even them out.

| You want to | Do this |
| --- | --- |
| Compare two chats | drop one chat's tab on the right edge of the other |
| Keep a widget in view | drag its ⠿ handle out of the chat |
| Start over | Layout ▾, then a preset |

Nothing here talks to a real model: \`mock-balanced\` replays a script, so every run is repeatable. Press **Regenerate** to see a second version of this answer.`,
        `Short version: a **tile** is a place, a **tab** is a thing in that place.

1. Tiles split the dock; each shows one tab at a time.
2. Tabs move between tiles by dragging, or split a tile when dropped on its edge.
3. Widgets, artifacts and docs from a chat can each become a tab.

This is version 2 of the reply. The ‹ › arrows under it switch between versions.`]));
    } },
  { id: 'think', group: 'Basics', title: 'Long reasoning', blurb: 'a long thinking stream, then a short answer', prompt: 'Should a widget keep its state when it moves from the chat to a tile?',
    async run(a) {
      await a.think(`The question is about identity. If a person drags the calculator out of the chat, they are moving the same object, not opening a copy. So the slider values should travel with it.

What could go wrong? Two copies on screen at once would drift apart the moment someone touches one. That argues for one location at a time: inline or in a tile, never both. The inline spot keeps a placeholder that says where the widget went and offers to bring it back.

Closing the tile should not destroy anything either. It should return the widget to the chat as it was. Nothing left the page, so this is cheap.

Edge case: the chat is cleared while the widget sits in a tile. The tile keeps working and the library still lists it, so it stays reachable.

Another: regenerating the message creates a new version. The widget belongs to the version that made it, so switching versions should switch widgets.

So: one object, one location, state travels, a placeholder stays inline, and closing the tile brings it home.`);
      await a.say(`Yes. Treat a widget as **one object with one location**:

- Dragging it out moves it; the chat keeps a placeholder with *show it* and *bring it back here*.
- The tile and the inline spot read the same state, so nothing resets.
- Closing the tile returns it to the chat unchanged.

Try it with the calculator in the **Inline widgets** scenario.`);
    } },
  { id: 'long', group: 'Basics', title: 'Long answer to stop', blurb: 'a slow, long stream for testing Stop and queued messages', prompt: 'Write a long changelog for this prototype.',
    async run(a) {
      await a.say(`## Changelog

### Workbench
- The dock holds any number of tiles. Each tile has a strip of tabs, and any tab can be dragged to another strip or to the edge of a tile to split it.
- The line between two tiles resizes them. Double-clicking it evens them out again.
- Four layout presets sit under **Layout ▾**: chat beside its work, the workbench, two transcripts, and everything in one tile.
- The command palette opens with Ctrl+K or ⌘K and reaches every scenario, view, layout, speed and open object.

### Transcripts
- Replies stream token by token, at the speed set in the header.
- Thinking streams into its own block, collapses when it ends, and says how long it took.
- Tool steps show their input as it is written, then a running timer, then the result. Failed steps keep their error open.
- **Stop** keeps everything that streamed so far and marks the reply as stopped.
- Typing while a reply streams queues your message. It runs as soon as the reply ends or is stopped.
- **Regenerate** adds a new version of a reply; ‹ › switches between versions.

### Generative UI
- Charts, stat rows, calculators and tables render inline with live controls.
- Any widget can be dragged out by its ⠿ handle into its own tile. The chat keeps a placeholder, and closing the tile brings the widget back.
- Forms pause the run until you answer. Choice buttons answer back into the chat.

### Artifacts and docs
- Artifacts build in a tile: the code streams first, the preview appears when the build ends. Later versions can be compared with **Diff**.
- Docs appear as an outline of pending sections, then fill one section at a time.

### Approvals
- Ask mode holds every tool step for **Run this step** or **Decline**. Read-only mode blocks every step that would edit something.
- Publishing, deleting and bulk changes pause on a confirmation card whatever the mode.

### Inspector
- **Events** shows the raw stream for any chat: message start, content blocks and their deltas, tool results, approvals, errors and usage. Click a row to read its JSON.

This list keeps going for a while on purpose, so there is time to press Stop or queue a follow-up. Try typing "now chart it" while it streams: it waits in the queue and runs next.`, { slow: 1.7 });
    } },

  { id: 'research', group: 'Tools', title: 'Search, read, cite', blurb: 'thinking between a search, parallel fetches and cited sources', prompt: 'Compare the three sync strategies for offline notes, with sources.',
    async run(a) {
      await a.think('Three candidates: last-write-wins, operational transforms and CRDTs. I need sources on how often each loses edits and what each costs to build. Search first, then read the most specific results.');
      await a.tool({ name: 'web_search', lang: 'text', input: 'offline note sync strategy conflict rate', ms: 900, output: `results: 4
- title: Operational transforms in practice
  url: notes.example.com/ot-in-practice
- title: CRDTs for local-first apps
  url: localfirst.example.org/crdts
- title: Last-write-wins is fine, until it isn't
  url: blog.example.net/lww
- title: Field guide to sync conflicts
  url: docs.example.com/sync-field-guide` });
      await a.think('All four look relevant. Read them in parallel; the field guide is the broadest, so it matters most if it loads.');
      await a.tools([
        { name: 'fetch', lang: 'text', input: 'https://notes.example.com/ot-in-practice', ms: 1300, output: '200 · 18.4 KB · "Operational transforms in practice"' },
        { name: 'fetch', lang: 'text', input: 'https://localfirst.example.org/crdts', ms: 900, output: '200 · 22.1 KB · "CRDTs for local-first apps"' },
        { name: 'fetch', lang: 'text', input: 'https://blog.example.net/lww', ms: 700, output: '200 · 9.7 KB · "Last-write-wins is fine, until it isn\'t"' },
        { name: 'fetch', lang: 'text', input: 'https://docs.example.com/sync-field-guide', ms: 1600, err: true, output: '404 · not found · docs.example.com/sync-field-guide' }]);
      await a.think('The field guide returned 404. Three sources are enough to compare, and I will say the fourth did not load.');
      await a.say(`For notes that people edit on one device at a time, **last-write-wins** is the cheapest and loses little[^3]. Once two people edit the same note offline, it silently drops one side.

| Strategy | Loses edits | Build cost | Fits |
| --- | --- | --- | --- |
| Last-write-wins | when two devices edit one note | low | single-user notes[^3] |
| Operational transforms | rarely, needs a server to order edits | high | live co-editing with a server[^1] |
| CRDTs | no, merges on any device | medium, larger files | offline-first, peer to peer[^2] |

The fourth source, a field guide to sync conflicts, returned 404 and is not used. These sources are sample pages: the mock backend made them up.`);
      a.cites(SOURCES);
    } },
  { id: 'eval', group: 'Tools', title: 'eval() steps', blurb: 'the model writes JS against the workspace and reads YAML results', prompt: "Find chats I haven't opened in 90 days and group them by project.",
    async run(a) {
      await a.think('Query the library for chats with lastOpenedAt older than 90 days, count them, then group by project. Read only; nothing should change.');
      await a.tool({ name: 'eval', ms: 800, input: `const old = await env.library
  .where({ type: 'chat' })
  .where(o => o.lastOpenedAt < Date.now() - 90 * 864e5)
  .all()
return { count: old.length, sample: old.slice(0, 3).map(o => o.title) }`, output: `count: 43
sample:
  - Kickoff chat
  - Pricing brainstorm
  - Offsite logistics` });
      await a.tool({ name: 'eval', ms: 500, input: `const byProject = Object.groupBy(old, o => o.project?.name ?? 'No project')
return Object.entries(byProject)
  .map(([name, xs]) => ({ name, chats: xs.length }))
  .sort((a, b) => b.chats - a.chats)`, output: `- name: No project
  chats: 31
- name: Q1 launch
  chats: 7
- name: Docs site
  chats: 5` });
      await a.think('31 have no project. Titles that mention launch or pricing probably belong to Q1 launch; count them.');
      await a.tool({ name: 'eval', ms: 400, input: `const loose = byProject['No project']
const related = loose.filter(c => /launch|pricing/i.test(c.title))
return { related: related.length, rest: loose.length - related.length }`, output: `related: 12
rest: 19` });
      await a.say(`43 chats have not been opened in 90 days.

| Project | Chats |
| --- | --- |
| No project | 31 |
| Q1 launch | 7 |
| Docs site | 5 |

12 of the 31 without a project mention launch or pricing, so they probably belong in **Q1 launch**. These steps only read; nothing changed. The **Library cleanup** scenario shows the next step: a dry run, an approval card and an Undo.`);
    } },
  { id: 'fix', group: 'Tools', title: 'Failing step, then a fix', blurb: 'a diagnostic fails a step; the model reads it and retries', prompt: 'Chart revenue and margin from the sales table.',
    async run(a) {
      await a.tool({ name: 'eval', ms: 300, err: true, input: `const t = ui.table(rows).columns(c => [c.month, c.revnue, c.cost])
return t.build()`, output: `✖ Unknown column "revnue" at table.columns[1]. Did you mean "revenue"?
  Columns: month, revenue, cost` });
      await a.think('A typo in the column name, and the diagnostic names the fix. Retry with revenue, and work out margin per row while I am there.');
      await a.tool({ name: 'eval', ms: 500, input: `const margin = rows.map(r => ({ month: r.month, margin: 1 - r.cost / r.revenue }))
ui.chart(rows).line().x('month').y('revenue', 'cost').show()
return { ok: true, margin: margin.map(m => (m.margin * 100).toFixed(1) + '%') }`, output: `ok: true
margin: [33.5%, 35.6%, 34.4%, 38.9%, 40.4%]` });
      await a.widget('chart', chartW(), 'Revenue and cost by month');
      await a.say('Margin rose from **33.5%** in July to **40.4%** in November; September dipped as cost grew faster than revenue. The first step failed on a typo, and the error said which column it meant, so the retry needed no guess.');
    } },
  { id: 'ask', group: 'Tools', title: 'Approve each step', blurb: 'a write waits for Run this step or Decline', prompt: "Rename 'the assistant' to 'Ada' across the spec.",
    async run(a) {
      await a.think('Find every occurrence first, dry-run the patch, and only then commit. The commit changes the doc, so it waits for approval.');
      await a.tool({ name: 'eval', ms: 500, input: `return await doc.search('the assistant')`, output: `hits: 17
tabs: [Feature list, eval() API examples]` });
      await a.tool({ name: 'eval', ms: 700, input: `const patch = await doc.patch(p => {
  p.findAll('the assistant').replace('Ada', { except: ['code', 'link'] })
}, { dryRun: true })
return patch.summary()`, output: `replacements: 17
outside these sections: 0
code blocks touched: 0` });
      const r = await a.tool({ name: 'eval', ms: 600, writes: true, ask: true, blocked: 'patch.commit() edits the doc', input: 'return await patch.commit()', output: `committed: rev 14
changed: 17 blocks` });
      if (r.declined) await a.say("Left the doc as it was. The dry run above still shows the 17 replacements, so you can approve a narrower version, such as one tab at a time.");
      else if (r.readonly) await a.say('Read-only mode blocked the commit, so the doc is unchanged. Switch Mode to Auto or Ask and run this again.');
      else await a.say('Done: 17 replacements in rev 14, none inside code. The **revert** link under the step restores the doc to before it.');
    } },
  { id: 'parallel', group: 'Tools', title: 'Parallel tool calls', blurb: 'six calls at once, finishing out of order, one times out', prompt: 'Check the status of all six connectors.',
    async run(a) {
      const names = [['files', 900], ['calendar', 1500], ['repo', 600], ['chat', 2100], ['wiki', 1100], ['tracker', 2600]];
      const res = await a.tools(names.map(([n, ms]) => ({ name: 'eval', ms, err: n === 'tracker', fakeMs: n === 'tracker' ? 2000 : undefined, input: `return await connectors.ping('${n}')`,
        output: n === 'tracker' ? 'TimeoutError: no answer from tracker in 2.0 s' : `ok: true\nlatency: ${Math.round(ms / 7)} ms\nscopes: [read]` })));
      await a.say(`Five of six answered.

| Connector | Status | Latency |
| --- | --- | --- |
${names.map(([n, ms], i) => `| ${n} | ${res[i].error ? '**timed out**' : 'ok'} | ${res[i].error ? 'over 2 s' : Math.round(ms / 7) + ' ms'} |`).join('\n')}

The six calls started together and finished out of order; the event log shows each \`tool_result\` as it arrived.`);
    } },

  { id: 'widgets', group: 'Generative UI', title: 'Inline widgets', blurb: 'chart, stats and a live calculator you can drag out to a tile', prompt: 'Show revenue, the headline numbers and a mortgage calculator.',
    async run(a) {
      await a.say('Here are the numbers for July to November.');
      await a.widget('stats', { items: [{ l: 'Revenue, Nov', n: '$236k', d: '+7.4% on Oct' }, { l: 'Cost, Nov', n: '$141k', d: '+4.7% on Oct' }, { l: 'Margin, Nov', n: '40.4%', d: 'up from 33.5% in Jul' }] }, 'Headline numbers');
      await a.widget('chart', chartW(), 'Revenue and cost by month');
      await a.say('And a calculator whose sliders recompute as you move them:');
      await a.widget('calc', {}, 'Mortgage calculator');
      await a.say('Drag any widget by **⠿ drag out** into the dock, or press **↗ tile**. Its state comes along, the chat keeps a placeholder, and closing the tile brings it back.');
    } },
  { id: 'form', group: 'Generative UI', title: 'Ask with a form', blurb: 'the run pauses for a form, then uses your answers', prompt: 'Clean up old chats.',
    async run(a) {
      await a.say('Three choices first, then a dry run. Nothing changes yet.');
      const v = await a.form({ title: 'What should the cleanup cover?', submit: 'Preview cleanup', fields: [
        { k: 'scope', type: 'select', label: 'Scope', options: ['This project', 'All projects'], value: 'All projects' },
        { k: 'days', type: 'range', label: 'Untouched for at least', min: 30, max: 180, step: 15, value: 90, unit: ' days' },
        { k: 'action', type: 'select', label: 'Then', options: ['Archive them', 'Move them to a project', 'Only list them'], value: 'Archive them' },
        { k: 'archived', type: 'toggle', label: 'Include chats already archived', value: false }] });
      await a.think(`Scope ${v.scope}, at least ${v.days} days, action "${v.action}"${v.archived ? ', archived included' : ''}. Query with those filters and dry-run.`);
      const n = Math.round(43 * 90 / v.days * (v.scope === 'All projects' ? 1 : .4) * (v.archived ? 1.3 : 1));
      await a.tool({ name: 'eval', ms: 700, input: `const old = await env.library
  .where({ type: 'chat', project: ${v.scope === 'All projects' ? 'undefined' : 'current'}, archived: ${v.archived} })
  .where(o => o.lastOpenedAt < Date.now() - ${v.days} * 864e5)
  .all()
return env.tx(t => t.${v.action === 'Archive them' ? 'archive' : v.action === 'Only list them' ? 'list' : 'move'}(old), { dryRun: true }).summary()`, output: `matched: ${n}
would ${v.action === 'Archive them' ? 'archive' : v.action === 'Only list them' ? 'list' : 'move'}: ${n}
deletions: 0` });
      await a.say(`With your answers: **${n} chats** untouched for ${v.days}+ days in ${v.scope.toLowerCase()}, and the plan is to ${v.action.toLowerCase()}. This was a dry run, so nothing changed. The **Library cleanup** scenario carries on from here to an approval card.`);
    } },
  { id: 'choices', group: 'Generative UI', title: 'Pick an option', blurb: 'choice buttons that answer back into the chat', prompt: 'Summarize the spec for me.',
    async run(a) {
      await a.say('The spec describes a chat-first workspace: chats create objects (artifacts, docs, widgets), a library and projects lead back to them, and anything can be published with one control. Generative UI renders inline in three tiers, from catalog components to sandboxed HTML. How would you like it?');
      a.choices([{ label: 'Shorter', scen: 'followup' }, { label: 'More detail', scen: 'followup' }, { label: 'As a table', scen: 'followup' }]);
    } },
  { id: 'followup', hidden: true, group: 'Generative UI', title: 'Choice follow-up', blurb: '', prompt: 'Shorter',
    async run(a, o) {
      const p = (o.prompt || '').toLowerCase();
      if (p.includes('short')) await a.say('Chats make objects; the library brings you back to them; one control publishes them.');
      else if (p.includes('table')) await a.say(`| Part | What it does |
| --- | --- |
| Chat | where work starts; every reply can make objects |
| Library | every object, filtered and searched |
| Projects | instructions, files and memory for a group of chats |
| Generative UI | widgets inline, from typed components to sandboxed HTML |
| Publishing | private, people, org, link or web, from one control |`);
      else await a.say(`**Chats** are the input. Every reply can create objects: artifacts that open beside the chat, docs that fill section by section, and widgets that render inline and can move to their own tile.

**The library** lists every object with its provenance, so a chart leads back to the conversation that made it. **Projects** add instructions, files and memory to a group of chats.

**Generative UI** has three tiers: typed catalog components the app draws, declarative layouts from registered components, and open-ended HTML in a sandbox. **Publishing** is one control with five levels, and widening access always asks first.`);
    } },
  { id: 'pricing', group: 'Generative UI', title: 'Live parameters', blurb: 'a DAG-backed widget: plan and seats drive the total', prompt: 'Model team pricing with a seat slider.',
    async run(a) {
      await a.tool({ name: 'eval', ms: 600, input: `const pricing = dag('pricing')
  .input('plan', param.select('plan', ['Free', 'Pro', 'Team']).value('Pro'))
  .input('seats', param.slider('seats', { min: 1, max: 500, value: 25 }))
  .node('list', ({ plan, seats }) => ({ Free: 0, Pro: 20, Team: 30 })[plan] * seats)
  .node('discount', ({ seats }) => seats >= 100 ? 0.2 : seats >= 50 ? 0.1 : 0)
  .node('total', ({ list, discount }) => list * (1 - discount))
return pricing.inspect()`, output: `dag pricing · 5 nodes
  plan  ──┐
  seats ──┼──► list ─────┐
          └──► discount ─┴──► total
total: 500` });
      await a.widget('pricing', {}, 'Team pricing');
      await a.say('Each node recomputes only when an input it reads changes: moving **Seats** past 50 and 100 changes the discount, switching **Plan** changes the list price. The table under the controls is the graph with its live values.');
    } },

  { id: 'artifact', group: 'Artifacts and docs', title: 'Build an artifact', blurb: 'code streams into a tile, then the preview appears', prompt: 'Build a mortgage calculator app.',
    async run(a) {
      await a.think('A small app: three params, a monthly payment, total interest, and the yearly schedule as bars. Write it as an artifact so it opens beside the chat and keeps versions.');
      await a.say('Building it as an artifact. The code streams in the tile on the right; the preview appears when it is complete.');
      await a.artifact({ kind: 'mortgage', label: 'app', title: 'Mortgage calculator', code: MORT1, note: 'three params, payment and yearly schedule' });
      await a.say('v1 is ready. Move the sliders in the preview, or ask for changes and I will make a v2 you can compare with **Diff**.');
      a.choices([{ label: 'Make v2: rate to 12%, currency, extra payments', scen: 'artedit' }]);
    } },
  { id: 'artedit', group: 'Artifacts and docs', title: 'Edit the artifact (v2)', blurb: 'a targeted edit makes v2; compare versions with Diff', prompt: 'Let the rate go to 12%, show money as currency and add an extra-payment slider.',
    async run(a) {
      let art = latest('mortgage');
      if (!art) { await a.note('No calculator yet, so v1 is built first.'); art = await a.artifact({ kind: 'mortgage', label: 'app', title: 'Mortgage calculator', code: MORT1, note: 'three params, payment and yearly schedule', fast: true }); }
      await a.tool({ name: 'eval', ms: 500, input: `const art = await env.artifacts.get('${art.title}')
await art.edit(t => {
  t.find('param[name=rate]').max(12)
  t.findAll('stat, bars').format(usd)
  t.find('controls').append(param.slider('extra', { min: 0, max: 2_000, step: 50 }))
})`, output: `version: ${art.versions.length + 1}
changed: [rate.max, format × 4, controls +1]` });
      await a.artifact({ aid: art.id, kind: 'mortgage', label: 'app', title: art.title, code: MORT2, note: 'rate to 12%, currency, extra payments', props: { rateMax: 12, currency: true, extra: true } });
      await a.say(`v${art.versions.length} is ready: the rate goes to 12%, money shows as dollars, and **Extra each month** shortens the loan. Switch to **Diff** in the tile to see exactly what changed, or pick v1 to compare.`);
    } },
  { id: 'doc', group: 'Artifacts and docs', title: 'Write a long doc', blurb: 'outline first, then each section fills while you watch', prompt: 'Write the offline mode spec.',
    async run(a) {
      let d;
      await a.tool({ name: 'eval', ms: 300, input: `const spec = await env.docs.create({
  title: 'Offline mode spec',
  outline: ['Summary', 'Sync model', 'Edge cases', 'Rollout', 'Open questions'],
})`, output: `doc: Offline mode spec
pending: 5 sections`, during: async () => { d = await a.doc({ title: 'Offline mode spec', sections: [
        { h: 'Summary', intent: 'What ships and why' }, { h: 'Sync model', intent: 'Local queue, ordering, retries' }, { h: 'Edge cases', intent: 'Table: case, behaviour, owner' },
        { h: 'Rollout', intent: 'Phases and the gate between them' }, { h: 'Open questions', intent: 'What still needs a decision' }] }); } });
      const SEC = [
        ['Summary', `Offline mode keeps drafts, recents and starred items usable without a connection. Sends queue on the device and go out in order when the connection returns. Nothing is sent twice, and nothing is dropped without a visible error.`],
        ['Sync model', `Every change is an operation in a local queue, stamped with the device and a counter.

1. While offline, operations apply locally at once and wait in the queue.
2. On reconnect, the queue drains oldest first; the server acknowledges each one.
3. A rejected operation stays in the queue with its reason and a **Retry** control.

The queue survives a reload. It is capped at 500 operations; past that, new sends wait.`],
        ['Edge cases', `| Case | Behaviour | Owner |
| --- | --- | --- |
| Same note edited on two devices | both versions kept, newest shown, other one a click away | Dana |
| Send queued, then message deleted | the queued send is cancelled | Sam |
| Queue over 500 operations | new sends wait with a notice | Lee |
| Signed out while offline | queue kept, encrypted, sent after sign-in | Dana |`],
        ['Rollout', `1. **Internal.** Everyone on the team, queue limits logged.
2. **10% of teams.** Gate: fewer than 1 in 1,000 sends retried twice.
3. **Everyone.** Same gate, measured for two weeks.`],
        ['Open questions', `- [ ] Should drafts sync between a person's devices while both are offline?
- [ ] What does the queue show when the server rejects an edit for permissions?
- [x] Cap the queue: decided at 500 operations.`]];
      for (const [hd, body] of SEC) await a.tool({ name: 'eval', ms: 0, input: `await spec.pending('${hd}').fill(md\`…\`)`, output: () => `rev: ${d.rev}`, during: () => a.docWrite(d, hd, body) });
      await a.say('The spec has five sections. Every section was written into its own placeholder, so the outline was readable from the first second. Open it with the card above, or drag the card into the dock.');
    } },
  { id: 'conflict', group: 'Artifacts and docs', title: 'Edit with a conflict', blurb: 'a person edits the same list; the write stops, then rebases', prompt: "Add 'Lock a version while it is under review' to the Editing list.",
    async run(a) {
      let d = [...S.objs.values()].find(o => o.type === 'doc' && o.title === 'Feature list (excerpt)');
      if (!d) d = await a.doc({ title: 'Feature list (excerpt)', done: true, sections: [{ h: 'Artifacts · Editing', body: `- Version stepper, diff between any two versions, one-click restore.
- Select text or an element and an "Edit with AI" popover appears.
- People fix a cell, a slide title or a sentence themselves.
- Comments on any part of an artifact, which can be addressed to the assistant.
- Duplicate, remix, or save as a template.` }] });
      else a.showDoc(d);
      const sec = d.sections[0];
      await a.tool({ name: 'eval', ms: 500, input: `const s = await doc.section('Artifacts › Editing').read()`, output: `rev: ${d.rev}
items: ${sec.body.split('\n').length}` });
      await a.think('Read at this revision. Appending one item to the end of the list.');
      await a.wait(700);
      sec.body += '\n- Pin a version for review'; sec.marks.push({ text: 'Pin a version for review', cls: 'human', tag: 'Dana · just now' }); d.rev++; d.at = clock(); touch(d.id); emit('objs');
      a.event('doc_changed', { by: 'Dana', added: 'Pin a version for review', rev: d.rev }, 'doc', 'Dana edited the list · rev ' + d.rev);
      const before = d.rev - 1;
      await a.tool({ name: 'eval', ms: 400, err: true, input: `await s.list().append('Lock a version while it is under review')`, output: `✖ Conflict: list "Editing" changed after rev ${before} (Dana, ${clock()}: added "Pin a version for review").
  Their edit is kept. Retry with { onConflict: 'rebase' } to add yours on top, or 'ask' to show both.` });
      await a.think("Dana's edit is newer and close to mine. Keep it and add mine after it, rather than asking.");
      await a.tool({ name: 'eval', ms: 500, input: `await s.list().append('Lock a version while it is under review', { onConflict: 'rebase' })`, output: () => `rev: ${d.rev}\nkept: "Pin a version for review" (Dana)`, during: async () => {
        await a.docWrite(d, sec.h, '\n- Lock a version while it is under review', { append: true });
        sec.marks.push({ text: 'Lock a version while it is under review', cls: 'mine', tag: 'added by the agent' }); touch(d.id);
      } });
      await a.say("Added after Dana's new line. Her edit landed while I was writing, so the first append stopped instead of overwriting it; the retry rebased on top. Both lines are marked in the doc.");
    } },
  { id: 'dashboard', group: 'Artifacts and docs', title: 'Dashboard from data', blurb: 'a DAG over library data becomes an artifact', prompt: 'Build a project health dashboard.',
    async run(a) {
      await a.tool({ name: 'eval', ms: 700, input: `const health = dag('health')
  .input('project', 'Q1 launch').input('window', 30)
  .node('objects', async ({ project }) => env.library.where({ project }).all())
  .node('stale', ({ objects, window }) => objects.filter(o => o.staleDays > window))
return health.run()`, output: `objects: 9
stale: 5
score: 0.44` });
      await a.think('Five of nine idle in Q1 launch. Make the project and window controls, and show idle items by type plus the list.');
      await a.artifact({ kind: 'dashboard', label: 'dashboard', title: 'Project health', code: DASH, note: 'project and window are live controls' });
      await a.say('The dashboard is built on the same graph: change **Project** or **Window** and every number follows. The projects and items are sample data.');
    } },

  { id: 'cleanup', group: 'Environment', title: 'Library cleanup', blurb: 'dry run, approval card, commit, then Undo', prompt: "Archive chats I haven't touched in 90 days.",
    async run(a) {
      await a.tool({ name: 'eval', ms: 600, input: `const old = await env.library
  .where({ type: 'chat' })
  .where(o => o.lastOpenedAt < Date.now() - 90 * 864e5)
  .all()
const related = old.filter(c => !c.project && /launch|pricing/i.test(c.title))`, output: `old: 43
related: 12` });
      await a.tool({ name: 'eval', ms: 800, input: `const plan = await env.tx(async t => {
  await t.move(related, launch)
  await t.archive(old.filter(c => !related.includes(c)))
}, { dryRun: true })
plan.print()`, output: `move      12 chats → Q1 launch
archive   31 chats (restorable for 30 days)
0 deletions · 0 sharing changes` });
      const ok = await a.confirm({ title: 'Move 12 chats to Q1 launch and archive 31 more?', items: ['move · 12 chats → Q1 launch', 'archive · 31 chats, restorable for 30 days', '0 deletions · 0 sharing changes'], foot: 'This card appears whatever the mode: bulk changes always ask.', yes: 'Apply', no: 'Cancel' });
      if (!ok) { await a.say('Cancelled. Nothing moved and nothing was archived; the dry run above is still accurate.'); return; }
      const r = await a.tool({ name: 'eval', ms: 900, writes: true, blocked: 'plan.commit() moves and archives chats', input: 'return await plan.commit()', output: `receipt: tx_44
changes: 43` });
      if (r.error) { await a.say('Read-only mode blocked the commit, so nothing changed.'); return; }
      a.receipt('43 changes applied', 'tx_44 · 12 moved, 31 archived');
      await a.say('Done. **Undo** on the receipt reverses all 43 changes at once; archived chats also stay restorable for 30 days.');
    } },
  { id: 'publish', group: 'Environment', title: 'Publish with approval', blurb: 'widening access pauses on a confirmation card', prompt: 'Share the Q1 review with the org and publish it as a link.',
    async run(a) {
      await a.tool({ name: 'eval', ms: 500, input: `await review.share({ with: 'org', role: 'comment' })`, output: `shared: org
role: comment` });
      await a.tool({ name: 'eval', ms: 400, input: `const pending = await review.publish({ slug: 'q1-launch-review', mode: 'live' })`, output: `Pending { needs: 'confirmation' }
summary: Anyone with the link can read "Q1 launch review".` });
      const ok = await a.confirm({ title: 'Anyone with the link can read “Q1 launch review”.', items: ['link · relay.example/p/q1-launch-review', 'mode · live, follows every edit', 'undo · unpublish at any time'], yes: 'Publish', no: 'Keep it in the org' });
      if (!ok) { await a.say('Kept it inside the org. People in the org can comment; no public link exists.'); return; }
      await a.tool({ name: 'eval', ms: 500, input: 'const page = await pending.confirm()', output: `url: relay.example/p/q1-launch-review
mode: live` });
      await a.say('Published at **relay.example/p/q1-launch-review** (a sample address). It follows every edit to the doc; unpublishing takes effect at once.');
    } },

  { id: 'agents', group: 'Agents and failure', title: 'Subagents', blurb: 'three child transcripts run in parallel; open any as a tile', prompt: "Research three competitors' onboarding in parallel.",
    async run(a) {
      await a.think('Three independent questions, so three subagents, each with a short brief. Merge their answers into one table at the end.');
      await a.say('Starting three subagents. Each has its own transcript: press **Open**, or drag a row into the dock to watch it work.');
      const kids = await a.agents([
        { title: 'Northwind Notes onboarding', scen: 'sub', prompt: 'Northwind Notes', brief: 'How does Northwind Notes onboard a new team? Steps, time to first value, anything notable.' },
        { title: 'Fabrikam Docs onboarding', scen: 'sub', prompt: 'Fabrikam Docs', brief: 'How does Fabrikam Docs onboard a new team? Steps, time to first value, anything notable.' },
        { title: 'Contoso Chat onboarding', scen: 'sub', prompt: 'Contoso Chat', brief: 'How does Contoso Chat onboard a new team? Steps, time to first value, anything notable.' }]);
      await a.think('All three are back. Northwind is fastest, Contoso asks for the most before any value. Put it in one table.');
      await a.say(`| Product | Steps | First value | Notable |
| --- | --- | --- | --- |
| ${kids[0].title.replace(' onboarding', '')} | 3 | under 2 min | a template picker before sign-up |
| ${kids[1].title.replace(' onboarding', '')} | 5 | about 6 min | imports existing docs first |
| ${kids[2].title.replace(' onboarding', '')} | 7 | about 15 min | asks for the whole team up front |

The three products are fictional and so are the findings. Each subagent's transcript is in the sidebar under Chats.`);
    } },
  { id: 'sub', hidden: true, group: 'Agents and failure', title: 'Subagent', blurb: '', prompt: '',
    async run(a, o) {
      const n = o.prompt || 'the product', slug = n.toLowerCase().replace(/\s+/g, '');
      await a.think(`Find ${n}'s getting-started page, then count the steps to a first useful result.`);
      await a.tool({ name: 'web_search', lang: 'text', ms: 600 + slug.length * 40, input: `${n} onboarding getting started`, output: `results: 3
- ${slug}.example.com/start
- ${slug}.example.com/docs/teams
- review.example.org/${slug}` });
      await a.tool({ name: 'fetch', lang: 'text', ms: 800 + slug.length * 60, input: `https://${slug}.example.com/start`, output: `200 · ${(8 + slug.length / 2).toFixed(1)} KB` });
      await a.say(`${n}: the getting-started page walks a new team through ${3 + slug.length % 5} steps. Findings are sample data from a fictional site.`);
    } },
  { id: 'errors', group: 'Agents and failure', title: 'Errors and retries', blurb: 'a timeout, a rate limit with backoff, a dropped stream and Retry', prompt: 'Show me how failures look.',
    async run(a, o) {
      if (o.retry) {
        await a.think('The last attempt dropped mid-answer. Resume from the summary.');
        await a.say(`Here are the three failures, in full this time.

1. **Timeout.** A step that runs past 25 s is cut off and reported with the limit and a hint. The step stays open with its error.
2. **Rate limit.** A 429 is retried with backoff, and each wait is a visible note, not a silent pause.
3. **Dropped stream.** What streamed is kept, the reply is marked failed, and **Retry** asks again as a new version. You are reading that version now; the ‹ › arrows show the failed one.`);
        return;
      }
      await a.tool({ name: 'eval', ms: 1400, fakeMs: 25000, err: true, input: `for (const p of await env.library.all()) {
  await p.reindex()
}`, output: `TimeoutError: step exceeded 25 s
  at eval step 1 · the loop never yielded
  Return less, or split the work into batches.` });
      await a.think('The step timed out on the whole library. Do it in batches next time. Now a search, which may be rate limited.');
      await a.tool({ name: 'web_search', lang: 'text', ms: 400, err: true, input: 'sync conflict field guide', output: '429 rate_limited · retry after 2 s' });
      await a.note('Retrying in 2 s · attempt 2 of 3');
      await a.wait(2000);
      await a.tool({ name: 'web_search', lang: 'text', ms: 700, input: 'sync conflict field guide', output: `results: 2
- docs.example.com/sync-field-guide
- notes.example.com/conflicts` });
      await a.say('Here are the three failures as they look in a transcript. First, a timeout: the step above ran past 25 s and stayed open with its error. Second, a rate limit, retried after a visible wait. Third, a dropped stream, which happens');
      await a.wait(500);
      a.fail('Stream interrupted', 'The connection closed after 214 tokens. The text above is kept; Retry asks the mock model again as a new version of this reply.');
    } },
  { id: 'kitchen', group: 'Agents and failure', title: 'The whole tour', blurb: 'thinking, tools, a widget, an artifact, a doc and an approval in one run', prompt: 'Give me the whole tour.',
    async run(a) {
      await a.think('One of everything: a search, a chart, an artifact, a short doc, then an approval before publishing.');
      await a.tool({ name: 'web_search', lang: 'text', ms: 600, input: 'revenue by month', output: 'results: 1\n- internal: sales table, 5 rows' });
      await a.widget('chart', chartW(), 'Revenue and cost by month');
      await a.artifact({ kind: 'dashboard', label: 'dashboard', title: 'Project health', code: DASH, note: 'built during the tour', fast: true });
      const d = await a.doc({ title: 'Tour notes', sections: [{ h: 'What happened', intent: 'One line per step' }, { h: 'Next', intent: 'Two follow-ups' }] });
      await a.docWrite(d, 'What happened', '- Searched, charted revenue, built a dashboard.\n- Wrote these notes into placeholders.');
      await a.docWrite(d, 'Next', '- [ ] Share the dashboard with the team\n- [ ] Re-run with Ask mode on');
      const ok = await a.confirm({ title: 'Publish “Tour notes” to anyone with the link?', items: ['mode · snapshot', 'undo · unpublish at any time'], yes: 'Publish', no: 'Not now' });
      await a.say(ok ? 'Published, at a sample address. That is the whole tour: every part above can be dragged into the dock.' : 'Left unpublished. That is the whole tour: every part above can be dragged into the dock.');
    } },
  { id: 'vision', group: 'Images', title: 'Describe an image', blurb: 'attach any image, or use the sample; the mock reads real pixel statistics', prompt: "What's in this image?", attach: 'harbour',
    async run(a) {
      const im = a.images[0];
      if (!im) { await a.say('Attach an image with **+ Image**, paste one, or drop a file on the chat, then ask again.'); return; }
      const st = await analyzeImage(im);
      await a.think(`${a.images.length === 1 ? 'One image' : a.images.length + ' images'}, ${im.w} × ${im.h}, ${imgTokens(im)} input tokens. Read the pixels first: palette, brightness, contrast and how much detail. ${im.desc ? 'This is a sample image, so its subject is known.' : 'A mock model cannot recognise what an image shows, so the description has to come from those measurements alone, and I should say so.'}`);
      await a.tool({ name: 'eval', ms: 700, input: `const img = input.images[0]\nreturn await image.inspect(img, { palette: 5 })`, output: statsYaml(st), images: () => [{ ...paletteSwatch(st.palette), title: 'palette.png', desc: 'the five most common colours, sized by share' }] });
      await a.say(describeImage(st, im.desc));
      if (a.images.length > 1) a.note(`Only the first of ${a.images.length} images was inspected. All of them count toward input tokens; see Events.`);
    } },
  { id: 'imgedit', group: 'Images', title: 'Edit an image', blurb: 'real canvas edits on your image, each step returning its result inline', prompt: 'Crop it square, make it black and white, then posterize it to 4 tones.', attach: 'poster',
    async run(a, o) {
      const src0 = a.images[0];
      if (!src0) { await a.say('Attach an image with **+ Image**, paste one, or drop a file on the chat, then say what to change: crop, grayscale, posterize, invert or resize.'); return; }
      const t = (o.prompt || '').toLowerCase(), ops = [];
      if (/crop|square/.test(t)) ops.push(['crop', { aspect: 1 }]);
      if (/gr[ae]y|black and white|mono/.test(t)) ops.push(['grayscale']);
      if (/poster|tones?/.test(t)) ops.push(['posterize', +(t.match(/(\d+)\s*tones?/)?.[1] || 4)]);
      if (/invert|negative/.test(t)) ops.push(['invert']);
      if (/resize|smaller|thumbnail/.test(t)) ops.push(['resize', 320]);
      if (!ops.length) ops.push(['crop', { aspect: 1 }], ['grayscale'], ['posterize', 4]);
      const NAME = { crop: 'crop to a square', grayscale: 'grayscale', posterize: n => `posterize to ${n} tones`, invert: 'invert', resize: n => `resize to ${n} px` };
      const CODE = { crop: () => 'img = await image.crop(img, { aspect: 1 })', grayscale: () => 'img = await image.grayscale(img)', posterize: n => `img = await image.posterize(img, ${n})`, invert: () => 'img = await image.invert(img)', resize: n => `img = await image.resize(img, { max: ${n} })` };
      const label = ([op, arg]) => typeof NAME[op] === 'function' ? NAME[op](arg) : NAME[op];
      await a.think(`Plan: ${ops.map(label).join(', then ')}. Each step runs on the previous result and returns its image, so every stage stays inspectable.`);
      let cur = src0, first = true;
      for (const [op, arg] of ops) {
        let res; const prev = cur;
        await a.tool({ name: 'eval', ms: 0, input: (first ? 'let img = input.images[0]\n' : '') + CODE[op](arg),
          during: async () => { res = await imgOp(prev.src, op, arg); await a.wait(450); },
          output: () => `size: ${res.w} × ${res.h}\nbytes: ${fmtBytes(bytesOf(res.src))}`,
          images: () => { cur = mkImage({ ...res, title: slug(src0.title) + '-' + op + '.png', desc: label([op, arg]) + ' of ' + src0.title, source: 'tool', chat: a.chatId }); return [cur]; } });
        first = false;
      }
      a.showImages([src0.id, cur.id], 'Before and after');
      await a.say(`Done in ${ops.length} ${ops.length > 1 ? 'steps' : 'step'}: ${ops.map(label).join(', ')}. The result is ${cur.w} × ${cur.h}. These are real edits made in the browser, not placeholders. Every intermediate image is an object: open it, drag it into the dock, or drop it on a message box to attach it to the next message.`);
    } },
  { id: 'screenshot', group: 'Images', title: 'Screenshot a page', blurb: 'a browser tool returns a screenshot inline, then a crop of it', prompt: 'Take a screenshot of the pricing page and zoom in on the Team plan.',
    async run(a) {
      await a.think('Open the page, take a screenshot, find the Team plan and crop to it.');
      await a.tool({ name: 'browser.open', lang: 'text', input: 'https://relay.example/pricing', ms: 900, output: '200 · "Pricing · Relay" · viewport 1280 × 800' });
      let shot;
      await a.tool({ name: 'browser.screenshot', lang: 'text', input: '{ fullPage: false }', ms: 700, output: 'image/png · 1280 × 800',
        images: () => [shot = mkImage({ ...sampleData('pricing'), title: 'pricing-screenshot.png', desc: SAMPLES.pricing.desc, source: 'tool', chat: a.chatId })] });
      await a.think('Three plan cards; Team is the third, outlined, roughly x 820 to 1220. Crop with a little margin.');
      let crop;
      await a.tool({ name: 'eval', ms: 0, input: 'return await image.crop(shot, { x: 820, y: 180, w: 400, h: 560 })',
        during: async () => { crop = await imgOp(shot.src, 'crop', { x: 820, y: 180, w: 400, h: 560 }); await a.wait(400); },
        output: () => `size: ${crop.w} × ${crop.h}`, images: () => [{ ...crop, title: 'team-plan.png', desc: 'the Team plan card, cropped from the screenshot' }] });
      await a.say('The Team plan costs **$30 per seat per month**, with 10% off from 50 seats and 20% off from 100. The page is a sample the mock browser drew; the crop is a real crop of that screenshot.');
    } },
  { id: 'plot', group: 'Images', title: 'Plot to an image', blurb: 'an eval step renders a PNG chart, a second step annotates it', prompt: 'Plot revenue as an image I can paste into a slide.',
    async run(a) {
      await a.tool({ name: 'eval', ms: 600, input: `return await plot(rows)\n  .line('revenue')\n  .title('Revenue by month')\n  .size(1200, 600)\n  .png()`, output: 'image/png · 1200 × 600',
        images: () => [{ ...drawChart(ROWS), title: 'revenue.png', desc: 'a line chart of revenue, July to November' }] });
      await a.think('November is the point to call out: the highest month. Annotate it in the accent colour.');
      await a.tool({ name: 'eval', ms: 500, input: `return await png.annotate({ at: '2026-11', text: 'Nov: $236k, up 7.4%' })`, output: 'image/png · 1200 × 600 · 1 annotation',
        images: () => [{ ...drawChart(ROWS, 'Nov: $236k, up 7.4%'), title: 'revenue-annotated.png', desc: 'the revenue chart with November called out' }] });
      await a.say('Two PNGs at 1200 × 600 on a white ground, so they sit cleanly on a slide; the second marks November. Right-click either one in a tile to export it, or drop it on a message box to attach it.');
    } },
  { id: 'imagegen', group: 'Images', title: 'Generate images', blurb: 'four generated images in a grid, then variations of one', prompt: 'Generate four Swiss-style poster studies.',
    async run(a) {
      const base = 7 + a.variant * 52, seeds = [0, 1, 2, 3].map(i => base + i * 13);
      await a.think('Four studies, each from its own seed so any one can be varied later: the same grid, different bars, one accent circle each.');
      await a.tool({ name: 'image.generate', input: `{ prompt: 'Swiss poster study, 6-column grid, one accent circle', n: 4, seed: ${base}, size: '480x640' }`, ms: 1800, output: `images: 4\nseeds: [${seeds.join(', ')}]`,
        images: () => seeds.map((sd, i) => ({ ...drawPoster(sd), title: `study-${i + 1}.png`, desc: 'a generated Swiss-style poster study, seed ' + sd })) });
      a.chat.gen = seeds;
      await a.say('Four studies. Pick one to vary:');
      a.choices(seeds.map((sd, i) => ({ label: 'Variations of ' + (i + 1), scen: 'imagevar' })));
    } },
  { id: 'imagevar', hidden: true, group: 'Images', title: 'Image variations', blurb: '', prompt: 'Variations of 1',
    async run(a, o) {
      const k = +((o.prompt || '').match(/\d+/)?.[0] || 1), seeds = a.chat.gen || [7, 20, 33, 46], sd = seeds[k - 1] ?? seeds[0];
      await a.think(`Keep study ${k}'s structure (seed ${sd}) and move its parts a little: four variations.`);
      await a.tool({ name: 'image.vary', input: `{ image: 'study-${k}.png', n: 4, strength: 0.3 }`, ms: 1600, output: `images: 4\nbase seed: ${sd}`,
        images: () => [1, 2, 3, 4].map(v => ({ ...drawPoster(sd, v), title: `study-${k}-v${v}.png`, desc: `variation ${v} of study ${k}` })) });
      await a.say(`Four variations of study ${k}: the same bars and circle, nudged. The mock draws every image from a seed, so the same seed always gives the same picture.`);
    } },
  { id: 'fallback', hidden: true, group: 'Basics', title: 'No match', blurb: '', prompt: '',
    async run(a, o) {
      await a.think(`No script matches "${trunc(o.prompt || '', 60)}". The mock model can only replay scenarios, so offer the closest ones.`);
      await a.say(`This workbench runs on a mocked model, so free text is matched to a script by keywords, and nothing matched. Pick one of these, type **/** to list all of them, or open **Scenarios**.`);
      a.choices(['widgets', 'research', 'vision', 'artifact', 'doc', 'errors'].map(id => ({ label: SCEN[id].title, scen: id })));
    } }];
const SCEN = Object.fromEntries(SCENARIOS.map(s => [s.id, s]));

/* ---------- boot ---------- */
function boot() {
  initHeader(); setSidebar(S.sidebar); renderSidebar();
  on('objs', renderSidebarList); on('focus', renderSidebarList);
  setInterval(() => { for (const p of S.live) bump(p); }, 100);
  setTimeout(downloadsNs, 1500);
  const c = mkChat('Inline widgets'); c.auto = false;
  const left = mkTile([tabFor('chat', c.id).key]);
  S.tree = narrow() ? left : mkSplit('row', [left, mkSplit('col', [mkTile([tabFor('scenarios').key, tabFor('library').key]), mkTile([tabFor('inspector').key])], [1.4, 1])], [1.25, 1]);
  S.focus = left.id;
  renderDock();
  c.msgs.push({ id: uid('m'), role: 'user', branches: [[{ t: 'text', md: SCEN.widgets.prompt, v: 1 }]], bi: 0, status: 'done' });
  runAgent(c, SCEN.widgets, { prompt: SCEN.widgets.prompt, instant: true });
  addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); $('.scrim') ? $('.scrim').remove() : openPalette(); }
    else if (mod && e.key === '\\') { e.preventDefault(); setSidebar(!S.sidebar); }
    else if (e.key === 'Escape') closeMenu();
  });
  let wasNarrow = narrow();
  addEventListener('resize', () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); if (wasNarrow) setSidebar(false); renderDock(); } });
  dockEl.addEventListener('pointerdown', () => { if (narrow() && S.sidebar) setSidebar(false); });
}
boot();
