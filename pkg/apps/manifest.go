// Package apps reads app manifests (app.json): a store is an app when its
// tree holds one. The capabilities block keeps the claude.ai contract's
// shape (parsed by rt.ParseManifest); slop-specific fields sit under slop.
package apps

import (
	"encoding/json"
	"fmt"
	"path"
	"regexp"
	"strings"

	"github.com/go-go-golems/slop-computer/pkg/apphelp"
	"github.com/go-go-golems/slop-computer/pkg/rt"
)

// File is the manifest's name in a store's tree.
const File = "app.json"

// Manifest is a parsed app.json.
type Manifest struct {
	Title    string `json:"title,omitempty"`
	Page     string `json:"page,omitempty"`     // the HTML entry (default index.html when present)
	NotFound string `json:"notFound,omitempty"` // static sites: the page a missing path gets, with a 404
	Actor    string `json:"actor,omitempty"`    // the server entry, actor.js
	Type     string `json:"type,omitempty"`     // the store type this app runs on and creates
	Slop     Slop   `json:"slop"`

	Caps rt.Caps `json:"-"`
}

// Slop is the slop-specific part of a manifest.
type Slop struct {
	Reads    map[string]Read `json:"reads,omitempty"`    // read aliases
	Fetch    []string        `json:"fetch,omitempty"`    // origins the actor may request
	Secrets  []string        `json:"secrets,omitempty"`  // secret names the actor may read
	Platform []string        `json:"platform,omitempty"` // stores.create, mounts.set, grants.set
	Modules  []string        `json:"modules,omitempty"`  // Go modules the actor uses once an admin trusts the app with them
	Verbs    *Verbs          `json:"verbs,omitempty"`    // command-line verbs (SLOP3-016)
	Imports  *Imports        `json:"imports,omitempty"`  // bare import names: vendored packages (SLOP3-024)
	Docs     []string        `json:"docs,omitempty"`     // globs of the app's help pages, markdown (SLOP3-054)
}

// Imports maps bare import names to files in the tree: what slop vendor
// writes for the packages it adds. Pages get page as an import map; the
// actor's require finds actor's names after slop's own modules.
type Imports struct {
	Page  map[string]string `json:"page,omitempty"`
	Actor map[string]string `json:"actor,omitempty"`
}

// MaxImports is how many names each side of Imports may map.
const MaxImports = 256

// Verbs declares an app's command-line verbs: JavaScript files in its tree,
// scanned by the CLI with go-go-goja's jsverbs and run as the person, on one
// store that runs the app (slop on <store> …, slop <alias> <store> …).
type Verbs struct {
	Alias   string   `json:"alias,omitempty"` // a short command: slop <alias> <store> …
	Include []string `json:"include"`         // globs of the verb files and the files they require
	Title   string   `json:"title,omitempty"` // a document whose "title" field names a store (board/meta)
}

// Read is one read alias: the store type it expects.
type Read struct {
	Type string `json:"type"`
}

var aliasRe = regexp.MustCompile(`^[a-z][a-z0-9-]{0,15}$`)

// importName is a bare import name: a package (lit, @lit/context) and maybe
// a subpath (preact/hooks, lit/decorators.js). Relative names (./x) and URLs
// are never mapped.
var importName = regexp.MustCompile(`^(@[a-z0-9][a-z0-9._~-]*/)?[a-z0-9][a-z0-9._~-]*(/[A-Za-z0-9._~@-]+)*$`)

// inTree reports a relative path inside the tree.
func inTree(p string) bool {
	return !strings.HasPrefix(p, "/") && path.Clean(p) == p && !strings.HasPrefix(p, "..")
}

// Platform capabilities an app may ask for.
var Platform = map[string]bool{"stores.create": true, "mounts.set": true, "grants.set": true}

// Modules are the Go modules an app may declare (registered by the server;
// each needs an admin's app.trust before use() returns it).
var Modules = map[string]bool{"system": true, "workshop": true}

// Parse reads and checks app.json.
func Parse(raw []byte) (*Manifest, error) {
	var m Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil, fmt.Errorf("app.json: %v", err)
	}
	caps, err := rt.ParseManifest(raw, rt.SlopPermissions)
	if err != nil {
		return nil, fmt.Errorf("app.json: %v", err)
	}
	m.Caps = caps
	for _, f := range []struct{ name, v string }{{"page", m.Page}, {"notFound", m.NotFound}, {"actor", m.Actor}} {
		if f.v != "" && !inTree(f.v) {
			return nil, fmt.Errorf("app.json: %s must be a relative path in the tree", f.name)
		}
	}
	if im := m.Slop.Imports; im != nil {
		for side, names := range map[string]map[string]string{"page": im.Page, "actor": im.Actor} {
			if len(names) > MaxImports {
				return nil, fmt.Errorf("app.json: slop.imports.%s: at most %d names", side, MaxImports)
			}
			for name, p := range names {
				if !importName.MatchString(name) {
					return nil, fmt.Errorf("app.json: slop.imports.%s: %q is not a bare import name", side, name)
				}
				if p == "" || !inTree(p) {
					return nil, fmt.Errorf("app.json: slop.imports.%s: %s: %q is not a relative path in the tree", side, name, p)
				}
			}
		}
	}
	for _, p := range m.Slop.Platform {
		if !Platform[p] {
			return nil, fmt.Errorf("app.json: slop.platform: unknown %q", p)
		}
	}
	for _, name := range m.Slop.Modules {
		if !Modules[name] {
			return nil, fmt.Errorf("app.json: slop.modules: unknown %q", name)
		}
	}
	if v := m.Slop.Verbs; v != nil {
		if v.Alias != "" && !aliasRe.MatchString(v.Alias) {
			return nil, fmt.Errorf("app.json: slop.verbs.alias: a lowercase word of at most 16 letters, digits or -")
		}
		if len(v.Include) == 0 || len(v.Include) > 16 {
			return nil, fmt.Errorf("app.json: slop.verbs.include: 1 to 16 globs")
		}
		for _, g := range v.Include {
			if g == "" || strings.HasPrefix(g, "/") || strings.Contains(g, "..") {
				return nil, fmt.Errorf("app.json: slop.verbs.include: %q is not a relative glob in the tree", g)
			}
		}
		if v.Title != "" && !rt.ValidDocPath(v.Title) {
			return nil, fmt.Errorf("app.json: slop.verbs.title: %q is not a document path", v.Title)
		}
	}
	if d := m.Slop.Docs; d != nil {
		if len(d) == 0 || len(d) > 16 {
			return nil, fmt.Errorf("app.json: slop.docs: 1 to 16 globs")
		}
		for _, g := range d {
			if !apphelp.ValidGlob(g) {
				return nil, fmt.Errorf("app.json: slop.docs: %q is not a relative glob of .md files in the tree (docs/*.md)", g)
			}
		}
	}
	for alias, r := range m.Slop.Reads {
		if alias == "" || r.Type == "" {
			return nil, fmt.Errorf("app.json: slop.reads: each alias needs a type")
		}
	}
	return &m, nil
}

// Entry is the page a request for the app's root serves.
func (m *Manifest) Entry() string {
	if m != nil && m.Page != "" {
		return m.Page
	}
	return "index.html"
}

// Live reports whether the app needs a live host: it declares a
// capability, or has server code.
func (m *Manifest) Live() bool { return m != nil && (m.Caps.IsApp() || m.Actor != "") }
