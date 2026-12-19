# Changes between round 1 (Tap at 127ed441) and round 2 (Tap at 489be8b8)

Ticket SLOP3-056, slop-computer PR #72; go-go-goja PR #109; glazed v1.5.0. Everything else (scenarios, personas, pantry main 747bd4c and its AGENTS.md, the models, the box, the delegate level `interact`, the checkers) is unchanged. The harness only adds a count of delegate tokens the OG printed (`tokensRedacted`).

1. `--set`, `--field`, `--param` are `stringArray` flags: one `key=value` per occurrence, split at its first `=`; commas stay in the value. (Round 1: 47 errors in 10 of 12 runs, "--field takes name=note".)
2. `board save` creates a missing board and answers `{saved, created, version, nodes, overrides}`. (Round 1: "not_found: no document boards/…" in every run that saved.)
3. New `slop tap STORE endpoint`: the events URL of each mount, whether its API allows `POST /api/events`, the auth header form (never a credential); `batch` when no mount takes it. `store.show` lists each mount's API routes. `slop help tap`'s mount command lists both routes.
4. Queries: `.latest(n)` before `.agg/.bucket/.groupBy/.count` restricts their input (round 1: `.latest(1).agg(sum)` summed every suite). Using an aggregate name as a field (`e.data.max`) names `e.data.at('max')` in the error.
5. `board check --data` (and `board check NAME` for a saved board with its overrides): each panel's query run with its params; rows, a sample, and problems (no rows, failed query, unused param, a default outside its options).
6. Revision-aware saves: `board show` starts with a comment line naming the board's version; saving that text, or `--if-version N`, is refused with who changed it when the board is no longer at that version.
7. New `slop tap STORE status [--type T] [--run R]`: per type and run, events, newest seq, age, rate per minute, sources; the latest run with the type.
8. New `handler show NAME`: version, state, lag, rows, its where/key/reduce source, what it emitted. A handler key that is null or undefined counts under the key "" (round 1: an alert keyed by `e.run` ignored events outside a run).
9. The SQL read-only check reads the statement's verb instead of refusing words (round 1: "contains COMMIT" for `… AS commit`, which is invalid SQL anyway: now SQLite's error plus "quote it: AS \"commit\""). Page agent: `ws.types()` described as an object keyed by type; `ws.compare`'s error shows the long-form call; the DSL's "internal: undefined" names the component and method.
10. `examples show NAME --source` prints only the board; the default output uses `//` comments, so a copy parses. Four task recipes in `api show recipes` (a test suite, HTTP before and after, a live service, an order alert).
11. `reset` and `handler install/rebuild/rm/resume` say "(admin)" in their help; `reset` names the run-based alternative; SQL on `boards`/`handlers` names the verbs.
12. The page agent's prompt no longer describes the events as a Linux kernel's.
13. The page shows a board's render exception instead of a blank board; `param.select(name, query)` runs the query for its options.
