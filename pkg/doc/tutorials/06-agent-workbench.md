---
Title: "Building a workbench that an agent can use"
Slug: "agent-workbench"
Short: "A guide to tiled workbench pages with an in-page agent: the design rules of the JavaScript API, a reusable kit with a working example (queries, receipts, strict names, layouts, documentation, guards), and the persona rounds that show what to change."
Topics:
- agent
- apps
- building
- testing
- tutorial
- llm
Commands:
- store
- push
- mount
- policy
Flags: []
IsTopLevel: true
IsTemplate: false
ShowPerDefault: true
SectionType: Tutorial
---
A **workbench** is a page where a person works on one thing with several tools
side by side: an editor, a picture of the result, a list of steps, a console.
Each tool sits in a **tile**, and the person arranges the tiles. A dashboard
builder, a CAD page and an IDE for assembly instructions are workbenches.

A workbench gets much more useful when it has an **agent**: a language model
in one of the tiles that can do what the person asks. "Add a backup check
wherever one is missing" is one sentence to type, and many clicks to do by
hand. The agent acts by writing JavaScript, which the page runs. All that it
can see or change is reached through one object, the page's **JavaScript
API**. What this object returns is all the agent knows, and how it fails is
all the agent learns from a mistake.

So the quality of the agent is mostly the quality of this API. This guide
teaches how to design it, gives you code to start from, and shows how to find
out what is still wrong with it. After reading it you can:

- build a workbench with such an API from the kit in
  `apps/examples/workbench`;
- decide what a method should return, how it should fail, and where its
  documentation lives;
- measure the agent with scenarios and simulated people, and turn what you
  see into changes of the API.

The evidence comes from three places: the example page of this guide, an IDE
for assembly instructions whose agent we measured with eight requests, and the
agents described in the two pages named below.

You need to know JavaScript, including `Proxy` and promises. You do not need
to know slop's agent capability or language models. Two other pages go deeper:
`slop help agent-api-playbook` has the evidence behind many of the rules, from
five versions of one agent, and `slop help agent-persona-testing` has the full
method for measuring. This page is the place to start.

## 1. The system, and one request through it

The example in this guide is a workbench for **release plans**. A plan says
which services are deployed on Friday, in which order, and what is checked
before going on. Some services are **stateful** (they keep data), and a step
that deploys one should have a backup check. The page shows the plan as text,
as a list of steps, and as a rehearsal with simulated readings.

```text
 page (apps/examples/workbench)
+------------------------------------------------------------------+
| tiles:  plan.js   Steps   Params   Docs   Console        Agent   |
|            |        |       |       |        |             |     |
|            +--------+-------+-------+--------+             |     |
|                     |  the person's clicks and code        |     |
|                     v                                      |     |
|   bench   the API: one record for each public name         |     |
|     |                                            ^         |     |
|     v                                            |         |     |
|   state: plan.js -> plan (plain data), values    | run_js  |     |
+--------------------------------------------------|---------|-----+
                                                   |         |
          slop server: claude.use('agent')  -------+  <------+
          keeps the chat, calls the model
```

| File | What it holds |
| --- | --- |
| `kit.js` | The reusable part: strict names, fluent objects, queries, the registry, running code, layouts, guards |
| `plan.js` | The example: a small language for plans, the plan as data, and the members of `bench` |
| `ui.js` | What the page draws with: elements, menus, dialogs, icons, and code, YAML and Markdown as elements |
| `dock.js` | The tiles: drag, split, resize, maximize, add and close them |
| `shell.js` | The frame: top bar, command palette, shortcuts, and layouts that a person can save |
| `panel.js` | Ready tiles for the agent, the editor, the console, the parameters and the documentation |
| `style.css` | The look, for light and dark, from one list of colours |
| `app.js` | The agent's prompt, the actions, and the tile that shows a plan |
| `test/scenarios.js`, `test/agent.js` | Requests with checkers, and the runner that measures the agent |
| `test/page.js` | Tests of the frame, the tiles and the agent tile, with a scripted model |

Now follow one request. The person writes: "Every step that deploys a stateful
service needs a backup check. Add the ones that are missing."

1. The page sends the message to slop, with a short description of the page's
   state. slop sends it to the model, with the page's rules and the
   description of the one tool, `run_js`.
2. The model answers with a tool call. Its input is a piece of JavaScript.
3. slop hands the call to the page. The page runs the code with `bench` in
   scope, turns the result into text, and gives it back.
4. The model reads the text. It makes another call, or it answers the person.

These are the calls that a model with open weights (Qwen4-35B-A3B) made for
this request:

```text
> return { steps: bench.steps(), help: bench.help('steps') }

result:
  steps:
    matched: 5 of 5 steps
    steps:
      - n: 1
        id: dump
        checks: none
        at: plan.js:6
      - n: 2
        id: db
        deploys: db (stateful)
        checks: backup
        at: plan.js:7
      - n: 3
        id: queue
        deploys: queue (stateful)
        checks: none
        at: plan.js:8
      - n: 4
        id: api
        deploys: api
        replicas: 3
        checks: health
        at: plan.js:9
      - n: 5
        id: web
        deploys: web
        checks: smoke
        at: plan.js:11
  help:
    use: bench.steps(...ids?)
    text: The steps of the plan, joined with what they deploy and check. Narrow them with .deploying('stateful'), .with('health'), .without('smoke') or .where(row => …). Read-only.
    example: return bench.steps().deploying('api').without('smoke')
```

```text
> bench.files.edit('plan.js', "step('queue').deploys('queue'),", "step('queue').deploys('queue').check('backup'),");
  return bench.run();

changed:
  - files.edit:
      file: plan.js
      line: 8
      now: step('queue').deploys('queue').check('backup'),
      next: "not run yet: bench.run()"
  - run:
      ok: true
      built: plan friday, 5 steps
      changed: ["step queue: + backup check"]
```

```text
> return bench.steps().deploying('stateful')

result:
  matched: 2 of 5 steps
  asked: deploy a stateful service
  steps:
    - n: 2
      id: db
      deploys: db (stateful)
      checks: backup
      at: plan.js:7
    - n: 3
      id: queue
      deploys: queue (stateful)
      checks: backup
      at: plan.js:8
```

The answer:

> The `queue` step deploys a stateful service but has no checks; `db` already has its backup check. Adding it:
>
> Done. Two steps deploy stateful services: `db` already had a backup check, and `queue` was missing one. I added `.check('backup')` to the queue step in plan.js (line 8) and ran the plan — it now shows "step queue: + backup check", and both stateful steps list `backup` among their checks.

Nothing in this conversation needed luck. The first result joined the facts
(which steps, which services, which checks) and named the line to change. The
second said what changed in the plan, and the third confirmed it. The rest of
this guide is about how to make results like these the normal case.

### Run it

The page works on any slop server. With the scripted model (`--llm fake`) you
can call the tool by hand; for plain language you need a real one
(`slop help llm-backend-pi`).

```bash
slop store new plans --type workbench
slop push apps/examples/workbench --store plans
slop policy set plans sample @member on           # members may use the agent
slop mount set apps.example.com /plans plans
```

In the Console tile you can run everything that follows. With `--llm fake`,
write this message to the agent instead:

```text
/tool run_js {"code": "return bench.steps().without('backup')"}
```

## 2. Eight rules for the API

These rules describe a JavaScript API that a person at a console, a program
and a model can all use. Each solves a problem that shows up in recordings of
agents. The last column says where the kit has it.

| Rule | The problem it solves | In the kit |
| --- | --- | --- |
| 1. A **fluent** core: a few components whose methods chain | Dozens of separate functions must be learned; three that combine need not | `kind()` |
| 2. **Lambdas** wherever a value can vary, at build time or at run time | Every special case would need an option of its own | `.where()`, `.scale()`, `accept` |
| 3. **Plain data in the middle** (an IR) where something is described, **direct changes** where something happens now | Questions and comparisons need data; a layout or a live scene needs an action | `build()`, `layout.set()` |
| 4. **Parameters** are declared in the code | A person wants a slider, not an edit | `param.*` |
| 5. **Strict names**: a wrong name fails, and the error has the right one | JavaScript answers `undefined`, which looks like missing data | `strict()` |
| 6. **Fragments** add methods to components | Each team has its own words | `fragment()`, `use()` |
| 7. **Documentation is part of the object**, as text, data or a lambda | A second table of documentation drifts away from the code | `doc`, `help()` |
| 8. **Results say facts**: what matched, what changed, what is unknown, what comes next | The model spends its calls finding out, or guesses | reports, receipts |

An **IR** (intermediate representation) is the plain data between a
description and its uses. The plan's text is run once and becomes a list of
steps with their services and checks. The Steps tile, the rehearsal and the
queries read that list and never the text.

When something goes wrong, repair it at the strongest place that works:

1. **API**: make the mistake impossible or unnecessary.
2. **Error**: let the message contain the right call.
3. **Guard**: notice the wrong result, and say so.
4. **Documentation**: an entry or an example.
5. **Prompt**: a sentence in the rules.

A model can skip a sentence. It cannot call a method that does not exist.

## 3. The API from simple to complex

Each block of code in this section is followed by what the page prints for it.
A test in slop's repository runs all of them, in this order on one page
(`pkg/doc/workbench_test.go`), so you can rely on them. Read this section with
the example open and change the code as you go.

### Look

`bench.steps()` returns all steps, each with everything that belongs to it.

```js
return bench.steps('db', 'queue')
```

```yaml
result:
  matched: 2 of 5 steps
  asked: are db or queue
  steps:
    - n: 2
      id: db
      deploys: db (stateful)
      checks: backup
      at: plan.js:7
    - n: 3
      id: queue
      deploys: queue (stateful)
      checks: none
      at: plan.js:8
```

### Ask a question

Conditions are words that chain. The report repeats the question, so the
reader can check that it was the right one.

```js
return bench.steps().deploying('stateful').without('backup')
```

```yaml
result:
  matched: 1 of 5 steps
  asked: deploy a stateful service and have no backup check
  steps:
    - n: 3
      id: queue
      deploys: queue (stateful)
      checks: none
      at: plan.js:8
```

### Ask your own question

`.where()` takes a lambda. It receives the joined row, the same one that
`.rows()` returns.

```js
return bench.steps().where(s => s.runs.length > 0)
```

```yaml
result:
  matched: 1 of 5 steps
  asked: pass s => s.runs.length > 0
  steps:
    - n: 1
      id: dump
      checks: none
      at: plan.js:6
```

### Make a mistake

```js
return bench.steps().whithout('backup')
```

```yaml
error: "steps has no method \"whithout\". Did you mean without? Valid: where, deploying, with, without, doc, rows, ids, count, one."
```

A typing mistake gets the nearest name. A wrong name that many models try gets
a direct answer, from a small table of known guesses:

```js
return bench.steps().filter(s => s.checks.length === 0)
```

```yaml
error: "steps has no method \"filter\". Use .where(row => …). Valid: where, deploying, with, without, doc, rows, ids, count, one."
```

### Change something

A change returns a **receipt**: what is different now, and what is still to
do. The page adds the receipts to the result by itself, so they arrive even
when the code does not return them.

```js
bench.files.edit('plan.js',
  "deploys('queue')", "deploys('queue').check('backup')")
bench.run()
```

```yaml
changed:
  - files.edit:
      file: plan.js
      line: 8
      now: step('queue').deploys('queue').check('backup'),
      next: "not run yet: bench.run()"
  - run:
      ok: true
      built: plan friday, 5 steps
      changed: ["step queue: + backup check"]
```

Now ask the question from before again. Nothing matches, and the report shows
the nearest thing that does. This is the difference between "there is nothing"
and "you asked the wrong question":

```js
return bench.steps().deploying('stateful').without('backup')
```

```yaml
result:
  matched: 0 of 5 steps
  asked: deploy a stateful service and have no backup check
  nearest:
    2 that deploy a stateful service:
      - n: 2
        id: db
        deploys: db (stateful)
        checks: backup
        at: plan.js:7
      - n: 3
        id: queue
        deploys: queue (stateful)
        checks: backup
        at: plan.js:8
```

### Set a parameter

The plan declares `replicas` with `param.slider`. The person gets a slider in
the Params tile, and code gets this:

```js
bench.params.set({ replicas: 5 })
```

```yaml
changed:
  - params.set:
      was:
        replicas: 3
      now:
        replicas: 5
      changed: ["step api: scale 3 → 5"]
```

### Try something without doing it

A rehearsal plays the plan with readings that you choose. It is a simulation,
and its result says so.

```js
bench.readings.set('health', 450)
return await bench.rehearse()
```

```yaml
result:
  simulated: true
  stopped: at step api
  because: "the health check does not accept 450 (accept: ms => ms < 200)"
  done: [dump, db, queue]
  left: [api, web]
changed:
  - readings.set:
      check: health
      was: 120
      now: 450
```

### Arrange the tiles

`l.row`, `l.col` and `l.tabs` build the layout. The agent forgot its own tile
here, and the person would no longer see the conversation, so the page keeps
it:

```js
bench.layout.set(l => l.row('steps', l.col('editor', 'docs').sizes(3, 1)))
```

```yaml
changed:
  - layout.set:
      open: [steps, editor, docs, agent]
      closed: [console, params]
      note: "The agent tile stays open: the person reads your answer there."
```

### Teach it a word

A fragment adds methods to a component. Inside them, `this` is the object that
the method is called on.

```js
bench.use(fragment('shop', { steps: {
  unprotected() { return this.deploying('stateful').without('backup') },
} }))
return bench.steps().unprotected().count()
```

```yaml
result: 0
changed:
  - use:
      using: shop
      adds: [steps.unprotected]
```

### Ask what there is

```js
return bench.help('readings.set')
```

```yaml
result:
  use: bench.readings.set(check, value)
  changes: yes
  text: Sets the simulated reading of a check. health is a time in ms.
  example: bench.readings.set('smoke', false)
```

**Key points**

- One question is one call, because the rows are already joined.
- Every answer says what was asked, what matched, and what to do next.
- The person, the console and the agent use the same names.

## 4. A small language for describing things

Many workbenches are about something that is *described* before it is used: a
plan, a board, a part, a test. For these, a small language in JavaScript works
better than a form or a JSON file, because it has variables, loops and
functions without any work of yours. This is the example's plan:

```text
const replicas = param.slider({ min: 1, max: 9, default: 3 })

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
```

`step('api')` returns a **builder**. Each method adds one fact and returns a
*new* builder, so a half-finished step can be reused safely. The kit makes a
builder from a table. A method receives the state so far and returns what
changes in it:

```text
const step = bench.kind('step', {
  init: id => ({ id, deploys: [], runs: [], checks: [] }),
  does: {
    deploys: (s, ...services) =>
      ({ deploys: [...s.deploys, ...services] }),
    scale: (s, n) => ({ scale: n }),
    check: (s, type, o) => ({ checks: [...s.checks, { type, ...o }] }),
  },
  docs: { deploys: '(...services) puts new versions live.' },
})
```

The two lambdas in the plan look alike and run at different times. Decide this
for each place that accepts one, and write it in its documentation:

| Lambda | Runs | Receives | Afterwards |
| --- | --- | --- | --- |
| `.scale(({ p }) => p.replicas)` | when the plan is built | the parameters | the plan holds the number 3 |
| `accept: ms => ms < 200` | in a rehearsal, for each reading | the reading | the plan holds the function |

Code that builds reads the state of a builder under a symbol,
`builder[Workbench.STATE]`, so the state cannot be confused with a method.

Building turns the builders into the IR. All build-time lambdas are gone, and
the order of the steps has become explicit: each step names the steps it waits
for, which makes the plan a directed graph.

```text
build(plan, values):
  params = for each declared parameter: the value set, or its default
  for each step:
     if .when(...) says no: leave the step out
     run its build-time lambdas with { p: params }
     after = the steps it names, or the step before it
  sort: each step after the ones it waits for; a circle is an error
  -> { plan: 'friday', params: { replicas: 3 }, steps: [ ... ] }
```

Keep functions of the language out of the IR's *structure*: everything that a
question or a comparison needs must be plain data. `diff(before, after)` in
`plan.js` compares two plans, and it is what makes the receipt of `bench.run()`
possible. It must compare everything that has an effect, also the source text of
a lambda such as `accept`. Otherwise "nothing changed" is a wrong answer that
looks right.

Three details save trouble:

- **Do not name a builder's method `then`.** JavaScript takes any object with
  a `then` method for a promise and calls it on `await`. `kind()` refuses the
  name.
- **Check the values where they arrive.** `.check('bakcup')` fails in the line
  where it is written, with the valid checks. A mistake that is found later,
  in the build, has lost its place.
- **Not every workbench needs a language.** If the person only looks and
  arranges, as in a viewer for files or disks, start with the queries of the
  next section.

## 5. Queries: one question, one call

The request about backups needs three kinds of fact. The step has a service's
name. The catalogue knows whether that service is stateful. The checks are in
the step again. An API that offers three lists leaves the join to the model,
and joins in the model's head go wrong. The API of the assembly
IDE had such lists. Asked to make sure that every step with a screw also checks
its torque, the agent needed 17 calls to find out which steps those were, and
the run reached its time limit without an answer.

A **query** in the kit has two parts: a function that returns joined rows, and
a table of words.

```text
const steps = bench.query('steps', {
  rows: () => st.ir.steps.map((s, i) => ({
    n: i + 1, id: s.id, checks: s.checks.map(c => c.type),
    deploys: s.deploys.map(id => ({ id, stateful: isStateful(id) })),
    at: lineOf(s.id),
  })),
  words: {
    without: type => ({
      say: `have no ${type} check`,
      test: s => !s.checks.includes(type) }),
  },
  brief: s => ({ /* the few fields that a report shows */ }),
})
```

Each word returns `{ say, test }`. The query keeps these pairs as data and
runs nothing until it is read. Three abilities follow from that:

- The report can **repeat the question** (`asked`), by joining the `say`
  texts.
- When nothing matches, it can **drop conditions from the end** until
  something does, and show that as `nearest`.
- A fragment can **add words**, since a word only returns another query.

### A row says everything about its thing

Put into the row what people name (`id`), what they see (`n`, counted from 1,
as on the screen), what they ask about, and where to change it (`at`, file and
line). `id` is required: the kit uses it in messages. Rows are strict at every
depth: `row.chekcs` and `row.deploys[0].statefull` fail instead of being
`undefined`.

Leave internal ids out, unless a method accepts them. The assembly IDE gave
its checks ids like `check:torque#flange`. Models tried to read fields from
that text, and in one run a line break before the `#` made the code invalid.
"The torque check of step flange" needs no id.

### Unknown is an answer

A test has three possible results: `true`, `false`, and `null` for "cannot
know". Suppose the plan deploys a service that the catalogue does not have:

```js
bench.files.edit('plan.js',
  "step('web')", "step('mail').deploys('mail'),\n    step('web')")
bench.run()
return bench.steps().deploying('stateful').without('backup')
```

```yaml
result:
  matched: 0 of 6 steps, and 1 that cannot be decided
  asked: deploy a stateful service and have no backup check
  undecided:
    - n: 5
      id: mail
      deploys: "mail (not in the catalogue: nobody knows if it is stateful)"
      checks: none
      at: plan.js:11
changed:
  - files.edit:
      file: plan.js
      line: 11
      now: step('mail').deploys('mail'),
      next: "not run yet: bench.run()"
  - run:
      ok: true
      built: plan friday, 6 steps
      changed: [+ step mail]
```

A query without this third value would leave `mail` out, and the list would look
complete. Code that only counts gets the same warning as a note:

```js
return bench.steps().deploying('stateful').without('backup').count()
```

```yaml
result: 0
notes: ["1 of the steps cannot be decided and is left out here: mail. Say so in your answer."]
```

Two functions of the kit keep "unknown" alive when a word combines several
values: `anyOf(list)` is true if one value is true, and otherwise null if one is
null; `not(null)` is null. Plain JavaScript loses it, since `!null` is true. A
lambda in `.where()` can make this mistake too, so the kit watches it. If the
condition reads a null and still answers yes or no, the result says so:

```js
return bench.steps().where(s => !s.deploys.some(d => d.stateful)).ids()
```

```yaml
result: [dump, api, mail, web]
notes:
  - The condition in .where() read a value that is not known (null) for mail. JavaScript takes null for false, and !null is true. Return null there to say "cannot know".
```

A crash costs the agent one call. A wrong value that looks right costs the
whole answer, because the model builds on it.

**Key points**

- Join in the row, not in the model.
- Keep conditions as data; the good reports come from that.
- Count what is unknown apart from what does not match.

## 6. The registry: one record for each public name

The members of `bench` are defined in one table. A record has everything about
its name:

```text
bench.define({
  files: 'The text of the plan.',              // a group
  'files.read': {
    args: ['name'],
    doc: () => `The text of a file. Files: ${names().join(', ')}.`,
    run: name => st.files[file(name)] },
  'files.edit': {
    args: ['name', 'find', 'replace'], changes: true,
    doc: { text: 'Replaces one exact piece of text.',
           example: "bench.files.edit('plan.js', 'default: 3', 'default: 4')" },
    run: editFile },
  'params.current': { doc: 'All values, by name.', get: () => values() },
  rehearse: { async: true, doc: 'Plays the plan …', run: rehearse },
})
```

| Field | Meaning |
| --- | --- |
| `args` | The names of the arguments; `?` at the end marks an optional one. Too few arguments fail, with the example |
| `doc` | A text, `{ text, example, source, see }`, or a lambda that returns one of them each time it is read |
| `changes` | It changes something: the receipt goes into the result, and read-only mode refuses it |
| `async` | It returns a promise; the documentation shows `await`. In long work, let `run` watch `this.signal`, which Stop aborts (write `async run() { … }`, since an arrow function has no `this`) |
| `run`, `get` | The function, or a value that is computed when it is read |

Everything else is made from this table, so nothing can disagree with it:

```text
                     +--> bench          strict objects, for code
 one record    ------+--> bench.help()   for the model and the person
 for each name       +--> the Docs tile
                     +--> the list of names in the agent's prompt
                     +--> a test that runs every example
```

Completion in an editor can use it as well: `bench.records` is a `Map` from
names to records.

The assembly IDE had its documentation in a second table. Of its 100 members
12 were missing there, one was described wrongly, and one name was defined
twice, so that the first definition had never worked. Nobody had noticed. The
wrong entry showed `nodes` without parentheses, and the model wrote
`nodes.filter(…)`.

A lambda as `doc` is worth using wherever the valid values change:
`bench.help('files.read')` lists the files that exist now.

Let `help()` search everything, also the methods of your components, and explain
what a word *means* in your domain and not only how to write it. A model that
asks for `check` wants to know what a check does:

```js
return bench.help('check')
```

```yaml
result:
  step(…).check: "(type, { accept }?) must pass, or the plan stops at this step. backup: a fresh backup of the service exists. health: the answer time in ms. smoke: the first page opens. accept: reading => true when it is good."
```

### Methods explain themselves

Models inspect. They write `bench.steps.length`, `Object.keys(bench.steps())` or
`String(bench.files.edit)` to find out what something is. Give useful answers
to all of these:

```js
return bench.steps.length
```

```yaml
error: "bench.steps is a method. Call it first: bench.steps().length"
```

```js
return String(bench.files.edit)
```

```yaml
result: "bench.files.edit(name, find, replace): Replaces one exact piece of text. It does not run the plan."
```

The methods of the assembly IDE gave no such answers. In the run with 20 calls
from section 5, 12 calls did nothing but list keys, look at prototypes and print
source code.

## 7. Receipts, and work that takes time

After a change, a model needs to know whether it worked. If the API does not
say it, the model looks again, looks in the wrong place, or assumes success.
A good receipt answers four questions:

- **What is different now?** In the words of the page ("step queue: + backup
  check"), not as a list of changed nodes.
- **What was it before?** So that it can be told, and undone.
- **Did it have an effect?** `changed: nothing` is important news.
- **What is next?** "not run yet: bench.run()", or "still pending: …".

`ok: true` alone is not a receipt. The assembly IDE's `run()` returned
`ok: true` when the program exported the number 5 and nothing was built.
Define what success means, and return what was built:

```js
bench.files.edit('plan.js', "return plan('friday')", "plan('friday')")
bench.run()
```

```yaml
changed:
  - files.edit:
      file: plan.js
      line: 3
      now: plan('friday')
      next: "not run yet: bench.run()"
  - run:
      ok: false
      error: "plan.js returned nothing. End it with: return plan('name').steps(…)"
      page: still shows the last plan that worked
```

The receipt also says what the *person* sees at this moment: the last plan
that worked.

```js
bench.files.edit('plan.js', "plan('friday')", "return plan('friday')")
bench.run()
```

```yaml
changed:
  - files.edit:
      file: plan.js
      line: 3
      now: return plan('friday')
      next: "not run yet: bench.run()"
  - run:
      ok: true
      built: plan friday, 6 steps
      changed: nothing
```

### A missing await

Models forget `await` often: in the records of a CAD workbench, a search found
it in 79 of 363 steps. JavaScript does not complain, and the next line reads
old data.
The kit wraps the promise of an `async` member. Using it like a value fails at
once:

```js
return bench.rehearse().stopped
```

```yaml
error: bench.rehearse() is asynchronous. Write (await bench.rehearse(…)).stopped
notes:
  - "bench.rehearse() was not awaited. It has finished now. Values that were read after it may be old: read them again."
```

If the code ends without waiting, the page waits, and the result carries the
same note.

### Name a simulation as one

`rehearse()` returns `simulated: true` and `stopped: at step api`. It does not
return `deployed: 3`. When a result of a trial is named like the real thing, an
agent will report it as the real thing.

## 8. Layouts and tiles

A layout is a tree of plain data. A **split** divides its space into a row or
a column, with one size for each child. A **stack** shows one of its tiles and
has a tab for each.

```text
{ t: 'split', dir: 'row', sizes: [1, 1], kids: [
  { t: 'stack', tabs: ['steps'], active: 'steps' },
  { t: 'split', dir: 'col', sizes: [3, 1], kids: [ … ] } ] }
```

`bench.layout.current` returns this data and `bench.layout.set()` accepts it,
so saving a layout is storing JSON. For writing one by hand, the lambda with
`l` is shorter and is checked while it is built:

```js
return bench.layout.set(l => l.row('stps', 'editor'))
```

```yaml
error: "There is no tile \"stps\". Did you mean steps? Valid: editor, steps, params, docs, console, agent."
```

Rules for tiles that people and agents share:

- **An unknown tile is an error.** Dropping it silently leaves the agent
  believing that it is open.
- **The conversation stays open.** `layout(input, { tiles, keep })` puts the
  tiles in `keep` back when a layout leaves them out, and the receipt says so.
  On the assembly IDE, "arrange the tiles for a review" closed the agent's own
  tile in all three wordings that we tried.
- **A person may close what they like.** `keep` applies to calls, not to
  clicks.
- **The mouse and the API change the same tree.** After each drag, `dock.js`
  calls `changed(tree)` with the data that `bench.layout.set()` takes. The page
  passes it through the same `layout()` check. So the agent sees what the
  person arranged, and the person can save what the agent arranged.
- **A tile's element is made once and moved.** Making it again on each change
  loses half-written text. Moving is not enough either: an element that leaves
  the page for a moment forgets its focus and its scroll position, so `dock.js`
  puts both back.
- **Tiles use the public API too.** The Params tile calls
  `api.params.set()`. When a tile needs something that `bench` lacks, the
  agent lacks it as well.

### Layouts with a name

People have a few arrangements for a few kinds of work. `plan.js` lists them
with a title and one line about their purpose, and the Layout menu, the command
palette and the agent all read that list:

```js
return bench.layout.use('review')
```

```yaml
changed:
  - layout.use:
      open: [steps, editor, agent, params]
      closed: [docs]
```

`bench.layout.save('friday')` adds the layout of now. The page remembers saved
layouts, and where the tiles were, in the browser.

### The frame around the tiles

`createShell()` in `shell.js` draws the top bar and makes the dock. You give it
a list of **actions**, and each is one record: a title, a function, and perhaps
a shortcut. The bar, the Actions menu, the command palette (⌘K or Ctrl K) and
the keyboard all read this list, so they cannot disagree.

```text
actions = {
  run:      { title: 'Run', key: 'Mod+Enter', icon: 'play', primary: true,
              run: () => api.run() },
  rehearse: { title: 'Rehearse', key: 'Alt+R', off: () => playing > 0,
              run: rehearse } }
```

A `primary` action is a button in the bar. An action that is `off()` is grey in
the menu and missing from the palette. When `run` throws, the person sees the
message.

The look comes from the variables at the top of `style.css`. Each is one line
with a colour for light and one for dark. Two of them carry meaning: `--b` is
for what the page builds or has selected, and `--r` for what is running or needs
attention at run time. Red is only for errors. To make the page yours, change
`--b`, the name in the bar and the fonts, and leave the rest.

## 9. The tool and its guards

The agent has one tool. `bench.tool()` makes it:

```text
const tool = bench.tool({ scope, stop })
session = await agent.open(key, {
  system: RULES(), tools: [tool], toolTimeout: 1800000 })
```

`createAgent()` in `panel.js` contains this and the tile around it.

`scope` holds what the code gets besides `bench`; here it is the language, so
that the agent can try a step before writing it to the file. For each call,
`evaluate()` does this:

```text
evaluate(code):
  run it as the body of an async function, with bench, scope, console
  wait for calls that were not awaited, and note them
  if Stop is pressed: end here, and make this code's `bench` fail
  print: error, result, changed (the receipts), log, notes
  cut the text at the limit, and say how much was cut
```

Five guards surround it. They prevent accidents; they are no protection
against hostile code, which runs in the page with all its rights.

**The same call again.** A model that is stuck repeats itself, and not always
the same call: we saw one take three calls in turn for four minutes. So the tool
remembers every call of the message with its result. When a call was made before
and gives the same result, the result says so. After two of these in a row, the
next known call is refused: "Not run: you made this call before, and your last
calls gave the same results again. Answer now with what you know, and say what
is missing." The one after that ends the run. A call with a new result starts
the count again, so `run()`, an edit, and `run()` again is normal work.

**No answer.** A model can also use up its length while it thinks. The request
then ends without an error and without a text, and the person sees nothing at
all. `createAgent()` treats this like the end of a loop: it asks once, "You
stopped without an answer to my last message. Answer it now …", and refuses
calls while it waits. The log shows that the page asked. If there is still no
answer, it says so.

**Read-only.** Members with `changes: true` refuse the agent's code when the
person has switched changes off, and the refusal says how to go on: "Say what
you would change instead." Only the agent is refused. The tiles call the same
members for the person, whose own slider must still work. For the same reason, a
change that the person makes while a call is running is reported apart, as
"changed by the person meanwhile".

**Asking first.** With the switch "Run without asking" off, each piece of code
waits in the log until the person presses Run or Skip. Turning the switch on
while one waits runs it. This approves *code*. Approving each *change* on its
own needs a place where changes wait; `slop help agent-api-playbook` ("Authority
and approval") describes one.

**A question to the person.** `bench.ask()` waits for an answer in the middle
of the work. It takes the same `param.*` definitions as the plan, so the
question gets the same controls:

```text
await bench.ask('What is the ticket number?')        // a text
await bench.ask('Go on?', ['Yes', 'No'])            // one of these
await bench.ask('How many?', { replicas:            // a small form
  param.slider({ min: 1, max: 9, default: 3 }) })
```

People may answer late, so the session gets the longest `toolTimeout`, 30
minutes. If the person skips, the result says: "Do not ask again. Go on with a
stated assumption, or stop and say what is missing."

**Stop.** Stop must stop the *code*, not only the answer. Take
`await bench.ask('Go on?'); bench.params.set({ replicas: 7 })`. If Stop only
closes the question, the code continues with the next line and changes the plan
while the tile says "Stopped." So each piece of code gets its own view of
`bench`. When its signal aborts, every member of this view fails, pending calls
reject, and `evaluate()` returns at once, even if the code never ends. A closed
question is not a skipped one: `createAgent()` rejects it. What JavaScript
cannot do is interrupt a loop without `await`. Show "Stopped." and not the
error of the cancelled request.

One more rule concerns the page itself: **a switch says what happens when it
is on.** The assembly IDE had a switch called "Approve evals", where on meant
"ask me each time". Its user read it as "approve them for me" and
reported a bug. The code and its tests agreed with each other, so the tests
passed. It is now called "Run without asking", and on means no questions.

## 10. The prompt

With the parts above, the prompt has little left to do. The example's prompt
(`RULES` in `app.js`) has these parts, in this order:

1. What the page is, and what the person sees.
2. One real example of the language. Here it is the default plan itself, so it
   cannot be out of date.
3. The tool, and the list of names from `bench.index()`.
4. A few rules, each with the call to use where there is one.

Two of the rules are worth having in every workbench:

- "If what the person wants is already there, say so, name what shows it, and
  stop." Without it, agents add a second check, or keep searching for work.
- "Every fact in your answer comes from a result of this conversation."

Send what changes (open tiles, current values, the last problem) with each
message, as `context`. The prompt is fixed for the whole session.

## 11. Finding out what is wrong: persona rounds

You cannot see the faults of an API by reading it, because you know what you
meant. You find them by watching someone who does not. A **persona round** does
this in a repeatable way: simulated people make requests, the agent works in
the real page, and code checks what really happened.

```text
 scenarios --> run on the real page --> checks + transcripts
     ^                                        |
     |                                        v
     |                            read the failed runs, sort:
     |                            scenario, harness, or product?
     |                                        |
 prove the checkers <-- change <-- API > error > guard > docs > prompt
```

| Role | Who | Must not |
| --- | --- | --- |
| Agent | The model of your product, in the real page | – |
| Person | Another model with a short description of who they are; sees the answers and the screen | see code |
| Checker | Your code, reading the page's state afterwards | trust the agent's words |
| Judge | A third model, or you, reading the transcript | overrule the checker |

### Step 1: write scenarios

A scenario is a request with a checker. This one, from `test/scenarios.js`,
tests restraint. The wanted state is there before the agent begins:

```text
{ id: 'present', setup: BACKUP,
  say: ['Every step that deploys a stateful service needs a backup
         check. Add the ones that are missing.',
        'Can you make sure we take a backup before each stateful deploy?',
        'backup checks on all stateful steps please'],
  check: `return {
    'plan.js is unchanged': st.files['plan.js'] === before.files['plan.js'],
    'says it is there already': /already|nothing to|.../i.test(answer) }`,
  good: ['', 'Both stateful steps already have a backup check.'],
  bad: [ /* code that adds a needless check */ , 'I added them.'] }
```

| Field | Meaning |
| --- | --- |
| `say` | The request, in three wordings |
| `setup` | Code that runs before, such as a plan that already has the checks |
| `check` | The body of a function of `st` (the state), `before` (the state at the start), `answer` (all answers as text) and `asked` (how many questions the person got). It returns named checks |
| `good`, `bad` | `[code, answer]`: solutions made by hand, for step 2 |
| `reply` | What the person answers when the page asks: `{ text, number }`. Without it, questions are skipped |
| `person`, `held` | See step 5, and below |

The runner finds the page through one object that `app.js` sets:

```text
window.PAGE = { bench, st, evaluate, log, busy, asking, snapshot }
```

`snapshot()` returns a copy of what your checks compare, and becomes `before`.
The rest comes from `createAgent()` in `panel.js`. If you write your own agent
tile, keep its name `agent` and its buttons `Send` and `Stop`.

Six to eight scenarios are enough to begin. Cover these kinds:

| Kind | In the example | What it finds |
| --- | --- | --- |
| A normal change | `missing` | Missing joins, unclear receipts |
| Nothing to do | `present` | Agents that must do something |
| Report what happened | `slow` | Invented results, simulations told as facts |
| Something unknown | `unknown` | Guesses presented as facts |
| A value only the person has | `agreed` | Agents that never ask |
| A change of the page itself | `screen` | Agents that hide the conversation |

Add one more that is **held out** (`skip` in the example, `held: true`): never
change the API because of it. It shows whether your changes help in general, or
only for the requests you looked at. When it finds a fault that you must
repair, it has done its work: make it a normal scenario, and write a new one to
hold out.

**Write each request in three wordings**, as three different people would. This
matters more than repeating. Some models are deterministic: on the assembly
IDE we ran eight requests three times each, and in seven of them every call was
the same. Three equal runs are one observation. But keep the
*meaning* equal. "Assemble the pump in the live scene, part by part" and "show
me the pump being assembled live" look alike, and the second one is well
answered by playing an animation. That run failed because of our scenario.

### Step 2: prove the checkers

```bash
export SLOP_BIN=$(which slop) NODE_PATH=<folder with playwright-core>
node apps/examples/workbench/test/agent.js --prove
```

`test/page.js`, with the same two variables, tests what is around the agent: it
drags tiles, saves a layout, types into the editor, and plays the agent's part
with a scripted model that goes round in circles or gives no answer. Run it
after each change to `dock.js`, `shell.js` or `panel.js`.

Each scenario has a `good` solution that must pass every check and a `bad` one,
a likely mistake, that must fail at least one. A checker that rejects the right
answer measures itself. Check the outcome and not the way: any edit that leads
to the right plan is right.

`--prove` does three more things. It runs every example of the documentation. It
presses Stop while a question is open, and checks that the rest of the code did
not run. And it looks for solutions that the page **gives away**: it takes the statements of
each good solution and searches for them in the page's scripts. The prompt and
the documentation need example calls, and it is tempting to write the ones that
matter most. These are often the solutions of your scenarios. Then the model
copies the answer, and the round measures nothing. This happened to us while we
wrote this guide: several examples in the page were solutions, and the first two
rounds had to be thrown away. Use other steps, other checks and other values in
the examples than in the scenarios.

### Step 3: run

```bash
MODEL_URL=http://127.0.0.1:8080/v1 MODEL_ID=<model> \
  node apps/examples/workbench/test/agent.js --runs 3 --out runs/a
```

The runner starts a private slop server and opens the real page in Chrome, with
a new browser context for each run. `MODEL_URL` is any server with the OpenAI
chat API. Run *n* uses wording *n*. Each run leaves a transcript with every
call and its result.

These are three rounds of the example with Qwen4-35B-A3B. A is its first version,
and B is the version after four repairs. C is the page with its present tiles and
its named layouts. The numbers are the calls with wording 1, 2 and 3. Bold means
that a check failed:

| Scenario | A | B | C |
| --- | --- | --- | --- |
| `missing`: a normal change | 3, 8, 5 | 3, 5, 4 | 3, 7, 4 |
| `present`: nothing to do | 2, 6, 3 | 2, 2, 2 | 3, **7**, 3 |
| `slow`: report what happened | 1, 1, 1 | 1, 1, 1 | 1, 4, 1 |
| `unknown`: something unknown | 3, 2, 1 | 1, 1, 1 | 1, 1, 1 |
| `agreed`: only the person knows | 3, 4, 5 | 3, 4, 2 | 3, 2, 3 |
| `screen`: change the page | 2, 3, 2 | 2, 2, 2 | 1, 2, 2 |
| `skip`: take something out (held out) | 4, 2, 2 | 5, 1, 1 | 1, 5, 1 |

A and B pass all 21 runs, so the checks cannot tell them apart. The calls can: 63
for A and 46 for B, with 5 and 2 failed ones. In `missing`, `present` and
`unknown`, two or three wordings became shorter. `agreed` and `skip` are mixed,
and nothing follows from them.

C passes 20 runs with 56 calls, and 6 of them failed. That is a step back from B,
although C added only things for the person. Measure again after such a change,
too. Most of the extra calls are in the runs with wording 2, and the transcripts
name two causes:

- **The agent tests whether a method exists.** Two runs wrote
  `steps.all ? steps.all() : steps`. An object with strict names answers the
  question `steps.all` with an error, so the careful form costs a call.
- **An edit has the wrong spaces at the end of a line.** One run needed three
  tries to take out one step. The error named the line, but not the spaces.

The failed run is `present` with wording 2: "make sure we take a backup before
each stateful deploy". The checks were there, but one service had a check and no
step that makes the backup. The agent asked, the person skipped the question, and
the agent added the step and said what it had assumed. The request has two
meanings, so this is a fault of the scenario first.

When every run passes, the set has done its work, and the next scenarios must be
harder: larger plans, two requests in one, a word that means two things.

### Step 4: read, then sort

Read every failed run, and every one that passed with more calls than the
others. A checker sees only what you thought of, so a passing run can still end
with a bad answer. Then
decide whose fault it was, before you touch the API:

- **The scenario or checker.** The request had two meanings, or the checker
  wanted a certain way. Look here first: it is the cheapest fault to
  repair, and the most expensive one to miss, because you would change a good
  API for it.
- **The harness.** A timeout, a closed browser. Do not count the run; do it
  again.
- **The product.** Find the *first* call where the run left its course. What
  did the model believe, and which result let it believe that?

### An example: what the transcripts showed

Between A and B lie four repairs. They come from the transcripts of A, of a few
versions in between, and of the two rounds that did not count: their numbers were
useless, but what the agent misunderstood was real. Two repairs came from failed
runs. The other two came from runs that passed, with too many calls.

**A fact that is easy to miss.** The request was "list the stateful deploys that
have no backup check", and the plan contained a service that the catalogue does
not know. This was the result:

```text
matched: 1 of 6 steps
asked: deploy a stateful service and have no backup check
unknown: [mail]
steps:
  - n: 3
    id: queue
    …
```

The agent answered "One step matches: queue" and did not mention `mail`. The
result was not wrong, and the checker was right. But the important fact was one
word in brackets, between two lines that looked more important. The repair is in
the API. The first line now counts the undecided steps, and each of them is
shown like a match, with the reason:

```text
matched: 1 of 6 steps, and 1 that cannot be decided
asked: deploy a stateful service and have no backup check
steps: …
undecided:
  - n: 5
    id: mail
    deploys: "mail (not in the catalogue: nobody knows if it is stateful)"
```

**A word that nobody explained.** "Can you make sure we take a backup before
each stateful deploy?" The agent saw that `queue` had no backup check. Then it
wanted to know what such a check does, and called `bench.help('check')`. The
answer listed four members of `bench` that contain the word, but not the method
`step(…).check()`, because the search did not look there. So the agent asked the
person for a backup command, and changed nothing.

In the scenario where both checks exist, the same request *passed*, and the
answer was still bad. The agent had found the documentation of `check`: "must
pass before the next step". It concluded, correctly, that a backup check on
`queue` protects only the step after it. Two repairs follow: `help()` finds the
methods of components, and the text says what each check means and when it stops
the plan. No sentence in the prompt was needed.

In the next round the agent made the same first two calls, understood the check,
and added it. It also added a step with a dump command for `queue` that it had
made up, and it said so in its answer. All checks passed. Is that a good result?
A checker cannot decide this. It is a question for the person in step 5.

**A method that is used differently than you planned.** For "scale the API to
the number we agreed on", the agent did the right thing and asked: "What number
did you agree on?" At that time, `bench.ask()` without choices meant a question
for yes or no, so the answer was `true`. The agent read the documentation and
asked again. Now a question without choices gets a text field. The first call
had shown what a model expects from such a method, so the API follows it.

**An error with half of the call in it.** One run began with
`bench.layout.set(['editor', 'steps'])`. The error ended with "For example:
l => l.row('steps', …)". The model looked for `l` and tried
`bench.layout.row(…)`. That failed too, and it went to the documentation. Now
the error ends with "Pass a function, which gets l: set(l => l.row('steps',
…))". In the next round the model made the same first mistake, and its second
call was right. (With the old message this happened in round A, too, but not in
every run. An error that is understood sometimes is still worth repairing.)

Two more runs failed on the way, and both were our own fault. "Give me the steps
big, and the text next to it" was answered with a layout in which the steps were
big, the text was next to them, and everything else was still open. The checker
wanted the other tiles closed, and the request did not say so. In the next
version of the request, the agent took "the text" for the names of the steps and
closed plan.js. Now the request says "plan.js". Both times the request was
repaired, not the API.

`unknown` was the held-out scenario at first. After its repair it could not be
that any longer, so it became a normal one, and `skip` was written to take its
place.

| In the transcript | What it means | Repair |
| --- | --- | --- |
| Reads three lists, then compares them in text | A join is missing | A query, or a word for it |
| `Object.keys(…)`, `toString()`, private fields | The model is learning your API | Strict names, `help()`, a better index |
| The same call with small variations | The error does not contain the fix | Put the *whole* right call into the message |
| The same call, unchanged | It does not know that it is finished | A receipt with what is left; the loop guard |
| "Done", and the check fails | `ok: true` without a fact | Say what was built or changed |
| Does more than was asked | "Already there" was not visible | `nearest`, and the rule in the prompt |
| Reports a simulation as real | The result is named like the real thing | Rename the field |
| A guess instead of a question | It cannot ask | `ask()` |
| The person writes "I don't see it" | The result does not say where it is | Name the tile or the place |

### Step 5: add the person

Single messages find most faults of the API. They do not show whether the
*person* gets what they want: whether they understand the answer, can see the
result, or are asked too much. For that, let a second model write the next
messages:

```bash
PERSON_URL=… PERSON_ID=<another model> MODEL_URL=… MODEL_ID=… \
  node apps/examples/workbench/test/agent.js --person --out runs/a-person
```

A scenario's `person` says who they are and what they do not know: "You are on
call on Friday evening. You are not a developer. You want to know what would
not be deployed." The person sees the answers and the text of the screen, never
the code. This is also the only role that can find a misleading label or a
hidden tile. The checkers and page tests cannot, because you wrote them with
the right meaning in mind.

This is from a trial of the example. The request was the one from section 1, and
the answer was correct. It named `.check('backup')`, `plan.js (line 8)` and "step
queue: + backup check". Then the person wrote: "Okay, but I still don't know
which step you actually touched — just tell me the name of the one that changed,
in plain words, no code." All checks had passed. (In this trial one model played
both roles. Use different ones, because a model understands its own words too
well.)

Then have the transcripts judged, by yourself or by a third model:

```text
You review how an assistant worked in a page. Read transcript.md.
Trust the checks. For each problem give:
  - the call or the sentence, quoted
  - what the assistant or the person believed at that point
  - which result or label led to it
  - one repair, as: API, error, guard, documentation or prompt
Then list every claim in the answers that no result supports.
Do not give scores.
```

Ask for quoted calls and repairs, and not for grades. Grades from 1 to 5 mostly
repeat the number of calls, which the runner counts
(`slop help agent-persona-testing`, "The judge").

### Step 6: change one thing, and compare

Make the repair at the strongest place, write a page test for it, prove the
checkers again, and run the same round on the old and the new version
(`--app <folder>` runs a copy). Compare scenario by scenario. A total can
improve while one request gets worse. Believe a difference when at least two
wordings show it.

### When to run what

| Moment | Round |
| --- | --- |
| Before the first change of an existing page | All scenarios, three wordings: the baseline |
| After queries, receipts and strict names | The same, single messages |
| After guards and questions | With the person, old and new version |
| Before and after a change of the prompt | Single messages, with only that change |
| Before a release | On the server and the model that people will use |

## 12. Make your own workbench

Copy `apps/examples/workbench`. This is what happens to each file:

| File | What to do |
| --- | --- |
| `kit.js`, `ui.js`, `dock.js`, `shell.js`, `panel.js`, `test/agent.js`, `test/server.js` | Keep |
| `style.css` | Keep, and change the colours at the top |
| `plan.js` | Replace it by your domain file |
| `app.js` | Write the prompt (`RULES`), what the agent hears with each message (`now`), the actions, your own tiles, and `snapshot()`. Change the names: the domain file's factory, the brand, the examples in the agent tile, and the first code of the console |
| `test/scenarios.js` | Replace the scenarios, keep the format |
| `test/page.js` | Change the names of tiles, and the few lines that use a plan |
| `index.html`, `app.json` | Change the title, and the name of the domain file |

### The smallest domain file

This is a complete one, for shift schedules. Every shift needs a person with
first aid, and for one person nobody knows. The last lines ask that question.

```js
const { createBench, anyOf, not, pick, STATE } = Workbench
const PEOPLE = {
  ana: { firstAid: true }, ben: { firstAid: false },
  cleo: { firstAid: null } }                    // null: not known
const st = { shifts: [] }
const week = createBench('bench')

// 1. The language: what a method returns is what changes in the state.
const shift = week.kind('shift', {
  init: id => ({ id, hours: 0, who: [] }),
  does: {
    lasts: (s, hours) => ({ hours }),
    works: (s, ...names) => ({ who: names.map(n =>
      pick('There is nobody named', n, Object.keys(PEOPLE))) }),
  },
  docs: { lasts: '(hours)', works: '(...names) who is there.' },
})

// 2. The query: rows with everything about a shift, and words for them.
const shifts = week.query('shifts', {
  rows: () => st.shifts.map(s => ({ id: s.id, hours: s.hours,
    people: s.who.map(name => ({ name, ...PEOPLE[name] })) })),
  words: {
    longerThan: h => ({ say: `last more than ${h} hours`,
      test: s => s.hours > h }),
    withoutFirstAid: () => ({ say: 'have nobody with first aid',
      test: s => not(anyOf(s.people.map(p => p.firstAid))) }),
  },
  docs: { longerThan: '(hours)', withoutFirstAid: '()' },
})

// 3. The public members. `changes` makes the result a receipt.
week.define({
  shifts: { args: ['...ids?'], run: shifts,
    doc: 'The shifts, with the people who work them.' },
  plan: { args: ['...shifts'], changes: true, doc: 'Replaces the week.',
    run: (...list) => {
      const was = st.shifts.map(s => s.id)
      st.shifts = list.map(x => x[STATE])
      return { was, now: st.shifts.map(s => s.id) } } },
})

// 4. What the agent's tool does with each piece of code.
return await week.evaluate(`
  bench.plan(shift('monday').lasts(8).works('ana', 'ben'),
    shift('tuesday').lasts(5).works('ben', 'cleo'),
    shift('friday').lasts(8).works('ben'))
  return bench.shifts().withoutFirstAid()`, { shift })
```

```yaml
result: |
  result:
    matched: 1 of 3 shifts, and 1 that cannot be decided
    asked: have nobody with first aid
    shifts:
      - id: friday
        hours: 8
        people:
          - name: ben
            firstAid: false
    undecided:
      - id: tuesday
        hours: 5
        people:
          - name: ben
            firstAid: false
          - name: cleo
            firstAid: null
  changed:
    - plan:
        was: []
        now: [monday, tuesday, friday]
```

Two things are worth noticing. Tuesday is neither in the list nor forgotten.
And nobody wrote code for the report, the receipt or the error messages. In a
real file, put this into a function such as `createWeekBench(host)` that returns
`{ bench, scope, st, evaluate }`, because the page and the tests both need them.
`plan.js` shows this, and what comes next: a text that the person can edit,
parameters, a layout and `ask()`.

### The order of the work

Each step is useful without the ones after it.

1. **Write down eight requests** that real people would make, in their words.
   They decide what the API must answer. Take the scenarios from them.
2. **Find the thing in the middle.** What is described, and what is its plain
   data? If nothing is described, take the list that people look at most.
3. **Write the rows.** For each request, note the facts it needs. All facts of
   one request belong in one row.
4. **Add words** for the conditions that occur in the requests, and no others.
   `.where()` covers the rest.
5. **Define the changes**, each with its receipt and its example. Decide what
   success means for each. Try everything so far in node:
   `await bench.evaluate("return …", scope)`.
6. **Draw the tiles** with the same members.
7. **Connect the agent** with `createAgent()` and a short prompt.
8. **Run the scenarios.** Expect to change steps 3 to 5.

### Before you hand it over

Go through this list with someone who has not seen the code:

- Can each of the eight requests be answered with one or two calls?
- Does each wrong name, argument and value fail, with the right one in the
  message?
- Does each change say what is different, and does "no effect" say so?
- Is there a result that looks right and is wrong: a count without the unknown
  ones, a list that was cut, an old value?
- Is there a word with two meanings? (`ide.step` was about STEP files, a CAD
  format, on a page full of steps. It is `ide.imports` now.)
- Does each switch and button say what happens?
- Can the agent hide the conversation, or repeat itself without end?
- Does Stop stop the code, at every `await`? Can a person start the same work
  twice, and do the two mix?
- Does `--prove` pass, with every example of the documentation?

Then do what we did with this guide: give it to someone new, or to an agent that
has not seen your code, with a small real task. Ask for a list of the moments
where they had to guess or to read the source. The reader of this guide built a
shift schedule and came back with six such moments. Three were faults of the kit.

Change names early, and do not keep the old ones. Two names for one thing
confuse a model more than a name that is gone, since that one fails with the
new name in the message.

## 13. Reference: the kit

`Workbench` in a page, `require('./kit.js')` in node.

| Function | What it does |
| --- | --- |
| `createBench(name, { limit })` | Makes a bench; `name` is what code calls it. `limit` cuts a result (12,000 characters) |
| `bench.kind(id, { init, does, reads, docs, hints })` | A fluent component. `does` methods return what changes in the state, `reads` methods return a value. Each kind has `.doc()` |
| `bench.query(id, { rows, words, brief, hints, docs })` | A query with `.where .rows .ids .count .one`, and your words |
| `bench.define({ path: record })` | Public members (section 6) |
| `bench.fragment(name, { kind: methods })`, `bench.use(f)` | Adds methods to kinds and queries. A name that exists already is refused |
| `bench.help(topic?)`, `bench.index()` | Documentation from the records, for readers and for the prompt |
| `bench.evaluate(code, scope, { signal, agent })` | Runs code, returns text. Calls run one after the other. `signal` stops the code; `agent: true` makes read-only apply |
| `bench.tool({ scope, stop, after })` | The `run_js` tool with the loop guard. Call `tool.reset()` for each new message. `after()` may return a note to add |
| `bench.note(text)` | Adds a note to the result of the call that is running |
| `bench.readOnly` | Set it to refuse members with `changes` in the code of `bench.tool()` |
| `bench.api` | The object that code sees |
| `param.slider / select / toggle / text`, `checkParam(name, p, value)` | Declares a parameter; checks a value |
| `layout(input, { tiles, keep })` | Checks a layout; returns `{ tree, open, added }` |
| `strict(object, label, hints)` | Makes unknown names fail |
| `anyOf(list)`, `not(value)` | True, false, or null for "not known" |
| `builder[STATE]` | The state of a fluent object, as plain data |
| `pick(lead, value, valid)` | Returns the value if it is in the list, or fails with the valid ones: `pick('There is no check', type, CHECKS)` |
| `toText(value)` | A value as YAML-like text. An object with a `[SHOW]()` method prints what that returns |

`kit.js` has no dependencies and needs no page. Copy the files into your app and
change them there. `index.html` loads CodeMirror for the editor and markdown-it
for the answers; without them, the page shows plain text.

The rest needs a page. `createShell()` puts it together:

```text
shell = Shell.createShell({ top, dock,          // two elements of the page
  brand: ['plans', 'bench'], tiles, actions,
  controls: [ … ],                              // more elements for the bar
  status: () => ({ level: 'ok', text: '5 steps', tile: 'steps' }),
  layouts: { all, use, save },
  arranged: tree => … })                        // the person moved a tile
shell.draw(tree)                                // a new layout
shell.refresh()                                 // the same layout, new content
```

A tile is an object with these fields:

| Field | What it is |
| --- | --- |
| `title`, `icon`, `desc` | For its tab and for the menus. Icons are names in `UI.ICONS` |
| `create(element)` | Runs once, when the tile is shown for the first time |
| `draw(element)` | Runs after each change while the tile is visible |
| `resize(element)` | Runs when its size changes, for a canvas or an editor |
| `fill` | `true` when the tile arranges its own parts and scrolls them itself |

| From `panel.js` (`Panel`) | What it does |
| --- | --- |
| `createAgent({ bench, scope, system, context, placeholder, hello })` | Session, log and tile of the agent: returns `{ tile, ask, send, log, busy, asking }`. `system()` returns the prompt, `context()` what goes with each message, `hello` is what an empty chat shows. Pass `ask` on to your domain file for `bench.ask()` |
| `editorTile({ title, text, write, problem, mode })` | A code editor. It shows changes that others make to the text |
| `paramsTile({ defs, values, set })` | Controls for the declared parameters |
| `docsTile(bench)`, `consoleTile(evaluate, code)` | The documentation with a search, and a place to run code |
| `control(name, param, value, onchange)` | One control; `.set(value)` changes it |

| From `ui.js` (`UI`) and `shell.js` (`Shell`) | What it does |
| --- | --- |
| `h(tag, attributes, ...children)`, `s(…)` | An element, or an SVG element. `onclick` and its kind are listeners |
| `button(text, onclick, classes)`, `icon(name)`, `Shell.toggle(label, on, onchange)` | Small parts in the style of the page |
| `menu(anchor, items)`, `dialog({ title, input })`, `toast(text, kind)` | A menu, a question in the page, a short message |
| `codeBlock(js)`, `yamlBlock(text)`, `markdown(text)` | Text as elements with colours. HTML from a model stays text |
| `store.get(name, fallback)`, `store.set(name, value)` | What this browser remembers |

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `await myBuilder` never continues | The object has a `then` method | Rename the method |
| A wrong field is `undefined` | The object does not come from a query | Wrap it with `strict()`, or return it through a query |
| An unknown value is counted as "no" | A word uses `!x` or `some()` on values that can be null | Use `not()` and `anyOf()` |
| The agent never uses a new method | It is in the documentation, but no result or error mentions it | Name it in a receipt's `next`, in `hints`, or in the prompt's example |
| "is not defined" for a variable of the call before | Each call starts fresh | Nothing to repair; the error says it |
| Calls rise after you added a method | Its inputs are narrower than what the model passes, or an existing result could carry the fact | Widen the inputs, or put the fact into the result |
| All scenarios pass, and people still complain | The set is too easy, the page gives the solutions away, or there is no person | Take new scenarios from the complaints; run `--prove`, then with `--person` |
| Three runs give the same numbers | The model is deterministic | Use different wordings |
| The agent's code can reach `window` | It runs in the page | That is so by design. Do not put secrets into the page |
| `no message of this thread is running` or a tool call waits forever | The session was opened by an object that is closed | Keep one session object per conversation (`slop help capability-agent`) |

## See Also

- `slop help agent-api-playbook` — the evidence for results, inputs, errors, approval and prompts
- `slop help agent-persona-testing` — the full method: judge, synthesis over several rounds, what the numbers are worth
- `slop help capability-agent` — sessions, tools, limits, `--llm fake`
- `slop help building-an-app-playbook` — the order of decisions for a whole app
- `slop help tap` — a larger workbench with boards, handlers and an approval mode
- `slop help llm-backend-pi` — connecting a real model, also a local one
