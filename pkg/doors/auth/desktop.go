package auth

import (
	"crypto/subtle"
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/doors/web"
	"github.com/go-go-golems/slop-computer/pkg/httpx"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Desktop sign-in (SLOP-014): on a server Slop Desktop started, the app
// proves it started it with the launch secret it passed in
// $SLOP_DESKTOP_SECRET. It trades the secret for a one-time code its window
// redeems for the owner's session (a handoff, like the live hosts'), and
// approves its CLI's device login as the owner. Without desktop mode the
// routes are 404.

// DesktopState marks a handoff made for the desktop window.
const DesktopState = "desktop-v1"

// desktopDays is the lifetime of the desktop CLI login: an admin delegate
// lives at most identity.MaxAdminDays.
const desktopDays = identity.MaxAdminDays

func (s *Door) desktopRoutes(m *http.ServeMux) {
	m.HandleFunc("POST /auth/desktop/handoff", s.desktopHandoff)
	m.HandleFunc("GET /auth/desktop/callback", s.desktopCallback)
	m.HandleFunc("POST /auth/desktop/approve", s.desktopApprove)
}

// desktopCaller reports whether r carries the launch secret
// (Authorization: Desktop <secret>), answering the request when not.
func (s *Door) desktopCaller(w http.ResponseWriter, r *http.Request) bool {
	if !s.Cfg.DesktopMode() {
		http.NotFound(w, r)
		return false
	}
	got, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Desktop ")
	if !ok || subtle.ConstantTimeCompare([]byte(got), []byte(s.Cfg.DesktopSecret)) != 1 {
		httpx.Fail(w, 401, "unauthenticated", "this call needs the desktop launch secret")
		return false
	}
	return true
}

// desktopOwner signs in (finds or creates) the owner, who is an admin: the
// owner email is one of the admin emails (slop serve adds it).
func (s *Door) desktopOwner(r *http.Request) (sysdb.Person, error) {
	name := s.Cfg.Desktop.OwnerName
	if name == "" {
		name, _, _ = strings.Cut(s.Cfg.Desktop.OwnerEmail, "@")
	}
	p, _, err := s.People.SignInUser(r.Context(), s.Cfg.Desktop.OwnerEmail, name, "", s.Cfg.AdminEmails, s.Cfg.SignupOpen())
	if err != nil {
		return sysdb.Person{}, err
	}
	if p.Role == sysdb.RoleDisabled {
		return sysdb.Person{}, errors.New("the owner's account is disabled")
	}
	return p, nil
}

// desktopHandoff answers the app's request for a sign-in link: the URL of
// the callback with a one-time code for the owner, good for two minutes
// (identity.HandoffTTL), on the main host only.
func (s *Door) desktopHandoff(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if !s.desktopCaller(w, r) {
		return
	}
	var in struct {
		Return string `json:"return"`
	}
	if err := httpx.Read(r, &in, 4096); err != nil {
		httpx.Fail(w, 400, "invalid_argument", "send {return}")
		return
	}
	p, err := s.desktopOwner(r)
	if err != nil {
		httpx.Fail(w, 403, "permission_denied", err.Error())
		return
	}
	code, err := s.People.CreateHandoff(r.Context(), identity.Handoff{
		Person: p.ID, Host: s.Cfg.Hosts.Main, Return: web.SafeReturn(in.Return), State: DesktopState,
	})
	if err != nil {
		httpx.Fail(w, 500, "internal", "handoff failed")
		return
	}
	httpx.JSON(w, 200, map[string]any{"url": s.Cfg.MainURL() + "/auth/desktop/callback?code=" + url.QueryEscape(code)})
}

// desktopCallback redeems a desktop handoff code in the window: it starts
// the owner's main-host session, as any sign-in does, and goes on to the
// code's return path.
func (s *Door) desktopCallback(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if !s.Cfg.DesktopMode() {
		http.NotFound(w, r)
		return
	}
	h, err := s.People.TakeHandoff(r.Context(), r.URL.Query().Get("code"), r.Host)
	if err != nil || h.State != DesktopState {
		http.Error(w, "this sign-in link is not valid here; open Slop Desktop to sign in", http.StatusBadRequest)
		return
	}
	secret, _, err := s.People.CreateSession(r.Context(), h.Person, r.Host, "")
	if err != nil {
		http.Error(w, "sign-in failed", http.StatusInternalServerError)
		return
	}
	s.Web.SetCookie(w, s.Web.CookieName(), secret, identity.SessionDays*24*3600, http.SameSiteLaxMode)
	http.Redirect(w, r, web.SafeReturn(h.Return), http.StatusSeeOther)
}

// desktopApprove approves a device login (slop auth desktop) as the owner,
// with every scope the owner's role allows, for desktopDays: what a person
// does on /device, for the holder of the launch secret.
func (s *Door) desktopApprove(w http.ResponseWriter, r *http.Request) {
	if !s.desktopCaller(w, r) {
		return
	}
	var in struct {
		UserCode string `json:"userCode"`
	}
	if err := httpx.Read(r, &in, 4096); err != nil || in.UserCode == "" {
		httpx.Fail(w, 400, "invalid_argument", "send {userCode}")
		return
	}
	p, err := s.desktopOwner(r)
	if err != nil {
		httpx.Fail(w, 403, "permission_denied", err.Error())
		return
	}
	from, done, err := s.ownerPrincipal(r, p)
	if err != nil {
		httpx.Fail(w, 500, "internal", err.Error())
		return
	}
	defer done()
	scopes := identity.ScopesForRole(p.Role)
	if err := s.People.ApproveDevice(r.Context(), strings.ToUpper(strings.TrimSpace(in.UserCode)), from, scopes, desktopDays, false); err != nil {
		httpx.Fail(w, 400, "failed_precondition", err.Error())
		return
	}
	httpx.JSON(w, 200, map[string]any{"ok": true, "scopes": scopes, "days": desktopDays})
}

// ownerPrincipal is the owner as a signed-in session on the main host, the
// principal a device approval is made by. The session exists only for the
// approval: done deletes it.
func (s *Door) ownerPrincipal(r *http.Request, p sysdb.Person) (access.Principal, func(), error) {
	ctx := r.Context()
	secret, _, err := s.People.CreateSession(ctx, p.ID, s.Cfg.Hosts.Main, "")
	if err != nil {
		return access.Principal{}, nil, err
	}
	done := func() { _ = s.People.DeleteSession(ctx, secret) }
	from, _, err := s.People.Authenticate(ctx, identity.Presented{Host: s.Cfg.Hosts.Main, Cookie: secret})
	if err != nil || !from.IsSession() {
		done()
		return access.Principal{}, nil, errors.New("could not act as the owner")
	}
	return from.Via("http"), done, nil
}
