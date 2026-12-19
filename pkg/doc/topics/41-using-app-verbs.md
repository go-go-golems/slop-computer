---
Title: "Using an app's command-line verbs"
Slug: "using-app-verbs"
Short: "Run any app's verbs with slop on or an alias such as slop pb: discovery, the cache, adding aliases, positional arguments, --help at each level, the app's help pages, other servers."
Topics:
- app-verbs
- cli
- apps
Commands:
- "on"
- app
- store
Flags:
- server
- format
IsTopLevel: true
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
Apps can ship command-line verbs: Pinboard has `clip add`, `coll query`,
`board ask` and more. You run them on one store that runs the app, as
yourself, with your level on that store. This page explains how to find them,
how the CLI gets them, and how their arguments work. To write verbs for your
own app, see `slop help app-verbs`.

## Two ways to call them

```sh
slop on <store> <command> [args] [flags]       # any app, by store id
slop <alias> <store> <command> [args] [flags]  # the app's alias, e.g. slop pb
```

`slop on` works for every app and every store you may view. An app may
declare an **alias** (Pinboard's is `pb`). Once you add it
(`slop alias add pb --app pinboard`, or `slop on <store> --add-aliases`),
`slop pb kitchen clip ls` is the same as `slop on kitchen clip ls`, always on
the server you added it for. With an alias you may also name the store by
its **title** instead of its id (`slop pb Kitchen …`, matched
case-insensitively among your stores that run that app).

```sh
$ slop pb s-e3owvugb clip add --text "Buy oat milk" --tags shopping,errand --title Milk
+-----------------+------+
| id              | kind |
+-----------------+------+
| clip:vldtwysxg1 | note |
+-----------------+------+
$ slop pb Kitchen clip ls --kind link --format csv
id,kind,tags,title,url
clip:d2q0j8s9sc,link,[recipe],Lentil soup,https://example.com/recipe
```

A store with no verbs says so: `error: pinboard-home runs pinboard-home,
which ships no command-line verbs`. An id the server does not know, without
an alias: `error: no store "Kitchen" (give a store id; titles work with an
app's alias, such as slop pb <title>)`.

## --help at each level

Every level of the command line has its own help; use them top-down.

```sh
$ slop on s-e3owvugb --help            # the app's command groups, and the store's title
pinboard's verbs on Kitchen (s-e3owvugb)

Usage:
  slop on s-e3owvugb [command]

Available Commands:
  board       All commands for board
  clip        All commands for clip
  coll        All commands for coll
$ slop pb s-e3owvugb clip --help       # the verbs of one group
$ slop pb s-e3owvugb coll query --help # one verb: its positional arguments and flags
Rows of one collection. Conditions are field<op>value, for example
--where 'minutes<30' --where 'tags~easy' (~ is "contains").

Usage:
  slop pb s-e3owvugb coll query <coll> [flags]
  …
```

When the app ships help pages, the store's `--help` lists them under the
description (`Help pages (slop pb s-e3owvugb help <slug>; …)`), and each
verb's `--help` ends with the pages about it.

`slop pb --help` (no store) only prints the usage line; the verbs depend on
the app the store runs, so the store comes first. `slop --help` lists your
aliases (`pb  The pinboard app's verbs on yolo: …`); `slop alias ls` shows
them with their server and the file that defines each.

## The app's help pages

An app may ship help pages with its verbs: markdown pages about its data,
its workflows and its errors, written by the app's author. They are the
app's manual; read them before guessing at verbs. The `help` word under the
store reaches them:

```text
$ slop pb Kitchen help
pinboard@2's help pages (slop pb Kitchen help <slug> reads one; help --search <words> searches them and the verbs):

General topics
  overview     Pinboard from the command line
               What a board holds, how to name it, which verb does what at which level, the ids you will see, and what the output looks like.
  collections  Collections and queries
               Rows with fields in named collections: coll insert with --set, how values are typed, coll query with --where conditions, order and limits.

Examples
  recipes      Recipes: whole command lines
               Add links from a file, retag clips in bulk, export a collection to CSV, and ask the board's agent and check what it did.
$ slop pb Kitchen help collections          # one page
$ slop pb Kitchen help --search contains    # pages, then verbs, with the lines that match
2 matches for "contains" in pinboard@2:

  collections  Collections and queries (page: slop pb Kitchen help collections)
      | `~` | contains, ignoring case | `--where 'name~soup'` |

  coll query   Rows of a collection (verb: slop pb Kitchen coll query --help)
      --where 'minutes<30' --where 'tags~easy' (~ is "contains").
$ slop pb Kitchen help --topic queries      # the pages with a topic
$ slop pb Kitchen help coll query           # a verb's --help
```

- Piped (as an agent reads it), `help <slug>` prints the page's markdown
  exactly as written, then `Verbs:` (the verbs it is about), its topics and
  `All pages:`. At a terminal it is rendered.
- Every word given to `--search` must appear; words in a title count most.
- The pages are those of the snapshot the store runs, cached with the verb
  files; a pinned alias shows those of its copy.
- An app without pages says so and points to `--help`. An app with pages
  and no verbs answers `slop on <store> help` all the same.
- `slop app docs <store> [slug] [--search …] [--topic …]` returns the same
  pages as JSON from the server (MCP: `app_docs`).

Writing pages for an app: `slop help app-help-pages`.

## Positional arguments and flags

In a verb's usage line, words in angle brackets are **positional** and come
right after the verb; everything else is a `--flag`. A positional argument
without a default is required.

```sh
slop pb kitchen coll query recipes --where 'minutes<30'   # <coll> is positional
slop pb kitchen coll insert recipes --set name=Omelette --set minutes=10
slop pb kitchen clip rm clip:kega1uqadb                   # <id> is positional
slop pb kitchen board ask "what is on this board?"        # <question> is positional
```

Getting it wrong:

```text
$ slop pb kitchen clip rm --id clip:kega1uqadb
error: unknown flag: --id
$ slop ty t1 counter add
error: accepts between 1 and 1 arg(s), received 0
```

- Flag names are kebab case: a field `orderBy` is `--order-by`.
- List flags repeat or take commas: `--tags a --tags b` = `--tags a,b`.
- `--format table|json|jsonl|csv|tsv|yaml` chooses the output of verbs that
  return rows (`--output-fields` picks columns). `-o json` works too: on an
  app verb it means `--format json`. An app verb's JSON is always a list of
  rows, even when the verb answers one object (`q show`, `lab whoami`): read
  it with `jq '.[0]'`. slop's own commands print an object as an object.
  Glazed, which runs the verbs, writes every answer as rows, so this stays.
- Verbs that print text (Pinboard's `board ask`, `board describe`) have no
  `--format` (`unknown flag: --format`). Their help shows no `--format` flag.
- A verb that returns nothing prints nothing.
- Errors print `error: <code>: <message>` and exit 1, like the built-in verbs.

## Piping input into a verb

A verb whose help has a `Stdin:` paragraph reads standard input: one of its
flags is filled from what you pipe in. Its help says the flag, the format and
the size limit:

```text
$ slop tap lab batch --help
Push events: NDJSON on stdin

Stdin: --events is read from standard input: NDJSON, one JSON value per line, at most 64MiB.
Pipe it in or redirect a file (… | slop … batch, or batch < file); --events '<ndjson>' gives it inline, and stdin is then not read. A terminal is never read. Required.
```

```sh
qemu-trace --json | slop tap lab batch --run boot-17   # pipe
slop tap lab batch < events.ndjson                     # redirect a file
slop tap lab batch --events '{"type":"og.note"}'       # inline, same format
```

- Only a verb that declares such a field reads stdin, and only into that
  flag. Every other verb leaves stdin alone.
- A terminal is never read: run at a prompt with nothing piped, a required
  field fails with `… and stdin is a terminal: pipe it in …`, and an optional
  one takes its default.
- The inline flag wins: when it is given, stdin is not read. In a script
  whose stdin is meant for something else (`while read …; do slop …; done <
  list`), pass the flag or add `< /dev/null`, or the verb takes the loop's
  input.
- Input over the verb's limit is refused (`stdin is over 16MiB, the verb's
  max`), never cut. Bad lines are named: `stdin, line 17, column 5: …`.
- Formats: `text` (as is), `lines` (one string per line), `json` (one value),
  `ndjson` (one JSON value per line, blank lines skipped).
- A **streaming** verb ("is streamed from standard input" in its help) runs
  while the pipe is open and sends records in batches as they come; Ctrl-C
  ends the input there (what arrived is still sent), a second Ctrl-C stops.
- With `slop app verb … --values` (and MCP), give the flag's value as JSON:
  `{"events": [{…}, {…}]}`, or the NDJSON text as one string.

## How the CLI finds verbs

App verbs are not built into the binary. On every `slop on <store> …` the CLI:

1. Asks the server (`app.verbs`) which app and **snapshot** the store runs,
   telling it which `app@snapshot` it already has cached for that store.
2. If the snapshot changed (or nothing is cached), downloads the verb files
   (the JavaScript listed in the app's `slop.verbs.include`) and the app's
   help pages (`slop.docs`), and caches them as `apps/<app>@<snapshot>.json`.
   A snapshot never changes, so a cached one is reused for every store that
   runs it. (Entries written by a slop older than help pages are fetched
   again once.)
3. If the app has an alias and you have none for this server, prints the
   command that adds it (`slop alias add pb --app pinboard --remote yolo`);
   with `--add-aliases` it adds it.
4. Builds the commands and runs yours locally, in a sandbox that reaches the
   server only through that store's actions and documents, with your token.

So **a new push is picked up automatically**: the next command on a store
that follows `main` sees the new snapshot and fetches its verbs. There is
nothing to refresh by hand.

The cache lives under your config directory (`$XDG_CONFIG_HOME`, else
`~/.config` on Linux), one directory per server URL:

```text
$XDG_CONFIG_HOME/slop/verbs/
  slop.localhost_18606-895203180b6d/      # <host>_<port>-<hash of the server URL>
    installed/pbx.json                    # a pinned alias's copy (slop alias add pbx store:<store>)
    apps/pinboard@1.json                  # the verb sources of one snapshot
    apps/tally@2.json
    stores/s-e3owvugb                     # the app@snapshot that store ran last: "pinboard@1"
```

Clearing the cache is safe: `rm -rf ~/.config/slop/verbs` (on macOS
`~/Library/Application Support/slop/verbs`), or the one server's directory.
The next `slop on` fetches again. Your aliases are in `config.yaml` beside
it, not in the cache; a pinned alias whose copy
was deleted says so, and `slop alias update <name>` installs it again.

## Adding an alias

Aliases are added only when you ask; `slop help cli-configuration` has the
whole registry. The three ways:

```text
$ slop alias add pb --app pinboard --remote yolo     # pb runs pinboard's verbs on yolo
$ slop on s-e3owvugb --add-aliases board describe    # runs, and adds the app's alias for this server
$ slop pb s-e3owvugb board describe                  # pb not added yet: runs once, prints the slop alias add command
```

If the store runs another app, the error names that app's alias:

```text
$ slop pb scores ls
error: unknown command "pb": scores runs tally, whose alias is tally (slop on scores …, or add it: slop alias add tally --app tally)
```

`slop on <store> …` always works, with or without an alias. A word with no
store after it (`slop pb` alone) stays `unknown command` until the alias is
added.

Two more kinds of alias: a **pinned** one runs a copy of the verbs installed
from a store (`slop alias add pbx store:kitchen`; `slop alias update pbx`
refreshes it), and a **folder** one runs the verbs in a folder on every run
(`slop alias add dev ./verbs --app pinboard`), for verbs you are still
writing.

To find which stores run which app: `slop store ls` (the `app` and `type`
columns). Board-like apps usually have a mount where people create their
stores; `slop mount ls` shows them. An alias may not take the name of a
built-in command: use `slop on` for that app, or another name.

## Other servers and MCP

- `--server <remote or url>` works anywhere on the line (`slop on t1 --server
  yolo report summary`); `$SLOP_SERVER` and the default apply as for every
  command (`slop help cli-configuration`). Each server has its own cache
  directory.
- An alias runs only on the server it was added for, whatever the default
  is; a `--server` naming another server is refused. For another server's
  stores, use `slop on <store> --server <remote>`, or add a second alias
  (`slop alias add pb-local --remote local --app pinboard`).
- `slop app verb <store> "<words>" --values '<json>'` runs a verb **on the
  server** with JSON values instead of flags (keys are the flag names:
  `{"coll": "recipes", "order-by": "minutes"}`), and returns
  `{output, result}`. MCP clients use this.
- `slop app tools` lists the verbs of the apps your stores run as MCP tools
  (`pb_clip_add`, `pb_coll_query`, …; only apps with an alias), each with a
  JSON schema whose `store` property names the store.
- `slop app docs <store>` lists the app's help pages as JSON; with a slug
  it returns one page (its markdown in `content`), with `--search` the
  pages that hold the words. MCP clients call it as `app_docs`.

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `unknown command "pb" for "slop"` | No store after the alias (`slop pb` alone), or an alias you have not added | Give a store: `slop pb <store> …` (the CLI asks the server and runs it once); `slop alias add pb --app pinboard`; or `slop on <store> …` |
| `pb runs on yolo (…), not on local` | `--server` or `$SLOP_SERVER` names another server than the alias's | `slop on <store> --server local …`, or a second alias for that server |
| `kitchen runs pinboard@7; pbx is pinned at @5` | A pinned alias's copy is older than what the store runs | `slop alias update pbx` |
| `no store "X" (give a store id; …)` | A title given to `slop on`, or a typo | Use the id (`slop store ls`), or the alias with the title |
| `none of your pinboards is called "X"` | No store of yours of that type has that title | `slop store ls`; titles are case-insensitive but exact |
| `N of your pinboards are called "X": a, b` | Two stores share a title | Give the id |
| `… which ships no command-line verbs` | The app has no `slop.verbs` | Use the app's pages or `slop call <store> <action>` |
| `unknown flag: --x` / `accepts between 1 and 1 arg(s)` | A positional argument given as a flag, or missing | Read the usage line: `<name>` is positional |
| `unknown flag: --format` | A text verb | It prints text only |
| `… reads --events from stdin (…), and stdin is a terminal` | Nothing piped into a verb that needs input | `… \| slop …`, `slop … < file`, or `--events '<text>'` |
| `… and stdin was empty` | An empty pipe or `< /dev/null` | Check the producer's output |
| `stdin, line N, column C: …` | That line is not valid JSON (`ndjson` takes one value per line) | Fix the line, or filter the input (`jq -c .`) |
| `stdin is over 16MiB, the verb's max` | More input than the verb takes | Split the input; streaming verbs have no total |
| A verb waits and prints nothing | It reads stdin, and stdin is an open pipe (a script, a harness) | Pass the flag inline or add `< /dev/null` |
| `permission_denied: … needs interact; you have view` | Your level on that store | `slop explain can <store> interact`; ask the owner for a grant |
| `<app>@N's verbs: …` | The app's verb files have an error | Tell the app's author; `slop call <store> <action>` still works |
| Old verbs after a push | The store does not follow `main`, or the push went to another ref | `slop app status <store>` shows the snapshot it runs |
| `pinboard@2 ships no help pages` | The app has no `slop.docs` | The verbs' `--help`; `slop help <app>` when slop ships a page about it |
| `no help page "x" in pinboard@2; did you mean …` | A slug that is not there | `slop pb <store> help` lists them; `help --search <words>` finds by content |
| `help: docs/x.md: …` on stderr | One of the app's pages does not load; the others do | Tell the app's author |

## See Also

- `slop help cli-configuration` — remotes, `.slop.yml`, and adding aliases
- `slop help app-verbs` — writing verbs for your own app
- `slop help app-help-pages` — writing help pages for your own app
- `slop help pinboard` — Pinboard's verbs, one by one
- `slop help cli-reference-guide` — the built-in verbs, output formats, errors
- `slop help agent-quickstart` — logging in, `--server`, `SLOP_SERVER`
- `slop help actors` — the actions behind the verbs
