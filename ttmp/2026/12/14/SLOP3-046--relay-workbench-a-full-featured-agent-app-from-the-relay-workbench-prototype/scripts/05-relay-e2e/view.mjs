// Open the newest object of a type in its own tab and take a screenshot.
//   node view.mjs <port> <type: artifact|doc|image|widget> <out.png>
import { launch, openApp } from '../04-browser.mjs';
const [port, type, out] = [Number(process.argv[2]), process.argv[3], process.argv[4]];
const browser = await launch();
try {
  const { page, frame } = await openApp(browser, port, '/relay', { width: 1500, height: 950 });
  await frame.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
  const id = await frame.evaluate(type => { const o = [...window.__relay.S.objs.values()].filter(o => o.type === type).sort((a, b) => (b.updated || b.created) - (a.updated || a.created))[0]; if (o) openTab(type, o.id); return o?.id; }, type);
  console.log('opened', type, id);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: out });
} finally { await browser.close(); }
