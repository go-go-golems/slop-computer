// SLOP3-046: Relay end to end on the fake engine. The messages are the fake
// engine's scripts (/tool NAME {json}), so every check runs the real tool path.
//   node e2e-fake.mjs <port> <shots dir>
import { launch, openApp, appFrame } from '../04-browser.mjs';
import { mkdirSync } from 'node:fs';
const port = Number(process.argv[2] || 18361), shots = process.argv[3] || '/tmp/relay-shots';
mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : '')); };
const browser = await launch();
const errors = [];
try {
  let { page, frame } = await openApp(browser, port, '/relay');
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const ready = async () => frame.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
  await ready();
  // every run works in a chat of its own, so reruns on saved data stay independent
  let cid = await frame.evaluate(() => newChat().id);
  const tag = String(Date.now() % 100000);
  const V = () => frame.locator('.view.chatv:visible');
  const send = async (text) => {
    const ta = frame.locator('#ta-' + cid);
    await ta.fill(text); await ta.press('Enter');
  };
  const idle = (ms = 20000) => frame.waitForFunction(id => { const c = window.__relay.S.objs.get(id); return c && !c.run && c.msgs.length && c.msgs.at(-1).role === 'agent' && c.msgs.at(-1).status !== 'streaming'; }, cid, { timeout: ms });
  const last = () => frame.evaluate(id => { const c = window.__relay.S.objs.get(id); const m = c.msgs.at(-1); return { status: m.status, parts: m.branches[m.bi].map(p => ({ t: p.t, name: p.name, state: p.state, output: p.output, md: p.md })) }; }, cid);

  // 1. widget
  await send('/tool show_widget {"kind":"stats","title":"Headline","props":{"items":[{"label":"Revenue","value":"$1.2M","detail":"+8%"},{"label":"Users","value":"4,100"}]}}');
  await idle();
  let m = await last();
  check('show_widget: step card then widget then text', m.parts.map(p => p.t).join(',') === 'tool,widget,text', m.parts.map(p => p.t + (p.state ? ':' + p.state : '')).join(','));
  check('show_widget renders the stats', await V().locator('.wg .stat').count() === 2);
  check('the fake engine echoes the tool result', /shown stats widget/.test(m.parts.at(-1).md || ''), m.parts.at(-1).md);
  await page.screenshot({ path: shots + '/01-widget.png' });

  // 2. a bad widget: the error goes back to the model
  await send('/tool show_widget {"kind":"chart","title":"x","props":{"rows":[],"x":"m"}}');
  await idle();
  m = await last();
  check('a bad widget is an error the model reads', m.parts[0].state === 'err' && /non-empty array/.test(m.parts.at(-1).md || ''), m.parts.at(-1).md);

  // 3. artifact in an opaque-origin frame
  const html = '<!doctype html><html><body><h1 id=h>Hello from the artifact</h1><script>document.getElementById(\\"h\\").dataset.origin = String(location.origin); try { parent.document.title; document.body.append(\\"LEAK\\") } catch (e) { document.body.append(\\" isolated\\") }</script></body></html>';
  await send('/tool create_artifact {"title":"Hello app ' + tag + '","code":"' + html + '","note":"first"}');
  await idle();
  m = await last();
  check('create_artifact: card + artifact part', m.parts.map(p => p.t).join(',').startsWith('tool,artifact'), m.parts.map(p => p.t).join(','));
  let artText = '';
  for (let i = 0; i < 40 && !/Hello/.test(artText); i++) {
    const el = await frame.$('iframe.artf[title="Hello app ' + tag + '"]');
    const f = el && await el.contentFrame();
    if (f) artText = await f.evaluate(() => document.body?.innerText || '').catch(() => '');
    if (!/Hello/.test(artText)) await page.waitForTimeout(200);
  }
  check('the artifact runs in its frame', /Hello from the artifact/.test(artText), artText.replace(/\s+/g, ' '));
  check('the artifact cannot reach the page', /isolated/.test(artText) && !/LEAK/.test(artText));
  const sandbox = await frame.evaluate(t => document.querySelector('iframe.artf[title="Hello app ' + t + '"]')?.getAttribute('sandbox'), tag);
  check('the frame has no allow-same-origin', sandbox === 'allow-scripts allow-forms', sandbox);
  await page.screenshot({ path: shots + '/02-artifact.png' });

  // 4. update the artifact: v2 and a diff
  const aid = await frame.evaluate(t => [...window.__relay.S.objs.values()].find(o => o.type === 'artifact' && o.title === 'Hello app ' + t).id, tag);
  await send('/tool update_artifact {"id":"' + aid + '","code":"<!doctype html><h1>Hello v2</h1><p>more</p>","note":"second"}');
  await idle();
  m = await last();
  check('update_artifact makes v2', /v2/.test(m.parts[0].output || ''), m.parts[0].output);

  // 5. Ask mode: the step waits for Run this step
  const modeBtn = name => frame.locator('.comp[data-chat="' + cid + '"] .seg button', { hasText: name }).first();
  await modeBtn('Ask').click();
  await send('/tool create_doc {"title":"Spec","sections":[{"heading":"Summary","intent":"what it is"},{"heading":"Details","intent":"how"}]}');
  await V().locator('.tool.ask').waitFor({ timeout: 15000 });
  check('Ask mode: the step waits for approval', await V().locator('.tool.ask').count() === 1);
  await page.screenshot({ path: shots + '/03-ask.png' });
  await V().locator('.tool.ask button', { hasText: 'Run this step' }).click();
  await idle();
  m = await last();
  check('after Run this step the doc exists', m.parts.some(p => p.t === 'doc'), m.parts.map(p => p.t).join(','));
  const did = await frame.evaluate(id => [...window.__relay.S.objs.values()].filter(o => o.type === 'doc' && o.chat === id).at(-1).id, cid);
  // decline
  await send('/tool write_doc_section {"id":"' + did + '","heading":"Summary","markdown":"It is a spec."}');
  await V().locator('.tool.ask').waitFor({ timeout: 15000 });
  await V().locator('.tool.ask button', { hasText: 'Decline' }).click();
  await idle();
  m = await last();
  check('Decline: nothing runs and the model is told', m.parts[0].state === 'declined' && /declined/.test(m.parts.at(-1).md || ''), m.parts.at(-1).md);

  // 6. Read-only blocks writes
  await modeBtn('Read-only').click();
  await send('/tool write_doc_section {"id":"' + did + '","heading":"Summary","markdown":"x"}');
  await idle();
  m = await last();
  check('Read-only blocks a writing tool', m.parts[0].state === 'err' && /Read-only/.test(m.parts.at(-1).md || ''), m.parts.at(-1).md);
  await send('/tool read_doc {"id":"' + did + '"}');
  await idle();
  m = await last();
  check('Read-only still allows reading', m.parts[0].state === 'ok' && /# Spec/.test(m.parts[0].output || ''));
  await modeBtn('Auto').click();

  // 7. a form: the run waits for the person
  await send('/tool ask_user {"title":"Offsite","fields":[{"name":"size","label":"Team size","type":"range","min":1,"max":40,"value":12},{"name":"where","label":"Where","type":"select","options":["Lisbon","Berlin"]}]}');
  await V().locator('form.frm:not(.done)').waitFor({ timeout: 15000 });
  await V().locator('form.frm:not(.done) select').selectOption('Berlin');
  await page.screenshot({ path: shots + '/04-form.png' });
  await V().locator('form.frm:not(.done) button[type=submit]').click();
  await idle();
  m = await last();
  check('ask_user returns the answers', /where\\?":\\?"Berlin/.test(m.parts.at(-1).md || ''), m.parts.at(-1).md);

  // 7b. choices: enabled once the reply ends, a click sends the option's message
  await send('/tool offer_choices {"options":[{"label":"Pick me","message":"picked the first option"},{"label":"Other","message":"the other one"}]}');
  await idle();
  const btn = V().locator('button', { hasText: 'Pick me' }).last();
  check('choice buttons are enabled after the reply', await btn.isEnabled());
  await btn.click();
  await idle();
  const sent = await frame.evaluate(id => { const c = window.__relay.S.objs.get(id); const u = c.msgs.filter(m => m.role === 'user').at(-1); return u.branches[0].map(p => p.md).join(''); }, cid);
  check('clicking a choice sends its message', sent === 'picked the first option', sent);

  // 8. run_js in a worker over the workspace
  await send('/tool run_js {"code":"console.log(\'hi\'); return { artifacts: env.artifacts.list().length, docs: env.docs.list().length, net: await fetch(\'/x\').then(() => \'open\', e => e.message) }"}');
  await idle();
  m = await last();
  check('run_js computes over the workspace, without network', /artifacts: \d+/.test(m.parts[0].output || '') && /not available/.test(m.parts[0].output || '') && /^hi/.test(m.parts[0].output || ''), (m.parts[0].output || '').replace(/\n/g, ' | '));

  // 9. a missing tool and an unknown object
  await send('/tool update_artifact {"id":"a999","code":"<p>x"}');
  await idle();
  m = await last();
  check('an unknown id is explained to the model', /no artifact with id/.test(m.parts.at(-1).md || ''), m.parts.at(-1).md);

  // 9b. regenerate: a new version of the reply, in a fresh server conversation
  const evs = name => frame.evaluate(([id, n]) => window.__relay.S.objs.get(id).events.filter(e => e.type === n).map(e => e.data), [cid, name]);
  await frame.evaluate(id => { const c = window.__relay.S.objs.get(id); regenerate(c, c.msgs.at(-1)); }, cid);
  await idle();
  const vers = await frame.evaluate(id => { const m = window.__relay.S.objs.get(id).msgs.at(-1); return { n: m.branches.length, bi: m.bi, parts: m.branches[m.bi].map(p => p.t).join(',') }; }, cid);
  check('regenerate adds a version', vers.n === 2 && vers.bi === 1 && /text/.test(vers.parts), JSON.stringify(vers));
  let sends = await evs('message_send');
  check('regenerate runs in a fresh session', sends.at(-1).fresh === true && /:b\d+$/.test(sends.at(-1).key) && !sends.at(-1).key.endsWith(':b0'), sends.at(-1).key);
  check('the fresh session is given the chat so far', (await evs('session_seeded')).length >= 1);

  // 9c. a tier switch starts a new session too; so does a specific model
  const pickModel = async (filter, label) => {
    await frame.locator('.comp[data-chat="' + cid + '"] .mpick').click();
    if (filter) await frame.locator('.menu.mp input').fill(filter);
    await frame.locator('.menu.mp button', { hasText: label }).first().click();
  };
  await pickModel('', 'Deep');
  await send('plain text after switching to Deep');
  await idle();
  sends = await evs('message_send');
  check('switching Model opens a new session', sends.at(-1).fresh === true && /:complex:/.test(sends.at(-1).key), sends.at(-1).key);
  const nModels = await frame.evaluate(() => window.__relay.AG.limits.models.length);
  await frame.locator('.comp[data-chat="' + cid + '"] .mpick').click();
  const listed = await frame.locator('.menu.mp button').count();
  await frame.locator('.menu.mp input').fill('zzz-no-such-model');
  const none = await frame.locator('.menu.mp button').count();
  await frame.locator('.menu.mp input').press('Escape');
  check('the picker lists the tiers and every model', listed === 3 + nModels && none === 0, JSON.stringify({ listed, nModels, none }));
  await pickModel('fake', 'Deterministic test model');
  await send('plain text on a chosen model');
  await idle();
  sends = await evs('message_send');
  check('a chosen model opens its own session', sends.at(-1).fresh === true && sends.at(-1).key.includes(':test/fake:auto:'), sends.at(-1).key);
  check('the composer names the chosen model', /Deterministic test model/.test(await frame.locator('.comp[data-chat="' + cid + '"] .mpick').textContent()));
  await pickModel('', 'Balanced');

  // 9d. subagents: child chats run in parallel and their answers come back
  await send('/tool spawn_subagents {"tasks":[{"title":"Alpha","prompt":"say alpha"},{"title":"Beta","prompt":"say beta"}]}');
  await idle(40000);
  m = await last();
  const kids = await frame.evaluate(id => [...window.__relay.S.objs.values()].filter(o => o.type === 'chat' && o.parent === id).map(k => ({ t: k.title, s: k.msgs.at(-1)?.status })), cid);
  check('spawn_subagents runs two child chats', kids.length === 2 && kids.every(k => k.s === 'done'), JSON.stringify(kids));
  check('the answers come back to the parent', /Alpha/.test(m.parts[0].output || '') && /Beta/.test(m.parts[0].output || ''), (m.parts[0].output || '').slice(0, 120).replace(/\n/g, ' | '));
  check('the transcript shows an agents card', m.parts.some(p => p.t === 'agents'));
  await page.screenshot({ path: shots + '/07-subagents.png' });

  // 9e. images: a sample image, analyze, edit
  const iid = await frame.evaluate(id => { const im = sampleImage('poster', id); ST.saveObj(im); ST.uploadImage(im); return im.id; }, cid);
  await send('/tool analyze_image {"id":"' + iid + '"}');
  await idle();
  m = await last();
  check('analyze_image reads the pixels', m.parts[0].state === 'ok' && /brightness|mean|colou?r/i.test(m.parts[0].output || ''), (m.parts[0].output || '').split('\n').slice(0, 3).join(' | '));
  await send('/tool edit_image {"id":"' + iid + '","op":"posterize","arg":"3"}');
  await idle();
  m = await last();
  check('edit_image makes a new image', m.parts[0].state === 'ok' && m.parts.some(p => p.t === 'images'), m.parts[0].output);
  await send('/tool render_svg {"title":"dot.png","svg":"<svg viewBox=\\"0 0 40 40\\"><circle cx=\\"20\\" cy=\\"20\\" r=\\"15\\" fill=\\"teal\\"/></svg>","width":200}');
  await idle();
  m = await last();
  check('render_svg rasterizes', m.parts[0].state === 'ok' && /200x200/.test(m.parts[0].output || ''), m.parts[0].output);
  const up = await frame.waitForFunction(id => [...window.__relay.S.objs.values()].filter(o => o.type === 'image' && o.chat === id).every(i => i.asset), cid, { timeout: 15000 }).then(() => true, () => false);
  check('images are uploaded as assets', up);
  await page.screenshot({ path: shots + '/08-images.png' });

  // 9f. more chats than the connection allows: the extra one waits, all finish
  const par = await frame.evaluate(() => { const ids = [0, 1, 2].map(i => { const c = newChat(); c.title = 'parallel ' + i; sendUser(c, '/sleep 1500 parallel ' + i); return c.id; }); return { ids, budget: window.__relay.AG.budget }; });
  const parDone = await frame.waitForFunction(ids => ids.every(id => { const c = window.__relay.S.objs.get(id); return !c.run && c.msgs.at(-1)?.role === 'agent' && c.msgs.at(-1).status === 'done'; }), par.ids, { timeout: 30000 }).then(() => true, () => false);
  const queued = await frame.evaluate(ids => ids.filter(id => window.__relay.S.objs.get(id).events.some(e => e.type === 'run_queued')).length, par.ids);
  check('runs beyond the connection budget wait, then all finish', parDone && (par.budget.runs >= 3 || queued >= 1), JSON.stringify({ budget: par.budget, queued, parDone }));

  // 9g. exports: PDF through the vendored jsPDF, Markdown of a doc, a chat transcript
  const ex = await frame.evaluate(async ([id, did]) => {
    const pdf = await mdToPdf('Spec', docMarkdown(window.__relay.S.objs.get(did)));
    const bytes = pdf instanceof Blob ? pdf.size : pdf?.byteLength ?? String(pdf).length;
    const head = pdf instanceof Blob ? await pdf.slice(0, 5).text() : '';
    return { bytes, head, cdn: !!document.querySelector('script[src*="cdnjs"]'), vendored: !!document.querySelector('script[src="vendor/jspdf.umd.min.js"]'), items: Object.keys(EXPORTS) };
  }, [cid, did]);
  check('PDF export uses the vendored jsPDF', ex.bytes > 1000 && ex.vendored && !ex.cdn, JSON.stringify(ex));

  // 9h. every export of every kind of object: each must produce a non-empty file
  await frame.evaluate(id => openTab('chat', id), cid);   // 9f put other chats in front
  await send('/tool show_widget {"kind":"chart","title":"Tides","props":{"x":"t","rows":' + JSON.stringify(Array.from({ length: 24 }, (_, i) => ({ t: String(i).padStart(2, '0') + ':00', h: +(3 * Math.sin(i / 2) + 1).toFixed(2) }))) + ',"ys":["h"],"labels":["Height (ft)"]}}');
  await idle();
  const exportsRun = await frame.evaluate(async id => {
    const saved = [], failed = [];
    const realSave = saveFile, realToast = toast;
    saveFile = async (name, data) => { const n = data instanceof Blob ? data.size : data?.byteLength ?? String(data ?? '').length; saved.push(name + ':' + n); if (!n) failed.push(name + ' is empty'); };
    toast = (msg, bad) => { if (bad) failed.push(msg); };
    try {
      const objs = [...window.__relay.S.objs.values()];
      const pick = (type, f = () => true) => objs.filter(o => o.type === type && f(o)).at(-1);
      const targets = [['chat', window.__relay.S.objs.get(id)], ['widget', pick('widget', w => w.kind === 'chart')], ['widget', pick('widget', w => w.kind === 'stats')], ['doc', pick('doc')], ['artifact', pick('artifact')], ['image', pick('image')]];
      for (const [view, o] of targets) {
        if (!o) { failed.push('no ' + view + ' to export'); continue; }
        for (const item of EXPORTS[view]({ view, ref: o.id })) await item.on();
      }
    } finally { saveFile = realSave; toast = realToast; }
    return { saved, failed };
  }, cid);
  check('every export produces a file', exportsRun.failed.length === 0 && exportsRun.saved.length >= 15, exportsRun.failed.join(' | ') || exportsRun.saved.length + ' files: ' + exportsRun.saved.join(', '));

  // 9i. Clear while a reply runs: nothing comes back (PR #70 review)
  const storedMsgs = id => frame.evaluate(async id => (await window.__relay.ST.db.collection(window.__relay.ST.path('msgs')).where('chat', '==', id).get()).docs.length, id);
  const slow = await frame.evaluate(() => { const c = newChat(); c.title = 'clear while running'; sendUser(c, '/sleep 4000 slow reply'); return c.id; });
  await frame.waitForFunction(id => !!window.__relay.S.objs.get(id).run, slow, { timeout: 10000 });
  await frame.evaluate(id => clearChat(window.__relay.S.objs.get(id)), slow);
  await page.waitForTimeout(6000);   // past the run's end and the 1.5 s debounced saves
  const left = await storedMsgs(slow);
  check('Clear during a run leaves no stored messages', left === 0, left + ' message documents left');
  // leave another chat in front, so the test chat is not loaded at the next boot
  await frame.evaluate(id => openTab('chat', id), slow);

  // 10. reload: everything comes back from db
  const count = id => ({ objs: [...window.__relay.S.objs.values()].filter(o => o.chat === id).map(o => o.type).sort().join(','), msgs: window.__relay.S.objs.get(id)?.msgs.length || 0 });
  const before = await frame.evaluate(count, cid);
  const firstText = await frame.evaluate(id => window.__relay.S.objs.get(id).msgs[0].branches[0].map(p => p.md).join(''), cid);
  await page.waitForTimeout(2500);   // debounced saves
  await page.reload();
  frame = await appFrame(page);
  await ready();
  // send before the chat's messages are loaded (PR #70 review): it must wait
  const early = await frame.evaluate(id => { const c = window.__relay.S.objs.get(id); const was = c.loaded; sendUser(c, 'sent before its messages loaded'); return was; }, cid);
  // messages load when a chat's view first renders: bring the test chat to the front
  await frame.evaluate(id => openTab('chat', id), cid);
  await frame.waitForFunction(id => { const c = window.__relay.S.objs.get(id); return c && c.loaded && c.msgs.length && !c.run && c.msgs.at(-1).role === 'agent'; }, cid, { timeout: 20000 }).catch(() => {});
  const after = await frame.evaluate(count, cid);
  check('reload restores the objects', before.objs === after.objs, before.objs + ' → ' + after.objs);
  check('a send before the load waits, and keeps both', early === false && after.msgs === before.msgs + 2, 'loaded when sent: ' + early + ' · ' + before.msgs + ' → ' + after.msgs);
  await page.waitForTimeout(2000);
  const kept = await frame.evaluate(async id => { const ST = window.__relay.ST; const d = await ST.db.doc(ST.path('msgs', id + '.0')).get(); return d.exists ? d.data().branches[0].map(p => p.md).join('') : null; }, cid);
  check('the first stored message is not overwritten', kept === firstText, JSON.stringify(kept).slice(0, 80));
  const stored = await storedMsgs(cid);
  check('every message is stored', stored === before.msgs + 2, stored + ' stored, ' + (before.msgs + 2) + ' expected');
  // Diff after a reload loads the previous version on its own (PR #70 review)
  await frame.evaluate(id => openTab('artifact', id), aid);
  await frame.locator('.view:visible .bar button', { hasText: 'Diff' }).first().click();
  const diffOk = await frame.locator('.view:visible .code .add').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  check('Diff after a reload renders', diffOk);
  await frame.evaluate(id => openTab('chat', id), cid);
  check('the restored widget renders', await V().locator('.wg .stat').count() === 2);
  await page.screenshot({ path: shots + '/05-reloaded.png' });

  // 11. narrow screen
  await page.setViewportSize({ width: 420, height: 860 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: shots + '/06-narrow.png' });
} catch (e) { check('the test ran to the end', false, String(e).split('\n')[0]); }
finally {
  check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  await browser.close();
  const fail = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} passed`);
  process.exitCode = fail ? 1 : 0;
}
