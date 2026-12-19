// The For agents pane on the local server: open the seeded board (01-seed.sh), open the pane,
// screenshot it, click Copy for an agent and read the clipboard, compare with the CLI's
// contract, and call ws.contract through the page agent's run_js.
//   PW_DIR=… node 02-browser.mjs <out dir> [store=ctrc] [cli contract file]
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const helpers = (await import('node:fs')).readdirSync(join(here, '../../../18')).find((d) => d.startsWith('SLOP3-052--'));
const { launch, openApp } = await import(join(here, '../../../18', helpers, 'scripts/05-browser.mjs'));

const [out = '/tmp/ctr-shots', STORE = 'ctrc', cliFile] = process.argv.slice(2);
const port = Number(process.env.TAP_PORT || 18371);
mkdirSync(out, { recursive: true });
const errors = [];
const b = await launch();
try {
  const { ctx, page, frame } = await openApp(b, port, '/' + STORE, { width: 1500, height: 1000, errors });
  // the app frame may write the clipboard (slop's iframe allows clipboard-write) but not read
  // it: read it back from the top page
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(frame.url()).origin });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  await frame.evaluate(() => { location.hash = '#/b/pantry'; });
  await frame.waitForSelector('.bhead h1', { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, '01-board.png') });
  await frame.click('button:has-text("For agents")');
  await frame.waitForSelector('.ctr-type', { timeout: 20000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(out, '02-for-agents.png') });
  const pills = await frame.$$eval('.ctr-type .pill', (els) => els.map((e) => e.textContent));
  console.log('status pills:', JSON.stringify(pills));
  await frame.click('button:has-text("Copy for an agent")');
  await page.waitForTimeout(400);
  const toast = await frame.$$eval('.toast', (els) => els.map((e) => e.textContent).join(' | ')).catch(() => '');
  console.log('toast:', toast);
  const copied = await clip();
  console.log('copied:', copied.split('\n').length, 'lines; starts', JSON.stringify(copied.slice(0, 60)));
  if (cliFile) {
    // the CLI names an endpoint (or not) and the page names its own origin: compare the rest
    const norm = (s) => s.replace(/^- Over HTTP:.*$/m, '- Over HTTP: …').replace(/last \d+[smhd] ago/g, 'last …').trim();
    const cli = readFileSync(cliFile, 'utf8');
    console.log('same as the CLI, but for the HTTP line and ages:', norm(cli.slice(cli.indexOf('# Board'))) === norm(copied));
  }
  await frame.click('button:has-text("Copy command")');
  await page.waitForTimeout(200);
  console.log('command:', await clip());
  await frame.click('button:has-text("Copy URL")');
  await page.waitForTimeout(200);
  console.log('url:', await clip());
  // the page agent's ws.contract
  const r = await frame.evaluate(async () => window.TapAgent.runJs({ code: 'const c = await ws.contract("pantry"); return { types: c.types.map((t) => t.type + ":" + t.fields.filter((f) => f.status !== "ok").map((f) => f.name + " " + f.status).join(",")), lines: c.markdown.split("\\n").length }' }));
  console.log('ws.contract:', JSON.stringify(r).slice(0, 400));
  // a write from the page (an override through the page agent, as Auto mode applies it): the board's
  // document carries facts, computed in the page (the actor never runs board source)
  // Auto mode applies at once (in Ask mode the change waits for the person)
  const w = await frame.evaluate(async () => { window.TapAgent.ag.mode = 'auto'; return window.TapAgent.runJs({ code: 'const b = ws.board("pantry"); await b.set("n.label", "requests (all)"); return "ok"' }); });
  console.log('override:', JSON.stringify(w).slice(0, 160));
  await page.waitForTimeout(800);
  console.log('facts after a page write:', await frame.evaluate(() => { const d = window.TapApp.st.boards.pantry; return d && d.facts ? 'yes, ' + d.facts.types.map((t) => t.type + (t.decl ? ' (declared)' : '')).join(', ') : 'no'; }));
  await frame.evaluate(() => { const p = document.querySelector('.dpane'); if (p) p.scrollTop = 10000; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, '03-for-agents-bottom.png') });
  console.log('page errors:', errors.length ? errors : 'none');
  await ctx.close();
} finally { await b.close(); }
