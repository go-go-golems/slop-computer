package appverbs

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// SLOP3-054: an app's help pages under the help word, and in --help.

const collPage = `---
Title: Collections and queries
Slug: collections
Short: Rows in named collections, and how coll query filters them.
Topics: [data, queries]
Commands: [coll query, coll insert]
---
A collection is a named set of rows.

` + "```sh\nslop pb kitchen coll query recipes --where 'minutes<30'\n```" + `

Conditions are field<op>value; ~ is "contains".
`

const recipesPage = `---
Title: Recipes for agents
Slug: recipes
Short: Whole command lines for common tasks.
SectionType: Example
Topics: [agents]
Commands: [clip]
---
Add a link: slop pb kitchen clip add --url https://example.com
`

// withDocs is Pinboard's verbs with help pages.
func withDocs(t *testing.T, docs ...File) *Source {
	src := pinboard(t)
	if docs == nil {
		docs = []File{{Path: "docs/collections.md", Source: collPage}, {Path: "docs/recipes.md", Source: recipesPage}}
	}
	src.Docs = docs
	return src
}

func runHelp(t *testing.T, src *Source, args ...string) (string, string, error) {
	t.Helper()
	var out, errw bytes.Buffer
	err := Execute(context.Background(), src, &fake{}, Board{ID: "kitchen", Title: "Kitchen", Type: "pinboard", App: "pinboard"},
		[]string{"slop", "pb", "kitchen"}, "pinboard's verbs on Kitchen (kitchen)", args, &out, &errw)
	return out.String(), errw.String(), err
}

func TestHelpList(t *testing.T) {
	bad := File{Path: "docs/bad.md", Source: "---\nSlug: bad\nTitle: Bad\nComands: [x]\n---\n"}
	typo := File{Path: "docs/typo.md", Source: "---\nSlug: typo\nTitle: Typo\nCommands: [coll qeury]\n---\nx\n"}
	src := withDocs(t, File{Path: "docs/collections.md", Source: collPage}, File{Path: "docs/recipes.md", Source: recipesPage}, bad, typo)
	out, errw, err := runHelp(t, src, "help")
	if err != nil {
		t.Fatal(err)
	}
	want := `pinboard@3's help pages (slop pb kitchen help <slug> reads one; help --search <words> searches them and the verbs):

General topics
  collections  Collections and queries
               Rows in named collections, and how coll query filters them.
  typo         Typo

Examples
  recipes      Recipes for agents
               Whole command lines for common tasks.
`
	if out != want {
		t.Fatalf("list:\n%s\nwant:\n%s", out, want)
	}
	if !strings.Contains(errw, `help: docs/bad.md: line 4: unknown key "Comands"`) || !strings.Contains(errw, `help: docs/typo.md: Commands: "coll qeury" is no verb or group of pinboard`) {
		t.Fatalf("problems: %s", errw)
	}
	out, _, _ = runHelp(t, src, "help", "--topic", "AGENTS")
	if !strings.Contains(out, `help pages on "AGENTS"`) || !strings.Contains(out, "recipes") || strings.Contains(out, "collections") {
		t.Fatalf("topic: %s", out)
	}
	out, _, _ = runHelp(t, src, "help", "--topic", "none")
	if !strings.Contains(out, `No help page of pinboard@3 has the topic "none"`) {
		t.Fatalf("no topic: %s", out)
	}
}

func TestHelpShowsAPageAsWritten(t *testing.T) {
	out, _, err := runHelp(t, withDocs(t), "help", "collections")
	if err != nil {
		t.Fatal(err)
	}
	want := "# Collections and queries\n\nRows in named collections, and how coll query filters them.\n\n" +
		"A collection is a named set of rows.\n\n```sh\nslop pb kitchen coll query recipes --where 'minutes<30'\n```\n\nConditions are field<op>value; ~ is \"contains\".\n" +
		"\n---\nVerbs: `slop pb kitchen coll query --help`, `slop pb kitchen coll insert --help`\n" +
		"Topics: data, queries (`slop pb kitchen help --topic <topic>`)\nAll pages: `slop pb kitchen help`\n"
	if out != want {
		t.Fatalf("page:\n%q\nwant:\n%q", out, want)
	}
}

func TestHelpVerbWordsAndUnknown(t *testing.T) {
	out, _, err := runHelp(t, withDocs(t), "help", "coll", "query")
	if err != nil || !strings.Contains(out, "Usage:\n  slop pb kitchen coll query <coll> [flags]") {
		t.Fatalf("help coll query: %v %s", err, out)
	}
	_, _, err = runHelp(t, withDocs(t), "help", "colections")
	if err == nil || err.Error() != `no help page "colections" in pinboard@3; did you mean "collections"? (slop pb kitchen help lists them; slop pb kitchen --help lists the verbs)` {
		t.Fatalf("unknown: %v", err)
	}
}

func TestHelpSearchPagesAndVerbs(t *testing.T) {
	out, _, err := runHelp(t, withDocs(t), "help", "--search", "where")
	if err != nil {
		t.Fatal(err)
	}
	for _, w := range []string{
		`2 matches for "where" in pinboard@3:`,
		"collections  Collections and queries (page: slop pb kitchen help collections)",
		"slop pb kitchen coll query recipes --where 'minutes<30'",
		"coll query   Rows of a collection (verb: slop pb kitchen coll query --help)",
		"--where  Conditions: field<op>value",
	} {
		if !strings.Contains(out, w) {
			t.Fatalf("search: no %q in\n%s", w, out)
		}
	}
	if strings.Index(out, "collections") > strings.Index(out, "coll query") {
		t.Fatalf("pages first:\n%s", out)
	}
	// the words after --search join it; every word must occur
	out, _, _ = runHelp(t, withDocs(t), "help", "--search", "remove", "clip")
	if !strings.Contains(out, "2 matches") || !strings.Contains(out, "clip rm   Remove a clip") || !strings.Contains(out, "clip tag  Add or remove a clip's tags") || strings.Count(out, "<id>") != 2 {
		t.Fatalf("search remove clip: %s", out)
	}
	out, _, _ = runHelp(t, withDocs(t), "help", "-s", "zebra")
	if !strings.HasPrefix(out, `No page or verb of pinboard@3 holds every word of "zebra"`) {
		t.Fatalf("no match: %s", out)
	}
}

func TestHelpLinksInHelp(t *testing.T) {
	out, _, err := runHelp(t, withDocs(t), "--help")
	if err != nil || !strings.Contains(out, "Help pages (slop pb kitchen help <slug>; help --search <words> searches them and the verbs):\n  collections  Collections and queries\n  recipes      Recipes for agents") ||
		!strings.Contains(out, "help        The app's help pages") {
		t.Fatalf("store --help: %v\n%s", err, out)
	}
	out, _, _ = runHelp(t, withDocs(t), "coll", "query", "--help")
	if !strings.Contains(out, "Help pages:\n  slop pb kitchen help collections  Collections and queries") || strings.Contains(out, "recipes") {
		t.Fatalf("verb --help:\n%s", out)
	}
	out, _, _ = runHelp(t, withDocs(t), "coll", "--help") // a group: pages about its verbs
	if !strings.Contains(out, "slop pb kitchen help collections") {
		t.Fatalf("group --help:\n%s", out)
	}
	out, _, _ = runHelp(t, withDocs(t), "clip", "add", "--help") // Commands: [clip] covers clip add
	if !strings.Contains(out, "slop pb kitchen help recipes  Recipes for agents") {
		t.Fatalf("clip add --help:\n%s", out)
	}
	out, _, _ = runHelp(t, withDocs(t), "board", "log", "--help")
	if strings.Contains(out, "Help pages") {
		t.Fatalf("board log names no page:\n%s", out)
	}
}

func TestHelpWithoutPages(t *testing.T) {
	out, _, err := runHelp(t, pinboard(t), "help")
	if err != nil || !strings.HasPrefix(out, "pinboard@3 ships no help pages") {
		t.Fatalf("no pages: %v %s", err, out)
	}
	if out, _, _ := runHelp(t, pinboard(t), "--help"); strings.Contains(out, "Help pages") {
		t.Fatalf("store --help without pages:\n%s", out)
	}
	// unknown words still name the verbs
	if _, _, err := runHelp(t, pinboard(t), "help", "nope"); err == nil || !strings.Contains(err.Error(), "ships no help pages, and \"nope\" is no verb") {
		t.Fatalf("no pages, unknown: %v", err)
	}
	// an app with pages and no verbs answers help
	src := &Source{Store: "s", App: "notes", Snapshot: 1, Docs: []File{{Path: "docs/c.md", Source: collPage}}}
	if out, _, err := runHelp(t, src, "help", "collections"); err != nil || !strings.HasPrefix(out, "# Collections and queries") || strings.Contains(out, "Verbs:") {
		t.Fatalf("pages without verbs: %v %s", err, out)
	}
}

func TestHelpVerbIsReserved(t *testing.T) {
	for _, js := range []string{
		`function help() {} __verb__("help", {});`,
		`function x() {} __verb__("x", { parents: ["help"] });`,
	} {
		src := &Source{App: "a", Snapshot: 1, Files: []File{{Path: "verbs/index.js", Source: js}}}
		if _, err := Scan(src); err == nil || !strings.Contains(err.Error(), "no verb may be named help or sit under it") {
			t.Fatalf("%s: %v", js, err)
		}
	}
	// under a group, help is an ordinary word
	src := &Source{App: "a", Snapshot: 1, Files: []File{{Path: "verbs/index.js", Source: `function h() {} __verb__("h", { name: "help", parents: ["clip"] });`}}}
	if _, err := Scan(src); err != nil {
		t.Fatal(err)
	}
}

// A cache entry an older CLI wrote holds no pages; it is fetched again.
func TestFetchRefetchesOldCache(t *testing.T) {
	dir := t.TempDir()
	old := withDocs(t)
	old.Docs = nil
	b, _ := json.Marshal(old) // no format: written before SLOP3-054
	_ = os.MkdirAll(filepath.Join(dir, "apps"), 0o700)
	_ = os.MkdirAll(filepath.Join(dir, "stores"), 0o700)
	_ = os.WriteFile(filepath.Join(dir, "apps", "pinboard@3.json"), b, 0o600)
	_ = os.WriteFile(filepath.Join(dir, "stores", "s-1"), []byte("pinboard@3"), 0o600)
	src := withDocs(t)
	f := &fake{answer: func(verb string, args map[string]any) (any, error) {
		if args["have"] == src.Key() {
			return map[string]any{"store": "s-1", "app": "pinboard", "snapshot": 3, "unchanged": true, "files": []any{}}, nil
		}
		return src, nil
	}}
	got, err := Fetch(f, "s-1", dir)
	if err != nil || len(got.Docs) != 2 || strings.Contains(f.calls[0], `"have"`) {
		t.Fatalf("old entry: %v %d %v", err, len(got.Docs), f.calls)
	}
	// the entry is rewritten with its format, and used from then on
	again, err := Fetch(f, "s-1", dir)
	if err != nil || len(again.Docs) != 2 || !strings.Contains(f.calls[1], `"have":"pinboard@3"`) {
		t.Fatalf("new entry: %v %v", err, f.calls)
	}
}

// A folder alias reads the pages slop.docs names, so help shows them
// before a push.
func TestFolderSourceDocs(t *testing.T) {
	app := t.TempDir()
	write := func(p, body string) {
		_ = os.MkdirAll(filepath.Dir(filepath.Join(app, p)), 0o755)
		if err := os.WriteFile(filepath.Join(app, p), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("app.json", `{"slop": {"verbs": {"include": ["verbs/*.js"]}, "docs": ["docs/*.md"]}}`)
	write("verbs/one.js", "function f() {}")
	write("docs/collections.md", collPage)
	write("docs/image.png", "png")
	write("README.md", "# not a page")
	src, err := FolderSource(app)
	if err != nil {
		t.Fatal(err)
	}
	if len(src.Docs) != 1 || src.Docs[0].Path != "docs/collections.md" || len(src.Files) != 1 || src.DocsProblem != "" {
		t.Fatalf("docs: %+v", src)
	}
	write("app.json", `{"slop": {"verbs": {"include": ["verbs/*.js"]}, "docs": ["docs/*"]}}`)
	if src, err = FolderSource(app); err != nil || len(src.Docs) != 0 || !strings.Contains(src.DocsProblem, `"docs/*" is not a relative glob of .md files`) {
		t.Fatalf("bad glob: %v %+v", err, src)
	}
}
