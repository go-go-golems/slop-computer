// Package appverbs runs an app's command-line verbs (SLOP3-016).
//
// An app lists JavaScript files under slop.verbs in its manifest. The CLI
// fetches their sources with app.verbs (from any store that runs the app, as
// anyone who may view that store), scans them with go-go-goja's jsverbs
// (goja's parser, no cgo), builds Glazed commands, and runs a verb in a goja
// runtime inside the CLI. The runtime has one native module, slop, scoped to
// the one store the command was run on: every call it makes is a verb call
// with the person's token, so the store's rules and the person's level apply
// exactly as for the page. Verbs reach no file system, process or network.
package appverbs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/dop251/goja"
	"github.com/dop251/goja_nodejs/require"
	glazedcli "github.com/go-go-golems/glazed/pkg/cli"
	"github.com/go-go-golems/glazed/pkg/cmds"
	"github.com/go-go-golems/glazed/pkg/cmds/values"
	"github.com/go-go-golems/go-go-goja/pkg/jsverbs"
	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/jsrt"
	"github.com/go-go-golems/slop-computer/pkg/tscompile"
	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Caller calls a server verb as the person (pkg/client.Client does).
type Caller interface {
	Call(verb string, args map[string]any) (any, error)
}

// File is one source file of an app's verbs.
type File struct {
	Path   string `json:"path"`
	Source string `json:"source"`
}

// Source is what app.verbs answers for a store.
type Source struct {
	Store     string   `json:"store"`
	Type      string   `json:"type,omitempty"`
	App       string   `json:"app"`
	Snapshot  int64    `json:"snapshot"`
	Alias     string   `json:"alias,omitempty"`
	Title     string   `json:"title,omitempty"`
	Include   []string `json:"include,omitempty"`
	Unchanged bool     `json:"unchanged,omitempty"`
	Files     []File   `json:"files"`
	// Actions are the store's actor actions, sent when the app ships no
	// verbs, so the error can point to slop call.
	Actions []string `json:"actions,omitempty"`
	// Docs are the app's help pages (slop.docs, SLOP3-054) as written, and
	// DocsProblem why the server sent none although there are some.
	Docs        []File `json:"docs,omitempty"`
	DocsProblem string `json:"docsProblem,omitempty"`
	// Format is the cache's format, written by the CLI (cacheFormat).
	Format int `json:"format,omitempty"`
}

// cacheFormat marks cache entries that hold the help pages (SLOP3-054). An
// entry an older CLI wrote has no pages although the server has them; it is
// fetched again once.
const cacheFormat = 2

// Key is the cache key of a source: app@snapshot.
func (s *Source) Key() string { return fmt.Sprintf("%s@%d", s.App, s.Snapshot) }

var safeName = regexp.MustCompile(`[^A-Za-z0-9._@-]+`)

// Fetch returns the verb sources of the app a store runs. With a cache
// directory, the sources of each app@snapshot are kept there and app.verbs
// only confirms that the store still runs that snapshot.
func Fetch(c Caller, store, cacheDir string) (*Source, error) {
	have := ""
	var cached *Source
	if cacheDir != "" {
		if b, err := os.ReadFile(filepath.Join(cacheDir, "stores", safeName.ReplaceAllString(store, "_"))); err == nil {
			have = strings.TrimSpace(string(b))
			cached = readCached(cacheDir, have)
			if cached == nil {
				have = ""
			}
		}
	}
	args := map[string]any{"store": store}
	if have != "" {
		args["have"] = have
	}
	res, err := c.Call("app.verbs", args)
	if err != nil {
		return nil, err
	}
	var src Source
	if err := remarshal(res, &src); err != nil {
		return nil, fmt.Errorf("app.verbs: %w", err)
	}
	if src.Unchanged && cached != nil {
		cached.Store = store
		return cached, nil
	}
	if cacheDir != "" && src.Snapshot > 0 {
		writeCached(cacheDir, store, &src)
	}
	return &src, nil
}

func readCached(dir, key string) *Source {
	b, err := os.ReadFile(filepath.Join(dir, "apps", safeName.ReplaceAllString(key, "_")+".json"))
	if err != nil {
		return nil
	}
	var s Source
	if json.Unmarshal(b, &s) != nil || s.Key() != key || s.Format != cacheFormat {
		return nil
	}
	return &s
}

func writeCached(dir, store string, s *Source) {
	_ = os.MkdirAll(filepath.Join(dir, "apps"), 0o700)
	_ = os.MkdirAll(filepath.Join(dir, "stores"), 0o700)
	s.Format = cacheFormat
	if b, err := json.Marshal(s); err == nil {
		_ = os.WriteFile(filepath.Join(dir, "apps", safeName.ReplaceAllString(s.Key(), "_")+".json"), b, 0o600)
	}
	_ = os.WriteFile(filepath.Join(dir, "stores", safeName.ReplaceAllString(store, "_")), []byte(s.Key()), 0o600)
}

// languageTS marks a verb file jsverbs read as TypeScript.
const languageTS = "typescript"

// scanOptions are jsverbs' defaults plus TypeScript (SLOP3-024): a .ts verb
// file is compiled (slop's Actor profile) for the scan, and again with the
// metadata jsverbs appends to it before it runs, as go-go-goja's xgoja does.
func scanOptions() jsverbs.ScanOptions {
	o := jsverbs.DefaultScanOptions()
	o.Extensions = append(o.Extensions, ".ts", ".mts", ".cts")
	o.SourceTransform = func(f jsverbs.SourceFile) (jsverbs.SourceFile, error) {
		if !tscompile.Is(f.Path) {
			return f, nil
		}
		out, err := tscompile.Compile(f.Path, f.Source, tscompile.Actor, nil)
		if err != nil {
			return f, err
		}
		f.OriginalSource = append([]byte(nil), f.Source...)
		f.Source, f.Language = out.Code, languageTS
		return f, nil
	}
	o.RuntimeTransform = func(in jsverbs.RuntimeTransformInput) ([]byte, error) {
		src := []byte(in.Prelude)
		if in.Language != languageTS {
			src = append(src, in.Source...)
			return append(src, in.Overlay...), nil
		}
		src = append(append(append(src, in.OriginalSource...), '\n'), in.Overlay...)
		out, err := tscompile.Compile(in.RelPath, src, tscompile.Actor, nil)
		if err != nil {
			return nil, err
		}
		return out.Code, nil
	}
	return o
}

// Registry is a source's scanned verbs, with what jsverbs does not keep:
// each verb's stdin field (SLOP3-053).
type Registry struct {
	*jsverbs.Registry
	stdin map[*jsverbs.VerbSpec]*StdinField
}

// Stdin is the verb's stdin field, or nil.
func (r *Registry) Stdin(v *jsverbs.VerbSpec) *StdinField {
	if r == nil {
		return nil
	}
	return r.stdin[v]
}

// Scan reads a source's files into a registry. Only functions with
// __verb__ metadata become commands; the other files (shared code such as
// core.js) are there for require().
func Scan(src *Source) (*Registry, error) {
	files := make([]jsverbs.SourceFile, 0, len(src.Files))
	strip := commonDir(src.Files)
	for _, f := range src.Files {
		files = append(files, jsverbs.SourceFile{Path: strings.TrimPrefix(f.Path, strip), Source: []byte(f.Source)})
	}
	opts := scanOptions()
	stdin := newStdinParser()
	opts.Parser = stdin
	reg, err := jsverbs.ScanSources(files, opts)
	if err != nil {
		return nil, err
	}
	if err := stdin.err(); err != nil {
		return nil, err
	}
	r := &Registry{Registry: reg, stdin: map[*jsverbs.VerbSpec]*StdinField{}}
	for _, v := range reg.Verbs() {
		found := stdin.fields[v.File.RelPath+"#"+v.FunctionName]
		if len(found) > 1 {
			names := make([]string, 0, len(found))
			for _, f := range found {
				names = append(names, "--"+f.Flag)
			}
			slices.Sort(names)
			return nil, fmt.Errorf("%s: %s: a verb reads stdin into one field at most, not %s", v.SourceRef(), v.FullPath(), strings.Join(names, " and "))
		}
		for _, f := range found {
			r.stdin[v] = f
		}
	}
	if err := topLevel(reg); err != nil {
		return nil, err
	}
	if err := reservedHelp(reg); err != nil {
		return nil, err
	}
	argumentHelp(reg)
	stdinHelp(r)
	if err := checkTypes(reg); err != nil {
		return nil, err
	}
	return r, nil
}

// topLevel moves the verbs of the folder's index.js that give no parents to
// the top (jsverbs names them "index …"). Look verbs up with Lookup, not
// reg.Verb, which still knows them by the old path.
func topLevel(reg *jsverbs.Registry) error {
	seen := map[string]string{}
	for _, v := range reg.Verbs() {
		if v.File != nil && v.File.RelPath == "index"+path.Ext(v.File.RelPath) && len(v.Parents) == 1 && v.Parents[0] == "index" {
			v.Parents = nil
		}
		if other, dup := seen[v.FullPath()]; dup {
			return fmt.Errorf("two verbs named %q (%s, %s)", v.FullPath(), other, v.SourceRef())
		}
		seen[v.FullPath()] = v.SourceRef()
	}
	return nil
}

// argumentHelp adds an Arguments block to the help of each verb with
// positional fields: Glazed lists only flags, so a field's help for <name>
// was never shown (SLOP3-026, P-8).
func argumentHelp(reg *jsverbs.Registry) {
	for _, v := range reg.Verbs() {
		var names []string
		for _, p := range v.Params {
			if f := v.Fields[p.Name]; f != nil && f.Argument {
				names = append(names, p.Name)
			}
		}
		for n, f := range v.Fields {
			if f.Argument && !slices.Contains(names, n) {
				names = append(names, n)
			}
		}
		if len(names) == 0 {
			continue
		}
		var b strings.Builder
		for _, n := range names {
			f, help := v.Fields[n], v.Fields[n].Help
			if help == "" {
				help = "(no help given)"
			}
			if f.Required {
				help += " (required)"
			}
			fmt.Fprintf(&b, "\n  %-14s %s", "<"+n+">", help)
		}
		long := strings.TrimSpace(v.Long)
		if long == "" {
			long = v.Short
		}
		v.Long = long + "\n\nArguments:" + b.String()
	}
}

// glazedOnly are the flags Glazed adds to every command, which mean nothing
// to an app verb's user (SLOP3-026, P-4). They still work; help hides them.
var glazedOnly = []string{"config-file", "print-parsed-fields", "print-schema", "print-yaml"}

func hideGlazedFlags(c *cobra.Command) {
	for _, n := range glazedOnly {
		if c.Flags().Lookup(n) != nil {
			_ = c.Flags().MarkHidden(n)
		}
	}
	for _, sub := range c.Commands() {
		hideGlazedFlags(sub)
	}
}

// outputAsFormat reads slop's -o/--output as Glazed's --format on an app
// verb that has --format and no output flag of its own: the rest of the CLI
// takes -o json, and two persona agents typed it here (SLOP3-026, R-14).
func outputAsFormat(parent *cobra.Command, args []string) []string {
	target, _, err := parent.Find(args)
	if err != nil || target == nil || target.Flags().Lookup("format") == nil || target.Flags().Lookup("output") != nil {
		return args
	}
	out := make([]string, 0, len(args))
	for _, a := range args {
		switch {
		case a == "-o" || a == "--output":
			out = append(out, "--format")
		case strings.HasPrefix(a, "--output="):
			out = append(out, "--format="+strings.TrimPrefix(a, "--output="))
		case strings.HasPrefix(a, "-o") && len(a) > 2 && !strings.HasPrefix(a, "--"):
			out = append(out, "--format="+strings.TrimPrefix(strings.TrimPrefix(a, "-o"), "="))
		default:
			out = append(out, a)
		}
	}
	return out
}

// Lookup finds a verb by its command path ("clip add", or "add" at the top).
func Lookup(reg *Registry, fullPath string) (*jsverbs.VerbSpec, bool) {
	for _, v := range reg.Verbs() {
		if v.FullPath() == fullPath {
			return v, true
		}
	}
	return nil, false
}

// commonDir is the folder every verb file is in ("verbs/"), or "". A verb
// without parents is placed under its file's path, read from inside that
// folder: verbs/index.js puts it at the top (slop tl <store> add, see topLevel), and
// verbs/tally.js under "tally". Read from the tree's root, the folder's name
// came first (verbs tally add) and nothing reached the top (SLOP3-026, P-3).
// Requires between the files stay relative, so they resolve the same.
func commonDir(files []File) string {
	if len(files) == 0 {
		return ""
	}
	dir := path.Dir(files[0].Path)
	for _, f := range files[1:] {
		for dir != "." && dir != "/" && !strings.HasPrefix(f.Path, dir+"/") {
			dir = path.Dir(dir)
		}
	}
	if dir == "." || dir == "/" {
		return ""
	}
	return dir + "/"
}

// Option configures Execute.
type Option func(*options)

type options struct {
	stdin *Stdin
	cmd   string // the command line before the verb's words, for messages
}

// WithStdin gives the verbs that declare a stdin field the CLI's standard
// input (SLOP3-053). Without it, nothing is piped: such a verb gets its
// inline flag, its default, or a "pipe it in" error.
func WithStdin(in Stdin) Option { return func(o *options) { o.stdin = &in } }

// Execute runs one command line (the words after the store) against a
// source's verbs on b. use is the command path shown in help, such as
// ["slop", "pb", "Kitchen"]; its last word is how the person named the store.
func Execute(ctx context.Context, src *Source, c Caller, b Board, use []string, short string, args []string, stdout, stderr io.Writer, opts ...Option) error {
	use = dispatchWords(use, b)
	reg, err := Scan(src)
	if err != nil {
		return fmt.Errorf("%s's verbs: %w", src.Key(), err)
	}
	commands, err := Commands(reg, c, b, stderr, append([]Option{func(o *options) { o.cmd = strings.Join(use, " ") }}, opts...)...)
	if err != nil {
		return err
	}
	// One cobra command per word of use, so help reads "slop pb Kitchen clip add".
	top := &cobra.Command{Use: use[0], SilenceUsage: true, SilenceErrors: true}
	top.CompletionOptions.DisableDefaultCmd = true
	parent := top
	for _, w := range use[1:] {
		c := &cobra.Command{Use: w}
		parent.AddCommand(c)
		parent = c
	}
	parent.Short = short
	if err := glazedcli.AddCommandsToRootCommand(parent, commands, nil, glazedcli.WithParserConfig(glazedcli.CobraParserConfig{
		MiddlewaresFunc: glazedcli.CobraCommandDefaultMiddlewares,
	})); err != nil {
		return err
	}
	hideGlazedFlags(parent)
	strictVerbGroups(parent)
	noteLists(parent)
	// The app's help pages (SLOP3-054): the help word, and the pages named
	// in --help.
	pages, problems := loadPages(src, reg)
	app := src.Key()
	if src.Snapshot == 0 {
		app = src.App
	}
	h := &appHelp{app: app, prefix: strings.Join(use, " "), pages: pages, problems: problems, reg: reg, parent: parent}
	h.link()
	parent.AddCommand(h.command())
	args = outputAsFormat(parent, args)
	top.SetArgs(append(append([]string{}, use[1:]...), args...))
	top.SetOut(stdout)
	top.SetErr(stderr)
	// each verb's positional arguments, by its command path, for flagError
	args2 := map[string][]string{}
	prefix := strings.Join(use, " ")
	for _, v := range reg.Verbs() {
		for name, f := range v.Fields {
			if f != nil && f.Argument {
				args2[prefix+" "+v.FullPath()] = append(args2[prefix+" "+v.FullPath()], name)
			}
		}
	}
	top.SetFlagErrorFunc(func(c *cobra.Command, err error) error { return flagError(c, err, args2[c.CommandPath()]) })
	return top.ExecuteContext(ctx)
}

// strictVerbGroups makes a group of verbs refuse a word that is none of
// them (round g-2 G2-14: an unknown word printed the group's help and
// exited 0), naming the nearest verb and the group's help.
func strictVerbGroups(c *cobra.Command) {
	for _, sub := range c.Commands() {
		strictVerbGroups(sub)
	}
	if c.HasParent() && c.HasSubCommands() && c.Run == nil && c.RunE == nil {
		c.Args = cobra.ArbitraryArgs
		c.SuggestionsMinimumDistance = 2
		c.RunE = func(cmd *cobra.Command, args []string) error {
			if len(args) == 0 {
				return cmd.Help()
			}
			return unknownVerb(cmd, args[0])
		}
	}
}

// ListNote is what every row verb's help says about -o json (round g-4
// G4-9: q show -o json is a one-element list, and agents parsed it as an
// object): Glazed prints rows, so JSON is always a list.
const ListNote = "Output: rows. -o json prints a JSON list, also for one answer (a one-element list: jq '.[0]'); -o yaml, -o table and --output-fields work as for any rows."

// noteLists adds ListNote to the help of every verb that prints rows (it
// has Glazed's --format, which -o and --output become); a verb that prints
// text (q tree) has no -o.
func noteLists(c *cobra.Command) {
	for _, sub := range c.Commands() {
		noteLists(sub)
	}
	if c.HasSubCommands() || c.Flags().Lookup("format") == nil {
		return
	}
	long := strings.TrimSpace(c.Long)
	if long == "" {
		long = c.Short
	}
	c.Long = long + "\n\n" + ListNote
}

// unknownVerb is the error for a word that is none of group's verbs.
func unknownVerb(group *cobra.Command, word string) error {
	names := []string{}
	for _, s := range group.Commands() {
		if !s.Hidden && s.Name() != "help" {
			names = append(names, s.Name())
		}
	}
	hint := ""
	if s := group.SuggestionsFor(word); len(s) > 0 {
		hint = fmt.Sprintf("; did you mean %q?", s[0])
	}
	return fmt.Errorf("unknown command %q for %q%s: its verbs are %s (%s --help)", word, group.CommandPath(), hint, strings.Join(names, ", "), group.CommandPath())
}

var unknownFlag = regexp.MustCompile(`unknown flag: --([A-Za-z0-9-]+)`)

// flagError names the positional form of a flag that is now an argument
// (round g-2 G2-6: rec ls --question E2 once worked; it is rec ls E2), and
// the command's help for any other unknown flag.
func flagError(c *cobra.Command, err error, positional []string) error {
	// a group's unknown word followed by a flag (lab snapshot -o json):
	// the word is what is wrong, not the flag (round g-3 G3-10)
	if a := c.Flags().Args(); c.HasSubCommands() && len(a) > 0 {
		return unknownVerb(c, a[0])
	}
	// a verb that prints text has no -o (round g-4 G4-6: q tree -o json)
	if c.Flags().Lookup("format") == nil && (strings.Contains(err.Error(), "'o' in -o") || strings.Contains(err.Error(), "--output")) {
		hint := ""
		if p := c.Parent(); p != nil {
			// a sibling that returns one item as data (Tap's board inspect, SLOP3-057) before ls
			for _, name := range []string{"inspect", "ls"} {
				if sib, _, ferr := p.Find([]string{name}); ferr == nil && sib != nil && sib != p && sib != c {
					hint = "; for data, " + sib.CommandPath() + " -o json"
					break
				}
			}
		}
		return fmt.Errorf("%w: %s prints text and has no -o%s (%s --help)", err, c.CommandPath(), hint, c.CommandPath())
	}
	if m := unknownFlag.FindStringSubmatch(err.Error()); m != nil {
		for _, a := range positional {
			if a == m[1] {
				return fmt.Errorf("%w: %s takes the %s as an argument: %s <%s> (%s --help)", err, c.Name(), a, c.CommandPath(), a, c.CommandPath())
			}
		}
	}
	return fmt.Errorf("%w (%s --help lists its flags)", err, c.CommandPath())
}

// dispatchWords returns the command path with a store word Cobra can
// dispatch on. Cobra names a command after the first word of its Use line,
// so a title with spaces ("Kitchen Board") would register as "Kitchen" and
// the command line would never reach the verbs (SLOP3-017 F4). Such a name
// is replaced by the store's id: help then shows a command that runs, and
// the title stays in the description.
func dispatchWords(use []string, b Board) []string {
	if len(use) == 0 {
		return use
	}
	out := append([]string{}, use...)
	last := out[len(out)-1]
	if last == "" || strings.ContainsAny(last, " \t\r\n") || strings.HasPrefix(last, "-") {
		out[len(out)-1] = b.ID
	}
	return out
}

// Board is the store a command runs on.
type Board struct {
	ID    string
	Title string
	Type  string
	App   string
	Via   string // how the verb was reached: cli, mcp or verb (board().via)
}

// Commands builds the Glazed commands of a registry, each running locally
// on b through c.
func Commands(reg *Registry, c Caller, b Board, stderr io.Writer, opts ...Option) ([]cmds.Command, error) {
	o := options{}
	for _, f := range opts {
		f(&o)
	}
	return reg.CommandsWithInvoker(invoker(reg, c, b, stderr, o))
}

// invoker runs a verb in a fresh goja runtime whose only native module is
// slop, scoped to b. A verb's stdin field gets its value first: from Values
// (app.verb), or on the command line from the inline flag, the piped stdin
// (o.stdin) or its default.
func invoker(reg *Registry, c Caller, b Board, stderr io.Writer, o options) jsverbs.VerbInvoker {
	return func(ctx context.Context, _ *jsverbs.Registry, verb *jsverbs.VerbSpec, parsed *values.Values) (interface{}, error) {
		sf := reg.Stdin(verb)
		var in *input
		if sf != nil {
			cmd := strings.TrimSpace(o.cmd + " " + verb.FullPath())
			var err error
			if in, err = sf.resolve(ctx, current(parsed, sf.Flag), o.stdin, verb.FullPath(), cmd); err != nil {
				return nil, err
			}
		}
		var live io.Reader
		var hardStop func()
		if sf != nil && sf.Stream && in != nil && in.live != nil {
			live = in.live
			// Glazed cancels a command's context on Ctrl-C (and then exits
			// 0). A stream ends its input on the first Ctrl-C instead, so
			// that what arrived is still handed over; the second stops it.
			// Every other end of the context (SIGTERM, a deadline) still
			// ends the verb: only signal.NotifyContext's Ctrl-C cause is
			// left to the stream.
			parent := ctx
			detached, cancel := context.WithCancelCause(context.WithoutCancel(parent))
			defer cancel(nil)
			forward := context.AfterFunc(parent, func() {
				if c := context.Cause(parent); c == nil || c.Error() != "interrupt signal received" {
					cancel(context.Cause(parent))
				}
			})
			defer forward()
			ctx = detached
			hardStop = func() { cancel(errors.New("stopped by a second Ctrl-C")) }
		}
		vm := goja.New()
		jsrt.ForAppCode(vm)
		r := require.NewRegistry(require.WithLoader(reg.RequireLoader()))
		r.RegisterNativeModule("slop", Module(c, b))
		req := r.Enable(vm)
		installConsole(vm, stderr)
		stop := context.AfterFunc(ctx, func() { vm.Interrupt(verb.FullPath() + ": " + context.Cause(ctx).Error()) })
		defer stop()
		var s *stream
		if sf != nil {
			if parsed == nil {
				parsed = values.New()
			}
			var v goja.Value
			var err error
			if sf.Stream {
				s = newStream(vm, sf, in, live, verb.FullPath(), hardStop)
				defer s.finish()
				v, err = s.object()
			} else {
				v, err = sf.toJS(vm, in)
			}
			if err != nil {
				return nil, fmt.Errorf("%s: --%s: %w", verb.FullPath(), sf.Flag, err)
			}
			if err := setValue(reg, verb, parsed, sf.Flag, v); err != nil {
				return nil, err
			}
		}
		out, err := reg.InvokeInVM(ctx, vm, func(p string) (goja.Value, error) { return req.Require(p) }, verb, parsed)
		if err != nil {
			return nil, unwrap(err)
		}
		if p, pending := out.(*goja.Promise); pending {
			if s == nil {
				return nil, errors.New(verb.FullPath() + ": the verb's promise never settled")
			}
			return s.drive(ctx, p)
		}
		return out, nil
	}
}

// Module is the slop module verbs see: require("slop").board() is the store
// the command runs on, and nothing else.
func Module(c Caller, b Board) require.ModuleLoader {
	return func(vm *goja.Runtime, module *goja.Object) {
		exports := module.Get("exports").(*goja.Object)
		_ = exports.Set("board", func(call goja.FunctionCall) goja.Value {
			if a := call.Argument(0); !goja.IsUndefined(a) && !goja.IsNull(a) {
				s := a.String()
				if s != b.ID && !strings.EqualFold(s, b.Title) {
					panic(vm.NewTypeError("this command runs on %s only, not %q", b.name(), s))
				}
			}
			return boardObject(vm, c, b)
		})
	}
}

func (b Board) name() string {
	if b.Title != "" {
		return fmt.Sprintf("%q (%s)", b.Title, b.ID)
	}
	return b.ID
}

func boardObject(vm *goja.Runtime, c Caller, b Board) *goja.Object {
	o := vm.NewObject()
	call := func(verb string, args map[string]any) goja.Value {
		res, err := c.Call(verb, args)
		if err != nil {
			panic(jsError(vm, err))
		}
		return vm.ToValue(plain(res))
	}
	obj := func(v goja.Value) map[string]any {
		if v == nil || goja.IsUndefined(v) || goja.IsNull(v) {
			return map[string]any{}
		}
		m, _ := v.Export().(map[string]any)
		if m == nil {
			panic(vm.NewTypeError("expected an object"))
		}
		return m
	}
	_ = o.Set("id", b.ID)
	_ = o.Set("title", b.Title)
	_ = o.Set("type", b.Type)
	_ = o.Set("app", b.App)
	_ = o.Set("via", b.Via)
	_ = o.Set("call", func(action string, args goja.Value) goja.Value {
		return call("actor.call", map[string]any{"store": b.ID, "action": action, "args": obj(args)})
	})
	_ = o.Set("me", func() goja.Value { return call("whoami", nil) })
	_ = o.Set("meta", func() goja.Value { return call("store.meta", map[string]any{"id": b.ID}) })
	// show: store.show for this store (its app, where it is mounted and each mount's
	// API routes), what a verb needs to tell a program its HTTP endpoint (SLOP3-056)
	_ = o.Set("show", func() goja.Value { return call("store.show", map[string]any{"store": b.ID}) })
	docs := vm.NewObject()
	_ = docs.Set("get", func(path string) goja.Value {
		return call("docs.get", map[string]any{"store": b.ID, "path": path})
	})
	_ = docs.Set("query", func(coll string, q goja.Value) goja.Value {
		args := obj(q)
		args["store"], args["coll"] = b.ID, coll
		return call("docs.query", args)
	})
	_ = docs.Set("set", func(path string, data, opts goja.Value) goja.Value {
		args := map[string]any{"store": b.ID, "path": path, "data": obj(data)}
		if o := obj(opts); o["ifVersion"] != nil {
			args["ifVersion"] = o["ifVersion"]
		}
		return call("docs.set", args)
	})
	_ = docs.Set("update", func(path string, data goja.Value) goja.Value {
		return call("docs.update", map[string]any{"store": b.ID, "path": path, "data": obj(data)})
	})
	_ = docs.Set("rm", func(path string) goja.Value {
		return call("docs.rm", map[string]any{"store": b.ID, "path": path})
	})
	_ = o.Set("docs", docs)
	return o
}

// jsError turns a server error into a JavaScript Error with its code, and
// its details as e.extra (an actor's fix and the values it allows: round
// g-1 lost them here, so no Grove refusal reached the CLI with its fix).
func jsError(vm *goja.Runtime, err error) goja.Value {
	e := vm.NewGoError(err)
	var ae *client.APIError
	var ve *verbs.Error
	var extra any
	switch {
	case errors.As(err, &ae):
		_ = e.Set("code", ae.Code)
		_ = e.Set("message", ae.Message)
		extra = ae.Extra
	case errors.As(err, &ve):
		_ = e.Set("code", ve.Code)
		_ = e.Set("message", ve.Message)
		extra = ve.Extra
	}
	if extra != nil {
		var plainExtra any // through JSON: typed details become plain objects
		if b, jerr := json.Marshal(extra); jerr == nil && json.Unmarshal(b, &plainExtra) == nil {
			_ = e.Set("extra", vm.ToValue(plainExtra))
		}
	}
	return e
}

// unwrap turns a goja exception into its message, without the stack; an
// error that carries a code (a server refusal the verb let escape, or one
// it threw itself with .code) keeps it.
//
// Reading a thrown object (its code, message or toString) runs the verb's own
// code again, outside any JavaScript frame: what that throws, or an interrupt
// while it runs, would panic in the host. Such a value is reported as
// unreadable instead.
func unwrap(err error) error {
	var out error
	func() {
		defer func() {
			if r := recover(); r != nil {
				out = errors.New("the verb threw a value that cannot be read")
			}
		}()
		out = unwrapException(err)
	}()
	return out
}

func unwrapException(err error) error {
	var ex *goja.Exception
	if errors.As(err, &ex) {
		return thrown(ex.Value())
	}
	return err
}

// thrown is a value the verb threw (or rejected its promise with) as an
// error. Reading it runs the verb's code: call it under a recover.
func thrown(v goja.Value) error {
	if obj, ok := v.(*goja.Object); ok {
		if c := obj.Get("code"); c != nil && !goja.IsUndefined(c) && !goja.IsNull(c) {
			msg := v.String()
			if m := obj.Get("message"); m != nil && !goja.IsUndefined(m) {
				msg = m.String()
			}
			out := &verbs.Error{Code: c.String(), Message: msg}
			if x := obj.Get("extra"); x != nil && !goja.IsUndefined(x) && !goja.IsNull(x) {
				if m, ok := x.Export().(map[string]any); ok && len(m) > 0 {
					out.Extra = m // the fix the server or the verb gave
				}
			}
			return out
		}
	}
	return errors.New(v.String())
}

func installConsole(vm *goja.Runtime, w io.Writer) {
	if w == nil {
		w = io.Discard
	}
	con := vm.NewObject()
	logf := func(call goja.FunctionCall) goja.Value {
		parts := make([]string, len(call.Arguments))
		for i, a := range call.Arguments {
			if o, ok := a.(*goja.Object); ok && o.ClassName() != "Function" {
				if b, err := json.Marshal(o.Export()); err == nil {
					parts[i] = string(b)
					continue
				}
			}
			parts[i] = a.String()
		}
		_, _ = fmt.Fprintln(w, strings.Join(parts, " "))
		return goja.Undefined()
	}
	for _, k := range []string{"log", "info", "warn", "error", "debug"} {
		_ = con.Set(k, logf)
	}
	_ = vm.Set("console", con)
}

// plain turns decoded JSON (json.Number from the client) into values goja
// converts naturally.
func plain(v any) any {
	switch x := v.(type) {
	case json.Number:
		if i, err := x.Int64(); err == nil {
			return i
		}
		f, _ := x.Float64()
		return f
	case map[string]any:
		for k, e := range x {
			x[k] = plain(e)
		}
		return x
	case []any:
		for i, e := range x {
			x[i] = plain(e)
		}
		return x
	}
	return v
}

func remarshal(in, out any) error {
	b, err := json.Marshal(in)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}
