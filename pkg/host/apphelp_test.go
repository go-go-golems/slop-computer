package host

// SLOP3-054: app help pages. Pinboard lists docs/*.md under slop.docs;
// app.verbs hands them to the CLI with the verb files, at the snapshot the
// board runs, and app.docs serves them to the doors without a CLI.

import (
	"strings"
	"testing"
)

func TestAppHelpPages(t *testing.T) {
	h, _, _, carol := kitchen(t)

	// app.verbs: the pages beside the verb files, to a viewer of the board.
	src := h.call(carol, "app.verbs", map[string]any{"store": "kitchen"}).(map[string]any)
	var paths []string
	for _, f := range src["docs"].([]any) {
		paths = append(paths, f.(map[string]any)["path"].(string))
	}
	if strings.Join(paths, ",") != "docs/collections.md,docs/overview.md,docs/recipes.md" {
		t.Fatalf("docs: %v", paths)
	}
	have := "pinboard@" + strings.TrimSuffix(asJSON(src["snapshot"]), ".0")
	if again := h.call(carol, "app.verbs", map[string]any{"store": "kitchen", "have": have}).(map[string]any); again["unchanged"] != true || again["docs"] != nil {
		t.Fatalf("app.verbs with have: %v", again)
	}

	// app.docs: the list, in list order (general topics by Order, then examples).
	list := h.call(carol, "app.docs", map[string]any{"store": "kitchen"}).(map[string]any)
	var slugs []string
	for _, p := range list["pages"].([]any) {
		pg := p.(map[string]any)
		slugs = append(slugs, pg["slug"].(string))
		if pg["content"] != nil {
			t.Fatalf("a list holds no content: %v", pg)
		}
	}
	if strings.Join(slugs, ",") != "overview,collections,recipes" || list["alias"] != "pb" || list["app"] != "pinboard" || list["problems"] != nil {
		t.Fatalf("app.docs list: %v", list)
	}
	// one page, whole
	one := h.call(carol, "app.docs", map[string]any{"store": "kitchen", "slug": "collections"}).(map[string]any)
	pg := one["page"].(map[string]any)
	if pg["title"] != "Collections and queries" || !strings.Contains(pg["content"].(string), "## Conditions") || pg["path"] != "docs/collections.md" {
		t.Fatalf("app.docs slug: %v", one)
	}
	e := h.fail(carol, "app.docs", map[string]any{"store": "kitchen", "slug": "colections"}, "not_found")
	if !strings.Contains(e["message"].(string), `did you mean "collections"?`) {
		t.Fatalf("unknown slug: %v", e)
	}
	// a search: the pages that hold every word, with the lines that do
	found := h.call(carol, "app.docs", map[string]any{"store": "kitchen", "search": "contains case"}).(map[string]any)
	hits := found["pages"].([]any)
	if len(hits) != 1 || hits[0].(map[string]any)["slug"] != "collections" || !strings.Contains(asJSON(hits[0].(map[string]any)["lines"]), "contains, ignoring case") {
		t.Fatalf("app.docs search: %v", found)
	}
	// a topic
	topic := h.call(carol, "app.docs", map[string]any{"store": "kitchen", "topic": "Agents"}).(map[string]any)
	if ps := topic["pages"].([]any); len(ps) != 1 || ps[0].(map[string]any)["slug"] != "recipes" {
		t.Fatalf("app.docs topic: %v", topic)
	}
	// someone who cannot view the board sees nothing of it
	dave := h.tokenFor("dave@example.com")
	h.fail(dave, "app.docs", map[string]any{"store": "kitchen"}, "not_found")
}

// An app pushed with a page that does not load (through the API, which does
// not check) serves the others and names it; an app with pages and no verbs
// still hands them over; one over the limits sends none and says why.
func TestAppHelpPagesTolerated(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	h.call(admin, "store.new", map[string]any{"id": "notes"})
	h.push(admin, map[string]any{"store": "notes", "files": files(map[string]string{
		"app.json":      `{"title": "Notes", "slop": {"docs": ["docs/*.md"]}}`,
		"index.html":    "<p>notes</p>",
		"docs/good.md":  "---\nSlug: good\nTitle: Good\n---\nfine\n",
		"docs/bad.md":   "---\nSlug: bad\nTitle: Bad\nComands: [x]\n---\n",
		"docs/other.md": "---\nSlug: good\nTitle: Again\n---\n",
		"docs/x.txt":    "not a page",
	})})
	h.call(admin, "store.new", map[string]any{"id": "n1", "app": "notes"})
	src := h.call(admin, "app.verbs", map[string]any{"store": "n1"}).(map[string]any)
	if len(src["files"].([]any)) != 0 || len(src["docs"].([]any)) != 3 || !strings.Contains(src["note"].(string), "ships no command-line verbs, only help pages (slop on n1 help lists them)") {
		t.Fatalf("pages without verbs: %v", src)
	}
	list := h.call(admin, "app.docs", map[string]any{"store": "n1"}).(map[string]any)
	if ps := list["pages"].([]any); len(ps) != 1 || ps[0].(map[string]any)["slug"] != "good" {
		t.Fatalf("pages: %v", list)
	}
	if p := asJSON(list["problems"]); !strings.Contains(p, `docs/bad.md: line 4: unknown key \"Comands\"`) || !strings.Contains(p, `docs/other.md: Slug \"good\" is also docs/good.md's`) {
		t.Fatalf("problems: %s", p)
	}

	many := map[string]string{"app.json": `{"slop": {"docs": ["docs/*.md"]}}`}
	for i := 0; i < 101; i++ {
		many["docs/p"+strings.Repeat("x", i)+".md"] = "---\nSlug: p\nTitle: P\n---\n"
	}
	h.call(admin, "store.new", map[string]any{"id": "big"})
	h.push(admin, map[string]any{"store": "big", "files": files(many)})
	src = h.call(admin, "app.verbs", map[string]any{"store": "big"}).(map[string]any)
	if src["docs"] != nil || src["docsProblem"] != "big ships more than 100 help pages: none are served" {
		t.Fatalf("over the limit: %v", src)
	}

	// an app without slop.docs: no pages, and app.docs says so
	h.call(admin, "store.new", map[string]any{"id": "plain"})
	h.push(admin, map[string]any{"store": "plain", "files": files(map[string]string{"app.json": `{"title": "Plain"}`, "docs/a.md": "---\nSlug: a\nTitle: A\n---\n"})})
	none := h.call(admin, "app.docs", map[string]any{"store": "plain"}).(map[string]any)
	if len(none["pages"].([]any)) != 0 || !strings.Contains(none["note"].(string), "ships no help pages") {
		t.Fatalf("no slop.docs: %v", none)
	}
}
