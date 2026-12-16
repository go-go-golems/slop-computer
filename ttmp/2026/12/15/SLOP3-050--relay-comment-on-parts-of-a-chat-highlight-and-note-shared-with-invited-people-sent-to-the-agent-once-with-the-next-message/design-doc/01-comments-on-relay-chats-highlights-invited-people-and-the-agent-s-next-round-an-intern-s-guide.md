---
Title: 'Comments on Relay chats: highlights, invited people, and the agent''s next round, an intern''s guide'
Ticket: SLOP3-050
Status: active
Topics:
    - apps
    - access
    - actors
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-050/apps/relay/actor.js
      Note: share actions; remarks by invited people
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-050/apps/relay/js/agent.js
      Note: 'sendUser/startRun: where pending comments join the context and are marked sent'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-050/apps/relay/js/chat.js
      Note: renderMsg and the text parts that carry highlights
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-050/apps/relay/js/comments.js
      Note: anchors, highlights, the Comments view, the owner's sync
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-050/apps/relay/js/shareview.js
      Note: the shared view where invited people comment
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-050/apps/relay/js/tools.js
      Note: run_js env, which gains env.comments
    - Path: repo://ttmp/2026/12/15/SLOP3-050--relay-comment-on-parts-of-a-chat-highlight-and-note-shared-with-invited-people-sent-to-the-agent-once-with-the-next-message/scripts/01-comments-e2e.mjs
      Note: the end-to-end test (34 checks)
ExternalSources: []
Summary: Highlight text in a Relay chat and leave a comment. The owner's comments live in their workspace; people invited to a share comment through Relay's actor. Every comment not yet sent goes to the agent once, with the owner's next message, and is marked as sent. run_js can query comments through env.comments.
LastUpdated: 2026-12-15T21:16:25.267862831-05:00
WhatFor: 'Understanding, reviewing or changing Relay''s chat comments: anchors and highlights, storage, the share path for invited people, inclusion in the agent''s context, and run_js''s env.comments.'
WhenToUse: Before touching apps/relay/js/comments.js, the comment parts of agent.js, tools.js, shareview.js, or the share.comment* actions.
---

# Comments on Relay chats: highlights, invited people, and the agent's next round, an intern's guide

## 1. Summary

Relay is slop's agent workbench (`apps/relay`). A person chats with a model
that streams text and also builds artifacts, docs, widgets and images. This
ticket lets them **comment on parts of a chat**, the way one comments in a
document:

- **Highlight and comment.** Select some text in a message, click
  **Comment**, write a note. The text stays highlighted, and the comment is
  listed in the chat's **Comments** view.
- **Invited people comment too.** When the chat is shared (SLOP3-048) with
  people added by name, email or invite link, they see the comments in the
  shared view and can add their own. Visitors who only hold an
  anyone-with-the-link key can read the comments but not add any.
- **The agent gets them once.** When the owner sends their next message in
  that chat, every comment not yet sent is added to the message's context,
  for the owner's and for invited people's alike. Each one is then marked
  "sent with message N" and is never sent again. So the owner can annotate a
  long answer piece by piece, keep reading, and send all the notes along
  with their next prompt.
- **The agent can query them.** `run_js`'s `env.comments.list({...})` and
  `env.comments.get(id)` return the comments, sent and pending, with their
  quotes and authors.

The owner's comments live in their private workspace, like everything else
of theirs in Relay. Invited people's comments live in Relay's actor, next to
the share record. The owner's page copies them into the workspace (a
**sync**) before each message and whenever it opens Sharing.

## 2. What it looks like

```text
┌ chat: Pricing plan ─────────────────────────── 💬 3 ─┐
│ You: draft three pricing tiers                       │
│ Relay: … the Pro tier at $49 is ▓▓▓priced for teams▓▓ │  ← highlight; click shows the comment
│        of 5–20 people, and …                          │
│                                                       │
│ ┌ composer ───────────────────────────────────────┐   │
│ │ 💬 3 comments go with your next message  [view] │   │  ← pending comments
│ │ [ Message Relay…                              ] │   │
│ └─────────────────────────────────────────────────┘   │
└───────────────────────────────────────────────────────┘
select text → [💬 Comment] → ┌ "priced for teams" ─────────────┐
                              │ [ too vague: say 5–20 seats   ] │
                              │                  [Cancel][Save] │
                              └─────────────────────────────────┘
```

- The chat bar's **💬 N** opens the **Comments** view: every comment of
  the chat, newest first, with its quote, author, text and status
  ("goes with your next message" or "sent with message 7"). Each one has
  **Go to**, **Edit**, **Delete** and **Send again**.
- After sending, the user message shows a small **💬 3 comments** line,
  which opens the list of what was sent.

## 3. Background

### 3.1 Relay's chat model

`S.objs` (`js/ui.js`) holds a person's objects by id: chats, artifacts,
docs, widgets and images.

- **A chat** `c` has `c.msgs`, an array of messages.
  - A message `m` has `m.n` (its index in the chat), `m.role` (`user` or
    `agent`), and `m.branches`, an array of versions (Regenerate adds
    one). `m.bi` is the version shown.
  - A version is an array of **parts**. `curParts(m)` (`js/chat.js`) is
    `m.branches[m.bi]`.
- **A part** has a type `p.t`: `text` (markdown in `p.md`), `tool`,
  `artifact`, `widget`, `images`, `choices` and others. Parts are drawn by
  `PARTS[p.t]`. Text parts become a `div.md` through `mdEl(p.md)`; the
  markdown is rendered to HTML.
- **Messages are saved** one document each, at
  `data/users/<uid>/relay/msgs/<chat>.<n>` (`ST.saveMsg`, shape
  `DOCS.msg` in `js/docs.js`). After a reload, a message's DOM id is
  `m<chat>.<n>` (`ST.loadMsgs`).

So a place in a chat is identified by **(chat id, message n, branch bi,
part index pi)**, plus a position in that part's **rendered** text.

### 3.2 The agent round

```text
composer → sendUser(c, text)            js/agent.js
             push user message um {n, role:'user', parts:[{t:'text', md:text}]}
             startRun(c, {prompt: text})
                session = sessionFor(c)                 one server conversation per (model, level, branch)
                context = RC.buildContext({mode, objects, attached, extra})   js/core.js
                if session is fresh: context = RC.seedContext(earlier transcript, context)
                s.send(prompt, {context})               the context travels with this message only
             finishRun(c, run)
```

The **context** is the text the page sends beside the prompt: the mode, a
list of workspace objects, attached images. It's built fresh for every
message, which makes it the place for comments: what goes into one
message's context is sent exactly once.

A **fresh** session (new chat, model switch, Regenerate) has no history on
the server. `transcriptBefore(c, m)` and `RC.seedContext` give it the chat
so far as text, once.

### 3.3 run_js

`run_js` (`js/tools.js`) runs the model's JavaScript in a dedicated Web
Worker with no network and no DOM. `workspaceSnapshot()` copies the
workspace into plain data; the worker prelude (`WORKER_PRELUDE`) wraps it
as `env`: `env.artifacts.list()/get()`, `env.docs.list()/get()`,
`env.chats.list()`, `env.images.list()`, `env.widgets.list()`. The tool's
description in `RC.TOOL_SPECS` (`js/core.js`) is what tells the model this
API exists.

### 3.4 Sharing (SLOP3-048, SLOP3-049)

- **A share** is a record `shares/<id>` in Relay's actor (`actor.js`,
  readable only by the actor). It names the owner, the root object (a chat
  or a tile), who may open it, and a **snapshot**: the export bundle the
  owner's page wrote in chunks.
- **Who may open it.** `decide(s, v, key)` (`share/access.js`) answers
  `as: 'owner'`, `as: 'person'` (listed by account or email, or admitted
  by an invite), or `as: 'link'` (anyone, or a signed-in person, holding
  the link's key).
- **The shared view.** `bootShared` (`js/shareview.js`) loads the
  snapshot read-only and keeps `SHARED = {share, as, data}`.
- **relay-share.** The view also runs in relay-share (SLOP3-049), whose
  actor forwards view actions to Relay's as the designated viewer store.
  Relay then trusts the forwarded audience and email, and takes the id from
  `ctx.visitor.cause`.

"People invited" in this ticket means **`as` is `person` or `owner`**:
people the owner added, by name, by email or through an invite link.

### 3.5 Where data lives, and who can write it

| Place | Who reads | Who writes |
| --- | --- | --- |
| `data/users/<owner>/relay/…` (the workspace) | the owner's page; Relay's actor | the owner's page |
| `shares/…`, `invites/…`, `config/…` in relay | Relay's actor only (rule `self`) | Relay's actor |
| the snapshot chunks (`…/relay/shared/<id>.<v>.<n>`) | Relay's actor, for admitted visitors | the owner's page |

An invited person's page can't write the owner's workspace, so their
comments must go through the actor. That's the one new store of data in
this ticket.

## 4. Requirements

- **R1.** Select text inside a message's text and attach a comment to it.
  The text is highlighted from then on, in the workspace, the shared view
  and exports.
- **R2.** A comment survives reloads and re-rendering, and keeps pointing
  at the same words even if the message is drawn again.
- **R3.** People invited to a share (`as` = `person` or `owner`) can read
  every comment and add their own. Anyone-with-the-link visitors can read
  but not add. People can delete their own comments; the owner can delete
  any.
- **R4.** The owner's next message in a chat carries every pending comment
  of that chat (their own and invited people's) in its context, once.
  After the send succeeds, those comments are marked sent with that
  message's number. A failed or stopped send leaves them pending.
- **R5.** The owner can see what is pending and what was sent; they can
  delete a comment, edit their own, and send one again.
- **R6.** A fresh session (model switch, Regenerate) also learns the
  comments sent with earlier messages, as part of the seeded transcript.
- **R7.** `run_js` can query comments: `env.comments.list(filter)` and
  `env.comments.get(id)`.
- **R8.** Nothing private leaks: viewers see commenters' names, never
  their emails; only the owner sees who wrote what by email.
- **R9.** Works through relay-share as well as Relay's own shared view.
- **R10.** Bounded: length limits on quote and text, and a cap on comments
  per share.

## 5. Overview

```text
            owner's browser (Relay)                                     invited person's browser
   ┌──────────────────────────────────────────┐                ┌──────────────────────────────────┐
   │ chat view ── highlight ─▶ CM.add(own)   │                │ shared view (Relay or relay-share)│
   │    │                       │            │                │  snapshot comments (owner's)      │
   │    ▼                       ▼            │                │  + live remarks ◀─ share.comments │
   │ comments in workspace: data/users/<owner>/relay/comments/<id>         │  highlight ─▶ share.comment ──┐
   │    ▲    sync ◀── share.remarks (all remarks on my shares)             └──────────────────────────────────┘│
   │    │                                                                                                   │
   │ sendUser: pending(c) ─▶ [comments] block in context ─▶ s.send ─▶ ok ─▶ mark sent {msg: n}            │
   │ run_js: env.comments                                                                                 │
   └──────────────────────────────────────────┘                                                         │
                        relay's actor: remarks/<rid> {share, owner, chat, anchor, text, by, …} ◀────────────┘
```

## 6. Data model

### 6.1 The anchor

An anchor is a **text quote selector**, the same idea as the W3C Web
Annotation `TextQuoteSelector`: the quoted words plus a little context on
each side, inside a known part.

```js
anchor = {
  chat: 'c2hl',          // chat id
  n: 4,                  // message index
  bi: 0,                 // the version (branch) the text is in
  pi: 2,                 // the part's index in that version
  quote: 'priced for teams',     // the selected text, as rendered (≤ 2,000 chars)
  prefix: 'Pro tier at $49 is ', // up to 32 rendered characters before it
  suffix: ' of 5–20 people',     // up to 32 after it
  start: 118,            // a hint: the quote's offset in the part's rendered text
}
```

Why quotes rather than offsets alone? A part is redrawn whenever its
version bumps, and its rendered text could change slightly (a late
citation, a renderer fix). The quote with its neighbours finds the words
again, and the offset breaks ties between repeated phrases. If the words
are gone, the comment stays listed, marked "the text has changed".

### 6.2 A comment in the owner's workspace

`data/users/<owner>/relay/comments/<id>`, saved by `ST.save`:

```js
{
  id: 'k3f1',                // uid('k')
  ...anchor,                 // chat, n, bi, pi, quote, prefix, suffix, start
  text: 'too vague: say 5–20 seats',   // ≤ 4,000 chars
  by: 'usr_…', byName: 'Manuel',       // the author; the owner for their own
  at: 1797360000000, edited: 0,
  src: 'own' | 'share',      // written here, or copied from a share's remarks
  share: 'sh…', remote: 'rm…',         // for src 'share': where it came from
  sent: null | { n: 7, at: 1797360100000 },   // the user message it was sent with
}
```

Loaded with the rest of the workspace (`ST.loadAll` gains a `comments`
collection). Deleting a comment deletes the document.

### 6.3 A remark in Relay's actor

`remarks/<rid>` in relay, with the db rule `read: self, write: self`
(actor only), like `shares/`:

```js
{
  id: 'rm<32 hex>', share: 'sh…', owner: 'usr_…',   // owner, for the owner's sync query
  ...anchor, text,
  by: 'usr_…' | 'vis_…', byName: 'Bea', byEmail: 'bea@example.com' | '',
  at, edited: 0,
}
```

- `share.comments` gives **viewers** `{id, ...anchor, text, byName, at,
  mine}`, with no `by` and no email (R8).
- The **owner** also gets `by` and `byEmail`.

## 7. Anchoring and highlighting

### 7.1 From a selection to an anchor

```js
// comments.js: the selection is inside one part element of one message
function anchorOfSelection(sel) {
  const range = sel.getRangeAt(0);
  const partEl = closestPart(range.commonAncestorContainer);    // [data-pi] inside .msg[data-n]
  if (!partEl) return null;                                     // spans two parts, or no text
  const text = partEl.textContent;
  const start = textOffset(partEl, range.startContainer, range.startOffset);
  const end = start + range.toString().length;
  return RelayCore.quoteAnchor(text, start, end);               // {quote, prefix, suffix, start}
}
```

`renderMsg` already keeps the part elements (`n.parts[i].el`). It now also
stamps `data-pi` on each part element and `data-n` on each message element,
so `closestPart` can walk up from the selection.

### 7.2 Finding it again (pure, in `core.js`, unit-tested)

```js
function findAnchor(text, a) {
  // 1. the exact context: prefix + quote + suffix
  // 2. the quote alone, the occurrence nearest a.start
  // 3. a whitespace-normalised match (markdown re-rendering collapses spaces)
  // → {start, end} or null
}
```

### 7.3 Drawing highlights

After `renderMsg` has drawn or updated a message (and never while it
streams), `markComments(c, m, n)` runs:

```text
for each part element of the shown version:
   unwrap any <mark class="cm"> it holds (restoring the plain text)
   for each comment on (c.id, m.n, m.bi, pi):
       r = findAnchor(el.textContent, comment)
       if r: wrap the text nodes between r.start and r.end in <mark class="cm" data-k="id">
```

Wrapping walks the text nodes (`TreeWalker`) and splits the first and last
ones, so a highlight may cross bold text or links. Overlapping comments
nest. A click on a mark opens a popover with that range's comments.

## 8. The agent's next round

### 8.1 What is pending

```js
pending(c) = comments where chat === c.id and !sent      // own and copied from shares
```

The composer shows **💬 N comments go with your next message** when N > 0.

### 8.2 Sending

```text
sendUser(c, text):                          js/agent.js
   um = push user message
   startRun(c, {prompt: text, images, from: um})

startRun(c, o):                             after a slot and the session are ready
   if o.from:  await syncBeforeSend()       // share.remarks, at most 3 s; failures carry on
               cms = cmPending(c.id)        // the chat's comments not sent yet, in chat order
   else if o.again: cms = o.again's comments   // Regenerate: those of the message it answers
   cb = RC.commentsBlock(cms.map(cmForModel))  // {text, included}
   run.from = o.from; run.comments = ids of cms[cb.included]
   context = RC.buildContext({..., extra: [images note, cb.text]})
   await s.send(prompt, {context})

Run.onEvent(ev):
   if ev is ChatUserMessageAccepted or ChatRunStarted (of this run): run.heard = true

finishRun(c, run):
   if run.from and run.comments and run.heard:
       markSent(c, run.comments, run.from)  // k.sent = {n: um.n, at}; um.comments = ids; both saved
```

"Sent" means "the server took the message with its context", not "the
answer finished". A send refused before that (`run_active`, a closed
session) or stopped before it went out leaves the comments pending. A run
that fails after the server accepted the message has delivered them: they
are marked sent, and **Send again** sends one again on purpose.

`RC.commentsBlock` (pure, unit-tested) writes:

```text
[comments] 3 comments on parts of this chat, written since the last message; consider them with this message:
1. On your message 4, about «priced for teams» (…Pro tier at $49 is ⟨priced for teams⟩ of 5–20 people…):
   The person: too vague: say 5–20 seats
2. On your message 4, about «annual discount»:
   Bea (invited to this chat): 20% is too much for year one
3. On the person's message 3, about «three tiers»:
   The person: make it four, with a free tier
(These are comments from people on parts of this chat. run_js: env.comments.list() returns every comment, sent or not.)
```

- It is capped at 12,000 bytes. Comments are taken in chat order while they
  fit; the rest stay pending for a later message ("… and 5 more, sent with a
  later message"). A single comment larger than the budget still goes
  alone, so that it never blocks every later message.
- "Your message" means the agent's, "the person's" the owner's. The owner's
  own comments are "The person" (the model knows them by that name); invited
  people's carry their profile name.
- The system prompt (`RC.SYSTEM`) says what a `[comments]` block is.
  `PROMPT_VERSION` went from 2 to 3, so existing chats start new server
  conversations (seeded with their transcript).

### 8.3 Queued messages and failures

- `sendUser` while a run is going **queues** the text (`c.queue`).
  Pending comments are collected when the queued message is actually sent,
  so a comment written while the agent answers goes with the next message.
- Only a message the server accepted marks comments sent (8.2). If the
  person stops before it goes out, the comments stay pending and go with
  the next try.

### 8.4 Fresh sessions (R6)

`transcriptBefore` adds, under each user message that carried comments, a
`[comments sent with this message]` line (`RC.commentsInTranscript`: author,
message, quote, text). `RC.seedContext` puts it under that message. A seeded
session therefore knows what earlier messages were about.

## 9. run_js: `env.comments`

`workspaceSnapshot()` adds `comments`; the worker prelude adds:

```js
env.comments.list({ chat, status, by, about })  // every filter optional
   chat:   chat id
   status: 'pending' | 'sent'
   by:     part of the author's name
   about:  text the quote or the comment contains
   → [{ id, chat, chatTitle, message: n, role: 'agent'|'user', quote, text,
        by: 'Manuel', invited: false, at: '2026-12-15T21:30:00Z',
        status: 'pending'|'sent', sentWith: 7|null, found: true }]
env.comments.get(id) → one, or null
```

The tool description in `RC.TOOL_SPECS` lists them, so the model knows.

## 10. Comments by invited people

### 10.1 Actor actions (relay)

| Action | requires | Who | Does |
| --- | --- | --- | --- |
| `share.comment {id, key?, chat, n, bi, pi, quote, prefix?, suffix?, start?, text}` | view | `decide` → `person` or `owner` | adds a remark (limits: text ≤ 4,000, quote ≤ 2,000, 1,000 per share, 200 per person per share) |
| `share.comments {id, key?}` | view | anyone `decide` admits | lists the share's remarks (viewer shape, or owner shape for the owner) |
| `share.uncomment {id, key?, comment}` | view | the author, or the owner | deletes one remark |
| `share.remarks {since?}` | interact | the owner | every remark on the caller's shares, newest first, for the sync |

- The visitor comes from `visitor(ctx, args)`, so forwarding from
  relay-share works as for `share.open` (SLOP3-049).
- `share.remove` (Stop sharing) also deletes the share's remarks. The
  owner's page syncs first, so the owner keeps a copy.
- The `claim` paths (`moveGuest`) also move `remarks` where `by` is the
  guest.
- relay-share forwards `share.comment`, `share.comments` and
  `share.uncomment`. It records a guest's `guests/<vis_…>` on a comment,
  as it does on a redeemed invite, so that their claim reaches it.

### 10.2 The owner's sync

```text
syncRemarks():                       on load, every 60 s while sharing, when opening the Comments view, before a send
   r = share.remarks()               → [{id: rid, share, ...}]
   for each remark not yet copied (no local comment with remote === rid):
       create comment {src:'share', share, remote: rid, ...anchor, text, by, byName}
   for each local src:'share' comment not sent whose remote is no longer listed:
       delete it (its author deleted it)
```

When the owner deletes a copied comment, the page also calls
`share.uncomment`, so it disappears for viewers.

### 10.3 In the shared view

- `bootShared` loads the snapshot. The snapshot now carries the owner's
  comments of its chats (`bundleData`: `comments` for the bundle's chats,
  validated by `restoreBundle`).
- It then calls `share.comments` for the live remarks and merges them. For
  `as` = `person` or `owner`, selecting text offers **Comment**; for
  `link`, the highlights show but there is no button, and the Comments view
  says "Only people invited to this can comment."
- With **Keep the shared copy updated**, a new comment by the owner
  republishes the snapshot (it emits `any` for the chat), so viewers see
  the owner's comments within about 20 s; otherwise on **Update now**.

## 11. Components and files

| File | Change |
| --- | --- |
| `apps/relay/js/core.js` | `quoteAnchor`, `findAnchor`, `normalizeComment`, `commentsBlock`, `commentsInTranscript` (pure; UMD, tested) |
| `apps/relay/js/comments.js` (new) | `CM` state; load/save; `addComment`, `editComment`, `deleteComment`, `pending`, `markSent`, `syncRemarks`; selection → **Comment** button; popovers; `markComments`; `VIEWS.comments`; composer chip |
| `apps/relay/js/chat.js` | `data-n`/`data-pi`; `markComments` after `renderMsg`; 💬 in the chat bar; the "💬 N comments" line under user messages; composer chip |
| `apps/relay/js/agent.js` | `sendUser` collects pending comments (after a sync); `startRun` adds the block and marks them sent on success; `transcriptBefore` includes sent comments |
| `apps/relay/js/docs.js` | `DOCS.msg` keeps `comments`; `DOCS.comment` |
| `apps/relay/js/store.js` | `loadAll` loads `comments` |
| `apps/relay/js/tools.js` | `workspaceSnapshot` + `WORKER_PRELUDE`: `env.comments` |
| `apps/relay/js/export.js` | `bundleData` carries the bundle's chats' comments; `VIEWER_FILES` gains `comments.js` |
| `apps/relay/js/ui.js` | `restoreBundle` validates and loads `comments` |
| `apps/relay/js/shareview.js` | live remarks, and whether this visitor may comment |
| `apps/relay/js/share.js` | sync before Stop sharing; the sync timer |
| `apps/relay/actor.js`, `share/access.js`, `app.json` | the four actions; `commentSettings`, `remarkView`; rule `remarks` |
| `apps/relay-share/actor.js`, `build.mjs`, `index.html` | forwarding; ships `comments.js` |
| `apps/relay/style.css` | marks, popovers, the chip |

## 12. Security and privacy

| Question | Answer |
| --- | --- |
| Can a link-only visitor comment? | No. `share.comment` requires `decide` to answer `person` or `owner`. |
| Can someone delete another person's comment? | Only the owner. The author check uses the visitor id from `visitor(ctx, args)`, which through relay-share is the platform-set cause. |
| Do viewers learn emails? | No. The viewer shape has `byName` only; `byName` is the forwarded profile name, or "Guest" or "Someone invited". |
| Can a comment inject into the agent's context? | It is text from people the owner invited, shown to the model labelled with its author and quoted. The block says these are comments from people, the same footing as the person's own prompt. The owner sees every pending comment before sending. |
| Can a comment inject script into the page? | Comments are drawn as text (`h()` with text children, never `innerHTML`). Marks wrap existing text nodes only. `restoreBundle` validates the snapshot's comments (ids, lengths, types). |
| Size | Text ≤ 4,000, quote ≤ 2,000, prefix and suffix ≤ 64, 1,000 remarks per share, 200 per person per share; the context block is capped at 12,000 bytes. |

## 13. Testing

- **Unit** (`test/comments.test.js`):
  - `quoteAnchor` and `findAnchor`: exact match, repeated phrases, changed
    whitespace, gone;
  - `commentsBlock`: format, cap, labels;
  - `normalizeComment` and `commentSettings`: limits and refusals;
  - the transcript lines.
- **Unit** (`test/viewer.test.js`): the stand-in checks with `comments.js`
  in the export and in relay-share.
- **End to end** (`scripts/01-comments-e2e.mjs`, fake LLM):
  - the owner selects text and comments, and it is highlighted after a
    reload;
  - the composer chip;
  - the next message's context carries the block (the fake model echoes
    what it received; check the Events tile's `message_send` and the run's
    input);
  - the comment shows as sent, and the message after that doesn't carry
    it again;
  - a stopped send leaves it pending;
  - `run_js` `env.comments.list({status:'sent'})`;
  - a share listing bea, where bea comments in the shared view (Relay and
    relay-share), and the owner's next message carries Bea's comment;
  - a link-only guest sees the highlights but has no Comment button, and a
    crafted `share.comment` as the guest is refused;
  - bea deletes her comment, and it disappears for the owner (sync);
  - the export file shows the highlights;
  - no page errors.
- **Regression:** Relay 44, exports 24, SLOP3-048 sharing 37, relay-share
  43, node tests.

## 14. Phases

1. Pure core and the actor: `core.js` helpers, `access.js`
   `commentSettings`, the four actions and the rule, relay-share
   forwarding. Unit tests.
2. The owner's comments: `comments.js`, highlights, popovers, the
   Comments view, storage.
3. The agent round: pending, the context block, marking sent, the
   transcript lines, and `run_js`'s `env.comments`.
4. The share path: the snapshot's comments, live remarks in the shared
   view, invited people commenting, the owner's sync.
5. End-to-end tests, docs (README, guides), diary.

## 15. Decisions

- **D1. Comments go in the context, not the prompt.** The context is built
  per message and is the page's channel for "things the person did
  around the prompt" (mode, workspace, attachments). The prompt stays what
  the person typed, and the transcript shows it unchanged.
- **D2. "Sent" is recorded per comment, with the message number.** It
  answers "was this included?" for the person, for `env.comments`, and for
  seeding fresh sessions, and it lets a single comment be sent again.
- **D3. Invited people's comments go through the actor; the owner's stay
  in the workspace.** The workspace is private to its owner (no one else
  can write it), and most comments are the owner's notes to the agent
  about unshared chats. Only comments from others need a shared place.
- **D4. The owner's comments reach viewers through the snapshot.** Pushing
  every owner comment to the actor would duplicate the workspace into
  relay. The snapshot already carries the chat, and "Keep the shared copy
  updated" refreshes it.
- **D5. A text-quote anchor, not DOM paths.** Rendered markdown changes
  shape (code blocks, links, late citations); quotes with context survive
  that.
- **D6. Only text parts are commentable.** Tool steps, widgets and
  artifacts have their own views. Commenting on an artifact's code or a
  doc section would need anchors there; that is future work.

## 16. Open questions and future work

- Replies (threads) and resolving.
- Comments on artifacts' code and docs' sections.
- Notifying the owner when an invited person comments (today the
  Comments view and the chip show it on the next sync).
- Letting the owner pick which pending comments go with a message (today:
  all, and Delete or "keep for later" can be added).

## 17. As built: what changed from the plan

- **Where the comments are collected.** In `startRun`, after the session is
  ready (8.2), not in `sendUser`. So a comment written while waiting for a
  free slot still goes.
- **When they count as sent.** On `ChatUserMessageAccepted` (or
  `ChatRunStarted`) of the run, recorded as `run.heard`, rather than "the
  send returned". The server can accept a message and then fail; the model
  has seen the comments by then.
- **Edit.** Editing a comment makes it pending again: the agent has not
  seen the new text.
- **No direct reach into sharing.** `comments.js` loads in Relay, in its
  exports and in relay-share, and the latter two have no `share.js` (exports
  have no `shareview.js` either). So `share.js` hands it `CM.home` (the actor)
  and `CM.homeShares()`, and `shareview.js` hands it `CM.share`, `CM.slop` and
  `CM.owner`. `viewer.test.js` checks this statically: every name the
  shipped files use is declared by a shipped file or a stand-in.
- **The highlight class** is `mark.cmk`. `.cm` already styles artifact cards.
- **The workspace load** reads at most 1,000 comments (`limit is 1-1000`
  on the database).
- **`env.comments.list`** also filters by `message`. Each entry has `found`
  (whether the highlight was found the last time the chat was drawn; null if
  it was not drawn).
- **The Comments view** loads a chat's messages if they aren't loaded,
  so it can say whose message each comment is on.

## 18. References

- `apps/relay/js/agent.js`: `sendUser`, `startRun`, `transcriptBefore`.
- `apps/relay/js/core.js`: `buildContext`, `seedContext`, `TOOL_SPECS` (`run_js`).
- `apps/relay/js/tools.js`: `workspaceSnapshot`, `WORKER_PRELUDE`, `runInWorker`.
- `apps/relay/js/chat.js`: `VIEWS.chat`, `renderMsg`, `renderPart`, `PARTS.text`, `mdEl`, `curParts`, `composer`.
- `apps/relay/js/store.js`, `js/docs.js`: workspace paths and document shapes.
- `apps/relay/js/export.js`: `bundleData`, `collectExport`, `VIEWER_FILES`; `js/ui.js`: `restoreBundle`.
- `apps/relay/actor.js`, `apps/relay/share/access.js`: shares and `decide`; `apps/relay-share/actor.js`: forwarding.
- SLOP3-048 and SLOP3-049 design guides (`ttmp/2026/12/15/`).
- W3C Web Annotation Data Model, "Text Quote Selector" (the anchor idea).
