// Package cliconfig is the CLI's configuration (SLOP3-038): names for
// server URLs (remotes), the default remote, and the alias registry of app
// verbs. It is read from the user file (~/.config/slop/config.yaml, or
// $SLOP_CONFIG) and from project files: .slop.yml and .slop.local.yml in
// every directory from the git work-tree root down to the current one,
// nearer files overriding farther ones and .local overriding its committed
// neighbour. Tokens are not here: they stay in credentials.json, keyed by
// server URL (pkg/client).
package cliconfig

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	glazedconfig "github.com/go-go-golems/glazed/pkg/config"
	"gopkg.in/yaml.v3"
)

// The project files' names: committed, and the person's own (not
// committed). The user file has neither name.
const (
	ProjectFile      = ".slop.yml"
	LocalProjectFile = ".slop.local.yml"
)

// Alias is one entry of the alias registry: a top-level command that runs
// an app's verbs on one remote, always against the one store named on the
// command line. Source says where the verb files come from: "" follows the
// target store (app.verbs, as slop on does), "store:<store>" is a pinned
// copy taken from that store, and anything else is a folder.
type Alias struct {
	Remote   string `yaml:"remote"`
	App      string `yaml:"app,omitempty"`
	Source   string `yaml:"source,omitempty"`
	Snapshot int64  `yaml:"snapshot,omitempty"` // pinned: the app snapshot installed
	Digest   string `yaml:"digest,omitempty"`   // pinned: TreeDigest of the installed files

	// Dir is the directory of the file that declared the alias: a folder
	// source is relative to it.
	Dir string `yaml:"-"`
}

// The kinds of alias (SLOP3-038 design doc, section 5.6).
const (
	KindFollow = "follow"
	KindPinned = "pinned"
	KindFolder = "folder"
)

// Kind is the alias's kind, from its source.
func (a Alias) Kind() string {
	switch {
	case a.Source == "":
		return KindFollow
	case strings.HasPrefix(a.Source, "store:"):
		return KindPinned
	}
	return KindFolder
}

// Folder is a folder alias's absolute directory.
func (a Alias) Folder() string {
	if filepath.IsAbs(a.Source) || a.Dir == "" {
		return filepath.Clean(a.Source)
	}
	return filepath.Join(a.Dir, a.Source)
}

// PinnedStore is the store a pinned alias was installed from.
func (a Alias) PinnedStore() string { return strings.TrimPrefix(a.Source, "store:") }

// File is one configuration file as written.
type File struct {
	Default string            `yaml:"default,omitempty"`
	Remotes map[string]string `yaml:"remotes,omitempty"`
	Aliases map[string]Alias  `yaml:"aliases,omitempty"`
}

// Config is every file merged, lowest precedence first, with the file each
// key came from ("default", "remotes.<name>", "aliases.<name>").
type Config struct {
	File
	Origins map[string]string
	Files   []string
}

// UserPath is the user file: $SLOP_CONFIG, or config.yaml next to
// credentials.json in the user's configuration directory.
func UserPath() string {
	if p := os.Getenv("SLOP_CONFIG"); p != "" {
		return p
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = filepath.Join(os.Getenv("HOME"), ".config")
	}
	return filepath.Join(dir, "slop", "config.yaml")
}

// Candidate is a file the discovery considers, found or not.
type Candidate struct {
	Path  string `json:"path" yaml:"path"`
	Layer string `json:"layer" yaml:"layer"` // user or project
	Found bool   `json:"found" yaml:"found"`
}

// Candidates lists every file Load would read for cwd, in precedence order
// (lowest first), and whether it exists.
func Candidates(cwd string) []Candidate {
	out := []Candidate{{Path: UserPath(), Layer: "user", Found: isFile(UserPath())}}
	for _, d := range projectDirs(cwd) {
		for _, n := range []string{ProjectFile, LocalProjectFile} {
			p := filepath.Join(d, n)
			out = append(out, Candidate{Path: p, Layer: "project", Found: isFile(p)})
		}
	}
	return out
}

// projectDirs are the directories whose project files apply in cwd: from
// the git work-tree root (the nearest ancestor with a .git entry, a
// directory in a clone and a file in a worktree or submodule) down to cwd,
// farthest first. Outside a work tree only cwd applies, so a file above a
// repository never leaks into it. The walk uses os.Stat, not git: the CLI
// runs once per command, and a stat walk starts no process and is not
// redirected by GIT_DIR in a hook.
func projectDirs(cwd string) []string {
	cwd = filepath.Clean(cwd)
	dirs := []string{cwd}
	for d := cwd; ; {
		if _, err := os.Stat(filepath.Join(d, ".git")); err == nil {
			slices.Reverse(dirs)
			return dirs
		}
		parent := filepath.Dir(d)
		if parent == d {
			return []string{cwd} // no work tree
		}
		d = parent
		dirs = append(dirs, d)
	}
}

// Load reads and merges the user file and the project files for cwd. A file
// that does not decode (a typo, an unknown key such as token) is an error
// naming the file.
func Load(ctx context.Context, cwd string) (*Config, error) {
	files, _, err := glazedconfig.NewPlan(
		glazedconfig.WithLayerOrder(glazedconfig.LayerUser, glazedconfig.LayerRepo),
		glazedconfig.WithDedupePaths(),
	).Add(
		glazedconfig.SourceSpec{Name: "slop-user-config", Layer: glazedconfig.LayerUser, SourceKind: "user-config", Optional: true,
			Discover: func(context.Context) ([]string, error) { return found(UserPath()), nil }},
		glazedconfig.SourceSpec{Name: "slop-project-files", Layer: glazedconfig.LayerRepo, SourceKind: "project-config", Optional: true,
			Discover: func(context.Context) ([]string, error) { return projectFiles(cwd), nil }},
	).Resolve(ctx)
	if err != nil {
		return nil, err
	}
	c := &Config{File: File{Remotes: map[string]string{}, Aliases: map[string]Alias{}}, Origins: map[string]string{}}
	for _, f := range files {
		part, err := ReadFile(f.Path)
		if err != nil {
			return nil, err
		}
		c.merge(part, f.Path)
	}
	return c, nil
}

func projectFiles(cwd string) []string {
	var out []string
	for _, d := range projectDirs(cwd) {
		for _, n := range []string{ProjectFile, LocalProjectFile} {
			out = append(out, found(filepath.Join(d, n))...)
		}
	}
	return out
}

func found(p string) []string {
	if isFile(p) {
		return []string{p}
	}
	return nil
}

func isFile(p string) bool {
	fi, err := os.Stat(p)
	return err == nil && !fi.IsDir()
}

// merge applies one file over what is there: default replaced, remotes and
// aliases replaced key by key.
func (c *Config) merge(part *File, path string) {
	if part.Default != "" {
		c.Default, c.Origins["default"] = part.Default, path
	}
	for n, u := range part.Remotes {
		c.Remotes[n], c.Origins["remotes."+n] = u, path
	}
	for n, a := range part.Aliases {
		a.Dir = filepath.Dir(path)
		c.Aliases[n], c.Origins["aliases."+n] = a, path
	}
	c.Files = append(c.Files, path)
}

// ReadFile decodes one configuration file strictly: unknown keys are errors,
// with the file and line. A missing or empty file is an empty File.
func ReadFile(path string) (*File, error) {
	f := &File{}
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return f, nil
	}
	if err != nil {
		return nil, err
	}
	dec := yaml.NewDecoder(bytes.NewReader(b))
	dec.KnownFields(true)
	if err := dec.Decode(f); err != nil && !errors.Is(err, io.EOF) {
		return nil, fmt.Errorf("%s: %w (the keys are default, remotes and aliases; tokens belong in credentials.json, written by slop auth login)", path, err)
	}
	return f, nil
}

// RemoteURL turns a remote name or a URL into a normalized URL. A value
// with "://" is a URL; anything else must be a remote.
func (c *Config) RemoteURL(nameOrURL string) (string, error) {
	v := strings.TrimSpace(nameOrURL)
	if strings.Contains(v, "://") {
		return NormalizeURL(v), nil
	}
	if u, ok := c.Remotes[v]; ok {
		return NormalizeURL(u), nil
	}
	if len(c.Remotes) == 0 {
		return "", fmt.Errorf("no remote named %q: add it with slop remote add %s <url>, or give a URL", v, v)
	}
	names := make([]string, 0, len(c.Remotes))
	for n := range c.Remotes {
		names = append(names, n)
	}
	sort.Strings(names)
	return "", fmt.Errorf("no remote named %q; the remotes are %s (slop remote ls)", v, strings.Join(names, ", "))
}

// DefaultURL is the default remote's URL and the file that chose it; ""
// when no file sets a default.
func (c *Config) DefaultURL() (string, string, error) {
	if c.Default == "" {
		return "", "", nil
	}
	u, err := c.RemoteURL(c.Default)
	if err != nil {
		return "", c.Origins["default"], fmt.Errorf("default %q (%s): %w", c.Default, c.Origins["default"], err)
	}
	return u, c.Origins["default"], nil
}

// NormalizeURL lower-cases a URL's scheme and host and drops a trailing
// slash, a query and a fragment: the key of a server in credentials.json
// and in the verb cache.
func NormalizeURL(s string) string {
	norm := strings.TrimRight(strings.TrimSpace(s), "/")
	if u, err := url.Parse(norm); err == nil && u.Host != "" {
		u.Scheme, u.Host = strings.ToLower(u.Scheme), strings.ToLower(u.Host)
		u.RawQuery, u.Fragment = "", ""
		u.Path = strings.TrimRight(u.Path, "/")
		norm = u.String()
	}
	return norm
}

// UpdateUser reads the user file, lets change edit it, and writes it back
// (a temporary file renamed over it). Only the user file is written by the
// CLI; project files are people's.
func UpdateUser(change func(*File) error) error {
	p := UserPath()
	f, err := ReadFile(p)
	if err != nil {
		return err
	}
	if err := change(f); err != nil {
		return err
	}
	b, err := yaml.Marshal(f)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

// TreeDigest is SLOP3-034's digest of a set of files: SHA-256 over the files
// sorted by path, each contributing its path, a NUL byte and the SHA-256 of
// its bytes, written tree-<first 12 hex digits>. It depends only on paths
// and contents.
func TreeDigest(files map[string][]byte) string {
	paths := make([]string, 0, len(files))
	for p := range files {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	h := sha256.New()
	for _, p := range paths {
		sum := sha256.Sum256(files[p])
		h.Write([]byte(p))
		h.Write([]byte{0})
		h.Write(sum[:])
	}
	return "tree-" + hex.EncodeToString(h.Sum(nil))[:12]
}
