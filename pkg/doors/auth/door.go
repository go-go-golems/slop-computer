// Package auth is the sign-in door: local and OIDC sign-in, sign-out, the
// session probe and device login (SLOP3-010 PR 3). It starts main-host
// sessions; doors/web reads them.
package auth

import (
	"net/http"

	"github.com/go-go-golems/slop-computer/pkg/config"
	"github.com/go-go-golems/slop-computer/pkg/doors/web"
	"github.com/go-go-golems/slop-computer/pkg/httpx"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Door serves /auth/*, /device and the People and agents page.
type Door struct {
	Cfg    *config.Config
	Web    *web.Sessions
	People *identity.Accounts
	// Verbs are what the People and agents page calls, as the person.
	Verbs *verbs.Table
	// Confirm is the confirmations book the confirmation page reads
	// (its approvals go through the confirm.approve verb).
	Confirm *verbs.Confirmations

	// oidcLogin starts an OIDC sign-in (nil until Setup configures OIDC).
	oidcLogin func(w http.ResponseWriter, r *http.Request, ret string)
	oidc      *identity.Provider

	// pairs limits the pairing exchange per address.
	pairs httpx.Limiter
}
