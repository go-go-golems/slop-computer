// Package desktopapi evaluates an app's desktop file (SLOP-015) the way Slop
// Desktop does, to print and check its plan: `slop desktop plan`.
//
// An app that declares capabilities.desktop ships a desktop file (entry)
// and the files it imports or reads (include). The CLI gets them with the
// verb app.desktop (or from a folder), compiles each to CommonJS with
// pkg/tscompile, and runs the entry's default export in goja with the
// builder library from web/desktop-api (assets/desktop-api.js, built and
// stamped by make desktop-api). The result is the IR as JSON: the same IR
// Slop Desktop's app process computes in Node.
package desktopapi

import (
	"context"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/bmatcuk/doublestar/v4"
	"github.com/dop251/goja"
	"github.com/dop251/goja_nodejs/require"

	"github.com/go-go-golems/slop-computer/pkg/apps"
	"github.com/go-go-golems/slop-computer/pkg/jsrt"
	"github.com/go-go-golems/slop-computer/pkg/tscompile"
)

//go:embed assets/desktop-api.js
var library string

// Kit is the testing kit for app authors: an ES module with plan,
// simulate, file and text (`slop desktop kit` writes it into an app).
//
//go:embed assets/desktop-testing.mjs
var Kit string

// File is one file of an app's desktop code.
type File struct {
	Path     string `json:"path"`
	Source   string `json:"source"`
	Encoding string `json:"encoding,omitempty"` // "base64" for a file that is not text
}

// Source is a store's desktop code, as app.desktop returns it.
type Source struct {
	Store    string   `json:"store"`
	App      string   `json:"app"`
	Snapshot int64    `json:"snapshot"`
	Title    string   `json:"title,omitempty"`
	Entry    string   `json:"entry"`
	Include  []string `json:"include"`
	Features []string `json:"features"`
	Level    string   `json:"level"`
	Files    []File   `json:"files"`
	Note     string   `json:"note,omitempty"`
}

// Caller calls a verb (pkg/client.Client satisfies it).
type Caller interface {
	Call(verb string, args map[string]any) (any, error)
}

// Fetch returns the desktop code of the app store runs.
func Fetch(c Caller, store string) (*Source, error) {
	res, err := c.Call("app.desktop", map[string]any{"store": store})
	if err != nil {
		return nil, err
	}
	b, err := json.Marshal(res)
	if err != nil {
		return nil, err
	}
	var s Source
	if err := json.Unmarshal(b, &s); err != nil {
		return nil, fmt.Errorf("app.desktop: %w", err)
	}
	if s.Entry == "" {
		if s.Note != "" {
			return nil, errors.New(s.Note)
		}
		return nil, fmt.Errorf("%s declares no desktop capability", store)
	}
	return &s, nil
}

// FolderSource reads an app folder: its app.json's capabilities.desktop and
// the files include matches.
func FolderSource(dir string) (*Source, error) {
	raw, err := os.ReadFile(filepath.Join(dir, apps.File))
	if err != nil {
		return nil, err
	}
	m, err := apps.Parse(raw)
	if err != nil {
		return nil, err
	}
	d := m.Caps.Desktop
	if d == nil {
		return nil, fmt.Errorf("%s: app.json declares no desktop capability (capabilities.desktop)", dir)
	}
	s := &Source{Store: filepath.Base(dir), App: filepath.Base(dir), Title: m.Title, Entry: d.Entry, Include: d.Include,
		Features: d.Features, Level: d.Level}
	err = filepath.WalkDir(dir, func(p string, e os.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(dir, p)
		rel = filepath.ToSlash(rel)
		for _, g := range d.Include {
			if ok, _ := doublestar.Match(g, rel); ok {
				b, err := os.ReadFile(p)
				if err != nil {
					return err
				}
				if utf8.Valid(b) {
					s.Files = append(s.Files, File{Path: rel, Source: string(b)})
				} else {
					s.Files = append(s.Files, File{Path: rel, Source: base64.StdEncoding.EncodeToString(b), Encoding: "base64"})
				}
				break
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Slice(s.Files, func(i, j int) bool { return s.Files[i].Path < s.Files[j].Path })
	return s, nil
}

// Error is a DesktopError from the builder: its code, the first line of its
// message, where in the app's code, and a hint.
type Error struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	At      string `json:"at,omitempty"`
	Hint    string `json:"hint,omitempty"`
}

func (e *Error) Error() string {
	s := e.Message
	if e.Hint != "" {
		s += "\n  " + e.Hint
	}
	if e.At != "" {
		s += "\n  at " + e.At
	}
	return s
}

// Options are what plan may know besides the files.
type Options struct {
	Platform string        // darwin, win32 or linux (default darwin)
	Timeout  time.Duration // default 10 s
}

func isCode(p string) bool {
	switch path.Ext(p) {
	case ".js", ".mjs", ".cjs", ".ts", ".mts", ".cts":
		return !strings.HasSuffix(p, ".d.ts")
	}
	return false
}

// Plan evaluates s's entry and returns its IR as JSON. An error in the app's
// code is an *Error.
func Plan(ctx context.Context, s *Source, o Options) (json.RawMessage, error) {
	if o.Platform == "" {
		o.Platform = "darwin"
	}
	if o.Timeout == 0 {
		o.Timeout = 10 * time.Second
	}
	code := map[string][]byte{}
	texts := map[string]string{}
	for _, f := range s.Files {
		if f.Encoding != "" {
			continue // binary files are not readable at build time
		}
		texts[f.Path] = f.Source
		if !isCode(f.Path) {
			continue
		}
		out, err := tscompile.Compile(f.Path, []byte(f.Source), tscompile.Actor, nil)
		if err != nil {
			return nil, err
		}
		code[f.Path] = out.Code
	}
	if _, ok := code[s.Entry]; !ok {
		return nil, fmt.Errorf("%s: no %s among the desktop files (include: %s)", s.App, s.Entry, strings.Join(s.Include, ", "))
	}
	vm := goja.New()
	jsrt.ForAppCode(vm)
	reg := require.NewRegistry(require.WithLoader(func(p string) ([]byte, error) {
		p = strings.TrimPrefix(path.Clean("/"+p), "/")
		for _, cand := range []string{p, p + ".js", p + ".ts", p + "/index.js"} {
			if b, ok := code[cand]; ok {
				return b, nil
			}
		}
		return nil, require.ModuleFileDoesNotExistError
	}))
	req := reg.Enable(vm)
	stop := context.AfterFunc(ctx, func() { vm.Interrupt(context.Cause(ctx)) })
	defer stop()
	timer := time.AfterFunc(o.Timeout, func() { vm.Interrupt(fmt.Sprintf("%s did not finish its plan within %s", s.Entry, o.Timeout)) })
	defer timer.Stop()
	if _, err := vm.RunScript("desktop-api.js", library); err != nil {
		return nil, fmt.Errorf("loading the desktop library: %w", err)
	}
	mod, err := req.Require("./" + s.Entry)
	if err != nil {
		return nil, jsError(vm, err)
	}
	entry := mod.ToObject(vm).Get("default")
	if entry == nil || goja.IsUndefined(entry) {
		entry = mod
	}
	planFn, ok := goja.AssertFunction(vm.Get("SlopDesktop").ToObject(vm).Get("plan"))
	if !ok {
		return nil, errors.New("the desktop library has no plan function")
	}
	opts, _ := json.Marshal(map[string]any{
		"app": s.App, "store": s.Store, "snapshot": s.Snapshot, "platform": o.Platform,
		"features": s.Features, "files": texts,
	})
	out, err := planFn(goja.Undefined(), entry, vm.ToValue(string(opts)))
	if err != nil {
		return nil, jsError(vm, err)
	}
	return json.RawMessage(out.String()), nil
}

// jsError turns a thrown DesktopError into an *Error, and leaves other
// errors (syntax errors, interrupts) as they are.
func jsError(vm *goja.Runtime, err error) error {
	var ex *goja.Exception
	if !errors.As(err, &ex) {
		return err
	}
	o, ok := ex.Value().(*goja.Object)
	if !ok {
		return err
	}
	if name := o.Get("name"); name == nil || name.String() != "DesktopError" {
		return err
	}
	str := func(k string) string {
		v := o.Get(k)
		if v == nil || goja.IsUndefined(v) || goja.IsNull(v) {
			return ""
		}
		return v.String()
	}
	msg := str("message")
	if i := strings.IndexByte(msg, '\n'); i >= 0 {
		msg = msg[:i]
	}
	return &Error{Code: str("code"), Message: msg, At: str("at"), Hint: str("hint")}
}
