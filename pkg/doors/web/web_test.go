package web

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// Presented reads only what a door asks for: the main host a bearer and
// its cookie, a live host's pages their cookie, an API mount its bearer.
func TestPresented(t *testing.T) {
	r := httptest.NewRequest("GET", "http://slop.test/x", nil)
	r.Header.Set("Authorization", "Bearer slp_x")
	r.AddCookie(&http.Cookie{Name: "slop_session", Value: "ses_y"})
	for _, c := range []struct {
		bearer         bool
		cookie         string
		wantB, wantCke string
	}{
		{true, "slop_session", "slp_x", "ses_y"},
		{false, "slop_session", "", "ses_y"},
		{true, "", "slp_x", ""},
		{true, "slop_site", "slp_x", ""},
	} {
		got := Presented(r, c.bearer, c.cookie)
		if got.HasBearer != (c.wantB != "") || got.Bearer != c.wantB || got.Cookie != c.wantCke || got.Host != "slop.test" {
			t.Fatalf("Presented(%v, %q) = %+v", c.bearer, c.cookie, got)
		}
	}
	plain := httptest.NewRequest("GET", "http://slop.test/x", nil)
	plain.Header.Set("Authorization", "Basic abc")
	if got := Presented(plain, true, ""); got.HasBearer {
		t.Fatalf("a Basic header read as a bearer: %+v", got)
	}
}
