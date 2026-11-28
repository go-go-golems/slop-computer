window.GROVE_REFERENCE = String.raw`# Reference

Grove keeps a lab: a tree of questions, append-only records, links with reasons, directions, runs and matrices. One API reads and writes it. People use it as **you**, the general agent as **agent**, a coordinator as **coordinator**, and a research agent through **research(actor)**. Every call below works in the agent's eval and in a preset's Setup.

## Layer 1 · the record

| call | does |
|---|---|
| ${'`'}lab.question(id, fields)${'`'} | creates or updates a question. Fields: parent, title, state, summary, next, source, issue, plus the lab's extra fields. Returns the node. |
| ${'`'}lab.link(origin, verb, target, { reason, source })${'`'} | a link between two questions. The verb is free text; a reason is required. |
| ${'`'}lab.direction(id, { person, date, role, title, quote, questions })${'`'} | who pointed the work where. Credits the direction, not authorship. |
| ${'`'}lab.record(kind, question, fields)${'`'} | appends a record. Kinds: question, attempt, result, review, decision. Returns it with its id (r01, r02, …). |
| ${'`'}lab.correct(id, fields)${'`'} | appends a record that supersedes ${'`'}id${'`'}. Records are never edited. |
| ${'`'}lab.withdraw(id, why)${'`'} | marks a record withdrawn. |
| ${'`'}lab.adopt(question, decisionId)${'`'} | people only. Sets the state: resolve gives the settled state, reopen the reopened one. |
| ${'`'}lab.node(id)${'`'} | the question with ${'`'}state${'`'}, ${'`'}flags${'`'}, ${'`'}adopted${'`'}, and ${'`'}children() records(f) links() directions() runs() path()${'`'}. |
| ${'`'}lab.find(filter or predicate)${'`'} | questions; ${'`'}{ state: 'open' }${'`'}, ${'`'}{ parent: 'T' }${'`'}, ${'`'}{ flag: 'disputed' }${'`'}, or ${'`'}n => …${'`'}. |
| ${'`'}lab.records(filter)${'`'} | current records; filter by kind, question, by, outcome, verdict; ${'`'}{ all: true }${'`'} adds superseded ones; ${'`'}{ last: 5 }${'`'}. |
| ${'`'}lab.links(filter)${'`'}, ${'`'}lab.directions()${'`'}, ${'`'}lab.events({ type, actor, last })${'`'} | the rest of the lab. |
| ${'`'}lab.as(actor)${'`'} | the same API, every write attributed to ${'`'}actor${'`'}. |
| ${'`'}lab.render(view, arg)${'`'} | Markdown from a view: ${'`'}views.tree({ root })${'`'}, ${'`'}views.page()${'`'} with a question id, ${'`'}views.directions()${'`'}, ${'`'}views.table({ columns, where })${'`'}. |
| ${'`'}lab.check()${'`'} | problems: links without reasons, unknown states, undisclosed tools, disputed questions. |
| ${'`'}lab.config()${'`'} | states, settled state, outcomes, verdicts, extra fields, people. |

### Record fields

- Every record: ${'`'}title${'`'} (required), ${'`'}source${'`'}, ${'`'}body${'`'} (Markdown), ${'`'}by: [{ id, roles }]${'`'} (defaults to the actor), ${'`'}ai_use${'`'} (used, none, unknown, undisclosed), ${'`'}tools: [{ kind, provider, name, client, effort, contribution, check }]${'`'}, ${'`'}revision${'`'}, ${'`'}claims${'`'}, ${'`'}metrics${'`'}.
- result: ${'`'}outcome${'`'} from the lab's outcomes (proof, counterexample, computation, implementation, design, partial, dead_end by default).
- review: ${'`'}target${'`'} (a record id, or the question id with a ${'`'}revision${'`'} when a note is reviewed as it stood) and ${'`'}verdict${'`'}: supports, reproduced or challenged.
- attempt: ${'`'}phase${'`'}: started, reported, finished or abandoned.
- decision: ${'`'}action${'`'} (resolve or reopen) and ${'`'}basis${'`'} (record ids).
- question: creates a question under the parent given as ${'`'}question${'`'}; fields ${'`'}title${'`'}, ${'`'}criterion${'`'}, optional ${'`'}id${'`'}.

### The rules

- **Settling.** A question reaches the settled state only through ${'`'}lab.adopt${'`'}, and only a person adopts. A resolve decision needs, in its basis, a result and a review of it (supports or reproduced) whose contributors differ from the result's. Some labs settle by curation (${'`'}settleBy: 'curation'${'`'}): there a person may set the state directly, an agent still may not.
- **Flags** are derived, never stored: ${'`'}running${'`'} (a run is active), ${'`'}disputed${'`'} (a challenged review stands unanswered), ${'`'}decision-waiting${'`'} (a decision newer than the adopted one), ${'`'}fresh-review-needed${'`'} (evidence behind the adopted decision was corrected or withdrawn).
- **Errors name the fix.** A wrong field, state or id throws with a suggestion: ${'`'}LookupError: no question field 'stat'; did you mean 'state'?${'`'}

## Layer 2 · runs

| call | does |
|---|---|
| ${'`'}harness.codex(model, effort)${'`'}, ${'`'}harness.claude(model, effort)${'`'}, ${'`'}harness.pi(model, effort)${'`'}, ${'`'}harness.sim(model)${'`'} | a harness spec. ${'`'}harness.list()${'`'} gives clients and typical minutes. |
| ${'`'}lab.brief(question, { fixed })${'`'} | Markdown for an agent: path, summary, extra fields, next, links, directions, dead ends. Reviews are left out. |
| ${'`'}lab.run(question, { harness, ticket, base, policy, brief, cap, expect })${'`'} | starts a run. ${'`'}cap${'`'} as minutes or '4h'. |
| ${'`'}lab.runs(filter)${'`'} | runs; ${'`'}.print()${'`'} gives one line each. A run has ${'`'}collect()${'`'}, ${'`'}resume({ prompt })${'`'}, ${'`'}stop(why)${'`'}. |

Runs here are **simulated**. Their length comes from the harness (Codex 4 to 40 min, Claude and Pi 40 to 120) or from ${'`'}expect.minutes${'`'}; ${'`'}expect.cut: 'stream'${'`'} ends one early at ${'`'}expect.cutAt${'`'}; ${'`'}expect.result${'`'} sets the report it files (title, outcome, claims); ${'`'}expect.metrics${'`'} is what an evaluator will measure. When a run ends it files a result (or an attempt, if cut) with its tool disclosure filled in. The clock in the header drives them; ${'`'}wb.clock.advance(minutes)${'`'} moves it.

## Layer 3 · matrices

${'```'}js
const m = lab.matrix('T6')
  .brief(lab.brief('T6')).base('t6-base').policy('policy-v3r.md').cap('4h')
  .cells(c => c.codex('gpt-6.2-sol', 'medium').claude('fable').pi('glm-5.3', 'high'))
  .blind({ tickets: 'IRWB-033-{letter}' })
  .evaluate('hidden-t6-eval', { units: { geomean: '×' } })
  .rank({ require: ['exact'], by: 'geomean', threshold: 1 })
  .launch()
${'```'}

- Cell helpers: ${'`'}c.codex(model, effort, expect)${'`'}, ${'`'}c.claude(model, expect, effort)${'`'}, ${'`'}c.pi(model, effort, expect)${'`'}, ${'`'}c.sim(model, expect)${'`'}.
- When every cell has ended, the evaluator files one review per result (reproduced, or challenged when a required metric fails) with the cell's ${'`'}metrics${'`'}.
- ${'`'}m.status()${'`'}, ${'`'}m.results()${'`'} (ranked rows), ${'`'}m.print()${'`'}, ${'`'}m.top()${'`'} and ${'`'}m.top().merge()${'`'}, which writes a resolve decision for a person to adopt.
- ${'`'}lab.matrices()${'`'} lists them; ${'`'}lab.scores({ question })${'`'} gives every cell of every matrix as rows.

## Research agents

${'`'}research(actor)${'`'} is the surface a research agent gets in its own session: ${'`'}node, find, records, links, brief, record, correct, link, question, events${'`'}. Anything else throws a PermissionError. Use it to write as a cell (${'`'}research('IRWB-033-B').record('attempt', 'T6', …)${'`'}) or to check what a research agent can reach.

## The workbench (wb)

| call | does |
|---|---|
| ${'`'}wb.state()${'`'} | preset, layout, visible views, selection, highlight, clock. |
| ${'`'}wb.views()${'`'}, ${'`'}wb.show(view)${'`'} | lists views; brings one forward (opens it if closed). |
| ${'`'}wb.select(id)${'`'} | selects a question, a record (r12), a run ticket or a matrix (m1). |
| ${'`'}wb.layouts()${'`'}, ${'`'}wb.layout(name or tree)${'`'} | a named layout, or a tree: ${'`'}{ t: 'split', dir: 'row', kids: [{ views: ['tree'], size: .3 }, { views: ['question', 'agent'] }] }${'`'}. |
| ${'`'}wb.dock(view, { to, side })${'`'}, ${'`'}wb.dock(view, { edge })${'`'} | moves a view as a drag would: into the tile that holds ${'`'}to${'`'} (side ${'`'}center${'`'}), or beside it (${'`'}left${'`'}, ${'`'}right${'`'}, ${'`'}top${'`'}, ${'`'}bottom${'`'}); ${'`'}edge${'`'} puts it along an edge of the whole dock. |
| ${'`'}wb.highlight(ids, note)${'`'} | washes questions in the Tree and the Graph; ${'`'}wb.highlight([])${'`'} clears. |
| ${'`'}wb.filter(view, text)${'`'} | sets the filter of tree or records. |
| ${'`'}wb.pin(widget, { title, anchor })${'`'} | pins a widget; returns its id (w1, w2, …). ${'`'}wb.unpin(id)${'`'}, ${'`'}wb.widgets()${'`'}. |
| ${'`'}wb.notes()${'`'}, ${'`'}wb.setNotes(md)${'`'}, ${'`'}wb.appendNotes(md)${'`'} | the lab's notes. |
| ${'`'}wb.clock.now()${'`'}, ${'`'}.play(speed)${'`'}, ${'`'}.pause()${'`'}, ${'`'}.advance(minutes)${'`'}, ${'`'}.to(time)${'`'} | simulated time; speed is minutes per second (1, 10, 60). |
| ${'`'}wb.presets()${'`'}, ${'`'}wb.preset(id)${'`'} | lists or loads a preset (the thread ends with it). |
| ${'`'}wb.toast(text)${'`'}, ${'`'}wb.link(href)${'`'} | a notice; follows a lab: link. |

Views: tree, question, graph, records, runs, matrices, review, events, widgets, setup, notes, reference, agent.

## Widgets (ui)

Widgets are data. Builders are fluent; ${'`'}wb.pin${'`'} stores the result in the lab.

| builder | shows |
|---|---|
| ${'`'}ui.card(title).sub(text).body(...widgets)${'`'} | a titled box |
| ${'`'}ui.stats([{ label, value, sub }])${'`'} | big numbers |
| ${'`'}ui.bars(rows).label(key).value(key).max(n).unit(u).mark(key).threshold(v)${'`'} | horizontal bars; marked rows in red |
| ${'`'}ui.table(rows).columns([key or { key, label, align }]).limit(n)${'`'} | a table |
| ${'`'}ui.dumbbell(rows).x(k).y(k).y2(k).label(k).group(k).threshold(v).xLabel(s).yLabel(s).mark(k)${'`'} | points with a range; groups by shape |
| ${'`'}ui.progress(rows).label(k).value(k).note(k)${'`'} | progress, 0 to 1 |
| ${'`'}ui.matrix(rows, cols, (row, col) => ({ text, tone }))${'`'} | a grid; tone ink, live, bad or none |
| ${'`'}ui.kv(object)${'`'}, ${'`'}ui.list(items)${'`'}, ${'`'}ui.md(text)${'`'}, ${'`'}ui.stack(...)${'`'}, ${'`'}ui.row(...)${'`'} | the rest |
| ${'`'}ui.tree(rootId, depth)${'`'} | the live subtree of a question |
| ${'`'}ui.live((lab, ui, views) => widget)${'`'} | recomputed from the lab every time it is drawn |

A key can be a function: ${'`'}ui.bars(rows).label(r => r.id + ' ' + r.title)${'`'}. Keep ${'`'}ui.live${'`'} functions self-contained: they are stored as source.

## lab: links

${'`'}[text](lab:action?param=value)${'`'} in an answer, a note or a record body. Actions: ${'`'}select?id${'`'}, ${'`'}record?id${'`'}, ${'`'}run?id${'`'}, ${'`'}matrix?id${'`'}, ${'`'}show?view${'`'}, ${'`'}layout?name${'`'}, ${'`'}preset?id${'`'}, ${'`'}adopt?q&d${'`'} (the person adopts with one click), ${'`'}ask?q${'`'} (puts a question in the composer; never sends it), ${'`'}highlight?ids=a,b${'`'}, ${'`'}advance?minutes${'`'}.

## The agent's eval scope

${'`'}lab${'`'} (acting as agent), ${'`'}research(actor)${'`'}, ${'`'}wb${'`'}, ${'`'}ui${'`'}, ${'`'}views${'`'}, ${'`'}harness${'`'}, ${'`'}yaml${'`'}, ${'`'}console${'`'}, ${'`'}log${'`'}. The code is the body of an async function: ${'`'}return${'`'} what you want to see. Results come back as YAML, cut at 9,000 characters; a step times out after 25 s. Each step's lab is snapshotted, so the person can revert it. In Read-only mode lab writers and wb.pin, wb.setNotes and wb.clock.advance throw.
`;
