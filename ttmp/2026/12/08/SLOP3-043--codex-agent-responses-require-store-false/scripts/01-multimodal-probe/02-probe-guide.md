---
Title: Codex browser round probe
Ticket: SLOP3-043
Status: active
Topics: [agent, backend]
DocType: reference
Intent: long-term
---

# Codex browser round probe

This local-only fixture exercises real model calls through both slop page APIs. It generates a 400×200 white image with a red circle and a blue square. `window.runProbe(kind)` returns a JSON-safe report and displays it on the page. It is a manual integration probe, not a deterministic CI test: model responses, availability and cost depend on the selected provider.

Use an isolated `slop serve --local --llm pi` server bound to loopback, a separate data directory and CLI config, and a server binary containing both Codex fixes. Push this directory to a dedicated store, mount it on that server's live host, enable the `sample` policy cell for the local admin, and sign in as that admin. Execute `window.runProbe(...)` in the app iframe through browser developer tools or Playwright. Each run sends provider requests and may spend tokens. The fixture explicitly asks for `openai-codex/gpt-6-astra` with low thinking; sample results report `modelApplied`, and agent session creation sends the model in its labels.

Kinds: `sample-tool`, `sample-image`, `sample-image-tool`, `agent-tool`, `agent-image`, `agent-image-tool`, `agent-tool-image`. `read_marker` returns `ORANGE-7246`; the image tool increments its own counter. Verify the counter, returned content, errors and selected model; a fluent answer by itself does not prove a tool ran. The combined image/tool probes verify the model can use the original image after a tool round. The agent tool-image probe verifies an image-bearing tool result via `agent.imageResult`.

Sample's current page tool contract returns only text or JSON; it does not offer image-bearing tool results. Therefore `sample-image-tool` tests an input image plus a text tool round, not an image returned by a sample tool. Do not describe that unsupported combination as tested.

For cleanup, stop the isolated server and remove its isolated data/config only after verifying their paths. Images and agent tool results can persist in that server's session data. Do not remove or overwrite another server's store or credentials.
