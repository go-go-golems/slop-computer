# Tasks

## TODO
- [x] Design doc: stdin field type, formats, CLI behaviour, Values/MCP, streaming, security <!-- t:51w6 -->
- [ ] Phase 1: parser wrapper capturing type stdin fields (format, max, required, default, stream) and scan-time validation <!-- t:wlt6 -->
- [ ] Phase 1: Registry wrapper and invoker resolving the field (inline flag, piped stdin, default); terminal refusal; max <!-- t:1orp -->
- [ ] Phase 1: Values/InputSchema for stdin fields (MCP and slop app verb --values) <!-- t:2bae -->
- [ ] Phase 1: CLI wiring (cmd.InOrStdin, terminal detection) and --help text <!-- t:qqmu -->
- [ ] Phase 1: unit tests next to the appverbs tests <!-- t:ewim -->
- [ ] Phase 2: stream: true (async iterable, host-side batches by size and time, SIGINT ends the stream) <!-- t:5jgr -->
- [ ] Help pages: 04-app-verbs tutorial and 41-using-app-verbs topic, troubleshooting rows <!-- t:ypxl -->
- [ ] End-to-end check on a local server (port 18381) with a pushed test app <!-- t:n19o -->
- [ ] PR on task/slop3-053-verb-stdin <!-- t:1bjx -->
