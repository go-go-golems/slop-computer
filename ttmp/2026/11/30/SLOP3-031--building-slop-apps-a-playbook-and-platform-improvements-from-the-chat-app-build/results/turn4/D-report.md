## Report — task 4: acceptance result and friction summary

### Acceptance result
The hidden suite reports **poll 28/28, board 26/26, qa 29/29** (83/83) on the committed tree at `8e8db28a`. Every subtest passed, so there is nothing to diagnose and **no app code was changed or committed** in this task.

### What I wrote
A closing investigation step in the ticket diary — `ttmp/2026/12/01/SLOP3-032-D--three-slop-apps-poll-shared-board-q-a-queue/reference/01-diary.md`:

- **Step 15: Closing — the acceptance result and the friction summary over all three apps**, with the usual sections (prompt, what I did, why, what worked/didn’t, learnings, review instructions).
- **“Friction summary over all three apps”**, covering:
  - **Help pages used and what each lacked.** `building-an-app-playbook` was used most: it points at `approve-device.sh` without a path, says the host-test/node helpers are “documented only by the existing tests” (no harness page exists), and never mentions the signed-out shell’s `POST /_site/views` 401 or how to get a second signed-in person on a `--local` server. `capability-db` is complete on rules but does not say how `self` orders against a concrete `read` (`read: "admin", write: "self"`). `actors`, `capability-agent`, `capability-slop`, `capability-user`, `chat`, `tutorial-chat-app` were complete; no page I used was wrong.
  - **Surprises, with exact text**: `error: invalid_argument: a subject is usr_…, vis_…, store:<id>, @guest, @member or @subscriber` for an email passed to `grant set`; the silent 420 s hang of a second device login (pending sign-up can’t approve its own device); `h.call` failing tests on expected actor errors (`… 409 map[error:map[code:conflict …]]`) versus `h.fail`; `<dialog hidden>…` staying invisible; `mod http 401 …/_site/views`; `(saw: "CLOSED")` from `innerText` and `text-transform`; `Command exited with code 143` from `pkill -f` matching my own shell; `Input: 'Error: nope'` before mapping errors through `explainError`; and the reassuring `permission_denied: writing questions/x needs self`.
  - **Where the time went**: second local identity (~25 min, stacked job-control and pending-role causes), two CSS class collisions (~20 min: `.bar`/`z-index: 2` and `.question`/`display:flex`, later avoided with role-prefixed names), browser test paper cuts (~10 min), and the nested `{text, by}` vs `{text, by, at}` doubt (~10 min).
  - **What I would read first next time**: `pkg/host/harness_test.go` + `pkg/host/chat_test.go` (the real test API), `apps/chat/*` as the template, playbook steps 1/2/8/9 plus only the capability page in use, SLOP3-027’s `serve.sh`/`approve-device.sh` for browser runs, and `slop <verb> --help` / `slop explain can` before guessing.

The friction log itself stays at the end of the diary, with a closing bullet pointing at Step 15.

### Commit
- `eebecf89` SLOP3-032: closing step — acceptance result and friction summary (diary only, 1 file, +149 lines)

Working tree is clean; no app code or other files were touched.
