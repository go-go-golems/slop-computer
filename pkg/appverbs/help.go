package appverbs

// An app's help pages on the command line (SLOP3-054). The pages are
// markdown files the app's manifest lists under slop.docs; they travel with
// the verb files (Source.Docs) and are parsed with pkg/apphelp. Execute adds
// a help word under the store:
//
//	slop pb kitchen help                   the pages, grouped by type
//	slop pb kitchen help collections       one page: markdown as written when piped, rendered at a terminal
//	slop pb kitchen help --search where    the pages and the verbs that hold the words
//	slop pb kitchen help --topic data      the pages with that topic
//	slop pb kitchen help coll query        that verb's --help
//
// and names the pages in the store word's --help, and in each verb's and
// group's --help the pages whose Commands name it.

import (
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"text/template"
	"unicode"

	"github.com/go-go-golems/glazed/pkg/help"
	"github.com/go-go-golems/go-go-goja/pkg/jsverbs"
	"github.com/spf13/cobra"
	"golang.org/x/term"

	"github.com/go-go-golems/slop-computer/pkg/apphelp"
)

// helpWord is the word under the store that shows the app's help pages: no
// verb may take it (Scan refuses one).
const helpWord = "help"

// appHelp is what the help word needs: the app's pages and verbs, and the
// command path that reaches them ("slop pb kitchen").
type appHelp struct {
	app      string // pinboard@4
	prefix   string
	pages    *apphelp.Pages
	problems []string
	reg      *Registry
	parent   *cobra.Command
}

// loadPages parses a source's pages. Problems are the pages left out, the
// server's reason for sending none, and Commands entries that name no verb.
func loadPages(src *Source, reg *Registry) (*apphelp.Pages, []string) {
	files := make([]apphelp.File, 0, len(src.Docs))
	for _, f := range src.Docs {
		files = append(files, apphelp.File{Path: f.Path, Source: f.Source})
	}
	pages, problems := apphelp.Load(files)
	if src.DocsProblem != "" {
		problems = append([]string{src.DocsProblem}, problems...)
	}
	known := map[string]bool{}
	for _, v := range reg.Verbs() {
		w := strings.Fields(v.FullPath())
		for i := 1; i <= len(w); i++ {
			known[strings.Join(w[:i], " ")] = true
		}
	}
	for _, p := range pages.All() {
		for _, c := range p.Commands {
			if !known[c] {
				problems = append(problems, fmt.Sprintf("%s: Commands: %q is no verb or group of %s", p.Path, c, src.App))
			}
		}
	}
	return pages, problems
}

// reservedHelp refuses a verb at or under the help word.
func reservedHelp(reg *jsverbs.Registry) error {
	for _, v := range reg.Verbs() {
		if p := v.FullPath(); p == helpWord || strings.HasPrefix(p, helpWord+" ") {
			return fmt.Errorf("%s: %q: no verb may be named help or sit under it: slop … <store> help shows the app's help pages; give it another name or parents", v.SourceRef(), p)
		}
	}
	return nil
}

// helpCommand is the help word.
func (h *appHelp) command() *cobra.Command {
	var search, topic string
	cmd := &cobra.Command{
		Use:   helpWord + " [slug | verb words]",
		Short: "The app's help pages: list them, read one (help <slug>), search them and the verbs (help --search <words>)",
		Long: "The help pages " + h.app + " ships (markdown files under slop.docs in its app.json).\n\n" +
			"  " + h.prefix + " help                    lists them\n" +
			"  " + h.prefix + " help <slug>             prints one (markdown as written when piped)\n" +
			"  " + h.prefix + " help --search <words>   the pages and verbs that hold every word\n" +
			"  " + h.prefix + " help --topic <topic>    the pages with that topic\n" +
			"  " + h.prefix + " help <verb words>       that verb's --help",
		Args: cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			out, errw := cmd.OutOrStdout(), cmd.ErrOrStderr()
			switch {
			case search != "" || cmd.Flags().Changed("search"):
				return h.search(out, strings.TrimSpace(search+" "+strings.Join(args, " ")))
			case topic != "":
				return h.list(out, errw, topic)
			case len(args) == 0:
				return h.list(out, errw, "")
			}
			if pg := h.pages.Get(args[0]); pg != nil && len(args) == 1 {
				return h.show(out, pg)
			}
			if target, rest, err := h.parent.Find(args); err == nil && target != nil && target != h.parent && len(rest) == 0 && target.Name() != helpWord {
				return target.Help()
			}
			hint := ""
			if n := h.pages.Nearest(args[0]); n != "" {
				hint = fmt.Sprintf("; did you mean %q?", n)
			}
			if h.pages.Len() == 0 {
				return fmt.Errorf("%s ships no help pages, and %q is no verb (%s --help lists the verbs)", h.app, strings.Join(args, " "), h.prefix)
			}
			return fmt.Errorf("no help page %q in %s%s (%s help lists them; %s --help lists the verbs)", strings.Join(args, " "), h.app, hint, h.prefix, h.prefix)
		},
	}
	cmd.Flags().StringVarP(&search, "search", "s", "", "Words that must all appear: the pages and verbs that hold them, best first, with the lines that do")
	cmd.Flags().StringVar(&topic, "topic", "", "Only the pages with this topic")
	return cmd
}

func (h *appHelp) warn(w io.Writer) {
	for _, p := range h.problems {
		_, _ = fmt.Fprintf(w, "help: %s\n", p)
	}
}

// list prints the pages (of a topic), grouped by type.
func (h *appHelp) list(w, errw io.Writer, topic string) error {
	h.warn(errw)
	all := h.pages.All()
	if topic != "" {
		all = h.pages.Topic(topic)
	}
	if h.pages.Len() == 0 {
		_, err := fmt.Fprintf(w, "%s ships no help pages (an app lists them under slop.docs in its app.json: slop help app-help-pages).\nIts verbs: %s --help; each verb's --help explains it.\n", h.app, h.prefix)
		return err
	}
	if len(all) == 0 {
		_, err := fmt.Fprintf(w, "No help page of %s has the topic %q (%s help lists them all).\n", h.app, topic, h.prefix)
		return err
	}
	var b strings.Builder
	what := "help pages"
	if topic != "" {
		what = fmt.Sprintf("help pages on %q", topic)
	}
	fmt.Fprintf(&b, "%s's %s (%s help <slug> reads one; help --search <words> searches them and the verbs):\n", h.app, what, h.prefix)
	width := 0
	for _, p := range all {
		width = max(width, len(p.Slug))
	}
	group := ""
	for _, p := range all {
		if p.Type != group {
			group = p.Type
			fmt.Fprintf(&b, "\n%s\n", apphelp.Heading(group))
		}
		fmt.Fprintf(&b, "  %-*s  %s\n", width, p.Slug, p.Title)
		if p.Short != "" {
			fmt.Fprintf(&b, "  %-*s  %s\n", width, "", p.Short)
		}
	}
	_, err := io.WriteString(w, b.String())
	return err
}

// show prints one page: as written when w is not a terminal (agents read
// markdown; nothing is re-wrapped or lost), rendered at a terminal. The
// footer's commands are code spans, so that the renderer keeps <topic>.
func (h *appHelp) show(w io.Writer, pg *apphelp.Page) error {
	var b strings.Builder
	b.WriteString("# " + pg.Title + "\n\n")
	if pg.Short != "" {
		b.WriteString(pg.Short + "\n\n")
	}
	b.WriteString(pg.Content)
	b.WriteString("\n---\n")
	var verbs []string
	for _, c := range pg.Commands {
		if t, rest, err := h.parent.Find(strings.Fields(c)); err == nil && t != nil && t != h.parent && len(rest) == 0 {
			verbs = append(verbs, "`"+h.prefix+" "+c+" --help`")
		}
	}
	if len(verbs) > 0 {
		b.WriteString("Verbs: " + strings.Join(verbs, ", ") + "\n")
	}
	if len(pg.Topics) > 0 {
		b.WriteString("Topics: " + strings.Join(pg.Topics, ", ") + " (`" + h.prefix + " help --topic <topic>`)\n")
	}
	b.WriteString("All pages: `" + h.prefix + " help`\n")
	if f, ok := w.(*os.File); ok && term.IsTerminal(int(f.Fd())) {
		t := template.Must(template.New("page").Parse("{{.}}"))
		if s, err := help.RenderToMarkdown(t, b.String(), w); err == nil {
			_, err = io.WriteString(w, s)
			return err
		}
	}
	_, err := io.WriteString(w, b.String())
	return err
}

// search prints the pages, then the verbs, that hold every word of q.
func (h *appHelp) search(w io.Writer, q string) error {
	words := apphelp.Words(q)
	if len(words) == 0 {
		return fmt.Errorf("help --search needs words: %s help --search <words>", h.prefix)
	}
	type hit struct {
		name, title, what string
		lines             []string
	}
	var hits []hit
	for _, x := range h.pages.Search(q) {
		hits = append(hits, hit{x.Page.Slug, x.Page.Title, "page: " + h.prefix + " help " + x.Page.Slug, x.Lines})
	}
	type vhit struct {
		hit
		score int
	}
	var vhits []vhit
	for _, v := range h.reg.Verbs() {
		d := apphelp.Doc{Name: []string{v.FullPath()}, Short: []string{v.Short}, Lines: verbLines(v)}
		if score, lines := d.Score(words); score > 0 {
			vhits = append(vhits, vhit{hit{v.FullPath(), v.Short, "verb: " + h.prefix + " " + v.FullPath() + " --help", lines}, score})
		}
	}
	for i := 1; i < len(vhits); i++ { // best first, stable
		for j := i; j > 0 && vhits[j].score > vhits[j-1].score; j-- {
			vhits[j], vhits[j-1] = vhits[j-1], vhits[j]
		}
	}
	for _, v := range vhits {
		hits = append(hits, v.hit)
	}
	if len(hits) == 0 {
		_, err := fmt.Fprintf(w, "No page or verb of %s holds every word of %q (%s help lists the pages, %s --help the verbs).\n", h.app, q, h.prefix, h.prefix)
		return err
	}
	var b strings.Builder
	n := "1 match"
	if len(hits) != 1 {
		n = fmt.Sprintf("%d matches", len(hits))
	}
	fmt.Fprintf(&b, "%s for %q in %s:\n", n, q, h.app)
	width := 0
	for _, x := range hits {
		width = max(width, len(x.name))
	}
	for _, x := range hits {
		fmt.Fprintf(&b, "\n  %-*s  %s (%s)\n", width, x.name, x.title, x.what)
		for _, l := range x.lines {
			fmt.Fprintf(&b, "      %s\n", l)
		}
	}
	_, err := io.WriteString(w, b.String())
	return err
}

// verbLines are what a verb's search looks in besides its path and short:
// its long help (which holds its arguments' help, argumentHelp) and its
// flags' help, as --help shows them.
func verbLines(v *jsverbs.VerbSpec) []string {
	var lines []string
	for _, l := range strings.Split(v.Long, "\n") {
		if strings.TrimSpace(l) != strings.TrimSpace(v.Short) {
			lines = append(lines, l)
		}
	}
	names := make([]string, 0, len(v.Fields))
	for name := range v.Fields {
		names = append(names, name)
	}
	slices.Sort(names)
	for _, name := range names {
		if f := v.Fields[name]; f != nil && f.Help != "" && !f.Argument {
			lines = append(lines, "--"+kebab(name)+"  "+f.Help)
		}
	}
	return lines
}

// kebab is a field's flag name, as jsverbs makes it: orderBy → order-by.
func kebab(s string) string {
	var b strings.Builder
	for i, r := range s {
		switch {
		case unicode.IsUpper(r):
			if i > 0 {
				b.WriteByte('-')
			}
			b.WriteRune(unicode.ToLower(r))
		case r == '_':
			b.WriteByte('-')
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

// link names the pages in --help: every page under the store word, and
// under each verb and group the pages whose Commands name it.
func (h *appHelp) link() {
	if h.pages.Len() == 0 {
		return
	}
	width := 0
	for _, p := range h.pages.All() {
		width = max(width, len(p.Slug))
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Help pages (%s help <slug>; help --search <words> searches them and the verbs):", h.prefix)
	for _, p := range h.pages.All() {
		fmt.Fprintf(&b, "\n  %-*s  %s", width, p.Slug, p.Title)
	}
	h.parent.Long = longOf(h.parent) + "\n\n" + b.String()
	var walk func(c *cobra.Command, words []string)
	walk = func(c *cobra.Command, words []string) {
		for _, sub := range c.Commands() {
			if c == h.parent && sub.Name() == helpWord {
				continue
			}
			path := append(append([]string{}, words...), sub.Name())
			if about := h.pages.About(strings.Join(path, " "), sub.HasSubCommands()); len(about) > 0 {
				var b strings.Builder
				b.WriteString("Help pages:")
				w := 0
				for _, p := range about {
					w = max(w, len(p.Slug))
				}
				for _, p := range about {
					fmt.Fprintf(&b, "\n  %s help %-*s  %s", h.prefix, w, p.Slug, p.Title)
				}
				sub.Long = longOf(sub) + "\n\n" + b.String()
			}
			walk(sub, path)
		}
	}
	walk(h.parent, nil)
}

func longOf(c *cobra.Command) string {
	if l := strings.TrimSpace(c.Long); l != "" {
		return l
	}
	return c.Short
}
