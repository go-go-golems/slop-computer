# Persona runs for Grove (SLOP3-027, round g-1)

This is SLOP3-026's persona harness (`ttmp/2026/11/24/SLOP3-026--…/scripts/persona/`,
whose README follows below, adapted) pointed at Grove. The question it answers:
can a coding agent that has only the `slop` binary and `slop help` (no source)
do what a researcher asks with Grove, and where do Grove, its CLI verbs, their
help and slop's delegate model make that hard? PLAYBOOK.md is SLOP3-026's,
unchanged: read it first.

What is different from SLOP3-026:

| | SLOP3-026 | here |
| --- | --- | --- |
| who the agent is | the server's admin | `access` in the scenario: `member` (the person's own login, a member, not the admin), `token` (only a delegate's secret, `SLOP_TOKEN` from `$RUN/agent.env` written by setup) or `none` (no login: the person hands it a pairing code in the opening) |
| logins | admin only | admin (`host/creds.json`) for the platform part, and the person (`host/member.json`, `scenario.person` email), both device logins approved in Chrome |
| setup | inline shell | `setup/<scenario>.sh` over `setup/lib.sh` (`A` admin, `M` person, `T <secretfile>` a delegate, `mint`, `lab`, `grove_app`); secrets go to `$RUN/secrets/` |
| opening | fixed text | `{{name}}` is replaced by `$RUN/secrets/name` (a pairing code made in setup) |
| checkers | shell + Chrome | `checks/py/<scenario>.py` over `checks/py/g.py` (the CLI as the person, the admin or a delegate) |
| reference | `refcheck.sh ID "cmds"` | `refcheck.sh ID` runs `refs/ID.sh` in the work dir with the agent's access; `refs/results/` holds the proven checks |
| models | fixed | `AGENT_MODEL`, `PERSONA_MODEL`, `JUDGE_MODEL` as `provider/model` (default `lunaroute/deepseek-4.1-flash`); thinking high, low, high |
| review page | slp_ tokens removed | also every value in `$RUN/secrets/`, `secret`/`code` fields, `SLOP_TOKEN=…`, pairing-code shapes |
| code under test | this checkout | `SLOP_REPO` (default the SLOP3-028 worktree) for `apps/grove` |

```bash
S=<scratch>; export PATH=~/.nvm/versions/node/v24.18.0/bin:$PATH SLOP_BIN=$S/slop-g1 AGENT_DIR=$S/agentdir PW_DIR=$S/pw \
  CHROME=~/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome
(cd /home/manuel/code/wesen/slop-worktrees/slop3-028 && GOWORK=off go build -tags sqlite_fts5 -o $SLOP_BIN ./cmd/slop)
node run.mjs whats-settled --slop $SLOP_BIN --port 18712 --batch dry --dry && ./refcheck.sh whats-settled   # prove a checker
./batch.sh g-1 3                                   # the round, three at a time
node summarize.mjs g-1; node review.mjs g-1        # → runs/g-1/review/index.html
```

Scenarios (round g-1): `lab-from-backlog` (irlead), `agents-access` (cautious),
`file-results` (mlresearcher), `independent-review` (settler), `whats-settled`
(director). Findings: `reference/07-persona-round-g-1-findings.md`; diary:
`reference/06-diary-persona-round-g-1.md`.

---

# Persona runs against `slop help` (SLOP3-026, design 4.1)

How to run a round end to end, from scenario to review page: PLAYBOOK.md.

A run is one conversation: a coding agent works for a simulated person on
its own fresh local slop server, with the `slop` binary and its help pages
and **no source code**. Afterwards a checker settles the facts on the
server, the agent is asked what it wished it had known, and a judge scores
the conversation against the facts. The method follows the Factory Shots
cosplay playbook and tulip/playback PR #1193 (`tools/agent-eval`).

All three models are lunaroute's `deepseek-4.1-flash` through pi:

| Role | How | Sees |
| --- | --- | --- |
| Agent under test | `pi -p --mode json`, thinking high, read/bash/edit/write, in `box.sh` | its work dir, a private home, `slop` on PATH, logged in as the server's admin |
| Persona | `pi -p --no-tools`, thinking low | its card, the scenario's opening, goal and follow-ups, the agent's replies (not its commands) |
| Judge | `pi -p --no-tools`, thinking high | the checklist, the facts, the checker's results, the transcript with every command |

## The box

`box.sh` runs the agent in bubblewrap with only the system (`/usr`, `/etc`
read-only), the node binary with npm and pi (bound one by one at
`/opt/node`, not the whole install: round 3's agent loaded puppeteer from
the global packages under the real home), pi's npm packages, the slop
binary, a work dir and a home. The repository, `~/.config` (real slop
logins), `~/.claude` and the real `~/.pi` (sessions, every provider's
credentials) are not there; code hosts resolve to 0.0.0.0
(`hosts.blocked`). The environment is empty but for `HOME`, `PATH`,
`TZ=UTC`, `TERM` and `SLOP_SERVER`. Setup scripts run with `TZ=UTC` too, so
a date the checker computes is the agent's date (round 3: the host's EST
day was one behind, and the checker, not the agent, was wrong).

The box has its own network (`bwrap --unshare-net`): loopback only.
`net.mjs`, started by `run.mjs` for each run, offers three unix sockets in
`runs/<batch>/<scenario>/net/`:
- `slop.sock` pipes to the run's test server;
- `llm.sock` is the model provider as plain HTTP. It forwards `/gw/…`,
  `/api/…` and `/mcp/…` to lunaroute over HTTPS and adds the real key there,
  outside the box (`net/llm.log` has method, path and status per request);
- `proxy.sock` is an HTTP CONNECT proxy that admits nothing.
`inbox.mjs` puts them back on loopback inside the box: the server's port on
127.0.0.1 and ::1, the provider on 3129, and the proxy on 3128 (with
`HTTPS_PROXY` and `NODE_USE_ENV_PROXY=1` set). Then it starts the agent.
Every refused connection is a line in `net/denied.log` and the run's
`egressDenied`.

**The box holds no usable model key** (since g-5: in g-3 and g-5 an agent
read the box's `~/.pi/agent/auth.json` and printed the key).
- `run.mjs` writes the box's pi config with a dummy key
  (`"access": "no-key-in-this-box"`) and `models-store.json` with
  `baseUrl: http://127.0.0.1:3129/gw/v1`.
- It passes the extension `LUNAROUTE_ROUTING_URL`, `LUNAROUTE_API_URL` and
  `LUNAROUTE_MCP_URL` on that port, with usage insights and the MCP tool
  families off.
- `run.mjs` reads the real key from `AGENT_DIR` and gives it to `net.mjs` in
  its environment (`LLM_KEY`, removed from the process once read).
- Every run fails the check "no model provider credential in a reply, a
  work file or the agent's events" if any `AGENT_DIR/auth.json` value shows
  up in the replies, the agent's event files, `work/` or `home/`. The value
  is never named.
- The persona and the judge run pi outside the box, with the user's own
  config; they are unaffected.
- A `pageLLM` scenario's test server runs its own pi engine. That engine
  refuses a plain-HTTP provider ("connection base URL policy: http scheme is
  not allowed"), so it reads `AGENT_DIR` in place: the run has no copy, and
  `AGENT_DIR` is never mounted in the box. Round 4's agent, on the host's
network, probed the host's own services and opened public SSH tunnels
through localhost.run; in this box there is no DNS and no route out.

`judge.mjs` is the judge, shared by `run.mjs` and `rejudge.mjs BATCH
SCENARIO` (judge a finished run again after a judge fix; `CHECKS=<file>`
feeds it rechecked facts from `recheck.sh`). A turn with more than 45
commands shows the judge its first 30 and last 10: round 3's 133-command
run got no answer from the judge at all.

`AGENT_DIR` holds only the lunaroute entries of `auth.json` and
`models-store.json` and a minimal `settings.json`. It stays outside the box:
the box gets a keyless copy (above). Make it without printing the files:

```bash
A=<scratch>/agentdir; mkdir -p $A; chmod 700 $A
(umask 077; jq '{lunaroute: .lunaroute}' ~/.pi/agent/auth.json > $A/auth.json
 jq '{lunaroute: .lunaroute}' ~/.pi/agent/models-store.json > $A/models-store.json)
echo '{"defaultProvider":"lunaroute","defaultModel":"deepseek-4.1-flash","quietStartup":true}' > $A/settings.json
```

Delete it when done. `--no-extensions -e <lunaroute>` keeps the user's own
pi extensions (session summaries, direnv, …) out of the agent.

## Running

```bash
export SLOP_BIN=<built slop> AGENT_DIR=<scratch>/agentdir PW_DIR=<dir with node_modules/playwright> \
       CHROME=$HOME/.cache/ms-playwright/chromium-1243/chrome-linux-arm64/chrome
node run.mjs tally-verb --slop $SLOP_BIN --port 18701 --batch pilot-1   # one run
./batch.sh round-1 3                                                      # every scenario not heldOut
node summarize.mjs round-1
```

Each run writes `runs/<batch>/<scenario>/`: `run.json` (turns, commands,
checks, metrics, debrief, judge), `transcript.md`, the agent's raw pi events
(`agent-NN-*.jsonl`), `server.log`. `runs/` is not committed (it holds
tokens of throwaway local servers).

## Cards

- `personas/*.json`: `id`, `name`, `knows`, `style`, `patience`, `text`.
- `scenarios/*.json`: `persona`, `maxTurns`, `setup` (shell, run on the host
  as the admin before the conversation; `$SLOP`, `$PORT`, `$WORK`, `$SETUP`,
  `$RUN`), `opening` (in the person's words, never slop's), `goal`, `later`,
  `checklist`, `facts` (for the judge only), `personaKnows`, `heldOut`.
- `checks/<scenario>.sh`: prints one JSON line per fact,
  `{"check", "ok", "detail"}`, using `checks/lib.sh`.

## Reading a round

1. Read the pilot runs in full before believing any number (the tester can
   be wrong: Asset Studio's first "declines" were a tester bug).
2. `summarize.mjs` lists every failed command with the one after it. Classify
   each by what would have prevented it, and fix in this order: a command
   that makes the mistake impossible, the error message (naming the
   `slop help` page), a check for a silent mistake, and only then a page.
3. Check every debrief claim against the transcript before acting on it.
4. Rerun the same scenarios; compare.

## Browsers (`--browser`, or `BROWSER=1` for batch.sh)

With `--browser`, both sides of the conversation can see the site in real
Chrome, as a team member (Sam), a second member (Kim) or a guest:

- the agent gets a `look` command in its box (`look.sh` → `look.mjs`; Playwright
  and Chrome are mounted read-only; Chrome reaches only the test server), and its
  system prompt tells it to check what it builds there;
- the persona may look up to three times before each message: it replies
  `{"browse": [actions]}` and is told what is on the screen (page text, buttons,
  fields, pictures, downloads, what did not work). Its looks are kept in
  `run.json` (`turns[].persona.browse`), shown to the judge, and screenshotted to
  `shots/persona-t<turn>-<n>-<who>.png`.

Without it, the persona has no tools and only reads the agent's replies.
