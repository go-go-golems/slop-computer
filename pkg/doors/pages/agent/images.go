package agent

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"

	"github.com/go-go-golems/geppetto/pkg/turns"
	"github.com/go-go-golems/pinocchio/pkg/chatapp/httpapi"
	"github.com/go-go-golems/pinocchio/pkg/chatapp/sessions"
	"github.com/go-go-golems/slop-computer/pkg/llm"
)

// messageBlocks appends the page's live context and its prepared images to the
// user's prompt. The blocks are persisted in the session turn by chatapp.
func messageBlocks(ctx context.Context, info sessions.Info, msg httpapi.MessageRequest) ([]turns.Block, error) {
	blocks, err := httpapi.ContextField(MaxContextBytes)(ctx, info, msg)
	if err != nil {
		return nil, err
	}
	var body struct {
		Images []llm.Image `json:"images"`
	}
	if err := json.Unmarshal(msg.Raw, &body); err != nil {
		return nil, httpapi.Coded(httpapi.CodeInvalidRequest, "invalid images")
	}
	if err := llm.ValidatePreparedImages(body.Images); err != nil {
		return nil, httpapi.Coded(httpapi.CodeInvalidRequest, err.Error())
	}
	if len(body.Images) == 0 {
		return blocks, nil
	}
	images := make([]map[string]any, 0, len(body.Images))
	for _, im := range body.Images {
		raw, err := base64.StdEncoding.DecodeString(im.Data)
		if err != nil {
			return nil, fmt.Errorf("decode image: %w", err)
		}
		images = append(images, map[string]any{"media_type": im.MimeType, "content": raw})
	}
	return append(blocks, turns.NewUserMultimodalBlock("Images attached to the preceding message, in order.", images)), nil
}
