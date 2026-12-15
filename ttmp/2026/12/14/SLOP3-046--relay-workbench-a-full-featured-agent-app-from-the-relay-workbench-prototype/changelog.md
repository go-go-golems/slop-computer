# Changelog

## 2026-12-14

- Initial workspace created

## 2026-12-14

Ticket created; prototype imported into sources/; intern design guide written, revised and uploaded to reMarkable (/ai/2026/12/14/SLOP3-046)

## 2026-12-14

Phases 2-5: apps/relay ported onto the agent capability (core.js, agent.js, tools.js, store.js, boot.js); fake-engine e2e 21/21; real-model starters (widgets, artifact, doc) run clean on a local pi server; deployed to https://apps.slop.f.scapegoat.dev/relay (store relay, sample @admin)

### Related Files

- /home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/agent.js — sessions, runs, modes
- /home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/tools.js — the 16 tools

## 2026-12-14

Phases 6-9: images (pixels to all three vision tiers; stats fallback), subagents with a connection budget, regenerate and tier seeding, exports fixed (missing <style>) and checked end to end, chart axis fixes, choices/Retry redraw; fake e2e 37/37; real runs on Fast, Balanced and Deep; live on apps.slop.f.scapegoat.dev/relay

### Related Files

- /home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/export.js — exports
- /home/manuel/code/wesen/slop-worktrees/slop3-046/ttmp/2026/12/14/SLOP3-046--relay-workbench-a-full-featured-agent-app-from-the-relay-workbench-prototype/scripts/05-relay-e2e/e2e-fake.mjs — 37 browser checks

## 2026-12-14

PR #70 opened: https://github.com/go-go-golems/slop-computer/pull/70 (branch task/slop3-046-relay-workbench); follow-ups go on this PR

## 2026-12-15

Closed: Relay is merged (PR #70, e2061c4f) and runs on slop.f; review fixes in 32fa9da1 and 7d1ce04c.
