// SLOP3-027: the Grove Workbench's assistant on an agent session (apps/grove on branch
// task/slop3-027-grove-workbench), driven through the page's own GroveAgent API on a server.
// With `--llm fake` it sends /tool and /sleep scripts; with a real model (--real) it asks questions.
//   NODE_PATH=<dir with playwright> node 04-grove-agent-check.mjs http://apps.localhost:18493/grove [--real] [--shot file.png]
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const url = new URL(process.argv[2] || 'http://apps.localhost:18493/grove'), real = process.argv.includes('--real')
const shot = process.argv.includes('--shot') ? process.argv[process.argv.indexOf('--shot') + 1] : null
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } }); const p = await ctx.newPage()
const errors = []; p.on('pageerror', e => errors.push(e.message))
await p.goto(url.origin + '/_site/login?return=' + encodeURIComponent(url.pathname))
if (await p.locator('input[name=email]').count()) { await p.fill('input[name=email]', 'admin@example.com'); if (await p.locator('input[name=name]').count()) await p.fill('input[name=name]', 'Admin'); await p.click('form button') }
await p.waitForURL(u => u.pathname.startsWith(url.pathname), { timeout: 30000 })
async function frame() {
  for (let i = 0; i < 80; i++) { for (const f of p.frames()) { try { if (await f.evaluate(() => !!(window.GroveAgent && window.GroveApp && window.GroveApp.preset))) return f } catch { } } await p.waitForTimeout(250) }
  throw new Error('the workbench did not start; page errors: ' + errors.join(' | '))
}
let f = await frame()
const model = () => f.evaluate(async () => { for (let i = 0; i < 40 && window.GroveAgent.state.model === undefined; i++) await new Promise(r => setTimeout(r, 100)); return window.GroveAgent.state.model })
const last = () => f.evaluate(() => { const S = window.GroveAgent.state, t = S.byPreset[window.GroveApp.preset.id], th = t.list.find(x => x.id === t.active); const u = th.turns[th.turns.length - 1]; return { thread: th.id, stopped: !!th.stopped, text: u.text, note: u.note || null, steps: (u.steps || []).map(s => ({ code: s.code.slice(0, 80), result: String(s.result || '').slice(0, 300), error: !!s.error })), sessions: [...S.sessions.values()].map(e => ({ key: e.s.key, fresh: e.fresh })) } })
const send = (text) => f.evaluate(t => window.GroveAgent.send(t), text).then(last)
const show = (label, r) => console.log(label, JSON.stringify(r, null, 1).replace(/\n\s*/g, ' '))
const setMode = m => f.evaluate(m => { window.GroveAgent.state.settings.mode = m }, m)
// a live thread of its own, so the preset's recorded threads stay as they are
await f.evaluate(() => { window.GroveApp.show && window.GroveApp.show('agent') })

console.log('preset:', await f.evaluate(() => window.GroveApp.preset.id), '· model:', await model())
if (!real) {
  show('1 eval →', await send('/tool eval {"code":"return { questions: lab.find().length, first: lab.find()[0].id }"}'))
  show('2 eval, same session →', await send('/tool eval {"code":"wb.select(lab.find()[0].id); return wb.state().sel"}'))
  await setMode('read')
  show('3 read-only write →', await send('/tool eval {"code":"return lab.question({ parent: lab.find()[0].id, title: \'x\' })"}'))
  await setMode('ask')
  const pending = f.evaluate(() => window.GroveAgent.send('/tool eval {"code":"return 6 * 7"}'))
  let asked = false
  for (let i = 0; i < 40 && !asked; i++) { asked = await f.evaluate(() => { const S = window.GroveAgent.state; const st = S.cur && S.cur.turn.steps.at(-1); if (st && st.asking && st.resolve) { st.resolve(true); return true } return false }); if (!asked) await p.waitForTimeout(250) }
  await pending; show('4 ask mode, approved=' + asked + ' →', await last())
  await setMode('auto')
  const stopping = f.evaluate(() => window.GroveAgent.send('/sleep 4000 slow'))
  await p.waitForTimeout(800); await f.evaluate(() => window.GroveAgent.state.ctl.abort()); await stopping
  show('5 stop →', await last())
  const before = (await last()).thread
  await p.reload(); f = await frame(); await model()
  // the workbench opens on the preset's first (recorded) thread: go back to the live one
  const kept = await f.evaluate(id => { const t = window.GroveAgent.state.byPreset[window.GroveApp.preset.id]; const ok = t.list.some(x => x.id === id); if (ok) t.active = id; return ok }, before)
  console.log('6 the live thread survived the reload in localStorage:', kept)
  show('6 resumed after a reload (the message after a Stop replays it under the fake engine) →', await send('/tool eval {"code":"return 1 + 1"}'))
  show('6b and again →', await send('/tool eval {"code":"return 1 + 1"}'))
  console.log('7 server history:', JSON.stringify(await f.evaluate(async () => { const S = window.GroveAgent.state; const e = [...S.sessions.values()][0]; return (await e.s.history()).map(m => m.role + ': ' + m.text.slice(0, 60)) })))
} else {
  for (const q of ['How many questions does this lab have, by state? Look, then answer in two sentences.',
                   'Select the first question that waits for me, and tell me why it waits.']) {
    const t0 = Date.now(); const r = await send(q)
    console.log('Q:', q, `(${Math.round((Date.now() - t0) / 1000)} s)`); console.log('  steps:', r.steps.map(s => (s.error ? '✗ ' : '✓ ') + s.code.replace(/\s+/g, ' ')).join(' | ')); console.log('  answer:', (r.text || '').replace(/\s+/g, ' ').slice(0, 600)); if (r.note) console.log('  note:', r.note)
  }
}
if (shot) { await f.evaluate(() => window.GroveApp.show && window.GroveApp.show('agent')); await p.waitForTimeout(500); await p.screenshot({ path: shot }) }
console.log(errors.length ? 'page errors: ' + errors.join(' | ') : 'no page errors')
await ctx.close(); await b.close()
