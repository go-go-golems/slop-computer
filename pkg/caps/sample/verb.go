package sample

import (
	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/llm"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// RunIn is sample.run's input.
type RunIn struct {
	Input     any    `json:"input" slop:"pos=1" jsonschema_description:"a prompt, or a list of {role, content} messages ending on user"`
	ModelTier string `json:"modelTier,omitempty" jsonschema:"enum=quick,enum=default,enum=complex" jsonschema_description:"which kind of model"`
	Model     string `json:"model,omitempty" jsonschema_description:"a model id (sample.limits lists them); the tier applies when it is unusable"`
	Effort    string `json:"effort,omitempty" jsonschema:"enum=low,enum=medium,enum=high" jsonschema_description:"reasoning effort"`
	MaxTokens int    `json:"maxTokens,omitempty" jsonschema_description:"the most output tokens"`
}

// Part is one partial result of sample.run: the answer so far and what
// was added.
type Part struct {
	Text  string `json:"text"`
	Delta string `json:"delta"`
}

// Deps is what sample.run needs.
type Deps struct {
	Ledger  *llm.Ledger
	Backend func() llm.Backend // read per call: a host sets its backend after building
	Access  *access.Checker
}

// Verbs are the sample capability's verbs, bound to d (with zero Deps they
// can be listed, not run).
func Verbs(d Deps) []*verbs.Verb {
	return []*verbs.Verb{verbs.Def[RunIn, llm.Answer]{
		Name: "sample.run",
		Doc: "Ask the model, as yourself: charged to your LLM budget, with no app in between. " +
			"The answer streams to callers that accept it (the CLI shows it on stderr).",
		Effect: access.EffectWrite, Stream: true, Action: authz.Account,
		Run: func(r verbs.Req, in RunIn) (llm.Answer, error) {
			sp := &Sampler{Ledger: d.Ledger}
			if d.Backend != nil {
				sp.Backend = d.Backend()
			}
			aud := ""
			if d.Access != nil {
				aud = string(d.Access.AudienceOf(r, r.Principal))
			}
			payer := ""
			if r.Principal.Subject().Person != nil {
				payer = r.Principal.Subject().Person.ID
			}
			charge := llm.Charge{Account: payer, Links: r.Principal.Budgets()}
			l, err := sp.Check(r, charge, aud)
			if err != nil {
				return llm.Answer{}, asVerbError(err)
			}
			raw, err := llm.InputOf(in.Input)
			if err != nil {
				return llm.Answer{}, asVerbError(err)
			}
			req, err := llm.NewRequest("vc", llm.In{Input: raw, ModelTier: in.ModelTier, Model: in.Model, Effort: in.Effort, MaxTokens: in.MaxTokens}, false)
			if err != nil {
				return llm.Answer{}, asVerbError(err)
			}
			ans, err := sp.Run(r, charge, l, req, func(e llm.Event) {
				if e.Type == "text" {
					_ = r.Emit(Part{Text: e.Text, Delta: e.Delta})
				}
			}, nil)
			if err != nil {
				return ans, asVerbError(err)
			}
			if ans.Failure != nil {
				return ans, asVerbError(ans.Failure)
			}
			return ans, nil
		},
	}.Verb()}
}

// asVerbError is a sample refusal as a verb error, with its code.
func asVerbError(err error) error {
	if f, ok := err.(*llm.Failure); ok {
		return verbs.Errf(f.Code, "%s", f.Message)
	}
	return err
}
