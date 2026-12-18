---
Title: 'Diary: storage reviewer'
Ticket: SLOP3-040
Status: active
Topics:
    - slop
    - review
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:40:18.005640534-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: storage reviewer

The storage reviewer's own record of the SLOP3-040 review of `pkg/store`,
`pkg/kernel`, `pkg/sysdb`, `pkg/registry`, `pkg/blobs`, `pkg/ids`, `pkg/apps`
and `pkg/apptypes`, at revision `d16fc496` (main after PR #65). The review
itself is `02-review-stores-the-kernel-the-registry-and-system-databases.md`
in this directory. Nothing in the repository was changed except these two
files; scratch programs lived in `/tmp/claude-1000/storage-review-apYS/`.

## Step 1: Reading the storage packages end to end

I read the shared brief, loaded the diary skill, and then read every non-test
file of the eight packages (5,591 lines; `pkg/store` 2,460, `pkg/registry`
1,941, `pkg/kernel` 801, `pkg/sysdb` 444 plus 20 migrations, `pkg/blobs` 295,
`pkg/apps` 161, `pkg/ids` 63, `pkg/apptypes` 20), plus the callers needed to
understand them: `files.push` and friends in `pkg/commands/files.go`, the
log verbs in `pkg/commands/stores.go`, export/import in
`pkg/commands/data.go`, the actor manager's hooks into the kernel
(`pkg/actor/manager.go`), and the page door's mount resolution
(`pkg/doors/pages/site.go`). The outcome was a map of where every store
table and every `system.db` table is read and written, and a list of
suspected bugs to verify in step 2.

### Prompt Context
**User prompt (verbatim):** "You are the **storage reviewer** for ticket SLOP3-040 in /home/manuel/code/wesen/slop-computer. First read the shared brief in full: `ttmp/2026/12/05/SLOP3-040--a-fresh-reviewer-s-pass-over-slop-computer-and-the-developer-guide-a-newcomer-needs/sources/reviewer-brief.md`. It defines what to produce, the format, the diary requirement and the rules (most importantly: change nothing in the repository except your two files). Your area: `pkg/store`, `pkg/kernel`, `pkg/sysdb`, `pkg/registry`, `pkg/blobs`, `pkg/ids`, `pkg/apps`, `pkg/apptypes` (about 6,200 lines of non-test Go). Read the tests where they explain behavior. Questions to keep in mind (not a checklist; follow the evidence): [layout of a store's tables and which are unused; the several system databases and the kernel/registry split; snapshots, refs, drafts and `slop push` traced to activation; performance shapes such as `Store.Log` calling `changesOf` per commit; legacy names, migrations and shims]. Your files (they exist, with frontmatter; keep it): Review: `$T/reference/02-review-stores-the-kernel-the-registry-and-system-databases.md` Diary: `$T/reference/10-diary-storage-reviewer.md` ... Reply when done in at most 15 lines, as the brief says." (The bracketed part condenses the bullet list of questions in the prompt; the rest is quoted.)
**Assistant interpretation:** Produce Part A (how storage works), Part B (findings with category, severity, effort, evidence, suggestion) and Part C (what a newcomer needs) for the storage packages, keep this diary, change nothing else.
**Inferred user intent:** Feed an intern-facing design document and a developer guide with an independent, evidence-backed reading of the storage layer, including what to delete.

### What I did
- Read `reviewer-brief.md`, `sources/revision.txt` (`d16fc496`), and filtered `sources/deadcode.txt`, `deadcode-with-tests.txt`, `golangci-lint.txt`, `staticcheck.txt` to my packages: none of them names a file in my area (staticcheck did not run: built with go1.25 for a go1.26 module).
- Read all of `pkg/store` (store.go, turn.go, docs.go, files.go, export.go, sqlpolicy.go), `pkg/kernel` (kernel.go, open.go, apps.go, guests.go, visible.go, billing.go), `pkg/sysdb` (sysdb.go, records.go, the 20 migrations), `pkg/registry` (all files; api.go skimmed), `pkg/blobs`, `pkg/ids`, `pkg/apps`, `pkg/apptypes`.
- Mapped table use with greps such as `grep -rn --include='*.go' -P "(FROM|INTO|UPDATE|JOIN|TABLE)\s+$t\b" pkg cmd` for every `system.db` table, and the same for `_meta` keys (`Meta("…")`, `SetMeta("…")`).
- Wrote my own unused-symbol check because `deadcode` reports nothing here: for each exported func in the eight packages, count references outside its file in non-test code.
- Traced `slop push`: `pkg/client/folder.go` (`ReadDir`, no `type` sent) → verb `files.push` (`pkg/commands/files.go:161`, `push` at :416) → `readManifest` → `Store.Do` → `Turn.PutBlob`/`RemoveFile`/`Snapshot`/`MoveRef` → commit → `Kernel.publish` → actor manager `onCommit`; activation later through `Kernel.Running` (`pkg/kernel/apps.go:58`).

### Why
- The brief asks for a review that explains the mechanism; that needs the whole storage layer read, not sampled.
- `deadcode` uses RTA and treats exported methods of types that reach reflection (goja) as live, so its silence about my packages proves nothing; a direct reference count is more honest.

### What worked
- The reference count found the unused exported code: `Registry.SetStoreApp` (`pkg/registry/stores.go:248`), `Blobs.Collect`, `Blobs.Derived`, `Blobs.PutDerived`, `Blobs.CollectDerived` (used only in `pkg/blobs/blobs_test.go`).
- The table map showed one `system.db` shared by five domain types that each embed `*sysdb.DB` (`registry.Registry`, `identity.Accounts`, `llm.Ledger`, `policy.Governance`, `billing.Book`); `grants` is written by both `registry` and `identity` (`MoveGrants`); `blob_refs` is created by `001_init.sql` and never touched.

### What didn't work
- `grep -rn ... --include=*.go` failed under zsh with `(eval):1: no matches found: --include=*.go`; quoting the glob (`--include='*.go'`) fixed it.
- `head -c 3000 pkg/sysdb/migrations/0001_system.sql` failed (`No such file or directory`): the files are `001_init.sql` … `020_login.sql`.

### What I learned
- `Store.Log` really is N+1 (`pkg/store/files.go:482-489`), and `Store.RecentLog` assumes a limit `Log` accepts.
- `_meta` keys: `id`, `epoch`, `schema_version`, `app_ref` (written at open), `type`, `owner`, `app` (written by `CreateStore`), `app_version` (activation), `claims`, `claim:<guest>`. `schema_version` and `owner` are never read; `epoch` is always `1`.
- Kernel-table writes (`_alarms`, `_cursors`, `_migrations`, `_alarm_runs`) never call `Turn.record`, so they never make a commit on their own; the store log is a log of app-visible changes, not of every write.

### What was tricky to build
- Telling the two "registries" apart: `registry.Registry` (system.db queries) and `registry.Docs`/`registry.Live` (the registry as `_stores`/`_people` documents for pages) share a package whose doc comment describes only the second.
- Following `app`, `type` and `owner`: each lives in both the registry row (`stores`) and the store's `_meta`; the kernel reads `_meta.app`, while `following` (`pkg/commands/files.go:767`) reads `stores.app`.

### What warrants a second pair of eyes
- Whether anything outside my packages relies on `_meta.owner` or `schema_version` through `store.meta`'s `AllMeta()` output (CLI scripts, apps). I found no Go reader.

### What should be done in the future
- Verify the suspected bugs by running code (step 2).

### Code review instructions
- Start at `pkg/store/store.go:20` (schema), `pkg/store/turn.go:73` (`Do`), `pkg/kernel/apps.go:70` (`running`), `pkg/sysdb/sysdb.go:76` (`migrate`).

### Technical details
- Data directory as the code builds it: `system.db`; `stores/<id>/store.db`; `blobs/blobs/<ab>/<sha256>` and `blobs/derived/<ab>/<name>` (the blob root is `<data>/blobs`, and `Blobs.path` adds another `blobs/`); `agent/` (opened by the agent library, not by these packages); `secret.key`.

## Step 2: Verifying the suspected bugs with a scratch program

I wrote a small Go program outside the repository that imports
`pkg/store` and `pkg/access/accesstest` (a non-test helper package that
mints permits) through a `replace` directive, and ran it against fresh
store files. It confirmed four behaviors I had only read so far: the log's
"newest N" window is wrong above 1,000, export fails on a table over 10,000
rows, a content-type-only change never reaches a snapshot, and a push to a
non-`main` ref leaves the shared working tree holding that ref's files, so
the next plain snapshot publishes them to `main`. It also measured the
`Store.Log` N+1.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** For `wrong` findings, verify by running something where possible.
**Inferred user intent:** Findings the owner can act on without re-deriving them.

### What I did
- `mktemp -d /tmp/claude-1000/storage-review-XXXX` → `/tmp/claude-1000/storage-review-apYS`; in `probe/`: a `go.mod` with `replace github.com/go-go-golems/slop-computer => /home/manuel/code/wesen/slop-computer`, the repo's `go.sum`, and `main.go`.
- Ran `GOWORK=off GOFLAGS=-mod=mod go run -tags sqlite_fts5 . $D` twice (two versions of `main.go`).
- Ran `EXPLAIN QUERY PLAN` with the `sqlite3` CLI (3.45.1) on a copy of the relevant DDL for the hot queries (`qp.db` in the scratch directory).

### Why
- The store package is usable without a server: `store.Open` plus `accesstest.Permit` is all a turn needs, so a probe is cheaper and more precise than the `pkg/host` harness (which would also mean writing a `_test.go` in the repository, which the rules forbid).

### What worked
Output of the first run (2,500 one-document commits, then the checks):
```
RecentLog(2000): head=2500 got 100 commits, first rev 600, last rev 501
RecentLog(50): got 50 commits, first rev 2500, last rev 2451
Log(0,1000) x10 (it caps 1000? limit<=1000 ok): 55.245719ms per call
Export with 10001 rows: err=more than 10000 rows
Ref("999") = 999, err=<nil>
SnapshotFiles(999) = 0 files, err=<nil>
meta: map[app_ref:main epoch:1 id:st schema_version:1]
```
Output of the second run:
```
A. snapshot n1=1 n2=1; commit changes=[{file tree:kit/plex.woff2 put 0 [] []}]; served (snapshot) type="application/octet-stream"; working tree type="font/woff2"
B. main -> 4; main's index.html is the draft's: true
C. Log(0,1000): 32.299526ms per call (1001 queries); one ranged join: 3.206017ms
```
Query plans (sqlite3 CLI):
```
-- CommittedBy:  SCAN _log
-- DocsSince:    SCAN _docs / USE TEMP B-TREE FOR ORDER BY
-- Query (coll): SEARCH _docs USING INDEX _docs_coll (coll=?)
-- storeVersion: SEARCH _changes USING INDEX sqlite_autoindex__changes_1 (rev<?)
```

### What didn't work
- No failures in the probe runs themselves.

### What I learned
- `RecentLog(limit)` computes the window as `head-limit` but `Log` silently replaces any limit over 1,000 with 100, so it returns the oldest 100 commits of the window, reversed (revs 600..501 for head 2,500).
- `scanRows` errors at 10,000 rows instead of streaming, and `Export` uses it for every app table.
- `Snapshot` hashes `path\tsha256` only; `PutBlob` treats a type change as a change. The commit says "put file", the snapshot number does not move, and pages keep serving the snapshot's old type.
- `Ref("999")` returns 999 for a snapshot that does not exist; `files ls --at 999` therefore lists nothing instead of answering not_found.

### What was tricky to build
- Permits: `Store.Do` refuses the zero permit, and real permits come only from `access.Checker.Decide`. `accesstest.Permit(store, who, level, code)` builds a checker over a fake directory, which is exactly what the store's own tests use (`pkg/store/store_test.go:34`).

### What warrants a second pair of eyes
- Scenario B is shown at the store level (`Turn.Snapshot("", "")` after a draft push). Its realistic trigger is an actor calling `files.snapshot()` (`pkg/actor/modules.go:561-571`) in a store whose tree was pushed to a non-main ref; I did not drive that through a running actor.

### What should be done in the future
- N/A for this step; the findings go into the review.

### Code review instructions
- Rerun: `cd /tmp/claude-1000/storage-review-apYS/probe && GOWORK=off GOFLAGS=-mod=mod go run -tags sqlite_fts5 . /tmp/claude-1000/storage-review-apYS` (the directory may be cleaned; the program is quoted in spirit above: open a store, `accesstest.Permit("st","usr_me",rt.LevelOwner,true)`, turns via `s.Do`).

### Technical details
- `pkg/store/files.go:459-461` (`Log` limit clamp), `:524-535` (`RecentLog`), `pkg/store/export.go:250-258` (`tableRows` with `scanRows(rows, 10000, …)`), `pkg/store/files.go:208-216` (tree hash and dedup), `pkg/store/files.go:398-411` (`Ref`).

## Step 3: The kernel, the working tree and the cost of reads

With the store-level bugs confirmed, I moved up a layer. I built a kernel
in a second scratch program (`sysdb.Open`, `accesstest.Minters`,
`kernel.New`) to see what activation does with a ref that names no
snapshot, measured file descriptors per open store and the cost of a
collection query and a view catch-up, and followed the "working tree"
through every verb that writes it. The working tree turned out to be the
most confusing part of the storage model: one mutable tree shared by every
ref, which `files.push` replaces, `files.commit` and the page publish reset,
and only the actor's `files.snapshot()` and `import.folder` snapshot as it
is.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Trace snapshots, refs, drafts and activation; find performance shapes that will bite.
**Inferred user intent:** Know where the storage model leaks before writing the intern guide.

### What I did
- `kprobe/main.go`: two registry rows (`journal`, `mine` with app `journal`), one snapshot of `journal` holding `app.json`, then `Kernel.Running("mine")`; then `SetMeta("app_ref","999")` (what `app.follow mine 999` does once `as.Ref(ctx,"999")` succeeds, `pkg/commands/actors.go:196-202`) and `Running` again.
- `fdprobe/main.go`: open 50 stores with `store.Open`, one write and a few reads each, count `/proc/self/fd`.
- `qprobe/main.go`: 20,000 documents of about 2 KB in one collection; time `Store.Query` with `where n == 7 limit 1`; time `DocsSince(head-1)` after a one-document commit.
- `tprobe/main.go`: `files.put`-style `PutFile("tree","readme.txt")`, then the exact steps of `files.commit` (`RefAt`, `ResetTree(at)`, `PutFile`, `Snapshot`).
- Read `pkg/doors/pages/site.go:39-64` (`resolve`), `pkg/kernel/kernel.go:227-245` (`DeleteStore`), `pkg/registry/mounts.go` (no foreign key from `mounts.store`), `pkg/client/dev.go:172` (`slop dev` pushes to `draft`), `pkg/doc/topics/04-store-data.md:205-206,455`.

### Why
- Activation is where a store's state and its app's code meet; a wrong `app_version` silently skips migrations.
- The kernel caches every store it opens; the cost of that is file descriptors, which only a measurement makes concrete.

### What worked
```
before: n=1 active=true manifest=true
after following 999: n=999 active=true usable=true manifest=false broken="" app_version=999
50 open stores (one write, a few reads each): 250 file descriptors, 5.0 per store
20,000 docs of ~2 KB; where n == 7 limit 1: 1 result(s) in 964.976061ms (err <nil>)
DocsSince(head-1) (what a view's catch-up reads after one commit): 35.213224ms per call
after files.put readme.txt then files.commit: main=2 holds [index.html]; working tree [index.html]
```
(The first `qprobe` run, before I added the one-document commit, measured `DocsSince(head-1)` at 133 ms because the last commit had written 1,000 documents; the 35 ms figure isolates the scan.)

### What didn't work
- First `qprobe` measurement of `DocsSince` was confounded (it decoded the 1,000 documents of the last commit); fixed by adding a one-document commit before timing.

### What I learned
- A numeric `app_ref` that names no snapshot activates as plain content (`Usable()` true, no manifest, no error).
- `files.put` on the tree is discarded by the next `files.commit` and replaced by the next `files.push`; the help page's remedy for "a files put does not show on the page" (`slop push`, or `files commit`) therefore loses the put.
- A deleted store's mounts stay (no foreign key, no cleanup), and `resolve` looks the store up by id per request, so a store later made with the same id is what the mount serves.

### What was tricky to build
- `kernel.New` needs the credentials and kernel minters; `accesstest.Minters()` returns a fresh set, and the kernel's own system principal then gets permits through `Access.Decide` with the registry rows I added directly via `Registry.AddStore`.

### What warrants a second pair of eyes
- The mount/id-reuse scenario is by reading only; a `pkg/host` harness test would settle it (create `blog`, mount it, delete it, recreate `blog` as another member, GET the mount).

### What should be done in the future
- Write the review (step 4).

### Code review instructions
- `pkg/kernel/apps.go:70-130`, `pkg/store/files.go:398-411`, `pkg/commands/files.go:416-462` and `:574-650`, `pkg/kernel/kernel.go:107-134`.

### Technical details
- Query plans from step 2: `DocsSince` is `SCAN _docs` plus a temp B-tree for `ORDER BY rev`; `CommittedBy` is `SCAN _log`.

## Step 4: Writing the review and checking its citations

I wrote the review in the brief's format: Part A explains the storage layer
from the code (data directory, store tables and `_meta` keys, the turn
contract and the authorizer, two traced flows with a sequence diagram,
`system.db` and its five domain wrappers, kernel versus registry), Part B
has 20 findings (7 `wrong`, 4 performance under `refactor`, 2 `remove`, 1
`legacy`, 3 `refactor`, 2 `confusing`, 1 `docs`), Part C lists what a
newcomer needs, and the open questions name what I could not settle. I
then re-checked the cited line numbers that I had computed from combined
listings and fixed three.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Deliver the review file and a reply of at most 15 lines.
**Inferred user intent:** A review the ticket owner can merge into the intern design document without re-verifying.

### What I did
- Replaced the body of `02-review-stores-the-kernel-the-registry-and-system-databases.md`, keeping its frontmatter.
- Ran `GOWORK=off go test -tags sqlite_fts5 ./pkg/store/ ./pkg/registry/ ./pkg/blobs/ ./pkg/sysdb/ ./pkg/apps/ ./pkg/kernel/ ./pkg/ids/`: all `ok` (kernel and ids `[no test files]`).
- Re-grepped citations: `more than %d rows` is at `pkg/store/turn.go:329`; `ReadDir`'s append at `pkg/client/folder.go:53` (I had written 55); the help page section is "Moving stores between servers" (I had invented the name "Move a store"); `apps.Modules` is not a duplicate of a list in the actor catalog but of the names the catalog registers at runtime (`Manager.Register`, `pkg/actor/catalog.go:181`). Fixed all three in the review with a small Python replace.
- Confirmed `store.new` lets any member choose the id (`pkg/commands/stores.go`, member check then `CreateStore(… ID: in.ID …)`), which W5 relies on.

### Why
- Several line numbers came from `cat -n` over two concatenated files, where offsets are easy to get wrong.

### What worked
- Every `wrong` finding except W5 and W7 is backed by a probe run; W5 and W7 say "by reading".

### What didn't work
- My first draft cited `pkg/client/folder.go:55` and a help section "Move a store" that does not exist; caught by grep before handing back.

### What I learned
- The storage code is small and mostly careful (turns, the authorizer, `ifAt`/`base` preconditions, `missing_blobs`); the problems are at the seams: a working tree nobody owns, ids reused across deletions, duplicated facts in two databases, and read paths that scale with store size.

### What was tricky to build
- Choosing categories for performance findings: the brief has no `performance` category, so I filed them as `refactor (performance)`.

### What warrants a second pair of eyes
- W4's suggestion (drop the tree zone) is a design change; the owner should confirm no intended workflow depends on the working tree.
- L1's squash plan assumes every deployed `system.db` has applied all 20 migrations before the squash lands.

### What should be done in the future
- A `pkg/host` harness test for W5 (mount survives deletion and serves a re-created id).
- Unit tests for `pkg/kernel` (activation, failure cache, `forgetStore`) and for the registry's `system.db` queries, which today are covered only end to end.

### Code review instructions
- Read the findings table in the review first; each finding cites `path:line` and, for verified ones, the probe output.

### Technical details
- Scratch programs: `/tmp/claude-1000/storage-review-apYS/{probe,kprobe,fdprobe,qprobe,tprobe}/main.go`, each a module with `replace github.com/go-go-golems/slop-computer => /home/manuel/code/wesen/slop-computer`, run with `GOWORK=off GOFLAGS=-mod=mod go run -tags sqlite_fts5 . /tmp/claude-1000/storage-review-apYS`.
