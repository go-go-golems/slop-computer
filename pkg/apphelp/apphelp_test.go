package apphelp

import (
	"errors"
	"strings"
	"testing"
)

const good = `---
Title: "Collections and queries"
Slug: collections
Short: "Rows in named collections."
SectionType: GeneralTopic
Topics: [collections, queries, on]
Commands:
- coll
- "coll   query"
Flags: [where]
Order: 2
IsTopLevel: true
ShowPerDefault: false
---

A collection is a named set of rows.

## Conditions

Use --where 'minutes<30' to filter.
`

func TestParseGood(t *testing.T) {
	p, err := Parse("docs/collections.md", []byte(good))
	if err != nil {
		t.Fatal(err)
	}
	if p.Slug != "collections" || p.Title != "Collections and queries" || p.Short != "Rows in named collections." || p.Type != GeneralTopic || p.Order != 2 {
		t.Fatalf("page: %+v", p)
	}
	// a bare on is a string (YAML 1.2), not a bool as in Glazed's parser
	if strings.Join(p.Topics, ",") != "collections,queries,on" || strings.Join(p.Commands, ",") != "coll,coll query" || strings.Join(p.Flags, ",") != "where" {
		t.Fatalf("lists: %+v", p)
	}
	if !strings.HasPrefix(p.Content, "A collection is") || !strings.HasSuffix(p.Content, "filter.\n") {
		t.Fatalf("content: %q", p.Content)
	}
}

func TestParseCRLFAndBOM(t *testing.T) {
	src := "\xef\xbb\xbf" + strings.ReplaceAll(good, "\n", "\r\n")
	p, err := Parse("docs/c.md", []byte(src))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(p.Content, "\r") || p.Slug != "collections" {
		t.Fatalf("CRLF: %+v", p)
	}
}

func TestParseRefusals(t *testing.T) {
	page := func(front, body string) string { return "---\n" + front + "\n---\n" + body }
	for _, c := range []struct{ src, want string }{
		{"Slug: x\nTitle: y\n", "no front matter"},
		{"---\nSlug: x\nTitle: y\n", "no line --- closes the front matter"},
		{page("Slug: x", ""), "Title is missing"},
		{page("Title: y", ""), "Slug is missing"},
		{page("Slug: Bad_Slug\nTitle: y", ""), `Slug "Bad_Slug": lowercase letters, digits and -`},
		{page("Slug: x\nTitle: y\nComands: [a]", ""), `line 4: unknown key "Comands" (the keys are Slug, Title,`},
		{page("Slug: x\nTitle: y\nTopics: apps", ""), "line 4: Topics is a list"},
		{page("Slug: x\nTitle: y\nTopics: [[a]]", ""), "Topics holds one-line strings"},
		{page("Slug: x\nTitle: y\nOrder: first", ""), "line 4: Order is a whole number"},
		{page("Slug: x\nTitle: y\nIsTopLevel: maybe", ""), "IsTopLevel is true or false"},
		{page("Slug: x\nTitle: [a]", ""), "line 3: Title is one line of text"},
		{page("Slug: x\nTitle: y\nSectionType: Recipe", ""), `SectionType "Recipe": one of GeneralTopic, Example, Application, Tutorial`},
		{page("Slug: x\nTitle: y\nSlug: z", ""), "line 4: Slug is given twice"},
		{page("Slug: x\nTitle: y: z: w", ""), "front matter:"},
		{page("- a\n- b", ""), "front matter is key: value lines"},
		{page("Slug: x\nTitle: y", "ok\nnow \x1b[2Jcleared\n"), "line 6: a control character (U+001B)"},
		{page("Slug: x\nTitle: y", "bare\rreturn\n"), "a control character (U+000D)"},
		{page("Slug: x\nTitle: y", "c1 \u009b here\n"), "a control character (U+009B)"},
		{"---\nSlug: x\nTitle: \xff\n---\n", "not UTF-8 text"},
	} {
		_, err := Parse("docs/x.md", []byte(c.src))
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("Parse(%q): %v, want %q", c.src, err, c.want)
		}
	}
}

func file(path, slug, typ string, order int, extra string) File {
	return File{Path: path, Source: "---\nSlug: " + slug + "\nTitle: " + strings.ToUpper(slug) + "\nSectionType: " + typ + "\nOrder: " + string(rune('0'+order)) + "\n" + extra + "---\nAbout " + slug + ".\n"}
}

func TestLoadOrderDuplicatesProblems(t *testing.T) {
	ps, problems := Load([]File{
		file("docs/z.md", "zeta", Tutorial, 0, ""),
		file("docs/b.md", "beta", GeneralTopic, 2, ""),
		file("docs/a.md", "alpha", GeneralTopic, 2, ""),
		file("docs/e.md", "eg", Example, 0, ""),
		file("docs/first.md", "first", GeneralTopic, 1, ""),
		file("docs/dup.md", "alpha", GeneralTopic, 0, ""),
		{Path: "docs/bad.md", Source: "no front matter"},
	})
	var got []string
	for _, p := range ps.All() {
		got = append(got, p.Slug)
	}
	if strings.Join(got, ",") != "first,alpha,beta,eg,zeta" {
		t.Fatalf("order: %v", got)
	}
	if len(problems) != 2 || !strings.HasPrefix(problems[0], "docs/bad.md: no front matter") || problems[1] != `docs/dup.md: Slug "alpha" is also docs/a.md's` {
		t.Fatalf("problems: %q", problems)
	}
	if ps.Get("alpha").Path != "docs/a.md" || ps.Get("nope") != nil || ps.Len() != 5 {
		t.Fatal("Get")
	}
	if n := ps.Nearest("alpa"); n != "alpha" {
		t.Fatalf("Nearest(alpa) = %q", n)
	}
	if n := ps.Nearest("zzzzzzzz"); n != "" {
		t.Fatalf("Nearest(zzzzzzzz) = %q", n)
	}
}

func TestCheck(t *testing.T) {
	if err := Check([]File{file("docs/a.md", "a", GeneralTopic, 0, "")}); err != nil {
		t.Fatal(err)
	}
	err := Check([]File{file("docs/a.md", "a", GeneralTopic, 0, ""), {Path: "docs/b.md", Source: "x"}, file("docs/c.md", "a", Example, 0, "")})
	var p *Problems
	if !errors.As(err, &p) || len(p.List) != 2 || !strings.HasPrefix(err.Error(), "2 help pages do not load:\n  docs/b.md: no front matter") {
		t.Fatalf("Check: %v", err)
	}
	many := make([]File, MaxPages+1)
	for i := range many {
		many[i] = File{Path: "docs/x.md"}
	}
	if err := Check(many); err == nil || !strings.Contains(err.Error(), "more than 100 help pages") {
		t.Fatalf("too many: %v", err)
	}
	if err := Check([]File{{Path: "docs/big.md", Source: strings.Repeat("x", MaxBytes+1)}}); err == nil || !strings.Contains(err.Error(), "over 2 MiB") {
		t.Fatalf("too big: %v", err)
	}
}

func TestGlobs(t *testing.T) {
	for g, ok := range map[string]bool{"docs/*.md": true, "docs/**/*.md": true, "README.md": true, "docs/*": false, "/docs/*.md": false, "../x/*.md": false, "": false, "docs/[.md": false} {
		if ValidGlob(g) != ok {
			t.Errorf("ValidGlob(%q) != %v", g, ok)
		}
	}
	if !Match([]string{"docs/**/*.md"}, "docs/a/b.md") || Match([]string{"docs/*"}, "docs/a.png") || Match([]string{"docs/*.md"}, "verbs/x.md") {
		t.Fatal("Match")
	}
}

func TestTopicAboutSearch(t *testing.T) {
	ps, problems := Load([]File{
		file("docs/coll.md", "collections", GeneralTopic, 0, "Topics: [data]\nCommands: [coll, \"clip add\"]\nShort: Conditions for queries\n"),
		file("docs/add.md", "adding", Example, 0, "Topics: [Data, cli]\nCommands: [\"clip add\"]\n"),
		{Path: "docs/where.md", Source: "---\nSlug: where\nTitle: Filtering rows\n---\nUse --where 'minutes<30'.\n\n```sh\nwhere where where\n```\nThe where clause again.\nAnd where once more.\nAnd a fifth where.\n"},
	})
	if len(problems) > 0 {
		t.Fatal(problems)
	}
	slugs := func(pp []*Page) string {
		var s []string
		for _, p := range pp {
			s = append(s, p.Slug)
		}
		return strings.Join(s, ",")
	}
	if got := slugs(ps.Topic("data")); got != "collections,adding" {
		t.Fatalf("Topic: %s", got)
	}
	if got := slugs(ps.About("coll query", false)); got != "collections" {
		t.Fatalf("About(coll query): %s", got)
	}
	if got := slugs(ps.About("clip add", false)); got != "collections,adding" {
		t.Fatalf("About(clip add): %s", got)
	}
	if got := slugs(ps.About("clip", false)); got != "" {
		t.Fatalf("About(clip): %s", got)
	}
	if got := slugs(ps.About("clip", true)); got != "collections,adding" {
		t.Fatalf("About(clip, below): %s", got)
	}
	hits := ps.Search("WHERE")
	if len(hits) != 1 || hits[0].Page.Slug != "where" || len(hits[0].Lines) != 3 || hits[0].Lines[0] != "Use --where 'minutes<30'." {
		t.Fatalf("Search(where): %+v", hits)
	}
	for _, l := range hits[0].Lines {
		if strings.HasPrefix(l, "```") {
			t.Fatalf("a fence line: %q", l)
		}
	}
	// every word must occur; the title counts most
	if hits := ps.Search("conditions queries"); len(hits) != 1 || hits[0].Page.Slug != "collections" {
		t.Fatalf("Search(conditions queries): %+v", hits)
	}
	if hits := ps.Search("about"); len(hits) != 2 { // the two pages file() writes
		t.Fatalf("Search(about): %d", len(hits))
	}
	if hits := ps.Search("adding"); len(hits) != 1 || hits[0].Score < 10 {
		t.Fatalf("Search(adding): %+v", hits)
	}
	if hits := ps.Search("where nothing-like-this"); hits != nil {
		t.Fatalf("AND: %+v", hits)
	}
}

func TestLongLineCut(t *testing.T) {
	d := Doc{Lines: []string{strings.Repeat("ab ", 100) + "needle"}}
	score, lines := d.Score([]string{"needle"})
	if score != 1 || len([]rune(lines[0])) != MaxLine || !strings.HasSuffix(lines[0], "…") {
		t.Fatalf("%d %q", score, lines)
	}
}
