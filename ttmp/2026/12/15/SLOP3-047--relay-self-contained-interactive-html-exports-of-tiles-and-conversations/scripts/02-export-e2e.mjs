// SLOP3-047: interactive HTML exports, end to end (design section 10.2).
// Builds a conversation with every kind of part in Relay on a `--llm fake`
// server, exports it and single tiles, then opens each file from disk with the
// network blocked and checks it renders and responds like the tile.
//
//   RELAY_HELPERS=<SLOP3-046>/scripts/04-browser.mjs PW_DIR=<playwright-core dir> \
//     node 02-export-e2e.mjs <port> <out dir>
const { launch, openApp } = await import(process.env.RELAY_HELPERS);
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
const port = Number(process.argv[2] || 18361), out = process.argv[3] || '/tmp/relay-exports';
mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : '')); };
const browser = await launch();
try {
  /* ---------- 1. build the conversation in Relay ---------- */
  const { page, frame } = await openApp(browser, port, '/relay', { width: 1280, height: 900 });
  await frame.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
  const cid = await frame.evaluate(() => { const c = newChat(); c.title = 'export test ' + Date.now() % 100000; return c.id; });
  // answer forms as they appear
  const answer = setInterval(() => frame.evaluate(id => { for (const m of window.__relay.S.objs.get(id)?.msgs || []) for (const p of m.branches[m.bi]) if (p.t === 'form' && p.state === 'wait' && p._resolve) p._resolve(p.values); }, cid).catch(() => {}), 500);
  const send = async t => {
    await frame.evaluate(([id, t]) => sendUser(window.__relay.S.objs.get(id), t), [cid, t]);
    await frame.waitForFunction(id => { const c = window.__relay.S.objs.get(id); return !c.run && c.msgs.at(-1)?.role === 'agent' && c.msgs.at(-1).status !== 'streaming'; }, cid, { timeout: 30000 });
  };
  const rows = Array.from({ length: 12 }, (_, i) => ({ m: 'M' + (i + 1), v: Math.round(100 + 40 * Math.sin(i / 2)) }));
  await send('/tool show_widget {"kind":"calc","title":"Mortgage","props":{"principal":300000,"rate":5,"years":30}}');
  await send('/tool show_widget {"kind":"chart","title":"Chart","props":{"x":"m","ys":["v"],"labels":["Value"],"rows":' + JSON.stringify(rows) + '}}');
  await send('/tool show_widget {"kind":"table","title":"Table","props":{"columns":["name","n"],"rows":[{"name":"b","n":2},{"name":"a","n":3},{"name":"c","n":1}]}}');
  await send('/tool create_artifact {"title":"Counter","code":"<!doctype html><h1>v1</h1><button id=b onclick=\\"this.textContent=+this.textContent+1\\">0</button>","note":"v1"}');
  const aid = await frame.evaluate(id => [...window.__relay.S.objs.values()].filter(o => o.type === 'artifact' && o.chat === id).at(-1).id, cid);
  await send('/tool update_artifact {"id":"' + aid + '","code":"<!doctype html><h1>v2</h1><button id=b onclick=\\"this.textContent=+this.textContent+1\\">0</button>","note":"v2"}');
  await send('/tool create_doc {"title":"Spec","sections":[{"heading":"Summary","intent":"what"}]}');
  const did = await frame.evaluate(id => [...window.__relay.S.objs.values()].filter(o => o.type === 'doc' && o.chat === id).at(-1).id, cid);
  await send('/tool write_doc_section {"id":"' + did + '","heading":"Summary","markdown":"It is **a spec**."}');
  const iid = await frame.evaluate(id => { const im = sampleImage('poster', id); ST.saveObj(im); ST.uploadImage(im); return im.id; }, cid);
  await send('/tool edit_image {"id":"' + iid + '","op":"grayscale"}');
  await send('/tool ask_user {"title":"Pick","fields":[{"name":"city","label":"City","type":"select","options":["Lisbon","Berlin"]}]}');
  await send('/tool spawn_subagents {"tasks":[{"title":"Helper","prompt":"say helper"}]}');
  await send('/tool offer_choices {"options":[{"label":"Again","message":"again"}]}');
  await send('plain text with </script><script>window.__x=1</script> inside');
  await frame.evaluate(id => { const c = window.__relay.S.objs.get(id); regenerate(c, c.msgs.at(-1)); }, cid);   // a second version of the last reply
  await frame.waitForFunction(id => { const c = window.__relay.S.objs.get(id); return !c.run && c.msgs.at(-1).branches.length === 2; }, cid, { timeout: 30000 });
  clearInterval(answer);
  const inApp = await frame.evaluate(id => { const c = window.__relay.S.objs.get(id); return { msgs: c.msgs.length, parts: c.msgs.map(m => m.branches[m.bi].map(p => p.t).join('+')).join(' | ') }; }, cid);
  const wid = kind => frame.evaluate(([id, kind]) => [...window.__relay.S.objs.values()].filter(o => o.type === 'widget' && o.chat === id && o.kind === kind).at(-1).id, [cid, kind]);
  const roots = {
    chat: { view: 'chat', ref: cid },
    calc: { view: 'widget', ref: await wid('calc') },
    chart: { view: 'widget', ref: await wid('chart') },
    table: { view: 'widget', ref: await wid('table') },
    doc: { view: 'doc', ref: did },
    artifact: { view: 'artifact', ref: aid },
    image: { view: 'image', ref: iid },
  };
  for (const [name, root] of Object.entries(roots)) {
    const html = await frame.evaluate(r => exportBundle(r), root);
    writeFileSync(`${out}/${name}.html`, html);
  }
  await page.screenshot({ path: out + '/relay-chat.png' });
  // leave Relay's saved workspace empty: other suites count what is visible
  await frame.evaluate(() => { for (const k of treeTabs()) closeTab(k); ST.saveWorkspaceSoon(); });
  await page.waitForTimeout(1200);
  await page.context().close();

  /* ---------- 2. open each file from disk, network blocked ---------- */
  const open = async name => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const blocked = [], errors = [];
    await ctx.route('**/*', r => { const u = r.request().url(); if (/^(file|data|blob|about):/.test(u)) return r.continue(); blocked.push(u); return r.abort(); });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(String(e)));
    p.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await p.goto('file://' + out + '/' + name + '.html');
    await p.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 15000 });
    await p.waitForTimeout(500);
    const kb = Math.round(statSync(out + '/' + name + '.html').size / 1024);
    return { ctx, p, blocked, errors, kb, done: async () => { check(name + ': no page errors, no network', !errors.length && !blocked.length, errors.concat(blocked).slice(0, 3).join(' | ') || kb + ' KB'); await p.screenshot({ path: out + '/' + name + '.png' }); await ctx.close(); } };
  };

  // the conversation
  { const { p, done } = await open('chat');
    const ex = await p.evaluate(id => { const c = window.__relay.S.objs.get(id); return { msgs: c.msgs.length, parts: c.msgs.map(m => m.branches[m.bi].map(p => p.t).join('+')).join(' | ') }; }, cid);
    check('chat: the same messages and parts as in Relay', ex.msgs === inApp.msgs && ex.parts === inApp.parts, ex.msgs + ' messages');
    check('chat: every message is drawn', await p.locator('.msg').count() === inApp.msgs);
    check('chat: no composer, no Regenerate', await p.locator('.comp').count() === 0 && await p.locator('button', { hasText: 'Regenerate' }).count() === 0);
    check('chat: injected script text did not run', await p.evaluate(() => window.__x) === undefined && await p.locator('text=window.__x=1').count() > 0);
    const tool = p.locator('.tool .hd').first(); const was = await tool.getAttribute('aria-expanded'); await tool.click(); await p.waitForTimeout(250);   // parts redraw on the next frame
    check('chat: a step card expands', was === 'false' && await p.locator('.tool .hd').first().getAttribute('aria-expanded') === 'true');
    const last = p.locator('.msg.agent').last(), before = await last.innerText();
    await last.locator('button', { hasText: '‹' }).click(); await p.waitForTimeout(250);
    check('chat: ‹ shows the other version', (await last.innerText()) !== before);
    check('chat: the answered form shows its answer', await p.locator('form.frm.done').count() === 1);
    check('chat: choices are shown, disabled', await p.locator('.msg .row button', { hasText: 'Again' }).isDisabled());
    await p.locator('.card.art button', { hasText: 'Open' }).first().click();
    const fr = await p.waitForSelector('iframe.artf', { timeout: 5000 }).then(e => e.contentFrame()).catch(() => null);
    await p.waitForTimeout(400);
    check('chat: Open runs the artifact beside the chat', fr && /v2/.test(await fr.evaluate(() => document.body.innerText).catch(() => '')));
    await p.locator('.agents button', { hasText: 'Open' }).first().click();
    check('chat: a subagent chat opens', await p.locator('.tab', { hasText: 'Helper' }).count() === 1);
    await done(); }

  // a calculator: sliders still work
  { const { p, done } = await open('calc');
    const pay = () => p.locator('.stat .n').first().innerText();
    const a = await pay();
    await p.locator('input[type=range]').first().evaluate(i => { i.value = String(+i.max); i.dispatchEvent(new Event('input', { bubbles: true })); });
    check('calc: moving a slider changes the payment', (await pay()) !== a, a + ' → ' + await pay());
    await done(); }

  // a chart: hover reads values
  { const { p, done } = await open('chart');
    const tip = () => p.locator('.chart .tip').innerText();
    const a = await tip(); const box = await p.locator('.chart svg').boundingBox();
    await p.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
    check('chart: hovering reads a value', (await tip()) !== a, await tip());
    await done(); }

  // a table: sorting
  { const { p, done } = await open('table');
    const first = () => p.locator('tbody tr').first().innerText();
    const a = await first(); await p.locator('th.sortable').first().click();
    check('table: clicking a header reorders', (await first()) !== a);
    await done(); }

  // a doc: Read / Markdown
  { const { p, done } = await open('doc');
    await p.locator('.seg button', { hasText: 'Markdown' }).click();
    check('doc: the Markdown switch shows the source', /\*\*a spec\*\*/.test(await p.locator('.view').innerText()));
    await done(); }

  // an artifact tile: versions and diff
  { const { p, done } = await open('artifact');
    const text = async () => (await (await p.waitForSelector('iframe.artf')).contentFrame()).evaluate(() => document.body.innerText);
    await p.waitForTimeout(300);
    const v2 = await text();
    await p.locator('.seg button', { hasText: 'v1' }).click(); await p.waitForTimeout(300);
    const v1 = await text();
    check('artifact: v2 and v1 both run', /v2/.test(v2) && /v1/.test(v1));
    await p.locator('.seg button', { hasText: 'v2' }).click();
    await p.locator('.seg button', { hasText: 'Diff' }).click();
    check('artifact: Diff shows the change', await p.locator('.code .add').count() > 0);
    await done(); }

  // an image
  { const { p, done } = await open('image');
    const ok = await p.locator('.view img').first().evaluate(i => i.complete && i.naturalWidth > 0 && i.src.startsWith('data:'));
    check('image: shown from a data: URL', ok);
    await done(); }
} catch (e) { check('the test ran to the end', false, String(e).split('\n')[0]); }
finally {
  await browser.close();
  const fail = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} passed`);
  process.exitCode = fail ? 1 : 0;
}
