Report:

## What I did

- Recorded the acceptance result as evidence: **poll 28/28, board 26/26, qa 29/29** (83 subtests), run by an unseen Go suite in `pkg/host`, one subtest per rule, on the committed tree at `5922534a` on a fresh server. Nothing to diagnose; every subtest passed.
- Wrote **Step 5** in the ticket diary (`ttmp/2026/12/01/SLOP3-032-A--…/reference/01-diary.md`) using the investigation format: prompt verbatim, result, what worked/didn't, review instructions, technical details.
- Added a **"Friction summary over the three apps"** section covering the three requested points:
  - **Help pages used and their gaps**, named individually: `building-apps` (no runnable Playwright driver for a normal app; no pointer to `slop help chat` as the multi-person reference), `actors`/`capability-agent` (the decisive "`agent` exists only for pages; an actor uses `sample`" sentence is buried/hard to find), `capability-db` (no "rules are per path, a field cannot be hidden" statement, which the Q&A draft needed), `app-manifest`/`capability-slop`/`chat` (accurate, nothing wrong), `cli-reference-guide` (no non-interactive local token), and `deploying-apps` (which I skipped and paid for).
  - **Commands/APIs/errors that surprised me, with exact text**: `files.push needs ifAt: the snapshot the ref points at now (0: it does not exist yet)`; `invalid_argument: a subject is usr_…, vis_…, store:<id>, @guest, @member or @subscriber`; `store.new` → 409; used-up invite → 403 `invite_invalid`; `--write goes with --as`; `capability_removed: unknown method slop.visitor`; `"write": "self"` refusing even an owner's CLI write; page-only `agent`; session history per key; fake-engine answers; and the `[hidden]` overlay message.
  - **Where the time went** (browser driver ~40 min, the `agent` pivot ~15, the draft-visibility question ~10, small setup frictions ~15, two real bugs caught only by the browser runs ~10) and **what I would read first** (a 7-item reading order starting at `slop help chat` + `apps/chat`, then `actors`/`capability-agent`/`capability-db`, the harness/chat test, `run.mjs`, and `deploying-apps` in full).

## Testing

No tests were run in this task (per instruction no app code changed); I verified instead that `git diff --name-only 5922534a HEAD` lists exactly one file, the diary, and that `git status` is clean.

## Not done

- No app code changed or committed, as instructed. The documentation gaps above are left for a separate change.
- The acceptance suite itself is not in this tree, so its file paths are not cited; the result is recorded as given.

## Commit

- `813ef83a` ttmp: close SLOP3-032-A with the acceptance result and a friction summary — diary only (117 insertions, 1 deletion, one file).
