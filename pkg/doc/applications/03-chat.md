---
Title: "Chat: a chat room with an @llm bot"
Slug: "chat"
Short: "Deploy apps/chat, let people in with a use-limited invite link, give them the @llm bot, and what each person can and cannot do in the room."
Topics:
- apps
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
- level
- budget
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: Application
---
Chat (`apps/chat`) is a small multi-person chat room. People open it from an
invite link, pick a display name, and talk; anyone who writes `@llm` in a
message gets an answer from a bot that everyone in the room sees as it is
written. The bot runs on the `agent` capability and is paid for by **the
person who asked** it. Each room is its own store.

This page covers setting up a room, who pays for the bot, how the use limit
of an invite counts, what people may do in the room, and its limits.

## Set up a room

As a server admin (or a store owner with LLM rights to give):

```bash
slop store new chat && slop push apps/chat --store chat         # the app, once
slop store new lobby --app chat --type chat                     # a room
slop mount set apps.example.com /lobby lobby                    # where it lives
slop policy set chat sample @guest on                           # the bot may answer guests in this app
slop llm set @guest on --budget 50000                           # guests may spend: 50,000 tokens each per month
slop invite new lobby --level interact --uses 5 --hours 168 --url https://apps.example.com/lobby
```

The last command prints the link (`…/lobby?k=k_…`) once: send it to the
people you want in the room. `slop docs set lobby room/meta --data
'{"title":"Lunch crew"}'` gives the room a title.

Without the `policy` and `llm` lines the chat works, and `@llm` explains to
each person why the bot cannot answer them.

## Who pays

`agent` sessions belong to one person in one store, and each model round is
charged to that person's monthly budget. So the bot's answer to Bea is paid
by Bea, and the room shows it: every bot message says "asked by Bea".

- `slop llm set @guest on --budget N` gives **every guest on the server** N
  tokens a month, in every app whose `sample` policy is on for `@guest`.
  Budgets are per person per month across all apps (`slop help llm-access`).
- Signed-in members use their own LLM access (`slop llm set @member …` or a
  per-person row); `@guest` covers them too unless a more generous row
  applies.
- `slop llm ls` shows the rows; `slop people ls --kind guest` the guests.

## How the use limit counts

- `--uses 5` lets in five **people**. Each first open of the link by a new
  browser makes a guest (`vis_…`) and a grant `via inv_…`, and uses one.
- The same person opening it again **while uses remain** uses nothing. The
  page takes `?k=…` out of the address bar after the first open, so reloads
  and bookmarks of the room do not resend it.
- Once all uses are taken, the link answers "This link has expired, was used
  up or was revoked" to everyone, **including the people it let in** if they
  click the original link again; the page offers "Try without it", which
  opens the room from their grant.
- A guest is a cookie. Another browser, a private window or cleared cookies
  is a new person and takes another use, and loses the old name (the old
  guest can still be seen in `slop docs ls lobby people`). People who want
  to keep their seat across devices should sign in.
- A guest who signs in (the page's **Sign in**, or registering) and answers
  **Keep it** when asked keeps everything: the invitation's grant becomes
  the account's (so the room stays open even with the link used up), and
  the room's `claim` reactor gives the account the guest's name and
  messages (`people/<vis_…>` becomes `people/<usr_…>`; `author` and
  `askedBy` are re-attributed). See `slop help access-control`, "A guest who
  signs in".
- `slop invite ls lobby` shows `used`; `slop invite rm inv_…` revokes the link
  and every grant it gave, at once.

## What people can do

Everything a person writes goes through the room's actor (`apps/chat/actor.js`),
which stamps the author from who is calling, never from the page:

| Action | Who | Checks |
| --- | --- | --- |
| `setName` | `interact` | 1–32 characters, one line; unique in the room ignoring case; not `llm`, `bot`, `system`, `admin` |
| `post` | `interact`, with a name | 1–2,000 characters; at most 30 messages a minute; with `bot: true` and an `@llm` mention it also creates the bot's reply, and refuses `run_active` while the person has one in flight |
| `botUpdate` | the person who asked | only their own bot reply, only until it is `done` or `failed` |

The db rules make `people` and `messages` writable only by the actor
(`write: "self"`); `room` (the title) by admins.

A participant **can** still:

- write any text into a bot reply they asked for: the bot runs in the
  asker's page, so the server cannot tell the model's words from theirs.
  The room always shows who asked;
- leave a reply unfilled: it shows "thinking…", then "interrupted" after 90
  seconds without an update;
- post up to 30 messages a minute and rename themselves as often as they
  like (to any free name).

## How the bot answers

The asker's page opens its `agent` session `chat:room:default` with a short
system prompt (a concise participant in a group chat), sends
`"<name>: <message>"` with the room's last 50 messages (at most 32 KiB) as
`context`, and writes the answer into the room every 400 ms while it
streams, then marks it `done` or `failed` with a plain reason (no LLM access,
budget used up, no model). Closing the page while the bot answers leaves the
reply "interrupted".

With `slop serve --llm fake` the bot answers `echo: <name>: <message>`.

## Data

| Path | Body |
| --- | --- |
| `people/<vis_…\|usr_…>` | `{name, key, since, at}` |
| `messages/<time>-<random>` | `{kind: "person", author, name, text, at}` |
| | `{kind: "llm", author, askedBy, name, replyTo, text, status, error?, truncated?, at, updatedAt}` |
| `room/meta` | `{title}` |

The page shows the latest 200 messages. Nothing is pruned: a store holds at
most 25,000 documents (`slop docs rm lobby --paths …` to clear old ones).

## Tests

```bash
node --test apps/chat/test/chat.test.js                                    # rules and the page controller
GOWORK=off go test -tags sqlite_fts5 -run TestChatApp ./pkg/host/          # invites, names, rules, bot replies, a guest's agent session
```

## See Also

- `slop help capability-agent` — sessions, `send` with `context`, errors
- `slop help llm-access` — budgets and the `sample` policy cell
- `slop help access-control` — invitations, guests, levels
- `slop help capability-db` — rules and `write: "self"`
- `slop help actors` — actions and `ctx.visitor`
