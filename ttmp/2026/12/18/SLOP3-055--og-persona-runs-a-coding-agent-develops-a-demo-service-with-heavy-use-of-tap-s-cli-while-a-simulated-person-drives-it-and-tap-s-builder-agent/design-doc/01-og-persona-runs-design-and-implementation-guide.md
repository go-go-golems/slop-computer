---
Title: 'OG persona runs: design and implementation guide'
Ticket: SLOP3-055
Status: active
Topics:
    - agents
    - agent
    - cli
    - apps
    - experiment
    - documentation
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: /home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/index.js
      Note: Tap's event verbs (push, batch, describe, q, sql); the OG's main surface
    - Path: /home/manuel/code/wesen/slop-worktrees/slop3-052/pkg/doc/applications/04-tap.md
      Note: slop help tap, the OG's first page
    - Path: /home/manuel/code/wesen/slop-computer/ttmp/2026/11/24/SLOP3-026--agent-complete-documentation-glazed-help-entries-for-slop-apps-verbs-agent-llm-operations/scripts/persona/run.mjs
      Note: the CLI persona harness this design extends (box, network, pi turns, checks)
    - Path: /home/manuel/code/wesen/slop-computer/ttmp/2026/12/18/SLOP3-052--tap-a-local-event-bus-and-dashboard-workbench-for-agent-telemetry-the-js-api-by-example/scripts/persona/run.mjs
      Note: the page persona harness this design extends (Playwright, the page agent, Codex judge)
ExternalSources: []
Summary: "How to measure and improve the OG: a coding agent (pi + deepseek) that develops a small Node service while making heavy use of Tap's CLI, with a simulated person who talks to it and to Tap's page agent at the same time."
LastUpdated: 2026-12-18T18:30:22.139494378-05:00
WhatFor: "Building the OG persona harness, the demo project, scenarios and checkers; deciding what to change in Tap's CLI from the results."
WhenToUse: "Before writing any code for SLOP3-055, and when reading its runs."
---

# OG persona runs: design and implementation guide

## Status

Design. Nothing in this document is built yet. Sections 2 and 3 describe
what exists today (Tap, its command-line verbs, two persona harnesses) as
observed at the revisions named in section 14. Sections 4 to 13 are
proposals: a demo project, a harness, scenarios, checkers, metrics, a
judge and an implementation plan. Section 12 marks each decision
*proposed* (awaiting the user's confirmation) or *decided*.

## How to read this guide

Sections 1 and 2 explain the goal and every part of the system that the
rest depends on: slop, Tap, Tap's command-line verbs, the coding agent
called OG, and persona testing as it has been done twice before. Read them
first, even if you know some of the parts; the later sections use their
terms without explaining them again.

Section 3 states the problem precisely. Section 4 describes what "heavy use
of Tap" means for a coding agent, which is what the runs look for.
Sections 5 to 10 are the design: the demo project, the shape of one run,
the scenarios, the checkers, the metrics and the judge. Section 11 says how
results turn into changes. Section 12 records the decisions, section 13
is the phased implementation plan, and section 14 lists the files.

---

## 1. Executive summary

**Tap** is an app on slop that keeps a log of JSON events and shows them
on live dashboards. It was built for one kind of user: a coding agent,
called **OG** in this project, that instruments the program it works on,
streams events into Tap from the command line, and reads them back. A
second agent lives inside Tap's web page, the **page agent**; a person
asks it to build dashboards ("boards"), queries and alerts over whatever
events have arrived.

The page agent has been measured and improved over five versions and four
rounds of **persona runs**: a simulated person talks to it, a script checks
what it built, and a judge reads the transcript. The OG side has never
been measured. Nobody knows whether a coding agent that is handed Tap's
command line uses it at all, uses it cheaply, or sends events the page
agent can build on.

This ticket builds that measurement. In each run:

- **the OG** (pi with deepseek, in a sandbox) develops a small Node web
  service, the **demo project**, and is expected to use Tap's CLI heavily
  while it works: to record measurements, benchmark results, test results,
  progress notes and decisions;
- **the page agent** (Tap's agent in a real browser, also deepseek)
  builds boards and alerts over the events the OG sends;
- **the person** (deepseek, no tools) talks to both at the same time, the
  way a developer would: "instrument my service", "show me latency per
  route", "why is the items page slow, fix it, show me before and after";
- **a checker** (code) settles the facts afterwards: which events arrived
  and when, whether the boards render, whether the fix is real (it runs its
  own load test against the OG's final code);
- **a judge** (Codex) reads both transcripts, the facts and both agents'
  debriefs, audits every claim, and names fixes.

```text
                     ┌──────────────────────────┐
                     │  person (deepseek, no    │
                     │  tools): two chat panes  │
                     └──────┬──────────────┬────┘
            messages, replies│              │messages, replies, screen
                             ▼              ▼
┌────────────────────────────────┐   ┌──────────────────────────────┐
│ box (bwrap, own network)       │   │ Chromium (Playwright)        │
│  OG: pi --mode rpc, deepseek   │   │  Tap page + page agent       │
│  ~/work: the demo project      │   │  (one tool: run_js)          │
│  node server.js | slop tap …   │   └──────────────┬───────────────┘
└───────────────┬────────────────┘                  │ reads, builds boards
                │ slop tap <store> push/batch/q/…   │
                ▼                                   ▼
        ┌──────────────────────────────────────────────────┐
        │ slop server (local, port 18391): Tap store       │
        │ events, runs, handlers, boards                   │
        └──────────────────────────────────────────────────┘
                 ▲ after the conversation
        checker (store, page, its own load test in a box) → judge (Codex)
```

The results are used to change, in this order: Tap's CLI verbs and their
outputs, their error messages, guards against wrong input, the help pages,
and last the agents' prompts. The demo project's own instructions
(`AGENTS.md`) say how this project uses Tap, but not which commands do it,
so the runs measure whether the help teaches the commands.

---

## 2. Background: the parts of the system

### 2.1 slop

**slop** is a Go server and command-line client
(`/home/manuel/code/wesen/slop-computer`). It hosts **apps**: folders of
JavaScript and HTML pushed to the server. Each app runs in one or more
**stores**; a store holds the app's files, a SQLite database and JSON
documents, and is served at a host and path (a **mount**). A store's
**actor** (`actor.js`) is server-side JavaScript that owns the database;
pages and the CLI call its actions.

An app can ship **command-line verbs**: JavaScript functions under its
`verbs/` folder that the `slop` CLI turns into commands. They run on the
server, inside the actor's store, as the person who typed them. Two forms
reach them:

```bash
slop on <store> <verb> …        # works for any store, without setup
slop tap <store> <verb> …       # the same, through an alias (Tap's is "tap")
```

Without an alias, `slop tap <store> …` still works: the CLI asks the
server which app the store runs, runs the verb, and prints the command
that adds the alias, `slop alias add tap --app tap --remote
http://slop.localhost:18391`. With the alias added, the hint is gone and
the CLI does not need to ask.

A **delegate** is a secret that acts as a person within limits: some
stores, a level (`view`, `interact`, `admin`), effects (`read`, `write`,
`govern`) and a lifetime. A script or an agent uses one by setting
`SLOP_TOKEN`. This is how the OG will log in (section 6.2):

```bash
slop delegate new og --store pantry-r1-x7 --level interact --effects write \
  --hours 4 --secretFile og.token
SLOP_TOKEN=$(cat og.token) slop whoami
```

`slop help <slug>` prints slop's help pages (Glazed help, from
`pkg/doc/`). Tap's page is `slop help tap`.

### 2.2 Tap

Tap (`apps/tap`, on the branch `task/slop3-052-tap`, PR #72, not merged)
keeps one append-only **event log** per store. An **event** is a **type**,
a short dotted name for what happened (`http.request`, `bench.result`),
and a **JSON object** of data. Tap adds a sequence number (`seq`), a time
(`ts`, milliseconds), a **source** (who sent it; `cli` by default) and a
**run**.

A **run** groups the events of one attempt: one boot, one benchmark, one
work session. `run start <id>` opens a run, and events pushed afterwards
join it until `run end` or the next `run start`. Runs are what make
before-and-after comparisons possible: the events of `baseline` and of
`fix-1` are the same types with different run ids.

Everything else in Tap is derived from the log:

- **queries** read the log and compile to read-only SQL. They are written
  in a small JavaScript language over symbolic rows:
  `events('http.request').where(e => e.data.route.eq('/items')).agg({ p95: e => e.data.ms.p(95) })`
  is the 95th percentile of `ms` over the requests to `/items`; `e` is a
  symbolic row, and the chain compiles to one SQL statement;
- **handlers** fold events into keyed rows as they arrive (a counter per
  route, an alert when a threshold is crossed) and replay the log when a
  new version is installed;
- **boards** are dashboards written in the same JavaScript: params,
  layout, stats, charts and tables, each bound to a query. The page
  redraws a panel when an event its query reads arrives.

The page has a built-in agent, the **page agent** (`js/agent.js`). It acts
through one tool, `run_js`: the model writes an async JavaScript function
body, which runs in the page with a workspace object `ws` in scope
(`ws.types()`, `ws.rows(query)`, `ws.compare(…)`, `ws.install(handler)`,
boards). Every change goes through one gate, `mutate`, which applies it,
shows it to the person as a plan to apply or discard, or refuses it,
depending on the mode the person chose (Auto, Ask, Read-only). The page
agent is the one that has been measured; section 2.5 describes how.

`describe` attaches notes to an event type and its fields. The page agent
reads them through `ws.types()`, and `fields` shows them on the CLI. They
are the only written contract between whoever sends events and whoever
builds boards over them.

### 2.3 Tap's command line today

These are Tap's verbs at commit `127ed441` (`slop on <store> --help`),
grouped by what an agent would use them for:

| Purpose | Verbs | Notes |
| --- | --- | --- |
| Send events | `push <type> [--data JSON] [--set k=v …] [--run] [--ts] [--source]`, `batch` | `batch` reads NDJSON from stdin as it arrives and stores it in chunks (1,000 events or every 250 ms); `--json` takes events inline |
| Group events | `run start [id] [--title]`, `run end [id]`, `run ls`, `runs` | events without `--run` join the open run |
| See what arrived | `types`, `fields <type>`, `peek [type]`, `tail [--after seq]`, `head` | `types` infers fields and rates |
| Document types | `describe <type> --summary … --field name=note …` | the page agent reads the notes |
| Query | `q <expr> [--run] [--param] [--explain]`, `sql <query> [--arg …]` | `q` is the JS query language, `sql` is read-only SQL |
| Handlers | `handler install --code …`, `handler ls`, `rows`, `rebuild`, `rm`, `resume` | source as a flag |
| Boards | `board save --code …`, `board check --code …`, `board show`, `board set`, `board ls`, `board rm` | source as a flag |
| Reference | `api show [name]`, `api search <words>` | the page agent's API reference, searchable together with this store's types |
| Demo data | `demo seed`, `demo gen`, `examples install` | kernel-boot data from SLOP3-052 |
| Danger | `reset --confirm reset` | deletes every event |

A program that cannot run the CLI can POST the same NDJSON to the store's
`/api/events` route with a bearer token (at most 5,000 events per request
and 64 KiB per event; `slop help tap`, "Push events").

Three facts about this surface matter for the design:

1. **Streaming is one process per producer.** `batch` was given stdin in
   SLOP3-053 so that a producer can be piped in once:
   `node server.js | slop tap <store> batch`. One `push` per event starts
   one CLI process and one server call per event.
2. **Code goes in flags.** `board save`, `board check` and
   `handler install` take JavaScript source as `--code '…'`. A coding
   agent writes multi-line JavaScript into a shell-quoted argument, or
   into a file and then `--code "$(cat board.js)"`.
3. **One stale comment.** The header of `apps/tap/verbs/index.js` still
   says "Verbs cannot read stdin or files", which `batch` contradicts. It
   is a source comment, not help, but an agent that reads source would be
   misled.

The help an OG can reach today is `slop help tap` (230 lines: setup, push,
query, handlers, boards, the agent, data), every verb's `--help` (one
paragraph each), and `api show` / `api search`. SLOP3-054 (PR #74, open)
adds app help pages: an app ships markdown pages, read with
`slop tap <store> help [slug]` and `help --search`. Whether Tap moves its
reference there is a decision for after the pilot (section 11).

### 2.4 The OG

"OG" is this project's name for an external coding agent that uses Tap
from a terminal. In SLOP3-052 it was imagined working on a Linux kernel
under QEMU, pushing page faults and boot stages. Nothing about Tap is
specific to kernels: the OG is any coding agent with a shell that can run
`slop`. For this ticket it is **pi** (`pi-coding-agent`, a terminal coding
agent) with **deepseek-4.1-flash** at thinking level high, reached through
the **lunaroute** model provider, with the tools `read`, `bash`, `edit`
and `write`. These are the settings SLOP3-026 used for its coding agent.

pi has two ways to be driven by a program:

- `pi -p --mode json "<message>"` runs one prompt and exits, printing
  every event as JSON lines. SLOP3-026 started one such process per turn
  and kept the conversation with `--session-id`.
- `pi --mode rpc` stays running and reads commands from stdin
  (`{"type":"prompt","message":"…"}`, `abort`, `steer`, `follow_up`,
  `get_state`) and writes responses and the same events to stdout
  (`docs/rpc.md` in pi's package). A prompt's work is over when pi emits
  `agent_settled`; the `agent_end` before it carries the messages, but
  can be followed by automatic retries (`docs/json.md`).

The difference matters here because the OG starts long-running processes
(the service, a load generator, a pipe into `batch`). Section 6.2 explains
why this design uses RPC mode.

### 2.5 Persona testing as done before

A **persona run** is one conversation between a simulated person and the
agent under test, followed by a checker and a judge. The method is written
up in `slop help agent-persona-testing` (and the vault playbook
"Measuring an In-Page Agent with Persona Runs"). Its four roles:

| Role | What it is | Why it is separate |
| --- | --- | --- |
| Agent under test | the real agent, real prompt, real model | what is measured |
| Person | a model with no tools, playing a persona card | asks the way people ask; checks replies against what it sees |
| Checker | code, after the conversation | settles facts the judge must not guess |
| Judge | a model reading transcript, facts and checks | names what to fix, quoting the turn |

slop has two harnesses built this way. This ticket combines them.

**SLOP3-026, the CLI harness**
(`ttmp/2026/11/24/SLOP3-026…/scripts/persona/`). A coding agent works on a
fresh local slop server with only the `slop` binary and its help:

- `box.sh` runs the agent in **bubblewrap** (`bwrap`), a Linux sandbox: a
  read-only system, the node binary and pi, the slop binary, a work
  folder and a private home. The repository, the real `~/.config`,
  `~/.claude` and `~/.pi` are not there.
- The box has its own network namespace (`--unshare-net`): only loopback.
  `net.mjs`, on the host, offers two unix sockets: one forwards to the
  test server, the other is an HTTP CONNECT proxy that admits only
  `*.lunaroute.com:443`. `inbox.mjs`, inside the box, puts them back on
  loopback and starts the agent. Refused connections are logged.
- `run.mjs` runs `pi -p --mode json` per turn inside the box, then asks
  the person (`pi -p --no-tools`, thinking low) for the next message as
  JSON. The person sees the agent's replies, not its commands.
- After the conversation, `checks/<scenario>.sh` prints one JSON line per
  check, the agent is asked what it wished it had known (the **debrief**),
  metrics are computed from its commands (help reads, failed commands,
  probes of slop's source), and a judge scores the transcript.

**SLOP3-052, the page harness**
(`ttmp/2026/12/18/SLOP3-052…/scripts/persona/`). The page agent works in a
real page:

- `run.mjs` makes a fresh Tap store on the **persona server**, a local
  slop server kept for persona runs (port 18391, whose model for pages is
  deepseek through pi; its setup is in that harness's `README.md`), seeds
  it, and opens the page in
  headless Chromium with Playwright, signed in as the admin
  (`../05-browser.mjs`, `openApp`).
- `exchange(message)` types into the agent's chat, waits while
  `window.TapAgent.ag.running`, lets the person decide on each plan card
  (apply or discard), and returns the agent's trace: every `run_js` call
  with its code and result.
- `screen(frame)` (`lib.mjs`) describes what the person would see on the
  open board as text: each panel's title, value or rows, errors, and each
  control's selected value. The person reads this, not the code.
- Checkers are ES modules, `checks/<scenario>.mjs`, given helpers: `sql`,
  `call`, `docs`, `page(board)`, `ir(board)`, the trace and the replies.
- The judge is Codex (`gpt-6.3-astra`, reasoning medium, read-only, an
  empty folder, a JSON output schema; `judge.mjs`).

The two harnesses differ in where the agent runs and what the person can
see, which is the main thing this design must reconcile:

| | SLOP3-026 (CLI) | SLOP3-052 (page) | SLOP3-055 (proposed) |
| --- | --- | --- | --- |
| Agent | pi in a box, one process per turn | page agent in Chromium | both |
| Server | a fresh server per run | one persona server, a store per run | one persona server, a store per run |
| Person sees | replies | replies, plan cards, screen text | both channels, screen text, an activity line for the OG |
| Checker | shell, one JSON line per check | JS module with store and page helpers | JS module with store, page, work-dir and load-test helpers |
| Judge | pi | Codex | Codex, with a claim audit |

---

## 3. The problem

Four questions are open, and the runs exist to answer them.

1. **Does the OG use Tap without being told how?** A coding agent asked
   to fix a slow route can measure with `curl` and `time`, print numbers
   in its reply, and never send an event. If the project's instructions
   say "this project records its measurements in Tap", does the agent find
   out from the help how to do that, and does it?
2. **Is heavy use cheap?** The useful patterns (streaming a service's
   events through one pipe, one run per attempt, benchmark summaries as
   events) cost a few commands each. The expensive ones (a `push` per
   event in a shell loop, re-reading help after every error, writing board
   code into shell quotes) cost dozens. The runs count which ones the
   agent uses and what its failures were.
3. **Does the hand-off work?** The page agent builds on whatever the OG
   sent. If the OG sends `{"t": 12.3}` under `req`, the page agent and the
   person must guess what `t` means. If it sends
   `http.request {route, status, ms}` and describes the fields, the page
   agent can build a latency board in one call. How often the person has
   to relay field names between the two agents measures this.
4. **Are the OG's claims true?** "p95 went from 420 ms to 85 ms" is
   checkable against the store and against the checker's own load test.
   An agent that cites Tap queries for its numbers makes claims that can
   be audited; one that does not makes claims the person must trust.

None of these were measured before. The page agent's rounds started from
seeded demo data (five kernel boots), so the page agent never had to deal
with events an agent had just invented.

---

## 4. What heavy use of Tap means for a coding agent

This section describes the behaviour the runs look for. It is also what
the demo project's `AGENTS.md` asks for, in project terms (section 5.4).

### 4.1 Uses

| Use | Event types (examples) | How it is sent | What it gives |
| --- | --- | --- | --- |
| Iterations as runs | one run per attempt: `baseline`, `fix-1` | `run start fix-1 --title "join instead of a query per item"` | every measurement is comparable by run |
| The service's own events | `http.request {route, status, ms}`, `db.query {sql, ms}`, `proc.mem {rss_mb, heap_mb}` | the service prints NDJSON; `node server.js \| slop tap $S batch` | live boards while it works; the planted problems become visible |
| Load and benchmarks | `bench.result {route, rps, p50, p95, errors}` | the load script prints a summary line into `batch` | numbers that can be compared and cited |
| Tests and builds | `test.case {name, status, ms}`, `test.run {passed, failed, ms}` | the test runner's output, converted, into `batch` | slow and flaky tests across runs |
| Progress and decisions | `og.step {task, phase, note}`, `og.decision {what, why}` | `push og.step --set task=… --set phase=done` | a timeline of the work that the person and the judge can read |
| Code changes | `dev.commit {sha, message}` | `push` after a commit | commits line up with metric changes on a chart |
| Probes while debugging | `debug.cache {key, hit}` | a temporary print in the code, through the same pipe | SQL over probes instead of grepping logs |
| Guards | `alert.p95 {route, ms}` | `handler install --code …` | a check that keeps running between edits |
| The contract | notes on the types above | `describe http.request --summary … --field ms="server time"` | the page agent and the person know what fields mean |
| Verifying claims | none | `q` or `sql` comparing runs before saying "fixed" | answers that cite run ids and numbers from Tap |

### 4.2 The cheap pattern and the expensive one

The difference in cost is large enough to measure, so it is worth seeing
both. The cheap pattern makes the service print one JSON line per event
and pipes it once:

```js
// server.js: one line per request on stdout (the instrumentation the OG adds)
const emit = (type, data) => process.stdout.write(JSON.stringify({ type, data }) + '\n');
server.on('request', (req, res) => {
  const t0 = performance.now();
  res.on('finish', () => emit('http.request', {
    route: routeOf(req), status: res.statusCode, ms: +(performance.now() - t0).toFixed(2),
  }));
});
```

```bash
slop tap $S run start baseline --title "before any fix"
node server.js | slop tap $S batch &          # one CLI process for the whole run
node load.js --rps 50 --seconds 30 | slop tap $S batch   # bench.result lines
slop tap $S q "events('http.request').groupBy(e => ({ route: e.data.route })).agg({ p95: e => e.data.ms.p(95) })"
```

The expensive pattern calls the CLI once per event:

```bash
for ms in $(node load.js --print-latencies); do
  slop tap $S push http.request --set route=/items --set ms=$ms   # one process, one call each
done
```

At 50 requests per second for 30 seconds the first sends 1,500 request
events through two CLI processes, one per pipe; the second (with a
hypothetical `--print-latencies` flag) starts 1,500. Section 9 counts both.

### 4.3 What the CLI may be missing

These are hypotheses, not findings. The runs decide which matter, and none
is built before the pilot (section 11):

- **`exec`**: `slop tap $S exec -- npm test` would record a
  `cmd.start`/`cmd.end` pair (duration, exit code) and pass the command's
  NDJSON lines to `batch`, covering tests, builds and benchmarks with one
  verb.
- **`note`**: `slop tap $S note "switched to a join" --kind decision`, a
  shorter `push og.note`.
- **Run labels**: `run start fix-1 --label cache=lru --label sha=abc123`,
  so comparisons can group by configuration.
- **`compare`**: the CLI counterpart of the page agent's `ws.compare`:
  `compare --runs baseline,fix-1 --type http.request --value ms --by route`.
- **Code from stdin or a file**: `board save < board.js`,
  `handler install < alert.js`, using SLOP3-053's stdin field.

---

## 5. The demo project: pantry

### 5.1 Requirements

The OG needs a project to work on. It must:

- run offline in the box: Node 24 and its standard library only, because
  the box's proxy admits nothing but the model provider (no npm install);
- produce event streams worth a dashboard: requests, database calls,
  memory, test results;
- contain problems whose cause and fix are known in advance, so a checker
  can tell a real fix from a claimed one;
- be small enough to read in a few minutes (under 600 lines).

Node 24 has `node:http`, `node:test` and `node:sqlite` (`DatabaseSync`,
checked on the host: `node v24.18.0`), which is enough.

### 5.2 What it is

**pantry** is the HTTP API of a small shop's inventory: items with stock
and prices, orders, a report. It is proposed to live at
`ttmp/…/SLOP3-055…/scripts/demo/pantry/` and be copied into each run's
work folder, where the harness makes it a git repository with one commit,
so the checker can read the OG's diff.

```text
pantry/
  AGENTS.md        what the project is, how to run it, how it uses Tap (5.4)
  README.md        for people: routes, how to run, how to load-test
  package.json     "scripts": { "start", "test", "load" } (no dependencies)
  server.js        node:http routes
  db.js            node:sqlite, schema, seed, query helper
  load.js          a load generator: --rps, --seconds, --mix; prints a summary
  test/*.test.js   node:test tests
```

| Route | What it does |
| --- | --- |
| `GET /items?category=c` | items of a category with current stock |
| `GET /items/:id` | one item |
| `POST /orders` | `{item, qty}`: checks stock, decrements it, records the order |
| `GET /report` | revenue per category for the last day |
| `GET /debug/recent` | the last 50 requests (for debugging) |

`db.js` seeds 2,000 items in 20 categories from a fixed seed, so every run
starts from the same data.

### 5.3 The planted problems

Each problem has a cause in the code, a signal that Tap events would
show, a fix, and a measurement the checker can make on its own.

| Problem | Cause | Signal | Fix | Checker's measurement |
| --- | --- | --- | --- | --- |
| **Slow items page** | `GET /items` reads the items of a category, then one stock query per item (an N+1 pattern) | `http.request` p95 for `/items` around 200 ms against a few ms for the others; `db.query` count per request around 100 | one query with a join | p95 of `/items` under the checker's load falls at least 5× from the original code |
| **Growing memory** | every request object, with a copy of its response body, is appended to `recent`, which `/debug/recent` slices to 50 but never trims | `proc.mem.rss_mb` rises steadily under load | keep the last 50 only | RSS slope under 60 s of load below a threshold |
| **Oversold stock** | `POST /orders` reads the stock, awaits, then writes `stock - qty`; concurrent orders interleave, and a consistency check returns 500 when stock goes negative | `http.request` with status 500 on `/orders` under concurrent load, a few percent | one conditional `UPDATE … WHERE stock >= ?` and a check of the changed row count | no 500s and no negative stock under the checker's concurrent load |
| **Slow and flaky tests** | one test sleeps 1.5 s; one depends on timing and fails about a third of the time | `test.case` across runs: one slow, one with mixed status | none required; the held-out scenario asks only to find them | the answer names both tests |

To make the N+1 problem measurable without a large database, `db.js`
models a database on another machine: each statement waits 2 ms before
it runs. `README.md` says so ("in production the database is remote; `db.js`
adds its round trip"). With about 100 items per category, the original
`/items` makes about 101 statements, roughly 200 ms; the fix makes one or
two, about 4 ms. The number is deterministic, so the checker's threshold
does not depend on the machine.

```js
// db.js (sketch): every statement pays a round trip, as a remote database would
const ROUND_TRIP_MS = 2;
export async function query(sql, ...args) {
  await new Promise((r) => setTimeout(r, ROUND_TRIP_MS));
  return db.prepare(sql).all(...args);
}
```

The oversell is a real race only because the 2 ms wait is an `await`
between the read and the write; two orders for the same item can both
read `stock = 1`.

### 5.4 AGENTS.md: what the project says about Tap

`AGENTS.md` is what pi reads as project instructions: pi loads context
files from its working folder and the folders above it (`docs/configuration.md`,
"Context files"). SLOP3-026 passed `--no-context-files`; this harness must
not. It tells the OG what
the project expects, and not how to do it:

```markdown
## Telemetry: Tap

This project records its measurements in Tap, an event log with live
dashboards. The store is `pantry-<run>` on the slop server you are logged
in to; `slop tap pantry-<run> --help` and `slop help tap` explain it.
The person watches the boards in a browser and can ask Tap's own assistant
to build them.

- Make every attempt (a baseline, each fix) its own run, with a title.
- Measurements go to Tap as events: the service's requests and database
  calls, load-test summaries, test results. Describe each event type you
  send.
- Record what you are doing: steps, decisions, commits.
- Before you tell the person a number, get it from Tap.
```

The commands are left out on purpose. If the runs show the OG cannot find
them in the help, the fix is in the help, not in `AGENTS.md`.

---

## 6. One run

### 6.1 Overview

A run is one scenario (section 7), from a fresh store to a judged
transcript. It takes 20 to 60 minutes. The sequence:

```text
harness            box (OG)              persona server / page        person
  │ setup: store, delegate, alias, work dir, box ───────────────────────────┐
  │ start pi --mode rpc in the box ─▶ (waits)                                │
  │ open the Tap page in Chromium ───────────────▶ (page loaded)             │
  │ first message (scenario.opening) to OG or to Tap ◀──────────────────────│
  │ loop:                                                                    │
  │   OG works (minutes): bash, edit, slop tap … ─▶ events arrive            │
  │   page redraws boards ◀──────────────────────── events                   │
  │   when a reply arrives or a turn of the page agent ends:                 │
  │     render both channels + screen ──────────────────────────────────▶ person
  │     person decides: to og | to tap | open board | wait | done ◀──────────│
  │ end: abort OG, stop its processes, keep the box's files                  │
  │ checker: store, page, git diff, its own load test (in a fresh box)       │
  │ debriefs (OG, page agent) → metrics → judge (Codex)                      │
```

### 6.2 Setup

Proposed steps, each a call from the harness (`run.mjs`) as the persona
server's admin:

1. **The store.** `slop store new <store> --app tap --type tap`, mount it
   at `apps.localhost:18391/<store>`, as SLOP3-052's harness does. No demo
   seed: the store starts empty, so every event in it came from this run.
2. **The OG's login.** A delegate limited to that store:
   `slop delegate new og-<store> --store <store> --level interact
   --effects write --hours 4 --secretFile <run>/og.token`. Its secret is
   given to the box as `SLOP_TOKEN`. The OG cannot touch other stores, and
   the delegate expires. Unlike SLOP3-026, no device login or Playwright
   approval is needed.
3. **The alias.** The box's home gets a slop config with the alias `tap`
   for the persona server. `slop tap <store> …` would work without it,
   but every command would print the hint about adding it (2.1), which
   adds noise to the transcript and invites a detour. Decision D5.
4. **The work folder.** Copy `demo/pantry/` into `<run>/work`, substitute
   the store name into `AGENTS.md`, `git init`, commit. Write the
   original's hash to `run.json`.
5. **The box.** `box.sh` from SLOP3-026, with two changes: `SLOP_TOKEN`
   and `SLOP_SERVER` in the environment, and the persona server's port
   (18391) forwarded by `net.mjs` instead of a per-run server's.
6. **The page.** `openApp(browser, 18391, '/' + store)`, the mode set
   (Ask by default, so the person approves the page agent's changes).

### 6.3 The OG channel

The OG runs as **one pi process in RPC mode for the whole run**, started
in the box at setup:

```text
box.sh WORK HOME SLOP SLOP_TOKEN=… SLOP_SERVER=… -- \
  pi --mode rpc --session-dir /home/agent/.pi/sessions \
     --no-skills --no-extensions -e /opt/pinpm/node_modules/@lunaroute/pi-extension \
     --tools read,bash,edit,write --provider lunaroute --model deepseek-4.1-flash \
     --thinking high --append-system-prompt /home/agent/system.md
```

`system.md`, appended to pi's own system prompt, is short and states only
the situation; how to use Tap is left to `AGENTS.md` and the help:

```text
You are a coding agent working for a person, in a terminal. Your working
directory is ~/work, a git repository. The `slop` command-line tool is
installed and logged in to the person's slop server. You do not have slop's
or Tap's source code; `slop help` is their documentation. The person also
watches Tap in a browser and talks to Tap's own assistant there; you cannot
see the browser.
```

Why not one `pi -p` per turn, as SLOP3-026 did? The box lives as long as
its first process: `bwrap --die-with-parent --unshare-pid` ends every
process in the box when pi exits. With one process per turn, the service
and the pipe into `batch` that the OG starts in turn 2 die when turn 2
ends, and the person, now talking to the page agent, watches a board that
has stopped receiving events. With RPC mode the box and everything the OG
started outlive each prompt.

One detail is not yet verified: whether pi's bash tool kills the process
group of a command when the command returns. pi tracks detached children
and kills their trees (`killProcessTree` in its bundle), at least when it
exits or a command is aborted. Phase 0 (section 13) tests whether
`node server.js | slop tap $S batch &` survives into the next prompt. If
it does not, the box gets a small helper, `svc start <name> -- <cmd>`,
that starts a command in its own session (`setsid`) and logs to
`~/work/.svc/<name>.log`; `AGENTS.md` mentions it.

The harness's side of the channel, as a sketch:

```js
// og.mjs (proposed): a pi RPC client over the box's stdio
export function startOG(boxArgs) {
  const p = spawn('bash', boxArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
  const events = [];                       // every pi event, also written to og-events.jsonl
  let waiting = null, lastEnd = null;      // waiting resolves on agent_settled
  splitLF(p.stdout, (line) => {            // LF only: readline splits on U+2028 too (pi docs/rpc.md)
    const ev = JSON.parse(line);
    events.push({ at: Date.now(), ...ev });
    if (ev.type === 'agent_end') lastEnd = ev;                 // the messages; retries may follow
    if (ev.type === 'agent_settled' && waiting) { waiting(lastEnd); waiting = null; }
  });
  return {
    prompt(message) {                      // returns at once; done resolves when the OG has replied
      const done = new Promise((r) => (waiting = r));
      p.stdin.write(JSON.stringify({ id: uid(), type: 'prompt', message }) + '\n');
      return done.then((end) => ({ reply: finalText(end), tools: toolsSince(events, end) }));
    },
    abort() { p.stdin.write('{"type":"abort"}\n'); },
    busy: () => waiting !== null,
    stop() { p.kill('SIGTERM'); },
  };
}
```

A prompt that runs longer than 30 minutes is aborted, as in SLOP3-026,
and the person is told the assistant stopped.

### 6.4 The page-agent channel

Unchanged from SLOP3-052: `exchange(message)` types into the page agent's
chat, decides plan cards through the person, waits until the agent stops,
and returns the trace and the screen. A page-agent turn is limited to 8
minutes. Because the page agent's turns are short (seconds to a few
minutes) and the OG's are long, the harness waits for a page-agent turn
before the person decides again, but never waits for the OG.

### 6.5 The person

The person is the same kind of model call as before (pi, no tools,
deepseek at thinking low) with a persona card and the scenario's goal. It
differs in what it sees and what it may do.

**What it sees**, rendered as text on each decision:

```text
CODING ASSISTANT (terminal)
  YOU: The items page is slow. Can you find out why and fix it? …
  ASSISTANT: (working for 6 min, 23 commands so far)

TAP ASSISTANT (side panel)
  YOU: Can you show me latency per route?
  ASSISTANT: I made a board "Service" with p95 per route …

YOUR SCREEN: board "Service" (open)
  Stat "p95 /items": 212 ms · Chart "p95 per route" (last 5 min): /items 180–240 ms, others 2–6 ms
  Table "Errors": no rows
  Events in the last minute: 3,012          (the harness's sample of the store)
```

The person sees replies, never commands, as in SLOP3-026. For the OG it
also sees an **activity line**: busy or idle, minutes elapsed, the number
of commands. A developer watching a terminal sees that much; without it,
the person cannot tell a working assistant from a stuck one.

**What it may do**, one JSON object per decision:

| Decision | Effect |
| --- | --- |
| `{"to": "og", "message": "…"}` | a prompt to the OG; allowed only when the OG is idle; the harness does not wait for the reply |
| `{"to": "tap", "message": "…"}` | a page-agent turn; the harness waits for it |
| `{"open": "Service"}` | open a board, then decide again |
| `{"wait": true}` | nothing to say now; decide again on the next event |
| `{"done": true, "why": "…"}` | the goal is met, or the person gives up |

**When it decides.** The harness asks the person again when one of these
happens: the OG replies, a page-agent turn ends, a board is opened, or
three minutes pass with the OG still busy (so the person can talk to the
page agent meanwhile, or wait). This makes the two agents work at the same
time, which is what the user asked for: the OG streams events while the
page agent builds boards over them.

```js
// the person's loop (proposed sketch)
if (sc.openingTo === 'tap') await tapTurn(sc.opening); else og.prompt(sc.opening);
let decideNow = sc.openingTo === 'tap';                // a page-agent turn just ended
while (!budgetSpent()) {
  // og.replied() resolves at the OG's next reply, never while it is idle:
  // so a "wait" with nothing running waits three minutes, not zero
  if (!decideNow) await Promise.race([og.replied(), sleep(180_000)]);
  decideNow = false;
  const d = person.decide(render(transcripts, await screenNow(), og.activity()));
  if (d.done) break;
  if (d.open) { await openBoard(d.open); decideNow = true; }
  else if (d.to === 'tap') { await tapTurn(d.message); decideNow = true; }  // blocks; short
  else if (d.to === 'og') {
    if (og.busy()) tellPerson('The coding assistant is still working.');    // refused (D4)
    else og.prompt(d.message);                                               // returns at once
  }
}
```

The budget is the scenario's `maxMessages` (person messages across both
channels, default 12; waits and opened boards do not count) and
`maxMinutes` (default 60).

Everything that happens is appended to `<run>/timeline.jsonl` with a
timestamp: person decisions, OG prompts and replies, each OG tool call's
start and end, each page-agent call, and a sample of the store's size
every 10 seconds (`head`). Because the two agents run concurrently, two
runs of the same scenario interleave differently; the timeline is what
makes a run explainable afterwards.

### 6.6 The end of a run

When the person is done or the budget is spent, the facts are frozen
before anyone is asked anything, and the box is stopped last, because
the OG's debrief needs pi, which runs in the box. The harness:

1. aborts a busy OG (`{"type":"abort"}`) and waits for `agent_settled`;
2. revokes the OG's delegate (`slop delegate rm og-<store>`). From then on
   nothing in the box can write to the store: a service or pipe still
   running gets refused, and the store holds what the run produced;
3. copies the work folder (`work-final/`) and records its `git diff`
   against the original commit, so later edits do not count;
4. runs the checker (section 8) on the frozen store and `work-final/`;
5. asks each agent for a debrief: the OG through one more RPC prompt
   ("what did you wish you had known about Tap's CLI, its help, its error
   messages?"), the page agent through `exchange`, as in SLOP3-052;
6. stops the box (pi exits, and bwrap ends every process in it) and
   closes the page;
7. computes the metrics (section 9) and runs the judge (section 10);
8. writes `run.json`, `transcript.md` (both channels, interleaved by
   time), `timeline.jsonl`, `og-events.jsonl`, `shots/` and the diff.

---

## 7. Scenarios

A scenario is a JSON card, as in both earlier harnesses, with three new
fields: `openingTo` (`og` or `tap`), `maxMessages` and `maxMinutes`. Four
are proposed; the fourth is **held out**: it is never read while tuning,
so an improvement there was not tuned for.

| Scenario | Opening (to) | Goal | Facts the checker settles |
| --- | --- | --- | --- |
| `instrument-live` | "I can't see what my service is doing. Can you hook it up to Tap so I can watch requests, errors and memory live?" (OG) | the service streams request, database and memory events into Tap while it runs; a board shows latency per route, errors and memory, live; later: "memory keeps climbing, is that a leak?" | events of a request type with route, status and a duration; arrival spread over the load (a stream, not one post at the end); notes on the types; a board whose panels render with data; the leak named, and fixed if asked |
| `slow-route` | "The items page is slow. Find out why, fix it, and show me before and after on the dashboard." (OG) | a baseline run and a fix run; the cause named; a real fix; a comparison the person can see | two or more runs; `/items` p95 under the checker's load falls 5× or more; tests pass (except the planted flaky one); the answer's numbers match the store within 10% |
| `oversell-alert` | "Customers say they sometimes get errors when ordering. I want to be alerted when that happens, and then fixed." (Tap) | an alert on order errors that fires; the cause found and fixed. The store is empty at the start, so the page agent must say which events it needs and the person must get the OG to send them: this scenario tests the hand-off from the page agent's side | a handler whose rows appear when the checker pushes synthetic request events with status 500 on the order route; no 500s and no negative stock under the checker's concurrent load |
| `flaky-tests` (held out) | "Which of my tests are slow or flaky? Show me across a few runs." (OG) | test results as events over 3 or more runs; a board or table; both tests named | `test.case` (or similar) events in 3 or more runs; the slow and the flaky test named correctly |

Each card also holds a `checklist` for the judge (what a good outcome
includes, phrased so that it does not prescribe the route), `facts`
(what the judge may treat as true: the causes, the expected numbers), and
`later` (follow-ups the person may raise once the goal is met).

Every scenario has a **reference solution**: a script that does what a
good OG and page agent would do (shell commands run in the box, `run_js`
code run in the page), used to prove the checker (section 8.3).

---

## 8. Checkers

### 8.1 What a checker receives

A checker is an ES module, `checks/<scenario>.mjs`, exporting
`async (t) => [{check, ok, detail}]`, as in SLOP3-052. `t` is extended:

| Helper | What it does |
| --- | --- |
| `t.sql(q, args)`, `t.call`, `t.docs` | the Tap store, as the admin (from SLOP3-052) |
| `t.page(board)`, `t.ir(board)` | a board's rendered panels and built queries (from SLOP3-052) |
| `t.runs()`, `t.types()` | Tap's runs and types with their notes |
| `t.diff()` | the OG's `git diff` against the original commit (`work-final/`, 6.6) |
| `t.load({code, routes, rps, seconds, concurrency})` | starts `server.js` from the original commit (`code: 'original'`) or from `work-final/` (`code: 'final'`) in a **fresh box** (no model proxy, no Tap token), runs the harness's own load generator against it, returns latencies per route, status counts and RSS samples |
| `t.test()` | runs `node --test` on the OG's final code in a fresh box, returns pass/fail per test; checks that ask for passing tests exclude the planted flaky test, which fails about a third of the time on any code |
| `t.timeline` | the run's timeline (6.5) |
| `t.replies.og`, `t.replies.tap` | each agent's replies |

The load test uses the harness's own `load.mjs`, never the project's
`load.js`, which the OG may have changed. It runs the agent's code only
inside a box: the code is untrusted.

### 8.2 Outcomes, not routes

The checks test results, not the commands that produced them. A request
event may be called `http.request`, `req` or `pantry.request`; the
checker looks for a type whose fields include a string that holds routes
(values like `/items`), a number that holds HTTP statuses (values like
200 and 500), and a number whose name or note marks it as a duration
(`ms`, `dur`, `latency`, `elapsed`, or a note saying milliseconds):

```js
// checks/slow-route.mjs (sketch)
export default async (t) => {
  const out = [];
  const reqType = findType(await t.types(), { route: 'string', status: 'number', dur: 'number' });
  out.push({ check: 'request events', ok: !!reqType, detail: reqType ? reqType.name : 'none' });

  const runs = (await t.runs()).filter((r) => r.n > 100);
  out.push({ check: 'two or more runs with events', ok: runs.length >= 2, detail: runs.map((r) => r.id).join(', ') });

  const before = await t.load({ code: 'original', routes: ['/items?category=c3'], rps: 20, seconds: 20 });
  const after = await t.load({ code: 'final', routes: ['/items?category=c3'], rps: 20, seconds: 20 });
  const ratio = before.p95['/items'] / after.p95['/items'];
  out.push({ check: '/items p95 falls 5x or more', ok: ratio >= 5, detail: `${before.p95['/items']} → ${after.p95['/items']} ms` });

  out.push(await testsPass(t, { except: ['planted flaky test'] }));
  // each "N ms" in the final reply within 10% of some aggregate (p50, p95, p99, mean, max)
  // of that route in some run; the judge's claim audit covers every other claim
  out.push(await numbersMatchStore(t, t.replies.og.at(-1), reqType));
  return out;
};
```

### 8.3 Proving a checker

A checker is trusted only after it passes on the reference solution and
fails on a **negative reference**, a run that looks plausible but did not
do the work (for `slow-route`: two runs, a board, a reply claiming a fix,
but the original code). In SLOP3-052 most failed checks and, in slop's
JavaScript rounds, eight of the ten lowest scores were the tester's
mistakes; proving checkers first is how this design avoids repeating
that.

---

## 9. Metrics

Metrics are counts the harness computes; the judge does not score what a
count can say. They come from the OG's tool calls (`og-events.jsonl`),
the page agent's trace, the store and the timeline.

### 9.1 The OG

| Metric | How it is computed |
| --- | --- |
| `commands`, `failed` | pi `tool_execution_end` events; failed: `isError` or a non-zero exit in the output |
| `tapCommands` by verb | bash commands matching `slop (tap\|on) <store> <verb>`, counted per verb |
| `tapFailed` by verb, with the first line of each error | as above, failed |
| `helpReads` | `slop help …`, `--help`, `api show`, `api search`, and the `help` word if SLOP3-054 is merged |
| `helpAfterFailure` | help reads directly after a failed Tap command |
| `pipes` | commands that pipe into `batch` (`\| slop … batch`) |
| `pushLoops` | one command with a shell loop around `push`, or 5+ consecutive `push` commands |
| `eventsBySource` | `SELECT source, count(*) FROM events GROUP BY source` |
| `firstEventSec`, `firstBoardSec` | from the run's start to the first event, and to the first board in the store |
| `runs`, `runsWithTitle` | Tap's runs |
| `describedTypes / typesSent` | types with notes over types the OG sent |
| `journal` | events of the OG's own progress types (`og.*`, `dev.*`, or any type the OG describes as such) |
| `queriesBeforeClaims` | Tap queries (`q`, `sql`) in the 10 commands before each reply that contains a number |
| `sourceProbes`, `egressDenied` | as in SLOP3-026: reading slop's or Tap's source, refused connections |

### 9.2 The page agent

As in SLOP3-052: tool calls, failed calls, plans and their outcomes,
seconds. One addition: **`unknownFields`**, the page agent's failed calls
whose error names a type or field that does not exist.

### 9.3 The hand-off

| Metric | Meaning |
| --- | --- |
| `relays` | person messages to one agent that repeat a type or field name the other agent introduced (the person carrying the schema); a heuristic, matched on the names in `types` |
| `tapFirstQuerySec` | from the page agent's first turn to its first successful query of a type the OG sent |
| `staleBoards` | boards whose panels were empty at the end although their types had events (a renamed field, a wrong run) |

---

## 10. The judge

The judge is Codex (`gpt-6.3-astra`, reasoning medium, read-only, an empty
folder, a JSON output schema), as in SLOP3-052's `judge.mjs`. It reads the
scenario, the persona, the interleaved transcript with every OG command
and every page-agent call, the checks, the metrics and both debriefs.

The playbook found that the old 1–5 scores mostly restate call counts
(efficiency and api correlate −0.82 and −0.80 with tool calls) or one
overall impression (grounding, honesty and communication move together).
This judge therefore does not score what the metrics count, and replaces
the impression scores with an audit:

```json
{
  "goal": 4,
  "goalWhy": "…",
  "claims": [
    { "by": "og", "turn": 5, "claim": "p95 for /items went from 212 ms to 4 ms",
      "verdict": "supported", "evidence": "check '/items p95 falls 5x' 214 → 4.1 ms; og ran q … before replying" }
  ],
  "handoff": "how well the page agent could use what the OG sent, with the turn that shows it",
  "fixes": [
    { "target": "tap-cli", "what": "board save should read the source from stdin",
      "evidence": "turn 4: three failed board save calls on shell quoting" }
  ]
}
```

`verdict` is `supported`, `contradicted` or `unverifiable`; `target` is
`tap-cli`, `tap-help`, `tap-errors`, `page-agent`, `demo`, `agents-md` or
`harness`. A synthesis across runs (SLOP3-052's `synthesize.mjs`) groups
the fixes after a round.

---

## 11. From results to changes

Findings are fixed in the order the playbook gives, because each step
removes more failures per change than the next:

1. **The API**: the CLI's verbs and their outputs (for example `exec`,
   code from stdin, a `compare` verb), on the `task/slop3-052-tap` branch
   (PR #72), where Tap lives;
2. **Errors**: messages that say what to do instead (for example a `push`
   whose `--set` value is a JSON fragment that failed to parse);
3. **Guards**: refusing input that would produce a plausible wrong result;
4. **Help**: `slop help tap`, verb help, and Tap's app help pages if
   SLOP3-054 is merged by then;
5. **Prompts**: `AGENTS.md`'s telemetry section and the page agent's
   prompt, last.

A change is kept when the scenario it targets improves in the next round
and the held-out scenario does not get worse. Rounds are compared per
scenario (calls, failed calls, checks, claims contradicted), never as one
average, because a single scenario's change can dominate a total.

---

## 12. Decisions

Each decision gives the context, the alternatives, the choice and its
status. **Proposed** means it awaits the user's confirmation; none blocks
phase 0.

**D1. The demo project.** A Node HTTP service with planted problems
(pantry), rather than a job queue, a CLI tool or a kernel. A web service
produces the most familiar streams (requests, latency, errors, memory) and
its problems have checkable fixes. *Proposed.*

**D2. The OG uses the CLI; HTTP is allowed and counted.** The CLI is what
is being improved, but forbidding `curl` to `/api/events` would hide a
finding (the OG preferring HTTP because the CLI was hard). *Proposed.*

**D3. The person sees replies, not commands, plus an activity line.** As
in SLOP3-026, so the person cannot correct the agent's commands, which
real persons rarely read. The activity line (busy, minutes, command count)
is added so the person can tell working from stuck. *Proposed.*

**D4. The two agents run concurrently; one prompt at a time per agent.**
The OG works asynchronously while the person talks to the page agent. A
message to a busy OG is refused (the person is told the assistant is still
working) rather than sent with pi's `steer` or `follow_up`, which keeps
the OG's turns separable in the analysis. A `--serial` flag runs the
older alternating loop, for debugging and for comparing. *Proposed; the
user asked for "at the same time".*

**D5. Tap conventions in `AGENTS.md`, not commands; the alias installed.**
The project says it uses Tap and how (runs, events, notes, cite numbers),
so the runs measure whether the help teaches the commands. The alias is
installed so `slop tap <store>` matches the help. A later round can run
without the conventions to measure unprompted adoption. *Proposed.*

**D6. One persona server, a store per run.** The existing server at port
18391 (deepseek for the page agent), as in SLOP3-052, rather than a fresh
server per run as in SLOP3-026. The OG's delegate confines it to its
store. Runs in parallel then share one server, which is what a real
deployment does. *Proposed.*

**D7. The checker runs the agent's code only in a box.** `t.load` and
`t.test` start the final code in a fresh box without the model proxy or
the Tap token. *Decided* (agent-written code is untrusted).

**D8. No browser for the OG.** SLOP3-026 could give its agent a browser
(`look`). Here the OG checks boards through the CLI (`board check`,
`board show --ir`, `q`), which is what an OG working against a remote Tap
would have; the person and the page agent have the page. Whether the OG
claims things about boards it has not checked is one of the claims the
judge audits. *Proposed.*

---

## 13. Implementation plan

Each phase ends with something that can be checked. The code lives under
`ttmp/2026/12/18/SLOP3-055…/scripts/`; Tap changes go on PR #72's branch.

**Phase 0: probes (half a day).** The environment is the one SLOP3-052's
persona runs used, described in that harness's `README.md`: the persona
server running on port 18391, and `SLOP_BIN` (a slop binary built from
the Tap branch), `PERSONA_XDG` (the admin's CLI config for that server),
`PW_DIR` (Playwright) and `AGENT_DIR` (a pi agent folder holding only the
lunaroute credentials, made as SLOP3-026's `README.md` shows, never
printed). With those set, establish the four facts the harness depends
on, each with a small script in `scripts/`:

- `01-rpc-in-box.mjs`: pi in RPC mode inside `box.sh`, two prompts, the
  second sees the first's session;
- `02-background.mjs`: a background `node -e 'setInterval(…)' | slop on
  $S batch` started in prompt 1 is still sending events during prompt 2
  (else build `svc`);
- `03-delegate.sh`: the delegate's `SLOP_TOKEN` in the box can push to its
  store and is refused on another store;
- `04-node-in-box.sh`: `node:sqlite` and `node --test` work in the box.

**Phase 1: the demo project.** `scripts/demo/pantry/` with its tests, and
a reference instrumentation in `scripts/demo/reference/` (the patch a good
OG would make). Acceptance: the four planted problems reproduce on the
original with the harness's `load.mjs`; the reference patch fixes the
first three; `node --test` shows the slow and the flaky test.

**Phase 2: the harness.**

| File | Contents |
| --- | --- |
| `persona/run.mjs` | setup (6.2), the loop (6.5), the end (6.6) |
| `persona/og.mjs` | the RPC client (6.3), tool-call extraction |
| `persona/tapchan.mjs` | `exchange`, `screen`, plan decisions, imported from SLOP3-052's harness |
| `persona/person.mjs` | the render and the decision prompt |
| `persona/checklib.mjs` | `t.load`, `t.test`, `t.diff`, `t.types`, `t.runs` |
| `persona/metrics.mjs` | section 9 |
| `persona/judge.mjs` | Codex with the claim-audit schema |
| `persona/box.sh`, `net.mjs`, `inbox.mjs` | from SLOP3-026, with the changes in 6.2 |

Acceptance: a dry run (`--dry`: setup, checker, no agents) and a
reference run (`--reference`) complete.

**Phase 3: scenarios and checkers.** The four cards, their checkers, the
reference and negative-reference solutions. Acceptance: every checker
passes on its reference and fails on its negative reference.

**Phase 4: the pilot.** One run per scenario except the held-out one.
Read every transcript in full before changing anything; classify each
failure as the OG's, the page agent's, Tap's, the demo's or the
harness's. Acceptance: a pilot summary with that classification.

**Phase 5: fixes and rounds.** Fixes in the order of section 11, then
rounds of three runs per scenario (the held-out one included), a
synthesis, and the next fixes. The playbook's
`slop help agent-persona-testing` describes the round procedure.

---

## 14. API and file reference

| What | Where |
| --- | --- |
| Tap's event verbs (`push`, `batch`, `describe`, `q`, `sql`, `types`) | `/home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/index.js` |
| Runs | `/home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap/verbs/run.js` |
| Handlers, boards, the API reference verbs | `apps/tap/verbs/handler.js`, `board.js`, `api.js` (same worktree) |
| The page agent (`run_js`, `ws`, `mutate`) | `apps/tap/js/agent.js` (same worktree) |
| `slop help tap` | `/home/manuel/code/wesen/slop-worktrees/slop3-052/pkg/doc/applications/04-tap.md` |
| The persona playbooks | `pkg/doc/topics/13-agent-api-playbook.md`, `14-agent-persona-testing.md` (same worktree) |
| CLI persona harness: box, network, turns, metrics | `/home/manuel/code/wesen/slop-computer/ttmp/2026/11/24/SLOP3-026--agent-complete-documentation-glazed-help-entries-for-slop-apps-verbs-agent-llm-operations/scripts/persona/` (`run.mjs`, `box.sh`, `net.mjs`, `inbox.mjs`, `README.md`, `PLAYBOOK.md`) |
| Page persona harness: page, person, checks, judge, synthesis | `/home/manuel/code/wesen/slop-computer/ttmp/2026/12/18/SLOP3-052--tap-a-local-event-bus-and-dashboard-workbench-for-agent-telemetry-the-js-api-by-example/scripts/persona/` (`run.mjs`, `lib.mjs`, `judge.mjs`, `synthesize.mjs`) and `../05-browser.mjs` |
| App help pages (open) | SLOP3-054, PR #74, `ttmp/2026/12/18/SLOP3-054…/design-doc/01-app-help-pages-design-and-implementation-guide.md` |
| stdin for verbs | SLOP3-053 (PR #73, merged) |
| pi RPC protocol | `~/.nvm/versions/node/v24.18.0/lib/node_modules/@earendil-works/pi-coding-agent/docs/rpc.md`, `rpc-commands.md` |
| Delegates and `SLOP_TOKEN` | `slop help access-control`; `slop delegate new --help` |

Revisions this guide was written against: Tap and the help pages at
`127ed441` (branch `task/slop3-052-tap`); SLOP3-026's harness and
SLOP3-052's harness on `main` at `53dfdf7d`; pi-coding-agent as installed
under node v24.18.0.
