package gepp

import (
	"context"

	"github.com/go-go-golems/geppetto/pkg/inference/engine"
	"github.com/go-go-golems/geppetto/pkg/steps/ai/providers/pi"
	"github.com/go-go-golems/geppetto/pkg/turns"
	"github.com/go-go-golems/slop-computer/pkg/llm"
)

// Engine is the Geppetto engine for options (tier, explicit model, effort),
// as sample's rounds use it: the agent capability's engine source. An empty
// or "inherit" tier is the default tier.
func (b *Backend) Engine(ctx context.Context, o llm.Options) (engine.Engine, llm.EngineInfo, error) {
	if o.ModelTier == "" || o.ModelTier == "inherit" {
		o.ModelTier = "default"
	}
	ch, _ := b.pick(o)
	res, err := b.dir.Resolve(ctx, ch.model.Ref(), pi.ResolveOptions{Thinking: b.level(o, ch)})
	if err != nil {
		return nil, llm.EngineInfo{}, err
	}
	eng, err := res.Engine()
	if err != nil {
		return nil, llm.EngineInfo{}, err
	}
	return engineForAPI(eng, ch.model.API), llm.EngineInfo{Model: ch.model.Ref(), MaxTokens: ch.model.MaxTokens}, nil
}

// engineForAPI applies provider-specific request requirements in both the
// agent engine and every sample round, based on the selected model's wire API.
func engineForAPI(eng engine.Engine, api string) engine.Engine {
	if api == pi.APIOpenAICodexResponses {
		return &codexEngine{inner: eng}
	}
	return eng
}

// Codex's Responses endpoint requires an explicit store:false on every call.
// Geppetto's ordinary Responses engine leaves it unset unless supplied per turn.
type codexEngine struct{ inner engine.Engine }

func (e *codexEngine) RunInference(ctx context.Context, t *turns.Turn) (*turns.Turn, error) {
	cfg := engine.ResolveOpenAIInferenceConfig(t)
	if cfg == nil {
		cfg = &engine.OpenAIInferenceConfig{}
	}
	no := false
	cfg.Store = &no
	if err := engine.KeyOpenAIInferenceConfig.Set(&t.Data, *cfg); err != nil {
		return nil, err
	}
	return e.inner.RunInference(ctx, t)
}
