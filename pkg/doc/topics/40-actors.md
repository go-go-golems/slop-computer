---
Title: "Actors: an app's server side (actor.js)"
Slug: "actors"
Short: "Write actor.js: actions with requires, ctx, documents and SQL, migrations, alarms, reactors, HTTP routes, calls to other stores and sample with tools."
Topics:
- actors
- apps
- server
- javascript
Commands:
- call
- actor
- app
- alarm
- mount
- bind
- grant
- policy
- llm
- push
Flags:
- api
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
An **actor** is the server half of an app: the file named by `"actor"` in
`app.json` (usually `actor.js`), run on the server for one store at a time.
Every store that runs the app gets its own actor, with its own data. Pages,
the CLI, app verbs, other stores, HTTP requests, alarms and the store's own
commits all reach the actor as **events**, and the actor handles them one
at a time, each in one transaction.

Write an actor when the server must decide something: a rule pages cannot
be trusted with, a write that must be checked against the caller's level,
data in SQL tables, work on a schedule, an HTTP endpoint, or a model call
paid by the caller. A page-only app does not need one.

This page is the reference for everything an actor can do. For the
manifest, see `slop help app-manifest`; for deploying, `slop help
deploying-apps`.

## The module shape

`actor.js` is a script (not an ES module) that calls `defineActor` exactly
once while it loads. Everything else is optional.

```js
const db = use('db');                 // modules are taken at load time

defineActor({
  setup(ctx) { /* once per new app version, as the store itself */ },
  smoke(ctx) { /* a check after setup; a throw rejects the version */ },
  actions: { /* name: { requires, run(ctx, args) } */ },
  http:    { /* 'GET /path/:p': { level, run(ctx, req) } */ },
  every:   { /* name: { every: '1h' | cron, run(ctx) } */ },
  alarms:  { /* name(ctx, data): one-shot alarms set with alarm.at */ },
  on:      { /* 'doc:items/*'(ctx, commit): reactors; claim(ctx, commit): a guest became an account */ },
});
```

What happens when a store first uses a new snapshot of its app
(**activation**), in one transaction:

1. The pending migrations run (`sql/*.sql`, see below).
2. `actor.js` loads; it must call `defineActor` or the version is broken.
3. `setup(ctx)` and then `smoke(ctx)` run, as the store itself. They must
   not await I/O. A throw in either rolls back the whole activation, and
   `slop app status <store>` shows the version as broken with the message.
4. The recurring alarms of `every` are recorded, and reactor cursors start
   at the current head (reactors see only what happens after activation).

A reactor (a key of `on`) receives, in order and exactly once, each commit
after its cursor that its selector matches: `doc:<glob>`, `file:<glob>`,
`table:<name>`, `ref:<name>`, `snapshot`, `schema`, `claim`, or `*`
(`items/**` matches below `items/`). Commits made by reactors and by
activation are skipped. A commit that matches wakes the reactor; its turn
reads the log after the cursor, at most 5,000 commits, and continues in
another turn, so a reactor whose selector matches rarely still reaches its
commit.

The actor itself is then built on first use and retired after 60 seconds
without events; it is rebuilt transparently on the next event. Variables at
the top level of `actor.js` therefore live only as long as one runtime:
keep anything that must survive in documents or tables, never in globals.

A complete working actor. It is a fuller Tally than the one in `slop help
app-verbs` (more actions, routes and alarms); the two are separate examples:

```js
// Tally: a counter per name (SQL) and a list of items (documents).
const db = use('db'), sql = use('sql'), alarm = use('alarm');
const sample = use('sample'); // null unless app.json declares sample and the policy allows it for some audience

defineActor({
  // Runs once per new app version, in the activation transaction, as the store itself.
  setup(ctx) {
    if (!db.doc('meta/info').get().exists) db.doc('meta/info').set({ title: 'Untitled tally' });
  },

  actions: {
    count: {
      requires: 'interact',
      run(ctx, args) {
        const name = String((args && args.name) || '').trim();
        if (!name) ctx.fail('invalid_argument', 'count what? (name)');
        const by = Number((args && args.by) || 1);
        sql.run(`INSERT INTO hits(name, n, by, at) VALUES (?, ?, ?, ?)
                 ON CONFLICT(name) DO UPDATE SET n = n + excluded.n, by = excluded.by, at = excluded.at`,
                name, by, ctx.visitor.id, ctx.now);
        return sql.one('SELECT name, n FROM hits WHERE name = ?', name);
      },
    },
    totals: {
      requires: 'view',
      run(ctx) { return sql.all('SELECT name, n, at FROM hits ORDER BY n DESC'); },
    },
    add: {
      requires: 'interact',
      run(ctx, { text, tags }) {
        if (!text) ctx.fail('invalid_argument', 'give text');
        const id = 'i' + ctx.now.toString(36);
        db.doc('items/' + id).set({ text: String(text), tags: tags || [], by: ctx.visitor.name || ctx.visitor.id, at: ctx.now });
        return { id };
      },
    },
    remind: {
      requires: 'admin',
      run(ctx, { inMs, text }) {
        alarm.at(ctx.now + Number(inMs || 2000), 'remind', { text: String(text || 'ping') });
        return alarm.list();
      },
    },
    ask: {
      requires: 'view',
      async run(ctx, { question }) {
        if (!sample) ctx.fail('unavailable', 'sample is off for this app');
        const tools = [{
          name: 'totals', description: 'The counters, largest first.',
          inputSchema: { type: 'object', properties: {} },
          execute: () => sql.all('SELECT name, n FROM hits ORDER BY n DESC'),
        }];
        const r = await sample('Answer from the counters: ' + String(question || ''), { tools });
        return { answer: r.text, model: r.model };
      },
    },
  },

  http: {
    'GET /api/totals': { level: 'public', run(ctx, req) {
      return { status: 200, json: sql.all('SELECT name, n FROM hits ORDER BY n DESC') };
    } },
    'POST /api/count/:name': { level: 'interact', run(ctx, req) {
      sql.run('INSERT INTO hits(name, n, at) VALUES (?, 1, ?) ON CONFLICT(name) DO UPDATE SET n = n + 1', req.params.name, ctx.now);
      return { status: 201, json: { name: req.params.name } };
    } },
  },

  every: {
    snapshot: { every: '1h', run(ctx) { db.doc('meta/last').set({ at: ctx.now, late: ctx.event.late }); } },
  },
  alarms: {
    remind(ctx, data) { db.doc('reminders/' + ctx.now).set({ text: data.text, at: ctx.now }); console.log('reminded:', data.text); },
  },
  on: {
    'doc:items/*'(ctx, commit) { db.doc('meta/stats').set({ items: db.collection('items').get().size, rev: commit.rev }); },
  },
});
```

with `sql/001_hits.sql`:

```sql
-- One row per counted thing. Only migrations create tables; actors read and write them.
CREATE TABLE hits(
  name TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 0,
  by TEXT,
  at INTEGER
);
```

and this `app.json`:

```json
{
  "title": "Tally",
  "type": "tally",
  "actor": "actor.js",
  "capabilities": {
    "db": { "rules": [
      { "path": "meta", "read": "view", "write": "admin" },
      { "path": "items", "read": "view", "write": "admin" }
    ] },
    "user": { "scopes": ["profile"] },
    "sample": {}
  }
}
```

Deploy and call it (output trimmed):

```sh
$ slop store new tally && slop push ./tally --store tally
$ slop store new t1 --app tally --type tally
$ slop call t1 count '{"name":"coffee","by":2}'
"n": 2
name: coffee
$ slop actor call t1 count --args '{"name":"coffee"}'
"n": 3
name: coffee
$ slop call t1 count '{}'
error: invalid_argument: count what? (name)
$ slop call t1 nope
error: not_found: t1 has no action "nope"
```

`slop call <store> <action> [json]` and `slop actor call <store> <action>
--args <json>` are the same verb (`actor.call`). Both run the action as you;
a platform admin adds `--as anonymous` to run it as a signed-out visitor
(`ctx.visitor.guest` true, the store's guest level), or `--as <usr_…|email>`
to run it as that person, which is how to test what a stranger or a member
gets (`slop help access-control`). A call `--as` someone is read-only: an
action that writes fails `permission_denied` and writes nothing, unless
`--write` is added; the log then names the person and, as its cause, the
admin.

## Actions

An action is an entry of `actions`: `{ requires, run(ctx, args) }`. `args`
is the JSON the caller sent (an object, possibly empty); the return value
goes back to the caller as JSON (`undefined` becomes `null`). `run` may be
`async`.

`requires` is the level the caller needs on the store: `view`,
`interact`, `admin` or `owner`. It is checked before any of the action's code
runs, for every kind of caller (page, CLI, app verb, another store). An
action that declares no `requires` (or is a plain function) needs `admin`,
and the actor logs a warning at activation:

```sh
$ slop app logs t1
lines:
    - level: warn
      text: action secret declares no requires; callers need admin
```

A caller below `requires` gets `permission_denied: count needs interact; you
have view`. A caller with no level at all gets `not_found` (the action is not
revealed). For finer checks inside an action, use `ctx.need(level)` (see
`apps/examples/journal`: authors publish their own drafts, admins anyone's).

How actions are reached:

| From | How |
| --- | --- |
| CLI | `slop call <store> <action> '<json>'` |
| A page of the app | `(await claude.use('slop')).call('count', {name})` (see `slop help capability-slop`) |
| App verbs | `require("slop").board().call('count', {name})` (see `slop help app-verbs`) |
| Another store's actor | `use('stores').open(alias).call('count', {...})` (below) |
| `slop eval -e '…'` | `return slop.actor.call({store: 't1', action: 'totals', args: {}})` |

The actor's `db` and `sql` are the store's own, **without** the page rules
in `app.json`: an action can write paths no page may write. That is the point
(pages call actions to do checked writes), and it is also the risk: never
write what the caller could not, and validate `args` (types, lengths) before
using them.

## ctx: who, when, what

Every handler gets `ctx` as its first argument.

| Field | Meaning |
| --- | --- |
| `ctx.visitor` | Who the event acts for: `{id, name, audience, level, guest, subscribed, llm, cause, claims, via}`. `level` is their level on this store (`view`…`owner`, or `""`); `audience` is `guest`, `member`, `subscriber`, `admin`, or `store`. `name` is empty unless the app declares `user` with the `profile` scope. `llm` is their LLM access (`allowed`, `remaining`, `used`, `source`); when the caller's delegate chain has a `--budget` with less left than the person's month, `remaining` is the chain's and `source` the delegate's id. `claims` is what the caller's delegate claims for this app, or `null` (below). `via` is how they came in (below). |
| `ctx.principal` | The same object as `ctx.visitor`. |
| `ctx.store` | `{id, type}` of this store. |
| `ctx.app` | `{id, version}`: the app store and the snapshot running. |
| `ctx.event` | `{kind, name, late}`: `kind` is `action`, `http`, `alarm`, `reactor` or `setup`; `late` is true for an alarm that fired after the server was down. |
| `ctx.now` | The turn's time in ms. `Date.now()` returns the same value inside a turn. |
| `ctx.rev` | The store's revision when the turn began. |
| `ctx.fail(code, msg)` | Throws an error with that code; the caller sees `code: msg`. Use `invalid_argument`, `not_found`, `permission_denied`, `conflict`, `unavailable`. |
| `ctx.need(level)` | Throws `permission_denied: this needs <level>; you have <level>` unless the visitor has at least that level. |
| `ctx.needAudience(group)` | Throws `audience_required` unless the visitor is in the group (`member`, `subscriber`, `admin`). |
| `ctx.log(...)` | A line in the actor's log (`slop app logs`). |
| `ctx.storage` | Durable-Object-shaped key/value storage over the store's documents (`get`, `put`, `delete`, `list`, `transaction`, `getAlarm`, `setAlarm`); its promises are already settled, so awaiting them does not end the turn. |

For setup, alarms and reactors nobody is behind the event: the visitor is
the store itself, `{id: "store:<id>", audience: "store", level: "owner"}`.

### ctx.visitor.via: the door and the credential

`ctx.visitor.via` is `{door, kind, delegate, agent}`:

| Field | Values |
| --- | --- |
| `kind` | `session` (a person in a browser, guests included: `ctx.visitor.guest` says which), `delegate` (a delegate's secret: the CLI, MCP, an HTTP client, an `eval` program or an app verb run with one; also an admin's `--as` call and a person whose call another store passed on), `store` (the store's own setup, alarms and reactors, or another store's actor acting as itself), `system`, `none` (a visitor without an id) |
| `door` | `page`, `cli`, `http`, `mcp`, `eval`, `office`, `route` (an HTTP route of this actor), `actor` (another store's actor), `alarm`, `reactor`, `setup`. An app verb's calls keep the door the verb was reached by (`cli`, `mcp`, `http`); `verb` only when it had none |
| `agent` | `true` when an assistant inside the visitor's page made the call for them (the page's `slop.call(action, args, {via: 'agent'})`, `slop help capability-slop`), or a store passed such a call on; absent otherwise |
| `delegate` | The delegate the caller presented, when there is one; absent otherwise. `{id, name, parent, chain, claims}`: its id (`dlg_…`, never its secret), the name its person gave it (`slop delegate new <name>`, or the CLI login's name; with the `profile` scope like `name`, otherwise `null`), the delegate it was minted from (`null` for a root), the chain of ids root first, and this app's claims at each link of the chain (`null` where a link has none) |

`kind` is what the caller proved; `door` is informational, since the CLI's
door is a header the client sends. Use `kind` to keep an operation to a
person's own hand, so an agent holding the person's delegate cannot do it,
and `agent` so the assistant in the person's own page cannot either:

```js
adopt: { requires: 'interact', run(ctx, args) {
  if (ctx.visitor.via.kind !== 'session' || ctx.visitor.via.agent) ctx.fail('permission_denied', 'adopt is for a person, in the page');
  // …
} },
```

Use `delegate` to tell a person's agents apart: two delegates of the same
person have the same `ctx.visitor.id` and different `via.delegate.id`, and
`via.delegate.chain` says which were minted from which. An admin's
`slop actor call --as <person>` runs with the person's id and level but
the admin's credential (`kind: 'delegate'`, the admin's delegate), so it
never passes a `session` check.

### ctx.visitor.claims: what a delegate says it is for

A delegate may carry **claims**: facts for an app, keyed by the app's id,
set when it is made:

```sh
slop delegate new cell-b --store lab-cw --level interact --hours 24 \
  --claims grove='{"role":"implementation","questions":["T6"]}'
```

`ctx.visitor.claims` is the running app's claims at the nearest link of the
caller's chain that has any (a delegate's own, else its parent's, and so
on), or `null`: for a session, the store, a chain with no claims for this
app. An app never sees another app's claims. slop never reads claims for a
decision: they are the app's to interpret. It only keeps their shape: an
app's claims are a JSON object, and `delegate new`, `delegate pair` and
`use('agents').pair` refuse null, a list or a scalar (`invalid_argument`).
A delegate can only narrow what slop lets it do, but its claims are whatever
its maker wrote, so an app that gives claims meaning checks that each link
narrows the one before, with `via.delegate.claims` (Grove refuses a delegate
whose role or questions are wider than its parent's).

`via.delegate.claimed` says which links have claims for the app at all.
Decide "does this caller have claims here?" by it, not by whether
`ctx.visitor.claims` is truthy: a delegate made before slop refused claims
that are not an object may carry `null` (or `[]`, `""`, `false`), and an app
that read that as no claims would hand the delegate whatever it gives a
caller without any, its person's own rights, say. A claimed link whose claims
the app cannot read is wrong claims, never none; it also hides its parents'
claims from `ctx.visitor.claims`, like any link with claims.

## A guest becomes an account: the claim reactor

An app that keeps data under the visitor's id (a name in `people/<id>`, the
`author` of a message) loses it when a guest signs in: the account has
another id. When the person keeps what they did as a guest (`slop help
access-control`, "A guest who signs in"), slop moves its grants and private
documents, and records a **claim** in each of the guest's places whose actor
has a reactor keyed `claim` and where the guest did something (a commit of
its own: a write, or an action it called). The app moves the rest:

```js
on: {
  claim(ctx, commit) {
    for (const ch of commit.changes) {
      if (ch.kind !== 'claim') continue;
      const from = ch.key, to = commit.principal;          // vis_…, usr_…
      const was = db.doc('people/' + from).get();
      if (was.exists) {
        if (!db.doc('people/' + to).get().exists) db.doc('people/' + to).set(was.data());
        db.doc('people/' + from).delete();
      }
      for (const d of db.collection('messages').where('author', '==', from).get().docs) db.doc('messages/' + d.id).update({ author: to });
    }
  },
},
```

- The commit is the claim's: `commit.principal` is the account; its changes
  include `{kind: "claim", key: "<the guest's id>", op: "claim"}`, beside
  `doc` changes for the private documents copied in the same transaction.
- The handler is a reactor: it runs as the store (`ctx.visitor.id` is
  `store:<id>`, level `owner`, so it writes past the rules), with
  `ctx.visitor.cause` the account, and its cursor moves with its writes. A
  throw rolls it back (`slop app logs` shows it), and the claim is delivered
  again with the next commit this reactor selects: the next claim there.
- Each store gets a guest's claim once. Write the handler so that a second
  delivery would change nothing anyway (move only what is still the
  guest's).
- Only versions with a reactor keyed `claim` (or `claim:<pattern>`) receive
  claims: activation records it, and slop writes the claim only into those
  stores. A `*` reactor sees claim changes in commits too, but does not
  make the store receive them.
- Nothing is sent when the person chooses **Leave it**, or to a store where
  the guest did nothing: one it only looked at, or a store open to `@guest`
  it never opened.
- However long the store's log since activation, the claim arrives: a
  reactor reads the log after its cursor a page at a time (at most 5,000
  commits a turn) and continues in further turns.
- The handler runs in one turn with the actor's limits. An app that keeps a
  great deal per person moves it in batches (an alarm per batch).

`apps/chat/actor.js` is a complete example (it also moves `askedBy`).

## Calls between stores: use('stores')

An actor reads another store, and calls its actions, through a **binding**:
a named alias on this store that points at the other one.

By default the handle acts **as the caller**: the person behind the event,
narrowed to that one store (and, for a binding with `--prefix`, to its
level). The target decides on that person's own level there, sees them in
`ctx.visitor` (`via.kind` is `delegate`: it is not a person in a page), and
charges their budget for its model calls. If they have no access to the
target, the call fails. An alarm, a reactor or setup has nobody behind it,
so its calls are the store's own.

With `{as: 'self'}` the store acts **as itself** (`store:<id>`), with only
the level granted to it: the target sees `store:<id>`, with
`ctx.visitor.cause` naming who made it call. Use it for the app's own
integrations (a site reading its workspace, a catalog it shows to anyone).

```sh
slop bind set pr1 counter t1            # on pr1, "counter" means t1
slop grant set t1 store:pr1 interact    # what pr1 may do on t1 as itself
```

```js
relay: { requires: 'interact', async run(ctx, { name }) {
  const t = use('stores').open('counter', { as: 'self' });
  const info = t.docs.get('meta/info').data();   // reads follow t1's db rules at pr1's level
  const r = await t.call('count', { name });      // t1's action; the await ends this turn
  return { title: info && info.title, counted: r };
} },
mine: { requires: 'view', async run(ctx) {
  // as the caller: what they may see on t1, no more
  return use('stores').open('counter').docs.query('counts');
} },
```

`call(action, args, {as: 'self'})` makes one call as the store from a
handle opened as the caller. Calling an action as the caller needs a caller
who may write, as `slop call` does (an action may write as its actor): a
read-only delegate behind the event may read through the handle, not call.

The handle also has `t.docs.query(coll, q)`, `t.files.text(path)`,
`t.files.list()` (the target's published `main` tree), `t.rev()`, `t.log(after)`
and, when the binding was set with `--assets`, `t.assets`. What happens
without the setup, in order:

```text
error: not_found: no binding for "counter" on pr1
error: permission_denied: store:pr1 cannot read t1 (grant it view)
error: permission_denied: usr_… cannot read t1 through counter (as the caller; {as: 'self'} reads with the store's own grants)
error: permission_denied: count needs interact; you have view
```

Access is checked again on every call: revoking the grant (or the caller's
access) stops a handle that is already open. A handle kept across events
acts for each event's own caller.

## sample from an actor

`use('sample')` is the model, paid by the visitor (for an alarm or reactor,
by the store). It is `null` unless the app declares `"sample": {}` in
`app.json`, a model backend is configured, and the policy allows `sample` for
at least one audience. Every call then checks the visitor's audience against
the policy and their LLM access and budget.

```js
const r = await sample('Summarize: ' + text, { modelTier: 'quick', maxTokens: 400 });
r.text; r.model; r.usage;                // {input, output}
const obj = await sample.json('Reply with JSON {"ok": true}');   // parsed JSON
sample.allowed();                        // may this visitor sample now (no throw)
sample.limits();                         // {allowed, remaining}
```

Options: `modelTier` (`quick`, `default`, `complex`), `model`, `effort`,
`maxTokens`, `tools`. One call times out after 3 minutes.

**Tools** let the model act through the actor, as Pinboard's `ask` action
does: each tool is `{name, description, inputSchema, execute(input)}`. The
model sees the first three; `execute` is your function. Each tool call runs
as **its own turn** of the same event: its writes commit when it returns, a
throw rolls back only that call and the model reads `{"error": "code:
message"}`. A tool call has 60 seconds. Give a person only the tools their
level allows (Pinboard filters its write tools out for viewers).

```js
const tools = [{
  name: 'totals', description: 'The counters, largest first.',
  inputSchema: { type: 'object', properties: {} },
  execute: () => sql.all('SELECT name, n FROM hits ORDER BY n DESC'),
}];
const r = await sample('Answer from the counters: ' + question, { tools });
```

What it needs, checked in this order:

```sh
slop policy set tally sample @member on     # the app may sample for members (and up)
slop llm set @member on --budget 200000     # members may spend tokens
slop policy set tally sample @store on      # only if alarms or reactors sample
slop llm set store:t1 on --budget 10000     # ... and the store pays for those
```

Changing the policy restarts the app's actors, so `use('sample')` is
re-evaluated. Failures: `unavailable` (`sample` was `null` and the action
said so), `permission_denied: this app may not use sample for <audience>`,
`no LLM access`, `quota_exceeded`, `budget_exceeded` (a delegate of the
caller's chain spent its `--budget`). With `slop serve --llm fake`, `sample`
answers `slop is connected.`; with tools it calls the first tool once with
`{}` and answers `The browser tool completed successfully.`

The `agent` capability (server-held sessions) exists only for pages; an
actor uses `sample`.

## Other modules

`use(name)` returns `null` for a module the app may not use; check before
calling. `require(name)` resolves these names too, before the app's own
files.

| Module | What it is | Needs |
| --- | --- | --- |
| `db`, `sql` | Documents and tables (above) | — |
| `alarm`, `time` | Alarms; `time.now()`, `await time.sleep(ms)` (ends the turn) | — |
| `files` | The store's files: `text(path, {zone, at})`, `read`, `write(path, data, {zone: 'assets'})`, `list(prefix)`, `snapshot({message})` | — |
| `log` | `log.info/warn/error/debug(...)` into the actor's log | — |
| `room` | `room.emit(topic, data)` to the store's open pages after the commit; `room.peers()` | — |
| `stores` | Bound stores (above) | `slop bind set`, a grant to `store:<id>` |
| `storage` | Durable-Object-shaped key/value storage (also `ctx.storage`) | — |
| `database` | go-go-goja's `query`, `exec`, `begin` (a savepoint) over the store's tables | — |
| `express` | Route builder (above) | — |
| `fs`, `path` | An in-memory file tree the actor owns (empties on restart; never the host's disk); POSIX paths | — |
| `yaml`, `crypto`, `events`, `buffer` | Parse/stringify YAML; `randomUUID`, `createHash`; EventEmitter; `Buffer` | — |
| `sample` | The model (above) | `sample` in `app.json`, policy |
| `fetch` | `await fetch(url, {method, headers, body})` → `{status, ok, headers, text(), json(), base64()}`; 30 s, 10 MiB | origins listed in `app.json` `slop.fetch`, policy `fetch` |
| `secrets` | `secrets.get(name)` | names in `slop.secrets`, policy `secrets`, `slop secret set` |
| `platform` | Create stores, set mounts and grants as the visitor | operations in `slop.platform`, policy `platform` |
| `desktop` | `state(name).get()`, `.set(v)`: the document `desktop/state/values/<name>` (`{value}`, replaced by set), which the app's desktop file follows on Slop Desktop (`slop help capability-desktop`) | `desktop` in `app.json` capabilities |
| `agents` | `pair({name, level, effects, hours, budget, claims})`, `ls()`, `revoke(id)`: agents the person in the page pairs for themselves (below) | `agents` in `app.json` capabilities, policy `agents` |
| `system`, `workshop` | Platform administration as the visitor | `slop.modules` in `app.json` and `slop app trust <app> <module>` by an admin |

`slop app modules` lists the module catalog with each module's TypeScript
declaration. `user`, `assets`, `agent` and `comments` are page capabilities:
`use()` returns `null` for them in an actor.

### use('agents'): the person in the page pairs an agent

An app that declares `"agents": {}` lets the person in its page make an
agent of theirs for this store, without the CLI. `pair` returns a **pairing
code** that the agent exchanges once, within 10 minutes, for its own secret
(`slop auth pair <code>`, or `POST /auth/pair`); the app never sees that
secret. The rules are slop's, whatever the app asks:

- The caller is a **person in a session**, with no chain: a delegate (an
  agent, the CLI), a store event (an alarm, a reactor, another store's call)
  and an admin's `actor.call --as` are refused with `permission_denied`.
  The policy cell `agents` must be on for their audience.
- The agent is a root delegate **of that person** (`slop delegate ls` shows
  it, with `app`), for **this store only** (`stores` may name only it), at
  most **the person's own level here**, `view` or `interact` (default),
  effects `read` or `write` (default), 1 to 720 `hours` (default 24), a
  model `budget` (default none of its own), no admin power, no delegating.
- `claims` is the app's own object; slop stores it under the app's id, so
  the agent's `ctx.visitor.claims` in this app is exactly it.
- **The person allows every pairing** in a sheet slop draws in the shell
  (the page retries the call for them), worded by slop: `pair` throws
  `confirmation_required` until then, and each approval pairs once.

```js
const agents = use('agents');
defineActor({ actions: {
  pairAgent: { requires: 'interact', run(ctx, a) {
    const r = agents.pair({ name: a.name, level: 'interact', hours: 24, claims: { role: 'research' } });
    return { code: r.code, id: r.id, codeExpiresAt: r.codeExpiresAt };
  } },
  myAgents: { requires: 'view', run() { return agents.ls(); } },   // what this person paired here
  unpair: { requires: 'view', run(ctx, a) { return agents.revoke(a.id); } },
} });
```

`ls()` and `revoke(id)` see only the delegates this person paired through
this app. Each entry has `id`, `name`, `holder` (`pairing` until exchanged,
then `bearer`), `stores`, `level`, `effects`, `budget`, `spent`, `claims`
(the app's), `live`, `expiresAt`, `codeExpiresAt`, `lastUsedAt`, `revokedAt`.

## The JavaScript dialect

Actors run on goja, an ECMAScript engine in Go, not Node.js or a browser.

- **Available:** ES2020-level syntax (classes with private fields,
  `async`/`await`, optional chaining, `??`, `??=`, BigInt, regex lookbehind
  and named groups, `Array.prototype.at`, `replaceAll`), `Promise`, `Proxy`,
  `Reflect`, `Symbol`, `JSON`, `Math`, `Date`, `console.log/info/warn/error`
  (to the actor's log), CommonJS `require('./file.js')` of files in the app's
  tree (`.js`, `.cjs`, `.json`, and TypeScript `.ts`, compiled on load).
- **Not available:** `import`/`export` (ES modules), async generators,
  `setTimeout`/`setInterval` (use alarms or `time.sleep`), `fetch` as a
  global (use `use('fetch')`), `process`, a global `Buffer`, `TextEncoder`,
  `URL`, `atob`, `structuredClone`, `Intl`, npm packages unless vendored
  into the tree.
- `Date.now()` is the turn's time (with `slop alarm fire --at`, the time
  given); `new Date()` without arguments is the wall clock, so prefer
  `new Date(ctx.now)`. `Math.random()` works.
- No `Intl`: format dates and numbers yourself, or in the page (which has
  it). `toLocaleString` and `toLocaleDateString` ignore locales and zones.

## Limits and timeouts

| Limit | Value | What happens |
| --- | --- | --- |
| One turn's JavaScript | 5 s | `actor_error: turn took longer than 5s`, the turn rolls back |
| Three timed-out turns in a minute | — | the actor is **broken**: `actor_error: the actor is broken: 3 crashed turns in a minute` until `slop app restart <store>` |
| A caller waiting for a result | 60 s | `unavailable: the actor did not answer in time` (the work may still finish) |
| Queued events per store | 256 | `unavailable: the actor is busy` |
| Idle actor | 60 s | retired; rebuilt on the next event |
| `sample` call / tool call | 3 min / 60 s | `unavailable`; the model reads a tool error |
| HTTP request body / response | 1 MiB / 4 MiB (configurable with `--api`) | 413 / 500 |
| Document | 256 KiB, 25,000 per store | `invalid_argument` / `quota_exceeded` |

## Logging and debugging

- `console.log(...)`, `ctx.log(...)` and `use('log').warn(...)` write to the
  actor's log; objects are printed as JSON. `slop app logs <store>` shows the
  last 500 lines (kept in memory: a server restart clears them). Failed
  alarms and reactors are logged here and nowhere else.
- `slop app status <store>` shows the app, snapshot and manifest, and
  `broken:` with the reason when activation or loading failed (a syntax
  error, a throw in `setup`, a changed migration, a route outside an API
  allowlist, repeated timeouts). `--peek` shows it without activating a newer
  snapshot; `--migrations` lists applied migrations.
- `slop app restart <store>` clears a broken state and retries.
- `slop call <store> <action>` is the quickest test; `-o json` shows the
  exact result. An action like `whoami: {requires: 'view', run: (ctx) => ({visitor: ctx.visitor, event: ctx.event})}`
  shows what the actor sees of you.
- `slop alarm ls` / `slop alarm fire` run schedules on demand;
  `slop mount routes <host> <path>` shows what a mount lets through.

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `actor_error: actor.js did not call defineActor` | The file threw before reaching it, or never calls it | `slop app status <store>` shows the error; call `defineActor({...})` once at the top level |
| `permission_denied: x declares no requires, so it needs admin` | The action has no `requires` | Add `requires: 'view'` (or the level it needs) |
| `not_found: <store> has no action "x"` | Typo, or you have no level on the store | `slop explain can <store> view`; check the action name |
| `actor_error: turn took longer than 5s` | A loop or a heavy computation in one turn | Split the work (alarms, batches); after three in a minute run `slop app restart <store>` |
| A write after `await` overwrote someone else's change | The await ended the turn | Re-read before writing in the code after an `await` |
| `migration sql/001_x.sql changed after it was applied` | An applied migration was edited | Restore it; add `sql/002_….sql` |
| Guests get 404 on a public route | The mount's API policy has `defaultMin: view` | Add `"defaultMin": "public"` to `--api` |
| `route … is in no API allowlist of the mounts serving …` | A route key is outside a mount's `routes` | Add it to `--api` routes (or remove the route), then `slop app restart` |
| `use('sample')` is `null` | Not declared in `app.json`, or the policy allows it for nobody | Declare `"sample": {}`; `slop policy set <app> sample @member on` |
| `alarm x failed: this app may not use sample for store` | Alarms and reactors run as the store | `slop policy set <app> sample @store on` and `slop llm set store:<id> on` |
| `permission_denied: store:a cannot read b (grant it view)` | No grant for the calling store | `slop grant set b store:a view` (or `interact` to call actions) |
| `ReferenceError: setTimeout is not defined` | No timers in goja | `use('alarm').at(...)` or `await use('time').sleep(ms)` |

## See Also

- `slop help building-apps` — when to write an actor, and the files of an app
- `slop help app-manifest` — `app.json`: `actor`, capabilities, `slop.fetch`, `slop.secrets`
- `slop help deploying-apps` — stores, push, mounts, grants, policy
- `slop help app-verbs` — command-line verbs that call actions
- `slop help capability-slop` — calling actions from a page
- `slop help capability-sample` — `sample` from a page
- `slop help llm-access` — policy cells, the `llm` table and budgets
- `slop help store-data` — documents, tables, the log, alarms from the CLI
- `slop help access-control` — levels, grants and groups

## Desktop Linux directory metadata

A Slop Desktop owner can opt into scoped metadata by setting
`actors.hostfs.root` to a fresh label and `actors.hostfs.path` to a clean
absolute directory outside the private profile. Use loopback, desktop
authentication and a dedicated private store. Revoke before changing
directories. Never reuse a label for different data. Review the app code
before granting, including its data sharing and network access.

    slop app trust ncdu hostfs --config '{"root":"lab","store":"ncdu1","version":1}'

With that grant, snapshot 1 in ncdu1 can await
`use('hostfs').walk('.', '')` for one directory page. Pass the returned
`next` back with the same relative directory until empty. For each directory
child start a new walk with its relative path. Each entry gives name, kind,
size and alloc in bytes, mtime in Unix seconds, nlink, linkKey and err.
No byte reads, link following, mount crossings or writes are supported.
Only one request may be outstanding per actor. A walk observes live changes.
`slop app untrust ncdu hostfs` withdraws access. Already stored results
survive revocation and are readable by future code in the same store.
