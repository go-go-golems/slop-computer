---
Title: "Tutorial: a chat room with an @llm bot, and how it works"
Slug: "tutorial-chat-app"
Short: "Build apps/chat step by step: data that only an actor writes, live subscriptions, display names for guests, an agent-backed bot that streams into a shared room, three layers of tests, and invite links with a use limit."
Topics:
- apps
- tutorial
- agent
- llm
- invites
Commands:
- store
- push
- mount
- policy
- llm
- invite
- docs
Flags:
- uses
- hours
- budget
IsTopLevel: true
IsTemplate: false
ShowPerDefault: true
SectionType: Tutorial
---
This tutorial walks through **apps/chat**, a chat room where people who
arrive through an invite link choose a display name, talk to each other
live, and ask a model questions by writing `@llm`. The app is short (about
600 lines of JavaScript), but it meets most of the decisions a slop app
makes: who may write which data, how every open page learns about a change,
how a guest gets a name, how a model conversation that belongs to one person
can serve a whole room, how to test all of that, and how to let people in.

Each step explains a decision before it shows code. The code is the app's
real code, shortened where the omitted lines are routine. When you finish
you will be able to change the app, and to make the same decisions in an app
of your own. For deploying the finished app without building it, read
`slop help chat`.

## What you need

- A slop checkout and a server you are a platform admin on. For local work,
  `slop serve --local --llm fake` gives you one with a fake model that
  echoes what it is sent.
- `slop help tutorial-first-app` read once. It introduces the manifest, the
  actor, the page and a store; this tutorial assumes those words.
- Node 20 or later, for the app's own tests.

## How the room works

Four parts take part in every message:

```text
  Bea's page ──post──▶ chat actor ──writes──▶ messages/… ──live──▶ every page
      │                                                               ▲
      └──send(prompt, context)──▶ Bea's agent session                 │
                      ◀──text so far──                                │
      └──botUpdate(text)──▶ chat actor ──updates the bot reply────────┘
```

- **The database** holds the room: one document per person (their name)
  and one per message. Every page subscribes to both, so a write by anyone
  reaches everyone without polling.
- **The actor** is the only writer. Pages ask it to act (`setName`, `post`,
  `botUpdate`), and it writes with the caller's id as the author.
- **The agent session** is a model conversation that the server holds for
  one person in this store. When Bea writes `@llm`, her page sends the
  question to her session and streams the answer into a bot reply in the
  room.
- **The page** renders the room and drives Bea's side of the bot.

The rest of the tutorial builds these parts in the order in which their
decisions depend on each other.

## Step 1: decide who writes what

Start with the data, because the data decides the rest. A chat needs three
kinds of document:

| Path | Content | Who may change it |
| --- | --- | --- |
| `room/meta` | the room's title | an admin |
| `people/<visitor id>` | a person's display name | that person |
| `messages/<id>` | a message, or a bot reply | its author; a bot reply, only the person who asked |

The obvious way to enforce the last two columns is a document rule in
`app.json`, with the page writing directly. slop's rules have a placeholder
for the viewer's own id, `{self}`, and `people/{self}` expresses the second
row exactly: one document per person, at a path named after them.

The third row cannot be expressed. `{self}` may only be the **last** segment
of a rule path, so it matches a document named after the viewer, not a
document the viewer created. A message's path is its own id. A rule cannot
look inside the document and compare `author` with the viewer, so a plain
`{"path": "messages", "write": "interact"}` would let any participant edit
or delete anyone's message from the browser console.

The answer is to let no page write these collections at all and to move
every write into the actor:

- The rule `write: "self"` means that no viewer may write the path; only the
  store's own actor may.
- An actor action receives `ctx.visitor`, the caller as the server
  authenticated them. It writes documents with `ctx.visitor.id` as the
  author, so the page cannot name another author.
- Checks that span documents (a name nobody else has, at most 30 messages a
  minute) are also only possible in an action.

Use this pattern whenever people create many documents in a shared
collection and each may change only their own. `slop help capability-db`
lists the rule forms; `slop help actors` describes actions.

## Step 2: the manifest

```json
{
  "title": "Chat",
  "type": "chat",
  "page": "index.html",
  "actor": "actor.js",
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

- `db` gives the page and the actor the store's documents, with the three
  rules from step 1. Everyone with `view` may read the room.
- `user` gives the page `me()`: the viewer's id and their level on the store.
  The page uses the level to decide whether to show the input box.
- `agent` gives the page model sessions. Declaring it is necessary but not
  enough: the app's policy cell `sample` must be on for the viewer's
  audience, and the viewer must have LLM access with budget left
  (`slop help llm-access`). Step 7 handles each case.

## Step 3: one module for the rules both sides need

The page and the actor both need to clean a name, clean a message, detect
`@llm` and make message ids. If each side has its own copy, they drift: the
page accepts a name the actor refuses, and the person sees a server error
for what should have been a form hint. `chat.js` holds these rules once. The
page loads it with a `<script>` tag, the actor with `require('./chat.js')`,
and the tests with `require('../chat.js')`:

```js
// chat.js (shape)
(function (root, factory) {
  const C = factory();
  if (typeof module === 'object' && module.exports) module.exports = C;
  else root.ChatCore = C;
})(this, function () {
  const LIMITS = { name: 32, text: 2000, botText: 16000, perMinute: 30,
                   contextMessages: 50, contextBytes: 32 * 1024 };
  function cleanName(raw) { /* trim, one line, ≤ 32 chars, not llm/bot/system/admin */ }
  function mentionsLlm(text) { return /(^|[^\w@.])@llm(?![\w-])/i.test(text); }
  function messageId(now) { /* base-36 time, padded to 9, '-', 6 random chars */ }
  return { LIMITS, cleanName, cleanText, mentionsLlm, messageId, buildContext, SYSTEM, … };
});
```

Two of these are worth a second look.

- **`mentionsLlm`** matches `@llm` only as a word. `mail me@llm.org`,
  `@llms` and `@llm-ish` are not mentions; `hey @LLM, what?` is. A loose
  match would spend someone's budget on an email address.
- **`messageId`** puts the time first, in base 36 and padded to a fixed
  width, so sorting ids sorts messages by time: `0mx4159ba-nnudw1`. The
  random tail keeps two messages in the same millisecond apart.

## Step 4: the actor's three actions

```js
// actor.js (abridged)
const db = use('db');
const C = require('./chat.js');

function needId(ctx) {
  if (!ctx.visitor.id) ctx.fail('permission_denied', 'open the room through its link to get an id');
  return ctx.visitor.id;
}

defineActor({ actions: {
  setName: { requires: 'interact', run(ctx, a) {
    const id = needId(ctx);
    const n = C.cleanName(a && a.name);
    if (n.error) ctx.fail('invalid_argument', n.error);
    const taken = db.collection('people').where('key', '==', n.key).limit(2).get()
      .docs.some((d) => d.id !== id);
    if (taken) ctx.fail('conflict', '"' + n.name + '" is taken: pick another name');
    db.doc('people/' + id).set({ name: n.name, key: n.key, since: …, at: ctx.now });
    return { name: n.name };
  } },

  post: { requires: 'interact', run(ctx, a) {
    const id = needId(ctx);
    // needs a name; text cleaned; at most 30 messages a minute;
    // refuses run_active while this person's last bot reply is in flight
    const mid = C.messageId(ctx.now);
    db.doc('messages/' + mid).set({ kind: 'person', author: id, name: me.name, text: t.text, at: ctx.now });
    let bot = null;
    if (wantBot) {
      bot = C.messageId(ctx.now + 1);
      db.doc('messages/' + bot).set({ kind: 'llm', author: id, askedBy: id, name: me.name,
        replyTo: mid, text: '', status: 'pending', at: ctx.now + 1, updatedAt: ctx.now });
    }
    return { id: mid, bot };
  } },

  botUpdate: { requires: 'interact', run(ctx, a) {
    const id = needId(ctx);
    const m = /* the reply a.id */;
    if (m.kind !== 'llm' || m.askedBy !== id) ctx.fail('permission_denied', 'only the person who asked fills in this reply');
    if (m.status === 'done' || m.status === 'failed') ctx.fail('conflict', 'this reply is finished');
    db.doc('messages/' + a.id).update({ status: a.status, text: a.text, updatedAt: ctx.now });
    return { status: a.status };
  } },
} });
```

Read the actions for what they make impossible, not only for what they do:

- **Every author is `ctx.visitor.id`.** No argument names an author, so no
  page can write as someone else.
- **`setName` keeps names unique** by a lower-cased `key`, and `cleanName`
  refuses `llm`, `bot`, `system` and `admin`, so nobody can appear as the
  bot.
- **`post` creates the bot reply.** The reply exists, with `askedBy` fixed
  and `status: 'pending'`, in the same commit as the question. Every page
  shows "thinking…" immediately, and the asker's page can only fill in a
  reply that the server created for them.
- **`botUpdate` stops at the finish.** Once a reply is `done` or `failed`,
  further updates are refused with `conflict`.

`requires: 'interact'` keeps viewers who only have `view` out of all three
actions.

## Step 5: the page, and live data

All of the page's logic is in one function, `createRoom(deps)`, that takes
the capabilities as arguments and touches no DOM. The DOM code only renders
its state. This split is what makes the tests in step 8 possible: they call
`createRoom` with fake capabilities.

```js
// app.js (abridged)
function createRoom({ db, user, slop, agent }) {
  const s = { me: {}, myName: '', names: {}, messages: [], botReason: '…', botBusy: false };

  async function start() {
    const me = user ? await user.me() : null;
    if (me) s.me = { id: me.id, level: me.level || 'view' };
    db.collection('people').onSnapshot((snap) => {
      s.names = Object.fromEntries(snap.docs.map((d) => [d.id, d.data().name]));
      s.myName = s.names[s.me.id] || '';
      changed();
    });
    db.collection('messages').orderBy('at', 'desc').limit(200).onSnapshot((snap) => {
      s.messages = snap.docs.map((d) => ({ id: d.id, ...d.data() })).reverse();
      changed();
    });
    const limits = agent ? await agent.limits().catch(() => null) : null;
    s.botReason = C.unavailableReason(agent, limits);   // '' when the bot can answer
    changed();
  }
  …
}

// boot: ask for the capabilities, then build the room
const [db, user, slop, agent] = await Promise.all(
  ['db', 'user', 'slop', 'agent'].map((n) => window.claude.use(n)));
const room = createRoom({ db, user, slop, agent });
```

- **`onSnapshot` is the whole of "live".** The server pushes every change to
  a subscribed query. When the actor writes a message for Bea, Cy's page
  receives it through its own subscription; nothing calls Cy's page
  directly.
- **The page shows the newest 200 messages** (`orderBy('at', 'desc')`
  with `limit(200)`, then reversed for display).
- **`claude.use('agent')` may be `null`.** The rest of the room still
  works; step 7 explains what the page says instead.

The page renders names and messages with text nodes, never `innerHTML`,
because both are other people's input.

## Step 6: names for guests

People who arrive through an invite are **guests**: they get an id
(`vis_…`, kept in a browser cookie) but no name. `user.me()` returns an
empty name for guests, so the chat keeps its own names in `people/<id>`.

- On the first visit, the page sees no `people` document for `s.me.id` and
  opens a dialog: "What should people call you?". It calls
  `slop.call('setName', {name})`.
- The header shows the name as a chip; clicking it opens the same dialog.
- Messages store the name at the time of writing, but the page shows each
  author's **current** name from `s.names`. When Cy renames herself Cyrus,
  her old messages show "Cyrus" in everyone's view.

Because a guest is a cookie, the same person in another browser or a
private window is a different guest with a different name.

## Step 7: the @llm bot

### Why the bot runs in the asker's page

An `agent` session belongs to **one person in one store**: nobody else can
read it or send to it, and the person whose page sends pays for every model
round. There is no session that belongs to the room. So the bot cannot be a
participant that the server runs on its own; it has to run in the page of
the person who addressed it, with that person's session and budget.

That raises two problems, and the design answers both.

- **The session does not know the room.** Bea's session holds only Bea's
  earlier questions. Each question therefore carries the room's recent
  transcript as `context`.
- **Only Bea sees her session's answer.** Her page writes the answer into
  the room, into the reply that `post` created, so everyone sees it.

### The code

```js
// app.js, createRoom (abridged)
async function send(raw) {
  const t = C.cleanText(raw);
  const mention = C.mentionsLlm(t.text);
  const bot = mention && !s.botReason;                     // ask only if the bot can answer
  const r = await slop.call('post', { text: t.text, bot });
  if (mention && !bot) notice('@llm: ' + s.botReason + '. Your message was posted without asking the bot.', true);
  if (r.bot) ask(r.bot, r.id, t.text);                     // not awaited: the answer streams in
  return r;
}

let queue = Promise.resolve();
function update(p) {                                       // botUpdate calls, one after another
  queue = queue.then(() => slop.call('botUpdate', p)).catch(ignoreConflict);
  return queue;
}

async function ask(botId, msgId, text) {
  const stream = C.throttle((t) => update({ id: botId, status: 'streaming', text: t }), 400);
  try {
    session = session || await agent.open('chat:room:default', { title: 'Chat room', system: C.SYSTEM });
    const context = C.buildContext(s.messages, s.names, { skip: [msgId, botId] });
    const r = await session.send(C.promptFor(s.myName, text), {
      context,
      onText: ({ text }) => stream.push(text),
    });
    stream.cancel();
    await update({ id: botId, status: 'done', text: r.text, truncated: !!r.truncated });
  } catch (e) {
    stream.cancel();
    await update({ id: botId, status: 'failed', text: e.text || '', error: C.explainError(e) });
  }
}
```

What each part is for:

- **The session key** `chat:room:default` is the same for every person;
  because sessions are per person, each person still gets their own session
  under it.
- **The prompt** starts with the asker's name (`"Bea: @llm hello"`). The
  system prompt tells the model it is "llm", a participant who answers the
  person who addressed it, and that the transcript after the message is
  context.
- **`buildContext`** writes the last 50 messages, at most 32 KiB, oldest
  first, one line each with the author's current name and the time:

  ```text
  The chat room so far (oldest first, times UTC):
  [12:05] Bea: hi all
  [12:06] Cy: @llm what is 2+2?
  [12:06] llm (answering Cy): 4
  ```

- **The throttle** writes the answer so far into the room at most every
  400 ms. Writing on every streamed token would make one action call per
  token.
- **The queue** runs `botUpdate` calls one after another. Without it, a
  slow "streaming" update could reach the server after "done" and replace
  the final text with an older one; with it, "done" is always last, and the
  actor refuses anything later with `conflict`.

### When the bot cannot answer

`C.unavailableReason(agent, limits)` turns the capability and its limits
into a sentence, and the page posts the message without asking the bot:

| Condition | What the person reads |
| --- | --- |
| `claude.use('agent')` is `null` | "the bot is not available to you here (the app's LLM policy is off for your audience, or you are not admitted)" |
| `limits().available === false` | "the server has no model configured" |
| `limits().allowed === false` | "you have no LLM access on this server" |
| `limits().remaining === 0` | "your LLM budget for this month is used up" |

A failure during a run (for example `quota_exceeded` mid-answer) marks the
reply `failed` with the same kind of sentence. If the asker closes the page
while an answer streams, nothing will finish the reply. The page therefore
shows a reply that is unfinished and has not been updated for 90 seconds as
"interrupted (the asker left the page)", and re-renders every 15 seconds so
that this happens without a write.

## Step 8: test it in three layers

Each layer catches what the one before cannot.

**Node tests** (`apps/chat/test/chat.test.js`, 15 tests) check `chat.js`
and drive `createRoom` with fake `db`, `user`, `slop` and `agent` objects
and a fake clock: names and texts, `@llm` detection, ids, the context, the
throttle, the order of `botUpdate` calls, the unavailable-bot notice, and
the "interrupted" rendering.

```bash
node --test apps/chat/test/chat.test.js     # give the file; a directory fails on some Node versions
```

**A host test** (`pkg/host/chat_test.go`, `TestChatApp`) runs the real
server in the test process with the fake model. It pushes the app, creates
a store, turns on the policy and LLM access for `@guest`, makes an invite
with two uses, and opens it as two guests. It then checks what only a
server can show: the invite's limit, unique names, that a page writing
`messages` directly is refused, that only the asker may fill a reply, and
that an invited guest can run an agent session.

```bash
GOWORK=off go test -tags sqlite_fts5 -run TestChatApp ./pkg/host
```

**An end-to-end run** in two browsers shows what neither can: that a
message appears in the other person's view. The run used for this app
(`ttmp/…SLOP3-030…/scripts/01-local-e2e/`) starts `slop serve --local
--llm fake`, logs a CLI in as admin, sets the room up with a `--uses 2`
invite, and drives two Playwright browser contexts. In that run Bea's
`@llm hello` showed "thinking…" in Cy's view 21 ms after sending, the fake
answer reached both views at 137 ms, and a third browser was refused.

## Step 9: put it on a server and let people in

```bash
slop store new chat && slop push apps/chat --store chat     # the app's code
slop store new lobby --app chat --type chat                 # one room
slop mount set <live host> /lobby lobby                     # its address
slop policy set chat sample @guest on                       # the app may use the model for guests
slop llm set @guest on --budget 50000                       # each guest may spend 50,000 tokens a month
slop docs set lobby room/meta --data '{"title":"Lobby"}'    # optional title
slop invite new lobby --level interact --uses 5 --hours 168 --url https://<live host>/lobby
```

`mount set` notes that guests cannot read the room without a grant. That is
the point: the invite is the grant. The last command prints the link once.

- **`--uses 5` counts people, not visits.** Reopening the link uses
  nothing while uses remain. Once all five are taken, the link also refuses
  the people it admitted; they still get in through their grant (the
  "Try without it" button on the refusal).
- **A guest is a browser cookie,** so another browser or a private window
  takes another use.
- **`slop invite rm <inv_…>`** revokes the link and the grants it gave.
- **`llm set @guest on`** applies to every guest on the server, but only in
  apps whose `sample` cell is on for `@guest`.

## Step 10 (exercise): moderation

Because `messages` is `write: "self"`, nobody but the actor can remove a
message, and that includes platform admins: `slop docs rm lobby
messages/…` answers `write needs self`. The app as shipped has no way to
remove anything. Add an action:

```js
remove: { requires: 'interact', run(ctx, a) {
  const id = needId(ctx);
  const s = db.doc('messages/' + a.id).get();
  if (!s.exists) ctx.fail('not_found', 'no such message');
  const m = s.data();
  const mine = m.author === id;
  const admin = ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner';
  if (!mine && !admin) ctx.fail('permission_denied', 'you can remove only your own messages');
  db.doc('messages/' + a.id).delete();
  return { removed: a.id };
} },
```

Then add a remove button to a person's own messages in the page, a node
test for the button, and a case in the host test where Cy fails to remove
Bea's message and the store's owner succeeds. From the CLI, an owner calls
it with `slop call lobby remove '{"id":"0mx4159ba-nnudw1"}'`.

## What the design costs

The actor guarantees authorship, but the bot runs in a person's page, so
the server cannot tell the model's words from that person's:

- **A person can write any text into a bot reply they asked for.** Every
  reply shows "asked by <name>", so the text is attributed to them.
- **A person can leave their reply unfinished;** it shows "interrupted"
  after 90 seconds.
- **Nothing prunes the room.** A store holds at most 25,000 documents.

A bot that the server runs for the store, with its own history and budget,
would remove the first two; slop does not have one yet.

## What you built

- Data that only an actor writes, because the rule language cannot express
  "documents I created" (step 1).
- One module of rules shared by page, actor and tests (step 3).
- Live views from database subscriptions, with no polling (step 5).
- Names for guests, kept by the app (step 6).
- A model conversation that belongs to one person, serving a room through
  context and a shared reply document (step 7).
- Tests at three layers, and a deployment behind a use-limited invite
  (steps 8 and 9).

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `@llm` posts with "the bot is not available to you here" | The `sample` cell is off for the viewer's audience | `slop policy set chat sample @guest on` (or `@member`); check `slop policy ls chat` |
| "you have no LLM access on this server" | No `llm` row covers the viewer | `slop llm set @guest on --budget 50000`; check `slop llm ls` |
| "the server has no model configured" | The server runs without a backend | Start it with `--llm pi` (or `--llm fake` locally) |
| `permission_denied: writing … needs self` from the page or `slop docs set` | The path is actor-only | Call the action: `slop.call('post', …)` in the page, `slop call lobby post '{"text":"hi"}'` from the CLI |
| `conflict: "Bea" is taken` | Names are unique in the room, ignoring case | Pick another name |
| `run_active: your previous question is still being answered` | One question per person at a time | Wait for the reply, or reload after 90 s |
| The invite says it expired, was used up or was revoked | All uses are taken, or `--hours` passed, or it was removed | `slop invite ls lobby`; make a new one; admitted people use "Try without it" |
| A bot reply shows "interrupted" | The asker closed the page while it streamed | Ask again |
| `node --test apps/chat/test/` fails with "Cannot find module" | That Node version wants files | `node --test apps/chat/test/chat.test.js` |

## See Also

- `slop help chat` — deploying and running the chat app
- `slop help tutorial-first-app` — the manifest, actor, page and store, from an empty folder
- `slop help capability-db` — documents, rules, `{self}`, subscriptions
- `slop help actors` — actions, `ctx.visitor`, `ctx.fail`
- `slop help capability-agent` — sessions, `send`, `context`, `onText`, limits
- `slop help llm-access` — the `llm` table, budgets, the `sample` policy cell
- `slop help access-control` — levels, guests, invites
