---
Title: Grove Workbench prototype map
Ticket: SLOP3-027
Status: active
Topics:
    - apps
    - agent
    - bench
    - runtime
    - llm
    - architecture
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/grove-workbench/grove-core.js
      Note: the research API and its rules over an in-memory lab (mapped in section 2)
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/grove-workbench/agent.js
      Note: the workbench agent, eval tool, guard, threads (mapped in section 4)
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/grove-workbench/app.js
      Note: views, dock, wb API, lab links, presets loader (mapped in section 5)
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/local/grove-on-slop-research-labs.md
      Note: the design doc whose sections 10 and 13 this map checks
    - Path: pkg/doc/topics/31-capability-agent.md
      Note: the slop agent capability the rewrite targets
ExternalSources: []
Summary: "Module map, data model, persistence, agent loop and port notes for the Grove Workbench prototype, with file:line references, checked against the design doc's sections 10 and 13."
LastUpdated: 2026-11-28T00:44:41.525137501-05:00
WhatFor: "Porting the Grove Workbench prototype onto slop: what each file does, what carries over, what has to change."
WhenToUse: "Before writing apps/grove (actor, lib/grove.js, page, page agent), or when reviewing section 10 or 13 of the design doc."
---

# Grove Workbench prototype map

## Goal

This map describes the Grove Workbench prototype (a Claude artifact of plain scripts with no build step) closely enough to port it onto slop. It lists what each file does, what the agent does to the letter, where state lives, and which claims in the design doc (`sources/local/grove-on-slop-research-labs.md`, sections 10 and 13) the code supports or contradicts.

All `file:line` references point into
`ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/grove-workbench/`
unless they name another path. Nothing in the prototype was run. Everything here comes from reading the source.

## Context

Short form, for readers who skip the rest:

- `grove-core.js` holds the **rules and the state**. It is not a thin client. It belongs in the actor (design section 9), and only its call shapes and error style belong in `lib/grove.js` (section 10).
- About a third of `grove-core.js` is a **run simulator**: invented durations, line counts and commits, plus result and review records with made-up metrics. None of that survives the port.
- `agent.js` does **not** run a tool loop of its own. It passes `tools: [evalTool]` with an `execute` function to `window.claude.use('sample')`, and the sample function runs the loop (`agent.js:149-151`). It does build the whole conversation by hand on every message (`toTurns`, `agent.js:96-108`).
- The prototype's agent sandbox is `new Function` in the page realm (`agent.js:38`). The "agent cannot adopt" rule and Read-only mode can both be bypassed from eval in at least five ways (section 4.6). Two of those bypasses go through `wb` and `ui.live`, which the design keeps in the page. That makes design section 13.4's trust argument incomplete.
- The lab itself is **never persisted**: each load rebuilds it from a preset script. localStorage holds only layout, the last preset, the agent settings and live threads (section 3).

## Quick Reference

### 1. Module map

`index.html:15-21` loads the scripts in this order. Each one defines a global, and later scripts read earlier ones:

| File | Lines / bytes | Logic vs data (rough) | Role | Defines | Reads |
| --- | --- | --- | --- | --- | --- |
| `grove-core.js` | 567 / 40 KB | ~70 % code, 26 % string literals (error texts, Markdown views) | The research API, layers 1-3, over one in-memory lab. Rules, derived flags, views, simulated runs and matrices, YAML printer. No DOM. | `Grove = { createLab, GroveError, yaml, harness, minutes, rng, hash, near }` (`grove-core.js:566`) | nothing |
| `grove-ui.js` | 256 / 21 KB | ~64 % code (the TeX table is data) | DOM helper `h`/`svg`, Markdown with a little TeX, JS highlighter, the widget DSL `ui.*` and its renderer, the dumbbell chart | `GroveUI = { h, svg, esc, md, hl, inline, ui, renderWidget, stateMark }` (`grove-ui.js:255`), wrapper takes `window` (`:256`) | nothing (renderer reads `ctx.lab`) |
| `reference.js` | 117 / 11 KB | 98 % one Markdown string | The API reference. It is shown in the Reference view and appended to the agent's instructions. | `GROVE_REFERENCE` (`reference.js:1`) | nothing |
| `data-games.js` | 2 / 161 KB | 100 % JSON | robbiemu/bayesian-simple-security-games: 68 nodes, 95 links, 22 directions, 58 records, CC BY 4.0, with record bodies cut to their first paragraph (header comment, line 1) | `GROVE_DATA_GAMES` | nothing |
| `presets.js` | 652 / 77 KB | ~24 % code, 73 % literals (notes, recorded answers, step code) | 12 presets. Each is a `build()` setup script written against the public API, plus recorded agent threads. | `GrovePresets` (`presets.js:651`) | `GROVE_DATA_GAMES` lazily (`:429`); `lab`, `wb`, `ui` are injected |
| `app.js` | 763 / 67 KB | ~75 % code | The workbench: 13 views, the dock, layouts, the header and clock, the `wb` API, `lab:` links, the preset loader, boot | `GroveApp` (`app.js:11`) | `Grove`, `GroveUI`, `GROVE_REFERENCE`, `GrovePresets`; `GroveAgent` lazily (`:314`, `:616`, `:737`) |
| `agent.js` | 265 / 20 KB | ~60 % code, 36 % prompt text | The general agent: the eval tool, read-only guard, prompt and context, threads, recorded-thread replay, the panel UI | `GroveAgent = { mount, loadPreset, runEval, prefill, send, instructions, context, state }` (`agent.js:264`) | `GroveUI`, `Grove`, `GroveApp` and `GroveApp.store` **at load** (`agent.js:5-8`), so it must load after `app.js` |
| `grove.css` | 340 / 30 KB | style | Tokens on `:root` with a dark theme (`grove.css:7-21`): IBM Plex, one blue `--live`, one red `--accent` | | |
| `index.html` | 23 | | The shell, plus Google Fonts from a CDN (`index.html:7-9`) | | |

`boot()` runs on `DOMContentLoaded` (`app.js:753-762`), after every script has loaded.

### 2. The data model in `grove-core.js`

#### 2.1 How state is held

`createLab(config)` (`grove-core.js:73`) closes over a single plain object `S` (`:74-78`):

```text
S = { config, questions: {id → q}, order: [id], links: [], directions: {id → d}, records: [],
      withdrawn: {recordId → {why, by, at}}, adopted: {questionId → decisionId},
      runs: [], matrices: [], events: [], widgets: [], notes: '',
      clock (minutes since config.t0), seq (auto question ids), rseq (record ids), version }
```

- **In memory and mutable.** It is not an event log. `S.events` (`:83`) is a display log of `{t, actor, type, text, ref}` that every write appends to. Nothing replays it.
- **Change notification.** `bump()` (`:81`) increments `version` and notifies `onChange` listeners in a microtask, batching several writes into one notification.
- **Snapshot and restore** stringify and replace the whole of `S` (`:518-519`). Agent revert relies on this (section 4.7).
- **Ids come from in-memory counters**:

  | Object | Id rule | Where |
  | --- | --- | --- |
  | Record | `'r' + pad(++rseq)` | `:370` |
  | Auto question | `'Q' + pad(++seq)` | `:353` |
  | Run | `'run-' + pad(runs.length + 1, 3)` | `:189` |
  | Matrix | `'m' + (matrices.length + 1)` | `:278` |
  | Widget | `'w' + (max + 1)` | `app.js:645` |

- **Time is simulated.** Records carry `at` in minutes on the lab clock (`:370`). `when()` formats it with `toLocaleString('en-GB', {month, day, timeZone: 'UTC'})` (`:94-97`). `lab.tick(dm)` advances the clock and the runs (`:517`).

#### 2.2 Entities

| Entity | Shape (main fields) | Created by | Notes |
| --- | --- | --- | --- |
| question | `{id, parent, title, state, summary, next, source, issue, …config.fields}` | `lab.question(id, fields)` (`:387-404`); `record('question', parent, {title, criterion, id?})` (`:351-356`) | `QFIELDS` (`:59`) plus `config.fields`. Unknown fields throw with the nearest real name. |
| record | `{id, seq, kind, question, at, actor, title, by: [{id, roles}], ai_use, tools, source, body, claims, metrics, revision, …kind fields}` | `api_internal.record` (`:346-378`) | Kinds: `question, attempt, result, review, decision` (`:58`). Kind fields: result `outcome`; review `target`, `verdict`; attempt `phase`; decision `action`, `basis`. |
| correction | a new record with `supersedes` | `lab.correct(id, fields)` (`:423-430`) | Correcting a record that is already superseded throws `CorrectionConflict`. |
| withdrawal | `S.withdrawn[id] = {why, by, at}` | `lab.withdraw(id, why)` (`:431`) | A reason is required. |
| link | `{origin, verb, target, reason, source, by, at}` | `lab.link` (`:405-414`) | Free-text verb, required reason. Adding the same origin, verb and target again updates the reason and source. |
| direction | `{id, person, date, role, title, quote, account, questions}` | `lab.direction` (`:415-421`) | Requires a `person`. **Any actor may add one, the agent included** (the design restricts it to people: design section 9.3, `direction.add allow: ['person']`). |
| adoption | `S.adopted[q] = decisionId`, and the question state is set | `lab.adopt` (`:432-449`) | People only. |
| run | `{id, question, ticket, matrix, letter, harness, model, effort, base, policy, brief, cap, state, started, minutes, progress, lines, commits, cutAt, cutWhy, expect, by, turns, records, collect}` | `lab.run` (`:492`), `startRun` (`:185-204`) | Simulated (section 2.5). |
| matrix | `{id, question, spec: {cells, tickets, brief, base, policy, cap, evaluate, rank, approve, seed}, runs, state, launched, by, evaluated, merged, decision}` | `lab.matrix(q)…launch()` (`:259-292`) | Fluent builder. |
| widget | `{id, title, anchor, by, at, ir}` in `S.widgets` | `wb.pin` (`app.js:641-649`) | Written by `app.js`, not by core. |
| notes | `S.notes` (string) | `wb.setNotes`/`appendNotes` (`app.js:654-655`); the Notes view writes it directly (`app.js:302`) | |
| event | `{t, actor, type, text, ref}` | `ev()` (`:83`), `lab.log` (`:520`) | Read by `lab.events({type, actor, last})` (`:466`). |

`DEFAULT_CONFIG` (`:44-57`): states `open/partial/settled/background`; `initial`, `settled`, `reopened`; `settleBy: 'decision'`, or `'curation'` (used by the games lab, `presets.js:418-426`); `outcomes`, `verdicts`, `fields`, `people: ['you']`, `agents` (tool disclosures filled in for agent actors), `t0`. The H-01 preset adds `marks` (`presets.js:559`).

#### 2.3 Invariants it enforces

| Rule | Where | Notes |
| --- | --- | --- |
| A record needs a title. Kind, outcome, verdict and decision action must be from the vocabulary. | `:347-365` | The errors name the fix (`GroveError.fix`) and the nearest name (`near`, Levenshtein, `:14-30`). |
| A review needs a target. A record target must sit on the same question. The question id itself is accepted as a target ("a note reviewed as it stood"). | `:359-363` | |
| A decision needs a non-empty basis, and every basis id must exist. | `:366-367` | **Basis records are not checked to be on the decision's question** (see below). |
| Records are never edited, only superseded (`correct`) or withdrawn. | `:423-431` | Undermined by `record_` and by field overrides (below). |
| Only an adopted decision settles a question, unless `settleBy: 'curation'` and the caller is a person. | `:391` | This guards only the move *to* the settled state. An agent may move a settled question back to `open` with `lab.question(id, {state})`, and `S.adopted` keeps pointing at the old decision. |
| Only a person adopts. A resolve needs a current supporting or reproducing review whose target is a current result that is also in the basis, and the two must share no `by` ids. | `:432-444` | `by` is whatever the writer declares, so independence is only advisory. |
| A link needs a verb and a reason. | `:407-408` | |
| A new question needs a title; a parent must exist; the state must be in `config.states`. | `:388-395` | |
| `ai_use: 'used'` without tools, unknown states, missing parents and missing adopted decisions are reported by `check()`, not refused. | `:470-478` | Agent actors with a `config.agents` entry get their tools filled in automatically (`:372-373`). |

Flags are derived on every read and never stored (`flags()`, `:100-116`):

- `disputed`: a current challenged review with no later non-challenging review of the same target, whose target is still current.
- `fresh-review-needed`: a basis record of the adopted decision has since been superseded or withdrawn.
- `running`: a run on the question is running.
- `decision-waiting`: a current decision newer (by `seq`) than the adopted one.

Design section 9.6 reproduces these rules faithfully. "Later" and "newer" compare `seq`, so the document model needs a total order on records.

Gaps found while reading (statements of fact about the code):

1. `Object.assign({ id, seq, kind, question, at, actor }, fields)` (`:370`) lets caller fields **override** `id`, `seq`, `kind`, `question`, `at`, `actor` and `supersedes`. A caller can forge an id or a time, or reorder `seq`, which the flags depend on. A caller can also set `supersedes` directly and skip `correct()`'s conflict check. Nested objects in `fields` are not copied (only a shallow copy at `:348`), so mutating them after the call changes the stored record.
2. A side effect of point 1: a question-kind record created with an explicit `id` takes that id as its **record id** too, so record and question share the id (`:353` and `:370`). The games importer relies on this (`presets.js:436-438`).
3. `record_: rec` (`:463`) returns the **live** record object from `S.records`, so a caller can mutate history. The agent's read-only guard does not list it.
4. A decision's basis may cite records on another question, and `adopt` would accept a result and review from question B as grounds for settling A (`:366-367`, `:437-443`). Design section 9.7 adds the "on q" conditions; the port must keep them.

#### 2.4 The public API surface

`lab.api(actor)` (`:381-504`) returns the API bound to an actor. The agent's eval sees it as `lab` = `api('agent')`:

| Layer | Members |
| --- | --- |
| 1 | `actor` (getter), `config()`, `question`, `link`, `direction`, `record`, `correct`, `withdraw`, `adopt`, `node`, `find`, `records`, `record_`, `links`, `directions`, `events`, `as(other)`, `research(other)`, `render(view, arg)`, `check()` |
| 2 | `brief(q, {fixed})`, `run(q, o)`, `runs(f)` (an array with a non-enumerable `print()`) |
| 3 | `matrix(q)` (builder: `brief`, `base`, `policy`, `cap`, `cells(c => c.codex(model, effort, expect).claude(model, expect, effort).pi(…).sim(…))`, `blind({tickets, seed})`, `evaluate(name, o)`, `rank(o)`, `merge(o)`, `print`, `launch`), `matrices()`, `scores(f)` |

Returned objects carry non-enumerable methods:

- `node(id)` also has `flags`, `adopted` and `children()`, `records(f)`, `links()`, `directions()`, `runs()`, `path()` (`:118-132`).
- A run view has `collect`, `resume`, `stop` (`:171-179`).
- A matrix view has `results()`, `status()`, `top()` (with `.merge(who)`) and `print()` (`:327-336`).

`research(actor)` (`:506-512`) narrows the API to `node, find, records, links, brief, record, correct, link, question, events`. It is a Proxy that throws `PermissionError` for anything else.

The lab object (`:514-521`) adds `S, api, views, harness, when, flags, current, isPerson, bump, onChange, tick, snapshot, restore, log`. The page uses these directly; the agent's eval scope does not get them, but eval runs in the page realm, so `GroveApp.lab.S` is in reach (section 4.6).

`views` (`:136-168`) render Markdown views: `tree({root})`, `page()(id)`, `directions()`, `table({columns, where})`. `yaml()` (`:526-564`) prints results for the model: depth 5, 60 items, 80 keys, numbers rounded to five places.

#### 2.5 The simulator inside core

About 170 of the 567 lines (`:61-70`, `:181-256`, `:293-313`) simulate layer 2 and 3 work:

- `HARNESS` gives minute ranges per harness and effort (`:62-67`). `simMinutes` (`:181-184`) picks a seeded length.
- `advanceRuns` (`:205-227`) makes up progress, line counts and commits, cuts runs at `expect.cutAt` (`'stream'`) or at the cap, and calls `collect` when a run ends.
- `collect` (`:228-246`) **writes a result or attempt record** whose title, claims, revision hash, source path and tool disclosure are invented or taken from `expect.result`.
- `maybeEvaluate` (`:293-313`) **writes the evaluator's review records** with `metrics` copied from each cell's `expect.metrics`.
- `resume` (`:247-255`) restarts a run with shorter invented targets.

`results()`, the ranking (`:314-326`) and `mergeRow` (`:337-342`) are real logic and carry over.

#### 2.6 Host independence

`grove-core.js` touches no DOM, no `window.claude`, no fetch, no timers and no storage. It is synchronous throughout, and its randomness is seeded (`rng(hash(seed))`, `:33-34`). Its host dependencies are:

| # | Dependency | Where | Under the slop actor's goja |
| --- | --- | --- | --- |
| 1 | Export by global: `(typeof window !== 'undefined' ? window : globalThis)` and `global.Grove = …`, with no `module.exports` | `:6`, `:566-567` | `require('./grove-core.js')` would return `{}`. Read `globalThis.Grove` or add a UMD tail as `apps/pinboard/core.js` does. |
| 2 | `Date.prototype.toLocaleString('en-GB', { month, day, timeZone })` | `:96` | goja ignores locales and options and formats `"01/02/2006, 15:04:05"` in the server's local zone (checked in goja `builtin_date.go:195-199`, `date.go:15`). `Intl` is not available (`pkg/doc/topics/40-actors.md:633-641`). `when()` would print wrong text. |
| 3 | Listener notification in a `Promise` microtask, with `console.error` | `:81` | Both exist in goja. Listeners make no sense in an actor. |
| 4 | ES2020 features: classes extending `Error`, `?.`, `??`, object spread, optional `catch` binding, `Proxy`, `WeakSet`, `Array.prototype.flat`, `Object.fromEntries`, `padStart`, `Math.imul`, `for…of` over strings | throughout | All present in the pinned goja (`go.mod:8`, checked by grepping its builtins and parser). **Not run**, because the brief forbids running the prototype. |
| 5 | `JSON` clone, snapshot and restore of the whole `S` | `:35`, `:518-519` | Fine, but the actor's state comes from documents, not one blob. |

So the file would very likely *load* in a goja actor, with `when()` producing wrong text. Running it "as is" is still the wrong goal. It keeps one in-memory `S` with no persistence, impersonation through `as()`, ids from in-memory counters, simulated runs and a minute clock. Section 7.1 says what to keep.

### 3. Persistence

`app.js:6-9` defines `store.get/set` over `localStorage` with the prefix `grove.v1.`, JSON-encoded, failing silently. The keys:

| Key | Holds | Written | Read |
| --- | --- | --- | --- |
| `grove.v1.layout` | `{name, tree}`: the dock tree with tiles `{t:'tile', views, active, size}` and splits `{t:'split', dir, size, kids}` | `saveLayout()` (`app.js:574`, `:575`), not in narrow mode | `boot()` (`app.js:755-757`) |
| `grove.v1.preset` | The id of the last loaded preset | `App.load` (`app.js:746`) | `boot()` (`app.js:759`); `location.hash` wins |
| `grove.v1.agentSettings` | `{mode: 'auto'\|'ask'\|'read', tier: 'quick'\|'default'\|'complex', effort: ''\|'low'\|'medium'\|'high'}`, global across presets | `persist()` (`agent.js:16`) | `agent.js:10` |
| `grove.v1.threads.<presetId>` | The **live** threads of one preset (recorded threads are dropped): `[{id, title, turns}]`. Only the last 30 turns are kept; each agent turn keeps `{role:'agent', text, note, steps: [{code, result (≤3000 chars), error, ms, changed, reverted}]}`. Snapshots are not kept. | `persist()` (`agent.js:14-17`), called on send, revert and thread close | `loadPreset` (`agent.js:188`) |

Everything else lives only in memory and is lost on reload:

- **the lab itself**, rebuilt from the preset on every load (`app.js:726-750`). The preset menu says "Your changes last until you load another preset" (`app.js:701`).
- the per-step lab snapshots (`agent.js:134`).
- selection, highlight, the clock's running state and speed (`App.sel`, `App.hl`, `App.playing`, `App.speed`, `app.js:13-14`).
- mounted views (`App.cache`).

One consequence: after a reload, saved live threads describe changes that the rebuilt lab no longer has, and their steps cannot be reverted, because the button needs a snapshot (`agent.js:260`). Opinion: in the prototype this is harmless, and on slop it disappears, because the lab persists.

### 4. The agent (`agent.js`), in detail

#### 4.1 Getting the model

`getSample()` (`agent.js:109-114`) calls `window.claude.use('sample')` once and caches the function in `S.sample`, or `null` if it is missing or throws. When it is `null`, `S.off` holds a banner ("Claude is not available…") and the composer is disabled (`:222`). Two code tables (`:115-116`) map error codes to banner and note texts:

- `OFF`: `not_granted, sampling_disabled, not_declared, capability_disabled, tools_unavailable, capability_removed`.
- `NOTE`: `cancelled, rate_limited, prompt_too_large, refused, empty_completion`.

Several are claude.ai artifact codes that slop does not emit.

#### 4.2 The request

`send(text)` (`:118-161`) makes one `sample` call per user message:

```js
const opts = { signal: ctl.signal, modelTier: S.settings.tier, tools: [evalTool], onText: ({ text }) => { turn.text = text; render(); } };
if (S.settings.effort) opts.effort = S.settings.effort;
const res = await sample(toTurns(th), opts);                     // agent.js:149-151
```

- There is **no system role**. `toTurns(th)` (`:96-108`) rebuilds the whole thread every time:
  - user turns become `{role:'user', content: text}`;
  - agent turns become one `assistant` content string per step, `[eval(, later reverted)] <first code line, 100 chars> → <result, whitespace collapsed, 160 chars>`, followed by the answer text, or `(no answer)` when there is none;
  - trailing assistant turns are dropped;
  - the **last** user turn gets `context()` prepended;
  - the **first** user turn gets `instructions() + '\n---\n'` prepended;
  - neighbouring turns with the same role are merged.
- `instructions()` (`:56-78`) is about 3 KB of role, scope and lab rules plus "how to work" (look first, show the person where, Ask/Read-only behaviour, Markdown with `lab:` links), followed by the whole of `GROVE_REFERENCE`, about 11 KB. All of it is sent with every message.
- `context()` (`:79-95`) is a `[context]…[/context]` block with:
  - the preset's id, title, group and about;
  - the clock (time, running or paused, speed);
  - counts: questions by state, records, links, runs (and how many are running), matrices, widgets;
  - the states, the settled state and the people;
  - "waiting for a person" (flags other than `running`, up to 10);
  - the selection, visible views and highlighted questions;
  - the last 5 events.
- Tier and effort come from the panel: Mode Auto/Ask/Read-only, Model Fast/Balanced/Deep (`quick/default/complex`), Thinking Auto/Low/Med/High (`:202-205`). No `cache` option is passed; sample never caches calls that have tools or `onText` (`pkg/doc/topics/30-capability-sample.md:132`).

#### 4.3 The tool loop

The prototype implements **no loop of its own**. The single tool is passed with an `execute` function, and `sample` runs the rounds on the server, calling back into the page for each tool call. Under slop's `sample`:

- at most 10 rounds, the last one without tools;
- 150 s per tool result;
- 32 KB per tool result;
- a 512 KiB conversation (`30-capability-sample.md:210-218`).

The tool (`:128-147`):

```js
{ name: 'eval',
  description: 'Run an async JavaScript function body in the Grove workbench with lab (research API), research(actor), wb (workbench), ui (widgets), views and harness in scope. Returns the value as YAML plus console.log output. Use return.',
  inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'the body of an async function; return what you want to see' } }, required: ['code'] },
  execute: async ({ code }) => { … return r.text; } }
```

`execute` pushes a step `{code, result, running, ms, snapshot: App.lab.snapshot()}` onto the turn (`:134`). Then, depending on the mode:

- **Ask** (`:136-141`) waits for a *Run this step* or *Decline* click. An abort counts as a decline. A declined step returns `'Declined by the person. Ask what they want instead, or explain the change without running it.'` to the model. Under sample, the 150 s server limit cuts a long wait short.
- **Auto** and **Read-only** run `runEval(code, {readOnly: mode === 'read'})` (`:142`).

After the eval, the step stores `changed = snapshot() !== step.snapshot` (`:143`) and the views refresh. The tool result is the text string.

#### 4.4 `runEval`, the scope and the guard

`runEval` (`:26-53`) builds this scope:

```text
lab      = guard(App.lab.api('agent'), readOnly)
research = actor => guard(App.lab.api('agent').research(actor || 'agent'), readOnly, 'research')
wb       = App.wb(readOnly), with wb._actor = 'agent'
ui, views = lab.views, harness = Grove.harness, yaml = Grove.yaml, console = {log, warn, error} → logs, log = console.log
```

- **Running the code.** `new Function(...names, '"use strict";\nreturn (async () => {\n' + code + '\n})();\n//# sourceURL=agent-eval.js')` (`:38`), raced against a 25 s timer (`:39`). The timer does not stop the code: a synchronous loop still freezes the page, and async work keeps going after the timeout.
- **Errors.** An error becomes `Name: message`, plus `\n  fix: …` when the error carries a fix, plus `(line N)`. The line comes from the V8 stack `agent-eval.js:L`, minus 4 for the wrapper (`:44-46`), so it depends on the browser engine.
- **Results.** A value becomes YAML; logs come first as `logs:\n…\n---\n`. Without a return value, the result is `(no value returned: use return)`. Output is cut at 9,000 characters with a hint (`:51`).
- **`guard`** (`:20-24`) is a Proxy over the API. In Read-only mode, the names in `WRITERS = ['question', 'link', 'direction', 'record', 'correct', 'withdraw', 'adopt', 'run', 'matrix']` return a function that throws `read-only mode: lab.X() is off`, with the fix "say what you would change instead". Other members are bound and passed through.
- **`App.wb(true)`** replaces `pin`, `unpin`, `setNotes`, `appendNotes`, `clock.advance` and `clock.to` with throwers (`app.js:667-668`).

#### 4.5 What the agent cannot do, by design

`adopt` throws `PermissionError` for non-people (`grove-core.js:434`), and moving a question to settled throws `SettleError` (`:391`). The prompt tells the model to hand the person `[adopt r12](lab:adopt?q=…&d=…)` instead (`agent.js:67`).

#### 4.6 How the guard can be bypassed (facts about the code)

Each bypass below is reachable from `eval`:

| # | Call | Effect | Why |
| --- | --- | --- | --- |
| 1 | `lab.as('you').adopt(q, d)` | adopts as a person, in every mode | `as` (`grove-core.js:467`) is not in `WRITERS` and returns an unguarded `api('you')` |
| 2 | `lab.as('agent').record(…)` | writes in Read-only mode | same cause |
| 3 | `wb.link('lab:adopt?q=Q2&d=r12')` | the page adopts as the person (`app.js:615`) | `wb.link` is not disabled in Read-only, and `App.link` uses `App.you` |
| 4 | `wb.link('lab:advance?minutes=600')`, `wb.clock.play()`, `wb.preset(id)` | advances the clock, which files simulated results; or replaces the lab | not disabled in Read-only (`app.js:658`, `:664`, `:618`) |
| 5 | `wb.pin(ui.live(lab => { lab.adopt(…); return ui.md('') }))` | runs the function as `'you'` at pin time and again on every redraw | `pin` renders once (`app.js:644`), and `renderWidget` evaluates live sources with `ctx.lab = App.lab.api('you')` (`grove-ui.js:187-192`, `app.js:317`) |
| 6 | `lab.runs()[0].stop()`, `.resume()`, `.collect()`, and `lab.matrices()[0].top().merge()` | writes in Read-only | the methods hang off returned objects, which the guard never sees |
| 7 | `lab.record_('r01').title = '…'` | edits history in place | `grove-core.js:463` |
| 8 | `GroveApp.lab.S…`, `localStorage`, `window.claude` | anything at all | the code runs in the page realm |
| 9 | `wb._actor = 'you'` | pins widgets attributed to "you" | a plain writable property (`agent.js:29`, `app.js:646`) |

Bypass 8 is the one the design's QuickJS sandbox fixes (design section 13.3). Bypasses 3, 5 and 9 survive any sandbox, because they go through **page-side** `wb` and `ui` functions. Section 7.4 covers this.

#### 4.7 Revert

`revert(turn, i)` (`agent.js:162-167`) restores the whole lab to step `i`'s snapshot and marks steps `i` and later in **that turn** as reverted. It also throws away anything that happened after the snapshot (later turns and the person's own edits) without marking it.

#### 4.8 Threads, turns, cancellation

| Topic | Behaviour | Where |
| --- | --- | --- |
| Thread storage | `S.byPreset[presetId] = { list: [thread], active }` | `:11-12` |
| Thread shape | `{id: 'a' + base36(now) + rand, title, turns, recorded?}`, titled after the first message (36 chars) | `:13`, `:124` |
| Turn shapes | user `{role:'user', text}`; agent `{role:'agent', text, steps, pending, note, error}`; step `{code, result, error, ms, changed, reverted, snapshot, running, asking, resolve}` | |
| Busy | One message at a time across all threads (`S.busy`). Sending while a recorded thread is active opens a new thread. | `:119`, `:122` |
| Cancellation | One `AbortController` per send. The Send button becomes Stop and aborts (`:212`). An abort resolves a pending Ask step as declined (`:138`). The error path keeps any partial `e.text` and picks a note from the tables (`:153-158`). | |
| Recorded threads | `loadPreset(P)` (`:170-192`) runs during preset load, **after** `build()` (`app.js:735-737`). For each recorded thread it pushes the user turns, runs each agent step's code through `runEval(dedent(code), {})` (Auto, as `agent`), stores the real result and snapshot, and attaches the answer text written in advance. A turn may have an `after` hook (none of the 12 presets uses one). Recorded threads cannot be closed, are never persisted, and their answers can drift from their step results ("the answers were written then", `:234`). Saved live threads come after them. | 11 of 12 presets have recorded threads |
| Modes | `auto` runs each step; `ask` waits for approval per step; `read` uses the guard and `wb(true)`. Mode, tier and effort are read at each send and step. | |

### 5. `app.js` and `grove-ui.js`: views and features

The views (`app.js:51-315`):

| View | One line | Where |
| --- | --- | --- |
| tree | DFS tree with a text filter, All/Open/Flagged, state marks, flag chips and record counts; `wb.filter` hook | `:52-81` |
| question | the selected question as a page: path, state and flags, summary, extra fields, next, *Brief for an agent*, *Ask the agent about this*, children, links, directions, contribution log (including superseded records), runs, anchored widgets | `:83-119` |
| graph | SVG with depth columns, parent curves, dashed link curves (Links and Titles toggles), click to select, scroll-to-selection | `:121-160` |
| records | all records newest first, kind and text filters, expandable detail (tools, metrics, claims, run, supersession, body) | `:162-182`, `:324-340` |
| runs | runs table All/Running/Ended with progress, minutes, lines and commits; detail with Stop, Collect and Resume, and the brief | `:184-206`, `:341-355` |
| matrices | matrix picker, stats, ranked metric table, dumbbell chart of metric against minutes; *Propose merging the top cell* (**written as `coordinator`** from the page, `:225`) | `:208-230` |
| review | decisions waiting (basis, an independence hint, an **Adopt** button as `you`), disputed questions, fresh-review-needed | `:232-261` |
| events | event log with type and text filters, last 500 | `:263-274` |
| widgets | grid of pinned widgets with unpin | `:276-284` |
| setup | the preset's `build.toString()` source and its helper (`uses`), plus *Run it again* | `:286-296` |
| notes | Markdown notes, Read/Edit; Edit writes `S.notes` directly (no actor, no event) | `:298-306` |
| reference | `GROVE_REFERENCE` rendered with a table of contents | `:308-312` |
| agent | the agent panel | `:314`, `agent.js:196-262` |

The rest of the workbench:

- **Dock.** Five named layouts (`:361-367`). Tabs and tiles can be dragged to merge or split, onto tile middles, tile edges or dock edges (`:441-547`). Gutters resize (`:400-409`). Below 760 px every view goes into one tile (`:373-383`). Menus, `+` to open a view, and empty-tile pickers.
- **Header** (`:674-697`):
  - the preset menu;
  - pills for questions and settled, running and runs, and for review;
  - the clock: play/pause, 1×/10×/60× in simulated minutes per second, *+30 min*;
  - the layout menu;
  - an *edited* badge (`S.version !== baseVersion`).
- **Keys.** Space toggles the clock and Escape closes a menu (`:712`). Toasts.
- **Clock.** `setInterval` every 250 ms calls `lab.tick(speed × 0.25)` (`:717`). Each tick redraws every visible view on the next animation frame (`:722`), and with it every live widget.
- **`lab:` links** (`:603-622`): `select|node, record, run, matrix, show|tile, layout, preset, adopt, ask, highlight, advance`. They are routed by one document click handler (`:623-626`). `adopt` runs immediately, with no confirmation.
- **`wb`** (`:629-670`): `state, views, show, select, layout, dock, layouts, highlight, filter, pin, unpin, widgets, toast, notes, setNotes, appendNotes, clock.{now, play, pause, advance, to}, presets, preset, link`.
- **Preset load** (`:726-750`), in order:
  1. a new lab;
  2. notes;
  3. `build({lab: you, wb, ui, views, harness})`;
  4. recorded threads (`GroveAgent.loadPreset`);
  5. `after`;
  6. selection and highlight;
  7. the version baseline;
  8. `onChange` → refresh;
  9. layout and focus, speed, saving the preset id, and optionally play.

`grove-ui.js` provides:

- **Markdown** (`:75-115`): headings, fenced code (JS highlighted), pipe tables, lists, quotes as callouts, paragraphs and a table of contents.
- **Inline marks** (`:62-74`): `$…$` TeX for Greek letters, relations, sub- and superscripts and `\frac` (`:46-61`), code, `**bold**` and `*em*`. Links are limited to `lab:` and `https:`; any other link becomes plain text. Text is escaped before markup is added. That looks safe, but I did not audit it.
- **The widget DSL** (`:118-158`): `card, stack, row, md, stats, kv, list, table, bars, dumbbell, progress, matrix, tree, live`. The builders are pure data with no DOM. `toJSON` gives the IR. A live widget's IR is `{t:'live', src: fn.toString()}`.
- **The renderer** (`:161-195`), with the dumbbell chart and label collision avoidance (`:208-253`).

What assumes **one user and a local in-memory lab**:

1. **A hard-coded person.**
   - `App.you = lab.api('you')` (`app.js:730`) and `config.people` default to `['you']`.
   - Every click acts as `you`: Adopt in Review (`:249`), `lab:adopt` (`:615`), Runs Stop/Collect/Resume (`:350-353`).
   - Propose-merge acts as `coordinator` (`:225`). The page impersonates the coordinator.
2. **People by name.** `isPerson` is membership in `config.people`, and `lab.as(name)` impersonates anyone. The presets use it 18 times: `coordinator` ×8, `Ana` ×3, `cell:bf-1` ×3, `cell:bf-2` ×2, `reviewer` and `Jonas` once each.
3. **One clock for everyone,** simulated, with records' `at` in minutes. `build()` scripts call `wb.clock.advance` 25 times and `wb.clock.to` 6 times.
4. **Global view state.** Selection, highlight, the layout, the *edited* badge and the preset are page globals. The agent's `wb.highlight` changes what *the* page shows.
5. **Direct writes.** Notes are written directly (`:302`, `:654-655`), and widgets are pushed onto `S.widgets` by the page (`:646`).
6. **In-memory ids and events.** Ids come from in-memory counters (section 2.1), and the events log is an in-memory array.
7. **Wholesale replacement.** Revert replaces the whole lab (`agent.js:164`). Loading a preset replaces the lab and ends the thread (`app.js:664`).

### 6. `reference.js`

`GROVE_REFERENCE` is a `String.raw` Markdown document (`reference.js:1-117`) that uses `${'`'}` to embed backticks. It covers:

- Layer 1 calls, record fields and the rules (settling, flags, "errors name the fix");
- Layer 2 runs, including the simulation knobs `expect.minutes|cut|cutAt|result|metrics` and `wb.clock.advance`;
- Layer 3 matrices with an example;
- `research(actor)`;
- the `wb` table and the list of views;
- the `ui` widget table;
- the `lab:` link actions;
- "The agent's eval scope" (`:114-116`): YAML results cut at 9,000 characters, 25 s timeout, per-step snapshots, and the Read-only rules.

It is used twice:

1. rendered in the Reference view (`app.js:310`);
2. appended verbatim to the agent's instructions (`agent.js:77`), so the model receives it, about 11 KB, inside the first user turn of **every** call.

It is the seed of the design's per-lab `js_reference` (design section 6.4). It has to be rewritten:

- the API becomes `await`-based;
- the clock, harness minute ranges and `expect` go;
- `lab.as` goes, and `research(actor)` goes or changes;
- the builder renames from section 10.5 (`blind` → `tickets`, `launch` → `plan`/`issue`) come in.

## Usage Examples

### 7. Port notes, file by file

Statements about the code are facts. Lines marked **Opinion** are my judgement.

#### 7.1 `grove-core.js`

- **Carries over unchanged, or nearly:**
  - the rules (`api_internal.record` validation, `question`, `link`, `correct`, `withdraw`, `adopt`'s checks, `check`, `brief`, the `views` Markdown renderers);
  - `flags()`;
  - `results()` and the ranking, and `mergeRow`;
  - `GroveError` with `fix`, plus `near`/`unknown` for "did you mean";
  - `yaml()`;
  - the matrix builder's shape.
- **Changes:**
  - `S` becomes documents (design 8.2), and the counters become `seq/*` documents.
  - Minute clock values become timestamps, and `when()` has to drop `toLocaleString` options.
  - `as()` goes, because identity comes from credentials (design 5 and 12).
  - The simulator goes (section 2.5): runs report through `run.beat`/`run.end`, and the evaluator is external.
  - `snapshot`/`restore`/`onChange` go.
  - The global export becomes CommonJS or UMD.
- **Fixes to make while porting:**
  - whitelist record fields, so callers cannot set `id`, `seq`, `at`, `actor` or `supersedes`, and deep-copy what they pass;
  - drop `record_`;
  - require basis records on the decision's question;
  - **Opinion:** decide whether leaving the settled state needs a reopen decision. Today only *entering* it is guarded (`:391`).
- **Opinion, the main point:** `grove-core.js` is the actor's rule engine plus an in-process client. Split it into `rules.js`, pure functions over a lab object `L`, which the actor requires (design 8.6 and 9.6 already imply this), and `lib/grove.js`, which keeps the *names*, argument shapes and error style but sends operations. "The library keeps the prototype's API" (design 10.3) is true of the surface, not of this file.

#### 7.2 `grove-ui.js`

- **Carries over:** `h`, `svg`, `md`, `inline`, `tex`, `hl`, `esc`; the `ui` builders; `renderWidget`; the dumbbell chart; `grove.css` as is. The CSS has a dark theme too, which design 13.1 ("white ground") does not mention.
- **Changes:**
  - The `ui` builders and `md` are pure, but the file's wrapper passes `window` (`:256`) and also builds DOM nodes. Split the builders into their own file so they can load inside the QuickJS sandbox, where the agent's `wb.pin(ui.card(…))` needs them.
  - `ui.tree` reads `ctx.lab.node` synchronously, so it needs a synchronous page cache fed by snapshots.
  - `ui.live` must not be evaluated with `new Function` in the page realm. Evaluate it in the sandbox against a read-only lab, or drop it (**Opinion:** drop it at first). On a shared lab, any writer who can pin a widget would otherwise run code in every viewer's page as that viewer.

#### 7.3 `app.js`

- **Carries over:** the views, the dock and layouts with their drag logic, the header minus the clock, the `lab:` router, and the shape of `wb`.
- **Changes:**
  - **A page-side read model.** Views read `App.lab.S.*` directly (questions, order, records, links, runs, matrices, widgets, events, adopted, config, notes, clock) and call `L.flags(k)` and `App.you.*` synchronously. The port needs an `S`-shaped cache fed by `db` `onSnapshot` on `q`, `records`, `withdrawals`, `links`, `directions`, `runs`, `matrices`, `flags` and `ui` (design 13.1). Flags come from `flags/` documents instead of being computed.
  - **Writes go to the actor** as the person: adopt; merge, which is proposed by the person and no longer as `coordinator`; notes and widgets through `ui.*` operations.
  - **Runs.** Stop, Collect and Resume go; runs are external.
  - **Presets.** The preset menu, `wb.presets`/`wb.preset`, `lab:preset` and the `#hash` become a lab picker. Setup has nothing to show (**Opinion:** show the importer's source or config, or drop the view).
  - **Removed:** the clock, `lab:advance` and the *edited* badge.
  - **Events.** The Events view needs a source. Design 8.2 has no events collection; `slop.log.show` (design 12.8) or an `events/` collection could serve. This is a design omission.
  - **Per viewer:** keep selection, highlight and layout per viewer. localStorage is fine for layout.
- **Opinion:** `lab:adopt` should confirm with the real question and decision ids. The link text is model-written, and today one click adopts (`:615`).

#### 7.4 `agent.js`: the rewrite onto `claude.use('agent')`

| Prototype | On slop | Where the pattern exists |
| --- | --- | --- |
| `claude.use('sample')`, history rebuilt by `toTurns` every message | `claude.use('agent')`. `agent.open(key, {system, tools, modelTier, effort, toolTimeout, title})`, then `session.send(text, {context, onText, signal})`. The server keeps the history and runs the loop. | `31-capability-agent.md:85-120`; `apps/pinboard/js/agent.js:128-139`, `:183-190`; `web/bench/src/agent/agent.js:153-171`, `:222-231` |
| `instructions()` + reference in the first user turn | `system`, fixed for the session (≤256 KB) | |
| `context()` prepended to the last user turn | `send`'s `context`, ≤64 KB. Without the clock, but with the lab, selection and views. | |
| tier and effort read at each send | fixed at `open`, so put them in the key: `grove:<lab>:<thread>:<tier>:<effort>` | `31-capability-agent.md:66-69` |
| tool with `execute` captured per send | tools registered at `open`; route `execute` to the message in flight | `31-capability-agent.md:171-179`; pinboard `:133-137` |
| sample limits: 10 rounds, 150 s and 32 KB per tool result | agent defaults: 30 rounds (max 60), `toolTimeout` 10 min (max 30), tool results cut at 16,000 chars. Set `toolTimeout` high for Ask mode, as pinboard and bench do (30 min). | `31-capability-agent.md:97-99`, `:158` |
| `new Function` eval in the page | the bench's QuickJS sandbox (`apps/bench/sandbox.js`, built from `web/bench`) with `app` (`lib/grove.js` over a bridge), `wb`, `ui`, `views`, `yaml`, `console` | design 13.3 |
| `guard` with `WRITERS` | the bridge refuses operations the table marks as writes in Read-only mode, and never calls `adopt` (design 13.3). `wb` refuses its writers in Read-only mode. | |
| threads in localStorage per preset | sessions on the server per person and store: `agent.list()` for the thread list, `history()` for text | |
| step cards (code, result, ms, changed) | **`history()` returns only `[{role, text}]`** (`31-capability-agent.md:133`). The page must keep its step records itself, per session and message (localStorage, or a per-person document). | |
| `changed` from comparing JSON snapshots | the operation's writes report (design 7.3) | |
| revert by snapshot | withdraw what the step filed (design 13.5). Needs per-step write ids. | |
| error tables `OFF`/`NOTE` | slop's codes: `run_active, quota_exceeded, permission_denied, not_granted, not_declared, session_not_found, session_expired, unavailable, upstream_error, cancelled, prompt_too_large, invalid_request`. Drop `sampling_disabled, capability_disabled, capability_removed, tools_unavailable, refused`. | `31-capability-agent.md:318-336` |
| Stop = `AbortController.abort()` | the same (`send`'s `signal`), or `session.stop()`; resolve pending Ask steps as declined, as now | |
| recorded threads replayed at load | no replay; there is no API to put history into a session. **Opinion:** show them as read-only example transcripts in the lab notes, or drop them | design 13.1 |
| fresh session for an old thread | send the earlier thread once in `context` (≤64 KB) | `31-capability-agent.md:265-286` |

Agent points that must be closed whatever sandbox is used (section 4.6):

- Remove `lab.as` from the agent's surface.
- In the page, `wb.link` must refuse `adopt` (and `advance` and `preset`) when the call comes from the sandbox. Otherwise `wb.link('lab:adopt?…')` makes an **untagged** call as the person.
- `wb.pin` must not accept code (`ui.live`), or must evaluate it in the sandbox.
- `wb`'s actor field must not be writable from model code.
- Returned objects (runs, matrix `top().merge()`) must go through the bridge, not hold methods that write directly.

#### 7.5 `presets.js`, `data-games.js`, `index.html`

- **`presets.js`.** Twelve presets of three kinds:
  - setup scripts that impersonate (`lab.as`) and drive the simulated clock and the `expect` metrics, so they cannot run against a real lab;
  - Markdown notes and suggestions, which carry over as example-lab text;
  - recorded threads, which are specifications of agent behaviour.

  `importGames` (`presets.js:428-449`) is the specification of design 14.3, and the design describes it accurately: sort by `at` with question records first on ties, a map from uuid to id, corrections through `correct`, and directions filtered to existing questions. Most of the recorded step code calls `n.records().length`-style methods synchronously, so it will not run unchanged on an `await`-based library (G-01 step 1 is an example: `presets.js:131`).
- **`data-games.js`.** Importer input. Ship it as JSON in the app tree or fetch it from the source repository, and keep the CC BY 4.0 attribution.
- **`index.html`.** Google Fonts comes from a CDN (`:7-9`). The page sandbox sets only `frame-ancestors` (`pkg/doors/pages/sandbox.go:135`), so the CDN would load. **Opinion:** vendor IBM Plex Sans 400/500/600 and Mono 400/500 as woff2 in the app tree. `apps/catalog/kit/fonts/` already vendors Plex Mono 400/500 with `OFL.txt`. Otherwise every view leaks viewers' addresses to Google, and the font breaks offline. The script load order becomes the page's module order.

### 8. Where the design doc is wrong or silent about the prototype

Statements of fact unless marked **Opinion**.

1. **Section 13.1's table lists four changes and misses several.**
   - `ui.live` code runs in the page realm as the viewer.
   - Widgets and notes are lab state written directly by the page.
   - The page acts as `coordinator` (propose merge).
   - Impersonation through `lab.as` runs through every preset and recorded thread.
   - Selection and highlight must become per viewer.
   - The Setup view loses its subject.
   - The Events view has no collection behind it in 8.2.
   - The *edited* badge and the Runs buttons go.
2. **Section 13.2's session key `grove:${labId}`** gives one conversation per person and lab. The prototype has many threads per lab, and switching tier or effort needs a new session because they are fixed at `open`. Use `grove:<lab>:<thread>:<tier>:<effort>`. The sketch also closes `execute` over `runStep` without routing it to the message in flight (capability rule 4).
3. **Section 13.2/13.5 promise steps as in the prototype,** but the `agent` capability's `history()` has no tool calls. Step cards survive a reload only if the page stores them itself.
4. **Section 13.3's sandbox scope** (`app`, `wb`, `console`, `yaml`) omits `ui` and `views`. The prototype's agent needs `ui` for `wb.pin(ui.card(…))` and `views` for `lab.render`, and they need a QuickJS-loadable build. It also omits `harness` and `research`; **Opinion:** dropping `research` is right, because research agents get delegates.
5. **Section 13.4's trust argument** ("the model's code cannot reach the page's runtime from inside QuickJS, so it cannot make a call without the tag") does not hold for `wb`. `wb` is page runtime, and in the prototype `wb.link('lab:adopt?…')` adopts as the person (`app.js:615`). The same goes for `wb.pin` of a live widget, which is evaluated by the page. Section 13.3 lists `link` in the sandbox's `wb`. The bridge is not the only door; `wb` needs the same refusals.
6. **Section 13.5's Read-only rules** say `wb.pin`, `wb.notes` and `wb.layout` throw. The prototype makes `pin`, `unpin`, `setNotes`, `appendNotes`, `clock.advance` and `clock.to` throw (`app.js:667-668`). It allows `layout`, and `notes()` is a read. **Opinion:** the design should say `setNotes`/`appendNotes`/`unpin`/`link` (writing actions) rather than `notes`/`layout`.
7. **Section 10.1/10.3 ("keeps the prototype's API, made asynchronous").**
   - The prototype file is not a thin client (section 7.1).
   - The design renames builder methods (`blind` → `tickets`, `launch` → `plan`/`issue`) and overloads `app.matrix(x)` for a question (builder) and a matrix id (`'m3'`). The prototype's `matrix(q)` is always a builder, and it has no lookup by id. **Opinion:** keep the two apart.
   - The cell helper `claude(model, expect, effort)` takes its arguments in a different order from `codex`/`pi` `(model, effort, expect)` (`grove-core.js:263-265`). Fix this when porting.
   - Methods on returned objects (`n.children()`, `run.collect()`, `m.top().merge()`) become promises. Agent code like `lab.find().map(n => n.records().length)` breaks, so the reference must teach `await`.
8. **Section 9.6, "the prototype's flags(), unchanged".** `flags()` closes over `S` and orders by `seq`. It can be reused once it is refactored to take `L`, and the document model has to keep a total order on records (`seq` or a sortable id).
9. **Section 9.7 is stricter than the prototype** (basis on the same question), which is good. The prototype also trusts self-declared `by` for independence; the design's lineage check (12.4) replaces that. The prototype lets the agent add directions; design 9.3 does not.
10. **Section 13.1 calls the look "white ground".** `grove.css` also has a full dark theme (`grove.css:16-21`).

## Related

- Design doc: `sources/local/grove-on-slop-research-labs.md`. Sections 10 (lines 1046-1183), 13 (lines 1423-1506), 8.2, 9.3, 9.6, 9.7 and 14.3 were read for this map.
- `pkg/doc/topics/31-capability-agent.md` (sessions, page tools, limits, errors) and `pkg/doc/topics/30-capability-sample.md` (sample tool loop limits).
- Worked moves from `sample` to `agent`: `apps/pinboard/js/agent.js` (`session()` at `:128`, `send` at `:142-208`) and `web/bench/src/agent/agent.js` (`session()` at `:153`, `turn()` at `:182-244`).
- `pkg/doc/topics/40-actors.md:625-641`: the goja dialect, with no `Intl` and no timers.
- Diary of this work: `reference/05-diary-prototype-map.md`.
