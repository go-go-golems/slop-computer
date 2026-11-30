---
Title: "Diary: derivation evidence"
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

# Diary: derivation evidence

This is the diary of the subagent that mapped where slop derives, copies, mutates or rebuilds an `access.Principal` after authentication, and what an actor sees of its caller. The deliverable is `06-evidence-principal-derivation.md` in this folder. The work was read-only on code: no file under `pkg/`, `cmd/`, `apps/` or `web/` was changed, no docmgr command was run, and nothing was committed.

## Step 1: Map the derivation sites and write the evidence file

I read the worktree at `5f1253a` (branch `task/slop3-027-grove-workbench`). I started from `access.Principal` and followed every place that turns one principal into another. Those are the doors, trusted and platform modules, page views and their RPCs, eval and app verbs, `actor.call --as`, `subjectPrincipal`, store-to-store calls, and the `actor.Visitor` boundary. First I diffed the branch against `origin/main` (`c5c6658`), so that code added on this branch (`TokenName`, `Visitor.Cred/TokenID/TokenName/Via`, `viaOf`, `door`, `CameWith`, `credOf`) could be marked **[branch]** in the report.

The result is one structured evidence file (§0 to §8) with file:line citations, a 25-row inventory of copy and rebuild sites, a hop-by-hop trace, and 17 oddities. The most consequential findings came from reading alone; none was executed. They are: `use('platform')` drops a token's scopes; a store-to-store callee's trusted and platform modules act as the *caller* store; and an actor's cross-store `db` reads rebuild the principal through `viewPrincipal`, which yields nil (anonymous) for store visitors.

### Prompt Context

**User prompt (verbatim, the coordinator's brief):** "You are mapping one part of the slop-computer codebase for a design guide. Read-only on code: do NOT modify any file under pkg/, cmd/, apps/ or web/. […] Your area is **every place a principal is derived, copied, mutated or rebuilt after authentication**, and how actors see their caller." The brief then lists seven questions: (1) trusted modules and platform calls, `actAs`, trust rows; (2) page views and RPC rebuilds; (3) eval, app verbs, `actor.call --as`, `subjectPrincipal`; (4) store-to-store calls, bindings, the `stores` policy, levels; (5) `Visitor`, `VisitorOf`, `storeVisitor`, `withLLM`, `Seen`, `ctxObject`, `viaOf`/`door`, sysreact, and the `.d.ts`; (6) every `inner := *p`, `.Via =`, `PersonAs(`, `PersonPrincipal(`, `&access.Principal{` outside tests; (7) a representative trace from a page button through `use('stores').open('crm').call('add', …)`. It also asks for two files: a report and this diary.
**Assistant interpretation:** Produce current-behavior evidence for an intern guide that will propose deriving (narrowing) principals instead of rebuilding them from ids. Do not propose designs in the evidence file.
**Inferred user intent:** Give the design author a complete, citable inventory of every rebuild and copy, so the refactor's scope and risks are concrete.
**Commit (code):** none (read-only; no commits, as instructed).

### What I did

- Loaded the diary skill and its investigation-entry and evidence-levels references.
- Diffed the branch against `c5c6658` for `pkg/access pkg/actor pkg/commands pkg/doors pkg/apptypes` to mark branch-only code.
- Read in full or in part:
  - `pkg/access/principal.go` and `check.go` (AudienceOf, Matches, level, kindCap, deadLink)
  - `pkg/doors/web/web.go`, `pkg/doors/api/api.go`, `pkg/doors/mcp/mcp.go`
  - `pkg/doors/actors/{modules,platform,modworkshop,modsystem,door,room,sample}.go`
  - `pkg/policy/{modules,policy}.go`
  - `pkg/actor/{actor,manager,modules,catalog,sysreact}.go`
  - `pkg/registry/{bindings,registry,documents}.go`, `pkg/caps/db/db.go`, `pkg/caps/sample/sample.go`
  - `pkg/doors/pages/{views,actors,live,storesrpc,registry,space,rtfiles,rtassets,preview,embed,apitoken,review,agent,sample,door}.go`
  - `pkg/rt/views.go`
  - `pkg/commands/{eval,appverbs,actors,access,preview,billing,policy}.go`, `pkg/verbs/verb.go`
  - `pkg/apptypes/actor.d.ts`, `web/runtime/src/caps.ts`
  - `pkg/host/visitor_via_test.go`, `pkg/host/authority_test.go` (to see which behaviors tests assert)
- Wrote `06-evidence-principal-derivation.md`, then re-grepped about 30 citations and corrected 8 line numbers with a small in-place replace script.

Commands run (all from the worktree root `…/scratchpad/g27`; read-only):

```
git log --oneline -3; ls pkg/ pkg/doors/actors pkg/doors/pages pkg/actor pkg/access pkg/commands
git log --oneline c5c6658..HEAD -- pkg/ ; git diff --stat c5c6658..HEAD -- pkg/ cmd/ web/
git diff c5c6658..HEAD -- pkg/access pkg/actor pkg/commands pkg/doors pkg/apptypes
cat -n pkg/access/principal.go pkg/doors/actors/modules.go pkg/doors/actors/platform.go pkg/doors/web/web.go \
       pkg/doors/actors/modworkshop.go pkg/doors/actors/modsystem.go pkg/doors/actors/door.go pkg/policy/modules.go
grep -rn -e 'Trusted' -e 'ModuleGrant' -e 'app\.trust' -e '"trust' pkg cmd --include='*.go' | grep -v _test.go
grep -rn -e 'Visitor{' -e 'VisitorOf(' -e 'storeVisitor(' -e 'CameWith(' -e 'withLLM(' -e '\.Seen(' pkg cmd --include='*.go'
grep -rn -e '\.Payer' -e '\.Scopes' -e 'a\.Visitor()' pkg --include='*.go'
grep -rn 'X-Slop-Via\|\.Via = ' pkg cmd --include='*.go'
grep -rn ':= \*p\b' …; grep -rn 'PersonAs(' …; grep -rn 'PersonPrincipal(' …; grep -rn 'access\.Principal{\|&Principal{' …
grep -rn 'ctxKey{}' pkg; grep -rn 'access\.System\b\|KindSystem' pkg cmd
grep -rn 'views.Open(\|&rt.View{' pkg; grep -rn 'Viewer(\|ActingApp(' pkg/caps/db pkg/registry
sed -n … (manager.go 330-440, 560-700, 727-741; actor.go 1-140, 660-700, 805-834, 860-960; modules.go 1-140, 570-717; …)
```

A first `grep … --include=*.go` with an unquoted glob failed under zsh with `(eval):1: no matches found: --include=*.go`. Quoting it as `--include='*.go'` fixed it.

### Why

- The design guide proposes that principals are only ever derived from the authenticated one. The evidence therefore had to show each place where one is instead rebuilt from a stored id, and what each rebuild loses (kind, token id, scopes, door).
- I marked branch-only code explicitly, as the coordinator asked, because the design will land on `main`, where `via` and `Cred` may not exist yet.
- I checked tests (`visitor_via_test.go`, `authority_test.go`) to separate behavior that tests assert from behavior I only inferred by reading.

### What worked

- Grepping for constructors and mutations (`PersonAs(`, `PersonPrincipal(`, `&access.Principal{`, `inner := *p`, `.Via =`) gave a complete list of 25 sites. Reading each call site explained why it exists.
- `pkg/host/visitor_via_test.go:52-98` confirmed several surprising behaviors: eval's door is "eval"; `--as` shows door "cli" with the admin's token as kind even for `--as anonymous`; a page guest is kind "session".
- `embed.go:157-161` states in a comment that a view keeps only its person and would shed a token's scopes. That corroborates the central finding.

### What didn't work

- The zsh glob failure above (`(eval):1: no matches found: --include=*.go`), fixed by quoting.
- My first draft had 8 wrong line citations (for example `check.go:142-147` for `Matches`, which is really `:124-129`, and `rtfiles.go:70-73`, which is really `:76-79`). A re-grep caught them, and I fixed them with a small Python replace that asserted each original string occurred exactly once.

### What I learned

- An `actor.Visitor` is the only identity that crosses into an actor. The principal itself never does: modules rebuild one from `Visitor.ID` or `Visitor.Payer` (`pkg/doors/actors/modules.go:192-214`, `platform.go:33-46`).
- `rt.View` keeps a person id (`pkg/rt/views.go:39`), not a principal, so every page RPC rebuilds one with `viewPrincipal` (`pkg/doors/pages/actors.go:22-31`). The actor's own `db` view reuses the same function (`pkg/actor/modules.go:285`).
- Trust is per app, re-evaluated on every call (in 3 to 4 places), and it turns a store principal into an admin for reads (`principal.go:95`, `check.go:98-101, 188-190`).
- `use('stores')` ignores both `Binding.Level` and the `stores` policy cap. Those two apply only to page db prefixes and `_stores` paths.

### What was tricky to build

- `a.Visitor()` returns the root event's raw visitor (`pkg/actor/modules.go:126-132`), whereas the handler's `ctx.visitor` is `Seen` plus `viaOf` applied to it (`actor.go:902-903`). Modules therefore see the id even when the page view hides it. I had to keep "what modules see" and "what JS sees" apart throughout the report.
- In a store-to-store call the visitor id is the *caller* store, while `a.App()` is the *callee's* app. So `actAs` yields `Store: caller` with `Trusted` from the callee's trust row. Spotting this required holding both sides of `modules.go:710` and `modules.go:195-200` at once.

### What warrants a second pair of eyes

- **The platform scope drop** (`pkg/doors/actors/platform.go:45`): a token caller's `use('platform')` op runs with session authority. That includes an admin token without the admin scope acting as a full admin. No test covers it. Inferred by reading only.
- **The callee-acts-as-caller-store behavior** in `actAs` and `platform` for store-to-store calls (`modules.go:195-200`; `platform.go:36-40`). This is a possible confused deputy: the callee's code borrows the caller store's grants.
- **The actor `dbView` for store visitors** (`pkg/actor/modules.go:285` → `pages/actors.go:30`): nil principal, so anonymous-level reads of other stores. Inferred by reading only.
- **`viaOf` defaults to "session"** for a Visitor with an id and no `Cred` (`actor.go:98-101`), which fails open for any future hand-built Visitor.
- **Sign-out does not close a person's views** (`live.go:413-419`).

### What should be done in the future

- A small host test per flagged item (platform with a read-only or no-admin-scope token; a store call into a trusted callee; an alarm's alias read) would turn the *(by reading)* claims into asserted behavior. That is out of scope here, since the work was read-only.
- When the design lands on `main`, re-check which **[branch]** items have merged.

### Code review instructions

- Start with `pkg/doors/actors/modules.go:145-214` (`callVerb`, `actAs`), `pkg/doors/actors/platform.go:24-75`, `pkg/doors/pages/actors.go:22-60`, `pkg/actor/manager.go:355-433` and `pkg/actor/modules.go:593-717`.
- Validate any citation with `grep -n` or `sed -n` on the worktree at `5f1253a`. To see the branch-only lines: `git diff c5c6658..5f1253a -- pkg/access pkg/actor pkg/commands pkg/doors pkg/apptypes`.

### Technical details

- Revision: `5f1253a` = `c5c6658` + SLOP3-027. The branch commits that touch identity code are `9e707bf` (via and credential) and `0f7a5ea` (eval effect and admin gate).
- The token-principal mutation appears twice, verbatim: `pkg/doors/web/web.go:56` and `pkg/doors/pages/apitoken.go:41`.
- `actAs` with token scopes, the load-bearing snippet:

```go
// pkg/doors/actors/modules.go:206-212
p := s.Web.PersonAs(context.Background(), person, "app:"+a.App())
…
if v.Scopes != nil {
	p.Kind, p.Scopes = access.KindToken, v.Scopes // TokenID/TokenName not restored
}
```
