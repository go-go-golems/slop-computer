package actor

import "testing"

func TestViaOf(t *testing.T) {
	str := func(s string) *string { return &s }
	root := &event{kind: "http", via: "http"}
	for _, tc := range []struct {
		name string
		ev   *event
		v    Visitor
		want Via
	}{
		{"cli token", &event{kind: "action", via: "cli:tok_1"}, Visitor{ID: "usr_a", Cred: "token", TokenID: "tok_1", TokenName: "laptop"}, Via{Door: "cli", Kind: "token", Token: str("tok_1"), TokenName: str("laptop")}},
		{"token, name hidden", &event{kind: "action", via: "mcp:tok_1"}, Visitor{ID: "usr_a", Cred: "token", TokenID: "tok_1"}, Via{Door: "mcp", Kind: "token", Token: str("tok_1")}},
		{"as someone", &event{kind: "action", via: "cli (as usr_b, by usr_a)"}, Visitor{ID: "usr_b", Cred: "token", TokenID: "tok_a"}, Via{Door: "cli", Kind: "token", Token: str("tok_a")}},
		{"page", &event{kind: "action", via: "page"}, Visitor{ID: "usr_a", Cred: "session"}, Via{Door: "page", Kind: "session"}},
		{"another store's actor", &event{kind: "action", via: "store:board"}, Visitor{ID: "store:board"}, Via{Door: "actor", Kind: "store"}},
		{"alarm fire", &event{kind: "alarm", via: "alarm fire"}, Visitor{ID: "store:s", Cred: "store"}, Via{Door: "alarm", Kind: "store"}},
		{"setup", &event{kind: "setup", via: "activate"}, Visitor{ID: "store:s", Cred: "store"}, Via{Door: "setup", Kind: "store"}},
		{"route, after an await", &event{kind: "cont", via: "http", parent: root}, Visitor{}, Via{Door: "route", Kind: "anonymous"}},
		{"office", &event{kind: "action", via: "office"}, Visitor{ID: "usr_a", Cred: "session"}, Via{Door: "office", Kind: "session"}},
	} {
		got := viaOf(tc.ev, tc.v)
		if got.Door != tc.want.Door || got.Kind != tc.want.Kind || deref(got.Token) != deref(tc.want.Token) || deref(got.TokenName) != deref(tc.want.TokenName) ||
			(got.Token == nil) != (tc.want.Token == nil) || (got.TokenName == nil) != (tc.want.TokenName == nil) {
			t.Errorf("%s: %+v (token %v, name %v); want %+v", tc.name, *got, deref(got.Token), deref(got.TokenName), tc.want)
		}
	}
}

func deref(s *string) string {
	if s == nil {
		return "<nil>"
	}
	return *s
}
