package apps

import (
	"strings"
	"testing"
)

// slop.docs (SLOP3-054): globs of the app's help pages.
func TestManifestDocs(t *testing.T) {
	m, err := Parse([]byte(`{"slop": {"docs": ["docs/*.md", "guides/**/*.md"]}}`))
	if err != nil || len(m.Slop.Docs) != 2 {
		t.Fatalf("parse: %v %+v", err, m)
	}
	if m, err := Parse([]byte(`{"slop": {}}`)); err != nil || m.Slop.Docs != nil {
		t.Fatalf("no docs: %v %+v", err, m)
	}
	for raw, want := range map[string]string{
		`{"slop": {"docs": []}}`:             "slop.docs: 1 to 16 globs",
		`{"slop": {"docs": ["docs/*"]}}`:     `slop.docs: "docs/*" is not a relative glob of .md files`,
		`{"slop": {"docs": ["/docs/*.md"]}}`: "not a relative glob",
		`{"slop": {"docs": ["../x/*.md"]}}`:  "not a relative glob",
		`{"slop": {"docs": "docs/*.md"}}`:    "cannot unmarshal",
		`{"slop": {"docs": ["a.md","b.md","c.md","d.md","e.md","f.md","g.md","h.md","i.md","j.md","k.md","l.md","m.md","n.md","o.md","p.md","q.md"]}}`: "1 to 16",
	} {
		if _, err := Parse([]byte(raw)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: want an error about %s, got %v", raw, want, err)
		}
	}
}
