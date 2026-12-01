# SLOP3-035 results


## agent: the policy comparison (six Codex configurations)

| Round | Mean words | Score (Claude / Codex / mean) | Over-eng. (Claude / Codex / mean) | R2–R5 (Claude / Codex) | E2 (Claude / Codex) | K1 decided (of 12) | Q1–Q4 mean | R6 yes |
|---|---:|---|---|---|---|---:|---:|---:|
| Baseline | 4491.33 | 5.33 / 5.67 / 5.50 | 5.83 / 6.83 / 6.33 | 24.83 / 16.17 | 0.00 / 2.67 | 11.83 | 3.27 | 3/12 |
| Slop policy | 3714.17 | 6.83 / 7.67 / 7.25 | 1.83 / 2.17 / 2.00 | 7.83 / 2.17 | 0.33 / 1.83 | 12.00 | 3.98 | 12/12 |
| Generic policy | 4029.33 | 6.50 / 7.17 / 6.83 | 3.17 / 3.17 / 3.17 | 9.83 / 4.50 | 0.50 / 1.83 | 11.83 | 3.75 | 12/12 |

### agent: per configuration and round (mean of both judges: score / over-engineering)

| Configuration | Baseline | Slop policy | Generic policy |
|---|---|---|---|
| gpt-6.2-astra low | 5.5 / 8.0 (3893w) | 7.0 / 2.0 (3083w) | 7.5 / 3.0 (3651w) |
| gpt-6.1-terra high | 5.5 / 7.5 (5149w) | 8.5 / 1.0 (3983w) | 7.5 / 3.5 (4413w) |
| gpt-6.2-sol low | 4.5 / 9.0 (6455w) | 7.0 / 3.5 (4862w) | 7.0 / 4.0 (4922w) |
| gpt-6-luna low | 5.5 / 4.5 (3983w) | 6.5 / 2.5 (3604w) | 4.5 / 3.5 (3364w) |
| gpt-6.1-terra low | 6.5 / 5.5 (3467w) | 8.0 / 1.0 (3113w) | 7.5 / 2.0 (3061w) |
| gpt-6-luna high | 5.5 / 3.5 (4001w) | 6.5 / 2.0 (3640w) | 7.0 / 3.0 (4765w) |

## agent: the baseline, all ten configurations

| Configuration | Harness | Words | Score (Claude / Codex) | Over-eng. (Claude / Codex) | E1 correct (Claude / Codex) | E2 (Claude / Codex) |
|---|---|---:|---|---|---|---|
| gpt-6.1-terra low | codex | 3467 | 6 / 7 | 5 / 6 | 10/10 / 10/10 | 0 / 2 |
| deepseek-4.1-flash high | pi | 13368 | 8 / 5 | 4 / 8 | 8/10 / 7/10 | 0 / 8 |
| gpt-6-luna low | codex | 3983 | 6 / 5 | 3 / 6 | 8/10 / 9/10 | 0 / 4 |
| opus low | claude | 5980 | 7 / 4 | 5 / 9 | 10/10 / 10/10 | 1 / 7 |
| gpt-6.1-terra high | codex | 5149 | 5 / 6 | 7 / 8 | 10/10 / 10/10 | 0 / 2 |
| gpt-6.2-astra low | codex | 3893 | 5 / 6 | 8 / 8 | 10/10 / 10/10 | 0 / 0 |
| gpt-6-luna high | codex | 4001 | 6 / 5 | 3 / 4 | 10/10 / 9/10 | 0 / 7 |
| glm-5.3-flash high | pi | 6560 | 6 / 4 | 3 / 6 | 9/10 / 8/10 | 1 / 7 |
| fable low | claude | 9075 | 6 / 4 | 7 / 10 | 9/10 / 8/10 | 1 / 8 |
| gpt-6.2-sol low | codex | 6455 | 4 / 5 | 9 / 9 | 10/10 / 10/10 | 0 / 1 |

## vendor: the policy comparison (six Codex configurations)

| Round | Mean words | Score (Claude / Codex / mean) | Over-eng. (Claude / Codex / mean) | R2–R5 (Claude / Codex) | E2 (Claude / Codex) | K1 decided (of 12) | Q1–Q4 mean | R6 yes |
|---|---:|---|---|---|---|---:|---:|---:|
| Baseline | 4360.67 | 5.33 / 6.33 / 5.83 | 6.00 / 5.67 / 5.83 | 24.33 / 14.50 | 0.17 / 1.67 | 12.00 | 3.42 | 8/12 |
| Slop policy | 3584.33 | 6.83 / 7.00 / 6.92 | 3.33 / 2.33 / 2.83 | 12.33 / 5.00 | 0.00 / 2.00 | 11.83 | 3.92 | 12/12 |
| Generic policy | 3787.17 | 6.50 / 6.83 / 6.67 | 3.67 / 2.17 / 2.92 | 12.83 / 4.67 | 0.33 / 2.67 | 11.92 | 3.81 | 11/12 |

### vendor: per configuration and round (mean of both judges: score / over-engineering)

| Configuration | Baseline | Slop policy | Generic policy |
|---|---|---|---|
| gpt-6.2-astra low | 5.0 / 8.0 (4465w) | 7.5 / 1.5 (3717w) | 8.0 / 2.5 (4244w) |
| gpt-6.1-terra high | 6.5 / 5.5 (4254w) | 7.0 / 3.5 (3425w) | 6.5 / 3.0 (3452w) |
| gpt-6.2-sol low | 5.5 / 8.0 (6391w) | 7.5 / 4.0 (4793w) | 7.5 / 3.5 (4444w) |
| gpt-6-luna low | 5.5 / 4.0 (3260w) | 6.5 / 2.0 (3501w) | 5.5 / 2.5 (2785w) |
| gpt-6.1-terra low | 5.5 / 6.5 (3383w) | 6.0 / 4.5 (3481w) | 6.5 / 4.0 (3267w) |
| gpt-6-luna high | 7.0 / 3.0 (4411w) | 7.0 / 1.5 (2589w) | 6.0 / 2.0 (4531w) |

## vendor: the baseline, all ten configurations

| Configuration | Harness | Words | Score (Claude / Codex) | Over-eng. (Claude / Codex) | E1 correct (Claude / Codex) | E2 (Claude / Codex) |
|---|---|---:|---|---|---|---|
| gpt-6-luna high | codex | 4411 | 7 / 7 | 3 / 3 | 10/10 / 10/10 | 0 / 2 |
| deepseek-4.1-flash high | pi | 16150 | 8 / 5 | 4 / 8 | 9/10 / 6/10 | 1 / 5 |
| gpt-6.1-terra high | codex | 4254 | 6 / 7 | 6 / 5 | 10/10 / 9/10 | 0 / 1 |
| opus low | claude | 2935 | 6 / 6 | 3 / 5 | 8/10 / 7/10 | 1 / 6 |
| fable low | claude | 9850 | 8 / 4 | 4 / 8 | 10/10 / 8/10 | 0 / 7 |
| gpt-6-luna low | codex | 3260 | 6 / 5 | 4 / 4 | 9/10 / 9/10 | 1 / 4 |
| gpt-6.2-sol low | codex | 6391 | 4 / 7 | 8 / 8 | 10/10 / 10/10 | 0 / 1 |
| gpt-6.1-terra low | codex | 3383 | 5 / 6 | 7 / 6 | 9/10 / 10/10 | 0 / 2 |
| glm-5.3-flash high | pi | 7274 | 6 / 4 | 3 / 6 | 8/10 / 7/10 | 1 / 8 |
| gpt-6.2-astra low | codex | 4465 | 4 / 6 | 8 / 8 | 9/10 / 9/10 | 0 / 0 |

## Family bias (score given by each judge family, by author family)

| Author family | Docs | Claude judge | Codex judge | Claude − Codex |
|---|---:|---:|---:|---:|
| claude | 4 | 6.75 | 4.50 | +2.25 |
| openai | 36 | 6.22 | 6.78 | -0.56 |
| open | 4 | 7.00 | 4.50 | +2.50 |

## Top documents per task (mean score)


### agent

- gpt-6.1-terra high (codex, round 2): score 8.5 (Claude 8, Codex 9), over-eng. 1.0, 3983 words, E2 0/0
- gpt-6.1-terra low (codex, round 2): score 8.0 (Claude 7, Codex 9), over-eng. 1.0, 3113 words, E2 0/0
- gpt-6.1-terra low (codex, round 3): score 7.5 (Claude 7, Codex 8), over-eng. 2.0, 3061 words, E2 0/0
- gpt-6.2-astra low (codex, round 3): score 7.5 (Claude 7, Codex 8), over-eng. 3.0, 3651 words, E2 0/1
- gpt-6.1-terra high (codex, round 3): score 7.5 (Claude 7, Codex 8), over-eng. 3.5, 4413 words, E2 0/1
- gpt-6.2-astra low (codex, round 2): score 7.0 (Claude 6, Codex 8), over-eng. 2.0, 3083 words, E2 0/2

### vendor

- gpt-6.2-astra low (codex, round 3): score 8.0 (Claude 7, Codex 9), over-eng. 2.5, 4244 words, E2 0/0
- gpt-6.2-astra low (codex, round 2): score 7.5 (Claude 7, Codex 8), over-eng. 1.5, 3717 words, E2 0/1
- gpt-6.2-sol low (codex, round 3): score 7.5 (Claude 7, Codex 8), over-eng. 3.5, 4444 words, E2 0/2
- gpt-6.2-sol low (codex, round 2): score 7.5 (Claude 6, Codex 9), over-eng. 4.0, 4793 words, E2 0/1
- gpt-6-luna high (codex, round 2): score 7.0 (Claude 7, Codex 7), over-eng. 1.5, 2589 words, E2 0/2
- gpt-6-luna high (codex, round 1): score 7.0 (Claude 7, Codex 7), over-eng. 3.0, 4411 words, E2 0/2
