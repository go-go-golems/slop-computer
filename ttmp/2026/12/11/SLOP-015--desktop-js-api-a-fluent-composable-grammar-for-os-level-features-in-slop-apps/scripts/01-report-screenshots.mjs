// Screenshots for the SLOP-014 and SLOP-015 reports: the real Slop Desktop
// (Electron, development build) and the real slop binary in a throwaway
// profile, with staged data (notes, focus sessions, an app with a typo, an
// update that asks for more). Each shot is a window's own page rendered by
// Chromium at 2x (CDP device metrics), not a screen capture: this needs no
// Screen Recording permission, and shows no native title bar, tray or menu.
// What the trays show is saved in inspect.json.
//
//   make build && (cd desktop && node build.mjs)
//   node ttmp/.../scripts/01-report-screenshots.mjs <out dir>
//   python3 ttmp/.../scripts/02-frame-screenshots.py <out dir> <framed dir>
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../../../../../..');
const desktop = join(repo, 'desktop');
const { _electron: electron } = createRequire(join(desktop, 'package.json'))('playwright-core');
const out = resolve(process.argv[2] || 'shots');
mkdirSync(out, { recursive: true });

const tmp = mkdtempSync(join(tmpdir(), 'slop-shots-'));
const env = {
  ...process.env,
  SLOP_DESKTOP_USER_DATA: join(tmp, 'userData'),
  SLOP_DESKTOP_NO_UPDATES: '1',
  SLOP_DESKTOP_PORT: '18470',
  SLOP_BINARY: join(repo, 'slop'),
  SLOP_CREDENTIALS: join(tmp, 'credentials.json'),
  SLOP_CONFIG: join(tmp, 'config.yaml'),
  SLOP_DESKTOP_TEST: '1',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, ms = 30_000) => {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    try {
      const v = await f();
      if (v) return v;
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`timed out waiting for ${what}${last ? `: ${last.message}` : ''}`);
};

const app = await electron.launch({ args: [desktop], env, cwd: desktop });
const dt = (f, ...args) =>
  app.evaluate((_e, [src, a]) => new Function('t', 'a', `return (${src})(t, ...a)`)(globalThis.slopDesktopTest, a), [f.toString(), args]);
const cli = (...args) => execFileSync(join(repo, 'slop'), ['--server', 'desktop', ...args, '-o', 'json'], { env, encoding: 'utf8' });
const json = (verb, args) => cli(...verb.split(' '), '--json', JSON.stringify(args));

/** shot renders a window's page in an emulated w×h viewport at 2x and
 * saves it; with an element, only that element. The emulated viewport makes
 * the result independent of the window's real size (a tiling window
 * manager resizes windows) and of the display's scale. */
async function shot(page, name, w, h, element) {
  const cdp = await page.context().newCDPSession(page);
  // An app's page is a cross-origin iframe, rendered in its own process,
  // which a device scale override does not reach; page zoom does. So pages
  // with an app frame render at zoom 2 in a viewport twice the size.
  const zoom = !element && page.frames().some((f) => /sbx\.localhost/.test(f.url()));
  const setZoom = (z) => app.evaluate(({ BrowserWindow }, [u, z2]) =>
    BrowserWindow.getAllWindows().find((x) => x.webContents.getURL() === u)?.webContents.setZoomFactor(z2), [page.url(), z]);
  if (zoom) {
    await setZoom(2);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w * 2, height: h * 2, deviceScaleFactor: 1, mobile: false });
  } else {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false });
  }
  await sleep(zoom ? 1200 : 700);
  let clip;
  if (element) {
    const r = await element.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.x + scrollX, y: b.y + scrollY, width: b.width, height: b.height };
    });
    clip = { ...r, scale: 1 };
  }
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip, captureBeyondViewport: true } : {}) });
  writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
  if (zoom) await setZoom(1);
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await cdp.detach();
  console.log(`- ${name}.png`);
}

/** sizeOf sets the content size of the window showing a page. */
async function sizeOf(page, w, h) {
  const url = page.url();
  await app.evaluate(({ BrowserWindow }, [u, w2, h2]) => {
    const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL() === u);
    win?.setContentSize(w2, h2);
    win?.center();
  }, [url, w, h]);
  await sleep(500);
}

const appFrame = (page) => until('the app frame', async () => page.frames().find((f) => /sbx\.localhost/.test(f.url())));

// ---- SLOP-014: the first run ---------------------------------------------
const settings = await app.firstWindow();
await settings.waitForLoadState('domcontentloaded');
await sizeOf(settings, 620, 820);
await settings.fill('#name', 'Sam Example');
await settings.fill('#email', 'sam@desktop.local');
await settings.selectOption('#llm', 'fake');
await settings.locator('#email').blur();
await shot(settings, 'slop-desktop-welcome', 620, 820);
await settings.click('#save');

const win = await until('the slop window', async () =>
  app.windows().find((w) => /^http:\/\/slop\.localhost:\d+\//.test(w.url()) && !w.url().includes('/auth/')));
await win.waitForLoadState('load');
const port = Number(new URL(win.url()).port);
await until('Running', async () => /Running/.test(await settings.textContent('#status-text')));
await until('the port in the form', async () => (await settings.inputValue('#port')) === String(port));
await until('the desktop host', () => dt((t) => t.ready()));
await settings.evaluate(() => window.scrollTo(0, 0));
await shot(settings, 'slop-desktop-settings', 620, 820);

// ---- staged data ----------------------------------------------------------
cli('store', 'new', 'notes');
cli('push', join(repo, 'apps/examples/desktop-notes'), '--store', 'notes');
for (const text of ['Read the SLOP-015 design guide', 'Book train tickets to Lyon', 'Return the library books']) {
  cli('call', 'notes', 'add', JSON.stringify({ text }));
}
cli('call', 'notes', 'markAllRead', '{}');
for (const text of ['Call the plumber about the kitchen sink', 'Draft the Q1 plan: three goals, one page', 'Buy coffee beans (the Ethiopian ones)']) {
  cli('call', 'notes', 'add', JSON.stringify({ text }));
}

// Backdate the notes so the cards read like a day's use.
const ages = { 'Read the SLOP-015 design guide': 26, 'Book train tickets to Lyon': 5, 'Return the library books': 3, 'Call the plumber about the kitchen sink': 1.5,
  'Draft the Q1 plan: three goals, one page': 0.7, 'Buy coffee beans (the Ethiopian ones)': 0.2 };
json('docs update', {
  store: 'notes',
  batch: JSON.parse(cli('docs', 'query', 'notes', 'notes')).map((d) => ({ path: d.path, data: { at: Date.now() - (ages[d.body.text] ?? 0) * 3_600_000 } })),
});

cli('store', 'new', 'focus');
cli('push', join(repo, 'apps/examples/desktop-focus'), '--store', 'focus');
const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };
const sessions = [['Review the bridge PR', 50, at(9, 10)], ['Write the capability help page', 25, at(10, 20)], ['Inbox zero', 15, at(11, 5)]];
json('docs set', {
  store: 'focus',
  batch: sessions.map(([label, minutes, t]) => ({ path: `sessions/s${t.toString(36)}`, data: { label, minutes, at: t, day: new Date(t).toISOString().slice(0, 10) } })),
});
cli('call', 'focus', 'start', JSON.stringify({ minutes: 25, label: 'Write the SLOP-015 report' }));
json('docs set', { store: 'focus', batch: [
  { path: 'desktop/state/values/startedAt', data: { value: Date.now() - 591_000 } },
  { path: 'desktop/state/values/endsAt', data: { value: Date.now() + 909_000 } },
] });

// A draft of the notes app with a typo in its desktop file.
const draft = join(tmp, 'notes-draft');
cpSync(join(repo, 'apps/examples/desktop-notes'), draft, { recursive: true });
const dj = join(draft, 'desktop.js');
writeFileSync(dj, readFileSync(dj, 'utf8').replace('.tooltip(', '.tooltp('));
writeFileSync(join(draft, 'app.json'), readFileSync(join(draft, 'app.json'), 'utf8').replace('"Desktop Notes"', '"Notes (draft)"'));
cli('store', 'new', 'notes-draft');
cli('push', draft, '--store', 'notes-draft');

await dt((t) => t.install('notes'));
await dt((t) => t.install('focus'));
await dt((t) => t.install('notes-draft')).catch(() => {});
await until('the tray badge', async () => (await dt((t) => t.inspect())).trays.find((x) => x.key === 'notes tray:notes')?.title === '3');
await dt((t) => t.setParam('notes', 'quickOpacity', 0.92));
await dt((t) => t.live('notes', { op: 'set', node: 'tray:notes', props: { status: 'attention' } }, 'agent:helper'));
await dt((t) => t.dispatch('notes', 'tray:notes/menu/2/1', 'click')); // a note from the meeting template

// ---- SLOP-015: pages and windows --------------------------------------------
await sizeOf(win, 960, 700);
await win.goto(`http://apps.localhost:${port}/_site/login?return=${encodeURIComponent('/desktop/notes')}`);
await win.waitForLoadState('load');
let page = await appFrame(win);
await until('the notes and the desktop', async () =>
  (await page.locator('#list li').count()) >= 7 && (await page.textContent('#status')) === 'on the desktop');
await sleep(600);
await shot(win, 'slop-desktop-apps-notes', 960, 700);

// A page-created window (live.create.window) for one note.
await page.locator('#list li').nth(1).hover();
await page.locator('#list li .open').nth(1).click();
const noteWin = await until('the note window', async () => app.windows().find((w) => w.url().includes('#/note/')));
await noteWin.waitForLoadState('load');
const nf = await appFrame(noteWin);
await until('the note text', async () => ((await nf.textContent('#single-text')) || '').length > 3);
await sleep(400);
await shot(noteWin, 'slop-desktop-apps-note-window', 380, 220);

await dt((t) => t.dispatch('notes', 'shortcut:param-quickKey', 'press'));
const quick = await until('the quick window', async () => app.windows().find((w) => w.url().includes('#/quick')));
await quick.waitForLoadState('load');
const qf = await appFrame(quick);
await until('the quick route', async () => qf.evaluate(() => document.body.classList.contains('quick')));
await qf.fill('#text', 'Ask about the venue for the March offsite');
await shot(quick, 'slop-desktop-apps-quick', 420, 180);

await sizeOf(win, 900, 600);
await win.goto(`http://apps.localhost:${port}/desktop/focus`);
await win.waitForLoadState('load');
page = await appFrame(win);
await until('the focus timer', async () =>
  (await page.textContent('#phase')) === 'Focusing' && (await page.locator('#sessions li:not(.empty)').count()) === 3 && !(await page.locator('#desk').isHidden()));
await sleep(700);
await shot(win, 'slop-desktop-apps-focus', 900, 600);

// ---- SLOP-014: the back office ------------------------------------------------
await sizeOf(win, 1100, 640);
await win.goto(`http://slop.localhost:${port}/#stores`);
await win.waitForLoadState('load');
await until('the stores table', async () => (await win.locator('td', { hasText: /^notes$/ }).count()) > 0);
await win.locator('td', { hasText: /^notes$/ }).first().click();
await sleep(1500);
await shot(win, 'slop-desktop-backoffice-stores', 1100, 640);

// ---- SLOP-015: the settings section, with an update that asks for more --------
const v2 = join(tmp, 'notes-v2');
cpSync(join(repo, 'apps/examples/desktop-notes'), v2, { recursive: true });
writeFileSync(join(v2, 'app.json'), readFileSync(join(v2, 'app.json'), 'utf8').replace('"files"]', '"files", "dock"]'));
const v2js = join(v2, 'desktop.js');
writeFileSync(v2js, readFileSync(v2js, 'utf8').replace("  d.window('quick')", "  d.dock().badge(unread.map((n) => (n > 0 ? n : null)));\n\n  d.window('quick')"));
cli('push', v2, '--store', 'notes');
await until('the pending update', async () => (await settings.locator('text=asks for more').count()) > 0, 30_000);
await until('the owners row', async () => (await settings.locator('#installed code').count()) > 0);
await sleep(500);
await shot(settings, 'slop-desktop-apps-settings', 620, 900, settings.locator('#desktop-apps'));

// ---- SLOP-014: the log and backups ---------------------------------------------
await settings.click('#show-log');
const logs = await until('the log window', async () => app.windows().find((w) => w.url().includes('logs.html')));
await logs.waitForLoadState('load');
await sleep(1500);
const text = await logs.evaluate(() => document.body.innerText);
writeFileSync(join(out, 'log-window.txt'), text);
const host = execFileSync('hostname', { encoding: 'utf8' }).trim().split('.')[0];
if (text.includes(process.env.HOME) || text.includes(host)) console.log('- log window skipped: it shows a home folder or the host name');
else {
  await sizeOf(logs, 900, 520);
  await shot(logs, 'slop-desktop-log', 900, 520);
}

writeFileSync(join(out, 'inspect.json'), JSON.stringify(await dt((t) => t.inspect()), null, 2));
await settings.click('#backup');
await until('the backup', async () => /Backup made/.test(await settings.textContent('#saved')), 60_000);
await shot(settings, 'slop-desktop-backups', 620, 900, settings.locator('#more'));

await app.close();
console.log(`profile ${tmp}\nshots in ${out}`);
