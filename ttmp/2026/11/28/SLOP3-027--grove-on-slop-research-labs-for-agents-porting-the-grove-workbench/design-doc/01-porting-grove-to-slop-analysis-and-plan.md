---
Title: 'Porting Grove to slop: analysis and plan'
Ticket: SLOP3-027
Status: active
Topics:
    - apps
    - agent
    - bench
    - runtime
    - llm
    - architecture
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/local/grove-on-slop-research-labs.md
      Note: the design doc this analysis checks and orders
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/reference/02-audit-grove-s-slop-proposals-against-main.md
      Note: the platform proposals (Part A) against origin/main, with file:line evidence
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/reference/04-grove-workbench-prototype-map.md
      Note: the prototype's code, file by file, and where the design doc is wrong about it
    - Path: pkg/commands/eval.go
      Note: the eval verb that already exists (read-only check on Scope, no Effect, in-process goja)
    - Path: pkg/doors/actors/modules.go
      Note: actAs rebuilds the caller from the person id, which would shed a delegate's limits
ExternalSources: []
Summary: "How to port the Grove design and its prototype to slop: what each piece becomes, a verdict on every proposal in the design doc (platform and app), the corrections the doc needs, and the order to build in. Phase 0 (the prototype on slop with an agent session) is done on branch task/slop3-027-grove-workbench."
LastUpdated: 2026-11-29T02:40:00-05:00
WhatFor: "Deciding what to build for Grove, in which order, and which of the design doc's proposals to take, change or drop."
WhenToUse: "Before planning any Grove or Grove-driven platform work; when reviewing the design doc."
---

# Porting Grove to slop: analysis and plan

## Summary

Grove has two sources: a design doc (`sources/local/grove-on-slop-research-labs.md`, Nov 27) and a working prototype, the Grove Workbench, a Claude artifact (`sources/grove-workbench/`). The design proposes four platform features for slop (Part A) and the Grove app itself (Part B). Two helper investigations checked them: an audit of Part A against `origin/main` (`reference/02-…`) and a map of the prototype's code (`reference/04-…`). I verified the load-bearing claims of both in the code, and ran the first step of the port.

The conclusions, in order of consequence:

1. **Part A is smaller than written, because some of it already exists.** The `eval` verb the design proposes as `js.eval` has shipped since P1 (`pkg/commands/eval.go:25`), on the CLI, `/api/v1` and MCP. The jsverbs fix (7.1) is upstream already, and MCP already filters its tool list by caller (7.5). The work is to extend and harden `eval`, not to add a second verb.
2. **`eval` has two bugs and one exposure that matter before agents use it.**
   - Read-only mode checks a verb's scope instead of its effect (`eval.go:80`), so `app.verb` (read scope, write effect) writes in a "read-only" program.
   - `eval` declares no effect, so MCP advertises it as read-only.
   - It runs in the server's own goja, which has no memory limit, for anyone with a session or a read token. The worker-process proposal (3.4) fixes a live exposure, not a future one.
3. **The most serious gap is one the design misses.** Trusted-module and `platform` calls rebuild the caller from the person's id (`actAs`, `pkg/doors/actors/modules.go:187`; `platform.go:33-48`). A delegate's store and level limits would be dropped on those paths. Narrow tokens must carry their limits through them.
4. **Grove's first version needs almost nothing new from slop.** It can be an ordinary app (actor, operation table, app verbs) that agents reach through the CLI, MCP and `eval` today. The one must-have is `ctx.visitor.via` (which token called, and how), so the actor can attribute records and refuse `adopt` to anything but a person's session. Roles and disclosures can live in the lab, keyed by token id, until delegate claims exist.
5. **The prototype is a good specification for the page, and `grove-core.js` must be split.** It is the rule engine, the state, an in-process client and a run simulator in one file. Split it into `rules.js` (pure functions the actor requires) and `lib/grove.js` (the client surface agents write against).
6. **The page assistant moves from `sample()` to an agent session, and that is done** (phase 0, section 3). The design's argument that the sandboxed assistant cannot act as the person (13.4) has a hole: `wb.link('lab:adopt?…')` and live widgets run page-side, as the person, whatever sandbox the model's code is in.

The order I recommend (section 7): **G0** (done) → **P0** (the `eval` fixes, now) → **P1** (`ctx.visitor.via`) with **G1** (Grove layer 1) → **P2a** (narrow tokens, including the module paths) → **G3** (the page on a real lab, then the sandbox) → **P2b** and **G2** (delegate trees, claims, runs and matrices). The `eval` worker pool is platform work to schedule on its own merits, early.

## 1. What is being ported

| Source | What it is | What it becomes |
| --- | --- | --- |
| Design doc, Part A (sections 3–7) | Platform features: `js.eval`, delegate tokens, the caller in the actor, app API export, smaller items | Hardening and extending `eval`; narrow tokens, then delegate trees; `ctx.visitor.via` and `.delegate`; `slop.api` (later) |
| Design doc, Part B (sections 8–14) | Grove: data model, actor, `lib/grove.js`, doors, identities, page, importers | `apps/grove`: an actor with an operation table, rules, verbs, a page; importers as app verbs |
| The prototype (9 files, 430 KB) | One page running the whole lab in memory, with an assistant on `sample()` | The page's views and dock; the rules (split out of `grove-core.js`); the reference text; example labs |

## 2. Where each piece of the prototype goes

The prototype map (`reference/04`, sections 1–7) has the detail; this is the destination of each file.

| File | Now (phase 0) | Destination |
| --- | --- | --- |
| `grove-core.js` (40 KB) | Unchanged: the lab is in memory, rebuilt from a preset on every load | Split. `lib/rules.js`: pure functions over a lab object (validation, `flags`, `adopt`'s checks, `brief`, views), required by the actor. `lib/grove.js`: the client surface (names, argument shapes, "did you mean" errors) over a `store`. The run simulator (about 170 lines) and `lab.as` go. Fix while porting: whitelist record fields (callers can set `id`, `seq`, `at`, `actor`, `supersedes` today, `grove-core.js:370`), drop `record_` (hands out live records), require a decision's basis on its own question. |
| `app.js` (68 KB) | Unchanged | The page: views, dock, layouts, `lab:` links and `wb`, over an `S`-shaped cache fed by `db` snapshots; writes go to the actor. The clock, presets, Setup view, *edited* badge and Runs buttons go. Selection, highlight and layout become per viewer. `lab:adopt` asks for confirmation, because model-written link text can say anything. |
| `grove-ui.js` (21 KB) | Unchanged | Kept. The `ui` builders move to their own file so they load in the QuickJS sandbox; `ui.live` is dropped at first (it runs code in every viewer's page as that viewer). |
| `agent.js` (20 KB) | **Ported: an agent session** (section 3) | Kept as ported; its `eval` moves into a QuickJS sandbox (G3b). |
| `reference.js` (11 KB) | Unchanged; now the session's system prompt | Rewritten for the async library (no clock, no `lab.as`, `await` everywhere); later generated in part from action schemas (PR #55's types). |
| `presets.js` (77 KB), `data-games.js` (161 KB, CC BY 4.0) | Unchanged | Example labs made by the importers; the recorded threads become read-only example transcripts. `importGames` is the specification of the security-games importer. |
| `grove.css`, `index.html` | Unchanged; IBM Plex from Google Fonts loads under slop's sandbox | Kept. Vendor IBM Plex Sans and Mono as woff2 (`apps/catalog/kit/fonts/` already has Plex Mono), so viewers' addresses do not go to Google and the page works offline. |

## 3. The page assistant: from sample() to an agent session (phase 0, done)

The prototype's assistant called `sample()` with the whole thread on every message: instructions and an 11 KB reference glued onto the first user turn, the workbench state onto the last, earlier `eval` steps folded into assistant text, and the tool passed with every call (10 rounds at most, 150 s per tool). It now runs on the `agent` capability, following `slop help sample-to-agent` (branch `docs/sample-to-agent-playbook`):

| | Prototype | On slop now |
| --- | --- | --- |
| Conversation | Rebuilt and resent each message | A server session per thread, tier and effort; key `grove:<preset>:<thread>:<tier>:<effort>:<hash of the instructions>` |
| Instructions and reference | First user turn, every message | The session's `system`, sent once; a new version of the text starts a new session |
| Workbench state | Glued onto the last user turn | A labelled `[context: the lab and the workbench now]` per message |
| `eval` | Passed per call, closing over the message | Registered once, routed to the message in flight; Ask mode waits up to 30 minutes |
| A new session for an old thread | n/a | Gets the thread's earlier turns once |
| Stop | Aborts the call | Also marks the next message: "the person stopped the previous request" |
| Without `agent` (claude.ai) | n/a | Falls back to `sample`, unchanged |

Commits on `task/slop3-027-grove-workbench` (not pushed): `302a9e9` imports the prototype unchanged as `apps/grove`; `6b3ad60` is the port.

Checked with `scripts/04-grove-agent-check.mjs`:

- **`--llm fake`:** `eval` runs in the page and is recorded as a step; one session carries every message; read-only refuses a write (`GroveError: read-only mode: lab.question() is off`); Ask waits for approval; Stop marks the thread; after a reload the live thread comes back from localStorage, its session resumes (`fresh: false`), and `history()` holds the whole conversation; no page errors.
- **A real model** (Pi, `lunaroute/deepseek-4.1-flash`): "How many questions does this lab have, by state?" took one `eval` and 29 s; "Select the first question that waits for me, and tell me why it waits" took two (read Q2's records, then `wb.select` and `wb.highlight`) and 17 s, and the answer explained the dispute with `lab:` links (`various/2026-11-28-grove-agent-on-slop-real-model.png`).

What phase 0 does not change: the lab is still in memory and rebuilt from its preset on every load (the instructions now tell the model so, since the conversation outlives the lab), and `eval` still runs in the page's realm, so the guard's bypasses (prototype map 4.6) remain. Both go in G3.

## 4. The platform proposals (Part A), against main

Sizes: S is a day or two, M about a week, L more. The audit (`reference/02`) has the file:line evidence for every row.

| Proposal (section) | Today on main | Verdict | When |
| --- | --- | --- | --- |
| `js.eval` verb (3.2) | `eval` exists: `{source, args, readOnly, ts}`, every door, `authz.Program`, 60 s | **Change**: extend `eval`; keep its name, `source` and `-e` | — |
| `Effect: write` (3.2) | Missing, so MCP says `readOnlyHint: true` | **Do now** (S) | P0 |
| Read-only by effect (3.4 pseudocode) | Checks scope; writes through `app.verb` | **Do now** (S) | P0 |
| Scope: `store`, async wrapper, `slop` proxy with suggestions (3.3) | No `store`; synchronous wrapper | **Keep** (S); `store` is the board object, whose methods are under `store.docs.*` | P3 |
| Worker processes, `RLIMIT_AS` (3.4) | In-process goja, no memory limit | **Keep, early, on its own merits** (M–L); clear env and fds in the worker; pair with `debug.SetMemoryLimit` | P1w |
| `slop eval --local` (3.5) | No | **Defer**: importers can be app verbs, which `slop on` already runs in the CLI | later |
| `calls`/`writes`, `line` (3.7, 7.3) | Errors keep code and extra | **Keep** (S) | P3 |
| Delegate data, narrowing, resolving (4.2–4.4) | Tokens have person and scopes only; resolved at two sites (`web.go:48`, `pages/apitoken.go:31`) | **Split**: P2a adds `stores`, `max_level` and hour expiry to every token; P2b adds `parent`, `can_delegate`, `claims` | P2a, P2b |
| Permission check (4.5) | `level()` has ceilings (`kindCap`); module paths rebuild the caller from the person | **Change**: delegate limits as another ceiling; default-deny non-store verbs for limited tokens; carry limits through `actAs` and `platform` (**the doc misses this**) | P2a |
| Verbs (4.6) | `token.new/ls/rm` | **Keep** `delegate`, `ls --tree`, cascading `rm`; defer `rotate`, `narrow` | P2b |
| Minting through an app (4.7) | Confirmations exist on the trusted-module path | **Defer** to the page assistant; it needs its own narrow module, not `system` | G3+ |
| `ctx.visitor.via` (5.2) | Not exposed (the event's `via` is, internally) | **Keep, first** (S); `door` is client-set (`X-Slop-Via`), so informational only | P1 |
| `ctx.visitor.delegate`, namespaced claims (5.2–5.3) | n/a | **Keep** (S after P2b); key claims by app id | P2b |
| `personOnly` (5.4) | App code | **Keep**; default `adopt` to sessions only | G1 |
| Log attribution (5.5) | `Who.Via` already carries `eval:<tok>` | Free | — |
| `slop.api` manifest, `app` in eval (6.2–6.3) | Missing | **Keep, small, later**; load the library in a scope without the caller's `slop`, or say that it gets it | P3 |
| `js.reference` (6.4) | Missing | **Change**: generate from verb schemas and PR #55's action schemas; name it so it does not collide with the `eval` group | P3 |
| jsverbs `__verb__` only (7.1) | Done upstream (go-go-goja `833edd5`) | **Drop** | — |
| Eval capacity (7.2) | None | **Keep** slots with the pool; defer `js.usage` | P1w |
| Rate limits by delegate (7.4) | Only on API mounts; `/api/v1` and `/mcp` have none | **Change**: limit the main-host doors per token | later |
| MCP lists what a delegate can use (7.5) | Already filtered by `Callable` | Free once 4.5 lands | P2a |
| Delegate model budgets (7.6) | Payer is the person | **Defer**; deny `sample.run` to limited tokens meanwhile | later |

## 5. The app proposals (Part B)

| Proposal (section) | Verdict | Notes |
| --- | --- | --- |
| Documents, not app tables (8.1) | **Keep** | Labs are small; agents read documents directly; documents revert with steps later |
| The collections (8.2) | **Keep, add a source for events** | The Events view and the assistant's context read an event log the design does not have. Derive it from the records, links and directions (each has `at` and `by`) rather than adding a collection |
| Invariants (8.4), rules (8.5) | **Keep** | Add the prototype fixes in section 2 |
| The actor's in-memory model (8.6) | **Keep, fix the cache key** | `model.rev === ctx.rev` (L882) misses on every turn after the actor's own commit, because the commit advances the revision. Track the revision the actor's own write produced (`ctx.rev + 1`), including the reactor's writes |
| One operation table, dispatch (9.1–9.4) | **Keep** | Errors: slop has no `ActionError` (L560); use `Object.assign(new Error(m), {code})`, as 9.4's `fail` does |
| Plans in one turn, no `adopt` in a plan (9.5) | **Keep** | |
| The flags reactor (9.6) | **Keep, fix the field** | A commit's changes are `{kind, key, op}`: use `c.kind === 'doc'` and `c.key`, not `c.path` (L1010) |
| Adoption and independence (9.7, 12.4) | **Keep** | Before P2b there is no chain: independence by token id, with issuer recorded in the lab's identity registry |
| `lib/grove.js` in four hosts (10) | **Keep, as a new file** | "Keeps the prototype's API" holds for names, not for `grove-core.js` (section 2). Do not overload `app.matrix(x)` for a question and a matrix id; fix `claude()`'s argument order |
| CLI verbs, MCP, HTTP (11) | **Keep CLI and MCP; defer REST routes** | All exist through `slop.verbs`, `app.tools`, `actor.call` and `eval` |
| Roles and claims (12.1–12.3) | **Phase it** | G1: a person-only `identity.register` op maps a token id to role, scope and disclosure, in the lab. P2b: the same from delegate claims, intersected along the chain |
| Blind review (12.6) | **Defer** | v1 holds only against agents that follow their brief; v2 when a judged round needs it |
| The orchestrator contract (12.7) | **Keep** | Until P2b the person mints one narrow token per run (`slop token new` with P2a's limits) |
| The page and its assistant (13) | **Keep, with the corrections below** | Phase 0 done (section 3) |
| Importers and exporters (14) | **Change the runner** | `slop eval --local` does not exist (L1531); run importers as app verbs (`slop on lab-cw lab import …`), which already execute in the CLI. `lab.import` stays person-only |
| Security model (15) | **Add rows** | Module paths shed token limits; a token can mint a non-expiring sibling today; read-only `eval` writes through `app.verb`; the app library shares a realm with the caller's `slop`; `via.door` is client-set; `wb.link` and live widgets act as the person |
| Testing, acceptance scenario (16) | **Keep** | The fake engine's `/tool eval {…}` drives the page; real-model checks as in section 3 |

## 6. Corrections the design doc needs

Line numbers are the design doc's.

1. **`eval` exists.** L150, L156 and §17 P1 present the verb as new; the doc never mentions `eval` (`pkg/commands/eval.go`). Its action should be `authz.Program`, not `Account` (L192); the CLI flag is `-e`, not `-c` (L283).
2. **The board object** has its document methods under `store.docs.*` (L206).
3. **The account-verb table** (L438–447) names verbs that do not exist (`store.fork`, `approve.*`) and misses `sample.run`, `billing.*`, `sub.show`, `import.folder` and `eval`.
4. **Module paths shed token limits** (`actAs`, `platform`); 4.5 must say how limits survive them.
5. **`app.verbs` does not follow `require()`** (L601).
6. **jsverbs already scans only `__verb__` functions**: L619's rationale, the 6.6 test (L674), 7.1 (L682, L694) and the P3 gate (L1664) are stale.
7. **7.4 covers API mounts only** (L717); the §15 flooding row depends on it.
8. **MCP already filters** its tool list by caller (L721).
9. **`ActionError` does not exist** in actors (L560–561).
10. **The reactor reads `c.path`** (L1010); a change has `kind` and `key`.
11. **The model cache** (L882, L957) misses after every own commit (section 5).
12. **The assistant's session key** `grove:${labId}` (L1445) allows one conversation per lab, and settings are fixed at open; the sketch closes `execute` over one message instead of routing it. A system prompt fixed per session needs the text's version in the key.
13. **The sandbox** (13.3): its scope omits `ui` and `views`, which the assistant uses; the bench's QuickJS worker is not reusable as built, because the bench's own eval library (`web/bench/src/worker/core.js`) is compiled into `apps/bench/sandbox.js` (829 KB). Extract a worker that takes its prelude from the host.
14. **The trust argument** (13.4, L1485): `wb` is page code, so `wb.link('lab:adopt?…')` and a pinned live widget act as the person without the `via: 'agent'` tag. The bridge is not the only door; `wb` needs the same refusals (and L1466 lists `link` in the sandbox's `wb`).
15. **Read-only** (L1493) should name the writing calls (`setNotes`, `appendNotes`, `pin`, `unpin`, `link`), not `notes` and `layout`.
16. **13.1's table** misses: live widgets run as the viewer; widgets and notes are written by the page; the page acts as `coordinator` (propose merge); `lab.as` impersonation in every preset; per-viewer selection; the Setup and Events views lose their sources.
17. **Importers** cannot use `slop eval --local` (L1531); see section 5.

## 7. The plan

| # | Milestone | Content | Gate | Size |
| --- | --- | --- | --- | --- |
| G0 | **Done**: the prototype on slop with an agent session | Section 3 | Fake and real-model checks | — |
| P0 | `eval` fixes | `Effect: write`; read-only by effect; decide the exposure until P1w (question 8) | A read-only program cannot write through `app.verb`; MCP shows `eval` as writing | S |
| P1 | `ctx.visitor.via` | `{kind, token, tokenName, door}` filled in `VisitorOf`; declared in `actor.d.ts` | A page action, a CLI call and an MCP call each see the right `via` | S |
| G1 | Grove layer 1 | `rules.js` and the actor (operation table, flags reactor, adoption, `identity.register`), `lib/grove.js`, CLI verbs, `lab.import` with the backlog importer as an app verb, `lab.export` | The compiler workbench's backlog imports and exports to an accepted `TREE.md`; an agent with its own token files a result that carries its registered role and disclosure; `adopt` refuses anything but a session | M–L |
| P2a | Narrow tokens | `stores`, `max_level`, hour expiry; a ceiling in `level()`; filtered `store.ls`; deny account verbs; limits through `actAs` and `platform` | A token for `lab-cw` at `interact` cannot reach another store or act as admin, through every door and through a trusted module | M |
| G3a | The page on a real lab | Snapshot cache, writes through the actor, per-viewer state, events from records, vendored fonts; clock, presets and Setup go | The views show a lab written by an agent from the CLI, live | M |
| G3b | The sandbox (done) | A shared QuickJS worker with a host-supplied prelude (bench and Grove); `lib/grove.js`, `wb`, `ui` inside; `wb` refuses `adopt`, `link` and live widgets from the sandbox; the `via: 'agent'` tag | Browser tests: the model's code cannot reach `claude.use`, cannot adopt by any route | M |
| P1w | `eval` workers | Worker processes, rlimits, slots per token and person | A memory bomb and an infinite loop each kill only their worker | M–L |
| P2b | Delegate trees | `parent`, `can_delegate`, `claims`, `token.delegate`, cascade; `ctx.visitor.delegate` | The §15 token rows have passing tests | M |
| G2 | Runs, matrices, identities | Layers 2–3, claims intersection, lineage independence, `m.issue()`, the orchestrator contract | The acceptance scenario (16.2) | M–L |
| later | | `store`/`app` in `eval` and a reference verb (P3); main-host rate limits; review packs; steps; delegate budgets; minting through an app; REST routes | | |

P1w does not block Grove, but it closes an exposure that exists today, so it should not wait for G2.

### Progress (2026-11-28)

| # | State | Commits (branch `task/slop3-027-grove-workbench`) |
| --- | --- | --- |
| G0 | done | `302a9e9`, `6b3ad60` |
| P0 | done: read-only by effect, `Effect: write`, `eval.access: everyone\|admins` (default unchanged) | `0f7a5ea` |
| P1 | done: `ctx.visitor.via {door, kind, token, tokenName}`; `actor.call --as` keeps the admin's credential | `9e707bf` |
| G1 | done: rules, operations, actor, library, backlog importer, verbs, gate on a server and through the CLI (`various/g1-cli-gate/TREE.md`, for you to accept) | `ff3ec83`, `414f310`, `7bc3e20` |
| G3a | done (on `task/slop3-028-one-principal`, PR #60): the page reads the lab through the actor (`lab.snapshot` by revision, live by `db` subscriptions), writes and adopts through it, derives events from records, keeps per-viewer state in the browser, vendors IBM Plex; presets, recorded threads, clock, simulated runs and Setup dropped; the assistant works through `lib/grove.js` and cannot adopt (its eval still runs in the page: G3b). Before it, `confirm.approve` was limited to a session (`65b448a`); a page now gets an actor's `extra` (`261b8d1`). Diary `reference/10-…`, browser check `scripts/12-g3a/` | `65b448a`, `261b8d1`, `281317f` |
| G3b | done (on `task/slop3-028-one-principal`, PR #60): the assistant's `eval` runs in slop's QuickJS sandbox (`web/sandbox`: a Web Worker, QuickJS's WebAssembly inlined, a fresh runtime per eval with CPU, wall, heap, stack and call limits, the worker's WebAssembly memory capped; the page's side `QuickSandbox` takes a prelude and a call function from the host; the bench keeps its own worker until this one has sessions). Grove's `bridge.js` is the prelude (`lib/grove.js`, `wb`, `ui`, `yaml` inside) and the whitelist; every lab call goes out as `slop.call(…, {via: 'agent'})`, which the actor sees as `ctx.visitor.via.agent` and holds to less than the person (no adopt by any route, directions, vocabulary, import, pairing, `by`), disclosing what it files server-side; a review the assistant files never counts as independent (rules). `wb` refuses `lab:adopt` links and live widgets. Also `/confirm/<id>` on the main host for confirmations asked from the CLI, People scrolling in a narrow tile, Pair an agent in the header. Diary `reference/11-…`, browser gate `scripts/13-g3b/` | `e50e0d2`, `7a79016`, `b299634`, `838d067` |

What building them changed in the plan:

- **Grove's collections are `write: self`, not `owner`.** In G1 an agent holds one of its person's tokens, which has the owner's level, so `owner` rules would let it write records around the actor.
- **Identities live in the lab until P2b.** `identities/<token id>` gives a token a role, questions and a disclosed model; a person or a coordinator registers it. This is attribution and role discipline, not containment (`apps/grove/README.md`).
- **`actor.call --as <person>` was an impersonation route** past any `kind === 'session'` check; P1 closed it.
- **An app verb's calls keep the door the verb was reached by** (`cli`, `mcp`, `http`), so records filed through MCP say `mcp:tok_…`.
- **Importers run as a verb that takes the text** (`lab import-backlog --text "$(cat BACKLOG.md)"`), because verbs read no files.

### After SLOP3-028 (2026-11-28)

SLOP3-028 (`ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/design-doc/01-…`) replaces slop's identity model with one `Principal` built from grants and delegates. It takes over two milestones of this plan and changes what Grove's identity layer rests on:

| This plan | Becomes | SLOP3-028 phase |
| --- | --- | --- |
| P2a narrow tokens (stores, max level, hours; limits through `actAs` and `platform`) | delegates with limits; one module bridge; the `use('platform')` scope escalation fixed first | 0, 3, 4 |
| P2b delegate trees, claims, `token.delegate`, `ctx.visitor.delegate` | delegate chains, `slop delegate`, claims keyed by app, the Visitor as a projection | 3, 6, 7 |
| G1's identity registry (`identities/<token id>`) | roles and questions from Grove's claims on the agent's delegate | 7 |
| `ctx.visitor.via.kind` `token` / `anonymous` | `delegate` / `none`; Grove's `lib/ops.js:60-69` follows | 6 |

Order:

1. SLOP3-028 phases 0–7, on a branch stacked on this one (Grove adapts in phases 6–7).
2. A project report on SLOP3-028.
3. Persona testing of Grove and its CLI by agents doing real research, iterating on what they find; G3a/G3b and G2 are picked up as the testing needs them. P1w stays independent.

## 8. Open questions

The design's own (§17.3), with my answers, then new ones.

1. **May a delegate create stores?** No, as proposed.
2. **Should a person's tokens default to a store list?** No default; after P2a, `slop token new` warns when a token meant for an agent has no store list.
3. **`RLIMIT_AS` on macOS.** As proposed: no limit locally, with a warning.
4. **Who passes `personOnly`?** Sessions only, and never a call tagged `via: 'agent'`. A person's own token is what a coordinator would be handed by mistake. **Done in G3b:** Grove's `adopt` and every `person` operation refuse a call with `ctx.visitor.via.agent`; `actor.d.ts` and `slop help actors` show the check as `kind === 'session' && !via.agent`.
5. **Tag or ephemeral delegate for the page assistant?** The tag now, as proposed. **Done in G3b:** `slop.call(action, args, {via: 'agent'})`; the page adds it to every call its sandbox asks for, the sandbox cannot reach `slop.call` to leave it off, and a malicious page is out of scope (it is the app's code, which acts as the person anyway).
6. **Record body size.** 16 KiB, as proposed.
7. **The verb's name.** Settled: `eval`.
8. **New: what about `eval`'s memory exposure until P1w?** Options: restrict `eval` to admins until workers land, or accept the risk on servers where every member is trusted. I would restrict it on staging and production.
9. **New: the event log.** Derived from records, links and directions (my recommendation), or a written `events/` collection. **Decided in G3a: derived** (`rules.events`, from questions, records, withdrawals, links, directions and adoptions; each carries `at` and `by`).
10. **New: the recorded threads and presets.** Keep them as example labs with read-only transcripts, or drop them. **Decided in G3a: dropped** from the app. A preset would put fabricated records into a real, shared lab under the name of whoever loads it (the presets were built with `lab.as` impersonation and simulated runs); an empty lab instead says how to import a backlog or add the first question. The prototype, presets and `data-games.js` (the spec of a security-games importer) stay in `sources/grove-workbench/`.

## 9. The sample-to-agent playbook

The port in section 3 followed `slop help sample-to-agent` (`pkg/doc/tutorials/05-sample-to-agent.md`, branch `docs/sample-to-agent-playbook`, not pushed). Two things Grove added that the playbook should mention when it next changes: putting a hash of the system prompt in the session key, and telling the model when the page's state is rebuilt independently of the conversation.

## References

- Design doc: `sources/local/grove-on-slop-research-labs.md`; prototype: `sources/grove-workbench/`
- Audit of Part A: `reference/02-audit-grove-s-slop-proposals-against-main.md` (diary `reference/01-…`)
- Prototype map: `reference/04-grove-workbench-prototype-map.md` (diary `reference/05-…`)
- Coordinating diary: `reference/03-diary.md`
- Checks: `scripts/01-sample-to-agent-check/`, `scripts/02-stop-then-send-probe.mjs`, `scripts/03-look-tool-probe.mjs`, `scripts/04-grove-agent-check.mjs`
- Branches (local, not pushed): `task/slop3-027-grove-workbench` (`302a9e9`, `6b3ad60`), `docs/sample-to-agent-playbook` (`0651d8e`, `a03f7d6`)
