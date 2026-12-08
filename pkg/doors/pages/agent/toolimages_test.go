package agent

import (
	"context"
	"encoding/base64"
	"testing"

	"github.com/go-go-golems/geppetto/pkg/inference/middleware"
	tools "github.com/go-go-golems/geppetto/pkg/inference/tools"
	"github.com/go-go-golems/geppetto/pkg/turns"
	"github.com/stretchr/testify/require"
)

type fixedTool struct{ value any }

func (f fixedTool) ExecuteToolCall(_ context.Context, c tools.ToolCall, _ tools.ToolRegistry) (*tools.ToolResult, error) {
	return &tools.ToolResult{ID: c.ID, Result: f.value}, nil
}
func (f fixedTool) ExecuteToolCalls(ctx context.Context, calls []tools.ToolCall, r tools.ToolRegistry) ([]*tools.ToolResult, error) {
	var out []*tools.ToolResult
	for _, c := range calls {
		v, err := f.ExecuteToolCall(ctx, c, r)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, nil
}

func TestToolImagesFollowAllToolResultsAndPersistInTurn(t *testing.T) {
	q := &toolImageQueue{vision: true}
	value := map[string]any{"value": "drawn", "__slopAgentImages": []any{map[string]any{"mimeType": "image/jpeg", "data": base64.StdEncoding.EncodeToString([]byte("photo"))}}}
	e := &toolImageExecutor{next: fixedTool{value}, queue: q}
	results, err := e.ExecuteToolCalls(context.Background(), []tools.ToolCall{{ID: "a"}, {ID: "b"}}, nil)
	require.NoError(t, err)
	require.Len(t, results, 2)
	require.Contains(t, results[0].Result, "drawn")
	turn := &turns.Turn{}
	turns.AppendBlock(turn, turns.NewToolUseBlock("a", results[0].Result))
	turns.AppendBlock(turn, turns.NewToolUseBlock("b", results[1].Result))
	next := middleware.HandlerFunc(func(_ context.Context, got *turns.Turn) (*turns.Turn, error) { return got, nil })
	out, err := q.inject(next)(context.Background(), turn)
	require.NoError(t, err)
	require.Len(t, out.Blocks, 3)
	require.Equal(t, turns.BlockKindToolUse, out.Blocks[1].Kind)
	require.Equal(t, turns.BlockKindUser, out.Blocks[2].Kind)
	images := turns.BlockImages(out.Blocks[2])
	require.Len(t, images, 2)
	require.Equal(t, []byte("photo"), images[0]["content"])
	out, err = q.inject(next)(context.Background(), out)
	require.NoError(t, err)
	require.Len(t, out.Blocks, 3)
}
func TestNonVisionModelRejectsImagesBeforeInference(t *testing.T) {
	q := &toolImageQueue{}
	turn := &turns.Turn{}
	turns.AppendBlock(turn, turns.NewUserMultimodalBlock("photo", []map[string]any{{"media_type": "image/jpeg", "content": []byte("x")}}))
	called := false
	_, err := q.inject(func(_ context.Context, t *turns.Turn) (*turns.Turn, error) { called = true; return t, nil })(context.Background(), turn)
	require.ErrorContains(t, err, "does not accept images")
	require.False(t, called)
}

func TestToolImagesRespectPerMessageImageLimit(t *testing.T) {
	q := &toolImageQueue{}
	one := map[string]any{"mimeType": "image/jpeg", "data": "YQ=="}
	e := &toolImageExecutor{next: fixedTool{map[string]any{"value": "x", "__slopAgentImages": []any{one, one, one, one}}}, queue: q}
	for i := 0; i < 2; i++ {
		r, err := e.ExecuteToolCall(context.Background(), tools.ToolCall{ID: "id"}, nil)
		require.NoError(t, err)
		require.Empty(t, r.Error)
	}
	r, err := e.ExecuteToolCall(context.Background(), tools.ToolCall{ID: "id"}, nil)
	require.NoError(t, err)
	require.Contains(t, r.Error, "eight")
	require.Len(t, q.pending, 8)
}

func TestToolImageQueuesAreIsolatedAndBoundBytes(t *testing.T) {
	q1, q2 := &toolImageQueue{vision: true}, &toolImageQueue{vision: true, bytes: 8 << 20}
	value := map[string]any{"value": "x", "__slopAgentImages": []any{map[string]any{"mimeType": "image/jpeg", "data": "YQ=="}}}
	e := &toolImageExecutor{next: fixedTool{value}, queue: q1}
	r, err := e.ExecuteToolCall(context.Background(), tools.ToolCall{ID: "a"}, nil)
	require.NoError(t, err)
	require.Empty(t, r.Error)
	require.Len(t, q1.pending, 1)
	require.Empty(t, q2.pending)
	e.queue = q2
	r, err = e.ExecuteToolCall(context.Background(), tools.ToolCall{ID: "b"}, nil)
	require.NoError(t, err)
	require.Contains(t, r.Error, "8 MiB")
	require.Empty(t, q2.pending)
}

func TestToolImagesRejectInvalidPayload(t *testing.T) {
	q := &toolImageQueue{}
	e := &toolImageExecutor{next: fixedTool{map[string]any{"value": "x", "__slopAgentImages": []any{map[string]any{"mimeType": "image/png", "data": "YQ=="}}}}, queue: q}
	r, err := e.ExecuteToolCall(context.Background(), tools.ToolCall{ID: "1"}, nil)
	require.NoError(t, err)
	require.Contains(t, r.Error, "invalid tool images")
	require.Empty(t, q.pending)
}
