---
Title: "Diary: authentication evidence"
Ticket: SLOP3-028
Status: active
Topics:
    - auth
    - authz
    - access
    - security
    - architecture
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T03:10:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: authentication evidence

This is the work log of the subagent that mapped authentication and identity storage for SLOP3-028. Its deliverable is `reference/02-evidence-authentication-and-identity-storage.md`, in this same ticket. I read code only and changed nothing under `pkg/`, `cmd/`, `apps/` or `web/`. I made no commits and ran no docmgr commands, as the brief asked. Throwaway scripts, a binary and a data directory live in the scratchpad at `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/authtrace/`.

## Step 1: Orient on the worktree and its branch-only changes

The first job was to fix the revision every citation refers to, and to learn which identity code differs from `origin/main`. The worktree is at `5f1253a` on `task/slop3-027-grove-workbench`. `c5c6658` (origin/main) is an ancestor. Only one branch commit touches the identity files: `9e707bf`, which adds `Principal.TokenName` and `ctx.visitor.via`.

### Prompt Context
**Coordinator's brief (verbatim, the goal):** "You are mapping one part of the slop-computer codebase for a design guide. Read-only on code: do NOT modify any file under pkg/, cmd/, apps/ or web/. You only write two files in the ticket (below)." … "Context: slop is a Go server where "stores" hold apps' data; people reach it through doors (browser pages, /api/v1 HTTP verbs, MCP, the CLI). We are writing an intern-oriented guide that proposes refactoring identity into one `Principal` with two primitives: grants (someone gets a level on a store from an issuer) and delegates (a holder acts as a subject, narrowed by limits; personal tokens become root delegates). Your area is **authentication and identity storage**: how a request becomes an `access.Principal`, and what is persisted."
The brief went on to six numbered questions: (1) Principal, (2) the sysdb schema, (3) pkg/identity, (4) every credential→Principal site, (5) share links, (6) one end-to-end trace. It also set the two output files and their frontmatter.
**Assistant interpretation:** Produce a dense, evidence-only reference of current behaviour with `file:line` for every claim, a short list of oddities, and a diary in investigation format.
**Inferred user intent:** The coordinator is writing an intern guide that proposes "one Principal, grants and delegates". They need a trustworthy map of today's identity code to argue from, including where it duplicates itself.
**Commit (code):** none (read-only task; no commits by instruction).

### What I did
- Loaded the `diary` skill and read `references/investigation-entry.md` and `references/evidence-levels.md`.
- `git log --oneline -3; git status` in the worktree. `ls pkg/access pkg/sysdb pkg/identity pkg/doors/*`. `wc -l` on the three core packages, about 1,960 lines.
- `git log --oneline c5c6658..HEAD -- pkg/sysdb pkg/identity pkg/access pkg/doors/web pkg/doors/api pkg/doors/mcp pkg/doors/pages/apitoken.go pkg/doors/auth` printed only `9e707bf`.
- `git diff c5c6658..HEAD --stat -- pkg/` and `git diff c5c6658..HEAD -- pkg/access/principal.go pkg/doors/web pkg/doors/pages/apitoken.go`.

### Why
- The brief asks that branch-only citations be marked, so the boundary had to be known before any citation was written.

### What worked
- The branch diff in identity is tiny: `TokenName` in `principal.go:25-27`, and the extra assignment at `web.go:56` and `apitoken.go:41`.

### What didn't work
- No failures in this step.

### What I learned
- `pkg/sysdb` holds only shared row shapes and migrations. The queries live in the domains: `identity.Accounts`, `registry.Registry` and others, all over one `*sysdb.DB`.

### What was tricky to build
- Nothing yet.

### What warrants a second pair of eyes
- N/A for orientation.

### What should be done in the future
- N/A.

### Code review instructions
- `git -C <worktree> log --oneline c5c6658..HEAD -- pkg/access pkg/identity pkg/sysdb pkg/doors/web pkg/doors/pages/apitoken.go` should list only `9e707bf`.

### Technical details
- Worktree: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/g27`, HEAD `5f1253a`, base `c5c6658`.

## Step 2: Read Principal, the schema and pkg/identity end to end

I read the core files whole, with `cat -n`, rather than grepping, because the report needs every field and table column. The struct, its methods, the twelve migrations and the eight identity files together give the full persisted picture. There is no separate visitor table (guests are `people` rows of kind guest), and tokens name no parent.

### Prompt Context
**Coordinator's brief:** see Step 1 (questions 1–3).
**Assistant interpretation:** Enumerate fields, kinds and methods; list each table's columns; explain sessions, tokens, device login, guests, flows, handoffs, OIDC and people.
**Inferred user intent:** An intern should be able to see what exists before reading the proposal.
**Commit (code):** none.

### What I did
- `cat -n pkg/access/principal.go pkg/access/check.go`
- `cat -n pkg/sysdb/sysdb.go pkg/sysdb/records.go`, then `001_init.sql` and `002`–`012` in a loop.
- `cat -n pkg/identity/{sessions,accounts_db,device,guests,people,flows,handoffs,oidc}.go` and `pkg/ids/*.go`.
- `grep -rn 'oidc_subject\|claimed_by\|created_ip\|from_guest'`, to see which columns are ever read.
- `grep -rn 'DELETE FROM \(device_codes\|sessions\|tokens\|handoffs\|links\)'`, to see whether anything sweeps identity rows.

### Why
- The schema and the Go types diverge: `sysdb.Person` omits `oidc_subject`, `created_ip` and `claimed_by`. Only reading both shows that.

### What worked
- Every table in the brief maps to one migration block. The column list is in report §2.1.

### What didn't work
- No failures. One near-miss came from reading several files in a single `cat -n`: the line numbers are cumulative across files. I re-derived per-file line numbers by subtracting each file's start offset, and I confirmed the ones I cite with `grep -n` (Step 6).

### What I learned
- `SessionBySecret` is host-bound (`sessions.go:70-72`), while `TokenBySecret` is not and writes `last_used_at` on every use (`sessions.go:210`).
- `SignInUser` keys people by email only. `oidc_subject` is written but never read (`people.go:73-79`).
- Expired sessions, tokens and device codes are never deleted. Only handoffs and login flows are pruned, and only opportunistically.
- `device_codes.token_plain` holds a live token secret in plaintext between approval and poll (`device.go:78-79,113`).

### What was tricky to build
- `PersonPrincipal` deliberately does not refuse disabled accounts (`principal.go:37-40`). The refusal lives in `web.Sessions.PersonAs` (`web.go:79-85`), so "who is refused" depends on which constructor a call site uses.

### What warrants a second pair of eyes
- The `Role()` doc comment says `""` for guests, but a guest person returns `"guest"` (`principal.go:77,89`). This is harmless today, but the proposal should decide what a guest's role is.

### What should be done in the future
- N/A for this read-only task (the proposals belong in the guide).

### Code review instructions
- Start at `pkg/access/principal.go:21-116`, `pkg/sysdb/migrations/001_init.sql:4-56,126-144`, and `pkg/identity/sessions.go:97-212`.

### Technical details
- Secret formats come from `pkg/ids/ids.go`: `Secret` is prefix plus 32 bytes of base64url, `New` is prefix plus hex, and `Hash` is SHA-256 hex, the only stored form.

## Step 3: Find every place a credential becomes a Principal

The brief asked for every site, with duplication noted, so I grepped for each constructor and each mutation instead of trusting the four files the brief named. The answer: five resolvers (two for bearer tokens, two for cookies, one for new guests), about ten `PersonAs` rebuild sites, and several doors that patch `Via` after the fact.

### Prompt Context
**Coordinator's brief:** see Step 1 (question 4).
**Assistant interpretation:** Grep `TokenBySecret`, `SessionBySecret`, `PersonAs`, `PersonPrincipal`, `KindToken`, `access.Principal{` and `.Via =`, and read each hit.
**Inferred user intent:** The refactor wants one resolution path, so the guide must count today's copies.
**Commit (code):** none.

### What I did
- `grep -rn 'TokenBySecret\|SessionBySecret\|PersonAs(\|PersonPrincipal(\|KindToken\b' --include='*.go' pkg cmd | grep -v _test.go`
- `grep -rn 'access.Principal{\|&Principal{\|\.Via = "\|p.Via = \|Via:  *"' --include='*.go' pkg cmd`
- `grep -rn 'Web.Principal(' --include='*.go' pkg`, which lists the consumers: api, mcp, auth, device, billing, and the handoff in pages.
- Read `pkg/doors/web/web.go`, `pkg/doors/api/api.go`, `pkg/doors/mcp/mcp.go`, `pkg/doors/pages/{apitoken,live,sitelinks,actors,registry,storesrpc,preview,embed,apichain}.go`, `pkg/doors/actors/{modules,platform}.go`, `pkg/actor/manager.go:370-433`, `pkg/commands/{people,access,actors,eval,appverbs,policy}.go` (relevant ranges), `pkg/verbs/verb.go:260-345`, and `pkg/doors/auth/*.go`.

### Why
- The brief named web.go, apitoken.go, api.go and mcp.go. The grep found more: the live-host `sitePrincipal`, `newGuest`, the actor door's `actAs` and platform ops, view and preview rebuilds, and explain's stand-in principals.

### What worked
- Report §4 tables every site with its credential, chain, resulting Kind and Via, and its refusals.

### What didn't work
- No failures.

### What I learned
- The `/api/v1` door overwrites `Via` with `"office"` for every session caller (`api.go:42-43`), so a session never shows as `http` in logs.
- The MCP door accepts only `Kind == token` (`mcp.go:80-85`).
- `web.Sessions.Principal` treats a bad bearer as an error but a bad cookie as nobody, and it never falls back from bearer to cookie.

### What was tricky to build
- There are three different "Kind token" constructions, and they disagree. `actors/modules.go:210-212` sets `Kind` and `Scopes` but not `TokenID`. `actors/platform.go:42-47` builds the principal from `Visitor.Payer` and drops the visitor's scopes entirely.

### What warrants a second pair of eyes
- **Possible scope bypass, untested.** A read-scoped token may call a GET route on an API mount (`apitoken.go:44-51` permits safe methods). If the actor behind that route uses `platform` (`grants.set`, `store.new`, `mount.set`, `platform.go:17`), the call runs as `PersonAs(v.Payer)`, an unscoped person principal. That seems to write with the person's full authority. Compare `modules.go:210-212`, which keeps the scopes. Someone should write a host test for it.

### What should be done in the future
- A test for the platform-ops-with-read-token case above.

### Code review instructions
- `pkg/doors/web/web.go:43-85`, `pkg/doors/pages/apitoken.go:17-54`, `pkg/doors/pages/live.go:77-126`, `pkg/doors/actors/modules.go:185-214`, `pkg/doors/actors/platform.go:24-62`.

### Technical details
- `git blame` showed `pkg/actor/manager.go:407-433` (`CameWith`, `credOf`) and `pkg/commands/actors.go:77-79` to be branch-only (`9e707bf`). `eval.go:46-47` and `appverbs.go:225-228` are on main.

## Step 4: Share links: creation, redemption and liveness

Links turned out to be ordinary grants whose `via` is the link id, kept honest by two mechanisms: revocation deletes those grants, and `deadLink` stops counting them when the link expires or its creator is demoted. Redemption exists only on live hosts, inside `/_site/views`.

### Prompt Context
**Coordinator's brief:** see Step 1 (question 5).
**Assistant interpretation:** Find where links are created and redeemed, how redemption writes a grant, and the exact liveness rule.
**Inferred user intent:** In the proposal a link is presumably a grant whose issuer is the link creator, so the guide needs today's issuer semantics.
**Commit (code):** none.

### What I did
- `grep -rn 'func (s \*Door) \(siteLinks\|siteRevokeLink\|siteClaim\|redeemLink\|claimable\|viewPrincipal\)\|RedeemLink\|CreateLink\|func.*Link' --include='*.go' pkg`
- `cat -n pkg/registry/links.go pkg/doors/pages/sitelinks.go`, plus `pkg/registry/stores.go:160-237` (Grants with the links join, SetGrant, RemoveGrant).
- `grep -rn 'SetGrant(\|RemoveGrant(\|MoveGrants('` to find every grant writer.

### Why
- The question is who issued a grant. That shows up as `created_by`, and the writers disagree about it.

### What worked
- I traced the full chain: `siteOpenView` → `redeemLink` (which computes `have`) → `RedeemLink` (`links.go:88-120`), then `Checker.level` with `deadLink` (`check.go:200-208,249-269`).

### What didn't work
- No failures.

### What I learned
- `RedeemLink` writes `created_by = subject`, the redeemer, not the link's creator (`links.go:111`). `MoveGrants` writes `created_by =` the claimer (`guests.go:100`).
- Expired link grants stay in `grants`. Only revocation deletes them (`links.go:77`). `Link.Uses` counts every grant with `via = link id`, the expired ones included.
- `deadLink` judges the creator as `PersonPrincipal(creator, "")`, a session-equivalent, with links excluded (`check.go:264-266`).

### What was tricky to build
- "via" means three things here. `Principal.Via` is the door, `grants.via` is the grant's source, and `_log.via` is a door label or a fixed word. The report's oddity 4 lists them.

### What warrants a second pair of eyes
- `/_site/access` filters live links with `time.Now()` (`live.go:536`) rather than `GrantLink.Live` and `NowMs()`. A fake clock in tests would not reach it.

### What should be done in the future
- N/A (read-only).

### Code review instructions
- `pkg/registry/links.go:13-120`, `pkg/access/check.go:160-269`, `pkg/doors/pages/sitelinks.go:22-81`, `pkg/doors/pages/live.go:256-315`.

### Technical details
- The grants PK `(store, subject, via)` lets one subject hold a direct grant and one grant per link on the same store at once.

## Step 5: Run the trace for real against a throwaway server

Question 6 asks which Principal results. Rather than infer the field values, I built the binary and ran `slop serve --local` on port 18377 with a scratch data directory. I drove the whole path: local sign-in, `slop auth login` (device flow approved by curl with the session's CSRF), `slop token new laptop`, then `whoami` and `store.ls` with the new token. The observed values match the code reading. They also showed two facts I had not read off the code: GET on a verb is 405, and a bad bearer beats a good cookie.

### Prompt Context
**Coordinator's brief:** see Step 1 (question 6).
**Assistant interpretation:** Show the function chain and the resulting Principal field values for one CLI-minted token used by curl.
**Inferred user intent:** A concrete worked example for interns.
**Commit (code):** none.

### What I did
- `go build -o ../authtrace/slop ./cmd/slop` took about 7 seconds.
- Started the server in the background: `./slop serve --local --listen 127.0.0.1:18377 --data ./data` (log in `authtrace/server.log`).
- `authtrace/trace.sh`: `POST /auth/local`, `GET /auth/session` for the CSRF, then `slop auth login --server http://slop.localhost:18377 --name 'slop CLI on box'` in the background. It parses the user code from stderr, approves with `POST /device` (code, csrf, `scope=read&scope=write`, `days=30`, `decision=approve`), waits, and then runs `slop token new laptop --output json`. Then it curls `whoami` and `store.ls`, both without and with `X-Slop-Via: cli`, a GET, and a bad token, and dumps the `tokens`, `_log`, `device_codes`, `sessions` and `people` rows with `sqlite3`. `SLOP_CREDENTIALS` points at `authtrace/creds.json`, so the real `~/.config/slop` was untouched.
- `authtrace/trace2.sh`: `store.new notes`, `store.ls`, a read-only token minted by the laptop token, its refusals, an admin-scope request from a token, `grant.set @member view`, `link.new interact`, `grant.ls`, `link.ls`, `explain.can`, and the `grants`, `links` and `_log` rows.
- `authtrace/trace3.sh`: a session caller on `/api/v1` with and without CSRF, a session asking for admin scope and for `days:0`, a session on `/mcp`, the token on `/mcp`, a bad bearer with a good cookie, and `token.rm` followed by reuse.

### Why
- The question asks for field values. Seeing `whoami` and the system.db rows is stronger evidence than inference.

### What worked
- `trace.out`: the laptop token is `tok_9af58f865dba4eff98d2e965`, and `whoami` shows `kind:"token"`, `via:"http:tok_9af5…"`, `scopes:["read","write"]` and the person `usr_b68f…` with role member. With `X-Slop-Via: cli` it shows `via:"cli:tok_9af5…"`. `store.ls` gives `[]`. `_log` rev 3 is `usr_b68f…|auth|token tok_9af5… (laptop) created`.
- `trace2.out`: `store.ls` shows `level:"owner"` after `store.new`. A read token gets "this token lacks the write scope". A token asking for admin gets "a token cannot make a token with more scopes than its own".
- `trace3.out`: a session shows `via:"office"`. Without CSRF it gets 403. A member asking for admin gets "scopes must be chosen from: read, write". `days:0` gives no `expiresAt`. `/mcp` refuses the session, and the token there shows `via:"mcp:tok_9af5…"`. A bad bearer plus a good cookie gives 401. A revoked token gives 401.

### What didn't work
- My first inline attempt at the session checks ran in the tool's **zsh**, where `J="-b jar.txt -c jar.txt"; curl $J …` does not word-split. curl got one bogus argument and no cookie, and the run printed `KeyError: 'csrf'` with every call answering `unauthenticated`. I fixed it by moving the commands into `trace3.sh` and running it with `bash`.
- `pkill -f 'authtrace/slop serve --local --listen 127.0.0.1:18377'` exited with `Exit code 144` and left the server running. The pattern also matched the wrapper shell of the background command, whose command line contained the same text. `pgrep -af 18377` found the real pid (2140902), and `kill 2140902` stopped it. `ss -ltn | grep 18377` then printed nothing ("server stopped").
- A redaction slip: in `trace2.sh`, `sed 's/k_[A-Za-z0-9_-]*/k_…/'` (no `g`) replaced the `k_` inside `lnk_…` and left the link token itself visible in `trace2.out`. That token belongs to a throwaway local server that is now stopped, and it lives only in the scratchpad. I did not copy it into either ticket document.

### What I learned
- `GET /api/v1/store.ls` answers 405. Only `GET /api/v1/verbs` and `POST /api/v1/{verb}` exist (`api.go:22-25`), so the brief's `curl … /api/v1/store.ls` has to be a POST.
- The device page picks the scopes when the CLI asks for none: `device_codes.scopes` was `''` and the token got read and write.
- `whoami` does not print `TokenName` (`WhoamiOut`, `people.go:162-170`).

### What was tricky to build
- Driving a browser-approval flow headlessly. The CSRF for `POST /device` is the session's CSRF, which `/auth/session` returns. The user code is printed on stderr by the CLI while it polls, so the script backgrounds the CLI, greps stderr, approves, and then `wait`s.

### What warrants a second pair of eyes
- `_log` records every token creation with via `auth` (`sessions.go:170`), whether the token was approved on the device page or minted by another token over the CLI. Rev 2 (device) and rev 3 (token.new by a token) look identical apart from the name.

### What should be done in the future
- Copy the scratchpad scripts into the ticket's `scripts/` if the coordinator wants them kept. This brief allowed me only the two files.

### Code review instructions
- Re-run `bash .../scratchpad/authtrace/trace.sh` against a fresh `slop serve --local --listen 127.0.0.1:18377 --data <empty dir>`. It needs `sqlite3` and `python3`.

### Technical details
- Server banner: `slop serving on 127.0.0.1:18377`, main `http://slop.localhost:18377`, live `apps.localhost:18377`. `getent hosts slop.localhost` resolved to `::1`. curl and the Go client still reached the IPv4 listener.

## Step 6: Confirm with the existing tests, classify branch lines, write and check the report

Before writing, I ran the host tests that cover these flows, so the report could point reviewers at passing tests. I also blamed the cited lines to mark branch-only ones. After writing, I spot-checked computed line numbers with `grep -n` and found four wrong. They were all offsets from multi-file `cat -n` output, and I fixed them.

### Prompt Context
**Coordinator's brief:** see Step 1 (output files and branch marking).
**Assistant interpretation:** Validate, mark the branch-only lines, write both files, and double-check citations.
**Inferred user intent:** Citations an intern can click and trust.
**Commit (code):** none.

### What I did
- `go test ./pkg/host/ -run 'TestShareLinks|TestGuestClaim|TestGuestLimitAndSweep|TestDeviceLoginWhoamiRevoke|TestOIDCSignIn|TestVisitorVia|TestGuestSessionsLastWhileUsed|TestSignupRoles' -count=1 -v` printed all 8 PASS (`ok … pkg/host 1.038s`). `go test ./pkg/access/ -count=1` printed `ok` (0.368s).
- A blame loop: for each cited range, `git blame -s -L` and then `git merge-base --is-ancestor <hash> c5c6658`, to tag each line as main or BRANCH.
- Wrote the report. Then `grep -n` checks on `guests.go`, `links.go`, `flows.go`, `stores.go`, `people.go` and `sessions.go` for the log-via and grant-writer lines.

### Why
- I had computed several line numbers by subtracting offsets from concatenated `cat -n` output. That is error-prone, so I checked them.

### What worked
- The tests pass at `5f1253a`, and the creator-demotion rule has its own test (`pkg/host/authority_test.go:115-129`).

### What didn't work
- Four citations were wrong in the first draft. I had cited the concatenated `cat -n` line numbers, not per-file ones. Corrected: `guests.go:225` → `:107` (the claim log), `guests.go:216-218` → `:98-100`, `guests.go:218` → `:100` (MoveGrants via and created_by), and `flows.go:22` → `:23`. I fixed them with one `sed -i` on the report.

### What I learned
- `principal.go:28-29` (`Scopes`, `Store`) blame as branch only because gofmt realigned them when `TokenName` was added. The fields themselves are on main, and the report says so.

### What was tricky to build
- Telling "the line changed" apart from "the fact is new" in blame output (the alignment case above).

### What warrants a second pair of eyes
- I did not re-verify mechanically the roughly 300 other citations in the report. I checked them by hand against per-file reads as I wrote. The ones derived from concatenated reads, in `device.go`, `guests.go`, `people.go`, `flows.go`, `handoffs.go`, `records.go` and `sitelinks.go`, are where a stray offset would hide. I re-derived those and spot-checked them with grep.

### What should be done in the future
- If the guide quotes this report, re-run `git log c5c6658..HEAD -- <file>` once SLOP3-027 merges. The **[branch]** tags then become plain main citations.

### Code review instructions
- Open the report and check §4.1 and §6.2 against `pkg/doors/web/web.go:43-85`, `pkg/doors/api/api.go:28-77` and `authtrace/trace.out`.

### Technical details
- Files written: `reference/02-evidence-authentication-and-identity-storage.md` and this diary. Nothing else in the ticket was modified.
