// The fixes for PR #72's review, end to end on the local test server:
// 1. events a handler emits tick with their types, so boards reading them rerun
// 2. a board whose run param is 'latest' follows a new run
// 3. handler(…).install() in run_js follows the mode (Ask plans it, Read-only refuses it)
// env: SLOP_BIN, TAP_TEST, PW_DIR. Runs on its own store (tap-review at /tap-review, set up and seeded
// here), because it starts runs: on the shared store, boards on 'latest' would then show its runs.
import { launch, openApp } from './05-browser.mjs';
import { execFileSync } from 'node:child_process';

const port = Number(process.env.TAP_PORT || 18371);
const env = { ...process.env, XDG_CONFIG_HOME: process.env.TAP_TEST + '/xdg', SLOP_SERVER: 'http://slop.localhost:' + port };
const slop = (...a) => execFileSync(process.env.SLOP_BIN, a, { env, encoding: 'utf8' });
const STORE = 'tap-review';
execFileSync(new URL('./04-setup.sh', import.meta.url).pathname, [process.env.TAP_APP || '/home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap', STORE, '/' + STORE], { env: process.env, stdio: 'ignore' });
slop('on', STORE, 'reset', '--confirm', 'reset');
slop('on', STORE, 'demo', 'seed');
slop('on', STORE, 'examples', 'install', '--all');
const results = [];
const ok = (name, cond, detail) => { results.push({ name, ok: !!cond }); console.log((cond ? 'ok   ' : 'FAIL ') + name + (detail ? ' :: ' + String(detail).slice(0, 300) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

slop('on', STORE, 'examples', 'install', 'alerts');
const b = await launch();
try {
  const { ctx, frame } = await openApp(b, port, '/' + STORE, { width: 1500, height: 950 });
  await frame.waitForSelector('#side a');

  // 1. alerts: the board reads alert.*, which only slow-alert emits. A run of our own, so that the
  // burst and its alert land in the board's 'latest' run (which it follows: fix 2)
  await frame.evaluate(() => { location.hash = '#/b/alerts'; });
  await frame.waitForSelector('#board .panel');
  await sleep(1500);
  await frame.evaluate(() => { window.__ticks = []; window.TapApp.tickHooks.push((t) => window.__ticks.push(t)); });
  const r1 = 'review-a-' + Date.now().toString(36);
  slop('on', STORE, 'run', 'start', r1);
  // one batch, one second: slow-alert counts slow faults per second of ts
  const sec = Math.floor(Date.now() / 1000) * 1000 + 100;
  slop('on', STORE, 'batch', '--json', JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ type: 'mm.fault', ts: sec + i * 10, data: { cpu: 2, lat_us: 1500, kind: 'major', comm: 'review' } }))));
  let seen = null;
  for (let i = 0; i < 40 && !seen; i++) { await sleep(250); seen = await frame.evaluate(() => (window.__ticks || []).find((t) => t.types && t.types['alert.slow_faults'])); }
  ok('a handler-emitted event ticks with its type', !!seen, JSON.stringify(seen));
  let st1 = null;
  for (let i = 0; i < 20; i++) {
    await sleep(250);
    st1 = await frame.evaluate(() => ({ run: window.TapApp.st.ir.values.run, n: window.TapApp.st.render && window.TapApp.st.render.vals.n, toast: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent).join(' | ') }));
    if (st1.run === r1 && st1.n === 1 && /alert\.slow_faults on cpu 2/.test(st1.toast)) break;
  }
  ok('the alerts board reran (count 1 in the new run) and its on(alert.*) toast fired', st1.run === r1 && st1.n === 1 && /alert\.slow_faults on cpu 2/.test(st1.toast), JSON.stringify(st1));
  slop('on', STORE, 'run', 'end', r1);

  // 2. a new run: kernel-boot's run param is 'latest'
  await frame.evaluate(() => { location.hash = '#/b/kernel-boot'; });
  await frame.waitForSelector('#board .panel');
  await sleep(1000);
  const runA = await frame.evaluate(() => window.TapApp.st.ir.values.run);
  const id = 'review-' + Date.now().toString(36);
  slop('on', STORE, 'run', 'start', id);
  slop('on', STORE, 'push', 'mm.fault', '--set', 'cpu=0', '--set', 'lat_us=50', '--set', 'kind=minor', '--set', 'comm=newrun');
  let runB = null;
  for (let i = 0; i < 40 && runB !== id; i++) { await sleep(250); runB = await frame.evaluate(() => window.TapApp.st.ir.values.run); }
  const args = await frame.evaluate(() => Object.values(window.TapApp.st.ir.queries).map((q) => q.args).flat());
  ok("a board on 'latest' follows a new run", runB === id && args.includes(id), JSON.stringify({ runA, runB }));
  slop('on', STORE, 'run', 'end', id);

  // 3. handler(…).install() in run_js follows the mode
  const tool = (code) => frame.evaluate((c) => window.TapAgent.runJs({ code: c }), code);
  const code = "return handler('review-probe').on('mm.fault').key(e => e.data.cpu).reduce((s, e) => ({ n: s.n + 1 }), { n: 0 }).install()";
  await frame.evaluate(() => { window.TapAgent.ag.mode = 'read'; });
  let out = await tool(code);
  ok('Read-only refuses handler(…).install()', /read-only mode: install handler review-probe/.test(out), out.slice(0, 200));
  await frame.evaluate(() => { window.TapAgent.ag.mode = 'ask'; });
  const pending = frame.evaluate((c) => window.TapAgent.runJs({ code: c }), code);
  await frame.waitForSelector('.msg.plan .row-btns .btn:not(.primary)', { timeout: 10000 });
  const card = await frame.evaluate(() => { const els = document.querySelectorAll('.msg.plan'); return els[els.length - 1].textContent; });
  await frame.click('.msg.plan .row-btns .btn:not(.primary)');
  out = await pending;
  ok('Ask puts handler(…).install() on a plan card', /install handler review-probe/.test(card) && /discarded by the person/.test(out), card.slice(0, 160));
  const hs = await frame.evaluate(() => window.TapAgent.ws.handlers().map((h) => h.name));
  ok('nothing was installed', !hs.includes('review-probe'), hs.join(', '));
  // ws.create checks the source while the plan waits: an install in it must not run
  const createCall = frame.evaluate((c) => window.TapAgent.runJs({ code: c }), "return await ws.create(`handler('review-probe2').on('mm.fault').key(e => 1).reduce((s) => s, {}).install()\\ndash('review-board').view(ui.table(tap.events('mm.fault').latest(3)).id('t')).register()`)");
  await frame.waitForFunction(() => document.querySelectorAll('.msg.plan .row-btns .btn:not(.primary)').length > 0, null, { timeout: 10000 });
  await sleep(1500);
  const hs2 = await frame.evaluate(() => window.TapAgent.ws.handlers().map((h) => h.name));
  ok("ws.create's check does not run an install in the source", !hs2.includes('review-probe2'), hs2.join(', '));
  await frame.click('.msg.plan .row-btns .btn:not(.primary)');
  await createCall;
  await ctx.close();
} finally { await b.close(); }
const bad = results.filter((x) => !x.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' ok');
process.exit(bad.length ? 1 : 0);
