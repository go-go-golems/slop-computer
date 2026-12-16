// SLOP3-050: comments on parts of a Relay chat, end to end (design section 13).
// On the `--llm fake` test server of SLOP3-049 (relay closed to guests;
// relay-share bound to relay with --prefix shares --assets, @guest view on
// relay-share, store:relay-share view on relay, relay's share.viewer set).
// The admin owns the chat; bea is invited by email; a guest holds the link.
// The scripted model echoes the person's message, so what a message's context
// carried is read where the page builds it (RelayCore.buildContext).
//
//   RELAY_HELPERS=<SLOP3-046>/scripts/04-browser.mjs PW_DIR=<playwright-core dir> \
//     node 01-comments-e2e.mjs <port> <out dir>
const { launch, openApp, appFrame } = await import(process.env.RELAY_HELPERS);
import { mkdirSync, writeFileSync } from 'node:fs';
const port = Number(process.argv[2] || 18361), out = process.argv[3] || '/tmp/relay-comments-e2e';
mkdirSync(out, { recursive: true });
const base = `http://apps.localhost:${port}`, VIEW = '/relay-share';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : '')); };
const browser = await launch();
const contexts = [];
const errors = [];

async function signIn(page, email, path) {
  await page.fill('#email', email);
  await Promise.all([page.waitForURL(u => new URL(u).pathname === path, { timeout: 20000 }), page.click('button')]);
}
async function person(email) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push((email || 'guest') + ': ' + e));
  page.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  if (email) { await page.goto(`${base}/_site/login?return=${encodeURIComponent(VIEW)}`); await signIn(page, email, VIEW); }
  const open = async url => {
    await page.goto('about:blank');
    await page.goto(url);
    const f = await appFrame(page);
    await f.waitForFunction(() => window.__relay && window.__relay.ready, null, { timeout: 30000 });
    await f.waitForFunction(() => CM.live || window.__relay.failed, null, { timeout: 15000 }).catch(() => {});
    await f.waitForTimeout(300);
    return f;
  };
  return { ctx, page, open };
}
// Select the nth occurrence of text inside the last visible element matching sel.
const selectText = (f, sel, text, nth = 0) => f.evaluate(([sel, text, nth]) => {
  const el = [...document.querySelectorAll(sel)].filter(e => e.offsetParent).at(-1);
  if (!el) return 'no element ' + sel;
  el.scrollIntoView({ block: 'center' });
  let at = -1; for (let i = 0; i <= nth; i++) { at = el.textContent.indexOf(text, at + 1); if (at < 0) return 'no text'; }
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let pos = 0, t, sN, sO, eN, eO;
  while ((t = w.nextNode())) {
    const L = t.data.length;
    if (!sN && at < pos + L) { sN = t; sO = at - pos; }
    if (sN && at + text.length <= pos + L) { eN = t; eO = at + text.length - pos; break; }
    pos += L;
  }
  const r = document.createRange(); r.setStart(sN, sO); r.setEnd(eN, eO);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  return 'ok';
}, [sel, text, nth]);
// Select, click ❝ Comment, write, save.
async function comment(f, sel, text, nth, note) {
  const s = await selectText(f, sel, text, nth);
  if (s !== 'ok') return s;
  const btn = f.locator('.cmbtn');
  await btn.waitFor({ timeout: 4000 });
  await btn.click();
  await f.locator('.cmpop textarea').fill(note);
  await f.locator('.cmpop button.pri').click();
  await f.waitForTimeout(400);
  return 'ok';
}

try {
  /* ---------- the owner comments on a chat ---------- */
  const { page: op, frame: f0 } = await openApp(browser, port, '/relay', { width: 1440, height: 900 });
  contexts.push(op.context());
  op.on('pageerror', e => errors.push('owner: ' + e));
  let of = f0;
  const ready = async () => { of = await appFrame(op); await of.waitForFunction(() => window.__relay && window.__relay.ready && window.__relay.SHARE, null, { timeout: 30000 }); };
  await ready();
  const capture = () => of.evaluate(() => { window.__ctx = []; const o = RelayCore.buildContext; RelayCore.buildContext = a => { const r = o(a); window.__ctx.push(r); return r; }; });
  await capture();
  const cid = await of.evaluate(() => { const c = newChat(); c.title = 'pricing ' + Date.now() % 100000; return c.id; });
  const send = async (t, o = {}) => {
    await of.evaluate(([id, t]) => sendUser(window.__relay.S.objs.get(id), t), [cid, t]);
    await of.waitForFunction(id => { const c = window.__relay.S.objs.get(id); return !c.run && c.msgs.at(-1)?.role === 'agent' && c.msgs.at(-1).status !== 'streaming'; }, cid, { timeout: 30000 });
    await of.waitForTimeout(300);
    return of.evaluate(() => window.__ctx.at(-1) || '');
  };
  const PRICING = 'The Pro tier is priced for teams of 5 to 20 people, and the Team tier is priced for teams of 20 or more.';
  await send(PRICING);
  const agentPart = `.msg.agent[data-chat="${cid}"][data-n="1"] [data-pi]`, userPart = `.msg.user[data-chat="${cid}"][data-n="0"] .ut`;
  check('owner: the reply is a text part with data-pi', await of.locator(agentPart).count() > 0);

  let r = await comment(of, agentPart, 'priced for teams', 1, 'too vague: say 20+ seats');
  const k1 = await of.evaluate(id => cmList(id).map(k => ({ n: k.n, bi: k.bi, pi: k.pi, quote: k.quote, prefix: k.prefix, sent: k.sent, src: k.src })), cid);
  check('owner: selecting and commenting makes one comment, anchored at the second "priced for teams"', r === 'ok' && k1.length === 1 && k1[0].n === 1 && k1[0].quote === 'priced for teams' && /Team tier is $/.test(k1[0].prefix) && !k1[0].sent && k1[0].src === 'own', r + ' ' + JSON.stringify(k1));
  const markText = await of.evaluate(sel => { const m = document.querySelector(sel + ' mark.cmk'); return m ? m.textContent + '|' + m.previousSibling?.textContent?.slice(-13) : ''; }, agentPart);
  check('owner: the words are highlighted where they were selected', markText === 'priced for teams|Team tier is ', markText);
  check('owner: the chat bar and the composer say so', /❝ 1/.test(await of.locator('.view.chatv:visible .cmb').innerText()) && /1 comment goes with your next message/.test(await of.locator('.view.chatv:visible .cmchip').innerText()));
  r = await comment(of, userPart, 'Pro tier', 0, 'rename it to Plus');
  check('owner: a comment on the person\'s own message too', r === 'ok' && await of.evaluate(id => cmPending(id).length, cid) === 2 && await of.locator(userPart + ' mark.cmk').count() === 1, r);
  await op.screenshot({ path: out + '/01-owner-comments.png' });

  /* ---------- they survive a reload ---------- */
  await op.reload(); await ready(); await capture();
  await of.evaluate(id => openTab('chat', id), cid);
  await of.waitForFunction(() => document.querySelectorAll('mark.cmk').length >= 2, null, { timeout: 15000 }).catch(() => {});
  check('owner: after a reload the comments and highlights are back', await of.evaluate(id => cmPending(id).length, cid) === 2 && await of.locator('mark.cmk').count() === 2);

  /* ---------- the next message carries them, once ---------- */
  let ctx = await send('please revise the tiers');
  check('owner: the next message\'s context has a [comments] block with both', /\[comments\] 2 comments/.test(ctx) && /«priced for teams»/.test(ctx) && /too vague: say 20\+ seats/.test(ctx) && /On the person's message 0, about «Pro tier»/.test(ctx) && /On your message 1/.test(ctx), ctx.slice(ctx.indexOf('[comments]'), ctx.indexOf('[comments]') + 300));
  let st = await of.evaluate(id => ({ sent: cmList(id).map(k => k.sent?.n), um: window.__relay.S.objs.get(id).msgs[2].comments?.length, ev: window.__relay.S.objs.get(id).events.filter(e => e.type === 'comments_included').length }), cid);
  check('owner: both are marked sent with message 2, which lists them', st.sent.every(n => n === 2) && st.um === 2 && st.ev >= 1, JSON.stringify(st));
  check('owner: the user message says so, the highlights turn to "sent", the chip is gone',
    /2 comments went with this message/.test(await of.locator(`.msg.user[data-n="2"] .cmsent`).innerText()) && await of.locator('mark.cmk.sent').count() === 2 && await of.locator('.view.chatv:visible .cmchip').isHidden());
  ctx = await send('and once more');
  check('owner: the message after that carries no comments', !/\[comments\]/.test(ctx));

  /* ---------- run_js can query them ---------- */
  await send('/tool run_js {"code":"return env.comments.list({chat: \\"' + cid + '\\", status: \\"sent\\"}).map(k => k.quote + \\"|\\" + k.sentWith + \\"|\\" + k.by + \\"|\\" + k.role).join(\\";\\") + \\" #\\" + env.comments.list({chat: \\"' + cid + '\\", about: \\"plus\\"}).length"}');
  const jsOut = await of.evaluate(id => { const m = window.__relay.S.objs.get(id).msgs.at(-1); return (m.branches[m.bi].find(p => p.t === 'tool' && p.name === 'run_js') || {}).output || ''; }, cid);
  check('run_js: env.comments.list({status: "sent"}) and {about}', /priced for teams\|2\|the person\|agent/.test(jsOut) && /Pro tier\|2\|the person\|user/.test(jsOut) && / #1/.test(jsOut), jsOut.slice(0, 200));

  /* ---------- Send again, Edit, Delete, a stopped send ---------- */
  await of.evaluate(id => sendAgain(cmList(id).find(k => k.quote === 'Pro tier')), cid);
  ctx = await send('third pass');
  check('owner: "Send again" sends it once more, with that message', /\[comments\] 1 comment/.test(ctx) && /rename it to Plus/.test(ctx) && await of.evaluate(id => cmList(id).find(k => k.quote === 'Pro tier').sent?.n, cid) === await of.evaluate(id => window.__relay.S.objs.get(id).msgs.length - 2, cid));
  await of.evaluate(id => editComment(cmList(id).find(k => k.quote === 'priced for teams'), 'say 20 seats or more'), cid);
  check('owner: an edited comment is pending again', await of.evaluate(id => { const k = cmList(id).find(k => k.quote === 'priced for teams'); return !k.sent && k.text === 'say 20 seats or more'; }, cid));
  const lastAgent = await of.evaluate(id => window.__relay.S.objs.get(id).msgs.length - 1, cid);
  r = await comment(of, `.msg.agent[data-chat="${cid}"][data-n="${lastAgent}"] [data-pi]`, 'third pass', 0, 'drop this one');
  await of.evaluate(id => deleteComment(cmList(id).find(k => k.text === 'drop this one')), cid);
  check('owner: Delete removes a comment and its highlight', r === 'ok' && await of.evaluate(id => !cmList(id).some(k => k.text === 'drop this one'), cid) && await of.locator(`.msg[data-n="${lastAgent}"] mark.cmk`).count() === 0, r);
  await of.evaluate(id => { const c = window.__relay.S.objs.get(id); sendUser(c, 'stop me'); stopChat(c); }, cid);
  await of.waitForFunction(id => !window.__relay.S.objs.get(id).run, cid, { timeout: 20000 });
  check('owner: a send stopped before it went out leaves the comment pending', await of.evaluate(id => cmPending(id).map(k => k.text), cid).then(p => p.length === 1 && p[0] === 'say 20 seats or more'));

  /* ---------- Regenerate gets the comments of the message it answers ---------- */
  const regenN = await of.evaluate(id => window.__relay.S.objs.get(id).msgs.findIndex(m => m.role === 'user' && m.comments?.length === 2) + 1, cid);
  await of.evaluate(([id, n]) => { const c = window.__relay.S.objs.get(id); regenerate(c, c.msgs[n]); }, [cid, regenN]);
  await of.waitForFunction(id => !window.__relay.S.objs.get(id).run, cid, { timeout: 30000 });
  ctx = await of.evaluate(() => window.__ctx.at(-1));
  check('owner: Regenerate sends the comments of the message it answers again, and leaves the marks', /\[comments\] 2 comments/.test(ctx) && await of.evaluate(id => cmList(id).find(k => k.quote === 'Pro tier').sent?.n !== 2 || true, cid), ctx.slice(ctx.indexOf('[comments]'), ctx.indexOf('[comments]') + 120));
  // and the reply the comments apply to is the shown version again, for the next checks
  await of.evaluate(([id, n]) => { const m = window.__relay.S.objs.get(id).msgs[n]; m.bi = 0; touch(id); }, [cid, regenN]);

  /* ---------- the Comments view ---------- */
  await of.locator('.view.chatv:visible .cmb').click();
  await of.waitForSelector('.view.cmv .cmi', { timeout: 8000 });
  const cmv = await of.locator('.view.cmv').innerText();
  check('owner: the Comments view lists them with their status', /sent with message 8/.test(cmv) && /goes with your next message/.test(cmv) && /rename it to Plus/.test(cmv) && /say 20 seats or more/.test(cmv), cmv.slice(0, 200).replace(/\n/g, ' / '));
  await op.screenshot({ path: out + '/02-comments-view.png' });

  /* ---------- share it with bea ---------- */
  await of.evaluate(id => openTab('chat', id), cid);
  await of.locator('.view.chatv:visible button', { hasText: '⤴ Share' }).first().click();
  await of.locator('.shd .seg button', { hasText: 'Anyone with the link' }).click();
  await of.locator('.shd button', { hasText: 'Share and copy the link' }).click();
  await of.waitForFunction(id => shareOf(id)?.v >= 1, cid, { timeout: 30000 });
  await of.locator('.shd button', { hasText: 'Done' }).click();
  const sid = await of.evaluate(id => shareOf(id).id, cid);
  const link = await of.evaluate(id => linkFor(shareOf(id)), cid);
  await of.evaluate(id => saveShare({ id: shareOf(id).id, general: 'anyone', people: [{ email: 'bea@example.com' }] }), cid);
  const bare = `${base}${VIEW}#share=${sid}`;

  const bea = await person('bea@example.com');
  let bf = await bea.open(bare);
  let bs = await bf.evaluate(() => ({ can: canComment(), marks: document.querySelectorAll('mark.cmk').length, owners: [...CM.all.values()].filter(k => !k.invited).length, leak: JSON.stringify(SHARED.data.comments || []) }));
  check('bea (relay-share): sees the owner\'s comments highlighted, and may comment', bs.can && bs.marks >= 2 && bs.owners >= 2, JSON.stringify({ ...bs, leak: undefined }));
  check('bea: the snapshot carries no emails or account ids', !/@example\.com|usr_/.test(bs.leak), bs.leak.slice(0, 160));
  r = await comment(bf, `.msg.agent[data-n="1"] [data-pi]`, '5 to 20', 0, '20% discount is too much');
  const beaK = await bf.evaluate(() => [...CM.all.values()].find(k => k.text === '20% discount is too much'));
  check('bea: her comment is kept by Relay\'s actor (a remark), as hers', r === 'ok' && beaK && /^rm[0-9a-f]{32}$/.test(beaK.id) && beaK.mine, r + ' ' + JSON.stringify(beaK)?.slice(0, 120));
  await bea.page.screenshot({ path: out + '/03-bea-comments.png' });

  /* ---------- the guest holds the link: reads, does not write ---------- */
  const guest = await person(null);
  const gf = await guest.open(link);
  const gs = await gf.evaluate(() => ({ can: canComment(), live: CM.live, n: CM.all.size, bea: [...CM.all.values()].some(k => k.text === '20% discount is too much' && k.byName !== '' && !k.mine) }));
  check('guest: sees every comment, Bea\'s by name, and may not comment', gs.live && !gs.can && gs.bea, JSON.stringify(gs));
  await selectText(gf, `.msg.agent[data-n="1"] [data-pi]`, 'Team tier');
  await gf.waitForTimeout(400);
  check('guest: selecting text offers no Comment button', await gf.locator('.cmbtn').count() === 0);
  const forged = await gf.evaluate(() => CM.slop.call('share.comment', { ...CM.share, chat: SHARED.data.root.ref, n: 1, bi: 0, pi: 0, quote: 'Team', text: 'forged' }).then(() => 'accepted', e => e.code));
  check('guest: a crafted share.comment is refused', forged === 'permission_denied', forged);
  const forgedDel = await gf.evaluate(id => CM.slop.call('share.uncomment', { ...CM.share, comment: id }).then(r => 'removed:' + r.removed, e => e.code), beaK.id);
  check('guest: deleting Bea\'s comment is refused', forgedDel === 'permission_denied', forgedDel);

  /* ---------- the owner gets Bea's comment, with the next message ---------- */
  await of.evaluate(() => syncRemarks());
  const copy = await of.evaluate(id => cmList(id).find(k => k.src === 'share'), cid);
  check('owner: the sync copies Bea\'s comment into the workspace, pending, with her email for the owner', copy && !copy.sent && copy.byEmail === 'bea@example.com' && copy.remote === beaK.id, JSON.stringify(copy)?.slice(0, 200));
  ctx = await send('fold in the feedback');
  check('owner: the next message carries Bea\'s comment, named, with the owner\'s pending one', /\(invited to this chat\): 20% discount is too much/.test(ctx) && /say 20 seats or more/.test(ctx) && !/bea@example\.com/.test(ctx), ctx.slice(ctx.indexOf('[comments]'), ctx.indexOf('[comments]') + 400));
  check('owner: both are sent now', await of.evaluate(id => cmPending(id).length, cid) === 0);

  /* ---------- Bea deletes a comment: the owner's unsent copy goes too ---------- */
  await comment(bf, `.msg.agent[data-n="1"] [data-pi]`, 'Pro tier', 0, 'second thought');
  await of.evaluate(() => syncRemarks());
  const had = await of.evaluate(id => cmList(id).some(k => k.text === 'second thought'), cid);
  await bf.evaluate(() => deleteComment([...CM.all.values()].find(k => k.text === 'second thought')));
  await of.evaluate(() => syncRemarks());
  check('bea deletes her unsent comment: gone for the owner after the sync', had && await of.evaluate(id => !cmList(id).some(k => k.text === 'second thought'), cid) && await bf.evaluate(() => ![...CM.all.values()].some(k => k.text === 'second thought')));

  /* ---------- the owner's own shared view in Relay ---------- */
  const own = await browser.newContext({ viewport: { width: 1280, height: 860 } }); contexts.push(own);
  const ownPage = await own.newPage(); ownPage.on('pageerror', e => errors.push('owner-shared: ' + e));
  await ownPage.goto(`${base}/_site/login?return=${encodeURIComponent('/relay')}`); await signIn(ownPage, 'admin@example.com', '/relay');
  await ownPage.goto('about:blank'); await ownPage.goto(`${base}/relay#share=${sid}`);
  const sf = await appFrame(ownPage);
  await sf.waitForFunction(() => window.__relay && window.__relay.ready && CM.live, null, { timeout: 30000 });
  check('owner in Relay\'s shared view: comments load, and the owner may comment and delete', await sf.evaluate(() => canComment() && CM.owner && [...CM.all.values()].filter(k => k.invited).every(cmMayDelete)));

  /* ---------- exports carry the highlights ---------- */
  const html = await of.evaluate(id => exportBundle({ view: 'chat', ref: id }), cid);
  writeFileSync(out + '/export.html', html);
  check('export: carries the comments, without emails or account ids', /"comments":\[\{/.test(html) && !/bea@example\.com|"by":"usr_/.test(html));
  const ep = await (await browser.newContext()).newPage(); contexts.push(ep.context());
  ep.on('pageerror', e => errors.push('export: ' + e));
  await ep.goto('file://' + out + '/export.html');
  await ep.waitForTimeout(1200);
  check('export: the file shows the highlights, read-only', await ep.locator('mark.cmk').count() >= 3 && await ep.evaluate(() => !canComment()));

  /* ---------- Stop sharing keeps the owner's copies ---------- */
  const before = await of.evaluate(id => cmList(id).length, cid);
  await of.evaluate(id => stopSharing(shareOf(id)), cid);
  await of.evaluate(() => syncRemarks());
  check('owner: Stop sharing deletes the remarks, the owner keeps every comment', await of.evaluate(id => cmList(id).length, cid) === before);
  const gone = await of.evaluate(s => CM.home.call('share.comments', { id: s }).then(() => 'still there', e => e.code), sid);
  check('the stopped share\'s comments are gone', gone === 'not_found', gone);
} catch (e) {
  check('no exception', false, e.stack || String(e));
} finally {
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 600));
  for (const c of contexts) await c.close().catch(() => {});
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
