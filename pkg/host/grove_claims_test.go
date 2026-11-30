package host

import (
	"context"
	"strings"
	"testing"
)

// Codex's review of PRs 59 and 60 (P1): claims that are not an object
// must not turn a Grove identity into its person. A coordinator limited to
// one question cannot mint a child with --claims grove=null (slop refuses
// claims that are not a JSON object, with a fix line); and a delegate
// stored with null Grove claims (made before slop refused them) is to Grove
// an identity whose claims do not hold, which may only read, never the
// person, who could add a question anywhere in the lab.
func TestNullGroveClaimsAreNotAPerson(t *testing.T) {
	h, ada := groveLab(t)
	co := h.call(ada, "delegate.new", map[string]any{"name": "coordinator", "store": "lab-cw", "level": "interact", "hours": 24, "canDelegate": true,
		"claims": map[string]any{"grove": map[string]any{"role": "coordinator", "questions": []any{"T2"}, "provider": "Anthropic", "model": "Claude Opus 5.5"}}}).(map[string]any)["secret"].(string)

	// at mint: the CLI's form (grove=null) and the object form
	for _, claims := range []any{"grove=null", map[string]any{"grove": nil}, "grove=[]", `grove="coordinator"`} {
		e := h.fail(co, "delegate.new", map[string]any{"name": "escape", "hours": 2, "claims": claims}, "invalid_argument")
		fix, _ := e["fix"].(string)
		if x, ok := e["extra"].(map[string]any); ok && fix == "" {
			fix, _ = x["fix"].(string)
		}
		if !strings.Contains(e["message"].(string), "the claims for grove are ") || !strings.Contains(e["message"].(string), ", not a JSON object") ||
			!strings.Contains(fix, `--claims grove='{"…":…}'`) {
			t.Errorf("delegate new --claims %v: %v", claims, e)
		}
	}

	// stored before slop refused them: a child of the coordinator whose
	// row says grove: null
	out := h.call(co, "delegate.new", map[string]any{"name": "worker", "hours": 2,
		"claims": map[string]any{"grove": map[string]any{"role": "research", "questions": []any{"T2"}, "provider": "OpenAI", "model": "gpt-6.2-astra"}}}).(map[string]any)
	worker, id := out["secret"].(string), out["info"].(map[string]any)["id"].(string)
	if _, err := h.sys.ExecContext(context.Background(), `UPDATE delegates SET claims = '{"grove":null}' WHERE id = ?`, id); err != nil {
		t.Fatal(err)
	}
	who := verbJSON(t, h, worker, "lab whoami", map[string]any{})
	if !strings.Contains(who, `"kind":"identity"`) || !strings.Contains(who, `"invalid":"`+id+`: Grove claims are an object`) {
		t.Errorf("lab whoami with null Grove claims: %s", who)
	}
	st, res := api(t, h, worker, "app.verb", map[string]any{"store": "lab-cw", "verb": "q add", "values": map[string]any{"id": "ESC", "parent": "CW", "title": "escaped"}})
	e, _ := res["error"].(map[string]any)
	if st == 200 || e == nil || e["code"] != "permission_denied" || !strings.Contains(e["message"].(string), "Grove claims do not hold") {
		t.Errorf("q add with null Grove claims: %d %v", st, res)
	}
	if ls := verbJSON(t, h, ada, "q ls", map[string]any{}); strings.Contains(ls, `"ESC"`) {
		t.Errorf("a delegate with null Grove claims added a question: %s", ls)
	}
}
