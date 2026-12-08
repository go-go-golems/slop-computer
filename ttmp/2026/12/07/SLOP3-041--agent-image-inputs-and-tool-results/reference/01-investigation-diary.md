---
Title: Investigation diary
Ticket: SLOP3-041
Status: active
Topics: [agent, images]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation investigation and evidence for agent images.
---

# Investigation diary

## Step 1: Isolate the work and trace the image boundaries

Created a separate worktree from `origin/main` so changes do not interfere with the existing slop-computer checkout, which had unrelated changes. Traced the page agent session, pinocchio HTTP message endpoint, frontend tool bridge, and sample's existing image limits. Extracted the existing validation without changing its behavior as a small foundation; agent images are not implemented by this checkpoint.

### Prompt Context
**User prompt (verbatim):** "ok, let's actually open a docmgr tickcet + worktree on slop-computer, and add 'agent' api support for images (sent from user, or as tool results)"
**Assistant interpretation:** Add end-to-end image support for both message attachments and frontend tool results, in an isolated worktree and ticket.
**Inferred user intent:** Let jigcad's agent see user-provided and tool-produced images without using the sample capability.
**Commit (code):** None yet.

### What I did
- Created branch `task/slop3-041-agent-images` at `/home/manuel/code/wesen/slop-worktrees/slop3-041` from `origin/main` (`d16fc496`); created ticket SLOP3-041 and four implementation tasks.
- Read `web/runtime/src/agent.ts`, `pkg/doors/pages/agent/agent.go`, pinocchio's `httpapi/sessions.go` and `frontendtools/bridge.go`, and `web/runtime/src/sample.ts`.
- Extracted `llm.ValidatePreparedImages` from sample request validation and added table tests for valid images, wrong media type, invalid/empty base64, count and aggregate size.

### Why
- Message and tool paths are different: pinocchio currently creates attachments with IDs but no URL, which its own code says are not sent to models; frontend tool bridge serializes JSON values. Assuming that existing PR #199 exposes image input end to end would silently lose images.

### What worked
- `gofmt -w pkg/llm/validate.go pkg/llm/images_test.go && go test ./pkg/llm/...`: both packages passed.

### What didn't work
- No implementation failure yet. Inspection disproved the assumption that pinocchio's `MessageRequest.Attachments` alone reaches a provider: `httpapi/types.go` explicitly says ID-only attachments are not sent to the model.

### What I learned
- The existing frontend tool bridge yields plain JSON `ToolResult.Result`. Supporting tool images requires a defined transformation at the tool-loop boundary, preserving model tool-call ordering, not just adding a field to a JSON result.

### What was tricky to build
- A safe solution needs durable, owner-scoped attachment references or bounded persisted bytes, plus cancellation and per-round image accounting. Do not trust browser-supplied URLs or log raw images.

### What warrants a second pair of eyes
- Message attachment resolution, tool-loop insertion, storage lifetime, authorization, vision model failure, and accounting before provider contact.

### What should be done in the future
- Complete the design decisions and all four open tasks in `tasks.md`; write actual browser/server integration tests and test provider-bound image blocks. Neither requested image path works yet.

### Code review instructions
- Read `design-doc/01-agent-multimodal-image-transport-and-security.md`, `pkg/llm/validate.go`, and `pkg/llm/images_test.go`; run `go test ./pkg/llm/...`.

### Technical details
- Existing prepared-image contract: at most four JPEG images and 8 MiB decoded in aggregate. Validation currently checks base64 and MIME string, not JPEG decoding or integrity.
