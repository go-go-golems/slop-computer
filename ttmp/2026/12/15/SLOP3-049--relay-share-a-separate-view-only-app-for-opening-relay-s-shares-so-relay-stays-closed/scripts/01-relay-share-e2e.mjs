// SLOP3-049: Relay's shares opened through relay-share, end to end (design
// section 8). On a `--llm fake` test server where relay has NO guest grant,
// relay-share has @guest view, is bound to relay (--assets) with
// store:relay-share view on relay, user.email is on for @member there, and
// relay names it its viewer (share.viewer). The admin owns the shares; bea,
// cal, dan2 and eve are members without a level on relay.
//
//   RELAY_HELPERS=<SLOP3-046>/scripts/04-browser.mjs PW_DIR=<playwright-core dir> \
//     node 01-relay-share-e2e.mjs <port> <out dir>
const { launch, openApp, appFrame } = await import(process.env.RELAY_HELPERS);
import { mkdirSync } from 'node:fs';
const port = Number(process.argv[2] || 18361), out = process.argv[3] || '/tmp/relay-share-e2e';
mkdirSync(out, { recursive: true });
const base = `http://apps.localhost:${port}`, VIEW = '/relay-share';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : '')); };
const browser = await launch();
const contexts = [];

async function signIn(page, email, path) {
  await page.fill('#email', email);
  await Promise.all([page.waitForURL(u => new URL(u).pathname === path, { timeout: 20000 }), page.click('button')]);
}
// A browser for a person (signed in locally) or a guest (email null).
async function person(email) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  if (email) { await page.goto(`${base}/_site/login?return=${encodeURIComponent(VIEW)}`); await signIn(page, email, VIEW); }
  const open = async url => {
    await page.goto('about:blank');   // a new page each time, not a fragment change of the same one
    await page.goto(url);
    const f = await appFrame(page);
    await f.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
    await f.waitForTimeout(300);
    return f;
  };
  const state = f => f.evaluate(() => ({ shared: !!window.__relay.shared, landing: !!window.__relay.landing, failed: window.__relay.failed || '',
    msgs: window.__relay.SHARED ? [...window.__relay.S.objs.values()].filter(o => o.type === 'chat' && !o.parent).map(c => c.msgs.length)[0] : null }));
  return { ctx, page, errors, open, state };
}
// What the shell says when it refuses the app (no level on the store).
const shellNote = async page => { await page.waitForTimeout(1500); return page.evaluate(() => document.body.innerText); };

try {
  /* ---------- the owner builds a chat and shares it ---------- */
  const { page: op, frame: of } = await openApp(browser, port, '/relay', { width: 1440, height: 900 });
  contexts.push(op.context());
  await of.waitForFunction(() => window.__relay && window.__relay.ready && window.__relay.SHARE, null, { timeout: 30000 });
  check('owner: sharing is available, and links go to relay-share', await of.evaluate(v => SHARE.ok && SHARE.viewer?.url?.endsWith(v), VIEW));
  const cid = await of.evaluate(() => { const c = newChat(); c.title = 'viewer chat ' + Date.now() % 100000; return c.id; });
  const send = async t => {
    await of.evaluate(([id, t]) => sendUser(window.__relay.S.objs.get(id), t), [cid, t]);
    await of.waitForFunction(id => { const c = window.__relay.S.objs.get(id); return !c.run && c.msgs.at(-1)?.role === 'agent' && c.msgs.at(-1).status !== 'streaming'; }, cid, { timeout: 30000 });
  };
  await send('/tool show_widget {"kind":"calc","title":"Mortgage","props":{"principal":300000,"rate":5,"years":30}}');
  await send('/tool create_artifact {"title":"Counter","code":"<!doctype html><h1>v1</h1><button id=b onclick=\\"this.textContent=+this.textContent+1\\">0</button>","note":"v1"}');
  const iid = await of.evaluate(id => { const im = sampleImage('poster', id); ST.saveObj(im); ST.uploadImage(im); return im.id; }, cid);
  await of.waitForFunction(id => !!window.__relay.S.objs.get(id).asset, iid, { timeout: 20000 });
  await send('/tool edit_image {"id":"' + iid + '","op":"grayscale"}');
  await send('plain text with </script><script>parent.__pwned=1</script> and [a link](javascript:parent.__pwned=1)');
  const ownerMsgs = await of.evaluate(id => window.__relay.S.objs.get(id).msgs.length, cid);
  await of.locator('.view.chatv:visible button', { hasText: '⤴ Share' }).first().click();
  await of.locator('.shd .seg button', { hasText: 'Anyone with the link' }).click();
  await of.locator('.shd button', { hasText: 'Share and copy the link' }).click();
  await of.waitForFunction(id => shareOf(id)?.v === 1, cid, { timeout: 30000 });
  await of.locator('.shd button', { hasText: 'Done' }).click();
  const sid = await of.evaluate(id => shareOf(id).id, cid);
  const link = await of.evaluate(id => linkFor(shareOf(id)), cid);
  check('owner: the link points at relay-share, with the key in the fragment', link.startsWith(base + VIEW + '#share=' + sid + '&key='), link);

  /* ---------- relay stays closed ---------- */
  const guest = await person(null);
  await guest.page.goto(`${base}/relay`);
  check('guest: Relay itself is closed (the shell asks to sign in)', /sign in/i.test(await shellNote(guest.page)) && !(await guest.page.locator('iframe#app:not([hidden])').count()));
  await guest.page.goto(link.replace(VIEW, '/relay'));
  check('guest: a link into Relay itself does not open either', !(await guest.page.locator('iframe#app:not([hidden])').count()));

  /* ---------- a guest opens it through relay-share ---------- */
  let gf = await guest.open(link);
  let gs = await guest.state(gf);
  check('guest: anyone-with-the-link opens in relay-share', gs.shared && !gs.failed && gs.msgs === ownerMsgs, JSON.stringify(gs));
  check('guest: read-only (no composer, no Regenerate, no Share)', await gf.locator('.comp').count() === 0 && await gf.locator('button', { hasText: 'Regenerate' }).count() === 0 && await gf.locator('button', { hasText: '⤴ Share' }).count() === 0);
  const pay = () => gf.locator('.stat .n').first().innerText();
  const p0 = await pay();
  await gf.locator('input[type=range]').first().evaluate(i => { i.value = String(+i.max); i.dispatchEvent(new Event('input', { bubbles: true })); });
  check('guest: the calculator still moves', (await pay()) !== p0, p0 + ' → ' + await pay());
  await gf.locator('.card.art button', { hasText: 'Open' }).first().click();
  const art = await (await gf.waitForSelector('iframe.artf', { timeout: 8000 })).contentFrame();
  await gf.waitForTimeout(400);
  check('guest: the artifact runs', /v1/.test(await art.evaluate(() => document.body.innerText).catch(() => '')));
  check('guest: the image is drawn from relay\'s upload, on relay-share\'s origin', await gf.locator('img[src^="/_blob/"]').first().evaluate(i => i.complete && i.naturalWidth > 0).catch(() => false));
  check('guest: model text stays text', await guest.page.evaluate(() => window.__pwned) === undefined && await gf.evaluate(() => window.__pwned) === undefined && await gf.locator('a[href^="javascript"]').count() === 0);
  check('guest: no "Open my Relay" in relay-share', await gf.locator('button', { hasText: 'Open my Relay' }).count() === 0);
  const html = await gf.evaluate(async () => { const r = SHARED.data.root; const s = await exportBundle({ view: r.view, ref: r.ref }); return s ? s.length + ':' + /id="relay-data"/.test(s) + ':' + /DATA = JSON.parse/.test(s) : ''; });
  check('guest: Export builds the interactive HTML file in relay-share', /^\d+:true:true$/.test(html), html);
  await guest.page.screenshot({ path: out + '/01-guest-anyone.png' });

  /* ---------- signed-in people with the link ---------- */
  await of.evaluate(id => saveShare({ id: shareOf(id).id, general: 'members' }), cid);
  gf = await guest.open(link);
  gs = await guest.state(gf);
  check('guest: members-only asks to sign in', /Sign in/.test(gs.failed), gs.failed);
  const bea = await person('bea@example.com');
  await bea.page.goto(`${base}/relay`);
  check('bea: Relay itself is closed to a member', /access|sign in/i.test(await shellNote(bea.page)) && !(await bea.page.locator('iframe#app:not([hidden])').count()));
  let bf = await bea.open(base + VIEW);
  check('bea: relay-share without a link is the landing page', (await bea.state(bf)).landing);
  bf = await bea.open(link);
  check('bea: members-only opens for a member with the link', (await bea.state(bf)).msgs === ownerMsgs);
  await gf.locator('button', { hasText: 'Sign in' }).click();
  await guest.page.waitForURL(u => /\/(auth|_site)\/login/.test(String(u)), { timeout: 15000 });
  await signIn(guest.page, 'dan@example.com', VIEW);
  gf = await appFrame(guest.page);
  await gf.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
  check('guest → dan: after signing in, the same link opens', (await guest.state(gf)).msgs === ownerMsgs);

  /* ---------- only people added: by email, and by invite ---------- */
  await of.evaluate(id => saveShare({ id: shareOf(id).id, general: 'restricted', people: [{ email: 'Bea@Example.com' }] }), cid);
  const bare = `${base}${VIEW}#share=${sid}`;
  bf = await bea.open(bare);
  check('bea: listed by email (forwarded by relay-share), opens without the key', (await bea.state(bf)).msgs === ownerMsgs);
  const cal = await person('cal@example.com');
  let cf = await cal.open(link);
  check('cal: restricted, not listed, with the old key: no access', /do not have access/.test((await cal.state(cf)).failed), (await cal.state(cf)).failed);
  const inv = await of.evaluate(id => SHARE.slop.call('share.invite', { id: shareOf(id).id, uses: 1, hours: 24 }), cid);
  const invLink = await of.evaluate(([id, t]) => linkFor(shareOf(id), t), [cid, inv.token]);
  check('owner: an invite link points at relay-share', invLink === `${base}${VIEW}#share=${sid}&invite=${inv.token}`, invLink);
  cf = await cal.open(invLink);
  check('cal: an invite link lets cal in', (await cal.state(cf)).msgs === ownerMsgs);
  check('cal: the invite token leaves the address bar', !cal.page.url().includes('invite='), cal.page.url());
  cf = await cal.open(bare);
  check('cal: listed now, the bare link opens', (await cal.state(cf)).msgs === ownerMsgs);
  const dan = await person('dan2@example.com');
  const df = await dan.open(invLink);
  check('dan2: the used-up invite does not', /used up/.test((await dan.state(df)).failed), (await dan.state(df)).failed);
  let mine = await of.evaluate(id => SHARE.slop.call('share.mine').then(r => r.shares.find(s => s.id === shareOf(id).id)), cid);
  check('owner: cal is listed via the invite, which shows 1/1 used', mine.people.some(p => p.id && p.via === inv.invite.id) && mine.invites[0].used === 1);
  bf = await bea.open(base + VIEW);
  await bf.waitForSelector('.land .lrow', { timeout: 10000 }).catch(() => {});
  check('bea: relay-share\'s landing page lists the share', await bf.locator('.land .lrow', { hasText: mine.title }).count() === 1);
  check('bea: no "needs an admin" note in relay-share', await bf.locator('.land', { hasText: 'needs an admin' }).count() === 0);
  await bea.page.screenshot({ path: out + '/02-bea-landing.png' });

  /* ---------- a guest accepts an invite, then signs in and keeps it (the claim) ---------- */
  const ginv = await of.evaluate(id => SHARE.slop.call('share.invite', { id: shareOf(id).id, uses: 1, hours: 24, guests: true, note: 'for a guest' }), cid);
  const gLink = await of.evaluate(([id, t]) => linkFor(shareOf(id), t), [cid, ginv.token]);
  const eve = await person(null);
  let ef = await eve.open(gLink);
  check('eve (guest): an invite for guests lets a guest in', (await eve.state(ef)).msgs === ownerMsgs);
  mine = await of.evaluate(id => SHARE.slop.call('share.mine').then(r => r.shares.find(s => s.id === shareOf(id).id)), cid);
  const gp = mine.people.find(p => p.via === ginv.invite.id);
  check('owner: the guest is listed under a guest id', /^vis_/.test(gp?.id || ''), JSON.stringify(gp));
  await eve.page.locator('a, button', { hasText: /^Sign in$/ }).first().click();
  await eve.page.waitForURL(u => /\/(auth|_site)\/login/.test(String(u)), { timeout: 15000 });
  await signIn(eve.page, 'eve@example.com', VIEW);
  await eve.page.locator('.shell-modal button.primary', { hasText: 'Keep it' }).click({ timeout: 15000 });
  let moved = null, last = null;
  for (let i = 0; i < 40 && !moved; i++) {
    await op.waitForTimeout(500);
    last = await of.evaluate(id => SHARE.slop.call('share.mine').then(r => r.shares.find(s => s.id === shareOf(id).id)), cid);
    const p = last.people.find(x => x.via === ginv.invite.id);
    if (p && /^usr_/.test(p.id)) moved = p;
  }
  check('owner: after eve kept it, the share lists her account instead (claim forwarded to relay)', !!moved && !last.people.some(p => p.id === gp.id), JSON.stringify(moved));
  ef = await eve.open(bare);
  check('eve: signed in, the bare link opens', (await eve.state(ef)).msgs === ownerMsgs);

  /* ---------- reset the link, update ---------- */
  await of.evaluate(id => saveShare({ id: shareOf(id).id, general: 'anyone' }), cid);
  const g2 = await person(null);
  let g2f = await g2.open(link);
  check('guest: anyone with the link again', (await g2.state(g2f)).msgs === ownerMsgs);
  await of.evaluate(id => saveShare({ id: shareOf(id).id, resetKey: true }), cid);
  const link2 = await of.evaluate(id => linkFor(shareOf(id)), cid);
  g2f = await g2.open(link);
  check('guest: after Reset link the old link stops working', !!(await g2.state(g2f)).failed);
  g2f = await g2.open(link2);
  check('guest: the new link works', (await g2.state(g2f)).msgs === ownerMsgs);
  await send('one more thing');
  await of.evaluate(id => publishShare(shareOf(id)), cid);
  g2f = await g2.open(link2);
  check('guest: the update shows', (await g2.state(g2f)).msgs === ownerMsgs + 2);

  /* ---------- stop sharing ---------- */
  await of.evaluate(id => stopSharing(shareOf(id)), cid);
  g2f = await g2.open(link2);
  check('guest: after Stop sharing the link does not work', /does not work|Sign in/.test((await g2.state(g2f)).failed), (await g2.state(g2f)).failed);
  bf = await bea.open(bare);
  check('bea: nor for listed people', /does not work/.test((await bea.state(bf)).failed), (await bea.state(bf)).failed);

  for (const [who, p] of [['guest', guest], ['bea', bea], ['cal', cal], ['dan2', dan], ['eve', eve], ['guest2', g2]]) check(who + ': no page errors or dialogs', !p.errors.length, p.errors.slice(0, 2).join(' | '));
  await of.evaluate(() => { for (const k of treeTabs()) closeTab(k); ST.saveWorkspaceSoon(); });
  await op.waitForTimeout(1200);
} catch (e) { check('the test ran to the end', false, String(e.stack || e).split('\n').slice(0, 3).join(' | ')); }
finally {
  for (const c of contexts) await c.close().catch(() => {});
  await browser.close();
  const fail = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} passed`);
  process.exit(fail ? 1 : 0);
}
