package commands

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/go-go-golems/slop-computer/pkg/appverbs"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/actor"
	"github.com/go-go-golems/slop-computer/pkg/billing/stripe"
	"github.com/go-go-golems/slop-computer/pkg/config"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/jseval"
	"github.com/go-go-golems/slop-computer/pkg/kernel"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/store"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Env is what commands work against: the host builds one and installs the
// commands into its table (Install). Views that a command's change
// affects learn of it from the system log (the page door follows it:
// SLOP3-009 step 3), not from callbacks.
type Env struct {
	Cfg *config.Config
	K   *kernel.Kernel
	A   *actor.Manager

	// Billing is the Stripe service (nil without a stripe config).
	Billing *stripe.Service

	// Confirm is the host's confirmation book (governance changes an app
	// asked to make for a person); nil gets a fresh one at Install.
	Confirm *verbs.Confirmations

	// Verbs is the table the commands are installed in: eval and other
	// commands that call verbs go through it.
	Verbs *verbs.Table

	// Eval is the pool of worker processes eval programs run in (nil:
	// eval answers unavailable). The host makes it and closes it.
	Eval *jseval.Pool
}

// What each group of commands holds (SLOP3-010 PR 4): only what it uses,
// so a group's signature says what it can reach. Most work on stores
// through the kernel; people, confirm and eval need less, and only actors
// and policy reach the actor manager.
type (
	kernelEnv struct{ K *kernel.Kernel }
	actorEnv  struct {
		kernelEnv
		A *actor.Manager
	}
	billingEnv struct {
		kernelEnv
		Cfg *config.Config
		// Billing is the Stripe service, read per call (nil without a
		// stripe config).
		Billing func() *stripe.Service
	}
	// filesEnv reaches the actor manager only to report, after a push,
	// whether the stores it moved activated (SLOP3-022 C.2).
	filesEnv struct {
		kernelEnv
		A *actor.Manager // nil in tests without actors
	}
	confirmEnv struct {
		Confirm *verbs.Confirmations
		Cfg     *config.Config
	}
	// evalEnv runs programs in Pool's workers, whose calls come back to
	// Verbs as the caller; Cfg says who may (eval.access).
	evalEnv struct {
		Verbs *verbs.Table
		Cfg   *config.Config
		Pool  *jseval.Pool
	}
	// appVerbsEnv runs apps' verbs (app.verb): their calls go to Table as
	// the caller; Cache keeps their scans per app@snapshot.
	appVerbsEnv struct {
		kernelEnv
		Table *verbs.Table
		Cache *appverbs.Cache
		A     *actor.Manager // nil in tests without actors
	}
	mountEnv struct {
		kernelEnv
		Cfg *config.Config
		A   *actor.Manager // restarts actors when a mount's API policy changes (nil in tests without actors)
	}
	peopleEnv struct {
		People *identity.Accounts
		Sys    *sysdb.DB
	}
	policyEnv struct {
		kernelEnv
		Cfg *config.Config
		A   *actor.Manager
	}
	previewEnv struct {
		kernelEnv
		Cfg *config.Config
	}
)

// open checks that p holds need on a store and opens it. A denial carries
// the access trace; a store p may not see at all reads as not_found.
func (e kernelEnv) open(ctx context.Context, p access.Principal, id string, need rt.Level, what string) (*store.Store, access.Decision, error) {
	if id == "" {
		return nil, access.Decision{}, verbs.Errf("invalid_argument", "which store?")
	}
	s, d, err := e.K.Open(ctx, p, id, need, what, false)
	if err == nil && !d.OK {
		if d.Code == "not_found" {
			return nil, d, &verbs.Error{Code: "not_found", Message: "no store " + id}
		}
		return nil, d, &verbs.Error{Code: d.Code, Message: what + " on " + id + " needs " + need.String(), Trace: d.Trace}
	}
	if errors.Is(err, kernel.ErrNoStore) {
		return nil, d, &verbs.Error{Code: "not_found", Message: "no store " + id}
	}
	return s, d, err
}

// fileErr maps an error from a file, snapshot or ref write: a D9 refusal
// keeps its code; anything else is a bad argument.
func fileErr(err error) error {
	if err == nil || errors.Is(err, store.ErrAppCode) {
		return storeErr(err)
	}
	var ve *verbs.Error
	if errors.As(err, &ve) {
		return ve
	}
	return verbs.Errf("invalid_argument", "%s", err.Error())
}

// storeErr maps store errors to verb errors.
func storeErr(err error) error {
	var de *store.DocError
	var ve *verbs.Error
	switch {
	case err == nil:
		return nil
	case errors.As(err, &ve):
		return ve
	case errors.Is(err, store.ErrAppCode):
		return &verbs.Error{Code: "permission_denied", Message: err.Error()}
	case errors.As(err, &de):
		code := "invalid_argument"
		if strings.HasPrefix(de.Msg, "conflict") {
			code = "conflict"
		} else if strings.HasPrefix(de.Msg, "quota_exceeded") {
			code = "quota_exceeded"
		}
		return &verbs.Error{Code: code, Message: de.Msg}
	case errors.Is(err, store.ErrNotFound):
		return &verbs.Error{Code: "not_found", Message: err.Error()}
	}
	return err
}

// norm round-trips a value through JSON so numbers are json.Number, as
// they are when read back from a store.
func norm(v any) any {
	b, err := json.Marshal(v)
	if err != nil {
		return v
	}
	return decodeJSON(b)
}

func decodeJSON(b []byte) any {
	var out any
	dec := json.NewDecoder(bytesReader(b))
	dec.UseNumber()
	if dec.Decode(&out) != nil {
		return nil
	}
	return out
}

// objOf is an argument as a JSON object (an object, or a string of one).
func objOf(v any) (map[string]any, bool) {
	switch v := v.(type) {
	case map[string]any:
		m, _ := norm(v).(map[string]any)
		return m, true
	case string:
		if m, ok := decodeJSON([]byte(v)).(map[string]any); ok {
			return m, true
		}
	}
	return nil, false
}

// listOf is an argument as a JSON array (an array, or a string of one).
func listOf(v any) ([]any, bool) {
	switch v := v.(type) {
	case []any:
		l, _ := norm(v).([]any)
		return l, true
	case string:
		if l, ok := decodeJSON([]byte(v)).([]any); ok {
			return l, true
		}
	}
	return nil, false
}

// storesLimited is a store creation refused to a credential limited to
// some stores (kernel.ErrStoresLimited), with what may create one.
func storesLimited(p access.Principal, verb string) error {
	return &verbs.Error{Code: "permission_denied",
		Message: fmt.Sprintf("%s makes a new store, outside the stores this delegate is limited to (%s)", verb, strings.Join(p.Limits().Stores, ", ")),
		Extra:   map[string]any{"fix": access.OutsideFix}}
}
