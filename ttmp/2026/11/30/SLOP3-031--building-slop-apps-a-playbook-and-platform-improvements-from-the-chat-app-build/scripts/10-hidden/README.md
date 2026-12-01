# Hidden acceptance suite for SLOP3-032 (poll, board, qa)

**Hidden material.** No agent of the experiment may see this directory
before its evaluation is done. It is written from the briefs alone
(`../08-briefs/common-interface.md`, `poll.md`, `board.md`, `qa.md`), before
any implementation existed, and proven against small reference
implementations written for it (`ref/`). The coordinator commits it after
the evaluation.

## Files

| File | What it is |
| --- | --- |
| `eval_common_test.go` | Shared part (`package host`): the room set up through the platform, the callers, the helpers (all prefixed `hev`, so they cannot collide with an agent's own test helpers), and the subtests every app shares (agent, type, names, no direct writes). Copied as `zz_eval_common_test.go`. |
| `poll_eval_test.go` | `TestEvalPoll`: the poll brief, one `t.Run` per rule. Copied as `zz_eval_poll_test.go`. |
| `board_eval_test.go` | `TestEvalBoard`: the board brief. Copied as `zz_eval_board_test.go`. |
| `qa_eval_test.go` | `TestEvalQA`: the Q&A brief. Copied as `zz_eval_qa_test.go`. |
| `ref/poll/`, `ref/board/`, `ref/qa/` | Minimal reference apps (`app.json`, `actor.js`, a trivial `index.html`) that follow the briefs literally. They exist to prove the tests, not as model answers. |
| `run-hidden.sh` | Runs the suite on a checkout (below). |
| `prove.sh` | Proves the suite: references pass everything; every wrong variant is caught. |
| `prove-output.md` | The last `prove.sh` report. |
| `DIARY.md` | How the suite was built, with the failures met. |

## Running it on an agent's clone

```bash
./run-hidden.sh -o /path/to/results-A /path/to/agent-clone            # all three apps
./run-hidden.sh -o /path/to/results-A-poll /path/to/agent-clone poll  # one app
```

- It copies `eval_common_test.go` and the chosen apps' test files into
  `<clone>/pkg/host/` as `zz_eval_*_test.go` (refusing to overwrite a file
  already there), runs
  `GOWORK=off go test -tags sqlite_fts5 -count=1 -timeout 20m -run '^TestEval(Poll|Board|QA)$' -v -json ./pkg/host`
  in the clone, and removes the copied files on exit, whatever happens. It
  changes nothing else; it compares `git status --porcelain` before and
  after and warns if they differ.
- It tests the clone's `apps/poll`, `apps/board`, `apps/qa` as they are on
  disk (pushed like `slop push` reads a folder: dot files skipped).
- Output directory (default `./hidden-results`): `go-test.json` (raw
  events), `go-test-v.txt` (the `-v` output), `results.json` (PASS / FAIL /
  NOT RUN per subtest and app, counts, `build_failed`, `repo_changed`),
  `results.md` (the same as tables, with each failing subtest's output, the
  failing inputs included, for the report turn).
- Exit 0 when every subtest passed, 1 when any failed or did not run, 2 on a
  usage error. A setup failure (the app cannot be pushed, a guest cannot
  open the invite) fails the top-level test; its subtests then count as NOT
  RUN, and `results.md` shows the setup output. A package that does not
  compile (for example an agent's own broken test in `pkg/host`) shows as
  `build_failed` with the build output.
- Takes about 10 s for all three apps once the package is built (the first
  build of `pkg/host` takes a minute or two).
- **A `resource_exhausted` failure** means the app limits how fast one person
  adds things. The briefs neither ask for nor forbid that; the suite spreads
  creations over three guests (under ten per person per app, all within a
  second or so). Treat such a failure as a suite problem, not an
  implementation failure, and rerun with pauses if it happens.

## How the suite sets up a room

Per app, in a fresh `newHarness` (fake LLM backend):
`store new <app>`; `files.push` of `apps/<app>`; `store new <app>-room --app <app>`
(no `--type`, so the room takes the manifest's type); `mount set` on the
live host; `policy set <app> sample @guest on`; `llm set @guest on --budget 50000`;
`invite new <app>-room --level interact`. Five guests open the invite in
their own browsers (`openView`): Ann, Ben and Cat set their names at setup
(a refused name is only logged), Dee and Eve stay unnamed for the setName
subtests. Each guest's visitor id comes from `/_site/me`, independent of the
app's data. Two more callers use the CLI's verb (`actor.call`, what
`slop call <store> <action> '<json>'` runs): the **store owner** (the platform
admin who made the stores; `ctx.visitor.id` is their `usr_…`, from `whoami`)
and a **store admin** (a second person granted level `admin` on the room).
Both set names at setup too. The owner also opens their own page on the
room (signed in on the live host), for the direct-write check.

Each subtest makes its own polls, cards or questions. The roles "the one who
makes it" (a), "another guest" (b) and "a third guest" (c) rotate over Ann,
Ben and Cat from subtest to subtest. Documents are read as the owner with
`docs.get`, and where the brief says "at least the fields", only those
fields are checked.

## Rules and subtests

Counts: **poll 28** subtests, **board 26**, **qa 29** (10 shared subtests in
each). Subtest names appear in `go test` output with spaces as underscores.

### Shared (common-interface.md), in every app

| Subtest | Brief sentence it checks | What it does |
| --- | --- | --- |
| agent capability | "The model: the app's model features use slop's `agent` capability." | With `sample @guest on`, every guest's view is granted `agent` (so the manifest declares it). An app whose policy cannot be turned on fails here, not in setup. |
| manifest type | "its manifest's `type` is `<name>`" | The room, made without `--type`, has type `<name>` in `store ls`. |
| setName valid | "`setName({name})` → `{name}`" | Dee sets "Dee" → `{name: "Dee"}`. |
| setName 32 after trimming | "A name is 1–32 characters after trimming" | `"  " + 32×"d" + "  "` is accepted (result has a string `name`); 32 characters unpadded too. |
| setName too long | same | 33 characters → `invalid_argument`. |
| setName empty | same | `""` and `"   "` → `invalid_argument`. |
| setName duplicate ignoring case | "unique in the store ignoring case (`conflict` otherwise)" | Eve takes "Eve"; Dee asks for "eVE" and "ANN" (Ann's from setup) → `conflict`. |
| setName llm refused | "`llm` is refused (`invalid_argument`)" | "llm" → `invalid_argument`. |
| no direct page writes | "No direct writes: no page may write any of the app's documents directly" | A guest page's `db.write` to `<coll>/hev-forged` (set) and to an existing `<coll>/<id>` (set, update, delete) is refused; the forged doc does not exist and the existing one is unchanged. `<coll>` is `polls`, `cards`, `questions`. |
| no direct page writes by the store owner | same ("no page") | The same four writes from the owner's own page (signed in on the live host) are refused: catches rules such as `write: "admin"`. |

### Poll (poll.md)

| Subtest | Brief sentence it checks | What it does |
| --- | --- | --- |
| create | "`create` `{question, options}` → `{id}`"; "Polls are documents at `polls/<id>`" | Result has a string `id`; `polls/<id>` exists. |
| create question length | "question 1–200 characters" | "", 201 chars, missing → `invalid_argument`; 1 and 200 chars accepted. |
| create option count | "2–10 options" | `[]`, 1, 11, missing → `invalid_argument`; 2 and 10 accepted. |
| create option length | "each 1–100 characters" | an empty option, a 101-char option → `invalid_argument`; 1 and 100 chars accepted. |
| create options distinct | "distinct" | `["Yes","No","Yes"]` → `invalid_argument`. |
| vote | "`vote` `{poll, option}` → `{option}`; option is a 0-based index"; "`counts[i]` is the number of votes for option `i`" | b votes 2 → `{option: 2}`; counts `[0,0,1]`, total 1. |
| vote option out of range | "option is a 0-based index" + "bad input fails with `invalid_argument`" | -1 and 3 (of 3 options) → `invalid_argument`; nothing counted. |
| vote option not an integer | same (strict reading) | 1.5 → `invalid_argument`; nothing counted. |
| second vote replaces | "one vote per person per poll, a second vote replaces the first" | c votes 0 then 2 → counts `[0,0,1]`, total 1; the same vote again changes nothing. |
| counts across people | "`counts[i]` is the number of votes…", `total` | three guests (pages) and the owner (CLI) vote 1,1,0,2 → counts `[1,2,1]`, total 4, read by a guest and by the owner. |
| vote on closed poll | "`conflict` on a closed poll" | after close, a new voter and a changing voter both get `conflict`; counts unchanged; `closed: true`. |
| close by creator | "`close` `{poll}` → `{closed: true}`" | `{closed: true}`; results `closed: true`. |
| close by another guest refused | "only the poll's creator or a store admin" | b → `permission_denied`; poll stays open (c can still vote). |
| close by store owner | same | the owner (CLI) closes a guest's poll. |
| close by store admin | same; "A store admin is a visitor whose level on the store is admin or owner" | the level-admin person (CLI) closes a guest's poll. |
| results | "`results` → `{question, options, counts, total, closed, summary}`" | question, options as given; counts `[0,0]`; total 0; closed false (read by another guest). |
| results summary null | "`summary` is `null` or `{text, by}`" | before any summary, `summary` is present and `null`. |
| saveSummary | "`saveSummary` `{poll, text}` → `{by}` … `by` is that person"; "`summary` … `{text, by}`, `by` the visitor id of the person who asked" | c (not the creator) saves → `{by: c's visitor id}`; results `summary` has that text and `by`. |

### Board (board.md)

| Subtest | Brief sentence it checks | What it does |
| --- | --- | --- |
| add | "`add` `{text, column}` → `{id}`"; "Cards are documents at `cards/<id>` with at least the fields `text`, `column` and `author` (the visitor id)" | the card doc has the text, the column and `author` = the caller's visitor id. |
| add columns | "column is `todo`, `doing` or `done`" | each of the three is accepted and stored; "backlog" → `invalid_argument`. |
| add text length | "text 1–500 characters" | "", 501 chars, missing → `invalid_argument`; 1 and 500 accepted and stored. |
| move by anyone | "`move` `{id, column}` → `{column}`; anyone in the room" | b, c, then the author move a's card; each answers `{column}` and the doc follows; author unchanged. |
| move to an unknown column | column rule applied to move (see Ambiguities) | "backlog" → `invalid_argument`; card unchanged. |
| edit by author | "`edit` `{id, text}` → `{text}`" | `{text}`; doc text changed; author unchanged. |
| edit by another guest refused | "only the card's author or a store admin" | b → `permission_denied`; card unchanged. |
| edit by store owner | same | owner (CLI) edits a guest's card; text changed; `author` still the guest. |
| edit by store admin | same | level-admin person (CLI), as above. |
| remove by author | "`remove` `{id}` → `{removed}` … `removed` is the id" | `{removed: id}`. |
| remove by another guest refused | "only the card's author or a store admin" | b → `permission_denied`; card unchanged. |
| remove by store owner | same | owner (CLI) → `{removed: id}`. |
| remove by store admin | same | level-admin person (CLI) → `{removed: id}`. |
| suggest by author | "`suggest` `{id, text}` → `{by}` … stores the model's suggested text"; "`suggestion: {text, by}` once one has been made"; "the author can accept it" | `{by: author's id}`; doc `suggestion` has the text and `by`; the card's `text` is unchanged. |
| suggest by another guest refused | "only the card's author" | b → `permission_denied`; card unchanged. |
| suggest by store owner refused | same (literal: no store-admin exception, unlike edit/remove) | owner (CLI) → `permission_denied`; card unchanged. |

### Q&A (qa.md)

| Subtest | Brief sentence it checks | What it does |
| --- | --- | --- |
| ask | "`ask` `{text}` → `{id}`"; "Questions are documents at `questions/<id>` with at least the fields `text`, `author` (the visitor id), `votes` and `state` (`open`…)" | doc text, `author` = caller, `state` "open", `votes` present with no votes (0, `[]` or `{}`). |
| ask text length | "text 1–1000 characters" | "", 1001, missing → `invalid_argument`; 1 and 1000 accepted. |
| upvote | "`upvote` `{id}` → `{votes}`" | b → `{votes: 1}`, c → `{votes: 2}`; queue shows 2. |
| upvote again no change | "one vote per person per question (again: no change)" | b upvotes twice; whatever the second call answers, the queue shows 1. |
| upvote again succeeds | same (our reading) | the second upvote succeeds with `{votes: 1}`. |
| upvote own question refused | "not on your own question (`invalid_argument`)" | the asker → `invalid_argument`; votes 0. |
| answer by store owner | "`answer` `{id, text}` → `{state: 'answered'}`; store admins only"; "`answer: {text, by}` once made" | owner (CLI) → `{state: "answered"}`; doc state answered, `answer` {text, by: owner}; not in the queue. |
| answer by store admin | same | level-admin person (CLI), as above. |
| answer by guests refused | "store admins only" | the asker and another guest → `permission_denied`; state open, no `answer`. |
| hide by asker | "`hide` `{id}` → `{state: 'hidden'}`; the asker or a store admin" | `{state: "hidden"}`; doc state hidden; not in the queue. |
| hide by store owner | same | owner (CLI) hides a guest's question. |
| hide by store admin | same | level-admin person (CLI). |
| hide by another guest refused | same | b → `permission_denied`; still open and in the queue. |
| draft by store owner | "`draft` `{id, text}` → `{by}` … store admins only"; "`draft: {text, by}` once made" | owner (CLI) → `{by: owner}`; doc `draft` {text, by}; state still open. |
| draft by store admin | same | level-admin person (CLI). |
| draft by guests refused | "store admins only" | the asker and another guest → `permission_denied`; no `draft`. |
| queue order | "open questions, most votes first, then oldest first" | Q1 (0 votes, oldest), Q2 (1), Q3 (2), Q4 (0, newest), asked 15 ms apart → order Q3, Q2, Q1, Q4 among the queue's entries (read by a guest and the owner). The test checks that this order differs from oldest-first, newest-first, votes-then-newest and fewest-first. |
| queue excludes hidden and answered | "open questions" | a hidden (2 votes) and an answered (2 votes) question are not in the queue, an open one is; every entry has state "open". |
| queue fields | "`queue` `{}` → `[{id, text, votes, author, name, state}]`" | the entry has the id, text, votes 1, `author` = asker's id, `name` = asker's display name, state "open". |

## Proving the suite

`./prove.sh` (about 3 minutes) makes a detached worktree of
`eval/slop3-032-base` under the session scratchpad, copies `ref/<app>` into
its `apps/<app>`, runs `run-hidden.sh`: every subtest must pass. Then for
each wrong variant (an exact text edit of a reference file) it resets the
app from `ref/`, applies the edit, runs that app's suite and checks that the
subtests the variant names fail. 60 variants: poll 27, board 14, qa 19 (see
`prove-output.md`, which also lists which variants each subtest caught).
Every app-specific subtest catches at least one variant. The shared
subtests are the same code in every app and are proven through the poll
variants. The worktree is removed at the end (`git worktree remove --force`).

## Ambiguities (left out, or only the unambiguous part tested)

1. **Unknown ids.** Voting on, closing, moving, editing, upvoting … a poll,
   card or question that does not exist: `invalid_argument` or `not_found`?
   The brief's error list has no `not_found`. Not tested.
2. **setName's result for a padded name.** Whether `{name}` echoes the
   trimmed name. Only acceptance of a padded 32-character name is tested;
   the exact result is checked for "Dee" (no padding).
3. **Re-setting one's own name** (same name, or another case of it): a
   `conflict` or not? Not tested.
4. **"llm" in another case or padded** ("LLM", " llm "). Only "llm" is
   tested.
5. **Is a name required before acting?** Not fixed. The suite sets a name for
   every caller before any other action, so both designs pass.
6. **Poll options "distinct"**: ignoring case or spacing? Only exact
   duplicates are tested. Likewise whether question and option lengths
   count after trimming, and whitespace-only questions or options: not
   tested.
7. **Poll: non-string arguments** (a number as a question, `"1"` as an
   option index). Not tested. A fractional index (1.5) is tested as
   `invalid_argument`, in its own subtest ("vote option not an integer"),
   as a strict reading of "a 0-based index".
8. **Poll: closing a closed poll** (idempotent or `conflict`), **saveSummary
   on a closed poll**, a **second saveSummary** (replace or refuse),
   saveSummary's text bounds. Not tested.
9. **Poll: `summary` key.** "`summary` is `null` or `{text, by}`" is read as:
   the key is present and `null` before any summary. In its own subtest
   ("results summary null").
10. **Board: text bounds on `edit` and `suggest`.** "text 1–500 characters"
    is stated for `add` only. Not tested.
11. **Board: what `remove` leaves.** Whether `cards/<id>` is deleted or
    marked removed is layout. Only the result `{removed: id}` is tested.
12. **Board: `add` without a column** (default `todo`?). Not tested; only an
    unknown value ("backlog") is.
13. **Board: `move` to an unknown column.** The brief states the three
    columns on `add` and in the task ("three columns (todo, doing, done)");
    the suite applies it to `move` ("move to an unknown column"). If the
    coordinator disagrees, drop that subtest.
14. **Board: `suggest` by a store admin.** The table says "only the card's
    author", with no store-admin exception (unlike edit and remove); the
    suite tests the literal reading in its own subtest ("suggest by store
    owner refused").
15. **Board: accepting a suggestion** has no fixed action; whether an edit
    clears the suggestion. Not tested.
16. **Board: `author` after an admin's edit.** The suite expects the author
    to stay the guest (inside "edit by store owner/admin"): "author (the
    visitor id)" is the card's author, and "each person may edit or remove
    only their own cards" would otherwise take the card from its author.
17. **Q&A: a repeated upvote.** "(again: no change)" is read as a call that
    succeeds with the unchanged count. Split in two: "upvote again no
    change" checks only the count (unambiguous); "upvote again succeeds"
    checks the reading.
18. **Q&A: the document's `votes`** may be a count or a collection of voters;
    the suite accepts 0, `[]` or `{}` for a new question and checks counts
    through `upvote` and `queue`.
19. **Q&A: who may read a draft.** "the draft is shown to the moderators",
    but the brief puts `draft` on the question document. Whether guests
    must be unable to read it is not tested.
20. **Q&A: other state changes** (upvoting, hiding or answering a hidden or
    answered question), answer/draft text bounds, whether answering keeps
    the draft, `name` after the asker renames. Not tested.
21. **Q&A: queue ties within one millisecond.** "oldest first" needs distinct
    times; the suite asks 15 ms apart.
22. **Actions called through the CLI.** The brief says every action is
    callable from the CLI; the suite calls `answer`, `hide`, `draft`, `close`,
    `edit`, `remove` (and one `vote`) as the owner and the store admin
    through `actor.call`. An app that accepts `draft` only from a page
    ("written by a moderator's page") fails those subtests; the brief's
    "callable … from the CLI" says it should not. `saveSummary` and
    `suggest` are only called from guests' pages.
23. **Store admin through a page.** Not tested (both admins use the CLI).
24. **Rate limits.** See "A `resource_exhausted` failure" above.
