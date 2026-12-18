// Help, live chat widgets, screenshots, tiles, exports and images in the chat, end to end on
// the local test server (fake model: its limits say it reads images, so screenshots travel
// as imageResult). Takes screenshots for the diary into ../screenshots/live-*.png.
// env: SLOP_BIN, TAP_TEST (03-serve.sh), PW_DIR; the store has examples installed and a live sim.
import { launch, openApp } from './05-browser.mjs';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = join(HERE, '..', 'screenshots');
mkdirSync(SHOTS, { recursive: true });
const port = Number(process.env.TAP_PORT || 18371);
const env = { ...process.env, XDG_CONFIG_HOME: process.env.TAP_TEST + '/xdg', SLOP_SERVER: 'http://slop.localhost:' + port };
const slop = (...a) => execFileSync(process.env.SLOP_BIN, a, { env, encoding: 'utf8' });
const results = [];
const ok = (name, cond, detail) => { results.push({ name, ok: !!cond, detail }); console.log((cond ? 'ok   ' : 'FAIL ') + name + (detail ? ' :: ' + String(detail).slice(0, 300) : '')); };

slop('on', 'tap', 'demo', 'live', 'faults', '--seconds', '240');
const errors = [];
const b = await launch();
try {
  const { ctx, page, frame } = await openApp(b, port, '/tap', { width: 1600, height: 1000, errors });
  await frame.waitForSelector('#side a');
  await frame.evaluate(() => { location.hash = '#/b/kernel-boot'; window.TapAgent.ag.mode = 'auto'; });
  await frame.waitForSelector('#board .panel');
  const tool = async (code) => {
    await frame.evaluate((c) => window.TapAgent.message('/tool run_js ' + JSON.stringify({ code: c })), code);
    await frame.waitForFunction(() => !window.TapAgent.ag.running, null, { timeout: 60000 });
    return frame.evaluate(() => { const t = window.TapAgent.ag.trace.filter((x) => x.kind === 'tool'); return t[t.length - 1]; });
  };
  const runJs = (code) => frame.evaluate((c) => window.TapAgent.runJs({ code: c }), code);
  await frame.waitForTimeout(1500);
  await runJs('for (const t of ws.tiles()) await ws.untile(t.id); return 1');   // tiles a failed run left

  // help
  let r = await runJs("return help.search('count oopses per process', 4)");
  ok('help.search finds the per-group recipe', /recipe: per-group counts/.test(r), r.split('\n').slice(0, 4).join(' | '));
  r = await runJs("return help('ws.show')");
  ok('help(name) gives a signature and example', /ws\.show/.test(r) && /example/.test(r), r.slice(0, 200));
  r = await runJs('return String(ws.install)');
  ok('String(ws.install) is its help, not its source', /Install or update a handler/.test(r) && !/mutate\(/.test(r));
  r = await runJs("return help('instal')");
  ok('a near miss suggests the name', /ws\.install/.test(r), r.slice(0, 160));
  r = await runJs("return help.search('lat_us')");
  ok("help.search knows this store's fields", /mm\.fault lat_us/.test(r), r.slice(0, 200));

  // a live widget in the chat, through the fake model
  let t = await tool("return await ws.show(ui.chart.bar(tap.events('mm.fault').groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count(), slow: e => x.when(e.data.lat_us.gt(250), 1).count() })).x('cpu').y('n', 'slow').title('Faults per CPU').id('per-cpu'), { title: 'Faults per CPU' })");
  ok('ws.show returns the widget and what it shows', /widget: w\d/.test(t.out) && /shows/.test(t.out), t.out.slice(0, 300));
  await frame.waitForSelector('.msg.widget [data-widget] svg');
  const before = await frame.evaluate(() => { const w = window.TapLive.find('w1'); return { seq: w.seq, n: JSON.stringify(w.rows()).length }; });
  await page.waitForTimeout(4000);
  const after = await frame.evaluate(() => { const w = window.TapLive.find('w1'); return { seq: w.seq, n: JSON.stringify(w.rows()).length }; });
  ok('the chat widget refetches as events arrive', after.seq > before.seq, JSON.stringify({ before, after }));
  t = await tool("return await ws.show(tap.events('kernel.oops').groupBy(e => ({ comm: e.data.comm })).agg({ n: x.count() }).order('n', 'desc'), { title: 'Oopses by process' })");
  ok('a query shows as a table widget', /widget: w2/.test(t.out), t.out.slice(0, 200));
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(SHOTS, 'live-01-chat-widgets.png') });

  // screenshots for the agent
  t = await tool("return await ws.screenshot('lat')");
  ok('ws.screenshot of a panel reports size and issues', /screenshot: panel lat/.test(t.out) && /size: /.test(t.out), t.out.slice(0, 400));
  const thumb = await frame.evaluate(() => { const im = document.querySelectorAll('.msg.tool .shots img.shot'); return im.length ? { n: im.length, w: im[im.length - 1].naturalWidth } : null; });
  ok('the person sees the screenshot in the tool card', thumb && thumb.w > 100, JSON.stringify(thumb));
  ok('the image went to the model (fake model reads images)', /attached: you see it/.test(t.out));
  t = await tool("return await ws.screenshot(ui.table(tap.events('mm.fault').select(e => ({ comm: e.data.comm, addr: e.data.addr, kind: e.data.kind, cpu: e.data.cpu, lat: e.data.lat_us, a: e.data.addr, b: e.data.addr, c: e.data.addr }))).title('A very wide table'), { width: 360 })");
  ok('a preview screenshot of a node (offscreen) finds the sideways scroll', /preview of/.test(t.out) && /scrolls sideways/.test(t.out), t.out.slice(0, 500));
  t = await tool('return await ws.screenshot()');
  ok('ws.screenshot() shoots the open board', /board kernel-boot/.test(t.out), t.out.slice(0, 300));
  await frame.evaluate(() => { const im = document.querySelectorAll('.msg.tool .shots img.shot'); im[im.length - 1].classList.add('big'); im[im.length - 1].scrollIntoView(); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, 'live-02-screenshot-in-chat.png') });
  // the PNG itself, as the model got it
  const pngB64 = await frame.evaluate(async () => { const el = document.querySelector('#board [data-node="lat"]'); const p = await window.TapLive.png(el, { scale: 1, max: 1560 }); const buf = new Uint8Array(await p.blob.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]); return btoa(s); });
  writeFileSync(join(SHOTS, 'live-03-what-the-model-sees-lat.png'), Buffer.from(pngB64, 'base64'));
  ok('the panel PNG is a real image', pngB64.length > 4000, pngB64.length + ' base64 chars');

  // tiles: the agent pins a chat widget; the person pins a panel through its ⋯ menu
  t = await tool("return await ws.tile('w1', { title: 'Faults per CPU', span: 2 })");
  ok('ws.tile pins a chat widget (Auto)', /tile: t/.test(t.out), t.out.slice(0, 200));
  await frame.hover('#board [data-node="p95"]');
  await frame.click('#board [data-node="p95"] .panel-menu .doc-btn');
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(SHOTS, 'live-04-panel-menu.png') });
  await frame.click('#board [data-node="p95"] .panel-menu .w-menu button:nth-child(2)');
  await page.waitForTimeout(800);
  await frame.hover('#board [data-node="slow"]');
  await frame.click('#board [data-node="slow"] .panel-menu .doc-btn');
  await frame.click('#board [data-node="slow"] .panel-menu .w-menu button:nth-child(1)');
  await page.waitForTimeout(1200);
  const sent = await frame.evaluate(() => ({ about: window.TapAgent.ag.about, n: document.querySelectorAll('.msg.widget').length }));
  ok('→ chat puts a panel in the chat and the next message is about it', /widget w\d/.test(sent.about) && sent.n === 3, JSON.stringify(sent));
  const tiles = await runJs('return ws.tiles()');
  ok('two tiles saved', (tiles.match(/- id: t/g) || []).length === 2, tiles.slice(0, 300));
  await frame.evaluate(() => { location.hash = '#/tiles'; });
  await frame.waitForSelector('.tiles-grid .widget svg');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: join(SHOTS, 'live-05-tiles.png') });
  const tl = await frame.evaluate(() => Array.from(window.TapLive.lives).filter((w) => w.where === 'tile').map((w) => ({ id: w.id, seq: w.seq })));
  await page.waitForTimeout(3500);
  const tl2 = await frame.evaluate(() => Array.from(window.TapLive.lives).filter((w) => w.where === 'tile').map((w) => ({ id: w.id, seq: w.seq })));
  ok('tiles are live', tl.length === 2 && tl2.some((x, i) => x.seq > tl[i].seq), JSON.stringify({ tl, tl2 }));

  // exports: HTML that works on its own, CSV, SVG
  const html = await frame.evaluate(async () => window.TapLive.htmlOf(Array.from(window.TapLive.lives).filter((w) => w.where === 'tile'), 'Tap tiles'));
  writeFileSync(join(SHOTS, '..', 'scripts', 'out-tiles-export.html'), html);
  const p2 = await ctx.newPage();
  const perr = [];
  p2.on('pageerror', (e) => perr.push(e.message));
  await p2.setViewportSize({ width: 1300, height: 800 });
  await p2.setContent(html, { waitUntil: 'load' });
  await p2.waitForTimeout(600);
  const exp = await p2.evaluate(() => ({ panels: document.querySelectorAll('.widget').length, svgs: document.querySelectorAll('.widget svg').length, text: document.body.innerText.slice(0, 200) }));
  ok('the HTML export draws its tiles with no server', exp.panels === 2 && exp.svgs >= 1 && !perr.length, JSON.stringify(exp) + ' ' + perr.join('; '));
  await p2.screenshot({ path: join(SHOTS, 'live-06-exported-html.png') });
  await p2.close();
  const csv = await frame.evaluate(() => { const w = Array.from(window.TapLive.lives).find((x) => x.where === 'tile'); const q = Object.keys(w.ir.queries)[0]; return window.TapLive.csvOf(w.rows()[q]); });
  ok('CSV of a tile', /^cpu,n,slow\n/.test(csv) || /^\w/.test(csv), csv.split('\n').slice(0, 3).join(' | '));
  const svg = await frame.evaluate(() => window.TapLive.chartSvg(document.querySelector('.tiles-grid .widget')));
  ok('a chart exports as a standalone SVG', /^<\?xml/.test(svg) && /<rect/.test(svg) && !/class=/.test(svg), svg.length + ' chars');
  writeFileSync(join(SHOTS, 'live-07-tile-chart.svg'), svg);

  // an image in the chat: attach through the file input, send, see it in the message
  await frame.evaluate(() => { location.hash = '#/b/kernel-boot'; });
  await frame.waitForSelector('#board .panel');
  if (!(await frame.$('#drawer.open .compose'))) await frame.click('#btn-agent');
  const input = await frame.$('.compose input[type=file]');
  await input.setInputFiles(join(SHOTS, 'live-03-what-the-model-sees-lat.png'));
  await frame.waitForSelector('.attach .att img');
  await page.screenshot({ path: join(SHOTS, 'live-08-image-attached.png') });
  await frame.fill('.compose textarea', 'what is odd about this chart?');
  await frame.click('.compose .btn.primary');
  await frame.waitForFunction(() => !window.TapAgent.ag.running, null, { timeout: 60000 });
  const um = await frame.evaluate(() => { const t = window.TapAgent.ag.trace.filter((x) => x.kind === 'user'); return { last: t[t.length - 1], imgs: document.querySelectorAll('.msg.user .msg-imgs img').length, err: (document.querySelector('.msg.agent.err') || {}).textContent || null }; });
  ok('an attached image is sent with the message', um.last.images === 1 && um.imgs === 1 && !um.err, JSON.stringify(um));
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, 'live-09-image-sent.png') });

  // the chat as Markdown (widgets as PNG)
  const md = await frame.evaluate(async () => { let got = null; const save = window.TapLive.save; window.TapLive.save = async (n, d) => { got = { n, d: typeof d === 'string' ? d : '(blob)' }; }; try { const btn = document.querySelector('.dpane .w-export .btn'); btn.click(); document.querySelector('.dpane .w-export .w-menu button').click(); await new Promise((r) => setTimeout(r, 3000)); } finally { window.TapLive.save = save; } return got && { n: got.n, len: got.d.length, imgs: (got.d.match(/!\[/g) || []).length }; });
  ok('the chat exports as Markdown with its widgets', md && /\.md$/.test(md.n) && md.imgs >= 2, JSON.stringify(md));

  // clean: tiles, overrides
  await runJs('for (const t of ws.tiles()) await ws.untile(t.id); return ws.tiles()');
  ok('no page errors', !errors.filter((e) => !/favicon|DevTools/.test(e)).length, errors.join(' | ').slice(0, 400));
  await ctx.close();
} finally {
  await b.close();
  slop('on', 'tap', 'demo', 'stop');
}
const bad = results.filter((x) => !x.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' ok');
process.exit(bad.length ? 1 : 0);
