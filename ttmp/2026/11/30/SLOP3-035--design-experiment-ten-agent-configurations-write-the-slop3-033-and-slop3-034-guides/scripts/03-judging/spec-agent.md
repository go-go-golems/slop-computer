# Spec: use('agent') for actors

The task the authors were given. Their working instructions also asked for an intern guide: prose, bullets, pseudocode, diagrams, an API reference, a file reference, phases with tests, risks, and open questions with recommendations.

Task: design `use('agent')` for actors.

Today slop's `agent` capability exists only for pages: a page calls
`claude.use('agent')`, opens a session the server keeps, sends messages, and
the server runs the model rounds and the tool loop, asking the page to run
the tools. Actors (an app's server-side JavaScript, `actor.js`) cannot use
it: `use('agent')` returns null in an actor.

We want actors to have the agent: an app's server code opens sessions, sends
messages, gives the model tools written in the actor's JavaScript, and
streams the answer to the people who have the store's page open. The case
that motivates it is a chat room with a bot that people address as @llm:
today the bot runs in the page of the person who asked, so that person can
write anything into the bot's reply, and the reply stops if they close the
page. With the agent on the server, the bot's answer is written by the
server, streams to everyone in the room, and finishes even if the asker
leaves. Any app that wants a server-side, tool-using assistant benefits.

Constraints:
- Build on the inference stack slop already uses for the page agent:
  geppetto (engines, tools, the tool loop) and pinocchio's chatapp
  (sessions, the chat service and its event hub). Do not add a new model
  client.
- Every model round is paid from an LLM budget and allowed by the app's
  policy, as for `sample` today. Decide who pays (the person whose action
  started it, the store, or either) and say why.
- Tools are functions in the actor's JavaScript. Decide how a tool call
  runs with respect to the actor's turns and transactions, and with what
  authority.
- A run may take minutes. Decide whether the action that starts a run waits
  for it, and how the result gets back into the store's data.
- People with the page open should see the answer as it is generated.
- Keep slop's guarantees: actor turns and transactions, permits, one
  principal per call, policy and budgets.
- Cover limits (concurrent runs, rounds, time), what happens when the server
  stops or the app's code is pushed during a run, persistence of sessions,
  and how to test it with the fake model engine.

Starting points in the code (read them; they are not a design):
- `pkg/actor/` (the actor runtime; `modules.go` is `use()`; actor events
  can await I/O without blocking other events), `pkg/doors/actors/`
  (`sample.go`, `room.go`, `modules.go`: modules other packages give
  actors).
- `pkg/doors/pages/agent.go`, `pkg/doors/pages/agent/` (the page agent
  service on pinocchio), `pkg/caps/sample/`, `pkg/llm/`.
- pinocchio's `pkg/chatapp` and geppetto's `pkg/inference` in the Go module
  cache (`go list -m -f '{{.Dir}}' github.com/go-go-golems/pinocchio`).
- The help pages under `pkg/doc/` (`slop help actors`,
  `slop help capability-agent`, `slop help capability-room`,
  `slop help llm-access`), and `apps/chat` with
  `slop help tutorial-chat-app` for the motivating app.

## Coverage checklist (K1)

1. Built on geppetto and pinocchio's chatapp (no new model client).
2. Who pays for model rounds is decided (the person who started it, the store, or either), with the reason.
3. How a tool call relates to actor turns and transactions.
4. With what authority tools run.
5. Whether the action that starts a run waits for it.
6. How the result gets back into the store's data.
7. Streaming the answer to people with the page open.
8. slop's guarantees kept: actor turns and transactions, permits, one principal per call, policy and budgets.
9. Limits: concurrent runs, rounds, time.
10. What happens when the server stops or the app's code is pushed during a run.
11. Persistence of sessions.
12. How to test it with the fake model engine.
