---
Title: 'Diary: slop proposals audit'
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
    - Path: ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/reference/02-audit-grove-s-slop-proposals-against-main.md
      Note: the audit this diary records
    - Path: pkg/commands/eval.go
      Note: existing eval verb; read-only bypass and readOnlyHint found here
    - Path: pkg/doors/actors/modules.go
      Note: actAs rebuilds the principal from the person id (delegate limits would be shed)
ExternalSources: []
Summary: "Diary of the audit of Grove's Part A slop proposals against origin/main 033edba: reading, code survey, two overlay-test probes (Pinboard verb scan, eval read-only bypass), and the write-up."
LastUpdated: 2026-11-28T01:35:00-05:00
WhatFor: "Reviewing how the audit's findings were established and what evidence backs them."
WhenToUse: "When checking or extending the audit in 02-audit-grove-s-slop-proposals-against-main.md."
---

# Diary: slop proposals audit

## Goal

This diary records how I audited the Grove design doc's slop proposals (Part A, sections 3–7, plus a skim of 15 and 17) against `origin/main` at `033edba`, and the evidence behind each finding in `02-audit-grove-s-slop-proposals-against-main.md`.

## Step 1: Read the design doc and set up the two ticket docs

I first created the two documents the brief asked for with `docmgr`. Then I read the design doc's terms (lines 1–147), Part A (148–726), and sections 15 (1579) and 17 (1650), so I had the doc's claims about today's slop in hand before opening any code.

The checkout's `main` and `origin/main` were the same commit, so I read files directly without touching the branch.

### Prompt Context

**User prompt (verbatim):** "You are auditing a design doc's claims about a platform against its current code. Do not modify any code; you only write two markdown files described below.

## Context
Repo: /home/manuel/code/wesen/slop-computer (slop: a store-based hosting platform; Go server under pkg/, CLI under cmd/slop, page runtime web/runtime, help pages pkg/doc/topics, design doc/design/slop-v3.md). Audit against `origin/main` (commit 033edba, which is what the checkout's `main` is). Don't touch the working tree's branch; read files directly or with `git show origin/main:<path>`. Also note: an unmerged PR #55 (branch origin/task/slop3-024-types: TypeScript declarations, `slop types`, typed actions) exists; mention when it matters to a proposal but don't audit it in depth.

The design doc: /home/manuel/code/wesen/slop-computer/ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/sources/local/grove-on-slop-research-labs.md. It was written Nov 27 and says its statements about today's slop were checked at HEAD then. Read sections 1-2 (lines 1-147) for terms, then audit Part A, sections 3-7 (lines 148-726): `js.eval` (verb + eval worker processes + local mode + doors), delegate tokens (data, narrowing rules, resolving, permission check changes, verbs, minting through an app needs a person), the caller in the actor (`ctx.visitor.via`, `ctx.visitor.delegate`, namespaced claims, person-only pattern, log attribution), apps export a JavaScript API (manifest, module contract, `js_reference`, TS and caching), and section 7's smaller items (jsverbs `__verb__`, eval capacity/slots/rates, writes report, rate limits keyed by delegate, MCP listing, delegate model budgets). Also skim section 15 (security model, ~line 1579) and 17 (delivery plan, ~line 1650).

## What I need
For each proposal (one row each):
- **Today**: what exists at origin/main, with file:line. Things that already exist partially matter a lot: e.g. there may already be a `slop eval` / eval doors (bench \"evals as …\", SLOP3-023/024), app verbs (pkg/appverbs, `app.verb`, `slop on`), tokens (`token.new`, pkg/access), `ctx.visitor`, MCP door (pkg/doors/mcp), rate-limit middlewares, LLM budgets/holds. Find them.
- **Doc's claim about today**: correct / wrong / stale, quoting the doc's line number when wrong.
- **Gap**: what must be built; rough size (S/M/L) and the packages it touches.
- **Risks or conflicts**: overlaps with existing mechanisms (e.g. js.eval vs the bench's existing eval door, delegate tokens vs grants/groups/credentials in pkg/authz, app API export vs app verbs / slop.modules / the `workshop` module trust), security concerns, and anything the doc leaves unspecified.
- **Your view** (labelled as opinion): keep as proposed / change (how) / drop or defer, with one-line reason.

Also answer: what is the minimum slop work Grove needs to ship a first useful version (agents writing to a lab via CLI/MCP with attribution), versus what is nice-to-have.

## Output
1. From the repo root create a reference doc: `docmgr doc add --ticket SLOP3-027 --doc-type reference --title \"Audit: Grove's slop proposals against main\"`, and write your audit into the file it creates (keep the frontmatter). A table per section plus short prose; cite file:line.
2. Keep a diary of your own work in its own file: load the `diary` skill (Skill tool) and follow its format exactly; create it with `docmgr doc add --ticket SLOP3-027 --doc-type reference --title \"Diary: slop proposals audit\"`.
3. Do not commit. Return a summary of at most ~700 words: the per-proposal verdicts in one line each (today / gap size / your view), wrong-or-stale claims in the doc, and the minimum slop work for a first Grove, plus the two file paths you wrote."

**Assistant interpretation:** Do a read-only audit of the doc's Part A against main. Produce one table row per proposal with today, claim accuracy, gap, risks and an opinion. Name the minimum slop work for a first Grove. Write two docmgr docs and do not commit.

**Inferred user intent:** Decide which platform work Grove really needs and in what order, and correct the design doc where it misdescribes slop as it is today.

**Commit (code):** none (the brief said not to commit).

### What I did

- `docmgr doc add --ticket SLOP3-027 --doc-type reference --title "Diary: slop proposals audit"` created `reference/01-diary-slop-proposals-audit.md`.
- `docmgr doc add … --title "Audit: Grove's slop proposals against main"` created `reference/02-audit-grove-s-slop-proposals-against-main.md`.
- Read the design doc at lines 1–400, 400–729 and 1579–1720, and listed its headings with `grep -n '^## \|^### '`.
- `git rev-parse HEAD origin/main` printed `033edba84877656cee06478cebc44ff0763f5d63` for both.

### Why

- Knowing the doc's claims first meant I could check each one against code, instead of collecting code facts and matching them afterwards.

### What worked

- Both docmgr docs were created under the ticket's `reference/` folder.

### What didn't work

- `F=ttmp/2026/11/28/SLOP3-027*/sources/local/…; grep … $F` failed with `ugrep: warning: …SLOP3-027*/…: No such file or directory`, because the glob was not expanded inside the variable. Recovered by spelling out the full directory name.

### What I learned

- The doc claims (L35) that its statements about today were checked at HEAD on 27 Nov, so any mismatch I found is either a change since then or a miss on the doc's side. Both turned out to be misses: the relevant code predates 27 Nov.

### What was tricky to build

- N/A (reading only).

### What warrants a second pair of eyes

- N/A for this step.

### What should be done in the future

- N/A.

### Code review instructions

- Start with the design doc at L148–726.

### Technical details

- Ticket dir: `ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/`.

## Step 2: Survey eval, the verb table and the MCP door

I looked for an existing eval before reading the doc's design for one. `pkg/commands/eval.go` already defines an `eval` verb (P1, commit `9f454de`, 1 Nov), with the CLI `slop eval` and documentation in `pkg/doc/topics/02-cli-reference-guide.md:202-241`. That makes section 3's "Proposed" framing stale.

The MCP door's `tools/list` already filters verbs by `Callable`, so doc L721 ("lists every verb") is wrong.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Find what exists for eval and the doors.
**Inferred user intent:** Do not let the design rebuild what has already shipped.

### What I did

- Read `pkg/commands/eval.go` (whole file), `pkg/commands/commands.go`, `pkg/commands/env.go:1-120`, `cmd/slop/cmds/extra.go:160-240`, `pkg/doors/mcp/mcp.go` (whole), `pkg/verbs/verb.go:1-345` and `pkg/verbs/def.go:30-120,385-393`.
- `git log --format='%h %ad %s' -- pkg/commands/eval.go` and `git log -S'Name: "eval"'`: the earliest is `9f454de 2026-11-01 P1: stores, documents, files, snapshots, SQL policy, verbs and eval`.
- Read SLOP3-023's index and tasks (bench eval as transactions, all implementation tasks but Impl 7 done) and `web/bench/src/agent/sandbox.js` and `eval.js`.
- Grepped for limiters: only `pkg/doors/pages` (API mounts) has one.

### Why

- The brief named eval doors as likely prior art.

### What worked

- Found the verb, its doors, its `authz.Program` action and its in-process goja runtime.

### What didn't work

- `grep -rn 'evalVerbs' pkg cmd --include=*.go` failed in zsh with `(eval):1: no matches found: --include=*.go`. Recovered by quoting: `--include='*.go'`.

### What I learned

- `eval` declares no `Effect`, so `Def.Verb()` makes it `read` (`def.go:94-98`), and `Tool()` sets `readOnlyHint` from that (`def.go:387`).
- `eval`'s read-only mode checks `Scope`, not `Effect` (`eval.go:80`).
- The bench's eval is a separate, browser-side QuickJS sandbox. It is not the server verb.

### What was tricky to build

- Telling apart three things called "eval": the server verb, the bench's browser sandbox, and the page `agent` capability's `eval` frontend tool (`pkg/doors/pages/agent/agent_test.go:137`). Only the first is what section 3 proposes.

### What warrants a second pair of eyes

- Whether `pending` accounts with a session can reach `POST /api/v1/eval`. `callable` lets `Scope: Read` verbs through for any non-guest kind (`verb.go:341`). I did not test it.

### What should be done in the future

- Fix `eval`'s `Effect` and its read-only check (both S).

### Code review instructions

- `pkg/commands/eval.go:25-33,80,110`, `pkg/verbs/def.go:94-98,385-393`, `pkg/doors/mcp/mcp.go:136-143`.

### Technical details

- MCP initialize advertises only `tools` (`mcp.go:129`). Resources would be new.

## Step 3: Tokens, access levels and principal resolution

I read the token code, the access checker and the two places a bearer token becomes a principal.

Most of the doc's 4.1 is right. It misses that a token can already mint more tokens, which can be non-expiring and are not tied to it. It also does not mention that resolution happens in two doors.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Check the delegate-token claims and find where delegates would plug in.
**Inferred user intent:** Size P2 and find its hidden costs.

### What I did

- Read the `tokens` table in `pkg/sysdb/migrations/001_init.sql` (the latest migration is `012_app_module_config.sql`), `pkg/identity/sessions.go:95-270`, `pkg/commands/people.go` (whole), `pkg/access/principal.go` and `pkg/access/check.go` (whole), and `pkg/authz/actions.go`.
- `grep -rn TokenBySecret` found two sites: `pkg/doors/web/web.go:48` and `pkg/doors/pages/apitoken.go:31`.
- Read `doc/design/slop-v3.md` §9.1 (agent token row: "capped by the token's `max_level` and store list"), §12.1–12.4 and the `delegates` table at line 1643.
- Listed every verb name with `grep -o 'Name: *"[a-z.]*"'`. There is no `store.fork`, `step.*`, `approve.*`, `js.*`, `token.rotate/narrow/delegate`.
- Listed non-store actions (`authz.Account|StoreCreate|Program|Platform`).

### Why

- Delegate limits have to reach every check, and every place that rebuilds a principal.

### What worked

- `level()` is already "max over sources, min over ceilings" (`check.go:167-224`), so a delegate cap fits as one more ceiling.

### What didn't work

- No failures observed.

### What I learned

- `token.new` called with a token keeps scopes ≤ its own but allows `days: 0` (no expiry) (`people.go:41-71`, `sessions.go:131-133`).
- `token.rm` can revoke any token of the same person (`people.go:84`).
- sysdb has an epoch for invalidating cached decisions (`sysdb.go:46-50`).

### What was tricky to build

- The doc's account-verb table names verbs that do not exist and misses ones that do (`sample.run`, `billing.*`, `import.folder`). A deny-list is the wrong shape. I recommend default-deny with an allowlist.

### What warrants a second pair of eyes

- Whether hour-granularity expiry on existing tokens needs a CLI change everywhere `--days` is used.

### What should be done in the future

- Split P2 into P2a (narrow tokens) and P2b (trees and claims).

### Code review instructions

- `pkg/access/check.go:167-240`, `pkg/commands/people.go:41-90`, `pkg/doors/web/web.go:45-58`, `pkg/doors/pages/apitoken.go:17-53`.

### Technical details

- `ViaLabel` appends the token id (`principal.go:63-71`). The CLI's `X-Slop-Via: cli` is client-declared (`api.go:54-56`).

## Step 4: The actor's visitor, trusted modules and the platform module

I checked how `ctx.visitor` is built and every place a principal is rebuilt from it. This produced the audit's most serious finding.

Trusted modules (`actAs`) and `use('platform')` rebuild the caller with `PersonAs(person id)`. They keep at most the token's scopes, so a delegate's store and level limits would be dropped on those paths. The doc never mentions it.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Check section 5's claims and the confirmation mechanism of 4.7.
**Inferred user intent:** Make sure the "caller in the actor" and the delegate limits hold end to end.

### What I did

- Read `pkg/actor/actor.go:40-120,789-880` and `pkg/actor/manager.go:375-403`, and grepped every `via` assignment in `pkg/actor`.
- Read `pkg/doors/pages/actors.go:22-60`, `pkg/commands/actors.go:40-100`, `pkg/doors/actors/modules.go:1-230`, `pkg/doors/actors/platform.go`, the function list in `pkg/doors/actors/modsystem.go`, `pkg/verbs/confirm.go`, `pkg/commands/confirm.go`, `pkg/doors/pages/embed.go:120-160` and `pkg/doors/pages/views.go:152-175`.

### Why

- Section 5.2 proposes filling the visitor "where the doors build it". I wanted every builder, and every reverse path.

### What worked

- `VisitorOf` is the single place a principal becomes a visitor, so the `via` part is S.
- `embed` already refuses tokens, which covers delegates.

### What didn't work

- No failures observed.

### What I learned

- `actAs` sets `Kind=token` and `Scopes`, but no token id and no limits (`modules.go:188-210`).
- The platform module acts as `PersonAs(v.Payer)` with no token scopes at all (`platform.go:33-48`).
- Confirmations are keyed by person, view and argument hash, so an approval for a CLI or MCP call (empty view) matches any same-person call with the same arguments for 2 minutes.

### What was tricky to build

- The confirmation-on-govern rule lives only in `callVerb` (`modules.go:154-170`). The platform module calls `Verbs.Call` directly. Any new path that mints tokens through an app has to repeat the confirmation.

### What warrants a second pair of eyes

- The `actAs`/`platform` finding. Today it only drops token scopes and ignores them, respectively. With delegates it becomes a way around the store limits.

### What should be done in the future

- Carry the token id and limits in `Visitor`, and rebuild the principal with them in `actAs`/`platform`. Add host tests.

### Code review instructions

- `pkg/doors/actors/modules.go:150-210`, `pkg/doors/actors/platform.go:25-60`, `pkg/actor/manager.go:375-403`.

### Technical details

- The fields of `Visitor` marked `json:"-"` are `Payer`, `Scopes` and `View` (`actor.go:48-56`).

## Step 5: Manifest, app verbs, and jsverbs explicit-only verbs (overlay test)

I checked section 6's manifest claims and section 7.1's claim that jsverbs turns every public top-level function into a command.

The pinned go-go-goja only scans `__verb__` functions. I confirmed it by scanning Pinboard's real verb files through `appverbs.Scan` in an overlay test. Only `coll ls/query/insert` came out, so 7.1, the 6.3 rationale and the 6.6 regression test are wrong.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Verify 6.2–6.6 and 7.1.
**Inferred user intent:** Do not schedule work that is already done.

### What I did

- Read `pkg/apps/manifest.go:1-180` and `pkg/appverbs/appverbs.go:1-70,130-210,370-490`, and `pkg/commands/appverbs.go` (whole).
- `go list -m -f '{{.Dir}}' github.com/go-go-golems/go-go-goja` gave `…@v0.10.8-0.20261108231830-9d7ede7027c7`. Read `pkg/jsverbs/model.go:70-100` and `scan.go:395-470,625-650`.
- `git -C ~/code/wesen/go-go-golems/go-go-goja log --oneline -5 -- pkg/jsverbs` showed `833edd5 Require explicit jsverb command metadata` (2026-06-09; it removes 20 lines from `scan.go` and 2 from `model.go`).
- Overlay test `TestAuditPinboardScan`: `go test -overlay <scratch>/overlay.json ./pkg/appverbs -run TestAuditPinboardScan -v`.
- Peeked at PR #55: `git log origin/main..origin/task/slop3-024-types`, `git diff --stat … -- pkg cmd`, `gh pr view 55`, `git show …:pkg/actor/argschema.go`, and `…:pkg/apptypes/actor.d.ts` (it declares `Visitor`, guarded by `TestActorTypesDrift`).

### Why

- The doc's 7.1 has a concrete, testable claim (Pinboard's `coll condition` and `coll value`).

### What worked

- The overlay test printed 11 verbs: `board ask`, `board ask-json`, `board describe`, `board log`, `clip add/ls/rm/tag`, `coll insert/ls/query`. PASS in 0.017 s.

### What didn't work

- `git -C …/go-go-goja merge-base --is-ancestor 833edd5 9d7ede7027c7` failed with `fatal: Not a valid object name 9d7ede7027c7`, because the local clone lacks the pinned commit. Recovered by reading the module-cache source of the pinned version directly, which has no public-function path in `finalizeVerbs`, and by the scan test.

### What I learned

- The doc's "`app.verbs` returns `js` with every file it requires" only holds when the include globs also match those files. `app.verbs` does not follow `require()`.

### What was tricky to build

- Running a probe without changing the tree: `go test -overlay` with a JSON `Replace` map pointing at a test file in the scratchpad.

### What warrants a second pair of eyes

- The realm issue in 6.3. An app's API library loaded into the same goja runtime as the caller's code can reach the global `slop`, which a server app verb cannot do today.

### What should be done in the future

- Drop 7.1 and the 6.6 regression test, and update the P3 gate in §17.1.

### Code review instructions

- `pkg/appverbs/appverbs.go:133-176,410-486`, and go-go-goja `pkg/jsverbs/scan.go:411-433` at the pinned version.

### Technical details

- Overlay files: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/overlay/{scan_audit_test.go,overlay.json}`.

## Step 6: Probe eval's read-only mode and its MCP hint (overlay host test)

The code suggested that `eval --read-only` could be bypassed through `app.verb` (scope read, effect write), and that the MCP `eval` tool is marked read-only. I confirmed both with a host overlay test on the Pinboard fixture.

A read-only eval added a clip, `clip ls` showed it, and `eval`'s effect printed as `read` with `readOnlyHint=true`.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Turn a code-reading suspicion into evidence before putting it in the audit.
**Inferred user intent:** Make the audit's security findings dependable.

### What I did

- Wrote the overlay test `TestAuditEvalReadOnlyAppVerb` using `kitchen(t)` from `pkg/host/pinboard_verbs_test.go`. It does three things:
  1. Checks that a read-only `docs.set` fails with `permission_denied`.
  2. Runs `slop.app.verb({store:"kitchen", verb:"clip add", values:{url, title}})` in a read-only eval.
  3. Lists the clips, and prints `h.srv.Verbs.Get("eval")`'s effect and hint.
- `go test -overlay <scratch>/overlay-host.json ./pkg/host -run TestAuditEvalReadOnlyAppVerb -v`.

### Why

- It is a security claim, so it should rest on a run rather than on reading.

### What worked

- Output:
  - `read-only eval via app.verb returned: map[logs:[] result:map[output:glaze result:map[id:clip:t3fc19tcb8 kind:link]]]`
  - `clip ls afterwards: … title:written by a read-only eval url:https://example.com/ro …`
  - `eval effect=read readOnlyHint=true`
  - `PASS (0.32s)`

### What didn't work

- My first draft referenced `h.verbs`, but the harness has no such field (`harness_test.go:32-40`). I changed it to `h.srv.Verbs` (`pkg/host/host.go:52`) before running, so no compile error was recorded.

### What I learned

- The direct-write path is refused correctly. Only verbs that declare `Scope: Read` but write, of which `app.verb` is the only one, slip through.

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- Whether other indirect write paths exist inside eval, for example verbs whose effect is `stream` but which spend money, such as `sample.run`. That one has `Scope: Write`, so it is refused today.

### What should be done in the future

- Change the check to `v.Effect != verbs.EffectRead` and set `Effect: EffectWrite` on `eval`. Add this test for real.

### Code review instructions

- `pkg/commands/eval.go:80`, `pkg/commands/appverbs.go:116`, `pkg/verbs/def.go:94-98`.

### Technical details

- Overlay file: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/overlay/eval_audit_test.go`.

## Step 7: Write the audit

I wrote the audit as one table per section (3, 4, 5, 6, 7), followed by notes on 15 and 17 and the minimum-Grove answer. After writing, I re-checked a set of cited line numbers and corrected about a dozen that had drifted by a few lines.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Produce the deliverable with file:line citations and opinions labelled as such.
**Inferred user intent:** A document the platform track can plan from.

### What I did

- Wrote `reference/02-audit-grove-s-slop-proposals-against-main.md`, keeping and filling its frontmatter.
- Verified the citations with `sed -n <line>p` and `grep -n`, and fixed them with `sed -i`. Examples: `eval.go:89-92`, `:127-141`, `:144-171`, `extra.go:223-227`, `mcp.go:129`, `people.go:84`, `principal.go:63-71`, `appverbs.go:45`.

### Why

- Citations that are off by a few lines cost reviewers time.

### What worked

- Every section has a table with the requested columns. The minimum-Grove answer separates must-have, strongly-recommended and nice-to-have work.

### What didn't work

- No failures observed beyond the drifted line numbers, which I fixed.

### What I learned

- Grove G1 is reachable today with app verbs and MCP tools. The one missing piece for attribution is that the actor cannot see the calling token: `ctx.visitor.via` is S.

### What was tricky to build

- Sizing "narrow tokens". The column and ceiling work is small. The cost lies in the principal-rebuilding paths (`actAs`, `platform`) and the default-deny of account verbs.

### What warrants a second pair of eyes

- My recommendation to keep the verb name `eval` rather than `js.eval`, and the claim that an async wrapper is backward-compatible with existing synchronous programs. The second is reasoned from goja's job queue, not tested.

### What should be done in the future

- Correct the design doc: §3 (eval exists), 6.3 and 6.6, 7.1, 7.4's scope, 7.5, the §15 rows, and the P1/P3 descriptions in §17.1.

### Code review instructions

- Read the audit's Context section first, then the tables.

### Technical details

- No commits. The only files written are the two docs in `reference/`. The overlay probes live in the scratchpad.
