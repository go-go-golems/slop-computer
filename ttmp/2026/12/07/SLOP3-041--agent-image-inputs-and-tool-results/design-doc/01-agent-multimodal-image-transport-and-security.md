---
Title: Agent multimodal image transport and security
Ticket: SLOP3-041
Status: active
Topics:
    - agent
    - images
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://pkg/doors/pages/agent/agent.go
      Note: session authorization and runtime wiring
    - Path: repo://pkg/llm/validate.go
      Note: shared prepared-image limits
    - Path: repo://web/runtime/src/agent.ts
      Note: page agent send and frontend tool contract
ExternalSources: []
Summary: Implementation and validation of agent message and frontend-tool image transport.
LastUpdated: 0001-01-01T00:00:00Z
WhatFor: ""
WhenToUse: ""
---

# Agent multimodal image transport and security

## Objective

Extend the page `agent` capability so the model can see images attached by the user and images returned by frontend tools, within the existing session and tool loop. A successful implementation must preserve authorization, ordering, cancellation, bounded resource usage, and conversation history across subsequent inference rounds and reloads. Image bytes must not leak to other users or stores.

## Current evidence

- `web/runtime/src/agent.ts`: `session.send(prompt, {context, onText, signal})` is text-only and delegates to the vendored chatapp client. Frontend tools return JSON values.
- `pkg/doors/pages/agent/agent.go`: pinocchio `httpapi.Server` owns sessions and the frontend tool manager; the route uses per-view owner/app authorization and a limited request body. Its runtime is metered per model round.
- Pinocchio `pkg/chatapp/httpapi/sessions.go`: `MessageRequest.Attachments` become `chatapp.Attachment` values with only ID and Kind. `httpapi/types.go` explicitly says these refs have no URL and are not sent to the model. PR #199 provides lower-level attachment types, not an attachment resolver for slop.
- Pinocchio `pkg/chatapp/frontendtools/bridge.go`: the browser result becomes a JSON `ToolResult.Result`; the existing protobuf frontend tool result is not a multimodal image result.
- `web/runtime/src/sample.ts` prepares input blobs as JPEG, max 1568px, quality 0.85; `pkg/llm/validate.go` bounds prepared images to four JPEGs, 8 MiB total. Sample is a separate API and is not the implementation of this feature.
- Geppetto PR #414 supports persisted multimodal user blocks. How to insert those blocks at the correct message and tool boundaries through the current pinocchio tool loop remains to be verified.

## Initial design questions

1. **User input:** decide whether to extend the pinned pinocchio HTTP API with an authorized attachment resolver, or add a slop-owned message endpoint that safely constructs `PromptRequest.Attachments` or user multimodal blocks. A reference must be scoped to owner and app, bounded, and usable after a restart. A bare attachment ID does not accomplish this.
2. **Tool output:** design a structured frontend tool result carrying text and images and specify where to turn the images into blocks for the next model round. Preserve the tool-call ID and all tool results before any following user image block; avoid leaking bytes into generic event logs. Determine whether pinocchio/geppetto need upstream changes rather than silently serializing base64 as JSON text.
3. **Storage, retention, and cost:** establish image lifetime, authorization and deletion, whether persisted bytes or scoped references are used, image count/byte limits for the entire session, inference metering, and behavior for models without vision. Never trust a browser-provided URL as a provider-fetchable address.
4. **Compatibility:** input image support and tool image support require explicit tests for ordering, cancellation, concurrent sessions, cross-user isolation, provider conversion, failure, and reload. No implementation is complete until those tests exercise the actual provider-bound blocks.

## Implemented path and limits

`session.send(prompt, {images})` prepares blobs into bounded JPEGs and includes them in the session message. `messageBlocks` validates them and appends a multimodal user block after the prompt/context. `agent.imageResult(value, images)` creates a branded frontend result; the runtime prepares the blobs. A per-message executor captures valid image results, preserves the text value, and queues the images. A middleware appends one ordered multimodal user block **after** the round's tool results and **before** the next inference. The queue is per runtime/message, capped at eight images and 8 MiB total; each individual user message or tool result is capped at four images and 8 MiB. Inference is rejected for a selected model that does not advertise vision.

Images are not remote URLs. The browser sends base64 in authenticated requests. User images become part of the persisted conversation; frontend tool-result events also contain their encoded images before extraction, so session event/timeline storage can contain image bytes. Existing session owner/app authorization governs access. The turn metering serializes the blocks when estimating input, including the encoded image bytes; it is deliberately conservative and can exhaust small token budgets quickly. This implementation does not garbage-collect image bytes independently of the session, and full session retention is therefore an operational consideration. The sample validator verifies MIME labels and base64/size, not the validity of JPEG file contents.

`apps/examples/agent-images` is a locally runnable test app. The live Pi-backed local run observed correct descriptions from both an attached image and a tool-returned image, including a user-image follow-up after browser reload. Unit tests cover preparation, limits, rejection, ordering and page transport. Provider image support remains model-specific; the offline fake model tests plumbing, not visual understanding.
