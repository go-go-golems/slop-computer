package auth

// The confirmation page (SLOP3-027 G3b): /confirm/<id> on the main host.
// An app's actor that asks the platform to change something for a person
// (a grant, a mount, a pairing) gets confirmation_required until that
// person allows it. In the app's page the shell asks; a call made from the
// CLI or MCP comes with a delegate, which may not allow anything
// (confirm.approve is for a session), so its error points here: the
// person opens the link in the browser they are signed in with, reads what
// the app asks, and allows it with a form (CSRF-checked) that calls
// confirm.approve as them. The CLI then repeats the call. /confirm lists
// what waits for the person.

import (
	"html/template"
	"net/http"
	"net/url"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

func (s *Door) confirmRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /confirm", s.confirmList)
	m.HandleFunc("GET /confirm/{id}", s.confirmPage)
	m.HandleFunc("POST /confirm/{id}", s.confirmForm)
}

// confirmPerson is the signed-in person in a session, or a redirect to
// sign in and come back to path.
func (s *Door) confirmPerson(w http.ResponseWriter, r *http.Request, path string) (string, string, bool) {
	p, sess, _ := s.Web.Principal(r)
	if !p.IsSession() || p.Subject().Person == nil || sess == nil {
		http.Redirect(w, r, "/auth/login?return="+url.QueryEscape(path), http.StatusSeeOther)
		return "", "", false
	}
	return p.ID(), sess.CSRF, true
}

type confirmRow struct {
	verbs.Confirmation
	Until string
}

func rowOf(c verbs.Confirmation) confirmRow {
	return confirmRow{Confirmation: c, Until: time.UnixMilli(c.Expires).Format("15:04:05")}
}

func (s *Door) confirmList(w http.ResponseWriter, r *http.Request) {
	person, _, ok := s.confirmPerson(w, r, "/confirm")
	if !ok {
		return
	}
	var rows []confirmRow
	if s.Confirm != nil {
		for _, c := range s.Confirm.Pending(person) {
			rows = append(rows, rowOf(c))
		}
	}
	writeConfirm(w, 200, map[string]any{"List": true, "Rows": rows})
}

func (s *Door) confirmPage(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	person, csrf, ok := s.confirmPerson(w, r, "/confirm/"+id)
	if !ok {
		return
	}
	data := map[string]any{"CSRF": csrf, "ID": id}
	c, found := (*verbs.Confirmation)(nil), false
	if s.Confirm != nil {
		c, found = s.Confirm.Get(id, person)
	}
	if !found {
		data["Problem"] = "No confirmation " + id + " waits for you: it was never yours, or it expired (they last two minutes). Make the call again for a new one."
		writeConfirm(w, 404, data)
		return
	}
	data["C"] = rowOf(*c)
	writeConfirm(w, 200, data)
}

func (s *Door) confirmForm(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	_, csrf, ok := s.confirmPerson(w, r, "/confirm/"+id)
	if !ok {
		return
	}
	if err := r.ParseForm(); err != nil || r.PostForm.Get("csrf") != csrf {
		http.Error(w, "bad form", http.StatusForbidden)
		return
	}
	data := map[string]any{"CSRF": csrf, "ID": id}
	if r.PostForm.Get("decision") != "allow" {
		data["Done"] = "Not allowed. The app's call will keep failing with confirmation_required until you allow it; nothing was changed."
		writeConfirm(w, 200, data)
		return
	}
	p, _, _ := s.Web.Principal(r)
	var out verbs.Confirmation
	if err := s.call(r.Context(), p.Via("account"), "confirm.approve", verbs.Args{"id": id}, &out); err != nil {
		e := verbs.AsError(err)
		data["Problem"] = e.Message
		writeConfirm(w, e.Status(), data)
		return
	}
	data["C"] = rowOf(out)
	data["Done"] = "Allowed. Repeat the call within two minutes (the same call, from where you made it): it goes through once this approval holds."
	writeConfirm(w, 200, data)
}

func writeConfirm(w http.ResponseWriter, status int, data map[string]any) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
	w.WriteHeader(status)
	_ = confirmTmpl.Execute(w, data)
}

var confirmTmpl = template.Must(template.New("confirm").Parse(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Allow a change · slop</title>
<style>body{font:15px/1.5 Arial,sans-serif;color:#1a1a1a;margin:0;padding:24px;max-width:720px}
h1{font-size:20px;margin:0 0 12px}.dim{color:#737373}.err{color:#e2001a}.ok{color:#1a7f37}
.box{border:1px solid #d6d6d6;padding:14px 18px;margin:12px 0}.mono{font-family:ui-monospace,monospace;font-size:13px;overflow-wrap:anywhere}
button{padding:6px 14px;border:1px solid #1a1a1a;background:#fff;font:inherit;cursor:pointer;margin-right:8px}button.go{background:#1a1a1a;color:#fff}
table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top}</style>
{{if .List}}<h1>Waiting for you</h1>
<p class="dim">Changes apps asked to make for you, from calls made with a delegate (the CLI, MCP), which cannot allow them itself.</p>
<table aria-label="Confirmations waiting for you"><tr><th>App</th><th>Asks to</th><th>Until</th></tr>
{{range .Rows}}<tr><td>{{.Title}}</td><td><a href="/confirm/{{.ID}}">{{.Summary}}</a></td><td>{{.Until}}</td></tr>
{{else}}<tr><td colspan="3" class="dim">Nothing waits for you.</td></tr>{{end}}</table>
{{else}}<h1>Allow a change</h1>
{{if .Problem}}<p class="err" role="alert">{{.Problem}}</p>{{end}}
{{if .Done}}<p class="ok" role="status">{{.Done}}</p>{{end}}
{{with .C}}<div class="box"><p><b>{{.Title}}</b> asks to:</p><p class="mono">{{.Summary}}</p>
<p class="dim">Confirmation <span class="mono">{{.ID}}</span> · {{if .Approved}}allowed, until {{.Until}}{{else}}waits until {{.Until}}{{end}}. slop wrote this description from the call, not the app.</p></div>
{{if not .Approved}}{{if not $.Done}}<form method="post" action="/confirm/{{.ID}}"><input type="hidden" name="csrf" value="{{$.CSRF}}">
<button class="go" name="decision" value="allow">Allow</button><button name="decision" value="decline">Do not allow</button></form>
<p class="dim">Allow it only if you made this call, or asked an agent to.</p>{{end}}{{end}}{{end}}
<p class="dim"><a href="/confirm">Everything waiting for you</a> · <a href="/agents">People and agents</a></p>{{end}}
</html>`))
