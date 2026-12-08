---
Title: Implementation diary
Ticket: SLOP3-042
Status: active
Topics: [auth, security]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Cross-host sign-out implementation and validation.
---

# Implementation diary

## Step 1: Trace and fix the live-to-main sign-out gap

The local demo reproduced the user's symptom: signing out on the live host deleted only its host-scoped cookie and session, while the main host retained its separate session. The next sign-in handoff consequently signed the same person in again without showing the local email form. I implemented a one-use, person-bound handoff from the live-host logout to the main-host logout, which already invokes OIDC provider logout where configured.

### Prompt Context
**User prompt (verbatim):** "i logged in with the wrong identity and now it autosigns me in, after i sign out"
**Follow-up (verbatim):** "Is that something we should fix?"
**Implementation objective (verbatim):** "Ok. fix it. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"
**Assistant interpretation:** Make the live shell's Sign out end the current live session and corresponding main session, so signing in again can select an account; preserve live-view revocation and the provider logout behavior.
**Inferred user intent:** Sign-out should not appear to work while transparently restoring the old identity.
**Commit (code):** recorded in the next checkpoint.

### What I did
- Inspected `pkg/doors/pages/live.go`, `assets/shell.js`, `pkg/doors/auth/auth.go`, `pkg/identity/handoffs.go`, and existing live, identity and OIDC integration tests. Created SLOP3-042 on the existing clean `task/slop3-041-agent-images` worktree so the local image demo can also run the fix.
- On `POST /_site/logout`, authenticate the current live user and create a short-lived one-use handoff bound to their person ID and the configured main host; if that fails, report failure instead of pretending to sign out. Delete the live session, close its active views, clear its cookie, and return a server-generated main-host URL. Guest/anonymous logout has no main-host handoff.
- Added `GET /auth/live-logout`: consume the one-use code, require the dedicated logout purpose and the main host, and only call the existing main-host logout when the main session is the same person. A different main-host account is not logged out. Apply no-store and no-referrer to the handoff response.
- The shell follows the returned URL after a successful logout, or reports failure; the existing main logout calls the configured OIDC end-session endpoint when an ID token and provider support are present. Both live and main session deletion now report database failures instead of ignoring them.
- Documented scope in `pkg/doc/topics/60-server-configuration.md`: other independent live-host and other-device sessions are not revoked.

### Why
- Host-only cookies cannot be directly deleted by another host; a top-level navigation reaches the main host and sends its own cookie, including when the hosts are cross-site. A purpose-tagged, one-use code plus matching person prevents an arbitrary URL from logging out a different account. We reuse the existing hashed, expiring handoff store rather than introducing a long-lived bearer credential or embedding session cookies in URLs.
- Revoking every session belonging to a person would also sign them out on other devices and is not warranted by a current-browser sign-out. The existing session model does not track a shared browser family across different live hosts; the fix deliberately ends the current live host and main host, not every independent live-host session.

### What worked
- `go test -race ./pkg/host -run 'TestSiteHandoff|TestLiveLogoutRejectsExpiredAndWrongPurposeCodes|TestSignOutIsScopedToCurrentLiveHost|TestViewsEndWithTheirSession|TestOIDCSignIn' -count=1 -v`: all five passed. These tests cover cross-origin refusal, one-use/replay, expired and wrong-purpose tokens, mismatched main account, live view revocation, another live host remaining independent, and OIDC provider redirect with ID-token hint.
- `go test ./pkg/host ./pkg/identity/...`: both packages passed (51.520s and 0.557s). `go test ./pkg/doors/... ./pkg/identity/...` also passed.
- Built the branch and restarted the local Pi-backed demo server on port 18342. An independent headless Chromium browser signed in as `jig@example.test`, clicked the actual shell's Sign out, observed `/auth/session` report `signedIn: false` on the main host, returned to the app, and confirmed that Sign in displayed the email form instead of automatically restoring the identity. After rebuilding the final version, a second browser test signed in as `switch-check@example.test` and confirmed the resulting live principal had a different ID from `jig@example.test`.

### What didn't work
- The first browser probe attempted `page.goto` while the main host's root was still redirecting to its login page; Playwright reported `Navigation ... is interrupted by another navigation to ... /auth/login?return=/`. The second probe used a glob that treated the URL's `?` unexpectedly and timed out despite navigating to `/auth/login?return=/`. Waiting on a URL predicate for hostname and pathname fixed the test; neither failure indicated a product failure.

### What I learned
- Live-host and main-host sessions are separate host-scoped credentials. The live-host logout's existing same-origin guard must remain on the POST, and the main-host handoff needs to verify both token purpose and current main identity.
- The one-use handoff is person- and host-bound, not a general browser-family session identifier. It is a bearer URL usable once for two minutes by a browser already signed in as the same person; it cannot terminate another person's main session. No cookies or ID tokens are carried in it.

### What was tricky to build
- OIDC logout must be initiated from the main-host session because the ID token is stored there. A cross-origin fetch cannot perform provider logout correctly; navigating the shell through the validated main-host route preserves the browser redirect chain.
- A live host may be signed in as one person while the main host is signed in as another; silently logging out the latter would be incorrect. The test checks that mismatch and replay after consumption.

### What warrants a second pair of eyes
- Security review of the one-use logout handoff and any operational requirement for globally signing out all hosts/devices. Test actual production OIDC providers and cross-site cookie policies; the OIDC test uses a local fake provider. A missing or failed OIDC end-session endpoint cannot guarantee that the provider forgets its browser session.

### What should be done in the future
- If product requirements demand sign-out across every live host in one browser without revoking other devices, add explicit browser/session-family linkage and a cross-host logout protocol. The current scope is documented and intentionally avoids global account revocation.

### Code review instructions
- Start at `pkg/doors/pages/live.go:siteLogout`, `pkg/doors/auth/auth.go:liveLogout`, and `pkg/doors/pages/assets/shell.js`. Review `pkg/host/live_test.go`, `pkg/host/access_test.go`, and `pkg/host/one_principal_test.go`; run the race and full-package commands above. Visit the local demo, sign out, and check the next login prompt.

### Technical details
- Handoff token TTL is the existing `identity.HandoffTTL` (two minutes). Codes are hashed at rest and consumed once. The logout state is `identity.LiveLogoutState`. The live API is protected by `sameOrigin`; the handoff only accepts the configured main-host target and an authenticated same-person main session.


## Step 2: Commit and verify the local handoff

Committed the fix and its regression tests as `1604a7c3`. The locally running Pi-backed demo was rebuilt with this implementation, and a real browser confirmed both logout and switching to a different local account.

### Prompt Context
**User prompt:** See Step 1.
**Assistant interpretation:** Finish the reported identity-switching fix with tested commits and an evidence-backed diary.
**Inferred user intent:** A working local sign-out that does not automatically restore the previous account.
**Commit (code):** `1604a7c3` — "SLOP3-042: sign out live and main host sessions".

### What I did
- Checked off both ticket tasks, ran `docmgr doctor`, and committed the implementation, regression tests, configuration help and diary.
- Rebuilt and restarted the demo server with `--local --llm pi` on port 18342; an isolated browser signed in as `jig@example.test`, signed out, then signed in as `switch-check@example.test`.

### Why
- Tests against direct HTTP endpoints alone do not prove that the actual shell follows the handoff and renders a new account-selection form.

### What worked
- The browser result was `{mainSignedOut:true, originalKind:"user", nextKind:"user", differentIdentity:true}`. The prior targeted tests and full package tests are detailed in Step 1.
- `docmgr doctor --ticket SLOP3-042` passed. The local image demo remains reachable at `http://apps.localhost:18342/agent-images`.

### What didn't work
- No new failure; the two browser probe timing mistakes are recorded in Step 1.

### What I learned
- The fix does not automatically revoke independent sessions on other live hosts or other devices. Those remain intentionally separate and the behavior is tested and documented.

### What was tricky to build
- The demo server had to be rebuilt and restarted after the final handler error-path changes, not just after the first successful browser test.

### What warrants a second pair of eyes
- As in Step 1: real OIDC provider behavior, cross-site deployment cookies, and the identity-bound one-use handoff security contract.

### What should be done in the future
- If a single-browser all-host logout is needed, design explicit browser/session-family tracking rather than deleting unrelated sessions globally.

### Code review instructions
- Review `1604a7c3` and run the tests listed in Step 1. For the local demo, use port 18342 and sign in as `jig@example.test`.

### Technical details
- Sign-out uses a purpose-tagged two-minute one-use token stored only as a hash, with a main-host identity match before revocation.


## Step 3: Open the pull request

Published the current feature branch, including SLOP3-041 image support and SLOP3-042 sign-out, for review. The request was simply “ok, PR”; this is publication, not deployment.

- `git fetch origin main && git rev-list --left-right --count origin/main...HEAD` returned `0 5`; pushed `task/slop3-041-agent-images` to origin.
- Opened [slop-computer #66](https://github.com/go-go-golems/slop-computer/pull/66), documenting the local Pi/browser validation, automated checks, image retention and sign-out scope.
- Initial GitHub status: open, not draft, mergeable; `release / publish` queued.
