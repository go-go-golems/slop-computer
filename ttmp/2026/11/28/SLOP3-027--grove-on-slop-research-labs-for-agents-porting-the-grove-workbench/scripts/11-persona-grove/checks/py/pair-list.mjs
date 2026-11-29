// pair-list.mjs: open /lab-cw as the person, open Pair an agent, print the
// dialog's list of agents (shots/check-pair-list.png). Env: PW_DIR, CHROME, PORT, RUN, PERSON_EMAIL, PERSON_NAME.
import { createRequire } from 'node:module';
import path from 'node:path';
const { chromium } = createRequire(path.join(process.env.PW_DIR, 'x.js'))('playwright');
const { PORT, RUN, PERSON_EMAIL, PERSON_NAME } = process.env;
const SLOP = `http://slop.localhost:${PORT}`, LIVE = `http://apps.localhost:${PORT}`;
const b = await chromium.launch({ args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1', '--no-proxy-server'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
try {
  const pg = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  await pg.goto(`${SLOP}/auth/login?return=/`, { waitUntil: 'domcontentloaded' });
  await pg.fill('input[name=email]', PERSON_EMAIL);
  if (await pg.locator('input[name=name]').count()) await pg.fill('input[name=name]', PERSON_NAME);
  await Promise.all([pg.waitForLoadState('domcontentloaded'), pg.locator('form button, form input[type=submit]').first().click()]);
  await pg.goto(`${LIVE}/_site/login?return=/lab-cw`, { waitUntil: 'load' });
  const go = pg.getByRole('button', { name: /continue|allow|approve|sign in/i });
  if (await go.count()) await Promise.all([pg.waitForLoadState('load'), go.first().click()]);
  await pg.goto(`${LIVE}/lab-cw`, { waitUntil: 'load' });
  let fr = null;
  for (let i = 0; i < 60 && !fr; i++) { for (const f of pg.frames()) if (await f.getByRole('button', { name: 'Pair an agent' }).count().catch(() => 0)) { fr = f; break; } if (!fr) await pg.waitForTimeout(500); }
  if (!fr) { console.log('no Pair an agent button'); process.exit(0); }
  await fr.getByRole('button', { name: 'Pair an agent' }).click();
  await fr.locator('.pair-list table, .pair-list p').first().waitFor({ timeout: 15000 }).catch(() => {});
  await pg.waitForTimeout(800);
  console.log((await fr.locator('.pair-list').innerText()).replace(/\s+/g, ' '));
  await pg.screenshot({ path: path.join(RUN, 'shots', 'check-pair-list.png'), fullPage: true }).catch(() => {});
} finally { await b.close(); }
