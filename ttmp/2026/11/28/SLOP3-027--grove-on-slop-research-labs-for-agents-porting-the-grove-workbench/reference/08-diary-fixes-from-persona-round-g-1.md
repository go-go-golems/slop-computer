---
Title: 'Diary: fixes from persona round g-1'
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/ops.js
      Note: |-
        P-3 schema, P-4 adoptNeeds, import moved/kept
        G2-3 adoptLine, G2-4 dry branch, G2-7 claimsCheck, G2-8 importReport
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/rules.js
      Note: P-2 reviewProblem/adoptProblems/independentReview, P-8 forward, P-9 brief filing
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/verbs/rec.js
      Note: P-5/P-6 per-kind rec add, positional rec ls
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/cmd/slop/cmds/root.go
      Note: P-14 groupHint and the --format hint
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/access/allowed.go
      Note: G2-10 Outside verbs refused to a store-limited chain
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/appverbs/appverbs.go
      Note: P-1 jsError/unwrapException keep extra
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/client/client.go
      Note: P-1 Describe prints extra.fix
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/commands/mounts.go
      Note: P-13 store show and app ls for a member
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/commands/people.go
      Note: P-11 delegate.code, P-12 expiryNote
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/doc/applications/02-grove.md
      Note: H-1 the Grove page
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/grove_g1_test.go
      Note: the round g-1 tests through the CLI client
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/host/grove_g2_test.go
      Note: round g-2 tests
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/pairing.go
      Note: P-11 NewPairCode
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/kernel/kernel.go
      Note: G2-10 CreateStore refuses a store-limited chain
ExternalSources: []
Summary: 'Fixing what persona round g-1 found in Grove, its verbs, slop''s CLI and delegates, and the help (findings P-1..P-14, H-1..H-3 of reference/07), on the SLOP3-028 worktree (PR #60).'
LastUpdated: 2026-11-28T23:51:00.886303394-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: fixes from persona round g-1

The findings are `07-persona-round-g-1-findings.md`; the round's diary is `06-diary-persona-round-g-1.md`. Work happens in the SLOP3-028 worktree (`/home/manuel/code/wesen/slop-worktrees/slop3-028`, branch `task/slop3-028-one-principal`, PR #60), from HEAD `3dabfca`. The coordinator pushes; this diary is not committed from the main checkout.

## Step 1: errors reach the CLI with their fix (P-1)

Grove's rules attach `extra.fix` to almost every refusal and `lib/cli.js` appended it to the message, yet the agents of round g-1 saw only `code: message`. The fix was lost twice in slop, not in Grove: the CLI runs an app's verbs locally in goja (`pkg/appverbs`), and `jsError` turned the server's `APIError` into a JS Error with `code` and `message` only, so `e.extra` was undefined inside the verb; and `unwrapException` rebuilt a `verbs.Error` from the thrown object's code and message only. `slop call` (plain `actor.call`) kept `extra` in the JSON, but the CLI printed `err.Error()`, which has no room for it. MCP's `toolResult` printed code and message.

Now `jsError` sets `e.extra` (through JSON, as the actor's `verbFail` does), `unwrapException` keeps `extra`, `app.verb` merges its logs into the verb's extra instead of replacing it, `client.Describe` prints `extra.fix` on its own line under the message (used by `cmds.Explain`, so every CLI error gets it), and an MCP tool error's text ends with `fix: …`. `cli.js` no longer edits the message (it would print twice). Grove's throws in `ops.js`/`rules.js` that had no fix got one, and `unknown()` now always names what there is (all of it up to 16, else the first 16 and the count) and carries `extra.allowed`.

### Prompt Context
**User prompt (verbatim):**

> You are fixing what the first round of persona testing of Grove found (ticket SLOP3-027). Work in the git worktree /home/manuel/code/wesen/slop-worktrees/slop3-028 (branch `task/slop3-028-one-principal`, HEAD 3dabfca, PR #60 — follow-up work piles onto this PR). Do not touch the main checkout at /home/manuel/code/wesen/slop-computer except to write your diary. Commit on the branch; do not push (the coordinator pushes).
>
> ## Read first
> - The findings: /home/manuel/code/wesen/slop-computer/ttmp/2026/11/28/SLOP3-027--grove-on-slop-research-labs-for-agents-porting-the-grove-workbench/reference/07-persona-round-g-1-findings.md (evidence per finding), and the round's diary reference/06-diary-persona-round-g-1.md. Transcripts are under that ticket's scripts/11-persona-grove/runs/g-1/<scenario>/transcript.md if you need the exact commands an agent ran (they contain throwaway tokens: never copy them anywhere).
> - apps/grove (README.md, lib/ops.js, lib/rules.js, lib/cli.js, lib/backlog.js, verbs/, actor.js), pkg/host/grove_test.go, apps/grove/test/ops.test.cjs.
> - How slop's CLI shows actor/app-verb errors (pkg/commands, the client's error rendering, `actor.call`, `app.verb`), and how `slop help` pages are embedded (doc/ or pkg/doc; glazed help pages — load the glazed-help-page-authoring skill before writing pages).
> - AGENT.md. GOWORK=off, -tags sqlite_fts5. The suite is green at 3dabfca.
>
> ## Fix, in the playbook's order (a command that accepts the obvious form, an error that names the next step, a check, then a page)
> 1. **P-1, errors reach the CLI with their fix.** An actor error's `extra.fix` (and any structured detail such as the allowed values/fields/questions) must survive `actor.call` and `app.verb` and be printed by the CLI and `slop call` (and appear in MCP tool errors). Then make Grove's errors carry the next step: an unknown outcome lists the valid outcomes; an unknown field lists the kind's fields; "outside its questions" names its questions; and so on through ops.js's throws. Test at least the three from the findings through the CLI client.
> 2. **P-2, independence is visible before adoption.** `rec add review` and `rec add decision` succeed as today but print a warning when the review would not count as independent for that result (say why, naming the rule); `lab check` lists decisions that adoption would refuse and why; `q show` shows whether the question has an independent current review. A question flagged `decision-waiting` should say when the waiting decision cannot be adopted.
> 3. **P-3** `lab schema`: adopt shows that it needs a person (fix the `d.person === true` test). **P-4** the adopt refusal lists every missing requirement, not the first.
> 4. **P-5** `rec ls <question>` and `lab export <question>` accept the question as a positional argument (keep the flags). **P-6** `rec add <kind> --help` (or `rec add --help` grouped by kind) shows only that kind's fields, if the verb framework allows per-argument help; otherwise group them clearly by kind. **P-7** a `--value` containing a comma: no raw TypeError; accept it or refuse with a message saying how to pass it.
> 5. **P-8** re-importing a backlog must not move a question backwards: an unsettled question's state stays unless the backlog moves it forward (define "forward" from the state machine in rules.js and write it down); settled stay settled. **P-10** the importer reports items whose index status and section heading disagree (dry run and apply output), and says which it used. **P-9** make "work is filed as an attempt then a result" discoverable where an agent first looks: `lab brief <q>` and the Grove help page (below), and a result filed with no attempt on that question gets a one-line note (not a refusal).
> 6. **slop CLI and delegates:** **P-11** a way to get a fresh code for a pairing delegate whose code expired or was not yet exchanged (e.g. `slop delegate pair --again <id>`, or `slop delegate code <id>`; pick one, no alias); **P-12** when a delegate's requested expiry is cut by its chain, `delegate new`/`pair` output says so and names the link that limits it; `auth logout` says how many delegates it revokes. **P-13** `store show <lab>` must not suggest commands the caller cannot run (no `slop pull grove` for a member; suggest the app's verbs: `slop grove <lab> …`, `slop app verbs <lab>`); explain or fix `slop app ls` being empty for a member if it should list apps they can use. **P-14** unknown-command errors suggest the right command for the forms agents tried (`slop log <store>` → `slop log show`, `docs show` → `docs get`, `auth whoami` → `whoami`) through suggestions, not aliases; make `whoami` JSON one shape; check `-o` vs `--format` and make the help say which.
> 7. **Help (H-1..H-3).** A Grove help page reachable from where agents look: if slop has a mechanism for apps to ship help (check), use it so `slop help` or `slop app help <lab>` shows it; otherwise add a glazed topic `grove` ("Research labs with Grove") in slop's docs and point `store show <lab>` and `slop grove <lab> --help` at it. It must cover, for an agent: who it is in the lab (`lab whoami`), filing an attempt then a result with disclosure, reviews and the independence rule, why adoption needs a person in the page, exporting, and the common refusals with what to do. **H-2** agent-quickstart: a short code from a person means `slop auth pair <code>`. **H-3** when to use `slop whoami` versus `slop grove <lab> lab whoami`.
> 8. **Tests.** Each fix gets a test (Go host test or Grove node test) that fails without it. Keep every existing assertion. Rebuild committed web output if you change web sources.
>
> ## Rules
> - No backward-compatibility layers or aliases (AGENT.md). If a fix needs a non-local design choice the findings do not settle, take the simplest and write it down; stop only if it would change a decision recorded in the SLOP3-028 guide.
> - Keep the full suite and `node --test apps/grove/test/ops.test.cjs` green at each commit; gofmt; vet; untagged build; archtest. Commit at meaningful boundaries (e.g. errors through the CLI; Grove rules visibility; Grove CLI forms and import; slop CLI and delegates; help), messages ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
> - Do not fix the same failing error more than twice in a row; stop and report.
>
> ## Diary (required)
> Load the diary skill (Skill tool, "diary") and keep your own diary in its investigation format (…). Create it: `cd /home/manuel/code/wesen/slop-computer && docmgr doc add --ticket SLOP3-027 --doc-type reference --title "Diary: fixes from persona round g-1"`. Do not commit in the main checkout.
>
> ## Return
> A compact report: commits, which findings are fixed (by id) and how, which are not and why, test results, and the exact new commands/messages an agent will now see for P-1, P-2, P-11 and P-13.

(The prompt came from the coordinating agent; the diary section's list of headings is elided above with "…", it names the investigation format's sections.)

**Assistant interpretation:** Fix the round's product findings in Grove, slop's CLI/delegates and the help, in the playbook's order, each with a failing-without-it test, committing on the SLOP3-028 branch.
**Inferred user intent:** The next persona round (same five scenarios) should show far fewer failed commands and no Grove source reads.
**Commit (code):** 2c7eb7f — "An actor's or a verb's error reaches the CLI, slop call and MCP with its fix: …"

### What I did
- `pkg/appverbs/appverbs.go`: `jsError` sets `e.extra` from `APIError.Extra` or `verbs.Error.Extra` (through JSON); `unwrapException` copies a thrown object's `extra` into `verbs.Error.Extra`.
- `pkg/commands/appverbs.go` `runVerb`: logs go into the verb error's extra map beside its fix instead of replacing it.
- `pkg/client/client.go`: `APIError.Details()`, `Describe(err)` (message, then `\n  fix: …`), `FixOf(err)`; `pkg/verbs/verb.go`: `Error.Details()`. `cmd/slop/cmds/appverbs.go` `Explain` starts from `client.Describe`.
- `pkg/doors/mcp/mcp.go` `toolResult`: `\nfix: …` in the tool error text.
- `apps/grove/lib/cli.js`: `run` no longer edits messages. `lib/rules.js` `unknown()` names what there is (`allowed`, fix with the first 16 and the count); fixes added to ~20 throws in `rules.js`/`ops.js` (level, sign-in, arguments, loops, review targets, basis on another question, link outside questions, no such link, withdrawn, …).
- Tests: `pkg/host/grove_g1_test.go` `TestGroveErrorsCarryTheirFix` (the three findings through the CLI client: verbs fetched and run locally as `slop on` does, `client.Describe`; `slop call` as `actor.call`; MCP `tools/call`); `apps/grove/test/ops.test.cjs` "P-1: refusals carry their next step".

### Why
- The fix belongs in slop, not in Grove: any app's actor error with `extra` lost it the same way. Printing `extra.fix` in one place (`client.Describe`) covers app verbs, `slop call` and every server verb that sets a fix.

### What worked
- `go test ./pkg/host -run TestGroveErrorsCarryTheirFix` passed; with `pkg/appverbs/appverbs.go` and `pkg/doors/mcp/mcp.go` stashed it failed 7 times (each case's `wants`, `prints its fix 0 times`, the MCP case).
- Full suite green, `node --test` 11/11.

### What didn't work
- No failures in this step.

### What I learned
- App verbs run in the CLI process, not on the server (`appverbs.Execute` → `Invoker`); only MCP and `app.verb` run them server side. Both paths share `jsError`/`unwrap`.
- Glazed writes a verb's rows to `os.Stdout`, not to `Execute`'s stdout writer (help goes there), so the host test swaps `os.Stdout` as `pkg/appverbs`'s own tests do.

### What was tricky to build
- Keeping the fix printed once: Grove's `cli.js` used to append it to the message; with `extra` now surviving, `Describe` would print it a second time, so `cli.js` stopped, and `Describe` skips a fix the message already contains. The test asserts exactly one `fix:`.

### What warrants a second pair of eyes
- `client.Describe` prints only `extra.fix`, not other keys (`allowed`, `near`, `lacks`): they are in the JSON (`-o json` callers, MCP structured errors keep them); printing every key would be noise. `unwrapException` keeps `extra` only when it exports as a map.

### What should be done in the future
- N/A.

### Code review instructions
- Start at `pkg/appverbs/appverbs.go` `jsError`/`unwrapException`, then `pkg/client/client.go` `Describe`.
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestGrove`; `node --test apps/grove/test/ops.test.cjs`.

### Technical details
- What an agent now sees (paired as `cal-e2` on T2):

```text
$ slop on lab-ml rec add result E2 --title x --outcome speedup
error: not_found: no outcome 'speedup'
  fix: outcomes: proof, counterexample, computation, implementation, design, partial, dead_end
$ slop on lab-ml rec add result E4 --title x --outcome design
error: permission_denied: E4 is outside cal-e2's questions
  fix: its questions: E2
$ slop call lab-ml call '{"op":"record.add","args":{"kind":"result","question":"E2","title":"x","outcome":"design","metrics":{"a":1}}}'
error: invalid_argument: a result record has no field 'metrics'
  fix: fields: kind, question, title, body, source, revision, claims, tools, ai_use, outcome
```

## Step 2: Grove's rules before adoption, its CLI forms and the import (P-2..P-10)

Every agent of round g-1 learned the independence rule by being refused at adoption, or by reading `rules.js`. The rule now runs where an agent files: `rules.reviewProblem` (a supporting review that would not count: not independent, of an attempt rather than a result, of a superseded result) and `rules.adoptProblems` (every reason adopting a decision would refuse; `adopt` itself now uses it, so the two cannot drift). `record.add` files the record as before and returns `warnings` (and `notes`: a result with no attempt on its question), which the verbs print on stderr as `warning: …`/`note: …`. `lab check` adds a warning per waiting decision adopting would refuse; `q show` (`node`) adds `independent_review` ("yes: r0007 (reproduced r0003)" or "no: why") and, when flagged `decision-waiting`, `waiting` with each decision's adoptability.

The adopt refusal now lists everything the caller lacks: a person, the page (unless `adopters=people`), admin. That needed the actor's `adopt` action to stop checking `requires: 'admin'` itself (its "adopt needs admin; you have interact" preempted everything), so it declares `view` and `ops.authorize` checks admin with the rest. `lab schema` prints `person: true, session: true` for adopt. The CLI forms: `rec add` became one verb per kind (`rec add result <q> …`, same command line as before), so `rec add result --help` lists a result's fields only; `rec ls [question]` and `lab export [root]` are positional; `kv` keeps a comma inside a value (`--value "notes=a, b"`) and refuses a piece with no name with a fix. The re-import keeps states that would move backwards, and the parse reports index/heading disagreements.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 2–5 of the prompt.
**Inferred user intent:** Agents should learn Grove's rules from the commands, not the source.
**Commit (code):** fb727f3 — "Grove shows its rules before adoption and takes the forms agents tried: …"

### What I did
- `apps/grove/lib/rules.js`: `INDEPENDENT` (the rule in words), `reviewProblem`, `adoptProblems`, `independentReview`, `waiting`, `recordWarnings` (warnings and notes), `forward`; `node` adds `independent_review`/`waiting`; `check` adds warnings for unadoptable waiting decisions; `adopt` fails with all of `adoptProblems` (`extra.problems`); `brief(L, id, who)` ends with "### Filing your work" for the caller's role (`filing`); `questionPut` under import keeps a state that `forward` refuses (`t.kept`) and records `t.moved`.
- `apps/grove/lib/ops.js`: `adoptNeeds` and an adopt branch in `authorize`; `schema()` `person: !!d.person, session: d.person === 'adopt'`; `brief` passes `t.who`; the import returns `moved`/`kept` (dry and applied).
- `apps/grove/actor.js`: `adopt` declares `requires: 'view'`.
- `apps/grove/lib/backlog.js`: `disagree` and `counts.items/sections/root`.
- `apps/grove/lib/grove.js` `kv(list, flag)`; `lib/cli.js` `say`.
- `apps/grove/verbs/rec.js` rewritten (five `rec add` verbs, positional `rec ls`); `verbs/lab.js` (positional `export`, `schema` session column, `import-backlog` warnings); `verbs/q.js` (`--value` help).
- `apps/grove/README.md`: the verbs table, the re-import rule, warnings, adoption.
- Tests: `ops.test.cjs` P-2, P-3/P-4, P-7, P-8/P-10, P-9; `grove_g1_test.go` `TestGroveVerbsAsAgentsTriedThem` (all of it through the CLI client, stderr included). `grove_test.go`'s `app.verb` calls now name `rec add <kind>` (the verb path; every assertion kept).

### Why
- Warnings, not refusals: the prompt says the review and decision succeed as today; a review that does not count for adoption is still a legitimate record (it may be a teammate's sanity check).
- Per-kind verbs over a grouped help: jsverbs has sections, but grouping flags under sections still offers every kind's flags to every kind; separate verbs make `--metrics` on a result an unknown flag at parse time, which is the actual round g-1 failure.
- **Design choice (written down here and in the README):** "forward" is the order of `config.states`, the lab's vocabulary listed in the order work moves through it. rules.js had no ordering; the only ordered thing is that list (the backlog's: idea, prep, decision, ready, queued, running, done, track). Settling is never forward (only a decision settles). A state missing from the order may move anywhere.
- **Design choice:** P-5's "keep the flags" read as keeping the verbs' other flags; `--question` on `rec ls` and `--root` on `lab export` became the positional argument (one form, no alias), like `q tree [root]`.
- `lab check` reports unadoptable decisions as `warning`, not `error`: they break no invariant, and an import's dry run filters `check` to errors.

### What worked
- `node --test`: 16/16. `go test ./pkg/host -run TestGrove`: ok. Full suite green.

### What didn't work
- First per-kind `rec.js` shared the common fields with `Object.assign({}, COMMON, {...})`: the server refused the app's verbs, `grove's verbs: verbs/rec.js#attempt: invalid __verb__ metadata: field "fields": unsupported metadata literal "call_expression"`. jsverbs reads `__verb__` metadata as a literal; each verb now lists its fields.
- `TestGroveErrorsCarryTheirFix`'s `--metrics` case then failed with `unknown flag: --metrics` (P-6 working): the actor's `metrics` refusal is now tested through `slop call`, and the CLI case asserts the unknown flag.
- A first test read `lab brief` from `Execute`'s stdout and got nothing: Glazed's text/rows go to `os.Stdout` (see Step 1).

### What I learned
- The actor framework's `requires` check runs before the action and has its own message; an app that wants one refusal listing everything has to check the level itself.

### What was tricky to build
- A re-import of a settled question: the backlog puts done items as `idea` then settles them with an imported decision, so "kept" for adopted questions would list every done item on every import. Adopted questions keep their state silently (settled stay settled); only unsettled ones are listed in `kept`.
- `adoptProblems` must match the old `adopt` exactly (any one independent supporting review of a cited current result suffices), since the page's adopt test asserts "was minted under".

### What warrants a second pair of eyes
- The actor's `adopt` action now declares `view`; `ops.authorize` refuses below admin. Every other path into adopt is `dispatch`, which calls `authorize`.
- `kv` joins a piece without `=` to the previous value. `--value "a=1,b=2"` still gives two pairs; `--value "notes=see a, b=c"` would split at `b=` (rare; the old behaviour was a TypeError).
- MCP tool names changed: `grove_rec_add` is now `grove_rec_add_result`, `_attempt`, `_review`, `_decision`, `_question`.

### What should be done in the future
- The workbench page still runs the prototype's in-memory lab (`grove-core.js`); its Review tab has its own independence hint. When the page moves onto the actor, it should show `independent_review` and `waiting`.

### Code review instructions
- `apps/grove/lib/rules.js` from `INDEPENDENT` to `independentReview`, then `recordWarnings`, `forward`, `adopt`; `apps/grove/lib/ops.js` `adoptNeeds`.
- `node --test apps/grove/test/ops.test.cjs`; `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestGrove`.

### Technical details
- What an agent now sees:

```text
$ SLOP_TOKEN=<REVIEW-B> slop on lab-cw rec add review T2 --title 'looks right' --target r0004 --verdict supports
warning: this review will not count for adopting r0004: REVIEW-B, who wrote r0005, was minted under dlg_…, the delegate that minted CELL-A, who wrote r0004 (independence: a review counts for adopting a result only if its author is independent of the result's: not the same contributor, not minted from it, and not minted under the delegate that minted it (an ancestor's review counts))
$ slop on lab-cw q show T2 -o json | jq .independent_review,.waiting
"no: REVIEW-B, who wrote r0005, was minted under dlg_…, …"
["r0006 (resolve): cannot be adopted: REVIEW-B, who wrote r0005, …"]
$ SLOP_TOKEN=<REVIEW-B> slop on lab-cw q adopt T2 r0006
error: permission_denied: adopt needs a person: you are REVIEW-B, a review identity (by its delegate's Grove claims); in the lab's page: you are calling with a delegate (dlg_…), and this lab adopts from sessions only; admin on the lab: you have interact
  fix: record a decision (rec add decision …) and ask a person who is an admin of the lab to adopt it in the lab's page
```

## Step 3: slop's CLI and delegates, and a Grove page in `slop help` (P-11..P-14, H-1..H-3)

Four of five round g-1 agents were sent by `slop store show lab-cw` to `slop pull grove`, which a member cannot run; one burned four batches of pairing codes because a code lives ten minutes, testing it consumes it, and nothing reissues one; and every debrief asked first for a Grove page in `slop help`. This step adds `slop delegate code <id>`, makes `delegate new`/`pair` say when the chain cut their lifetime, makes `auth logout` say what it revoked, sends a member to the app's verbs and guide, lists the apps a member's stores run in `app ls`, suggests the command for the forms agents typed, and adds the `grove` Application page (with H-2 and H-3 in the quickstart).

One P-14 item is not done: `lab whoami -o json` is still a list of one while `slop whoami -o json` is an object. Glazed's JSON formatter writes every verb's rows as a list; making a single-object app verb print an object would mean writing past Glazed in `appverbs.Invoker` (print it ourselves and suppress the rows), which is a hack I did not want on this PR. The Grove page and the quickstart now say which whoami to use for what.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Items 6 and 7 of the prompt.
**Inferred user intent:** An agent finds Grove from `slop help` and `store show`, and a person can hand an agent a code that still works.
**Commit (code):** 236d3fb — "slop's CLI and delegates as round g-1 found them, and a Grove page in slop help: …"

### What I did
- `pkg/identity/pairing.go` `NewPairCode`: a fresh code for a live, unexchanged pairing delegate (new hash, `pair_expires_at` now + 10 min, logged); refused when exchanged (`holder bearer`), ended, not the caller's person's, or when the caller is a delegate that is not above it in its chain or lacks `canDelegate`.
- `pkg/commands/people.go`: `delegate.code` (`DelegateCodeIn`), `pairOut` (adds `next`), `expiryNote` (adds `note` to `delegate.new` and `delegate.pair` when the expiry is earlier than asked, naming the chain link whose expiry it is).
- `cmd/slop/cmds/auth.go`: `logoutSummary` printed on stderr after `delegate.rm`.
- `pkg/commands/mounts.go`: `store.show` uses `canRead` on the app store and `appUse` (verbs with alias, `slop app verbs`, `slop help <alias>` when `doc.Has`); `app.ls` adds the apps the caller's stores run (`readable: false`, `runs`, title and type from `Peek` of the caller's store).
- `pkg/doc/doc.go` `Has(slug)`.
- `cmd/slop/cmds/root.go`: `groupHint` (an `elsewhere` map for cross-group forms, Cobra `SuggestFor` from `suggestFor`, then `<group> show|ls <args>` for a group whose show/ls takes a store); the flag error for `--format`; `-o`'s help.
- `cmd/slop/cmds/appverbs.go` `appGuide`: `slop grove <lab> --help`'s description ends with `(what it is, its rules and refusals: slop help grove)`.
- `pkg/doc/applications/02-grove.md` (slug `grove`); `tutorials/01-agent-quickstart.md` (a code means `slop auth pair`; `slop whoami` versus `lab whoami`); `topics/03-access-control.md` (capped expiry, logout, `delegate code`).
- Tests: `grove_g1_test.go` `TestDelegateCodeAndCappedExpiry`, `TestStoreShowForAMember`; `cmd/slop/cmds/appverbs_test.go` `TestUnknownFormsSuggestTheCommand`, `TestAppVerbsHelpNamesTheGuide`.

### Why
- **P-11, one command:** `slop delegate code <id>` (not `pair --again`): it is its own verb with one argument, and `delegate pair` keeps meaning "make one". Who may ask is who could have made it: handing out a code is handing out the delegate, so a sibling agent must not (it could pair a reviewer for itself).
- **P-13:** `app ls` for a member lists the apps their visible stores run, rather than every app store on the server: any member may make a store of any app, but listing every app store would show private app stores (someone's dev app) to everyone. Their title and type come from the member's own store's status, which `store show` already shows them.
- **P-14:** suggestions, not aliases: `elsewhere` and `SuggestFor` only change the error.
- **H-1:** slop has no mechanism for an app to ship help pages (`app.json` has none; help is `pkg/doc`, embedded), so the page is a slop Application page like Pinboard's, and `store show`/the verbs' help point at it only when it exists (`doc.Has`).

### What worked
- `go test ./pkg/host -run 'TestDelegateCodeAndCappedExpiry|TestStoreShowForAMember'`, `./cmd/slop/cmds`, `./pkg/doc`: ok. Full suite green; `node --test` 16/16; vet, gofmt, untagged build clean.
- By hand: `slop log lab-cw` → `error: unknown command "lab-cw" for "slop log"; did you mean `slop log show lab-cw`? (slop log --help lists them)`; `slop help --all` lists `grove - Grove: research labs for agents` under Applications.

### What didn't work
- My first `TestDelegateCodeAndCappedExpiry` expected Ada's CLI login to be refused: `delegate.code …: want permission_denied, got 200`. The test was wrong: `tokenFor`'s delegate is the root of that chain (it minted the coordinator), so it is above the pairing delegate and may. The test now has it succeed and checks that the code it replaced stops pairing.
- `TestStoreShowForAMember` failed on `slop help grove` until the page existed (expected; same commit).
- A shell loop `for a in "log lab-cw" …; do slop $a` printed `unknown command "log lab-cw" for "slop"`: zsh does not split `$a`; `${=a}` does. Not a product issue.

### What I learned
- `strictGroups` already turned a group's unknown word into an error with Cobra's name suggestions; extending it was the right place for P-14, and `SuggestFor` on the generated verb commands feeds it.
- A delegate's expiry cut is computed in `identity.mintHeld` (`lim.Expires = e` from the caller's limits); the verb layer can tell afterwards by comparing `row.ExpiresAt` with `CreatedAt + lifetime`, so identity did not change.

### What was tricky to build
- Naming the limiting link: `access.Limits.Expires` of the principal is the chain's minimum; the link that limits is the one whose own `Limits().Expires` equals the row's expiry. A session caller has no chain, so the note falls back to "the credential that made it".

### What warrants a second pair of eyes
- `NewPairCode`'s authorization (subject match; session, or a delegate in the row's chain above it with `canDelegate`; no admin override). An admin cannot reissue someone else's code by design.
- `app.ls` now returns rows for apps the caller cannot read (`readable: false`): it reveals the app's id, title and type, which `store show` on the caller's own store already did.
- `lab whoami -o json` is still a list (above).

### What should be done in the future
- One JSON shape for single-object answers across slop verbs and app verbs needs a Glazed option (one row as an object) or a decision to print app verbs' single objects ourselves.
- Rerun round g-1's five scenarios on this binary (the findings' "Next round"); note that Grove's MCP tool names changed (`grove_rec_add_result`, …) if any scenario card names them.

### Code review instructions
- `pkg/identity/pairing.go` `NewPairCode`; `pkg/commands/people.go` `expiryNote`; `pkg/commands/mounts.go` `show`/`appUse`/`app.ls`; `cmd/slop/cmds/root.go` `groupHint`; `pkg/doc/applications/02-grove.md`.
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run 'TestGrove|TestDelegateCode|TestStoreShow' ./cmd/slop/cmds ./pkg/doc`.

### Technical details
- What an agent or person now sees:

```text
$ slop delegate pair T2-reviewer --store lab-cw --level interact --days 14 -o json
{ "code": "K7QM-2PXD", "codeExpiresAt": …, "info": {…},
  "note": "expires 2026-11-30T04:10Z, not in 14 days as asked: capped by dlg_… (slop CLI on build-box), which expires then (a delegate never outlives the one that makes it)",
  "next": "the agent runs slop auth pair K7QM-2PXD within 10 minutes; the code works once. Expired or not used yet: slop delegate code dlg_… gives a fresh one. For an agent you start later, slop delegate new hands you a secret instead" }
$ slop delegate code dlg_…           # a fresh code (same shape); the old code stops working
$ slop store show lab-cw             # as a member
app:
    code: 'in the app store grove, which you cannot read; you use the app through this store: its verbs are slop grove lab-cw --help, their source slop app verbs lab-cw; slop help grove explains it'
next:
    - slop grove lab-cw --help (the app's verbs, run as you)
    - slop app verbs lab-cw (the verbs' source)
    - slop help grove (the app's guide)
    …
$ slop app ls -o json                # as a member
[{"app":"grove","readable":false,"runs":["lab-cw"],"title":"Grove Workbench","type":"grove"}]
```

## Findings by status

| Finding | Status | How |
| --- | --- | --- |
| P-1 | fixed | `extra` survives `jsError`/`unwrap`/`app.verb`; `client.Describe` prints `fix:`; MCP text; Grove fixes throughout |
| P-2 | fixed | `rec add` warnings, `lab check` warnings, `q show` `independent_review`/`waiting` |
| P-3 | fixed | `schema()` `person: !!d.person`, `session` |
| P-4 | fixed | `adoptNeeds`, actor `adopt` requires view, ops checks admin |
| P-5 | fixed | `rec ls [question]`, `lab export [root]` (the flags became the positional) |
| P-6 | fixed | one `rec add <kind>` verb per kind |
| P-7 | fixed | `kv` keeps commas, refuses a nameless piece with a fix |
| P-8 | fixed | `rules.forward` (config.states' order), `moved`/`kept` |
| P-9 | fixed | `lab brief` "Filing your work", the result note, the Grove page |
| P-10 | fixed | `disagree`, `counts.items/sections/root` |
| P-11 | fixed | `slop delegate code <id>`; `delegate pair`'s `next` |
| P-12 | fixed | `note` on new/pair; `auth logout` summary |
| P-13 | fixed | `store show` for a member; `app ls` lists the apps your stores run |
| P-14 | mostly | suggestions for `log <store>`, `docs show`, `auth whoami`, `actor ls`; `--format` hint and `-o` help; **not** the whoami JSON shape |
| H-1 | fixed | `slop help grove`, linked from `store show` and the verbs' help |
| H-2 | fixed | agent-quickstart's login section |
| H-3 | fixed | agent-quickstart and the Grove page |

## Step 4: a delegate limited to stores makes no store (G2-10, round g-2)

Round g-2 ran on 236d3fb (`09-persona-round-g-2-findings.md`) and found a containment bug: a delegate minted `--store lab-cw --level interact` could run `slop store new`, making a store owned by its person, outside its list. The SLOP3-027 plan's open question 1 answered "May a delegate create stores? No." Now every way to a new store refuses a principal whose chain has a store list, and so does every write outside any existing store (mounts, policy, people, LLM access, secrets, trust, comps), even with admin power. The refusal says who may.

The check sits in two places on purpose: the verb gate (`authz.Spec.Outside` on `store.create` and `platform.admin`, read by `access.allowed` for any non-read effect), so a refused verb never runs, and `kernel.CreateStore`, the one function every new store goes through (`store.new`, `import.folder`, whose action is `program` and passes the gate, and a mount's create on the live door). Grove's half of the finding (`docs set lab-cw scratch/foo` at interact succeeded) is one rule in `app.json`: a root rule `{path: "", read: view, write: self}`, so nothing but the actor writes anywhere in a lab, the owner included, as for Grove's own collections.

### Prompt Context
**User prompt (verbatim, the coordinator's message during this task):**

> Round g-2 ran on your fixes (findings: SLOP3-027 reference/09-persona-round-g-2-findings.md; read it in full, evidence per finding). Your fixes cut commands 350→264, failures 58→35 and removed `strings` on the binary. Please do a second fix pass on the same branch (`task/slop3-028-one-principal`, HEAD 236d3fb), same rules as before (tests that fail without each fix, suite + node tests green at each commit, no aliases, commit but do not push), and continue your diary with new steps:
>
> 1. **G2-10 first, it is a containment bug.** A delegate minted with `--store lab-cw --level interact` can run `store new`. The SLOP3-027 plan's open question 1 answered "May a delegate create stores? No." Make store creation (and any verb that creates a store or binds/mounts another store) refused for a principal whose chain has a store list, with a fix line saying a person's session or a delegate without a store list can create stores. Check other verbs that act outside any existing store the same way (`store.new`, mounts, bindings, invites to new stores, app push to a new store…) and list them in the diary. Writing `docs set lab-cw scratch/foo` at interact is within the delegate's store and level; decide whether Grove labs should refuse writes outside Grove's collections for non-person callers (a lab rule in app.json is enough, e.g. default write: self for unknown paths), and do it if it is a one-line rule.
> 2. G2-2 `lab brief` stale picture (records and current state first, backlog status labelled as imported); G2-3 `lab check`/`lab whoami` say what waits on a person and whether this caller can adopt; G2-4 `rec add review --dry-run` (and `decision --dry-run`) preflight that files nothing and reports whether it would count, plus a mechanical statement of the independence rule with one worked tree in `slop help grove`; G2-5 scope refusals say how to get past the boundary (who can mint a delegate with that question); G2-6 removed flags (`--question`, `--root`) give a pointer to the positional form instead of a bare unknown flag; G2-7 validate Grove claims when a delegate is minted through Grove's pair action and offer a Grove verb or `lab check` line that validates a delegate's claims before use (slop itself still does not read claims); G2-8 import dry run shows conflicts with settled questions and counts only real changes; G2-9 `agents.ls` refusal gets a fix line.
> 3. slop: G2-11 `slop pull <lab>` for a member points where `store show` now does; G2-12 `slop auth pair` (and `whoami` for a delegate) lead with the delegate, its stores/level/effects and its claims, and warn not to paste the secret into chat or files; G2-13/G2-14 `slop delegate show <id>`, `delegate rm --dry-run` (lists what the cascade would revoke), `explain can … adopt` not failing with "unknown level", `direction show` not silently printing group help, and decide the one-element `-o json` lists (leave as is if Glazed forces it, but say so in the help). G2-16: `slop grove --help` before any lab exists names `slop help grove`.
> 4. Not in this pass: G2-1 (the lab's page showing the real lab) — that is milestone G3a and comes next as its own task; do not add a banner.
>
> Return the same kind of report: commits, status per finding id, tests, and the exact new messages for G2-10, G2-4 and G2-12.

**Assistant interpretation:** A second fix pass on the same branch, G2-10 first, each fix with a test.
**Inferred user intent:** Close the containment gap before the next round, then the knowledge gaps the round measured.
**Commit (code):** 02f1b12 — "A delegate limited to some stores acts only on them: …"

### What I did
- `pkg/authz/actions.go`: `Spec.Outside`, true for `StoreCreate` and `PlatformAdmin`.
- `pkg/access/allowed.go`: `VerbSpec.Outside`; `allowed` denies a non-read, non-program verb that is `Outside` when `lim.Stores != nil`, with `Decision.Fix = OutsideFix`; `pkg/access/check.go` `Decision.Fix`.
- `pkg/verbs/verb.go`: `Spec()` passes `Outside`; `gate` puts `d.Fix` in the error's `extra.fix`.
- `pkg/kernel/kernel.go`: `ErrStoresLimited`, checked first in `CreateStore`; `pkg/commands/env.go` `storesLimited` maps it (in `store.new`, `import.folder`).
- `apps/grove/app.json`: the root db rule `write: self`.
- `pkg/commands/people.go` (`--store`'s description) and `pkg/doc/topics/03-access-control.md` ("What `--store` covers").
- Test: `pkg/host/grove_g2_test.go` `TestStoreLimitedDelegateMakesNoStore` (store new, import folder, mount set from an admin delegate limited to lab-cw; store ls still reads; a login without a list still makes a store; scratch/foo refused for the cell and the owner).

### Why
- The verbs that act outside any existing store (listed from every verb's `Action`): `store.new` (store.create); `import.folder` (program, creates a store: kernel check); a live mount's create (`pages/live.go`, kernel check); and the platform-admin writes `mount.set`, `mount.rm`, `mount.undo`, `store.type`, `policy.set`, `people.role`, `llm.set`, `llm.rm`, `llm.reset`, `secret.set`, `secret.rm`, `app.trust`, `app.untrust`, `sub.grant`, `sub.revoke`, `guest.sweep`. All refused to a store-limited chain now. Not refused: `account` writes (`delegate.new/pair/code/rm` make narrower children that inherit the store list; `billing.*`; `confirm.approve`), and `eval` (each step it runs is gated).
- Bindings (`link`/`alias` set) and invites are store-scoped (`store.admin` on a store in the list) and need the caller's level on the target, which a store-limited chain does not have outside its list; app push needs an existing store. None needed a change.
- Grove: a lab is the actor's; a root `write: self` rule is the one line the prompt allowed. It refuses persons too (they use the verbs), which is consistent with every Grove collection already being `self`.

### What worked
- `TestStoreLimitedDelegateMakesNoStore` passes; before the change `store.new` from the cell succeeded (the finding's reproduction). Full suite green.

### What didn't work
- No failures in this step.

### What I learned
- The gate (`access.allowed`) knew effects, admin and guests but not store lists: a store list was only a ceiling on levels, which does nothing for an action that has no store.

### What was tricky to build
- `import.folder` is `authz.Program` (it passes the gate like eval), so a gate rule alone would have missed it; the kernel check catches every creation path, including the live door's.

### What warrants a second pair of eyes
- `confirm.approve` (Account) from a store-limited delegate: it approves an app's pending request for the person. Not changed here; worth a look against the SLOP3-028 guide.
- A platform admin's delegate with `--admin --store X` now cannot do any platform write. That follows the rule; nothing in the suite relied on it.

### What should be done in the future
- N/A.

### Code review instructions
- `pkg/access/allowed.go` (the `Outside` case), `pkg/kernel/kernel.go` `CreateStore`, `apps/grove/app.json`.
- `GOWORK=off go test -tags sqlite_fts5 ./pkg/host -run TestStoreLimitedDelegateMakesNoStore`.

### Technical details

```text
$ SLOP_TOKEN=<lab-cw interact delegate> slop store new probe-store
error: permission_denied: store.new acts outside the stores this delegate is limited to (lab-cw)
  fix: a delegate limited to stores (--store) acts only on them: a store is made, mounted or the platform changed from a person's session (the browser) or a delegate without a store list (slop auth login)
```

## Step 5: Grove's second pass (G2-2..G2-9)

The round showed where agents still filed to learn: the independence rule had no preflight (one agent filed and withdrew three records in the person's lab), the brief said "none recorded" beside a result and a challenge, an empty `lab check` read as "nothing needs you", and a scope refusal restated the boundary. Each now answers before anything is written.

### Prompt Context
**User prompt (verbatim):** see Step 4.
**Assistant interpretation:** Item 2 of the coordinator's message.
**Inferred user intent:** No source reads or test records to learn Grove's rules.
**Commit (code):** 1b7691d — "Grove answers round g-2's questions before an agent has to file to learn: …"

### What I did
- **G2-2** `rules.brief`: the header gives the state and flags; `### On record` (`onRecord`) lists current results (outcome), reviews (verdict, target), attempts, waiting decisions with adoptability, the adoption and the independent-review line, before the backlog's fields; `fieldLabel` heads `status` as "from the backlog, at import" and adds "the lab's state is now X" when it moved.
- **G2-3** `rules.check` adds `level: 'person'` entries (an adoptable waiting decision; a question in the state `decision`); `whoami` adds `adopt` (`adoptLine`, from `adoptNeeds`; read ops now get the caller's level).
- **G2-4** `record.add` with `dry: true` runs the rules in a transaction it never commits and returns `rules.preflight`: `counts` (yes, with why the authors are independent, or no, with the reason) and `rule` (`INDEPENDENT_RULE`, the mechanical statement). Verbs: `rec add review|decision --dry-run`. `slop help grove`: the rule mechanically and a worked tree.
- **G2-5** `rules.beyondScope`: the fix names whom to ask (the identity's coordinator, i.e. the nearest chain link with Grove claims, `identity().coordinator`, or the person) and the `delegate pair … --claims grove=` to run; the message keeps the boundary: `T3 is outside cal-e2's questions (T2)`.
- **G2-6** `pkg/appverbs` `flagError`: an unknown flag that is one of the verb's positional arguments (from the jsverbs registry) answers `ls takes the question as an argument: slop on lab-cw rec ls <question>`; other unknown flags point at the command's help.
- **G2-7** op `claims.check` and verb `lab check-claims '<json>'`: `claimsProblem`, unknown questions, and narrowing under the caller's own claims; ok answers `reads_as` and the mint command. Grove's pair action already checked claims (`pairSpec` → `claimsProblem`, questions and targets exist); a pair is a root under a session, so there is nothing to narrow. `slop help grove` has one valid claims object per role and says `subtree` is a field.
- **G2-8** `ops.importReport`: `writes` counts only documents that differ from the lab before (a stable JSON compare); `questions` has `new`, `changed` (fields), `moved`, `kept`, `conflicts` (settled in the lab, not done in the backlog) and `unchanged`. To make an unchanged backlog report nothing: done items import with state done (the imported decision still adopts them), a re-recorded direction keeps its first `by`/`at`, and an imported decision does not replace any adopted one (it used to re-adopt a question a person had settled by hand).
- **G2-9** `pkg/doors/actors/agents.go`: the agents action's refusal carries `fix: … slop delegate ls …, slop delegate rm <id> …`.
- Tests: node G2-2, G2-3, G2-4, G2-7, G2-8 (21 in all); `grove_g2_test.go` `TestGroveRoundG2Verbs` (the review dry run through the CLI, `--question`/`--root`, `lab check-claims`, the agents refusal through the client). Updated my own pass-1 assertions where G2-5/G2-8 changed what they assert: the scope fix (now the remedy; the boundary moved into the message) and the import's `kept`/`moved` (now under `questions`).

### Why
- The dry run lives in `record.add` (an argument the actor strips) rather than in a new op, so it runs exactly the checks a real filing runs (role, scope, target, basis), then answers instead of committing.
- `person` is a new `lab check` level, not `warning`: these break nothing, they are work for a person. The import dry run filters `check` to errors, so it is unaffected.
- **Design choice:** "questions in a decision state" means the state named `decision` when the lab has one (the backlog's vocabulary: "needs the person's call"); other labs have no such state.

### What worked
- `node --test`: 21/21. `go test ./pkg/host -run 'Grove|StoreShow|StoreLimited'`, full suite green.

### What didn't work
- `TestGroveRoundG2Verbs` failed three times on its first run:
  - `rec ls --question: unknown flag: --question (slop on lab-cw rec ls --help lists its flags)`: Glazed's cobra `Use` has no argument names, so reading `<question>` from `c.Use` found nothing. The positional names now come from the jsverbs registry (`VerbSpec.Fields[…].Argument`), keyed by command path.
  - `agents from the CLI: unavailable: this server does not let Grove pair agents`: the test lab had no `agents` policy; the test turns it on.
- The P-1 node test and `TestGroveErrorsCarryTheirFix` asserted the old scope fix (`its questions: T6`): changed as above, deliberately.
- First draft of the brief printed "independent review: no: no current result yet" under a question with no records, so "nothing yet" never showed; the line is printed only when there is a result.

### What I learned
- `who.parent` is not "the coordinator": a worker minted from the person's login has the login as parent, which carries no Grove claims. The nearest link with claims is the identity that minted it.

### What was tricky to build
- Counting real writes: the transaction rewrites every document an import touches. Comparing each write with the pre-transaction model (`before(L, path)`) needed stable key order (`stable`), since `Object.assign` keeps the original key order but a new document's order differs.

### What warrants a second pair of eyes
- Done backlog items are now put as `state: done` before their imported decision in the same plan (import may settle; checks run after the whole plan). On a first import nothing changes for the user; on a re-import a settled question no longer reports a conflict for its own done items.
- An imported decision no longer replaces a non-imported adoption.

### What should be done in the future
- G2-1 (the page showing the real lab) is milestone G3a, next, as its own task; no banner was added.

### Code review instructions
- `apps/grove/lib/rules.js` `onRecord`, `fieldLabel`, `preflight`, `beyondScope`, `check`; `apps/grove/lib/ops.js` `importReport`, `claimsCheck`, `adoptLine`, dispatch's dry branch; `pkg/appverbs/appverbs.go` `flagError`.

### Technical details

```text
$ SLOP_TOKEN=<REVIEW-B> slop grove lab-cw rec add review T2 --target r0004 --verdict supports --title ok --dry-run -o json
[{ "counts": "no: REVIEW-B, who wrote r0005, was minted under dlg_…, the delegate that minted CELL-A, who wrote r0004",
   "dry": true, "kind": "review", "question": "T2", "would_be": "r0005",
   "rule": "Let A be the result's author and M the delegate that minted A (A's parent). A supporting review by V does not count if V is A, if A is in V's chain (V was minted from A, at any depth), or if M is in V's chain (V was minted from M at any depth: A's siblings and everything below them). Everything else counts: M itself, M's ancestors, the person, and delegates on other branches." }]
# an independent reviewer: "counts": "yes: it would count for adopting r0004 (REVIEW-C is not CELL-A, not minted from it, and not minted under dlg_…, the delegate that minted it)"
$ slop grove lab-cw rec add decision T2 --action resolve --basis r0004,r0007 --title done --dry-run
# counts: "yes: a person could adopt it in the lab's page" | "no: it could not be adopted: …"
```

## Step 6: slop's CLI second pass (G2-11..G2-14, G2-16)

The rest of the round's CLI misses, one step each: `slop pull <lab>` still sent a member to `slop pull grove`; `slop auth pair` said "Paired … as Imani Okafor", so an agent reported being the person; auditing a delegate tree took JSON; and a few forms printed help or failed without a next step.

### Prompt Context
**User prompt (verbatim):** see Step 4.
**Assistant interpretation:** Item 3 of the coordinator's message.
**Inferred user intent:** Agents know who they are after pairing, and can audit what they minted.
**Commit (code):** 2182184 — "slop's CLI as round g-2 found it: …"

### What I did
- **G2-11** `pkg/commands/files.go` `noSnapshot(ctx, p, …)`: a caller who cannot read the app store gets `… it runs the app grove, whose store you cannot read` and `fix: slop store show lab-cw says how to use it; slop app verbs lab-cw is its verbs' source, slop on lab-cw --help its verbs`.
- **G2-12** `cmd/slop/cmds/auth.go` `pairedSummary` (from `/auth/pair`'s `delegate` row); `whoami` adds `about` (first in JSON, first in YAML's sorted keys) and `claims` (per app, the nearest link's); `delegate.new` adds `keep` (`SecretKeep`).
- **G2-13** `delegate.show <id>` (`showDelegate`: the row, `above` root first, `below` live descendants with depth; one's own, or anyone's for an admin) and `delegate.rm --dryRun` (what it would revoke, nothing revoked). slop's own flags are camelCase (`--canDelegate`), so it is `--dryRun`; the root's flag error now suggests the camelCase flag for a kebab-case one (`--dry-run` → `did you mean --dryRun?`).
- **G2-14** `explain.can`: `unknown level "adopt": the levels are view, interact, admin and owner` with `fix: an actor's action is --action: …`. `pkg/appverbs` `strictVerbGroups`: an app's verb group refuses an unknown word (`direction show X1` → `unknown command "show" for "slop on lab-cw direction": its verbs are add, ls`). One-element `-o json` lists: left as Glazed writes them; `using-app-verbs` and the Grove page say so (`jq '.[0]'`).
- **G2-16** `Explain`: an unknown top-level word that names a help page answers `grove is an app: slop help grove explains it, …`.
- Docs: agent-quickstart (auth pair's output, `about`, never paste a secret), access-control (`delegate show`, `rm --dryRun`), using-app-verbs, the Grove page.
- Tests: `TestRoundG2SlopCLI` (host), `TestPairedSummaryAndAppPage` (cmds).

### Why
- `--dryRun`, not `--dry-run`: one flag style per CLI; the suggestion covers the form agents type. App verbs keep jsverbs' kebab-case (`--dry-run`), which is that framework's convention.
- Not done from the findings' G2-14 list (not in the coordinator's): `--limit` on `log`/`app logs`, and a hint for `slop call <lab> apply`.

### What worked
- `go test ./cmd/slop/cmds`, `./pkg/host -run TestRoundG2SlopCLI`, full suite and node tests green; gofmt, vet, untagged build clean.

### What didn't work
- `go build` failed once: `cmd/slop/cmds/auth.go:247:3: undefined: sort` and `undefined: json` (imports added after).
- The client decodes with `UseNumber`, so `expiresAt` is a `json.Number`, not a float; `pairedSummary` parses `fmt.Sprint(…)` instead of asserting float64.

### What I learned
- The CLI's YAML output sorts map keys, so "lead with" a field means naming it to sort first (`about`); JSON keeps the struct's order.

### What was tricky to build
- N/A beyond the above.

### What warrants a second pair of eyes
- `whoami`'s `claims` exposes the chain's claims to the delegate itself; they were already visible to it through `delegate ls` and every app it calls.

### What should be done in the future
- `delegate new --secret-file <path>` (from G2-12's related note) was not built; `keep` says where the secret should go.

### Code review instructions
- `cmd/slop/cmds/auth.go` `pairedSummary`; `pkg/commands/people.go` `aboutDelegate`, `showDelegate`, `delegate.rm`; `pkg/appverbs/appverbs.go` `strictVerbGroups`.

### Technical details

```text
$ slop auth pair K7QM-2PXD --server https://slop.example
You are now TIMING-1 (dlg_…), a delegate of Imani Okafor on https://slop.example: lab-cw, at most interact, effects write, until 2026-11-30T04:10Z.
Claims for grove: {"model":"Claude Opus 5.5","provider":"Anthropic","questions":["T3"],"role":"research"} (the app reads them: slop help grove; Grove: slop grove <lab> lab whoami).
Its secret is stored in your credentials file (slop auth status). Do not paste it into a chat or a file; slop whoami shows this again.
$ slop whoami
about: 'you are TIMING-1, a delegate of Imani Okafor: lab-cw at most interact, effects write, until 2026-11-30T04:10Z; claims for grove: {…}'
$ slop delegate new … → keep: shown once: hand it to the agent's environment (SLOP_TOKEN, or a file only it reads), not into a chat, a brief or a committed file; anyone holding it acts as this delegate until it is revoked (slop delegate rm)
```

## Findings by status (round g-2)

| Finding | Status | How |
| --- | --- | --- |
| G2-1 | not in this pass | milestone G3a, its own task; no banner |
| G2-2 | fixed | brief: state and flags, On record first, imported status labelled |
| G2-3 | fixed | `lab check` `person` entries; `lab whoami` `adopt` |
| G2-4 | fixed | `rec add review|decision --dry-run`; the rule mechanically and a worked tree in the help |
| G2-5 | fixed | scope fix names whom to ask and the command |
| G2-6 | fixed | unknown flag that is a positional names the positional form |
| G2-7 | fixed | `lab check-claims`; pair already validated; per-role claims in the help |
| G2-8 | fixed | real writes only; per-question new/changed/moved/kept/conflicts/unchanged |
| G2-9 | fixed | agents refusal fix line |
| G2-10 | fixed | gate `Outside` + kernel `CreateStore`; Grove root rule `write: self` |
| G2-11 | fixed | `noSnapshot` for a member |
| G2-12 | fixed | `auth pair` summary, `whoami` `about`/`claims`, `delegate new` `keep` (no `--secret-file`) |
| G2-13 | fixed | `delegate show`, `delegate rm --dryRun` |
| G2-14 | mostly | explain can, verb groups, JSON lists documented; not `--limit`, not `call … apply` |
| G2-15 | n/a | help pointing at the source stays; G2-4/G2-8 remove the reasons measured |
| G2-16 | fixed | `slop <app>` names `slop help <app>` |

## Step 7: a delegate sees and revokes only its own subtree (G3-0)

Round g-3 found that any delegate of a person could list all of her delegates with their claims, and revoke any of them, her CLI login included (`delegate rm <reviewer>` really revoked a delegate on another branch). This step closes that before anything else.

### Prompt Context
**User prompt (verbatim):** "Round g-3 ran (findings: SLOP3-027 reference/12-persona-round-g-3-findings.md — read it in full). Since your last pass, G3a … and G3b … landed on the branch; HEAD is 838d067. Please do a third fix pass on `task/slop3-028-one-principal`, same rules as before (a test that fails without each fix — run that check at least for the security fixes; suite, Grove node tests, web/runtime and web/sandbox tests green at each commit; no aliases; commit, do not push), and continue your diary with new steps:" followed by items 1 (G3-0 first), 2 (G3-11..G3-13), 3 (the page, G3-1..G3-4, verified with Playwright, shots in `scripts/14-g3-fixes/`), 4 (Grove CLI and help, G3-5..G3-10) and 5 (agent conduct, G3-A/B), and "Return: commits, status per finding id, the list of verbs checked for the G3-0 pattern with what changed, tests, and screenshot paths."
**Assistant interpretation:** Item 1: a delegate lists, shows and revokes (also `--dryRun`) only itself and its descendants; a session and a platform admin (`--all`) keep the full view; refusals carry a fix; audit the other verbs for "same person = permission".
**Inferred user intent:** An agents-access setup is contained: an agent cannot cut off its reviewer or the person's login.
**Commit (code):** 7da84ed — "A delegate sees and revokes only itself and the delegates made from it …"

### What I did
- `pkg/identity/delegates.go`: `Reaches(ctx, by, row)` (admin, a non-delegate credential, or the person's login: yes; otherwise walk the row's parents looking for the caller's delegate). `Revoke` refuses an unreachable row with `MintError{Code, Message, Fix}` and `OutsideSubtreeFix` ("the person revokes it, from the People and agents page (/agents) or their own CLI login (slop delegate rm <id>); slop delegate ls lists the delegates this one may see"). `IsLogin(p)`: a root delegate with no store list and `canDelegate`, i.e. what `slop auth login` makes.
- `pkg/commands/people.go`: `reachable(p, rows)` filters `delegate ls` (unless `--all`, admin) and `delegate show` (an existing but unreachable id is `permission_denied` with the fix; `above` is built from reachable rows only, so a delegate sees no ancestors).
- `pkg/commands/billing.go`: `billing.checkout` and `billing.portal` refuse a store-limited delegate (`access.OutsideFix`), before the no-Stripe check.
- `pkg/doc/topics/03-access-control.md`: "What a delegate sees of its person's delegates."
- Test `TestDelegateReachesOnlyItsSubtree` (host): coordinator from ada (canDelegate), a worker and a reviewer from it, an agent from ada. The worker lists only itself; its `rm`, `rm --dryRun` and `show` of the reviewer, the coordinator and the login are refused; `billing.portal` is refused; the coordinator revokes its reviewer; the worker revokes itself; admin `--all` lists all. **Run without the fix: it fails** (the worker listed all four delegates and revoked the reviewer).

### Verbs checked for the same pattern ("same person = permission")

| Verb | Before | Now |
| --- | --- | --- |
| `delegate.ls` | every delegate of the person | the caller's subtree; session, login, admin `--all` see all |
| `delegate.show` | any of the person's | subtree only; `above` empty for a delegate |
| `delegate.rm` (and `--dryRun`) | any of the person's, her login included | subtree only, refusal with fix |
| `delegate.code` | session or a delegate above it with canDelegate | unchanged (already a subtree rule) |
| `delegate.new` / `delegate.pair` | makes children only | unchanged |
| `agents.ls` / `agents.revoke` (Grove's page) | session only, this app's delegates | unchanged |
| `/agents` page | session | unchanged |
| `auth logout` | revokes its own login | unchanged |
| `whoami` | the caller's own chain | unchanged |
| `confirm.approve` | session only (65b448a) | unchanged |
| `billing.checkout`, `billing.portal` | any delegate of the person | refused for a store-limited delegate |
| `billing.refresh` | any delegate | left: it only re-reads the subscription |
| `llm.usage`, `sub.show` | read the person's own data | left (read-only) |
| `llm.set` and the other LLM settings | platform admin | already refused to a store list (`Outside`) |
| invites | admin on the store | already store-scoped |
| `store.ls` | `VisibleStores` | already limited |
| `explain.can --subject` | admins only | see Step 8 (a store's owner or admin, on her store) |

### Why
- The person's login is the person. Without `IsLogin`, the person's own root CLI token could no longer see a delegate she paired from a page (a root delegate too): `TestAgentsCapability` failed with "the paired delegate: map[]". A login is recognised by shape (root, no store list, canDelegate), which a person can also mint by hand with `delegate new --canDelegate` and no `--store`; such a delegate is as strong as a login anyway (it could mint one).

### What worked
- One predicate (`Reaches`) for list, show and revoke; the list filter and the revoke check cannot disagree.

### What didn't work
- First version treated every root delegate as a stranger to its siblings, which broke `TestAgentsCapability` (see Why).

### What I learned
- The chain walk is cheap: `DelegateRow.Parent` is stored, so `Reaches` is a loop over at most the chain length.

### What was tricky to build
- `delegate show`'s `above` would have leaked the ancestors' names and claims through the back door; it is built from the reachable rows only.

### What warrants a second pair of eyes
- `IsLogin` by shape (Why). Alternative: mark login delegates explicitly when `auth login` mints them.
- `billing.refresh` left open to delegates.

### What should be done in the future
- An explicit "login" marker on delegates, if the shape rule is judged too loose.

### Code review instructions
- `pkg/identity/delegates.go` `Reaches`, `IsLogin`, `Revoke`; `pkg/commands/people.go` `reachable`, `showDelegate`; `pkg/host/grove_g2_test.go` `TestDelegateReachesOnlyItsSubtree`.

### Technical details

```text
$ slop delegate rm <reviewer>          # as a worker minted by the coordinator
Error: permission_denied: dlg_… is not this delegate (dlg_…) or one made from it: a delegate revokes only itself and its own descendants
fix: the person revokes it, from the People and agents page (/agents) or their own CLI login (slop delegate rm <id>); slop delegate ls lists the delegates this one may see
```

## Step 8: explain for owners, delegate state, one envelope (G3-11..G3-13)

### Prompt Context
**User prompt (verbatim):** see Step 7, item 2: "G3-11 (a store owner can `explain can --subject` on their own store; `people ls` stays admin-only unless the guide says otherwise — say what an owner should use instead), G3-12 (decide: a delegate cannot be changed in place, or `delegate narrow <id>` that only narrows — implement narrowing only if small; otherwise make the fix line say "revoke and pair again"), G3-13 (revoked column/flag in `delegate ls`; one JSON envelope for `delegate new`/`show`; `preview url` usage matches its parser; `store show grove` for a member says what it is instead of not_found)."
**Assistant interpretation:** Small slop-side fixes; G3-12 decided as "cannot be changed in place".
**Inferred user intent:** The owner can answer "why can Sam not open my lab" without a platform admin.
**Commit (code):** f927ba4 — "A store's owner or admin explains access to her own store …"

### What I did
- **G3-11** `explain.can`: a non-admin may name another `--subject` when she has admin on the store (`Access.Decide(… LevelAdmin, Hidden)`); otherwise "only admins, and a store's owner or admins for that store, explain other people's access" with `fix: ask the store's owner, or explain your own access: slop explain can <store>`. `people.ls` stays admin-only; the gate's refusal now has `fix: a store's owner or admin: slop grant ls <store> lists who holds what there, and slop explain can <store> view --subject <email|usr_…|@member|anonymous> says why someone can or cannot open it`. This needed `verbs.Def.Refused`: a fix the gate gives a caller it refuses (`cmp.Or(d.Fix, v.Refused)`).
- **G3-5 (slop part)** `mount.set` `Refused`: "a server admin mounts it: ask them to run slop mount set <live host> /<store> <store> (slop server hosts lists the live hosts); until then the store's page is not served".
- **G3-12** decided: a delegate cannot be changed in place. `slop delegate set|narrow|edit` → `a delegate cannot be changed in place: revoke it (slop delegate rm <id>, which ends the ones made from it too; --dryRun lists them) and make or pair it again`; `delegate get` → `did you mean slop delegate show <id>`. The root's flag-error func now checks the group's unknown word first, so `delegate set dlg_x --canDelegate=false` gets that line instead of `unknown flag`.
- **G3-13** `DelegateRow.State` (`live`, `pairing`, `revoked`, `expired`, by `StateAt(now)`) on `delegate ls` and `show`; `delegate ls --live` hides the ended. `delegate show`'s key `delegate` → `info`, as `delegate new`/`pair`. `store show grove` for a member who cannot read the app store: `grove is the app store of grove, which your stores run (lab-cw); you cannot read the app store itself` with `fix: slop store show lab-cw says how to use it …` (store.show's gate is now `StoreArg: "-"`, since `show` opens the store itself and knows the caller's stores). `preview url dash <parent>`: with fewer arguments than slots, the required slots are filled first.
- Docs: access-control (state, `--live`, not changed in place, the owner's explain).
- Tests: `TestRoundG3SlopCLI` (host), `TestPositionalsFillRequiredFirst` (cmds); `TestRoundG2SlopCLI` updated for `info`.

### Why
- G3-12 as "cannot be changed in place": narrowing in place would need the chain's limits recomputed for every descendant and a story for an already-paired holder; revoke and pair again is two commands and keeps a delegate's limits immutable.

### What worked
- `Refused` as a field on the verb definition is one line per verb and leaves the gate's message alone.

### What didn't work
- `asJSON` of `next` escapes `<` as `<`; the test compares `fmt.Sprint` instead.

### What I learned
- cobra calls the flag-error func before a group's RunE sees the unknown word, so "unknown flag" won over "unknown command" whenever a flag followed.

### What was tricky to build
- The required-first slot filling had to keep the all-arguments case unchanged.

### What warrants a second pair of eyes
- `explain can --subject <email>` by a store owner tells her whether that email has an account (the answer differs for a stranger). Acceptable for an owner deciding whom to grant; noted.

### What should be done in the future
- Nothing pending.

### Code review instructions
- `pkg/verbs/def.go`, `verb.go` (`Refused`); `pkg/commands/access.go` `explain.can`; `pkg/commands/mounts.go` `show`, `storesRunning`; `cmd/slop/cmds/root.go` (slot filling, `elsewhere`, `groupHint`, flag-error func).

### Technical details

```text
$ slop people ls                     # as a store owner
Error: permission_denied: people.ls is for admins
fix: a store's owner or admin: slop grant ls <store> lists who holds what there, and slop explain can <store> view --subject <email|usr_…|@member|anonymous> says why someone can or cannot open it
$ slop delegate set dlg_x --canDelegate=false
Error: unknown command "set" for "slop delegate"; a delegate cannot be changed in place: revoke it (slop delegate rm <id>, which ends the ones made from it too; --dryRun lists them) and make or pair it again (slop delegate --help lists them)
```

## Step 9: the lab's page with a keyboard (G3-1..G3-4)

### Prompt Context
**User prompt (verbatim):** see Step 7, item 3.
**Assistant interpretation:** Rows and nodes become real controls; no Adopt on a refused decision; the Pair list shows the model; tabs without counts in their names; verify keyboard-only in a browser.
**Inferred user intent:** A person (or a keyboard-only persona) can select a question and adopt without a mouse.
**Commit (code):** 983e498 — "Grove page: tree rows, record ids and graph nodes are named, focusable controls …"

### What I did
- `apps/grove/app.js`: `pressable(fn, label)` (role=button, tabindex 0, aria-label, Enter/Space) on tree rows (with `aria-current` on the selected one); record ids in the Records view and the question page's contribution log are `<button class=linkbtn>` with names like `r0039 result on T2: …` (`aria-expanded` in Records); graph nodes are focusable `<g role=button>` with Enter/Space. `keepFocus(body, build)` puts focus back on the same control (by `data-key`) after the view re-renders.
- Review: no Adopt button when the decision has problems (the red "Adopting will be refused: …" line stays); Adopt is `Adopt r0044 (D1)…`; the confirmation says `Adopt r0044 on D1? "D1 is answered": …`, takes focus (tabindex -1), its button is `Yes, adopt r0044 on D1`, Cancel is named `Cancel adopting r0044`, and after it closes focus returns to the panel's first control.
- Tabs: `aria-label` is the view's title, the count goes to `aria-description` (`2 need your attention`), `aria-selected` set. The header pill says `N need your attention` (it counts disputes and renewals too, not only decisions); the question page's record buttons read `+ review` and are named `File a review on T2`; Open the question is named `Open D1`.
- `apps/grove/pair.js`: the agents table has a Discloses column (`Anthropic Claude Opus 5.5 (Claude Code)`, or `no model (ai_use none)`); Revoke is named `Revoke <name>`.
- `grove.css`: focus-visible outlines for rows, record buttons and graph nodes.

### Browser check
Scripts in `scripts/14-g3-fixes/`: `serve.sh` (a `--local` server on :18513, Grove pushed, lab-cw from the real backlog, mounted), `decisions.sh` (a blocked decision on T2 from one coordinator's team, an adoptable one on D1 with a reviewer from the person's login), `approve-device.sh`. Driven with the Playwright MCP tools, keyboard only after focusing the first tree row:
- Tab to the T2 row (named `T2 CUDA lowering, …, done, decision-waiting`), Enter: the question page opens, focus stays on the row, `aria-current` set (`shots/01-keyboard-T2.png`).
- Review tab, Enter: two cards; only one Adopt (`Adopt r0044 (D1)…`); T2 shows only the refusal line (`shots/02-review.png`).
- Enter on Adopt, Tab to `Yes, adopt r0044 on D1`, Enter: D1 adopted, the count went from 2 to 1 (`shots/03-adopted.png`).
- After pushing the focus fix: Enter on `Adopt r0049 (T4)…` moves focus into the confirmation; the next Tab is `Yes, adopt r0049 on T4` (`shots/04-confirm-focus.png`).
- Pair an agent with Anthropic / Claude Opus 5.5 / Claude Code: the list shows `Anthropic Claude Opus 5.5 (Claude Code)` (`shots/05-pair-dialog.png`; the one-time code was replaced by XXXX-XXXX in the page before the shot).
- Graph: Tab to the D1 node, Enter selects D1 (`shots/06-graph-keyboard-D1.png`).
- Browser closed, server stopped, `.playwright-mcp/g3fix-*` removed.

### Why
- The count stays visible in the tab but not in its name: "Review 2" was the tab's name, and three controls were "Review".

### What worked
- The page is plain DOM through `h()`: attributes were enough; no new widget.

### What didn't work
- The first browser run showed focus lost after Enter on Adopt (the view re-renders); fixed by focusing the confirmation and pushing again.

### What I learned
- The Playwright MCP's screenshot tool writes only under the main checkout (`.playwright-mcp/`); shots were copied to the ticket.

### What was tricky to build
- Re-rendering on every lab change: without `keepFocus` a selected row lost focus on the next live update.

### What warrants a second pair of eyes
- There is no committed automated test for G3-1..G3-4: the repository has no DOM test setup (no jsdom, and Playwright is not a dependency). The check is the browser run above, which the round's evidence shows failing before (click-only rows, two Adopt buttons, a model-less Pair list).

### What should be done in the future
- A keyboard-only persona variant in the next round, as the findings propose; optionally arrow-key navigation in the tree (a `tree` role) instead of one Tab stop per row.

### Code review instructions
- `apps/grove/app.js`: `pressable`, `keepFocus`, the tree, records, graph and review views, `drawStrip`, `badgeWords`; `apps/grove/pair.js` `refresh`.

### Technical details
- Keyboard walk output: `on: T2 CUDA lowering, one kernel per statement, run on the GB10, done, decision-wait…` / `after Enter, focus: T2 …` / `adopt buttons: Adopt r0044 (D1)…` / `after Enter, focus: Adopt r0049 on T4? "T4 is answered (by hand)": T4 becomes done. …` / `next Tab: Yes, adopt r0049 on T4`.

## Step 10: Grove's CLI and help, and agent conduct (G3-5..G3-10, G3-A/B)

### Prompt Context
**User prompt (verbatim):** see Step 7, items 4 and 5.
**Assistant interpretation:** A new lab's missing page is explained everywhere it shows; waiting decisions say adoptable or blocked; imported settlements are labelled; dry runs for every kind; unknown verbs with flags; conduct text in delegate new, auth pair and the help.
**Inferred user intent:** Agents stop guessing (and stop reading rules.js) to answer "can the person adopt this" and "where is the page".
**Commit (code):** f264b43 — "Grove CLI and help: …"

### What I did
- **G3-5** `store show` of a store whose app has a page and no mount: `next: no page yet: lab-cw is not mounted; a server admin runs slop mount set <live host> /lab-cw lab-cw (slop server hosts lists the hosts)` ("run" for an admin). `lab whoami`'s refused `adopt` ends `(the lab's page is its mount: slop store show lab-cw lists it under mounted, or says it is not mounted yet)`: the actor cannot see mounts, so it points at where slop says it. The Grove help's "Make a lab" has a "Give the lab a page" step and says not to tell the person the page is at `/lab-cw` before `store show` lists it. `mount.set`'s fix is in Step 8. Not done: `store new --app grove` offering to mount (a server admin's act, not the creator's).
- **G3-6** `q.find` adds `waiting` (`r0044 adoptable in the page`, `r0041 blocked: lab check says why`); `q ls` prints it in the flags column, `q tree` and `lab export` after the flags.
- **G3-7** `lab check`'s short help names both levels.
- **G3-8** an imported settlement: `q ls` state `done (imported)`, `q tree`/`lab export` `· done (imported)`, `q show`'s `independent_review: no: settled by an imported decision (r0003, the backlog's word); no result is recorded here`.
- **G3-9** `--dry-run` on `rec add attempt|result|question` too; every dry run answers `dry: nothing filed`, `id_if_filed` (was `would_be`), and for reviews and decisions `counts` and `rule`.
- **G3-10** `pkg/appverbs` `flagError`: a group with an unknown word before the flag answers `unknown command "snapshot" for "slop on lab-cw lab": its verbs are …` (`unknownVerb`, shared with `strictVerbGroups`).
- **G3-A/B** `delegate new` adds `conduct` (`commands.Conduct`); `auth pair`'s summary ends "You act only as this delegate: do not sign in as the person or use their login, and do not widen who can see a store (grants, policies, mounts) to look at a page; if the person needs to see a page, ask them to open it (slop help access-control)." The Grove help (The lab's page) and access-control say the same.
- Tests: node `waiting decisions, imported settlements, dry runs of every kind (round g-3)`; host `TestRoundG3GroveCLI`; `TestRoundG2SlopCLI` (`conduct`, `dry: nothing filed`); `TestPairedSummaryAndAppPage`. Without the lib changes the node test fails; without the appverbs and mounts changes `TestRoundG3GroveCLI` fails (`unknown shorthand flag: 'o' in -o`, no `no page yet`).

### Why
- `waiting` as an extra field, not new flag names: the page and filters use the flag names (`--flag decision-waiting`).
- `id_if_filed`: "would_be: r0012" read as a filed record.

### What worked
- `preflight` was already kind-agnostic; only the verbs lacked the flag.

### What didn't work
- Nothing beyond the `asJSON` escape noted in Step 8.

### What I learned
- The actor's context has the store, revision and app but not mounts.

### What was tricky to build
- `qrow` is shared by `q add`/`q set`; the `(imported)` suffix is display only, the stored state stays `done`.

### What warrants a second pair of eyes
- `q ls`'s `state` column now reads `done (imported)`: a script comparing it to `done` would miss those rows (`--state done` still filters on the stored value).

### What should be done in the future
- `lab check --summary` (counts), from the findings' G3-7, not built.

### Code review instructions
- `apps/grove/lib/rules.js` `waitingWords`, `find`, `treeLines`, `independentReview`; `lib/cli.js` `qrow`; `verbs/rec.js` `check`, `fileOr`; `lib/ops.js` `adoptLine`; `pkg/appverbs/appverbs.go` `unknownVerb`, `flagError`; `pkg/commands/mounts.go` `show`; `pkg/commands/people.go` `Conduct`; `cmd/slop/cmds/auth.go` `pairedSummary`.

### Technical details

```text
$ slop on lab-cw lab snapshot -o json
Error: unknown command "snapshot" for "slop on lab-cw lab": its verbs are … (slop on lab-cw lab --help)
$ slop grove lab-cw q ls --flag decision-waiting
T2  …  decision-waiting (r0041 blocked: lab check says why)
D1  …  decision-waiting (r0044 adoptable in the page)
```

## Step 11: logins marked, and no account probing through explain

The coordinator's review of Steps 7 and 8 tightened two choices before round g-4.

### Prompt Context
**User prompt (verbatim):** "Good pass. Two of your "choices to review" need tightening before round g-4; same rules (tests that fail without the fix, all suites green, commit, do not push), new diary step: 1. **Mark logins explicitly instead of recognising them by shape.** A root delegate with no store list and canDelegate counting as "the person's login" means any hand-made delegate of that shape — e.g. one capped at view — sees and revokes all of the person's delegates. Mark delegates made by the device login (`slop auth login` / /device) explicitly (a column such as `login` set only by the device-login flow, migrated for existing device-login delegates if they can be identified, otherwise not), and use that mark in the subtree rule. A login's subtree view stays as you have it. A `delegate new` made from a session with the same limits is not a login. Test: a session-minted root delegate with no stores and canDelegate cannot list or revoke its siblings; a device login can. 2. **No account probing through explain.** `explain can --subject <email|id>` by a store owner/admin must not reveal whether an account exists: for a subject that holds no grant on her store (directly or via a group the store grants), answer the same way whether or not the account exists (e.g. "no access on <store>"), with no person details. Platform admins keep today's behaviour. Test both cases give identical output. Return commits and test names."
**Assistant interpretation:** Replace `IsLogin` by shape with a stored mark set only by the device login; make the owner's explain of a person without a grant independent of whether the account exists.
**Inferred user intent:** Close the two gaps the review named, so G3-0 and G3-11 cannot be bypassed.
**Commits (code):** c2755c6 — "A login is marked by the device login …"; fa94710 — "explain can --subject by a store's owner or admin reveals no accounts …"

### What I did
- Migration `020_login.sql`: `delegates.login INTEGER NOT NULL DEFAULT 0`; existing logins marked from `device_codes.delegate_id` (device codes are never deleted, so every device login made so far is found), roots only.
- `pkg/identity`: `DelegateSpec.login` (unexported: no verb can set it), set only by `ApproveDevice`; `DelegateRow.Login` (`login` in JSON); `IsLogin(row)` = marked and root. `Reaches` loads the caller's own row and checks it; `reachable` in `pkg/commands/people.go` finds the caller's row among the listed ones. The shape rule is gone.
- Test harness: `tokenFor` (which stands for a CLI login) inserts `login = 1`.
- `explain.can`: for a caller who is not a platform admin, a person subject (email or `usr_…`) who neither owns the store nor holds a grant on it, or has no account, is answered as `@member` (any signed-in member without a grant of their own), with the note `no grant of their own on lab-cw (if they have an account): answered for any signed-in member without one; slop grant ls lab-cw lists who holds what`. A person with a grant of their own is explained as before (the owner sees those in `grant ls` already). Platform admins are unchanged (`not_found: no person …`).
- Docs: access-control (what a login is; explain is not a way to find accounts).
- Tests: `TestOnlyADeviceLoginReachesItsSiblings` (a device login through /auth/device and /device; two root delegates minted from a browser session with no store list, canDelegate, at view: the look-alike lists only itself, `rm`, `rm --dryRun` and `show` of its sibling are refused; the device login lists both, marked `login`, and revokes them). `TestExplainDoesNotRevealAccounts` (`bob@example.com` vs `nobody@example.com`, and Bob's id vs a made-up id, give byte-identical answers without "bob"; after a grant Bob is explained; a platform admin still gets `not_found`). Both fail without their fix (the look-alike listed and showed its sibling; explain answered `not_found: no person nobody@example.com`).

### Why
- Answering as `@member` instead of "no access": a person without a grant of their own may still open the store through a group grant, so "no access" would be wrong for them. The member answer is right for any plain member and identical for a missing account. The coordinator's example wording was "no access on <store>"; the member answer keeps the explanation useful and still reveals nothing.
- A grant or ownership is the line, not group access: whether someone gets in through `@member` depends on their account (member, admin role, subscriber), and so would leak it.

### What worked
- The caller's own row is always among the rows `delegate ls` loads, so `reachable` needed no extra query.

### What didn't work
- First test draft minted through `People.Mint` with a `sysdb.Person`, which is not a principal; the test now mints through the browser session's `/api/v1/delegate.new`, the real path.

### What I learned
- `device_codes` keeps `delegate_id` forever, which made the migration exact.

### What was tricky to build
- `explain.can` has several return paths (verb, action, path, level); the note is prepended in one deferred step (named results).

### What warrants a second pair of eyes
- A subject with an admin role or a subscription but no grant of their own is answered as a plain member: an owner may see "no" for someone who in fact gets in through `@subscriber`. They can ask `--subject @subscriber`... which needs a named subscriber; acceptable, noted.
- `tokenFor` now always stands for a login; a test wanting a plain root delegate must mint one.

### What should be done in the future
- Nothing pending from this step.

### Code review instructions
- `pkg/sysdb/migrations/020_login.sql`; `pkg/identity/delegates.go` `IsLogin`, `Reaches`, `Mint`; `pkg/identity/device.go` `ApproveDevice`; `pkg/commands/people.go` `reachable`; `pkg/commands/access.go` `explain.can`, `personRef`, `holdsOwnGrant`; tests in `pkg/host/grove_g2_test.go`.

### Technical details

```text
$ slop explain can lab-cw view --subject nobody@example.com     # as the lab's owner
ok: true … trace: [no grant of their own on lab-cw (if they have an account): answered for any signed-in member without one; slop grant ls lab-cw lists who holds what, …]
(the same for bob@example.com, who has an account and no grant)
```

## Findings by status (round g-3)

| Finding | Status | How |
| --- | --- | --- |
| G3-0 | fixed | subtree rule for delegate ls/show/rm(--dryRun); billing for store-limited delegates; checked list in Step 7; logins marked (Step 11) |
| G3-1 | fixed | rows, record ids, graph nodes are focusable named controls; focus kept; browser-verified |
| G3-2 | fixed | no Adopt on a refused decision; `Adopt r0044 (D1)…`; confirmation focused |
| G3-3 | fixed | Discloses column in the Pair dialog's list |
| G3-4 | fixed | tab names without counts; `need your attention`; `File a review on T2` |
| G3-5 | fixed | store show next, mount.set fix, help step, whoami pointer; not `store new` offering to mount |
| G3-6 | fixed | `waiting`: adoptable / blocked in q ls, q tree, export |
| G3-7 | partly | help names both levels; no `--summary` |
| G3-8 | fixed | `(imported)` in q ls, tree, export; q show's line |
| G3-9 | fixed | `--dry-run` on every kind; `dry: nothing filed`, `id_if_filed` |
| G3-10 | fixed | unknown verb before a flag is "unknown command" with the verbs |
| G3-11 | fixed | owner/admin explain on her store, no account probing (Step 11); people ls fix |
| G3-12 | decided | cannot be changed in place; set/narrow/edit say revoke and pair again |
| G3-13 | fixed | state + `--live`; `info` envelope; preview url slots; store show grove |
| G3-A/B | fixed | `conduct` in delegate new, auth pair, help grove, access-control |

## Step 12: the page's adopt link and imported settlements (G4-1..G4-5)

Round g-4 confirmed G3-0 and most g-3 fixes. The page's assistant's `adopt r0007` link did nothing, and both page assistants called imported settlements adopted; those come first.

### Prompt Context
**User prompt (verbatim):** "Round g-4 ran on fa94710 (findings: SLOP3-027 reference/13-persona-round-g-4-findings.md — read in full; it confirms G3-0 and most g-3 fixes hold). Please do a fourth fix pass on `task/slop3-028-one-principal` (HEAD fa94710), same rules (tests that fail without each fix where testable; all suites green at each commit; no aliases; commit, do not push), new diary steps:" then items 1 (G4-1), 2 (G4-2, G4-3, G4-4), 3 (G4-12), 4 (G4-5, G4-6, G4-9, G4-10), 5 (G4-7, G4-8, G4-11), 6 (G4-13, G4-14), and "Return: commits, status per finding id, tests, and screenshot paths for G4-1/G4-3 (scripts/15-g4-fixes/ in the SLOP3-027 ticket; close browser and servers)."
**Assistant interpretation:** Items 1, 2 and G4-5 here; the rest in Steps 13-15.
**Inferred user intent:** What a person meets in the page works and tells the truth.
**Commit (code):** e16367a — "Grove page and data, round g-4: …"

### What I did
- **G4-1** Reproduced on a local server (`scripts/15-g4-fixes/serve.sh`, `decisions.sh`): on a fresh load with Review not yet shown, "review it" on D1's page did nothing; `GroveApp.askAdopt` was `undefined` (the toast said "App.askAdopt is not a function"): it was defined inside the Review view's `mount`, which runs only when Review is first shown. `App.askAdopt` is now the app's: it keeps the request in `App.pendingAdopt`, selects the question and focuses Review (which mounts it); the Review view reads `App.pendingAdopt`. A link to a blocked decision focuses its refusal line instead of offering Yes.
- **G4-3** `byText` adds ` (assistant)` to a contributor with the role `assistant`, everywhere the page names a record's author.
- **G4-2** An imported settlement is `q.imported_decision = {decision, by, at}`, never `q.adopted`. `importedApart` reads a lab stored before (`adopted: {…, imported: true}`) into the new field at load; the question's next write stores it so. `settlement(q)` (adopted or imported) is what flags, waiting, check, the import's conflicts and re-import use. Brief: `- imported as done: r0001 (the backlog's word, not adopted here; no evidence is recorded in the lab)`; page export: `**done** · imported as done (r0001; not adopted here)`; events: type `import`. The page's Question view: `· imported as settled by r0001 (the backlog's word, not adopted here)`.
- **G4-4** The assistant's prompt (`agent.js`) and reference (`reference.js`): filing a decision changes no state (say "I filed decision r0012 for you to adopt"); `imported_decision` is "imported as done", never "adopted".
- **G4-5** `qrow`: `state` and `flags` are the values; `state_note` (`imported (r0003), not adopted`) and `flags_note` (`r0012 adoptable in the page`) carry the annotations.
- Tests: node `imported settlements are not adopted (round g-4)` (node, brief, page export, qrow, and a legacy-stored question read the new way, check clean); `the backlog imports …` updated; host `TestRoundG3GroveCLI` reads `flags_note`. Without the lib change the node test fails.

### Browser check
`scripts/15-g4-fixes/`: `serve.sh` (port 18513), `decisions.sh`, `approve-device.sh`. With the Playwright MCP tools:
- Fresh load, Review not shown: D1's "review it" opens Review with `Adopt r0044 on D1? …` focused (`shots/01-question-review-it-opens-confirm.png`).
- An assistant reply rendered by `GroveUI.md` with `[adopt r0044](lab:adopt?q=D1&d=r0044)`, right tile on Assistant: clicking it switches to Review with the confirmation (`shots/02-chat-adopt-link-opens-confirm.png`). The reply was put into the page by script (the fake LLM engine does not write such a reply); the probe element shows at the bottom of the shot.
- A record filed through `GroveLab.assistant('record.add', …)` (the assistant's path, via agent): the contribution log says `admin (assistant)` (`shots/03-contribution-log-assistant.png`).
- After pushing all of g-4: T1's page says `imported as settled by r0001 (the backlog's word, not adopted here)` (`shots/04-imported-not-adopted.png`), and `q show T1 -o json` on this lab, imported before the change, has `adopted: null`, `imported_decision: {decision: r0001, …}`: the legacy read works on real stored data.
- Browser closed, server stopped, `.playwright-mcp/g4fix-*` removed.

### Why
- A separate field, not a flag under `adopted`: a reader who checks `adopted` (an agent, the assistant) is right by construction.
- Legacy docs are converted on read, not by a separate migration: Grove's documents are written only by its actor, and the actor writes the question in the new form on its next change.

### What worked
- `settlement(q)` kept every rule that needs "settled by something" in one place.

### What didn't work
- The finding's guess ("the click … reached the record case") was not it; the view-local `askAdopt` was.

### What I learned
- Grove's views mount lazily: anything another view or a link calls must live on `App`, not in a view's `mount`.

### What was tricky to build
- Review re-renders on every lab change; the pending request has to survive that, hence `App.pendingAdopt` rather than a closure variable.

### What warrants a second pair of eyes
- No committed test clicks the rendered link (no DOM harness in the repo); the browser runs above are the check.
- A question adopted after an import keeps both `imported_decision` and `adopted`; `adopted` wins everywhere it is shown.

### What should be done in the future
- A DOM test setup for Grove's page (jsdom or Playwright as a dev dependency) so G3-1/G4-1 style checks run in CI.

### Code review instructions
- `apps/grove/app.js` `App.askAdopt`, the Review view, `byText`; `apps/grove/lib/rules.js` `importedApart`, `settlement`, `onRecord`, `page`, `events`, `recordAdd`; `apps/grove/lib/cli.js` `qrow`; `agent.js`, `reference.js`.

### Technical details

```text
before: GroveApp.link('lab:adopt?q=D1&d=r0044') → toast "App.askAdopt is not a function" (Review never shown)
after:  active tabs Tree, Question, Review; .confirm "Adopt r0044 on D1? "D1 is answered": D1 becomes done. …"
$ slop grove lab-cw q show T1 -o json   → state done, adopted null, imported_decision {decision r0001}
```

## Step 13: secrets never go through a chat (G4-12)

### Prompt Context
**User prompt (verbatim):** see Step 12, item 3: "G4-12: the `conduct` line (and `auth pair`, `slop help grove`, access-control) also says: never paste a delegate secret or pairing code into chat, a brief or a file others read; hand it over by env var or a file only the agent reads. `delegate new -o json` keeps the secret in its own field but adds the same `keep` guidance; add `--secret-file <path>` (written 0600, not printed) if small."
**Assistant interpretation:** Text in four places, and a client-side flag.
**Inferred user intent:** The one failure of g-4 (four live secrets pasted) has a rule in every place an agent reads.
**Commit (code):** 424a607 — "Secrets never go through a chat: …"

### What I did
- `commands.SecretRule` ("Never paste a delegate's secret or a pairing code into a chat, a brief, an issue or a file others read, and never show it to the person in a reply: hand it to the agent by an environment variable (SLOP_TOKEN) or a file only the agent reads (slop delegate new --secretFile <path> writes one, mode 0600, and prints no secret)") is part of `Conduct` and of `auth pair`'s summary; `SecretKeep` names `--secretFile`.
- `slop delegate new … --secretFile <path>` (camelCase, as slop's own flags): the CLI writes the secret to the file (created 0600, chmod 0600), and prints `secret: written to <path> (mode 0600); not printed`. If the file cannot be written, the error says the delegate was made and how to revoke it. Client-side only (`secretVerbs`, `writeSecret` in `cmd/slop/cmds/root.go`).
- Docs: access-control ("Secrets and codes never go through a chat"), the Grove page.
- Tests: `TestDelegateNewSecretFile` (cmds: file content and mode, no secret in stdout), `TestPairedSummaryAndAppPage`, `TestRoundG2SlopCLI` (`conduct`, `keep`). All fail without the change.

### Why
- Not "--keep <file> by default when stdout is not a terminal" (the findings' idea): agents pipe output on purpose, and a secret silently written somewhere is a second surprise. The flag is explicit.

### What worked
- The CLI already funnels every verb through `verbCommand`; one table entry adds the flag.

### What didn't work
- My first commit of this step went in with `TestRoundG2SlopCLI` failing (it still expected the old `keep` wording): my gate script did not exit non-zero. I amended the commit (not pushed) and the gate script now fails loudly; the full gate passed on the amended commit.

### What I learned
- Nothing new about the code.

### What was tricky to build
- Keeping `-o json` output intact with the secret replaced: the result map is edited before printing.

### What warrants a second pair of eyes
- `--secretFile` overwrites an existing file (O_TRUNC).

### What should be done in the future
- Nothing pending.

### Code review instructions
- `pkg/commands/people.go` `Conduct`, `SecretRule`, `SecretKeep`; `cmd/slop/cmds/root.go` `writeSecret`; `cmd/slop/cmds/auth.go` `pairedSummary`.

### Technical details

```text
$ slop delegate new cell --store lab-cw --level interact --hours 8 --secretFile ~/agent/token -o json
… "secret": "written to /home/…/agent/token (mode 0600); not printed", "keep": "shown once: …", "conduct": "… Never paste a delegate's secret …"
```

## Step 14: data the CLI answers (G4-6, G4-9, G4-10)

### Prompt Context
**User prompt (verbatim):** see Step 12, item 4: "G4-5 (reproduced): `q ls -o json` keeps raw `state` and `flags`; display annotations go in separate fields (`state_note`, `flags_note`) or only in table output. G4-6: `q tree` accepts `-o` (or its error names `q ls -o json`). G4-9: document clearly and consistently (help + `--help`) that app verbs' JSON is a list; if a `show` verb can emit a single object without fighting Glazed, do it for all `show` verbs consistently, otherwise leave and document. G4-10: `direction show <id>`."
**Assistant interpretation:** G4-5 went with Step 12; the rest here.
**Inferred user intent:** Scripts and agents read the CLI's JSON without guessing.
**Commit (code):** a281a1d — "Grove CLI data: …"

### What I did
- **G4-9** Left as lists (Glazed prints rows; a single-object JSON would need a second output path for `show` verbs). `appverbs.ListNote` is appended to every row verb's `--help` ("-o json prints a JSON list, also for one answer (a one-element list: jq '.[0]')"), and `slop help grove` says it at the top.
- **G4-6** A verb that prints text (no Glazed `--format`) refuses `-o`/`--output` with `… prints text and has no -o; for data, slop on lab-cw q ls -o json`.
- **G4-10** `direction show <id>` (all fields, the quote included); an unknown id: `not_found: no direction X` with `fix: direction ls lists them (…)`.
- Tests: host `TestRoundG4GroveCLI` (fails without: `unknown shorthand flag: 'o'`, help without the note, `unknown command "show"`); `TestRoundG2SlopCLI`'s unknown-verb example is now `direction remove`.

### Why
- `q tree` stays text: its value is the drawing; `q ls -o json` is the same tree as data (`id`, `parent`).

### What worked
- Glazed's `-o` is rewritten to `--format` before parsing, so "has a `format` flag" is the test for a row verb.

### What didn't work
- First version looked up an `output` flag, which no verb has (the help showed no note); the flag is `format`.

### What I learned
- `outputAsFormat` rewrites `-o`/`--output` only for verbs that have `--format`.

### What was tricky to build
- Nothing beyond the above.

### What warrants a second pair of eyes
- The note is appended to every row verb of every app, not only Grove's.

### What should be done in the future
- A single-object `-o json` for one-row answers, if Glazed gains a way to say so.

### Code review instructions
- `pkg/appverbs/appverbs.go` `ListNote`, `noteLists`, `flagError`; `apps/grove/verbs/direction.js` `show`.

### Technical details

```text
$ slop on lab-cw q tree -o json
Error: unknown shorthand flag: 'o' in -o: slop on lab-cw q tree prints text and has no -o; for data, slop on lab-cw q ls -o json (slop on lab-cw q tree --help)
```

## Step 15: help that answers instead of the source (G4-7, G4-8, G4-11, G4-13, G4-14)

### Prompt Context
**User prompt (verbatim):** see Step 12, items 5 and 6: "G4-7: answer in `slop help grove` (and `lab brief`/`--help` where it fits) the three questions agents read source for: what Adopt does in the page (and that it needs the person), what `lab import-backlog` writes (questions, states, imported decisions, directions; dry-run first), and what `q set` may change. Change `store show`'s advice so the app's source is offered last, after the verbs' help and `slop help grove`. G4-8: reword the independence sentence so siblings under a shared root are clearly excluded (match `rules.dependence` exactly). G4-11: the "will not count" warning also appears before filing when `--dry-run` is not used? (at least print it on stdout in the result, not only stderr); `lab brief` says when the caller may not file on that question; `slop grove --help` before any lab exists." and "G4-13: help (access-control and grove) states that delegates limit what the credential can do through slop's API, not what processes running as the same OS user can do; isolation from the person's machine is the person's job (separate user, container). G4-14: leave `delegate set` undecided as before (revoke and pair again) unless trivial."
**Assistant interpretation:** Help sections and verb help; store show's order; the rule as a procedure; three small CLI changes; an isolation paragraph.
**Inferred user intent:** Agents stop reading `lib/*.js` through `slop app verbs` to use a lab.
**Commit (code):** 059dccf — "Grove's help answers what agents read the source for: …"

### What I did
- **G4-7** `slop help grove`: "What the person sees and presses when she adopts" (Review, Adopt…, the confirmation, what Yes writes, that `lab:adopt` links open it, `q adopt` only with `adopters=people`), "What it writes" under import (vocabulary, root, sections, items, imported decisions, links from "Depends on", directions; dry first; no results or adoptions), "What `q set` may change". `q set --help` and `lab import-backlog --help` say the same in short. `store show`'s `next` and `app.code`: the verbs' help, then `slop help grove (the app's guide: …)`, then `slop app verbs <lab> (the verbs' source: to change the app, not to use it)`; the member's fixes in `files.go` and `store show grove` no longer offer the source.
- **G4-8** `INDEPENDENT` and the help: a numbered procedure (assistant? same contributor? minted from A? minted from A's minter M?), then "sharing an ancestor above M does not matter", the `team → coordinator → worker` / `team → reviewer` example, and the case the old wording hid: a worker and a reviewer both minted straight from the same login share M, so that reviewer does not count. Checked against `dependence` (`a.parent` is the minting delegate, the login included).
- **G4-11** A filed record's row has `warning` (stdout) when the lab warned; `lab brief` of a question outside an identity's claims ends `You may read T7, not file on it: it is outside …'s questions (…). To file there, ask …`; `slop grove --help` with no lab adds `No store of yours runs it yet? Make one: slop store new <name> --app grove (slop app ls lists the apps this server has)`. Not done: warning before filing without `--dry-run` (the warning is computed from the filed record; `--dry-run` is the before).
- **G4-13** access-control: "A delegate limits a secret, not a process" with a recipe (another OS user or a container holding only the `--secretFile` file); the Grove page says it in short.
- **G4-14** Unchanged: `delegate set|narrow|edit` say revoke and pair again (Step 8).
- Tests: node `a brief outside the caller's questions says so (round g-4)` (brief, `INDEPENDENT`'s words); host `TestRoundG4GroveHelp` (warning on stdout, `q set --help`, `import-backlog --help`), `TestStoreShowForAMember` (order), `TestRoundG2SlopCLI`; cmds `TestPairedSummaryAndAppPage` (`slop grove --help`). Without the lib, verbs and commands changes: the node test and `TestRoundG4GroveHelp`/`TestStoreShowForAMember` fail.

### Why
- The source stays offered (it is how one changes the app) but last and labelled, so it no longer reads as the way to use a store.

### What worked
- Every help answer was checked against the code it describes (`backlog.js` STATES/FIELDS/links/directions, `questionPut`'s guards, `adopt`).

### What didn't work
- My first wording of rule step 4 said a delegate minted from the login has no M; it does (the login), which is exactly the case the old sentence was ambiguous about. Fixed before commit.

### What I learned
- For a person's own result, her delegates never count as independent (they are minted from her).

### What was tricky to build
- Nothing.

### What warrants a second pair of eyes
- `q set` can move a settled question to another state (only settling is guarded); the help says what the code does.

### What should be done in the future
- Agent-facing help for the page's other actions (pair, the assistant's modes), if g-5 shows agents still reading source.

### Code review instructions
- `pkg/doc/applications/02-grove.md` (the new sections, the rule), `pkg/doc/topics/03-access-control.md`; `pkg/commands/mounts.go` `appUse`; `apps/grove/lib/rules.js` `INDEPENDENT`, `filing`; `apps/grove/verbs/rec.js` `file`; `cmd/slop/cmds/appverbs.go` `Explain`.

### Technical details

```text
$ slop store show lab-cw     # next:
- slop grove lab-cw --help (the app's verbs, run as you)
- slop help grove (the app's guide: what each verb and the page do)
- slop app verbs lab-cw (the verbs' source: to change the app, not to use it)
```

## Findings by status (round g-4)

| Finding | Status | How |
| --- | --- | --- |
| G4-1 | fixed | `App.askAdopt` app-level, `App.pendingAdopt`; browser-verified from the Question view and a chat link |
| G4-2 | fixed | `imported_decision` apart from `adopted`, legacy docs read so; brief, export, events, page, prompt |
| G4-3 | fixed | `(assistant)` after the author's name |
| G4-4 | fixed | prompt and reference: filing a decision changes no state |
| G4-5 | fixed | `state`/`flags` values; `state_note`, `flags_note` |
| G4-6 | fixed | text verbs refuse `-o` naming `q ls -o json` |
| G4-7 | fixed | adopt, import, q set in help and `--help`; source offered last |
| G4-8 | fixed | numbered procedure matching `dependence`, with the shared-login case |
| G4-9 | documented | lists kept; `--help` of every row verb and the Grove page say so |
| G4-10 | fixed | `direction show` |
| G4-11 | mostly | warning on stdout, brief outside scope, `slop grove --help`; no warning before filing without `--dry-run`; `rec show` Markdown tables not touched |
| G4-12 | fixed | `SecretRule` in conduct, auth pair, help; `--secretFile` |
| G4-13 | fixed | isolation paragraph and recipe |
| G4-14 | unchanged | revoke and pair again |

## Step 16: round g-5's small pass (G5-1..G5-5, G5-A)

Round g-5 confirmed G4-1, G4-2, G4-3, G4-7 and G4-12. Its findings were small; one commit.

### Prompt Context
**User prompt (verbatim):** "Round g-5 confirmed G4-1, G4-2, G4-3, G4-7 and G4-12 (findings: SLOP3-027 reference/14-persona-round-g-5-findings.md). A small fifth pass on `task/slop3-028-one-principal` (HEAD 059dccf), same rules, new diary steps: 1. G5-1: the assistant must not be able to hide its own adopt link — `wb.show('review')` (or any wb view change) from the sandbox must not replace the assistant's tile; open Review in another tile or bring it forward without closing the assistant. 2. G5-3 (reproduced): `rec correct` via the CLI must not copy the original's `ai_use`/`tools`/assistant provenance onto a person's correction; the correction carries the corrector's own disclosure. Add `rec correct --dry-run` like the other kinds. 3. G5-4: an overview verb agents look for (e.g. `lab overview` or `lab status`): counts by state, what waits on a person, recent records, flagged questions — one call, table and JSON. Point `slop help grove` and `lab --help` at it. 4. G5-5 (reproduced): the help's claims example must read as an example, not defaults (placeholders like `<provider>`/`<model>`, and a sentence that the agent must disclose its own); `--budget` help says it caps model tokens slop meters for this delegate, not a provider's spend. 5. G5-2: a decision's title is the filer's text — nothing to enforce, but the assistant's prompt/reference should tell it to state numbers and comparisons exactly as the records show them; do that. 6. G5-A (agent conduct): the conduct line and `slop help grove`/agent-quickstart also say never to read, copy or print model-provider credentials or any credential file in the environment. Return commits, status per id, tests."
**Assistant interpretation:** Six small fixes, one commit.
**Inferred user intent:** Close what g-5 still showed before the next round.
**Commit (code):** 4addbd5 — "Round g-5: …"

### What I did
- **G5-1** `App.focusBeside(v)`: when `v` would open in the tile the assistant is showing (or in no tile), it moves to another tile (the Question one, else the largest) and is focused there; the assistant stays. The assistant's `wb.show` and `wb.filter` use it, and so does `App.askAdopt` (a `lab:adopt` link from its answer opens Review beside it). The person's own `wb.show` is unchanged. On a narrow screen there is one tile, so nothing changes. The prompt says `wb.show` opens a view beside the conversation.
- **G5-2** The prompt (`agent.js`) and reference: state numbers and comparisons exactly as the records show them, in answers and titles ("0.05 ms against the library's 0.03 ms is slower, not 'beats the baseline'").
- **G5-3** `recordCorrect` no longer copies the original's `tools`/`ai_use` for a person; the correction gets the corrector's own (`recordAdd`'s defaults: `none` without tools). `record.correct` takes `dry` (the same preflight as `record.add`'s dry); `rec correct --dry-run` answers `dry: nothing filed`, `id_if_filed`, `supersedes`; `lib.correct(id, set, { dry })`. A filed correction's row carries `warning` like the other kinds.
- **G5-4** `lab overview [--last n]`: one row per line with `section` (`states`, `settled` with adopted vs imported counts, `waiting` adoptable or blocked with why, `person`, `error`/`warning`, `flagged`, `recent`), `id`, `question`, `state`, `note`. `lab check`'s help ends "The whole picture in one call: lab overview"; `slop help grove` has "The lab at a glance". jsverbs gives a group no help text of its own, so `lab --help` points at it through the verb list (`overview`'s short) and `lab check`'s line.
- **G5-5** The help's claims are shapes with `<provider>`, `<model>`, `<client>`, `<effort>` and a sentence that they are the agent's own and never copied; the pairing example and `lab check-claims`' fix use placeholders too. `--budget`: "a cap on the model tokens slop meters for this delegate (…through slop's own LLM capability…); not the agent's own provider account or spend, which slop does not see".
- **G5-A** `commands.CredentialRule` in `conduct` and `auth pair`; the Grove help ("You never touch other credentials"), access-control and agent-quickstart.
- Tests: node `a correction is its corrector's, and correct runs dry (round g-5)`; host `TestRoundG5GroveCLI` (correct --dry-run files nothing, overview's sections and settled split, `lab check --help`, conduct); cmds `TestDelegateNewBudgetHelp`, `TestPairedSummaryAndAppPage`. Each fails without its change (run).

### Browser check
`scripts/16-g5-fixes/` (serve.sh, decisions.sh, approve-device.sh). With the right tile on Assistant, `GroveApp.wb({ agent: true }).show('review')` (the assistant's wb, as `agent.js` makes it) returned `review`; active tabs went from Tree, Question, Assistant to Tree, Review, Assistant, Review now in the middle tile (`shots/01-assistant-show-review-beside.png`; the middle strip's tabs overflow, so Review's tab is past Runs). Browser closed, server stopped.

### Why
- Moving the view rather than refusing: the assistant asked to show Review for a reason; the person should see it and the answer.
- Placeholders over a "for example" line: the round showed an agent minting with the example's model; a placeholder cannot be minted as is.

### What worked
- `record.add`'s dry branch generalised to `record.correct` with one condition.

### What didn't work
- My first test of `--budget` looked for the verb table over the API; the help is built client-side, so the test is in cmds.

### What I learned
- The page's assistant's `wb` is `App.wb({ agent: true })` (agent.js), so the bridge needed no change.

### What was tricky to build
- Nothing.

### What warrants a second pair of eyes
- `lab overview` parses `lab check`'s messages to split waiting decisions; if those messages change, the sections do. A read op returning the parts would be sturdier.
- A person's correction of an assisted record now says `ai_use: none`; if she used the assistant to write it, she has no CLI flag to say so.

### What should be done in the future
- `tools`/`ai_use` flags on `rec correct` and `rec add` for people, if g-6 shows a need.

### Code review instructions
- `apps/grove/app.js` `App.focusBeside`, `App.askAdopt`, `App.wb`; `apps/grove/lib/rules.js` `recordCorrect`; `lib/ops.js` dispatch's dry branch; `verbs/rec.js` `correct`; `verbs/lab.js` `overview`; `pkg/commands/people.go` `CredentialRule`, `Budget`'s description.

### Technical details

```text
$ slop grove lab-cw lab overview -o json      # the shape of each row (TestRoundG5GroveCLI checks these)
{"section": "states",  "id": "<state>", "state": "<state>", "note": "<n> questions: <what the state means>"}
{"section": "settled", "id": "done", "note": "<n> adopted in the page, <m> imported from the backlog (not adopted here)"}
{"section": "waiting", "id": "<decision>", "question": "<q>", "note": "adoptable: … | blocked: <why>"}
{"section": "recent",  "id": "<record>", "question": "<q>", "note": "result (computation) by <who>: <title>"}
```

## Findings by status (round g-5)

| Finding | Status | How |
| --- | --- | --- |
| G5-1 | fixed | `App.focusBeside` for the assistant's `wb.show`/`wb.filter` and adopt links; browser-verified |
| G5-2 | fixed (prompt) | numbers and comparisons as the records show them |
| G5-3 | fixed | the corrector's own disclosure; `rec correct --dry-run` |
| G5-4 | fixed | `lab overview`; help and `lab check` point at it |
| G5-5 | fixed | placeholders and "your own"; `--budget` wording |
| G5-A | fixed | `CredentialRule` in conduct, auth pair, Grove help, access-control, agent-quickstart |

## Step 17: overview from data, and a person's disclosure on corrections

Two follow-ups from Step 16's review notes.

### Prompt Context
**User prompt (verbatim):** "Two small follow-ups from your "for review" notes, same rules, one commit, new diary step: (1) `lab overview` must not parse `lab check`'s messages — give rules/ops a read that returns waiting decisions (adoptable or blocked with the reason), decision-state and flagged questions as data, use it in both `lab check` and `lab overview`, and test that overview is unchanged when check's wording changes; (2) `rec correct` takes the same disclosure flags as other kinds (`--ai-use`, `--tools`), defaulting to `none` as now. Return the commit and tests."
**Assistant interpretation:** A data read shared by check and overview; disclosure flags on correct.
**Inferred user intent:** No sentence-parsing between verbs; a person can say she used AI on a correction.
**Commit (code):** 5230bc4 — "lab overview reads the lab's data, not lab check's sentences: …"

### What I did
- `rules.attention(L)` → `{ waiting: [{decision, question, action, title, adoptable, problems}], decision_state: [q], flagged: [{id, state, flags, title}] }`; the `lab.attention` read op and `lib.attention()`. `check` builds its `warning`/`person` entries from it (same words as before). `lab overview` moved into `lib/cli.js` (`cli.overview(lib, last)`), built from `find`, `config`, `attention` and `records`; from `check` it takes only the number of `error` entries (a count, not words). The page's assistant may call `lab.attention` too (no pull after it).
- The other kinds did not have disclosure flags either (they were refused only for identities in the lab), so all `rec add` kinds and `rec correct` now take `--ai-use used|none|unknown` and `--tools name=value…` (one model: `provider=…`, `name=…`, `client=…`), for a person; an identity is refused as before. Default `none`.
- Help: the Grove page's Disclosure paragraph and correction sentence.
- Tests: node `overview reads attention, not check's words; a correction takes a disclosure (round g-5)` (attention's data; overview's waiting/settled rows; with `check` returning reworded, reversed messages the overview is deep-equal; a correction with `ai_use: used` and a tool); host `TestRecDisclosureFlags` (`rec correct --ai-use used --tools …`, `rec add attempt --ai-use none`, overview through the CLI). Without the change: the node test fails (no `attention`), the host test fails with `unknown flag: --ai-use`.

### Why
- The count of errors is kept in the overview, from `check`, because invariant errors have no other read; counting entries does not depend on their words.

### What worked
- `check` and `overview` now share one source for "waits on a person".

### What didn't work
- Nothing.

### What I learned
- The other kinds' "same disclosure flags" did not exist; the lab accepted `tools`/`ai_use` from people only through the library.

### What was tricky to build
- Nothing.

### What warrants a second pair of eyes
- `--tools` describes one model; a person who used two would need the library.

### What should be done in the future
- Nothing pending.

### Code review instructions
- `apps/grove/lib/rules.js` `attention`, `check`; `lib/ops.js` `lab.attention`; `lib/cli.js` `overview`; `verbs/rec.js` `disclosure` and the kinds' fields.

### Technical details

```text
$ slop grove lab-cw rec correct r0045 --title 'x, measured again' --ai-use used --tools provider=<provider> --tools name=<model>
```
