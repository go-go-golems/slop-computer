package agent

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"

	"github.com/go-go-golems/geppetto/pkg/turns"
	"github.com/go-go-golems/pinocchio/pkg/chatapp/httpapi"
	"github.com/go-go-golems/pinocchio/pkg/chatapp/sessions"
	"github.com/stretchr/testify/require"
)

func TestMessageBlocksImages(t *testing.T) {
	body := map[string]any{"context": "live", "images": []map[string]string{{"mimeType": "image/jpeg", "data": base64.StdEncoding.EncodeToString([]byte("photo"))}}}
	raw, err := json.Marshal(body)
	require.NoError(t, err)
	blocks, err := messageBlocks(context.Background(), sessions.Info{}, httpapi.MessageRequest{Raw: raw})
	require.NoError(t, err)
	require.Len(t, blocks, 2)
	require.Equal(t, turns.BlockKindUser, blocks[1].Kind)
	imgs := turns.BlockImages(blocks[1])
	require.Len(t, imgs, 1)
	require.Equal(t, []byte("photo"), imgs[0]["content"])
}

func TestMessageBlocksRejectsInvalidAndOversized(t *testing.T) {
	for _, raw := range []string{
		`{"images":[{"mimeType":"image/png","data":"YQ=="}]}`,
		`{"images":[{"mimeType":"image/jpeg","data":"!"}]}`,
		`{"images":[{},{},{},{},{}]}`,
		`{"context":"` + strings.Repeat("x", MaxContextBytes+1) + `"}`,
	} {
		_, err := messageBlocks(context.Background(), sessions.Info{}, httpapi.MessageRequest{Raw: []byte(raw)})
		require.Error(t, err)
	}
}
