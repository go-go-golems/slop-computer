---
Title: 'Diary: cli reviewer'
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:40:31.864931188-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: cli reviewer

## Goal

The chronological record of the CLI reviewer's pass over `cmd/slop` (without
`serve.go`), `pkg/commands`, `pkg/verbs`, `pkg/client`, `pkg/cliconfig` and
`pkg/appverbs`, for SLOP3-040. The review itself is
`reference/07-review-the-cli-verbs-the-client-and-app-verbs.md`.

## Step 1: Orientation, and reading the verb table and the CLI generator

I read the shared brief, then the machinery in the order a call flows: the
table (`pkg/verbs`), the commands that fill it (`pkg/commands/commands.go`,
`env.go`, `docs.go`), the CLI's generator (`cmd/slop/cmds/root.go`,
`output.go`, `extra.go`), and the HTTP door the CLI talks to
(`pkg/doors/api/api.go`) only as far as the trace of `slop docs set` needed.
The outcome is a working model of how one Go definition becomes a cobra
command, an HTTP route, an MCP tool and an `eval` function, and a first list
of suspects to verify by running the binary.

### Prompt Context

**User prompt (verbatim):** "You are the **CLI reviewer** for ticket SLOP3-040 in /home/manuel/code/wesen/slop-computer. First read the shared brief in full: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/sources/reviewer-brief.md`. It defines what to produce, the format, the diary requirement and the rules (most importantly: change nothing in the repository except your two files). Your area: `cmd/slop` (except `serve.go`, which the doors reviewer covers), `pkg/commands` (the server's verb implementations, about 6,100 lines), `pkg/verbs`, `pkg/client`, `pkg/cliconfig`, `pkg/appverbs` (about 13,000 lines of non-test Go in all). The help pages `pkg/doc/topics/02-cli-reference-guide.md`, `06-cli-configuration.md`, `41-using-app-verbs.md` and `pkg/doc/tutorials/04-app-verbs.md` describe the intended behavior; verify them. Questions to keep in mind (not a checklist; follow the evidence): The verb table: how is a verb defined once and exposed as a CLI command, an HTTP endpoint, an MCP tool and an `eval` function? Trace `slop docs set` from the cobra command through the client and the HTTP request to the verb's implementation. Naming: `pkg/verbs`, `pkg/commands`, `pkg/appverbs` and `cmd/slop/cmds/appverbs.go`. Would a newcomer know which is which? Is the split right? Glazed: how output, flags and help are wired; anything fighting the framework or duplicating it. App verbs (JavaScript verbs an app ships, run locally), the verb cache, aliases, remotes, `.slop.yml`: recent work (SLOP3-038) added migration code for an old `aliases.json`; there are no backwards-compatibility obligations, so flag that and any other compatibility code. Commands that duplicate each other (`slop call` vs `slop actor call`), hidden or rarely used commands, inconsistent flag names. If you run the CLI, set `XDG_CONFIG_HOME=$(mktemp -d)` first, as the brief says. Your files (they exist, with frontmatter; keep it): Review: `$T/reference/07-review-the-cli-verbs-the-client-and-app-verbs.md` Diary: `$T/reference/15-diary-cli-reviewer.md` where `$T` is the ticket directory above. Reply when done in at most 15 lines, as the brief says."

**Assistant interpretation:** Review my six packages as a newcomer: explain how they work (Part A), list verified findings in the brief's categories (Part B), say what a newcomer needs (Part C), verify four help pages against the code, keep this diary, and touch nothing else in the repository.

**Inferred user intent:** Material for an intern-facing design document and developer guide, and a to-do list of removals, fixes and refactors, with evidence strong enough to act on.

**Commit (code):** none (review only; the ticket owner commits these files). Revision reviewed: d16fc4965182a0e8dcb20efe71050eeaab9064c5.

### What I did
- Read `sources/reviewer-brief.md`, `sources/deadcode.txt`, `deadcode-with-tests.txt`, `staticcheck.txt` and the lines of `golangci-lint.txt` in my packages.
- Counted lines per file (`find … | xargs wc -l`): `cmd/slop` 3,380 (with `serve.go`), `pkg/commands` 6,113, `pkg/verbs` 1,185, `pkg/client` 1,153, `pkg/cliconfig` 331, `pkg/appverbs` 1,186.
- Read in full: `pkg/verbs/verb.go`, `def.go`, `confirm.go`, the head of `typescript.go`; `pkg/commands/commands.go`, `env.go`, `typed.go`, `confirm.go`, `docs.go`, `eval.go`, `appverbs.go`, the head of `actors.go`; `cmd/slop/main.go`, `cmds/root.go`, `output.go`, `extra.go`, `auth.go`, `config.go`, `remote.go`, `alias.go`, `appverbs.go`, `dev.go`, `types.go`, `evalworker.go`; `pkg/client/client.go`, `folder.go`, `dev.go`, the head of `types.go`; `pkg/cliconfig/cliconfig.go`; `pkg/appverbs/appverbs.go`, `remote.go`, `folder.go`; `pkg/doors/api/api.go` (for the trace); `pkg/host/host.go:161-205` (where the table is installed).

### Why
- The brief asks for a traced flow and for the relationship between the four exposures of a verb; reading the table first, then each door that reads it, is the shortest path to both.

### What worked
- The generator is small and readable: `addVerbCommands` (`cmd/slop/cmds/root.go:303`) and `verbCommand` (`:326`) turn every `verbs.Verb` into a cobra command with string flags, positional slots and `--json`.
- `verbs.Def[In, Out]` (`pkg/verbs/def.go:69`) derives arguments, JSON Schemas and a decoding `Run` from Go types; every one of the 96 verbs uses it.

### What didn't work
- `rg` is not installed here; `grep -rn … --include=*.go` failed once under zsh globbing (`(eval):1: no matches found: --include=*.go`) until I quoted the pattern (`--include='*.go'`).

### What I learned
- The CLI's verb list is not fetched from the server: `cmds.Root` calls `commands.Install(verbs.Default, nil)` (`root.go:37`), so the CLI binary links every server package to list verbs, and `slop verb <name>` exists for verbs newer than the binary.
- A store verb's access is decided twice: `Table.Call` decides the floor and puts a `Permit` in `Req` (`verb.go:268-285`), then nearly every `Run` calls `kernelEnv.open` (`env.go:114`), which calls `Kernel.Open` → `Access.Decide` again (`pkg/kernel/open.go:23`).
- `pkg/commands` says it holds "commands that no domain owns yet … and move on to their domains (PR 2)" (`commands.go:1-5`), but SLOP3-010 is complete with PR 2 checked.

### What was tricky to build
- Nothing was built. The tricky part of reading was the positional-slot logic in `verbCommand` (`root.go:361-401`): a positional given as a flag frees its slot, and with fewer words than slots the required ones fill first. It is correct as far as I traced it, but it is three rules layered after three agent sessions.

### What warrants a second pair of eyes
- Whether the double access decision can ever disagree (the floor decision with the verb's effect versus `open`'s decision with a level only): if it can, a write could pass `open` with a permit decided for another operation.

### What should be done in the future
- Verify by running: effects shown by `slop verbs`, the untyped-verb path, `fail()` double printing, flag naming (`--read-only`), the alias behaviour the tutorial describes.

### Code review instructions
- Start at `pkg/verbs/verb.go:259` (`Table.Call`) and `pkg/verbs/def.go:84` (`Def.Verb`), then `cmd/slop/cmds/root.go:326` (`verbCommand`), `pkg/client/client.go:260` (`Client.Call`), `pkg/doors/api/api.go:47` (`apiCall`), `pkg/commands/docs.go:58` (`docs.set`).

### Technical details
- Trace of `slop docs set notes t1 --data '{"a":1}'`: `main` → `cmds.Root().Execute` → generated `RunE` (`root.go:354`) builds `in` from `--json`, positionals, flags, `convert` (`root.go:496`) parses `--data` as JSON → `client.Resolve` (`client.go:116`) loads `.slop.yml` files and credentials → `Client.Call` → `Post("/api/v1/docs.set")` with `X-Slop-Via: cli` → `api.apiCall` (`api.go:47`) authenticates, reads JSON with `UseNumber` → `Table.Call` (`verb.go:259`): `Check` (gate, required args), `Access.Decide` on `store` → `Def.Verb`'s `Run` → `decodeArgs` into `DocsSetIn` (unknown fields refused) → `writeDocs` → `applyDocs` (`docs.go:147`): `e.open` (second decision), db rules per path, `s.Do(ctx, req.Permit, …)` → `{count, rev, versions}` → `{"result": …}` → `printOut` (`output.go:15`) as YAML.

## Step 2: Running the CLI against a throwaway server

I built the binary into my own temporary directory, started a `--local --test` server on a free port with a temporary data directory, logged in with `--local`, and rebuilt the tutorial's Tally app (plus one verb that throws) to exercise app verbs, aliases and the HTTP status of their errors. Most suspicions from step 1 were confirmed; two new bugs came out of trying flags in the order a person would type them.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Verify the claims of the four help pages and my own suspicions by running the CLI, isolated from `~/.config/slop`.
**Inferred user intent:** Findings labelled "verified" should have been run, not only read.
**Commit (code):** none.

### What I did
- `GOWORK=off go build -tags sqlite_fts5 -o /tmp/claude-1000/cli-review-PNFt/slop ./cmd/slop` (19 s).
- Every command ran with `XDG_CONFIG_HOME=$(mktemp -d …/xdg-XXXX)` and `SLOP_SERVER`, `SLOP_TOKEN`, `SLOP_CREDENTIALS`, `SLOP_CONFIG` unset.
- `slop serve --local --test --data …/data --listen 127.0.0.1:<free port> --admin-email admin@example.com --pidfile …/pid` (background), then `slop auth login --server http://slop.localhost:<port> --local admin@example.com` (output piped through a `sed` that masks delegate ids; no secret was printed or saved).
- `slop verbs -o json` and `slop verbs tools -o json` into files, summarized with `python3 -I`.
- Wrote `tally/` (app.json, sql/001_hits.sql, actor.js, verbs/tally.js with `counter add`, `counter ls` and `counter boom`, which throws a plain `Error`), then `slop store new tally`, `slop push ./tally --store tally`, `slop store new t1 --app tally --type tally`.
- Ran: `slop ty t1 counter ls` (no alias yet), `slop on t1 counter boom`, `slop app verb t1 "counter boom"`, raw `POST /api/v1/app.verb` and `actor.call` from Python (status codes only), `slop -o json on t1 …`, `slop -o json ty t1 …`, `slop eval --readOnly`, `slop verbs tools nosuch`, `slop remote add`, `slop alias add tyx store:t1`, `slop alias add ty --app tally`, `slop config show`, `slop remote ls`, `slop auth status`, `slop store show --json '{"id":"t1"}'`, `GET /api/v1/verbs`.

### Why
- The tutorial and the reference guide describe alias behaviour that SLOP3-038 changed; only running it settles which is current.

### What worked
- 96 verbs, every one typed (`schema: typed` for all); effects counted read 42, write 43, govern 9, program 2.
- The admin-only verb list in `02-cli-reference-guide.md:62-66` matches the verbs whose action is `PlatformAdmin` or `StoreRoot` exactly.
- Argument precedence (`--json`, then positionals, then flags) behaves as documented.

### What didn't work
- `slop verbs tools nosuch` printed the error twice: `no such verb: nosuch` then `error: no such verb: nosuch` (exit 1): `fail()` (`cmd/slop/cmds/root.go:580`) prints and returns.
- `slop eval --readOnly -e 'return 1'` → `error: unknown flag: --readOnly`; the flag is `--read-only` while the verb argument is `readOnly` and every other CLI flag is camelCase.
- `slop -o json on t1 counter ls` → `error: no store "-o" on http://slop.localhost:37439 …` (exit 1); `slop -o json ty t1 counter ls` → `error: none of your tally stores … is called "-o"`. With the flag after the store both work.
- `POST /api/v1/app.verb {"store":"t1","verb":"counter boom"}` → HTTP 500 `{"code":"app_error"}`: an app's own failure is reported as a server error.
- `slop ty t1 counter ls` without an alias did not fail as `04-app-verbs.md:319-320` says; it ran and printed `tally's verbs have the alias ty: slop alias add ty --app tally --remote http://slop.localhost:<port> …`.
- `slop store show --json '{"id":"t1"}'` → `invalid_argument: store.show needs store`, while `store.meta`, `store.rm`, `store.type`, `store.export` take `id`.

### What I learned
- The first login writes the default server into `credentials.json` (`"default"`), not into `config.yaml`; `slop config show` then shows no default at all, although every command uses it.
- A pinned alias's copy is `verbs/<server-key>/installed/<alias>@<digest>.json`, not `installed/pbx.json` as `41-using-app-verbs.md:150` shows.
- `confirm.approve`'s output schema is `oneOf[object, null]` (a pointer result), so `Verb.Tool` drops it for MCP (`def.go:380`); the same happens to every pointer or map result (`ref.ls`, `store.show`).

### What was tricky to build
- Making a server I could talk to without touching `~/.config/slop`: `--local` login needs the server's main host name (`slop.localhost:<port>`), not `127.0.0.1`; the server prints it on start.

### What warrants a second pair of eyes
- `Error.Status` (`pkg/verbs/verb.go:218`) maps every code it does not list to 500: `app_error`, `actor_error`, `confirmation_required`, `failed_precondition`, `already_exists` among them. Whether clients (the page runtime, MCP) depend on 500 for any of these.

### What should be done in the future
- Stop the server and remove the temporary directory when done (step 4).

### Code review instructions
- Reproduce: build as above, start the server, `slop auth login --local`, push the Tally app from `pkg/doc/tutorials/04-app-verbs.md`, then the commands listed under "What didn't work".

### Technical details
- Server: `slop serving on 127.0.0.1:37439`, main `http://slop.localhost:37439`.
- Effects from `slop verbs -o json`: `Counter({'write': 43, 'read': 42, 'govern': 9, 'program': 2})`.
- Raw statuses: `app.verb` boom → 500 `app_error`; `actor.call` count `{}` → 400 `invalid_argument`; `actor.call` nosuch → 404 `not_found`.

## Step 3: Cross-checks against the docs and the rest of `pkg/commands`, then the review

With the runtime evidence in hand I checked the remaining claims by reading: which verb lives in which file of `pkg/commands`, which actions need the admin role, where `confirm.approve` is called, which error codes exist and which `Error.Status` knows, how eval and MCP read the table, and what the design doc and SLOP3-010 promised. Then I wrote the review: Part A (packages, types, the five doors, the `docs set` trace, the CLI, server and token resolution, app verbs), 23 findings, the newcomer list and open questions.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Turn the evidence into the brief's format, labelling what was run and what was only read.
**Inferred user intent:** A review an intern can learn the area from and a maintainer can act on finding by finding.
**Commit (code):** none.

### What I did
- Listed every `verbs.Def` with its file (`grep -n 'Name: "' pkg/commands/*.go`) to map groups to files; extracted each verb's `Action` with `awk` and compared the admin-only set with `02-cli-reference-guide.md:62-66`.
- Counted error codes produced (`grep -rhoE 'Errf\("[a-z_]+"|Code: +"[a-z_]+"'`) and compared them with `pkg/verbs/verb.go:218-241`.
- `grep -rln 'confirm.approve' web apps pkg/doors` (only the auth door); `grep -rn '\.Example\b\|Example ='` (no command sets `Example`); the Glazed v1.4.3 templates in the module cache, to confirm `setupHelp`'s string replacements still match.
- Read `ttmp/2026/11/03/SLOP3-010-…/index.md` and `tasks.md` (complete, PR 2 checked) and `doc/design/slop-v3.md` §12.1.
- Counted round and ticket references in comments (135).
- Wrote `reference/07-review-the-cli-verbs-the-client-and-app-verbs.md`; then re-checked every `path:line` I cited with `grep -n` and corrected four (`root.go:378`, `root.go:524-528`, `auth.go:357`, `pkg/authz/actions.go:55-73`) and one count (six `migrateAliases` calls, not seven: my first grep also matched the definition).

### Why
- Several line numbers in my notes came from `cat -n` over two files at once, which offsets the second file; re-grepping before handing over was cheaper than a wrong reference in an intern's guide.

### What worked
- The admin-only list in the reference guide matched the code exactly; the guide's grammar sections (positionals, `--json`, precedence, exit status) are accurate.

### What didn't work
- My first awk extraction of actions printed a malformed line (`reading  (store)`) from an `access.Op{Name: "reading"}` literal in `mounts.go:492`, and the Python that read it failed with `ValueError: not enough values to unpack (expected 3, got 2)`; I skipped lines without three fields and reran.

### What I learned
- No store-scoped verb names its store argument wrongly: the only two with `StoreArg: "-"` (`invite.rm`, `store.show`) check in `Run`. I had suspected the `id`-named `store.*` verbs, but they set `StoreArg: "id"`.
- `slop call` was intended in the design as a short alias of `actor call` (`doc/design/slop-v3.md:1111`), so the duplication is deliberate; the finding is about the two meanings of `--json` and the special case in `pkg/verbs`.

### What was tricky to build
- Keeping "verified" honest: findings 4, 15, 17, 20, 23 and part of 2 are from reading only, and say so.

### What warrants a second pair of eyes
- Finding 2's suggested statuses: a client might branch on 500 for `confirmation_required` (open question in the review).
- Finding 17's claim that the two access decisions agree; I did not prove it.

### What should be done in the future
- The doors reviewer may want `GET /api/v1/verbs` (unauthenticated listing) and `app.tools` cost on every MCP `tools/list`; both are outside my area and not in my findings.

### Code review instructions
- Read the review's summary table, then findings 1, 2, 3, 7, 8 first (the ones with the most user impact or the clearest removal).

### Technical details
- Store-scoped verbs whose store is found in `Run`: `invite.rm`, `store.show`.
- Admin-role verbs (`PlatformAdmin`/`StoreRoot`): `app.follow`, `app.trust`, `app.untrust`, `guest.sweep`, `llm.ls|reset|rm|set`, `log.system`, `mount.rm|routes|set|undo`, `people.ls|role`, `policy.ls|set`, `secret.ls|rm|set`, `sql.exec|query`, `store.type`, `sub.grant|ls|revoke`.

## Step 4: Cleanup and hand-off

I stopped the server (`kill` of the PID from `--pidfile`; `ps` confirmed it stopped), removed `/tmp/claude-1000/cli-review-PNFt` (binary, data directory, temporary `XDG_CONFIG_HOME` with the test login, Tally app), and checked `git status --short`: only `.idea/` (pre-existing) and the ticket directory are untracked; I changed nothing else.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Leave no server, secret or file behind; reply in at most 15 lines.
**Inferred user intent:** Other reviewers share the tree and the machine.
**Commit (code):** none.

### What I did
- Stopped the server, deleted the temporary directory, ran `git status --short`.

### Why
- The brief: stop any server, keep temporary files out of the repository, never save secrets.

### What worked
- Nothing of mine remains outside my two files.

### What didn't work
- No failures observed.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- N/A.

### Code review instructions
- `git status --short` in the repository shows no change outside `ttmp/2026/12/05/SLOP3-040-…/`.

### Technical details
- The login used for testing was a `--local` login on a server whose data directory was deleted; its delegate no longer exists anywhere.
