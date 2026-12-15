# Relay

A workbench for working with a model: chats whose replies can be more than
text. A reply streams its reasoning and its steps. It can draw widgets in the
transcript, build small HTML apps (artifacts) that run beside the chat, and
write long docs section by section. It can also ask you questions with a form,
ask before a step, run JavaScript over your workspace, work on images, and hand
parts of a task to parallel subagents. Everything you make collects in a dock of
tabs and splits, is saved for you, and exports to Markdown, HTML, SVG, PNG or
PDF.

Relay started as a mocked prototype (`relay-workbench.zip`). This app runs it
on the `agent` capability. The design, with an intern's guide to every part, is
in `ttmp/2026/12/14/SLOP3-046--…/design-doc/01-…md`.

## Using it

- **Starters** (sidebar, Starters tab, or `/` in the composer) are ordinary
  prompts that show what Relay can do. Some set the chat's Mode or attach a
  sample image first.
- **Mode**:
  - *Auto*: steps run on their own.
  - *Ask*: every step waits on its card for **Run this step** or **Decline**.
  - *Read-only*: steps that would change the workspace are refused, and the
    model is told why.
- **Model**: the picker lists the server's three tiers first:
  - *Fast*, *Balanced* and *Deep* are the quick, default and complex tiers,
    each shown with its model;
  - then every model the server offers (`agent.limits().models`), by provider,
    with a filter.

  **Thinking** lists *auto* (the server's default) and exactly the levels the
  chosen model offers. It is hidden for models without reasoning. A change of
  either starts a new server conversation, which is given the chat so far.
- **Regenerate** answers again as a new version of the reply (‹ › between
  versions). **Clear** removes a chat's messages, and the model forgets them.
- **Images**: + Image, paste, or drop files. Images are uploaded as assets.
  When the model behind a tier cannot see images, Relay sends their pixel
  statistics instead and the model says so.
- Right-click a tab, or use its ⋯ menu, to **export** it. **HTML** saves the
  tab as one file that works like the tile, read-only, in any browser without
  a server: a chat with its widgets, artifacts, docs, images and subagents; a
  calculator whose sliders still move; an artifact with every version, Code
  and Diff. **HTML, no scripts** is the static snapshot, for places that strip
  scripts.

## Capabilities

| capability | used for |
|---|---|
| `agent` | one session per (chat, tier, thinking, version); 16 page tools |
| `db` | the workspace under `data/users/<uid>/relay/…`: private to each person |
| `user` | the uid that names the workspace |
| `assets` | uploaded and generated images (`/_blob/<id>`) |
| `downloads` | exports |

Model use is paid through the `sample` policy cell: `slop policy set <store>
sample <who> on`.

## Files

```
app.json            manifest
index.html          the shell; classic scripts, in order
style.css           the prototype's stylesheet, plus a few rules for the artifact frame
js/core.js          pure logic, shared with node: tool specs, system prompt,
                    session keys, context, partial JSON, widget normalizers,
                    RunReducer (events → transcript parts), starters
js/ui.js            state, dock (tabs and splits), sidebar, palette, menus
js/chat.js          markdown, transcript rendering, composer
js/views.js         artifact (sandboxed iframe), doc, widget, library, events, starters views
js/images.js        image ops on a canvas, pixel statistics, sample images
js/export.js        Markdown/HTML/SVG/PNG/PDF exports (jsPDF is vendored);
                    exportBundle builds the interactive HTML file
js/viewer.js        only in an exported file: read-only stand-ins for store,
                    agent and tools, and the boot that shows the exported tile
js/store.js         persistence: db documents, debounced saves, assets
js/agent.js         sessions, runs, modes, errors, regenerate
js/tools.js         the 16 tools' execute functions, the run_js worker, SVG rasterizing
js/boot.js          capabilities, restore, default layout
vendor/             jsPDF 2.5.1 (MIT)
test/               node tests for core.js against recorded event streams,
                    and viewer.test.js for the exported file
```

## Developing

```
node --test apps/relay/test/*.test.js
slop push apps/relay --store relay
```

The browser tests are in the ticket's `scripts/05-relay-e2e/`:

- `e2e-fake.mjs` drives a `--llm fake` server with `/tool NAME {json}` scripts.
- `e2e-real.mjs` runs starters on a real model.
