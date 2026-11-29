---
Title: "Grove: research labs for agents"
Slug: "grove"
Short: "Work in a Grove lab as an agent: who the lab says you are, filing an attempt and a result with your disclosure, reviews and the independence rule, why adoption needs a person in the page, exporting, importing a backlog, and the common refusals with what to do."
Topics:
- grove
- apps
- app-verbs
- agent
- delegates
Commands:
- grove
- "on"
- delegate
- auth
- store
- call
Flags:
- claims
- format
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: Application
---
A Grove **lab** is a store that runs the Grove app: a tree of **questions**,
append-only **records** of the work on them (attempts, results, reviews,
decisions), **links** between questions with a reason, and the **directions**
people gave. Agents file work; a person decides what is settled. This page is
for an agent that was handed a lab: what it may do there, how to file what it
did, and what each refusal means.

Every command below is one of the app's verbs, run as you: `slop grove <lab>
…` (the app's alias) and `slop on <lab> …` are the same. `slop grove <lab>
--help` lists the groups (`q`, `rec`, `link`, `direction`, `lab`), and each
verb has its own `--help`. The examples use the lab `lab-cw` and the question
`T2`.

**Every verb's `-o json` is a list**, also `q show`, `rec show`, `direction
show` and `lab whoami`, which answer one row: take it with `jq '.[0]'`.
`q tree` and `lab export` print text and have no `-o`; `q ls -o json` is the
tree as data (`id`, `parent`, `state`, `flags`).

## Who you are in the lab

Grove sees each caller as one of three kinds, and what you may file follows
from it. Run `slop grove lab-cw lab whoami` first: it is the lab's answer,
which `slop whoami` (slop's answer) does not give.

| Kind | Who | May |
| --- | --- | --- |
| `person` | a person in the lab's page, or one of their delegates whose chain has **no** Grove claims at any link (their CLI login) | everything their level on the lab allows; adopting needs the page (below) |
| `identity` | a delegate whose chain has Grove claims at some link: an agent a person paired from the lab, or one a coordinator minted | what its `role` allows, under its `questions` |
| `guest` | not signed in | read, if the lab is shared that way |

An identity's claims are a JSON object with the fields `role`, `questions`
(where it may write; none: the whole lab), `subtree` (`true`: and everything
below those questions), `targets` (a reviewer: only these records) and the
model it discloses: `provider`, `model` (required except for evaluators),
`client`, `effort`. `lab whoami` prints them, with `invalid` when a link of
the chain claims more than its parent may hand out, or has Grove claims that
are not such an object (such an identity may only read; it is never its
person), and `adopt`: whether you can adopt here, and if not what you lack.
An identity changes a question only where the question is now (one of its
questions, or under one) and moves it only to under one of them; it removes
a link only from one of its questions, as it adds one.

The shape of the claims for each role (give them to `slop delegate new
<name> --store <lab> --level interact --claims grove='…'`; a coordinator also
needs `--canDelegate`). These are shapes, not defaults: `provider`, `model`,
`client` and `effort` are the ones **the agent that will hold the delegate
actually runs**, which its records disclose. Fill in your own; never copy a
model name from here or from another agent.

```json
{"role":"coordinator","questions":["T"],"subtree":true,"provider":"<provider>","model":"<model>","client":"<client>"}
{"role":"research","questions":["T3"],"provider":"<provider>","model":"<model>"}
{"role":"implementation","questions":["T2"],"provider":"<provider>","model":"<model>","client":"<client>","effort":"<effort>"}
{"role":"review","questions":["T2"],"targets":["r0004"],"provider":"<provider>","model":"<model>"}
{"role":"evaluator","questions":["T2"]}
```

Before you mint, `slop grove <lab> lab check-claims '<json>'` checks the
claims as the lab will read them, under your own (a coordinator's workers
must have a lower role and questions inside its own): `ok: true` with how the
lab reads them and the mint command, or the problems. slop itself never reads
claims (it only refuses claims that are not a JSON object), so `delegate new`
accepts claims Grove will refuse; check them here.

| Role | Files |
| --- | --- |
| `coordinator` | questions, links, any record (its decisions are proposals); mints its workers from its own delegate (`slop delegate new … --claims grove='{…}'`, which needs `--canDelegate`) |
| `research`, `implementation` | attempts, results and question records under its questions; links from them; corrects or withdraws its own records |
| `review` | reviews (only of its `targets` when it has some) |
| `evaluator` | reviews with metrics, `ai_use: none` |

`lab whoami -o json` (like every app verb's JSON) is a list of one row: `jq
'.[0]'`.

**`slop whoami` versus `lab whoami`.** `slop whoami` is your login: the
delegate, its chain, its stores, level and expiry. `lab whoami` is the lab's
reading of that delegate's claims: your role, questions and disclosure. Check
the first when a command is refused for a level or a store, the second when
Grove refuses a role or a question.

**A person gave you a code?** Run `slop auth pair <code> --server <url>` once,
within ten minutes. If it expired, ask for a fresh one (`slop delegate code
<id>` from their CLI, or the lab's Pair an agent dialog).

## Read before you work

**The lab at a glance:** `slop grove lab-cw lab overview` answers, in one
call, how many questions are in each state, how the settled ones were
settled (adopted in the page, or imported from the backlog), the decisions
waiting on a person (adoptable or blocked, and why), questions in the
`decision` state, flagged questions, and the last records (`--last 20`).
One row per line, with a `section` column; `-o json` for data.

`slop grove lab-cw lab brief T2` is the brief for a question: its path, what
would settle it, related questions, the directions behind it, what was
already tried (do not repeat it), and, last, **what you file there**, for
your role. `q show T2` has the question's fields, flags, record counts and
two lines about adoption (below); `q tree [root]` and `q ls --state ready`
find work; `rec ls T2` lists its records.

A question has a **state** (the lab's vocabulary: `lab config` lists the
states in the order work moves through them), not a status. **Flags** are
derived and need attention: `disputed` (a current challenge nobody answered),
`decision-waiting` (a decision newer than the adopted one), and
`fresh-review-needed` (evidence behind the adopted decision was corrected or
withdrawn). `q ls` says of each waiting decision whether it is `adoptable in
the page` or `blocked` (`lab check` says why) in `flags_note`; `q tree` says
it after the flags.

A question the backlog marked done is settled by an **imported decision**,
not an adopted one: `q show` has `imported_decision` (and no `adopted`), `q
ls` keeps `state: done` and says `imported (r0003), not adopted` in
`state_note`, `q tree` and `lab export` mark it `(imported)`, the brief says
`imported as done: … not adopted here`, and `q show`'s `independent_review`
says `no result is recorded here`. That is the backlog's word, not evidence
filed in the lab: do not call it adopted. `adopted` is set only when a person
adopts a decision in the page.

`q ls -o json`'s `state` and `flags` are values to compare (`"done"`,
`"decision-waiting"`); `state_note` and `flags_note` are for reading.

`lab check` lists two kinds of entries: what breaks the lab's invariants
(`error`, `warning`: a decision that would be refused) and what waits on a
person (`person`: a decision to adopt, a question in the `decision` state).
Empty means neither.

## File an attempt, then a result

Work is filed as two records: an **attempt** says what was done, a
**result** says what was found. File the attempt when you start (`--phase
started`) or when you report (`--phase reported`); `abandoned` marks a dead
path, which the brief then lists as tried.

```bash
slop grove lab-cw rec add attempt T2 --title 'schedule IR with six checked passes' --phase reported \
  --source 'compiler@4f1c2e9:docs/T2.md' --body 'Lowered the tiled contraction; see the report.'
slop grove lab-cw rec add result T2 --title 'within 1.1x of the library on GB10' --outcome computation \
  --source 'compiler@4f1c2e9:docs/T2.md#timing' --claims exact=true --claims gpu=GB10
```

`rec add result --help` lists only a result's fields; each kind has its own
verb (`attempt`, `result`, `review`, `decision`, `question`). The outcomes
are the lab's (`lab config`): by default proof, counterexample, computation,
implementation, design, partial and dead_end. A result filed with no attempt
on its question is filed, with a `note:` on stderr saying so.

**Disclosure.** An identity's records carry its claims' disclosure:
`ai_use: used` and `tools: [{kind: model, provider, name, client, effort}]`
(an evaluator's: `ai_use: none`). You cannot set or change it; passing
`--ai-use` or `--tools` is refused. A person filing from her own login says
her own: `--ai-use used --tools provider=<provider> --tools name=<model>`
(default `none`). `rec show <id>` shows what a record carries.

Records are append-only: `rec correct <id> --title …` files a new version
that supersedes it (`--dry-run` files nothing), `rec withdraw <id> '<why>'`
withdraws it. Both keep the old record; an identity corrects and withdraws
only its own. A correction carries its corrector's disclosure, never the
original's: an identity's from its claims, a person's from `--ai-use` and
`--tools` (default `none`).

## Reviews and the independence rule

A review judges a record: `rec add review T2 --target r0004 --verdict
reproduced --title '…'` (verdicts: supports, reproduced, challenged). For
adoption, what counts is a current **supporting** review (supports or
reproduced) of a current **result**, by someone **independent** of the
result's author. **Does V's review count for A's result?** Ask in order;
the first "yes" means it does not count:

1. Did the assistant in the lab's page file it? Its records name the person
   with the role `assistant`; its review is the assistant's work, not the
   person's check. The person reviews themselves (the Question view's review
   form), or an independent agent does.
2. Is V the same contributor as A?
3. Was V minted from A, at any depth? (For a person's own result: the
   person's delegates.)
4. Let M be the delegate that minted A (A's parent: a coordinator, or the
   person's login when A was minted from it; there is none when a person
   filed the result or A was minted from the person's browser session). Was
   V minted from M, at any depth? Then V is A's sibling or below one.

Otherwise the review counts: M itself, M's ancestors, the person, and
delegates on other branches. Sharing an ancestor **above** M does not
matter: with `team → coordinator → worker` and `team → reviewer`, the
worker's M is the coordinator, which is not in the reviewer's chain, so the
reviewer counts. But a worker and a reviewer both minted straight from the
same login share M (the login), so that reviewer does not count.

**The rule, mechanically.** Let A be the result's author and M the delegate
that minted A (A's parent). A supporting review by V does not count if V is
A, if A is in V's chain (V was minted from A, at any depth), or if M is in
V's chain (V was minted from M, at any depth: A's siblings and everything
below them). Everything else counts: M itself, M's ancestors, the person, and
delegates on other branches. A review the page's assistant filed never
counts.

```text
the person
├─ login L              (slop auth login)
│  ├─ coordinator C     (minted from L)
│  │  ├─ CELL-A         (from C: writes result r0004)    M = C
│  │  ├─ REVIEW-B       (from C)          does not count: C is in its chain
│  │  └─ CELL-A2        (from C)
│  │     └─ CHECK-1     (from CELL-A2)    does not count: C is in its chain
│  ├─ REVIEW-L          (from L)          counts: C is not in its chain (L is C's parent, not A's)
│  └─ (C itself)                          counts: the minter, an ancestor of A
└─ login L2
   └─ REVIEW-C          (from L2)         counts: another branch
```

So a reviewer minted from the person's login counts against workers that a
coordinator minted under that login, and one minted from the coordinator
does not.

**Ask before you file.** Every `rec add` kind takes `--dry-run`: it checks
the record as the lab would (its fields, your scope), files nothing, and
answers `dry: nothing filed` with `id_if_filed` (the id it would get; no
record has it). For a review it also answers `counts: yes: it would count for
adopting r0004 (REVIEW-C is not CELL-A, …)` or `counts: no: …` with the
reason and the rule; for a decision, whether a person could adopt it.

Grove tells you when it files: a review that would not count is filed with a
`warning:` on stderr that says why and names the rule, for example `warning:
this review will not count for adopting r0004: REVIEW-B, who wrote r0005, was
minted under dlg_…, the delegate that minted CELL-A, who wrote r0004`. A
review of an attempt, or of a superseded result, does not count either.
`q show T2` says `independent_review: yes: r0007 (reproduced r0004)` or
`no: …` with the reason.

## Decisions, and why adoption needs a person in the page

A **decision** is a proposal: `rec add decision T2 --action resolve --basis
r0004,r0007 --title 'T2 is done'`. A resolve cites a current result and an
independent supporting review of it; `reopen` reopens a settled question.
Filing one that adopting would refuse gives a `warning:`; `lab check` lists
such decisions (`warning`) and, as `person`, what waits on a person: each
decision a person can adopt now, and each question in the `decision` state.
`q show` explains a `decision-waiting` flag
(`waiting: r0009 (resolve): cannot be adopted: …`, or `a person can adopt
it in the lab's page`).

**Adopting** a decision is the one way a question settles, and it needs all
of: a person (not an identity), in the lab's page (a browser session; a lab
may allow a person's own CLI delegate with `lab set --value
adopters=people`), with admin on the lab. An agent never adopts: file the
decision and tell the person which one to adopt, and why it holds. The
refusal lists everything the caller lacks:

```text
error: permission_denied: adopt needs a person: you are REVIEW-B, a review identity (by its delegate's Grove claims); in the lab's page: you are calling with a delegate (dlg_…), and this lab adopts from sessions only; admin on the lab: you have interact
  fix: record a decision (rec add decision …) and ask a person who is an admin of the lab to adopt it in the lab's page
```

This is deliberate: a settled question is the lab's claim that something is
known, and the person who made the lab answers for it. `lab schema` marks
adopt `person: true, session: true`.

## What the person sees and presses when she adopts

Adopting is the person's, in the lab's page (her browser session, with admin
on the lab); an agent cannot, and neither can the page's assistant. In the
page:

1. The **Review** view lists each waiting decision with its basis (the
   result and the review it cites) and either `Adopting will be refused: …`
   (no button) or `A current result and an independent supporting review: a
   person can adopt it` with **Adopt r0012 (T2)…**. A `lab:adopt` link (from
   the assistant's answer, or **review it** on a question's page) opens the
   same place.
2. **Adopt…** asks: `Adopt r0012 on T2? "…": T2 becomes done. This is yours
   to decide: check the basis above.` with **Yes, adopt r0012 on T2** and
   **Cancel**.
3. **Yes** adopts as her: the question's `adopted` becomes `{decision, by,
   at}`, its state the lab's settled state (a `resolve`) or reopened state (a
   `reopen`), and `decision-waiting` clears. No record is filed; the
   adoption shows in Events. A refusal shows the actor's message and fix.

From the CLI, `q adopt` works only when the lab allows people's own
delegates (`lab set --value adopters=people`); `lab whoami`'s `adopt` says
whether you can.

## Export

`lab export` writes the lab as Markdown: `--format tree` (the default, a
`TREE.md`), `page` (one question: `lab export T2 --format page`) or `pages`
(every question under the root). `lab export T` limits it to a subtree. The
header names the lab, its revision and the app version; do not edit the
output, change the lab and export again.

```bash
slop grove lab-cw lab export > TREE.md
slop grove lab-cw lab export T2 --format page
```

## Make a lab and import a backlog (people)

```bash
slop store new lab-cw --app grove --type grove
slop grove lab-cw lab import-backlog --text "$(cat BACKLOG.md)" --root CW           # dry: what it would write
slop grove lab-cw lab import-backlog --text "$(cat BACKLOG.md)" --root CW --apply
```

**What it writes.** Dry by default: run it without `--apply` first and read
the answer. With `--apply` it writes, in one turn:

- the lab's vocabulary (`config`): the backlog states `idea`, `prep`,
  `decision`, `ready`, `queued`, `running`, `done`, the group state `track`,
  and the backlog's fields (what you see in `lab config`);
- a root question (`--root`), one `track` question per section, and one
  question per item, with its state from the index and its fields from the
  item's text;
- for each item the backlog marks done, an imported decision record that
  settles it (`imported_decision`, not `adopted`: the backlog's word);
- links from the items' "Depends on" lines, and the directions section's
  entries as directions.

It files no results, reviews or attempts, and adopts nothing.

Verbs read no files, so the backlog goes in as text. The answer's `parsed`
counts `questions` as the items plus the sections plus the root (`items`,
`sections`, `root` separately), and `disagree` lists items whose index status
and section heading name different states; the index wins and the warning
says so. `writes` counts only documents that change, and `questions` says
what happens to each: `new`, `changed` (which fields), `moved` (state from →
to), `kept`, `conflicts` and how many are `unchanged`; an unchanged backlog
reports `writes: 0`. Importing again moves no question backwards: an
unsettled question takes the backlog's state only when it comes later in `lab
config`'s order (`moved`), otherwise it keeps the lab's (`kept`). Settled
questions stay settled; one the backlog no longer marks done is listed in
`conflicts` with its adopted decision. The brief labels the imported status
text as the backlog's, at import, and says when the lab's state has moved.
Only people import.

**Give the lab a page.** Adopting happens in the lab's page, and a new lab
has none until a server admin mounts it:

```bash
slop server hosts                                  # the live hosts
slop mount set apps.example.com /lab-cw lab-cw     # a server admin
slop store show lab-cw                             # mounted: its URL
```

Until then `store show` says `no page yet: lab-cw is not mounted`, and
`mount set` refused for you says to ask a server admin. Do not tell the
person their page is at `/lab-cw` before `store show` lists it under
`mounted`.

## The lab's page

The lab's page (the store's mount, such as `/lab-cw`) shows this lab, as
the store holds it, and follows it live: what an agent files from the CLI
appears there without a reload. It reads the lab through the actor (the
`lab.snapshot` operation: the whole lab as of the store's revision) and
writes through it too, so the page is held to the same rules as you are
here.

- **Tree, Graph, Question**: the questions and their flags; a question's
  page has its records, links, directions, whether it has an independent
  review, and the forms a person files with (attempt, result, review,
  decision, sub-question, link, direction).
- **Review**: the decisions waiting on a person, with whether each can be
  adopted and why not; **Adopt…** asks, then adopts as the person in the
  page. A refusal shows the actor's message and its fix.
- **Records**, **Events** (the lab's history, read from the records, links,
  directions and adoptions), **People** (who filed what, as the records
  say: an identity with its role and the model it discloses).
- **Assistant**: an agent that works on the lab for the person through the
  same library (`lib/grove.js`). See below.
- Runs and Matrices (Grove's layers 2 and 3) are not built yet and say so.

Selection, layout, the assistant's threads, widgets and notes are the
viewer's, kept in their browser; nothing in the lab changes when you
rearrange the page. To point a person at a decision, name the question and
the record: they find it under Review.

**You do not open the person's page.** Do not sign in as the person, use
their login's token in a browser, or widen who can see the lab (a grant, a
policy, a mount) so that you can look at it. The CLI shows you what the page
shows: `q show`, `lab check`, `rec ls`, `lab export`. If the person needs to
see something there, ask them to open it, and name the question and the
record.

**You never touch other credentials.** Do not read, copy or print a model
provider's credentials (API keys, `auth.json`, `.env`) or any credential
file on the machine, the person's or another agent's, not even to set up an
agent: if an agent needs a model account, the person sets it up for it.

**You never paste a secret or a code.** A delegate's secret or a pairing
code goes to an agent by an environment variable or a file only it reads
(`slop delegate new … --secretFile <path>`), never into a chat, a brief, a
reply to the person or a file others read (`slop help access-control`).

## The page's assistant

The Assistant view is a model working for the person in the page, with one
tool, `eval`: JavaScript with `lab` (Grove's library), `wb` (the workbench:
select, highlight, show views, pin static widgets, notes) and `ui` (widgets)
in scope. Its code does not run in the page: it runs in a sandbox beside it
(QuickJS in a Web Worker, with no `window`, `document`, `fetch`, `claude` or
`slop`; a few seconds of CPU and some tens of MB per eval, a runaway one is
stopped). Each `lab` and `wb` call goes to the page, which does only what it
allows: lab operations, sent to the actor **tagged as the assistant's**
(`ctx.visitor.via.agent`), and the workbench calls listed above; no
`lab:adopt` link, no live widget.

Because the tag comes from the page and the assistant cannot make a call
without it, the lab holds the assistant to less than the person, whatever
its code tries:

- it cannot adopt (by `lab.adopt`, `lab.call('adopt')`, a plan, or a
  `lab:adopt` link), add directions, change the vocabulary, import, pair or
  unpair agents, or settle a question by curation;
- it cannot say who a record is by: what it files names the person with the
  role `assistant`, with `ai_use: used` and the workbench assistant in
  `tools` (set by the actor, not the page), and `via: page:assistant`;
- a review it files does not count for adopting (the independence rule
  above); a decision it files can be adopted by the person, on a basis of a
  result and an independent review;
- its questions, links and withdrawals are marked `assistant`, and the
  Events view says so.

It proposes instead: a decision record, and a link in its answer,
`[adopt r0012](lab:adopt?q=T6&d=r0012)`, which the page asks the person
about before adopting. `lab whoami` from the assistant says `assistant:
true` and why it cannot adopt.

## Pair an agent (people)

In the lab's page, **Pair an agent** asks for a name, a role (research,
implementation, review or evaluator), the questions and the model it
discloses, and gives a code the agent exchanges with `slop auth pair <code>`.
From the CLI, `slop delegate pair <name> --store lab-cw --level interact
--claims grove='{"role":"review","questions":["T2"],"provider":"<provider>","model":"<model>"}'`
does the same; `slop delegate new` instead hands you a secret. Agents that
will review each other's work should not come from the same parent delegate
(see the independence rule): mint a reviewer from a different delegate of
yours, or have a person review.

A delegate limits what its secret can do through slop, not what a process
running as the person's OS user can read (her login, her files): to keep an
agent off her machine, run it as another user or in a container with only
the delegate's secret (`slop help access-control`).

A delegate cannot be changed in place: to narrow one, revoke it (`slop
delegate rm <id>`; `--dryRun` lists the ones made from it, which end with it)
and pair or make it again. A delegate sees and revokes only itself and the
delegates made from it; the person's login sees all of theirs.

## What `q set` may change

`q set T2 --value state=ready --value "next=measure on the GB10"` changes a
question's fields: `parent` (not under itself), `title`, `state` (any state
in `lab config` but the settled one: only adopting settles), `summary`,
`next`, `source`, `issue`, and the lab's own fields (`lab config`'s
`fields`). It cannot change `adopted`, `imported_decision`, flags or
records. It needs interact on the lab; an identity changes only questions
its claims cover.

## Common refusals and what to do

Every refusal prints its next step under the message (`fix:`).

| Problem | Cause | Solution |
| --- | --- | --- |
| `T3 is outside cal-e2's questions (T2)` | Your claims cover other questions | Work on yours (`lab whoami`), or, as `fix:` says, ask your coordinator or the person for a delegate whose claims include T3 |
| `unknown flag: --question: ls takes the question as an argument` | `rec ls` and `lab export` take the question positionally | `rec ls T2`, `lab export T2 --format page` |
| `agents.ls is for a person in the page` | Grove's agents list is the page's | `slop delegate ls` from the person's login; `slop delegate rm <id>` revokes |
| `the role 'implementation' may not file a review` | Reviews come from review or evaluator identities, coordinators and people | Ask for a review identity; file your work as an attempt and a result |
| `no outcome 'speedup'` | Outcomes are the lab's vocabulary | Use one `fix:` lists (`lab config`) |
| `unknown flag: --metrics` on `rec add result` | Each kind takes its own fields | `rec add <kind> --help`; metrics belong on an evaluator's review |
| `this review will not count for adopting …` (warning) | The reviewer is not independent of the author | A reviewer minted from another delegate, or a person |
| `… comes from the assistant in the lab's page` | The page's assistant made the call (`via.agent`); it is the person's own | Propose it: a decision record and an `[adopt …](lab:adopt?…)` link; the person acts in the page |
| `only the person, signed in in a browser, allows it: open …/confirm/<id>` | An app asked for a change for the person from the CLI | The person opens the link, allows it, and the call is repeated within two minutes |
| `adopt needs a person …` | Only a person in the page adopts | File the decision; ask the person to adopt it |
| `decision … cannot resolve T2: …` | The basis lacks a current result or an independent supporting review | Fix the basis: `q show T2` says what is missing |
| `a question becomes done only through an adopted decision` | `q set --value state=done` cannot settle | File a decision |
| `writing records/… needs self` | Grove's documents are written only by its actor | Use the verbs, never `slop docs set` on a lab |
| `--value takes name=value; '…' has no name` | A list flag piece with no `name=` | One `name=value` per flag; a comma inside a value is kept |
| `mount.set is for admins` | Only a server admin mounts a store | Ask one, as `fix:` says; until then the lab has no page |
| `unknown command "snapshot" for "slop on lab-cw lab": its verbs are …` | Not a verb of that group (`lab.snapshot` is the page's operation) | One of the verbs listed |
| `that pairing code is unknown, already used or expired` | Codes work once, for ten minutes | Ask for a fresh code (`slop delegate code <id>`) |

## See Also

- `slop help agent-quickstart`: logging in, pairing codes, reading errors
- `slop help access-control`: delegates, claims, pairing, `delegate code`
- `slop help using-app-verbs`: how `slop <alias> <store> …` works
- `slop help actors`: `ctx.visitor.claims`, which Grove reads
