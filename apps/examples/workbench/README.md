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
| `ui.js` | elements, menus, dialogs, icons, code, YAML and Markdown | copy |
| `dock.js` | the tiles: drag, split, resize, maximize, add, close | copy |
| `shell.js` | top bar, command palette, shortcuts, saved layouts | copy |
| `panel.js` | ready tiles: agent, editor, console, parameters, documentation | copy |
| `style.css` | the look, for light and dark | copy, change the colours at the top |
| `plan.js` | the language, the plan as data, the members of `bench` | replace |
| `app.js` | the agent's prompt, the actions, and the tile that shows a plan | change |
| `test/scenarios.js` | requests with checkers | replace |
| `test/agent.js`, `test/server.js` | runs the scenarios in the real page | copy |
| `test/page.js` | tests the tiles, the frame and the agent tile, without a model | change the names |

```bash
slop store new plans --type workbench
slop push apps/examples/workbench --store plans
slop policy set plans sample @member on
slop mount set <apps-host> /plans plans
```

Test the page and the checkers without a model, then the agent with one:

```bash
export SLOP_BIN=$(which slop) NODE_PATH=<folder with playwright-core>
node apps/examples/workbench/test/page.js
node apps/examples/workbench/test/agent.js --prove
MODEL_URL=http://127.0.0.1:8080/v1 MODEL_ID=<model> \
  node apps/examples/workbench/test/agent.js --runs 3 --out runs/a
```

`go test -tags sqlite_fts5 ./pkg/doc/` runs every example of the guide against
`kit.js` and `plan.js`.
