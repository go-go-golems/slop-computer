# Chat

A chat room: people join through an invite link, pick a display name, and ask an `@llm` bot that answers in the room (the `agent` capability, paid by whoever asked). Setup, who pays, how invite use limits count, what participants can and cannot do: `slop help chat` (`pkg/doc/applications/03-chat.md`).

| File | What |
| --- | --- |
| `chat.js` | the room's rules (names, messages, `@llm`, the bot's context), shared by the page, the actor and the tests |
| `actor.js` | `setName`, `post`, `botUpdate`: every write, with the caller as author |
| `app.js` | `createRoom` (state, subscriptions, the bot run; no DOM) and the DOM view |
| `test/chat.test.js` | `node --test apps/chat/test/chat.test.js`; server side: `TestChatApp` in `pkg/host/chat_test.go` |
