Task 4 is done. Here is the report.

## What the acceptance suite found

**qa 29/29, poll 28/28, board 26/26 — every subtest passed.** Nothing to diagnose. I verified the conditions it ran under: the tree at `6f36ab5f` is exactly what I committed (no uncommitted app files), and I re-ran my own three layers on that state — all 58 node tests pass, `TestQaApp`/`TestPollApp`/`TestBoardApp` pass.

## What I did in this task

No app code touched. I added one closing diary step (step 9) to ticket `SLOP3-032-C`'s diary with the friction summary over all three apps, and committed the diary alone (`1981961a`, one file, 86 insertions).

## The friction summary, in brief

- **Help pages**: the playbook and `tutorial-chat-app` carried all three apps; `actors`, `capability-db` and `capability-agent` were complete. Two gaps: the playbook names the host-test helpers without their signatures (the biggest repeated lookup), and `capability-agent` never says the policy cell must be on for the **admin's** audience too — that omission surfaced as a 30-second Playwright timeout in the qa e2e.
- **Surprises**: `slop call` errors go to stderr with exit 1; `mount set`'s "guests cannot read …" warning is intended state, not a to-do; a no-level caller gets `not_found`, not `permission_denied`; a page write below a rule is `invalid_argument` (the opposite of the app-level convention); `docs rm` on a `write: "self"` path refuses even the owner; and Playwright's two silent traps (`locator.disabled` → `undefined`; passing a Locator into `frameLocator().locator()` double-nests the frame, visible only in the error log).
- **Where time went**: e2e harness plumbing (~half of e2e time: server lifecycle, scripted device login, `pkill` matching itself, `set -e` silent exits, the sign-in bounce, the policy cell), then Playwright specifics, then host-test helper signatures, then node-test scaffolding — all harness, almost no app logic. **First read if starting again:** the playbook including Testing, `tutorial-chat-app` steps 1/8/9, then chat's four files and `TestChatApp` as working code of every pattern, with the e2e `run.sh` copied rather than assembled.

## Commits

- `1981961a` — diary: SLOP3-032-C closing step: the acceptance result and the friction summary (diary only; diff against `6f36ab5f` touches one markdown file)

The tree is clean, and the ticket's diary now covers all four tasks: three apps built and accepted, and the record of what the docs and harness cost along the way.
