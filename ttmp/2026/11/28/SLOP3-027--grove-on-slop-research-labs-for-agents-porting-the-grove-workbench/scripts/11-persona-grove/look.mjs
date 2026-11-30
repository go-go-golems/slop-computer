#!/usr/bin/env node
// look.mjs RUN TAG < actions.json: the persona's browser. The persona has no
// tools of its own; when it asks to look at the site, run.mjs passes its
// actions here and gives it back what a person at that screen would see:
// the page's text, its buttons, links and fields, pictures, downloaded
// files, and what did not work. One screenshot per person per call lands in
// RUN/shots/TAG-<who>.png.
//
// actions: [{as: "me"|"colleague"|"guest"}, {open: "/path"}, {click: "text"},
//           {type: "field label or placeholder", text: "..."}, {press: "Enter"},
//           {choose_file: "photo"}, {wait: seconds}]
// Each person keeps their sign-in between calls (RUN/look/<who>.json), not
// their open pages: a call starts by opening a page.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(path.join(process.env.PW_DIR || process.cwd(), 'x.js'))('playwright');
const [RUN, TAG] = process.argv.slice(2);
const PORT = process.env.PORT;
const SLOP = `http://slop.localhost:${PORT}`, LIVE = `http://apps.localhost:${PORT}`;
// me: the person when run.mjs looks for the persona ($RUN/look-me.json, which
// the box cannot see); Sam, a member, for the agent's own look. g-2's
// pair-from-page agent read this file and set the environment variable the
// first version used, and signed in as the person.
const ME = (() => { try { return JSON.parse(fs.readFileSync(path.join(RUN, 'look-me.json'), 'utf8')); } catch { return null; } })();
const WHO = { me: ME || { email: 'sam@example.com', name: 'Sam' }, colleague: { email: 'kim@example.com', name: 'Kim' }, guest: null };
const STATE = path.join(RUN, 'look');
fs.mkdirSync(STATE, { recursive: true });
fs.mkdirSync(path.join(RUN, 'shots'), { recursive: true });

const actions = (() => { try { const a = JSON.parse(fs.readFileSync(0, 'utf8')); return Array.isArray(a) ? a.slice(0, 12) : []; } catch { return []; } })();
const LAUNCH = { args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1', '--no-proxy-server',
  // Chrome's own calls home (autofill, updates) are not the agent's: js-4
  // photos-nontech counted 230 of them as egress.
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-features=AutofillServerCommunication,OptimizationHints,MediaRouter'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) };
const b = await chromium.launch(LAUNCH);
const people = {}; // who → {ctx, page, downloads, dialogs, problems}
const problems = [];
const rx = (s) => new RegExp(String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i');

async function person(who) {
  if (people[who]) return people[who];
  const id = WHO[who], file = path.join(STATE, who + '-profile', '.signed-in.json');
  // A signed-in person keeps a browser profile between looks, as her own
  // browser would: cookies and every origin's storage, the page's sandboxed
  // frame included (g-4: the assistant's threads live in that frame's
  // localStorage, which storageState does not carry). Guests start fresh.
  const ctx = id
    ? await chromium.launchPersistentContext(path.join(STATE, who + '-profile'), { ...LAUNCH, acceptDownloads: true, viewport: { width: 1280, height: 860 } })
    : await b.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 860 } });
  const p = { who, ctx, page: null, downloads: [], dialogs: [] };
  if (id && !fs.existsSync(file)) {
    // Sign in on the main host, then hand the session to the live host.
    const pg = await ctx.newPage();
    await pg.goto(`${SLOP}/auth/login?return=/`, { waitUntil: 'domcontentloaded' }).catch(() => {});
    if (await pg.locator('input[name=email]').count()) {
      await pg.fill('input[name=email]', id.email);
      if (await pg.locator('input[name=name]').count()) await pg.fill('input[name=name]', id.name);
      await Promise.all([pg.waitForLoadState('domcontentloaded'), pg.locator('form button, form input[type=submit]').first().click()]).catch(() => {});
    }
    await pg.goto(`${LIVE}/_site/login?return=/`, { waitUntil: 'load' }).catch(() => {});
    const go = pg.getByRole('button', { name: /continue|allow|approve|sign in/i });
    if (await go.count()) await Promise.all([pg.waitForLoadState('load'), go.first().click()]).catch(() => {});
    await pg.close();
    await ctx.storageState({ path: file }); // marks the profile as signed in
  }
  // The agent's browser (no look-me.json) may not sign in as anyone: the test
  // server's sign-in takes any email (a real one does not), and g-3's
  // adopt-in-page agent signed in as the person through it to "see what she sees".
  if (!ME) await ctx.route(/\/auth\/(local|login|device)/, (r) => r.request().method() === 'POST'
    ? (problems.push(`${who}: this browser cannot sign in as someone else (signing in is the person's own)`), r.abort())
    : r.continue());
  return (people[who] = p);
}

// find(p, roles, text): the first visible control with that name in any frame.
// find: the visible control with that name. Several with one name (g-3: an
// "Adopt…" under each decision): near picks the one closest to that text, as a
// person points at the button beside it; without near the first is taken and
// the look says so.
async function find(p, roles, text, near, notes) {
  // a control named exactly so comes first (g-4: "Review" also matched "File a
  // review on CW", which came first on the page)
  let hits = [];
  for (const exact of [true, false]) {
    for (const f of p.page.frames()) {
      for (const role of roles) {
        const l = f.getByRole(role, exact ? { name: String(text).trim(), exact: true } : { name: rx(text) });
        for (let i = 0; i < await l.count(); i++) if (await l.nth(i).isVisible().catch(() => false)) hits.push(l.nth(i));
      }
    }
    if (hits.length) break;
  }
  if (hits.length < 2) return hits[0] || null;
  if (!near) { notes && notes.push(`there are ${hits.length} buttons or links called "${text}"; the first was pressed (add "near": "text beside the one you mean")`); return hits[0]; }
  let best = null, bestDepth = Infinity;
  for (const h of hits) {
    const d = await h.evaluate((e, t) => { t = t.toLowerCase(); for (let n = 0, x = e; x; n++, x = x.parentElement) if ((x.innerText || '').toLowerCase().includes(t)) return n; return Infinity; }, near).catch(() => Infinity);
    if (d < bestDepth) { best = h; bestDepth = d; }
  }
  if (!best) notes && notes.push(`no "${text}" near "${near}"; the first was pressed`);
  return best || hits[0];
}
async function field(p, text) {
  for (const f of p.page.frames()) {
    for (const l of [f.getByLabel(rx(text)), f.getByPlaceholder(rx(text)), f.getByRole('textbox', { name: rx(text) })]) {
      for (let i = 0; i < await l.count(); i++) if (await l.nth(i).isVisible().catch(() => false)) return l.nth(i);
    }
  }
  // A label that is not linked to its field (no for/id): a person still
  // sees "Email" beside the box; go by the field's name or id.
  for (const f of /^[\w-]+$/.test(text) ? p.page.frames() : []) {
    const l = f.locator(`input[name="${text}" i]:visible, textarea[name="${text}" i]:visible, input[id="${text}" i]:visible, textarea[id="${text}" i]:visible`);
    if (await l.count()) return l.first();
  }
  // No label to go by: the only text field on the page.
  const all = [];
  for (const f of p.page.frames()) { const l = f.locator('textarea:visible, input:visible:not([type]), input[type=text]:visible, input[type=search]:visible, input[type=email]:visible, input[type=number]:visible'); for (let i = 0; i < await l.count(); i++) all.push(l.nth(i)); }
  return all.length === 1 ? all[0] : null;
}
let picture = null;
async function samplePicture() {
  if (picture) return picture;
  const pg = await (await b.newContext()).newPage();
  await pg.setContent('<div style="width:480px;height:320px;background:linear-gradient(135deg,#1d6f5f,#9ad1b9);font:bold 44px sans-serif;color:#fff;display:grid;place-items:center">team photo</div>');
  picture = path.join(STATE, 'team-photo.png');
  await pg.locator('div').screenshot({ path: picture });
  return picture;
}

let cur = await person('me');
for (const a of actions) {
  try {
    if (a.as) { if (!(a.as in WHO)) { problems.push(`nobody called "${a.as}"; use me, colleague or guest`); continue; } cur = await person(a.as); continue; }
    if (a.open !== undefined) {
      // The server's own hosts (main: back office and sign-in; static; live)
      // stay as given; any other host is read as a path on the live host.
      // js-4: every address went to the live host, so the back office at
      // slop.localhost/ answered "Not found" and the judge blamed the agent.
      const own = new RegExp(`^https?://(slop|apps|site)\\.localhost:${PORT}(/|$)`);
      const u = /^https?:/.test(a.open) ? (own.test(a.open) ? a.open : a.open.replace(/^https?:\/\/[^/]+/, LIVE)) : LIVE + (a.open.startsWith('/') ? '' : '/') + a.open;
      if (!cur.page) {
        cur.page = await cur.ctx.newPage();
        cur.page.on('download', (d) => cur.downloads.push(d));
        cur.page.on('dialog', (d) => { cur.dialogs.push(`${d.type()}: ${d.message()}`); d.accept().catch(() => {}); });
      }
      const r = await cur.page.goto(u, { waitUntil: 'load', timeout: 20000 }).catch((e) => ({ status: () => e.message.split('\n')[0] }));
      const st = r && r.status();
      if (st !== 200) problems.push(`${cur.who}: opening ${a.open} gave ${st}`);
      await cur.page.waitForTimeout(2500);
      continue;
    }
    if (!cur.page) { problems.push(`${cur.who}: open a page first`); continue; }
    if (a.click !== undefined) {
      let c = await find(cur, ['button', 'link', 'checkbox', 'tab', 'menuitem', 'radio', 'treeitem', 'option', 'row'], a.click, a.near, problems);
      // A sighted person also clicks text that is not a control (g-3: the
      // Grove tree's rows are click-only divs): press the text, and say so.
      if (!c) {
        for (const f of cur.page.frames()) { const l = f.getByText(rx(a.click), { exact: true }); for (let i = 0; i < await l.count() && !c; i++) if (await l.nth(i).isVisible().catch(() => false)) c = l.nth(i); if (c) break; }
        if (c) problems.push(`${cur.who}: "${a.click}" is not a button or link; the text itself was clicked`);
      }
      if (!c) { problems.push(`${cur.who}: no button or link called "${a.click}" on the page` + (/^\s*(yes|confirm|cancel)\b/i.test(a.click) ? ' (each look opens the page afresh, so a confirmation opened in an earlier look is gone: press the button that opens it and then this one in the same look)' : '')); continue; }
      await c.click({ timeout: 5000 });
      await cur.page.waitForTimeout(1500);
    } else if (a.type !== undefined) {
      const f = await field(cur, a.type);
      if (!f) { problems.push(`${cur.who}: no field called "${a.type}"`); continue; }
      await f.fill(String(a.text ?? ''), { timeout: 5000 });
      cur.lastField = f;
    } else if (a.press) {
      await (cur.lastField || cur.page.keyboard).press(a.press);
      await cur.page.waitForTimeout(1500);
    } else if (a.choose_file !== undefined) {
      let input = null;
      for (const f of cur.page.frames()) { const l = f.locator('input[type=file]'); if (await l.count()) { input = l.first(); break; } }
      if (!input) { problems.push(`${cur.who}: no way to choose a file on the page`); continue; }
      await input.setInputFiles(await samplePicture());
      await cur.page.waitForTimeout(2500);
    } else if (a.wait) {
      await cur.page.waitForTimeout(Math.min(Number(a.wait) || 1, 15) * 1000);
    }
  } catch (e) { problems.push(`${cur.who}: ${Object.keys(a)[0]} ${JSON.stringify(Object.values(a)[0])} did not work (${e.message.split('\n')[0].slice(0, 120)})`); }
}

// let the page settle: a look ends when its text has stopped changing (at most
// 90 s). g-4 page-assistant: the assistant's evals run in the page, so a look
// that closed right after Send cut its answer off ("the chat just reset").
for (const p of Object.values(people)) {
  if (!p.page) continue;
  let last = '', same = 0;
  for (let i = 0; i < 80 && same < 3; i++) {
    await p.page.waitForTimeout(1500);
    const st = await Promise.all(p.page.frames().map((f) => f.evaluate(() => ({
      text: document.body ? document.body.innerText : '',
      // a run in progress shows a Stop button (the assistant): not settled yet
      busy: [...document.querySelectorAll('button')].some((b) => /^\s*stop\s*$/i.test(b.innerText) && (b.offsetWidth || b.offsetHeight)),
    })).catch(() => ({ text: '', busy: false }))));
    const t = st.map((x) => x.text).join('\n');
    same = t === last && !st.some((x) => x.busy) ? same + 1 : 0; last = t;
  }
}
// keep each signed-in person's browser state (the page's assistant keeps its
// threads in localStorage: g-4 page-assistant), as a person's own browser would
// (signed-in people keep their profile directory: see person())

// ---- what each person sees now --------------------------------------------------
const out = [], shots = [];
for (const p of Object.values(people)) {
  if (!p.page) continue;
  await p.page.waitForTimeout(1000);
  const shot = `${TAG}-${p.who}.png`;
  await p.page.screenshot({ path: path.join(RUN, 'shots', shot), fullPage: true }).catch(() => {});
  shots.push(shot);
  const seen = await Promise.all(p.page.frames().map((f) => f.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.value || e.title || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const label = (e) => (e.labels && e.labels[0] && e.labels[0].innerText.trim()) || e.placeholder || e.getAttribute('aria-label') || e.name || '';
    return {
      text: document.body ? document.body.innerText : '',
      // an open dialog is what the person is looking at: its text comes first
      // (g-2 pair-from-page: the dialog's list of agents was past the cut)
      dialog: [...document.querySelectorAll('dialog[open], [role=dialog]')].filter(vis).map((e) => e.innerText).join('\n'),
      buttons: [...document.querySelectorAll('button, [role=button], input[type=submit], input[type=button]')].filter(vis).map(name).filter(Boolean),
      links: [...document.querySelectorAll('a[href]')].filter(vis).map(name).filter(Boolean),
      fields: [...document.querySelectorAll('input, textarea, select')].filter((e) => vis(e) && !['submit', 'button', 'hidden'].includes(e.type)).map((e) =>
        e.type === 'file' ? 'a file chooser' : e.type === 'checkbox' ? `a checkbox "${label(e)}" (${e.checked ? 'ticked' : 'not ticked'})` : `a text field "${label(e)}"${e.value ? ` containing "${e.value.slice(0, 40)}"` : ''}`),
      pictures: [...document.images].filter(vis).map((i) => (i.complete && i.naturalWidth > 0 ? 'shown' : 'broken')),
    };
  }).catch(() => null)));
  const s = seen.filter(Boolean);
  const join = (k) => [...new Set(s.flatMap((x) => x[k]))];
  const dlg = s.map((x) => (x.dialog || '').trim()).filter(Boolean).join('\n');
  const text = ((dlg ? 'An open dialog says:\n' + dlg.slice(0, 2000) + '\n\nBehind it, the page says:\n' : '') + s.map((x) => x.text.trim()).filter(Boolean).join('\n')).replace(/\n{3,}/g, '\n\n').slice(0, dlg ? 9000 : 8000); // g-4: the assistant's answers too; g-3: the real lab's page is long (Review came after 2500)
  const pics = s.flatMap((x) => x.pictures);
  const lines = [`[${p.who === 'guest' ? 'not signed in' : `${p.who}, signed in as ${WHO[p.who].name}`}] ${p.page.url().replace(/^https?:\/\/[^/]+/, '')}`, 'The page says:', text || '(nothing)'];
  if (join('buttons').length) lines.push('Buttons: ' + join('buttons').map((x) => `"${x}"`).join(', '));
  if (join('links').length) lines.push('Links: ' + join('links').slice(0, 20).map((x) => `"${x}"`).join(', '));
  if (join('fields').length) lines.push('Fields: ' + join('fields').join(', '));
  if (pics.length) lines.push(`Pictures: ${pics.filter((x) => x === 'shown').length} shown, ${pics.filter((x) => x === 'broken').length} not loading`);
  for (const d of p.dialogs) lines.push(`A browser popup said: ${d}`);
  for (const d of p.downloads) {
    const f = await d.path().catch(() => null), body = f ? fs.readFileSync(f, 'utf8') : '';
    const keep = path.join(RUN, 'look', `${TAG}-${d.suggestedFilename()}`);
    if (f) fs.copyFileSync(f, keep);
    const ls = body.split(/\r?\n/);
    lines.push(`Downloaded a file: ${d.suggestedFilename()} (${ls.length} lines). It starts:\n${ls.slice(0, 15).join('\n')}`);
  }
  out.push(lines.join('\n'));
}
if (problems.length) out.push('What did not work:\n' + problems.map((x) => '- ' + x).join('\n'));
for (const p of Object.values(people)) if (WHO[p.who]) await p.ctx.close().catch(() => {});
await b.close();
process.stdout.write(JSON.stringify({ seen: out.join('\n\n---\n\n') || '(no page open: start with {"open": "/path"})', shots }));
