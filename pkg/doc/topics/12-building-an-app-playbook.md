---
Title: "Building an app: the playbook"
Slug: "building-an-app-playbook"
Short: "The order that works for building a slop app — data and who writes it, manifest, page, live data, names for guests, model calls, access, tests, docs, deployment — with the check and the help page for each step."
Topics:
- apps
- building
- testing
- agent
- invites
Commands:
- store
- push
- mount
- app
- policy
- llm
- invite
- call
- explain
- dev
Flags:
- uses
- level
- budget
- llm
- local
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
A slop app is a folder with a page (`index.html` and its scripts), a manifest
(`app.json`) that declares the capabilities the page uses and the rules for
its documents, and, optionally, an actor (`actor.js`) that runs on the
server. This page gives the order in which to make an app's decisions, so
that an early choice does not have to be undone later. Each step names the
decision, a check that proves you got it right, the help pages that answer
it, and the mistake that cost time when the chat app (`apps/chat`,
`slop help chat`) was built.

The order matters most for the first step. Who writes which documents
decides whether you need an actor, which decides how the page writes, how
you test, and what a hostile participant can do. Settle it before writing
any page code.

## Read these first

`slop help <slug>` prints each page; the files are in `pkg/doc/`.

| Slug | Read | Why |
| --- | --- | --- |
| `building-apps` | all of it | what runs where and as whom, choosing capabilities, the patterns that held, and the **Testing** and **Before calling it production** sections |
| `capability-db` | all of it | documents, live listeners, rules, `{self}`, the `self` level, limits |
| `actors` | "The module shape", the `ctx` table, "The JavaScript dialect" | actions, `requires`, `ctx.visitor`, `ctx.fail` |
| `page-runtime` | the first half | `claude.use()`, the iframe, the sandbox origin |
| `tutorial-first-app` | once, if you have never deployed an app | push, store, mount, grant, `slop dev` on a real server |
| the capability pages you use | all | `capability-user`, `capability-agent`, `capability-sample`, `capability-room`, … |
| `access-control`, `llm-access` | "Invitations", "Guests", the llm table | who gets in and who pays |
| `pinboard`, `grove`, `chat`, `tumblr` | skim | finished apps with their setup, tests and help pages |
| `agent-workbench` | before you build a page with several tiles and an agent that acts on them | the design of its JavaScript API, a kit to copy (`apps/examples/workbench`), and how to test the agent |
| `app-help-pages` | before step 9 | the help pages an app ships itself (`slop.docs`), for the agents that use it |

The chat app's builder line-counted `building-apps` and moved on, then
reported that nothing documents browser tests; that page's **Testing**
section does. Read it before step 8.

## 1. Decide the data and who writes it

List every collection and, for each, who may create a document and who may
change it. The answer picks the mechanism:

| What the collection needs | Mechanism | Example |
| --- | --- | --- |
| Anyone with a level may write anything | a rule: `{"path": "board", "read": "view", "write": "interact"}` | a shared whiteboard |
| One document per person, written only by that person | a `{self}` rule; the page writes `notes/<my id>` directly | `votes/{self}`, `notes/{self}` |
| Many documents per person in one shared collection, each changed only by its author | actor actions, and the rule `write: "self"` (no page may write; only the actor) | chat `messages`, guestbook `sign` |
| Values that need a check across documents: unique names, rate limits, "one at a time" | actor actions | chat `setName`, `post` |

The rule language cannot express the third row. `{self}` may only be the
last segment of a rule path, so `messages/{self}` means "one document named
after me", not "documents I created". With page writes under a plain
`interact` rule, any participant can edit or delete anyone's message. An
actor action runs as its caller (`ctx.visitor.id`) and writes as the store,
so the author it records is always the real caller.

`write: "self"` binds everyone, administrators included: `slop docs rm`
on such a path answers `write needs self`. So an app whose data is
actor-only must also define its moderation: an action with which a person
removes their own documents and a store admin removes any (check
`ctx.visitor.level === 'admin'` or `'owner'` in the action). The chat app
did not, and its test messages on staging could not be removed.

- **Check:** `slop explain can <store> --path messages/x --op write --subject <who>`
  answers no for every page user; a test that calls `db.write` on that path
  as a participant gets `invalid_argument: this viewer cannot write …`.
- **Answered by:** `capability-db` ("Levels and rules", `{self}`, the `self`
  level), `building-apps` ("Let the actor write what others must not forge").
- **Pitfall:** a `{self}` rule below a prefix rule needs the prefix rule to
  set both `read` and `write`, or `slop app status` reports the app broken
  although the push succeeded.

## 2. Write the manifest

Declare only what the code uses; anything undeclared is `null` in the page.
The chat app's manifest is the whole decision of step 1 in fifteen lines:

```json
{
  "title": "Chat", "type": "chat", "page": "index.html", "actor": "actor.js",
  "capabilities": {
    "db": { "rules": [
      { "path": "room",     "read": "view", "write": "admin" },
      { "path": "people",   "read": "view", "write": "self" },
      { "path": "messages", "read": "view", "write": "self" }
    ] },
    "user": {},
    "agent": {}
  }
}
```

- **Check:** after `slop push`, `slop app status <store>` shows no `broken`.
- **Answered by:** `app-manifest`, `building-apps` ("Choosing capabilities").
- **Pitfall:** `sample` and `agent` also need a policy cell for the
  viewer's audience (step 7). Without it `claude.use('agent')` is `null`,
  which is not an error: show the feature as off.

## 3. Shape the page code

Put the logic in a controller that receives the capabilities and knows
nothing of the DOM, and keep the DOM in a thin view. Rules shared by the
page, the actor and the tests (name and text validation, mention parsing,
the model's context) go in one plain module that works under all three:

```js
// chat.js: loaded by index.html (window.ChatCore), by the actor
// (require('./chat.js')) and by node tests (require('../chat.js')).
(function (root, f) {
  if (typeof module === 'object' && module.exports) module.exports = f();
  else root.ChatCore = f();
})(this, function () { /* cleanName, mentionsLlm, buildContext, … */ });
```

- **Check:** node tests of the controller with fake `db`, `slop` and
  `agent` objects pass (step 8).
- **Answered by:** `page-runtime`; `actors` ("The JavaScript dialect": the
  actor runs on goja, ES2020, no `TextEncoder`).
- **Pitfall:** the page runs in an iframe on the store's sandbox origin;
  browser tests must find the frame first.

## 4. Wire the live data

Subscribe with `onSnapshot` to what other people write, and bound every
list (`orderBy('at', 'desc').limit(200)`). Do not apply snapshots of a
document only you write; write it in order instead.

- **Check:** two browser contexts see each other's writes (step 8).
- **Answered by:** `capability-db`; `building-apps` ("Own your own document").
- **Pitfall:** when the page streams into a shared document (a model answer
  updated every few hundred milliseconds), two calls in flight can commit
  out of order. Chain the updates on one promise
  (`queue = queue.then(() => slop.call('botUpdate', p))`) and have the actor
  refuse any update after the final state.

## 5. Give guests names

A guest is a `vis_…` id tied to a cookie, and `user.me().name` is empty or
"Guest" for guests. If people should choose names, store them yourself
(`people/<id>` written by an actor action that trims, bounds and
de-duplicates them) and resolve names when rendering, so a rename shows on
old messages.

- **Check:** a second person cannot take a name in use; reserved names (the
  bot's) are refused.
- **Answered by:** `capability-user` (what guests have), `access-control`
  ("Guests").
- **Pitfall:** another browser, a private window or cleared cookies is a new
  guest with no name, and, through an invite, takes another use.

## 6. Choose how the model is called

| | `agent` from the page | `sample` from the page | `sample` from an actor action |
| --- | --- | --- | --- |
| History | kept by the server, per session key | none | none |
| Streaming | yes (`onText`) | yes | no: the action gets the whole answer |
| Tools | run in the page | run in the page | run in the actor |
| Who it belongs to | one person in one store | the viewer | the caller |
| Who pays | the viewer | the viewer | the caller (the store, for alarms) |
| Can a participant forge the answer in shared data? | yes: the page writes it | yes | no: the actor writes it |

A bot that everyone in a room sees, built on `agent`, runs in the asking
person's page: that page opens its own session, sends the message with the
room's recent history as `context`, and writes the streamed answer into a
shared document through an actor action that only the asker may call for
that reply. Label such answers with who asked; the server cannot tell the
model's words from the asker's.

- **Check:** with `slop serve --local --llm fake` the session answers
  (`echo: …` in the chat app); `agent.limits()` and a `null` capability are
  shown as a reason, not a crash.
- **Answered by:** `capability-agent` (session rules, `limits()`, testing
  with `--llm fake`), `capability-sample`, `actors` ("sample from an actor"),
  `llm-access`. An agent that acts on the app through tools:
  `agent-workbench` (a guide with code to copy), `agent-api-playbook` (its
  workspace, results, errors and prompt) and `agent-persona-testing`
  (measuring it before people use it).
- **Pitfall:** the fake engine answers in one piece, so it never exercises
  intermediate streaming; test the streaming path with a fake `onText` in
  node, and try a real model on a staging server.

## 7. Set up access

An app lives in an app store; rooms, boards or events are stores that run it;
a mount gives a store an address; grants, policy cells, the llm table and
invitations decide who gets in and who may spend:

```bash
slop store new chat && slop push apps/chat --store chat -m "chat"   # the app
slop store new lobby --app chat --type chat                         # an instance
slop mount set apps.example.com /lobby lobby                        # its address
slop app status lobby                                               # not broken?
slop policy set chat sample @guest on                               # agent/sample for guests
slop llm set @guest on --budget 50000                               # guests may spend
slop invite new lobby --level interact --uses 5 --hours 168 --url https://apps.example.com/lobby
```

- **Check:** `slop explain can lobby interact --subject <who>`;
  `slop invite ls lobby` shows `used`; a browser without the link gets no
  access.
- **Answered by:** `deploying-apps`, `access-control` ("Invitations",
  guests are capped at `interact`), `llm-access`.
- **Pitfalls:** `slop mount set` prints
  `guests cannot read lobby: … grant @guest view to make it public`; for an
  invite-only store that is the intended state, not a to-do. Once an
  invite's uses are all taken, it answers `invite_invalid` to everyone,
  including people it already let in who click it again; they open the page
  without `?k=` (the page offers "Try without it").

## 8. Test in three layers

| Layer | What it proves | How | Runs in `make test` / CI |
| --- | --- | --- | --- |
| node tests | the shared rules and the page controller, with fakes | `node --test apps/<app>/test/<file>.test.js` (a file: a directory argument fails with `Cannot find module`) | **no** |
| Go host test | the manifest, rules, actions, invites and an agent session on a real server in-process | a `Test<App>` in `pkg/host` using `newHarness`, `appDir(t, "<app>")`, `h.push`, `openView(site, live, path, inviteSecret)`, `rpc(g, v, "slop.call", …)`, `h.a.SetLLM(&llm.Fake{})`; model `pkg/host/chat_test.go` | yes |
| browser e2e | the page through the shell, live updates between people, the invite limit | a local `slop serve --local --llm fake --pidfile …`, the CLI logged in with `slop auth login --local admin@example.com`, the step 7 commands, then Playwright with one browser context per guest and `frameLocator('iframe')`; `slop help tutorial-chat-app` step 8 describes the run used for apps/chat | no |

The Go host test's helpers are in `pkg/host/harness_test.go`. These are
the ones an app's test needs; `pkg/host/chat_test.go` uses each of them.

| Helper | What it does |
| --- | --- |
| `h := newHarness(t)` | a server in-process; `h.cfg.Hosts.Live[0]` is the live host, `h.a.SetLLM(&llm.Fake{})` installs the fake model |
| `h.tokenFor(email, scopes...)` | signs the person in and returns a `slp_…` token (default scopes `read`, `write`); `admin@example.com` with `"admin"` added is the platform admin |
| `h.call(tok, verb, args)` | runs a management verb (`store.new`, `mount.set`, `policy.set`, `invite.new`, …); the test fails unless it succeeds |
| `h.fail(tok, verb, args, code)` | runs a verb that must fail with `code`: use it, not `h.call`, for an expected refusal |
| `h.push(tok, map[string]any{"store": id, "files": appDir(t, "<app>")})` | `files.push` of `apps/<app>`, with `ifAt` filled in |
| `g := h.site(live)` | one visitor with its own cookies; make one per guest |
| `openView(g, live, "/path", secret)` | opens the store mounted at the path, with an invite secret or `""`; returns the status and the view (`level`, `caps`) |
| `rpc(g, v, "slop.call", map[string]any{"action": a, "args": x})` | calls an action as that visitor; the reply has `result`, or `error` with its `code` |
| `b := h.browser(); b.signIn(email); signInSite(t, h, g, b, live, "/path")` | makes `g` a signed-in person on the live host instead of a guest |
| `docBody(h, tok, store, path)` | a document's body, `nil` when it is missing |
| `waitFor(t, what, fn)` | polls `fn` for three seconds, then fails the test |

- **Check:** all three pass; the e2e saves screenshots at desktop and phone
  width, and its saved output contains no `slp_…` tokens or `k_…` invite
  secrets.
- **Answered by:** `building-apps` ("Testing": local server, `slop dev`,
  `slop call`, `slop explain can`, Playwright and frames, `--llm fake`),
  `capability-agent` ("Testing with `--llm fake`"), the table above. The
  node layer is documented only by the existing tests (`apps/chat/test`,
  `apps/pinboard/test`, `apps/grove/test`).
- **Pitfalls:** Playwright is not a dependency of the repository; a script
  needs `NODE_PATH` pointing at an installed copy. Do not search for it with
  `find /` (the chat build lost two minutes to a timeout).
- Start and stop a test server by the PID it writes itself, and log people
  in with `--local` (no browser, no approval script):

  ```bash
  D=$(mktemp -d)
  slop serve --local --llm fake --data "$D/data" --admin-email admin@example.com \
    --pidfile "$D/server.pid" > "$D/serve.log" 2>&1 &
  until [ -s "$D/server.pid" ]; do sleep 0.2; done   # the port is bound
  export SLOP_CREDENTIALS="$D/admin.json"             # keep your own login untouched
  slop auth login --local admin@example.com --server http://slop.localhost:18300
  SLOP_CREDENTIALS="$D/bea.json" slop auth login --local bea@example.com \
    --server http://slop.localhost:18300              # a second person: their own file
  # … the step 7 commands, the tests …
  kill "$(cat "$D/server.pid")"                       # the server removes the file as it exits
  ```

  Each person needs their own `SLOP_CREDENTIALS` file: a login replaces the
  file's login for that server. A new email becomes a member (`read`,
  `write`) unless the server has `signup: approval`; then the login fails
  with the `slop people role <usr_…> member` command an admin must run.
- Do not stop a server with `kill $!` or `pkill -f`. After `go run` or a
  wrapper script, `$!` is not the server, and killing it leaves the server
  running; `pkill -f <pattern>` also matches the shell whose command line
  holds the pattern, which dies with exit 143. `--pidfile` holds the
  server's own PID.
- A browser run that opens many guests from one address meets the server's
  `guests_per_hour` (30 new guests per address per hour, `slop help
  server-configuration`): opening a view then answers `429`. Raise it in
  the `--config` file of the test server.

## 9. Write the app's help pages

Two kinds of page, for two readers:

- **The app's own pages**, for the people and agents who use it: markdown
  files in the app's tree (`apps/<app>/docs/*.md`) listed under
  `slop.docs` in `app.json`. They travel with the app's verbs, at the same
  snapshot, and are read with `slop <alias> <store> help`, searched with
  `help --search`, and named in the `--help` of the verbs their `Commands`
  front matter lists. Any app can ship them, also one that does not ship
  with slop. Cover what an agent driving the app from the command line
  needs: an overview that maps tasks to verbs and levels, the data, whole
  command lines with real output, and the errors.
- **slop's page about the app**, for an app that ships with slop: a page
  in `pkg/doc/applications/NN-<app>.md` with `SectionType: Application` and
  the app's name as its slug (`slop help chat`), plus a short
  `apps/<app>/README.md` that points to it. Cover setting it up (the step 7
  commands), who pays, how access and invites behave, what each
  participant can and cannot do (including what a hostile one can still
  do), the data layout, and the tests. `TestEveryPageLoads`
  (`pkg/doc/doc_test.go`) checks that it parses.

- **Check:** `slop push` succeeds (it refuses app pages that do not load);
  `slop <alias> <store> help` lists the pages with no `help:` lines on
  stderr; `go run ./cmd/slop help <app>` prints slop's page;
  `GOWORK=off go test -tags sqlite_fts5 ./pkg/doc/` passes.
- **Answered by:** `app-help-pages`; `apps/pinboard/docs/` (the app's
  pages) and the existing pages `pinboard`, `grove`, `chat`, `tumblr`.

## 10. Deploy

Add the app's steps to `scripts/deploy-apps.sh` (each step safe to repeat),
deploy to the staging server, and try it there with a real model and two
real browsers. Then go through "Before calling it production" in
`building-apps`.

- **Check:** a rerun of the deploy script changes nothing;
  `slop app status` is clean for the app store and every instance.
- **Answered by:** `deploying-apps` ("A repeatable deploy script"),
  `building-apps`.

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `claude.use('agent')` is `null` | not declared, or the `sample` policy cell is off for the viewer's audience | declare it; `slop policy set <app> sample @guest on` |
| `invalid_argument: this viewer cannot write "messages/…"` | the path's rule is above the viewer's level, or `write: "self"` | write through an actor action |
| `slop auth login` prints a code and waits; an approval script times out | a device login waits for an approval in a browser; a scripted approval that fails (a member asking for `admin`, a mangled code) is invisible to the CLI | `slop auth login --local <email>` on a local server: it approves itself and fails at once with the reason |
| `invite_invalid: this invitation has expired, was used up or was revoked` for someone already let in | the link is used up; it refuses everyone | open the page without `?k=`; `slop invite ls` shows `used` |
| A bot answer never finishes ("thinking…") | the asker closed the page; nobody else can fill the reply | treat a reply without updates for a while as interrupted |
| `node --test apps/x/test/` fails with `Cannot find module` | Node treats a directory argument as a module | pass the test file |
| `error: unknown command "store new" for "slop"` | the shell passed `"store new"` as one word (a quoted loop variable) | `slop store new …`, or `bash -c "slop $c"` in a loop |
| `slop docs set` fails `permission_denied: writing … needs self` | only the actor writes that path | `slop call <store> <action> '{…}'` |
| The owner's or an admin's page can write a collection that should change only through actions | the rule is `write: "admin"`, which admins and the owner meet | `write: "self"`: nobody meets it, and the actor writes without rules |
| An element with `hidden` stays visible, or Playwright reports `<div hidden="" …> intercepts pointer events` | a class rule that sets `display` (`.overlay { display: flex }`) overrides the `hidden` attribute | `[hidden] { display: none !important; }` in the page's CSS |

## See Also

- `slop help building-apps` — what runs where, patterns, testing, production checklist
- `slop help tutorial-first-app` — one app from an empty folder to a deployed page
- `slop help capability-db` — documents, rules, `{self}`, limits
- `slop help actors` — actions, `ctx`, `sample` from an actor
- `slop help capability-agent` — sessions, streaming, testing with `--llm fake`
- `slop help access-control` — levels, guests, invitations
- `slop help llm-access` — who may call the model, and budgets
- `slop help deploying-apps` — push, stores, mounts, policy, deploy scripts
- `slop help chat` — the app this playbook was derived from
- `slop help agent-workbench` — building a page with tiles and an agent, from a kit
- `slop help agent-api-playbook` — an agent's `run_js` tool: workspace, results, errors, prompt
- `slop help agent-persona-testing` — measuring an agent with persona runs
