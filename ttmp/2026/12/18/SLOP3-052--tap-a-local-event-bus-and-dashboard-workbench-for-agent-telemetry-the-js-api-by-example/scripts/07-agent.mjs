// The dashboard agent end to end, on a local server with --llm fake (its /tool command
// calls run_js with the JSON given). Ask mode: a plan that adds a panel and widens a
// window, applied by clicking Apply. Read-only: refused. Auto: applied at once.
// Screenshots go to screenshots/agent-*.png.   PW_DIR=… node 07-agent.mjs
import { launch, openApp } from './05-browser.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots');
const port = process.env.TAP_PORT || 18371;
const shot = (page, name) => page.screenshot({ path: join(dir, 'agent-' + name + '.png') });
const tool = (code) => '/tool run_js ' + JSON.stringify({ code });
const browser = await launch();
const errors = [];
let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
try {
  const { ctx, page, frame } = await openApp(browser, port, '/tap', { width: 1600, height: 1000, errors });
  await frame.waitForSelector('#side a');
  await frame.evaluate(() => { location.hash = '#/b/kernel-boot'; });
  await frame.waitForSelector('[data-node="lat"] svg');
  // a clean start: no overrides on kernel-boot, and a new chat (an earlier page that closed mid-run
  // leaves the session busy: run_active)
  await frame.evaluate(() => window.TapApp.setOverrides([]));
  await frame.evaluate(() => window.TapAgent.newChat());
  await page.waitForTimeout(800);
  async function send(text, mode) {
    await frame.waitForFunction(() => !window.TapAgent.ag.running, null, { timeout: 30000 });
    await frame.evaluate((m) => { localStorage.setItem('tap.agent.mode', m); window.TapAgent.ag.mode = m; window.TapApp.drawer('agent'); }, mode);
    await frame.fill('.compose textarea', text);
    await frame.click('.compose .btn');
  }
  // 1. look: types
  await send(tool('const t = ws.types(); return { types: Object.keys(t).length, faults: t["mm.fault"] }'), 'ask');
  await frame.waitForFunction(() => document.querySelectorAll('.msg.tool .out').length && !/running/.test(document.querySelector('.msg.tool .out').textContent));
  const out1 = await frame.textContent('.msg.tool .out');
  ok(/faults:/.test(out1) && /lat_us:int/.test(out1), 'run_js ws.types() returns the fields: ' + out1.split('\n')[1]);
  await page.waitForTimeout(600);
  await shot(page, '01-types');
  // 2. Ask mode: a plan, then Apply
  const plan = [
    "await ws.plan('Per-CPU slow faults, and a longer window', async () => {",
    "  const b = ws.board('kernel-boot')",
    "  b.set('lat.query.since', '5m')",
    "  b.add(ui.chart.bar(tap.events('mm.fault').run(param.ref('run')).where((e, p) => e.data.lat_us.gt(p.threshold)).groupBy(e => ({ cpu: e.data.cpu })).agg({ slow: x.count() })).x('cpu').y('slow').title('Slow faults per CPU (agent)').id('slow-cpu').span(3), { after: 'lat' })",
    "})",
    "return ws.board('kernel-boot').overrides().length",
  ].join('\n');
  await send(tool(plan), 'ask');
  await frame.waitForSelector('.msg.plan .btn.primary');
  ok(true, 'Ask mode shows a plan card');
  await page.waitForTimeout(400);
  await shot(page, '02-plan');
  await frame.click('.msg.plan .btn.primary');
  await frame.waitForSelector('[data-node="slow-cpu"] svg', { timeout: 15000 });
  ok(true, 'after Apply the board has the agent’s panel slow-cpu');
  const ov = await frame.evaluate(() => (window.TapApp.st.boards['kernel-boot'].overrides || []).length);
  ok(ov === 2, 'kernel-boot has 2 overrides (got ' + ov + ')');
  await page.waitForTimeout(1200);
  await shot(page, '03-applied');
  // 3. Read-only: refused
  await send(tool("return ws.board('kernel-boot').set('p95.label', 'nope')"), 'read');
  await frame.waitForFunction(() => /read-only mode/.test([...document.querySelectorAll('.msg.tool .out')].pop().textContent));
  ok(true, 'Read-only mode refuses a change');
  // 4. Auto: a diagnostic, then a change applied at once
  await send(tool("return ws.board('kernel-boot').set('lat.since', '15m')"), 'auto');
  await frame.waitForFunction(() => /belongs to its query/.test([...document.querySelectorAll('.msg.tool .out')].pop().textContent));
  ok(true, 'a bad path gets the diagnostic: ' + (await frame.evaluate(() => [...document.querySelectorAll('.msg.tool .out')].pop().textContent.split('\n')[0])));
  await send(tool("await ws.board('kernel-boot').set('p95.attrs.warn', 60); return ws.board('kernel-boot').overrides().length"), 'auto');
  await frame.waitForFunction(() => (window.TapApp.st.boards['kernel-boot'].overrides || []).length === 3, null, { timeout: 10000 });
  ok(true, 'Auto mode applies at once (3 overrides)');
  // 5. the IR drawer shows the overrides
  await page.waitForTimeout(1200);
  await frame.evaluate(() => window.TapApp.drawer('ir'));
  await page.waitForTimeout(500);
  await shot(page, '04-ir-overrides');
  // leave kernel-boot as it was
  await frame.evaluate(() => window.TapApp.setOverrides([]));
  await page.waitForTimeout(500);
  await ctx.close();
} finally { await browser.close(); }
console.log(fail ? fail + ' FAILED' : 'all ok', errors.length ? '· console errors: ' + errors.length : '');
process.exit(fail ? 1 : 0);
