---
Title: "Collections and queries"
Slug: collections
Short: "Rows with fields in named collections: coll insert with --set, how values are typed, coll query with --where conditions, order and limits."
Topics:
- collections
- queries
Commands:
- coll
Order: 2
SectionType: GeneralTopic
---
A collection is a named set of rows on a board: recipes, contacts, a
reading list with ratings. Rows have fields, and different rows may have
different fields. A collection exists as soon as its first row is
inserted; there is nothing to declare.

## Adding rows

`coll insert <coll>` adds one row, made of repeated `--set field=value`:

```sh
$ slop pb Kitchen coll insert recipes --set name="Lentil soup" --set minutes=35 --set vegan=true
+---------+----------------+
| coll    | id             |
+---------+----------------+
| recipes | rec:e7itc0gunx |
+---------+----------------+
$ slop pb Kitchen coll insert recipes --set name=Omelette --set minutes=10 --set vegan=false
```

A value that looks like a number becomes a number, `true` and `false`
become booleans, and everything else is a string. So `--set minutes=35`
stores `35`, which `--where 'minutes<40'` compares as a number; quote the
whole `--set` when the value has spaces. Changing a row has no verb: use
the board's `update` action (`slop call <board> update '{…}'`).

## Listing collections

```sh
$ slop pb Kitchen coll ls
+-------+----------------------+---------+
| count | fields               | name    |
+-------+----------------------+---------+
| 2     | minutes, name, vegan | recipes |
+-------+----------------------+---------+
```

## Conditions

`coll query <coll>` returns rows; each `--where` adds a condition, and a row
must meet all of them. A condition is `field<op>value`, with the value typed
as for `--set`:

| Operator | Meaning | Example |
| --- | --- | --- |
| `==` or `=` | equal | `--where 'vegan=true'` |
| `!=` | not equal | `--where 'name!=Omelette'` |
| `<`, `<=`, `>`, `>=` | compare | `--where 'minutes<30'` |
| `~` | contains, ignoring case | `--where 'name~soup'` |

Quote each condition: `<` and `>` are shell redirections.

```sh
$ slop pb Kitchen coll query recipes --where 'minutes<30' --output-fields name,minutes,vegan
+----------+---------+-------+
| name     | minutes | vegan |
+----------+---------+-------+
| Omelette | 10      | false |
+----------+---------+-------+
$ slop pb Kitchen coll query recipes --where 'name~Soup' --output-fields name
+-------------+
| name        |
+-------------+
| Lentil soup |
+-------------+
```

## Order, limit and output

`--order-by <field>` sorts (ascending; `--desc` reverses), and `--limit`
caps the rows (100 by default). Every row also has `id`, `coll` and
`added` (milliseconds since 1970):

```sh
$ slop pb Kitchen coll query recipes --order-by minutes --desc --output-fields name,minutes
+-------------+---------+
| name        | minutes |
+-------------+---------+
| Lentil soup | 35      |
| Omelette    | 10      |
+-------------+---------+
$ slop pb Kitchen coll query recipes --where 'name~soup' -o json
[
{
  "added": 1797631284020,
  "coll": "recipes",
  "id": "rec:e7itc0gunx",
  "minutes": 35,
  "name": "Lentil soup",
  "vegan": true
}
]
```

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `a condition looks like field<op>value, …` | A `--where` without an operator | `--where 'minutes<30'` |
| No rows, no error | The collection does not exist (names are exact), or no row meets every condition | `coll ls` lists the collections and their fields |
| `--where 'minutes<'` returns nothing | An empty value compares as the empty string | Give the value |
| `nothing to insert: give --set field=value` | `coll insert` without `--set` | Add `--set` |
| `--set takes field=value` | A `--set` without `=` | `--set name=Omelette` |

## See Also

- `slop pb <board> help overview`: the board, ids, levels and output
- `slop pb <board> help recipes`: exporting a collection, and other whole command lines
- `slop pb <board> coll query --help`: the verb's flags
