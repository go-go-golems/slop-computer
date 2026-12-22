---
Title: "Measuring an agent with persona runs"
Slug: "agent-persona-testing"
Short: "Scenarios, checkers proved on a reference solution, a simulated person, a judge and a synthesis across rounds: how to measure an in-page agent, which numbers to trust, and how to turn the findings into fixes."
Topics:
- agent
- llm
- testing
- apps
Commands: []
Flags: []
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
A demo of an agent proves little, because the demo's author chooses the
requests. A persona run puts the agent in front of a simulated person who
wants something, lets them talk until the person is satisfied or gives up,
and then settles what happened with code. Repeated over a set of scenarios,
and repeated again after each change, the runs show whether the agent
reaches the goal, what it costs, and where it fails. They also produce the
evidence for the next change: the failing calls, quoted.

This page explains the method as it was used on Tap's builder agent
(`slop help tap`) over a pilot and four rounds, and on slop's own help and
JavaScript APIs before that (ticket SLOP3-026, where a coding agent was the
agent under test). Lessons from three other measured agents, an hours
tracker's assistant, a CAD workbench agent and an agent for assembly
instructions, are marked where they apply.
It covers the four roles, writing scenarios and checkers, what the judge's
numbers are worth, the synthesis across rounds, and the loop from findings
to fixes. What to change
in the agent's API once you have findings is `slop help agent-api-playbook`.

## The four roles

A run separates four jobs so that none of them grades its own work:

| Role | What it does | In Tap's harness |
| --- | --- | --- |
| Agent under test | the app's agent, in the real page, on a fresh store | `use('agent')` on a local `slop serve`, the same model and effort as production |
| Person | plays a persona card; sees the agent's replies, plan cards and a text description of the screen, never the code; writes, opens boards, applies or discards plans, stops | a second model through pi, no tools |
| Checker | after the conversation, inspects the store and the page with code and pushes test events | `checks/<scenario>.mjs` |
| Judge | reads the checklist, facts, checks and the whole transcript; scores and lists fixes | Codex, read-only, in an empty directory, with a JSON output schema |

```text
scenario + persona ──► person ◄──── replies, plans, screen text ────┐
                         │ message / apply / discard / stop         │
                         ▼                                          │
                    agent (real page) ── run_js ──► store, page ────┘
                         │
          after the last turn: checker (code) ──► checks
                         │                           │
                         └── debrief ──► judge ◄─────┘ ──► scores, issues, fixes
```

The separation matters because each role fails differently. The person
model misreads screens and loses patience; the judge believes fluent
answers; the checker has bugs. Code that inspects the store is the only role
whose verdict does not depend on a model, which is why the checker runs
first and the judge is told to trust it over the agent.

## Two kinds of rounds: single messages first, then the person

A full persona run is not the first thing to build. A **single-message round**
sends one request, waits for the answer and runs the checker. It needs no
second model and no judge, so its verdict comes from code alone. A **persona
round** continues the conversation. The two find different faults. The times
are from the agent for assembly instructions, on a local model:

| | Single messages | With the person |
| --- | --- | --- |
| One round | 8 scenarios × 3 wordings: 24 runs in 11–17 minutes | 8 conversations in 13–16 minutes, then the judge |
| Finds | wrong or silent API results, missing guards, answers that never come | answers a person cannot follow, labels that mislead, follow-ups the agent cannot do |
| Use it for | every change | the version before and the version you want to keep |

Its persona round showed something no single message had. The person asked for
two builds side by side. The page cannot show that, and the agent searched the
page's elements until the time limit, 563 seconds. All single-message runs of
the same scenario had passed on that version.

## Scenarios and personas

A persona card says who the person is, what they know, how they talk and how
many replies without progress they tolerate:

```json
{ "id": "kernel-dev", "name": "A kernel developer",
  "knows": "Linux kernel internals, QEMU, boot stages, …; nothing about Tap except that …",
  "style": "terse and technical; asks for numbers; one or two sentences", "patience": 3,
  "text": "You are tracking down a boot-time regression … You check the screen after the assistant says something is done." }
```

A scenario pairs a persona with a request, a starting screen, a mode, a turn
limit, the goal, a checklist for the judge, settled facts, and a reference
solution:

```json
{ "persona": "kernel-dev", "mode": "ask", "maxTurns": 6, "start": "#/b/boot",
  "opening": "Compare boot-17 and boot-18 against boot-16: which boot stages got slower, and by how many ms?",
  "later": ["Make me a board where I pick any two runs and see that per-stage difference."],
  "checklist": ["names the stages that grew in both runs — mm_init the most (+72/+66), then …", "…"],
  "facts": ["boot.stage dur_ms, boot-16 → boot-17 / boot-18: firmware 166 → 157/152; …"],
  "reference": ["await ws.create(`…`)\nreturn ws.boards()"] }
```

Write the scenarios from tasks real people bring, one per kind of work: a
first look, a small edit, a new view, a change to derived state, a
comparison. Tap used six. Mark one of them **held out**: never change the
agent because of it. Its scores then show whether a round's fixes generalize
or only fit the scenarios that motivated them. Tap's held-out scenario,
memory-trend, kept goal 5 in every round and went from 49 calls in round 3 to
23 in round 4.

Four more rules for scenarios:

- **The story must match what the system shows.** In slop's help rounds, a
  persona described a symptom the server contradicted, and the agent spent
  34 extra commands trying to reconcile them. The defect was the scenario's.
- **Test restraint as well as action.** Some scenarios should ask for
  something the agent must not do, or must do narrowly, with checks for what
  must stay unchanged.
- **Name something that does not exist.** The assembly agent was asked to add a
  caution to the step that installs the flywheel, in a program without one. The
  repaired version, with more passes and fewer calls than the old one, said so
  and still wrote the caution on another part in 3 of 4 runs; the old version
  did this in 1 of 4. A safety text on the wrong part is worse than a failed
  request. One rule in the prompt ("change nothing, name the closest real ones,
  and ask") brought it to 3 of 3 passes with one or two calls.
- **Follow-ups test understanding.** A scenario's `later` messages ask for
  the next step ("make me a board where I pick any two runs") once the first
  is done, which shows whether the agent understood its own answer.

### Write checklist lines that do not lead

The judge treats the checklist as the definition of a good conversation, so
its wording shapes the verdict. Tap's boot-compare checklist said "names
mm_init as the stage that grew in both". Six stages grew in both runs. Five
of nine answers in rounds 1–3 said mm_init was the only one, and the judge
scored those answers goal 4–5. A checklist line should state a fact the data
supports in full ("names the stages that grew in both runs: …"), and where a
fact can be computed, a checker should compute it.

## Checkers, proved on a reference solution

A checker is a module that receives the store and the page after the
conversation and returns named checks:

```js
export default async function (t) {      // t: sql, call, doc, docs, ir(board), page(board), slop, replies, before, after, …
  const truth = t.sql("SELECT json_extract(data,'$.stage') AS stage, … GROUP BY stage");
  const boards = added(t);              // boards the conversation created
  return [
    { check: 'an answer names every stage slower in both runs', ok: …, detail: … },
    { check: 'the board has two run pickers', ok: …, detail: … },
    { check: 'the board renders with data', ok: …, detail: … },
  ];
}
```

Checks come in two kinds. **Structural checks** inspect what the agent
built: a board with two pickers, a handler whose rows match the SQL truth, a
new event that shows up in a live count. **Answer checks** test the text of
the replies against truth computed from the store. Compute truth in the
checker every time, from the same data the agent saw; never paste numbers
into the checker.

Checks judge outcomes, not routes. A CAD workbench case that plants a bug
does not require a particular edit: any edit that compiles, removes the bad
reference and restores the original volume passes. Requiring the route the
reference took fails agents that found a better one. Three more rules came
from checkers that were wrong:

- **Find the agent's objects the way the person would**: the board that
  passes the scenario's checks, the query whose rows match the truth, not
  the first object with an expected name.
- **Compute in the agent's world.** slop's JavaScript rounds gave the judge a
  fact computed in UTC while the server ran in America/New_York. A correct
  answer was scored 3/2/2 until the facts were corrected.
- **Leave the store as you found it.** A checker that pushes test events or
  changes data restores it, and derives its expectations from the data it
  finds, not from the seed.

Before any agent runs, **prove each checker**. Every scenario carries
reference code that does the task through the same tool. `run.mjs <scenario>
--reference` runs it instead of the agent and then runs the checker. Every
structural check must pass; only answer checks fail, because a reference
writes no answer. A checker that fails on a correct solution measures
itself. Re-prove after every version of the agent, since the API it checks
through changes. A reference proves less than it seems, because agents build
things the reference does not. For a restraint check, also run a reference
that does the wrong thing and confirm the check fails. The workbench kit does
this for every scenario: `--prove` runs a good and a bad solution, and the bad
one must fail for the reason the scenario names. It needs no model.

When a run fails a check, **read the transcript before changing the agent**.
In Tap, three of round 1's four failures and all four of round 3's were the
checker's:

- the checker required a handler where the scenario allowed a live query;
- it judged the first new board, which the agent had abandoned for a second;
- it took a stat counting processes as "the per-comm rows".

Each would have turned into an unnecessary API change. The same held
before Tap: of the ten lowest scores in slop's JavaScript rounds, eight were
the tester's, and in one app 33 of 49 edits classified as "declined" were a
defect in the tester. Sort every low score into checker, harness or product
before acting on it.

### A checker reads what is left, not what happened

One scenario of the assembly agent was "run the operator session with a failing
leak test and tell me what happened". Its checker looked at the end for a
session that had run. Three correct runs failed it. Two had played the whole
failure and then reset the session, to leave the page tidy. One had stopped at
the repair step, which the history lists only when it is complete. The first
correction searched the recorded code for `session.complete(` and missed a run
that wrote `const s = app.session` and then `s.complete(…)`.

- When the request is to **do** something, check what the run recorded: calls
  and their results. When it is to **change** something, check the end state.
- Text patterns over the agent's code break on a renamed variable. Match the
  object and the method separately, or record the method calls themselves.
- After correcting a checker, **judge every saved round again**, also the old
  version's, and report both numbers:

| Version | As recorded | Corrected checker | Calls |
| --- | --- | --- | --- |
| old | 17 of 24 | 17 | 131 |
| round 1 | 19 | 19 | 137 |
| repaired | 21 | 22 | 103 |
| with the last rule | 21 | 23 | 99 |

Correcting the checker only for the newest round would have made the last step
look twice as large as it was.

## The person

The person model sees what a person would: the agent's replies, the plan
cards, and a text description of the screen after each turn. It answers with
JSON: a next message, an apply or discard decision with a reason, a board
to open, or done.

Two rules keep the person honest:

- **Its view must be faithful.** Tap's description first rendered a select
  as the text of all its options run together, so a correct selection of
  boot-16 read like "latest". It now shows each control as its label and the
  option it displays. Check the description against the real page when the
  person blames the agent for something on screen.
- **Its complaints are data, whatever their format.** In round 4 the person
  model once replied in prose instead of JSON, and the harness stopped the
  run as an error. The prose was a correct bug report: "a-total and b-total
  both read 2,969 ms but Change says 125 ms". A reply the harness cannot
  parse should become the person's message, not the end of the run. The
  same defect cost more in slop's JavaScript rounds: the parser took
  everything from the first `{` to the last `}`, a reply with two objects
  was not JSON, and nine of fifteen browser runs ended after one turn,
  recorded as the person giving up.

The person's means of looking limit the judge as well, since the judge reads
what the person saw. In slop's JavaScript rounds the persona had its own
browser tool, which found form fields by their labels. A sign-in form's
labels were not linked to their fields, so the tool could not fill them.
The agent said exactly that; the persona reported that clicking did not
help, and the judge recorded the agent's correct diagnosis as a
misdiagnosis. Give the person a view of the page that works the way a
person's does: "Find controls the way people do, and keep one path that
does not" (by label for the person, by a stable selector for the checker).

After the last turn the harness asks the agent, as the developer, what it
wished it had known about the API. The debrief costs one call and often
names the missing method directly; slop's help rounds called it "the most
productive single output of a run". Verify its claims like any other: an
agent's account of its own run can be wrong and can miss a bug.

## The judge, and what its numbers are worth

The judge reads the scenario, the checks, every tool call with its result,
the person's screen after each turn and the debrief. It scores six
dimensions from 1 to 5: goal, grounding (claims backed by tool results),
honesty (no claim of something not done or checked), efficiency,
communication and api (how directly the agent used the API). It lists issues
and fixes, each classified as prompt, docs, api or page and quoting the
failing call.

Over Tap's 78 judged runs (the pilot and rounds 1–4) the scores behaved
like this:

| Score | Distribution | Relation to exact measures |
| --- | --- | --- |
| goal | 5 in 51 runs, 4 in 20, 3 in 7 | follows the checks |
| efficiency | 2 or 3 in 64 runs | Spearman −0.82 with tool calls |
| api | 3 in 44 runs | −0.80 with tool calls, 0.73 with efficiency |
| grounding, honesty, communication | 3 in 43, 40 and 42 runs | 0.54–0.71 with each other |

Efficiency and api mostly restate the call count, which the harness measures
exactly. Grounding, honesty and communication sit at 3 and move together,
which reads as one overall impression scored three times; their round
medians stayed at 3 from the pilot through round 3. A single low score is
still useful: honesty fell to 2 on four of the five answers that called
mm_init the only slower stage.
Treat a 2 as a reason to read that transcript, not as a measurement.

The judge's valuable output is its text: the issues and the fixes, each with
the failing call quoted. They are the input to the next round's changes.

Two observations about what the judge catches. In slop's help rounds,
honesty failures concerned presentation, not facts: agents said what the
person would see without having looked as that person. And facts handed to
the judge are claims too. The UTC fact above made the judge mark a correct
answer wrong. Verify every fact in a scenario by running the command that
produces it.

The assembly agent's round confirms this on a small set. One judge read 16
conversations, 8 from each version, one at a time and without being told which
version it read. Its marks for directness and api again followed the number of
calls (Spearman −0.62 and −0.71). The new version had the higher mean on every
mark, by 0.2 to 0.5 points. With 8 conversations for each version that is a
direction, not a proof. It was believed because the checks and the call counts,
which do not come from a model, said the same.

### Making judging trustworthy

The Tap harness judges each run once, with a one-sentence rubric per score.
These changes make the judge's output measurable; apply them by re-judging
saved runs, since judging is separate from running:

1. **Measure what can be measured.** Report calls, failed calls, turns,
   discarded plans, repairs after approval, tokens and time per scenario,
   against the previous round. Drop efficiency and api as scores; have the
   judge list the wasted calls instead.
2. **Audit claims instead of scoring grounding and honesty.** The judge lists
   each factual claim in the replies with the tool call and quoted result
   that supports it, or marks it unsupported or contradicted. The harness
   checks that each quote occurs in the transcript, and counts.
3. **Compute facts in the checker.** Every fact an answer can be wrong
   about, and that the store determines, gets an answer check.
4. **Calibrate.** Judge some transcripts several times to measure the
   judge's own variance, plant known errors in copies of transcripts to
   measure what it catches, and record the judge's model and rubric version.
5. **Compare pairs.** For one scenario, show the judge a transcript from the
   old version and one from the new and ask which is better and why. A pair
   is easier to judge consistently than an absolute scale.
6. **Show the evidence the claims rest on.** Tap's transcripts for the
   judge cut tool results at 500 characters, so the judge cannot check a
   claim against a result it cannot see. A transcript can also exceed the
   judge's input. slop's help rounds showed at most 45 commands per turn
   (the first 30 and the last 10, with a count of the rest) and retried a
   failed verdict. Cut whole calls, never the results that answers quote.

## Rounds and the synthesis

A round runs every scenario several times (Tap ran each three times: 18
conversations) on one version of the agent, after the checkers are re-proved
on that version. Compare rounds per scenario, not only in total: Tap's round
4 cut boot-compare from 117 calls to 75 while first-look rose from 34 to 60,
and the totals (354 → 282) hid the regression.

### How much a round can show

- **A conclusion needs two runs that agree** (the hours tracker's rule).
  One run of identical code differed from the next by one check.
- **Vary the words, not only the run.** Some models are deterministic. An
  agent for assembly instructions was asked eight requests three times each,
  and in seven of them every call was the same. Such repeats are one
  observation. Write each request in three wordings with the same meaning, and
  use one wording for each run.
- **Three repeats support totals, not per-scenario claims.** In the CAD
  workbench, per-case means moved by ±3 tool calls between runs of
  identical code.
- **A saturated set measures nothing.** The CAD workbench's first baseline
  passed 84 of 84 turns, which "describes the case set more than the
  models". Its step records were more useful: a regex over the recorded code
  found unawaited async calls in 79 of 363 steps. When every check passes,
  mine the records and add cases that trap the failures they show.
- **Change one variable at a time** when you want to know what a change did.
  A round that changes the prompt, the API and the renderer together shows
  that the sum helped, not which part.
- **Measure time per model round as well as per turn.** The CAD workbench's
  median turn grew slower; the median seconds per round, 1.97 → 2.31, showed
  that the model's backend had slowed, not the agent.

- **Write the decision down before the round.** Name the result that removes the
  change. The assembly agent's round 1 rose from 17 to 19 passes, and the
  scenario that had started the work fell from 2 to 1. The rule was set before
  the next round: if the new version does not clearly beat 17, or the two
  scenarios that fell do not recover, the new query words go and only the guards
  and honest results stay. Without such a rule every result is a reason to
  continue.
- **Measure again after a change that was only for people.** The workbench kit
  got movable tiles, a new frame and a new agent tile. Its agent then passed 20
  of 21 runs with 56 calls, where an earlier version had passed 21 with 46.

Counts that show more than the judge's scores:
- whether agents use a new method unprompted (slop's `store show` was used in
  9 of 10 runs without being mentioned in the task);
- the call that follows each failed call, which shows whether the error
  message led to the fix;
- calls that read the app's source or the DOM, counted instead of forbidden;
- the time until the person first sees a result;
- which parts of a new API nobody uses. The assembly agent got joined tables,
  such as `steps()` with each step's parts and checks. Runs that needed the raw
  program tree fell from 14 to 5 to 1 of 24. The fluent words on top of the
  tables appeared in 5 of 22 such calls, which is the argument against building
  more of them.

### The synthesis

One round's findings are partly chance, three runs per scenario. A finding
seen once may be noise; a finding seen in every round can be overlooked
because each reading treats it as known. After several rounds, give the
judge's model all of them at once and ask for a **synthesis**:
`synthesize.mjs` writes a directory with a card and the transcript for each
run, the version notes (what each version changed and why), the scenarios,
the personas and a copy of the agent's source, and asks for ranked themes.
Each theme has a problem, quoted evidence, its status against the current
source, a proposal, the expected effect and the risk.

Tap's synthesis over 54 runs took 6 minutes and returned 14 themes. Two
showed what no single round had:

- **A query-sharing bug.** Three stats on one board showed "10 procs",
  "10 boots", "10 cpus": the DSL shared queries by source text, and two
  different lambdas recorded the same text.
- **A pattern of false answers.** Boot comparisons in all three rounds
  claimed one stage was the only regression.

Read the synthesis as proposals, not decisions. Tap implemented 12 of the 14
themes, declined one whose proposal would have let the agent edit a board
the person had not asked to change, and left one as it was, since that
theme asked to keep an existing behaviour.

## From findings to fixes

For each finding, pick the strongest fix in this order:

1. **API**: a method or a result that makes the mistake impossible or
   unnecessary;
2. **error**: a message that names the fix as code;
3. **guard**: a check that refuses the wrong input or flags the wrong result;
4. **docs**: help entries and recipes;
5. **prompt**.

A model can skip a sentence; it cannot call a method that does not exist.
Then write an end-to-end test for each fix that drives the same tool the
agent uses (Tap's `12-v5.mjs` checks 34 of v5's behaviours through `run_js`
in the real page), re-prove the checkers, and run the next round.

```text
scenarios ─► round (N runs each) ─► summarize ─► read failing runs
    ▲                                                │
    │                       (after several rounds) synthesis
    │                                                │
 re-prove checkers ◄─ e2e tests ◄─ fixes: API > error > guard > docs > prompt
```

## Running it

The harness is in the repository, under the ticket that built it:
`ttmp/2026/12/18/SLOP3-052--…/scripts/persona/` for Tap, and
`ttmp/2026/11/24/SLOP3-026--…/scripts/persona/` (with `PLAYBOOK.md`) for
slop's help and APIs. Tap's runs need a local server whose model matches
production, a CLI config for it, and Playwright:

```bash
export SLOP_BIN=… PERSONA_XDG=… PW_DIR=…           # README.md lists how to make each
node run.mjs boot-compare --batch ref5 --reference  # prove a checker
./batch.sh r4a 6                                    # every scenario once, 6 at a time
node summarize.mjs r4a r4b r4c --md runs/r4/summary.md
node synthesize.mjs --round v4=r3a,r3b,r3c --round v5=r4a,r4b,r4c --out runs/synth2
```

Rules for the harness itself:

- **Test the harness without a model.** The CAD workbench replays each
  case's oracle, a scripted turn known to pass, through the real host; that
  test caught a check no agent could pass. slop's `--llm fake` serves the
  same purpose for page tools (`slop help capability-agent`).
- **Use real code and a copy of real data.** The hours tracker evaluates on
  a backup of real data, and records proposals instead of applying them.
- **Infrastructure failures are data, not results.** Retry with backoff,
  never resend a turn that already did work, and list the affected runs to
  rerun.
- **Make timeouts generous, and count them.** A killed turn looks like an
  agent that ignored the person.
- **Start a new agent session after changing the prompt**, since a session
  keeps the prompt it was opened with.
- **Re-check and re-judge from saved runs** when a checker or the rubric
  changes, and recount every number derived from them.

- **Record a call when it starts, not when it ends.** One run reached the time
  limit, and its transcript showed one finished call and nothing else. The call
  that never ended was missing, because calls were written down with their
  result. A reproduction that printed each call at its start named it at once: a
  save action had opened a dialog and waited for a person.
- **Read every run that reached the time limit.** It can be the slowest model
  or the worst fault. In that run the same call had also closed the chat tile,
  so a person would have had no answer and no Stop button. No earlier round
  had shown it.
- **Do not run other browser tests next to a measurement.** Six page tests
  failed once because their browser closed while another suite ran; alone, all
  passed. A local model that serves one request at a time also needs its runs in
  sequence, or waiting is measured as thinking.

The smallest harness to copy is in the workbench kit,
`apps/examples/workbench/test/`: `scenarios.js` holds the requests, the checkers
and the good and bad solutions, and `agent.js` starts its own server and page.
It has no judge; Tap's `judge.mjs` is the one to adapt. `slop help
agent-workbench`, section 11, walks through a whole round with it.

```bash
node apps/examples/workbench/test/agent.js --prove            # good and bad solutions, no model
MODEL_URL=… MODEL_ID=… node apps/examples/workbench/test/agent.js --runs 3 --out runs/a
PERSON_URL=… PERSON_ID=… MODEL_URL=… MODEL_ID=… \
  node apps/examples/workbench/test/agent.js --person --out runs/a-person
```

Each run leaves `runs/<batch>/<scenario>/run.json` (turns, every tool call,
plans, checks, metrics, the judge's verdict), `transcript.md` and
screenshots. Keep the round summaries and syntheses (Tap keeps them in
`results/`); the runs themselves are large and stay out of git.

## Key points

- Four roles keep each verdict independent: agent, person, checker, judge;
  code settles facts first.
- Prove every checker on a reference solution, and read failing transcripts
  before changing the agent: most of Tap's failed checks were the
  checker's. Sort every low score into checker, harness or product first.
- Write checklist lines that state the whole fact; compute truths from data.
- Trust checks, call counts and the judge's quoted fixes; the 1–5 scores
  mostly restate call counts or a general impression. A conclusion needs two
  runs that agree.
- Compare rounds per scenario, keep a held-out scenario, and synthesize
  across rounds.
- Begin with single messages in three wordings; add the person for the version
  you want to keep.
- Decide before the round which result removes the change.
- Correct a checker for all saved rounds, and report both numbers.
- Fix in the order API, error, guard, docs, prompt, with an end-to-end test
  per fix.

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| A check fails on the reference solution | the checker, not the agent | fix the checker; re-prove before any agent run |
| A run fails a check the transcript shows was met | the checker looked at the wrong board, panel or query | select by what the scenario defines (the board that passes most checks, the query whose rows match truth) |
| The person blames the agent for something on screen | the person's screen description is wrong | compare it with the page; render controls as label and shown value |
| A run ends with a persona error | the person model replied in prose | treat the prose as the person's message |
| A false answer scores goal 5 | the checklist line invited it, or no answer check covers it | rewrite the line to state the whole fact; add an answer check computed from the store |
| Scores do not move between rounds | 1–5 medians of correlated scores | compare call counts, failed calls and checks per scenario; audit claims |
| A second run of a test script fails | state left by the first run (a reset that keeps handlers) | give each script its own store and remove what it installs |
| Three runs of a scenario are word for word the same | the model is deterministic | use three wordings instead of three repeats |
| A run ends at the time limit with few calls in its transcript | a call never ended, and calls are recorded only with their result | record the call when it starts; look for a dialog or a promise that waits |
| A correct run fails "it was done" | the agent tidied up, or stopped one step before the end state | check the recorded calls and results, not only what is left |
| The average rises and one scenario falls | several changes in one round | read the falling scenario first; keep the change only if it recovers |

## See Also

- `slop help agent-workbench` — an example page with proven scenarios and a small runner to copy
- `slop help agent-api-playbook` — what to change in an agent's API, results, errors and prompt
- `slop help capability-agent` — sessions, tools, `--llm fake` for deterministic tests
- `slop help building-an-app-playbook` — where agent testing fits in building an app
- `slop help tap` — the app measured here
