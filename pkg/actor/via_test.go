package actor

import (
	"encoding/json"
	"testing"
)

func TestViaOf(t *testing.T) {
	cellB := &CredentialChain{ID: "dlg_b", Name: "cell B", Parent: "dlg_c", Links: []ChainLink{
		{ID: "dlg_root"},
		{ID: "dlg_c", Claims: map[string]json.RawMessage{"grove": json.RawMessage(`{"role":"coordinator"}`)}},
		{ID: "dlg_b", Claims: map[string]json.RawMessage{"grove": json.RawMessage(`{"role":"implementation"}`), "other": json.RawMessage(`{"x":1}`)}},
	}}
	unnamed := *cellB
	unnamed.Name = ""
	root := &event{kind: "http", via: "http"}
	for _, tc := range []struct {
		name string
		ev   *event
		v    Visitor
		want string // ctx.visitor.via as JSON
	}{
		{"cli delegate", &event{kind: "action", via: "cli:dlg_b"}, Visitor{ID: "usr_a", Cred: "delegate", Delegate: cellB},
			`{"door":"cli","kind":"delegate","delegate":{"id":"dlg_b","name":"cell B","parent":"dlg_c","chain":["dlg_root","dlg_c","dlg_b"],"claims":[null,{"role":"coordinator"},{"role":"implementation"}],"claimed":[false,true,true]}}`},
		{"delegate, name hidden", &event{kind: "action", via: "mcp:dlg_b"}, Visitor{ID: "usr_a", Cred: "delegate", Delegate: &unnamed},
			`{"door":"mcp","kind":"delegate","delegate":{"id":"dlg_b","name":null,"parent":"dlg_c","chain":["dlg_root","dlg_c","dlg_b"],"claims":[null,{"role":"coordinator"},{"role":"implementation"}],"claimed":[false,true,true]}}`},
		{"a root delegate", &event{kind: "action", via: "cli:dlg_r"}, Visitor{ID: "usr_a", Cred: "delegate", Delegate: &CredentialChain{ID: "dlg_r", Name: "laptop", Links: []ChainLink{{ID: "dlg_r"}}}},
			`{"door":"cli","kind":"delegate","delegate":{"id":"dlg_r","name":"laptop","parent":null,"chain":["dlg_r"],"claims":[null],"claimed":[false]}}`},
		{"a person passed on by a store", &event{kind: "action", via: "store:board"}, Visitor{ID: "usr_a", Cred: "delegate"}, `{"door":"actor","kind":"delegate"}`},
		{"page", &event{kind: "action", via: "page"}, Visitor{ID: "usr_a", Cred: "session"}, `{"door":"page","kind":"session"}`},
		{"the page's assistant", &event{kind: "action", via: "page"}, Visitor{ID: "usr_a", Cred: "session", Agent: true}, `{"door":"page","kind":"session","agent":true}`},
		{"the page's assistant, after an await", &event{kind: "cont", via: "page", parent: &event{kind: "action", via: "page", visitor: Visitor{Agent: true}}}, Visitor{ID: "usr_a", Cred: "session"}, `{"door":"page","kind":"session","agent":true}`},
		{"another store's actor", &event{kind: "action", via: "store:board"}, Visitor{ID: "store:board"}, `{"door":"actor","kind":"store"}`},
		{"alarm fire", &event{kind: "alarm", via: "alarm fire"}, Visitor{ID: "store:s", Cred: "store"}, `{"door":"alarm","kind":"store"}`},
		{"setup", &event{kind: "setup", via: "activate"}, Visitor{ID: "store:s", Cred: "store"}, `{"door":"setup","kind":"store"}`},
		{"route, after an await", &event{kind: "cont", via: "http", parent: root}, Visitor{}, `{"door":"route","kind":"none"}`},
		{"office", &event{kind: "action", via: "office"}, Visitor{ID: "usr_a", Cred: "session"}, `{"door":"office","kind":"session"}`},
	} {
		raw, _ := json.Marshal(viaOf(tc.ev, tc.v, "grove"))
		if string(raw) != tc.want {
			t.Errorf("%s:\n got %s\nwant %s", tc.name, raw, tc.want)
		}
	}
}

// ctx.visitor.claims is the running app's claims at the nearest link that
// has any; another app's are never shown.
func TestClaimsOf(t *testing.T) {
	v := Visitor{Cred: "delegate", Delegate: &CredentialChain{ID: "dlg_b", Links: []ChainLink{
		{ID: "dlg_c", Claims: map[string]json.RawMessage{"grove": json.RawMessage(`{"role":"coordinator"}`), "notes": json.RawMessage(`{"tag":"x"}`)}},
		{ID: "dlg_b", Claims: map[string]json.RawMessage{"grove": json.RawMessage(`{"role":"review"}`)}},
	}}}
	for app, want := range map[string]string{"grove": `{"role":"review"}`, "notes": `{"tag":"x"}`, "kanban": ""} {
		if got := string(claimsOf(v, app)); got != want {
			t.Errorf("claims for %s: %s, want %s", app, got, want)
		}
	}
	if c := claimsOf(Visitor{Cred: "session"}, "grove"); c != nil {
		t.Errorf("a session's claims: %s", c)
	}
}

// A link whose claims for the app are null (stored before slop refused
// claims that are not an object) is a link with claims: claimed says so,
// and it hides its parent's claims rather than letting them through, so
// an app never takes it for a link without any.
func TestNullClaimsAreClaimed(t *testing.T) {
	c := &CredentialChain{ID: "dlg_w", Parent: "dlg_co", Links: []ChainLink{
		{ID: "dlg_co", Claims: map[string]json.RawMessage{"grove": json.RawMessage(`{"role":"coordinator"}`)}},
		{ID: "dlg_w", Claims: map[string]json.RawMessage{"grove": json.RawMessage(`null`)}},
	}}
	v := Visitor{ID: "usr_a", Cred: "delegate", Delegate: c}
	raw, _ := json.Marshal(viaOf(&event{kind: "action", via: "cli:dlg_w"}, v, "grove").Delegate)
	if want := `{"id":"dlg_w","name":null,"parent":"dlg_co","chain":["dlg_co","dlg_w"],"claims":[{"role":"coordinator"},null],"claimed":[true,true]}`; string(raw) != want {
		t.Errorf("via.delegate:\n got %s\nwant %s", raw, want)
	}
	if got := string(claimsOf(v, "grove")); got != "null" {
		t.Errorf("claims: %q, want the nearest link's null", got)
	}
}
