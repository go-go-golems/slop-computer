// Package gepp is the sample backend on Geppetto: Pi's agent directory
// (models, credentials, settings) through geppetto's providers/pi, and one
// Geppetto engine call per round: tiers, explicit models, effort, page
// tools over rounds, one output budget per call, Pi's error codes. Ported
// from slop-computer v2, where it replaced a Node worker.
package gepp

import (
	"crypto/rand"
	"encoding/hex"
	"strings"

	"github.com/go-go-golems/geppetto/pkg/steps/ai/providers/pi"
	"github.com/go-go-golems/slop-computer/pkg/llm"
	"github.com/pkg/errors"
)

var tierNames = []string{"quick", "default", "complex"}

// Config configures New.
type Config struct {
	// AgentDir is Pi's agent directory (~/.pi/agent).
	AgentDir string
	// Tiers maps quick/default/complex to "provider/model[:thinking]"; an
	// empty tier uses Pi's default model. An optional "vision" entry names
	// the model a call with images runs on when its tier's model cannot
	// read images (it must be one that can).
	Tiers map[string]string
	// LocalProviders allows plain-HTTP and loopback/private-network provider
	// URLs (pi.WithLocalProviders), for a model server in the same cluster
	// or on the same host. Without it such a provider's calls fail.
	LocalProviders bool
	// Options are passed to pi.LoadAgentDir (tests: WithLocalProviders, WithEnv).
	Options []pi.Option
}

// Backend implements llm.Backend.
type Backend struct {
	dir      *pi.AgentDir
	tiers    map[string]choice
	vision   *choice // the model for calls with images, when the tier's cannot read them
	baseline string  // settings.json's defaultThinkingLevel; "" when off
	models   []llm.Model
}

var _ llm.Backend = (*Backend)(nil)

// choice is a model with the thinking level its reference named, if any.
type choice struct {
	model pi.Model
	level string // "", or a Pi level ("off" included)
}

// New loads the agent directory and picks the tier models, as the Node
// worker's init does.
func New(cfg Config) (*Backend, error) {
	opts := append([]pi.Option{
		pi.WithProviderHeaders("lunaroute", lunarouteHeaders()),
	}, cfg.Options...)
	if cfg.LocalProviders {
		opts = append(opts, pi.WithLocalProviders())
	}
	dir, err := pi.LoadAgentDir(cfg.AgentDir, opts...)
	if err != nil {
		return nil, err
	}
	b := &Backend{dir: dir, tiers: map[string]choice{}}
	if l := dir.Settings.DefaultThinkingLevel; l != "off" {
		b.baseline = l
	}
	available := dir.Available()
	eligible := map[string]pi.Model{}
	for _, m := range available {
		eligible[m.Ref()] = m
	}
	preferred, ok := b.preferred(eligible, available)
	for _, tier := range tierNames {
		ref := cfg.Tiers[tier]
		if ref == "" {
			if !ok {
				return nil, errors.Errorf("no authenticated model for %s: configure Pi or pass --model-%s", tier, tier)
			}
			b.tiers[tier] = choice{model: preferred}
			continue
		}
		c, found := b.lookup(ref, eligible)
		if !found {
			return nil, errors.Errorf("no authenticated model %q for %s", ref, tier)
		}
		b.tiers[tier] = c
	}
	if ref := cfg.Tiers["vision"]; ref != "" {
		c, found := b.lookup(ref, eligible)
		if !found {
			return nil, errors.Errorf("no authenticated model %q for vision", ref)
		}
		if !c.model.Images() {
			return nil, errors.Errorf("the vision model %q cannot read images", ref)
		}
		b.vision = &c
	}
	seen := map[string]bool{}
	for _, tier := range tierNames {
		m := b.tiers[tier].model
		if !seen[m.Ref()] {
			b.models = append(b.models, publicModel(m, tier))
			seen[m.Ref()] = true
		}
	}
	if b.vision != nil && !seen[b.vision.model.Ref()] {
		b.models = append(b.models, publicModel(b.vision.model, "vision"))
		seen[b.vision.model.Ref()] = true
	}
	for _, m := range available {
		if !seen[m.Ref()] {
			b.models = append(b.models, publicModel(m, ""))
		}
	}
	return b, nil
}

// preferred is Pi's default model when it is eligible and in the enabled
// scope, else the first eligible enabled model, else the first eligible one.
func (b *Backend) preferred(eligible map[string]pi.Model, available []pi.Model) (pi.Model, bool) {
	s := b.dir.Settings
	scope := s.EnabledModels
	inScope := func(ref string) bool {
		if len(scope) == 0 {
			return true
		}
		for _, p := range scope {
			if p == ref {
				return true
			}
		}
		return false
	}
	if def := s.DefaultProvider + "/" + s.DefaultModel; s.DefaultModel != "" {
		if m, ok := eligible[def]; ok && inScope(def) {
			return m, true
		}
	}
	for _, p := range scope {
		if m, ok := eligible[p]; ok {
			return m, true
		}
	}
	if len(available) > 0 {
		return available[0], true
	}
	return pi.Model{}, false
}

// lookup resolves "provider/id[:level]" or a bare id that names exactly one
// eligible model.
func (b *Backend) lookup(ref string, eligible map[string]pi.Model) (choice, bool) {
	ref = strings.TrimSpace(ref)
	level := ""
	if i := strings.LastIndex(ref, ":"); i > 0 && isLevel(ref[i+1:]) {
		ref, level = ref[:i], ref[i+1:]
	}
	if m, ok := eligible[ref]; ok {
		return choice{model: m, level: level}, true
	}
	if strings.Contains(ref, "/") {
		return choice{}, false
	}
	var found []pi.Model
	for _, m := range eligible {
		if m.ID == ref {
			found = append(found, m)
		}
	}
	if len(found) != 1 {
		return choice{}, false
	}
	return choice{model: found[0], level: level}, true
}

func isLevel(s string) bool {
	switch s {
	case "off", "minimal", "low", "medium", "high", "xhigh":
		return true
	}
	return false
}

func publicModel(m pi.Model, tier string) llm.Model {
	return llm.Model{Provider: m.Provider, ID: m.ID, Name: m.Name, Reasoning: m.Reasoning,
		ThinkingLevels: m.ThinkingLevels(), Images: m.Images(), Tier: tier}
}

// Models lists the tier models first, then every other available model.
func (b *Backend) Models() []llm.Model { return append([]llm.Model(nil), b.models...) }

// Close releases nothing: engines hold no long-lived resources.
func (b *Backend) Close() error { return nil }

// lunarouteHeaders are the headers Pi's lunaroute extension sends: an
// agent name and a per-process session.
func lunarouteHeaders() map[string]string {
	var buf [16]byte
	_, _ = rand.Read(buf[:])
	session := hex.EncodeToString(buf[:])
	return map[string]string{"lunaroute-agent": "slop", "x-lunaroute-session": session, "lunaroute-session-id": session}
}
