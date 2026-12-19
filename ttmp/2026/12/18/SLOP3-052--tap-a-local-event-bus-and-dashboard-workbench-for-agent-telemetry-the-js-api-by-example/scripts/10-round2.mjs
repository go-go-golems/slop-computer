// The v4 changes made for persona round 2's findings, end to end through run_js in the real page.
// Its own store (tap-r2 at /tap-r2), seeded here. env: SLOP_BIN, TAP_TEST, PW_DIR
import { launch, openApp } from './05-browser.mjs';
import { execFileSync } from 'node:child_process';

const port = Number(process.env.TAP_PORT || 18371);
const env = { ...process.env, XDG_CONFIG_HOME: process.env.TAP_TEST + '/xdg', SLOP_SERVER: 'http://slop.localhost:' + port };
const slop = (...a) => execFileSync(process.env.SLOP_BIN, a, { env, encoding: 'utf8' });
const STORE = 'tap-r2';
execFileSync(new URL('./04-setup.sh', import.meta.url).pathname, [process.env.TAP_APP || '/home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap', STORE, '/' + STORE], { env: process.env, stdio: 'ignore' });
slop('on', STORE, 'reset', '--confirm', 'reset');
// reset keeps handlers: the last check below reinstalls slow-alert without retain, so start from the example's
try { slop('on', STORE, 'handler', 'rm', 'slow-alert'); } catch (e) { /* not installed yet */ }
slop('on', STORE, 'demo', 'seed');
slop('on', STORE, 'examples', 'install', '--all');

const results = [];
const ok = (name, cond, detail) => { results.push({ name, ok: !!cond }); console.log((cond ? 'ok   ' : 'FAIL ') + name + (detail ? ' :: ' + String(detail).replace(/\s+/g, ' ').slice(0, 260) : '')); };
const b = await launch();
try {
  const { ctx, frame } = await openApp(b, port, '/' + STORE, { width: 1500, height: 950 });
  await frame.waitForSelector('#side a');
  await frame.evaluate(() => { window.TapAgent.ag.mode = 'auto'; window.TapAgent.ag.sees = false; window.TapApp.drawer('agent'); });   // a text-only model, like DeepSeek; the chat open
  const tool = (code) => frame.evaluate((c) => window.TapAgent.runJs({ code: c }), code);

  // screenshot targets (4 of 18 runs)
  let out = await tool("return await ws.screenshot(ws.board('kernel-boot'))");
  ok('ws.screenshot(ws.board(name))', /screenshot: board kernel-boot/.test(out) && /shows:/.test(out) && /panels:/.test(out), out);
  out = await tool("const w = await ws.show(ui.table(tap.events('mm.fault').groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count() })).tone({ n: v => v > 50 ? 'hot' : 'ok' }).id('t'), { title: 'per cpu' }); return await ws.screenshot(w)");
  ok("ws.screenshot(what ws.show returned), with the widget's text", /screenshot: widget w\d/.test(out) && /shows:/.test(out), out);
  const hot = await frame.evaluate(() => document.querySelectorAll('[data-widget] td.cell-hot').length);
  ok('a table column tone colours its cells', hot > 0, 'cells ' + hot);
  out = await tool("return await ws.screenshot('alerts/lat')");
  ok("ws.screenshot('board/panel')", /screenshot: panel lat on alerts/.test(out), out);
  await frame.evaluate(() => { location.hash = '#/b/kernel-boot'; });
  await frame.waitForSelector('#board .panel');
  out = await tool("return await ws.screenshot('list')");
  ok('a panel id on a board that is not open opens it', /screenshot: panel list on alerts/.test(out), out);
  out = await tool("return await ws.screenshot('nope')");
  ok('a wrong target lists the forms', /ws\.board\(name\), "board\/panel"/.test(out), out);

  // params: value() reads, value(v) sets and waits, reset(), params()
  out = await tool("const b = ws.board('kernel-boot'); await b.open(); const before = b.param('run').value(); return { before, after: ws.board('kernel-boot').param('run').value() }");
  ok('b.param(p).value() reads and changes nothing', /before:[\s\S]*default: latest[\s\S]*after:[\s\S]*default: latest/.test(out) && !/error/.test(out), out);
  out = await tool("const b = ws.board('kernel-boot'); const r = await b.param('run').value('boot-17'); const sel = document.querySelector('#main .params select').value; return { r, sel, params: (await b.show()).params }");
  ok("value('boot-17') sets, waits, and the control shows it", /sel: boot-17/.test(out) && /value: boot-17/.test(out), out);
  out = await tool("const b = ws.board('kernel-boot'); await b.param('run').reset(); return { sel: document.querySelector('#main .params select').value, all: b.params(), shown: (await b.show()).params }");
  ok('reset() returns to the default; show() says run (latest)', /sel: latest/.test(out) && /\(latest\)/.test(out), out);
  out = await tool("return ws.board('kernel-boot').param('run').value(null)");
  ok('value(null) is refused with the forms', /reset\(\) returns to the default/.test(out), out);
  out = await tool("return ws.board('kernel-boot').param('nope').value()");
  ok('an unknown param is refused', /has no param "nope". Params: run/.test(out), out);
  out = await tool("return await ws.board('alerts').set('window', '1h')");
  ok("b.set('window', …) on a param says how to set it", /window is a param of alerts, not a panel/.test(out), out);
  out = await tool("return await ws.board('alerts').set('lat', 'x')");
  ok("b.set('lat', …) with no attribute says what to set", /needs an attribute/.test(out), out);
  out = await tool("return (await ws.board('alerts').rows('list')).length >= 0");
  ok('b.rows opens the board', /result: true/.test(out), out);

  // runs, sql, rows
  out = await tool("return typeof ws.runs()[0].start");
  ok('ws.runs()[0].start is a number (epoch ms)', /result: number/.test(out), out);
  out = await tool("const q = tap.events('mm.fault').bucket('1s').agg({ n: x.count() }); return await ws.sql(`SELECT count(*) AS n FROM (${q.toSQL({})})`)");
  ok('toSQL() inside ws.sql text names the fix', /q\.toSQL\(\) returns \{ sql, args \}/.test(out), out);
  out = await tool("return await ws.rows(tap.events('mm.fault').count(), { run: 'boot-17' })");
  ok('ws.rows(q, { run }) is refused (it filtered nothing)', /reads no param run[\s\S]*query\.run\('boot-18'\)/.test(out), out);

  // errors of run_js code
  out = await tool("return tap.events('boot.done').where(e => e.run.eq(p.a)).toSQL({ a: 1 })");
  ok('"p is not defined" explains (e, p)', /\(e, p\) => e\.run\.eq\(p\.a\)/.test(out), out);
  out = await tool("return runs3.length");
  ok('another undefined name: each call starts fresh', /each run_js call starts fresh/.test(out), out);
  out = await tool("dash('mem-x').view(ui.stat(tap.events('mm.alloc').count()).id('n')).register(); return 1");
  ok('dash().register() in run_js notes that ws.create saves it', /ws\.create\(source\) saves it/.test(out), out);
  out = await tool("ws.create(`dash('r2-" + Date.now().toString(36) + "').view(ui.stat(tap.events('mm.fault').count()).id('n')).register()`); return 'queued'");
  ok('(Auto) ws.create still applies at once', /result: queued/.test(out), out);

  // handlers: retune with doc; a reinstall names what it drops
  out = await tool("return await ws.retune('slow-alert', { const: { threshold_us: 800, burst: 6 }, doc: '6 or more faults over 800 µs in one second' })");
  const h1 = await frame.evaluate(() => window.TapAgent.ws.handler('slow-alert'));
  ok('ws.retune(name, { const, doc }) changes the doc too', h1.doc && h1.doc.summary === '6 or more faults over 800 µs in one second' && h1.const.threshold_us === 800 && h1.retain, JSON.stringify({ doc: h1.doc, retain: h1.retain, v: h1.version }));
  out = await tool("const h = ws.handler('slow-alert'); return await ws.install(handler('slow-alert').on('mm.fault').key(e => e.data.cpu).reduce(" + JSON.stringify('(s, e, c) => s') + " && ((s, e, c) => s), {}).version(h.version + 1), { wait: true })");
  ok('a hand reinstall that drops retain says so', /changes retain: "2m" → null[\s\S]*retain is dropped/.test(out) || /changes[\s\S]*retain/.test(out), out);
  await ctx.close();
} finally { await b.close(); }
const bad = results.filter((x) => !x.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' ok');
process.exit(bad.length ? 1 : 0);
