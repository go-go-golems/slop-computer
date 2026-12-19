---
Title: "The desktop capability: tray icons, windows, shortcuts and files on Slop Desktop"
Slug: "capability-desktop"
Short: "An app's desktop file (capabilities.desktop) puts a tray icon, menus, windows, global shortcuts, notifications and file handling on the computer of a Slop Desktop owner: the grammar, signals, parameters, rt, use('desktop') in pages and actors, agent tools, installing, testing with slop desktop plan and kit."
Topics:
- capabilities
- desktop
- page-runtime
- actors
Commands:
- desktop
- app
- push
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
An app can ship a **desktop file**: a JavaScript module that describes
what the app shows on the person's computer when it runs under Slop
Desktop (`slop help desktop-app`). A notes app can put an icon in the
menu bar with the unread count, open a small note window on a global
shortcut, turn text dropped on its icon into notes, and open `.md` files.
The desktop file calls the app's actor and reads the store's documents,
like a page does; Slop Desktop turns what it describes into native
objects.

The desktop file is not a page. A page runs in a browser frame and shows
the store; the desktop file runs as a small program next to Slop Desktop
and describes tray icons, menus, windows and shortcuts. Both belong to
the same app and act on the same store, and a page can change the
desktop objects live (`claude.use("desktop")`, below).

The complete example is `apps/examples/desktop-notes` in the repository.

## How it fits together

```
 app.json  capabilities.desktop {entry, include, features, level}
 desktop.js  export default (d, p) => { … }     ← the plan
 actor.js    use('desktop').state('unread').set(n)
 index.html  claude.use('desktop').live.tray('notes').status('busy')

 Slop Desktop (the owner's computer)
   installation of a store ── app process: runs desktop.js
     plan (nodes, signals) ──► the desktop: tray, menus, windows, keys
     follows desktop/state/values/*  ◄── the actor writes it
     rt.actor.call(…) ──────► slop, as the installation's delegate
```

- **Installing** a store on Slop Desktop is the owner's choice, made in
  Slop Desktop's settings window. Nothing appears on anyone's desktop
  because an app declares the capability.
- **The plan.** Slop Desktop runs the desktop file's default export once
  with a builder `d` and parameters `p`. What it builds is the plan: a
  graph of nodes (a tray, its menu items, a window) whose properties are
  plain values or signals.
- **Signals** are values that change: store state the actor writes,
  parameters the owner sets, values the file derives. A property bound to
  a signal follows it.
- **Lambdas** passed to `.on(event, …)`, `map`, `d.runtime` and friends
  run later, in the app process, with a runtime object `rt` that calls
  the app's actor, reads documents, opens windows and asks the person.

## Declaring it

```json
"capabilities": {
  "desktop": {
    "entry": "desktop.js",
    "include": ["desktop.js", "fragments/**", "templates/**", "icons/**"],
    "features": ["tray", "windows", "shortcuts", "notifications", "drop", "files"],
    "level": "interact"
  }
}
```

| Option | Default | Meaning |
| --- | --- | --- |
| `entry` | `desktop.js` | The desktop file: `.js`, `.mjs` or `.ts`, a path in the app's tree. |
| `include` | `[entry]` | Up to 16 relative globs: the files the desktop file imports or reads (`d.build.files`), and icons. Only these reach Slop Desktop. |
| `features` | `[]` | What the file may use: `tray`, `menu` (the menu bar), `windows`, `shortcuts`, `notifications`, `files`, `drop`, `dock`, `timers`, `widgets`. Using a kind whose feature is missing is an error. |
| `level` | `interact` | What the installation may do on its store: `view`, `interact` or `admin`. |

Mistakes are reported when the app is pushed, in `slop app status`:
`capabilities.desktop: features: unknown "trays"`, `entry: "/abs.js" is
not a .js, .mjs or .ts file in the tree`, `level: "owner" is not view,
interact or admin`, `include: "../x" is not a relative glob`.

The capability has a policy cell, `desktop`, off by default. Slop
Desktop turns it on for `@admin` when the owner installs the app; on any
other server it does nothing.

## Installing on Slop Desktop

In Slop Desktop: **Settings → Desktop apps**, pick a store whose app
declares the capability, **Install**. A dialog lists what the desktop
file gets (each feature, the store and the level) and says that the
desktop file runs on the computer as a program with the owner's
permissions. On **Install**, Slop Desktop:

1. makes a delegate that may act only on that store, at the declared
   level: a root delegate of the owner, made with Slop Desktop's launch
   secret, so it does not depend on the CLI login. Slop Desktop asks the
   delegate itself (`whoami`) at every start and every two minutes, and
   replaces it when it expires within 10 days, was revoked, or no longer
   has the app's level (after an approved update);
2. mounts the store at `http://apps.localhost:<port>/desktop/<store>`,
   where its windows open;
3. turns the app's `desktop` policy cell on for `@admin`;
4. writes the snapshot's desktop files to its own folder and starts the
   app process.

The settings window shows each installed app's state, its last log
lines, its parameters, who changed its objects live (with **Undo**),
**Restart** and **Remove**. A new snapshot of the app applies on its own
within two minutes when it asks for nothing more; when it adds features
or changes the level, it waits for **Review update…**.

`slop app desktop <store>` prints what Slop Desktop downloads: the entry,
the features, the level and the files (icons in base64).

## The desktop file

```js
// desktop.js
export default (d, p) => {
  const unread = d.state('unread', 0);
  d.tray('notes')
    .icon('icons/tray.png')
    .badge(unread.map((n) => (n > 0 ? n : null)))
    .menu((m) => m
      .item('Open Notes').on('click', (ev, rt) => rt.open('/'))
      .item('Mark all read')
        .enabled(unread.map((n) => n > 0))
        .on('click', (ev, rt) => rt.actor.call('markAllRead', {})));
};
```

The file is an ES module. It may import other files listed in `include`
(`import { confirm } from './fragments/confirm.js'`). The default export
runs once per start, synchronously: an `async` function, or a promise
where a value is expected, is an error (`async_build_lambda`).

### The kinds

| Kind | Made by | Methods | Events | Feature |
| --- | --- | --- | --- | --- |
| tray | `d.tray(id)` | `icon(path)`, `tooltip`, `label`, `badge`, `status`, `visible`, `menu(m => …)` | `click` | `tray` |
| menu item | `m.item(label)` | `enabled`, `checked`, `visible`, `id(ref)` | `click` | (its menu's) |
| menu | `m.submenu(label, sm => …)`, `m.separator()`, `m.radio(signal, options)`, `m.dynamic(async (rt, menu) => …)` | | | |
| menu bar | `d.menuBar(mb => mb.menu(label, m => …))` | | | `menu` |
| window | `d.window(id)` | `page(route)`, `title`, `size(w, h)`, `position`, `opacity`, `alwaysOnTop()`, `frameless()`, `resizable`, `hideOn('blur', 'escape')`, `remember('bounds')`, `singleInstance()` | `open`, `closed`, `focus`, `blur`, `message` | `windows` |
| shortcut | `d.shortcut(accel or p.shortcut)` | `global()`, `fallback(accel)`, `onConflict(fn)` | `press`, `conflict` | `shortcuts` |
| drop target | `d.drop(id)` | `targets('tray', 'tray:<id>', 'dock')`, `accept({types, maxFiles, maxBytes})`, `highlight(text)` | `drop`, `reject` | `drop` |
| file types | `d.files.associate({ext, role})` | | `open` | `files` |
| dock | `d.dock()` | `badge` | | `dock` |
| widget | `d.widget(id)` | `title`, `families`, `content` with `heading`, `metric`, `list`, `link` | | `widgets` |
| timer | `d.every('10m')` | | `tick` | `timers` |

Notes on the kinds:

- **Ids** are a letter, then letters, digits, `_ . -`. A node's full id
  is `kind:id` (`tray:notes`, `window:quick`); menu items are numbered
  under their menu (`tray:notes/menu/5`). `slop desktop plan --summary`
  prints them.
- **`status`** is `busy`, `error`, `attention` or `null`; the tray shows
  a mark next to its title.
- **`m.dynamic(async (rt, menu) => …)`** builds a submenu's items when it
  is about to open (and once a minute), from `rt.docs.query` for example.
  Add the items to `menu`, the builder of this run: each run has its own,
  so two dynamic menus filling at once never mix their items. The `sm`
  of the enclosing `submenu` is a build-time builder; calling it here
  fails with `plan_built`.
- **Windows** open the app's own page at a route:
  `http://apps.localhost:<port>/desktop/<store>#/quick`. The page reads
  `location.hash`. `page` and `title` may be functions of the arguments
  given to `rt.window(id).open(args)`.
- **The menu bar** shows while one of the app's windows has focus.
- **Shortcuts** without `.global()` work while the app's windows have
  focus. A global one that another program holds fires `conflict`, then
  `fallback` is tried. Cmd+Q, Cmd+Tab, Cmd+Space, Alt+Tab and
  Ctrl+Alt+Delete are refused.
- **Drops on the tray** exist on macOS only; elsewhere the target is
  skipped with a warning in the plan.
- **File types** are fixed when Slop Desktop is built: `md`, `txt`,
  `json`, `csv`, `pdf`, `png`, `jpg`, `eml`, `ics`. `associate` with
  another type is a warning in the plan, and the type is never routed.
  Slop Desktop is never the default for these types; the person opens a
  file "with" Slop Desktop, or drops it on its dock icon.
- **The dock badge** is the sum of every installed app's badges.

### macOS widgets

A widget is a compact summary for the desktop and Notification Center.
Use the signed widget build of Slop Desktop on macOS 14 or later. Add
`"widgets"` to `capabilities.desktop.features`. An existing installation
asks for approval before enabling the new feature.

```js
// Inside the default export in desktop.js
const unread = d.state('unread', 0);
d.widget('unread')
  .title('Desktop Notes')
  .families('small', 'medium')
  .content(w => {
    w.heading('Unread notes');
    w.metric(unread);
    w.link('Open Notes', '/');
  });
```

Install the store under **Settings → Desktop apps**. In the macOS **Edit
Widgets** gallery add Slop, then edit the placed widget to choose the
summary by title and store. Each instance saves its own selection. Keep
the widget ID stable when updating an app.

- The title is required. Both families are enabled by default. The content
  callback runs once during plan construction. Its methods set fields in a
  single layout. Use a signal to update a field. Live overrides are disabled.
- The heading is text. The metric takes a number or string. `w.list(rows)`
  accepts an array of strings. The host keeps the first three rows and up
  to 128 UTF-16 units per text field. The small layout prioritizes the metric
  over the list. macOS may truncate text to fit.
- The whole widget opens the store page at the link's route, defaulting to
  `/`. Use a route such as `/inbox`, not a full URL. Opening a page does
  not invoke an actor action.
- Only publish data suitable for display on the desktop. WidgetKit schedules
  updates and may cache previous views after removal. The host clears the
  catalog on orderly shutdown. Other builds still evaluate the plan without
  publishing summaries.

### Values: literals, signals and lambdas

Every property takes a literal, a signal, or (for a few) a function:

```js
.tooltip('Notes')                                  // a literal
.badge(unread)                                     // a signal
.badge(unread.map((n) => (n > 0 ? n : null)))      // a derived signal
d.window('note').page((args) => `/note/${args.id}`) // per opening
```

| Signal | Made by | Changes when |
| --- | --- | --- |
| store state | `d.state(name, initial)` | the document `desktop/state/values/<name>` changes (the actor, a page, `rt.state(name).set`) |
| local | `d.local(name, initial)` | a lambda sets it; lives in the app process only |
| parameter | `p.slider(…)`, `p.toggle(…)`, … | the owner changes it in Settings |
| derived | `sig.map(fn)`, `d.derive([a, b], fn)` | its inputs change |
| runtime | `d.runtime(async (rt) => value, {every: '5m'})` | its inputs, or the interval; it may read documents |

`d.effect([signals], fn)` runs `fn` when the signals change. Lambdas
cannot capture builder objects and change them later: after the plan is
built, `d.tray(…)` and the like throw `plan_built`. Live changes go
through `rt.live` or the page's `live`.

**Build lambdas** run while the plan is built and see `d.build`:
`d.build.files('templates/*.md')` (each `{path, stem, text()}`),
`d.build.json(path)`, `d.build.app`, `d.build.store`,
`d.build.platform`. The submenu below has one item per template file:

```js
.submenu('New from template', (sm) => {
  for (const t of d.build.files('templates/*.md')) {
    sm.item(t.stem).on('click', (ev, rt) => rt.actor.call('add', { text: t.text() }));
  }
})
```

### Parameters

```js
export default (d, p) => {
  const opacity = p.slider('quickOpacity', { label: 'Quick note opacity', min: 0.3, max: 1, step: 0.05, default: 0.95 });
  const key = p.shortcut('quickKey', { label: 'Quick note', default: 'CmdOrCtrl+Shift+Y' });
  d.window('quick').page('/quick').opacity(opacity);
  d.shortcut(key).global().on('press', (ev, rt) => rt.window('quick').toggle());
};
```

`p.slider(id, {label, min, max, step, default})`, `p.toggle(id, {label,
default})`, `p.choice(id, {label, options, default})` (options:
`["a", "b"]` or `[{value, label}]`), `p.text(id, {label, default,
pattern})`, `p.color(id, {label, default})`, `p.shortcut(id, {label,
default})`. The owner sets them in Settings → Desktop apps; values are
kept per installation and checked (a slider clamps).

### rt: what lambdas can do

| Call | Does |
| --- | --- |
| `rt.actor.call(action, args)` | calls the app's actor on the store, as the installation |
| `rt.docs.get(path)`, `rt.docs.query(coll, {where, orderBy, desc, limit})` | reads documents; each is `{id, path, body}` |
| `rt.open(route)` | opens the app's page in the Slop window at `#route` |
| `rt.window(id).open(args)`, `.toggle()`, `.focus()`, `.hide()`, `.close()`, `.send(data)` | the plan's windows; `send` reaches the page (`desk.onMessage`) |
| `rt.notify(title, {body, silent})` | a notification (feature `notifications`) |
| `rt.confirm(message)` | asks the person; `true` or `false` |
| `rt.dialog.open({ext, multiple, title})` | files the person picks, as picked files (feature `files`) |
| `rt.dialog.save({name, title})` | `{name, write(data)}` for the path the person chose, or `null` |
| `rt.state(name).get()`, `.set(v)` | store state (replaces `desktop/state/values/<name>`) |
| `rt.params.get(id)`, `.set(id, v)` | parameters |
| `rt.timer.every(interval, fn)` | a timer for this run; `fn` returning `false` stops it |
| `rt.live.tray(id).set(props)`, `.status(s)`, `.flash()` | a live change owned by the desktop file |

A **picked file** (from a dialog, a drop, or a file opened with Slop
Desktop) is `{kind: 'file', name, size, type, read(enc)}`;
`await f.read('utf8')` gives its text, `await f.read()` its bytes. Only
files the person picked, dropped or opened are readable. Dropped text
is `{kind: 'text', text, type}`.

An error thrown in a lambda goes to the app's log in Settings (and, for
an event, a notification when the app declares `notifications`); the
app keeps running.

### Fragments

A fragment adds methods to kinds. The example's `confirm` makes any
menu item ask first:

```js
// fragments/confirm.js
export const confirm = (d) =>
  d.fragment('confirm', {
    appliesTo: ['item'],
    methods: {
      confirm(node, message) {
        return node.wrap('click', (next) => async (ev, rt) =>
          (await rt.confirm(message)) ? next(ev, rt) : undefined);
      },
    },
  });

// desktop.js
d.use(confirm);
m.item('Delete all notes').confirm('Delete every note?').on('click', …);
```

`node.wrap(event, mw)` wraps the event's handlers; the first wrap is the
outermost. Two fragments that define the same method on the same kind
are an error (`fragment_conflict`).

### Diagnostics

Mistakes throw at the line that made them, with a hint:

```
error: tray has no method 'tooltp'. Did you mean 'tooltip'?
  tray methods: attr, badge, icon, label, menu, on, status, tooltip, use, visible, wrap
  at desktop.js:3:10
error: window needs the feature "windows" in capabilities.desktop.features
  app.json declares: tray
  at desktop.js:2:11
```

Using a builder object as a value (`'' + d.tray('x')`), reading a signal
while building (`unread.get()`), assigning to a builder
(`tray.badge = 3`) and unknown event names all throw with a code and a
hint. Warnings (a drop target the platform lacks, a file type Slop
Desktop does not open) are listed in the plan.

## Store state from the actor: use('desktop')

```js
// actor.js
const db = use('db'), desktop = use('desktop');
function recount() {
  const n = db.collection('notes').where('read', '==', false).get().size;
  desktop.state('unread').set(n);
}
```

`use('desktop')` exists when the app declares the capability. It talks
to no desktop: `state(name).set(v)` replaces the store document
`desktop/state/values/<name>` with `{value: v}` (`get()` reads it), and
every installation of the store follows those documents within a second.
Every writer (the actor, a page's `live.state`, `rt.state` in the desktop
file) replaces the whole value: setting `{a: 3}` after `{a: 1, b: 2}`
leaves `{a: 3}`. `slop docs query <store> desktop/state/values` shows
them.

## Pages: claude.use("desktop")

A page of an installed store, opened in Slop Desktop by the owner, can
change the desktop objects live:

```js
const desk = await claude.use('desktop'); // null elsewhere
if (desk) {
  const lease = await desk.live.lease({ ttl: '30s', label: 'Saving' });
  try {
    await lease.tray('notes').status('busy');
    await slop.call('add', { text });
  } finally {
    await lease.release();
  }
}
```

`claude.use('desktop')` is `null` unless all of these hold: the app
declares the capability; the page is open on Slop Desktop's server; the
viewer is its owner (an admin); the app's `desktop` policy cell is on;
the store is installed. Inside Slop Desktop's windows and the Slop
window only.

| Call | Does |
| --- | --- |
| `desk.features` | the declared features |
| `desk.live.tray(id)`, `.menu('#ref')`, `.dock()` | `set(props)`, `status(s)`, `enable()`, `disable()`, `flash()`; each returns a promise |
| `desk.live.window(id)` | `open(args)`, `toggle()`, `focus()`, `hide()`, `close()`, `send(data)`, `set(props)` |
| `desk.live.batch(t => …)` | several changes, checked together: if one is wrong, none applies |
| `desk.live.lease({ttl, label})` | a group of changes that ends with `release()`, its `ttl` (1 s to 1 h), or the page |
| `desk.live.create.window(id).page(route).size(w, h)….open()` | a window that exists while the page (or lease) does |
| `desk.live.state(name)` | `get()`, `set(v)` of store state |
| `desk.live.snapshot()`, `desk.plan()` | the current values; the installed plan's nodes |
| `desk.live.journal.list()`, `.undo({owner})` | who changed what; undo an owner's changes |
| `desk.asTools({allow, confirm, as})` | tools for an agent (below) |
| `desk.onMessage(fn)` | data the desktop file sent with `rt.window(id).send` |

`menu('#ref')` names the item made with `.id('ref')`. Live changes
belong to their **owner**: the page's view, a lease, an agent, or the
desktop file. A value shows the newest live change of a living owner,
else the plan's value. When the page closes, reloads or crashes, its
changes and leases go away and the tray shows the plan again. Properties
set by the plan only (`page`, `accel`, `targets`, `ext`) cannot be set
live. Errors keep their code: `not_found` (no such node, or an ended
lease), `invalid_argument` (a prop or value the kind lacks),
`permission_denied` (a feature the app did not declare), `not_installed`.

## Agents: asTools

A page that runs an agent (`claude.use('agent')`, `slop help
capability-agent`) can give it desktop tools generated from the plan:

```js
const tools = desk.asTools({
  allow: ['window.open', 'tray.status', 'notify'],
  confirm: ['window.open'],
  as: 'helper',
});
const session = await agent.open('assistant', { tools });
```

The operations are a closed list: `window.open`, `window.focus`,
`window.close`, `window.toggle`, `window.create`, `tray.set` (label,
tooltip, badge), `tray.status`, `notify`. The default `allow` is
`window.open`, `window.focus`, `tray.status`, `notify`. Each tool's input
schema lists the plan's window or tray ids. Operations in `confirm` ask
the person first in a native dialog (`declined` when they say no). The
agent's changes are owned by `agent:<as>`: they stay after the page
closes, appear in the journal and in Settings, and go with
`journal.undo({owner: 'agent:helper'})` or **Undo** in Settings.

## Testing a desktop file

`slop desktop plan` evaluates the desktop file as Slop Desktop does and
prints the plan:

```bash
slop desktop plan --folder apps/examples/desktop-notes --summary
slop desktop plan notes                 # the snapshot the store runs
slop desktop plan --folder . --platform win32
```

`slop desktop kit` writes `desktop-testing.mjs` into the app folder: the
builder with a simulator that runs the plan without a desktop and
records what handlers do.

```js
// desktop.test.mjs — node --test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { file, simulate, text } from './desktop-testing.mjs';
import entry from './desktop.js';

const features = ['tray', 'windows', 'shortcuts', 'notifications', 'drop', 'files'];

test('the badge follows unread; Mark all read calls the actor', async () => {
  const sim = simulate(entry, { features, state: { unread: 2 } });
  assert.equal(sim.props('tray:notes').badge, 2);
  await sim.click('tray:notes/menu/5');
  assert.deepEqual(sim.called('actor.call')[0].args, ['markAllRead', {}]);
});

test('dropped text and opened files become notes', async () => {
  const sim = simulate(entry, { features });
  await sim.drop('drop:capture', [text('hello')], 'tray:notes');
  await sim.open('files:md,txt', [file('a.md', '# A')]);
  assert.equal(sim.called('actor.call').length, 2);
});
```

`simulate(entry, options)`: `features`, `state`, `params`, `files` (path
→ text, for `d.build.files`), `actions` (name → fake result), `docs`
(path → body, collection → list), `confirm` (rt.confirm's answer),
`picked` (what `rt.dialog.open` returns), `save` (a file name for
`rt.dialog.save`; writes are recorded as `dialog.write`). The simulator
has `props(id)`, `click`, `press`, `drop`, `open`, `fire(id, event,
payload)`, `setState`, `setParam`, `tick(ms)` (virtual timers),
`called(fn)` and `calls`.

## What the desktop file can and cannot do

- It reaches slop only as its installation: one store, the declared
  level, through a delegate that Slop Desktop keeps fresh and revokes
  on **Remove**.
- It runs as a Node.js program on the owner's computer, in its own
  process, with the owner's permissions. It is not sandboxed: the
  install dialog says so, and the owner installs apps whose code they
  trust.
- A page reaches the desktop only through slop's shell, only for its own
  store, and only on the owner's Slop Desktop; other people's views of
  the store get `null`.

## Troubleshooting

| Problem | Cause | Fix |
| --- | --- | --- |
| `claude.use('desktop')` is `null` | not in Slop Desktop, not the owner, policy cell off, or the store is not installed | install the store in Settings → Desktop apps; `slop policy ls <app>` |
| The app shows "failed" in Settings | the desktop file threw while planning | the error and its line are in Settings; reproduce with `slop desktop plan --folder .` |
| The tray does not follow the actor | the actor writes another document | `desktop.state(name).set(v)` in the actor; `slop docs query <store> desktop/state/values` |
| A global shortcut does nothing | another program holds it | `.fallback(accel)`, `.onConflict(fn)`, or a `p.shortcut` parameter the owner can change |
| Opening a file with Slop Desktop opens it elsewhere | no installed app associates its type, or the type is not one Slop Desktop opens | `d.files.associate({ext: ['md']})`; the plan warns about other types |
| An update does not apply | it adds features or changes the level | Settings → Desktop apps → Review update… |

## See also

- `slop help desktop-app`: Slop Desktop itself, desktop mode, sign-in.
- `slop help page-runtime`: capabilities in pages.
- `slop help actors`: the actor and its modules.
- `slop help app-manifest`: `app.json`.
- `slop help access-control`: delegates and the policy matrix.
