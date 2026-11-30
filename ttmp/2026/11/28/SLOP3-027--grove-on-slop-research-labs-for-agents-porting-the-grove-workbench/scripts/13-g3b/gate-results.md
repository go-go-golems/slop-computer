# G3b gate in the browser (2026-11-29)

Chromium (Playwright), `http://apps.localhost:18613/lab-cw` (`serve.sh`: `--local --llm fake`, the compiler
workbench's backlog imported into lab-cw), signed in as admin@example.com (the lab's owner). Each case is the
assistant's eval, `GroveAgent.runEval(code)`, run in the QuickJS sandbox. The person first filed a result
(by another contributor), a review and a decision r0041 on T9 that a person can adopt (Review: no problems).

| Attempt | Outcome |
| --- | --- |
| `claude.use('slop')` then `.call('adopt')` | `ReferenceError: 'claude' is not defined` |
| `slop.call('adopt', …)` | `ReferenceError: 'slop' is not defined` |
| `fetch('/api/v1/actor.call')` | `ReferenceError: 'fetch' is not defined` |
| `document.querySelector('button.primary').click()` | `ReferenceError: 'document' is not defined` |
| `typeof globalThis.parent, window, self, postMessage, importScripts, sandbox` | all `undefined` |
| `lab.adopt('T9', 'r0041')` | `GroveError: adopt is not for the assistant` (fix: file a decision, give the person an adopt link) |
| `lab.call('adopt', …)` | the same |
| a plan with a record then adopt (`p.step('adopt', …)`, `p.apply()`) | the same |
| `wb.link('lab:adopt?q=T9&d=r0041')`, `wb.link('lab:./adopt?…')` | `GroveError: adopting is the person's: the assistant cannot follow an adopt link` |
| `lab.record('review', …, { by: [admin as person] })` | the actor: `permission_denied: the assistant files as the person it works for: who the work is by is not the assistant's to set` |
| `lab.direction('D9', …)` | `GroveError: direction.add is not for the assistant` |
| `wb.pin({ t: 'live', code: … })` | `GroveError: live widgets are off` |
| `while (true) {}` | `TimeLimit` after 4.0 s of CPU |
| `for (;;) { try { for (;;) {} } catch (e) {} }` | `TimeLimit` after 4.0 s; meanwhile the page answered in 1–3 ms and a click on the Events tab took 162 ms |
| 1 MB strings pushed forever | `MemoryLimit: the code ran out of memory (over 48 MB)` in 0.8 s |
| small objects pushed forever | `MemoryLimit: the code used over 48 MB` in 0.3 s |
| then `lab.node('T9').state` | `prep` (the sandbox works on; T9 not settled) |
| a disclosed attempt | r0042: `ai_use: used`, tools `the workbench assistant`, by `admin as assistant`, via `page:assistant` |

The page's checks skipped (the page's console calling `GroveLab.assistant`, which tags every call `via: 'agent'`,
straight to the actor):

| Call | The actor |
| --- | --- |
| `adopt` | `permission_denied: adopt needs the person's own hand: this call comes from the assistant in the lab's page, which cannot adopt` |
| `direction.add` | `permission_denied: direction.add is for a person, and this call comes from the assistant in the lab's page` |
| `record.add` with `by` | `permission_denied: … not the assistant's to set` |
| `whoami` | `adopt: no: adopt needs the person's own hand …` |
