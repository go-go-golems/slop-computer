package identity_test

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/rt"
)

// Pairing (SLOP3-028 §9.5): a pairing delegate holds nothing until its code
// is exchanged, once, within ten minutes; the bearer it becomes is the same
// delegate (id, limits, claims); an expired code, a used code and the code
// of a revoked delegate are the same refusal.
func TestPairing(t *testing.T) {
	ctx := context.Background()
	a, db := accounts(t)
	ada := person(t, a, "ada@example.com", false)
	sess := accesstest.Person(ada, "")
	lim := access.Limits{Stores: []string{"lab"}, MaxLevel: rt.LevelInteract, Effects: access.EffectWrite, Budget: 500}
	spec := identity.DelegateSpec{Name: "CELL-A", Limits: lim, Lifetime: identity.Day,
		Claims: map[string]json.RawMessage{"grove": json.RawMessage(`{"role":"research"}`)}}
	row, code, err := a.StartPairing(ctx, sess, spec)
	if err != nil {
		t.Fatal(err)
	}
	if row.Holder != "pairing" || row.PairExpiresAt == nil || len(code) != 9 || code[4] != '-' {
		t.Fatalf("pairing: %+v %q", row, code)
	}
	if left := *row.PairExpiresAt - row.CreatedAt; left != identity.PairMinutes*time.Minute.Milliseconds() {
		t.Fatalf("the code works for %d ms", left)
	}
	// Only the hash is stored, and the code itself is no bearer secret.
	var ref string
	if err := db.QueryRowContext(ctx, `SELECT holder_ref FROM delegates WHERE id = ?`, row.ID).Scan(&ref); err != nil || ref != ids.Hash(code) {
		t.Fatalf("holder_ref = %q (%v)", ref, err)
	}
	if _, err := auth(t, a, code); !errors.Is(err, identity.ErrUnauthenticated) {
		t.Fatalf("the code authenticated: %v", err)
	}

	// Exchanged once, typed loosely: the same delegate, now a bearer.
	secret, paired, err := a.Pair(ctx, " "+strings.ToLower(strings.ReplaceAll(code, "-", ""))+" ")
	if err != nil {
		t.Fatal(err)
	}
	if paired.ID != row.ID || paired.Holder != "bearer" || paired.PairExpiresAt != nil || !strings.HasPrefix(secret, "slp_") {
		t.Fatalf("paired: %+v", paired)
	}
	p, err := auth(t, a, secret)
	if err != nil {
		t.Fatal(err)
	}
	if id, _ := p.Token(); id != row.ID || p.ID() != ada.ID {
		t.Fatalf("the bearer is %s as %s", id, p.ID())
	}
	if l := p.Limits(); l.MaxLevel != rt.LevelInteract || len(l.Stores) != 1 || l.Stores[0] != "lab" || l.Budget != 500 || l.CanDelegate {
		t.Fatalf("the bearer's limits: %+v", l)
	}
	if c := string(p.Chain()[0].Claims()["grove"]); c != `{"role":"research"}` {
		t.Fatalf("claims: %s", c)
	}
	if _, _, err := a.Pair(ctx, code); !errors.Is(err, identity.ErrPairing) {
		t.Fatalf("a second exchange: %v", err)
	}

	// An expired code, an unknown one, and the code of a revoked delegate.
	late, lateCode, err := a.StartPairing(ctx, sess, spec)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, `UPDATE delegates SET pair_expires_at = ? WHERE id = ?`, a.NowMs()-1, late.ID); err != nil {
		t.Fatal(err)
	}
	if _, _, err := a.Pair(ctx, lateCode); !errors.Is(err, identity.ErrPairing) {
		t.Fatalf("an expired code: %v", err)
	}
	if _, _, err := a.Pair(ctx, "BCDF-GHJK"); !errors.Is(err, identity.ErrPairing) {
		t.Fatalf("an unknown code: %v", err)
	}
	gone, goneCode, err := a.StartPairing(ctx, sess, spec)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.Revoke(ctx, sess, gone.ID); err != nil {
		t.Fatal(err)
	}
	if _, _, err := a.Pair(ctx, goneCode); !errors.Is(err, identity.ErrPairing) {
		t.Fatalf("a revoked delegate's code: %v", err)
	}

	// From a delegate it is a child, within the chain, as Mint's.
	_, parentSecret := mint(t, a, sess, identity.DelegateSpec{Limits: access.Limits{Stores: []string{"lab"}, MaxLevel: rt.LevelAdmin,
		Effects: access.EffectWrite, Budget: -1, CanDelegate: true}, Lifetime: time.Hour})
	pp, err := auth(t, a, parentSecret)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := a.StartPairing(ctx, pp, identity.DelegateSpec{Name: "wide", Limits: access.Limits{MaxLevel: rt.LevelView, Effects: access.EffectRead, Budget: -1}}); err == nil {
		t.Fatal("a pairing wider than its chain was made")
	}
	kid, kidCode, err := a.StartPairing(ctx, pp, spec)
	if err != nil {
		t.Fatal(err)
	}
	kidSecret, _, err := a.Pair(ctx, kidCode)
	if err != nil {
		t.Fatal(err)
	}
	kp, err := auth(t, a, kidSecret)
	if err != nil || len(kp.Chain()) != 2 || kid.Parent == "" {
		t.Fatalf("the paired child: %+v %v", kid, err)
	}
}
