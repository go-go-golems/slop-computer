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

  // 10. reload: everything comes back from db
  const count = id => ({ objs: [...window.__relay.S.objs.values()].filter(o => o.chat === id).map(o => o.type).sort().join(','), msgs: window.__relay.S.objs.get(id)?.msgs.length || 0 });
  const before = await frame.evaluate(count, cid);
  await page.waitForTimeout(2500);   // debounced saves
  await page.reload();
  frame = await appFrame(page);
  await ready();
  await frame.waitForFunction(id => { const c = window.__relay.S.objs.get(id); return c && c.loaded && c.msgs.length; }, cid, { timeout: 15000 }).catch(() => {});
  const after = await frame.evaluate(count, cid);
  check('reload restores the objects', before.objs === after.objs, before.objs + ' → ' + after.objs);
  check('reload restores the messages', before.msgs === after.msgs, before.msgs + ' → ' + after.msgs);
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
