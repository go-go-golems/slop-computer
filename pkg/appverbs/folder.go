package appverbs

// FolderSource reads verb files from a folder on disk (SLOP3-038): the
// source of a folder alias, so that verbs can run before the app is pushed.
// The result is a Source like the one app.verbs returns, so it goes through
// the same Scan and Execute.

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/bmatcuk/doublestar/v4"

	"github.com/go-go-golems/slop-computer/pkg/apphelp"
)

// The limits app.verbs applies to an app's verb files (pkg/commands).
const (
	maxFolderFiles = 200
	maxFolderBytes = 2 << 20
)

// FolderSource reads the verb files of dir. When dir or its parent holds an
// app.json with slop.verbs, its include globs choose the files, relative to
// that app.json, exactly as for the pushed app; otherwise every .js and .ts
// file under dir is a verb file (node_modules and dot directories skipped).
// The app.json's slop.docs globs choose its help pages the same way
// (SLOP3-054), so that slop <alias> <store> help shows them before a push.
func FolderSource(dir string) (*Source, error) {
	dir, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	if fi, err := os.Stat(dir); err != nil || !fi.IsDir() {
		return nil, fmt.Errorf("%s is not a folder", dir)
	}
	root, include := dir, []string{"**/*.js", "**/*.ts"}
	var docs []string
	src := &Source{App: filepath.Base(dir)}
	for _, d := range []string{dir, filepath.Dir(dir)} {
		var m struct {
			Type string `json:"type"`
			Slop struct {
				Verbs *struct {
					Alias   string   `json:"alias"`
					Include []string `json:"include"`
					Title   string   `json:"title"`
				} `json:"verbs"`
				Docs []string `json:"docs"`
			} `json:"slop"`
		}
		b, err := os.ReadFile(filepath.Join(d, "app.json"))
		if err != nil || json.Unmarshal(b, &m) != nil || m.Slop.Verbs == nil {
			continue
		}
		root, include = d, m.Slop.Verbs.Include
		src.App, src.Type, src.Alias, src.Title, src.Include = filepath.Base(d), m.Type, m.Slop.Verbs.Alias, m.Slop.Verbs.Title, include
		docs = m.Slop.Docs
		break
	}
	var bad []string
	for _, g := range docs {
		if !apphelp.ValidGlob(g) {
			bad = append(bad, fmt.Sprintf("app.json: slop.docs: %q is not a relative glob of .md files in the tree", g))
		}
	}
	if len(bad) > 0 {
		src.DocsProblem, docs = strings.Join(bad, "; "), nil
	}
	total, docTotal := 0, 0
	err = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, p)
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if p != root && (d.Name() == "node_modules" || strings.HasPrefix(d.Name(), ".")) {
				return filepath.SkipDir
			}
			return nil
		}
		page := apphelp.Match(docs, rel)
		if !matchAny(include, rel) && !page {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		if page {
			docTotal += len(b)
			src.Docs = append(src.Docs, File{Path: rel, Source: string(b)})
			if !matchAny(include, rel) {
				return nil
			}
		}
		if len(src.Files) == maxFolderFiles {
			return fmt.Errorf("%s has more than %d verb files", root, maxFolderFiles)
		}
		if total += len(b); total > maxFolderBytes {
			return fmt.Errorf("%s's verb files are over %d bytes", root, maxFolderBytes)
		}
		src.Files = append(src.Files, File{Path: rel, Source: string(b)})
		return nil
	})
	if err != nil {
		return nil, err
	}
	if why := apphelp.Over(len(src.Docs), docTotal); why != "" {
		src.Docs, src.DocsProblem = nil, root+" has "+why+": none are shown"
	}
	return src, nil
}

func matchAny(globs []string, p string) bool {
	for _, g := range globs {
		if ok, _ := doublestar.Match(g, p); ok {
			return true
		}
	}
	return false
}
