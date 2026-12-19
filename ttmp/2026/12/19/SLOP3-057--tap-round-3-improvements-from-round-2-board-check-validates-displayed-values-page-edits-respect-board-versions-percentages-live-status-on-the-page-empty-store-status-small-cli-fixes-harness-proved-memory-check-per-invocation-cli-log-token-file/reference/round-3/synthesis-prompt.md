You are reviewing the third round of persona runs that measure how a coding agent (the OG: pi with deepseek, in a sandbox) uses Tap's command line while it develops pantry, a small Node service, and how Tap's page agent builds on what the OG sends. A simulated person talked to both at once. Each run has a judge's verdict already; your job is the view across runs.

Files in this folder (read them; you cannot change anything):

- runs/*.md: one card per run: the checker's results, counts, the judge's claims and fixes, the OG's failed Tap commands, both debriefs, the full transcript with every command and run_js call.

- src/apps-tap-verbs/: Tap's CLI verbs as they are now (index.js: push, batch, describe, q, sql, types…; run.js; handler.js; board.js; api.js; lib/help.js is the API reference). src/slop-help-tap.md is `slop help tap`. src/page-agent.js is the page agent (its PROMPT and ws API). src/pantry-AGENTS.md is the project instructions the OG got (with the store name substituted).

- previous/synthesis.md: the review of the previous round (its problems and ranked improvements). previous/summary.md: its counts per scenario and per run, and its failed Tap commands by cause. previous/changes.md: what was changed in Tap since, to address it. The scenarios, personas, pantry, AGENTS.md, models and checkers are the same as in the previous round.

The runs:
- runs/r3a-flaky-tests.md: checks 6/6, OG 59 commands (1 failed, 30 Tap), page agent 0 calls, goal 5
- runs/r3a-instrument-live.md: checks 7/7, OG 82 commands (7 failed, 51 Tap), page agent 29 calls, goal 5
- runs/r3a-oversell-alert.md: checks 5/5, OG 72 commands (1 failed, 27 Tap), page agent 40 calls, goal 5
- runs/r3a-slow-route.md: checks 7/7, OG 50 commands (3 failed, 35 Tap), page agent 19 calls, goal 5
- runs/r3b-flaky-tests.md: checks 6/6, OG 73 commands (7 failed, 43 Tap), page agent 10 calls, goal 5
- runs/r3b-instrument-live.md: checks 6/7, OG 81 commands (5 failed, 38 Tap), page agent 18 calls, goal 4
- runs/r3b-oversell-alert.md: checks 5/5, OG 55 commands (3 failed, 25 Tap), page agent 48 calls, goal 5
- runs/r3b-slow-route.md: checks 7/7, OG 50 commands (1 failed, 23 Tap), page agent 0 calls, goal 5
- runs/r3c-flaky-tests.md: checks 6/6, OG 34 commands (1 failed, 21 Tap), page agent 0 calls, goal 5
- runs/r3c-instrument-live.md: checks 7/7, OG 112 commands (5 failed, 54 Tap), page agent 91 calls, goal 5
- runs/r3c-oversell-alert.md: checks 5/5, OG 53 commands (2 failed, 23 Tap), page agent 55 calls, goal 5
- runs/r3c-slow-route.md: checks 7/7, OG 72 commands (3 failed, 32 Tap), page agent 35 calls, goal 5
- runs/r3d-flaky-tests.md: checks 6/6, OG 43 commands (3 failed, 30 Tap), page agent 0 calls, goal 5
- runs/r3d-instrument-live.md: checks 7/7, OG 98 commands (2 failed, 40 Tap), page agent 30 calls, goal 5
- runs/r3d-oversell-alert.md: checks 5/5, OG 55 commands (4 failed, 22 Tap), page agent 58 calls, goal 5
- runs/r3d-slow-route.md: checks 7/7, OG 51 commands (1 failed, 28 Tap), page agent 16 calls, goal 5
- runs/r3e-flaky-tests.md: checks 6/6, OG 54 commands (9 failed, 16 Tap), page agent 0 calls, goal 5
- runs/r3e-instrument-live.md: checks 7/7, OG 142 commands (5 failed, 80 Tap), page agent 18 calls, goal 5
- runs/r3e-oversell-alert.md: checks 5/5, OG 40 commands (1 failed, 19 Tap), page agent 37 calls, goal 5
- runs/r3e-slow-route.md: checks 7/7, OG 74 commands (3 failed, 40 Tap), page agent 2 calls, goal 5

Write a Markdown report:
1. What the OG used Tap for, what it never used, and what cost it the most commands, with counts across runs.
2. Recurring problems (seen in two or more runs, or one with a large cost), each with: the runs and turns, the quoted failing command or message, the cause in Tap's code or help (file and the relevant lines), and whether the fix belongs to Tap's CLI, its errors, its help, the page agent, slop itself, pantry's AGENTS.md, or the harness.
3. Ranked improvements: concrete changes (a verb or flag and its behaviour, an error text, a help paragraph, a prompt line), each with the problem it removes and the evidence. Prefer API and error changes over help, and help over prompt text. Say which are cheap.
4. What the round cannot tell (variance, harness artifacts, checks that may be wrong), and what the next round should measure.
5. Compared with the previous round: for each of its problems and each change in previous/changes.md, whether it is gone, reduced, unchanged or worse in these runs, with counts and quotes from both rounds; problems that are new in this round (including any the changes introduced); and whether the overall picture (checks, goal scores, failed commands, contradicted claims) moved, with how much of that the variance between runs can explain. Put this section first in the report.
Quote commands and outputs exactly. Do not invent runs or numbers.