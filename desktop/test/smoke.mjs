// End-to-end smoke test of Slop Desktop: the real app (Electron) and the
// real slop binary, in a throwaway profile. First run → the server starts
// → the window is signed in as the owner (admin) → the CLI login exists →
// quitting stops the server → a second launch opens signed in again.
//
//   make build && cd desktop && npm run smoke
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';

const here = resolve(import.meta.dirname, '..');
const tmp = mkdtempSync(join(tmpdir(), 'slop-desktop-smoke-'));
const env = {
  ...process.env,
  SLOP_DESKTOP_USER_DATA: join(tmp, 'userData'),
  SLOP_DESKTOP_NO_UPDATES: '1',
  SLOP_DESKTOP_PORT: process.env.SLOP_DESKTOP_PORT || '18450',
  SLOP_BINARY: process.env.SLOP_BINARY || resolve(here, '..', 'slop'),
  SLOP_CREDENTIALS: join(tmp, 'credentials.json'),
  SLOP_CONFIG: join(tmp, 'config.yaml'),
  // Desktop apps: dialogs answer from the test, and globalThis.slopDesktopTest
  // in the main process lets the test drive and inspect them.
  SLOP_DESKTOP_TEST: '1',
};
const step = (s) => console.log(`- ${s}`);
// SMOKE_APP=<path to the packaged app's executable> tests a package
// (its own bundled slop) instead of the development build.
const launch = () =>
  process.env.SMOKE_APP
    ? electron.launch({ executablePath: process.env.SMOKE_APP, env })
    : electron.launch({ args: [here], env, cwd: here });
// SMOKE_SHOTS=<dir> saves screenshots of the windows along the way.
const shot = async (page, name) => {
  if (process.env.SMOKE_SHOTS) await page.screenshot({ path: join(process.env.SMOKE_SHOTS, `${name}.png`) });
};

async function slopWindow(app) {
  for (let i = 0; i < 300; i++) {
    for (const w of app.windows()) {
      if (/^http:\/\/slop\.localhost:\d+\//.test(w.url()) && !w.url().includes('/auth/desktop/callback')) return w;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no slop window; windows: ${app.windows().map((w) => w.url())}`);
}

// signedIn asks the page's own origin who is signed in. A navigation the
// app starts (a new sign-in) can replace the page mid-call: retry once the
// page has loaded again.
async function signedIn(page) {
  for (let i = 0; ; i++) {
    try {
      await page.waitForLoadState('load');
      return await page.evaluate(async () => (await (await fetch('/auth/session')).json()));
    } catch (err) {
      if (i >= 50 || !/context was destroyed|navigat|Failed to fetch/i.test(String(err))) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

console.log(`profile ${tmp}`);
let app = await launch();
const settings = await app.firstWindow();
await settings.waitForLoadState('domcontentloaded');
assert.match(settings.url(), /settings\.html\?firstRun=1$/);
step('first run shows the welcome form');
await shot(settings, '1-first-run');
await settings.fill('#name', 'Smoke Tester');
await settings.fill('#email', 'smoke@desktop.local');
await settings.selectOption('#llm', 'fake');
await settings.click('#save');

const win = await slopWindow(app);
await win.waitForLoadState('load');
const port = Number(new URL(win.url()).port);
step(`the slop window opened on ${win.url()}`);
const sess = await signedIn(win);
assert.equal(sess.signedIn, true, JSON.stringify(sess));
assert.equal(sess.person.email, 'smoke@desktop.local');
assert.equal(sess.person.role, 'admin');
step('signed in as the owner, an admin');
await settings.waitForFunction((p) => document.getElementById('port').value === String(p), port);
step(`the settings form shows the port the first run chose (${port})`);
await shot(win, '2-slop-window');

// The live host signs in through the handoff from the main host.
await win.goto(`http://apps.localhost:${port}/_site/login?return=/`);
await win.waitForLoadState('load');
assert.match(win.url(), new RegExp(`^http://apps\\.localhost:${port}/`));
const me = await win.evaluate(async () => (await (await fetch('/_site/me')).json()));
assert.equal(me.kind, 'user', JSON.stringify(me));
assert.equal(me.role, 'admin');
step(`the live host signed in too (${win.url()})`);
await shot(win, '3-live-host');
const s2 = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
step(`${s2} windows open`);

const ud = env.SLOP_DESKTOP_USER_DATA;
for (let i = 0; i < 100 && !JSON.parse(readFileSync(join(ud, 'desktop.json'), 'utf8')).llmGranted; i++) {
  await new Promise((r) => setTimeout(r, 200));
}
const login = JSON.parse(readFileSync(join(ud, 'cli-login.json'), 'utf8'));
assert.equal(login.server, `http://slop.localhost:${port}`);
assert.deepEqual(login.scopes, ['read', 'write', 'admin']);
const creds = JSON.parse(readFileSync(env.SLOP_CREDENTIALS, 'utf8'));
assert.equal(creds.servers[login.server].tokenId, login.tokenId);
assert.match(readFileSync(env.SLOP_CONFIG, 'utf8'), new RegExp(`desktop: http://slop\\.localhost:${port}`));
assert.equal(JSON.parse(readFileSync(join(ud, 'desktop.json'), 'utf8')).llmGranted, true);
step(`CLI login ${login.tokenId} stored, remote desktop named, LLM access granted`);

// The CLI works with that login, and eval runs in a worker process,
// which the server starts by re-executing its own binary (in a package:
// Contents/Resources/bin/slop).
const cli = process.env.SMOKE_APP
  ? resolve(process.env.SMOKE_APP, '..', '..', 'Resources', 'bin', 'slop')
  : env.SLOP_BINARY;
const evalOut = execFileSync(cli, ['--server', 'desktop', 'eval', '-e', 'return 6 * 7'], { env, encoding: 'utf8' });
assert.match(evalOut, /42/, evalOut);
step(`slop --server desktop eval -e 'return 6 * 7' → ${evalOut.trim().split('\n').pop()}`);

// ---- desktop apps (SLOP-015) ------------------------------------------
const dt = (f, ...args) => app.evaluate((_e, [src, a]) => new Function('t', 'a', `return (${src})(t, ...a)`)(globalThis.slopDesktopTest, a), [f.toString(), args]);
const until = async (what, f, ms = 20_000) => {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) {
    last = await f();
    if (last) return last;
  }
  throw new Error(`timed out waiting for ${what}`);
};
const cliJSON = (...args) => JSON.parse(execFileSync(cli, ['--server', 'desktop', ...args, '-o', 'json'], { env, encoding: 'utf8' }) || 'null');
cliJSON('store', 'new', 'notes');
cliJSON('push', resolve(here, '..', 'apps', 'examples', 'desktop-notes'), '--store', 'notes');
await until('the desktop host', () => dt((t) => t.ready()));
assert.equal(await dt((t) => t.install('notes')), 'notes');
const inspect = () => dt((t) => t.inspect());
let ins = await inspect();
assert.equal(ins.statuses[0].state, 'running', JSON.stringify(ins.statuses));
assert.deepEqual(ins.trays.map((x) => [x.key, x.shown]), [['notes tray:notes', true]]);
assert.equal(ins.shortcuts[0].accel, 'CmdOrCtrl+Shift+Y');
const [card] = await dt(t => t.catalog());
assert.equal(card.metric, '0');
const menu = ins.trays[0].menu;
assert.deepEqual([menu[0], menu[1], menu[5], menu[6], menu[8], menu[9]], ['Open Notes', 'Quick note…', 'Mark all read (off)', 'Delete all notes', 'Import…', 'Export…']);
assert.deepEqual(menu[2], { 'New from template': ['idea', 'meeting'] });
step(`installed desktop-notes: a tray icon, a global shortcut (registered: ${ins.shortcuts[0].registered}), menu ${JSON.stringify(menu)}`);

cliJSON('call', 'notes', 'add', '{"text":"from the smoke test"}');
// The badge and the menu item's enabled state may come in separate patches.
ins = await until('the tray badge and an enabled Mark all read', async () => {
  const i = await inspect();
  return i.trays[0].title === '1' && i.trays[0].menu[5] === 'Mark all read' ? i : null;
});
await until('the widget count', async () => (await dt(t => t.catalog()))[0]?.metric === '1');
step(`an actor call set a state value; the tray shows '${ins.trays[0].title}'`);

await dt((t) => t.dispatch('notes', 'shortcut:param-quickKey', 'press'));
const quick = await until('the quick window', async () => app.windows().find((w) => w.url().includes('/desktop/notes#/quick')));
await quick.waitForLoadState('load');
ins = await until('the window to show', async () => ((await inspect()).windows.find((w) => w.visible) ? inspect() : null));
const qw = ins.windows.find((w) => w.visible);
assert.ok(Math.abs(qw.opacity - 0.95) < 0.01, `opacity ${qw.opacity}`);
const appFrame = await until('the app frame', async () => quick.frames().find((f) => /sbx\.localhost/.test(f.url())));
const isQuick = await until('the quick route', async () => {
  try {
    return await appFrame.evaluate(() => document.body.classList.contains('quick'));
  } catch {
    return false;
  }
});
assert.equal(isQuick, true);
step(`the shortcut opened the quick window (${quick.url()}), opacity ${qw.opacity.toFixed(2)}, route /quick in the app`);
await shot(quick, '4-quick-window');

await dt((t) => t.setParam('notes', 'quickOpacity', 0.6));
ins = await until('the new opacity', async () => {
  const i = await inspect();
  return Math.abs((i.windows.find((w) => w.open)?.opacity ?? 0) - 0.6) < 0.01 ? i : null;
});
step('a parameter changed the open window\'s opacity to 0.6');

// The page itself: claude.use('desktop') through the shell and the preload.
await until('the page to see Slop Desktop', async () => {
  try {
    return (await appFrame.evaluate(() => document.getElementById('status').textContent)) === 'on the desktop';
  } catch {
    return false;
  }
});
await appFrame.evaluate(async () => {
  const d = await claude.use('desktop');
  const l = await d.live.lease({ ttl: '60s', label: 'smoke' });
  await l.tray('notes').status('busy');
});
ins = await inspect();
assert.match(ins.trays[0].title, /⋯/);
assert.equal(ins.bridge.leases.length, 1);
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#/quick'))?.close());
ins = await until('the lease to go with its window', async () => {
  const i = await inspect();
  return i.trays[0].title === '1' && i.bridge.leases.length === 0 ? i : null;
});
step('the page took a lease and showed busy on the tray; closing its window undid it');

await dt((t) => t.live('notes', { op: 'set', node: 'tray:notes', props: { status: 'busy' } }, 'view:smoke'));
ins = await inspect();
assert.match(ins.trays[0].title, /⋯/);
await dt((t) => t.live('notes', { op: 'release' }, 'view:smoke'));
ins = await inspect();
assert.equal(ins.trays[0].title, '1');
step('a live change showed busy on the tray; releasing it restored the plan');

await dt((t) => t.dispatch('notes', 'tray:notes/menu/5', 'click'));
ins = await until('the badge to clear', async () => ((await inspect()).trays[0].title === '' ? inspect() : null));
step('Mark all read (a menu click in the app process) cleared the badge');

// Files: a .md opened with Slop Desktop (macOS open-file) goes to the app
// that associates md; Import… and Export… use the open and save dialogs.
const md = join(tmp, 'opened.md');
writeFileSync(md, 'opened with Slop Desktop');
await app.evaluate(({ app: a }, p) => a.emit('open-file', { preventDefault() {} }, p), md);
await until('the opened file as a note', async () => (await inspect()).trays[0].title === '1');
const notified = await app.evaluate(() => globalThis.slopDesktopTest.answers.notifications.map((n) => n.title));
assert.ok(notified.includes('Imported 1 note'), JSON.stringify(notified));
step('a .md file opened with Slop Desktop became a note, and the app notified');
await app.evaluate((_e, p) => void (globalThis.slopDesktopTest.answers.open = [p]), md);
await dt((t) => t.dispatch('notes', 'tray:notes/menu/8', 'click'));
await until('the imported note', async () => (await inspect()).trays[0].title === '2');
const exported = join(tmp, 'export.md');
await app.evaluate((_e, p) => void (globalThis.slopDesktopTest.answers.save = p), exported);
await dt((t) => t.dispatch('notes', 'tray:notes/menu/9', 'click'));
assert.match(readFileSync(exported, 'utf8'), /- opened with Slop Desktop\n- opened with Slop Desktop\n$/);
step('Import… read a picked file; Export… wrote the chosen file');

await app.evaluate(({ app }, id) => {
  app.emit('open-url', { preventDefault() {} }, 'slop-widget://open/' + id);
}, card.id);
await until('widget opens Notes', async () => app.windows().some(w => w.url().endsWith('/desktop/notes#/')));
step('widget snapshot followed the actor and its URL opened Notes');
await app.close();
assert.equal(existsSync(join(ud, 'slop.pid')), false, 'quitting stopped the server');
const free = await fetch(`http://127.0.0.1:${port}/healthz`).then(() => false, () => true);
assert.equal(free, true, 'nothing answers on the port after quit');
step('quitting stopped the server');

app = await launch();
const again = await slopWindow(app);
await again.waitForLoadState('load');
const sess2 = await signedIn(again);
assert.equal(sess2.signedIn, true);
const login2 = JSON.parse(readFileSync(join(ud, 'cli-login.json'), 'utf8'));
assert.equal(login2.tokenId, login.tokenId, 'a fresh CLI login is kept, not renewed');
step('a second launch opens signed in, keeping the CLI login');

const ins2 = await until('desktop-notes to start again', async () => {
  const i = await app.evaluate(() => globalThis.slopDesktopTest.inspect());
  return i?.statuses?.[0]?.state === 'running' && i.trays.length === 1 ? i : null;
});
assert.equal(ins2.trays[0].key, 'notes tray:notes');
assert.equal(await app.evaluate(() => globalThis.slopDesktopTest.catalog()[0].id), card.id);
await app.evaluate(() => globalThis.slopDesktopTest.uninstall('notes'));
assert.deepEqual(await app.evaluate(() => globalThis.slopDesktopTest.catalog()), []);
const ins3 = await app.evaluate(() => globalThis.slopDesktopTest.inspect());
assert.deepEqual([ins3.trays.length, ins3.shortcuts.length, ins3.statuses.length], [0, 0, 0]);
step('the installation started again on launch; removing it took the tray and shortcut away');

// A session that ended lands on /auth/login; the app signs in again.
await app.evaluate(({ session }) => session.defaultSession.clearStorageData({ storages: ['cookies'] }));
// (The back office may notice on its own and go to /auth/login; either
// way the app must sign in again.)
const port2 = new URL(again.url()).port;
// (return=/ — the back office; /agents forbids fetch with its CSP.)
await again.goto(`http://slop.localhost:${port2}/auth/login?return=/`).catch(() => {});
let back;
for (let i = 0; i < 100; i++) {
  back = await signedIn(again);
  if (back.signedIn && !again.url().includes('/auth/')) break;
  await new Promise((r) => setTimeout(r, 100));
}
assert.equal(back.signedIn, true, `still signed out at ${again.url()}`);
step('an ended session is signed in again from /auth/login');

// A port change in Settings moves the mounts to the new port (SLOP-014 14.4).
execFileSync(cli, ['--server', 'desktop', 'mount', 'set', `apps.localhost:${port}`, '/notes', 'notes', '-o', 'json'], { env });
await app.evaluate(() => globalThis.slopDesktopTest.openSettings());
const sw = await until('the settings window', async () => app.windows().find((w) => w.url().includes('settings.html')));
await sw.waitForLoadState('domcontentloaded');
await until('the form', async () => (await sw.inputValue('#port')) === String(port));
const newPort = port + 7;
sw.once('dialog', (d) => void d.accept());
await sw.fill('#port', String(newPort));
await sw.click('#save');
await until('running on the new port', async () => new RegExp(`Running on port ${newPort}`).test(await sw.textContent('#status-text')), 90_000);
const mountsNow = await until('the mount on the new port', async () => {
  const ms = JSON.parse(execFileSync(cli, ['--server', 'desktop', 'mount', 'ls', '--host', `apps.localhost:${newPort}`, '-o', 'json'], { env, encoding: 'utf8' }) || '[]');
  return ms.some((m) => m.mount?.path === '/notes') ? ms : null;
}, 30_000);
step(`changing the port to ${newPort} moved the mounts (${mountsNow.map((m) => m.mount.path).join(', ')})`);
await app.close();
console.log('smoke: ok');
