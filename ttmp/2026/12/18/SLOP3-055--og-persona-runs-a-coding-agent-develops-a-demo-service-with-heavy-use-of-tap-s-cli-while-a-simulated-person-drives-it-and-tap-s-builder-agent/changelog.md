# Changelog

## 2026-12-18

- Initial workspace created

## 2026-12-18

Ticket created; design and implementation guide written and revised after a whole-document review (pantry demo with planted problems, pi RPC in one box per run, concurrent person, checkers with their own load test, count metrics, a claim-auditing judge, phases 0-5); diary step 1.

### Related Files

- /home/manuel/code/wesen/slop-computer/ttmp/2026/12/18/SLOP3-055--og-persona-runs-a-coding-agent-develops-a-demo-service-with-heavy-use-of-tap-s-cli-while-a-simulated-person-drives-it-and-tap-s-builder-agent/design-doc/01-og-persona-runs-design-and-implementation-guide.md — the guide

## 2026-12-18

Decisions confirmed. Repos in ../slop-pantry-agent-reviews: bin/slop (127ed441), pantry (main 60ea6fe with the planted problems, reference c7f82e5+2f2e5ca), harness (53da7f5 box+og.mjs+probes, eac43a2 the harness). Phase 0 probes pass (RPC in the box; a background pipe survives prompts). Found: Tap's list flags (--set, --field) split at commas.

## 2026-12-18

Checkers proved (references pass, negatives fail); pilots of the three tuned scenarios run and pass after two checker fixes; Tap findings: comma splitting, board save cannot create a board, the help's HTTP mount command is refused, handlers need admin. Round 1 (12 runs) started.

## 2026-12-18

Round 1 done (12 runs; 10 pass every check; goal 4.6). Astra synthesis: 12 ranked improvements (literal key=value flags; board save creates; an endpoint verb; misleading query compositions; board check --data; revision-aware saves; feed status; handler show; SQL keyword check; executable examples; admin requirements in help; prompt lines). The OG printed its delegate token in 6 runs: all revoked, records scrubbed, the harness redacts tokens now.

## 2026-12-18

glazed v1.5.0 (comma-safe keyValue, stringArray) released and slop on it (8f4609d6, PR #72's branch); round 1 report in the vault (aa5bfe7)
