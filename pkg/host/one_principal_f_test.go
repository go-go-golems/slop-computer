package host

// SLOP3-028 slice F: pairing agents (delegate.pair, /auth/pair), apps that
// mint for the person in the page (use('agents')), and the People and
// agents page.

import (
	"context"
	"strings"
	"testing"
)

// pairExchange posts a code to /auth/pair: the status and the answer.
func pairExchange(t *testing.T, h *harness, code string) (int, map[string]any) {
	t.Helper()
	r := h.browser().do("POST", "/auth/pair", h.cfg.Hosts.Main, strings.NewReader(`{"code":"`+code+`"}`), nil)
	return r.StatusCode, readJSON(t, r)
}

// delegate.pair makes a delegate held by a code; /auth/pair exchanges it
// once for a bearer secret that is that delegate (its id, its limits); the
// code then, an expired code, and too many tries from one address are
// refused.
func TestPairingExchange(t *testing.T) {
	h := newHarness(t)
	ada := h.tokenFor("ada@example.com")
	h.call(ada, "store.new", map[string]any{"id": "lab"})
	out := h.call(ada, "delegate.pair", map[string]any{"name": "CELL-A", "store": "lab", "level": "interact", "hours": 24, "budget": 1000,
		"claims": map[string]any{"grove": map[string]any{"role": "research"}}}).(map[string]any)
	code, info := out["code"].(string), out["info"].(map[string]any)
	if len(code) != 9 || info["holder"] != "pairing" || out["codeExpiresAt"] == nil || info["pairExpiresAt"] != out["codeExpiresAt"] {
		t.Fatalf("delegate.pair: %v", out)
	}
	// Until it is exchanged nobody acts with it, the code included.
	if st, _ := api(t, h, code, "whoami", map[string]any{}); st != 401 {
		t.Fatalf("the code authenticated: %d", st)
	}
	st, tok := pairExchange(t, h, strings.ToLower(code))
	if st != 200 {
		t.Fatalf("/auth/pair: %d %v", st, tok)
	}
	secret := tok["token"].(string)
	if !strings.HasPrefix(secret, "slp_") || tok["tokenId"] != info["id"] || tok["name"] != "CELL-A" || asJSON(tok["scopes"]) != `["read","write"]` {
		t.Fatalf("/auth/pair: %v", tok)
	}
	who := h.call(secret, "whoami", nil).(map[string]any)
	if who["delegate"] != info["id"] || asJSON(who["limits"].(map[string]any)["stores"]) != `["lab"]` || who["limits"].(map[string]any)["maxLevel"] != "interact" {
		t.Fatalf("the paired bearer: %v", who)
	}
	if st, e := pairExchange(t, h, code); st != 404 || e["error"].(map[string]any)["code"] != "not_found" {
		t.Fatalf("a second exchange: %d %v", st, e)
	}
	// An expired code.
	late := h.call(ada, "delegate.pair", map[string]any{"name": "late", "store": "lab"}).(map[string]any)
	if _, err := h.sys.ExecContext(context.Background(), `UPDATE delegates SET pair_expires_at = ? WHERE id = ?`, h.sys.NowMs()-1,
		late["info"].(map[string]any)["id"]); err != nil {
		t.Fatal(err)
	}
	if st, _ := pairExchange(t, h, late["code"].(string)); st != 404 {
		t.Fatalf("an expired code: %d", st)
	}
	// Ten tries a minute from one address, then 429.
	got := 0
	for i := 0; i < 12; i++ {
		if st, _ := pairExchange(t, h, "BCDF-GHJK"); st == 429 {
			got = i
			break
		}
	}
	if got == 0 || got > 10 {
		t.Fatalf("the exchange was not rate-limited (429 at try %d)", got)
	}
}
