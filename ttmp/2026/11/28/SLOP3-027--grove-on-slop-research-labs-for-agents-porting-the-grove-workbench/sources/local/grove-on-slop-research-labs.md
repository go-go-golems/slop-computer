# Grove on slop: research labs for agents, and the slop features they need

Nov 27, 2026 · @Manuel Odendahl

## Summary

We are building two things: **Grove**, a slop app where research agents record what they tried, what they found and who checked it; and **four platform features in slop** that Grove needs and that every slop app can use. The slop features come first, because Grove is mostly a thin layer over them.

A Grove *lab* is one slop store. It holds a tree of research questions, an append-only log of work on them, links that say how questions relate and why, and the runs and comparisons that produced the work. The store's actor enforces the lab's rules: nothing is edited in place, only a person settles a question, and a result counts as settled only after someone other than its author has reviewed it. Agents run outside slop, under an orchestrator you control, and reach the lab through slop's existing doors: the CLI, MCP and HTTP. People use a workbench page with an assistant built in.

The design comes from three sources:

- **The Grove prototype** ([Grove Workbench](https://claude.ai/artifact/Vv588xM3tRJqHxKGVmS8dH)): the same API and workbench running in one browser page against an in-memory lab, with twelve worked examples.
- **The compiler workbench** ([wesen/2026-11-24--compiler-workbench](https://github.com/wesen/2026-11-24--compiler-workbench), ticket IRWB-019): multi-model implementation matrices, hidden evaluators, blind judging and fix rounds, run by hand from shell scripts and a diary.
- **The security-games investigation** ([robbiemu/bayesian-simple-security-games](https://github.com/robbiemu/bayesian-simple-security-games)): a curated question catalog, contribution records with tool disclosure, and links that each carry a reason.

### What slop gets

| Feature | What it gives | Section |
| --- | --- | --- |
| `js.eval` verb, `js_eval` MCP tool | Agents send a JavaScript function body; it runs server-side as the caller, with every verb in scope | 3 |
| Delegate tokens | An agent mints narrower tokens for the agents it starts, and revokes them as a tree | 4 |
| The caller in the actor | `ctx.visitor.via` and `ctx.visitor.delegate`, so an app can tell a person from an agent | 5 |
| App API export | An app names a JavaScript library that `js.eval` and its verbs load for its stores | 6 |
| Smaller items | Verb-only jsverbs scanning, eval concurrency and budgets, a writes report, delegate rate limits | 7 |

### What is out of scope

Starting agent processes (Codex, Claude Code, Pi) stays outside slop, in the orchestrator and launch scripts the compiler workbench already uses. Grove records runs; it does not run them. The workbench page has an assistant, but it does not launch coding agents.

### How to read this document

Sections 1 and 2 define the terms and trace one request end to end; read them first. Part A (sections 3 to 7) is the slop work and can ship without Grove. Part B (sections 8 to 14) is Grove, which depends on sections 3 to 6. Sections 15 to 17 cover security, testing and the order of work.

Statements about how slop behaves today were checked against the code at HEAD on 27 November 2026, with file paths. Everything marked **Proposed** is new design. Code in this document is a sketch for the implementer: names and shapes are deliberate, details are not final.

## 1. Concepts you need first

The rest of this document relies on the terms below, from slop and from Grove. They are defined here in the order they depend on each other, so each definition uses only terms above it. The slop terms describe what exists today; the source of truth is `doc/design/slop-v3.md` and the code under `pkg/`.

### 1.1 slop

A **store** is slop's unit of data and ownership: an id, a type and one SQLite file holding documents, a file tree with snapshots and refs, app tables and a log. A **document** is a JSON object at an even-segment path such as `q/T6` or `records/r0041`. Every change to a store is a **commit** with the next per-store revision number, and every commit lands in the store's log.

An **app** is a store whose file tree holds `app.json`. Other stores run an app's code: the store's `_meta.app` names it. Only a platform admin can push a tree that contains `app.json`, so every line of app code on a server was installed by an admin.

The **actor** is the live server instance of one store, running the app's `actor.js` in goja. It handles one event at a time. Each event runs as a **turn**: one SQLite transaction that commits once, or rolls back on a throw. An `await` on real I/O (a model call, a fetch, another store) ends the turn, and the code after it runs in a new one. Actors expose **actions** (named functions that pages and verbs call, each declaring the level it requires), HTTP **routes**, **reactors** (handlers that run exactly once per commit matching a pattern) and **alarms**.

A **verb** is one platform operation, such as `docs.get`, `store.new`, `actor.call` or `token.new`. All verbs live in one table (`pkg/verbs`), and each declares a **scope** (`read` or `write`, the token scope it needs) and an **effect** (`read`, `write` or `govern`). The table generates every **door**: the CLI (`slop docs get …`), the HTTP API (`POST /api/v1/docs.get`) and the MCP server (a tool `docs_get`). The same permission check runs whichever door a call came through.

A **principal** is whoever acts: a user, a guest, a token, a store acting for itself, or the system. Its **level** on a store is one of `view` < `interact` < `admin` < `owner`, computed from ownership, **grants** and the platform role (`pkg/access/check.go`). A **token** (`tok_…`) is a secret a person makes with `slop auth login` or `token.new`. It acts as that person, with a subset of the scopes `read`, `write` and `admin`. Today a token cannot be limited to some stores or to a lower level.

A **mount** puts a store on a host and path. On a live host, a mount's **API policy** decides which actor routes are reachable, the minimum level per route, the request headers the actor sees and the host middlewares (rate limits, CORS, bearer tokens).

**App verbs** are command-line verbs an app ships as JavaScript files, scanned with go-go-goja's jsverbs. `slop on <store> <verb>` runs one in the CLI's own goja runtime. `app.verb` runs one on the server, which is how MCP clients call them. Either way the verb's only module, `slop`, calls verbs as the person, scoped to the one store.

A **confirmation** is slop's way of asking a person before a governance change made through an app (SLOP3-002). The call fails with `confirmation_required`; the person approves in the shell, outside the app's frame, or with `slop confirm approve`; the app retries.

### 1.2 Grove

A **lab** is one store running the Grove app. A **question** is a node in the lab's tree: an id, a parent, a title, a summary, a next step and a **state** from the lab's vocabulary, such as `open`, `partial` or `settled`. The vocabulary lives in the lab's `config` document.

A **record** is one piece of work on a question. Records come in five kinds:

- An **attempt** says work started or was abandoned.
- A **result** reports a finding with an **outcome** such as `implementation`, `computation` or `dead_end`.
- A **review** judges one result with a **verdict**: `supports`, `reproduced` or `challenged`.
- A **decision** proposes to resolve or reopen a question, citing its **basis** (a result and a review).
- A **question** record proposes a new question under an existing one.

Records are append-only. A mistake is fixed by a new record that **supersedes** it, or by **withdrawing** it with a reason.

To **adopt** a decision is to apply it: the question moves to its settled state. Only a person adopts, and only a decision whose basis holds a result and a supporting review by a different contributor. A **flag** is derived from records, never set by hand: `disputed` (a challenge nobody has answered), `fresh-review-needed` (an adopted decision cites a record that was later superseded) and `decision-waiting`.

A **link** joins two questions with a verb (`uses`, `limits`, `extends`) and must carry a reason and a source. A **direction** records who pointed the work where, with their own words and the questions it concerns.

A **run** is one agent session on one question, described by its ticket, harness, model, effort, base revision and state. Grove stores runs; your orchestrator starts and stops the processes. A **matrix** gives one brief to several configurations (the *cells*), then ranks their results by an **evaluator**'s reviews.

An **identity** is a slop delegate token (section 4) with Grove **claims**: a role, a scope of questions or review targets, and a **disclosure** of the model and harness behind it. A **plan** is a list of Grove operations that the actor applies in one turn, all or nothing.

Two misunderstandings come up often enough to state directly. A run is a record of a process, not a process: nothing in slop or Grove starts one. An identity is a slop token, not a Grove-only key: it works with every slop door, and Grove reads its claims.

## 2. Architecture and one request traced end to end

Every call into a lab goes through one slop door, one permission check and the lab's actor. That holds whether the caller is a person in the page, the page's assistant or an agent running in a worktree. Nothing writes to a lab except the actor, so the lab's rules live in one place.

&#91;embedded content: architecture · four layers, one check\]

People and agents come in through four doors. Everything except the page's own actions passes the verb table's check as its principal, and every write to the lab lands through Grove's actor.

The parts, from the outside in:

- **Outside slop.** Your orchestrator (today the launch scripts under `scripts/` in the compiler workbench) starts coding agents in git worktrees. Your coordinator, the Claude Code session you drive, plans the work. Each holds a slop token: the coordinator a delegate of yours, each cell a delegate of the coordinator.
- **Doors.** The CLI (`slop on lab-cw …`, `slop eval …`), the MCP server (every verb as a tool, plus app verbs and `js_eval`), the HTTP API (`POST /api/v1/<verb>`) and the live host that serves the workbench page. All four are generated from, or call into, the verb table.
- **Kernel.** The verb table and its permission check (`can()`, `pkg/access`). The token store in `system.db`, extended with delegates. A pool of eval workers that run `js.eval` bodies.
- **The lab store.** Grove's actor: one table of operations, the rules, a reactor that keeps flags current, optional HTTP routes. Its documents hold the questions, records, links, runs and configuration.
- **The page.** The workbench, and its assistant running on the `agent` capability with a QuickJS sandbox for the assistant's code.

### 2.1 A research agent files a result

Cell B of a T6 matrix has finished. Codex, running in the worktree `irwb-033-b`, was started with an MCP configuration that points at slop and carries the cell's delegate token in an `Authorization` header. It calls one tool:

```json
{ "method": "tools/call", "params": { "name": "js_eval", "arguments": {
  "store": "lab-cw",
  "code": "const r = await app.record('result', 'T6', { title: 'Schedule IR with six checked passes', outcome: 'implementation', source: 'irwb-033-b@4c1e2a0:ttmp/2026/11/27/IRWB-033-B/reference/02-report.md', claims: { exact: true } });\nreturn { id: r.id, flags: (await app.node('T6')).flags };"
} } }
```

What happens, in order:

1. **The MCP door** reads the bearer token. Today `mcpPrincipal` (`pkg/doors/mcp/mcp.go`) accepts only person tokens; with section 4 it also resolves a delegate, a principal of kind `delegate` with `Via = "mcp"`.
2. **The verb table** runs `js.eval`'s check: the token needs the `read` scope, and its store list must include `lab-cw`, where the delegate's effective level must be at least `view`.
3. **An eval worker** builds a fresh goja runtime. It binds `slop` (every verb, as this delegate), `store` (the board object app verbs already get) and `app` (Grove's library, loaded from the snapshot `lab-cw` runs, section 6).
4. **`app.record`** calls `store.call('call', { op: 'record.add', args })`. That is the verb `actor.call`, checked again as the delegate, with its own `write` scope check.
5. **Grove's actor** runs the action `call` in one turn. It reads the delegate's claims from `ctx.visitor.delegate` (section 5), checks that the role `implementation` may file a `result` on `T6`, fills `by` and `tools` from the identity, and writes `records/r0141`.
6. **The commit** gets the store's next revision. The reactor on `doc:records/*` recomputes `flags/T6` in its own turn, exactly once.
7. **The answer** returns through the worker to the MCP door as text:

```yaml
value:
  id: r0141
  flags: []
calls:
  - verb: actor.call
    ms: 14
writes: 1
ms: 31
```

The stored document carries the attribution the agent did not have to type:

```json
{ "id": "r0141", "kind": "result", "question": "T6", "title": "Schedule IR with six checked passes",
  "outcome": "implementation", "source": "irwb-033-b@4c1e2a0:ttmp/2026/11/27/IRWB-033-B/reference/02-report.md",
  "claims": { "exact": true },
  "by": [{ "id": "IRWB-033-B", "identity": "dlg_9w2k", "roles": ["implementation"] }],
  "tools": [{ "kind": "model", "provider": "OpenAI", "name": "gpt-6.2-astra", "client": "Codex CLI", "effort": "medium" }],
  "ai_use": "used", "at": 1795800968000, "run": "IRWB-033-B" }
```

The key points of the trace:

- The agent's code ran on the server but gained no power there. Every call inside it went back through the verb table as the delegate.
- Two permission checks ran: the kernel's (may this token reach this store, with this scope) and Grove's (may this role write this record here). The kernel knows nothing about research; Grove knows nothing about tokens beyond the claims it reads.
- Attribution comes from the identity, not from the agent's word. The disclosure was fixed when the coordinator issued the token.

## 3. slop: `js.eval`, one verb that runs JavaScript as the caller

**Proposed.** `js.eval` takes the body of an async JavaScript function, runs it on the server in a fresh goja runtime, and returns its value. Inside the function, every slop verb is callable as the caller. Because it is a verb, every door gets it at once: `slop eval` on the CLI, the MCP tool `js_eval`, and `POST /api/v1/js.eval`.

### 3.1 Why a verb that runs code

An MCP client that has one tool per verb pays one model round trip per call. Answering "which ready questions have no open run, and what does each one's brief say?" takes a list, a filter and a call per question: a dozen round trips, each re-reading the conversation. As one function body it is one call. The Skate agent's experience, and the prototype's, is that one `eval` tool with a good reference beats a long tool list.

The question an engineer should ask is whether this adds power, and it does not. Every call the function makes goes back through the verb table as the same principal, with the same scope and permission checks as if the caller had made it directly. slop already does this: `app.verb` (`pkg/commands/appverbs.go`) runs an app's verb function on the server, in goja, with a `slop` module whose calls go to the verb table through `tableCaller`. `js.eval` is that path with code from the caller instead of a function from an app. The v3 design already names the scope, "Eval scope: `slop.<group>.<name>({...})`" (section 12.1), and the docked agent's single `eval` tool (section 12.3).

### 3.2 The verb

```go
// pkg/commands/jseval.go (proposed)
type JSEvalIn struct {
	Code      string `json:"code"`                // the body of an async function: return what you want back
	Store     string `json:"store,omitempty"`     // binds `store` and the app's API as `app` (section 6)
	ReadOnly  bool   `json:"readOnly,omitempty"`  // every verb whose effect is not read throws
	TimeoutMs int    `json:"timeoutMs,omitempty"` // default 20000, at most 60000
	Args      map[string]any `json:"args,omitempty"`      // bound as `args`; the CLI's --arg name=@file sends a file's text
}

type EvalCall struct {
	Verb  string `json:"verb"`
	Ms    int64  `json:"ms"`
	Error string `json:"error,omitempty"` // the verb error's code
	Write bool   `json:"write,omitempty"` // its effect was write or govern
}

type JSEvalOut struct {
	Value  any        `json:"value"`          // the returned value, as JSON
	Text   string     `json:"text"`           // the same value as YAML, cut at 9,000 characters
	Cut    bool       `json:"cut,omitempty"`
	Logs   []string   `json:"logs,omitempty"` // console.log lines, at most 200
	Calls  []EvalCall `json:"calls"`
	Writes int        `json:"writes"`
	Ms     int64      `json:"ms"`
}

verbs.Def[JSEvalIn, JSEvalOut]{
	Name:   "js.eval",
	Doc:    "Run the body of an async JavaScript function as you: slop.<group>.<name>(args) calls any verb; with store, `store` and the app's API `app` are bound. Returns the value as YAML.",
	Scope:  verbs.Read,        // as app.verb: a read token may evaluate reads
	Effect: verbs.EffectWrite, // what runs inside may write; each call is checked on its own
	Action: authz.Account,     // with a store, the check below also runs
	Run:    jsEval,
}
```

The verb's own check is light: the caller must be signed in, and with `store` they must have at least `view` there. Everything else is checked per call inside the function. `Scope: Read` mirrors `app.verb`, so a token with only the `read` scope can still use `js.eval` for reads; a write inside fails at that write's own scope check.

### 3.3 What the function sees

The body is wrapped as `(async () => { <code> })()`, run, and its promise awaited. The global scope holds only these names:

| Name | What it is | When |
| --- | --- | --- |
| `slop` | Every verb as a function: `await slop.docs.get({ store, path })` | always |
| `store` | The board object app verbs get today: `id`, `call(action, args)`, `me()`, `meta()`, `get`, `query`, `set`, `update`, `rm` | with `store` |
| `app` | The library the store's app exports, built over `store` (section 6) | with `store`, if the app exports one |
| `console`, `log` | Lines collected into `logs` | always |
| `yaml` | `yaml.stringify(v)` for formatting | always |

There is no `require` for anything else, no file system, no process, no network, no timers. `slop` is a proxy, so an unknown name fails with a suggestion instead of `undefined is not a function`:

```js
// scope.js, loaded into every eval runtime (proposed)
const slop = new Proxy({}, { get(_, group) {
  if (!GROUPS.includes(group)) throw new EvalError(`no verb group '${group}'`, near(group, GROUPS));
  return new Proxy({}, { get(_, name) {
    const verb = `${group}.${name}`;
    if (!VERBS.includes(verb)) throw new EvalError(`no verb '${verb}'`, near(verb, VERBS));
    return (args = {}) => __call(verb, args);   // native: one RPC to the parent, below
  } });
} });
```

`GROUPS` and `VERBS` are the names the caller may see; the parent passes them in. Verb calls are synchronous inside the worker, because the worker runs one job at a time and simply blocks on the reply. Code should still `await` them: the same code then runs unchanged in the page sandbox and in Node, where calls are asynchronous (section 10).

### 3.4 Where the code runs: a worker process

goja can be interrupted (`vm.Interrupt`, which app verbs already use for their timeout) but cannot be given a memory limit. One line, `const a = []; for (;;) a.push(new Array(1e6))`, would grow the server's heap until the operating system kills the whole server. That is acceptable for app verbs, whose code an admin installed. It is not acceptable for code any signed-in caller sends.

So `js.eval` runs in a pool of worker processes: the same binary, started as `slop eval-worker`, with an address-space limit (`RLIMIT_AS`, default 512 MiB) and no access to the data directory, the database or any secret. The worker holds no credentials at all. When the function calls a verb, the worker sends the call to the parent over a pipe, and the parent runs it through the verb table as the principal. The parent is where every check happens; the worker only runs JavaScript.

&#91;embedded content: an eval call · two checks, one worker\]

The worker runs JavaScript and nothing else. Every verb call goes back to the parent, which checks it as the caller before it reaches the lab.

The protocol is newline-delimited JSON on the worker's stdin and stdout:

```text
parent → worker  {"t":"job","job":7,"code":"…","names":{"groups":[…],"verbs":[…]},"store":{"id":"lab-cw","type":"grove"},
                  "api":{"path":"lib/grove.js","files":[{"path":"lib/grove.js","source":"…"}]},"limits":{"calls":500,"logs":200}}
worker → parent  {"t":"call","job":7,"n":1,"verb":"actor.call","args":{"store":"lab-cw","action":"call","args":{…}}}
parent → worker  {"t":"ret","job":7,"n":1,"value":{…}}
                 {"t":"err","job":7,"n":1,"code":"permission_denied","message":"…","extra":{…}}
worker → parent  {"t":"log","job":7,"line":"…"}
worker → parent  {"t":"done","job":7,"value":…}  |  {"t":"done","job":7,"error":{"name":"…","message":"…","line":3}}
```

The parent side, in pseudocode:

```text
jsEval(ctx, p, in):
  if len(in.Code) > 64 KiB                      → invalid_argument
  if in.Store: need Level(p, in.Store) ≥ view   → permission_denied
  slot := evalSlots.acquire(p.ID(), max = 2)     → busy (with Retry-After)
  ctx  := withTimeout(ctx, clamp(in.TimeoutMs, 20s, 60s))
  w    := pool.get()                             # a live worker, or a new one
  w.send(job{code, names: visibleVerbs(p), store, api: appAPI(in.Store), limits})
  loop over w's messages until done or ctx ends:
    call(verb, args):
      if ++calls > limits.calls                  → reply err limit ("500 verb calls per eval")
      v := table.get(verb)
      if in.ReadOnly and v.Effect != read        → reply err read_only
      res, err := table.Call(ctx, p.withVia("eval"), verb, args)   # the normal check, as p
      record EvalCall{verb, ms, err?.Code, write: v.Effect != read}
      reply ret(res) or err(err)
    log(line): keep the first 200
    done(value | error): build JSEvalOut
  on ctx end: kill w (SIGKILL), out.error = timeout
  on worker exit before done: out.error = worker_died (memory limit, crash)
  pool.put(w) unless it has run 200 jobs or was killed
```

Three details matter for correctness. Calls made with `Via = "eval"` appear in each store's log as `eval:<token id>`, which `store.Who.Via` already supports. A timeout or a dead worker does not roll anything back: verbs that already ran have committed, and the result lists them in `calls`. And the parent never runs JavaScript from the job, so a worker that misbehaves can lose only its own job.

### 3.5 Local mode

`slop eval --local` runs the same scope in the CLI's own goja runtime, as `slop on` runs app verbs today, with `slop.*` calls going over HTTP with the CLI's token. It costs the server nothing and has no 60-second limit, which suits long reports and imports. The worker's runtime setup and `scope.js` are shared code (`pkg/jseval`), so the two modes cannot drift.

### 3.6 The doors

```sh
slop eval -c 'return (await slop.store.ls({})).map(s => s.id)'
slop eval --store lab-cw -f scripts/ready-briefs.js       # the CLI reads the file; the server gets its text
slop eval --store lab-cw --read-only -c 'return app.find({ state: "ready" })'
slop eval --local --store lab-cw -f scripts/import-backlog.js
```

The MCP door lists the verb as a tool automatically (`v.Tool()`), with an input schema from `JSEvalIn`. The generated description is too short to teach the scope, so `js.eval` overrides it with a description that names `slop`, `store` and `app`, shows one example, and points to `js_reference` (section 6.4). An MCP client calls it as in section 2.1.

### 3.7 Errors

A verb error inside the function is thrown as a JavaScript `Error` with `code`, `message` and `extra` from `verbs.Error`, so code can catch `conflict` and retry. An uncaught error ends the job. The result then carries `error: {name, code, message, line}`, where `line` is counted in the caller's code: the wrapper's two lines are subtracted, as the prototype's agent panel does.

```yaml
error:
  name: VerbError
  code: permission_denied
  message: "the role 'review' may not file a result"
  fix: "file a review of a result: app.record('review', 'T6', { target: 'r0141', verdict: … })"
  line: 2
calls:
  - { verb: actor.call, ms: 9, error: permission_denied }
writes: 0
```

### 3.8 Implementation map

| Piece | Where | Notes |
| --- | --- | --- |
| Verb definition and parent loop | `pkg/commands/jseval.go` | registered beside `app.verb` |
| Runtime setup, `scope.js`, protocol types | `pkg/jseval/` | shared by worker and local mode |
| Worker entry point | `cmd/slop/cmds/evalworker.go` | hidden subcommand `slop eval-worker`; sets rlimits, then reads jobs |
| Pool and per-principal slots | `pkg/jseval/pool.go` | `--eval-workers` (default 4), `--eval-memory` (default 512 MiB) |
| CLI | `cmd/slop/cmds/eval.go` | `-c`, `-f`, `--store`, `--read-only`, `--local`, `-o yaml\|json` |
| `store` object | reuse `pkg/appverbs` `boardObject` | over the RPC caller instead of `tableCaller` |
| MCP description | `pkg/doors/mcp` | an override map from verb name to description |

## 4. slop: delegate tokens

**Proposed.** A delegate token acts for the same person as the token that made it, and can only do less. A token holder mints delegates for the agents it starts, limited to some stores, a lower level, fewer scopes and an earlier expiry, with app-defined claims attached. Revoking a token revokes everything minted under it.

### 4.1 What exists today

A token is a row in `system.db`'s `tokens` table (`pkg/sysdb/migrations/001_init.sql`): `id`, `hash`, `person`, `name`, `scopes` (space-separated `read`, `write`, `admin`), `created_at`, `expires_at`, `last_used_at`, `revoked_at`. `token.new` makes one for the caller; `CheckTokenGrant` (`pkg/identity/sessions.go`) limits scopes to what the person's role allows and admin-scoped tokens to 90 days. A token's principal has `Kind = "token"`, the person, the token id and the scopes (`pkg/access/principal.go`).

That is enough for one person and one laptop. It is not enough for an agent that starts other agents. A token cannot be limited to one store, so a research agent holding a copy of your token can write to every store you can. It cannot be limited to `interact`, so it can do anything you, an admin, can do on those stores. And there is no tree: revoking a coordinator does not revoke the cells it started.

The v3 design describes delegate principals (`dlg_…`, sections 9.1 and 9.7) for apps that spawn child apps: one store, a path scope, a subset of capabilities, an expiry, revoked with the parent, and no further delegation in v3.0. None of it is in the code. This section builds the token side of that design and lets delegation nest.

### 4.2 The data

A delegate is a row in the same table, so every door that takes a token takes a delegate with no change to how secrets are presented: `Authorization: Bearer slp_…`, the CLI's credentials file, an MCP client's header.

```sql
-- pkg/sysdb/migrations/0NN_delegates.sql (proposed)
ALTER TABLE tokens ADD COLUMN parent       TEXT REFERENCES tokens(id);  -- NULL for a token a person made
ALTER TABLE tokens ADD COLUMN stores       TEXT;                        -- space-separated store ids; NULL = no store limit
ALTER TABLE tokens ADD COLUMN max_level    TEXT;                        -- view | interact | admin; NULL = no cap
ALTER TABLE tokens ADD COLUMN can_delegate INTEGER NOT NULL DEFAULT 0;  -- how many more levels it may mint below itself
ALTER TABLE tokens ADD COLUMN claims       TEXT;                        -- JSON object, at most 4 KiB, never read by the kernel
CREATE INDEX tokens_parent ON tokens(parent);
```

Delegate ids use the prefix `dlg_`; their secrets look like any other (`slp_…`, `ids.Secret`). The person-made tokens gain `stores` and `max_level` too: `token.new --stores lab-cw --max-level interact` closes the store-list gap in design section 9.1 for people who want a narrow token without delegation.

### 4.3 The narrowing rules

Minting checks every field against the minting token's **effective** limits, the intersection along its own chain (section 4.4). A request that asks for more than the parent has is refused, never silently cut, so a caller always knows what it got.

```text
checkDelegate(parent P, request R):
  if P.can_delegate < 1                                  → permission_denied "dlg_x may not mint tokens"
  if R.can_delegate > P.can_delegate - 1                 → invalid_argument
  if "admin" in R.scopes                                 → invalid_argument "a delegate never holds the admin scope"
  if not R.scopes ⊆ P.effective.scopes                   → invalid_argument (names the extra scopes)
  if R.stores is empty                                   → invalid_argument "a delegate names its stores"
  if P.effective.stores and not R.stores ⊆ P.effective.stores → invalid_argument
  if P cannot reach each store in R.stores at ≥ view     → permission_denied
  if R.max_level > P.effective.max_level                 → invalid_argument
  if R.expires is none or R.expires > P.effective.expires → invalid_argument "expires by <date>"
  if R.expires > now + 30 days                           → invalid_argument
  if size(R.claims) > 4 KiB or R.claims not an object    → invalid_argument
  if depth(P) + 1 > 4 or live_children(P) ≥ 500          → limit
```

Three rules deserve their reasons. **A delegate always names its stores**, because the gap this feature closes is exactly the unrestricted copy of a person's token. **A delegate never holds `admin` scope**, because admin-scoped tokens can change roles, grants and approvals platform-wide, and nothing in this design needs an agent to. **Claims are opaque**: the kernel cannot know whether `{"grove":{"role":"review"}}` is narrower than `{"grove":{"role":"coordinator"}}`. Apps that read claims intersect them along the chain themselves, which is why the chain is visible to actors (section 5).

### 4.4 Resolving a delegate

Every request with a token runs `TokenBySecret` today. For a delegate, the resolver also walks its ancestors and computes the effective limits. The walk is short (depth at most 4) and cached by token id.

```go
// pkg/identity/delegates.go (proposed)
type Effective struct {
	Chain    []string        // root first: ["tok_a1", "dlg_coord", "dlg_cellB"]
	Scopes   []string        // intersection along the chain
	Stores   []string        // intersection; nil = no limit (only possible for a person's own token)
	MaxLevel rt.Level        // minimum along the chain; LevelAdmin when no cap
	Expires  int64           // earliest along the chain
	Claims   []json.RawMessage // each link's claims, root first; apps intersect them
}

func (d *Accounts) Resolve(ctx context.Context, secret string) (Token, Effective, error) {
	t, err := d.TokenBySecret(ctx, secret) // refuses revoked and expired rows, records last use
	if err != nil {
		return t, Effective{}, err
	}
	chain := []Token{t}
	for p := t.Parent; p != ""; {
		anc, err := d.tokenByID(ctx, p)
		if err != nil || anc.RevokedAt != nil || anc.expired(d.NowMs()) {
			return t, Effective{}, sysdb.ErrNotFound // a dead ancestor kills the whole subtree
		}
		chain = append(chain, anc)
		p = anc.Parent
	}
	return t, effectiveOf(reverse(chain)), nil
}
```

The ancestor check makes revocation correct even before the cascade write below has reached a row, and it is what an auditor should rely on. The cache is invalidated by the system log entries that `token.rm`, `token.rotate` and `token.narrow` write, so a revoked agent fails on its next call, not at the next restart.

The principal carries the result. A delegate stays `Kind = "token"`, so every door that accepts tokens accepts it, and gains one field:

```go
type Principal struct {
	// … existing fields …
	Delegate *Delegate // nil for sessions and for a person's own tokens
}

type Delegate struct {
	ID     string
	Name   string
	Eff    identity.Effective
}
```

### 4.5 Changes to the permission check

`level()` in `pkg/access/check.go` computes a principal's level on a store from ownership, the admin role and grants. A delegate's level is that, then cut by its limits. The trace lines matter: `explain.can` shows them, and they are how an engineer debugs a refused agent.

```go
// at the end of level(), proposed
if dl := p.Delegate; dl != nil {
	if dl.Eff.Stores != nil && !slices.Contains(dl.Eff.Stores, st.ID) {
		d.Trace = append(d.Trace, fmt.Sprintf("delegate %s (%s) is limited to %s", dl.ID, dl.Name, strings.Join(dl.Eff.Stores, ", ")))
		src = rt.LevelNone
	} else if src > dl.Eff.MaxLevel {
		d.Trace = append(d.Trace, fmt.Sprintf("delegate %s caps the level at %s", dl.ID, dl.Eff.MaxLevel))
		src = dl.Eff.MaxLevel
	}
}
```

Verbs that act on the account rather than a store need a decision each. The rule is that a delegate may manage its own subtree and nothing else of the person's:

| Verb | A delegate may |
| --- | --- |
| `whoami` | yes; it answers with the chain and effective limits |
| `store.ls` | yes, filtered to its stores |
| `store.new`, `store.fork` | only if its claims allow it and the new store is added to its own `stores` (open question in section 17) |
| `js.eval`, `app.tools`, `app.verb` | yes, under the store limits |
| `token.delegate`, `token.ls`, `token.rm`, `token.rotate`, `token.narrow` | yes, on itself and its descendants |
| `token.new` | no: a delegate mints delegates, never root tokens |
| `confirm.approve` | no: otherwise an agent could approve the confirmation an app asked a person for |
| `grant.*`, `link.*`, `mount.*`, `policy.*`, `llm.*`, `secret.*`, `people.*`, `approve.*` | no |

### 4.6 The verbs

```text
token.delegate { name, scopes, stores, maxLevel, expires, canDelegate?, claims? }
             → { id, secret, expiresAt, effective }        # the secret is shown once
token.ls      { tree?: true }                              # your tokens; a delegate sees itself and its subtree
token.rm      { id, why? }                                 # revokes id and everything under it
token.rotate  { id }  → { secret }                         # new secret, same id, old one dead at once
token.narrow  { id, scopes?, stores?, maxLevel?, expires?, claims? }   # only ever narrower; claims replaced
```

```sh
# you, once: a coordinator for one lab, for a month
slop token delegate --name coordinator --stores lab-cw --max-level interact --scopes read,write \
     --expires 30d --can-delegate 1 --claims '{"grove":{"role":"coordinator"}}'

# the coordinator, per cell (or through js.eval, section 12)
slop token delegate --name IRWB-033-B --stores lab-cw --max-level interact --scopes read,write --expires 4h \
     --claims '{"grove":{"role":"implementation","questions":["T6"],"disclose":{"provider":"OpenAI","model":"gpt-6.2-astra","client":"Codex CLI","effort":"medium"}}}'

slop token ls --tree
slop token rm dlg_7k2m --why "stream cut; relaunching as IRWB-033-J2"
```

Revocation is one statement plus the system log entries, in one transaction:

```sql
WITH RECURSIVE sub(id) AS (
  SELECT id FROM tokens WHERE id = :id
  UNION ALL SELECT t.id FROM tokens t JOIN sub ON t.parent = sub.id)
UPDATE tokens SET revoked_at = :now WHERE id IN (SELECT id FROM sub) AND revoked_at IS NULL;
```

Who may revoke, rotate or narrow a token: its person (through a session or a non-delegate token), and any ancestor delegate. A token may rotate itself. Nobody may widen one.

&#91;embedded content: a delegate tree · one person, one coordinator, three cells\]

Each level narrows the one above: stores, level, scopes, expiry and depth can only shrink. Revoking a token takes down everything minted under it, and a revoked ancestor fails its descendants even before the cascade write reaches them.

### 4.7 Minting through an app needs a person

The workbench's assistant (section 13) may ask to mint a token for you, through Grove's actor and a trusted module. That path must stop at a person. slop already has the mechanism: a verb whose effect is `govern`, called through a trusted module, fails with `confirmation_required` until the person approves it in the shell (`pkg/doors/actors/modules.go`). So `token.delegate` is declared with `Effect: verbs.EffectGovern`. Called directly from the CLI or MCP, by someone holding a token, it needs no confirmation: the holder is acting for themselves.

One addition is needed. When an app mints through a module, the secret must not reach the app or the model behind it. The proposed rule: a secret minted through a module is withheld from the module's result (`secret: null, delivered: "shell"`) and shown once to the person in the shell, after they approve. The confirmation record gains a field for that one-time reveal.

### 4.8 Tests

- A delegate with `stores: [lab-cw]` reads `lab-cw` and gets `permission_denied` on any other store, through the API, the CLI and MCP, with the delegate trace line in `explain.can`.
- A delegate capped at `interact` cannot call an action that requires `admin`, though its person is the store's owner.
- Minting with a wider scope, store, level, expiry or depth than the parent is refused, naming the field.
- Revoking a coordinator makes its cells' next call fail with `unauthenticated`, with and without the cascade write applied (the second exercises the ancestor walk).
- Rotation makes the old secret fail at once and the new one work.
- A delegate cannot call `token.new`, `confirm.approve`, `grant.set` or `people.role`.
- `token.delegate` through a trusted module returns `confirmation_required`; after approval the module's result carries no secret.

## 5. slop: what an actor knows about its caller

**Proposed.** Actors gain two fields on `ctx.visitor`: `via`, which says how the call arrived and with which token, and `delegate`, which carries a delegate's chain and its claims for this app. With them an app can refuse an agent what it allows a person, and attribute work to the identity that did it.

### 5.1 What an actor sees today

The actor builds `ctx` per event in `ctxObject` (`pkg/actor/actor.go`). `ctx.visitor` (also `ctx.principal`) holds `id`, `name`, `audience`, `level`, `guest`, `subscribed` and `llm`, filtered by what the app declared (no name without the `profile` scope). The Go-side `Visitor` also knows the token's scopes and the page view, but marks them `json:"-"`, so JavaScript never sees them. The event itself carries a `via` string (`"page"` for page actions in `pkg/doors/pages/actors.go`, `"store:<id>"` for calls between stores, `"alarm"`, `"activate"`), and that is not exposed either.

The consequence: when you, in the page, and your coding agent, from the CLI with your token, both call Grove's `adopt` action, the actor sees the same `ctx.visitor` both times. It cannot keep "only a person adopts" without asking the platform.

### 5.2 The two new fields

```ts
// what ctx.visitor gains (proposed); the d.ts ships with slop's actor types
interface Visitor {
  // … id, name, audience, level, guest, subscribed, llm as today …
  via: {
    door: 'page' | 'cli' | 'http' | 'mcp' | 'eval' | 'verb' | 'route' | 'actor' | 'alarm' | 'reactor';
    kind: 'session' | 'token' | 'delegate' | 'store' | 'system';
    token: string | null;       // tok_… or dlg_…, never the secret
    tokenName: string | null;   // "claude on my laptop", "IRWB-033-B"
  };
  delegate: null | {
    id: string;                 // dlg_9w2k
    name: string;               // IRWB-033-B
    chain: { id: string; name: string }[];   // root first, ending with this delegate
    claims: object[];           // this app's claims at each link, root first (5.3)
    maxLevel: 'view' | 'interact' | 'admin';
    expires: number;            // ms since the epoch
  };
}
```

The doors already know all of this. A page action has a session (`kind: 'session'`, `door: 'page'`). `actor.call` from the CLI has the CLI's token (`kind: 'token'`, `door: 'cli'`). An MCP call or an actor route reached with a delegate's bearer has `kind: 'delegate'`. A call from inside `js.eval` has `door: 'eval'`. The work is to carry the principal's fields into `actor.Visitor` where the doors build it, and to set them in `ctxObject`:

```go
// pkg/actor/actor.go, ctxObject (proposed lines)
vis := ev.visitor.Seen(a.run.Manifest.Caps, false)
vis.Via = ev.visitor.ViaInfo()                         // door, kind, token id and name
vis.Delegate = ev.visitor.DelegateFor(a.run.App)       // nil, or the chain with this app's claims
```

### 5.3 Claims are namespaced by app

A delegate's `claims` is one JSON object for every app it might touch. An actor sees only its own part: the value under its app's id, or under the store type when the app declares one (`"grove"`). So a token minted with `{"grove": {…}, "pinboard": {…}}` shows Grove's actor only the first. Claims never let one app learn what another app was told.

The actor receives the claims of every link in the chain, root first, because only the app can decide what "narrower" means for its own claims. Grove intersects them (section 12.3): a cell's question scope is what its own claims say, cut by every ancestor's.

### 5.4 The person-only pattern

With `via` and `delegate`, an action that only a person may run is three lines. Grove's `adopt` uses it; any app can:

```js
// in an actor (proposed pattern)
function personOnly(ctx, what) {
  const v = ctx.visitor;
  if (v.delegate) throw new ActionError('permission_denied', `${what} is for a person; ${v.delegate.name} is a delegate`);
  if (v.via.kind === 'store' || v.via.kind === 'system') throw new ActionError('permission_denied', `${what} is for a person`);
  return v.id;   // a session, or the person's own token
}
```

Whether a person's own token counts as the person is the app's call. Grove allows it, because a coordinator that holds a delegate is already refused. A stricter app can require `v.via.kind === 'session'`, so only a click in the page counts.

### 5.5 Log attribution

The store log already records `Who.Via` per commit (`pkg/store/turn.go`), and `Principal.ViaLabel` already appends the token id (`"cli:tok_a1"`). Delegates need no new log columns: a commit made by a cell reads `mcp:dlg_9w2k` or `eval:dlg_9w2k`, and `token.ls --tree` resolves the id to its name and chain. Grove additionally copies the identity into each record's `by` (section 2.1), so a lab exported to Markdown keeps its attribution without the platform.

### 5.6 Tests

- A page action, `actor.call` from the CLI, an MCP call with a delegate, an actor route with a delegate bearer, and a call from `js.eval` each produce the expected `via` and `delegate` in the actor.
- An actor sees only its own namespace of claims, and the claims of every link in order.
- `personOnly` refuses a delegate on every door, and allows a session.
- A delegate whose token is revoked mid-session fails on its next action; an action already running finishes its turn.

## 6. slop: apps export a JavaScript API

**Proposed.** An app names one JavaScript module in its manifest as its API. `js.eval` with a store loads that module from the snapshot the store runs and binds it as `app`; the app's verbs require the same file. An agent then writes `await app.find({ state: 'ready' })` instead of learning the app's actions and document layout.

### 6.1 Why the platform should load it

Without this, every agent that uses an app through `js.eval` must first learn the app's raw surface: which action takes which arguments, which documents hold what. That knowledge lives in the app's code, and copying it into prompts goes stale with every push. If the platform loads the app's own client library, the agent's code tracks the app version automatically, and the app author writes the API once for every caller: verbs, eval, the page and Node.

### 6.2 The manifest

The v3 design already reserves `slop.api` for a Markdown file describing an app's actions (design section 6.1); the manifest code does not have the field yet. This proposal makes it an object:

```json
{
  "title": "Grove", "type": "grove", "page": "index.html", "actor": "actor.js",
  "slop": {
    "verbs": { "alias": "grove", "include": ["verbs/*.js", "lib/*.js"], "title": "config" },
    "api": { "js": "lib/grove.js", "doc": "API.md", "types": "lib/grove.d.ts" }
  }
}
```

Validation in `pkg/apps/manifest.go`: each path is in the tree; `js` is matched by `slop.verbs.include`, so `app.verbs` already returns it with every file it requires; `doc` is at most 32 KiB; `types` is optional.

### 6.3 The module contract

The API module is CommonJS (the actor dialect, design section 6.5: no `import`, ES2020) and exports one function, `create(store, env)`:

```js
// lib/grove.js (shape only; Grove's library is section 10)
module.exports = (() => {
  function create(store, env) {
    // store: the board object (call, get, query, set, update, rm, me, meta) or an adapter with the same methods
    // env:   { via: 'eval' | 'verb' | 'page' | 'node', readOnly: boolean }
    return { find, node, record, plan, /* … */ };
  }
  return { create, version: 1 };
})();
```

The wrapping function is deliberate. jsverbs turns every public top-level function in an included file into a command, so a library written as bare `function find() {}` would add a `find` verb. Section 7.1 proposes an option to stop that; until it lands, libraries keep their functions inside a closure.

The eval runtime does the binding:

```text
with in.Store:
  src := app.verbs(store)                        # cached per app@snapshot, as the CLI caches today
  if src.api.js:
    install a require() over src.files, rooted at the tree
    mod := require(src.api.js)
    app := mod.create(store, { via: 'eval', readOnly: in.ReadOnly })
```

The module's code runs inside the worker, like the caller's code, and every call it makes goes through `store`, so it gains no power either. It is still code an admin installed, the same trust as the app's verbs.

### 6.4 `js_reference`: what to tell the model

An MCP client gets each tool's description once per session, and a model cannot use a scope nobody described. `js.eval`'s description is short; the reference is a verb of its own:

```text
js.reference { store? } → { text }     # MCP tool js_reference; Effect read
```

Its text has three parts, generated so they cannot drift:

1. **The eval scope**: one line per verb the caller may call, grouped, from the verb table's names, input schemas and `Doc` strings.
2. **The app's API**: the app's `API.md`, when `store` is given.
3. **The types**: the app's `.d.ts`, when present, after the Markdown.

```markdown
## Eval scope (as dlg_9w2k, IRWB-033-B; stores: lab-cw; level ≤ interact; read, write)

Write the body of an async function and return what you want back. Results come back as YAML, cut at 9,000 characters.

### slop.docs
- `docs.get({store, path})` A document, or null.
- `docs.query({store, coll, where?, orderBy?, desc?, limit?})` Documents of one collection.
…

## lab-cw runs grove@42: `app`

`app.find(filter)` Questions matching a filter, with their flags …
```

The MCP door can also offer the same text as resources (`slop://reference/eval`, `slop://store/lab-cw/api`). Many MCP clients ignore resources, so the tool is the primary path. A practical budget: the verb part stays under 10 KiB, the app part under 32 KiB.

### 6.5 TypeScript and caching

SLOP3-024 already compiles `.ts` verb files with the actor profile, so `slop.api.js` may point at a `.ts` file. The worker compiles each app@snapshot's API once (`goja.Compile`) and keeps the program in a small cache, so binding `app` costs a map lookup after the first eval against a given version.

### 6.6 Tests

- `js.eval` with `store` binds `app` from the snapshot the store runs; after a push and activation, the next eval sees the new version.
- An app without `slop.api.js` gets no `app`, and code that uses it fails with a message naming the app.
- `js.reference` lists only verbs the caller may call, and includes `API.md` only with `store`.
- A library written with top-level functions adds verbs today (a regression test that flips when 7.1 lands).

## 7. slop: smaller improvements

Six changes are each small. Every one closes a gap that the features above would otherwise expose, and every one stands on its own.

### 7.1 jsverbs: only functions marked with `__verb__` become commands

jsverbs (go-go-goja `pkg/jsverbs`) turns every public top-level function in a scanned file into a command. Pinboard shows the cost today: `apps/pinboard/verbs/coll.js` defines five functions and declares three verbs, so its helpers `condition` and `value` are also commands, `slop pb <board> coll condition` and `coll value`, which nobody meant to ship. With app APIs (section 6) every library file would leak the same way.

The fix is upstream: a scan option that takes only functions with `__verb__` metadata.

```go
// go-go-goja pkg/jsverbs, ScanOptions (proposed field)
type ScanOptions struct {
	// … existing fields …
	ExplicitOnly bool // only functions named by a __verb__ call become verbs; others stay plain functions
}
```

slop then sets it in `scanOptions()` (`pkg/appverbs/appverbs.go`) for every app. That changes Pinboard's command list, deliberately: the two helper commands disappear. The section 6.6 regression test flips at the same commit.

### 7.2 Eval capacity: slots, rates and accounting

`js.eval` spends server CPU on behalf of callers, so it needs limits beyond the per-call ones in section 3:

| Limit | Proposed default | Why |
| --- | --- | --- |
| Concurrent evals per token or delegate | 2 | one runaway agent cannot hold every worker |
| Concurrent evals per person, all their tokens | 6 | a coordinator with many cells shares one ceiling |
| Eval workers per server | 4 (`--eval-workers`) | bounded memory: workers × 512 MiB |
| Evals per token per minute | 120 | the same order as an agent's natural pace |

A refused eval answers `busy` with `Retry-After`, never queues silently. CPU time per person is counted the way LLM usage is (`llm.usage`), so an admin can see who uses the workers: a verb `js.usage` for admins lists eval count, total milliseconds and kills by person, since the process started.

### 7.3 The writes report, and steps later

An eval is not a transaction (section 3.4), so the result says exactly what it changed: `calls` lists every verb with its effect, and `writes` counts them. The commits themselves carry `Via = eval:<token>`. `log.show` takes only `store`, `after` and `limit` today (`pkg/commands/stores.go`); add a `via` filter so "what did dlg\_9w2k change in lab-cw" is one call.

When `step.*` lands (design section 12.4, not yet in the verb table), `js.eval` starts a step per call and returns its id. Reverting an agent's eval then becomes `step.revert`, with the limits the design already lists (documents revert; app tables do not in v3.0).

### 7.4 Rate limits keyed by delegate

The host middleware chain on API mounts runs `rateLimit {per: visitor}` after `apiToken` (`pkg/doors/pages/apichain.go`). Today the visitor of a token request is its person, so twenty cells share their person's bucket. Key the bucket by delegate id when the principal is a delegate, and add the person's aggregate as a second, larger bucket. The same keying applies to the eval limits in 7.2.

### 7.5 The MCP door lists what a delegate can use

`mcpPrincipal` (`pkg/doors/mcp/mcp.go`) accepts any principal of kind token, so delegates work with no change there. `tools/list`, though, lists every verb. For a delegate it should list only verbs the delegate may call (section 4.5's table), and app tools only for apps its stores run; `app.tools` called as the delegate already gives the second. A short list matters: a model offered `grant_set` will eventually try it.

### 7.6 Delegates and model budgets (optional)

A delegate acting through an app's `sample` or `agent` capability spends its person's LLM budget, because the payer is the visitor (design section 9.2). Grove's backend makes no model calls for agents, so this is not needed for Grove. For other apps a `llm_budget` column on delegate rows, checked where the payer's budget is held, would cap one agent's spend. List it, build it when an app needs it.

## 8. Grove: the data model

A lab is a set of documents in one store, in nine collections. Records are immutable once written; everything derived, such as flags, is rebuilt from them. Part B starts here: the app lives in `apps/grove/` of the slop repository, pushed as the store `grove`, and every lab is a store that runs it.

### 8.1 Why documents, not app tables

slop gives apps two ways to hold data: documents with path rules, and SQL tables from migrations. Grove uses documents for three reasons. App verbs and `js.eval` can read documents directly (`store.get`, `store.query`) without a round trip through the actor, which keeps reads cheap for agents. Documents revert with platform steps once those exist, while app tables do not in v3.0 (design section 12.4). And a lab is small: the security-games import is 70 questions, 58 records, 95 links and 22 directions; the compiler workbench backlog is under 50 questions. The actor can hold a whole lab in memory.

### 8.2 The collections

| Path | Holds | Written by | Key |
| --- | --- | --- | --- |
| `config` | Vocabulary, rules, people who may adopt | `config.set` (person only) | single document |
| `q/<id>` | Questions | `question.add`, `question.set`, `adopt` | caller's id (`T6`) or `Q0012` |
| `records/<id>` | Attempts, results, reviews, decisions, question records | `record.add`, `record.correct` | `r0001`, `r0002`, … |
| `withdrawals/<record>` | One withdrawal per record, with its reason | `record.withdraw` | the record's id |
| `links/<hash>` | Links between questions | `link.add`, `link.rm` | first 12 hex of SHA-256 of `origin\|verb\|target` |
| `directions/<id>` | Who pointed the work where | `direction.add` (person only) | caller's id |
| `runs/<ticket>` | One agent session each | `run.*` | the ticket (`IRWB-033-B`) |
| `matrices/<id>` | A brief given to several cells | `matrix.*` | `m1`, `m2`, … |
| `flags/<question>` | Derived flags | the flags reactor only | the question's id |
| `ui/widgets/<id>`, `ui/notes` | The workbench's pinned widgets and notes | `ui.*` | `w1`, … |
| `seq/<name>` | Id counters | the actor, inside the turn that uses them | `records`, `questions`, `matrices`, `widgets` |

Ids come from counter documents incremented in the same turn that writes the new document. Turns are serialized per store, so two agents filing results at the same moment get `r0141` and `r0142`, never the same id.

### 8.3 The documents

```ts
// apps/grove/lib/types.d.ts (the shapes; field names are final unless review changes them)
interface Config {
  name: string;
  states: Record<string, string>;       // state → meaning, e.g. { open: 'no result yet', settled: 'settled by a decision' }
  initial: string; settled: string; reopened: string;
  settleBy: 'decision' | 'curation';   // curation: a person may set the settled state directly (the security-games catalog)
  outcomes: string[];                   // result outcomes
  verdicts: string[];                   // review verdicts
  fields: string[];                     // extra question fields (know, approach, measure, size)
  marks?: Record<string, 'hollow' | 'half' | 'filled' | 'dotted' | 'live' | 'bad'>;
  adopters?: 'people' | 'sessions';     // who passes personOnly (section 5.4); default people
}

interface Question {
  id: string; parent: string | null; title: string; state: string;
  summary?: string; next?: string; source?: string; issue?: string;
  [field: string]: unknown;             // config.fields
  at: number; by: string;               // created
  adopted?: { decision: string; by: string; at: number };   // set only by adopt or lab.import
}

interface Contributor { id: string; identity?: string; roles: string[] }
interface Tool { kind: 'model' | 'tool'; provider?: string; name: string; client?: string; effort?: string; contribution?: string; check?: string }

interface Record {
  id: string; kind: 'attempt' | 'result' | 'review' | 'decision' | 'question';
  question: string; title: string; body?: string; source?: string; revision?: string;
  outcome?: string;                     // result
  phase?: 'started' | 'reported' | 'abandoned';   // attempt
  target?: string; verdict?: string;    // review: a record id, or the question id with a revision
  action?: 'resolve' | 'reopen'; basis?: string[];  // decision
  claims?: Record<string, string | number | boolean>;
  metrics?: Record<string, string | number | boolean>;  // evaluator reviews
  supersedes?: string;                  // the record this one corrects
  by: Contributor[]; tools: Tool[]; ai_use: 'used' | 'none' | 'unknown';
  run?: string; at: number; via: string;  // via: door and token, from ctx.visitor.via
}

interface Link { origin: string; verb: string; target: string; reason: string; source?: string; by: string; at: number }
interface Direction { id: string; person: string; date?: string; role?: string; quote?: string; title?: string; account?: string; questions: string[] }

interface Run {
  ticket: string; question: string; matrix?: string; letter?: string;
  harness: 'codex' | 'claude' | 'pi' | 'script' | string; model: string; effort: string;
  base: string; policy?: string; brief?: string; cap?: number;     // minutes
  state: 'ready' | 'running' | 'ended' | 'cut' | 'stopped' | 'unissued';
  identity?: string;                    // the delegate's id, never its secret
  started?: number; ended?: number; beat?: { at: number; lines?: string; commits?: number; note?: string };
  records: string[]; turns: number; by: string;
}

interface Matrix {
  id: string; question: string; brief?: string; base: string; policy?: string; cap?: number;
  cells: { letter: string; harness: string; model: string; effort: string; ticket: string }[];
  evaluator?: { name: string; units?: Record<string, string>; require?: string[]; source?: string };
  rank?: { by: string; dir?: 'asc' | 'desc'; require?: string[]; threshold?: number };
  state: 'planned' | 'running' | 'evaluated' | 'merged'; decision?: string;
}

interface Flags { question: string; flags: ('disputed' | 'fresh-review-needed' | 'decision-waiting' | 'running')[]; rev: number }
```

One question from the compiler workbench, as stored:

```json
{ "path": "q/T6", "data": { "id": "T6", "parent": "T", "title": "Exact tiled contractions with a schedule IR, against cuBLAS",
  "state": "running", "size": "M–L",
  "know": ["cuBLAS SGEMM takes 0.0329 ms at 512³; the naive T2 matmul takes 0.197 ms (6.0×)"],
  "next": "A schedule IR as a v6 artifact; tile, split, reorder, bind, stage and vectorize as checked passes.",
  "at": 1795737600000, "by": "usr_wesen" } }
```

### 8.4 Invariants the actor keeps

1. **A record's document never changes after its turn commits.** A correction is a new record with `supersedes`; a withdrawal is a document in `withdrawals/`. A record is *current* when nothing supersedes it and it is not withdrawn.
2. **A question reaches its settled state only by adoption**, unless `config.settleBy` is `curation`, in which case a person may set it directly. An agent never can.
3. **A review targets a result on the same question**, or the question itself with a revision (how the security-games import reviews a note as it stood at a commit).
4. **A decision's basis exists**, and an adoptable resolve cites a current result and a current supporting review whose contributors share no identity lineage (section 12.4).
5. **Every link carries a reason.** Adding the same origin, verb and target again updates the reason and source.
6. **Every record with `ai_use: 'used'` discloses its tools.** For an identity, the actor fills them from the claims' disclosure.
7. **`flags/` is derived.** Only the reactor writes it, and deleting the collection loses nothing: the next commit rebuilds what it touches, and `lab.reflag` rebuilds all.

### 8.5 Rules and indexes in `app.json`

```json
"capabilities": {
  "db": {
    "rules": [
      { "path": "q", "read": "view", "write": "owner" },
      { "path": "records", "read": "view", "write": "owner" },
      { "path": "ui", "read": "view", "write": "owner" }
    ],
    "indexes": [
      { "coll": "records", "field": "question" }, { "coll": "records", "field": "supersedes" },
      { "coll": "records", "field": "target" },   { "coll": "runs", "field": "state" }
    ]
  },
  "user": { "scopes": ["profile"] }, "room": {}, "agent": {}
}
```

Every collection gets the same rule; three are shown. `write: owner` keeps people and agents with `interact` from writing documents around the actor. The owner can still write any document directly, because it is their store; Grove's `lab.check` operation reports documents that break the invariants, which is how a direct edit gets noticed.

### 8.6 The actor's in-memory model

The actor loads the whole lab into memory on wake and keeps it current from its own writes. It records the store revision it last saw. Each turn compares `ctx.rev` with it, and a difference (an owner's direct write, an import) triggers a reload before the turn's checks run. All rules then run against plain JavaScript objects, the same code the prototype runs in the browser.

## 9. Grove: the actor

Grove's actor exposes one action, `call`, that dispatches into a table of about forty operations; a second action, `adopt`, is kept separate because only a person may call it. Every operation runs against the in-memory lab, collects its writes, and commits them in one turn. A reactor keeps the derived flags current.

### 9.1 Why one table of operations

slop's own design generates every door from one verb table (design section 12.1), and Grove copies the idea one level down. Each operation is defined once with its arguments, who may call it and its rule. The `call` action, the HTTP routes (section 11), the plan applier and the schema endpoint all read the same table. An operation added to the table is available everywhere at once, with the same checks, and the reference agents read is generated from it.

### 9.2 The actor file

```js
// apps/grove/actor.js
const docs = use('db');
const room = use('room');
const { ops } = require('./lib/ops.js');        // the table, 9.3
const rules = require('./lib/rules.js');        // pure functions over a lab model, shared with lib/grove.js
const { load } = require('./lib/model.js');     // reads every collection into plain objects, 8.6

let model = null;
const lab = ctx => (model && model.rev === ctx.rev) ? model : (model = load(docs, ctx.rev));

defineActor({
  setup(ctx) { if (!docs.doc('config').get()) docs.doc('config').set(rules.DEFAULT_CONFIG); },

  actions: {
    call: { requires: 'view', run: (ctx, { op, args, via }) => dispatch(ctx, op, args || {}, via) },
    adopt: { requires: 'admin', run: (ctx, { question, decision }) => dispatch(ctx, 'adopt', { question, decision }) },
  },

  on: {
    'doc:records/*'(ctx, commit) { reflag(ctx, commit); },
    'doc:withdrawals/*'(ctx, commit) { reflag(ctx, commit); },
    'doc:runs/*'(ctx, commit) { reflag(ctx, commit); },
  },
});

require('./lib/routes.js')(ops, dispatch);      // HTTP routes on the same table, section 11
```

The `requires` levels are the platform's coarse gate: `view` for `call`, because reads are operations too and each operation then checks its own level; `admin` for `adopt`, so only the lab's owners and admins can reach it at all.

### 9.3 The operation table

Each entry names the callers it allows by kind (`person`, `page-agent`, `identity`), the level it needs, the claim it needs for identities, and its rule:

```js
// apps/grove/lib/ops.js (excerpt)
const op = (name, def) => ({ name, level: 'view', allow: ['person', 'page-agent', 'identity'], ...def });

const ops = [
  op('q.get',          { args: { id: 'string' }, run: (L, who, a) => rules.node(L, a.id, who) }),
  op('q.find',         { args: { filter: 'object?' }, run: (L, who, a) => rules.find(L, a.filter, who) }),
  op('brief',          { args: { question: 'string?' }, run: (L, who, a) => rules.brief(L, a.question ?? who.scope.home) }),
  op('records',        { args: { question: 'string?', kind: 'string?', all: 'bool?' }, run: (L, who, a) => rules.records(L, a, who) }),

  op('question.add',   { level: 'interact', role: 'coordinator', args: { id: 'string?', parent: 'string', title: 'string' }, run: rules.addQuestion }),
  op('question.set',   { level: 'interact', role: 'coordinator', args: { id: 'string', set: 'object' }, run: rules.setQuestion }),
  op('record.add',     { level: 'interact', claim: a => 'record:' + a.kind, run: rules.addRecord }),
  op('record.correct', { level: 'interact', claim: () => 'correct', run: rules.correctRecord }),
  op('record.withdraw',{ level: 'interact', claim: () => 'correct', run: rules.withdrawRecord }),
  op('link.add',       { level: 'interact', claim: () => 'link', run: rules.addLink }),
  op('direction.add',  { level: 'interact', allow: ['person'], run: rules.addDirection }),
  op('adopt',          { level: 'admin', allow: ['person'], run: rules.adopt }),
  op('config.set',     { level: 'admin', allow: ['person'], run: rules.setConfig }),

  op('run.plan',       { level: 'interact', role: 'coordinator', run: rules.planRun }),
  op('run.beat',       { level: 'interact', claim: () => 'run:self', run: rules.beat }),
  op('run.end',        { level: 'interact', claim: () => 'run:self', run: rules.endRun }),
  op('matrix.plan',    { level: 'interact', role: 'coordinator', run: rules.planMatrix }),
  op('matrix.results', { args: { id: 'string' }, run: rules.matrixResults }),
  op('apply',          { level: 'interact', args: { ops: 'array', dry: 'bool?' }, run: applyPlan }),   // 9.5
  op('lab.check',      { run: rules.check }),
  // … the full list is in section 12's permission table
];
```

The operations fall into the prototype's layers. Layer 1 is questions, records, links, directions, adoption and checks. Layer 2 is runs. Layer 3 is matrices and scores. Layer 4 is the vocabulary in `config`. A lab that only uses layer 1 never sees the rest.

### 9.4 Dispatch

```js
// apps/grove/lib/dispatch.js
function dispatch(ctx, name, args, via) {
  const def = byName[name] ?? fail('not_found', `no operation '${name}'`, { near: near(name, names) });
  const who = identify(ctx, via);                         // 9.4.1
  if (!def.allow.includes(who.kind)) fail('permission_denied', `${name} is not for ${who.label}`);
  if (rank(ctx.visitor.level) < rank(def.level)) fail('permission_denied', `${name} needs ${def.level}; ${who.label} has ${ctx.visitor.level}`);
  if (who.kind === 'identity') rules.checkClaim(who, def, args);   // role, scope, run binding: section 12
  check(def.args, args);                                  // types; unknown keys refused with the nearest known key

  const L = lab(ctx);
  const tx = rules.tx(L, who, ctx.now);                  // collects writes, never touches docs
  const value = def.run(tx, who, args);
  for (const w of tx.writes) w.rm ? docs.doc(w.path).delete() : docs.doc(w.path).set(w.data);
  tx.commitTo(L, ctx.rev);                                // the cached model follows the writes
  if (tx.writes.length) room.emit('lab', { op: name, paths: tx.writes.map(w => w.path) });
  return value;
}

function fail(code, message, extra) { throw Object.assign(new Error(message), { code, extra }); }
```

The thrown object's `code` and `extra` reach the caller intact: the actor runtime keeps `.code` and `.extra` on thrown errors (`jsError`, `pkg/actor/actor.go`). An agent gets `permission_denied` with a sentence, not `actor_error`.

#### 9.4.1 Who is calling

```js
function identify(ctx, via) {
  const v = ctx.visitor;
  if (v.delegate) {
    const c = rules.effectiveClaims(v.delegate.claims);   // intersection along the chain, section 12.3
    return { kind: 'identity', id: v.delegate.id, label: v.delegate.name, person: v.id,
             lineage: v.delegate.chain.map(x => x.id), role: c.role, scope: c, disclose: c.disclose, run: c.run };
  }
  if (via === 'agent' && v.via.door === 'page')           // the page's assistant, section 13
    return { kind: 'page-agent', id: 'agent:' + v.id, label: 'Claude (workbench agent)', person: v.id, lineage: [v.id], role: 'assistant' };
  return { kind: 'person', id: v.id, label: v.name || v.id, person: v.id, lineage: [v.via.token || v.id], role: 'person' };
}
```

### 9.5 Plans: many operations in one turn

`apply` takes a list of operations and runs them in order against one transaction object, in one turn. Either all of them are written or none is. With `dry: true` it runs them and returns what would happen without writing anything.

```js
function applyPlan(tx, who, { ops: list, dry }) {
  const out = [];
  list.forEach((step, i) => {
    const def = byName[step.op] ?? fail('not_found', `step ${i}: no operation '${step.op}'`);
    const args = resolveRefs(step.args, out);           // {$ref: 2, field: 'id'} → the id step 2 produced
    try { authorize(def, who, args); out.push(def.run(tx, who, args)); }
    catch (e) { fail(e.code || 'invalid_argument', `step ${i} (${step.op}): ${e.message}`, { step: i, ...e.extra }); }
  });
  if (dry) { tx.discard(); return { dry: true, results: out, writes: tx.preview(), flags: rules.flagsAfter(tx) }; }
  return { results: out, writes: tx.writes.length };
}
```

Because writes are collected and applied only after the last step succeeds, a failing step leaves nothing behind, and no turn rollback is needed. A plan cannot contain `adopt`: adoption is never batched with other work, so a person always sees what they are adopting on its own.

### 9.6 The flags reactor

Reactors run synchronously, once per matching commit, in their own turn (design section 6.3). Grove's reactor recomputes the flags of each question the commit touched:

```js
function reflag(ctx, commit) {
  const L = lab(ctx);
  const qs = new Set(commit.changes.map(c => rules.questionOfPath(L, c.path)).filter(Boolean));
  for (const q of qs) {
    const flags = rules.flags(L, q);                      // the prototype's flags(), unchanged
    const cur = docs.doc(`flags/${q}`).get();
    if (!cur || cur.flags.join() !== flags.join()) docs.doc(`flags/${q}`).set({ question: q, flags, rev: ctx.rev });
  }
}
```

The flag rules themselves, from the prototype:

| Flag | Set when |
| --- | --- |
| `disputed` | A current `challenged` review targets a current result, and no later non-challenging review of that result exists |
| `fresh-review-needed` | The adopted decision's basis cites a record that has since been superseded or withdrawn |
| `decision-waiting` | A current decision on the question is newer than the adopted one, or none is adopted |
| `running` | A run on the question is in state `running` |

### 9.7 Adoption

`adopt` is the one operation that changes a question's state to settled, so it gets the strictest checks:

```text
adopt(question q, decision d), by who:
  who.kind == 'person'                                     # section 5.4; config.adopters may require a session
  d = current version of d; d.kind == 'decision' and d.question == q
  if d.action == 'resolve':
    exists r in d.basis: r is a current result on q
    exists v in d.basis: v is a current review on q, v.target == r.id, v.verdict in (supports, reproduced)
    independent(r.by, v.by)                                # not the same identity, not minted by the author (12.4)
  write q.state = config.settled (resolve) or config.reopened (reopen)
  write q.adopted = { decision: d.id, by: who.id, at }
```

The error for a failed independence check names both identities and how they are related, because that is the case a person will not expect: a reviewer that looks independent until you see that the cell under review minted it.

## 10. Grove: `lib/grove.js`

`lib/grove.js` is the API agents write code against. The same file runs in four places: Grove's CLI verbs, `js.eval`, the workbench page's sandbox and plain Node. It needs only a `store` object to talk through, and it never decides anything the actor decides; it shapes calls and results.

### 10.1 One file, four hosts

| Host | How the library is created | `store` is | Calls are |
| --- | --- | --- | --- |
| CLI verbs (`slop on lab-cw …`, `slop grove lab-cw …`) | `create(require('slop').board(), { via: 'verb' })` | the app verbs board | synchronous |
| `js.eval` | the platform does it as `app` (section 6.3) | the eval board, over RPC to the parent | synchronous |
| The page's sandbox (section 13) | `create(bridge, { via: 'page' })` | a bridge to the page runtime's actions | asynchronous |
| Node, Bun, Deno | `create(httpStore({ url, token }), { via: 'node' })` | an adapter over slop's HTTP API | asynchronous |

The library is written with `await` on every store call, so synchronous and asynchronous stores both work. It is plain ES2020 CommonJS with no Node built-ins, so goja, QuickJS and Node all load it. Its functions live inside one closure (section 6.3), so jsverbs does not turn them into commands.

### 10.2 The store interface

```ts
interface GroveStore {
  call(action: 'call' | 'adopt', args: object): unknown | Promise<unknown>;   // the actor
  get(path: string): object | null | Promise<object | null>;                // a document, for fast reads
  query(coll: string, opts?: { where?: object; orderBy?: string; desc?: boolean; limit?: number }): object[] | Promise<object[]>;
  me(): object | Promise<object>;
}
```

The Node adapter needs no Grove-specific server code: it calls slop's own HTTP API with a token or delegate as bearer.

```js
// apps/grove/lib/http-store.js, usable from any Node 20+ script
function httpStore({ url, token, store }) {
  const verb = async (name, args) => {
    const r = await fetch(`${url}/api/v1/${name}`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(args) });
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.error?.message || r.statusText), j.error);
    return j.result;
  };
  return {
    call: (action, args) => verb('actor.call', { store, action, args }),
    get: path => verb('docs.get', { store, path }),
    query: (coll, o = {}) => verb('docs.query', { store, coll, ...o }),
    me: () => verb('whoami', {}),
  };
}
```

### 10.3 The surface

The library keeps the prototype's API, made asynchronous. One example per group:

```js
const app = create(store, env);

// reads
await app.node('T6');                         // the question, its flags, children, links, directions, record summary
await app.find({ state: 'ready' });            // or a function: q => q.flags.includes('disputed')
await app.records({ question: 'T6', kind: 'result' });
await app.brief('T6');                         // the Markdown brief an agent is given
await app.matrix('m3').results();              // ranked rows with metrics

// layer 1 writes
await app.record('result', 'T6', { title: '…', outcome: 'implementation', source: '…', claims: { exact: true } });
await app.correct('r0141', { title: '… (corrected)' });
await app.link('T6', 'uses', 'T9', { reason: 'T6 times against cuBLAS; T9 makes those times repeatable.', source: 'BACKLOG.md#t9' });

// layer 2 and 3
await app.run.beat({ lines: '+212 −31', commits: 3 });          // as the run's own identity
await app.matrix('T6').cells(c => c.codex('gpt-6.2-astra', 'medium').claude('opus')).plan();
```

### 10.4 Plans

A plan records operations locally and sends them as one `apply` (section 9.5). A step's result can feed a later step through a reference, so code reads naturally:

```js
const p = app.plan();
const r = p.record('result', 'T3', { title: 'Held-out log-softmax: main’s stage 3 code is 6.6× slower than unfused', outcome: 'computation',
                                     source: 'ttmp/2026/11/26/IRWB-019…/results/eval-t3b-summary.txt' });
p.link('M3', 'uses', 'T3b', { reason: 'Held-out programs exposed a 6.6× regression the named programs did not show.', source: 'diary step 42' });
p.record('decision', 'T3', { action: 'reopen', basis: [r], title: 'Reopen T3 for the regression' });

const preview = await p.apply({ dry: true });   // { dry: true, results: […], writes: […], flags: { T3: ['decision-waiting'] } }
await p.apply();
```

`r` is a reference object, not an id. On the wire the plan is plain JSON:

```json
{ "op": "apply", "args": { "dry": true, "ops": [
  { "op": "record.add", "args": { "kind": "result", "question": "T3", "title": "…", "outcome": "computation", "source": "…" } },
  { "op": "link.add",   "args": { "origin": "M3", "verb": "uses", "target": "T3b", "reason": "…", "source": "diary step 42" } },
  { "op": "record.add", "args": { "kind": "decision", "question": "T3", "action": "reopen", "basis": [{ "$ref": 0, "field": "id" }], "title": "…" } }
] } }
```

Functions passed to builders run in the caller's runtime, before anything is sent. In `cells(c => …)` the lambda runs locally and produces cell rows; only those rows travel. This is how the library meets the original request for lambdas at build time and a plan (an IR) applied later: the plan is the IR, and its operations are the table's.

### 10.5 The matrix builder expands to a plan

```js
const m = app.matrix('T6')
  .brief(await app.brief('T6')).base('t6-base').policy('prompts/developer-instructions-v3r.md').cap('4h')
  .cells(c => c
    .codex('gpt-6.2-sol', 'medium').codex('gpt-6.2-astra', 'medium').codex('gpt-6.1-terra', 'low')
    .claude('opus').claude('fable')
    .pi('glm-5.3', 'high').pi('deepseek-4.1-flash', 'high').pi('deepseek-4.1-flash', 'xhigh')
    .pi('glm-5.3-flash', 'high').pi('glm-5.3', 'max'))
  .tickets('IRWB-033-{letter}')
  .evaluate('hidden-t6/t6-eval.mjs', { units: { geomean: '×' } })
  .rank({ require: ['exact'], by: 'geomean' });

const planned = await m.plan();     // one apply: matrix.plan + ten run.plan steps, all in state 'ready'
const issued  = await m.issue();    // one delegate per cell (section 12.2); returns tickets and secrets to your orchestrator
```

The cells above are the ten configurations of the compiler workbench's T3b matrix; T6's policy, four-hour limit and hidden evaluator are the ones in IRWB-019's diary step 43, and the base name is illustrative. Grove itself starts nothing: `issued` goes to the orchestrator, which launches each agent with its secret.

### 10.6 Diagnostics

Agents make naming mistakes, and a good error saves a round trip. The library wraps its object in a proxy that turns an unknown property into an error with the nearest real name. The actor's errors carry `code`, a sentence, and `extra.fix` or `extra.near`, which the library rethrows unchanged.

```text
> await app.recrod('result', 'T6', {…})
TypeError: app has no 'recrod'; did you mean 'record'?

> await app.record('result', 'T6', { title: '…', outcom: 'implementation' })
invalid_argument: record.add has no field 'outcom'; did you mean 'outcome'?

> await app.record('review', 'T6', { target: 'r0141', verdict: 'reproduced', title: '…' })
permission_denied: the role 'implementation' may not file a review
  fix: reviews come from an identity with the role 'review' or from a person
```

### 10.7 Versions

In verbs, `js.eval` and the page, the library comes from the same snapshot as the actor, so the two always match. A Node copy can drift. The `schema` operation returns the operation table's version and argument shapes, and the library compares versions on its first call and fails with a clear message when the server's table is newer than the copy.

## 11. Grove: doors (CLI, HTTP, MCP)

Grove adds no new kind of door. Its verbs ride on `slop on` and the alias `slop grove`; MCP clients reach it through `js_eval` and the app tools slop already generates from verbs; HTTP clients use slop's `/api/v1` or, optionally, a few REST routes on the lab's mount. Every path ends in the same `call` action and the same operation table.

### 11.1 CLI verbs

The verbs are thin: each one creates the library over the board and calls one method. They exist for people and for agents that work best with a shell.

```text
apps/grove/verbs/
  q.js        __package__ q      ls, show, add, set, tree
  rec.js      __package__ rec    add, correct, withdraw, ls, show
  link.js     __package__ link   add, rm, ls
  brief.js                       brief
  run.js      __package__ run    plan, beat, end, resume, ls
  matrix.js   __package__ matrix status, results, merge
  lab.js      __package__ lab    check, export, schema
```

```js
// apps/grove/verbs/rec.js (excerpt)
__package__({ name: 'rec', short: 'Records: append-only work on a question' });
const grove = require('../lib/grove.js');

async function add(kind, question, title, outcome, verdict, target, source, claims, body) {
  const app = grove.create(require('slop').board(), { via: 'verb' });
  return app.record(kind, question, { title, outcome, verdict, target, source, body, claims: grove.kv(claims) });
}
__verb__('add', { short: 'File an attempt, result, review or decision', fields: {
  kind:     { argument: true, type: 'choice', choices: ['attempt', 'result', 'review', 'decision', 'question'] },
  question: { argument: true, help: 'The question id' },
  title:    { help: 'One line: what was found or done' },
  outcome:  { help: 'For a result: one of config.outcomes' },
  verdict:  { type: 'choice', choices: ['supports', 'reproduced', 'challenged'] },
  target:   { help: 'For a review: the record it judges' },
  source:   { help: 'path#anchor, or repo@commit:path' },
  claims:   { type: 'stringList', help: 'name=value, e.g. geomean=1.86' },
  body:     { help: 'Markdown; keep it short and link the report' } } });
```

```sh
slop grove lab-cw q ls --state ready -o table
slop grove lab-cw brief T6
slop grove lab-cw rec add result T6 --title "Schedule IR with six checked passes" --outcome implementation \
     --source "irwb-033-b@4c1e2a0:ttmp/2026/11/27/IRWB-033-B/reference/02-report.md" --claims exact=true
slop grove lab-cw matrix results m3 -o table
```

The identity is whatever credentials the CLI runs with. An agent started with a delegate's credentials file is that delegate; you at your terminal are you.

### 11.2 MCP

An agent configured with slop's MCP endpoint (`POST /mcp` on the main host) and its delegate's bearer sees two routes into Grove:

- **`js_eval` with `store: "lab-cw"`** binds `app`, and the agent writes code against the library. This is the main path: one call can read, decide and write, as in section 2.1.
- **App tools** generated from Grove's verbs by `app.tools`: `grove_rec_add`, `grove_q_ls`, `grove_brief` and so on, each taking the store. They suit models that prefer one tool per action, and they run on the server through `app.verb`.

Claude Code takes the endpoint and header from the command line. Codex and Pi take the same URL and header in their own MCP configuration. The secret comes from the orchestrator's environment, never from a file in the worktree:

```sh
claude mcp add --transport http slop https://slop.computer/mcp --header "Authorization: Bearer $GROVE_TOKEN"
```

The agent should be told, in its brief, to call `js_reference` with the lab's store once before writing code. The reference then carries the eval scope and Grove's `API.md` (section 6.4).

### 11.3 HTTP

Any HTTP client can already use Grove through slop's verb API, with a bearer token or delegate:

```sh
curl -s https://slop.computer/api/v1/actor.call -H "Authorization: Bearer $GROVE_TOKEN" -H 'content-type: application/json' \
  -d '{"store":"lab-cw","action":"call","args":{"op":"q.find","args":{"filter":{"state":"ready"}}}}'
```

That is enough for every client this design names, so the REST routes below are **optional**, for scripts and dashboards that want plain URLs. They are actor routes built with slop's `express` module and served on the lab's live mount:

```js
// apps/grove/lib/routes.js
module.exports = (ops, dispatch) => {
  const app = require('express').app();
  app.get('/api/schema').allow('view').handle((ctx, res) => res.json(schemaOf(ops)));
  app.get('/api/q/:id').allow('view').handle((ctx, res) => res.json(dispatch(ctx, 'q.get', { id: ctx.params.id })));
  app.get('/api/brief/:id').allow('view').handle((ctx, res) => res.type('text/markdown').send(dispatch(ctx, 'brief', { question: ctx.params.id })));
  app.post('/api/op/:op').allow('interact').handle((ctx, res) => res.json(dispatch(ctx, ctx.params.op, ctx.body || {})));
};
```

The mount's API policy turns on bearer tokens and rate limits. Identity stays slop's: the `Authorization` header is consumed by the `apiToken` middleware and never forwarded to the actor (`neverForwarded`, `pkg/registry/api.go`), and the actor sees the resulting principal in `ctx.visitor`.

```sh
slop mount set apps.slop.computer /grove/lab-cw lab-cw --api '{
  "prefix": "/api",
  "routes": ["GET /api/schema", "GET /api/q/:id", "GET /api/brief/:id", "POST /api/op/:op"],
  "defaultMin": "view",
  "responseTypes": ["application/json", "text/plain", "text/markdown"],
  "middleware": [
    { "name": "rateLimit", "config": { "per": "ip", "limit": 600, "window": "1m" } },
    { "name": "apiToken" },
    { "name": "rateLimit", "config": { "per": "visitor", "limit": 240, "window": "1m" } }
  ] }'
```

The limits are starting values, chosen against an agent's natural pace of a few calls a minute; with section 7.4 the per-visitor bucket is per delegate. CORS stays off: no browser page outside the lab's own mount needs these routes.

## 12. Grove: identities, roles and the orchestrator contract

Every agent that touches a lab holds a delegate token whose `grove` claims name its role, the questions or records it may act on, the run it belongs to and the model behind it. The coordinator mints them; the orchestrator hands each one to the process it starts and revokes it when the process ends. Grove reads the claims on every call.

### 12.1 Roles

| Role | Who holds it | May | May not |
| --- | --- | --- | --- |
| person | you, in the page or with your own token | everything, including adoption and directions | — |
| coordinator | your driven coding agent (Claude Code) | add and edit questions, links, runs and matrices; propose decisions; file reviews; mint identities | adopt; add directions; change `config` |
| research | a research cell | attempts, results and question records under its questions; links from them; correct its own records; its run's heartbeat | reviews, decisions, other questions' work |
| implementation | an implementation cell | as research | as research |
| review | a judge or reviewer | reviews of its target records; read them blind when the claim says so | results, decisions, links |
| evaluator | a script, such as a hidden evaluator | reviews with `metrics` and `ai_use: none` on its matrix's results | anything else |
| page agent | the workbench's assistant (section 13) | what the coordinator may, inside your session | adopt, directions, `config`; mint without your confirmation |

### 12.2 The claims

```json
{ "grove": {
  "role": "implementation",
  "questions": ["T6"],              "subtree": true,
  "targets": [],                    "blind": false,
  "run": "IRWB-033-B",
  "disclose": { "provider": "OpenAI", "name": "gpt-6.2-astra", "client": "Codex CLI", "effort": "medium" }
} }
```

- `questions` and `subtree` bound where the identity may write: the listed questions, and with `subtree` everything under them.
- `targets` bound a reviewer to specific records; `blind` asks for attribution to be stripped from what it reads (12.6).
- `run` binds the identity to one run document. The first call from the identity sets `runs/<ticket>.identity` if it is empty; every later call must match.
- `disclose` becomes the `tools` entry on every record the identity files. An agent cannot claim a different model than the one it was issued for.

### 12.3 Claims along a chain

slop hands the actor each link's claims, root first (section 5.3), because only Grove knows what narrower means here. The effective claims are the last link's, cut by every ancestor's:

```js
// apps/grove/lib/rules.js
const RANK = { person: 4, coordinator: 3, research: 1, implementation: 1, review: 1, evaluator: 1 };

function effectiveClaims(chain) {            // chain: [{ grove: {…} } | {}, …], root first
  const links = chain.map(c => c.grove).filter(Boolean);
  const own = links.at(-1) ?? fail('permission_denied', 'this token carries no grove claims');
  for (const up of links.slice(0, -1)) {
    if (RANK[up.role] <= RANK[own.role] && up.role !== own.role) fail('permission_denied', `a ${up.role} cannot issue a ${own.role}`);
    if (up.questions && !own.questions?.every(q => covers(up, q))) fail('permission_denied', 'questions outside the issuer’s scope');
    if (up.targets?.length && !own.targets?.every(t => up.targets.includes(t))) fail('permission_denied', 'targets outside the issuer’s');
  }
  return { ...own, blind: links.some(l => l.blind) };   // once blind, every descendant stays blind
}
```

With this, a research cell that mints a helper (if the coordinator gave it `can_delegate`) can only give the helper a research role on a subset of its own questions.

### 12.4 Independence by lineage

A decision resolves a question only on a result and a supporting review by a different contributor (section 9.7). With identities, "different" needs a precise meaning, because every identity in a lab descends from the same person:

```text
independent(result author A, reviewer R):
  R.id != A.id                       # not the same identity
  A.id not in R.lineage              # R was not minted by A, directly or below
```

Siblings are independent: cell B's result reviewed by the hidden evaluator, both minted by the coordinator, counts. Ancestors may review: the coordinator's scripted fix check of a cell's result counts, as it did by hand in IRWB-032, and so does your own review. What does not count is an agent reviewing itself, or a reviewer it minted for itself. The adopt error names the two identities and how they are related.

### 12.5 Issuing identities

The coordinator issues identities with slop's own verb, from code: `slop` is in scope inside `js.eval`, and the Node adapter calls the same verb. The library wraps it:

```js
// lib/grove.js, inside matrix(…).issue() (sketch)
async function issueFor(run, env) {
  const claims = { grove: { role: run.role, questions: [run.question], subtree: true, run: run.ticket, disclose: run.disclose } };
  const t = await env.slop.token.delegate({
    name: run.ticket, stores: [store.id], maxLevel: 'interact', scopes: ['read', 'write'],
    expires: run.cap ? `${run.cap + 30}m` : '6h', claims });
  await store.call('call', { op: 'run.bind', args: { ticket: run.ticket, identity: t.id } });
  return { ticket: run.ticket, id: t.id, secret: t.secret };
}
```

The expiry is the run's time limit plus 30 minutes for the report turn; a resumed run gets a new identity. Issuing is a client-side step after the plan has committed, so it is not part of the plan's transaction. If minting fails partway through a matrix, the runs without an identity stay in state `unissued` and `m.issue()` can be called again; it skips runs that already have one.

The page's assistant has no `slop` global and no token of its own. It asks Grove's actor, which calls `token.delegate` as you through slop's trusted `system` module; that verb's `govern` effect stops the call for your confirmation in the shell, and the secret is shown to you, never to the assistant (section 4.7). The app needs `"slop": { "modules": ["system"] }` and an admin's `app.trust grove system`.

### 12.6 Blind review

The compiler workbench judges research designs blind: judges see the documents, not which model wrote them. Grove supports two strengths.

- **v1, blind reads.** A review identity with `blind: true` gets attribution stripped from every Grove read operation: `by`, `tools`, `run` and ticket names are replaced with letters. This holds against an agent that follows its brief. It does not hold against one that reads documents directly with `store.get`, because slop's document rules are per level, not per claim.
- **v2, review packs.** The coordinator creates a separate store of type `grove-pack` holding anonymized copies of the targets, and mints the reviewer's delegate for that store only. The pack's actor forwards each review into the lab with a store-to-store call, attributed to the reviewer's identity. The reviewer then cannot reach the lab at all, so blindness holds against any agent. Build v2 when a judged round needs it.

### 12.7 The orchestrator contract

Grove does not start processes. Your orchestrator does, and the contract between them is small:

```text
1  coordinator   m.plan()                     runs exist, state 'ready'
2  coordinator   m.issue()                    one delegate per run; secrets returned to the caller only
3  orchestrator  for each issued run:
                   start the harness in a worktree at run.base,
                   with GROVE_TOKEN=<secret> GROVE_STORE=lab-cw GROVE_RUN=<ticket> in its environment
                   app.run.start(ticket)       state 'running', started = now
4  agent         works; files records as its identity; app.run.beat(…) every few minutes
5  orchestrator  on exit: app.run.end(ticket, { state: 'ended' | 'cut', note })
                   slop token rm <identity>     the token dies with the process
6  evaluator     files reviews with metrics on each result, as its own identity
7  you           read the matrix, adopt the coordinator's proposed merge in the page
```

In Node, with the library and the HTTP adapter, step 3 is a short loop:

```js
const app = create(httpStore({ url: process.env.SLOP_URL, token: process.env.COORDINATOR_TOKEN, store: 'lab-cw' }), { via: 'node' });
for (const { ticket, secret } of issued) {
  const run = await app.run.get(ticket);
  spawnHarness(run, { GROVE_TOKEN: secret, GROVE_STORE: 'lab-cw', GROVE_RUN: ticket });   // your existing launch scripts
  await app.run.start(ticket);
}
```

The secret travels only from `m.issue()` to the process's environment. It is never written to the lab, to a file in the worktree or to the run document, which holds only the delegate's id.

### 12.8 Audit

Three questions an auditor asks, each one call:

```js
await app.records({ by: 'dlg_9w2k' });                     // what this identity filed
await slop.log.show({ store: 'lab-cw', via: 'dlg_9w2k' });   // every commit it made (with section 7.3's filter)
await slop.token.ls({ tree: true });                        // who minted whom, what is live, last use
```

## 13. Grove: the page workbench and its agent

The workbench page is the prototype's interface, reading a real lab instead of an in-memory one. Its assistant keeps its conversation on the server through slop's `agent` capability and runs the model's code in a QuickJS sandbox in the page, with Grove's library and the workbench controls in scope. The assistant can do what the coordinator can, inside your session, except adopt and mint tokens without asking you.

### 13.1 What carries over from the prototype

The prototype ([Grove Workbench](https://claude.ai/artifact/Vv588xM3tRJqHxKGVmS8dH)) is the specification for the page: its views (tree, question, graph, records, runs, matrices, review, events, widgets, setup, notes, reference, agent), the dock with draggable tabs and tiles, the named layouts, the widget DSL and the look (IBM Plex, white ground, one blue for live work, one red for trouble). Four things change:

| In the prototype | In the slop page |
| --- | --- |
| An in-memory lab built by preset scripts | A real lab store; presets become example labs made by the importers (section 14) |
| A simulated clock that advances runs | Runs move when agents report; the clock control goes |
| Recorded threads replayed at load | Real threads, kept by the `agent` capability per person and lab |
| Undo by snapshot | Withdraw or supersede for records; platform steps for the rest once `step.*` exists |

The page reads documents with the runtime's `db` (`onSnapshot` on `q`, `records`, `flags`, `runs`, `matrices`, `ui`) and writes only through the actor's `call` action. A write by anyone, from any door, reaches every open page through those snapshots.

### 13.2 The assistant's conversation

```js
// apps/grove/page/agent.js
const agent = await claude.use('agent');                       // null: not declared, or no model access for you
const session = await agent.open(`grove:${labId}`, {
  system: INSTRUCTIONS + '\n\n' + await referenceText(),       // section 6.4's text for this lab; fixed for the session
  tools: [{
    name: 'eval',
    description: 'Run the body of an async JavaScript function in the workbench, with app (this lab) and wb (the workbench) in scope. Return what you want to see.',
    inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
    execute: ({ code }, { signal }) => runStep(code, signal),  // 13.3, honouring the mode (13.5)
  }],
});
const { text } = await session.send(userText, { context: contextBlock(), onText: ({ text }) => render(text), signal });
```

The server keeps the transcript, runs the tool loop and holds the model budget (the `sample` policy cell and your LLM access, `doc/building-apps.md` section 6). Its limits are the capability's: 30 tool rounds per message by default (at most 60), 10 minutes per tool call, a system prompt of 256 KB and a context of 64 KB per message. The context block is the prototype's: the lab's counts by state, what waits for you, the selection, the visible views and the last five events.

### 13.3 The sandbox

The model's code must not run in the page's own JavaScript realm. There it could call `claude.use('slop')` and every action as you, including `adopt`. The bench already solves this: its eval runs in QuickJS compiled to WebAssembly (`apps/bench/sandbox.js`, built from `web/bench`). Grove reuses that sandbox and installs three things in it:

| Name | Inside the sandbox | Backed by |
| --- | --- | --- |
| `app` | `lib/grove.js`, created over a bridge store | the page's host function, which calls the actor with `via: 'agent'` |
| `wb` | the prototype's workbench API: `state`, `show`, `select`, `highlight`, `filter`, `pin`, `unpin`, `notes`, `layout`, `dock`, `link` | page-local functions; `pin` and `notes` go through `ui.*` operations |
| `console`, `yaml` | collected into the step's result | — |

```js
// the bridge store the sandbox's library talks to (host side)
const bridge = {
  call: (action, args) => {
    if (action !== 'call') throw new Error('the assistant cannot call ' + action);   // never adopt
    if (mode === 'read' && WRITES.has(args.op)) throw new Error(`read-only mode: ${args.op} is off`);
    return slop.actions.call({ ...args, via: 'agent' });
  },
  get: path => db.doc(path).get(),
  query: (coll, o) => db.collection(coll).query(o),
  me: () => user.me(),
};
```

### 13.4 Why the `via: 'agent'` tag can be trusted

Grove's actor treats a call from the page with `via: 'agent'` as the assistant (section 9.4.1): it may do what a coordinator may, its records are attributed to "Claude (workbench agent) for you", and it can never adopt. The tag is set by the page, not by the model, and the argument for trusting it has two parts. The page's code is the app's own, installed by an admin like the actor's. And the model's code cannot reach the page's runtime from inside QuickJS, so it cannot make a call without the tag.

A person could call the action from the browser console without the tag. That call is simply theirs, which is the truth. The tag only ever narrows: it marks calls as the assistant's, and nothing grants more to a tagged call than to an untagged one.

### 13.5 Modes

- **Auto** runs each step as the model sends it.
- **Ask** shows the step's code with *Run this step* and *Decline*; a declined step returns "declined by the person" to the model.
- **Read-only** makes the bridge refuse every operation the table marks as a write, and makes `wb.pin`, `wb.notes` and `wb.layout` throw.

Each step records its code, result, duration and whether it changed the lab, as in the prototype. Revert, which the prototype did by snapshot, becomes "withdraw what this step filed" for records and is otherwise left to platform steps.

### 13.6 Identities from the page

The assistant can list runs and their identities and revoke them (`app.identities()`, `app.identity.revoke(ticket)`), because revoking only removes access. To mint, it calls `app.identity.request({ ticket, … })`. The actor calls `token.delegate` as you through the trusted `system` module, slop stops the call for your confirmation in the shell, and after you approve, the secret is shown to you there (section 4.7). The assistant learns only the delegate's id.

The usual path for coding agents does not involve the page at all: the coordinator issues identities and the orchestrator starts processes (section 12.7). The page assistant's minting is for the occasional token you want by hand, such as one for a reviewer you will run yourself.

### 13.7 What the assistant does not do

It does not start processes, and it has no way to: there is no verb for it and the sandbox has no network. It does not adopt: the bridge never calls `adopt`, and the actor refuses agent-tagged calls to it. It does not see secrets: minting returns ids to it and secrets to you.

## 14. Grove: importers and exporters

Two importers turn existing research into labs: one reads the compiler workbench's `BACKLOG.md`, the other robbiemu's catalog and records. One exporter writes a lab back to Markdown for the repository. Importers are scripts run with `slop eval --local`, written against the same library as everything else; the lab only needs one extra operation, `lab.import`, which a person runs.

### 14.1 Why import needs its own operation

A lab's rules forbid writing a settled state except by adoption, and forbid back-dated records. History breaks both: the backlog already says T1 to T3b are done, and robbiemu's records carry their own timestamps. `lab.import` is the one door through which history enters. It is person-only, takes a plan of ordinary operations, and may set states directly and keep original timestamps. Each settled state it writes gets a decision record with `imported: true` and the source line, so a reader of the lab can always tell an imported settlement from an adopted one.

### 14.2 `BACKLOG.md` (the compiler workbench)

The backlog has an index table and one section per item. The importer reads both:

| BACKLOG.md | Lab |
| --- | --- |
| `## 1. Tensor track`, `## 2. Research programmes on the Typed → RV32 domain`, `## 3. Framework and workbench fixes` | questions `T`, `TY`, `F` under the root |
| An index row: `\| T6 \| exact tiled contractions with a schedule IR, against cuBLAS \| queued 3rd \| M–L \|` | `q/T6` with that title, state from the status word, `size` |
| Status words `done`, `ready`, `queued …`, `prep`, `idea`, `decision` | the states of the same names; `done` is settled, with an imported decision citing the merge commit in the status cell |
| `- **What we know:**`, `**What we don't know:**`, `**Approach:**`, `**Measure:**` | the fields `know` (a list), `unknown`, `approach`, `measure` |
| `- **Depends on:** T2, T9; T3 for the epilogue.` | links `T6 uses T2` and `T6 uses T9`, reason "Depends on, BACKLOG.md", source `BACKLOG.md#t6` |
| `### Direction from T6 on (the user, 2026-11-27)` with a quote | a direction with that person, date and quote, on the items it lists |
| `- **F23: …** _(done: IRWB-031, Terra low, …)_` | `q/F23` under `F`, settled by an imported decision |

```js
// apps/grove/scripts/import-backlog.js, run as:
//   slop eval --local --store lab-cw -f apps/grove/scripts/import-backlog.js --arg backlog=@BACKLOG.md
const text = args.backlog;
const rows = indexRows(text);                    // | ID | title | status | size |
const items = sections(text);                    // ### <ID>: … blocks with their bullet fields
const p = app.plan();
for (const r of rows) {
  const item = items[r.id] || {};
  p.question(r.id, { parent: parentOf(r.id), title: r.title, state: stateOf(r.status), size: r.size,
                     know: item.know, unknown: item.unknown, approach: item.approach, measure: item.measure });
  for (const dep of item.dependsOn || []) p.link(r.id, 'uses', dep, { reason: 'Depends on, BACKLOG.md', source: `BACKLOG.md#${r.id.toLowerCase()}` });
  if (stateOf(r.status) === 'done') p.importedDecision(r.id, { title: r.status, source: 'BACKLOG.md' });
}
return app.import(p, { dry: !args.apply });      // dry by default: review the counts, then run again with --arg apply=1
```

The `--arg name=@file` flag is the one addition this needs in `js.eval`: an `args` object in the scope, with `@file` read by the CLI and sent as text. It is the field in section 3's input named `Args map[string]any`.

### 14.3 The security-games catalog

The prototype's preset S-01 already imports [robbiemu/bayesian-simple-security-games](https://github.com/robbiemu/bayesian-simple-security-games), and its importer is the specification. The lab uses that repository's vocabulary (`config.settleBy: 'curation'`; states `open`, `partial`, `scoped`, `background`; settled state `scoped`). The order of work:

1. Questions from the catalog's nodes, with their states, summaries, next steps and sources.
2. Records in time order, with each record's contributors, AI use and tool disclosure kept as written.
3. Links with their verbs, reasons and sources; then directions, keeping only questions that exist.

Two cases broke the prototype's first attempt, and the importer must handle both:

- **Question records referenced by id.** Two records create questions (`2cda0f31`, `3244b26a`), and later records name those questions by the creating record's UUID. The importer keeps a map from that UUID to the new question's id (the UUID's first eight characters).
- **Equal timestamps.** A question record and a result on it can share a timestamp. The importer sorts by time, then question records first.

Corrections in the source (8 of 58 records supersede another) become `record.correct`, so the lab's supersession chain matches the repository's.

### 14.4 Exporting to Markdown

`lab.export` renders a lab, or one subtree, as Markdown. The repository keeps the export, so history stays in git as bssg's `TREE.md` does:

```sh
slop grove lab-cw lab export --format tree > TREE.md            # the question tree with states and flags
slop grove lab-cw lab export --format pages --root T > docs/tensor/  # one page per question: fields, links, directions, contribution log
slop grove lab-cw lab export --format matrix --id m3 > ttmp/…/results/t6-matrix.md
```

Each file starts with a generated header naming the lab, its revision and the app version, so nobody edits an export by mistake. Export is one-way: the lab is the source, and a change belongs in the lab, not in the Markdown.

### 14.5 Backups and what-if forks

slop's `store.export`, `store.import` and `store.fork` already work on a lab like any store. A fork is the right place to try a large reorganization: plan it with `dry: true` on the real lab first, apply it on a fork, look at it in the workbench, then apply the same plan to the real lab.

## 15. Security model

The design assumes agents follow their instructions most of the time and can be wrong, manipulated or careless the rest. Each defence below holds against an agent that ignores its brief, unless the table says it does not. Two principles carry most of the weight: an agent never holds a person's token, and nothing an agent sends gains power on the server.

| Threat | Mitigation | Holds against a hostile agent? |
| --- | --- | --- |
| An agent holding your token writes to every store you can | Agents get delegates limited to named stores, `interact`, `read`/`write` scopes and hours of life (4.3) | Yes |
| An agent adopts its own result | `adopt` is person-only; delegates and agent-tagged page calls are refused (5.4, 9.7) | Yes |
| An agent reviews itself through a reviewer it minted | Independence is checked by identity lineage (12.4) | Yes |
| An agent widens a child's claims | The kernel narrows its own fields at minting; Grove intersects its claims along the chain on every call (4.3, 12.3) | Yes |
| Code sent to `js.eval` exhausts server memory or CPU | Worker processes with an address-space limit, a timeout, call caps and per-principal slots (3.4, 7.2) | Yes |
| Code sent to `js.eval` gains power | Every call goes back through the verb table as the caller; the worker holds no credentials (3.4) | Yes |
| The page assistant's code calls actions as you | It runs in QuickJS with only the bridge; the bridge never calls `adopt` (13.3) | Yes |
| A lab record carries a prompt injection aimed at the page assistant | The assistant cannot adopt or see secrets; minting needs your confirmation; Ask mode shows each step | Limits the damage; does not prevent bad writes in Auto mode |
| A secret reaches the model through an app | Secrets minted through a module are withheld from the app and shown to the person (4.7) | Yes |
| A secret leaks through the lab or the worktree | Run documents hold delegate ids only; secrets travel in the process environment; the token is revoked when the run ends (12.7) | Yes, if the orchestrator follows the contract |
| An agent reads your credentials file on the same machine | Run agents under a separate OS user or in a container; delegates expire in hours | Only with OS isolation |
| An agent approves a confirmation meant for you | `confirm.approve` is refused for delegates (4.5) | Yes; not if the agent holds your own token |
| One app learns what claims another app gave a token | Actors see only their own namespace of claims (5.3) | Yes |
| A blind reviewer reads attribution | v1 strips it in Grove's reads; v2 puts the reviewer in a separate pack store (12.6) | v1 no, v2 yes |
| A runaway agent floods the lab with writes | Per-delegate rate limits (7.4); revoke the delegate; every write carries its identity | Yes, after the limit |
| The owner edits documents around the actor | The owner's prerogative; `lab.check` reports broken invariants (8.5) | Not a threat model target |
| A web page calls slop's MCP endpoint with your cookies | MCP takes bearer tokens only and refuses requests whose `Origin` is not the main host (`mcpPrincipal`) | Yes, as today |

Three risks remain and should be stated to users plainly. A coordinator given your own token instead of a delegate can do anything you can, including adopting and approving confirmations; the tooling should make delegates the default and warn when a person token is used from an orchestrator. Agents on the same OS account as you can read your files, and only OS isolation fixes that. And an assistant in Auto mode can be talked into bad writes by text in the lab; those writes are attributed, reversible by withdrawal and never settle anything, but they still cost a person's attention.

## 16. Testing

Each feature ships with tests at the level where its behaviour is decided: Go unit tests for the kernel, host tests for anything that crosses a door, JavaScript tests for Grove's rules, browser tests for the page sandbox. One end-to-end scenario, a replay of the compiler workbench's stage 3b, is the acceptance test for the whole design.

### 16.1 Where each test lives

| What | Kind | Where | Notes |
| --- | --- | --- | --- |
| Delegate minting, narrowing, resolution, cascade | Go unit | `pkg/identity` | table-driven over the rules in 4.3 |
| Delegate limits in the permission check | Go unit | `pkg/access` | asserts the trace lines too |
| Eval worker protocol, limits, kills | Go unit | `pkg/jseval` | starts real workers; memory bomb and infinite loop cases |
| `js.eval`, `js.reference`, delegates across doors | host | `pkg/host/jseval_test.go`, `delegates_test.go` | `h.call` for verbs; MCP through the door's handler |
| `ctx.visitor.via` and `delegate` | host | `pkg/host/visitor_test.go` | a tiny test app whose action returns `ctx.visitor` |
| Grove rules (flags, independence, claims, plans) | JS unit | `apps/grove/test/` | run under Node for speed and under goja in one Go test, so the dialect cannot drift |
| Grove through the actor | host | `pkg/host/grove_test.go` | `appDir(t, "grove")`, as Pinboard's host tests do |
| Page sandbox and bridge | browser | `make conformance`, extended | the model's code cannot reach `claude.use`; the bridge tags `via: 'agent'` |
| Page assistant flows | host + fake model | `--llm fake` | a message `/tool eval {"code": "…"}` calls the tool deterministically (`doc/building-apps.md` section 6) |

### 16.2 The acceptance scenario

The scenario replays T3b with scripted agents in place of real ones. Its numbers are the real stage's (`results/eval-t3b-summary.txt` and diary step 42 of IRWB-019), so the ranking it produces can be checked against what actually happened.

1. **A person** creates `lab-cw` and imports `BACKLOG.md` dry, checks the counts, then applies.
2. **The person** mints a coordinator delegate for `lab-cw` with `can_delegate: 1`.
3. **The coordinator**, through `js_eval` on the MCP door, plans the ten-cell matrix on `T3b` and issues ten delegates.
4. **Ten scripted cells**, each with its own delegate, file a result through `js_eval` with the stage's metrics as claims, send a heartbeat, and end. The orchestrator revokes each token.
5. **The evaluator**, a delegate with role `evaluator`, files a review with metrics on each result. Terra low's review is `challenged`, because its worst program runs at 0.15×.
6. **The coordinator** proposes merging the top cell: `IRWB-030-E`, Fable, geomean 1.86×.
7. **Refusals**, each asserted with its error code:
   - The coordinator calls `adopt` and gets `permission_denied`.
   - A cell files a review and gets `permission_denied`.
   - A cell writes to `T1` and gets `permission_denied`.
   - A revoked cell calls again and gets `unauthenticated`.
   - A cell's minted helper reviews the cell's result, and adoption on that review is refused for lineage.
8. **The person** adopts the merge from a page view (`openView`, then `rpc` to the action); `T3b` is settled and its flags are empty.
9. **The export** `lab export --format tree` matches a golden file.

### 16.3 Security tests

Every row of section 15's table marked "Yes" gets a test that tries the attack and asserts the refusal. These are the tests to read first when reviewing a change to the permission check, and to keep when refactoring.

### 16.4 What to measure

Three numbers decide whether the defaults in sections 3 and 7 are right, and none should be guessed before the first build: the latency of a trivial `js.eval` on a warm and on a cold worker; the time to load a lab of 1,000 questions and 10,000 records into the actor's model; and the reactor's cost per record write. Measure them once on the GB10-class machine the compiler workbench uses and once on production, record them in the ticket's diary, and set the limits from them.

## 17. Delivery plan

The work splits into two tracks that can start on the same day: the platform track in Go (sections 3 to 7) and the Grove track in JavaScript (sections 8 to 14). Grove's layer 1 needs nothing new from slop, so it starts first and adopts each platform feature as it lands. The acceptance scenario of section 16.2 is the gate for calling the whole thing done.

&#91;embedded content: roadmap · two tracks, six milestones, in order, not to scale\]

The two tracks run side by side. G1 needs nothing new from slop; G2 waits for all three platform milestones, and its gate is the acceptance scenario. G3's identity requests also need P2.

### 17.1 Milestones

**P1. `js.eval` (platform).** The verb, local mode first, then the worker pool with limits; `args`; `js.reference` without the app part; the MCP description override. *Gate:* the eval tests in 16.1 pass, and a memory bomb and an infinite loop each kill only their worker.

**P2. Delegate tokens (platform).** The migration, minting with the narrowing rules, resolution with the ancestor walk, the permission-check changes and the account-verb table, cascade revocation, rotation and narrowing, `token.delegate` as a governance verb with the one-time reveal, MCP tool filtering and per-delegate rate keys. *Gate:* every "Yes" row of section 15 that concerns tokens has a passing test.

**P3. The caller in the actor, and app APIs (platform).** `ctx.visitor.via` and `ctx.visitor.delegate` with namespaced claims; `slop.api` in the manifest and `app` in `js.eval`; the upstream jsverbs option for explicit verbs, adopted in slop. *Gate:* the visitor tests and the binding tests in 6.6 pass; Pinboard's two accidental commands are gone.

**G1. Grove layer 1 (app).** The data model, the actor with its operation table and rules, the flags reactor, `lib/grove.js` with plans, the CLI verbs, `lab.import` with the `BACKLOG.md` importer, and `lab.export`. Until P2 and P3 land, `identify()` treats every caller as a person, which is true for the people who use it in this phase. *Gate:* the compiler workbench's backlog imports and exports to a `TREE.md` you accept, and the adoption tests pass.

**G2. Runs, matrices and identities (app).** Layers 2 and 3, claims and their intersection, lineage independence, `m.issue()`, the orchestrator contract with a reference orchestrator in Node, and evaluator reviews. Needs P1 to P3. *Gate:* the acceptance scenario in 16.2 passes end to end.

**G3. The workbench page and its assistant (app).** The prototype's views on a real lab, the QuickJS sandbox and bridge, the `agent` capability, identity requests through confirmation. Needs G1; minting needs P2. *Gate:* the browser tests pass, and a fake-model session shows the assistant refused on `adopt` and handed only ids when minting.

**Later.** Review packs for strict blind review (12.6 v2), steps for evals once `step.*` exists, delegate model budgets (7.6), Grove's optional REST routes (11.3), and the security-games importer if the first lab users want it before G2.

### 17.2 Who does what

| Track | Milestones | Skills | Touches |
| --- | --- | --- | --- |
| Platform | P1, P2, P3 | Go, goja, SQLite, slop's verb table and access code | `pkg/commands`, `pkg/jseval` (new), `pkg/identity`, `pkg/access`, `pkg/actor`, `pkg/doors/mcp`, `pkg/apps`, go-go-goja `pkg/jsverbs` |
| App | G1, G2 | JavaScript in the actor dialect, slop apps | `apps/grove/` |
| App UI | G3 | the prototype's page code, QuickJS in the browser, the runtime's `agent` | `apps/grove/page/`, `web/bench`'s sandbox |

### 17.3 Open questions

1. **May a delegate create stores?** A coordinator might want a review-pack store (12.6 v2). The proposal refuses `store.new` for delegates; the alternative is a claim the kernel reads, which breaks "claims are opaque". Decide before P2 is reviewed.
2. **Should a person's own tokens default to a store list?** It would make the safe choice the easy one, at the cost of a prompt at `slop auth login`.
3. **Address-space limits on macOS.** `RLIMIT_AS` is not enforced on macOS, where some developers run slop locally. Local development can run workers without a memory limit, with a warning at start; production is Linux.
4. **Who passes `personOnly` by default?** Sessions and the person's own tokens (`config.adopters: 'people'`), or sessions only. The first is convenient; the second is safer if anyone hands a coordinator their own token.
5. **The page assistant: a tag or an ephemeral delegate?** The `via: 'agent'` tag (13.4) needs no kernel support. A short-lived delegate per conversation would put the assistant's commits under its own token in the store log. Choose the tag now; revisit when steps land.
6. **How big may a record's body be?** Reports stay in git and records link them, but agents will paste. A limit of 16 KiB per body, with a clear error, is a starting proposal.
7. **The verb's name.** `js.eval` keeps verb groups meaningful and leaves room for `js.reference` and `js.usage`. The alternative, a bare `eval`, reads better on the CLI but has no group; the CLI alias `slop eval` covers that either way.
