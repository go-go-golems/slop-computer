// SLOP3-027: open the Grove workbench on a --local server as admin@example.com and save a
// screenshot; prints the page's errors. node 09-workbench-shot.mjs <url> <png>
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const [url, png] = process.argv.slice(2)
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
const ctx = await b.newContext({ viewport: { width: 1500, height: 900 } })
const p = await ctx.newPage()
const errors = []
p.on('pageerror', e => errors.push(e.message))
const u = new URL(url)
await p.goto(u.origin + '/_site/login?return=' + encodeURIComponent(u.pathname))
if (await p.locator('input[name=email]').count()) {
  await p.fill('input[name=email]', 'admin@example.com')
  if (await p.locator('input[name=name]').count()) await p.fill('input[name=name]', 'Admin')
  await p.click('form button')
}
await p.waitForURL(x => x.pathname.startsWith(u.pathname), { timeout: 30000 })
await p.waitForTimeout(4000)
await p.screenshot({ path: png })
const titles = []
for (const f of p.frames()) { try { titles.push(await f.evaluate(() => document.title)) } catch { } }
console.log(JSON.stringify({ url: p.url(), frames: titles, errors }))
await ctx.close(); await b.close()
