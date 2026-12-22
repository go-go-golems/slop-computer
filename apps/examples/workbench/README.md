# Workbench: a tiled page with an agent, to copy

A page for release plans: `plan.js` as text, the plan as a list, parameters, a
simulated rehearsal, a console, and an agent that does what a person asks. The
domain is only an example. The parts to reuse are the JavaScript API that the
person, the console and the agent share, and the test of the agent.

The guide is `slop help agent-workbench`
(`pkg/doc/tutorials/06-agent-workbench.md`).

| File | What it holds | In your app |
| --- | --- | --- |
| `kit.js` | strict names, fluent objects, queries, the registry of members, running code, layouts, guards | copy |
| `dock.js` | draws a layout | copy, or use your own |
| `panel.js` | ready tiles: agent, console, parameters, documentation | copy |
| `plan.js` | the language, the plan as data, the members of `bench` | replace |
| `app.js` | the agent's prompt, and the tiles that show a plan | change |
| `test/scenarios.js` | requests with checkers | replace |
| `test/agent.js` | runs the scenarios in the real page | copy |

```bash
slop store new plans --type workbench
slop push apps/examples/workbench --store plans
slop policy set plans sample @member on
slop mount set <apps-host> /plans plans
```

Test the checkers without a model, then the agent with one:

```bash
export SLOP_BIN=$(which slop) NODE_PATH=<folder with playwright-core>
node apps/examples/workbench/test/agent.js --prove
MODEL_URL=http://127.0.0.1:8080/v1 MODEL_ID=<model> \
  node apps/examples/workbench/test/agent.js --runs 3 --out runs/a
```

`go test -tags sqlite_fts5 ./pkg/doc/` runs every example of the guide against
`kit.js` and `plan.js`.
