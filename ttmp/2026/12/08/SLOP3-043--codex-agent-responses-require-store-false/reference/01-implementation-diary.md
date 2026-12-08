---
Title: Implementation diary
Ticket: SLOP3-043
Status: active
Topics: [agent, backend]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Codex agent Responses store flag investigation and local validation.
---

# Implementation diary

## Step 1: Make Codex agent Responses work locally

The user asked to compare Astra and DeepSeek in jigcad. Both appeared in the Pi-backed slop model list, but the first Astra run returned a provider 400. I isolated a small slop-side fix in a separate worktree rather than modify the user's dirty main checkout, and tested it against the real local model.

### Prompt Context
**User prompt (verbatim):** "can we replace the sample() api 3 choice agent, and instead replace with a model model  and a thinking dropdown? I would also like locally to make a run where one has access to the lunaroute models and the openai models, to compare say astra to deepseek"
**Assistant interpretation:** Expose explicit model and thinking selection in jigcad and make both provider families usable on the local slop agent backend.
**Inferred user intent:** Compare the actual selected models, not merely choose a tier that may map to another model.
**Commit (code):** recorded at the next checkpoint.

### What I did
- Created `/home/manuel/code/wesen/slop-worktrees/codex-agent-responses`, branch `task/codex-agent-responses`, from slop `origin/main` `d594659a`.
- Inspected Geppetto v0.14.3's `providers/pi/resolve.go` and `openai_responses/helpers.go`: the Codex Responses endpoint requires `store: false`, but the generic Responses engine leaves it unset absent a per-turn override.
- In `pkg/llm/gepp/engine.go`, only for the `openai-codex-responses` API, set `engine.KeyOpenAIInferenceConfig.Store` to false on each agent inference while preserving other overrides. Added `engine_codex_test.go`.
- Built the slop worktree and restarted the existing local Pi-backed server on port 18342 with its original data and credentials. This does not alter the user's main checkout's uncommitted files.

### Why
- A listed and authenticated model is not proof its provider accepts requests. Per-turn configuration is necessary because the engine otherwise omits the required field.

### What worked
- `go test -race ./pkg/llm/gepp ./pkg/doors/pages/agent`: both passed.
- A real local browser agent session selecting `openai-codex/gpt-6-astra`, effort `low`, answered: "Hello, and welcome to jigcad!" after the fix.
- A fresh agent session selecting `lunaroute/deepseek-4.1-flash`, effort `low`, answered a similar one-sentence greeting.

### What didn't work
- Before the fix, Astra's browser response was `Interrupted: responses api error: status=400 body=map[detail:Store must be set to false]`.
- An initial DeepSeek run, immediately after the failed Astra conversation, returned `Interrupted: responses stream error`; another attempt using automatic effort timed out after 150 seconds. A fresh low-effort DeepSeek session then returned successfully. These attempts do not establish why the provider failed or that it is always reliable.
- The first model-dropdown browser probe used Playwright's default visible wait on an `<option>` and timed out because options are hidden; waiting for the option to be attached fixed the probe.

### What I learned
- `agent.limits()` reported both `openai-codex/gpt-6-astra` and `lunaroute/deepseek-4.1-flash` as authenticated and image-capable. The server's model labels alone did not expose the Codex request-shape bug.

### What was tricky to build
- The fix belongs to the agent engine path (`Backend.Engine`), not jigcad's page or a sample compatibility adapter. It must apply every model round and must not force unrelated provider APIs to use this setting.

### What warrants a second pair of eyes
- Whether this Codex protocol default should instead be corrected upstream in Geppetto, and whether sample calls to Codex need the same change. The scope here is agent sessions, which the user requested.

### What should be done in the future
- Upstream the protocol default to Geppetto or cover both call paths as appropriate. Monitor intermittent DeepSeek stream failures separately.

### Code review instructions
- Review `pkg/llm/gepp/engine.go` and `engine_codex_test.go`; run the race command above and select Astra in the local jigcad app.

### Technical details
- The model's Pi API type, not its display name, gates the override. The wrapper preserves service-tier and other existing OpenAI inference settings and forces the required boolean on every inference round.
