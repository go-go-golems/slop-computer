// Package doc is slop's help: Glazed help entries embedded in the binary and
// shown by `slop help` (SLOP3-026). topics/ holds concepts and references,
// tutorials/ step-by-step guides, examples/ single tasks, applications/
// end-to-end uses of shipped apps. Every page must parse: the loader skips a
// page with bad frontmatter silently, so doc_test.go checks them all.
package doc

import (
	"bufio"
	"embed"
	"fmt"
	"io/fs"
	"strings"
	"sync"

	"github.com/go-go-golems/glazed/pkg/help"
)

//go:embed all:topics all:tutorials all:examples all:applications
var FS embed.FS

// AddDocToHelpSystem loads every page into the help system. The Glazed
// parser panics on some malformed frontmatter (a bare `on` in a list is a
// YAML bool); a bad page must cost the help, not the whole CLI.
func AddDocToHelpSystem(hs *help.HelpSystem) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("a help page did not parse: %v", r)
		}
	}()
	return hs.LoadSectionsFromFS(FS, ".")
}

var (
	slugsOnce sync.Once
	slugs     map[string]bool
)

// Has reports whether a page with this slug is embedded: store show names
// an app's page (slop help grove) only when there is one.
func Has(slug string) bool {
	slugsOnce.Do(func() {
		slugs = map[string]bool{}
		_ = fs.WalkDir(FS, ".", func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || !strings.HasSuffix(path, ".md") {
				return nil
			}
			f, err := FS.Open(path)
			if err != nil {
				return nil
			}
			defer f.Close()
			sc := bufio.NewScanner(f)
			for i := 0; sc.Scan() && i < 40; i++ {
				if v, ok := strings.CutPrefix(sc.Text(), "Slug:"); ok {
					slugs[strings.Trim(strings.TrimSpace(v), `"'`)] = true
					break
				}
			}
			return nil
		})
	})
	return slugs[slug]
}
