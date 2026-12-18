// Visit Tap's boards on a local server and save screenshots into the ticket.
//   PW_DIR=… node 06-tour.mjs [board …]     (port: TAP_PORT, default 18371; mount /tap)
// Writes screenshots/<NN>-<board>.png and prints panel errors found on each board.
import { launch, openApp } from './05-browser.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots');
const port = process.env.TAP_PORT || 18371;
const only = process.argv.slice(2);
const prefix = process.env.SHOT_PREFIX || 'tour';
const browser = await launch();
const errors = [];
try {
  const { ctx, page, frame } = await openApp(browser, port, '/tap', { width: Number(process.env.W || 1440), height: Number(process.env.H || 900), errors });
  if (process.env.THEME) await frame.evaluate((t) => { localStorage.setItem('tap.theme', t); document.documentElement.dataset.theme = t; }, process.env.THEME);
  await frame.waitForSelector('#side a', { timeout: 20000 });
  const boards = only.length ? only : await frame.$$eval('#side a[href^="#/b/"]', (as) => as.map((a) => a.getAttribute('href').slice(4)));
  let i = 0;
  for (const b of boards) {
    i++;
    if (b.startsWith('#') || b === 'examples' || b === 'explore') {
      await frame.evaluate((hsh) => { location.hash = hsh; }, b.startsWith('#') ? b : '#/' + b);
    } else await frame.evaluate((n) => { location.hash = '#/b/' + n; }, b);
    await page.waitForTimeout(Number(process.env.WAIT || 2200));
    const errs = await frame.$$eval('.panel-err:not([hidden]), .board-err', (es) => es.map((e) => (e.closest('[data-node]') ? e.closest('[data-node]').dataset.node + ': ' : '') + e.textContent));
    const name = String(i).padStart(2, '0') + '-' + b.replace(/[^\w-]/g, '_');
    const full = process.env.FULL !== '0';
    // the app's frame fills the page; screenshot the frame's own scroll height
    const hgt = full ? await frame.evaluate(() => Math.max(document.querySelector('.main') ? document.querySelector('.main').scrollHeight + 48 : 0, innerHeight)) : 0;
    if (full && hgt > page.viewportSize().height) await page.setViewportSize({ width: page.viewportSize().width, height: Math.min(hgt, 4000) });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(dir, prefix + '-' + name + '.png') });
    if (full) await page.setViewportSize({ width: Number(process.env.W || 1440), height: Number(process.env.H || 900) });
    console.log(name, errs.length ? 'ERRORS ' + JSON.stringify(errs) : 'ok');
  }
  await ctx.close();
} finally { await browser.close(); }
if (errors.length) console.log('console errors:', errors.length, errors.slice(0, 5));
