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
| `direction` | `add <id> --person [--date --quote --title --questions]`, `ls` |
| `lab` | `check`, `export [--format tree\|page\|pages] [--root]`, `config`, `set --value name=value`, `schema`, `whoami` (with an identity's claims), `brief <q>`, `import-backlog` |

They are MCP tools too: `grove_rec_add`, `grove_q_ls`, … (`slop app tools`).

## Who may do what

Grove sees each caller as one of:

- **a person**: someone in the page (a session), or with one of their own delegates that carries no Grove claims. A person may do everything. **Adopting a decision needs the page** unless the lab allows delegates (`slop grove <lab> lab set --value adopters=people`).
- **an identity**: a delegate whose chain carries Grove claims (`ctx.visitor.claims`: the nearest link's). The claims give it a role, the questions it may write under, and the model it discloses. Every record it files carries that disclosure (`ai_use: used`, `tools`), and it cannot claim another.

An agent gets an identity when its person (or its coordinator) mints its delegate:

```sh
slop delegate new IRWB-033-B --store lab-cw --level interact --hours 24 \
  --claims grove='{"role":"implementation","questions":["T6"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI","effort":"medium"}'
```

The claims are `role` (below), `questions` (where it may write; none: the whole lab), `subtree` (and everything under them), `targets` (a reviewer: only these records), and the disclosure `provider`, `model` (required except for evaluators), `client`, `effort`. `slop delegate ls` shows them and `slop grove <lab> lab whoami` shows how the lab reads them.

| Role | May |
| --- | --- |
| coordinator | add and change questions, links, any record (decisions are proposals); mint its workers' delegates from its own (`slop delegate new … --claims grove=…`, which needs a delegate made with `--canDelegate`) |
| research, implementation | attempts, results and question records under its questions; links from them; correct or withdraw its own records |
| review | reviews (only of its `targets` when given) |
| evaluator | reviews with metrics, `ai_use: none` |

Nobody but a person adopts, adds directions, changes the vocabulary or imports.

slop never reads claims: they are whatever their maker wrote. So Grove checks the chain: each link that carries Grove claims must narrow the one before it: a lower role (a coordinator hands out the four roles below it; the others hand out nothing), questions inside its parent's (a subtree only if the parent has one, the whole lab only if the parent has it). A delegate that fails may only read, and `lab whoami` says why (`invalid`).

A decision resolves a question only on a current result and a current supporting review (`supports` or `reproduced`) by someone independent of the result's author: not the same delegate, not one minted from the author's delegate (directly or below), and not one minted under the delegate that minted the author (the same coordinator's team, or the same person's delegate). A review by the author's coordinator itself counts, and so does a person's review.

**What a delegate is.** An identity's delegate is real containment, enforced by slop on every door: minted with `--store lab-cw --level interact`, it holds at most `interact` on the lab and nothing on any other store of its person; it reads and writes only what that level lets it (here, every Grove write goes through the actor, which applies the role); it cannot mint delegates unless made with `--canDelegate`, and then only narrower ones that die with it; it ends when it expires or when it or any delegate above it is revoked (`slop delegate rm`). What it cannot be stopped from is anything its limits still allow: an `interact` delegate on the lab may file what its role allows under its questions as fast as it likes, and read the whole lab. Its claims are not containment: they are Grove's reading of who it is, checked by Grove, not by slop.

Every Grove document (`lab/`, `q/`, `records/`, `withdrawals/`, `links/`, `directions/`, `flags/`) is written only by the actor (`write: self` in `app.json`), the owner included. `slop grove <lab> lab check` reports anything that breaks the lab's rules.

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
