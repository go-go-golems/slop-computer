// Shared Playwright helpers for SLOP3-046 tests: launch Chromium, sign in on a
// local server's live host, open a mount, and return the app's frame.
// playwright-core is resolved from $PW_DIR (a folder with node_modules/playwright-core).
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';

const req = createRequire(join(process.env.PW_DIR || process.cwd(), 'package.json'));
const { chromium } = req('playwright-core');

export function chromePath() {
  const base = join(homedir(), '.cache/ms-playwright');
  const dirs = readdirSync(base).filter(d => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const d of dirs) { const p = join(base, d, 'chrome-linux64/chrome'); if (existsSync(p)) return p; }
  throw new Error('no chromium in ~/.cache/ms-playwright');
}

export async function launch() {
  return chromium.launch({ executablePath: chromePath(), headless: true });
}

// Sign in on the live host and open the mount; resolves to {page, frame}.
export async function openApp(browser, port, path, { email = 'admin@example.com', width = 1440, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.error('[page]', m.type(), m.text()); });
  await page.goto(`http://apps.localhost:${port}/_site/login?return=${encodeURIComponent(path)}`);
  await page.fill('#email', email);
  await Promise.all([page.waitForURL(u => new URL(u).pathname === path, { timeout: 20000 }), page.click('button')]);
  const frame = await appFrame(page);
  return { ctx, page, frame };
}

export async function appFrame(page, timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const f = page.frames().find(fr => /\.sbx\./.test(fr.url()));
    if (f) return f;
    await page.waitForTimeout(200);
  }
  throw new Error('no app frame on ' + page.url());
}
