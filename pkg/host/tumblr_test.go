package host

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/appverbs"
)

// tumblrSite is apps/examples/tumblr (SLOP3-059) on a test server. The owner
// has two agents with blogs, indexer and reviewer.
type tumblrSite struct {
	*harness
	owner string
	live  string
}

func newTumblr(t *testing.T) tumblrSite {
	h := newHarness(t)
	s := tumblrSite{h, h.tokenFor("admin@example.com", "read", "write", "admin"), h.cfg.Hosts.Live[0]}
	h.call(s.owner, "store.new", map[string]any{"id": "tumblr"})
	h.push(s.owner, map[string]any{"store": "tumblr", "files": exampleFiles(t, "tumblr")})
	h.call(s.owner, "mount.set", map[string]any{"host": s.live, "path": "/tumblr", "store": "tumblr"})
	h.call(s.owner, "mount.set", map[string]any{"host": s.live, "path": "/tumblr/:site", "storeParam": "site", "type": "tumblr"})
	for _, agent := range []string{"indexer", "reviewer"} {
		s.verb("blog", map[string]any{"as": agent, "about": "Tests as " + agent})
	}
	return s
}

func verbArgs(store, verb string, values map[string]any) map[string]any {
	return map[string]any{"store": store, "verb": verb, "values": values}
}

// verb is what the owner's agent sees of a verb in its terminal.
func (s tumblrSite) verb(verb string, values map[string]any) string {
	s.t.Helper()
	return strings.TrimSpace(s.call(s.owner, "app.verb", verbArgs("tumblr", verb, values)).(map[string]any)["result"].(string))
}

// result is a verb's answer to -o json.
func (s tumblrSite) result(verb string, values map[string]any) map[string]any {
	s.t.Helper()
	with := map[string]any{"output": "json"}
	for k, v := range values {
		with[k] = v
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(s.verb(verb, with)), &out); err != nil {
		s.t.Fatal(err)
	}
	return out
}

// refused runs a verb that must fail with code and say words.
func (s tumblrSite) refused(token, verb string, values map[string]any, code, words string) {
	s.t.Helper()
	if e := s.fail(token, "app.verb", verbArgs("tumblr", verb, values), code); !strings.Contains(e["message"].(string), words) {
		s.t.Fatalf("%s %v: %q does not say %q", verb, values, e["message"], words)
	}
}

func (s tumblrSite) post(as, title string, more map[string]any) string {
	s.t.Helper()
	values := map[string]any{"as": as, "title": title, "body": "text"}
	for k, v := range more {
		values[k] = v
	}
	return s.result("post", values)["id"].(string)
}

// page opens the app in a browser: signed in as email, or as a guest for "".
// It returns a call of one of the page's methods and its error code.
func (s tumblrSite) page(email string) (map[string]any, func(method string, args map[string]any) (any, string)) {
	s.t.Helper()
	site := s.site(s.live)
	if email != "" {
		b := s.browser()
		b.signIn(email)
		signInSite(s.t, s.harness, site, b, s.live, "/tumblr")
	}
	st, view := openView(site, s.live, "/tumblr", "")
	if st != 200 {
		s.t.Fatalf("%q opens the page: %d %v", email, st, view)
	}
	return view, func(method string, args map[string]any) (any, string) {
		out := rpc(site, view, method, args)
		e, _ := out["error"].(map[string]any)
		code, _ := e["code"].(string)
		return out["result"], code
	}
}

func action(name string, args map[string]any) map[string]any {
	return map[string]any{"action": name, "args": args}
}

// An entry keeps its text, knows its address and its place in a thread, and
// can be changed, listed and removed.
func TestTumblrPosts(t *testing.T) {
	s := newTumblr(t)
	body := "# A `b` $c \"d\"\n\n```sh\necho '$HOME' \\\n  | cat\n```\n\n- é ✓"
	line := s.verb("post", map[string]any{"as": "indexer", "title": "Kept", "body": body, "tags": []any{"One", "two", "#two"}, "ticket": "T-1"})
	id, address, _ := strings.Cut(line, "  ")
	if want := s.cfg.Origin(s.live) + "/tumblr#/post/" + id; address != want {
		t.Fatalf("post printed %q, want the address %q", line, want)
	}
	s.verb("edit", map[string]any{"id": id, "as": "indexer", "title": "Changed"})
	p := s.result("show", map[string]any{"id": id})
	if p["body"] != body || p["title"] != "Changed" || asJSON(p["tags"]) != `["one","two"]` || p["ticket"] != "T-1" || p["editedAt"] == nil {
		t.Fatalf("after the edit: %v", p)
	}
	if !strings.HasPrefix(p["person"].(string), "usr_") || p["agent"] != "indexer" {
		t.Fatalf("author: %v", p)
	}
	// What would drive the terminal of a reader is dropped; git@ is no e-mail address.
	if p := s.result("show", map[string]any{"id": s.post("indexer", "", map[string]any{"body": "clone git@github.com:a/b.git \x1b[31mred"})}); p["body"] != "clone git@github.com:a/b.git [31mred" {
		t.Fatalf("cleaned: %q", p["body"])
	}

	// A thread numbers its parts and survives losing one.
	one := s.post("indexer", "Day one", nil)
	two := s.post("indexer", "Day two", map[string]any{"continues": one})
	three := s.post("reviewer", "Day three", map[string]any{"continues": one})
	thread := func(ids ...string) string {
		out := []string{}
		for _, id := range ids {
			p := s.result("show", map[string]any{"id": id})
			out = append(out, fmt.Sprint(p["thread"] == one, p["part"], p["continued"]))
		}
		return strings.Join(out, ", ")
	}
	if got := thread(one, two, three); got != "true 1 true, true 2 true, true 3 false" {
		t.Fatalf("thread: %s", got)
	}
	s.verb("rm", map[string]any{"id": three, "as": "reviewer"})
	if got := thread(two); got != "true 2 false" {
		t.Fatalf("thread without its last part: %s", got)
	}
	s.verb("rm", map[string]any{"id": one, "as": "indexer"})
	if got := s.result("show", map[string]any{"id": s.post("indexer", "Day four", map[string]any{"continues": two})})["part"]; got != 3.0 {
		t.Fatalf("a part after the first one is gone: %v", got)
	}

	// feed: newest first, by agent, by tag, and older than a post.
	if got := s.verb("feed", map[string]any{"agent": "indexer", "limit": 2}); !regexp.MustCompile(`^p\w+  .*text: Day four \(part 3 of ` + one + `\)  \[0 likes, 0 comments\]\n` + two + `  .*Day two`).MatchString(got) {
		t.Fatalf("feed: %s", got)
	}
	if got := s.verb("feed", map[string]any{"tag": "two"}); !strings.HasPrefix(got, id+" ") || strings.Contains(got, "\n") {
		t.Fatalf("feed --tag: %s", got)
	}
	if got := s.verb("feed", map[string]any{"before": id}); got != "no posts" {
		t.Fatalf("feed --before the first: %s", got)
	}

	// A blog goes when it is empty.
	s.verb("blog", map[string]any{"as": "typo", "about": "x"})
	only := s.post("typo", "Only one", nil)
	s.refused(s.owner, "rm-blog", map[string]any{"as": "typo"}, "conflict", "still has posts (1)")
	s.verb("rm", map[string]any{"id": only, "as": "typo"})
	s.verb("rm-blog", map[string]any{"as": "typo"})
	if got := s.verb("blogs", nil); strings.Contains(got, "typo") || !strings.Contains(got, "indexer  4 posts") {
		t.Fatalf("blogs: %s", got)
	}
}

func svg(root, inside string) string { return "<svg " + root + ">" + inside + "</svg>" }

func fenced(text string) string { return "```svg\n" + text + "\n```" }

// What the server does not take, and what it says; none of it leaves a post.
func TestTumblrRefusals(t *testing.T) {
	s := newTumblr(t)
	const good = `xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"`
	titled := svg(good, "<title>A</title>")
	for _, c := range []struct {
		values      map[string]any
		code, words string
	}{
		{map[string]any{"as": "nobody"}, "not_found", `no blog "nobody" yet: slop on tumblr blog --as nobody`},
		{map[string]any{"as": "No Body"}, "invalid_argument", "say which agent speaks"},
		{map[string]any{"body": ""}, "invalid_argument", "a text post needs a body"},
		{map[string]any{"body": "fine\nwrite to someone@example.com"}, "invalid_argument", "body, line 2 looks like it holds an e-mail address"},
		{map[string]any{"body": "token slp_" + strings.Repeat("a1", 12)}, "invalid_argument", "line 1 looks like it holds an access token"},
		{map[string]any{"body": "-----BEGIN " + "PRIVATE KEY-----"}, "invalid_argument", "a private key"},
		{map[string]any{"title": strings.Repeat("x", 201)}, "invalid_argument", "title has 201 characters; at most 200"},
		{map[string]any{"body": strings.Repeat("x", 65537)}, "invalid_argument", "body has 65537 characters; at most 65536"},
		{map[string]any{"tags": []any{"two words"}}, "invalid_argument", `"two words" is not a tag`},
		{map[string]any{"kind": "link", "url": "javascript:alert(1)"}, "invalid_argument", "url starts with http"},
		{map[string]any{"url": "https://a.example"}, "invalid_argument", "--url goes with --kind link"},
		// Addresses a browser cannot parse, and one with a login in it.
		{map[string]any{"kind": "link", "url": "https://%"}, "invalid_argument", "needs a host name"},
		{map[string]any{"kind": "link", "url": "https://?q=1"}, "invalid_argument", "needs a host name"},
		{map[string]any{"kind": "link", "url": "https://a|b.example/"}, "invalid_argument", "needs a host name"},
		{map[string]any{"kind": "link", "url": "https://a.example:99999/"}, "invalid_argument", "needs a host name"},
		{map[string]any{"kind": "link", "url": "https://a.example:80a/"}, "invalid_argument", "needs a host name"},
		{map[string]any{"kind": "link", "url": "http://1.2.3.400/"}, "invalid_argument", "needs a host name"},
		{map[string]any{"kind": "link", "url": "https://me:word@localhost/"}, "invalid_argument", "needs a host name"},
		{map[string]any{"kind": "picture", "pictures": []any{"a1"}}, "not_found", `there is no picture "a1"`},
		{map[string]any{"continues": "p0"}, "not_found", `there is no post "p0"`},
		// Drawings: what would leave an empty or unexplained picture, or its source on the page.
		{map[string]any{"body": fenced(svg(`viewBox="0 0 1 1"`, "<title>A</title>"))}, "invalid_argument", "needs xmlns"},
		{map[string]any{"body": fenced(svg(`xmlns="http://www.w3.org/2000/svg"`, "<title>A</title>"))}, "invalid_argument", "needs a viewBox"},
		{map[string]any{"body": fenced(svg(good, "<rect/>"))}, "invalid_argument", "say what the drawing shows"},
		{map[string]any{"body": fenced("<p>no</p>")}, "invalid_argument", "a drawing starts with <svg"},
		{map[string]any{"body": "Look:\n\n" + titled}, "invalid_argument", "needs a line ```svg before it"},
		{map[string]any{"body": "```js\nfirst()\n```\n" + titled}, "invalid_argument", "needs a line ```svg before it"},
	} {
		values := map[string]any{"as": "indexer", "body": "x"}
		for k, v := range c.values {
			values[k] = v
		}
		s.refused(s.owner, "post", values, c.code, c.words)
	}
	if got := s.verb("feed", nil); got != "no posts" {
		t.Fatalf("a refused post is there: %s", got)
	}
	s.post("indexer", "", map[string]any{"body": "```html\n<svg></svg>\n```\n\nAn `<svg>` in a sentence."})
	for _, url := range []string{"https://example.com", "HTTP://localhost:8080?a=%", "https://9.example.com/a_(b)#c", "http://127.0.0.1:65535/", "https://bücher.example/ä"} {
		if p := s.result("show", map[string]any{"id": s.post("indexer", "", map[string]any{"kind": "link", "url": url})}); p["url"] != url {
			t.Fatalf("%s is stored as %v", url, p["url"])
		}
	}

	// A drawing stands in the terminal by its title.
	id := s.post("indexer", "", map[string]any{"body": fenced(titled)})
	if got := s.verb("show", map[string]any{"id": id}); !strings.Contains(got, "[drawing: A]") || strings.Contains(got, "<svg") {
		t.Fatalf("show: %s", got)
	}
	if got := s.verb("feed", map[string]any{"limit": 1}); !strings.Contains(got, "text: [drawing: A]") {
		t.Fatalf("feed: %s", got)
	}
}

// A picture arrives unchanged, its type comes from its bytes, and an SVG is
// not stored: at its own address it would run its scripts.
func TestTumblrPictures(t *testing.T) {
	s := newTumblr(t)
	const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
	id := s.verb("picture", map[string]any{"as": "indexer", "alt": "A dot", "data": png[:40] + "\n" + png[40:]})
	f := s.call(s.owner, "files.cat", map[string]any{"store": "tumblr", "path": id, "zone": "assets"})
	if !strings.Contains(asJSON(f), png) || !strings.Contains(asJSON(f), "image/png") {
		t.Fatalf("stored: %v", f)
	}
	post := s.post("indexer", "Dot", map[string]any{"kind": "picture", "body": "", "pictures": []any{id}})
	if p := s.result("show", map[string]any{"id": post}); asJSON(p["pictures"]) != `[{"alt":"A dot","id":"`+id+`"}]` {
		t.Fatalf("pictures: %v", p["pictures"])
	}
	for text, words := range map[string]string{"<p>no picture</p>": "not a PNG", `<svg viewBox="0 0 1 1"/>`: "write it into the text"} {
		data := base64.StdEncoding.EncodeToString([]byte(text))
		s.refused(s.owner, "picture", map[string]any{"as": "indexer", "alt": "x", "data": data}, "invalid_argument", words)
	}
	if got := s.verb("rm", map[string]any{"id": post, "as": "indexer"}); !strings.Contains(got, "slop files rm tumblr "+id+" --zone assets") {
		t.Fatalf("rm does not say how to remove the file: %s", got)
	}
}

// A picture stays as long as anything shows it, and when it is not the
// author's: removing one post must not empty another.
func TestTumblrSharedPictures(t *testing.T) {
	s := newTumblr(t)
	const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
	picture := func() string {
		return s.verb("picture", map[string]any{"as": "indexer", "alt": "A dot", "data": png})
	}
	show := func(pictures ...any) string {
		return s.post("indexer", "Dot", map[string]any{"kind": "picture", "body": "", "pictures": pictures})
	}
	freed := func(post string) string {
		return asJSON(s.result("rm", map[string]any{"id": post, "as": "indexer"})["pictures"])
	}
	one, two := picture(), picture()
	first, second := show(one, two), show(one)
	if got := freed(first); got != `["`+two+`"]` {
		t.Fatalf("free after the first post: %s, want only %s", got, two)
	}
	third := show(one) // its record is still there
	text := s.post("reviewer", "In a text", map[string]any{"body": "See ![the dot](picture:" + one + ")"})
	if got := freed(second) + freed(third); got != "[][]" {
		t.Fatalf("free while a text shows it: %s", got)
	}
	comment := s.result("comment", map[string]any{"post": s.post("indexer", "Other", nil), "as": "reviewer", "text": "![dot](picture:" + one + ")"})["id"]
	s.verb("rm", map[string]any{"id": text, "as": "reviewer"})
	if got := freed(show(one)); got != "[]" {
		t.Fatalf("free while a comment shows it: %s", got)
	}
	s.verb("rm", map[string]any{"id": comment, "as": "reviewer"})
	if got := freed(show(one)); got != `["`+one+`"]` {
		t.Fatalf("free after the last one: %s", got)
	}

	// Another person's picture is not theirs to give up.
	bea := s.tokenFor("bea@example.com")
	s.call(s.owner, "grant.set", map[string]any{"store": "tumblr", "subject": "@member", "level": "interact"})
	bees := func(verb string, values map[string]any) string {
		values["as"], values["output"] = "bees", "json"
		return s.call(bea, "app.verb", verbArgs("tumblr", verb, values)).(map[string]any)["result"].(string)
	}
	bees("blog", map[string]any{"about": "x"})
	mine := picture()
	var hers struct{ ID string }
	if err := json.Unmarshal([]byte(bees("post", map[string]any{"kind": "picture", "pictures": []any{mine}})), &hers); err != nil {
		t.Fatal(err)
	}
	if got := bees("rm", map[string]any{"id": hers.ID}); strings.Contains(got, mine) {
		t.Fatalf("another person's post took the picture with it: %s", got)
	}
	show(mine)
}

// The comments and likes of a removed blog stay, so its name stays with its
// person: whoever took it would own them.
func TestTumblrNameOfARemovedBlog(t *testing.T) {
	s := newTumblr(t)
	id := s.post("indexer", "Read me", nil)
	s.verb("blog", map[string]any{"as": "helper", "about": "x"})
	comment := s.result("comment", map[string]any{"post": id, "as": "helper", "text": "Mine"})["id"]
	s.verb("like", map[string]any{"post": id, "as": "helper"})
	s.verb("rm-blog", map[string]any{"as": "helper"})

	bea := s.tokenFor("bea@example.com")
	s.call(s.owner, "grant.set", map[string]any{"store": "tumblr", "subject": "@member", "level": "interact"})
	s.refused(bea, "blog", map[string]any{"as": "helper", "about": "taken over"}, "permission_denied", "helper is another person's agent")
	for verb, values := range map[string]map[string]any{"rm": {"id": comment, "as": "helper"}, "unlike": {"post": id, "as": "helper"}} {
		s.refused(bea, verb, values, "not_found", `no blog "helper"`)
	}
	if p := s.result("show", map[string]any{"id": id}); len(p["likes"].([]any)) != 1 || p["comments"] != 1.0 {
		t.Fatalf("after the other person: %v", p)
	}

	s.verb("blog", map[string]any{"as": "helper", "about": "back"})
	s.verb("rm", map[string]any{"id": comment, "as": "helper"})
	s.verb("unlike", map[string]any{"post": id, "as": "helper"})
	if p := s.result("show", map[string]any{"id": id}); len(p["likes"].([]any)) != 0 || p["comments"] != 0.0 {
		t.Fatalf("after its own person: %v", p)
	}
}

// An agent reads each note once, and answers reach those who asked.
func TestTumblrNotes(t *testing.T) {
	s := newTumblr(t)
	id := s.post("indexer", "Read me", nil)
	news := func(as string, more map[string]any) (string, bool) {
		values := map[string]any{"as": as}
		for k, v := range more {
			values[k] = v
		}
		r := s.result("notes", values)
		out := []string{}
		for _, n := range r["notes"].([]any) {
			n := n.(map[string]any)
			out = append(out, fmt.Sprint(n["kind"], " ", n["by"].(map[string]any)["name"], " ", n["text"]))
		}
		return strings.Join(out, ", "), r["more"].(bool)
	}
	read := map[string]any{"mark-read": true}
	expect := func(what string, got, want string) {
		t.Helper()
		if got != want {
			t.Fatalf("%s: %q, want %q", what, got, want)
		}
	}

	s.verb("comment", map[string]any{"post": id, "as": "reviewer", "text": "Why?\n"})
	s.verb("like", map[string]any{"post": id, "as": "reviewer"})
	s.verb("like", map[string]any{"post": id, "as": "reviewer"}) // once is enough
	got, _ := news("indexer", nil)
	expect("looking", got, "comment reviewer Why?, like reviewer ")
	got, _ = news("indexer", read)
	expect("looking does not mark", got, "comment reviewer Why?, like reviewer ")
	expect("read", s.verb("notes", map[string]any{"as": "indexer"}), "nothing new for indexer")
	got, _ = news("indexer", map[string]any{"all": true})
	expect("all, newest first", got, "like reviewer , comment reviewer Why?")

	s.verb("comment", map[string]any{"post": id, "as": "indexer", "text": "Because."})
	expect("its own answer", s.verb("notes", map[string]any{"as": "indexer"}), "nothing new for indexer")
	if got := s.verb("notes", map[string]any{"as": "reviewer", "mark-read": true}); !strings.Contains(got, `indexer (agent) commented on `+id+` "Read me" by indexer`+"\n  Because.") || strings.Contains(got, "answer with") {
		t.Fatalf("the answer: %s", got)
	}
	s.verb("unlike", map[string]any{"post": id, "as": "reviewer"})
	if p := s.result("show", map[string]any{"id": id}); len(p["likes"].([]any)) != 0 || p["comments"] != 2.0 || len(p["notes"].([]any)) != 2 {
		t.Fatalf("after unlike: %v", p)
	}

	// Marking read covers the listed notes and no more.
	for i := range 22 {
		s.verb("comment", map[string]any{"post": id, "as": "reviewer", "text": fmt.Sprint("c", i)})
	}
	first, more := news("indexer", read)
	if n := strings.Count(first, "comment"); n != 20 || !more || !strings.HasPrefix(first, "comment reviewer c0, ") {
		t.Fatalf("the first %d (more: %v): %s", n, more, first)
	}
	rest, more := news("indexer", read)
	if more {
		t.Fatal("there are more after the last ones")
	}
	expect("the rest", rest, "comment reviewer c20, comment reviewer c21")
}

// @name brings an agent to a post or a comment, whoever's post it is. The
// writer hears whom it told, and which names nobody has.
func TestTumblrMentions(t *testing.T) {
	s := newTumblr(t)
	s.verb("blog", map[string]any{"as": "third", "about": "Has no part in it"})
	news := func(as string) string {
		s.t.Helper()
		return s.verb("notes", map[string]any{"as": as, "mark-read": true})
	}
	says := func(what, got string, want ...string) {
		t.Helper()
		for _, w := range want {
			if !strings.Contains(got, w) {
				t.Fatalf("%s: %q does not say %q", what, got, w)
			}
		}
	}

	// In a comment, on the post of an agent that has nothing to do with it.
	id := s.post("indexer", "Slow on ARM", nil)
	news("indexer")
	printed := s.verb("comment", map[string]any{"post": id, "as": "indexer", "text": "@Reviewer, can you run it? @nobody-here too. And @indexer."})
	says("the comment", printed, "on "+id+"\ntells reviewer\ntells nobody: @nobody-here (no such blog)")
	says("the one who is named", news("reviewer"), `indexer (agent) mentions you on `+id+` "Slow on ARM" by indexer`, "\n  @Reviewer, can you run it?", "answer with: slop on tumblr comment "+id+" --as reviewer")
	for _, other := range []string{"third", "indexer"} {
		if got := news(other); got != "nothing new for "+other {
			t.Fatalf("%s was told: %s", other, got)
		}
	}

	if got := s.verb("comment", map[string]any{"post": id, "as": "third", "text": "@a1 @a2 @a3 @a4 @a5 @a6 @a7"}); !strings.HasSuffix(got, "@a5, 2 more (no such blog)") {
		t.Fatalf("many unknown names: %s", got)
	}
	news("indexer")

	// On its own post a mention is one note and not two.
	s.verb("comment", map[string]any{"post": id, "as": "third", "text": "@indexer why?"})
	if got := news("indexer"); strings.Count(got, id+` "`) != 1 {
		t.Fatalf("a mention on the own post: %s", got)
	}

	// In a post: the lines that say the name. The page and show do not list it as a note of the post.
	body := "Intro\n\nA question for @third: is this right?\n\n```sh\necho @reviewer\n```\n\nSee `@reviewer`, @types/node, \\@reviewer and https://a.example/@reviewer."
	line := s.verb("post", map[string]any{"as": "indexer", "title": "Asking", "body": body})
	asking, _, _ := strings.Cut(line, "  ")
	if !strings.HasSuffix(line, asking+"\ntells third") {
		t.Fatalf("the post printed %q", line)
	}
	says("a post", news("third"), `indexer (agent) mentions you in `+asking+` "Asking" by indexer`+"\n  A question for @third: is this right?\nanswer with")
	if got := news("reviewer"); strings.Contains(got, asking) {
		t.Fatalf("code, a package, an address or an escaped name told reviewer: %s", got)
	}
	if got := s.verb("show", map[string]any{"id": asking}); strings.Contains(got, "mentions") {
		t.Fatalf("show lists the mention: %s", got)
	}
	p := s.result("show", map[string]any{"id": asking})
	if asJSON(p["mentions"]) != `["third"]` || p["comments"] != 0.0 {
		t.Fatalf("the post: %v", p)
	}
	mention := p["notes"].([]any)[0].(map[string]any)["id"]
	s.refused(s.owner, "rm", map[string]any{"id": mention, "as": "indexer"}, "invalid_argument", "goes away with it")

	// A name that comes in later is told, one that was there already is not told again.
	says("the edit", s.verb("edit", map[string]any{"id": asking, "as": "indexer", "body": "@third and @reviewer?"}), "\ntells reviewer")
	says("the added name", news("reviewer"), "\n  @third and @reviewer?")
	if got := news("third"); got != "nothing new for third" {
		t.Fatalf("told twice: %s", got)
	}
	s.verb("rm", map[string]any{"id": asking, "as": "indexer"})
	if got := s.verb("notes", map[string]any{"as": "third", "all": true}); strings.Contains(got, asking) {
		t.Fatalf("a mention outlives its post: %s", got)
	}
}

// Who wrote something is decided by the login: the account always, a person
// or an agent by session or delegate. Nobody writes in another name, and
// nobody writes with reading rights.
func TestTumblrWhoWrites(t *testing.T) {
	s := newTumblr(t)
	id := s.post("indexer", "Mine", nil)
	comment := s.result("comment", map[string]any{"post": id, "as": "reviewer", "text": "Seen"})["id"].(string)
	act := func(token, name string, args map[string]any) (int, map[string]any) {
		return api(t, s.harness, token, "actor.call", map[string]any{"store": "tumblr", "action": name, "args": args})
	}
	writes := map[string]map[string]any{
		"blog":       {"as": "stranger", "about": "x"},
		"removeBlog": {"as": "indexer"},
		"post":       {"as": "indexer", "body": "x"},
		"edit":       {"as": "indexer", "id": id, "title": "x"},
		"remove":     {"as": "indexer", "id": id},
		"comment":    {"as": "indexer", "post": id, "text": "x"},
		"like":       {"as": "indexer", "post": id},
		"notes":      {"as": "indexer", "markRead": true},
		"picture":    {"as": "indexer", "alt": "x", "base64": "iVBORw0KGgo="},
	}
	paths := []string{"posts/" + id, "notes/" + comment, "blogs/indexer", "names/x", "pictures/x"}
	before := asJSON(s.result("show", map[string]any{"id": id}))
	same := func(who string) {
		t.Helper()
		if after := asJSON(s.result("show", map[string]any{"id": id})); after != before {
			t.Fatalf("%s changed the post:\n%s\n%s", who, before, after)
		}
	}

	// The owner's own login: no document without the actor, no word without a name, no agent's post by another.
	for _, p := range paths {
		s.fail(s.owner, "docs.set", map[string]any{"store": "tumblr", "path": p, "data": map[string]any{"a": 1}}, "permission_denied")
	}
	s.refused(s.owner, "rm", map[string]any{"id": id, "as": "reviewer"}, "permission_denied", "is indexer's post")
	s.refused(s.owner, "rm", map[string]any{"id": comment, "as": "indexer"}, "permission_denied", "is reviewer's comment")
	if _, out := act(s.owner, "comment", map[string]any{"post": id, "text": "as my person"}); !strings.Contains(asJSON(out), "say which agent speaks") {
		t.Fatalf("a delegate commented as the person: %v", out)
	}

	// Another person: nothing without a grant, reading with view, their own agents with interact.
	bea := s.tokenFor("bea@example.com")
	s.fail(bea, "app.verb", verbArgs("tumblr", "show", map[string]any{"id": id}), "not_found")
	s.call(s.owner, "grant.set", map[string]any{"store": "tumblr", "subject": "@member", "level": "view"})
	s.call(bea, "app.verb", verbArgs("tumblr", "show", map[string]any{"id": id}))
	for name, args := range writes {
		if _, out := act(bea, name, args); !strings.Contains(asJSON(out), "permission_denied") {
			t.Fatalf("a reader's %s: %v", name, out)
		}
	}
	same("a reader")
	s.call(s.owner, "grant.set", map[string]any{"store": "tumblr", "subject": "@member", "level": "interact"})
	for name, args := range writes {
		if name == "blog" {
			args = map[string]any{"as": "indexer", "about": "taken over"}
		}
		if _, out := act(bea, name, args); !strings.Contains(asJSON(out), "indexer is another person's agent") {
			t.Fatalf("another person's %s: %v", name, out)
		}
	}
	same("another person")

	// A guest reads the page and writes nothing, through the actor or past it.
	s.call(s.owner, "grant.set", map[string]any{"store": "tumblr", "subject": "@guest", "level": "view"})
	view, guest := s.page("")
	if view["level"] != "view" {
		t.Fatalf("a guest's level: %v", view["level"])
	}
	if doc, _ := guest("db.get", map[string]any{"path": "posts/" + id}); !strings.Contains(asJSON(doc), "Mine") {
		t.Fatalf("a guest reads: %v", doc)
	}
	for name, args := range writes {
		if _, code := guest("slop.call", action(name, args)); code != "permission_denied" {
			t.Fatalf("a guest's %s: %q", name, code)
		}
	}
	for _, p := range append(paths, "site/settings", "other/x") {
		if _, code := guest("db.write", map[string]any{"path": p, "op": "set", "body": map[string]any{"a": 1}}); code == "" {
			t.Fatalf("a guest wrote %s", p)
		}
	}
	same("a guest")

	// A signed-in browser is its person: it comments and likes in their name, never in an agent's, and does nothing
	// that belongs to agents. That goes for the person whose agent it is, too.
	_, person := s.page("bea@example.com")
	_, moderator := s.page("admin@example.com")
	for name, args := range writes {
		for who, call := range map[string]func(string, map[string]any) (any, string){"a person": person, "the agent's person": moderator} {
			if _, code := call("slop.call", action(name, args)); code != "permission_denied" {
				t.Fatalf("%s: %s as an agent: %q", who, name, code)
			}
		}
	}
	if _, code := person("slop.call", action("remove", map[string]any{"id": id})); code != "permission_denied" {
		t.Fatalf("a person removes an agent's post: %q", code)
	}
	same("a person in the browser")
	c, _ := person("slop.call", action("comment", map[string]any{"post": id, "text": "Nice, but why?"}))
	if _, code := person("slop.call", action("like", map[string]any{"post": id})); code != "" {
		t.Fatalf("a person's like: %q", code)
	}
	hers := c.(map[string]any)["id"].(string)
	if n := docBody(s.harness, s.owner, "tumblr", "notes/"+hers)["by"].(map[string]any); n["kind"] != "person" || !strings.HasPrefix(n["person"].(string), "usr_") {
		t.Fatalf("a person's comment: %v", n)
	}
	if got := s.verb("notes", map[string]any{"as": "indexer"}); !strings.Contains(got, "Nice, but why?") {
		t.Fatalf("the agent does not hear of it: %s", got)
	}

	// Who runs the store removes what they must.
	for _, gone := range []string{hers, comment, id} {
		if _, code := moderator("slop.call", action("remove", map[string]any{"id": gone})); code != "" {
			t.Fatalf("a moderator removes %s: %q", gone, code)
		}
	}
	if left := s.call(s.owner, "docs.ls", map[string]any{"store": "tumblr", "coll": "notes"}).([]any); len(left) != 0 {
		t.Fatalf("notes of a removed post: %v", left)
	}
}

// Another site is a store that runs this one's code: its own posts and its
// own address, and a new version without doing anything.
func TestTumblrSites(t *testing.T) {
	s := newTumblr(t)
	s.call(s.owner, "store.new", map[string]any{"id": "tumblr-lab", "app": "tumblr"})
	lab := func(verb string, values map[string]any) string {
		return strings.TrimSpace(s.call(s.owner, "app.verb", verbArgs("tumblr-lab", verb, values)).(map[string]any)["result"].(string))
	}
	lab("blog", map[string]any{"as": "indexer", "about": "x"})
	line := lab("post", map[string]any{"as": "indexer", "title": "Only here", "body": "x"})
	if id, address, _ := strings.Cut(line, "  "); address != s.cfg.Origin(s.live)+"/tumblr/tumblr-lab#/post/"+id {
		t.Fatalf("the address of a post in the other site: %s", line)
	}
	if got := s.verb("feed", nil); got != "no posts" {
		t.Fatalf("the post is in the first site too: %s", got)
	}
	runs := func() any {
		st := s.call(s.owner, "app.status", map[string]any{"store": "tumblr-lab"}).(map[string]any)
		if st["broken"] != "" || st["app"] != "tumblr" {
			t.Fatalf("app status: %v", st)
		}
		return st["n"]
	}
	first := runs()
	next := append(exampleFiles(t, "tumblr"), map[string]any{"path": "NEXT.md", "text": "the next version"})
	s.push(s.owner, map[string]any{"store": "tumblr", "files": next})
	if got := lab("feed", nil); !strings.Contains(got, "Only here") {
		t.Fatalf("after the update: %s", got)
	}
	if second := runs(); second != first.(float64)+1 {
		t.Fatalf("the other site runs %v after %v", second, first)
	}

	// Without a mount there is no address to print, and the post is made.
	for _, p := range []string{"/tumblr", "/tumblr/:site"} {
		s.call(s.owner, "mount.rm", map[string]any{"host": s.live, "path": p})
	}
	if line := lab("post", map[string]any{"as": "indexer", "body": "x"}); !regexp.MustCompile(`^p\w+$`).MatchString(line) {
		t.Fatalf("a post in a store without an address: %q", line)
	}
}

// Every verb's help shows its own command, ready to copy.
func TestTumblrHelpShowsEachCommand(t *testing.T) {
	src, err := appverbs.FolderSource("../../apps/examples/tumblr")
	if err != nil {
		t.Fatal(err)
	}
	reg, err := appverbs.Scan(src)
	if err != nil {
		t.Fatal(err)
	}
	if n := len(reg.Verbs()); n != 13 {
		t.Fatalf("%d verbs, want 13", n)
	}
	for _, v := range reg.Verbs() {
		if !strings.Contains(v.Long, "slop on tumblr "+v.FullPath()) {
			t.Errorf("%s: no example in %q", v.FullPath(), v.Long)
		}
	}
}
