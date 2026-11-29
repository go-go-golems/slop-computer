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
      Note: P-3 schema, P-4 adoptNeeds, import moved/kept
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/lib/rules.js
      Note: P-2 reviewProblem/adoptProblems/independentReview, P-8 forward, P-9 brief filing
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/apps/grove/verbs/rec.js
      Note: P-5/P-6 per-kind rec add, positional rec ls
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/cmd/slop/cmds/root.go
      Note: P-14 groupHint and the --format hint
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
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-028/pkg/identity/pairing.go
      Note: P-11 NewPairCode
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
