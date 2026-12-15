// Quick boot check: open Relay, wait for it, report page errors and the model status.
import { launch, openApp } from '../04-browser.mjs';
const port = Number(process.argv[2] || 18361), shot = process.argv[3];
const browser = await launch();
try {
  const { page, frame } = await openApp(browser, port, '/relay');
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  frame.page().on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await frame.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
  const st = await frame.evaluate(() => ({ model: document.querySelector('#mdl')?.textContent, title: document.querySelector('#mdl')?.title, tabs: [...document.querySelectorAll('.tab')].map(t => t.textContent.trim()), objs: window.__relay.S.objs.size, saving: window.__relay.ST.ok }));
  console.log(JSON.stringify(st, null, 1));
  if (shot) await page.screenshot({ path: shot });
  console.log('errors:', errors.length ? errors : 'none');
} finally { await browser.close(); }
