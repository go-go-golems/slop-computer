---
Title: "Designing an agent's run_js API: the playbook"
Slug: "agent-api-playbook"
Short: "How to design the workspace object, results, errors, approval flow and prompt of an in-page agent that acts through one run_js tool, so it reaches the goal in few calls — with the evidence from Tap's five versions and persona rounds."
Topics:
- agent
- llm
- apps
- building
- testing
Commands: []
Flags: []
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
An in-page agent is a model that acts on an app through tools that run in the
app's page (`slop help capability-agent`). The design this page covers gives
the model one tool, `run_js`, whose argument is the body of an async
JavaScript function. The page runs it with a workspace object (`ws`) and the
app's own builders in scope, and returns the function's value as text. The
model then writes small programs instead of choosing among dozens of tools:
it can read three things, compare them and change one in a single call.

That freedom moves the design work from the tool list to the workspace. What
`ws` returns, how it fails, how it asks the person before changing something,
and what the system prompt says about it decide how many calls the model
needs and whether its answers are true. This page gives the rules that held
up, in the order of the work: the shape of the tool, results, inputs, errors
and guards, authority and approval, the prompt. Each rule names the failure
that produced it.

The evidence comes from Tap (`slop help tap`), whose builder agent went
through five versions while a simulated person used it on six tasks (the
method is `slop help agent-persona-testing`):

| Round | Version | Runs | Checks passed | Tool calls (failed) | Calls per run |
| --- | --- | --- | --- | --- | --- |
| pilot | v1 | 6 | 40/41 | 168 (5) | 28.0 |
| 1 | v2 | 18 | 119/123 | 288 (30) | 16.0 |
| 2 | v3 | 18 | 129/129 | 437 (54) | 24.3 |
| 3 | v4 | 18 | 128/132 | 354 (42) | 19.7 |
| 4 | v5 | 18 | 139/139 | 282 (36) | 15.7 |

Earlier agents built the same way add evidence where Tap has none. They are
an hours tracker's assistant (one `eval()` tool over a QuickJS sandbox), a
disk-usage workbench agent on slop, a CAD workbench agent measured with an
evaluation harness, and slop's own help and JavaScript APIs, tested with
coding agents as the persona. Rules from them name their project.

The model reached the person's goal in almost every run from the pilot on.
What changed between versions was the cost of getting there and the truth of
what the model said along the way. Round 2 is the instructive regression:
v3 added screenshots and a help search, and calls rose by half. Round 4 is
the instructive recovery: v5 made results report facts the model had been
working out for itself, and calls fell to the lowest count of any round.

## The shape: one tool, a workspace, text back

`run_js` is registered once, when the page opens the agent session
(simplified from Tap's `js/agent.js`):

```js
const session = await agent.open('tap:builder', {
  system: PROMPT,
  tools: [{
    name: 'run_js',
    description: 'Run JavaScript in the Tap page (an async function body) with ws, tap, ui, ' +
      'param, x, dash, handler, fragment, lib, console in scope. Return a value; it comes ' +
      'back as YAML. Changes go through ws and follow the person\'s mode (Auto, Ask, Read-only).',
    inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
    execute: ({ code }) => runJs(code),
  }],
});
```

`runJs` builds the function and calls it with the scope as arguments:

```js
const f = new AsyncFunction('ws', 'tap', 'ui', 'param', 'x', 'dash', 'handler', 'fragment', 'lib', 'console', 'help', code);
const result = await f(ws, scope.tap, scope.ui, /* … */ cons, help);
// → YAML of { result, log (console.log lines), notes (warnings from ws), plan (Ask mode) },
//   or "error: <message><hint>" — cut at 24,000 characters
```

Three properties of this shape matter for everything below:

- **Every call starts fresh.** Variables from one call are gone in the next.
  Models forget this, so an undefined name in a result should say so ("each
  run_js call starts fresh") rather than only "x is not defined".
- **The result is text the model reads once.** YAML of plain data, with the
  most important fields first, since long output is cut. A handle object
  (a board, a query) needs a readable form in that YAML, or the model sees
  `[object Object]`.
- **Changes go through one gate.** Every method that changes something calls
  one function (`mutate` in Tap) that applies the change, queues it for the
  person's approval, or refuses it, depending on the mode. A second path to
  a change bypasses the person: Tap's builder DSL had an `install()` that
  posted to the server directly, and a code review found that it ignored
  Ask and Read-only.

## 1. Results: report facts, not hints

The largest saving in Tap's history came from one kind of change. In round 3
many of the model's calls went to establishing facts that the page already
knew: which rows a table shows after the first three, what the run
picker displays, whether a handler it installed wrote any alerts, which
boot stages got slower in both runs. The prompt and the help told it how to
find each fact. v5 made the API return them, and the scenarios built around
those facts got cheaper:

| What the model had to establish | How it did so in v4 | What v5 returns |
| --- | --- | --- |
| rows beyond the first three, a chart's data | query again with `ws.rows` | `b.show({ panels, rows: { offset, limit } })`: rows as displayed, numbered, with a hint for the next page; a chart's first and last points |
| what the person's controls show | read the DOM, or assume | each param's `shows`, and `mismatch` when a control displays something other than what the queries use |
| which stages went up in both runs | compare in prose | `ws.compare(rows, { key, baseline })` → `up`, `down`, `upInAll`, `mixed`, `same`, signed differences |
| whether an install wrote alerts | install probe handlers, query the log | a receipt (`simulation.wouldEmit`, "a replay emits nothing", `now`) and `ws.emissions(name)`, which counts what was written |
| where a chart went | the person had to ask | `where: "this chat only, not a board: b.add … puts it on a board"` |

Between rounds 3 and 4, boot-compare went from 117 to 75 calls, oops-handler
from 52 to 29, the held-out memory-trend from 49 to 23 (every run in two
turns), and slow-cpu-panel from 35 to 22. One scenario, first-look, rose from
34 to 60, for a reason section 3 explains.

### Show the agent what the person sees

A board's internal state and its screen can disagree, and the person judges
the screen. Tap's `b.show()` reads the rendered page: formatted cells in
display order, the text of the option a picker shows, `EMPTY` and error
notes. It also states the disagreement when there is one:

```yaml
# b.show(), abridged
params:
  run: boot-19 (latest)        # the run the queries use, and what the picker says
panels:
  - id: recent
    shows: 40 rows
    rows:
      - "#": 1
        seq: "9,329"
        cpu: "0"
        lat_us: "8"
    more: '37 more: b.show({ panels: ["recent"], rows: { offset: 3, limit: 50 } })'
# and, when the picker has been changed without the board following it:
mismatch: ['run: the control shows "all runs" but the board uses "latest"']
```

Before this, agents reported the queries' value as "what you see" while the
person's picker said something else, and the person corrected them.

### Let code do arithmetic, set logic and comparisons

A model asked "which stages got slower in both runs?" reads a table and
answers in prose. In five of nine such answers across three rounds, Tap's
agent said that mm_init was the only stage slower in both; six were. The rows
were right, the reading was wrong. An answer that depends on a computation
should come from a method that computes it:

```js
const q = tap.events('boot.stage').where(e => e.run.in(['boot-16', 'boot-17', 'boot-18']))
  .groupBy(e => ({ stage: e.data.stage, run: e.run })).agg({ ms: e => e.data.dur_ms.sum() });
const d = await ws.compare(await ws.rows(q), { key: 'stage', by: 'run', value: 'ms', baseline: 'boot-16' });
// d.upInAll holds the six stages slower in both runs: mm_init, initcalls, rootfs, init,
// sched_init, rcu_init; d.mixed holds early_init, drivers, userspace
```

The prompt then says to answer from those lists. A prompt rule alone ("no
arithmetic in your head") did not stop first-look answers from reversing a
difference in round 4; the rule works when a method makes following it
cheap.

Arithmetic in code is not enough when the domain has a rule the model does
not know. Asked how many hours would be invoiced for September, the hours
tracker's model summed September 1–30 correctly and reported 304h 30m; the
invoice was 269h 30m, because only billed days count. The fix was a method
for the domain's own number (`ht.billing`), not a better sum. When people ask
for a number the business defines, expose the business's computation.

### Return values the model would otherwise assemble

A model copies a field more reliably than it builds one. The hours tracker's
assistant wrote links by hand, and bad links went from 0 in one run to 11 in
the next without any related change (it wrote commit links such as
`[a09063e](a09063e)`). Results now carry ready-made link, id and label
fields. The same holds for derived structure people ask about: the tracker
precomputes the gaps in a day and filters machine noise out of lists instead
of leaving it to the model.

### Keep counts, absences and coverage apart

A list result has three counts: how many entries matched, how many were
returned, and how many are shown. A statement about how many matched must
use the first. The disk workbench agent keeps them as separate fields, keeps
"absent" apart from zero (a missing date is not day zero), and reports
coverage, because a missing record cannot prove that nothing is missing.
Report success only after everything behind it has resolved: a table
reported as displayed must have rendered.

### Name a simulation apart from an effect

Tap runs a new handler over the newest 500 events in memory before it
installs it, and reported the result as `dryRun: { emitted: 1 }`. Reading
all nine alert runs of rounds 1–3 together showed the agent confusing that
dry run, the replay that builds the new rows, and the alerts in the log, in
every run. One concluded "Emitted alert events aren't being persisted into
the log this session" from `dryRun.emitted: 1`. The result now names each
part:

```yaml
# ws.install(…) in Auto mode, abridged
change: "replay: the whole log (10604 events) into new rows; the old version served until this one was live"
simulation: { sample: 500, applied: 500, keys: 4, wouldEmit: 0, note: "a dry run on the newest 500 matching events, in memory: it wrote no rows and no events" }
emits: a replay emits nothing, so old alerts are not made again; … ws.emissions("slow-alert") counts the events it wrote
now: …   # version, state, rows and lag after the call
```

### Say where a result lives

`ws.show(node)` draws a live chart in the chat. The person, looking at a
board, then wrote "I don't see that chart on the board" or the like in all
three memory-trend runs of round 3. The result now says "this chat only, not a
board", and the prompt asks every answer to say where its result is. Tap did
not add a parameter that lets the model choose a destination: "show me" is
not a request to change a board, and a destination parameter would let the
model make that change.

### Put the important part first, and say what was cut

The tool's output is cut at a fixed length, and a model rarely asks for the
rest. `ws.handler(name)` once printed the reducer's source before the
handler's configuration, and the cut removed the configuration. A result
that is cut should say how to get the rest (`more: …`), and a query that
stops at its row limit should say so in `notes`, not return 2,000 of 3,610
rows silently.

### Give a text-only model text

A screenshot reaches a model that does not read images as nothing. Tap's
`ws.screenshot` also returns the same view as text (`shows`) and `checked`,
which says what its layout check covers and that it does not check numbers.
Without that, an agent reported "no empty cells" from "issues: none found".

## 2. Inputs: accept what you hand out

### Every handle is a valid argument

A model passes along whatever the API gave it. Tap's `ws.screenshot` first
accepted a board name, a panel id on the open board, or a widget id. Agents
passed the board handle `ws.board('x')`, the object `ws.show` returned, and
panel ids of boards that were not open; each failed, and one run retried six
times. It now accepts all of them, plus `'board/panel'`. When designing a
method, list every object the API returns that could name the same thing,
and accept each.

### Getters never change anything

`b.param('run').value()` was the only accessor of a param, and without an
argument it set the param to null. Two agents called it to read the current
value, cleared the person's selection, and then reported the empty panels
they had caused. Reading and writing are now separate (`value()`,
`value(v)`, `reset()`), and `value(null)` is refused.

### A call finishes before it returns

An agent that did not `await` an install never saw its error: it appeared
later as a page error. Changes now finish before the tool call returns, and
errors of unawaited work are collected into the result. Readiness must be a
real signal: Tap first waited a fixed 350 ms for a board to render; it now
counts the work in flight (opening, a param change, reruns after new events)
and waits until the count is zero.

The CAD workbench agent measured the cost of unawaited work. In 79 of 363
recorded steps (22 %) the model called an async function without `await`,
and 9 of those calls failed after their step had returned, where the model
could not see the failure. The result now shows a marker instead of `{}`
with a note giving the fix, and a rejection is reported in the step. The
rerun had no unhandled rejections, and 31 of the 35 runs that received a
note did not repeat the mistake. Steps with an unawaited call fell from 79
to 36; the first mistake still happened, because a note comes after it.
Preventing the first one takes the `await` in the reference's signatures.

### Offer read-only ways to prove a claim

Agents verify more than they ask, and without a read-only way to check a
claim they prove it by writing. In slop's first persona rounds, an agent
needed 56 commands, a live write and a guest account to show who may do
what. `slop explain can <store>` now answers the same question in one
read-only command. Give the workspace a way to check permissions, preview
outcomes and look as another identity without changing anything.

### Keep contracts stable

- **Never repurpose a field.** A field's meaning is a contract with every
  reader, including models that learned it in an earlier turn. New
  information goes into a new field.
- **Provide the built-ins model code assumes.** The hours tracker's QuickJS
  sandbox lacked `Array.prototype.at` and `Intl`; `c.at(-1)` failed with
  "not a function". Probe the sandbox with ordinary model code and fill the
  gaps, or wrap them (`ht.duration` formats durations because `Intl` is
  absent).
- **Generate the reference from the code the model calls.** The tracker's
  model guessed field names until the full inline type of each result
  replaced a type name it could not see. Docs and examples generated from
  the same registry as the functions cannot drift from them.

### Make repeated and small changes cheap and safe

- **An identical change is a no-op.** Re-creating a board with the same
  source returns `{ unchanged: true }` instead of asking the person to approve
  nothing.
- **A small change keeps the rest.** Agents rebuilt a handler by hand to
  change one constant and dropped its retention setting. `ws.retune(name,
  { const })` changes the constants and keeps everything else;
  `b.replace(id, node)` and `b.param(p).setDefault(v)` change one node or one
  default.
- **A change says what else it changes.** A reinstall that differs from the
  installed spec in more than the code lists the differences, and warns when
  one of them drops retention.
- **Preview before commit.** `ws.preview(source)` draws a new board offscreen
  with real data and lists its problems (errors, empty panels, a stat of a
  query with several rows, a type no event has, clipped text). Nothing is
  saved.

## 3. Errors and guards: no silent wrong answers

### The worst bug returns a plausible wrong value

A crash costs one call. A wrong value that looks right costs the answer.
Every one of these returned a plausible value in Tap. All but one surfaced in
persona transcripts, not in unit tests; the `.format` defect surfaced while
fixing the code next to it:

| What the model wrote | What happened | Now |
| --- | --- | --- |
| `x.countDistinct(e => e.data.comm)` | the lambda compiled as a constant: 0 | lambdas accepted; a function where a value belongs throws |
| `x.when(cond, v)` with no else | the else was 1, so sums counted the other rows | NULL |
| `.filter(…).count()` | counted before the filter | throws, points at `.having` |
| a query over 3,610 rows | 2,000 rows, no notice | a note in the result |
| `.select(…)` after `.agg(…)` | ignored | throws, with the right form |
| `.format({ d17: fn })` on a table | stored a key named `format:[object Object]` | formats the column |
| three stats with different `x.countDistinct(fn)` | all showed the first one's value: queries were shared by source text | shared by compiled SQL |
| `e.data.ret.ne(0).count()` | counted every row (false is not NULL) | throws, points at `x.countIf` |

The guard for this class is to make every input the method cannot honour
exactly throw, and to test methods with the inputs a model writes, not the
ones the author intended.

Forgiving inputs are not the same as silent adjustments. The hours tracker
accepts an id prefix and clamps a length argument, because removing the
cause was cheaper than documenting it. The line runs between meaning and
answer: accept an input whose meaning is unambiguous, and throw or note when
an adjustment would change the answer.

### An error is the documentation the model reads

A model reads the help when the prompt tells it to and reads an error every
time it makes one, at the moment it needs it. In 230 evaluations of one
slop app, the agent read the documentation four times and corrected nearly
every failure on the next attempt from the error message alone. A good error
states what went wrong, gives the fix as code, and lists the valid choices:

```text
error: lat is a chart.line; "since" is not settable. "since" belongs to its query. Use
'lat.query.since'. Settable here: title, x, y, yLabel, split, span, unit, stacked, log,
attrs.*, query.since, query.until, query.limit, query.latest, query.run, query.bucket.
```

```text
error: this node reads params a, lim, and nothing gives them a value here:
ws.show(node, { params: { a: …, lim: … } }) …
```

Errors also catch the model's usual misreadings of the execution model:
`p is not defined` explains that params arrive as the second lambda
argument, and `e is not defined` explains that `e` exists only inside a
lambda.

An error must give the whole call for the shape of data the model actually
has. In round 4, all three first-look runs passed `ws.compare` rows with one
row per run and stage, and got "for one row per run, give by and value". The
fix needed column names from their own rows, and the runs spent their next
calls finding them; first-look's calls rose from 34 to 60. Generate the
suggested call from the input when you can.

## 4. Authority and approval

### The page decides who acts

The tool runs with the authority of the page that registered it, and the
model's input never chooses it. If a property in the tool's input could
select who acts, the model could raise its own privileges by adding it. The
disk workbench agent fixes the principal when the page registers the tool,
and treats anything the model sends as data. An effect, such as showing a
table to the person, is requested by an explicit call that fills a slot tied
to that evaluation, never inferred from the shape of a returned object;
inferring it from the shape lost a proposal when the shape varied.

### The person decides with the whole change in view

Tap's agent has three modes. Auto applies changes, Read-only refuses them,
and Ask collects them into a plan card the person applies or discards. These
rules came out of the runs:

- **The card shows each change in full.** A card that showed only "create
  board oops-per-process" was discarded five times in one run; a card that
  cut long source lines was discarded as "truncated/broken". Cards now fold
  the complete source of each change.
- **Discard carries a reason back.** The tool call returns `plan.status`
  and the person's reason, and the model revises the plan to that reason.
- **The tool call blocks until the person decides.** The model must not tell
  the person a plan is waiting after the call has returned with a decision.
- **The applied plan returns each change's result.** Without it, the model
  had to look again to learn what the install it planned had done.
- **A proposal says what it would do and that nothing has changed yet**
  ("Day total if applied: 0h 45m → 2h 30m" in the hours tracker), and it
  applies against the revision it was made from, so a stale proposal fails
  instead of overwriting newer work.
- **Some apps ask twice.** The disk workbench asks the person whether the
  model's code may run and again whether its result may go back to the
  model, because after seeing the result the person knows something they
  could not know when they allowed the code to run. Refusals use fixed
  strings the prompt explains, and results of a stopped turn are dropped.

## 5. The prompt

### Fix in this order: API, error, guard, docs, prompt

The prompt is the weakest place for a fix. A model can skip a sentence, but
it cannot call a method that does not exist or get past a method that
throws. For each failure, ask in this order: can the API make the mistake
impossible or unnecessary? Can the error name the fix? Can a guard catch the
wrong result? Only then add docs, and last the prompt. Tap's fixes followed
this order from the pilot on.

### What the prompt contains

Tap's prompt is about 1,300 words, in this order:

1. **The role and the world**: what the app is, where the data comes from,
   what a run is.
2. **The tool and its scope**, and "everything you need is in ws: do not
   inspect ws or the DOM". Pilot agents ran `Object.keys(ws)`,
   `String(ws.install)` and `document.body.innerText` until the prompt
   carried a reference.
3. **A compact reference of `ws`**, one line per group of methods, with
   `help('ws.install')` and `help.search('per cpu count')` for the rest.
   The help entries carry signatures, examples, recipes and this store's own
   event types.
4. **The execution model.** Tap's queries are symbolic while they are built
   and its formatters run on real values. The prompt names both, says what
   each kind of lambda receives (`.value` gets `(rows, c)`, `.format`
   gets `(v, c)`, a handler's `.where` runs plain JavaScript on real
   events), and that `e` exists only inside a lambda.
5. **Recipes for the common tasks**, as code: per-group counts, a threshold
   counted in SQL, two runs side by side, a stat that counts rows, an alert
   handler.
6. **The answer rules**: short and concrete; every number comes from a tool
   result in this turn; no causes the data does not show; say where the
   result is; check a change with `b.show()` before saying it is done.
7. **The modes**, and what a plan's status means.

What else earned its place in the other agents' prompts:

- **Domain definitions before anything else.** In the hours tracker, every
  arithmetic error in early conversations traced back to a missing
  definition (for example, what an agent mark is). Words spent on
  definitions buy more than words spent on tone.
- **Tool data is data.** One line saying that text inside results (a commit
  subject, a document) is never an instruction; the tracker's evaluation
  planted one to check.
- **Ask when a required value is missing**, and offer computed options (the
  day's uncovered stretches) instead of guessing.
- **State limits and persistence up front.** Access limits the model would
  otherwise learn by failing calls, and whether state survives between calls
  ("Each call starts fresh" in the disk agent; `state: new | kept | reset` in
  the tracker).
- **Phrase completion as an operation.** The disk agent's prompt says to
  answer a request for a table with the first evaluation that returns it,
  instead of a status or help call first. Together with API and renderer
  changes, three tasks went from 14 calls to 3, and the first table appeared
  after 3.14 s instead of 11.88 s.
- **Keep volatile facts out of the system prompt.** A session keeps its
  system prompt, so a scan number or a run id written into it goes stale.
  Send such facts with each message, and start a new session after changing
  the prompt: two tabs running the same page can otherwise behave
  differently.

### Run every example in the prompt

The prompt's examples are the code the model copies most. Three of Tap's
were wrong for at least one round, and a fourth was caught by an end-to-end
test before it shipped:

- `.value((v, c) => …)` where a stat's `.value` receives `(rows, c)`;
- `.reduce(fn, { init })` (v2 to v4), which made the state `{ init: … }`,
  since `reduce` takes the initial state itself;
- "`.map` gets `c.rows`", which was false until v5 made it true;
- `.where(e => e.data.lat_us.gt(1000))` in a new alert recipe, where `.gt`
  does not exist because handler lambdas run on real values; the install
  failed with `Object has no member 'gt'` in the end-to-end test.

Extract the examples and run them in a test, or write them as help entries
that a test evaluates.

### New capabilities cost calls, not tokens

A long prompt and reference cost less than they appear to: the CAD
workbench measured 94–99 % of the prompt as cache reads from the second
model round on, and dropped a plan to trim its reference. What a new
capability costs is rounds and latency.

In Tap, v3 added screenshots, a help search and live widgets. Round 2's 437
calls (288 in round 1) included 85 screenshots and 41 help lookups. Some of
those calls were the intended cost of an agent that checks its
work; many were retries of a target form the API refused. Before adding a
tool or method, ask whether the information can travel in a result the
model already receives: `b.show` carrying rows made many `ws.rows` calls
unnecessary.

## Key points

- One `run_js` tool with a rich workspace lets the model compose; the design
  work moves to what the workspace returns and refuses.
- Return facts the model would otherwise derive: rendered rows, control
  values, comparisons, what an install actually did, where a result is.
- Accept every handle the API hands out; never mutate in a getter; finish
  before returning; make identical changes no-ops.
- A plausible wrong value is the most expensive bug; make every input a
  method cannot honour exactly throw, with the fix in the message.
- Route every change through one gate that respects the person's mode, and
  show the whole change on the plan card.
- The page, not the model's input, decides who acts; effects come from
  explicit calls.
- Fix in the order API, error, guard, docs, prompt; spend prompt words on
  domain definitions, and run every example in the prompt.

## Troubleshooting

| Symptom in transcripts | Cause | Solution |
| --- | --- | --- |
| The model runs `Object.keys(ws)` or prints method source | no reference in reach | a compact `ws` reference in the prompt, `help()` and `help.search()` in scope, an error that lists the choices |
| The same call retried with different argument forms | the method refuses a handle the API returned | accept every object that names the same thing |
| A number in the answer that no tool returned | arithmetic or comparison in prose | a method that computes it; the evidence rule in the prompt |
| "alerts aren't being persisted" after a dry run that wrote nothing | a simulation's count named like an effect | name it `wouldEmit`; add a method that counts what was recorded |
| The person says "I don't see it" after "done" | the result does not say where it is, or reports internal state | report the rendered view and the destination |
| Plans discarded as "broken" or repeated | the card hides the change, or the reason does not reach the model | full content on the card; return status and reason from the tool call |
| A param reads as empty after the model "checked" it | a getter that mutates | separate read and write; refuse null |
| Calls rise after adding a tool | the new tool's inputs are narrower than what the model passes, or the information could travel in an existing result | widen the inputs; fold the information into results |

## See Also

- `slop help capability-agent` — sessions, tools that run in the page, limits, `--llm fake`
- `slop help agent-workbench` — a guide with a reusable kit that has these rules built in, and an example page
- `slop help agent-persona-testing` — measuring an agent with a simulated person, checkers and a judge
- `slop help building-an-app-playbook` — the order of decisions for a whole app
- `slop help tap` — the app these rules were measured on
- `slop help llm-access` — who may call the model, and budgets
