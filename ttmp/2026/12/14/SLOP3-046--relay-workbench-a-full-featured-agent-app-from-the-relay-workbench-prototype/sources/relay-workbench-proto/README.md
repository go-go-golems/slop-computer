# Relay workbench

A prototype chat workspace with a fully mocked model backend. Scripted scenarios stream thinking, tool calls, inline widgets, artifacts and live docs into a tiled dock that you can drag and split.

## Layout

- `src/head.html`: doctype, all CSS and the static shell (header, sidebar, dock)
- `src/a-core.js`: utilities, state and event bus, the tab and tile tree, drag and drop, menus, sidebar, command palette, layout presets
- `src/b-chat.js`: markdown and code highlighting, the transcript view, message parts, composer, send, stop and regenerate
- `src/c-views.js`: widgets (chart, stats, calculator, pricing, table, meter), artifact renderers, and the artifact, doc, library, events and scenarios views
- `src/c2-images.js`: image objects, pixel analysis, canvas edits (crop, grayscale, posterize, invert, resize), generated samples, thumbnails, quick look, the image tile, uploads
- `src/g-export.js`: exports (Markdown, HTML, PDF through jsPDF loaded on demand, SVG and PNG), offscreen snapshots, the tab menu, and saving through the page's `downloads` capability with a copy dialog as fallback
- `src/d-runtime.js`: the fake model runtime (`runAgent`, `makeApi`), which streams events, waits for approvals and forms, and runs subagents; also keyword routing
- `src/e-scen.js`: sample data, artifact source strings, the scenario scripts and `boot()`
- `build.sh`: joins everything into one self-contained `index.html`
- `test.py`: Playwright smoke test that runs every scenario at maximum speed and saves screenshots to `shots/`
- `test2.py`: image and export test; it uploads a file, drags a thumbnail onto the message box, fakes the downloads capability, serves jsPDF locally (edit `JSPDF`), and writes every export to `exports/`

## Build and test

```sh
./build.sh
python3 test.py   # needs Playwright for Python and a Chrome binary; edit executable_path if yours differs
```

## Adding a scenario

Add an object to `SCENARIOS` in `src/e-scen.js`:

```js
{ id: 'mine', group: 'Tools', title: 'My scenario', blurb: 'one line', prompt: 'What the user says',
  async run(a, o) {
    await a.think('…')
    const r = await a.tool({ name: 'eval', input: 'return 1 + 1', output: 'value: 2', ms: 500 })
    await a.widget('chart', { rows, x: 'month', ys: ['revenue'], labels: ['revenue'] }, 'Title')
    await a.say('Markdown answer with a citation[^1]')
  } }
```

The `a` API: `think`, `say`, `tool` / `tools` (options `writes`, `ask`, `err`, `fakeMs`, `during`, `images`), `widget`, `artifact`, `doc`, `showDoc`, `docWrite`, `showImages`, `form`, `confirm`, `choices`, `cites`, `note`, `receipt`, `fail`, `agents`, `wait`, `pick`, `event`; plus `a.images` (images attached to the prompt), `a.chat` and `a.chatId`.

A scenario with `attach: 'harbour' | 'poster' | 'chart' | 'pricing'` gets that sample image when it runs without one. A tool's `images` returns `{ src, w, h, title, desc }` objects (data URLs); they become image objects shown under the step.

## Images and export

- Attach images with **+ Image** (upload or a sample), by pasting, or by dropping files on a chat. Drag any thumbnail into the dock to open it, or onto a message box to attach it.
- With images attached, free text routes to **Describe an image**, or to **Edit an image** when it mentions crop, grayscale, posterize, invert or resize.
- Right-click a tab, or use its **⋯** button, to export it. Exports save through the `downloads` capability, which the published page declares. Where that is unavailable, text formats open in a dialog with Copy.
