window.GROVE_REFERENCE = String.raw`# Reference

This page is a view of one lab: a store that runs Grove. The lab is a tree of questions, append-only records of the work on them (attempts, results, reviews, decisions), links with reasons, and the directions people gave. Everything here reads the store, and every write goes through the lab's actor, which applies the rules for whoever writes: agents from the CLI or MCP, you in this page, the assistant in this page (as you, with less it may do). The page updates when the store changes.

## The library (lab)

${'`'}lab${'`'} in the assistant's eval is Grove's client library, ${'`'}lib/grove.js${'`'}, the same one the CLI verbs use. **Every call returns a promise: ${'`'}await${'`'} it.**

| call | does |
|---|---|
| ${'`'}await lab.find(filter)${'`'} | questions with their flags; ${'`'}{ state: 'ready' }${'`'}, ${'`'}{ parent: 'T' }${'`'}, ${'`'}{ under: 'T' }${'`'}, ${'`'}{ flag: 'decision-waiting' }${'`'} |
| ${'`'}await lab.node(id)${'`'} | one question: flags, path, children, links, directions, record counts, ${'`'}independent_review${'`'}, and for a waiting decision whether it can be adopted |
| ${'`'}await lab.records({ question, kind, by, all, last })${'`'} | current records (all: with superseded and withdrawn ones) |
| ${'`'}await lab.get(id)${'`'} | one record |
| ${'`'}await lab.links({ origin, verb, target })${'`'}, ${'`'}await lab.directions()${'`'} | the rest of the lab |
| ${'`'}await lab.brief(question)${'`'} | the Markdown brief an agent gets for a question |
| ${'`'}await lab.check()${'`'} | what breaks the lab's rules, and what waits on a person |
| ${'`'}await lab.export({ format, root })${'`'} | the lab or a subtree as Markdown: format tree (default), page or pages |
| ${'`'}await lab.config()${'`'}, ${'`'}await lab.schema()${'`'}, ${'`'}await lab.whoami()${'`'} | the vocabulary; the operations and who may run them; how the lab sees the caller |
| ${'`'}await lab.question(id, { title, parent, state, summary, next, … })${'`'} | adds a question (title and parent) or changes one |
| ${'`'}await lab.record(kind, question, fields)${'`'} | files a record: attempt, result, review, decision or question. Returns it with its id (r0001, …) |
| ${'`'}await lab.correct(id, fields)${'`'}, ${'`'}await lab.withdraw(id, why)${'`'} | a record that supersedes one; a withdrawal with its reason. Records are never edited |
| ${'`'}await lab.link(origin, verb, target, { reason, source })${'`'}, ${'`'}await lab.unlink(origin, verb, target)${'`'} | links between questions; a reason is required |
| ${'`'}lab.plan()${'`'} … ${'`'}await p.apply({ dry: true })${'`'} | many writes in one turn, all or nothing; each step returns a reference to its result for later steps |
| ${'`'}await lab.snapshot()${'`'} | the whole lab as this page holds it, with its revision |

### Record fields

- Every record: ${'`'}title${'`'} (required), ${'`'}body${'`'} (Markdown), ${'`'}source${'`'}, ${'`'}revision${'`'}, ${'`'}claims${'`'}.
- attempt: ${'`'}phase${'`'} (started, reported, abandoned). result: ${'`'}outcome${'`'} from the lab's outcomes.
- review: ${'`'}target${'`'} (a record on the same question) and ${'`'}verdict${'`'} (supports, reproduced, challenged), ${'`'}metrics${'`'}.
- decision: ${'`'}action${'`'} (resolve or reopen) and ${'`'}basis${'`'} (record ids on the same question).
- question: a new question under ${'`'}question${'`'}, with ${'`'}id${'`'} and ${'`'}summary${'`'}.

### The rules

- **Settling.** A question settles only when a person adopts a decision, in this page (its ${'`'}adopted${'`'}). A question the backlog marked done when it was imported has ${'`'}imported_decision${'`'} instead: the backlog's word, not adopted here, with no evidence in the lab. Filing a decision changes no state: the question gets ${'`'}decision-waiting${'`'} until the person adopts it. A resolve needs, in its basis, a current result and a current supporting review of it (supports or reproduced) by someone independent of the result's author. ${'`'}lab.node(q).waiting${'`'} and the Review view say whether a waiting decision can be adopted.
- **Flags** are derived: ${'`'}disputed${'`'} (a challenge stands), ${'`'}decision-waiting${'`'} (a decision newer than the adopted one), ${'`'}fresh-review-needed${'`'} (the evidence behind the adopted decision changed).
- **Titles state what was measured.** A record's or decision's title is the filer's text: give numbers and comparisons exactly as the records show them (a 0.05 ms result against a 0.03 ms baseline is slower).
- **Errors name the fix.** A refusal has a ${'`'}code${'`'}, a ${'`'}message${'`'} and usually ${'`'}extra.fix${'`'}: read it before trying again.

### What the assistant may not do

The assistant writes as the person, so it is held to less than the person: it cannot adopt (${'`'}lab.adopt${'`'}, ${'`'}lab.call('adopt')${'`'}, a plan with adopt, a ${'`'}lab:adopt${'`'} link), add directions, change the vocabulary or import, or say who a record is by. The lab holds this, not the page: every call the assistant makes reaches the lab tagged as the assistant's (${'`'}via.agent${'`'}). Records it files name the person with the role assistant and say AI was used (${'`'}ai_use: used${'`'}, the workbench assistant in ${'`'}tools${'`'}), and a review it files does not count for adopting: it is the assistant's work, not the person's review. It proposes a decision and gives the person a link: ${'`'}[adopt r0012](lab:adopt?q=T6&d=r0012)${'`'}; the page asks the person before adopting.

## The workbench (wb)

| call | does |
|---|---|
| ${'`'}wb.state()${'`'} | the lab's revision, layout, visible views, selection, highlight |
| ${'`'}wb.views()${'`'}, ${'`'}wb.show(view)${'`'} | lists views; brings one forward |
| ${'`'}wb.select(id)${'`'} | selects a question or a record |
| ${'`'}wb.layouts()${'`'}, ${'`'}wb.layout(name or tree)${'`'}, ${'`'}wb.dock(view, { to, side } or { edge })${'`'} | arranges the views |
| ${'`'}wb.highlight(ids, note)${'`'}, ${'`'}wb.filter(view, text)${'`'} | washes questions in the Tree and the Graph; filters tree or records |
| ${'`'}wb.pin(widget, { title, anchor })${'`'}, ${'`'}wb.unpin(id)${'`'}, ${'`'}wb.widgets()${'`'} | widgets, kept in this browser for this lab |
| ${'`'}wb.notes()${'`'}, ${'`'}wb.setNotes(md)${'`'}, ${'`'}wb.appendNotes(md)${'`'} | notes, kept in this browser for this lab |
| ${'`'}wb.toast(text)${'`'}, ${'`'}wb.link(href)${'`'} | a notice; follows a lab: link |

Views: tree, question, graph, records, review, events, people, runs, matrices, widgets, notes, reference, agent. Runs and matrices (layers 2 and 3) are not built yet.

## Widgets (ui)

Widgets are data: ${'`'}wb.pin${'`'} keeps them in this browser.

| builder | shows |
|---|---|
| ${'`'}ui.card(title).sub(text).body(...widgets)${'`'} | a titled box |
| ${'`'}ui.stats([{ label, value, sub }])${'`'} | big numbers |
| ${'`'}ui.bars(rows).label(key).value(key).max(n).unit(u).mark(key).threshold(v)${'`'} | horizontal bars |
| ${'`'}ui.table(rows).columns([key or { key, label, align }]).limit(n)${'`'} | a table |
| ${'`'}ui.dumbbell(rows).x(k).y(k).y2(k).label(k).group(k)${'`'}, ${'`'}ui.progress(rows)${'`'}, ${'`'}ui.matrix(rows, cols, fn)${'`'} | charts |
| ${'`'}ui.kv(object)${'`'}, ${'`'}ui.list(items)${'`'}, ${'`'}ui.md(text)${'`'}, ${'`'}ui.stack(...)${'`'}, ${'`'}ui.row(...)${'`'} | the rest |
| ${'`'}ui.tree(rootId, depth)${'`'} | the subtree of a question, as the lab is now |

Live widgets (${'`'}ui.live${'`'}) are off: they would run code in every viewer's page.

## lab: links

${'`'}[text](lab:action?param=value)${'`'} in an answer or a record body. Actions: ${'`'}select?id${'`'}, ${'`'}record?id${'`'}, ${'`'}show?view${'`'}, ${'`'}layout?name${'`'}, ${'`'}highlight?ids=a,b${'`'}, ${'`'}ask?q${'`'} (puts a question to the assistant), ${'`'}adopt?q&d${'`'} (asks the person, then adopts).

## The assistant's eval scope

${'`'}lab${'`'}, ${'`'}wb${'`'}, ${'`'}ui${'`'}, ${'`'}yaml${'`'}, ${'`'}console${'`'}, ${'`'}log${'`'}. The code is the body of an async function: ${'`'}await${'`'} the library and the workbench (every ${'`'}lab${'`'} and ${'`'}wb${'`'} call returns a promise) and ${'`'}return${'`'} what you want to see; keep it small (pick fields, slice arrays).

It runs in a sandbox beside the page: QuickJS in a worker, with the language and this scope only (no ${'`'}window${'`'}, ${'`'}document${'`'}, ${'`'}fetch${'`'}, ${'`'}claude${'`'} or ${'`'}slop${'`'}), about 4 s of CPU and 48 MB per eval, 25 s in all; nothing is kept from one eval to the next. Each ${'`'}lab${'`'} and ${'`'}wb${'`'} call goes to the page, which runs the lab's operations for the assistant (the lab sees them as the assistant's: it refuses what is the person's own and discloses what the assistant files) and the workbench calls listed above. A widget's functions (${'`'}ui.matrix${'`'}'s cell, a column's key) run in the sandbox when it is pinned; the page gets data.
`;
