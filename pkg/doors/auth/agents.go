package auth

// The People and agents page (SLOP3-028 §8.6): /agents on the main host,
// for the person signed in there. It lists their delegates as a tree, with
// revoke; pairs a new agent (the code is shown once, on the answer to the
// form, never in a URL); and, for each store they administer, lists its
// grants and invitations with their issuers and why a grant no longer
// counts. Like the back office it holds no rules of its own: every row and
// every button is a verb called as the person (delegate.ls/pair/rm,
// store.ls, grant.ls, invite.ls), so it shows exactly what the CLI would.

import (
	"context"
	"encoding/json"
	"fmt"
	"html/template"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

func (s *Door) agentsRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /agents", s.agentsPage)
	m.HandleFunc("POST /agents/pair", s.agentsPairForm)
	m.HandleFunc("POST /agents/revoke", s.agentsRevokeForm)
}

// call runs a verb as p and decodes its result into out.
func (s *Door) call(ctx context.Context, p access.Principal, verb string, args verbs.Args, out any) error {
	res, err := s.Verbs.Call(ctx, p, verb, args)
	if err != nil {
		return err
	}
	raw, err := json.Marshal(res)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, out)
}

// agentRow is a delegate as the page shows it.
type agentRow struct {
	identity.DelegateRow
	Indent  int
	Live    bool
	Holding string // what holds it, in words
	Where   string
	Level   string
	Budget  string
	Claims  string
	Expires string
	Used    string
}

type storeAccess struct {
	ID      string
	Level   string
	Grants  []sysdb.Grant
	Invites []inviteRow
	Problem string
}

type inviteRow struct {
	sysdb.Invite
	Standing string
	Expires  string
}

// when formats a time in ms; "" for none.
func when(ms *int64, none string) string {
	if ms == nil || *ms == 0 {
		return none
	}
	return time.UnixMilli(*ms).UTC().Format("2006-01-02 15:04 UTC")
}

func agentRowOf(d identity.DelegateRow, now int64) agentRow {
	r := agentRow{DelegateRow: d, Indent: d.Depth * 18, Live: d.Live(now)}
	switch d.Holder {
	case "pairing":
		if d.PairExpiresAt != nil && now < *d.PairExpiresAt {
			r.Holding = "pairing code, until " + when(d.PairExpiresAt, "")
		} else {
			r.Holding = "pairing code, expired unused"
			r.Live = false
		}
	case "app":
		r.Holding = "app " + d.Module // a trust delegate
	default:
		r.Holding = d.Holder
	}
	r.Where = "any store"
	if d.Stores != nil {
		r.Where = strings.Join(d.Stores, ", ")
	}
	r.Level = d.MaxLevel
	if d.MaxLevel == "owner" {
		r.Level = "no cap"
	}
	r.Budget = "—"
	if d.Budget >= 0 {
		r.Budget = fmt.Sprintf("%d of %d", d.Spent, d.Budget)
	} else if d.Spent > 0 {
		r.Budget = fmt.Sprintf("%d (no cap)", d.Spent)
	}
	apps := make([]string, 0, len(d.Claims))
	for app := range d.Claims {
		apps = append(apps, app)
	}
	sort.Strings(apps)
	parts := []string{}
	for _, app := range apps {
		raw, _ := json.Marshal(d.Claims[app])
		c := string(raw)
		if len(c) > 120 {
			c = c[:120] + "…"
		}
		parts = append(parts, app+": "+c)
	}
	r.Claims = strings.Join(parts, "; ")
	r.Expires = when(d.ExpiresAt, "never")
	r.Used = when(d.LastUsedAt, "never")
	if d.RevokedAt != nil {
		r.Live = false
	}
	return r
}

func (s *Door) agentsData(ctx context.Context, p access.Principal, sess *identity.Session) map[string]any {
	now := time.Now().UnixMilli()
	data := map[string]any{"CSRF": sess.CSRF, "Who": p.Subject().Person.Name, "Email": p.Subject().Person.Email,
		"Role": p.Subject().Person.Role, "Server": s.Cfg.MainURL()}
	var rows []identity.DelegateRow
	if err := s.call(ctx, p, "delegate.ls", verbs.Args{"tree": true}, &rows); err != nil {
		data["Problem"] = verbs.AsError(err).Message
	}
	list := make([]agentRow, 0, len(rows))
	for _, d := range rows {
		list = append(list, agentRowOf(d, now))
	}
	data["Delegates"] = list
	var stores []struct {
		ID    string `json:"id"`
		Level string `json:"level"`
	}
	_ = s.call(ctx, p, "store.ls", nil, &stores)
	admin := []storeAccess{}
	for _, st := range stores {
		if st.Level != "admin" && st.Level != "owner" {
			continue
		}
		sa := storeAccess{ID: st.ID, Level: st.Level}
		if err := s.call(ctx, p, "grant.ls", verbs.Args{"store": st.ID}, &sa.Grants); err != nil {
			sa.Problem = verbs.AsError(err).Message
		}
		var invites []sysdb.Invite
		_ = s.call(ctx, p, "invite.ls", verbs.Args{"store": st.ID}, &invites)
		for _, inv := range invites {
			ir := inviteRow{Invite: inv, Standing: "open", Expires: when(&inv.ExpiresAt, "never")}
			switch {
			case inv.RevokedAt != 0:
				ir.Standing = "revoked"
			case inv.ExpiresAt != 0 && inv.ExpiresAt <= now:
				ir.Standing = "expired"
			case inv.MaxUses != 0 && inv.Used >= inv.MaxUses:
				ir.Standing = "used up"
			}
			sa.Invites = append(sa.Invites, ir)
		}
		admin = append(admin, sa)
	}
	data["Stores"] = admin
	data["Levels"] = []string{"view", "interact", "admin", "owner"}
	return data
}

// agentsPerson is the signed-in person, or a redirect to sign in.
func (s *Door) agentsPerson(w http.ResponseWriter, r *http.Request) (access.Principal, *identity.Session, bool) {
	p, sess, _ := s.Web.Principal(r)
	if !p.IsSession() || p.Subject().Person == nil {
		http.Redirect(w, r, "/auth/login?return="+url.QueryEscape("/agents"), http.StatusSeeOther)
		return p, nil, false
	}
	return p.Via("account"), sess, true
}

func (s *Door) agentsPage(w http.ResponseWriter, r *http.Request) {
	p, sess, ok := s.agentsPerson(w, r)
	if !ok {
		return
	}
	data := s.agentsData(r.Context(), p, sess)
	if msg := r.URL.Query().Get("done"); msg != "" {
		data["Done"] = msg
	}
	if msg := r.URL.Query().Get("problem"); msg != "" {
		data["Problem"] = msg
	}
	writeAgents(w, 200, data)
}

// agentsForm checks the form's CSRF token.
func (s *Door) agentsForm(w http.ResponseWriter, r *http.Request) (access.Principal, *identity.Session, bool) {
	p, sess, ok := s.agentsPerson(w, r)
	if !ok {
		return p, nil, false
	}
	if err := r.ParseForm(); err != nil || r.PostForm.Get("csrf") != sess.CSRF {
		http.Error(w, "bad form", http.StatusForbidden)
		return p, nil, false
	}
	return p, sess, true
}

func (s *Door) agentsRevokeForm(w http.ResponseWriter, r *http.Request) {
	p, _, ok := s.agentsForm(w, r)
	if !ok {
		return
	}
	var out struct {
		Revoked []string `json:"revoked"`
	}
	if err := s.call(r.Context(), p, "delegate.rm", verbs.Args{"id": r.PostForm.Get("id")}, &out); err != nil {
		http.Redirect(w, r, "/agents?problem="+url.QueryEscape(verbs.AsError(err).Message), http.StatusSeeOther)
		return
	}
	msg := "Revoked " + strings.Join(out.Revoked, ", ") + "."
	http.Redirect(w, r, "/agents?done="+url.QueryEscape(msg), http.StatusSeeOther)
}

// agentsPairForm pairs an agent and answers with the page and the code,
// shown once.
func (s *Door) agentsPairForm(w http.ResponseWriter, r *http.Request) {
	p, sess, ok := s.agentsForm(w, r)
	if !ok {
		return
	}
	f := r.PostForm
	args := verbs.Args{"name": f.Get("name"), "level": f.Get("level"), "effects": f.Get("effects")}
	if st := strings.TrimSpace(f.Get("store")); st != "" {
		args["store"] = st
	}
	if h, err := strconv.ParseInt(strings.TrimSpace(f.Get("hours")), 10, 64); err == nil {
		args["hours"] = h
	}
	if b, err := strconv.ParseInt(strings.TrimSpace(f.Get("budget")), 10, 64); err == nil {
		args["budget"] = b
	}
	var out struct {
		Info          identity.DelegateRow `json:"info"`
		Code          string               `json:"code"`
		CodeExpiresAt int64                `json:"codeExpiresAt"`
	}
	status := 200
	var paired map[string]any
	err := s.call(r.Context(), p, "delegate.pair", args, &out)
	if err == nil {
		paired = map[string]any{"Code": out.Code, "Name": out.Info.Name, "Until": when(&out.CodeExpiresAt, "")}
	}
	data := s.agentsData(r.Context(), p, sess)
	if err != nil {
		e := verbs.AsError(err)
		status, data["Problem"] = e.Status(), e.Message
		data["Form"] = f
	}
	data["Paired"] = paired
	writeAgents(w, status, data)
}

func writeAgents(w http.ResponseWriter, status int, data map[string]any) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
	w.WriteHeader(status)
	_ = agentsTmpl.Execute(w, data)
}

var agentsTmpl = template.Must(template.New("agents").Parse(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>People and agents · slop</title>
<style>body{font:14px/1.5 Arial,sans-serif;color:#1a1a1a;margin:0;padding:24px;max-width:1200px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 8px;border-bottom:1px solid #d6d6d6;padding-bottom:4px}h3{font-size:14px;margin:18px 0 6px}
.dim{color:#737373}.err{color:#e2001a}.ok{color:#1a7f37}table{border-collapse:collapse;width:100%;margin:6px 0}
th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #eee;vertical-align:top}th{font-weight:600;font-size:12px;color:#737373}
tr.dead td{color:#a3a3a3}td.mono,.mono{font-family:ui-monospace,monospace;font-size:12px}
form.inline{display:inline;margin:0}button{padding:4px 10px;border:1px solid #1a1a1a;background:#fff;font:inherit;cursor:pointer}
button.go{background:#1a1a1a;color:#fff}fieldset{border:1px solid #d6d6d6;padding:12px 16px;margin:0}
label{display:inline-block;margin:0 14px 8px 0;font-size:12px;color:#737373}label input,label select{display:block;margin-top:2px;padding:5px 6px;border:1px solid #d6d6d6;font:inherit;color:#1a1a1a}
.code{border:2px solid #1a1a1a;padding:12px 16px;margin:12px 0}.code b{font:600 22px monospace;letter-spacing:2px}</style>
<h1>People and agents</h1>
<p class="dim">Signed in as <b>{{.Who}}</b> {{.Email}} ({{.Role}}). Every delegate below acts as you, within its limits. Changes apps asked to make for you from the CLI wait for you under <a href="/confirm">Confirmations</a>.</p>
{{if .Done}}<p class="ok" role="status">{{.Done}}</p>{{end}}
{{if .Problem}}<p class="err" role="alert">{{.Problem}}</p>{{end}}
{{with .Paired}}<div class="code" role="status"><p>Give this code to the agent <b>{{.Name}}</b>: <b>{{.Code}}</b></p>
<p class="dim">It works once, until {{.Until}}. On the agent's machine: <span class="mono">slop auth pair {{.Code}} --server {{$.Server}}</span>, or POST <span class="mono">{"code": "{{.Code}}"}</span> to <span class="mono">{{$.Server}}/auth/pair</span>.</p></div>{{end}}

<h2>Your delegates</h2>
<table aria-label="Your delegates"><tr><th>Name</th><th>Held by</th><th>Stores</th><th>Level</th><th>Effects</th><th>Admin</th><th>Expires</th><th>Budget (spent of total)</th><th>Claims</th><th>Last used</th><th></th></tr>
{{range .Delegates}}<tr{{if not .Live}} class="dead"{{end}}>
<td><span style="padding-left:{{.Indent}}px">{{if .Indent}}└ {{end}}<b>{{.Name}}</b></span><br><span class="mono dim">{{.ID}}</span>{{if .App}}<br><span class="dim">paired through {{.App}}</span>{{end}}</td>
<td>{{.Holding}}</td><td>{{.Where}}</td><td>{{.Level}}</td><td>{{.Effects}}</td><td>{{if .Admin}}yes{{else}}no{{end}}{{if .CanDelegate}}<br><span class="dim">can delegate</span>{{end}}</td>
<td>{{if .RevokedAt}}revoked{{else}}{{.Expires}}{{end}}</td><td>{{.Budget}}</td><td class="mono">{{.Claims}}</td><td>{{.Used}}</td>
<td>{{if .Live}}<form class="inline" method="post" action="/agents/revoke"><input type="hidden" name="csrf" value="{{$.CSRF}}"><input type="hidden" name="id" value="{{.ID}}"><button aria-label="Revoke {{.Name}}">Revoke</button></form>{{end}}</td></tr>
{{else}}<tr><td colspan="11" class="dim">No delegates yet: slop auth login makes one for the CLI.</td></tr>{{end}}</table>
<p class="dim">Revoking a delegate revokes every delegate made from it.</p>

<h2>Pair an agent</h2>
<form method="post" action="/agents/pair"><fieldset><input type="hidden" name="csrf" value="{{.CSRF}}">
<label>Name<input name="name" required maxlength="80" value="{{with .Form}}{{.Get "name"}}{{end}}"></label>
<label>Stores (comma-separated; empty: any)<input name="store" value="{{with .Form}}{{.Get "store"}}{{end}}"></label>
<label>Level at most<select name="level">{{range .Levels}}<option{{if eq . "interact"}} selected{{end}}>{{.}}</option>{{end}}</select></label>
<label>Effects<select name="effects"><option>read</option><option selected>write</option></select></label>
<label>Hours<input name="hours" type="number" min="1" value="24"></label>
<label>Budget (model tokens; empty: no cap)<input name="budget" type="number" min="0"></label>
<button class="go">Pair</button></fieldset></form>
<p class="dim">The agent gets a code to exchange once, within ten minutes, for its own secret; you never see the secret.</p>

{{if .Stores}}<h2>Stores you administer</h2>
{{range .Stores}}<h3>{{.ID}} <span class="dim">({{.Level}})</span></h3>
{{if .Problem}}<p class="err">{{.Problem}}</p>{{end}}
<table aria-label="Grants on {{.ID}}"><tr><th>Subject</th><th>Level</th><th>Via</th><th>Issuer</th><th>Counts</th></tr>
{{range .Grants}}<tr{{if .Inactive}} class="dead"{{end}}><td class="mono">{{.Subject}}</td><td>{{.Level}}</td><td class="mono">{{.Via}}</td><td class="mono">{{.Issuer}}</td><td>{{if .Inactive}}no: {{.Inactive}}{{else}}yes{{end}}</td></tr>
{{else}}<tr><td colspan="5" class="dim">No grants.</td></tr>{{end}}</table>
<table aria-label="Invitations to {{.ID}}"><tr><th>Invitation</th><th>Level</th><th>Issuer</th><th>For</th><th>Used</th><th>Grants standing</th><th>Expires</th><th>State</th></tr>
{{range .Invites}}<tr{{if ne .Standing "open"}} class="dead"{{end}}><td class="mono">{{.ID}}</td><td>{{.Level}}</td><td class="mono">{{.Issuer}}</td><td>{{.Email}}</td><td>{{.Used}}{{if .MaxUses}} of {{.MaxUses}}{{end}}</td><td>{{.Uses}}</td><td>{{.Expires}}</td><td>{{.Standing}}</td></tr>
{{else}}<tr><td colspan="8" class="dim">No invitations.</td></tr>{{end}}</table>
{{end}}{{end}}
</html>`))
