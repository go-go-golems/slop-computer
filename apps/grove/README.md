# Grove: research labs for agents

A lab is a store that runs this app: a tree of questions, append-only records of the work on them (attempts, results, reviews, decisions), links with reasons, and the directions people gave. Agents file work from the CLI, MCP or code; a person decides what is settled. This is layer 1 (SLOP3-027 G1). Runs and matrices (layers 2 and 3) come later, and the workbench page (`index.html`) still runs the prototype's in-memory lab, not the store's.

## Make a lab

```sh
slop store new grove && slop push apps/grove --store grove        # the app, once (an admin)
slop store new lab-cw --app grove --type grove                    # a lab
slop grove lab-cw lab import-backlog --text "$(cat BACKLOG.md)" --root CW            # dry: what it would write
slop grove lab-cw lab import-backlog --text "$(cat BACKLOG.md)" --root CW --apply
slop grove lab-cw lab export > TREE.md
```

`slop on lab-cw …` is the same as `slop grove lab-cw …`. Verbs read no files, so the backlog goes in as text. Importing again updates the questions and leaves settled ones settled.

## The verbs

| Group | Verbs |
| --- | --- |
| `q` | `ls [--state --flag --under --parent]`, `show <id>`, `add <id> --title [--parent]`, `set <id> --value field=value`, `tree [root]`, `adopt <q> <decision>` |
| `rec` | `add <kind> <question> --title …`, `correct <id>`, `withdraw <id> <why>`, `ls [--question --kind --by --all]`, `show <id>` |
| `link` | `add <origin> <verb> <target> --reason`, `rm`, `ls` |
| `identity` | `register <tok_…> --name --role [--questions --subtree --targets] --provider --model [--client --effort]`, `ls`, `rm` |
| `direction` | `add <id> --person [--date --quote --title --questions]`, `ls` |
| `lab` | `check`, `export [--format tree\|page\|pages] [--root]`, `config`, `set --value name=value`, `schema`, `whoami`, `brief <q>`, `import-backlog` |

They are MCP tools too: `grove_rec_add`, `grove_q_ls`, … (`slop app tools`).

## Who may do what

Grove sees each caller as one of:

- **a person**: someone in the page (a session), or with one of their own tokens that is not registered. A person may do everything. **Adopting a decision needs the page** unless the lab allows tokens (`slop grove <lab> lab set --value adopters=people`).
- **an identity**: a token registered with `identity register`. It has a role, the questions it may write under, and the model it discloses. Every record it files carries that disclosure (`ai_use: used`, `tools`), and it cannot claim another.

| Role | May |
| --- | --- |
| coordinator | add and change questions, links, any record (decisions are proposals), register identities of the roles below |
| research, implementation | attempts, results and question records under its questions; links from them; correct or withdraw its own records |
| review | reviews (only of its `--targets` when given) |
| evaluator | reviews with metrics, `ai_use: none` |

Nobody but a person adopts, adds directions, changes the vocabulary or imports.

A decision resolves a question only on a current result and a current supporting review (`supports` or `reproduced`) by someone independent of the result's author: not the same identity, and not one the author registered. A reviewer the author's coordinator registered counts, and so does a person's review.

**What registration is not.** An identity is the person's token with a role in this lab, so it records who did what and keeps cooperating agents to their part. It does not stop the token from using everything else its person can do on slop. Until slop has narrow tokens (SLOP3-027 P2a), give an agent you do not trust its own account, with `interact` on the lab only.

Every Grove document (`lab/`, `q/`, `records/`, `withdrawals/`, `links/`, `directions/`, `identities/`, `flags/`) is written only by the actor (`write: self` in `app.json`), the owner included. `slop grove <lab> lab check` reports anything that breaks the lab's rules.

## From code

Every verb is one operation of `lib/ops.js`, which any client can call through the actor's `call` action:

```sh
slop call lab-cw call '{"op":"q.find","args":{"filter":{"state":"ready"}}}'
slop eval -e 'return slop.actor.call({store: "lab-cw", action: "call", args: {op: "brief", args: {question: "T6"}}})'
```

`lib/grove.js` wraps them (`create(store)`, then `app.find`, `app.record`, `app.plan()` …) for the verbs, the page and Node (`grove.httpStore({url, token, store})`). A plan runs many operations in one turn, all or nothing, with `{$ref: i, field: 'id'}` for an earlier step's result, and `--dry` first: `app.plan()` … `.apply({dry: true})`. `lab schema` lists the operations and who may run them.

## Files

| File | What |
| --- | --- |
| `actor.js` | `call` and `adopt`; the lab in memory by revision; the flags reactor |
| `lib/rules.js` | the model and every rule; pure |
| `lib/ops.js` | the operation table, who is calling, plans, import |
| `lib/grove.js` | the client library |
| `lib/backlog.js` | `BACKLOG.md` → a `lab.import` plan |
| `lib/cli.js`, `verbs/` | the CLI verbs |
| `index.html`, `app.js`, `grove-*.js`, `agent.js`, `presets.js`, `reference.js` | the workbench page (still the prototype's in-memory lab; its assistant runs on an agent session) |
| `test/ops.test.cjs` | `node --test apps/grove/test/ops.test.cjs`; the server test is `pkg/host/grove_test.go` |
