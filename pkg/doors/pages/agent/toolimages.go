package agent

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"sync"

	"github.com/go-go-golems/geppetto/pkg/inference/middleware"
	tools "github.com/go-go-golems/geppetto/pkg/inference/tools"
	"github.com/go-go-golems/geppetto/pkg/turns"
	"github.com/go-go-golems/pinocchio/pkg/chatapp/httpapi"
	"github.com/go-go-golems/slop-computer/pkg/llm"
)

// Each message runtime owns this queue; it never shares images across sessions.
// Images are moved from a frontend result into the next inference turn, after
// all tool results. The inference turn then owns them across subsequent rounds.
type toolImageQueue struct {
	mu      sync.Mutex
	pending []map[string]any
	labels  []string
	count   int
	bytes   int
	vision  bool
}

type toolImageExecutor struct {
	next  tools.ToolExecutor
	queue *toolImageQueue
}

func (e *toolImageExecutor) ExecuteToolCall(ctx context.Context, call tools.ToolCall, reg tools.ToolRegistry) (*tools.ToolResult, error) {
	r, err := e.next.ExecuteToolCall(ctx, call, reg)
	if err != nil || r == nil || r.Error != "" {
		return r, err
	}
	m, ok := r.Result.(map[string]any)
	if !ok {
		return r, nil
	}
	imagesValue, ok := m["__slopAgentImages"]
	if !ok {
		return r, nil
	}
	raw, err := json.Marshal(imagesValue)
	var images []llm.Image
	if err != nil || json.Unmarshal(raw, &images) != nil {
		r.Error = "invalid tool images"
		r.Result = nil
		return r, nil
	}
	if err := llm.ValidatePreparedImages(images); err != nil {
		r.Error = "invalid tool images: " + err.Error()
		r.Result = nil
		return r, nil
	}
	e.queue.mu.Lock()
	defer e.queue.mu.Unlock()
	if e.queue.count+len(images) > 8 {
		r.Error = "at most eight tool images per message"
		r.Result = nil
		return r, nil
	}
	decoded := make([][]byte, 0, len(images))
	bytes := 0
	for _, image := range images {
		data, _ := base64.StdEncoding.DecodeString(image.Data)
		decoded = append(decoded, data)
		bytes += len(data)
	}
	if e.queue.bytes+bytes > 8<<20 {
		r.Error = "tool images exceed 8 MiB per message"
		r.Result = nil
		return r, nil
	}
	for _, data := range decoded {
		e.queue.pending = append(e.queue.pending, map[string]any{"media_type": "image/jpeg", "content": data})
		e.queue.labels = append(e.queue.labels, fmt.Sprintf("%d. from %s call %s", len(e.queue.labels)+1, call.Name, call.ID))
	}
	e.queue.count += len(images)
	e.queue.bytes += bytes
	r.Result = m["value"]
	if len(images) > 0 {
		text, ok := r.Result.(string)
		if !ok {
			encoded, err := json.Marshal(r.Result)
			if err != nil {
				r.Error = "invalid tool result"
				r.Result = nil
				return r, nil
			}
			text = string(encoded)
		}
		r.Result = fmt.Sprintf("%s\n%d image(s) follow the tool results.", text, len(images))
	}
	return r, nil
}
func (e *toolImageExecutor) ExecuteToolCalls(ctx context.Context, calls []tools.ToolCall, reg tools.ToolRegistry) ([]*tools.ToolResult, error) {
	out := make([]*tools.ToolResult, 0, len(calls))
	for _, c := range calls {
		r, err := e.ExecuteToolCall(ctx, c, reg)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}
func (q *toolImageQueue) inject(next middleware.HandlerFunc) middleware.HandlerFunc {
	return func(ctx context.Context, t *turns.Turn) (*turns.Turn, error) {
		q.mu.Lock()
		pending, labels := q.pending, q.labels
		q.pending, q.labels = nil, nil
		q.mu.Unlock()
		if len(pending) > 0 {
			turns.AppendBlock(t, turns.NewUserMultimodalBlock("Images returned by the preceding tool calls, in order:\n"+strings.Join(labels, "\n"), pending))
		}
		if !q.vision {
			for _, block := range t.Blocks {
				if len(turns.BlockImages(block)) != 0 {
					return nil, httpapi.Coded("images_unavailable", "the selected model does not accept images")
				}
			}
		}
		return next(ctx, t)
	}
}
