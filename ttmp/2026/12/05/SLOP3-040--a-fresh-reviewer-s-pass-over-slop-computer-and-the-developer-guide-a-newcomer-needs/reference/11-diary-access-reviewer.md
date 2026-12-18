---
Title: 'Diary: access reviewer'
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
LastUpdated: 2026-12-05T21:40:21.114742228-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: access reviewer

This is the access reviewer's diary for SLOP3-040: a fresh review of
`pkg/access` (with `accesstest`), `pkg/authz`, `pkg/identity`,
`pkg/policy`, `pkg/billing` (with `stripe`), `pkg/llm` and `pkg/caps` at
revision `d16fc496`. The review itself is
`reference/03-review-identity-access-policy-billing-model-access-and-capabilities.md`.

## Step 1: Orientation, reading the brief and the two help pages, then the access core

I started by reading the shared reviewer brief, the diary skill's
investigation format, the shared evidence (`sources/deadcode.txt`,
`golangci-lint.txt`, `staticcheck.txt`) and the two help pages the prompt
names as the intended behavior (`pkg/doc/topics/03-access-control.md`,
`50-llm-access.md`). Then I read `pkg/access` and `pkg/authz` completely,
because every other package in my area hands principals to them.

The outcome is a working model of the decision: a `Principal` (subject,
credential, delegate chain, door, steps, cause) is made only by a `Minter`,
narrowed by `Narrow`, and judged by a `Checker` against a `Directory`:
`AudienceOf` (role, admin power of the chain, subscription), `Level` (max
of sources, min of ceilings), `allowed` (verb gate: effect within limits,
admin, sign-in, then the floor) and `Decide` (the only maker of a `Permit`,
which `store.Do` requires).

### Prompt Context

**User prompt (verbatim):** "You are the **access reviewer** for ticket SLOP3-040 in /home/manuel/code/wesen/slop-computer. First read the shared brief in full: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/sources/reviewer-brief.md`. It defines what to produce, the format, the diary requirement and the rules (most importantly: change nothing in the repository except your two files). Your area: `pkg/access` (and `accesstest`), `pkg/authz`, `pkg/identity`, `pkg/policy`, `pkg/billing` (with `stripe`), `pkg/llm`, `pkg/caps` (about 8,900 lines of non-test Go). The help page `pkg/doc/topics/03-access-control.md` and `50-llm-access.md` describe the intended behavior; verify them. Questions to keep in mind (not a checklist; follow the evidence): [principals, permits, minters, subjects, levels, ceilings, audiences, groups, grants, delegates, scopes, limits, effects, through/via labels, causes; authz vs access, caps vs policy; identity flows; model access and billing; compatibility code] ... Reply when done in at most 15 lines, as the brief says." (The bracketed part abridges the prompt's list of questions; the full prompt is the ticket owner's message that launched this reviewer.)

**Assistant interpretation:** Write Part A (how the area works), Part B (verified findings in the brief's categories) and Part C (what a newcomer needs) into my review file, keep this diary, and change nothing else.

**Inferred user intent:** Feed an intern-facing design document and a developer guide with an accurate map of identity and access, and a list of things to remove, fix or simplify, without compatibility constraints.

### What I did
- Read `sources/reviewer-brief.md`, the diary skill and its `investigation-entry.md` and `evidence-levels.md`.
- Read the shared evidence; extracted the lines for my packages from `golangci-lint.txt` (exhaustive switches on `SubjectKind`, `CredKind`, `Effect`, `minterKind`; named returns) and from `deadcode.txt` (only `accesstest` and `stripe/fake.go`, both test-only).
- Read `pkg/doc/topics/03-access-control.md` (726 lines) and `50-llm-access.md` (249 lines) in full.
- Read in full: `pkg/access/principal.go`, `check.go`, `minter.go`, `permit.go`, `allowed.go`, `whatif.go`, `accesstest/accesstest.go`, `pkg/authz/actions.go`.
- Followed the callers: `pkg/verbs/verb.go` (`Table.Call`, `gate`, `Verb.Spec`), `pkg/kernel/open.go` (`Open`, `Permit`), `pkg/actor/manager.go` (`turnPermit`, `withLLM`, `VisitorOf`), `pkg/store/turn.go` (`Store.Do`).

### Why
- Everything else in my area produces principals (identity), charges them (llm, billing) or consumes their permits (caps), so the access core had to be understood first.

### What worked
- The code is consistently commented with the design ticket it came from (SLOP3-028 §…), which made the intent of each type easy to recover.

### What didn't work
- No failures in this step.

### What I learned
- `authz` does not import `access`; the comment at `pkg/access/allowed.go:13-14` ("access does not import authz, which imports access") is wrong. `VerbSpec` duplicates `authz.Spec` for a reason that does not exist.
- `Op.Need`'s zero value (`LevelNone`) means "no level needed": `Decide` then hands a write permit to any principal whose limits reach write, whatever it holds on the store. Five call sites rely on this on purpose (actor turns, the claim, the kernel's meta writes, `caps/db` after its own rule check, page permits).
- "Audience" and "group" are the same five names (`sysdb.GroupsOf`), with `none` as the extra audience; "via" means three different things (a principal's door/step label, a grant's origin, `ctx.visitor.via`).

### What was tricky to build
- Nothing was built. The tricky part to read was `Checker.level`'s `grantsSeen` recursion: a grant's issuer is judged with only the owner's and system's grants (`ownersGrant`), and those grants' issuer (the owner) with none (`noGrant`), which bounds the recursion at two levels.

### What warrants a second pair of eyes
- Whether the fail-open default of `Op.Need` should be made explicit (see the review's finding on `Decide`).

### What should be done in the future
- N/A for this step; findings go to the review.

### Code review instructions
- Start at `pkg/access/permit.go:213` (`Decide`) and `pkg/access/allowed.go:288` (`allowed`), then `pkg/access/check.go:197` (`level`).

### Technical details
- Lint lines for my area (from `sources/golangci-lint.txt`): `pkg/access/check.go:100` missing `SubjectPerson` case; `pkg/access/minter.go:20,60,62`; `pkg/access/principal.go:200`; `pkg/identity/authenticate.go:81`; `pkg/identity/delegates.go:306,324`; `pkg/identity/pairing.go:115`; named returns at `pkg/access/minter.go:43`, `principal.go:502`, `pkg/llm/ledger.go:58,96`.

## Step 2: Identity, policy, billing, model access and the capabilities; three probes

I read the rest of the area (`pkg/identity` in full, `pkg/policy`,
`pkg/billing` and `stripe`, `pkg/llm` with `gepp/sample.go`'s metering,
`pkg/caps/db` and `caps/sample`) and the door code that wires them
(`pkg/doors/pages/views.go`, `live.go`, `actors.go`, `sample.go`,
`pkg/doors/pages/agent/meter.go`, `pkg/kernel/billing.go`,
`pkg/host/host.go`'s minute tick). I then ran three probes in a scratch
Go module outside the repository to verify claims I would otherwise only
have read.

All three probes confirmed what reading suggested: an approved device
login that is never polled keeps the delegate's plaintext secret in
`device_codes.secret_plain` indefinitely and it can be polled a week
later; a person whose verified email changed at the OIDC provider cannot
sign in at all (`UNIQUE constraint failed: people.oidc_subject`); and
`Decide` with no `Need` returns an OK write permit for an anonymous
visitor on a store they hold nothing on.

### Prompt Context

**User prompt (verbatim):** see Step 1.

**Assistant interpretation:** Verify the behaviors I intend to report as `wrong` by running them, not only by reading.

**Inferred user intent:** Findings that are evidence-backed rather than guesses.

### What I did
- Read `pkg/identity/*.go` (authenticate, sessions, delegates, pairing, device, oidc, people, guests, handoffs, flows, refs, as, trust), `pkg/policy/policy.go`, `pkg/billing/billing.go`, `policy.go`, `stripe/gateway.go`, `stripe/service.go`, `pkg/llm/ledger.go`, `llmaccess.go`, `backend.go`, `request.go`, `validate.go`, `pkg/caps/sample/*.go`, `pkg/caps/db/db.go`, the head of `pkg/caps/room/room.go`.
- Searched for unused code with a small script (`/tmp/claude-1000/access-review.BA5B/unused.py`, run with `python3 -I`) that lists exported functions in my packages with no non-test, non-comment reference anywhere under `pkg`, `cmd`, `internal`; then confirmed each hit with `grep -rn`.
- Built a scratch module at `/tmp/claude-1000/access-review.BA5B/mod` (`go.mod` with `replace github.com/go-go-golems/slop-computer => /home/manuel/code/wesen/slop-computer`, the repo's `go.sum` copied) and ran `GOWORK=off GOFLAGS=-mod=mod GOPROXY=off go test -tags sqlite_fts5 -v -count=1 ./...`.

### Why
- The device-secret and OIDC behaviors are security- and availability-relevant, and the `Decide` default is a design claim; each deserved a run, not just a reading.

### What worked
- The scratch module compiled against the repository without network access (module cache warm), and `sysdb.DB.Now` is injectable, so time could be advanced.
- Probe output (verbatim):
  - `device_codes rows with a plaintext secret a week later: 1`
  - `poll a week later: err=<nil> secretPrefixOK=true delegate=dlg_2c0b226dd3ebe8b6b5475a69` and `the polled secret authenticates`
  - `second sign-in, same subject, new email: created=false err=UNIQUE constraint failed: people.oidc_subject`
  - `anonymous, no Need: ok=true level=none writes=true permitFor=true err=<nil> trace=[audience guest (an anonymous visitor) no grant on private matches writing needs none]`
  - `anonymous, Need view: ok=false code=not_found`

### What didn't work
- My first unused-function search was a zsh loop with nested greps; it reported almost every function as unused (the `while read` loop and zsh globbing mangled the patterns, e.g. `(eval):1: bad pattern: (*`). I replaced it with the Python script above, which found: `Book.NextAccessChange`, `Book.SubscriptionPerson`, `Ledger.Release` (no references at all), `Principal.Steps` (tests only), `stripe.NewFake`/`SetSubscription` (tests only). A follow-up grep found `Checker.Groups` unused everywhere and `Gateway.SetCancelAtPeriodEnd` never called.

### What I learned
- `NextAccessChange` looked like a missing feature (comps and subscription periods lapsing without a write), but the host's minute tick (`pkg/host/host.go:311`, `Pages.Tick`) reviews open views, so it is simply dead code.
- Model usage is charged as `Input + Output` only (`pkg/caps/sample/sample.go:106`, `pkg/doors/pages/agent/meter.go:91`); `CacheRead`/`CacheWrite` are reported but never charged. Whether that under-counts depends on the provider's definition of input tokens (unverified).
- `CallID`s are random per call (`pkg/llm/request.go:37`), so the ledger's idempotent hold key `call/round` does not collide across calls; I had suspected a free-retry hole there and ruled it out.

### What was tricky to build
- The scratch module: it must live outside the repository (rule), must not need the network, and must use the repository's `go.sum`. `GOFLAGS=-mod=mod GOPROXY=off` with the copied `go.sum` was enough.

### What warrants a second pair of eyes
- The device-code secret: confirm no other sweep deletes `device_codes` rows (I found none: `grep -rn device_codes pkg cmd`).
- The OIDC email change: confirm the identity provider in use lets a verified email change while keeping the subject (ZITADEL does).

### What should be done in the future
- Probes could become regression tests in `pkg/identity` once the fixes land.

### Code review instructions
- `pkg/identity/device.go:84` (`secret_plain = ?`) and `:99-127` (`PollDevice`); `pkg/identity/people.go:63-107` (`SignInUser`); `pkg/access/permit.go:213-242`.
- Rerun: `cd /tmp/claude-1000/access-review.BA5B/mod && GOWORK=off GOFLAGS=-mod=mod GOPROXY=off go test -tags sqlite_fts5 -v -count=1 ./...`.

### Technical details
- Probe file: `/tmp/claude-1000/access-review.BA5B/mod/probe_test.go` (three tests: `TestDeviceSecretOutlivesCode`, `TestOIDCEmailChange`, `TestDecideWithoutNeed`).

## Step 3: A cost measurement, writing the review, and checking its references

I added one more probe to measure how much one access decision reads,
because `AudienceOf` (with its billing lookup) is called from several
places per decision. Then I wrote the review (Part A with a vocabulary
table, a type diagram, the identity flows, the decision steps and the
traced guest write; Part B with 17 findings; Part C; open questions), and
finally re-checked every `path:line` it cites against the source, which
caught several off-by-a-few references and one wrong claim of mine.

The measurement: one `Decide` for a member on a store with three grants
made 9 directory reads and 7 billing-standing checks (each three queries
in production). The wrong claim: I had written that `explain can` uses
`authz.Floor`; it does not (only page views do), and `authz.Floor`'s own
comment makes the same mistake, which became part of finding 4.

### Prompt Context

**User prompt (verbatim):** see Step 1.

**Assistant interpretation:** Produce the review in the brief's format, with evidence for each finding.

**Inferred user intent:** A review the ticket owner can fold into an intern guide and a cleanup plan without re-verifying it.

### What I did
- Added `count_test.go` to the scratch module: a counting `Directory` and `Subscribed` around `access.Checker.Decide`; ran `GOWORK=off GOFLAGS=-mod=mod GOPROXY=off go test -tags sqlite_fts5 -v -count=1 -run TestDecideCost ./...`.
- Checked the remaining doc claims (`llm_access` seed row in `001_init.sql:199`; `DefaultPolicy`; `--days 0`; `llm rm`), the page runtime's mapping of sample error codes (`web/runtime/src/sample.ts:61`), `sysdb.DB.Tx` as the only epoch mover (`pkg/sysdb/sysdb.go:208-227`), and the housekeeping deletes.
- Wrote `reference/03-review-identity-access-policy-billing-model-access-and-capabilities.md` (frontmatter kept).
- Re-grepped every cited line; corrected them with a small Python replace and one `sed -i` on my own review file.

### Why
- A review whose references are off by a few lines costs every reader time; checking them is cheap.

### What worked
- Measurement output (verbatim): `ok=true level=interact err=<nil> reads=map[Grants:3 Person:5 StoreByID:1] subscribed-calls=7`.

### What didn't work
- My first draft cited several lines from `cat -n` output of concatenated files, so the numbers were offsets into the concatenation, not the file: e.g. `Decide` is `pkg/access/permit.go:104`, not `:213`; the `Permit` comment is `permit.go:23-28`; `CheckScopes`'s empty-list refusal is `delegates.go:95`; `Pages.Tick` is `pkg/host/host.go:313` and the guest sweep `:324`; `viewLLM` and `charge` are `pkg/doors/pages/sample.go:94,117`; `StartedAt` is `gateway.go:195`; the expired-row deletes are `flows.go:23`, `handoffs.go:45`. All corrected in the review. Steps 1 and 2 of this diary cite `pkg/access/permit.go:213` and `pkg/access/allowed.go:288` / `check.go:197` in their review instructions: the first two are concatenation offsets (the functions are `permit.go:104` and `allowed.go:46`); `check.go:197` is right. Step 2's `pkg/host/host.go:311` should read `:313`.
- One `old_text` of the replace script did not match (a line break differed); I fixed that reference with `sed -i '239s/host\.go:311/host.go:313/'`.

### What I learned
- `authz.Floor` is used by page views only (`pkg/doors/pages/views.go:619`); `explain can --action` builds a `VerbSpec` by hand (`pkg/commands/access.go:182-184`) and asks `access.Explain`.
- In the traced guest write the level is computed up to twice and the audience up to three times; I had first written "three levels".

### What was tricky to build
- Keeping evidence honest: several findings (2, 9, 16, the double-approval note in 1) are by reading only, and the review says so; findings 1, 2, 3 and 10 were run.

### What warrants a second pair of eyes
- Finding 1's severity (high): it assumes `system.db` copies are less protected than the server; if backups are always as protected as the live server, medium would do.
- Finding 9: whether per-cookie `@guest` budgets are an accepted trade-off.

### What should be done in the future
- The open questions in the review: cached input tokens, ten-minute hold expiry for long rounds, test-mode subscriptions after a live-mode switch, and whether anonymous principals should ever get write permits.

### Code review instructions
- Read the review's findings table, then findings 1-3 with their probes (`/tmp/claude-1000/access-review.BA5B/mod/probe_test.go`, `count_test.go`).
- Rerun: `cd /tmp/claude-1000/access-review.BA5B/mod && GOWORK=off GOFLAGS=-mod=mod GOPROXY=off go test -tags sqlite_fts5 -v -count=1 ./...`.

### Technical details
- Nothing in the repository was changed except my two files (`git status --short` shows only the untracked ticket directory and `.idea/`, both present before I started).
