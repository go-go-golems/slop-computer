// SLOP3-027: the playbook's `look` tool (Step 8): an agent session's tool that shows an image to a
// model through sample({images}) and returns text. Uses scripts/01-sample-to-agent-check/after-look,
// pushed as store ccl and mounted at /ccl, on a `--llm fake` server.
//   NODE_PATH=<dir with playwright> node 03-look-tool-probe.mjs http://apps.localhost:18492
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const origin = process.argv[2] || 'http://apps.localhost:18492'
const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage()
const errors = []; p.on('pageerror', e => errors.push(e.message))
await p.goto(origin + '/_site/login?return=/ccl')
if (await p.locator('input[name=email]').count()) { await p.fill('input[name=email]', 'admin@example.com'); if (await p.locator('input[name=name]').count()) await p.fill('input[name=name]', 'Admin'); await p.click('form button') }
await p.waitForURL(u => u.pathname.startsWith('/ccl'), { timeout: 30000 })
let f = null
for (let i = 0; i < 60 && !f; i++) { for (const fr of p.frames()) { try { if (await fr.evaluate(() => !!document.getElementById('log') && !document.getElementById('f').hidden)) { f = fr; break } } catch { } } if (!f) await p.waitForTimeout(250) }
if (!f) throw new Error('page not ready: ' + errors.join(' | '))
async function send(text) {
  await f.fill('#q', text); await f.press('#q', 'Enter'); let prev = null
  for (let i = 0; i < 80; i++) { const t = await f.evaluate(() => { const ps = document.querySelectorAll('#log p'); return ps[ps.length - 1].textContent }); if (t.startsWith('agent: ') && t !== 'agent: …' && t === prev) return t; prev = t; await p.waitForTimeout(400) }
  return '(no answer)'
}
console.log('/tool look (image 1) →', await send('/tool look {"image":1,"question":"What shape and colour is it?"}'))
console.log('/tool look (image 2) →', await send('/tool look {"image":2,"question":"?"}'))
console.log(errors.length ? 'page errors: ' + errors.join(' | ') : 'no page errors')
await ctx.close(); await b.close()
