// SLOP3-048: sharing, end to end (design section 13). On a `--llm fake`
// test server where relay grants @guest view and user.email is on for
// @member: the admin owns the shares; bea, cal and dan are members who
// cannot use Relay (view only); a guest browser has no account.
//
//   RELAY_HELPERS=<SLOP3-046>/scripts/04-browser.mjs PW_DIR=<playwright-core dir> \
//     node 02-share-e2e.mjs <port> <out dir>
const { launch, openApp, appFrame } = await import(process.env.RELAY_HELPERS);
import { mkdirSync } from 'node:fs';
const port = Number(process.argv[2] || 18361), out = process.argv[3] || '/tmp/relay-share-e2e';
mkdirSync(out, { recursive: true });
const base = `http://apps.localhost:${port}`;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : '')); };
const browser = await launch();
const contexts = [];

// A browser for a person (signed in locally) or a guest (email null).
async function person(email) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  if (email) {
    await page.goto(`${base}/_site/login?return=${encodeURIComponent('/relay')}`);
    await page.fill('#email', email);
    await Promise.all([page.waitForURL(u => new URL(u).pathname === '/relay', { timeout: 20000 }), page.click('button')]);
  }
  // open a link (full navigation) and wait for Relay to settle in one of its modes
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

try {
  /* ---------- the owner builds a chat and shares it ---------- */
  const { page: op, frame: of } = await openApp(browser, port, '/relay', { width: 1440, height: 900 });
  contexts.push(op.context());
  await of.waitForFunction(() => window.__relay && window.__relay.ready && window.__relay.SHARE, null, { timeout: 30000 });
  check('owner: sharing is available, with pageUrl and email matching', await of.evaluate(() => SHARE.ok && SHARE.slop.pageUrl().endsWith('/relay') && SHARE.email));
  const cid = await of.evaluate(() => { const c = newChat(); c.title = 'shared chat ' + Date.now() % 100000; return c.id; });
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
  // the dialog, by its buttons
  await of.locator('.view.chatv:visible button', { hasText: '⤴ Share' }).first().click();
  await of.locator('.shd .seg button', { hasText: 'Anyone with the link' }).click();
  await of.locator('.shd button', { hasText: 'Share and copy the link' }).click();
  await of.waitForFunction(id => shareOf(id)?.v === 1, cid, { timeout: 30000 });
  await op.screenshot({ path: out + '/01-owner-dialog.png' });
  await of.locator('.shd button', { hasText: 'Done' }).click();
  const sid = await of.evaluate(id => shareOf(id).id, cid);
  const link = await of.evaluate(id => linkFor(shareOf(id)), cid);
  check('owner: the link has the share and its key in the fragment', new RegExp(`/relay#share=${sid}&key=[0-9a-f]{32}$`).test(link), link);
  check('owner: the chat bar and the tab show it is shared', await of.locator('.view.chatv:visible button', { hasText: '⤴ Shared' }).count() === 1 && await of.locator('.tab.on .shm').count() >= 1);

  /* ---------- a guest opens it ---------- */
  const guest = await person(null);
  let gf = await guest.open(link);
  let gs = await guest.state(gf);
  check('guest: anyone-with-the-link opens', gs.shared && !gs.failed && gs.msgs === ownerMsgs, JSON.stringify(gs));
  check('guest: read-only (no composer, no Regenerate, no Share)', await gf.locator('.comp').count() === 0 && await gf.locator('button', { hasText: 'Regenerate' }).count() === 0 && await gf.locator('button', { hasText: '⤴ Share' }).count() === 0);
  const pay = () => gf.locator('.stat .n').first().innerText();
  const p0 = await pay();
  await gf.locator('input[type=range]').first().evaluate(i => { i.value = String(+i.max); i.dispatchEvent(new Event('input', { bubbles: true })); });
  check('guest: the calculator still moves', (await pay()) !== p0, p0 + ' → ' + await pay());
  await gf.locator('.card.art button', { hasText: 'Open' }).first().click();
  const art = await (await gf.waitForSelector('iframe.artf', { timeout: 8000 })).contentFrame();
  await gf.waitForTimeout(400);
  check('guest: the artifact runs', /v1/.test(await art.evaluate(() => document.body.innerText).catch(() => '')));
  check('guest: the image is drawn from its asset', await gf.locator('img[src^="/_blob/"]').first().evaluate(i => i.complete && i.naturalWidth > 0).catch(() => false));
  check('guest: model text stays text', await guest.page.evaluate(() => window.__pwned) === undefined && await gf.evaluate(() => window.__pwned) === undefined && await gf.locator('a[href^="javascript"]').count() === 0);
  await guest.page.screenshot({ path: out + '/02-guest-anyone.png' });

  /* ---------- signed-in people with the link ---------- */
  await of.evaluate(id => saveShare({ id: shareOf(id).id, general: 'members' }), cid);
  gf = await guest.open(link);
  gs = await guest.state(gf);
  check('guest: members-only asks to sign in', /Sign in/.test(gs.failed), gs.failed);
  const bea = await person('bea@example.com');
  let bf = await bea.open(`${base}/relay`);
  check('bea: Relay without a link is the landing page (view only)', (await bea.state(bf)).landing);
  bf = await bea.open(link);
  check('bea: members-only opens for a member with the link', (await bea.state(bf)).msgs === ownerMsgs);
  // the guest signs in from the message: the fragment survives the round trip
  await gf.locator('button', { hasText: 'Sign in' }).click();
  await guest.page.waitForURL(u => /\/(auth|_site)\/login/.test(String(u)), { timeout: 15000 });
  await guest.page.fill('#email', 'dan@example.com');
  await Promise.all([guest.page.waitForURL(u => new URL(u).pathname === '/relay', { timeout: 20000 }), guest.page.click('button')]);
  gf = await appFrame(guest.page);
  await gf.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
  check('guest → dan: after signing in, the same link opens', (await guest.state(gf)).msgs === ownerMsgs);

  /* ---------- only people added: by email, and by invite ---------- */
  await of.evaluate(id => saveShare({ id: shareOf(id).id, general: 'restricted', people: [{ email: 'Bea@Example.com' }] }), cid);
  const bare = `${base}/relay#share=${sid}`;
  bf = await bea.open(bare);
  check('bea: listed by email, opens without the key', (await bea.state(bf)).msgs === ownerMsgs);
  const cal = await person('cal@example.com');
  let cf = await cal.open(link);
  check('cal: restricted, not listed, with the old key: no access', /do not have access/.test((await cal.state(cf)).failed), (await cal.state(cf)).failed);
  const inv = await of.evaluate(id => SHARE.slop.call('share.invite', { id: shareOf(id).id, uses: 1, hours: 24 }), cid);
  const invLink = `${base}/relay#share=${sid}&invite=${inv.token}`;
  cf = await cal.open(invLink);
  check('cal: an invite link lets cal in', (await cal.state(cf)).msgs === ownerMsgs);
  check('cal: the invite token leaves the address bar', !cal.page.url().includes('invite='), cal.page.url());
  cf = await cal.open(bare);
  check('cal: listed now, the bare link opens', (await cal.state(cf)).msgs === ownerMsgs);
  const dan = await person('dan2@example.com');
  let df = await dan.open(invLink);
  check('dan2: the used-up invite does not', /used up/.test((await dan.state(df)).failed), (await dan.state(df)).failed);
  const mine = await of.evaluate(id => SHARE.slop.call('share.mine').then(r => r.shares.find(s => s.id === shareOf(id).id)), cid);
  check('owner: cal is listed via the invite, which shows 1/1 used', mine.people.some(p => p.id && p.via === inv.invite.id) && mine.invites[0].used === 1);
  bf = await bea.open(`${base}/relay`);
  await bf.waitForSelector('.land .lrow', { timeout: 10000 }).catch(() => {});
  check('bea: the landing page lists the share', await bf.locator('.land .lrow', { hasText: mine.title }).count() === 1);
  await bea.page.screenshot({ path: out + '/03-bea-landing.png' });

  /* ---------- reset the link ---------- */
  await of.evaluate(id => saveShare({ id: shareOf(id).id, general: 'anyone' }), cid);
  gf = await guest.open(link);   // the guest browser is dan now; use a fresh guest
  const g2 = await person(null);
  let g2f = await g2.open(link);
  check('guest: anyone with the link again', (await g2.state(g2f)).msgs === ownerMsgs);
  await of.evaluate(id => saveShare({ id: shareOf(id).id, resetKey: true }), cid);
  const link2 = await of.evaluate(id => linkFor(shareOf(id)), cid);
  g2f = await g2.open(link);
  check('guest: after Reset link the old link stops working', !!(await g2.state(g2f)).failed);
  g2f = await g2.open(link2);
  check('guest: the new link works', (await g2.state(g2f)).msgs === ownerMsgs);
  bf = await bea.open(bare);
  check('bea: listed people are not affected by a reset', (await bea.state(bf)).msgs === ownerMsgs);

  /* ---------- update ---------- */
  await send('one more thing');
  await of.evaluate(id => publishShare(shareOf(id)), cid);
  g2f = await g2.open(link2);
  check('guest: the update shows', (await g2.state(g2f)).msgs === ownerMsgs + 2);
  check('owner: the old version\'s chunks are gone', await of.evaluate(id => ST.db.collection(ST.path('shared')).get().then(q => q.docs.every(d => d.id.startsWith(shareOf(id).id + '.2.') || !d.id.startsWith(shareOf(id).id))), cid));

  /* ---------- the Shares view ---------- */
  await of.evaluate(() => openTab('shares', null, { side: true }));
  await of.waitForTimeout(300);
  check('owner: the Shares view lists it', await of.locator('.lrow.shr', { hasText: mine.title }).count() >= 1);
  await op.screenshot({ path: out + '/04-owner-shares-view.png' });

  /* ---------- a crafted share ---------- */
  const evil = await of.evaluate(async () => {
    const s = await saveShare({ root: { view: 'chat', ref: 'c9zz' }, title: 'crafted', general: 'anyone' });
    const data = { v: 1, root: { view: 'chat', ref: 'c9zz' }, code: {}, chats: [{ id: 'c9zz', title: '<img src=x onerror=parent.__pwned=1>', msgs: [
      { n: 0, role: 'user', bi: 0, branches: [[{ t: 'text', md: '<img src=x onerror="parent.__pwned=1"> [x](javascript:parent.__pwned=1)' }]] },
      { n: 1, role: 'agent', bi: 5, branches: [[{ t: 'cites', list: [{ url: 'javascript:parent.__pwned=1', title: 'click', domain: 'x' }] }, { t: '__proto__' }, { t: 'widget', wid: 'w9zz' }, { t: 'images', ids: ['i9zz'] }, { t: 'choices', options: 'not a list' }]] }] }],
      objs: [{ id: 'w9zz', type: 'widget', kind: 'constructor', props: {} }, { id: 'i9zz', type: 'image', title: 'x', src: 'javascript:parent.__pwned=1', w: 1, h: 1 }, { id: '../x', type: 'doc' }] };
    const json = JSON.stringify(data);
    await ST.save(ST.path('shared', s.id + '.1.0'), { s: json, n: 0, of: 1, v: 1 });
    await SHARE.slop.call('share.publish', { id: s.id, v: 1, chunks: 1, bytes: json.length });
    return linkFor(shareOf('c9zz'));
  });
  g2f = await g2.open(evil);
  await g2f.waitForTimeout(500);
  const ev = await g2f.evaluate(() => ({ pwned: window.__pwned, parentPwned: (() => { try { return parent.__pwned; } catch { return 'blocked'; } })(), js: document.querySelectorAll('a[href^="javascript"], img[src^="javascript"]').length, widgets: [...window.__relay.S.objs.values()].filter(o => o.type === 'widget').length, msgs: document.querySelectorAll('.msg').length }));
  check('crafted share: draws, runs nothing, keeps no bad link or source, drops the bad widget', ev.pwned === undefined && await g2.page.evaluate(() => window.__pwned) === undefined && ev.js === 0 && ev.widgets === 0 && ev.msgs === 2, JSON.stringify(ev));
  await g2.page.screenshot({ path: out + '/05-crafted.png' });

  /* ---------- stop sharing ---------- */
  const evilId = await of.evaluate(() => shareOf('c9zz').id);
  await of.evaluate(async id => { await stopSharing(shareOf(id)); await stopSharing(shareOf('c9zz')); }, cid);
  g2f = await g2.open(link2);
  check('guest: after Stop sharing the link does not work', /does not work|Sign in/.test((await g2.state(g2f)).failed), (await g2.state(g2f)).failed);
  bf = await bea.open(bare);
  check('bea: nor for listed people', /does not work/.test((await bea.state(bf)).failed), (await bea.state(bf)).failed);
  check('owner: no chunks of these shares left', await of.evaluate(ids => ST.db.collection(ST.path('shared')).get().then(q => q.docs.filter(d => ids.some(i => d.id.startsWith(i + '.'))).length), [sid, evilId]) === 0);

  for (const [who, p] of [['guest', guest], ['bea', bea], ['cal', cal], ['dan2', dan], ['guest2', g2]]) check(who + ': no page errors or dialogs', !p.errors.length, p.errors.slice(0, 2).join(' | '));
  // leave Relay's saved workspace empty: other suites count what is visible
  await of.evaluate(() => { for (const k of treeTabs()) closeTab(k); ST.saveWorkspaceSoon(); });
  await op.waitForTimeout(1200);
} catch (e) { check('the test ran to the end', false, String(e.stack || e).split('\n').slice(0, 3).join(' | ')); }
finally {
  for (const c of contexts) await c.close().catch(() => {});
  await browser.close();
  const fail = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} passed`);
  process.exitCode = fail ? 1 : 0;
}
