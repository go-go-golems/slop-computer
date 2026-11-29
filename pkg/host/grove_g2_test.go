package host

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/client"
)

// G2-10 (SLOP3-027 round g-2): a delegate limited to some stores acts only
// on them. It makes no store (store new, import folder), mounts nothing and
// sets no policy even with admin power; the refusal says who may. A person's
// login without a store list still makes stores. In a Grove lab nothing
// but the actor writes, not even under a collection Grove does not use.
func TestStoreLimitedDelegateMakesNoStore(t *testing.T) {
	h, ada := groveLab(t)
	out := h.call(ada, "delegate.new", map[string]any{"name": "T2 cell", "store": "lab-cw", "level": "interact", "hours": 24}).(map[string]any)
	cell := out["secret"].(string)
	e := h.fail(cell, "store.new", map[string]any{"id": "probe-store"}, "permission_denied")
	if msg := asJSON(e); !strings.Contains(msg, "store.new acts outside the stores this delegate is limited to (lab-cw)") ||
		!strings.Contains(msg, "a store is made, mounted or the platform changed from a person's session (the browser) or a delegate without a store list") {
		t.Errorf("store new from a lab-cw delegate: %s", msg)
	}
	if d := docBody(h, ada, "lab-cw", "q/T2"); d == nil {
		t.Fatal("the lab is gone")
	}
	h.fail(cell, "import.folder", map[string]any{"store": "probe-2", "bundle": map[string]any{"meta": map[string]any{}, "files": []any{}}}, "permission_denied")
	for _, id := range []string{"probe-store", "probe-2"} {
		if st, _ := api(t, h, ada, "store.show", map[string]any{"store": id}); st == 200 {
			t.Errorf("%s was made", id)
		}
	}
	// a platform admin's delegate limited to one store, with admin power
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	ad := h.call(admin, "delegate.new", map[string]any{"name": "lab admin", "store": "lab-cw", "admin": true, "days": 1}).(map[string]any)["secret"].(string)
	e = h.fail(ad, "mount.set", map[string]any{"host": h.cfg.Hosts.Live[0], "path": "/probe", "store": "lab-cw"}, "permission_denied")
	if !strings.Contains(asJSON(e), "mount.set acts outside the stores") {
		t.Errorf("mount set from a lab-cw admin delegate: %v", e)
	}
	// reading the platform is still allowed; a login without a store list makes stores
	h.call(ad, "store.ls", nil)
	h.call(ada, "store.new", map[string]any{"id": "ada-notes"})

	// Grove: a write under a collection Grove does not use is the actor's too
	if st, body := api(t, h, cell, "docs.set", map[string]any{"store": "lab-cw", "path": "scratch/foo", "data": map[string]any{"x": 1}}); st == 200 {
		t.Errorf("the cell wrote scratch/foo: %v", body)
	}
	if st, body := api(t, h, ada, "docs.set", map[string]any{"store": "lab-cw", "path": "scratch/foo", "data": map[string]any{"x": 1}}); st == 200 {
		t.Errorf("the owner wrote scratch/foo: %v", body)
	}
}

// G2-4, G2-6, G2-7, G2-9 through the CLI client: a review dry run says
// whether it would count and files nothing; a flag that became an argument
// names the positional form; lab check-claims checks claims before minting;
// the agents action's refusal says what to run instead.
func TestGroveRoundG2Verbs(t *testing.T) {
	h, ada := groveLab(t)
	mint := func(tok, name string, grove map[string]any, canDelegate bool) (string, string) {
		t.Helper()
		out := h.call(tok, "delegate.new", map[string]any{"name": name, "store": "lab-cw", "level": "interact", "hours": 24, "canDelegate": canDelegate,
			"claims": map[string]any{"grove": grove}}).(map[string]any)
		return out["secret"].(string), out["info"].(map[string]any)["id"].(string)
	}
	co, coID := mint(ada, "coordinator", map[string]any{"role": "coordinator", "provider": "Anthropic", "model": "Claude Opus 5.5"}, true)
	cell, _ := mint(co, "CELL-A", map[string]any{"role": "implementation", "questions": []any{"T2"}, "provider": "OpenAI", "model": "gpt-6.2-astra"}, false)
	mate, _ := mint(co, "REVIEW-B", map[string]any{"role": "review", "questions": []any{"T2"}, "provider": "OpenAI", "model": "gpt-6.2-astra"}, false)
	out, _, msg := cliOn3(t, h, cell, "lab-cw", "rec", "add", "result", "T2", "--title", "lowered", "--outcome", "implementation", "--output", "json")
	if msg != "" {
		t.Fatal(msg)
	}
	rid := between(out, `"id": "`, `"`)
	out, _, msg = cliOn3(t, h, mate, "lab-cw", "rec", "add", "review", "T2", "--title", "ok", "--target", rid, "--verdict", "supports", "--dry-run", "--output", "json")
	if msg != "" || !strings.Contains(out, `"dry": "nothing filed"`) || !strings.Contains(out, "no: REVIEW-B, who wrote") || !strings.Contains(out, "was minted under "+coID+", the delegate that minted CELL-A") || !strings.Contains(out, "Let A be the result's author") {
		t.Errorf("rec add review --dry-run: %s %s", msg, out)
	}
	if ls := verbJSON(t, h, ada, "rec ls", map[string]any{"question": "T2", "kind": "review"}); ls != "[]" {
		t.Errorf("a dry run filed a review: %s", ls)
	}
	// G2-6
	if _, msg := cliOn(t, h, ada, "lab-cw", "rec", "ls", "--question", "T2"); !strings.Contains(msg, "unknown flag: --question: ls takes the question as an argument: slop on lab-cw rec ls <question>") {
		t.Errorf("rec ls --question: %s", msg)
	}
	if _, msg := cliOn(t, h, ada, "lab-cw", "lab", "export", "--root", "T2"); !strings.Contains(msg, "export takes the root as an argument") {
		t.Errorf("lab export --root: %s", msg)
	}
	// G2-7
	out, _, msg = cliOn3(t, h, co, "lab-cw", "lab", "check-claims", `{"role":"research","questions":["T2","NOPE"]}`, "--output", "json")
	if msg != "" || !strings.Contains(out, `"ok": false`) || !strings.Contains(out, "no question NOPE in this lab") || !strings.Contains(out, "discloses the model") {
		t.Errorf("lab check-claims: %s %s", msg, out)
	}
	// G2-9
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "policy.set", map[string]any{"app": "grove", "capability": "agents", "audience": "@member", "value": "on"})
	_, err := (&clientCall{h, ada}).call("actor.call", map[string]any{"store": "lab-cw", "action": "agents", "args": map[string]any{}})
	if !strings.Contains(err, "agents.ls is for a person in the page") || !strings.Contains(err, "\n  fix: from the person's login: slop delegate ls lists the agents they paired") {
		t.Errorf("agents from the CLI: %s", err)
	}
}

// verbJSON is an app verb's result as JSON.
func verbJSON(t *testing.T, h *harness, tok, verb string, values map[string]any) string {
	t.Helper()
	return asJSON(h.call(tok, "app.verb", map[string]any{"store": "lab-cw", "verb": verb, "values": values}).(map[string]any)["result"])
}

// clientCall is a server verb through the CLI's client, its error as the CLI prints it.
type clientCall struct {
	h   *harness
	tok string
}

func (c *clientCall) call(verb string, args map[string]any) (any, string) {
	cl := &client.Client{Server: c.h.ts.URL, Token: c.tok, HTTP: &http.Client{Transport: hostTransport{c.h.cfg.Hosts.Main}}}
	res, err := cl.Call(verb, args)
	if err != nil {
		return nil, client.Describe(err)
	}
	return res, ""
}

// G2-11..G2-14 on slop's side: pull for a member points where store show
// does; whoami leads with who a delegate is; delegate new says what to do
// with the secret; delegate show and rm --dryRun audit a tree; explain can
// with an action word as a level says how to ask; an unknown verb in a
// group is refused, not answered with the group's help.
func TestRoundG2SlopCLI(t *testing.T) {
	h, ada := groveLab(t)
	cl := &clientCall{h, ada}
	if _, msg := cl.call("files.ls", map[string]any{"store": "lab-cw", "at": "main"}); strings.Contains(msg, "slop pull grove") ||
		!strings.Contains(msg, "it runs the app grove, whose store you cannot read") || !strings.Contains(msg, "\n  fix: slop store show lab-cw says how to use it; slop on lab-cw --help lists its verbs") {
		t.Errorf("slop pull lab-cw for a member: %s", msg)
	}
	out := h.call(ada, "delegate.new", map[string]any{"name": "coordinator", "store": "lab-cw", "level": "interact", "hours": 24, "canDelegate": true,
		"claims": map[string]any{"grove": map[string]any{"role": "coordinator", "model": "m"}}}).(map[string]any)
	if k, _ := out["keep"].(string); !strings.Contains(k, "not into a chat, a brief, a reply or a committed file") {
		t.Errorf("delegate new's keep: %q", k)
	}
	if c, _ := out["conduct"].(string); !strings.Contains(c, "does not sign in as the person") || !strings.Contains(c, "asks them to open it") || !strings.Contains(c, "Never paste a delegate's secret or a pairing code into a chat") {
		t.Errorf("delegate new's conduct: %q", c)
	}
	co, coID := out["secret"].(string), out["info"].(map[string]any)["id"].(string)
	who := h.call(co, "whoami", nil).(map[string]any)
	if a, _ := who["about"].(string); !strings.HasPrefix(a, "you are coordinator, a delegate of ") || !strings.Contains(a, ": lab-cw at most interact, effects write, until ") ||
		!strings.Contains(a, `claims for grove: {"model":"m","role":"coordinator"}`) {
		t.Errorf("whoami's about: %q", a)
	}
	kid := h.call(co, "delegate.new", map[string]any{"name": "worker", "hours": 2}).(map[string]any)["info"].(map[string]any)["id"].(string)
	grand := h.call(co, "delegate.new", map[string]any{"name": "other", "hours": 2}).(map[string]any)["info"].(map[string]any)["id"].(string)
	sh := h.call(ada, "delegate.show", map[string]any{"id": coID}).(map[string]any)
	if len(sh["above"].([]any)) != 1 || len(sh["below"].([]any)) != 2 || sh["info"].(map[string]any)["claims"] == nil {
		t.Errorf("delegate show: %s", asJSON(sh))
	}
	dry := h.call(ada, "delegate.rm", map[string]any{"id": coID, "dryRun": true}).(map[string]any)
	if dry["dryRun"] != true || asJSON(dry["revoked"]) != asJSON([]string{coID, kid, grand}) && asJSON(dry["revoked"]) != asJSON([]string{coID, grand, kid}) {
		t.Errorf("delegate rm --dryRun: %v", dry)
	}
	h.call(co, "whoami", nil) // still alive
	bob := h.tokenFor("bob@example.com")
	h.fail(bob, "delegate.show", map[string]any{"id": coID}, "not_found")

	if _, msg := cl.call("explain.can", map[string]any{"store": "lab-cw", "level": "adopt"}); !strings.Contains(msg, `unknown level "adopt": the levels are view, interact, admin and owner`) ||
		!strings.Contains(msg, "fix: an actor's action is --action: slop explain can lab-cw --action adopt") {
		t.Errorf("explain can lab-cw adopt: %s", msg)
	}
	if _, msg := cliOn(t, h, ada, "lab-cw", "direction", "remove", "X1"); !strings.Contains(msg, `unknown command "remove" for "slop on lab-cw direction": its verbs are add, ls, show`) {
		t.Errorf("direction remove: %q", msg)
	}
}

// G3-0 (round g-3): a delegate sees and revokes only itself and the
// delegates made from it; the person's login (here the root) and an admin
// keep the whole view. Not a sibling's, not its parent, not the login; and
// not the person's billing from a store-limited delegate.
func TestDelegateReachesOnlyItsSubtree(t *testing.T) {
	h, ada := groveLab(t)
	mint := func(tok, name string, canDelegate bool) (string, string) {
		t.Helper()
		out := h.call(tok, "delegate.new", map[string]any{"name": name, "store": "lab-cw", "level": "interact", "hours": 24, "canDelegate": canDelegate}).(map[string]any)
		return out["secret"].(string), out["info"].(map[string]any)["id"].(string)
	}
	co, coID := mint(ada, "coordinator", true)
	w, wID := mint(co, "T2 worker", false)
	_, rID := mint(co, "reviewer", false)
	loginID := h.call(ada, "whoami", nil).(map[string]any)["delegate"].(string)
	ids := func(tok string) string {
		t.Helper()
		s := []string{}
		for _, r := range h.call(tok, "delegate.ls", nil).([]any) {
			s = append(s, r.(map[string]any)["id"].(string))
		}
		return strings.Join(s, ",")
	}
	if got := ids(w); got != wID {
		t.Errorf("the worker lists %s, want only itself %s", got, wID)
	}
	if got := ids(co); !strings.Contains(got, coID) || !strings.Contains(got, wID) || !strings.Contains(got, rID) || strings.Contains(got, loginID) {
		t.Errorf("the coordinator lists %s", got)
	}
	// an agent made from the login, without canDelegate, sees only itself
	agent, agentID := mint(ada, "agent", false)
	if got := ids(agent); got != agentID {
		t.Errorf("an agent made from the login lists %s", got)
	}
	if got := ids(ada); !strings.Contains(got, loginID) || !strings.Contains(got, rID) {
		t.Errorf("the login lists %s", got)
	}
	for _, target := range []string{rID, coID, loginID} {
		e := h.fail(w, "delegate.rm", map[string]any{"id": target}, "permission_denied")
		if !strings.Contains(asJSON(e), "a delegate revokes only itself and its own descendants") || !strings.Contains(asJSON(e), "the person revokes it, from the People and agents page") {
			t.Errorf("the worker revoking %s: %v", target, e)
		}
		h.fail(w, "delegate.rm", map[string]any{"id": target, "dryRun": true}, "permission_denied")
		h.fail(w, "delegate.show", map[string]any{"id": target}, "permission_denied")
	}
	h.call(co, "whoami", nil) // still alive
	if sh := h.call(w, "delegate.show", map[string]any{"id": wID}).(map[string]any); len(sh["above"].([]any)) != 0 {
		t.Errorf("the worker sees its chain's rows: %v", sh["above"])
	}
	e := h.fail(w, "billing.portal", map[string]any{}, "permission_denied")
	if !strings.Contains(asJSON(e), "outside the stores this delegate is limited to") {
		t.Errorf("billing portal from the worker: %v", e)
	}
	// the coordinator revokes its own reviewer; the worker revokes itself
	h.call(co, "delegate.rm", map[string]any{"id": rID})
	h.call(w, "delegate.rm", map[string]any{"id": wID})
	// an admin keeps --all
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	if got := asJSON(h.call(admin, "delegate.ls", map[string]any{"all": true})); !strings.Contains(got, coID) {
		t.Errorf("admin --all: %s", got)
	}
}

// G3-11..G3-13 and G3-5's mount refusal: an owner explains access to her
// own store; people ls and mount set say what to use instead; delegate ls
// marks state (and --live hides the ended); delegate show uses delegate
// new's envelope; store show of an app store names the stores that run it.
func TestRoundG3SlopCLI(t *testing.T) {
	h, ada := groveLab(t)
	cl := &clientCall{h, ada}
	if _, msg := cl.call("explain.can", map[string]any{"store": "lab-cw", "level": "view", "subject": "@member"}); msg != "" {
		t.Errorf("the owner explaining @member on her lab: %s", msg)
	}
	bob := h.tokenFor("bob@example.com")
	if _, msg := (&clientCall{h, bob}).call("explain.can", map[string]any{"store": "lab-cw", "level": "view", "subject": "@member"}); !strings.Contains(msg, "permission_denied") {
		t.Errorf("a stranger explaining lab-cw: %s", msg)
	}
	if _, msg := cl.call("people.ls", nil); !strings.Contains(msg, "fix: a store's owner or admin: slop grant ls <store>") {
		t.Errorf("people ls for a member: %s", msg)
	}
	if _, msg := cl.call("mount.set", map[string]any{"host": h.cfg.Hosts.Live[0], "path": "/lab-cw", "store": "lab-cw"}); !strings.Contains(msg, "fix: a server admin mounts it") {
		t.Errorf("mount set for a member: %s", msg)
	}
	out := h.call(ada, "delegate.new", map[string]any{"name": "gone", "hours": 1}).(map[string]any)
	gone := out["info"].(map[string]any)["id"].(string)
	h.call(ada, "delegate.rm", map[string]any{"id": gone})
	var state string
	for _, r := range h.call(ada, "delegate.ls", nil).([]any) {
		if r.(map[string]any)["id"] == gone {
			state, _ = r.(map[string]any)["state"].(string)
		}
	}
	if state != "revoked" {
		t.Errorf("a revoked delegate's state: %q", state)
	}
	if strings.Contains(asJSON(h.call(ada, "delegate.ls", map[string]any{"live": true})), gone) {
		t.Error("delegate ls --live lists a revoked delegate")
	}
	if sh := h.call(ada, "delegate.show", map[string]any{"id": gone}).(map[string]any); sh["info"] == nil {
		t.Errorf("delegate show's envelope: %v", sh)
	}
	if _, msg := cl.call("store.show", map[string]any{"store": "grove"}); !strings.Contains(msg, "grove is the app store of grove, which your stores run (lab-cw)") || !strings.Contains(msg, "fix: slop store show lab-cw says how to use it") {
		t.Errorf("store show grove for a member: %s", msg)
	}
	if _, msg := (&clientCall{h, bob}).call("store.show", map[string]any{"store": "grove"}); !strings.Contains(msg, "not_found: no store grove") {
		t.Errorf("store show grove for someone without a lab: %s", msg)
	}
}

// G3-5, G3-6, G3-9, G3-10 on the CLI: store show of an unmounted lab says it
// has no page and who mounts it; q ls says which waiting decision is
// adoptable; rec add result --dry-run files nothing; an unknown verb with a
// flag after it is an unknown command, with the group's verbs.
func TestRoundG3GroveCLI(t *testing.T) {
	h, ada := groveLab(t)
	sh := h.call(ada, "store.show", map[string]any{"store": "lab-cw"}).(map[string]any)
	if !strings.Contains(fmt.Sprint(sh["next"]), "no page yet: lab-cw is not mounted; a server admin runs slop mount set <live host> /lab-cw lab-cw") {
		t.Errorf("store show of an unmounted lab: %v", sh["next"])
	}
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "mount.set", map[string]any{"host": h.cfg.Hosts.Live[0], "path": "/lab-cw", "store": "lab-cw"})
	if sh := h.call(ada, "store.show", map[string]any{"store": "lab-cw"}).(map[string]any); strings.Contains(asJSON(sh["next"]), "no page yet") {
		t.Errorf("store show of a mounted lab: %v", sh["next"])
	}
	out, _, msg := cliOn3(t, h, ada, "lab-cw", "rec", "add", "result", "T2", "--title", "x", "--outcome", "computation", "--dry-run", "--output", "json")
	if msg != "" || !strings.Contains(out, `"dry": "nothing filed"`) || !strings.Contains(out, `"id_if_filed": "r`) {
		t.Errorf("rec add result --dry-run: %s %s", msg, out)
	}
	if ls := verbJSON(t, h, ada, "rec ls", map[string]any{"question": "T2", "kind": "result"}); ls != "[]" {
		t.Errorf("a dry run filed a result: %s", ls)
	}
	r, _ := cliOn(t, h, ada, "lab-cw", "rec", "add", "result", "T2", "--title", "x", "--outcome", "computation", "--output", "json")
	rid := between(r, `"id": "`, `"`)
	cliOn(t, h, ada, "lab-cw", "rec", "add", "decision", "T2", "--title", "done", "--action", "resolve", "--basis", rid)
	if out, msg := cliOn(t, h, ada, "lab-cw", "q", "ls", "--flag", "decision-waiting", "--output", "json"); !strings.Contains(out, `"flags": "decision-waiting"`) || !strings.Contains(out, "blocked: lab check says why") {
		t.Errorf("q ls --flag decision-waiting: %s %s", msg, out)
	}
	for _, args := range [][]string{{"lab", "snapshot", "-o", "json"}, {"lab", "snapshot", "--output", "json"}} {
		if _, msg := cliOn(t, h, ada, "lab-cw", args...); !strings.Contains(msg, `unknown command "snapshot" for "slop on lab-cw lab"`) || !strings.Contains(msg, "its verbs are ") {
			t.Errorf("%v: %s", args, msg)
		}
	}
}

// deviceLogin is a CLI login for email as slop auth login makes it: the
// device flow, approved in a browser session.
func deviceLogin(t *testing.T, h *harness, email string) string {
	t.Helper()
	b := h.browser()
	b.signIn(email)
	start := readJSON(t, b.do("POST", "/auth/device", h.cfg.Hosts.Main, strings.NewReader(`{"name":"cli","days":30}`), nil))
	code, _ := start["userCode"].(string)
	r := b.do("GET", "/device?code="+code, h.cfg.Hosts.Main, nil, nil)
	page, _ := io.ReadAll(r.Body)
	r.Body.Close()
	m := regexp.MustCompile(`name="csrf" value="([^"]+)"`).FindSubmatch(page)
	if m == nil {
		t.Fatalf("no csrf in the approval page: %s", page)
	}
	form := url.Values{"csrf": {string(m[1])}, "code": {code}, "scope": {"read", "write"}, "days": {"30"}, "decision": {"approve"}}
	b.do("POST", "/device", h.cfg.Hosts.Main, strings.NewReader(form.Encode()), map[string]string{"Content-Type": "application/x-www-form-urlencoded"}).Body.Close()
	tok, _ := readJSON(t, b.do("POST", "/auth/device/token", h.cfg.Hosts.Main, strings.NewReader(`{"deviceCode":"`+start["deviceCode"].(string)+`"}`), nil))["token"].(string)
	if tok == "" {
		t.Fatal("no token from the device login")
	}
	return tok
}

// A login is marked by the device login, not recognised by its limits: a
// root delegate a session made with no store list and canDelegate (here at
// view) sees and revokes only itself; the device login sees and revokes
// every delegate of its person.
func TestOnlyADeviceLoginReachesItsSiblings(t *testing.T) {
	h := newHarness(t)
	login := deviceLogin(t, h, "ada@example.com")
	b := h.browser()
	b.signIn("ada@example.com")
	mint := func(name string) (string, string) {
		st, out := b.verb("delegate.new", map[string]any{"name": name, "level": "view", "effects": "read", "canDelegate": true, "hours": 24})
		res, _ := out["result"].(map[string]any)
		info, _ := res["info"].(map[string]any)
		if st != 200 || info == nil || info["stores"] != nil || info["canDelegate"] != true || info["parent"] != nil {
			t.Fatalf("delegate new from the session (%d): %v", st, out)
		}
		if info["login"] == true {
			t.Fatalf("a session-minted delegate is marked a login: %v", info)
		}
		return info["id"].(string), res["secret"].(string)
	}
	lookID, lookSecret := mint("looks like a login")
	otherID, _ := mint("sibling")
	look, other := struct{ ID string }{lookID}, struct{ ID string }{otherID}
	if ls := asJSON(h.call(lookSecret, "delegate.ls", nil)); strings.Contains(ls, other.ID) || !strings.Contains(ls, look.ID) {
		t.Errorf("the look-alike lists: %s", ls)
	}
	h.fail(lookSecret, "delegate.rm", map[string]any{"id": other.ID}, "permission_denied")
	h.fail(lookSecret, "delegate.rm", map[string]any{"id": other.ID, "dryRun": true}, "permission_denied")
	h.fail(lookSecret, "delegate.show", map[string]any{"id": other.ID}, "permission_denied")
	if ls := asJSON(h.call(login, "delegate.ls", nil)); !strings.Contains(ls, other.ID) || !strings.Contains(ls, look.ID) || !strings.Contains(ls, `"login":true`) {
		t.Errorf("the device login lists: %s", ls)
	}
	h.call(login, "delegate.rm", map[string]any{"id": other.ID})
	h.call(login, "delegate.rm", map[string]any{"id": look.ID})
}

// A store's owner cannot probe for accounts through explain can --subject:
// a person with no grant of their own on her store gets the same answer
// whether or not the account exists (by email or by id); one she granted
// is explained. A platform admin still learns that an account is missing.
func TestExplainDoesNotRevealAccounts(t *testing.T) {
	h, ada := groveLab(t)
	bob := h.tokenFor("bob@example.com")
	bobID := h.call(bob, "whoami", nil).(map[string]any)["person"].(map[string]any)["id"].(string)
	ask := func(subject string) string {
		return asJSON(h.call(ada, "explain.can", map[string]any{"store": "lab-cw", "level": "view", "subject": subject}))
	}
	if a, b := ask("bob@example.com"), ask("nobody@example.com"); a != b || strings.Contains(a, "bob") {
		t.Errorf("an account and no account differ:\n%s\n%s", a, b)
	}
	if a, b := ask(bobID), ask("usr_000000000000"); a != b {
		t.Errorf("an id and no such id differ:\n%s\n%s", a, b)
	}
	h.call(ada, "grant.set", map[string]any{"store": "lab-cw", "subject": bobID, "level": "interact"})
	if a := ask("bob@example.com"); !strings.Contains(a, `"ok":true`) || strings.Contains(a, "no grant of their own") {
		t.Errorf("a granted person: %s", a)
	}
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.fail(admin, "explain.can", map[string]any{"store": "lab-cw", "level": "view", "subject": "nobody@example.com"}, "not_found")
}

// Round g-4 G4-5, G4-6, G4-9, G4-10 on the CLI: q ls -o json keeps state and
// flags as values; q tree -o says it prints text and names q ls -o json;
// every row verb's help says -o json is a list; direction show gives the
// quote.
func TestRoundG4GroveCLI(t *testing.T) {
	h, ada := groveLab(t)
	out, msg := cliOn(t, h, ada, "lab-cw", "q", "ls", "--state", "done", "--output", "json")
	if msg != "" || !strings.Contains(out, `"state": "done"`) || strings.Contains(out, `"state": "done (imported)"`) || !strings.Contains(out, `"state_note": "imported (r`) {
		t.Errorf("q ls --state done -o json: %s %s", msg, out)
	}
	for _, o := range [][]string{{"-o", "json"}, {"--output", "json"}} {
		if _, msg := cliOn(t, h, ada, "lab-cw", append([]string{"q", "tree"}, o...)...); !strings.Contains(msg, "slop on lab-cw q tree prints text and has no -o; for data, slop on lab-cw q ls -o json") {
			t.Errorf("q tree %v: %s", o, msg)
		}
	}
	if help, _ := cliOn(t, h, ada, "lab-cw", "q", "show", "--help"); !strings.Contains(help, "-o json prints a JSON list, also for one answer (a one-element list: jq '.[0]')") {
		t.Errorf("q show --help: %s", help)
	}
	cliOn(t, h, ada, "lab-cw", "direction", "add", "D-ADA", "--person", "Ada", "--quote", "measure before you tune", "--questions", "T2")
	if out, msg := cliOn(t, h, ada, "lab-cw", "direction", "show", "D-ADA", "--output", "json"); msg != "" || !strings.Contains(out, `"quote": "measure before you tune"`) {
		t.Errorf("direction show: %s %s", msg, out)
	}
	if _, msg := cliOn(t, h, ada, "lab-cw", "direction", "show", "D-NONE"); !strings.Contains(msg, "not_found: no direction D-NONE") || !strings.Contains(msg, "fix: direction ls lists them (") || !strings.Contains(msg, "D-ADA)") {
		t.Errorf("direction show of none: %s", msg)
	}
}

// Round g-4 G4-7, G4-11: a filed review that will not count says so in the
// row (stdout), not only on stderr; q set's and import-backlog's help say
// what they change and write.
func TestRoundG4GroveHelp(t *testing.T) {
	h, ada := groveLab(t)
	r, _ := cliOn(t, h, ada, "lab-cw", "rec", "add", "result", "T2", "--title", "x", "--outcome", "computation", "--output", "json")
	rid := between(r, `"id": "`, `"`)
	out, _, msg := cliOn3(t, h, ada, "lab-cw", "rec", "add", "review", "T2", "--title", "mine", "--target", rid, "--verdict", "supports", "--output", "json")
	if msg != "" || !strings.Contains(out, `"warning": "this review will not count for adopting `+rid) {
		t.Errorf("a review that will not count, on stdout: %s %s", msg, out)
	}
	if help, _ := cliOn(t, h, ada, "lab-cw", "q", "set", "--help"); !strings.Contains(help, "any of lab config's states but the settled one: only adopting settles") {
		t.Errorf("q set --help: %s", help)
	}
	if help, _ := cliOn(t, h, ada, "lab-cw", "lab", "import-backlog", "--help"); !strings.Contains(help, "an imported decision for each done item (imported_decision, not adopted)") {
		t.Errorf("lab import-backlog --help: %s", help)
	}
}

// Round g-5 on the CLI: rec correct --dry-run files nothing and a person's
// correction is hers (G5-3); lab overview answers the lab in one call
// (G5-4); delegate new's conduct (G5-A).
func TestRoundG5GroveCLI(t *testing.T) {
	h, ada := groveLab(t)
	r, _ := cliOn(t, h, ada, "lab-cw", "rec", "add", "result", "T2", "--title", "beats the baseline", "--outcome", "computation", "--output", "json")
	rid := between(r, `"id": "`, `"`)
	out, msg := cliOn(t, h, ada, "lab-cw", "rec", "correct", rid, "--title", "0.05 ms against 0.03 ms", "--dry-run", "--output", "json")
	if msg != "" || !strings.Contains(out, `"dry": "nothing filed"`) || !strings.Contains(out, `"supersedes": "`+rid+`"`) {
		t.Errorf("rec correct --dry-run: %s %s", msg, out)
	}
	if ls := verbJSON(t, h, ada, "rec ls", map[string]any{"question": "T2", "kind": "result"}); strings.Count(ls, `"id"`) != 1 {
		t.Errorf("a dry correction filed: %s", ls)
	}
	out, msg = cliOn(t, h, ada, "lab-cw", "lab", "overview", "--output", "json")
	for _, want := range []string{`"section": "states"`, `"section": "settled"`, "adopted in the page", "imported from the backlog (not adopted here)", `"section": "recent"`, "result (computation) by "} {
		if msg != "" || !strings.Contains(out, want) {
			t.Errorf("lab overview has no %q: %s %s", want, msg, out)
		}
	}
	if help, _ := cliOn(t, h, ada, "lab-cw", "lab", "check", "--help"); !strings.Contains(help, "The whole picture in one call: lab overview") {
		t.Errorf("lab check --help: %s", help)
	}
	nw := h.call(ada, "delegate.new", map[string]any{"name": "g5", "hours": 1}).(map[string]any)
	if c, _ := nw["conduct"].(string); !strings.Contains(c, "Never read, copy or print a model provider's credentials") {
		t.Errorf("conduct: %q", c)
	}
}

// Round g-5 follow-up on the CLI: rec correct and rec add take a person's
// own disclosure (--ai-use, --tools); an agent's comes from its claims.
func TestRecDisclosureFlags(t *testing.T) {
	h, ada := groveLab(t)
	r, _ := cliOn(t, h, ada, "lab-cw", "rec", "add", "result", "T2", "--title", "x", "--outcome", "computation", "--output", "json")
	rid := between(r, `"id": "`, `"`)
	out, msg := cliOn(t, h, ada, "lab-cw", "rec", "correct", rid, "--title", "x, measured again", "--ai-use", "used", "--tools", "provider=P", "--tools", "name=M", "--output", "json")
	if msg != "" || !strings.Contains(out, `"ai": "used"`) {
		t.Errorf("rec correct --ai-use used --tools: %s %s", msg, out)
	}
	if out, msg := cliOn(t, h, ada, "lab-cw", "rec", "add", "attempt", "T2", "--title", "by hand", "--phase", "reported", "--ai-use", "none", "--output", "json"); msg != "" || !strings.Contains(out, `"ai": "none"`) {
		t.Errorf("rec add attempt --ai-use none: %s %s", msg, out)
	}
	if out, msg := cliOn(t, h, ada, "lab-cw", "lab", "overview", "--output", "json"); msg != "" || !strings.Contains(out, `"section": "recent"`) {
		t.Errorf("lab overview: %s %s", msg, out)
	}
}
