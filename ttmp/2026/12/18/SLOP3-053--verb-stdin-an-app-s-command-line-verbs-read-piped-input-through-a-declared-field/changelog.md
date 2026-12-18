# Changelog

## 2026-12-18

- Initial workspace created

## 2026-12-18

Design doc: stdin as a per-verb field type (not a capability), formats text/lines/json/ndjson, CLI rules (flag, pipe, terminal, max), Values/MCP, phase 2 streams with host-side batching, security; diary step 1; tasks

## 2026-12-18

Phase 1 (9caf8b53): stdin field type: parser wrapper, Registry, flag/pipe/terminal/default resolution, max, line-numbered errors, Values/MCP and schema, help, CLI wiring

### Related Files

- /home/manuel/code/wesen/slop-computer/pkg/appverbs/stdin.go — The stdin field

## 2026-12-18

Phase 2 (3cf0ebbb): stream: true, async iterable with host-side batches; next() makes no VM calls (goja _asyncIterNext re-entrancy panic); help pages (3e575ec9)

### Related Files

- /home/manuel/code/wesen/slop-computer/pkg/appverbs/stream.go — Streams

## 2026-12-18

c2180f4b: a live stream ignores Glazed's Ctrl-C context cancel; first Ctrl-C ends input, second stops. E2E on port 18381: 24 checks pass (scripts/03-e2e.sh, 03-e2e.out). PR #73. Disk full during the work: Go cache/tmp/e2e in /dev/shm

### Related Files

- /home/manuel/code/wesen/slop-computer/ttmp/2026/12/18/SLOP3-053--verb-stdin-an-app-s-command-line-verbs-read-piped-input-through-a-declared-field/scripts/03-e2e.sh — E2E check

## 2026-12-18

PR #73 review fixed (b42f62be): a stream reads ahead at most its channel plus one batch; buffered stdin reads end with the command's context; an explicit JSON null reaches a json stdin field. Merged.

### Related Files

- /home/manuel/code/wesen/slop-computer/pkg/appverbs/stream.go — pull(want), answer, interrupted
