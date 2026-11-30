package host

import (
	"encoding/json"
	"testing"
)

const zzPlatformActor = `
const platform = use('platform');
const db = use('database') ? null : null;
defineActor({
  actions: {
    share: { requires: 'view', run(ctx, args) {
      try { platform.grants.set({ store: 'mias', subject: '@guest', level: 'view' }); return { ok: true }; }
      catch (e) { return { code: e.code || String(e), message: e.message }; }
    } },
  },
});
`

// Scratch probe (SLOP3-028 evidence, not part of the repo): does use('platform')
// keep the caller's token scopes? An admin's token without the admin scope acts
// as a member everywhere else.
func TestZZPlatformKeepsScopes(t *testing.T) {
	h := newHarness(t)
	full := h.tokenFor("admin@example.com", "read", "write", "admin")
	write := h.tokenFor("admin@example.com", "read", "write")
	mia := h.tokenFor("mia@example.com", "read", "write")
	h.call(mia, "store.new", map[string]any{"id": "mias"})
	h.call(full, "store.new", map[string]any{"id": "pf"})
	h.push(full, map[string]any{"store": "pf", "files": files(map[string]string{
		"app.json":   `{"title":"PF","actor":"actor.js","capabilities":{"db":{}},"slop":{"platform":["grants.set"]}}`,
		"actor.js":   zzPlatformActor,
		"index.html": "<!doctype html><title>pf</title>",
	})})
	h.call(full, "policy.set", map[string]any{"app": "pf", "capability": "platform", "audience": "@member", "value": "on"})
	dump := func(label string, v any) { b, _ := json.MarshalIndent(v, "", "  "); t.Logf("%s:\n%s", label, b) }
	st, out := api(t, h, write, "grant.set", map[string]any{"store": "mias", "subject": "@guest", "level": "view"})
	dump("write token, grant.set directly ("+itoa(st)+")", out)
	st, out = api(t, h, write, "actor.call", map[string]any{"store": "pf", "action": "share"})
	dump("write token, actor.call share -> platform.grants.set ("+itoa(st)+")", out)
	st, out = api(t, h, full, "grant.ls", map[string]any{"store": "mias"})
	dump("grants on mias afterwards ("+itoa(st)+")", out)
}
