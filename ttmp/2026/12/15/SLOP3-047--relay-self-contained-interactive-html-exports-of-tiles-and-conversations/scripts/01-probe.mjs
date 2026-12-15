// SLOP3-047 probe: (1) can Relay's page read its own script files, and how big
// are they; (2) in a file:// page with a CSP meta, does a srcdoc artifact frame
// run inline script, and is its network blocked.
//   RELAY_HELPERS=<SLOP3-046 scripts/04-browser.mjs> PW_DIR=… node 01-probe.mjs <port> <out dir>
// (SLOP3-046's ticket, with the helpers, is on PR #70's branch until it merges.)
const { launch, openApp } = await import(process.env.RELAY_HELPERS);
import { writeFileSync } from 'node:fs';
const [port, out] = [Number(process.argv[2] || 18361), process.argv[3] || '/tmp'];
const browser = await launch();
try {
  // 1. own sources
  const { page, frame } = await openApp(browser, port, '/relay');
  await frame.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
  const src = await frame.evaluate(async () => {
    const list = [...document.scripts].filter(s => s.src).map(s => s.src);
    const sizes = {};
    for (const u of list) { const r = await fetch(u); sizes[new URL(u).pathname.split('/').slice(-2).join('/')] = r.ok ? (await r.text()).length : 'HTTP ' + r.status; }
    const css = [...document.styleSheets].map(sh => { try { return [...sh.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } }).join('\n').length;
    return { origin: location.origin, sizes, css };
  });
  console.log('1. own sources:', JSON.stringify(src, null, 1));
  await page.context().close();

  // 2. CSP + srcdoc on file://
  const artifact = `<!doctype html><body><p id=a>inline ran</p><script>document.getElementById('a').textContent='inline script ran';fetch('https://example.com/').then(()=>document.body.append(' | fetch OK'),e=>document.body.append(' | fetch blocked'));<\/script><script src="https://cdn.jsdelivr.net/npm/dayjs@1/dayjs.min.js" onload="document.body.append(' | cdn loaded')" onerror="document.body.append(' | cdn blocked')"><\/script></body>`;
  const mk = csp => `<!doctype html><html><head><meta charset=utf-8>${csp ? `<meta http-equiv="Content-Security-Policy" content="${csp}">` : ''}</head><body><iframe id=f sandbox="allow-scripts allow-forms" srcdoc="${artifact.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe><script>document.title='viewer script ran'<\/script></body></html>`;
  const cases = {
    'no CSP': '',
    'strict (connect-src none, scripts inline only)': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; frame-src 'self' about: data:",
    'artifacts may load https scripts': "default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; frame-src 'self' about: data:",
  };
  for (const [name, csp] of Object.entries(cases)) {
    const f = out + '/probe-' + name.split(' ')[0] + '.html';
    writeFileSync(f, mk(csp));
    const ctx = await browser.newContext(); const p = await ctx.newPage();
    await p.goto('file://' + f); await p.waitForTimeout(4000);
    const inner = await p.frames()[1]?.evaluate(() => document.body.innerText).catch(e => 'frame error ' + e.message);
    console.log('2.', name, '→ viewer:', await p.title(), '| artifact:', inner);
    await ctx.close();
  }
} finally { await browser.close(); }
