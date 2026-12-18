package cmds

// slop on <store> …: the command-line verbs an app ships (SLOP3-016). The
// verbs are JavaScript in the app's tree (manifest slop.verbs); this command
// fetches them for the store (app.verbs, cached per app snapshot), scans
// them with go-go-goja's jsverbs, and runs the rest of the command line
// against them, locally, with a slop module scoped to that store.
//
// Aliases (SLOP3-038) are entries of the configuration files
// (pkg/cliconfig), each bound to one remote: slop <alias> <store> … runs on
// that server and no other. They are added on request only, with slop alias
// add or slop on <store> --add-aliases; slop on prints the command that would
// add an app's alias.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"
	"golang.org/x/term"

	"github.com/go-go-golems/slop-computer/pkg/appverbs"
	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/doc"
)

// verbsDir is where app verbs are cached for a server: one directory per
// server URL (scheme, host and path), not per host, so that two servers on
// one host never share cached verbs (SLOP3-017 F5). The host prefix keeps
// the name readable; the hash keeps it distinct.
func verbsDir(server string) string {
	base, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(base, "slop", "verbs", serverKey(server))
}

func serverKey(server string) string {
	norm, host := cliconfig.NormalizeURL(server), ""
	if u, err := url.Parse(norm); err == nil && u.Host != "" {
		host = u.Host
	}
	if host == "" {
		host = "server"
	}
	sum := sha256.Sum256([]byte(norm))
	return strings.NewReplacer(":", "_", "/", "_").Replace(host) + "-" + hex.EncodeToString(sum[:6])
}

// builtinNames are the root's own commands; an alias may not take one. Filled
// by addAppCommands.
var builtinNames = map[string]bool{"on": true, "help": true, "completion": true}

// addAppCommands adds slop on and one command per alias of the configuration
// files that does not shadow a built-in command. A configuration file that
// does not decode turns the aliases off with one line on stderr, so that
// every other command, slop config paths included, still works.
func addAppCommands(root *cobra.Command) {
	for _, c := range root.Commands() {
		builtinNames[c.Name()] = true
	}
	root.AddCommand(onCommand())
	cfg, err := loadConfig()
	if err != nil {
		fmt.Fprintf(os.Stderr, "slop: aliases are off: %v (slop config paths lists the files)\n", err)
		return
	}
	for _, name := range sortedKeys(cfg.Aliases) {
		if builtinNames[name] || !commandName.MatchString(name) {
			continue // slop alias ls shows it
		}
		root.AddCommand(aliasCommand(name, cfg.Aliases[name]))
	}
}

func onCommand() *cobra.Command {
	return &cobra.Command{
		Use:                "on <store> [command…]",
		Short:              "Run the command-line verbs of the app a store runs (slop on <store> --help lists them)",
		DisableFlagParsing: true,
		Args:               cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return runOn(cmd, args)
		},
	}
}

func aliasCommand(name string, a cliconfig.Alias) *cobra.Command {
	short := "The " + a.App + " app's verbs on " + a.Remote + ": slop " + name + " <store> …"
	if a.Kind() == cliconfig.KindFolder {
		short = "Verbs from " + a.Folder() + " on " + a.Remote + ": slop " + name + " <store> …"
	}
	return &cobra.Command{
		Use:                name + " <store> [command…]",
		Short:              short,
		DisableFlagParsing: true,
		Args:               cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return runAlias(cmd, name, a, args)
		},
	}
}

// takeFlags takes the CLI's own flags out of a verb command line, whose
// command has flag parsing off (the verbs have their own flags): --server
// (into flagServer) and --add-aliases.
func takeFlags(args []string) (rest []string, addAliases bool) {
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case a == "--server" && i+1 < len(args):
			flagServer = args[i+1]
			i++
		case strings.HasPrefix(a, "--server="):
			flagServer = strings.TrimPrefix(a, "--server=")
		case a == "--add-aliases":
			addAliases = true
		default:
			rest = append(rest, a)
		}
	}
	return rest, addAliases
}

func wantsHelp(rest []string) bool {
	return len(rest) == 0 || rest[0] == "-h" || rest[0] == "--help"
}

// runOn is slop on <store> …: the server from --server, $SLOP_SERVER or the
// default; the verbs of the app the store runs.
func runOn(cmd *cobra.Command, args []string) error {
	migrateAliases()
	rest, add := takeFlags(args)
	if wantsHelp(rest) {
		_, _ = fmt.Fprintf(cmd.OutOrStdout(), "Usage: slop on <store> <command> [flags]\n\nRuns the verbs the app ships, on that store, as you. slop on <store> --help lists them.\n--add-aliases also adds the app's alias (slop alias add) for this server.\n")
		return nil
	}
	cfg, err := loadConfig()
	if err != nil {
		return err
	}
	c, err := client.ResolveWith(cfg, flagServer)
	if err != nil {
		return err
	}
	src, err := appverbs.Fetch(c, rest[0], verbsDir(c.Server))
	if err != nil {
		var ae *client.APIError
		if errors.As(err, &ae) && (ae.Code == "not_found" || ae.Code == "invalid_argument") {
			return fmt.Errorf("no store %q on %s (give a store id; titles work with an app's alias, such as slop pb <title>)", rest[0], c.Server)
		}
		return err
	}
	if err := noVerbs(rest[0], src, rest); err != nil {
		return err
	}
	offerAlias(cfg, c.Server, src, add, cmd.ErrOrStderr())
	board := appverbs.Board{ID: rest[0], Type: src.Type, App: src.App, Via: "cli"}
	if src.Title != "" {
		board.Title = titleOf(c, rest[0], src.Title)
	}
	return execute(cmd, src, c, board, "on", rest)
}

// noVerbs is the error for a store whose app ships no verbs. An app that
// ships help pages and no verbs still answers help (SLOP3-054): rest is the
// command line, the store first.
func noVerbs(store string, src *appverbs.Source, rest []string) error {
	if len(src.Files) > 0 {
		return nil
	}
	pages := ""
	if len(src.Docs) > 0 || src.DocsProblem != "" {
		if len(rest) > 1 && (rest[1] == "help" || rest[1] == "--help" || rest[1] == "-h") {
			return nil
		}
		pages = "; its help pages: slop on " + store + " help"
	}
	// An agent reaching for slop on <store> usually wants to run something;
	// with an actor, slop call does that (js-4 inventory-inherited).
	if len(src.Actions) > 0 {
		return fmt.Errorf("%s runs %s, which ships no command-line verbs%s; its actor's actions are %s: run one with slop call %s <action> '{…}' (slop store show %s lists them). Verbs are verbs/*.js files in the app's tree, see slop help app-verbs", store, src.App, pages, strings.Join(src.Actions, ", "), store, store)
	}
	return fmt.Errorf("%s runs %s, which ships no command-line verbs%s: they are verbs/*.js files in the app's own tree (slop pull %s <dir>, add them and a slop.verbs block to app.json, slop push), see slop help app-verbs", store, src.App, pages, src.App)
}

func execute(cmd *cobra.Command, src *appverbs.Source, c *client.Client, board appverbs.Board, name string, rest []string) error {
	label := board.ID
	if board.Title != "" {
		label = board.Title + " (" + board.ID + ")"
	}
	return appverbs.Execute(cmd.Context(), src, c, board, []string{"slop", name, rest[0]}, src.App+"'s verbs on "+label+appGuide(src), rest[1:], cmd.OutOrStdout(), cmd.ErrOrStderr(),
		appverbs.WithStdin(stdinOf(cmd.InOrStdin())))
}

// stdinOf is the CLI's standard input for a verb with a stdin field
// (SLOP3-053): a terminal is never read.
func stdinOf(r io.Reader) appverbs.Stdin {
	if f, ok := r.(*os.File); ok {
		return appverbs.Stdin{R: f, Terminal: term.IsTerminal(int(f.Fd()))}
	}
	return appverbs.Stdin{R: r}
}

// runAlias is slop <alias> <store> …: always on the alias's remote. A
// --server or $SLOP_SERVER naming another server is an error, so verbs
// from one server never receive another server's token (SLOP3-038, 5.5).
func runAlias(cmd *cobra.Command, name string, a cliconfig.Alias, args []string) error {
	rest, _ := takeFlags(args)
	if wantsHelp(rest) {
		_, _ = fmt.Fprintf(cmd.OutOrStdout(), "Usage: slop %s <store> <command> [flags]\n\nRuns %s's verbs on that store of %s, as you. slop %s <store> --help lists them.\n", name, orApp(a), a.Remote, name)
		return nil
	}
	cfg, err := loadConfig()
	if err != nil {
		return err
	}
	c, err := client.ResolveWith(cfg, a.Remote)
	if err != nil {
		return err
	}
	if o := firstSet(flagServer, os.Getenv("SLOP_SERVER")); o != "" {
		if u, err := cfg.RemoteURL(o); err != nil || u != c.Server {
			return fmt.Errorf("invalid_argument: %s runs on %s (%s), not on %s: for that server's stores use slop on <store> --server %s, or add an alias for it: slop alias add %s-%s --remote %s --app %s",
				name, a.Remote, c.Server, o, o, name, aliasSuffix(o), o, orApp(a))
		}
	}
	board, src, err := aliasSource(c, name, a, rest[0], cmd.ErrOrStderr())
	if err != nil {
		return err
	}
	if err := noVerbs(board.ID, src, rest); err != nil {
		return err
	}
	return execute(cmd, src, c, board, name, rest)
}

// aliasSource resolves an alias's target (a store id, or a title through the
// app's title document) and the verb files to run on it: what the target
// runs (follow), the installed copy (pinned, with a warning when the target
// runs another snapshot), or the folder (read now).
func aliasSource(c *client.Client, name string, a cliconfig.Alias, target string, stderr io.Writer) (appverbs.Board, *appverbs.Source, error) {
	switch a.Kind() {
	case cliconfig.KindFollow, cliconfig.KindPinned:
		board, src, err := resolveTarget(c, a, target)
		if err != nil {
			return board, nil, err
		}
		if src.App != a.App {
			return board, nil, wrongApp(name, board.ID, src.App, a.App)
		}
		if a.Kind() == cliconfig.KindFollow {
			return board, src, nil
		}
		if a.Dir != "" && a.Dir != filepath.Dir(cliconfig.UserPath()) {
			return board, nil, fmt.Errorf("%s is a pinned alias in %s: pinned aliases live in your own configuration file (slop alias add %s %s)", name, a.Dir, name, a.Source)
		}
		pinned, err := readInstalled(c.Server, name, a)
		if err != nil {
			return board, nil, err
		}
		if src.Snapshot != a.Snapshot {
			fmt.Fprintf(stderr, "%s runs %s@%d; %s is pinned at @%d (slop alias update %s)\n", board.ID, src.App, src.Snapshot, name, a.Snapshot, name)
		}
		pinned.Store = board.ID
		return board, pinned, nil
	}
	src, err := appverbs.FolderSource(a.Folder())
	if err != nil {
		return appverbs.Board{}, nil, err
	}
	if a.App == "" {
		return appverbs.Board{ID: target, Type: src.Type, App: src.App, Via: "cli"}, src, nil
	}
	board, now, err := resolveTarget(c, a, target)
	if err != nil {
		return board, nil, err
	}
	if now.App != a.App {
		return board, nil, wrongApp(name, board.ID, now.App, a.App)
	}
	src.Store = board.ID
	return board, src, nil
}

func wrongApp(name, store, runs, want string) error {
	return fmt.Errorf("invalid_argument: %s runs %s, not %s (alias %s); slop on %s runs %s's verbs", store, orNone(runs), want, name, store, orNone(runs))
}

// resolveTarget finds the store an alias runs on: by id, or by the title its
// app's title document gives a store (slop pb Kitchen), among your stores
// that run the alias's app.
func resolveTarget(c *client.Client, a cliconfig.Alias, arg string) (appverbs.Board, *appverbs.Source, error) {
	dir := verbsDir(c.Server)
	src, err := appverbs.Fetch(c, arg, dir)
	if err == nil {
		b := appverbs.Board{ID: arg, Type: src.Type, App: src.App, Via: "cli"}
		if src.Title != "" {
			b.Title = titleOf(c, arg, src.Title)
		}
		return b, src, nil
	}
	var ae *client.APIError
	if !errors.As(err, &ae) || (ae.Code != "not_found" && ae.Code != "invalid_argument") {
		return appverbs.Board{}, nil, err
	}
	res, err := c.Call("store.ls", nil)
	if err != nil {
		return appverbs.Board{}, nil, err
	}
	rows, _ := res.([]any)
	var ids []string
	for _, r := range rows {
		m, _ := r.(map[string]any)
		if id, _ := m["id"].(string); id != "" && m["app"] == a.App {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return appverbs.Board{}, nil, fmt.Errorf("no store %q on %s, and none of your stores there runs %s", arg, c.Server, a.App)
	}
	// The title document is the app's: any of its stores tells it.
	first, err := appverbs.Fetch(c, ids[0], dir)
	if err != nil {
		return appverbs.Board{}, nil, err
	}
	if first.Title == "" {
		return appverbs.Board{}, nil, fmt.Errorf("no store %q on %s (give a store id: %s names no title document)", arg, c.Server, a.App)
	}
	matches := []appverbs.Board{}
	for _, id := range ids {
		if t := titleOf(c, id, first.Title); strings.EqualFold(t, arg) {
			matches = append(matches, appverbs.Board{ID: id, Title: t, Type: first.Type, App: first.App, Via: "cli"})
		}
	}
	switch len(matches) {
	case 0:
		return appverbs.Board{}, nil, fmt.Errorf("none of your %s stores on %s is called %q (slop store ls lists them)", a.App, c.Server, arg)
	case 1:
		src, err := appverbs.Fetch(c, matches[0].ID, dir)
		return matches[0], src, err
	}
	found := []string{}
	for _, m := range matches {
		found = append(found, m.ID)
	}
	return appverbs.Board{}, nil, fmt.Errorf("%d of your %s stores are called %q: %s; give the id", len(matches), a.App, arg, strings.Join(found, ", "))
}

// offerAlias handles an app's alias after slop on: when no alias for this
// server runs the app, it prints the slop alias add command, or with add
// (--add-aliases) adds the alias.
func offerAlias(cfg *cliconfig.Config, server string, src *appverbs.Source, add bool, stderr io.Writer) {
	if src.Alias == "" {
		return
	}
	for _, a := range cfg.Aliases {
		if u, err := cfg.RemoteURL(a.Remote); err == nil && u == server && a.App == src.App {
			return
		}
	}
	if !add {
		fmt.Fprintf(stderr, "%s's verbs have the alias %s: slop alias add %s --app %s --remote %s (or slop on … --add-aliases)\n", src.App, src.Alias, src.Alias, src.App, remoteFor(cfg, server))
		return
	}
	remote, err := userRef(cfg, server)
	if err != nil {
		fmt.Fprintf(stderr, "Alias %s not added: %v\n", src.Alias, err)
		return
	}
	if err := addAlias(cfg, src.Alias, cliconfig.Alias{Remote: remote, App: src.App}); err != nil {
		fmt.Fprintf(stderr, "Alias %s not added: %v\n", src.Alias, err)
		return
	}
	fmt.Fprintf(stderr, "Added alias %s: slop %s <store> … runs %s's verbs on %s.\n", src.Alias, src.Alias, src.App, remote)
}

// remoteFor is the name of a remote whose URL is server, or server itself.
func remoteFor(cfg *cliconfig.Config, server string) string {
	for _, n := range sortedKeys(cfg.Remotes) {
		if cliconfig.NormalizeURL(cfg.Remotes[n]) == server {
			return n
		}
	}
	return server
}

// addAlias writes an alias to the user file. A name a built-in command
// has, or that an alias on another server (or of another app) already
// has, is refused with what to do instead.
func addAlias(cfg *cliconfig.Config, name string, a cliconfig.Alias) error {
	if err := checkAliasName(name); err != nil {
		return err
	}
	if old, ok := cfg.Aliases[name]; ok {
		ou, _ := cfg.RemoteURL(old.Remote)
		nu, _ := cfg.RemoteURL(a.Remote)
		if ou == nu && old.App == a.App && old.Source == a.Source {
			return nil // already there
		}
		return aliasConflict(cfg, name, old, a.Remote)
	}
	return cliconfig.UpdateUser(func(f *cliconfig.File) error {
		if f.Aliases == nil {
			f.Aliases = map[string]cliconfig.Alias{}
		}
		f.Aliases[name] = a
		return nil
	})
}

// checkAliasName refuses a name that is not a command word or is one of
// slop's own commands.
func checkAliasName(name string) error {
	if !commandName.MatchString(name) {
		return fmt.Errorf("invalid_argument: %q: an alias is lower-case letters, digits, - and _, starting with a letter", name)
	}
	if builtinNames[name] {
		return fmt.Errorf("invalid_argument: %s is one of slop's own commands; choose another name", name)
	}
	return nil
}

// aliasConflict is the error for a name another alias has.
func aliasConflict(cfg *cliconfig.Config, name string, old cliconfig.Alias, remote string) error {
	return fmt.Errorf("conflict: %s is %s's %s (%s); choose another name, for example: slop alias add %s-%s …", name, old.Remote, orApp(old), cfg.Origins["aliases."+name], name, aliasSuffix(remote))
}

// aliasSuffix makes a remote name or URL into a word for an alias name.
func aliasSuffix(remote string) string {
	if u, err := url.Parse(remote); err == nil && u.Hostname() != "" {
		remote = strings.Split(u.Hostname(), ".")[0]
	}
	return strings.Trim(strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
			return r
		}
		return '-'
	}, strings.ToLower(remote)), "-")
}

func firstSet(vs ...string) string {
	for _, v := range vs {
		if v != "" {
			return v
		}
	}
	return ""
}

func orApp(a cliconfig.Alias) string {
	if a.App != "" {
		return a.App
	}
	return "its"
}

func orNone(s string) string {
	if s == "" {
		return "no app"
	}
	return s
}

// migrateAliases moves the aliases.json files of the verb cache (the CLI
// remembered aliases there before SLOP3-038, without their server) into
// follow aliases of the user file, once: each cache directory is matched to
// a server of credentials.json by its key, and each file is renamed
// aliases.json.migrated. Aliases of a server with no stored login are
// dropped; slop on prints how to add them again. It runs before the
// commands that use aliases (slop on, slop alias, an unknown command that
// may be an alias), not on every command: slop help writes nothing (review
// question on PR #64). With nothing left to migrate it is one glob.
func migrateAliases() {
	base, err := os.UserConfigDir()
	if err != nil {
		return
	}
	files, _ := filepath.Glob(filepath.Join(base, "slop", "verbs", "*", "aliases.json"))
	if len(files) == 0 {
		return
	}
	creds, err := client.LoadCredentials()
	if err != nil {
		return
	}
	byKey := map[string]string{}
	for u := range creds.Servers {
		byKey[serverKey(u)] = cliconfig.NormalizeURL(u)
	}
	cfg, _ := loadConfig()
	type old struct {
		App string `json:"app"`
	}
	err = cliconfig.UpdateUser(func(f *cliconfig.File) error {
		if f.Aliases == nil {
			f.Aliases = map[string]cliconfig.Alias{}
		}
		for _, file := range files {
			server, ok := byKey[filepath.Base(filepath.Dir(file))]
			m := map[string]old{}
			if b, err := os.ReadFile(file); !ok || err != nil || json.Unmarshal(b, &m) != nil {
				continue
			}
			remote := server
			if cfg != nil {
				if r, err := userRef(cfg, server); err == nil {
					remote = r
				}
			}
			for name, o := range m {
				if _, taken := f.Aliases[name]; !taken && commandName.MatchString(name) && !builtinNames[name] {
					f.Aliases[name] = cliconfig.Alias{Remote: remote, App: o.App}
				}
			}
		}
		return nil
	})
	if err != nil {
		return
	}
	for _, file := range files {
		_ = os.Rename(file, file+".migrated")
	}
}

// appGuide points an app's verbs' help at the app's page in slop help, when
// slop ships one (slop help grove; round g-1 H-1: agents read the source).
func appGuide(src *appverbs.Source) string {
	for _, slug := range []string{src.Alias, src.App} {
		if slug != "" && doc.Has(slug) {
			return " (what it is, its rules and refusals: slop help " + slug + ")"
		}
	}
	return ""
}

// titleOf reads the "title" field of a store's document, or "".
func titleOf(c *client.Client, store, path string) string {
	res, err := c.Call("docs.get", map[string]any{"store": store, "path": path})
	if err != nil {
		return ""
	}
	m, _ := res.(map[string]any)
	if d, ok := m["body"].(map[string]any); ok {
		m = d
	}
	t, _ := m["title"].(string)
	return t
}

// RunUnknownAlias handles `slop <alias> <store> …` for an alias that is not
// in the configuration: when the root answers "unknown command", it asks the
// server (--server, $SLOP_SERVER or the default) for the verbs of <store>,
// and if that store's app has the alias, runs the command once as slop on
// would (SLOP3-026, P-2: a person refused to run `slop on <store> --help`
// first) and prints how to add the alias (SLOP3-038: aliases are added on
// request). handled is false when the word is not an alias of that store's
// app; the caller then reports err as before.
func RunUnknownAlias(err error, args []string) (handled bool, _ error) {
	msg := err.Error()
	if !strings.HasPrefix(msg, "unknown command ") || !strings.Contains(strings.SplitN(msg, "\n", 2)[0], ` for "slop"`) {
		return false, err
	}
	words := []string{}
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case (a == "--server" || a == "-o" || a == "--output") && i+1 < len(args):
			if a == "--server" {
				flagServer = args[i+1]
			}
			i++
		case strings.HasPrefix(a, "--server="):
			flagServer = strings.TrimPrefix(a, "--server=")
		case strings.HasPrefix(a, "-"):
		default:
			words = append(words, args[i:]...)
			i = len(args)
		}
	}
	if len(words) < 2 || strings.HasPrefix(words[1], "-") {
		return false, err
	}
	alias, store := words[0], words[1]
	// The first command after an upgrade: the alias may still be in an old
	// aliases.json. Migrate, and run it if it is an alias now.
	migrateAliases()
	if cfg, err := loadConfig(); err == nil {
		if a, ok := cfg.Aliases[alias]; ok && commandName.MatchString(alias) && !builtinNames[alias] {
			cmd := aliasCommand(alias, a)
			cmd.SetContext(context.Background())
			return true, runAlias(cmd, alias, a, words[1:])
		}
	}
	c, cerr := resolve()
	if cerr != nil {
		// No login to ask with (round 3: a fresh XDG_CONFIG_HOME hid the
		// credentials too): say so, or the plain error hides why.
		return true, fmt.Errorf("unknown command %q (it may be an app's alias, but the CLI could not ask the server about %s: %v)", alias, store, cerr)
	}
	src, ferr := appverbs.Fetch(c, store, verbsDir(c.Server))
	if ferr != nil {
		var ae *client.APIError
		if errors.As(ferr, &ae) && ae.Code == "unauthenticated" {
			return true, fmt.Errorf("unknown command %q (it may be an app's alias, but the CLI could not ask the server about %s: %v)", alias, store, ferr)
		}
		return false, err
	}
	if src.Alias != alias {
		if src.Alias != "" {
			return true, fmt.Errorf("unknown command %q: %s runs %s, whose alias is %s (slop on %s …, or add it: slop alias add %s --app %s)", alias, store, src.App, src.Alias, store, src.Alias, src.App)
		}
		return true, fmt.Errorf("unknown command %q: %s runs %s, which has no alias; use slop on %s …", alias, store, orNone(src.App), store)
	}
	cmd := onCommand()
	cmd.SetContext(context.Background())
	return true, runOn(cmd, words[1:])
}

// Explain adds what to do next to an error the root returns. An unknown
// top-level command with a store after it was already tried as an alias
// (RunUnknownAlias); without one, the hint says to name a store (G9, P-2).
func Explain(err error) string {
	msg := client.Describe(err)
	if strings.HasPrefix(msg, "unknown command ") && strings.Contains(strings.SplitN(msg, "\n", 2)[0], ` for "slop"`) {
		// an app slop has a page for (slop grove --help before any lab
		// exists; round g-2 G2-16)
		var word string
		if _, err := fmt.Sscanf(msg, "unknown command %q", &word); err == nil && word != "" && doc.Has(word) {
			return msg + "\n\n" + word + " is an app: slop help " + word + " explains it, and how to make a store that runs it.\n" +
				"Its verbs run on one of its stores: slop on <store> …, or slop " + word + " <store> … once you add its alias (slop alias add " + word + " --app " + word + ").\n" +
				"No store of yours runs it yet? Make one: slop store new <name> --app " + word + " (slop app ls lists the apps this server has)."
		}
		return msg + "\n\nIf this is an app's alias, name a store after it (`slop pb <board> …`): the CLI asks\n" +
			"the server which app that store runs, runs it once, and prints the `slop alias add` command.\n" +
			"`slop on <store> …` works without an alias. See `slop help using-app-verbs`; `slop help` lists every page."
	}
	return msg
}
