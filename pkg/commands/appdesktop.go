package commands

import (
	"context"
	"encoding/base64"
	"strconv"
	"unicode/utf8"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/authz"
	"github.com/go-go-golems/slop-computer/pkg/kernel"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// The desktop capability (SLOP-015): an app may ship a desktop file that
// Slop Desktop runs on the person's computer for a store of the app, and
// that `slop desktop plan` evaluates. app.desktop hands its files to anyone
// who can view a store that runs the app, at the snapshot the store runs,
// as app.verbs does for command-line verbs.

// AppDesktopIn is app.desktop's input.
type AppDesktopIn struct {
	Store string `json:"store" slop:"pos=1"`
	Have  string `json:"have,omitempty" jsonschema_description:"the app@snapshot the caller has cached; the answer is then unchanged: true when it still runs that"`
}

// AppDesktopOut is app.desktop's answer.
type AppDesktopOut struct {
	Store     string        `json:"store"`
	App       string        `json:"app"`
	Snapshot  int64         `json:"snapshot"`
	Title     string        `json:"title,omitempty"`
	Entry     string        `json:"entry,omitempty"`
	Include   []string      `json:"include,omitempty"`
	Features  []string      `json:"features"`
	Level     string        `json:"level,omitempty"`
	Unchanged bool          `json:"unchanged,omitempty"`
	Files     []DesktopFile `json:"files"`
	Note      string        `json:"note,omitempty"`
}

// DesktopFile is one file of an app's desktop code: text as it is, and
// anything else (icons) in base64.
type DesktopFile struct {
	Path     string `json:"path"`
	Source   string `json:"source"`
	Encoding string `json:"encoding,omitempty"` // "base64" for a file that is not UTF-8 text
}

func appDesktopVerbs(e appVerbsEnv) []*verbs.Verb {
	return []*verbs.Verb{
		verbs.Def[AppDesktopIn, AppDesktopOut]{Name: "app.desktop", Doc: "The desktop file of the app a store runs (capabilities.desktop): its entry, the files it reads, the features it may use, at the snapshot the store runs (Slop Desktop runs it; slop desktop plan evaluates it).", Action: authz.StoreRead, StoreArg: "store",
			Run: func(req verbs.Req, in AppDesktopIn) (AppDesktopOut, error) {
				return e.desktopSources(req.Context, req.Principal, in.Store, in.Have)
			}}.Verb(),
	}
}

func (e appVerbsEnv) desktopSources(ctx context.Context, p access.Principal, store, have string) (AppDesktopOut, error) {
	if _, _, err := e.open(ctx, p, store, rt.LevelView, "reading the app's desktop file"); err != nil {
		return AppDesktopOut{}, err
	}
	run, err := e.K.Running(ctx, store)
	if err != nil {
		return AppDesktopOut{}, err
	}
	out := AppDesktopOut{Store: store, App: run.App, Snapshot: run.N, Features: []string{}, Files: []DesktopFile{}}
	if run.Manifest != nil {
		out.Title = run.Manifest.Title
	}
	if run.N == 0 || run.Manifest == nil || run.Manifest.Caps.Desktop == nil {
		out.Note = store + " runs " + orNone(run.App) + ", which declares no desktop capability (capabilities.desktop in app.json)"
		return out, nil
	}
	d := run.Manifest.Caps.Desktop
	out.Entry, out.Include, out.Features, out.Level = d.Entry, d.Include, d.Features, d.Level
	if have != "" && have == out.App+"@"+strconv.FormatInt(out.Snapshot, 10) {
		out.Unchanged = true
		return out, nil
	}
	files, err := e.filesMatching(ctx, run, d.Include)
	if err != nil {
		return AppDesktopOut{}, err
	}
	found := false
	for _, f := range files {
		found = found || f.Path == d.Entry
	}
	if !found {
		return AppDesktopOut{}, verbs.Errf("not_found", "%s@%d has no %s (capabilities.desktop.entry); include must match it", run.App, run.N, d.Entry)
	}
	out.Files = files
	return out, nil
}

// filesMatching reads the files of the snapshot a store runs that match
// globs, as the platform (the app's store may be private), within the
// limits of app verbs.
func (e appVerbsEnv) filesMatching(ctx context.Context, run kernel.Running, globs []string) ([]DesktopFile, error) {
	as, err := e.K.Store(ctx, run.App)
	if err != nil {
		return nil, err
	}
	files, err := as.SnapshotFiles(ctx, run.N)
	if err != nil {
		return nil, err
	}
	out := []DesktopFile{}
	total := 0
	for _, f := range files {
		if !matchesAny(globs, f.Path) {
			continue
		}
		if len(out) == maxVerbFiles {
			return nil, verbs.Errf("resource_exhausted", "%s's desktop include matches more than %d files", run.App, maxVerbFiles)
		}
		b, err := as.ReadFile(f)
		if err != nil {
			return nil, err
		}
		if total += len(b); total > maxVerbBytes {
			return nil, verbs.Errf("resource_exhausted", "%s's desktop files are over %d bytes", run.App, maxVerbBytes)
		}
		if utf8.Valid(b) {
			out = append(out, DesktopFile{Path: f.Path, Source: string(b)})
		} else {
			out = append(out, DesktopFile{Path: f.Path, Source: base64.StdEncoding.EncodeToString(b), Encoding: "base64"})
		}
	}
	return out, nil
}
