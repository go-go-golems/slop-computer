// SLOP3-046 phase 1: record the agent event stream of several runs.
//   node drive.mjs <port> <label> > out.json
import { launch, openApp } from '../04-browser.mjs';
import { writeFileSync } from 'node:fs';

const port = Number(process.argv[2]); const label = process.argv[3] || 'run';
const fake = port === 18361;
const LONG = '<!doctype html><html><body>' + '<p>line</p>\\n'.repeat(5) + '</body></html>';
const runs = fake ? [
  { key: 'p:fake:text', prompt: 'hello there' },
  { key: 'p:fake:tool', prompt: '/tool probe_echo {"text":"hi"}' },
  { key: 'p:fake:long', prompt: '/tool probe_long {"title":"T","code":"' + LONG + '"}' },
  { key: 'p:fake:missing', prompt: '/tool nope {}' },
] : [
  { key: 'p:pi:text', prompt: 'Say hello in five words.' },
  { key: 'p:pi:tool', prompt: 'Call probe_echo with text "hi", then tell me what it returned. Be brief.' },
  { key: 'p:pi:long', prompt: 'Call probe_long with title "Page" and code set to a complete small HTML page of about 25 lines (a heading, a list of five items, a footer). Then answer "done".' },
  { key: 'p:pi:think', prompt: 'Think step by step: which is larger, 17*23 or 19*21? Answer with the number only.', opts: { tier: 'complex' } },
];
const browser = await launch();
try {
  const { frame } = await openApp(browser, port, '/probe');
  await frame.waitForFunction(() => window.__probe && window.__probe.ready, null, { timeout: 30000 });
  const limits = await frame.evaluate(() => window.__probe.limits);
  const results = [];
  for (const r of runs) {
    const t = Date.now();
    const res = await frame.evaluate(({ key, prompt, opts }) => window.__probe.run(key + ':' + Date.now(), prompt, opts || {}), r);
    results.push({ ...r, ms: Date.now() - t, res });
    console.error(label, r.key, res.error ? 'ERROR ' + JSON.stringify(res.error) : 'ok ' + JSON.stringify(res.result).slice(0, 120), (Date.now() - t) + 'ms');
  }
  const log = await frame.evaluate(() => window.__probe.log);
  const calls = await frame.evaluate(() => window.__probe.calls);
  writeFileSync(process.argv[4] || `/dev/stdout`, JSON.stringify({ label, limits, results, calls, log }, null, 1));
} finally { await browser.close(); }
