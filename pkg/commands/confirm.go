package commands

import (
	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

func confirmVerbs(e confirmEnv) []*verbs.Verb {
	return []*verbs.Verb{
		verbs.Def[ConfirmApproveIn, *verbs.Confirmation]{Name: "confirm.approve", Doc: "Allow a change an app asked to make for you (the id from its confirmation_required error).", Effect: access.EffectWrite, Action: authz.Account,
			Run: func(req verbs.Req, in ConfirmApproveIn) (*verbs.Confirmation, error) {
				p := req.Principal
				// Only the person, in a browser session with no chain, allows a
				// confirmation: any delegate of theirs (a CLI login, an agent's,
				// one paired through an app) could otherwise allow what an app
				// asks for that person, an agent its own person's pairing sheet
				// among them.
				if !p.IsSession() {
					page := "/confirm/" + in.ID
					if e.Cfg != nil {
						page = e.Cfg.MainURL() + page
					}
					return nil, &verbs.Error{Code: "permission_denied", Message: "only you, signed in in a browser, may allow a confirmation; this call comes with a delegate, which may be an agent's",
						Extra: map[string]any{"fix": "open " + page + " in your browser and allow it there, or allow it in the sheet slop shows in the app's page (make the call from the page); a direct call of the verb is not confirmed", "url": page}}
				}
				x, ok := e.Confirm.Approve(in.ID, p.ID())
				if !ok {
					return nil, verbs.Errf("not_found", "no confirmation %s waits for you", in.ID)
				}
				return x, nil
			}}.Verb(),
	}
}

// ConfirmApproveIn is confirm.approve's input.
type ConfirmApproveIn struct {
	ID string `json:"id" slop:"pos=1"`
}
