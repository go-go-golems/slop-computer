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
Summary: Investigation of message and frontend tool image paths; implementation not yet complete.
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

## Open design decisions (not implemented)

1. **User input:** decide whether to extend the pinned pinocchio HTTP API with an authorized attachment resolver, or add a slop-owned message endpoint that safely constructs `PromptRequest.Attachments` or user multimodal blocks. A reference must be scoped to owner and app, bounded, and usable after a restart. A bare attachment ID does not accomplish this.
2. **Tool output:** design a structured frontend tool result carrying text and images and specify where to turn the images into blocks for the next model round. Preserve the tool-call ID and all tool results before any following user image block; avoid leaking bytes into generic event logs. Determine whether pinocchio/geppetto need upstream changes rather than silently serializing base64 as JSON text.
3. **Storage, retention, and cost:** establish image lifetime, authorization and deletion, whether persisted bytes or scoped references are used, image count/byte limits for the entire session, inference metering, and behavior for models without vision. Never trust a browser-provided URL as a provider-fetchable address.
4. **Compatibility:** input image support and tool image support require explicit tests for ordering, cancellation, concurrent sessions, cross-user isolation, provider conversion, failure, and reload. No implementation is complete until those tests exercise the actual provider-bound blocks.

## Progress

`llm.ValidatePreparedImages` extracts the existing sample JPEG validation into a shared function with boundary tests. This is infrastructure only: neither `agent.send` nor tool results accepts images yet. No claims of end-to-end functionality are supported by this checkpoint.
