---
Title: 'From guest to account: the claim and an app hook for it, an intern''s guide'
Ticket: SLOP3-039
Status: active
Topics:
    - slop
    - identity
    - apps
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/apps/chat/actor.js
      Note: the chat room's data keyed by visitor id
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/pkg/actor/manager.go
      Note: reactors (onCommit, react, selects), the proposed carrier
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/pkg/doors/pages/live.go
      Note: 'siteLogin, siteCallback and siteMe: how a session records its former guest'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/pkg/doors/pages/siteinvites.go
      Note: claimable and siteClaim, the claim today
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-038/pkg/identity/guests.go
      Note: MoveGrants and SettleClaim
ExternalSources: []
Summary: 'Intern guide: guests, invites, sessions and the existing claim (grants and private documents move when a guest signs in and keeps what they did), what it leaves behind (data apps keep under the guest''s id), and a claim change delivered to apps'' reactors so they can move their own data.'
LastUpdated: 2026-12-05T18:53:28.320843609-05:00
WhatFor: Understanding how a guest becomes an account in slop, and implementing the app hook for claims.
WhenToUse: Before changing siteClaim, the claim offer, actor activation or reactors, or writing an app that stores data under a visitor id.
---

# From guest to account: the claim and an app hook for it

This guide is about one situation. Someone opens an invite link to a slop app, such as the chat room with its `@llm` bot, without an account. slop makes them a **guest**, and they chat, set a name and ask the bot questions. Later they sign in, or register, because they want to come back as themselves. What happens to what they did as a guest?

Part of the answer already exists: slop has a **claim**. When a guest signs in, the page asks "Keep what you did as a guest?", and keeping it moves the guest's access and copies its private documents into the account. The part that does not exist is everything an app stores under the guest's id: the chat room's name for that person, and the authorship of their messages. This guide teaches the parts of slop involved (chapters 1 to 3), shows exactly what the claim moves today and what it leaves behind (chapter 4), and designs a small extension that lets an app move its own data when a claim happens (chapters 5 to 8).

The inspected revision is `main` at `b4144701`. Nothing in chapters 5 to 8 is implemented.

## 1. People in slop: users, guests and sessions

### 1.1 Users and guests

slop has two kinds of person. A **user** has an account: an email, a role (`member`, `admin`, `pending` or `disabled`) and an id that starts with `usr_`. A user signs in through the main host's sign-in page, which is OIDC on a real server or a simple email form on a local one (`slop serve --local`). Registering is the same step. Signing in with an email slop has not seen creates the user, who becomes a `member` under the default `signup: open`, or `pending` under `signup: approval`.

A **guest** is a person without an account. slop creates one when a browser without a session opens something public or an invite link. A guest's id starts with `vis_`, and the guest exists only as long as its browser keeps the session cookie. Guests are limited in two ways:

- one network address may create at most 30 guests an hour (`guests_per_hour`, `pkg/identity/guests.go`);
- a guest unseen for 90 days is deleted with its grants and private documents (`GuestCutoff`, `SweepGuests` in `pkg/kernel/guests.go`).

A guest's level on any store is capped at `interact`: a guest can use an app but never administer it.

### 1.2 Sessions and the live host

A slop server answers on several hosts. The **main host** (`slop.example.com`) has the sign-in pages and the API. The **live host** (`apps.example.com`) serves apps: a store mounted at a path, `/lobby` for example, opens there. The two hosts have separate cookies, so a person signed in on the main host is not automatically signed in on the live host.

A **session** is the record behind a browser's cookie on one host (the `sessions` table in `system.db`, written by `CreateSession`, `pkg/identity/sessions.go:43`). A session belongs to one person, a user or a guest. Besides that person, it can record a second id, `from_guest`: the guest this browser was before its person signed in. Section 3 shows where that column is written and what reads it.

### 1.3 The page shell

An app does not run directly on the live host's page. The live host serves a small **shell** (`pkg/doors/pages/assets/shell.js`), which shows who you are in its top bar ("Guest" and a **Sign in** link, or your name), asks the server for a **view** of the store (`POST /_site/views`), and frames the app's page from the view's sandbox origin. The shell also asks `GET /_site/me` who is signed in (`siteMe`, `pkg/doors/pages/live.go:224`). Its answer is what triggers the claim question in section 3.

## 2. Stores, grants, invites and model access

### 2.1 Grants and invites

Everything an app holds lives in a **store**. Who may do what on a store is decided by **grants**: a row `(store, subject, level, via)` in `system.db`'s `grants` table. The subject is a person (`usr_…` or `vis_…`) or an audience group (`@guest`, `@member`, …), and the level is one of `view`, `interact`, `admin` and `owner`.

An **invite** is a secret link that grants a level to whoever opens it. `slop invite new lobby --level interact --uses 5 --hours 168` makes one; a person opening it gets a grant of `interact` on `lobby` in their own name, with `via` naming the invite (`RedeemInvite`, `pkg/registry/invites.go:120`). A guest who opens the link therefore holds a grant like this:

```text
grants: (store: lobby, subject: vis_6a1f…, level: interact, via: inv_…)   via is the invite's id
```

Once an invite's uses are spent it refuses everyone, including people it already let in, who keep their grant. A grant is also what makes a store one of a guest's **places**: `GuestPlaces` (`pkg/kernel/guests.go`) returns the stores granted to the guest plus every store granted to `@guest` (public ones).

### 2.2 Model access for guests

The chat room's bot uses the model through the page's `agent` capability. Whether a person may spend model calls in an app is decided in two places. The app's **policy cell** `sample` must be on for the person's audience (`slop policy set chat sample @guest on`). The person must also have **LLM access** with a budget (`slop llm set @guest on --budget 50000`). Both are set per **audience**, the group a person is in by role: `@guest` for guests, `@member`, `@subscriber` and `@admin` for users. Groups nest: a cell or a budget row for `@guest` reaches members, subscribers and admins as well (`Governance.Policy`, `pkg/policy/policy.go:43`; `GroupsOf`, `pkg/sysdb/records.go:115`). So a guest who signs in keeps model access under the chat demo's settings: the `@guest` row applies to the account too. Model usage is counted per person and per month, so what the guest spent stays with the guest's id, and the account's usage starts from its own.

## 3. Apps: actors, their data, and reactors

### 3.1 The actor and its data

An app with server-side logic has an **actor**: `actor.js`, which calls `defineActor({...})` with its handlers (`pkg/doc/topics/40-actors.md`, "The module shape"):

```js
defineActor({
  setup(ctx) { … },                 // once per new app version
  actions: { post: { requires: 'interact', run(ctx, args) { … } } },
  every:   { … },                   // recurring alarms
  alarms:  { … },                   // one-shot alarms
  on:      { 'doc:items/*'(ctx, commit) { … } },   // reactors
  http:    { … },                   // routes
});
```

An **action** runs when a page calls it (`slop.call('post', {text})`), as the caller: `ctx.visitor.id` is the person's id, `usr_…` or `vis_…`, and the page cannot forge it. Apps use that id to attribute data. The chat room (`apps/chat/actor.js`) stores:

```text
people/vis_6a1f…      {name: "Bea", key: "bea", since, at}       the name this person chose
messages/m…           {kind: "person", author: "vis_6a1f…", name: "Bea", text, at}
messages/b…           {kind: "llm", author: "vis_6a1f…", askedBy: "vis_6a1f…", replyTo, text, status, …}
```

The person's id is part of the data model. `people/<id>` is how `setName` finds your name and enforces unique names, and a message's `author` decides whose it is. Nothing in slop knows what these documents mean, so nothing in slop can move them.

### 3.2 Commits and reactors

Every change to a store is a **commit**: a numbered record of one transaction (`store.Commit`, `pkg/store/turn.go:38`) with its principal (who acted), a `via` label (how the change arrived) and a list of **changes** (`store.Change`, `:24`): `{kind, key, op}` where `kind` is `doc`, `file`, `table`, `ref`, `snapshot`, `schema` or `meta`. A guest's message, for example (illustrative values):

```json
{"store": "lobby", "rev": 812, "principal": "vis_6a1f…", "via": "…",
 "changes": [{"kind": "doc", "key": "messages/mx50…", "op": "set"}]}
```

A **reactor** is an actor handler that runs after commits. It is keyed by a selector, `kind:pattern`, under `on`:

```js
on: { 'doc:items/*'(ctx, commit) { db.doc('meta/stats').set({ n: db.collection('items').get().size }); } }
```

Three properties of reactors matter for this design (`onCommit` and `react`, `pkg/actor/manager.go:864`, `:905`; `selects`, `:960`):

- **Exactly once.** A reactor keeps a cursor, the last commit it has seen, and moves it in the same transaction as its own writes. If the handler throws, nothing it wrote and no cursor move is committed, and the commits are delivered again on the next run.
- **Selector by change kind.** `selects(sel, commit)` splits the selector at `:` and matches the commit's changes of that kind against the pattern; an empty pattern matches every change of the kind. A reactor keyed `claim` would therefore match a commit with any change of kind `claim`, with no change to `selects`.
- **The store acts.** A reactor runs as the store itself: `ctx.visitor` is `{id: "store:<id>", audience: "store", level: "owner"}`, `ctx.visitor.cause` names the principal of the commit that woke it, and its writes skip the document rules, as any actor's do.

A related mechanism, `system:` reactors (`pkg/actor/sysreact.go`), follow the server-wide system log instead of the store's. Only apps trusted with the `system` module may use them, because that log describes every store.

## 4. What happens today when a guest signs in

### 4.1 The sequence

```mermaid
sequenceDiagram
  participant B as browser (guest vis_6a1f)
  participant L as live host
  participant M as main host
  participant DB as system.db
  B->>L: GET /_site/login?return=/lobby  (the shell's "Sign in")
  Note over L: siteLogin: state cookie = (state, guest id vis_6a1f)
  L-->>B: 303 to M /auth/handoff?host&return&state
  B->>M: sign in or register (OIDC or the local form)
  M->>DB: CreateHandoff(person usr_91c2, host, state)
  M-->>B: 303 to L /_site/callback?code=…
  B->>L: GET /_site/callback?code
  Note over L: siteCallback: TakeHandoff, check state,<br/>fromGuest = vis_6a1f from the state cookie
  L->>DB: CreateSession(usr_91c2, host, from_guest = vis_6a1f)
  L-->>B: new session cookie (the account), back to /lobby
  B->>L: GET /_site/me
  L-->>B: {kind: user, …, claim: {docs: 2, grants: 1, places: 1}}
  Note over B: shell: "Keep what you did as a guest?"
  B->>L: POST /_site/claim {keep: true}
```

The pieces, in the order they run:

1. **`siteLogin`** (`pkg/doors/pages/live.go:356`). If the browser's current site principal is a guest, it records the guest's id in a short-lived state cookie together with a random state value, then redirects to the main host's handoff.
2. **`handoff`** (`:369`), on the main host, signs the person in (or sends them to `/auth/login`, where registering happens) and creates a one-time code for the live host.
3. **`siteCallback`** (`:393`) takes the code, checks the state against the cookie, reads the guest id from it, and creates the account's session with `from_guest` set (`CreateSession`, `:407`).
4. **`siteMe`** (`:224`) returns, for a signed-in user whose session has `from_guest`, what the guest left behind (`claimable`, `pkg/doors/pages/siteinvites.go:88`): counts of private documents, grants and places. When there is nothing, it settles the offer at once.
5. **The shell** (`offer`, `shell.js:261`) asks once: "Before you signed in, you used this site as a guest: 2 of your own entries, access to 1 thing. Keep it in your account?" with **Keep it** and **Leave it**, and posts the answer to `/_site/claim`.

### 4.2 What "Keep it" does

`siteClaim` (`pkg/doors/pages/siteinvites.go:118`), with `keep: true`:

1. **Private documents.** It looks for the guest's private documents in each of its places (`PrivateDocs`), and for each store where it finds some, in one transaction per store, copies every live document under `data/users/<guest>/` to the same path under `data/users/<user>/`, skipping a path the user already has, at most 2,000 in all (`claimDocsAtMost`). The transaction runs as the user (`K.Permit(ctx, p.Through("claim"), id)`), so the commit names the user as principal and `claim` in its via label.
2. **Grants.** `MoveGrants` (`pkg/identity/guests.go:87`) gives the user every grant the guest held where the user holds less on that store, keeping the issuer, deletes the guest's grants, records `claimed …'s interact on lobby` in the system log, and marks the guest `claimed_by` the user. The invite's grant is now the user's, so the room stays open to them even if the invite is used up.
3. **Views.** `reviewViews` re-evaluates open views of the stores touched.
4. **Settle.** `SettleClaim` clears `from_guest` from the session, so the question is not asked again.

"Leave it" only settles. The guest then remains, unused, until the 90-day sweep deletes it.

### 4.3 What it leaves behind

| Kept | Not kept |
| --- | --- |
| grants, including an invite's | data an app stores under the guest's id: chat's `people/vis_…` and `messages.author` |
| private documents under `data/users/<guest>/` | agent conversations: pinocchio sessions are owned by the person's id (`pkg/doors/pages/agent/agent.go:218`) |
| | model usage this month, counted per person |

For the chat room, the gap is visible at once. After signing in, the person has no name in the room, because `people/usr_91c2` does not exist. When they choose "Bea" again, `setName` refuses it with `conflict`: "Bea" is taken, by their own former guest. And if the app let people edit or remove their own messages, the old ones would not be theirs. The existing claim cannot fix this, because only the app knows which of its documents name a person.

Two limits of today's claim apply to every design below. It happens only in the browser that was the guest: signing in on another device has no `from_guest`. And none of it is described in `slop help` yet.

## 5. Design: tell the app

### 5.1 The idea

When a person keeps what they did as a guest, slop already writes one transaction per store as the user. The extension adds one more change to that transaction, in the stores whose app asked for it: a change of a new kind, `claim`, whose key is the guest's id. The app's actor receives it the way it receives any other change, through a reactor:

```js
defineActor({
  …,
  on: {
    claim(ctx, commit) {
      for (const ch of commit.changes) {
        if (ch.kind !== 'claim') continue;
        const from = ch.key, to = commit.principal;   // vis_6a1f…, usr_91c2…
        // move whatever this app keeps under `from` to `to`
      }
    },
  },
});
```

slop moves what it owns, grants and private documents, and the app moves what it owns. Section 5.2 records the precedents this builds on; section 5.3 the decisions.

### 5.2 Precedents

| Concern | Nearest existing code | What it does |
| --- | --- | --- |
| deliver a store's changes to its app durably | reactors: `onCommit`, `react`, `selects` (`pkg/actor/manager.go:864`, `:905`, `:960`) | exactly once per reactor, cursor moved with the handler's writes, selectors `kind:pattern` |
| a change only the platform writes | `Turn.SetMeta` records `{kind: meta}` (`pkg/store/turn.go:292`) | pages and actors cannot write store metadata |
| act as the user during a claim | `K.Permit(ctx, p.Through("claim"), id)` (`siteinvites.go:148`) | the commit's principal is the user, its via label ends in `claim` |
| record what activation learned about an actor | activation records `every` alarms and starts reactor cursors (`40-actors.md`, activation step 4) | done in the activation transaction |
| the guest-to-user link in the system log | `MoveGrants` logs op `claim` with the guest as `before` (`guests.go:87`) | visible only to `system:` reactors, which ordinary apps may not use |
| the stores a guest may have used | `GuestPlaces` (`pkg/kernel/guests.go`) | its grants' stores and every `@guest` store |

### 5.3 Decisions

**D1. The carrier is a `claim` change in the store's own log, delivered by reactors.**
The claim's per-store transaction records `Change{Kind: "claim", Key: <guest id>, Op: "claim"}` beside its document copies. A reactor keyed `claim` receives the commit, with `commit.principal` the user and the change's `key` the guest.

| Alternative | Why not |
| --- | --- |
| a new event kind pushed straight to the actor | not durable: an actor that is down or throws loses it; reactors already retry through their cursor |
| a `system:claim` reactor | needs the `system` module's trust, and the system log describes every store |
| a page action the app calls after sign-in (`slop.call('adopt', {from})`) | forgeable: any page could claim any guest's data; only the server knows which guest this browser was |

**D2. Only stores whose app declares a claim reactor get the change, among the guest's places.**
When an app version activates, slop already loads `actor.js` in one transaction. It then also records whether any key of `on` selects `claim`, as the store metadata `claims` (`"1"`, or empty). **Store metadata** is a store's key/value settings, such as its type and the app it runs: a `_meta` table that only slop writes (`Turn.SetMeta`, `pkg/store/turn.go:292`; `Turn.Meta` reads it). At claim time, the stores that receive the change are the guest's places (`GuestPlaces`: its grants' stores and the `@guest` stores) whose `claims` metadata is set. `siteClaim` already opens each of those stores to look for private documents, so reading one metadata key adds no store opening.

The simplest alternative, delivering to every place, writes a commit into public stores whose app ignores claims. A manifest flag (`slop.claims: true`) would be a second declaration of the same thing, and the two could disagree.

**D3. The handler runs as the store, with the account as the cause.**
It is a reactor: `ctx.visitor` is the store, `ctx.visitor.cause` and `commit.principal` are the user, and its writes skip the document rules. That is what moving someone's data needs. The data is the app's, and the claim was the person's decision.

**D4. Each store sees a guest's claim at most once.**
The claim transaction also sets the store metadata `claim:<guest>` to the user's id, and skips the change if that key exists. Without it, a claim that failed halfway (the request errs after some stores were written) and is retried would deliver the claim twice to the stores already done. Handlers should still be idempotent, as every reactor should, but the platform does not rely on it.

**D5. Nothing happens on "Leave it".**
The claim change links a guest's id to an account in the app's data. That link is created only when the person chooses **Keep it**.

**D6. What stays out of the first release.**

- **Agent conversations.** They live in pinocchio's sessions store, owned by the person's id; moving them is a change to that service's API.
- **Model usage.** It stays with the guest's id, which is who spent it; the account has its own budget.
- **Narrowing `@guest` places to the stores where the guest acted.** Without an index on who made a store's commits, finding them means scanning each store's log; D2's filter keeps the cost to the apps that ask.

## 6. Interfaces

### 6.1 For app authors

```js
on: {
  claim(ctx, commit) { … }
}
```

- `commit.principal`: the account (`usr_…`).
- `commit.changes`: includes one or more `{kind: "claim", key: "vis_…", op: "claim"}`. The same commit may also carry `doc` changes, the private documents slop copied for this person in this store.
- `ctx.visitor`: the store (`store:<id>`, `owner`); `ctx.visitor.cause`: the account.
- The handler runs once per store and guest, in a transaction; if it throws, it runs again on the next delivery.

The chat room's handler, using the `db` module as `apps/chat/actor.js` does:

```js
on: {
  claim(ctx, commit) {
    for (const ch of commit.changes) {
      if (ch.kind !== 'claim') continue;
      const from = ch.key, to = commit.principal;
      const was = db.doc('people/' + from).get();
      if (was.exists) {
        // Keep the account's own name in this room if it already has one.
        if (!db.doc('people/' + to).get().exists) db.doc('people/' + to).set(was.data());
        db.doc('people/' + from).delete();                 // frees the name for nobody else to collide with
      }
      for (const m of db.collection('messages').where('author', '==', from).get().docs) db.doc('messages/' + m.id).update({ author: to });
      for (const m of db.collection('messages').where('askedBy', '==', from).get().docs) db.doc('messages/' + m.id).update({ askedBy: to });
    }
  },
},
```

After it runs, the person's name is theirs again, `setName("Bea")` is not a conflict, and their old messages are theirs.

### 6.2 In slop

| File | Change |
| --- | --- |
| `pkg/store/turn.go` | `func (t *Turn) RecordClaim(guest string)`: appends `Change{Kind: "claim", Key: guest, Op: "claim"}`. Kernel only: the `db` module has no way to reach it. |
| `pkg/actor` (activation) | after `setup`, `SetMeta("claims", "1")` when a key of `on` selects `claim` (`selects(name, Commit{Changes: []Change{{Kind: "claim"}}})`), otherwise `SetMeta("claims", "")`. |
| `pkg/doors/pages/siteinvites.go` | `siteClaim`: for each place, one transaction that copies private documents (as now) and, when the store's `claims` metadata is set and `claim:<guest>` is not, records the claim change and sets `claim:<guest>`. |
| `pkg/doc/topics/40-actors.md`, `03-access-control.md`, `applications/03-chat.md` | the `claim` reactor; the claim itself (it is not in `slop help` today); chat's handler. |
| `apps/chat/actor.js` | the handler of section 6.1. |

## 7. Pseudocode

### 7.1 Activation (sketch)

```go
// in the activation transaction, after setup(ctx) and smoke(ctx)
claims := false
for _, name := range a.keys("on") {
	if !strings.HasPrefix(name, "system:") && selects(name, store.Commit{Changes: []store.Change{{Kind: "claim"}}}) {
		claims = true
	}
}
v := ""
if claims {
	v = "1"
}
t.SetMeta("claims", v)                                       // Turn has SetMeta and Meta; "" means no

```

### 7.2 The claim (changes to `siteClaim`, sketch)

```go
guest, user := sess.FromGuest, p.ID()
docs := groupByStore(s.K.PrivateDocs(ctx, guest))           // as now, bounded by claimDocsAtMost
for _, id := range s.K.GuestPlaces(ctx, guest) {
	st, err := s.K.Store(ctx, id)
	if err != nil { continue }
	follows := st.Meta("claims") == "1"                       // set at activation (7.1)
	if len(docs[id]) == 0 && !follows { continue }
	pm, err := s.K.Permit(ctx, p.Through("claim"), id)        // the user
	if err != nil { return err }
	_, err = st.Do(ctx, pm, func(t *store.Turn) error {
		copyPrivateDocs(t, docs[id], guest, user)             // the existing loop
		if follows && t.Meta("claim:"+guest) == "" {         // read in the transaction: two claims cannot both pass
			t.RecordClaim(guest)
			return t.SetMeta("claim:"+guest, user)
		}
		return nil
	})
	if err != nil && !errors.Is(err, store.ErrNotFound) { return err }
}
stores, err := s.People.MoveGrants(ctx, guest, user)          // as now
… reviewViews, SettleClaim                                     // as now
```

The commit then reaches the app's `claim` reactor through `onCommit` and `react`, unchanged.

## 8. The new sequence

```mermaid
sequenceDiagram
  participant B as browser (now usr_91c2)
  participant L as live host (siteClaim)
  participant S as store lobby
  participant A as lobby's actor
  B->>L: POST /_site/claim {keep: true}
  L->>S: one transaction as usr_91c2: copy data/users/vis…→usr…, RecordClaim(vis_6a1f), meta claim:vis_6a1f
  S-->>A: commit (principal usr_91c2, changes: doc…, claim vis_6a1f)
  Note over A: reactor claim(ctx, commit): people/vis→usr, messages author vis→usr<br/>cursor moved in the same transaction
  L->>L: MoveGrants(vis_6a1f → usr_91c2), reviewViews, SettleClaim
  L-->>B: {kept: true, docs, grants}
```

## 9. Security and failure

- **Who can claim.** Only the server writes a `claim` change, and only for the guest recorded in the session at sign-in (`from_guest`), after the person chose **Keep it**. A page cannot produce one: its writes are document changes, and actors have no access to `RecordClaim`.
- **What an app learns.** An app whose actor declares `claim` learns that a guest id is now an account, in its stores among the guest's places. For a public store the guest never used, the handler finds nothing under that guest id and does nothing.
- **When the app's data moves.** The reactor runs after the claim's commit, asynchronously, usually within milliseconds. A page that reloads at once may still show the guest's data for a moment; live queries update when the reactor commits.
- **A handler that throws.** The reactor's cursor does not move, so the claim is delivered again with the next delivery. slop's own part (grants, private documents) is already done, and the person sees "kept".
- **Large migrations.** The handler runs in one transaction with the actor's limits. An app with a great deal of data per person should move it in batches, for example with an alarm per batch.

## 10. Implementation plan

1. **The change kind and the activation flag.** `Turn.RecordClaim`; activation sets or clears `claims`. Tests in `pkg/store` and `pkg/actor`: an actor with `on: {claim}` gets the flag, one without loses it; a commit with a claim change reaches a `claim` reactor exactly once.
2. **`siteClaim`.** The per-store transaction of section 7.2. A host test (`pkg/host`): a guest opens the chat room through an invite (`openView` with the secret), sets a name and posts; the same site client signs in (`b.signIn`, `signInSite`), which creates a session with `from_guest`; `POST /_site/claim {keep: true}`; then `waitFor` the reactor, and check `people/usr…` holds the name, the message's `author` is the user, `setName` with the same name succeeds, and a second claim delivers nothing.
3. **The chat app's handler**, and its node test.
4. **Documentation**: the claim in `access-control` (today it is undocumented), the `claim` reactor in `actors`, and the chat page.

## 11. Later

- Move agent conversations on a claim (pinocchio sessions' owner).
- Narrow the `@guest` places to the stores where the guest acted, with an index of commit principals.
- Offer the claim when the person signs in on another device (today it needs the guest's browser).
- Mention in the shell's question that apps will move the guest's activity.

## 12. As implemented (PR #65)

The code follows chapters 5 to 7, with these details:

- **The activation flag** counts a reactor whose selector's kind is `claim` (`claim`, `claim:*`, `claim:vis_*`), read with `strings.Cut(name, ":")` rather than by matching a sample commit, and is written only when it changes. A `*` reactor does not make a store follow claims.
- **`siteClaim`** loops over `GuestPlaces` (it used to loop over the stores where it found private documents), skips a store with neither documents nor the flag, and answers `{kept, docs, grants, apps}`.
- **Review fixes:**
  - The claim goes only to **claim places**: stores whose app follows claims, where the guest made a commit of its own (`Store.CommittedBy`), and that were not told yet (`Kernel.ClaimPlaces`). The offer counts them too, as `claim.apps`, so a guest whose only data is in a room open to `@guest` is still asked. This closes the open item about `@guest` stores the guest never used.
  - Reactors read a backlog to the end, in several turns if needed: chapter 6's assumption that the claim commit reaches the reactor in the turn it wakes did not hold past 200 commits.
- **The documentation** added the claim itself to `access-control` (it had no page), the claim reactor to `actors`, and a passage to the chat page and to `building-apps`'s patterns.

## 13. References

- Sign-in and claim: `pkg/doors/pages/live.go` (`siteLogin` 356, `handoff` 369, `siteCallback` 393, `siteMe` 224, route 215), `pkg/doors/pages/siteinvites.go` (`claimable` 88, `siteClaim` 118), `pkg/doors/pages/assets/shell.js` (`offer` 261).
- People: `pkg/identity/sessions.go` (`CreateSession` 43), `pkg/identity/guests.go` (`MoveGrants` 87, `SettleClaim` 125), `pkg/kernel/guests.go` (`GuestPlaces`, `PrivateDocs`, `SweepGuests`).
- Invites: `pkg/registry/invites.go` (`RedeemInvite` 120).
- Actors: `pkg/actor/actor.go` (`readShape` 508), `pkg/actor/manager.go` (`onCommit` 864, `react` 905, `selects` 960), `pkg/actor/sysreact.go`, `pkg/doc/topics/40-actors.md`.
- Store: `pkg/store/turn.go` (`Change` 24, `Commit` 38, `record` 194, `SetMeta` 292).
- Chat: `apps/chat/actor.js`; agent sessions: `pkg/doors/pages/agent/agent.go`.
- Model access: `pkg/policy/policy.go` (`Policy` 43), `pkg/sysdb/records.go` (`GroupsOf` 115), `pkg/doc/topics/50-llm-access.md`.
