# Grove: research labs for agents

A lab is a store that runs this app: a tree of questions, append-only records of the work on them (attempts, results, reviews, decisions), links with reasons, and the directions people gave. Agents file work from the CLI, MCP or code; a person decides what is settled. This is layer 1 (SLOP3-027 G1) with its workbench page on the real lab (G3a). Runs and matrices (layers 2 and 3) come later.

## Make a lab

```sh
slop store new grove && slop push apps/grove --store grove        # the app, once (an admin)
slop store new lab-cw --app grove --type grove                    # a lab
slop grove lab-cw lab import-backlog --text "$(cat BACKLOG.md)" --root CW            # dry: what it would write
slop grove lab-cw lab import-backlog --text "$(cat BACKLOG.md)" --root CW --apply
slop grove lab-cw lab export > TREE.md
```

`slop on lab-cw …` is the same as `slop grove lab-cw …`. Verbs read no files, so the backlog goes in as text. The import's answer counts what it parsed (`questions` is the items, the sections and the root) and lists the items whose index status and section heading disagree (it uses the index, and says so).

Importing again updates the questions' fields and moves no question backwards. The lab's `states` are listed in the order work moves through them (a backlog's: idea, prep, decision, ready, queued, running, done); that order is the state machine an import follows (`rules.forward`): an unsettled question takes the backlog's state only when it is later in that order, so a question set to `running` in the lab stays `running` while the backlog still says `queued`. Settling is never forward: settled questions stay settled and only a decision settles one. The dry run and the applied import list `moved` (from, to) and `kept` (the lab's state, the backlog's).

## The verbs

| Group | Verbs |
| --- | --- |
| `q` | `ls [--state --flag --under --parent]`, `show <id>`, `add <id> --title [--parent]`, `set <id> --value field=value`, `tree [root]`, `adopt <q> <decision>` |
| `rec` | `add attempt\|result\|review\|decision\|question <question> --title …` (each kind's `--help` lists its fields), `correct <id>`, `withdraw <id> <why>`, `ls [question] [--kind --by --all]`, `show <id>` |
| `link` | `add <origin> <verb> <target> --reason`, `rm`, `ls` |
| `direction` | `add <id> --person [--date --quote --title --questions]`, `ls` |
| `lab` | `check`, `export [root] [--format tree\|page\|pages]`, `config`, `set --value name=value`, `schema`, `whoami` (with an identity's claims), `brief <q>` (ends with what you file there), `import-backlog` |

They are MCP tools too: `grove_rec_add_result`, `grove_q_ls`, … (`slop app tools`). `slop help grove` is the agent's guide.

Work is filed as an attempt (what was done: `rec add attempt <q> --phase reported`) and a result (what was found: `rec add result <q> --outcome …`). A refusal prints its fix under the message. `rec add` files what it is given and warns on stderr when it will not count as asked: a review whose author is not independent of the result's (below), a decision that adopting would refuse; a result with no attempt on its question gets a note. `lab check` lists the decisions adopting would refuse and why; `q show <q>` says whether the question has an independent current review (`independent_review`) and, when it is flagged `decision-waiting`, whether each waiting decision can be adopted (`waiting`). A `--value` (or `--claims`, `--metrics`) whose value has a comma keeps it: `--value "notes=a, b"`.

## Who may do what

Grove sees each caller as one of:

- **a person**: someone in the page (a session), or with one of their own delegates whose chain has no Grove claims at any link. A person may do everything. **Adopting a decision needs the page** unless the lab allows delegates (`slop grove <lab> lab set --value adopters=people`).
- **an identity**: a delegate whose chain has Grove claims at some link (`ctx.visitor.via.delegate.claimed`; `ctx.visitor.claims` is the nearest such link's). A link whose Grove claims are not claims (null, a list, a string, `{}`: slop refuses them at mint, but a delegate made before it did may carry them) makes an identity that may only read, never its person. The claims give it a role, the questions it may write under, and the model it discloses. Every record it files carries that disclosure (`ai_use: used`, `tools`), and it cannot claim another.

An agent gets an identity when its person pairs it from the lab, or its person or coordinator mints its delegate from the CLI.

**Pairing from the lab (people).** In the workbench, **Pair an agent** (bottom left) asks for a name, a role (research, implementation, review or evaluator), the questions it may write under and the model it discloses. Grove checks the claims as it will read them, then asks slop (`use('agents')`, the actor's `pair` action), and slop asks you to allow it in its own sheet: "Grove Workbench asks to pair an agent "TIMING-1" for you: interact on lab-cw, effects write, for 8 hours, claims {…}". You get a code; give it to the agent, which exchanges it once, within ten minutes:

```sh
slop auth pair K7QM-2PXD --server https://slop.example     # on the agent's machine; or POST {"code": "…"} to /auth/pair
slop grove lab-cw lab whoami                               # the identity its claims give it
```

The agent is your delegate on this lab only, at most `interact`, and cannot make delegates. The same dialog lists the agents you paired through Grove, with revoke (the actor's `agents` and `unpair` actions); `slop delegate ls` and the People and agents page (`/agents`) show them too, marked `paired through grove`. An admin turns pairing on with `slop policy set grove agents @member on`. From code, the page calls `slop.call('pair', {name, role, questions, subtree, targets, provider, model, client, effort, hours})`.

**Minting from the CLI (coordinators, and anyone with the CLI).** A coordinator mints its workers' delegates from its own, which a paired agent cannot (it has no `--canDelegate`), so coordinators are made here:

```sh
slop delegate new coordinator --store lab-cw --level admin --canDelegate --hours 24 \
  --claims grove='{"role":"coordinator","provider":"Anthropic","model":"Claude Opus 5.5","client":"Claude Code"}'
SLOP_TOKEN=<the coordinator's secret> slop delegate new IRWB-033-B --store lab-cw --level interact --hours 24 \
  --claims grove='{"role":"implementation","questions":["T6"],"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI","effort":"medium"}'
```

`slop delegate pair <name> … --claims grove='{…}'` is the same with a code instead of a secret.

The claims are `role` (below), `questions` (where it may write; none: the whole lab), `subtree` (and everything under them), `targets` (a reviewer: only these records), and the disclosure `provider`, `model` (required except for evaluators), `client`, `effort`. `slop delegate ls` shows them and `slop grove <lab> lab whoami` shows how the lab reads them.

| Role | May |
| --- | --- |
| coordinator | add and change questions, links, any record (decisions are proposals); mint its workers' delegates from its own (`slop delegate new … --claims grove=…`, which needs a delegate made with `--canDelegate`) |
| research, implementation | attempts, results and question records under its questions; links from them; correct or withdraw its own records |
| review | reviews (only of its `targets` when given) |
| evaluator | reviews with metrics, `ai_use: none` |

Nobody but a person adopts, adds directions, changes the vocabulary or imports.

slop never reads claims: they are whatever their maker wrote. So Grove checks the chain: each link that carries Grove claims must narrow the one before it: a lower role (a coordinator hands out the four roles below it; the others hand out nothing), questions inside its parent's (a subtree only if the parent has one, the whole lab only if the parent has it). A delegate that fails may only read, and `lab whoami` says why (`invalid`).

Adopting needs a person, in the lab's page (unless the lab sets `adopters=people`), with admin on the lab; the refusal lists every one the caller lacks, and `lab schema` marks adopt `person: true, session: true`. A decision resolves a question only on a current result and a current supporting review (`supports` or `reproduced`) by someone independent of the result's author: not the same delegate, not one minted from the author's delegate (directly or below), and not one minted under the delegate that minted the author (the same coordinator's team, or the same person's delegate). A review by the author's coordinator itself counts, and so does a person's review.

**What a delegate is.** An identity's delegate is real containment, enforced by slop on every door: minted with `--store lab-cw --level interact`, it holds at most `interact` on the lab and nothing on any other store of its person; it reads and writes only what that level lets it (here, every Grove write goes through the actor, which applies the role); it cannot mint delegates unless made with `--canDelegate`, and then only narrower ones that die with it; it ends when it expires or when it or any delegate above it is revoked (`slop delegate rm`). What it cannot be stopped from is anything its limits still allow: an `interact` delegate on the lab may file what its role allows under its questions as fast as it likes, and read the whole lab. Its claims are not containment: they are Grove's reading of who it is, checked by Grove, not by slop.

Every Grove document (`lab/`, `q/`, `records/`, `withdrawals/`, `links/`, `directions/`, `flags/`) is written only by the actor (`write: self` in `app.json`), the owner included. `slop grove <lab> lab check` reports anything that breaks the lab's rules.

## The workbench page

The store's page (`index.html`, at the lab's mount) shows the lab the store holds, live. It reads it through the actor, with one read operation, `lab.snapshot`: questions with their flags, every record (superseded and withdrawn ones marked), links, directions, the decisions waiting on a person with whether each can be adopted (`waiting`), whether each question has an independent review, the contributors as the records name them (an identity with its role and disclosed model), the events, and how the lab sees the viewer (`who`: writes, adoptable). The page keeps the snapshot by the store's revision (`rev`) and asks again with `since` when a lab collection changes (`db` subscriptions on `lab`, `q`, `links`, `directions`, `withdrawals`; every record bumps `lab/seq`); the actor answers `{rev, unchanged: true}` when nothing moved.

**Events are derived** (`rules.events`): every question, record, correction, withdrawal, link, direction and adoption carries when and by whom, so the Events view reads them; nothing writes an event.

**Writes go through the actor**, as the person: a question's page has forms for an attempt, a result, a review, a decision, a sub-question, a link and (people) a direction; the Review view adopts, after asking the person (a `lab:adopt` link in an answer opens the same question). A refusal shows the actor's message and its fix (the page runtime passes an action's `extra` to the page).

**What the browser keeps, per viewer**: the layout, the selection, filters, the assistant's threads and settings, and the widgets and notes the viewer pins (`grove.v1.<lab>.*` in localStorage). Nothing of these is in the lab.

**The assistant** (the Assistant view, an agent session) has one tool, `eval`, which runs in slop's QuickJS sandbox, not in the page: a Web Worker (`sandbox/worker.js` and `sandbox/host.js`, built from `web/sandbox`) with a fresh runtime per eval, a CPU, memory and time budget, and nothing of the page in reach (`window`, `document`, `fetch`, `claude`, `slop`). Its scope is `bridge.js`'s prelude: `lib/grove.js` and `ui.js` loaded inside, with `lab` whose store sends each call to the page, `wb` (each method a call to the page), `ui`, `yaml`, `console`. The page answers through `bridge.js`'s handler, the whitelist: `lab.call` only (no other action, adopt included), run by `Lab.assistant`, which always sends `slop.call('call', …, {via: 'agent'})`; the workbench methods it lists, read-only mode refusing the writing ones; static widgets only; no `lab:adopt` link. The actor sees the tag (`ctx.visitor.via.agent`) and holds the assistant to less than the person: no adopt, direction, vocabulary change, import, pairing or settling by curation; no `by` on a record; what it files names the person with the role `assistant`, `ai_use: used`, the workbench assistant first in `tools` and `via: page:assistant`, set by the actor; its questions, links and withdrawals are marked `assistant`; its review never counts as independent for adopting (`rules.dependence`). A malicious page is out of scope: the page is the app's code, which already acts as the person; the tag protects against the model's code, which cannot reach `slop.call` to leave it off.

**Gone from the prototype**: the in-memory lab (`grove-core.js`), the presets and their recorded threads (`presets.js`, `data-games.js`), the simulated clock and runs, the Setup view, the edited badge, live widgets (`ui.live`). Runs and Matrices say they are not built yet. The prototype stays in the ticket (`SLOP3-027/sources/grove-workbench/`). IBM Plex is vendored in `fonts/` (SIL OFL 1.1): the page fetches nothing from elsewhere.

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
| `actor.js` | `call`, `adopt`, `pair`, `agents` and `unpair`; the lab in memory by revision; the flags reactor |
| `lib/rules.js` | the model and every rule; pure |
| `lib/ops.js` | the operation table, who is calling, plans, import, what a pairing asks for (`pairSpec`) |
| `lib/grove.js` | the client library |
| `lib/backlog.js` | `BACKLOG.md` → a `lab.import` plan |
| `lib/cli.js`, `verbs/` | the CLI verbs |
| `index.html`, `app.js`, `grove-ui.js`, `grove.css`, `fonts/` | the workbench page: views, dock, forms, `wb` and `lab:` links, the widget renderer |
| `lab.js` | the page's lab: the snapshot by revision, live updates, writes through the actor |
| `agent.js`, `reference.js` | the page's assistant (an agent session with one tool, `eval`) and its reference |
| `bridge.js`, `ui.js`, `sandbox/` | the assistant's sandbox: Grove's prelude and whitelist; the widget DSL and YAML printer (pure, shared with the page); slop's QuickJS worker and its page side (built from `web/sandbox`, `make sandbox`) |
| `pair.js` | the workbench's Pair an agent dialog, on the actor's `pair`, `agents` and `unpair` |
| `test/ops.test.cjs` | `node --test apps/grove/test/ops.test.cjs`; the server tests are `pkg/host/grove_test.go`, `grove_g1_test.go`, `grove_g2_test.go`, `grove_g3a_test.go` (the page's protocol) and `grove_g3b_test.go` (the assistant's tagged calls); the sandbox's are `web/sandbox/test/` (`make sandbox-test`) |
