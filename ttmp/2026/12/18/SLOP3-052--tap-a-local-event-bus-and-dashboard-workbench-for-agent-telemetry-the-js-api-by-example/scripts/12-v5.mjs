// v5: the synthesis of persona rounds 1-3 (results/synth1-rounds-1-3.md), end to end through run_js in
// the real page. Its own store (tap-v5 at /tap-v5), seeded here. env: SLOP_BIN, TAP_TEST, PW_DIR
import { launch, openApp } from './05-browser.mjs';
import { execFileSync } from 'node:child_process';

const port = Number(process.env.TAP_PORT || 18371);
const env = { ...process.env, XDG_CONFIG_HOME: process.env.TAP_TEST + '/xdg', SLOP_SERVER: 'http://slop.localhost:' + port };
const slop = (...a) => execFileSync(process.env.SLOP_BIN, a, { env, encoding: 'utf8' });
const STORE = 'tap-v5';
execFileSync(new URL('./04-setup.sh', import.meta.url).pathname, [process.env.TAP_APP || '/home/manuel/code/wesen/slop-worktrees/slop3-052/apps/tap', STORE, '/' + STORE], { env: process.env, stdio: 'ignore' });
slop('on', STORE, 'reset', '--confirm', 'reset');
slop('on', STORE, 'demo', 'seed');
slop('on', STORE, 'examples', 'install', '--all');

const results = [];
const ok = (name, cond, detail) => { results.push({ name, ok: !!cond }); console.log((cond ? 'ok   ' : 'FAIL ') + name + (detail ? ' :: ' + String(detail).replace(/\s+/g, ' ').slice(0, 300) : '')); };
const NAME = 'v5-' + Date.now().toString(36);
const SRC = `const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
const threshold = param.slider('threshold', 250, { min: 0, max: 2000, step: 10, unit: 'µs' })
dash('${NAME}').title('v5 check').params(run, threshold).view(ui.grid(
  ui.stat(tap.events('mm.fault').run(run).where((e, p) => e.data.lat_us.gt(p.threshold)).count()).label('Slow faults').id('n'),
  ui.table(tap.events('mm.fault').run(run).latest(40).select(e => ({ seq: e.seq, cpu: e.data.cpu, lat_us: e.data.lat_us }))).id('recent'),
  ui.chart.line(tap.events('mm.fault').run(run).bucket('1s').agg({ n: x.count() })).x('t').y('n').id('rate'),
)).register()`;

const b = await launch();
try {
  const { ctx, frame } = await openApp(b, port, '/' + STORE, { width: 1500, height: 950 });
  await frame.waitForSelector('#side a');
  await frame.evaluate(() => { window.TapAgent.ag.mode = 'auto'; window.TapAgent.ag.sees = false; window.TapApp.drawer('agent'); });
  const tool = (code) => frame.evaluate((c) => window.TapAgent.runJs({ code: c }), code);

  // a board to work on; the same source again changes nothing
  let out = await tool('return await ws.create(' + JSON.stringify(SRC) + ')');
  ok('ws.create makes the board', !/^error/.test(out), out);
  out = await tool('return await ws.create(' + JSON.stringify(SRC) + ', { replace: true })');
  ok('the same source again: { unchanged: true }, no change', /unchanged: true/.test(out), out);

  // b.show: rows as displayed, paging, picking, one panel
  out = await tool(`return await ws.board('${NAME}').show()`);
  ok('b.show waits for the board and numbers rows; more says how to page', /"#": 1/.test(out) && /more: "?37 more: b\.show\(\{ panels: \[\\?"recent\\?"\], rows: \{ offset: 3, limit: 50 \} \}\)/.test(out), out);
  out = await tool(`const s = await ws.board('${NAME}').show({ panels: ['recent'], rows: { offset: 20, limit: 5 } }); return { n: s.panels.length, rows: s.panels[0].rows.map(r => r['#']), more: s.panels[0].more }`);
  ok('b.show({ panels, rows: { offset, limit } }) pages one panel', /n: 1/.test(out) && /rows: \[21, 22, 23, 24, 25\]/.test(out) && /15 more[\s\S]*offset: 25/.test(out), out);
  out = await tool(`const s = await ws.board('${NAME}').show({ panels: ['recent'], rows: { where: { cpu: '2' }, limit: 200 } }); return { all: s.panels[0].rows.every(r => r.cpu === '2'), n: s.panels[0].rows.length }`);
  ok('rows.where picks rows by their displayed text', /all: true/.test(out) && !/n: 0/.test(out), out);
  out = await tool(`const s = await ws.board('${NAME}').show({ panels: ['rate'] }); return s.panels[0]`);
  ok("a chart panel asked for by id shows its points and first/last data", /points: \d+/.test(out) && /data:[\s\S]*first:[\s\S]*last:/.test(out), out);

  // controls: what they show, and a control that disagrees with the queries
  out = await tool(`return ws.board('${NAME}').params()`);
  ok('b.params() says what each control shows', /shows: latest \(boot-\d+\)/.test(out) && /shows: "?250 µs/.test(out), out);
  out = await tool(`const sel = document.querySelector('#main .param[data-param="run"] select'); sel.value = sel.options[sel.options.length - 1].value; return (await ws.board('${NAME}').show()).mismatch`);
  ok('b.show lists a control that shows another run than the queries use (all runs vs latest)', /run: the control shows \\"all runs\\" but the board uses \\"latest\\"/.test(out), out);
  await frame.evaluate(() => { const sel = document.querySelector('#main .param[data-param="run"] select'); sel.value = 'latest'; });
  out = await tool(`const b = ws.board('${NAME}'); const sel = document.querySelector('#main .param[data-param="run"] select'); sel.value = b.param('run').value().value; const m = (await b.show()).mismatch; sel.value = 'latest'; return { m: m || 'none' }`);
  ok('the explicit run that latest resolves to is no mismatch', /m: none/.test(out), out);

  // withParams: look under other params, the view comes back (also after a throw)
  out = await tool(`const b = ws.board('${NAME}'); const inside = await b.withParams({ run: 'boot-17', threshold: 100 }, async (b) => (await b.show({ panels: ['n'] })).params); return { inside, after: b.params().map(p => p.name + '=' + p.view) }`);
  ok('withParams sets params inside and puts the view back', /run: boot-17/.test(out) && /threshold: 100/.test(out) && /run=undefined/.test(out) && /threshold=undefined/.test(out), out);
  out = await tool(`const b = ws.board('${NAME}'); try { await b.withParams({ run: 'boot-16' }, async () => { throw new Error('boom'); }); } catch (e) { return { e: e.message, after: b.param('run').value().view === undefined } }`);
  ok('withParams puts the view back when the function throws', /e: boom/.test(out) && /after: true/.test(out), out);
  out = await tool(`return await ws.board('${NAME}').withParams({ nope: 1 }, (b) => b.show())`);
  ok('withParams refuses an unknown param', /has no param nope\. Params: run, threshold/.test(out), out);

  // replace a node; save a param default
  out = await tool(`const b = ws.board('${NAME}'); await b.replace('n', ui.table(tap.events('kernel.oops').groupBy(e => ({ comm: e.data.comm })).agg({ n: x.count() }))); return (await b.show({ panels: ['n'] })).panels[0]`);
  ok('b.replace(id, node) puts a table where the stat was, same id', /id: n/.test(out) && /shows: "?\d+ rows/.test(out), out);
  out = await tool(`const b = ws.board('${NAME}'); await b.param('threshold').setDefault(800); return { p: b.param('threshold').value(), shows: document.querySelector('#main .param[data-param="threshold"] output').textContent }`);
  ok('setDefault saves a default the queries and the control use', /default: 800/.test(out) && /value: 800/.test(out) && /shows: "?800 µs/.test(out), out);
  out = await tool(`return ws.board('${NAME}').param('threshold').setDefault()`);
  ok('setDefault() with no value is refused', /setDefault\(v\): a value/.test(out), out);

  // preview: a draft drawn with data, its problems, nothing saved
  const DRAFT = `dash('draft-${NAME}').params(param.select('run', tap.runs().latest(20), { default: 'latest' })).view(ui.grid(
  ui.stat(tap.events('mm.fault').run(param.ref('run')).count()).label('Faults').id('ok'),
  ui.stat(tap.events('mm.fault').run(param.ref('run')).groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count() })).label('Per CPU').id('obj'),
  ui.table(tap.events('no.such.type').latest(5)).id('empty'),
  ui.chart.line(tap.events('mm.alloc').run(param.ref('run')).bucket('1s').agg({ v: x.count() })).x('t').y('v').marks(tap.events('mm.oom'), { at: 'ts' }).id('marks'),
)).register()`;
  out = await tool('return await ws.preview(' + JSON.stringify(DRAFT) + ')');
  ok('ws.preview draws the draft with data', /preview: draft-/.test(out) && /id: ok[\s\S]*shows: "?[\d,]+ Faults/.test(out), out);
  ok('ws.preview lists an empty panel, an unknown type, a stat of many rows, the marks warning', /empty: empty/.test(out) && /reads no\.such\.type, and no event has that type/.test(out) && /obj: a stat of a query with several rows/.test(out) && /chart marks shows one run, but its marks read every run/.test(out), out);
  ok('ws.preview says nothing was saved', /nothing saved: await ws\.create\(source\) saves it/.test(out), out);
  const drafts = await frame.evaluate((n) => Object.keys(window.TapApp.st.boards).filter((k) => k === 'draft-' + n).length, NAME);
  ok('ws.preview saved no board', drafts === 0, drafts);
  out = await tool('return await ws.preview(' + JSON.stringify(SRC) + ')');
  ok('ws.preview of the saved source says so', /this is the saved source/.test(out), out);

  // compare: long rows by run, wide rows, totals, errors
  out = await tool(`const q = tap.events('boot.stage').where(e => e.run.in(['boot-17', 'boot-18', 'boot-19'])).groupBy(e => ({ stage: e.data.stage, run: e.run })).agg({ ms: e => e.data.dur_ms.sum() }); return await ws.compare(await ws.rows(q), { key: 'stage', by: 'run', value: 'ms', baseline: 'boot-17' })`);
  ok('ws.compare (long rows) gives signed differences and lists', /baseline: boot-17/.test(out) && /boot-18 - boot-17/.test(out) && /upInAll:/.test(out) && /totals:/.test(out), out);
  const cmp = await frame.evaluate(async () => {
    const ws = window.TapAgent.ws;
    const r = await ws.compare([{ k: 'a', x: 1, y: 3, z: 4 }, { k: 'b', x: 5, y: 2, z: 9 }, { k: 'c', x: 2, y: 2, z: 2 }, { k: 'd', x: 1, y: null, z: 0 }], { key: 'k', baseline: 'x' });
    return { up: r.up, upInAll: r.upInAll, mixed: r.mixed, same: r.same, missing: r.missing, t: r.totals };
  });
  ok('ws.compare (wide rows): up, upInAll, mixed, same, missing, totals', JSON.stringify(cmp.upInAll) === '["a"]' && JSON.stringify(cmp.mixed) === '["b"]' && JSON.stringify(cmp.same) === '["c"]' && cmp.missing.length === 1 && cmp.t['z - x'] === 6, JSON.stringify(cmp));
  out = await tool(`return await ws.compare([{ stage: 'a', ms: 1 }], { key: 'nope', baseline: 'ms' })`);
  ok('ws.compare names the columns when key is wrong', /key is the column that names a row[\s\S]*Columns: stage, ms/.test(out), out);

  // install receipt and emissions
  const H = 'v5-alert-' + Date.now().toString(36);
  out = await tool(`return await ws.install(handler('${H}').on('mm.fault').where(e => e.data.lat_us > 400).key(e => e.run).reduce((s, e, c) => { if (s.n + 1 === c.const.every) c.emit('alert.v5', { run: e.run }); return { n: (s.n + 1) % c.const.every }; }, { n: 0 }).const({ every: 3 }).version(1), { wait: true })`);
  ok('the install receipt: replay, simulation with wouldEmit, emits, now', /change: "?replay/.test(out) && /wouldEmit: \d+/.test(out) && /wrote no rows and no events/.test(out) && /a replay emits nothing/.test(out) && /state: live/.test(out), out);
  out = await tool(`return await ws.emissions('${H}')`);
  ok('ws.emissions after a replay: 0 written', /total: 0/.test(out), out);
  slop('on', STORE, 'push', 'mm.fault', '--run', 'boot-19', '--data', '{"cpu":1,"lat_us":900}');
  slop('on', STORE, 'push', 'mm.fault', '--run', 'boot-19', '--data', '{"cpu":1,"lat_us":901}');
  slop('on', STORE, 'push', 'mm.fault', '--run', 'boot-19', '--data', '{"cpu":1,"lat_us":902}');
  await new Promise((r) => setTimeout(r, 1500));
  out = await tool(`return await ws.emissions('${H}')`);
  ok('ws.emissions counts what live events made it write', /total: [1-9]/.test(out) && /type: alert\.v5/.test(out), out);

  // ws.show: where it is; a node that reads params nobody gave
  out = await tool(`return await ws.show(ui.table(tap.events('kernel.oops').latest(3)), { title: 'oops' })`);
  ok('ws.show says it is in this chat only', /where: "?this chat only, not a board/.test(out), out);
  await frame.evaluate(() => { location.hash = '#/examples'; });
  out = await tool(`return await ws.show(ui.stat(tap.events('mm.fault').run(param.ref('a')).where((e, p) => e.data.lat_us.gt(p.lim)).count()))`);
  ok('a widget with params nobody gave names all of them', /reads params a, lim[\s\S]*\{ params: \{ a: …, lim: … \} \}/.test(out), out);

  // a condition's .count(); countIf; e outside a lambda; .map's context
  out = await tool(`return await ws.rows(tap.events('boot.initcall').agg({ failed: e => e.data.ret.ne(0).count() }))`);
  ok("a condition's .count() is refused and points at countIf", /counts every row it is not NULL for[\s\S]*x\.countIf/.test(out), out);
  out = await tool(`return await ws.rows(tap.events('boot.initcall').groupBy(e => ({ run: e.run })).agg({ failed: x.countIf(e => e.data.ret.ne(0)), all: x.count() }))`);
  ok('x.countIf counts the matching rows', /failed: \d+/.test(out) && !/^error/.test(out), out);
  out = await tool(`return tap.events('mm.fault').agg({ n: x.countDistinct(e.run) })`);
  ok('e outside a lambda explains where e exists', /e exists only inside a lambda/.test(out), out);

  // Ask: the plan's result carries each change's result
  await frame.evaluate(() => { window.TapAgent.ag.mode = 'ask'; });
  const pending = tool(`return await ws.plan('two changes', async () => { await ws.board('${NAME}').set('recent.title', 'Recent'); await ws.board('${NAME}').param('threshold').setDefault(600); })`);
  await frame.waitForSelector('.btn.primary:text-matches("Apply")', { timeout: 15000 });
  await frame.click('.btn.primary:text-matches("Apply")');
  out = await pending;
  ok('Ask: applied plan results carry each change\'s result', /status: applied/.test(out) && /change: .*default of param threshold = 600/.test(out), out);
  await frame.evaluate(() => { window.TapAgent.ag.mode = 'auto'; });

  // b.delete: the board goes, the page leaves it
  await frame.evaluate((n) => { location.hash = '#/b/' + n; }, NAME);
  await frame.waitForSelector('#board .panel');
  out = await tool(`return await ws.board('${NAME}').delete()`);
  await new Promise((r) => setTimeout(r, 800));
  const st = await frame.evaluate((n) => ({ exists: !!window.TapApp.st.boards[n], cur: window.TapApp.st.cur, hash: location.hash }), NAME);
  ok('b.delete() deletes the open board and the page leaves it', /deleted: v5-/.test(out) && !st.exists && st.cur !== NAME, JSON.stringify(st) + ' ' + out);
  const cli = slop('on', STORE, 'board', 'ls', '--output', 'json');
  ok('the CLI no longer lists it', !cli.includes(NAME), '');
  await ctx.close();
} finally { await b.close(); }
const bad = results.filter((x) => !x.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' ok');
process.exit(bad.length ? 1 : 0);
