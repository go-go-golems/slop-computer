// Package apphelp reads an app's help pages (SLOP3-054): markdown files its
// app.json lists under slop.docs, each with the front matter of a Glazed help
// page (Slug, Title, Short, SectionType, Topics, Commands, …), so that a page
// written for slop help reads the same here.
//
// Pages are written by any app's author and read by the server (app.docs)
// and by every CLI that runs the app's verbs (slop <alias> <store> help), so
// the parser is strict where Glazed's is lenient: it never panics, refuses
// unknown keys and wrong types with the line, and refuses control characters
// (a page is printed to terminals). The server leaves out a page that does
// not load and says why; slop push refuses it (Check).
package apphelp

import (
	"bytes"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/bmatcuk/doublestar/v4"
	"gopkg.in/yaml.v3"
)

// File is a page's source: its path in the app's tree and its text.
type File struct {
	Path   string `json:"path"`
	Source string `json:"source"`
}

// Page is one help page.
type Page struct {
	Path     string   `json:"path"` // in the app's tree: docs/collections.md
	Slug     string   `json:"slug"`
	Title    string   `json:"title"`
	SubTitle string   `json:"subTitle,omitempty"`
	Short    string   `json:"short,omitempty"`
	Type     string   `json:"type"`               // GeneralTopic, Example, Application or Tutorial
	Topics   []string `json:"topics,omitempty"`   // help --topic; searched
	Commands []string `json:"commands,omitempty"` // the verbs it is about: "coll query", or a group "coll"
	Flags    []string `json:"flags,omitempty"`    // kept as Glazed has it; no effect
	Order    int      `json:"order,omitempty"`
	Content  string   `json:"content,omitempty"` // the markdown after the front matter
}

// The section types, in the order Glazed lists them.
const (
	GeneralTopic = "GeneralTopic"
	Example      = "Example"
	Application  = "Application"
	Tutorial     = "Tutorial"
)

// Types are the section types in list order.
var Types = []string{GeneralTopic, Example, Application, Tutorial}

// Heading is how a list names a section type's group.
func Heading(t string) string {
	switch t {
	case Example:
		return "Examples"
	case Application:
		return "Applications"
	case Tutorial:
		return "Tutorials"
	}
	return "General topics"
}

// The limits on an app's pages (those of its verb files: 200 files, 2 MiB).
const (
	MaxPages = 100
	MaxBytes = 2 << 20
)

// Over is why a set of n pages of size bytes in all is over the limits, or "".
func Over(n, size int) string {
	if n > MaxPages {
		return fmt.Sprintf("more than %d help pages", MaxPages)
	}
	if size > MaxBytes {
		return "help pages over 2 MiB in all"
	}
	return ""
}

// ValidGlob reports whether g may be a slop.docs glob: relative to the tree,
// without .., naming .md files.
func ValidGlob(g string) bool {
	return g != "" && !strings.HasPrefix(g, "/") && !strings.Contains(g, "..") &&
		strings.HasSuffix(g, ".md") && doublestar.ValidatePattern(g)
}

// Match reports whether a file of the tree is a page that globs select.
func Match(globs []string, p string) bool {
	if !strings.HasSuffix(p, ".md") {
		return false
	}
	for _, g := range globs {
		if ok, _ := doublestar.Match(g, p); ok {
			return true
		}
	}
	return false
}

var slugRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)

// keys are the front matter keys, as Glazed spells them.
var keys = []string{"Slug", "Title", "Short", "SubTitle", "SectionType", "Topics", "Commands", "Flags", "Order", "IsTopLevel", "IsTemplate", "ShowPerDefault"}

// Parse reads one page. Errors name the line of the file where they can.
func Parse(p string, src []byte) (*Page, error) {
	src = bytes.TrimPrefix(src, []byte("\xef\xbb\xbf"))
	if !utf8.Valid(src) {
		return nil, errors.New("not UTF-8 text")
	}
	text := strings.ReplaceAll(string(src), "\r\n", "\n")
	lines := strings.Split(text, "\n")
	for i, l := range lines {
		for _, r := range l {
			if (r < 0x20 && r != '\t') || r == 0x7f || (r >= 0x80 && r < 0xa0) {
				return nil, fmt.Errorf("line %d: a control character (%U): help pages are text", i+1, r)
			}
		}
	}
	if len(lines) == 0 || strings.TrimRight(lines[0], " \t") != "---" {
		return nil, errors.New("no front matter: a page starts with a line ---, then Slug:, Title: and the other keys, then a line --- again")
	}
	end := -1
	for i := 1; i < len(lines); i++ {
		if strings.TrimRight(lines[i], " \t") == "---" {
			end = i
			break
		}
	}
	if end < 0 {
		return nil, errors.New("no line --- closes the front matter")
	}
	pg := &Page{Path: p, Type: GeneralTopic}
	if err := pg.front(strings.Join(lines[1:end], "\n")); err != nil {
		return nil, err
	}
	pg.Content = strings.TrimRight(strings.TrimLeft(strings.Join(lines[end+1:], "\n"), "\n"), " \t\n") + "\n"
	return pg, nil
}

// front reads the front matter (its first line is line 2 of the file).
func (pg *Page) front(src string) error {
	var doc yaml.Node
	if err := yaml.Unmarshal([]byte(src), &doc); err != nil {
		return fmt.Errorf("front matter: %s", strings.TrimPrefix(err.Error(), "yaml: "))
	}
	if len(doc.Content) == 0 {
		return errors.New("front matter: empty; a page needs a Slug and a Title")
	}
	m := doc.Content[0]
	if m.Kind != yaml.MappingNode {
		return fmt.Errorf("line %d: front matter is key: value lines (Slug: …, Title: …)", m.Line+1)
	}
	seen := map[string]bool{}
	for i := 0; i+1 < len(m.Content); i += 2 {
		k, v := m.Content[i], m.Content[i+1]
		line := k.Line + 1
		key := k.Value
		if !slices.Contains(keys, key) {
			return fmt.Errorf("line %d: unknown key %q (the keys are %s)", line, key, strings.Join(keys, ", "))
		}
		if seen[key] {
			return fmt.Errorf("line %d: %s is given twice", line, key)
		}
		seen[key] = true
		switch key {
		case "Slug", "Title", "Short", "SubTitle", "SectionType":
			s, err := oneLine(v, key, line)
			if err != nil {
				return err
			}
			switch key {
			case "Slug":
				pg.Slug = s
			case "Title":
				pg.Title = s
			case "Short":
				pg.Short = s
			case "SubTitle":
				pg.SubTitle = s
			case "SectionType":
				pg.Type = s
			}
		case "Topics", "Commands", "Flags":
			list, err := stringList(v, key, line)
			if err != nil {
				return err
			}
			switch key {
			case "Topics":
				pg.Topics = list
			case "Commands":
				for _, c := range list {
					pg.Commands = append(pg.Commands, strings.Join(strings.Fields(c), " "))
				}
			case "Flags":
				pg.Flags = list
			}
		case "Order":
			n, err := strconv.Atoi(v.Value)
			if v.Kind != yaml.ScalarNode || v.Tag != "!!int" || err != nil {
				return fmt.Errorf("line %d: Order is a whole number", line)
			}
			pg.Order = n
		default: // IsTopLevel, IsTemplate, ShowPerDefault: kept by Glazed, no effect here
			if v.Kind != yaml.ScalarNode || v.Tag != "!!bool" {
				return fmt.Errorf("line %d: %s is true or false", line, key)
			}
		}
	}
	switch {
	case pg.Slug == "":
		return errors.New("front matter: Slug is missing (the page's name: help <slug>)")
	case !slugRe.MatchString(pg.Slug):
		return fmt.Errorf("front matter: Slug %q: lowercase letters, digits and -, at most 64", pg.Slug)
	case pg.Title == "":
		return errors.New("front matter: Title is missing")
	case !slices.Contains(Types, pg.Type):
		return fmt.Errorf("front matter: SectionType %q: one of %s", pg.Type, strings.Join(Types, ", "))
	}
	return nil
}

func oneLine(v *yaml.Node, key string, line int) (string, error) {
	if v.Kind != yaml.ScalarNode || v.Tag == "!!null" {
		return "", fmt.Errorf("line %d: %s is one line of text", line, key)
	}
	s := strings.TrimSpace(v.Value)
	if strings.Contains(s, "\n") {
		return "", fmt.Errorf("line %d: %s is one line of text", line, key)
	}
	return s, nil
}

func stringList(v *yaml.Node, key string, line int) ([]string, error) {
	if v.Kind != yaml.SequenceNode {
		return nil, fmt.Errorf("line %d: %s is a list: %s: [a, b], or one per line starting with -", line, key, key)
	}
	out := []string{}
	for _, e := range v.Content {
		s := strings.TrimSpace(e.Value)
		if e.Kind != yaml.ScalarNode || e.Tag == "!!null" || s == "" || strings.Contains(s, "\n") {
			return nil, fmt.Errorf("line %d: %s holds one-line strings", e.Line+1, key)
		}
		out = append(out, s)
	}
	return out, nil
}

// Pages is an app's pages, in list order: by section type (Glazed's order),
// then Order, then slug.
type Pages struct {
	list   []*Page
	bySlug map[string]*Page
}

// Load parses every file into pages. A file that does not parse, or whose
// slug an earlier file (by path) has, is left out, with a problem
// "docs/x.md: why".
func Load(files []File) (*Pages, []string) {
	sorted := append([]File(nil), files...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Path < sorted[j].Path })
	ps := &Pages{bySlug: map[string]*Page{}}
	var problems []string
	for _, f := range sorted {
		pg, err := Parse(f.Path, []byte(f.Source))
		if err != nil {
			problems = append(problems, f.Path+": "+err.Error())
			continue
		}
		if other, dup := ps.bySlug[pg.Slug]; dup {
			problems = append(problems, fmt.Sprintf("%s: Slug %q is also %s's", f.Path, pg.Slug, other.Path))
			continue
		}
		ps.bySlug[pg.Slug] = pg
		ps.list = append(ps.list, pg)
	}
	rank := func(t string) int { return slices.Index(Types, t) }
	sort.SliceStable(ps.list, func(i, j int) bool {
		a, b := ps.list[i], ps.list[j]
		if rank(a.Type) != rank(b.Type) {
			return rank(a.Type) < rank(b.Type)
		}
		if a.Order != b.Order {
			return a.Order < b.Order
		}
		return a.Slug < b.Slug
	})
	return ps, problems
}

// Check is the push's check: the limits, and every page loads. Its error
// names every problem, one per line.
func Check(files []File) error {
	size := 0
	for _, f := range files {
		size += len(f.Source)
	}
	if why := Over(len(files), size); why != "" {
		return fmt.Errorf("%s (%d pages, %d bytes; at most %d pages, 2 MiB)", why, len(files), size, MaxPages)
	}
	if _, problems := Load(files); len(problems) > 0 {
		return &Problems{List: problems}
	}
	return nil
}

// Problems are the pages that do not load.
type Problems struct{ List []string }

func (p *Problems) Error() string {
	n := "1 help page does not load"
	if len(p.List) != 1 {
		n = fmt.Sprintf("%d help pages do not load", len(p.List))
	}
	return n + ":\n  " + strings.Join(p.List, "\n  ")
}

// All is every page, in list order.
func (ps *Pages) All() []*Page {
	if ps == nil {
		return nil
	}
	return ps.list
}

// Len is the number of pages.
func (ps *Pages) Len() int { return len(ps.All()) }

// Get is the page with this slug, or nil.
func (ps *Pages) Get(slug string) *Page {
	if ps == nil {
		return nil
	}
	return ps.bySlug[slug]
}

// Topic is the pages with this topic (case-insensitive).
func (ps *Pages) Topic(t string) []*Page {
	var out []*Page
	for _, p := range ps.All() {
		for _, x := range p.Topics {
			if strings.EqualFold(x, t) {
				out = append(out, p)
				break
			}
		}
	}
	return out
}

// About is the pages whose Commands name a verb or group (its words after
// the store: "coll query"), or a group above it ("coll"); with below, also
// a verb under it (for a group's help).
func (ps *Pages) About(words string, below bool) []*Page {
	var out []*Page
	for _, p := range ps.All() {
		for _, c := range p.Commands {
			if c == words || strings.HasPrefix(words, c+" ") || (below && strings.HasPrefix(c, words+" ")) {
				out = append(out, p)
				break
			}
		}
	}
	return out
}

// Nearest is the slug closest to word (for "did you mean"), or "".
func (ps *Pages) Nearest(word string) string {
	best, bestD := "", 0
	for _, p := range ps.All() {
		d := distance(word, p.Slug)
		if strings.HasPrefix(p.Slug, word) || strings.HasPrefix(word, p.Slug) {
			d = min(d, 1)
		}
		if best == "" || d < bestD {
			best, bestD = p.Slug, d
		}
	}
	if best == "" || bestD > max(2, len(word)/3) {
		return ""
	}
	return best
}

// distance is the Levenshtein distance between two strings.
func distance(a, b string) int {
	ra, rb := []rune(a), []rune(b)
	prev := make([]int, len(rb)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ra); i++ {
		cur := make([]int, len(rb)+1)
		cur[0] = i
		for j := 1; j <= len(rb); j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			cur[j] = min(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
		}
		prev = cur
	}
	return prev[len(rb)]
}

// Hit is a page that a search found, with its score and up to three lines
// that hold the words.
type Hit struct {
	Page  *Page
	Score int
	Lines []string
}

// Search finds the pages that hold every word of q (case-insensitive), best
// first: words in the slug or title count most, then in the short, topics
// or commands, then the number of lines that hold them.
func (ps *Pages) Search(q string) []Hit {
	words := Words(q)
	if len(words) == 0 {
		return nil
	}
	var hits []Hit
	for _, p := range ps.All() {
		d := Doc{
			Name:  []string{p.Slug, p.Title},
			Short: append(append([]string{p.Short, p.SubTitle}, p.Topics...), p.Commands...),
			Lines: strings.Split(p.Content, "\n"),
		}
		if score, lines := d.Score(words); score > 0 {
			hits = append(hits, Hit{Page: p, Score: score, Lines: lines})
		}
	}
	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].Score != hits[j].Score {
			return hits[i].Score > hits[j].Score
		}
		return hits[i].Page.Slug < hits[j].Page.Slug
	})
	return hits
}

// Words splits a query into lowercase words.
func Words(q string) []string {
	return strings.Fields(strings.ToLower(q))
}

// Doc is something a search scores: its name fields, its short fields and
// its lines (the verbs' search builds one per verb).
type Doc struct {
	Name  []string
	Short []string
	Lines []string
}

// MaxLine is how many characters of a matching line a hit shows.
const MaxLine = 160

// Score is how well d holds words (0 when a word is nowhere in it), and up
// to three of its lines that hold one, those with the most words first.
func (d Doc) Score(words []string) (int, []string) {
	low := func(ss []string) string { return strings.ToLower(strings.Join(ss, "\n")) }
	name, short := low(d.Name), low(d.Short)
	lower := make([]string, len(d.Lines))
	for i, l := range d.Lines {
		lower[i] = strings.ToLower(l)
	}
	score := 0
	for _, w := range words {
		found := false
		if strings.Contains(name, w) {
			score, found = score+10, true
		}
		if strings.Contains(short, w) {
			score, found = score+5, true
		}
		n := 0
		for _, l := range lower {
			if strings.Contains(l, w) {
				n++
			}
		}
		if n > 0 {
			score, found = score+min(n, 5), true
		}
		if !found {
			return 0, nil
		}
	}
	type cand struct{ i, n int }
	var cands []cand
	for i, l := range lower {
		t := strings.TrimSpace(l)
		if t == "" || strings.HasPrefix(t, "```") {
			continue
		}
		n := 0
		for _, w := range words {
			if strings.Contains(l, w) {
				n++
			}
		}
		if n > 0 {
			cands = append(cands, cand{i, n})
		}
	}
	sort.SliceStable(cands, func(a, b int) bool { return cands[a].n > cands[b].n })
	var uniq []cand
	seenLine := map[string]bool{}
	for _, c := range cands {
		if k := strings.Join(strings.Fields(lower[c.i]), " "); !seenLine[k] && len(uniq) < 3 {
			seenLine[k] = true
			uniq = append(uniq, c)
		}
	}
	cands = uniq
	sort.Slice(cands, func(a, b int) bool { return cands[a].i < cands[b].i })
	lines := []string{}
	for _, c := range cands {
		l := strings.TrimSpace(d.Lines[c.i])
		if r := []rune(l); len(r) > MaxLine {
			l = string(r[:MaxLine-1]) + "…"
		}
		lines = append(lines, l)
	}
	return score, lines
}
