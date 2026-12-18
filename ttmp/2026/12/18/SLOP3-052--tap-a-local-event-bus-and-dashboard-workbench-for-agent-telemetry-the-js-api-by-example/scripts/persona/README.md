# Persona runs for Tap's built-in agent (SLOP3-052)

The question: can Tap's dashboard agent (`js/agent.js`: one tool, `run_js`, with `ws` and
the DSL) do what a person asks, on a real model? What is under test is its **prompt** (the
system prompt and `describe()`), its **docs** (the grammar, `slop help tap`) and its **API**
(`ws`, the DSL, their error messages). The method follows SLOP3-026's persona harness
(`ttmp/2026/11/24/SLOP3-026…/scripts/persona/README.md`, `PLAYBOOK.md`).

| Role | What | Model |
| --- | --- | --- |
| Agent under test | Tap's agent in the real page (Chromium, Playwright), on a fresh store of the persona server | `use('agent')` → the server's `llm: pi`, `lunaroute/deepseek-4.1-flash:medium` (as slop.f) |
| Person | pi, no tools, plays a card; sees the replies, plan cards and a text description of the board (not the code); writes, opens boards, applies or discards plans, stops | deepseek-4.1-flash, thinking low |
| Checker | `checks/<scenario>.mjs`, after the conversation: the store (boards, overrides, handlers, rows against SQL truth) and the page (built IR, panels, errors); pushes events to test live behaviour | — |
| Judge | the checklist, facts, checks, every `run_js` call and result, the debrief → scores and fixes (prompt, docs, api, page) | Codex `gpt-6.3-astra`, medium, read-only, empty dir, `--ignore-user-config --ignore-rules`, JSON schema |

## The persona server

A local `slop serve --local` with the model configured like slop.f, and a pi agent dir that
holds only the lunaroute entries (never print these files):

```bash
A=<scratch>/pitest/agentdir; mkdir -p $A; chmod 700 $A
(umask 077; jq '{lunaroute: .lunaroute}' ~/.pi/agent/auth.json > $A/auth.json
 jq '{lunaroute: .lunaroute}' ~/.pi/agent/models-store.json > $A/models-store.json
 jq '{providers: {lunaroute: .providers.lunaroute}}' ~/.pi/agent/models.json > $A/models.json)
D=<scratch>/persona-srv; mkdir -p $D
echo '{"listen": "127.0.0.1:18391", "data": "'$D'/data", "admin_emails": ["admin@example.com"], "llm": "pi",
  "pi": {"agent_dir": "'$A'", "models": {"quick": "lunaroute/deepseek-4.1-flash:low", "default": "lunaroute/deepseek-4.1-flash:medium", "complex": "lunaroute/deepseek-4.1-flash:high"}}}' > $D/server.yaml
$SLOP_BIN serve --local --config $D/server.yaml --pidfile $D/server.pid &
TAP_TEST=$D TAP_PORT=18391 ../04-setup.sh <worktree>/apps/tap tap /tap     # the app, in store tap
```

Each run makes its own store (`<batch>-<scenario>-xxxx`, `--app tap`), mounts it, runs
`demo seed` and installs the scenario's examples.

## Running

```bash
export SLOP_BIN=<slop> PERSONA_XDG=$D/xdg TAP_PORT=18391 PW_DIR=<dir with node_modules/playwright-core>
node run.mjs slow-cpu-panel --batch ref --reference   # prove a checker: the scenario's reference code, no agent
node run.mjs slow-cpu-panel --batch pilot             # one run
./batch.sh r1 6                                       # every scenario, 6 at a time
node summarize.mjs r1 --md runs/r1/summary.md
```

A run writes `runs/<batch>/<scenario>/`: `run.json` (turns with the agent's trace, plans,
screens; checks; debrief; judge; metrics), `transcript.md`, `shots/`, `judge/` (prompt,
schema, verdict, Codex log).

## Cards

- `personas/*.json`: `name`, `knows`, `style`, `patience`, `text`.
- `scenarios/*.json`: `persona`, `mode` (auto, ask, read), `maxTurns`, `start` (a page hash),
  `examples` (installed first), `opening`, `goal`, `later`, `checklist`, `facts` (for the
  judge), `reference` (run_js code that does the task, to prove the checker), `heldOut`
  (never used to tune).
- `checks/<scenario>.mjs`: `export default async (t) => [{check, ok, detail}]`; `t` has
  `sql`, `call`, `doc(s)`, `slop`, `page(board)`, `ir(board)`, `before`/`after` (boards and
  handlers), `trace`, `replies`, `sleep`.

## The loop

1. Prove every checker with `--reference` (all structural checks pass; only the checks on
   the agent's answer text fail, since a reference has none).
2. Pilot: one run per scenario; read every transcript in full; fix the harness first.
3. Rounds of about 3 runs per scenario; `summarize.mjs`. Classify each failure by what would
   have prevented it: an API that makes it impossible, an error message that names the fix,
   a guard, and only then prompt or docs. Check every debrief and judge claim against the
   transcript.
4. A new version of `apps/tap`, pushed to the persona server; rerun the same scenarios and
   the held-out one (`memory-trend`); compare medians, not single runs.
