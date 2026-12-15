// SLOP3-046: run Relay's starters against a real model (a local pi server, or
// any mount) and record what each produced. Starters run in parallel, each in
// its own chat; a form or a confirmation is answered automatically.
//   node e2e-real.mjs <port> <shots dir> <starter ids, comma-separated>
import { launch, openApp } from '../04-browser.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const port = Number(process.argv[2] || 18362), shots = process.argv[3] || '/tmp/relay-real';
const ids = (process.argv[4] || 'widgets,artifact,doc').split(',');
mkdirSync(shots, { recursive: true });
const browser = await launch();
const errors = [];
const out = [];
try {
  const { page, frame } = await openApp(browser, port, '/relay', { width: 1500, height: 950 });
  page.on('pageerror', e => errors.push(String(e)));
  await frame.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
  // an id may name a model and a thinking level: widgets@fast, widgets@deep,
  // widgets@kimi-coding/k3:high (default: balanced, auto)
  const chats = await frame.evaluate(ids => ids.map(spec => {
    const [id, choice] = spec.split('@'); const c = mkChat(); c.title = 'real: ' + spec;
    if (choice) { const m = /^(.*?)(?::(off|minimal|low|medium|high|xhigh))?$/.exec(choice); c.model = m[1]; c.level = m[2] || ''; }
    runStarter(c, id); return { id: spec, cid: c.id };
  }), ids);
  const t0 = Date.now();
  // answer forms and confirmations as they appear
  const answer = setInterval(() => frame.evaluate(() => {
    for (const c of window.__relay.S.objs.values()) if (c.type === 'chat') for (const m of c.msgs) for (const p of m.branches[m.bi]) {
      if ((p.t === 'form' || p.t === 'confirm') && p.state === 'wait' && p._resolve) p._resolve(p.t === 'form' ? p.values : true);
      if (p.t === 'tool' && p.state === 'ask' && p._resolve) p._resolve(true);   // Ask mode: approve every step
    }
  }).catch(() => {}), 2000);
  const done = await frame.waitForFunction(cids => cids.every(id => { const c = window.__relay.S.objs.get(id); return c && !c.run && c.msgs.length >= 2 && c.msgs.at(-1).status !== 'streaming'; }), chats.map(c => c.cid), { timeout: 45 * 60000, polling: 2000 }).then(() => true, () => false);
  clearInterval(answer);
  for (const { id, cid } of chats) {
    const r = await frame.evaluate(cid => {
      const c = window.__relay.S.objs.get(cid);
      const ag = c.msgs.filter(m => m.role === 'agent');
      const summ = m => m.branches[m.bi].map(p => p.t === 'tool' ? 'tool:' + p.name + ':' + p.state : p.t === 'text' ? 'text(' + p.md.length + ')' : p.t === 'think' ? 'think(' + p.text.length + ')' : p.t === 'fail' ? 'fail:' + p.title + ':' + p.message : p.t);
      const errs = ag.flatMap(m => m.branches[m.bi].filter(p => p.t === 'tool' && p.state === 'err').map(p => p.name + ': ' + String(p.output).slice(0, 200)));
      const kids = [...window.__relay.S.objs.values()].filter(o => o.type === 'chat' && o.parent === cid).map(k => ({ title: k.title, status: k.msgs.at(-1)?.status, parts: k.msgs.at(-1) ? summ(k.msgs.at(-1)) : [] }));
      return { status: ag.at(-1)?.status, ms: ag.at(-1)?.ms, model: ag.at(-1)?.modelName, tokens: [ag.at(-1)?.inTok, ag.at(-1)?.tokens], parts: summ(ag.at(-1)), errs, kids, text: ag.at(-1)?.branches[0].filter(p => p.t === 'text').map(p => p.md).join('\n').slice(0, 400) };
    }, cid);
    out.push({ id, ...r });
    console.log('\n== ' + id + ' · ' + r.status + ' · ' + Math.round((r.ms || 0) / 1000) + ' s · ' + r.model + ' · tokens ' + r.tokens.join('/'));
    console.log('   ' + r.parts.join(' '));
    if (r.errs.length) console.log('   tool errors: ' + r.errs.join(' | '));
    if (r.kids.length) r.kids.forEach(k => console.log('   subagent ' + k.title + ' · ' + k.status + ' · ' + k.parts.join(' ')));
    await frame.evaluate(cid => openTab('chat', cid), cid);
    await page.waitForTimeout(800);
    await page.screenshot({ path: shots + '/real-' + id + '.png' });
  }
  console.log('\nall finished: ' + done + ' after ' + Math.round((Date.now() - t0) / 1000) + ' s');
  writeFileSync(shots + '/real-results.json', JSON.stringify(out, null, 1));
} finally {
  console.log('page errors: ' + (errors.length ? errors.join(' | ') : 'none'));
  await browser.close();
}
