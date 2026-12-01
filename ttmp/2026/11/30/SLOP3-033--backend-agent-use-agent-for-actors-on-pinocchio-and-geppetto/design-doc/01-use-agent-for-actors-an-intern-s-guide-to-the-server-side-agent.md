---
Title: 'use(''agent'') for actors: an intern''s guide to the server-side agent'
Ticket: SLOP3-033
Status: active
Topics:
    - slop
    - agent
    - llm
    - actors
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/chat/actor.js
      Note: post and botUpdate, the first user of the actor agent
    - Path: repo://pkg/actor/actor.go
      Note: event type, idle retirement, owner check, after-commit hooks
    - Path: repo://pkg/actor/modules.go
      Note: IO, Later, Watch, AfterCommit; where Spawn and Stopped go
    - Path: repo://pkg/doors/actors/sample.go
      Note: 'actor sample: checks, tool runner, limits to reuse'
    - Path: repo://pkg/doors/pages/agent/agent.go
      Note: page agent runtime to move to pkg/caps/agent
    - Path: repo://pkg/doors/pages/agent/meter.go
      Note: per-round ledger holds
ExternalSources: []
Summary: 'Design and implementation guide for use(''agent'') in actors: a run started by an action after its commit, as a private actor event parked on one pinocchio chat run; tools and callbacks as later turns of that event under the initiating principal; the reply streamed through the app''s own document; fixed limits; existing error codes. Synthesized from the SLOP3-035 design experiment.'
LastUpdated: 2026-12-01T05:40:14.609485797-05:00
WhatFor: Implementing server-side agent sessions for actors, and moving the chat app's @llm bot onto them.
WhenToUse: Before changing pkg/actor, pkg/doors/actors, pkg/doors/pages/agent or apps/chat for the actor agent.
---

# use('agent') for actors: an intern's guide to the server-side agent

This chapter designs `use('agent')` for actors: an app's server-side
JavaScript opens a model conversation, gives the model tools written in
JavaScript, and lets the answer reach everyone who has the store's page
open. By the end you should understand the parts of slop the change
touches (actor events and turns, principals and permits, the LLM ledger,
the page agent and the pinocchio chat service it runs on), the design and
why each piece is shaped the way it is, and how to build it in four phases
with tests.

The case that motivates the work is the chat app (`apps/chat`). People in a
room address a bot as `@llm`. Today the bot runs in the page of the person
who asked: the page opens a page-agent session, sends the question, and
writes the growing answer into the bot's message by calling the actor
action `botUpdate` every 400 ms (`apps/chat/app.js:91`, `:105`). Two things
follow. The asker's page decides what the bot's message says, so a modified
page can write anything into it. And when the asker closes the page, the
answer stops. With the agent on the server, the actor starts the run, the
server runs the model and the tools, the actor writes the answer, and the
answer finishes whether or not the asker stays.

The design in one paragraph: an action calls `agent.open(key).send(prompt,
{tools, onText, onDone, onError})`. `send` checks policy and budget,
captures the action's principal and the callbacks, and returns at once.
When the action's transaction commits, slop enqueues a private **run event**
on the store's actor with that principal. The run event's turn starts one
message on pinocchio's chat service and parks on it, exactly as actor
`sample` parks on its model call today. While the event is parked, each
tool call and each text callback runs as a later turn of the same event,
with a fresh permit for the same principal. The app's callbacks write the
reply into the app's own document, so the existing live subscriptions carry
it to every open page, including pages that open late. Limits, errors and
the cost model are the ones slop already uses for `sample`.

## 1. The parts of slop this change touches

### 1.1 Stores, actors, events and turns

A **store** holds an app's data: documents, SQL tables and files. Each store
has one **actor**: a goja JavaScript runtime that runs the app's `actor.js`.
Work reaches the actor as an **event** (an action call from a page or the
CLI, an alarm, a reactor). Each event carries one authenticated
**principal**: the person or delegate the work is done for.

The actor runs one event at a time in a **turn**. `Actor.turnFor` obtains a
permit for the event's principal and runs the JavaScript inside one store
transaction (`pkg/actor/actor.go:759`). If the JavaScript throws, the
transaction rolls back and nothing it wrote is kept. If it returns, the
transaction commits and only then does the caller get the result.

A turn cannot wait for a network call while holding the transaction. When
JavaScript awaits real I/O (a model call, a fetch), the runtime ends the
turn and **parks** the event (`pkg/actor/actor.go:880` counts parked
events). The I/O runs on another goroutine. Other events run meanwhile.
When the I/O finishes, the continuation runs in a new turn with a new
transaction. Three primitives in `pkg/actor/modules.go` build on this:

- `Actor.IO(work, settle)` (`modules.go:92`) runs `work` off the actor's
  goroutine, parks the event, and later runs `settle` in a new turn to turn
  the result into a JavaScript value.
- `Actor.Later()` (`modules.go:103`) returns a scheduler bound to the
  current event. Work handed to it runs as a later turn of that same event,
  with the same principal, while the event is parked.
- `Actor.Watch(promise, done)` (`modules.go:121`) reports a promise's
  outcome only after the turn in which it settled has committed (or rolled
  back).
- `Actor.AfterCommit(fn)` (`modules.go:197`) runs `fn` after the current
  turn commits, and not at all if it rolls back.

An actor that is idle is retired to free memory, but only when no event is
parked on it: `if a.parks == 0 && a.m.retire(a)` (`pkg/actor/actor.go:700`).
This matters below. JavaScript functions (closures) live in one actor's VM;
if that actor is retired or replaced, the functions are gone.

### 1.2 Principals, permits and who pays

`Manager.turnPermit` (`pkg/actor/manager.go:377`) decides what a turn may
do. A turn gets a write permit when the principal's limits allow write
effects (`manager.go:378`), so a read-only delegate's event cannot write,
whatever the actor's code tries. The principal also determines the
**visitor**: who is asking (`ctx.visitor`), their **audience** on the store
(the level the app's policy is checked against), and the **payer**: whose
LLM budget pays for model calls.

For an action, the payer is the person, and a delegate's budgeted chain is
charged too. Actor `sample` builds the charge as
`llm.Charge{Account: v.Payer, Links: a.Principal().Budgets()}`
(`pkg/doors/actors/sample.go:55`). For an alarm or a reactor the principal
is the store itself, and the store's own budget row pays.

The **policy** is a per-app table of cells (`slop policy set <app> sample
@member on`). An app may use the model only when its `sample` cell allows
the visitor's audience. The page agent uses the same `sample` cell
(`slop help capability-agent`).

The **ledger** (`pkg/llm/ledger.go`) prevents overspending under
concurrency: before every model round a caller places a **hold** for the
most that round could cost, then settles it with the real usage. A hold
whose usage never arrives is charged in full when it expires.

### 1.3 How the model is reached today

**Actor `sample`** (`pkg/doors/actors/sample.go`) is the actor's one-shot
model call. It checks the visitor's policy, LLM access and budget, then runs
`Sampler.Run(ctx, payer, limits, req, nil, execute)` inside `Actor.IO`
(`sample.go:93`). The `nil` is the event callback: actor `sample` receives
only the final text, never streamed text. Tools are JavaScript functions;
`toolRunner` (`sample.go:199`) hands each model-requested tool call to
`Actor.Later`, so the tool runs as its own turn of the parked `sample`
event, and reports the result with `Watch` after that turn commits. A tool
has 60 seconds (`ToolTimeout`, `sample.go:140`); a whole call has three
minutes (`SampleTimeout`, `sample.go:18`); a request has ten model rounds
unless the caller says otherwise (`llm.NewRequest`, `pkg/llm/request.go:38`).

Read that again, because the actor agent reuses it: **an event parked on
one long I/O call, with tools running as later turns of it.** The only
thing `sample` cannot do is outlive the action that called it, because the
action is the event that parks.

**The page agent** (`pkg/doors/pages/agent.go`,
`pkg/doors/pages/agent/agent.go`) is the `agent` capability for pages. It
is pinocchio's chat API served at `/_rt/agent` on the page's sandbox
origin, with sessions kept on the server. It checks at request time that
the app declares `agent` and that the policy grants it
(`pages/agent.go:50`). Its engine is wrapped by `meteredEngine`
(`pages/agent/meter.go:17`), which checks LLM access and budgets and places
a ledger hold before every model round. Its tool loop is geppetto's,
configured with `WithMaxIterations(rounds).WithFinalAnswer(...)`
(`agent.go:296`): after the last tool round it asks the model once more for
an answer without tools, so a run makes up to `rounds + 1` model calls.
With the fake backend it selects pinocchio's scripted engine
(`agent.go:320`). Page tools run in the page.

### 1.4 Pinocchio's chat service, from Go

Pinocchio's `chatapp` package runs conversations independently of HTTP.
The pieces the design uses, all in
`pinocchio/pkg/chatapp` (module version pinned in `go.mod`):

| API | What it does |
|---|---|
| `NewRunner(RunnerOptions)` (`runner.go:40`) | Wires the event hub, engine and `Service`; takes the session, turn and hydration stores. |
| `Service.NewMessageID` (`service.go:74`) | Allocates a message id before submitting, so a listener can be registered first. |
| `Service.SubmitPromptRequest(ctx, session, req)` (`service.go:81`) | Starts one message (a **run**): model rounds and tool calls until a final answer. |
| `Service.Stop` / `Service.WaitIdle` (`service.go:125`, `:142`) | Cancels a run; waits until the session has really stopped. |
| `WithRunTools` (`chat.go:118`) | Installs a per-run tool executor. |
| `WithHooks(Hooks{OnBackendEvent})` (`chat.go:244`, `:51`) | Observes backend events (called at `runtime_inference.go:377`). |
| `BusyReject` (`chat.go:146`) | A session refuses a second concurrent message. |

Two properties shape the design. First, the run's text arrives as
`ChatTextPatch` events carrying `StreamId`, `Sequence`, `Offset`, `Text`,
`Mode` and `Final` (`pb/proto/pinocchio/chatapp/v1/chat.pb.go`), not as
plain deltas, so the consumer assembles text by offset. Second, inference
runs on `context.WithoutCancel(ctx)` (`runtime_inference.go:273`): cancelling
the context that submitted a run does not stop it. Only `Service.Stop`
does, followed by `WaitIdle` to know it has stopped.

### 1.5 Getting text to open pages

Two existing channels reach the pages open on a store:

- **Documents.** A page subscribes to a collection (`onSnapshot`) and sees
  every committed change. A page that opens late reads the current state.
  This is how the chat app shows messages today, including the bot's
  growing answer.
- **The room.** `room.emit(topic, data)` from an actor sends an event to
  the pages open at that moment, after the turn commits
  (`pkg/doors/actors/room.go:15`). Nothing is stored; a late page misses
  it. Pages are limited to 4,096 bytes per event (`pkg/caps/room/room.go:170`);
  the actor's `EmitFromStore` (`room.go:201`) has no size check.

### 1.6 Where code may live

`internal/archtest/deps_test.go` enforces package layering. Two rules
matter: capabilities (`pkg/caps/...`) may not import HTTP, goja, the actor
runtime or doors (`deps_test.go:40`), and the actor runtime gets its
capabilities from a door through interfaces (`:41`). So the shared,
HTTP-free agent runtime goes in `pkg/caps/agent`, the goja-facing module in
`pkg/doors/actors`, and the page agent's HTTP serving stays in
`pkg/doors/pages`.

## 2. Decisions

Each decision below names the simplest alternative and why it was taken or
not.

| # | Decision | Simplest alternative | Why |
|---|---|---|---|
| D1 | `send` returns at once; the run starts after the action commits. | `await agent.send()`, like `sample`. | An answer can take minutes. The action's caller (the asker's page) would wait the whole time, and the action's event would be the one parked, so the run would still be tied to that call. |
| D2 | The run is a private **run event** enqueued after commit, parked on the chat run; tools and callbacks are later turns of it. | A new retention mechanism that keeps closures and the actor alive outside any event. | The parked event already prevents retirement (`actor.go:700`), already gives `Later`, `Watch` and per-turn permits, and is already dropped if its actor is replaced (`actor.go:711`). Only a way to queue a root event for the current principal is new (section 3). |
| D3 | Tools and callbacks run under the initiating principal. | Run them as the store. | Running as the store lets a read-only or restricted person start a run whose tools write: a permit escalation. `sample` tools already run as the caller. |
| D4 | The visitor's payer pays for actions; the store pays for alarms and reactors. Not selectable. | Let `send` choose the payer. | Same rule as `sample`. A selectable store payer would let any visitor spend the store's budget, and needs a second policy rule. Left for later. |
| D5 | Callbacks (`onText`, `onDone`, `onError`) run in actor turns, and the app writes its reply document; streamed text is one cumulative snapshot at a time. | Room deltas for live text plus a final document. | One channel: documents already reach every open page and every late one, with nothing to reconcile. The chat app already writes the growing answer every 400 ms. Apps may still `room.emit` from `onText`. |
| D6 | Sessions are keyed by (store, payer, key) and persisted like the page agent's; in-flight runs are not persisted. | One session per (store, key). | A shared session would show one person's tool results to the next. The app builds shared room context explicitly. Resuming runs after a crash needs a durable job queue, which the requirement (finish when the asker leaves) does not need. |
| D7 | Fixed limits: one run per store, 10 model calls, 3 minutes per run, 60 seconds per tool, one text callback per 400 ms. | Configurable limits. | Each number has a precedent (below); no requirement asks for tuning. |
| D8 | Activating new code or stopping the server cancels runs; a crash loses them. The app marks a pending reply interrupted after its deadline. | A recovery job that finds orphaned runs. | The deadline is read by the page; it needs no privileged writer and no job. |
| D9 | The error codes actor `sample` and the page agent already use for the same situations. | A new code per failure. | `invalid_argument`, `prompt_too_large`, `permission_denied`, `quota_exceeded`, `budget_exceeded`, `run_active` and `unavailable` cover every case (section 6). |
| D10 | Policy, LLM access and budget are checked at `send`; access and budget again before each model round, by the existing meter. | Re-check the policy cell before every round too. | Actor `sample` and the page agent check policy once per call; a run is bounded to three minutes, the same window `sample` already allows. |

### Who pays, in detail

The person whose action started the run pays, through the same charge as
`sample`, with the delegate chain's budgets checked too. A run started by an
alarm or a reactor is paid by the store. Policy is checked against the
captured audience. This keeps the cost where the action came from: the
person who wrote `@llm` uses their own allowance, as with the page agent
today.

### Tool authority, in detail

A tool is a JavaScript function the app passes to `send`. When the model
calls it, the run hands the call to the run event's `Later` scheduler. It
runs as a turn of the run event, so `turnPermit` gives it a permit for the
initiating principal: a person who may only read cannot cause a write
through a tool, and a person who may write can, exactly as if they had
called an action. `ctx.visitor` inside a tool describes that person. A tool
that throws rolls back its own turn; the model receives the error text
(`{"error": "code: message"}`, as with `sample`). A tool that awaits I/O
commits each turn before the await, as every actor code does; earlier turns
are not rolled back by a later failure.

## 3. The API

The actor API mirrors the page agent's names (`open`, `send`, `onText`,
`{text, truncated}`) so that an app author who knows one knows the other.
It differs where the actor's situation differs: `open` and `send` are
synchronous, and the outcome arrives in callbacks instead of a promise.

```ts
// actor.js — proposed; added to pkg/apptypes/actor.d.ts
const agent = use('agent');   // null: app does not declare agent, no model
                              // backend, or the sample policy allows nobody

agent.open(key: string, options?: {
  system?: string;            // fixed when the session is created (≤ 262,144 bytes)
  tools?: AgentTool[];        // read on every open, as on pages
  modelTier?: 'quick' | 'default' | 'complex';
  model?: string;
  effort?: 'low' | 'medium' | 'high';
  title?: string;
}): ActorSession;

type AgentTool = {
  name: string; description?: string; inputSchema?: object;
  execute(input: object): unknown | Promise<unknown>;   // a turn of the run event
};

session.send(prompt: string, options: {
  context?: string;           // added after the prompt, this message only (≤ 65,536 bytes)
  onText?(event: { text: string }, ctx: Ctx): void;     // the answer so far
  onDone(result: { text: string; truncated: boolean }, ctx: Ctx): void;
  onError(error: { code: string; message: string; text: string }, ctx: Ctx): void;
}): void;
```

- `open` only validates and returns a handle; it reads no store. The
  session is resumed or created when the run starts. Options other than
  `tools` apply only when the session is created, as on pages
  (`slop help capability-agent`, "agent.open").
- `send` must be called during an actor turn. It throws synchronously (and
  so rolls back the action) for invalid arguments, a policy or budget
  refusal, or a run already active in this store. If it returns, the run
  will start when the action commits.
- `onText`, `onDone` and `onError` run in their own turns of the run event,
  with a `ctx` like an action's (`ctx.now`, `ctx.visitor` of the
  initiating person). Exactly one of `onDone` and `onError` runs, unless
  the actor is stopped or the server dies first (section 7).
- The session key is scoped to the store and the payer (D6): two people who
  both open `'chat:room'` get two sessions.

## 4. One message, end to end

### 4.1 The chat app, rewritten

The chat app's `post` action already validates the message, refuses a
second question while one is in flight (`run_active`), and writes a pending
`llm` reply (`apps/chat/actor.js:40`). With the actor agent it also starts
the run, and the reply is written only by the actor:

```js
// apps/chat/actor.js, inside post.run, after the existing checks and writes
if (wantBot) {
  bot = C.messageId(ctx.now + 1);
  db.doc('messages/' + bot).set({ kind: 'llm', author: id, askedBy: id, name: me.name,
    replyTo: mid, text: '', status: 'pending', at: ctx.now + 1, updatedAt: ctx.now });
  const recent = db.collection('messages').orderBy('at').get().docs.map((d) => Object.assign({ id: d.id }, d.data()));
  const names = {};
  db.collection('people').get().docs.forEach((d) => { names[d.id] = d.data().name; });
  const reply = (patch, c) => db.doc('messages/' + bot).update(Object.assign({ updatedAt: c.now }, patch));
  agent.open('chat:room', { title: 'Chat room', system: C.SYSTEM })
    .send(C.promptFor(me.name, t.text), {
      context: C.buildContext(recent, names, { skip: [mid, bot] }),
      onText: ({ text }, c) => reply({ status: 'streaming', text: text.slice(0, C.LIMITS.botText) }, c),
      onDone: ({ text, truncated }, c) => reply({ status: 'done', text: text.slice(0, C.LIMITS.botText), truncated }, c),
      onError: (e, c) => reply({ status: 'failed', text: e.text || '', error: C.explainError(e) }, c),
    });
}
return { id: mid, bot };
```

The page loses its `ask` function, its page-agent session and its
`botUpdate` calls (`apps/chat/app.js:91–118`); the `botUpdate` action is
deleted, so no page can write the bot's text any more. The page already
renders `messages` from its subscription, so it shows the streaming answer
without other changes. A page that opens mid-answer reads the current text.

Two values in the app change. The reply counts as interrupted when it has
not been updated for `LIMITS.staleMs` (`apps/chat/chat.js:19`, 90 s,
checked by `inFlight` at `chat.js:185`). A model can think for longer than
90 s before its first text, so the value rises to 200 s: above the
3-minute run limit plus the time to start the run. Nothing else is needed
for crash handling: a reply whose run died stops being updated and is shown
as interrupted, and the asker can ask again.

### 4.2 What happens, step by step

```mermaid
sequenceDiagram
    participant P as Asker's page
    participant A as Actor (one goroutine)
    participant R as Agent runtime (pkg/caps/agent)
    participant M as Model, via metered engine
    participant V as Every open page
    P->>A: call post (principal: the asker)
    A->>A: turn 1: write message + pending reply; send() checks, registers hook
    A-->>P: commit; reply {id, bot}
    A->>A: hook: take the store's run slot; queue run event (principal: the asker)
    A->>R: turn 2 (run event): IO starts the chat run, event parks
    R->>M: round 1 (ledger hold)
    M-->>R: text patches
    R->>A: Later: onText turn (writes reply text)
    A-->>V: subscription delivers the reply document
    M-->>R: tool call
    R->>A: Later: tool turn (permit for the asker)
    A-->>R: tool result after commit
    R->>M: round 2 ... final answer
    R->>A: IO settles: onDone turn (writes status done), slot released
    A-->>V: subscription delivers the final reply
```

Every arrow into the actor is a separate turn with its own transaction and
its own permit for the asker's principal. The run event stays parked from
turn 2 until `onDone` or `onError` has run, so the actor is not retired in
between.

### 4.3 The one runtime change: a run event

`Later` can only post turns of an event that is already parked. The action
that calls `send` finishes and replies, so there must be a new event for
the run to park on. The actor runtime already has root events without a
waiting caller (alarms and reactors, `pkg/actor/manager.go:888`, `:1117`)
and continuations owned by one actor instance (`event.owner`,
`actor.go:255`, checked at `actor.go:711`). The change combines the two:

```go
// pkg/actor/modules.go — proposed
// Spawn returns post, which queues a new root event acting for the event in
// progress's principal and visitor, owned by this actor: if the actor
// stops before it runs, it is dropped. Call Spawn inside a turn; post may
// be called once the turn has committed (from an AfterCommit hook).
func (a *Actor) Spawn(via string) func(run func(a *Actor) (goja.Value, error)) error {
	root := a.turn().ev.root()
	return func(run func(a *Actor) (goja.Value, error)) error {
		return a.m.push(a.st.ID, &event{kind: "spawn", principal: root.principal,
			visitor: root.visitor, via: via, owner: a,
			run: func(a *Actor, _ *goja.Object) (goja.Value, error) { return run(a) }})
	}
}

// Stopped is closed when this actor stops (a new version, a restart, idle
// retirement), for work outside a turn that must end with it.
func (a *Actor) Stopped() <-chan struct{} { return a.stop }
```

- `push` refuses non-continuation events when the inbox holds 256
  (`inbox.go:34`). A spawned event is bounded by the one-run-per-store
  limit, so it is exempted like `cont`.
- A spawned event has no `reply`. If its handler fails, the existing code
  path for alarms and reactors logs it (`actor.go:847`).
- `Spawn` does not lend authority: the event acts for the same principal as
  the action that called it, and its turns get permits from `turnPermit`
  as that action's did.

### 4.4 The run, in Go

```go
// pkg/doors/actors/agent.go — proposed
func (s *Door) send(a *actor.Actor, sess *session, prompt string, o sendOpts) {
	a.Need("sample")                                   // policy: permission_denied
	v := a.Visitor()
	charge := llm.Charge{Account: v.Payer, Links: a.Principal().Budgets()}
	l, err := s.sampler.Check(a.Turn().Context(), charge, v.Audience)  // access, budget
	if err != nil { a.ThrowError(sampleFail(err)) }
	validate(prompt, o)                                // invalid_argument, prompt_too_large
	if !s.runs.free(a.StoreID()) { a.Throw("run_active", "an agent run is already active in this store") }
	post := a.Spawn("agent")
	a.AfterCommit(func() {                             // actor goroutine, before the next event
		s.runs.take(a.StoreID())
		if err := post(func(a *actor.Actor) (goja.Value, error) { return s.run(a, sess, prompt, o, charge, l) }); err != nil {
			s.runs.release(a.StoreID())
		}
	})
}

func (s *Door) run(a *actor.Actor, sess *session, prompt string, o sendOpts, charge llm.Charge, l llm.LLM) (goja.Value, error) {
	later := a.Later()                                 // tools and text become turns of this event
	return a.IO(func() (any, error) {
		ctx, cancel := context.WithTimeout(context.Background(), RunTimeout)
		defer cancel()
		go func() { select { case <-a.Stopped(): cancel(); case <-ctx.Done(): } }()
		res := s.rt.Run(ctx, agentrt.Run{
			Session: agentrt.Key{Store: a.StoreID(), Payer: charge.Account, Key: sess.key},
			Settings: sess.settings, Prompt: prompt, Context: o.context,
			Charge: charge, LLM: l, Rounds: Rounds,
			Tools: actorTools(later, sess.tools),      // sample's toolRunner pattern
			Text:  textCoalescer(later, o.onText),     // section 5
		})
		s.runs.release(a.StoreID())
		return res, nil                                // errors travel inside res
	}, func(v any) (goja.Value, error) {               // a new turn: the run is over
		res := v.(agentrt.Result)
		if res.Err != nil { return nil, callJS(a, o.onError, errorObject(res)) }
		return nil, callJS(a, o.onDone, doneObject(res))
	})
}
```

The work function returns the outcome as a value rather than an error, so
`settle` always runs and calls exactly one of the callbacks. `release`
runs on the work goroutine as soon as the run ends, including when the
actor stopped and the settle turn will never run.

`agentrt.Run` is the HTTP-free part of today's page agent, moved to
`pkg/caps/agent`: engine selection (including the scripted fake engine for
`--llm fake`), `meteredEngine`, the geppetto tool loop, and a pinocchio
`chatapp` service over the page agent's session stores. Inside it:

```text
Run(spec):
  session = open or create (store, payer, key) with spec.Settings
  id = service.NewMessageID()
  subscribe to the hub for (session, id) before submitting        // no event is missed
  service.SubmitPromptRequest(ctx, session, prompt + context,
      WithRunTools(spec.Tools), loop: WithMaxIterations(Rounds-1) + final answer)
  for each event:
    ChatTextPatch  -> apply at Offset (Mode: append/replace) -> spec.Text.Update(text)
    ChatRunFinished / ChatRunStopped / error -> spec.Text.Flush(); return Result
  ctx done -> service.Stop(session); service.WaitIdle(session); return Result{Err: …}
```

`Stop` followed by `WaitIdle` is needed because `chatapp` runs inference
on `context.WithoutCancel` (`runtime_inference.go:273`): cancelling the
submit context does not end the run.

## 5. Streaming text

Pinocchio delivers text as `ChatTextPatch` events, often dozens per second.
Each `onText` is a turn with a transaction and, in the chat app, a document
write that every open page receives. Calling `onText` once per patch would
flood the inbox and the pages. The text coalescer bounds this with one
rule: at most one `onText` is queued at a time, and successive calls start
at least 400 ms apart, the chat app's current write cadence (`UPDATE_MS`,
`apps/chat/app.js:12`).

```text
Update(text):  latest = text
               if no onText queued and 400 ms since the last one: queue one
               else if none queued: arm a timer for the remainder
queued turn:   call onText({text: latest}, ctx)     // reads latest when it runs
Flush():       wait for the queued turn, if any; drop the timer
```

`onText` always receives the whole answer so far, so a dropped intermediate
value loses nothing. `Flush` before `onDone` keeps the order: the final
callback runs after the last text callback, and `onDone` carries the full
text, which the app writes last.

## 6. Limits and errors

| Limit | Value | Reason |
|---|---|---|
| Active runs per store | 1 | Bounds one store's background spend and actor load; `chatapp`'s `BusyReject` (`chat.go:146`) only guards one session, and an app can open many keys. |
| Model calls per message | 10, including the final answer without tools | `llm.NewRequest`'s round default for actor `sample` (`request.go:38`); `truncated: true` when reached. |
| Run time | 3 minutes from start | Actor `sample`'s `SampleTimeout` (`sample.go:18`). |
| Tool call | 60 seconds | Actor `sample`'s `ToolTimeout` (`sample.go:140`). |
| Text callbacks | one queued, ≥ 400 ms apart | The chat app's write cadence (`app.js:12`). |
| `system`, `context` | 262,144 and 65,536 bytes | The page agent's limits (`capability-agent`). |
| Tool result | 16,000 characters, then cut with a note | The page agent's rule. |

There are no per-app or per-call overrides; no requirement asks for one.

| Where detected | Code | Message |
|---|---|---|
| `use('agent')` | (none: the module is `null`) | — |
| `open`, `send`: bad key, empty prompt, tool without `name`/`execute`, missing `onDone`/`onError` | `invalid_argument` | names the field, as actor `sample` does (`sample.go:157`) |
| `send`: `system` or `context` over its limit | `prompt_too_large` | the page agent's message |
| `send`: policy off for the visitor's audience | `permission_denied` | from `a.Need("sample")` |
| `send` or a round: no LLM access, budget spent | `permission_denied`, `quota_exceeded`, `budget_exceeded` | from `Sampler.Check` and the meter, unchanged |
| `send`: another run active in the store | `run_active` | `an agent run is already active in this store` |
| run: backend or session-store failure, run over 3 minutes | `unavailable` (to `onError`) | names the operation; `text` holds the partial answer |

A tool's own error goes to the model, not to `onError`. A callback that
throws rolls back its own turn and is logged; no other callback is invented
to report it.

## 7. Lifecycle and failure

| Event | What happens | What the app sees |
|---|---|---|
| The asker closes the page | Nothing: the run is tied to the actor, not to the request. | Other pages keep receiving the reply. |
| New code activated (`Manager` stops the old actor, `manager.go:346`) | `Stopped` closes; the run is stopped; queued turns of the run event are dropped (`actor.go:711`); the slot is released. | The reply stops updating and turns "interrupted" after `staleMs`. Writes already committed stay. |
| Server shutdown or crash | The run is lost; ledger holds settle or expire as today (`ledger.go`). | Same as above. Sessions keep their last saved turn. |
| A tool or callback can no longer get a write permit (access revoked) | That turn fails and rolls back. | A tool error to the model, or a missing update; `staleMs` covers the rest. |
| Process dies between commit and the hook | No run starts. | The pending reply turns interrupted. |

Nothing is resumed or replayed after a restart. The requirement is that a
reply finishes when the asker leaves, not that it survives a server crash;
surviving a crash would need a durable job queue and rules for tools that
already ran, which is listed under Later.

## 8. Files and phases

| File | Change |
|---|---|
| `pkg/actor/modules.go`, `pkg/actor/inbox.go` | `Actor.Spawn`, `Actor.Stopped`; exempt spawned events from the inbox limit. |
| `pkg/caps/agent/` (new) | The HTTP-free runtime moved from `pkg/doors/pages/agent`: engine selection, `meteredEngine`, tool loop, `chatapp` service and session stores; `Run`, the text coalescer. |
| `pkg/doors/pages/agent/agent.go`, `meter.go` | Use `pkg/caps/agent`; keep HTTP serving, page authentication and page tools. |
| `pkg/doors/actors/agent.go` (new), `modules.go` | `agentModule`, `open`, `send`, the run event, the per-store slot; register `agent`. |
| `pkg/doors/actors/sample.go` | Share `toolRunner`, `sampleTools`, `errorMessage` with `agent.go`, unchanged in behaviour. |
| `pkg/host/host.go` | Give the actor door the shared runtime and ledger. |
| `pkg/apptypes/actor.d.ts` | The API of section 3. |
| `apps/chat/{actor.js,app.js,chat.js}` and tests | Section 4.1. |
| `pkg/doc/topics/31-capability-agent.md`, `40-actors.md`, `pkg/doc/tutorials/05-tutorial-chat-app.md`, `apps/chat/README.md` | Document the actor agent; replace the page-owned bot explanation. |

**Phase 1: the run event.** Add `Spawn` and `Stopped`. Tests in
`pkg/actor`: an action calls `Spawn` and posts from an `AfterCommit` hook;
the spawned event runs after the action replied, with the action's
principal; a rolled-back action posts nothing; a spawned event parked on
`IO` keeps the actor from retiring and receives `Later` turns; a spawned
event queued before a code activation is dropped; a read-only principal's
spawned event cannot write.

**Phase 2: the shared runtime.** Move the engine, meter, tool loop and
session stores to `pkg/caps/agent` and point the page agent at them. All
existing page-agent tests (`pkg/doors/pages/agent/agent_test.go`) pass
unchanged. New tests drive `Run` with the scripted engine: `echo`, `/tool`,
`/tools 12 …` (stops at 10 calls with `truncated`), `/sleep` with a stop;
sessions of two payers with one key are separate; patches assemble into the
right text.

**Phase 3: the actor module.** `agent.go` with the scripted engine: the
callbacks run in order (`onText`… then `onDone`); a tool writes under the
asker's permit; a throwing tool reaches the model as an error; a second
`send` in the store throws `run_active`; policy off throws
`permission_denied`; a spent budget between rounds ends in `onError` with
`quota_exceeded`; a run over 3 minutes ends in `onError` with `unavailable`;
activating new code mid-run drops the callbacks and frees the slot.

**Phase 4: the chat app.** With `slop serve --llm fake`: two pages open,
one asks `@llm /sleep 2000 hi`, closes its page at once; the other page sees
the reply go pending → streaming → done with `echo: hi`. `botUpdate` is
gone; the existing chat JavaScript tests pass with the new flow; a reply
whose actor is stopped mid-run shows as interrupted after `staleMs`. Then
`go test ./...`.

## 9. Later

- A durable run queue, so runs survive a server restart.
- A store-paid send for actions (`payer: 'store'`) with its own policy rule.
- More than one run per store, or a queue of runs.
- Cancelling a run from the app (`session.stop()`).
- Room-event streaming helpers, if an app needs text faster than 400 ms.
- Showing actor sessions in `agent.list()` or a CLI.

## 10. Reference

| Name | Where |
|---|---|
| `Actor.IO`, `Later`, `Watch`, `AfterCommit` | `pkg/actor/modules.go:92`, `:103`, `:121`, `:197` |
| `event` (kinds, `owner`, `parent`) | `pkg/actor/actor.go:237` |
| Idle retirement, owner check, after-commit hooks | `pkg/actor/actor.go:700`, `:711`, `:853` |
| `Manager.turnPermit` | `pkg/actor/manager.go:377` |
| `Manager.push`, `inboxLimit` | `pkg/actor/inbox.go:31`, `:7` |
| Actor `sample`: checks, `Run`, `toolRunner`, tool errors | `pkg/doors/actors/sample.go:44`, `:93`, `:199`, `:285` |
| `Sampler.Run` | `pkg/caps/sample/sample.go:92` |
| `llm.NewRequest` (`MaxRounds: 10`) | `pkg/llm/request.go:38` |
| Page agent: tool loop, fake engine, meter | `pkg/doors/pages/agent/agent.go:296`, `:320`, `meter.go:17` |
| `chatapp`: `NewRunner`, `NewMessageID`, `SubmitPromptRequest`, `Stop`, `WaitIdle` | `pinocchio/pkg/chatapp/runner.go:40`, `service.go:74`, `:81`, `:125`, `:142` |
| `chatapp`: `WithRunTools`, `WithHooks`, `BusyReject`, detached context | `chat.go:118`, `:244`, `:146`; `runtime_inference.go:273` |
| `ChatTextPatch` fields | `pinocchio/pkg/chatapp/pb/proto/pinocchio/chatapp/v1/chat.pb.go` |
| Chat app: `post`, `botUpdate`, `UPDATE_MS`, `staleMs`, `inFlight` | `apps/chat/actor.js:40`, `:68`; `app.js:12`; `chat.js:19`, `:185` |
| Layering rules | `internal/archtest/deps_test.go:40`, `:41` |

This guide was written from the SLOP3-035 design experiment: ten agent
configurations each wrote a version, two judge families scored them blind,
and the facts the designs disagreed on were checked against the code at
`4e65125`. Its spine is the highest-scoring document (gpt-6.1-terra, high
effort, round 2); the run event comes from gpt-6.2-astra's round-3 design;
the document-based streaming, coalescing and stale display from several
others.
