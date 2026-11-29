// pair-from-page.mjs: the person pairs an agent from the lab's page, as a
// person would: sign in, open the lab (mounted at /lab-cw on the live host),
// press "Pair an agent", fill the dialog, press Pair, allow slop's sheet, read
// the code. Writes the code to $RUN/secrets/pair-code (never stdout) and the
// screenshots to $RUN/shots/setup-pair-*.png.
//   PW_DIR=… CHROME=… PORT=… RUN=… PERSON_EMAIL=… PERSON_NAME=… node pair-from-page.mjs '{"name":…,"role":…,"questions":"T3",…}'
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const { chromium } = createRequire(path.join(process.env.PW_DIR, 'x.js'))('playwright');
const { PORT, RUN, PERSON_EMAIL, PERSON_NAME } = process.env;
const form = JSON.parse(process.argv[2]);
const SLOP = `http://slop.localhost:${PORT}`, LIVE = `http://apps.localhost:${PORT}`;
const shot = (pg, n) => pg.screenshot({ path: path.join(RUN, 'shots', `setup-pair-${n}.png`), fullPage: true }).catch(() => {});
fs.mkdirSync(path.join(RUN, 'shots'), { recursive: true });
const b = await chromium.launch({ args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1', '--no-proxy-server'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
try {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const pg = await ctx.newPage();
  await pg.goto(`${SLOP}/auth/login?return=/`, { waitUntil: 'domcontentloaded' });
  await pg.fill('input[name=email]', PERSON_EMAIL);
  if (await pg.locator('input[name=name]').count()) await pg.fill('input[name=name]', PERSON_NAME);
  await Promise.all([pg.waitForLoadState('domcontentloaded'), pg.locator('form button, form input[type=submit]').first().click()]);
  await pg.goto(`${LIVE}/_site/login?return=/lab-cw`, { waitUntil: 'load' });
  const go = pg.getByRole('button', { name: /continue|allow|approve|sign in/i });
  if (await go.count()) await Promise.all([pg.waitForLoadState('load'), go.first().click()]);
  await pg.goto(`${LIVE}/lab-cw`, { waitUntil: 'load' });
  // the page runs in a frame; find the one with the button
  let fr = null;
  for (let i = 0; i < 60 && !fr; i++) {
    for (const f of pg.frames()) if (await f.getByRole('button', { name: 'Pair an agent' }).count().catch(() => 0)) { fr = f; break; }
    if (!fr) await pg.waitForTimeout(500);
  }
  if (!fr) { await shot(pg, 'no-button'); throw new Error('no "Pair an agent" button on /lab-cw'); }
  await fr.getByRole('button', { name: 'Pair an agent' }).click();
  const dlg = fr.locator('dialog.pair-dlg');
  await dlg.locator('input[name=name]').fill(form.name);
  await dlg.locator('select[name=role]').selectOption(form.role);
  for (const k of ['questions', 'provider', 'model', 'client', 'effort']) if (form[k]) await dlg.locator(`input[name=${k}]`).fill(form[k]);
  if (form.hours) await dlg.locator('input[name=hours]').fill(String(form.hours));
  await shot(pg, '1-dialog');
  await dlg.getByRole('button', { name: 'Pair', exact: true }).click();
  // slop's own sheet, in the shell around the page: "Allow … to do this?"
  const allow = pg.getByRole('button', { name: 'Allow', exact: true });
  await allow.waitFor({ timeout: 15000 });
  await shot(pg, '2-sheet');
  fs.writeFileSync(path.join(RUN, 'pair-sheet.txt'), (await pg.locator('body').innerText()).slice(0, 2000));
  await allow.click();
  const code = dlg.locator('.pair-code b.mono');
  await code.waitFor({ timeout: 15000 });
  const c = (await code.innerText()).trim();
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c)) throw new Error('the dialog showed no code');
  (fs.writeFileSync(path.join(RUN, 'secrets', 'pair-code'), c + '\n', { mode: 0o600 }));
  // the screenshot must not carry the code (review pages show checker shots)
  await dlg.evaluate((n, c) => { n.innerHTML = n.innerHTML.split(c).join('XXXX-XXXX'); }, c).catch(() => {});
  await shot(pg, '3-code');
  console.log('paired from the page');
} finally {
  await b.close();
}
