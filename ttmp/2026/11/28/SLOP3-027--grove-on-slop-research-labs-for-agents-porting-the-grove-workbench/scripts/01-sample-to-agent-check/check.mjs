// SLOP3-027: drive the playbook's two counter chats on a `--llm fake` server and print what
// each answers. Signs in through the local form as admin@example.com.
//   NODE_PATH=<dir with playwright> node check.mjs http://apps.localhost:18492
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const origin = process.argv[2] || 'http://apps.localhost:18492'
const b = await chromium.launch()
const ctx = await b.newContext()
const p = await ctx.newPage()
const errors = []
p.on('pageerror', e => errors.push(e.message))

async function open(path) {
  await p.goto(origin + '/_site/login?return=' + encodeURIComponent(path))
  if (await p.locator('input[name=email]').count()) {
    await p.fill('input[name=email]', 'admin@example.com')
    if (await p.locator('input[name=name]').count()) await p.fill('input[name=name]', 'Admin')
    await p.click('form button')
  }
  await p.waitForURL(u => u.pathname.startsWith(path), { timeout: 30000 })
  return frame()
}
async function frame() {   // the app's page runs in a sandbox frame
  for (let i = 0; i < 60; i++) {
    for (const f of p.frames()) { try { if (await f.evaluate(() => !!document.getElementById('log') && !document.getElementById('f').hidden)) return f } catch { } }
    await p.waitForTimeout(250)
  }
  const log = []; for (const f of p.frames()) { try { log.push(await f.evaluate(() => document.getElementById('log')?.innerText)) } catch { } }
  throw new Error('the page did not become ready; log: ' + JSON.stringify(log) + ' errors: ' + errors.join(' | '))
}
async function send(f, text) {   // text null: only wait for the message already sent
  if (text !== null) { await f.fill('#q', text); await f.press('#q', 'Enter') }
  let prev = null   // answers stream: return once the text has stopped changing
  for (let i = 0; i < 120; i++) {
    const last = await f.evaluate(() => { const ps = document.querySelectorAll('#log p'); return ps.length ? ps[ps.length - 1].textContent : '' })
    if (last.startsWith('agent: ') && last !== 'agent: …' && last === prev) return last
    prev = last
    await p.waitForTimeout(400)
  }
  throw new Error('no answer to ' + text)
}
const lines = f => f.evaluate(() => [...document.querySelectorAll('#log p')].map(x => x.textContent))
const counter = f => f.evaluate(() => document.getElementById('count').textContent)

let f = await open('/ccb')
console.log('before (sample):')
console.log('  hello →', await send(f, 'hello'))
console.log('  counter:', await counter(f))

f = await open('/cca')
// Start from an empty conversation, so a rerun shows the same thing (a Stop left at the end of
// the last run would make the fake engine replay it).
await f.evaluate(async () => { const a = await claude.use('agent'); const s = await a.open('counter:main:default', {}); await s.delete() })
await p.reload(); f = await frame()
console.log('after (agent):')
for (const m of ['/tool add {"n":5}', '/tool get {}', 'hello']) console.log('  ' + m + ' →', await send(f, m))
console.log('  counter:', await counter(f))
await p.reload(); f = await frame()
console.log('  after a reload, the page shows:'); for (const l of await lines(f)) console.log('    ' + l)

// A second tab on the same session while the first runs: run_active.
const p2 = await ctx.newPage(); await p2.goto(p.url())
let f2 = null
for (let i = 0; i < 60 && !f2; i++) { for (const fr of p2.frames()) { try { if (await fr.evaluate(() => !!document.getElementById('log') && !document.getElementById('f').hidden)) { f2 = fr; break } } catch { } } if (!f2) await p2.waitForTimeout(250) }
await f.fill('#q', '/sleep 3000 first'); await f.press('#q', 'Enter'); await p.waitForTimeout(700)
await f2.fill('#q', 'second'); await f2.press('#q', 'Enter')
let second = ''
for (let i = 0; i < 40; i++) { second = await f2.evaluate(() => { const ps = document.querySelectorAll('#log p'); return ps[ps.length - 1].textContent }); if (second !== 'agent: …' && second.startsWith('agent: ')) break; await p2.waitForTimeout(250) }
console.log('  second tab while the first runs →', second)
console.log('  first tab →', await send(f, null))
await p2.close()

// Stop during a run: send rejects cancelled. Last, because the fake engine answers the first
// unanswered message, so the message after a Stop would replay the stopped script.
await f.fill('#q', '/sleep 4000 slow'); await f.press('#q', 'Enter'); await p.waitForTimeout(700); await f.click('#stop')
console.log('  stop during /sleep →', await send(f, null))
console.log(errors.length ? 'page errors: ' + errors.join(' | ') : 'no page errors')
await ctx.close(); await b.close()
