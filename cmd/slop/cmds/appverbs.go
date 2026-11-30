package cmds

// slop on <store> …: the command-line verbs an app ships (SLOP3-016). The
// verbs are JavaScript in the app's tree (manifest slop.verbs); this command
// fetches them for the store (app.verbs, cached per app snapshot), scans
// them with go-go-goja's jsverbs, and runs the rest of the command line
// against them, locally, with a slop module scoped to that store. An app
// with an alias (Pinboard: pb) also gets slop <alias> <store> … once the CLI
// has seen it.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/spf13/cobra"

	"github.com/go-go-golems/slop-computer/pkg/appverbs"
	"github.com/go-go-golems/slop-computer/pkg/client"
	"github.com/go-go-golems/slop-computer/pkg/doc"
)

// aliasInfo is what the CLI remembers about an app with an alias.
type aliasInfo struct {
	App   string `json:"app"`
	Type  string `json:"type,omitempty"`
	Title string `json:"title,omitempty"` // the document whose "title" names a store
}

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
	norm, host := strings.TrimRight(strings.TrimSpace(server), "/"), ""
	if u, err := url.Parse(norm); err == nil && u.Host != "" {
		u.Scheme, u.Host = strings.ToLower(u.Scheme), strings.ToLower(u.Host)
		u.RawQuery, u.Fragment = "", ""
		u.Path = strings.TrimRight(u.Path, "/")
		norm, host = u.String(), u.Host
	}
	if host == "" {
		host = "server"
	}
	sum := sha256.Sum256([]byte(norm))
	return strings.NewReplacer(":", "_", "/", "_").Replace(host) + "-" + hex.EncodeToString(sum[:6])
}

// knownAliases reads the aliases the CLI has seen, on every server it has
// cached verbs for (the server is not known before the flags are parsed).
func knownAliases() map[string]aliasInfo {
	out := map[string]aliasInfo{}
	base, err := os.UserConfigDir()
	if err != nil {
		return out
	}
	files, _ := filepath.Glob(filepath.Join(base, "slop", "verbs", "*", "aliases.json"))
	for _, f := range files {
		m := map[string]aliasInfo{}
		if b, err := os.ReadFile(f); err == nil && json.Unmarshal(b, &m) == nil {
			for k, v := range m {
				out[k] = v
			}
		}
	}
	return out
}

func rememberAlias(dir, alias string, info aliasInfo) {
	if dir == "" || alias == "" {
		return
	}
	p := filepath.Join(dir, "aliases.json")
	m := map[string]aliasInfo{}
	if b, err := os.ReadFile(p); err == nil {
		_ = json.Unmarshal(b, &m)
	}
	if m[alias] == info {
		return
	}
	m[alias] = info
	_ = os.MkdirAll(dir, 0o700)
	if b, err := json.MarshalIndent(m, "", "  "); err == nil {
		_ = os.WriteFile(p, b, 0o600)
	}
}

// addAppCommands adds slop on and one command per known alias that does
// not shadow a built-in command (slop app is the app verb group).
func addAppCommands(root *cobra.Command) {
	taken := map[string]bool{}
	for _, c := range root.Commands() {
		taken[c.Name()] = true
	}
	if !taken["on"] {
		root.AddCommand(appCommand("on", nil))
		taken["on"] = true
	}
	aliases := knownAliases()
	names := make([]string, 0, len(aliases))
	for a := range aliases {
		names = append(names, a)
	}
	sort.Strings(names)
	for _, a := range names {
		if taken[a] {
			continue
		}
		info := aliases[a]
		root.AddCommand(appCommand(a, &info))
	}
}

func appCommand(name string, alias *aliasInfo) *cobra.Command {
	short := "Run the command-line verbs of the app a store runs (slop on <store> --help lists them)"
	if alias != nil {
		short = "The " + alias.App + " app's verbs: slop " + name + " <" + orStore(alias.Type) + "> …"
	}
	return &cobra.Command{
		Use:                name + " <store> [command…]",
		Short:              short,
		DisableFlagParsing: true,
		Args:               cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return runAppVerbs(cmd, name, alias, args)
		},
	}
}

func orStore(t string) string {
	if t == "" {
		return "store"
	}
	return t
}

func runAppVerbs(cmd *cobra.Command, name string, alias *aliasInfo, args []string) error {
	// Flag parsing is off (the verbs have their own flags), so --server is
	// taken out here.
	rest := []string{}
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case a == "--server" && i+1 < len(args):
			flagServer = args[i+1]
			i++
		case strings.HasPrefix(a, "--server="):
			flagServer = strings.TrimPrefix(a, "--server=")
		default:
			rest = append(rest, a)
		}
	}
	if len(rest) == 0 || rest[0] == "-h" || rest[0] == "--help" {
		_, _ = fmt.Fprintf(cmd.OutOrStdout(), "Usage: slop %s <%s> <command> [flags]\n\nRuns the verbs the app ships, on that %s, as you. slop %s <%s> --help lists them.\n", name, orStore(typeOf(alias)), orStore(typeOf(alias)), name, orStore(typeOf(alias)))
		return nil
	}
	c, err := resolve()
	if err != nil {
		return err
	}
	dir := verbsDir(c.Server)
	board, src, err := resolveBoard(c, dir, alias, rest[0])
	if err != nil {
		return err
	}
	if len(src.Files) == 0 {
		// An agent reaching for slop on <store> usually wants to run
		// something; with an actor, slop call does that (js-4
		// inventory-inherited).
		if len(src.Actions) > 0 {
			return fmt.Errorf("%s runs %s, which ships no command-line verbs; its actor's actions are %s: run one with slop call %s <action> '{…}' (slop store show %s lists them). Verbs are verbs/*.js files in the app's tree, see slop help app-verbs", board.ID, src.App, strings.Join(src.Actions, ", "), board.ID, board.ID)
		}
		return fmt.Errorf("%s runs %s, which ships no command-line verbs: they are verbs/*.js files in the app's own tree (slop pull %s <dir>, add them and a slop.verbs block to app.json, slop push), see slop help app-verbs", board.ID, src.App, src.App)
	}
	rememberAlias(dir, src.Alias, aliasInfo{App: src.App, Type: src.Type, Title: src.Title})
	label := board.ID
	if board.Title != "" {
		label = board.Title + " (" + board.ID + ")"
	}
	return appverbs.Execute(cmd.Context(), src, c, board, []string{"slop", name, rest[0]}, src.App+"'s verbs on "+label+appGuide(src), rest[1:], cmd.OutOrStdout(), cmd.ErrOrStderr())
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

func typeOf(a *aliasInfo) string {
	if a == nil {
		return ""
	}
	return a.Type
}

// resolveBoard finds the store a command names: an id, or a title among the
// person's stores of the alias's type (the title is the "title" field of the
// document the app names, such as board/meta).
func resolveBoard(c *client.Client, dir string, alias *aliasInfo, arg string) (appverbs.Board, *appverbs.Source, error) {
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
	if alias == nil || alias.Title == "" {
		return appverbs.Board{}, nil, fmt.Errorf("no store %q (give a store id; titles work with an app's alias, such as slop pb <title>)", arg)
	}
	res, err := c.Call("store.ls", nil)
	if err != nil {
		return appverbs.Board{}, nil, err
	}
	rows, _ := res.([]any)
	matches := []appverbs.Board{}
	for _, r := range rows {
		m, _ := r.(map[string]any)
		id, _ := m["id"].(string)
		if t, _ := m["type"].(string); id == "" || (alias.Type != "" && t != alias.Type) {
			continue
		}
		if t := titleOf(c, id, alias.Title); strings.EqualFold(t, arg) {
			matches = append(matches, appverbs.Board{ID: id, Title: t, Type: alias.Type, App: alias.App, Via: "cli"})
		}
	}
	switch len(matches) {
	case 0:
		return appverbs.Board{}, nil, fmt.Errorf("none of your %ss is called %q (slop store ls lists them)", orStore(alias.Type), arg)
	case 1:
		src, err := appverbs.Fetch(c, matches[0].ID, dir)
		return matches[0], src, err
	}
	ids := []string{}
	for _, m := range matches {
		ids = append(ids, m.ID)
	}
	return appverbs.Board{}, nil, fmt.Errorf("%d of your %ss are called %q: %s; give the id", len(matches), orStore(alias.Type), arg, strings.Join(ids, ", "))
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

// RunUnknownAlias handles `slop <alias> <store> …` on a machine whose CLI
// has not learned <alias>: when the root answers "unknown command", it asks
// the server for the verbs of <store>, and if that store's app has the
// alias, learns it and runs the command (SLOP3-026, P-2: a person refused to
// run `slop on <store> --help` first). handled is false when the word is not
// an alias of that store's app; the caller then reports err as before.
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
	c, cerr := resolve()
	if cerr != nil {
		// No login to ask with (round 3: a fresh XDG_CONFIG_HOME hid the
		// credentials too): say so, or the plain error hides why.
		return true, fmt.Errorf("unknown command %q (it may be an app's alias, but the CLI could not ask the server about %s: %v)", alias, store, cerr)
	}
	dir := verbsDir(c.Server)
	src, ferr := appverbs.Fetch(c, store, dir)
	if ferr != nil {
		var ae *client.APIError
		if errors.As(ferr, &ae) && ae.Code == "unauthenticated" {
			return true, fmt.Errorf("unknown command %q (it may be an app's alias, but the CLI could not ask the server about %s: %v)", alias, store, ferr)
		}
		return false, err
	}
	if src.Alias != alias {
		if src.Alias != "" {
			return true, fmt.Errorf("unknown command %q: %s runs %s, whose alias is %s (slop %s %s …), or use slop on %s …", alias, store, src.App, src.Alias, src.Alias, store, store)
		}
		return true, fmt.Errorf("unknown command %q: %s runs %s, which has no alias; use slop on %s …", alias, store, orStore(src.App), store)
	}
	info := aliasInfo{App: src.App, Type: src.Type, Title: src.Title}
	rememberAlias(dir, alias, info)
	cmd := appCommand(alias, &info)
	cmd.SetContext(context.Background())
	return true, runAppVerbs(cmd, alias, &info, words[1:])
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
				"Its verbs run on one of its stores: slop " + word + " <store> … (slop on <store> … works too).\n" +
				"No store of yours runs it yet? Make one: slop store new <name> --app " + word + " (slop app ls lists the apps this server has)."
		}
		return msg + "\n\nIf this is an app's alias, name a store after it (`slop pb <board> …`): the CLI asks\n" +
			"the server which app that store runs. `slop on <store> …` works without an alias.\n" +
			"See `slop help using-app-verbs`; `slop help` lists every page."
	}
	return msg
}
