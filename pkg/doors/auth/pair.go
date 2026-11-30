package auth

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/httpx"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Pairing (SLOP3-028 §9.5): an agent exchanges the code a person gave it
// (slop delegate pair, the People and agents page, or an app's
// use('agents')) for its delegate's bearer secret, once. The CLI's slop
// auth pair calls this; an agent without the CLI posts the code itself.
// Codes are short, so the exchange is rate-limited per address.

// pairRate bounds the exchanges one address may try.
var pairRate = httpx.Rate{Limit: 10, Window: time.Minute}

func (s *Door) pairExchange(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	if ok, retry := s.pairs.Take("ip:"+s.Web.ClientIP(r), pairRate, now); !ok {
		secs := int(retry.Seconds() + 0.999)
		w.Header().Set("Retry-After", fmt.Sprint(secs))
		httpx.Fail(w, 429, "rate_limited", fmt.Sprintf("at most %d pairing attempts a minute; retry in %ds", pairRate.Limit, secs))
		return
	}
	var in struct {
		Code string `json:"code"`
	}
	if err := httpx.Read(r, &in, 4096); err != nil || in.Code == "" {
		httpx.Fail(w, 400, "invalid_argument", "send {code}")
		return
	}
	secret, d, err := s.People.Pair(r.Context(), in.Code)
	var me *identity.MintError
	switch {
	case errors.As(err, &me):
		httpx.Fail(w, 404, me.Code, me.Message)
		return
	case err != nil:
		httpx.Fail(w, 500, "internal", err.Error())
		return
	}
	// The keys are the device login's (pkg/client.Login): token is the
	// secret, tokenId the delegate's id; scopes describe its limits as a
	// login's scopes would.
	p, _ := s.People.Person(r.Context(), d.Subject)
	httpx.JSON(w, 200, map[string]any{"token": secret, "tokenId": d.ID, "name": d.Name, "scopes": scopesOf(d),
		"expiresAt": d.ExpiresAt, "user": p, "delegate": d})
}

// Tick is the minute's housekeeping: the exchange's idle buckets go.
func (s *Door) Tick(now time.Time) { s.pairs.Sweep(now) }

// scopesOf is a delegate's limits in a login's scope words.
func scopesOf(d identity.DelegateRow) []string {
	out := []string{sysdb.ScopeRead}
	if d.Effects != "read" {
		out = append(out, sysdb.ScopeWrite)
	}
	if d.Admin {
		out = append(out, sysdb.ScopeAdmin)
	}
	return out
}
