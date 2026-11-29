---
Title: Diary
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
RelatedFiles:
    - Path: repo://ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/scripts/01-auth-trace/trace.sh
      Note: Live trace of token login, token.new and store.ls against slop serve --local
    - Path: repo://ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/scripts/02-authz-probes/zz_platform_scope_test.go
      Note: The probe that confirmed the use('platform') escalation (output platform.out)
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T03:01:48.426832589-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The coordinating diary for SLOP3-028: an intern's guide to slop's identity model and a refactor into one `Principal` with grants and delegates. Helpers keep their own diaries (`03-`, `05-`, `07-`).

## Step 1: The ticket, the scope, and three evidence passes

The user asked for a detailed guide, written for a new intern, explaining the parts of slop needed to understand its identity model and the proposed refactor, with prose, bullets, pseudocode, diagrams, API references and file references, stored in a new ticket and uploaded to reMarkable. The proposal itself came out of the SLOP3-027 conversation (agents that apps manage, invites for guests, then "one Principal" with grants and delegates). This step creates the ticket and starts three parallel evidence passes, because the guide must rest on the code, not on my summary of it.

### Prompt Context
**User prompt (verbatim):** "create a new docmgr ticket and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable."

**Earlier prompts that shaped the proposal (verbatim):**
- "so the act of having apps that manage their own pool of coding agents (that belong to users, or can be created / minted by invited anonymous guests, for example) is pretty common. grove is a good example, but I might for example create a website for friends who are not going to sign up but I still want to make an easy API (maybe the standard user api even) for apps and also a standardized way of managing creating these signups. How would you build something like that, think hard, give me a concise brainstorm."
- "can this be generalized to some kind of plugin identity thing, like, these tokens could be for actors too, so not necessarily an agents thing. what do you think?"
- "how can we refactor the codebase to make this composable, simpe, core components, elegant. We don't need backwawrds compatibility, we aim for coherence consistency elegance simpicity"

**Assistant interpretation:** A design and implementation guide (no implementation now), grounded in the code at a stated revision, teaching the current system first and then the refactor, delivered to reMarkable.

**Inferred user intent:** Hand the refactor to someone new (or to a later agent) with enough understanding to do it well.

### What I did
- `docmgr ticket create-ticket --ticket SLOP3-028 --title "One Principal: grants and delegates (identity refactor)" --topics auth,authz,access,security,architecture,agents`; added the design doc and this diary.
- Chose the revision to describe: branch `task/slop3-027-grove-workbench` at `5f1253a` (origin/main `c5c6658` plus SLOP3-027). It includes `ctx.visitor.via` and `Visitor.CameWith` (P1), which the refactor builds on; the guide says which parts are branch-only.
- Started three helpers in parallel, each read-only on code, each writing an evidence report and its own diary in `reference/`:
  - `02`/`03`: authentication and identity storage (principal fields, sysdb tables, sessions, tokens, device login, guests, share links, the token resolvers);
  - `04`/`05`: authorization (verbs, Scope vs Effect, authz actions and floors, `Level`, audiences, policy cells, budgets, actor `requires`, db rules);
  - `06`/`07`: every derivation, copy or rebuild of a principal after authentication (trusted modules, views, eval, app verbs, `--as`, store-to-store calls, the actor's Visitor).
- Already known from SLOP3-027 (to verify, not to assume): `access.Level` is max over sources then min over ceilings (`pkg/access/check.go:160-224`); share links die when their creator loses the level (`deadLink`, `check.go:253`); tokens are resolved at `doors/web/web.go:47-57` and `doors/pages/apitoken.go:31-41`; `actAs` rebuilds the principal (`doors/actors/modules.go:187-211`).

### Why
- The guide's argument (five half-built delegation mechanisms become two primitives) is only as good as its map of those mechanisms. Three narrow passes in parallel give file:line evidence without one long serial read.

### What worked
- Ticket created: `ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor`.

### What didn't work
- Nothing yet.

### What I learned
- Nothing yet beyond SLOP3-027.

### What was tricky to build
- Choosing the revision: the refactor replaces P1's `CameWith` special case, so the guide must describe the branch, while saying what main lacks.

### What warrants a second pair of eyes
- The helpers' reports are evidence to check, not conclusions; claims the guide rests on are spot-checked in the code.

### What should be done in the future
- Step 2: read the reports, verify the load-bearing claims, write the guide; step 3: review pass and revision; step 4: validation and upload.

### Code review instructions
- Nothing to review yet.

### Technical details
- Inspected revision: `5f1253a` in worktree `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/g27`.

## Step 2: What the evidence passes found

All three helpers finished and left reports (`02`, `04`, `06`) and their own diaries (`03`, `05`, `07`). I read the three reports in full and checked the claims the guide rests on in the code at `5f1253a`. The most important result is a confirmed privilege escalation on main: `use('platform')` rebuilds the caller from the person and drops the token's scopes, so an admin's token without the admin scope gets its admin power back through an app.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Turn the evidence into facts the guide can cite, and separate what was executed from what was only read.

**Inferred user intent:** A guide that a newcomer can trust line by line.

**Commit (code):** N/A (no code changed; the worktree stayed clean)

### What I did
- Read `reference/02` (authentication and storage, 350 lines), `04` (authorization, 497 lines) and `06` (derivation, 306 lines).
- Verified by hand at `5f1253a`: the token rebuild in `pkg/doors/web/web.go:45-71` and its copy in `pkg/doors/pages/apitoken.go:31-41`; `actAs` in `pkg/doors/actors/modules.go:192-214` (restores `Kind` token and `Scopes`, drops `TokenID`/`TokenName`); `platformModule` in `pkg/doors/actors/platform.go:33-47` (`PersonAs(v.Payer, "app:"+app)`, no scopes); `rt.View` keeps `User string` at `pkg/rt/views.go:39`; `Checker.Level` at `pkg/access/check.go:160-224`; `callable` at `pkg/verbs/verb.go:318-345`.
- Copied the helpers' scratch scripts into the ticket, redacted:
  - `scripts/01-auth-trace/` (`trace.sh`, `trace2.sh`, `trace3.sh` and outputs) from the authentication pass;
  - `scripts/02-authz-probes/` (`zz_trace_test.go`, `zz_platform_scope_test.go`, the two overlay maps, `trace.out`, `platform.out`) from the authorization pass;
  - `scripts/03-verb-dump/` (`main.go`, `go.mod`, `verbs.tsv`; the 93-verb table). `go.sum` is the worktree's and was not copied.
- Checked for secrets: `grep -rlE 'slp_[A-Za-z0-9_-]{8,}|"token":"k_' scripts/` finds nothing.

### Why
- The guide cites `file:line` for every claim about current behavior. A report from a helper is a lead; the lines the argument depends on had to be read again.

### What worked
- The escalation probe (`scripts/02-authz-probes/zz_platform_scope_test.go`, run with `go test -overlay overlay2.json ./pkg/host -run TestZZPlatformKeepsScopes`) shows it end to end (`platform.out`):
  - an admin's `read,write` token calling `grant.set` on Mia's store `mias` directly: `404 not_found "no store mias"` (the token acts as a member and holds nothing there);
  - the same token calling `actor.call pf share`, whose action runs `platform.grants.set({store: 'mias', subject: '@guest', level: 'view'})`: `200 {"ok": true}`;
  - `grant.ls mias` afterwards: `@guest view`, created by the admin. Mia's store became public.
  - Preconditions: an app with `slop.platform: ["grants.set"]` and the `platform` policy cell on for the token's audience (`@member`). Both are admin-controlled, so the bug defeats the point of a non-admin token given to an agent, rather than letting a stranger in.
- Other executed results worth carrying into the guide: `explain.can` says `ok: true` for a write that the same read-only token is refused (`reference/04` §6.2); a bad bearer gets 401 even with a valid session cookie (`reference/02` §6.3).

### What didn't work
- Nothing failed in this step. (Step 1's helper runs had one incident, recorded in `03`: a token secret printed by `slop token new -o json`; it was revoked at once with `slop token rm tok_ff8b5021ba3dd7378f208af6`.)

### What I learned
- Delegation already exists in five half-built forms: tokens, share links, trusted modules, `use('platform')` and store bindings (`reference/06` §1-§4). Share links are the only one with live attenuation (`deadLink`, `check.go:249-269`): the redeemer's grant dies when the creator drops below the link's level. That rule, applied to every grant and every delegate, is the core of the proposal.
- A principal is rebuilt from a person id in at least ten places (`reference/06` §6), and each rebuild loses something.

### What was tricky to build
- Telling apart what was executed from what was read. Three findings are by reading only and are marked so in the guide: the store-call confused deputy (`modules.go:195-200`, `platform.go:36-40`), store visitors reading other stores as anonymous (`pkg/actor/modules.go:274-290`), and a read-only token writing through `use('platform')`. A read-only token cannot call `actor.call` (Scope write), so the route would be an actor HTTP route reached with a GET on an API mount. Not tested.

### What warrants a second pair of eyes
- The escalation needs a decision from the user: fix it now on main (phase 0 of the guide) or wait for the refactor.

### What should be done in the future
- Write the guide (step 3).

### Code review instructions
- Rerun the probe: from the g27 worktree, write an overlay map pointing `pkg/host/zz_platform_scope_test.go` at `scripts/02-authz-probes/zz_platform_scope_test.go`, then `GOWORK=off go test -tags sqlite_fts5 -overlay <map> ./pkg/host -run TestZZPlatformKeepsScopes -v -count=1`.

### Technical details
- The probe's app manifest: `{"title":"PF","actor":"actor.js","capabilities":{"db":{}},"slop":{"platform":["grants.set"]}}`; policy `pf platform @member on`.

## Step 3: The first draft, and review notes before revising

I wrote the whole guide in one pass (`design-doc/01-…md`): Part I teaches today's system (stores, apps, doors, verbs, people, credentials, the `Principal`, levels, grants, links, Scope/Effect/Action, actors, and every rebuild after authentication); Part II lists what is wrong; Part III proposes one `Principal` from grants and delegates, with APIs, storage, flows, decisions, a phased plan and tests. Then I reread it as a reviewer and wrote down what is wrong with it before changing anything. Several notes are design errors in my own proposal, not style.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** A complete draft first, then a critical second pass with written notes, then revisions.

**Inferred user intent:** A design that holds up, not a first draft.

**Commit (code):** N/A

### What I did
- Drafted sections 1-14 (849 lines). Checked claims the reports did not cover: CLI syntax (`AppTrustIn`, `BindSetIn`, `PolicySetIn` positionals in `pkg/commands/actors.go:433,499`, `policy.go:244`), test names in `pkg/host/*_test.go`, the pinboard action `addClip` (`apps/pinboard/actor.js:79`), the SLOP3-027 phase names P2a/P2b (its design-doc 01, line 51).
- Wrote these review notes:
  - **R1 (design error: escalation in my own proposal).** The draft lets a delegate's `Admin` limit gate only platform-admin verbs. But the `@admin` *source* gives admins `admin` on every store, so an admin's narrow delegate would still hold admin everywhere it is not store-limited. Today `Role()` lowers an admin's non-admin token to member (`principal.go:86-88`). Fix: a chain without `Admin` lowers the subject's audience from admin to member; `AudienceOf` takes the Principal, not the subject.
  - **R2 (design error).** "Trust rows become bound delegates whose holder is the module", with `md.For(p.Subject)`, is undefined: a stored delegate has one subject, but a module acts for whoever is behind the event. Fix: with a person behind the event, the module call uses the event's principal, narrowed through the app (this alone fixes the escalation); with nobody behind it, the store acts as itself and the trust row keeps today's role. Leave the modeling of the no-person admin reads open (O6). Drop the `module` holder.
  - **R3.** The `view` holder is not needed once views keep a credential reference and `Resume` it (D6). Drop it. Holders: bearer, pairing, store.
  - **R4 (design gap).** An `onBehalf` store call cannot be a stored delegate row (the subject changes with every event). Introduce transient links: a derivation may append a link that exists only for the call. `--as` is one too.
  - **R5.** `Narrow` requires the same subject, but `--as` changes it. Say that `--as` is the one subject-changing derivation, admin-only, in `identity`.
  - **R6 (contradiction).** The pairing flow says the agent's parent is "Ada's view-bound delegate", but a session has no chain. Make the pairing delegate a root delegate of Ada, issued through the page.
  - **R7 (wrong claim).** "Revoking an invite cascades to the delegates its guest minted": they are root delegates of the guest, not children of the invite. They lose access because a delegate never holds more than its subject. Fix 5.4, 9.6 and the test list.
  - **R8 (does not compile).** `Principal` has a field `Through` and a method `Through`. Rename the field `Steps`.
  - **R9 (design gap: Effect-only verbs).** Dropping Scope breaks verbs that run other verbs. `app.verb` and `eval` are Scope read so that a read token can run a program of reads, and Effect write so MCP does not call them read-only (SLOP3-027 P0, `0f7a5ea`). With only Effect, a read-only delegate could not run `slop grove lab-cw q ls`. Fix: an Effect `program`: the gate lets it start, each step is checked with the same principal, and MCP marks it not read-only. `actor.call` stays write (an action may write as the actor) unless actions later declare an effect (O7).
  - **R10.** The `AdminOnly` replacement text is muddled. Propose an action `store.root` with the spec `code.push` already has (admin on the store, and a platform admin).
  - **R11.** "A read-only token can write through such an app" was not tested, and the path is not `actor.call`. Say "by reading" and give the route.
  - **R12 (contradicts D9).** Phase 3 says the `token.*` verbs could stay as aliases. The user asked for no compatibility layer. Remove them; existing secrets keep working because their hashes move into `delegates`.
  - **R13.** Wrong line: `rt/views.go:38` is `:39`. Keep-green list: add `TestLinkGrantsEndWithCreator`, `TestExpiredLinkGrantsInert`, `TestTrustEndsWithItsAdmin`, `TestStoresOpenRechecks`, `TestGuestClaim`.
  - **R14 (for the intern).** Part III needs a picture of the level computation before the details, and a glossary at the end. "How to read this" gives wrong section ranges (Part I is 1-4, Part II is 5, Part III is 6-14).
  - **R15.** Grove reads `ctx.visitor.via.kind === 'session'`. Renaming the kinds (`token` → `delegate`, `anonymous` → `none`) changes Grove; the plan must say so.
  - **R16.** The `Limits()` of a principal with no chain must be stated (all effects, owner, admin allowed), or the `Allowed` pseudocode refuses sessions.
  - **R17 (PDF).** Code lines over about 95 characters are cut off in the PDF. Check and wrap.

### Why
- The skill's two-pass rule exists for exactly this: R1, R4, R7 and R9 would have reached the intern as design errors.

### What worked
- Writing the notes before editing made the dependencies visible: R2 and R3 together remove two holder kinds, and R9 removes the last reason for `Scope`.

### What didn't work
- My first draft repeated an error I would have caught in code review: an `Admin` flag on the delegate that guards only one of the two places admin power comes from (the verb gate, not the `@admin` level source).

### What I learned
- Every "admin" path in slop has two halves: the platform verb gate and the store level from `@admin`. A ceiling must cut both.

### What was tricky to build
- Effect-only gating. Scope and Effect looked redundant, but for programs they answer two different questions: what the caller needs to start, and what it might do. The `program` effect keeps one field and still answers both.

### What warrants a second pair of eyes
- R2's open question O6: how to model a trusted app's reads with nobody behind the event (a grant to `app:<app>` from the trusting admin, or a source special to trust rows).

### What should be done in the future
- Apply R1-R17, then reread the whole document for consistency (step 4).

### Code review instructions
- Compare the draft and the revision in the commit diff of the design doc.

### Technical details
- Draft size: `wc -l` 849 lines before revision.

## Step 4: Revising, and a last reread of the whole guide

I applied R1-R17, then reread the whole guide from the top as the intern would. The reread found five more problems, two of them design problems again. The guide is now about 1030 lines, and no code line exceeds 95 characters.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Finish the second pass: revise, then check the whole document for consistency.

**Inferred user intent:** A guide that agrees with itself and with the code.

**Commit (code):** N/A

### What I did
- Applied R1-R17 (Step 3) with exact-match replacements, each asserted to match once.
- Reread the whole guide and fixed what that turned up:
  - **R18 (behavior change that the draft hid).** "Every grant has an issuer" changes direct grants: today a `grant set` grant survives after its granter loses access, and only link grants die (`TestLinkGrantsEndWithCreator`). The draft's migration `issuer DEFAULT 'system'` would also have made every existing grant immortal. Fix: 7.2 states the behavior change with an example; the migration sets the issuer from the link's creator or `created_by`; phase 5 starts by listing the affected grants; D3 says to review them first.
  - **R19 (design gap).** The guest rule as drafted refused every non-read verb for audience guest. That would have left a guest's paired agents (9.6) unable to call `actor.call`. Today the rule's real job is to keep guests from creating things outside a store (`store.new`, `token.new`), because on a store the interact ceiling already decides. Fix: refuse only non-store writes, and say guests pair only through an invite's quota.
  - **R20.** `CanDelegate` as drafted would also block slop's own transient links (a cell without it could not reach a bound store `onBehalf`). Fix: it gates `Mint` only.
  - **R21.** The stored `store` holder had no use case. Added the user's "tokens for actors" example: a delegate held by store `lab-cw`, for `lab-gpu`, used with `use('delegates').act(id)`.
  - **R22 (facts).** The ordinary-day example invented a Pinboard reactor; the doc said `store new` without `slop`; the test command's `-run` regex named no real tests; phase 1 counted "8 Via assignments" without evidence; phase 4 still said `actAs` "narrows". All fixed against the code (`apps/pinboard/actor.js`, `pkg/host/*_test.go`, `api.go:41,43,55`, `mcp.go:86`).
- Added section 15, a glossary of 31 terms, marking proposed ones.
- Checked code-block widths: `awk '/^```/{c=!c; next} c && length($0)>95' design-doc/01-*.md` prints nothing.

### Why
- The skill asks for one more whole-document read after revising. Without it, R18 and R19 would have reached the intern: a migration that silently drops a security property, and a rule that blocks the feature the design is for.

### What worked
- Writing the review notes before editing (Step 3), and asserting each replacement matched exactly once, kept the edits small and checkable.

### What didn't work
- My own first replacement diagram for section 6 was unreadable (crossed arrows in plain text); I replaced it with a two-column SOURCES/CEILINGS table.

### What I learned
- "Generalize the share-link rule to every grant" sounds like a pure simplification but is a semantic change for direct grants. A generalization has to be checked against the cases that today sit outside the special case.

### What was tricky to build
- Keeping guests safe and still useful. The old rule tested the kind and blocked every write verb. That was harmless only because guests could not hold tokens. Once guests can have agents, the rule has to say what it protects (things outside a store).

### What warrants a second pair of eyes
- D3/R18: whether issuer liveness for direct grants is wanted at all. The alternative is to keep it for invites only, which keeps a special case but changes nothing for existing grants.
- O6: trust as a grant to `app:<app>`.

### What should be done in the future
- Validation, relations, upload (Step 5).

### Code review instructions
- Read the guide top to bottom; then check 7.2-7.5, 9.2 and 9.3 against Steps 3-4.

### Technical details
- Final size: see `wc -l` in Step 5.

## Step 5: Validation, commit and upload

The ticket passes `docmgr doctor`, is committed on local main (`63371f6`, not pushed, as the user asked), and the guide is on reMarkable.

### Prompt Context
**User prompt (verbatim):** (see Step 1)

**Assistant interpretation:** Close the deliverable: hygiene, commit, upload.

**Inferred user intent:** The guide in the ticket and on the device.

**Commit (code):** N/A (ticket-only commit `63371f6`)

### What I did
- Related seven source files to the guide (`principal.go`, `check.go`, `web.go`, `platform.go`, `actors/modules.go`, `verb.go`, `manager.go`) and the probe and trace scripts to this diary; changelog entry; `docmgr doctor --ticket SLOP3-028 --stale-after 30`: "All checks passed".
- Committed the ticket: `63371f6 SLOP3-028: intern guide to one Principal (grants and delegates), evidence, diary` (22 files). `.idea/` left untracked.
- A small-model helper uploaded the guide per the remarkable-upload skill: `remarquee upload bundle design-doc/01-…md --name "SLOP3-028 One Principal intern guide" --remote-dir "/ai/2026/11/28/SLOP3-028" --toc-depth 2 --non-interactive` → `OK: uploaded SLOP3-028 One Principal intern guide.pdf -> /ai/2026/11/28/SLOP3-028`. No `--force`, no auth retry.

### Why
- The skill's delivery policy: one upload; its `OK: uploaded` result is the evidence.

### What worked
- Everything on the first try.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Evidence level: cloud delivery confirmed by the CLI; physical device sync not checked.

### What should be done in the future
- The user decides on phase 0 (the `use('platform')` escalation fix on main) and on D3 (issuer liveness for direct grants).

### Code review instructions
- `git show 63371f6 --stat`; read `design-doc/01-…md`.

### Technical details
- Sizes: guide 1031 lines; evidence reports 350 / 497 / 306 lines.

## Step 6: Why the bug keeps appearing, and the roots (guide v2)

The user asked whether the escalation comes from something systemic, and whether an API could make that kind of error impossible to write. Then they asked what the remaining "deliberate root switches" are and whether they are necessary. The answers became a new section 10 of the guide: three properties of today's API (counted), an opaque `Principal` with a small grammar of narrowing operations, permits as proof that a check ran, refs and what-ifs, and a list of every root switch with a verdict. Two earlier recommendations changed: store-to-store calls now default to the caller (D7 reversed), and trusted modules become trust delegates (O6 answered).

### Prompt Context
**User prompt (verbatim):** "is the bug coming fromo something systemic, can we design an API that would make tis kind of errors impossible to express? based on a core composable grammar component API or so?"

**User prompt (verbatim):** "What's the deliberate root switches, and are they necessary"

**User prompt (verbatim):** "yes. Then, write a full artifact detailing how the new design works and what these conditions are that it addresses and how they work, in a textbook authoring style, explained to a new intern new to the subject and te codebase. Have the artifact crossread by a subagent that has the persona of that new intern and student/new programmer who doesn't know anything about the context and concept reread and point out confusing points, pedagogical order, words or concepts introduced without explanation or pedagogical progression, etc... then update the artifact"

**Assistant interpretation:** Fold the two answers into the guide and re-upload it under a new name; then a textbook-style artifact, a cross-read by an intern-persona subagent, and a revision.

**Inferred user intent:** A design that removes the bug class, not just the bug, and an explanation a newcomer can learn from.

**Commit (code):** N/A

### What I did
- Counted the hand-built authority sites at `5f1253a` with `scripts/04-authority-sites/count.sh` (output `count.out`): 17 `PersonAs`/`PersonPrincipal` calls, 6 `access.Principal{…}` literals, 10 assignments to `Kind`/`Scopes`/`TokenID`/`Via`/`Trusted` on an existing principal, 10 `store.Who{…}` literals.
- Wrote section 10 (`scripts/05-guide-v2/new-section-10.txt`) and applied it with `scripts/05-guide-v2/edits.py`, which asserts that each replacement matches once. It renumbers sections 10-15 to 11-16, reverses D7 and O1, answers O6, adds D10 and D11, adds the `app` holder, updates phases 2, 4 and 5, the tests and the glossary.

### Why
- The bug class is "authority is data any package can write". A fix for one site leaves the other 40-odd. Go's unexported fields can turn the rule into a compile error.

### What worked
- `authz.CodeRight` (`pkg/authz/code.go:10-21`) already uses the witness pattern, so the proposal generalizes something the codebase does once rather than introducing a foreign idea.

### What didn't work
- The first count script used `tee /dev/stderr` with `> count.out 2>&1`. Opening `/dev/stderr` reopened the output file and truncated it, so the first three sections vanished, leaving only the `Who` lines with a stray `10` in the middle. Rewritten to print and count without `tee`.
- I had told the user "12 in-place mutations" from an unfiltered grep; the filtered count is 10 (the other matches were a `row.Scan`, `WhoamiOut`, `slices.Contains` reads and a Visitor copy).
- `docmgr doctor` failed on `scripts/05-guide-v2/new-section-10.md`: "frontmatter delimiters '---' not found". Any `.md` in the ticket counts as a document. Renamed it to `.txt`.

### What I learned
- A guarantee like "no derivation widens" is only as strong as the list of places that can start a new root. Making that list explicit (credentials, `a.Self()`, the kernel) is what makes the guarantee checkable.

### What was tricky to build
- Deciding which root switches are inherent. The app acting as itself (own-store writes with `write: self`, reactors) is the app model and cannot go. The trusted module's no-person admin reads looked like a fourth kind of root until it became a delegate held by the app, issued by the trusting admin, which keeps today's "current while that admin is an admin" rule.
- Held delegates (`use('delegates').act(id)`) are also a switch when used inside Bea's event, so they go through `a.Self().Using(id)`. That keeps "every switch is spelled `Self`" true.

### What warrants a second pair of eyes
- D7 reversed: existing apps that rely on store-to-store calls acting as the store need `{as: 'self'}`.
- The trust delegate's subject is the trusting admin, so log rows for a trusted reactor's reads name that admin, with the app and store as holder and cause.

### What should be done in the future
- Upload v2; write the textbook artifact; intern cross-read; revise.

### Code review instructions
- `scripts/05-guide-v2/edits.py` shows every change as an old/new pair; section 10 of the guide is new.

### Technical details
- Guide v2: 1161 lines. `docmgr doctor --ticket SLOP3-028 --stale-after 30`: all checks passed.

## Step 7: Guide v2 on reMarkable, and the textbook's first draft

Guide v2 went to reMarkable under a new name, leaving the first upload and its annotations alone. Then I wrote the textbook the user asked for: an HTML artifact that teaches the design from nothing, for an intern who knows neither the subject nor the codebase. It is published as version 1 and is now with a reader playing that intern.

### Prompt Context
**User prompt (verbatim):** (see Step 6, third prompt)

**Assistant interpretation:** A separate, self-contained teaching text (not the design guide), in the textbook skill's style, with figures and self-checks; then an independent naive-reader review; then a revision.

**Inferred user intent:** Something a newcomer can actually learn the design from, tested on someone who does not already know it.

**Commit (code):** N/A

### What I did
- A small-model helper uploaded guide v2: `OK: uploaded SLOP3-028 One Principal intern guide v2.pdf -> /ai/2026/11/28/SLOP3-028` (no `--force`).
- Loaded the textbook-authoring and artifact-diagramming skills, and ran the Artifact quickstart (plain page; no type fits a textbook).
- Captured real Go compiler errors for the opaque-type argument with a ten-line module (`scripts/06-opaque-demo/`, output `build.out`, Go 1.25.5):
  `cannot refer to unexported field subject in struct literal of type access.Principal`, `undefined: identity.personAs`, `p.limits undefined (cannot refer to unexported field limits)`.
- Wrote `design/02-one-principal-textbook.html`: 8 chapters (1-4 today, 5-8 proposed), 5 inline SVG figures (request path, the two paths of the bug, the level ladder, the derivation tree, the two store-call modes), definition boxes at first use, 15 self-check questions with answers, a level calculator that prints trace lines in slop's style, a summary and a glossary.
- Published: https://claude.ai/artifact/16AFEFed1SCWtUr8LGs2qW (version 1, label "First draft").
- Started the cross-read: a fresh subagent with the intern persona, told to read only the HTML file, writing a review doc and its own diary in this ticket.

### Why
- The guide is a reference for implementers; the textbook is ordered by what a newcomer needs first: the two questions, today's model, one bug in detail, the conditions behind it, then the design.
- Quoting the real code (`platform.go:33-47`, `actAs`, `web.go:52-56`, `turn.go:15-23`, `code.go`) and real outputs (the probe, a real trace, real compiler errors) keeps every claim checkable.

### What worked
- The bug makes a good spine: Chapter 3 shows it, Chapter 4 generalizes it, Chapter 6 shows the same line failing to compile.

### What didn't work
- N/A so far.

### What I learned
- `authz.CodeRight` is the best teaching example: the codebase already uses the pattern once, so the design reads as an extension rather than an import.

### What was tricky to build
- The textbook skill forbids analogies, and slop's own vocabulary includes "door". I kept it as slop's term and defined it precisely.

### What warrants a second pair of eyes
- That is the cross-read's job; results in Step 8.

### What should be done in the future
- Revise from the review and republish.

### Code review instructions
- Open the artifact link; the source is `design/02-one-principal-textbook.html`.

### Technical details
- Fonts: IBM Plex Sans and Mono, Source Serif 4 (Google Fonts). Theme tokens for light and dark.

## Step 8: The intern cross-read, and the textbook's revision

The intern-persona reader returned 76 findings: 2 blockers, 31 "slowed me down", 43 minor (`reference/08-intern-cross-read-of-the-one-principal-textbook.md`, with its own diary `reference/09-diary-intern-cross-read.md`). I fixed all 76, restructured the textbook from 8 to 9 chapters, checked the calculator with the reader's own harness, and published version 2.

### Prompt Context
**User prompt (verbatim):** (see Step 6, third prompt)

**Assistant interpretation:** Revise the artifact from the cross-read.

**Inferred user intent:** A text that a real newcomer can follow, not just one its author can.

**Commit (code):** N/A

### What I did
- Read the whole review. Its two blockers:
  - **F9/F40: "admin" meant six things**, and the delegate's `Admin` flag read as a level and worked backwards (having it gives more).
  - **F59: the minter section contradicted itself.** It said "no way to construct it from outside" and also "startup code creates three", and it never said how a test could check who receives one.
- Restructured:
  - a new 2.1 on people, roles and audiences, with a box "Five things called admin";
  - the delegate flag is called "admin power" in the textbook (the guide's field `Admin`);
  - Chapter 5 split into "Grants and delegates" and "The level function with chains", with a today-to-proposed mapping table;
  - the confused-deputy box moved to where it is used (8.2).
- Defined what was missing: event, kernel, binding, trusted module, manifest, rules and floors, effects and `govern`, collections, eval, view (the server record), property test. Glossary grown from 34 to 67 entries.
- Spelled out the bug's last step (F20): without scopes, `Role()` returns admin, the admin audience gives `admin` on `mias`, and `grant.set` passes. Added a key to the code's names (F21) and the manifest and policy lines for `pf` (F18). Said once that `grant.set` and `grants.set` are the same operation (F19).
- Fixed the minter blocker honestly: `access.NewMinters()` is exported, so Go cannot stop other callers. A source-reading test enforces that only `pkg/host` calls it and only three packages hold a `Minter`. Added a table of what the compiler guarantees and what a test guarantees, and changed the header's promise to match.
- Redrew Figure 3 for the worked example (one source, three ceilings, no grant on `lab-cw`) and put it after d1/d2. Figure 4 now uses d1/d2 and `identity.personAs`. Added colour legends to the captions.
- Calculator: prints "no cap"; d1/d2 listings show admin power and effects; the three experiments name their exact inputs.
- Showed the whole demo file with line numbers (F53), said the zero `Principal` means nobody (F52), and corrected which errors match which condition (F51).
- My own reread caught three more errors, fixed in the publish's `edits`:
  - "view may call read-only actions" was wrong: actions declare their own level and may write as the actor;
  - permits are made by `Decide`, not by minters;
  - the trust delegate's liveness rule is now stated exactly.
- Ran the reader's harness (`scripts/07-calc-check/run-calc.js`, copied from their scratchpad) on version 2; output `calc-traces-v2.txt`.
- Published version 2 of https://claude.ai/artifact/16AFEFed1SCWtUr8LGs2qW ("Revised after intern cross-read").

### Why
- The skill's warning held: "An author's reread does not constitute independent reader testing." My own reread of v1 had missed both blockers.

### What worked
- The persona brief: "read only this file; anything that needs outside knowledge is a finding". The reader also ran the calculator script under Node and found three experiments that showed nothing (F44-F46), which a reading alone would not have found.
- The calculator results on v2:

  | Experiment | Before | After |
  |---|---|---|
  | Admin power: Ada is a platform administrator, d1, `kitchen` | `admin` with admin power | `interact` without it |
  | Issuer: Ada's session, `kitchen` | `interact` with Olga | `none` without Olga |
  | Revocation: d2, `lab-cw` | `interact` | `none` once d1 is revoked |

### What didn't work
- Version 1's promise that "every new word is in a box and in the glossary" was false for at least 16 terms (F1).
- Version 1's header said "the compiler rejects them", which was not true for minters.

### What I learned
- A word with several meanings in the codebase ("admin") needs an explicit disambiguation box before the chapter that depends on it, and a new field should not reuse one of those meanings.
- Saying exactly where the compiler's guarantee ends (Section 7.3's table) makes the rest more credible, not less.

### What was tricky to build
- The issuer rule's recursion (F48): the design does not settle how deep an issuer's own level is checked, or how cycles are avoided. The textbook now says so instead of implying a complete rule. This is also an open point for the design guide.

### What warrants a second pair of eyes
- A second cross-read of version 2 by a fresh reader, to see whether the restructuring introduced new gaps.
- The issuer-recursion question, as a design decision, not a writing one.

### What should be done in the future
- Add the issuer-recursion question to the guide's open questions (O8).

### Code review instructions
- Compare versions 1 and 2 with `git diff` on `design/02-one-principal-textbook.html`; check fixes against `reference/08` by finding number.

### Technical details
- v2: 9 chapters, 5 figures, 19 self-checks, 67 glossary entries.

## Step 9: Building it: phase 0, and the build in six slices

The user asked to build the whole design, then write a project report for the Obsidian vault, then persona-test Grove. I updated the SLOP3-027 plan so its P2a and P2b point at this ticket, made a durable worktree, fixed the `use('platform')` escalation (phase 0) with a regression test, and split phases 1-7 into six sequential slices run by subagents. Each subagent keeps its own diary.

### Prompt Context
**User prompt (verbatim):** "yes, update. Then build the whole thing. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

After the 028 stuff is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).      
 Commit and push the bsidian vault when done (go-go-parc vault).   

Then 027, exercise using cosplay persona testing (people doing actual research using grove for their coding agents, you can use pi deepseek / glm agents) See https://parc.yolo.scapegoat.dev/note/projects/2026/11/25/project-report-slop-v3-persona-testing-of-the-javascript-apis-browsers-new-personas-and-the-fixes-they-found-a-technical-deep-dive (or ~/code/wesen/go-go-golems/go-go-parc and also the playbook https://parc.yolo.scapegoat.dev/note/research/playbooks/agents/playbook-comparing-coding-agent-configurations-on-the-same-design-and-implement-tasks whch could give some idea).

But basically, make up some personas that then test the grove system and the CLI and how to use it, and iterate. We have done this befor for slop itself, you shoul dbe able to find diaries and esign docs too."

**User prompt (verbatim, mid-turn):** "You can use subagents as appropriate for impementing"

**Assistant interpretation:** Implement SLOP3-028 phases 0-7 on a branch (Grove adapts where the design touches it); then the vault report (commit and push the vault); then persona testing of Grove with iteration.

**Inferred user intent:** Land the identity refactor end to end, document it publicly, then prove Grove works for real users.

**Commit (code):** fbf7251 — "actors: use('platform') keeps the caller's token scopes (SLOP3-028 phase 0)"

### What I did
- SLOP3-027: design-doc 01 gained "After SLOP3-028" (mapping and order); P2a/P2b ticked as moved; a persona-testing task. Committed on main as `3a1434f`.
- Worktree: `git worktree add -b task/slop3-028-one-principal /home/manuel/code/wesen/slop-worktrees/slop3-028 task/slop3-027-grove-workbench`. It is outside the scratchpad, so a cleanup cannot remove work, and stacked on SLOP3-027 because the refactor replaces that branch's P1 and Grove must follow it. `origin/main` is still `c5c6658`, so the stack needs no rebase.
- Baseline: `GOWORK=off go test -tags sqlite_fts5 ./...` exits 0.
- Phase 0: `platform.go` restores `Kind` and `Scopes` from the visitor as `actAs` does. `TestPlatformKeepsTokenScopes` (in `pkg/host/authority_test.go`) is the probe made permanent. With the fix reverted it fails with `the limited token set a grant on mias through use('platform'): map[ok:true]`; with the fix it passes. `./pkg/host ./pkg/doors/...` are green.
- Sliced phases 1-7 for subagents:

  | Slice | Content | Guide phases |
  |---|---|---|
  | A | access model in memory: new Principal shape, Limits/Meet, tokens as one-link chains, audience lowering, chain ceilings, `Allowed` replacing `callable`, Effect-only verbs, `store.root` | 1 (shape), 2, part of 3 |
  | B | `identity.Authenticate`; `tokens` → `delegates` migration; `slop delegate`; device login | 1 (auth), 3 |
  | C | no rebuilding: views keep a credential ref, the actor runtime keeps the event Principal, one module bridge, `a.Self()` with cause, `use('stores')` default caller, permits and `store.Do`, opaque fields, minters, kernel root | 4, 10 |
  | D | grant issuers, invites, trust delegates | 5 |
  | E | Visitor projection, claims, budgets, via kinds renamed, Grove follows | 6 |
  | F | pairing, `agents` capability and policy cell, People and agents page, store/app-held delegates, Grove identities from claims | 7 |

### Why
- Each slice keeps the tree green and builds on the previous one, so they run in order, not in parallel.
- Slice A keeps `ctx.visitor.via.kind` unchanged, so Grove keeps working until slice E renames the kinds.

### What worked
- Phase 0 is three lines; the hard part was proving the test catches the bug, done by reverting the fix and watching it fail.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- Slicing so that every slice leaves a working system. Tokens become one-link chains in memory first (A), and their storage changes second (B), so the access rules can be tested before the migration.

### What warrants a second pair of eyes
- Each slice's diff; I review each report and rerun the suite before the next slice starts.

### What should be done in the future
- Run slices A-F; then the report; then persona testing.

### Code review instructions
- `git -C /home/manuel/code/wesen/slop-worktrees/slop3-028 show fbf7251`

### Technical details
- Branch stack: `c5c6658` (origin/main) ← SLOP3-027 (9 commits) ← `fbf7251`.

## Step 10: Slices A-F landed; PRs, and the vault report

All six slices are on `task/slop3-028-one-principal` (18 commits after phase 0), each verified by rerunning the full suite before the next began. Both branches are pushed and have PRs: #59 (SLOP3-027, Grove) and #60 (SLOP3-028, stacked on #59). The project report is in the go-go-parc vault and pushed.

### Prompt Context
**User prompt (verbatim):** "yes  and  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).      
 Commit and push the bsidian vault when done (go-go-parc vault).   

once slice F is done"

**User prompt (verbatim):** "then continue with 027"

**Assistant interpretation:** After F, push the branches and open PRs, write and push the vault report, then start Grove persona testing.

**Inferred user intent:** Make the refactor reviewable and documented, then test Grove with realistic users.

**Commit (code):** fbf7251 … 3dabfca (branch); docs on main up to c98817f

### What I did
- Reviewed each slice report and accepted or redirected its open decisions:
  - A: alarms lose `eval` through trusted modules (kept).
  - B: identity may import access and rt but not net/http (kept); `token`/`tokenId` keys stay in the credentials file because slop v2 shares it.
  - C1: `{as:'self'}` was not capped by the binding (moved to C2); cross-store reads use the event's principal (kept).
  - C2: the preview key lives in memory; a read-only principal causes no writes (kept).
  - D: claimed grants would die after migration 015 (fixed in E).
  - E: declined my claims-subset rule, which would refuse the guide's own example; Grove checks the narrowing itself (accepted, my rule was wrong).
  - F: added a consent sheet per pairing (kept, as guide 9.5 asks).
- Checked F's screenshots for pairing codes (both redacted) and deleted `.playwright-mcp/`, which held a code.
- Pushed both branches; opened #59 and #60; rebased and pushed the docs on main.
- Vault: `Projects/2026/11/28/PROJECT REPORT - slop v3 - One Principal - … - A Technical Deep Dive.md` (463 lines), go-go-parc `ecf335e`.
- Started SLOP3-027 persona round g-1 with a subagent (harness in SLOP3-027 `scripts/11-persona-grove/`).

### Why
- The coordinator reruns the suite after each slice because a slice report is a claim.

### What worked
- Thin, ordered slices with explicit out-of-scope lists: no slice had to undo another's work, and each found at least one problem in the previous ones (handoff regression, empty store list, claimed grants, the binding cap).

### What didn't work
- My slice E brief gave a wrong rule (claims subset at mint); the implementing agent caught it against the guide's own example.

### What I learned
- Whether slop or the app checks a piece of data depends on whether slop knows what "narrower" means for it. For limits, slop does; for claims, only the app does.

### What was tricky to build
- Keeping the branch green across a change of the principal's representation, its storage, and its construction rules, in that order.

### What warrants a second pair of eyes
- PR #60's behavior-change list; the D3 measurement on staging before deploy.

### What should be done in the future
- Persona testing of Grove (running); a cost measurement of `Decide`, issuer checks and `Resume` under load.

### Code review instructions
- `gh pr view 60`; the slice diaries `reference/10`-`16`.

### Technical details
- Branch diff over SLOP3-027: 208 files, +10,259 / -2,666; migrations 013-019.
