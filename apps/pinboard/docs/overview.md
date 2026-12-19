---
Title: "Pinboard from the command line"
Slug: overview
Short: "What a board holds, how to name it, which verb does what at which level, the ids you will see, and what the output looks like."
Topics:
- boards
- clips
- levels
Commands:
- board
- clip
- coll
Order: 1
SectionType: GeneralTopic
---
A Pinboard board is a store that runs the Pinboard app: a shared surface of
**clips** (notes, links, images, docs, small apps), **collections** of rows
(recipes, contacts, anything with fields), and a **log** of every change. The
verbs below work on one board at a time, as you, with your level on that
board. They are thin: each one calls one of the board's actions, so the
board's rules and its log apply exactly as in the page.

## Naming the board

Every command names the board right after `pb`. Use its id, or its title
(case-insensitive, among your boards that run Pinboard):

```sh
slop pb kb1 board describe        # by id
slop pb Kitchen board describe    # by title
```

Two of your boards with the same title make the title ambiguous; the error
lists both ids, and the id always works.

## The verbs, by task

| Task | Verb | Level |
| --- | --- | --- |
| See what is on the board | `board describe` (text) | view |
| See who changed what | `board log --limit 20` | view |
| Ask the board's agent | `board ask "<question>"` (text), `board ask-json "<question>"` (one row) | view; its writes need interact |
| Add a note or a link | `clip add --text …` or `clip add --url …` (with `--title`, `--tags`, `--note`) | interact |
| List clips | `clip ls` (`--kind`, `--tag`, `--q`, `--limit`) | view |
| Tag or untag a clip | `clip tag <id> --add … --remove …` | interact |
| Remove a clip | `clip rm <id>` | interact |
| List collections | `coll ls` | view |
| Read rows | `coll query <coll>` (`--where`, `--order-by`, `--desc`, `--limit`) | view |
| Add a row | `coll insert <coll> --set field=value …` | interact |

Collections have their own page: `slop pb <board> help collections`. Whole
command lines for common jobs are in `slop pb <board> help recipes`.

## Ids

| Prefix | What | Where you see it |
| --- | --- | --- |
| `clip:` | a clip (`clip:b5odqbcjj8`) | `clip add`, `clip ls`, `board describe`; `clip rm` and `clip tag` take it as their first argument |
| `rec:` | a row of a collection (`rec:e7itc0gunx`) | `coll insert`, `coll query` |
| `tx:` | a step of the log | `board log` |

Ids are positional: `clip rm clip:b5odqbcjj8`, not `--id`.

## Output

Most verbs print **rows**. At a terminal they are a table; `-o json`,
`-o yaml` and `--format csv` change that, and `--output-fields` picks the
columns:

```sh
$ slop pb Kitchen clip ls --kind link --output-fields id,title
+-----------------+-------------+
| id              | title       |
+-----------------+-------------+
| clip:aa5i253g63 | Lentil soup |
+-----------------+-------------+
```

`-o json` is always a **list**, also when the verb answers one row (read the
row with `jq '.[0]'`). Two verbs print text instead and have no `-o`:
`board describe` and `board ask`. A verb that returns nothing prints
nothing.

```sh
$ slop pb Kitchen board describe
Kitchen  (kb1)
4 clips · 1 collections · 2 records · 0 apps

  clip:pnvncoij30  link   https://example.com/b  #later
  clip:6c87cr9hgo  link   https://example.com/a  #later
  clip:aa5i253g63  link   Lentil soup  #recipe
  clip:b5odqbcjj8  note   Milk  #shopping #urgent

collections:
  recipes (2): minutes, name, vegan
```

## Levels and the log

`view` reads everything and may ask the agent questions; `interact` adds,
tags and removes clips and rows; `admin` also edits the title. A verb above
your level fails with `permission_denied: … needs interact; you have view`,
and changes nothing.

Every change is a step in the board's log, with who made it and from where:

```sh
$ slop pb Kitchen board log --limit 3 --output-fields by,label
+-------------+----------------------------------------------------+
| by          | label                                              |
+-------------+----------------------------------------------------+
| admin (cli) | insert recipes                                     |
| admin (cli) | collection recipes · insert recipes                |
| admin (cli) | tag clip:b5odqbcjj8 urgent · untag clip:b5odqbcjj8 |
+-------------+----------------------------------------------------+
```

## When no verb does it

The verbs call the board's actions; `slop call <board> <action> '{…}'`
calls them directly (`describe`, `clips`, `addClip`, `removeClip`,
`tagClip`, `collections`, `query`, `insert`, `update`, `log`, `ask`), for
what no verb covers, such as `update` of a row.

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `invalid_argument: give text, url or asset` | `clip add` without `--text` or `--url` | Give one of them |
| `unknown flag: --id` | Ids are positional | `clip rm clip:…`, `clip tag clip:… --add x` |
| `unknown flag: --format` on `board ask` | It prints text | `board ask-json "…" -o json` |
| `permission_denied: … needs interact; you have view` | Your level on this board | Ask its owner for a grant |
| `unavailable: this board's agent is off` | No model access for the app on this server | An admin enables it (`slop help pinboard`, "What the LLM needs") |

## See Also

- `slop pb <board> help collections`: collections, conditions, typing of values
- `slop pb <board> help recipes`: whole command lines for common jobs
- `slop help pinboard`: deploying Pinboard, the page, the agent panel
- `slop help using-app-verbs`: aliases, `--help` at each level, the verb cache
