// SLOP3-027: after Stop, does the next message get its own answer? On the agent counter chat
// (scripts/01-sample-to-agent-check/after) on a `--llm fake` server: send "/sleep MS slow",
// press Stop, wait WAIT ms, send "hello", and print each answer and the session's history.
//   NODE_PATH=<dir with playwright> node 02-stop-then-send-probe.mjs http://apps.localhost:18492 [WAIT]
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const origin = process.argv[2] || 'http://apps.localhost:18492', wait = Number(process.argv[3] || 5000)
const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage()
await p.goto(origin + '/_site/login?return=/cca')
if (await p.locator('input[name=email]').count()) { await p.fill('input[name=email]', 'admin@example.com'); if (await p.locator('input[name=name]').count()) await p.fill('input[name=name]', 'Admin'); await p.click('form button') }
await p.waitForURL(u => u.pathname.startsWith('/cca'), { timeout: 30000 })
let f = null
for (let i = 0; i < 60 && !f; i++) { for (const fr of p.frames()) { try { if (await fr.evaluate(() => !!document.getElementById('log') && !document.getElementById('f').hidden)) { f = fr; break } } catch { } } if (!f) await p.waitForTimeout(250) }
const last = () => f.evaluate(() => { const ps = document.querySelectorAll('#log p'); return ps[ps.length - 1].textContent })
async function answer() { for (let i = 0; i < 80; i++) { const t = await last(); if (t.startsWith('agent: ') && t !== 'agent: …') return t; await p.waitForTimeout(250) } return '(no answer)' }
// a key of its own, so earlier runs of other scripts do not show up
await f.evaluate(() => {})
await f.fill('#q', '/sleep 3000 slow'); await f.press('#q', 'Enter'); await p.waitForTimeout(600); await f.click('#stop')
console.log('stopped:', await answer())
await p.waitForTimeout(wait)
await f.fill('#q', 'hello'); await f.press('#q', 'Enter')
console.log('next message "hello":', await answer())
await f.fill('#q', 'again'); await f.press('#q', 'Enter')
console.log('then "again":', await answer())
const h = await f.evaluate(async () => { const a = await claude.use('agent'); const s = await a.open('counter:main:default', {}); const out = (await s.history()).slice(-8); s.close(); return out })
console.log('history (last 8):'); for (const m of h) console.log('  ' + m.role + ': ' + m.text)
await ctx.close(); await b.close()
