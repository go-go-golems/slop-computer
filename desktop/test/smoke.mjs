// End-to-end smoke test of Slop Desktop: the real app (Electron) and the
// real slop binary, in a throwaway profile. First run → the server starts
// → the window is signed in as the owner (admin) → the CLI login exists →
// quitting stops the server → a second launch opens signed in again.
//
//   make build && cd desktop && npm run smoke
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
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
await app.close();
console.log('smoke: ok');
