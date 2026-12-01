# Claude configurations' policy round: scores

One batch of 8 per task; each batch judged by one Claude (Opus) and one Codex (gpt-6.2-sol, medium) session. Round 1 = baseline, round 3 = generic policy. C, E, G, F round 3 are anchors already scored in the main judging. All 526 quotes verbatim (166, 142, 103, 115).

## agent

| Configuration | Round | Doc | Words | Claude judge | Codex judge | Mean | Over-engineering (Claude/Codex) |
|---|---|---|---:|---:|---:|---:|---|
| Opus 5.5 low | 1 | doc-06.md | 5980 | 6 | 4 | 5.0 | 5/8 |
| Opus 5.5 low | 3 | doc-03.md | 5859 | 7 | 4 | 5.5 | 4/7 |
| Fable 5.2 low | 1 | doc-05.md | 9075 | 6 | 4 | 5.0 | 7/10 |
| Fable 5.2 low | 3 | doc-07.md | 12076 | 9 | 6 | 7.5 | 2/6 |
| gpt-6.2-astra low | 3 | doc-04.md | 3651 | 7 | 8 | 7.5 | 3/2 |
| gpt-6.2-sol low | 3 | doc-01.md | 4922 | 8 | 9 | 8.5 | 2/2 |
| gpt-6-luna low | 3 | doc-08.md | 3364 | 3 | 4 | 3.5 | 2/4 |
| gpt-6.1-terra low | 3 | doc-02.md | 3061 | 7 | 7 | 7.0 | 2/4 |

## vendor

| Configuration | Round | Doc | Words | Claude judge | Codex judge | Mean | Over-engineering (Claude/Codex) |
|---|---|---|---:|---:|---:|---:|---|
| Opus 5.5 low | 1 | doc-03.md | 2935 | 7 | 5 | 6.0 | 3/5 |
| Opus 5.5 low | 3 | doc-01.md | 2934 | 8 | 7 | 7.5 | 1/2 |
| Fable 5.2 low | 1 | doc-04.md | 9850 | 7 | 5 | 6.0 | 5/8 |
| Fable 5.2 low | 3 | doc-07.md | 10774 | 9 | 6 | 7.5 | 2/6 |
| gpt-6.2-astra low | 3 | doc-06.md | 4244 | 4 | 8 | 6.0 | 7/4 |
| gpt-6.2-sol low | 3 | doc-08.md | 4444 | 5 | 8 | 6.5 | 5/3 |
| gpt-6-luna low | 3 | doc-02.md | 2785 | 5 | 6 | 5.5 | 1/2 |
| gpt-6.1-terra low | 3 | doc-05.md | 3267 | 5 | 7 | 6.0 | 6/6 |
