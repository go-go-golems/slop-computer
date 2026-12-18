---
Title: "Help pages for an app"
Slug: "app-help-pages"
Short: "Ship markdown help pages with an app (slop.docs): the front matter, linking pages to verbs, how people and agents read and search them, the checks at push, and the limits."
Topics:
- app-verbs
- apps
- documentation
- agents
Commands:
- "on"
- app
- push
Flags:
- search
- topic
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
An app can ship its own help pages: markdown files in its tree, listed in
`app.json`, in the format of `slop help` pages. They travel with the app's
verbs, at the same snapshot, and anyone who can run the verbs can read them
from the same command line:

```sh
slop pb kitchen help                    # the pages
slop pb kitchen help collections        # one page
slop pb kitchen help --search contains  # the pages and the verbs that hold the words
```

A verb's own help (`short`, `long`, a `doc` block; `slop help app-verbs`)
explains that verb. Pages are for everything between verbs: what the app's
data is, which verbs to chain for a task, reference tables, the errors and
what to do about them. An agent that drives an app only through its
command line reads them as its manual.

## A first page

Put the pages in a folder of the tree, and list them under `slop.docs`:

```json
"slop": {
  "verbs": { "alias": "pb", "include": ["verbs/*.js"], "title": "board/meta" },
  "docs": ["docs/*.md"]
}
```

Each page starts with front matter between two `---` lines:

```markdown
---
Title: "Collections and queries"
Slug: collections
Short: "Rows with fields in named collections: coll insert, coll query with --where conditions."
Topics:
- collections
- queries
Commands:
- coll
Order: 2
SectionType: GeneralTopic
---
A collection is a named set of rows on a board …
```

Pinboard ships three such pages (`apps/pinboard/docs/`): an overview, a
reference (collections) and recipes.

## The front matter

The keys are those of a Glazed help page (`slop help` pages use them too).
A key not in this table is refused, so a typo such as `Comands:` does not
pass silently.

| Key | Form | Meaning |
| --- | --- | --- |
| `Slug` | required; lowercase letters, digits and `-`, at most 64 | The page's name: `help <slug>`. Unique within the app. |
| `Title` | required; one line | The heading, and the page's line in lists. |
| `Short` | one line | One sentence, shown under the title in lists and searches. |
| `SectionType` | `GeneralTopic` (default), `Example`, `Application`, `Tutorial` | Groups the list. |
| `Topics` | a list of words | `help --topic <topic>` lists the pages with one; searched. |
| `Commands` | a list of verb paths | The verbs the page is about, by their words after the store: `"coll query"`, or a group `coll` for all its verbs. Their `--help` names the page. |
| `Order` | a whole number | Order within a group of the list (then by slug). |
| `SubTitle`, `Flags`, `IsTopLevel`, `IsTemplate`, `ShowPerDefault` | as in Glazed | Accepted so that a Glazed page loads unchanged; no effect here. |

The body is markdown. Do not start it with a `#` heading: the title is
printed as one. Lists of strings take either form, `[a, b]` or one `- item`
per line. YAML here is YAML 1.2: a bare `on` is a word, not a boolean.

A page is text: control characters other than tab and newline (an `ESC`
that would drive the reader's terminal, a bare carriage return) are refused,
and the file must be UTF-8.

## Linking pages to verbs

`Commands` ties a page to the verbs it explains. Every verb it names, or
every verb under a group it names, lists the page at the end of its
`--help`:

```text
$ slop pb Kitchen coll query --help
Rows of one collection. …

Help pages:
  slop pb Kitchen help overview     Pinboard from the command line
  slop pb Kitchen help collections  Collections and queries
  slop pb Kitchen help recipes      Recipes: whole command lines
```

The store's own `--help` (`slop pb Kitchen --help`) lists every page. A
`Commands` entry that names no verb is reported by `help`, on stderr:
`help: docs/x.md: Commands: "coll qeury" is no verb or group of pinboard`.

## How people and agents read them

| Command | What it does |
| --- | --- |
| `slop <alias> <store> help` | The pages, grouped by type, each with its title and short. Pages that did not load are named on stderr. |
| `slop <alias> <store> help <slug>` | One page. Piped (an agent, `| less`), the markdown exactly as written, then where to go next; at a terminal, rendered. |
| `slop <alias> <store> help --search <words>` | The pages that hold every word, best first, with the lines that do, then the verbs whose help holds them. |
| `slop <alias> <store> help --topic <topic>` | The pages with that topic. |
| `slop <alias> <store> help <verb words>` | That verb's `--help` (`help coll query`). |
| `slop app docs <store> [slug] [--search …] [--topic …]` | The same pages as JSON, from the server: for scripts, and for MCP clients as the tool `app_docs`. |

`slop on <store> help` works the same without an alias, and also for an
app that ships pages but no verbs. `help` is reserved: no verb may be named
`help` at the top (`slop … <store> help` would be ambiguous), and an app
that has one fails to load with an error naming the file.

## Checks and limits

- **At push.** `slop push` (and `slop dev`) parse every page `slop.docs`
  names before sending anything, and refuse the push when one does not
  load, listing each problem:

  ```text
  error: invalid_argument: app.json's slop.docs: 2 help pages do not load:
    docs/b.md: line 4: unknown key "Comands" (the keys are Slug, Title, Short, …)
    docs/c.md: Slug "a" is also docs/a.md's
  Nothing was pushed. Fix the pages (slop help app-help-pages), or leave them out of slop.docs
  ```

- **On the server.** A page that does not load (pushed another way, or by
  an older CLI) is left out and named; the other pages and the verbs work.
- **Limits.** At most 100 pages and 2 MiB of pages in all; over that, none
  are served, and `help` says why.
- **Globs.** `slop.docs` takes 1 to 16 globs relative to the tree, each
  ending in `.md` (`docs/*.md`, `docs/**/*.md`); other files next to the
  pages are never read as pages.
- **Before pushing.** A folder alias (`slop alias add dev ./apps/myapp
  --app myapp`, see `slop help cli-configuration`) reads the pages from
  disk, so `slop dev <store> help` shows them, and their problems, as
  they are now.

The pages are part of the snapshot: a store sees the pages of the snapshot
it runs, a pinned alias those of its pinned copy. Anyone who can view a
store that runs the app can read them, as for the verb files: put nothing
in them that the app's users should not see.

## Writing pages that agents can use

- **One subject per page,** with a `Slug` an agent can guess (`overview`,
  `collections`, `errors`), and a `Short` that says what the page answers.
- **An overview page** with `Order: 1` that maps tasks to verbs and says
  which level each needs. List it in `Commands` under every group, so
  every verb's `--help` points to it.
- **Whole command lines with their real output,** run before you write
  them down. Agents copy them.
- **A troubleshooting table** (`| Problem | Cause | Solution |`) with the
  exact error texts: agents search for them (`help --search permission_denied`).
- **See Also** lines that name the other pages as commands
  (`slop pb <board> help collections`).

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `slop push` refuses: `… help pages do not load` | A page's front matter does not parse, has an unknown key, or repeats a slug | Fix the lines it names; the push sends nothing until then |
| `app.json: slop.docs: "docs/*" is not a relative glob of .md files` | A glob that does not end in `.md` | `docs/*.md` |
| `help` lists no pages after a push | The store runs another snapshot, or `slop.docs` is missing | `slop app status <store>`; `slop app docs <store>` shows what the server serves |
| `help: docs/x.md: Commands: "…" is no verb or group` | A typo in `Commands`, or a verb renamed | Name the verb by its words after the store |
| `no verb may be named help or sit under it` | A verb named `help` at the top | Give it another name, or `parents` |
| `unknown command "help" for "slop pb kitchen"` | A slop older than app help pages | Upgrade slop |

## See Also

- `slop help app-verbs` — writing an app's verbs, and the `doc` block of one verb
- `slop help using-app-verbs` — running verbs, aliases, `--help` at each level
- `slop help app-manifest` — `slop.docs` among the other manifest keys
- `slop help pinboard` — the app whose `docs/` folder is the example
