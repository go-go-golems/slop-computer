---
Title: "Recipes: whole command lines"
Slug: recipes
Short: "Add links from a file, retag clips in bulk, export a collection to CSV, and ask the board's agent and check what it did."
Topics:
- recipes
- scripts
- agents
Commands:
- clip add
- clip ls
- clip tag
- coll query
- board ask-json
SectionType: Example
---
Each recipe below is a complete command line, run as written against a
board titled Kitchen. Replace `Kitchen` with your board's id or title.

## Add links from a file

One `clip add` per line. Pinboard's verbs never read standard input, so
the loop's input is safe:

```sh
$ printf 'https://example.com/a\nhttps://example.com/b\n' > links.txt
$ while read -r url; do slop pb Kitchen clip add --url "$url" --tags reading --output-fields id; done < links.txt
+-----------------+
| id              |
+-----------------+
| clip:6c87cr9hgo |
+-----------------+
+-----------------+
| id              |
+-----------------+
| clip:pnvncoij30 |
+-----------------+
```

## Move every clip from one tag to another

`clip ls -o json` gives the ids; `clip tag` adds and removes in one step:

```sh
$ slop pb Kitchen clip ls --tag reading -o json | jq -r '.[].id' |
    while read -r id; do slop pb Kitchen clip tag "$id" --add later --remove reading --output-fields id,tags; done
+-----------------+-------+
| id              | tags  |
+-----------------+-------+
| clip:pnvncoij30 | later |
+-----------------+-------+
+-----------------+-------+
| id              | tags  |
+-----------------+-------+
| clip:6c87cr9hgo | later |
+-----------------+-------+
```

## Export a collection

```sh
$ slop pb Kitchen coll query recipes --format csv --output-fields name,minutes,vegan > recipes.csv
$ cat recipes.csv
name,minutes,vegan
Lentil soup,35,true
Omelette,10,false
```

## Ask the agent, and see what it did

`board ask` prints only the answer. `board ask-json` returns one row with
the answer, the model, and each tool the agent called (`write: true` for a
change, `error` when the tool failed), so a script can tell whether the
board changed:

```sh
$ slop pb Kitchen board ask-json "what is on this board?" -o json | jq '.[0] | {answer, steps: [.steps[] | {tool, write}]}'
```

The agent runs on the server with your level: as a viewer it can only read.
Its changes appear in `board log` as `agent (for <you>)`.

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `jq: error … Cannot index array` | `-o json` is a list | `jq '.[0]'` or `jq '.[]'` |
| The loop adds only one clip | A command in the loop read the loop's input | Pinboard's verbs do not; check other commands in the loop, or add `< /dev/null` to them |
| `unavailable: this board's agent is off` | No model access for the app on this server | `slop help pinboard`, "What the LLM needs" |

## See Also

- `slop pb <board> help overview`: the verbs by task, ids and levels
- `slop pb <board> help collections`: conditions and typing for `coll query`
