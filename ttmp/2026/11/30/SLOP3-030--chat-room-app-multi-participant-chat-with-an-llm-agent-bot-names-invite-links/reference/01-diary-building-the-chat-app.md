---
Title: 'Diary: building the chat app'
Ticket: SLOP3-030
Status: active
Topics:
    - slop
    - llm
    - agent
    - apps
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/apps/chat/actor.js
      Note: 'the security boundary: setName, post, botUpdate stamp the caller as author'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/apps/chat/app.js
      Note: createRoom (subscriptions, ask() streaming into botUpdate) and the DOM view
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/apps/chat/app.json
      Note: db rules (people/messages write self), user, agent
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/apps/chat/chat.js
      Note: 'shared rules: names, @llm mention, context builder, throttle, system prompt'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/apps/chat/test/chat.test.js
      Note: node tests of the rules and the page controller
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/doc/applications/03-chat.md
      Note: 'slop help chat: setup, who pays, invite semantics, hostile participant'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/host/chat_test.go
      Note: 'TestChatApp: invite use limit, names, rules, bot reply ownership, guest agent session'
    - Path: abs:///home/manuel/code/wesen/slop-worktrees/slop3-030/pkg/registry/invites.go
      Note: RedeemInvite refuses a used-up invite before the already-let-in check
    - Path: repo://ttmp/2026/11/30/SLOP3-030--chat-room-app-multi-participant-chat-with-an-llm-agent-bot-names-invite-links/scripts/01-local-e2e/e2e.cjs
      Note: 'Playwright: two guests chat and ask @llm, a third is refused'
    - Path: repo://ttmp/2026/11/30/SLOP3-030--chat-room-app-multi-participant-chat-with-an-llm-agent-bot-names-invite-links/scripts/01-local-e2e/run.sh
      Note: local e2e driver (server, CLI login, admin steps)
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-30T20:14:18.995667927-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: building the chat app

## Goal

Build `apps/chat`: a multi-participant chat room where people join through an admin-made invite link (with a use limit), set their own display name, and address an LLM bot with `@llm`, using the `agent` page capability. Worktree `/home/manuel/code/wesen/slop-worktrees/slop3-030`, branch `task/slop3-030-chat-app`.

## Step 1: Reading the platform, choosing the actor for writes, building the app and its tests

I read the help pages named in the brief (building apps, manifest, page runtime, db, user, room, agent, sample, llm-access, access-control) and the guestbook, pinboard and grove apps, then built the app in one pass: a shared rules module (`chat.js`, loaded by the page, the actor and node), an actor with three actions, a page controller with no DOM (`createRoom` in `app.js`) plus a small DOM view, node tests, and a Go host test. All 15 node tests and `TestChatApp` passed on their first run, apart from one assertion about re-opening a used-up invite, which turned out to be a real platform behaviour (below).

The one deliberate deviation from the agreed design: messages and names are **not** written by the page under document rules; they are written by the store's **actor** through actions (`setName`, `post`, `botUpdate`), and the rules make `people` and `messages` `write: "self"` (only the actor writes them). The rule language cannot say "a person may create documents in a shared collection but only edit their own": `{self}` may only be the **last** segment of a rule path, so it can express `people/<my id>` but not `messages/<msg id>` owned by me. With page writes under rules, any participant could edit or delete anyone's message. With the actor, the author of every message is `ctx.visitor.id`, never what the page claims, and only the asker can fill in a bot reply. This is the documented way ("the way to say 'only through an action'", capability-db; guestbook's `sign`).

### Prompt Context
**User prompt (verbatim):** "create a simple multi-participant chat with a llm chat bot you can address with @llm, use the 'agent' framework. allow the people joining to set their name"
(Context from just before, as relayed by the coordinator: the user asked whether they could, as an admin, create an invite link that gives people access to an app with LLM access, only via that link, with the link stopping after 5 uses; answer: yes with `slop invite new <store> --level interact --uses 5 --hours …`, `slop policy set <app> sample @guest on`, `slop llm set @guest on --budget N`.)
Later addition from the user (via the coordinator): keep a running "## Step 2: Local end-to-end run with two browsers, and the help page

With the app and its tests committed, I ran it for real: a built `slop serve --local --llm fake` on a free port with a throwaway data dir, the CLI logged in as the admin through the device flow, the admin steps from the brief, and a Playwright script in which two separate browser contexts join through one invite (`--uses 2`), chat, ask `@llm`, and a third context is refused. It passed on the first run, with no page errors. I then wrote `slop help chat` (`pkg/doc/applications/03-chat.md`, an `Application` section like pinboard's and grove's) and a short `apps/chat/README.md`, and ran the full suite.

The run confirmed the design end to end: messages show live in the other view within the polling interval of the script (≤ 100 ms), the bot's placeholder appeared in the other person's view 21 ms after Bea pressed Enter, and the finished answer was in both views 137 ms after sending (fake engine). Every document in `messages` has `by` = the guest who acted, even though the actor wrote it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** prove the app works through the real shell, invites and agent, save the scripts and redacted output in the ticket, write the docs.
**Inferred user intent:** confidence that the invite + guest LLM path works as advertised before using it with real people.
**Commit (code):** 4e47048 — "doc: slop help chat, and a README for apps/chat"

### What I did
- Built `/tmp/…/scratchpad/slop` with `GOWORK=off go build -tags sqlite_fts5 ./cmd/slop`.
- `scripts/01-local-e2e/run.sh <bin> <apps/chat> <scratch> <port> <shots>`: config with only `listen`, server with `--local --llm fake --admin-email admin@example.com`, device login approved over HTTP (from SLOP3-027/029), then `store new chat`, `push`, `store new lobby --app chat --type chat`, `mount set apps.localhost:<port> /lobby lobby`, `app status lobby`, `policy set chat sample @guest on`, `llm set @guest on --budget 50000`, `invite new lobby --level interact --uses 2 --hours 24 --url …` (URL handed to the browser script through a file, never printed), then `e2e.cjs`, then `invite ls`, `docs ls … people/messages`, `llm ls`. Output piped through a redacting `sed` (`slp_`, `k_…`, `Bearer`, `"secret"`). The trap stops the server and deletes the data dir, creds, config and the URL file.
- `scripts/01-local-e2e/e2e.cjs` (CommonJS so `NODE_PATH` finds Playwright 1.61.1 in `~/.npm/_npx/420ff84f11983ee5/node_modules`): Bea (1100×760) joins; Cy (390×760, phone width) tries the name "bea" (refused: taken), then "Cy"; they exchange messages; Bea sends `@llm hello`; both views wait for `li.llm.done` with `echo: Bea: @llm hello`; Cy renames to Cyrus and Bea's view shows Cy's earlier message under "Cyrus"; Shift+Enter keeps a newline; screenshots; a third context opens the link and sees the used-up message. Every context and the browser are closed in `finally`.
- `pkg/doc/applications/03-chat.md` (`slop help chat`), `apps/chat/README.md`.
- Full suite: `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` → exit 0, 32 packages `ok`.

### Why
- A node Playwright script rather than the MCP browser: the test needs three isolated cookie jars (three guests); separate `browser.newContext()`s give that directly, and the script is re-runnable from the ticket.
- The page runs inside the shell's iframe on a sandbox origin, so the script drives `page.frameLocator('iframe')`.

### What worked
- `run.sh` exit 0; the trace is `scripts/01-local-e2e/output.txt`. Key lines:
  - `cy: tries "bea": "bea" is taken: pick another name`
  - `cy sees the bot reply appear after 21 ms: llmbotasked by Bea08:24 PMthinking…`
  - `bea sees the answer: llmbotasked by Bea (you)08:24 PMecho: Bea: @llm hello`
  - `cy sees the answer:  llmbotasked by Bea08:24 PMecho: Bea: @llm hello`
  - `a third browser: "This link has expired, was used up or was revoked."`
  - `no page errors` / `E2E OK`
  - `invite ls`: `MAXUSES 2  USED 2  USES 2`.
- Screenshots: `scripts/01-local-e2e/shots/01-bea-desktop.png`, `02-cy-phone.png`, `03-third-person-refused.png`. Checked by eye: names coloured per person, "(you)" on one's own messages, the bot reply tinted with a BOT badge and "asked by Bea", the phone layout fits 390 px with no horizontal scroll.
- `grep` for unredacted `slp_`/`k_`/`Bearer` values in the saved output: 0 hits. No server process left; data dir deleted.

### What didn't work
- My own shell slip while reading CLI help: `for c in "store new" …; do $S/slop $c --help; done` in zsh passes `"store new"` as one word, and slop answered `error: unknown command "store new" for "slop"` followed by `If this is an app's alias, name a store after it (\`slop pb <board> …\`)…` — the alias hint sent me looking in the wrong direction for a moment; `bash -c "$S/slop $c --help"` fixed it.
- Looking for a Playwright install with `find / -maxdepth 6 -type d -name playwright-core` ran past the 2-minute tool timeout and was moved to the background; I stopped it (TaskStop) and found Playwright in `~/.npm/_npx/*/node_modules` instead.

### What I learned
- The fake engine answers in one piece, so the run shows pending → done but not intermediate streaming states; the throttled streaming path is covered by the node tests (`throttle`, `ask()` with two `onText` chunks), and needs a real model to see on screen.
- `slop mount set` prints `note: 'guests cannot read lobby: signed-in visitors with a grant can; grant @guest view to make it public'` — correct, but for an invite-only room that is exactly what you want; the note reads like a warning to fix.

### What was tricky to build
- Nothing new in this step; the only care point was keeping the invite secret out of the trace: the URL goes from `invite new -o json` into a file read by `$(cat …)` as an argument to node, the JSON is printed through the redacting `sed`, and the file is deleted in the trap.

### What warrants a second pair of eyes
- The help page's statements about invites (used-up link refuses people it let in; `?k=` removed from the address bar) are from reading `pkg/registry/invites.go` and `pkg/doors/pages/assets/shell.js`, and the first is asserted in `TestChatApp`.

### What should be done in the future
- Run once against slop.yolo (staging) with a real model to see streaming and the system prompt's behaviour.

### Code review instructions
- `ttmp/…/scripts/01-local-e2e/run.sh` and `e2e.cjs`; re-run: `NODE_PATH=~/.npm/_npx/420ff84f11983ee5/node_modules ./run.sh <slop binary> <worktree>/apps/chat <scratch> <free port> ./shots`.

### Technical details
- Timings above are from the fake engine on a local server; they show the live path (actor commit → db subscription → other view), not model latency.

## Step 3 (coordinator): Live on slop.yolo with a real model

The user asked to push the app live. Their stored admin CLI login for slop.yolo was used with a CLI built from this branch (the installed one predated the server). The app is pushed, a `lobby` store mounted on the live host, guests may use the model in this app with 50,000 tokens a month each, and a 5-use, one-week invite was made for the user. A throwaway 1-use invite tested the whole path with the real model first and was revoked.

### Prompt Context
**User prompt (verbatim):** "can we push it live?" (and, mid-turn, "we should be admin")

**Assistant interpretation:** Set the app up on slop.yolo (staging) and hand the user a working invite link.

**Inferred user intent:** Use the room with real people and a real model.

**Commit (code):** N/A (app pushed from task/slop3-030-chat-app at 4e47048; PR #63 not merged)

### What I did
- `whoami`: the admin account; no `chat`/`lobby` stores, no `@guest` llm row before.
- `store new chat`; `push apps/chat --store chat`; `store new lobby --app chat --type chat`; `mount set apps.slop.yolo.scapegoat.dev /lobby lobby`; `policy set chat sample @guest on`; `llm set @guest on --budget 50000`; `docs set lobby room/meta {"title":"Lobby"}`.
- Test: `invite new lobby --uses 1 --hours 1` (inv_84a065a89c5f3664f5854757); a fresh Playwright context opened it, set the name "Claude test", asked "@llm in one short sentence: what is 17 times 23?" and got "17 times 23 is 391." in about 6 s, marked "asked by Claude test (you)". Screenshot: `scripts/02-staging/staging-real-model.png`. Context and browser closed; invite revoked; its secret file deleted.
- The user joined at the same time as `manuel` and asked "@llm sasy a job"; their reply completed (`status: done`).
- The real invite: `inv_6d166761fab13949ace827e0`, `interact`, 5 uses, expires 2026-12-08 01:40 UTC. Its URL was given to the user and is not stored here.

### Why
- Testing with a separate 1-use invite keeps the user's 5 uses intact.

### What worked
- The real model through `agent` for a guest, end to end, first try.

### What didn't work
- Cleaning up the test messages as admin: `slop docs rm lobby messages/0mx4159ba-nnudw1` → `rule messages/0mx4159ba-nnudw1: write needs self` (same for the bot reply and `people/vis_df366945c9c35cb6992a71a7`). `write: "self"` means only the actor writes, admins included, and the actor has no delete or moderation action. The test exchange stays in the room.

### What I learned
- An app whose data is actor-only needs its own moderation actions; the platform gives an admin no override. (Evidence for SLOP3-031.)

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `llm set @guest on --budget 50000` applies to every guest on the server in any app whose `sample` cell is on for `@guest`; today that is only `chat`.

### What should be done in the future
- A moderation action (admin deletes a message; a person deletes their own); a way to clear a room.
- Merge PR #63.

### Code review instructions
- `slop policy ls chat`, `slop llm ls`, `slop invite ls lobby` on slop.yolo.

### Technical details
- Live URL: https://apps.slop.yolo.scapegoat.dev/lobby (needs the invite or a grant).

## Friction log" at the end of this diary for SLOP3-031 (playbook / doc improvements).
**Assistant interpretation:** a plain chat app in `apps/chat`, names stored per visitor, `@llm` answered by the asker's agent session with the room transcript as context, streamed into the room for everyone; tested with node tests, a Go host test and a local e2e with two browsers.
**Inferred user intent:** a small, real app to hand to a few invited people, and a worked example of the invite + guest LLM access path.
**Commit (code):** 4184da2 — "apps/chat: a chat room with an @llm bot on the agent capability"

### What I did
- `apps/chat/app.json`: `db` rules `room` (read view, write admin), `people` and `messages` (read view, write self); `user: {}` (needed for `ctx.visitor.id` and `user.me()`); `agent: {}`; `actor: actor.js`; `type: chat`.
- `apps/chat/chat.js`: UMD module (window.ChatCore / `module.exports`, also `require('./chat.js')` in the goja actor): `cleanName` (1–32 chars, one line, reserved `llm`/`bot`/`system`/`admin`), `nameKey`, `cleanText` (≤ 2000 chars, keeps newlines), `mentionsLlm` (word-boundary `@llm`), `messageId` (9 base-36 digits of ms + 6 random), `utf8Bytes` (no TextEncoder in goja), `buildContext` (last 50 messages, ≤ 32 KiB, cut from the oldest end), `SYSTEM` prompt, `promptFor`, `explainError`, `unavailableReason`, `throttle` (injectable clock), `inFlight` (pending/streaming and updated < 90 s ago), `hue`.
- `apps/chat/actor.js`: `setName` (unique case-insensitive name via a `where('key','==',…)` query), `post` (needs a name; 30 messages/minute per person; with `bot: true` and an `@llm` mention also creates the `kind: 'llm'` reply `pending`, refusing `run_active` if the caller already has one in flight), `botUpdate` (only `askedBy === caller`, only `kind: 'llm'`, refuses after `done`/`failed`, text ≤ 16000).
- `apps/chat/app.js`: `createRoom({db,user,slop,agent})` — subscriptions to `room/meta`, `people`, `messages` (orderBy at desc, limit 200, reversed); `send` posts and, for a reply, `ask()` opens the session `chat:room:default` (system prompt fixed there), sends `"<name>: <text>"` with `context` = `buildContext(...)`, pushes `onText` through a 400 ms throttle into serialised `botUpdate` calls, then `done` (or `failed` with a plain reason). `mount()` draws a keyed message list, name chip + first-visit name dialog, composer (Enter sends, Shift+Enter newline, autogrow), local notices, autoscroll when at the bottom, a 15 s re-render so abandoned replies turn "interrupted".
- `apps/chat/index.html`, `style.css`: one column, max 52rem, `100dvh`, dark mode via `prefers-color-scheme`, phone breakpoint at 480 px.
- `apps/chat/test/chat.test.js` (node): rules + controller with fakes (15 tests).
- `pkg/host/chat_test.go` `TestChatApp`: push, store, mount, `policy.set sample @guest on`, `llm.set @guest on --budget 50000`, `invite.new --uses 2`; two guests join, names (required, unique, not `llm`), author stamping, direct `db.write` to `messages/…` and `people/…` refused, bot reply ownership and finality, a guest's agent session on `llm.Fake`, invite use counting.

### Why
- Actor instead of rules: see above; the cost is one actor turn per streamed update (every 400 ms per active reply), which the actor limits (256 queued events, 5 s per turn) easily absorb for a small room.
- Names in `people/<id>` instead of `user` profile names: guests have no names (`"Guest"`), and the brief asked people to choose their own.
- Name uniqueness and the reserved `llm` name: otherwise anyone could call themselves "llm" and post text that looks like the bot.
- I left out `room` (presence/typing): the brief said keep it simple; a people count from `people` is enough.
- `sample` is not declared: the fallback would duplicate the bot path and the brief says `agent`; when `agent` is null the chat works and `@llm` explains why.

### What worked
- `node --test apps/chat/test/chat.test.js`: `tests 15 / pass 15` on the first run.
- `GOWORK=off go test -tags sqlite_fts5 -count=1 -run TestChatApp ./pkg/host/` → `ok … 0.461s` after one assertion change.
- The actor's `require('./chat.js')` of a UMD file worked first time in goja (padStart, Set, arrow functions all fine).
- Invited guests get the `agent` capability in `caps` with `policy sample @guest on` + `llm @guest on`, and their session answers on `llm.Fake` (`echo: Bea: @llm hi`).

### What didn't work
- `node --test apps/chat/test/` (a directory) failed: `Error: Cannot find module '/home/manuel/code/wesen/slop-worktrees/slop3-030/apps/chat/test'` — Node 24 treats a directory argument as a module; `node --test apps/chat/test/chat.test.js` works.
- First `TestChatApp` run: `chat_test.go:160: bea reopens: 403 map[error:map[code:invite_invalid message:this invitation has expired, was used up or was revoked]]`. Bea, already let in by the invite, opened the same `?k=` link again **after** the second person had used it up. `pkg/registry/invites.go` `RedeemInvite` selects the invite with `AND (max_uses IS NULL OR used < max_uses)` before the "already holds the level, adds nothing" check, so a used-up link is refused even to someone it already let in. While uses remain, re-opening uses nothing (now asserted). I did **not** patch it (not obviously a bug: "used up" could be read as "dead"); the test now documents the current behaviour, and the shell's "Try without it" button opens the room from the person's existing grant. The shell also strips `?k=` from the address bar after the first open (`shell.js` line ~34), so a reload is fine; only re-clicking the original link hits it.

### What I learned
- `{self}` is only allowed as the last rule segment; "own documents inside a shared collection" needs an actor.
- `ctx.fail(code, msg)` passes any code through (`pkg/actor/actor.go` `fail`), so `run_active`/`resource_exhausted` reach the page as `e.code`.
- Page `db` writes are per document with last-writer-wins; actor turns are atomic, so `post` creates the message and the pending reply in one commit.

### What was tricky to build
- Streaming into a shared document: `onText` fires per delta; throttling alone is not enough because two `slop.call`s in flight could commit out of order, letting an older text land after `done`. `update()` chains every `botUpdate` on one promise queue, and the final `done`/`failed` waits for the queue; `throttle.cancel()` drops a pending streaming update before the final write. The actor also refuses any update after `done`/`failed` (`conflict`, ignored by the page).
- Abandoned replies: if the asker closes the tab mid-answer, nobody writes the reply again. `inFlight()` treats a reply not updated for 90 s as interrupted: the page shows "No answer: interrupted (the asker left the page)" and the actor no longer counts it against the one-in-flight rule.

### What warrants a second pair of eyes
- What a hostile participant can still do (all through the actor's actions, as themselves):
  - Write any text into a bot reply **they** asked for (the page runs the agent, so the server cannot tell the model's words from the asker's). The UI always shows "asked by <name>" on bot replies.
  - Create a pending reply and never fill it (shows "thinking…" for 90 s, then "interrupted").
  - Post up to 30 messages a minute each up to 2000 characters, and change their name as often as they like (names are unique, so they cannot take someone else's current name, but they can take a name someone just gave up).
  - Fill the store: no pruning; the store limit is 25,000 documents (`quota_exceeded`).
  - Members (not guests) can call the actions from the CLI (`slop call`) — same rules apply.
- The page reads `messages` with `orderBy('at','desc').limit(200)`: an unindexed scan per change; fine for thousands, not for the 25k ceiling.

### What should be done in the future
- Decide whether a used-up invite should still open for the people it already let in (registry `RedeemInvite`), or reword the shell message.
- Optional: prune old messages in an alarm; presence via `room`.

### Code review instructions
- Start with `apps/chat/actor.js` (the security boundary), then `apps/chat/app.js` `ask()`/`update()`, then `chat.js`.
- `node --test apps/chat/test/chat.test.js`; `GOWORK=off go test -tags sqlite_fts5 -count=1 -run TestChatApp ./pkg/host/`.

### Technical details
- Message: `messages/<9 base36 ms>-<6 random>` `{kind:'person', author, name, text, at}`; reply `{kind:'llm', author, askedBy, name, replyTo, text, status: pending|streaming|done|failed, error?, truncated?, at, updatedAt}`.
- Person: `people/<vis_…|usr_…>` `{name, key, since, at}`.
- Agent session key `chat:room:default` (sessions are per person per store already).

## Step 2: Local end-to-end run with two browsers, and the help page

With the app and its tests committed, I ran it for real: a built `slop serve --local --llm fake` on a free port with a throwaway data dir, the CLI logged in as the admin through the device flow, the admin steps from the brief, and a Playwright script in which two separate browser contexts join through one invite (`--uses 2`), chat, ask `@llm`, and a third context is refused. It passed on the first run, with no page errors. I then wrote `slop help chat` (`pkg/doc/applications/03-chat.md`, an `Application` section like pinboard's and grove's) and a short `apps/chat/README.md`, and ran the full suite.

The run confirmed the design end to end: messages show live in the other view within the polling interval of the script (≤ 100 ms), the bot's placeholder appeared in the other person's view 21 ms after Bea pressed Enter, and the finished answer was in both views 137 ms after sending (fake engine). Every document in `messages` has `by` = the guest who acted, even though the actor wrote it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** prove the app works through the real shell, invites and agent, save the scripts and redacted output in the ticket, write the docs.
**Inferred user intent:** confidence that the invite + guest LLM path works as advertised before using it with real people.
**Commit (code):** 4e47048 — "doc: slop help chat, and a README for apps/chat"

### What I did
- Built `/tmp/…/scratchpad/slop` with `GOWORK=off go build -tags sqlite_fts5 ./cmd/slop`.
- `scripts/01-local-e2e/run.sh <bin> <apps/chat> <scratch> <port> <shots>`: config with only `listen`, server with `--local --llm fake --admin-email admin@example.com`, device login approved over HTTP (from SLOP3-027/029), then `store new chat`, `push`, `store new lobby --app chat --type chat`, `mount set apps.localhost:<port> /lobby lobby`, `app status lobby`, `policy set chat sample @guest on`, `llm set @guest on --budget 50000`, `invite new lobby --level interact --uses 2 --hours 24 --url …` (URL handed to the browser script through a file, never printed), then `e2e.cjs`, then `invite ls`, `docs ls … people/messages`, `llm ls`. Output piped through a redacting `sed` (`slp_`, `k_…`, `Bearer`, `"secret"`). The trap stops the server and deletes the data dir, creds, config and the URL file.
- `scripts/01-local-e2e/e2e.cjs` (CommonJS so `NODE_PATH` finds Playwright 1.61.1 in `~/.npm/_npx/420ff84f11983ee5/node_modules`): Bea (1100×760) joins; Cy (390×760, phone width) tries the name "bea" (refused: taken), then "Cy"; they exchange messages; Bea sends `@llm hello`; both views wait for `li.llm.done` with `echo: Bea: @llm hello`; Cy renames to Cyrus and Bea's view shows Cy's earlier message under "Cyrus"; Shift+Enter keeps a newline; screenshots; a third context opens the link and sees the used-up message. Every context and the browser are closed in `finally`.
- `pkg/doc/applications/03-chat.md` (`slop help chat`), `apps/chat/README.md`.
- Full suite: `GOWORK=off go test -tags sqlite_fts5 -count=1 ./...` → exit 0, 32 packages `ok`.

### Why
- A node Playwright script rather than the MCP browser: the test needs three isolated cookie jars (three guests); separate `browser.newContext()`s give that directly, and the script is re-runnable from the ticket.
- The page runs inside the shell's iframe on a sandbox origin, so the script drives `page.frameLocator('iframe')`.

### What worked
- `run.sh` exit 0; the trace is `scripts/01-local-e2e/output.txt`. Key lines:
  - `cy: tries "bea": "bea" is taken: pick another name`
  - `cy sees the bot reply appear after 21 ms: llmbotasked by Bea08:24 PMthinking…`
  - `bea sees the answer: llmbotasked by Bea (you)08:24 PMecho: Bea: @llm hello`
  - `cy sees the answer:  llmbotasked by Bea08:24 PMecho: Bea: @llm hello`
  - `a third browser: "This link has expired, was used up or was revoked."`
  - `no page errors` / `E2E OK`
  - `invite ls`: `MAXUSES 2  USED 2  USES 2`.
- Screenshots: `scripts/01-local-e2e/shots/01-bea-desktop.png`, `02-cy-phone.png`, `03-third-person-refused.png`. Checked by eye: names coloured per person, "(you)" on one's own messages, the bot reply tinted with a BOT badge and "asked by Bea", the phone layout fits 390 px with no horizontal scroll.
- `grep` for unredacted `slp_`/`k_`/`Bearer` values in the saved output: 0 hits. No server process left; data dir deleted.

### What didn't work
- My own shell slip while reading CLI help: `for c in "store new" …; do $S/slop $c --help; done` in zsh passes `"store new"` as one word, and slop answered `error: unknown command "store new" for "slop"` followed by `If this is an app's alias, name a store after it (\`slop pb <board> …\`)…` — the alias hint sent me looking in the wrong direction for a moment; `bash -c "$S/slop $c --help"` fixed it.
- Looking for a Playwright install with `find / -maxdepth 6 -type d -name playwright-core` ran past the 2-minute tool timeout and was moved to the background; I stopped it (TaskStop) and found Playwright in `~/.npm/_npx/*/node_modules` instead.

### What I learned
- The fake engine answers in one piece, so the run shows pending → done but not intermediate streaming states; the throttled streaming path is covered by the node tests (`throttle`, `ask()` with two `onText` chunks), and needs a real model to see on screen.
- `slop mount set` prints `note: 'guests cannot read lobby: signed-in visitors with a grant can; grant @guest view to make it public'` — correct, but for an invite-only room that is exactly what you want; the note reads like a warning to fix.

### What was tricky to build
- Nothing new in this step; the only care point was keeping the invite secret out of the trace: the URL goes from `invite new -o json` into a file read by `$(cat …)` as an argument to node, the JSON is printed through the redacting `sed`, and the file is deleted in the trap.

### What warrants a second pair of eyes
- The help page's statements about invites (used-up link refuses people it let in; `?k=` removed from the address bar) are from reading `pkg/registry/invites.go` and `pkg/doors/pages/assets/shell.js`, and the first is asserted in `TestChatApp`.

### What should be done in the future
- Run once against slop.yolo (staging) with a real model to see streaming and the system prompt's behaviour.

### Code review instructions
- `ttmp/…/scripts/01-local-e2e/run.sh` and `e2e.cjs`; re-run: `NODE_PATH=~/.npm/_npx/420ff84f11983ee5/node_modules ./run.sh <slop binary> <worktree>/apps/chat <scratch> <free port> ./shots`.

### Technical details
- Timings above are from the fake engine on a local server; they show the live path (actor commit → db subscription → other view), not model latency.

## Friction log

- **Can rules express "own messages in a shared collection"?** Looked first: `slop help capability-db` ("Levels and rules"), `03-access-control.md`. Docs answered: **yes**, clearly — `{self}` only as the last segment, and capability-db says `write: "self"` is "the way to say 'only through an action'". Guestbook's `sign` was the right template. Cost: ~3 tool calls. Would have saved a minute: a sentence in capability-db like "a chat or comment list where people edit only their own entries needs an actor; see guestbook".
- **Is the actor `ctx.fail` code free-form?** Looked: `40-actors.md` lists five suggested codes. Docs: **partly** (no statement whether other codes pass). Read `pkg/actor/actor.go` (`fail`). Cost: 2 tool calls. Fix: say "any code string reaches the caller as `e.code`".
- **How are app tests run?** Looked: Makefile, `apps/pinboard/test`, `pkg/host/examples_test.go`. Docs: **partly** — grove's README names `node --test …`; nothing says node app tests are not part of `go test ./...` and not in CI. Cost: ~5 tool calls. Fix: a "Testing an app" section in `building-apps` naming the two layers (node tests by hand, Go host tests via `appDir` + `rpc(... "slop.call" ...)` + `openView(..., invite)`) with a skeleton.
- **`node --test <dir>`** failed with `Cannot find module …/apps/chat/test` (Node 24). Guessed the fix (pass the file). Cost: 1 call. Fix: grove's README already shows a file path; an app-testing doc should too.
- **Host test helpers (`openView` with an invite, `rpc`, `appDir`, agent HTTP endpoints)**: copied from `access_test.go`, `examples_test.go`, `agent_test.go`. Worked first time. Cost: ~6 tool calls of reading. A short "host test cookbook" comment at the top of `harness_test.go` would make this one read.
- **How a test learns a guest's visitor id**: no rpc for `user.me` used in tests and I didn't find the method name quickly (grep for `"user.me"` found nothing); worked around by reading `people` with `docs.ls` as admin. Cost: 3 calls.
- **Re-opening a used-up invite** (`invite_invalid` for someone it already let in): docs (`access-control`, "Invitations") say "Opening it again by someone it already let in uses nothing" — true only while uses remain. Misleading by omission. Read `pkg/doors/pages/live.go`, `siteinvites.go`, `pkg/registry/invites.go`. Cost: ~5 calls. Fix: either the registry change or a doc sentence "once used up, the link answers `invite_invalid` to everyone; people it let in open the page without it".
- **Worked well first try**: `require('./chat.js')` of a UMD file in the actor; `agent` granted to invited guests with `policy sample @guest` + `llm @guest`; `llm.Fake` answering a guest's session; the agent help page's API table and error table were enough to write `ask()` without reading source.
- **Finding Playwright for a node e2e script**: looked in the repo (`web/*/node_modules`: none), then old ticket scripts (`SLOP3-000 …/lab/test/ui.mjs` imports `playwright`), then `find /` (timed out after 120 s, stopped). Found it in `~/.npm/_npx/*/node_modules`. Docs: **no** (nothing in the repo says how app e2e tests are run in a browser). Cost: ~5 calls and ~2.5 minutes. Fix: a pinned Playwright dev dependency and a small "drive an app through the shell" helper (open a mount with an invite in N contexts, `frameLocator('iframe')`), named in `building-apps`.
- **E2E server + CLI login**: copied `SLOP3-029/scripts/04-live/live.sh` and `SLOP3-027/scripts/12-g3a/approve-device.sh`. Worked first time. Cost: 1 read. Fix: promote that device-approval snippet into a repo script (`scripts/dev-login.sh`) — every ticket re-copies it.
- **CLI help in a loop** (my zsh quoting slip) produced `error: unknown command "store new" for "slop"` + `If this is an app's alias, name a store after it…`; the alias hint is noise when the real cause is an unknown command name. Cost: 1 call. Fix: show the alias hint only when the first word is not a known command group.
- **`slop mount set` note** `guests cannot read lobby: … grant @guest view to make it public` during an invite-only setup: correct but reads like a to-do. Cost: none (I knew). Fix: add "or send an invite (`slop invite new`)".
- **The app runs in an iframe** (shell + sandbox origin): page-runtime explains it; `frameLocator('iframe')` worked first time. Docs: **yes**.
- **Two/three isolated guests**: separate Playwright browser contexts = separate guest cookies; worked first time. Docs (access-control) say a guest is "the same guest again, by their cookie" — enough to predict this. **Yes**.
- **Help page placement**: found `pkg/doc/applications/01-pinboard.md` by grepping for `Slug: "pinboard"`; `pkg/doc/doc.go` embeds `applications/`. `TestEveryPageLoads` checks it. Docs: **partly** (no doc says app guides go in `pkg/doc/applications/` with `SectionType: Application`). Cost: 3 calls.
