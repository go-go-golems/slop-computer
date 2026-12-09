package gepp

import (
	"context"
	"testing"

	"github.com/go-go-golems/geppetto/pkg/inference/engine"
	"github.com/go-go-golems/geppetto/pkg/steps/ai/providers/pi"
	"github.com/go-go-golems/geppetto/pkg/turns"
	"github.com/stretchr/testify/require"
)

type recordingEngine struct{ saw *engine.OpenAIInferenceConfig }

func (r *recordingEngine) RunInference(_ context.Context, t *turns.Turn) (*turns.Turn, error) {
	r.saw = engine.ResolveOpenAIInferenceConfig(t)
	return t, nil
}
func TestEngineForAPIOnlyWrapsCodex(t *testing.T) {
	inner := &recordingEngine{}
	require.Same(t, inner, engineForAPI(inner, pi.APIOpenAIResponses))
	require.Same(t, inner, engineForAPI(inner, pi.APIOpenAICompletions))
	wrapped := engineForAPI(inner, pi.APIOpenAICodexResponses)
	for range 2 {
		_, err := wrapped.RunInference(context.Background(), &turns.Turn{})
		require.NoError(t, err)
		require.NotNil(t, inner.saw.Store)
		require.False(t, *inner.saw.Store)
	}
}

func TestCodexEngineDisablesStoreAndPreservesOtherOverrides(t *testing.T) {
	turn := &turns.Turn{}
	yes, tier := true, "priority"
	require.NoError(t, engine.KeyOpenAIInferenceConfig.Set(&turn.Data, engine.OpenAIInferenceConfig{Store: &yes, ServiceTier: &tier}))
	inner := &recordingEngine{}
	_, err := (&codexEngine{inner: inner}).RunInference(context.Background(), turn)
	require.NoError(t, err)
	require.NotNil(t, inner.saw)
	require.NotNil(t, inner.saw.Store)
	require.False(t, *inner.saw.Store)
	require.Equal(t, "priority", *inner.saw.ServiceTier)
}
