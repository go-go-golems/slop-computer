/* ---------- sharing (SLOP3-048, design sections 6, 7 and 9) ----------
 * The owner's side: the Share dialog, the Shares view, publishing a
 * snapshot (the export bundle, in chunks under the owner's own
 * data/users/<uid>/relay/shared/) and keeping it updated. The viewer's side:
 * bootShared (a link's #share=… opens one share read-only) and bootLanding
 * (a visitor who may open Relay but not use it). The actor (actor.js) keeps
 * the records and decides who may open what. */
const SHARE = {
  slop: null, ok: false, email: false,
  byRef: new Map(),        // object id → its share record (the owner's view of it)
  keys: new Map(),         // share id → its link's key, from the owner's own documents
  last: new Map(),         // share id → the object ids its last snapshot covered (follow)
  timers: new Map(), publishing: new Map(),
};
const CHUNK = 80000, SHAREABLE = ['chat', 'artifact', 'widget', 'doc', 'image'];
const GENERAL_LABEL = { restricted: 'Only people added', members: 'Signed-in people with the link', anyone: 'Anyone with the link' };
const shareOf = ref => (ref && SHARE.byRef.get(ref)) || null;
const shareable = t => !READONLY && SHARE.ok && t && SHAREABLE.includes(t.view) && S.objs.has(t.ref);
function indexShare(s) {
  for (const [k, v] of SHARE.byRef) if (v.id === s.id) SHARE.byRef.delete(k);
  SHARE.byRef.set(s.root.ref, s);
  emit('shares');
}

/* ----- the owner's side ----- */
async function initSharing(slop, user) {
  SHARE.slop = slop;
  if (!slop || !ST.ok) return;
  try {
    const [mine, keys] = await Promise.all([slop.call('share.mine'), ST.db.collection(ST.path('shares')).limit(1000).get()]);
    for (const d of keys.docs) SHARE.keys.set(d.id, d.data().key);
    for (const s of mine.shares) indexShare(s);
    SHARE.ok = true;
  } catch (e) { console.warn('sharing is unavailable here', e); return; }
  try { SHARE.email = typeof user?.email === 'function' && !!(await user.email()); } catch {}
  on('any', ids => { for (const s of SHARE.byRef.values()) if (s.follow && ids.some(id => (SHARE.last.get(s.id) || [s.root.ref]).includes(id))) followSoon(s); });
  emit('shares');
}
function linkFor(s, invite) {
  const key = s.general === 'restricted' ? '' : SHARE.keys.get(s.id) || '';
  const hash = RelayCore.shareHash({ id: s.id, key: invite ? '' : key, invite });
  const base = typeof SHARE.slop?.pageUrl === 'function' ? SHARE.slop.pageUrl() : '';
  return base ? base + hash : '';
}
async function copyLink(s, invite) {
  const url = linkFor(s, invite);
  if (url) return copyText(url);
  // an older server does not tell the page its address: put the link's
  // fragment in the address bar (the shell mirrors it) for the person to copy
  SHARE.settingHash = true;   // not a link to follow: boot's hashchange leaves it
  location.replace(location.href.split('#')[0] + RelayCore.shareHash({ id: s.id, key: invite ? '' : SHARE.keys.get(s.id) || '', invite }));
  toast('The link is in the address bar: copy it from there');
}
async function saveShare(args) {
  const r = await SHARE.slop.call('share.save', args);
  if (r.key) { SHARE.keys.set(r.share.id, r.key); await ST.save(ST.path('shares', r.share.id), { key: r.key, at: Date.now() }); }
  indexShare(r.share);
  return r.share;
}
// Write a new snapshot of what s shares, then point the share at it.
function publishShare(s) {
  if (SHARE.publishing.has(s.id)) return SHARE.publishing.get(s.id);
  const p = (async () => {
    const root = { view: s.root.view, ref: s.root.ref };
    if (!S.objs.has(root.ref)) throw Object.assign(new Error('This share\'s ' + root.view + ' is no longer in your workspace'), { code: 'not_found' });
    const { data, ids } = await bundleData(root, { images: 'assets' });
    data.title = s.title;
    const json = JSON.stringify(data), pieces = RelayCore.chunkText(json, CHUNK);
    if (pieces.length > 64) throw Object.assign(new Error('This is too big to share (' + Math.round(json.length / 1e6) + ' MB): share a part of it'), { code: 'too_big' });
    const v = (s.v || 0) + 1;
    await Promise.all(pieces.map((str, n) => ST.save(ST.path('shared', s.id + '.' + v + '.' + n), { s: str, n, of: pieces.length, v })));
    const r = await SHARE.slop.call('share.publish', { id: s.id, v, chunks: pieces.length, bytes: json.length });
    for (let n = 0; n < (r.old.chunks || 0); n++) ST.remove(ST.path('shared', s.id + '.' + r.old.v + '.' + n));
    SHARE.last.set(s.id, ids);
    indexShare(r.share);
    return r.share;
  })().finally(() => SHARE.publishing.delete(s.id));
  SHARE.publishing.set(s.id, p);
  return p;
}
function followSoon(s) {
  clearTimeout(SHARE.timers.get(s.id));
  SHARE.timers.set(s.id, setTimeout(() => {
    SHARE.timers.delete(s.id);
    const live = shareOf(s.root.ref);
    if (!live || live.id !== s.id || !live.follow) return;
    const c = S.objs.get(s.root.ref);
    if (c?.run) return followSoon(live);                       // never mid-stream: after the run
    publishShare(live).catch(e => toast('Could not update the shared copy of ' + live.title + ': ' + (e.code || e.message), true));
  }, 20000));
}
async function stopSharing(s) {
  const r = await SHARE.slop.call('share.remove', { id: s.id });
  const gone = [];
  for (let n = 0; n < (r.chunks || 0); n++) gone.push(ST.remove(ST.path('shared', s.id + '.' + r.v + '.' + n)));
  gone.push(ST.remove(ST.path('shares', s.id)));
  await Promise.all(gone);
  SHARE.keys.delete(s.id); SHARE.last.delete(s.id);
  for (const [k, v] of SHARE.byRef) if (v.id === s.id) SHARE.byRef.delete(k);
  emit('shares');
}
const ago = ms => { if (!ms) return 'never'; const s = Math.max(0, (Date.now() - ms) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const until = ms => { const d = (ms - Date.now()) / 86400e3; return d < 1 ? 'in ' + Math.max(1, Math.round(d * 24)) + ' h' : 'in ' + Math.round(d) + ' d'; };
const shareErr = e => toast((e.code ? e.code + ': ' : '') + (e.message || e), true);

// The Share dialog of one tab's object: settings, people, link, invites.
function openShareDialog(t) {
  if (!shareable(t)) { toast(SHARE.ok ? 'This cannot be shared' : 'Sharing is not available on this server', true); return; }
  $('.scrim')?.remove();
  const obj = S.objs.get(t.ref);
  let s = shareOf(t.ref);
  const draft = s ? { general: s.general, people: s.people.map(p => ({ ...p })), expiresAt: s.expiresAt, follow: s.follow }
    : { general: 'anyone', people: [], expiresAt: 0, follow: false };
  const close = () => { sc.remove(); removeEventListener('keydown', key); off(); };
  const key = e => { if (e.key === 'Escape') close(); };
  const body = h('div', { class: 'shd-b' });
  const dlg = h('div', { class: 'shd', role: 'dialog', 'aria-label': 'Share ' + obj.title },
    h('div', { class: 'shd-h' }, h('b', null, 'Share ', h('span', null, obj.title)), h('span', { class: 'sp' }), h('button', { class: 'ib', 'aria-label': 'Close', onclick: close }, '×')), body);
  const sc = h('div', { class: 'scrim', onpointerdown: e => { if (e.target === sc) close(); } }, dlg);
  let status = h('span', { class: 'note' });
  const say = (m, bad) => { status.textContent = m; status.classList.toggle('bad', !!bad); };
  // an existing share saves each change at once
  const change = async fields => {
    Object.assign(draft, fields);
    if (!s) return draw();
    try { s = await saveShare({ id: s.id, ...fields }); say('Saved'); } catch (e) { say(e.message, true); }
    draw();
  };
  function draw() {
    body.textContent = '';
    status = h('span', { class: 'note' });
    // who
    body.append(h('div', { class: 'shd-k' }, 'Who can open it'),
      seg(Object.entries(GENERAL_LABEL), draft.general, g => change({ general: g }), 'seg'),
      h('div', { class: 'note' }, draft.general === 'restricted' ? 'Only you and the people below, after signing in.' : draft.general === 'members' ? 'Anyone with an account here who has the link, and the people below.' : 'Anyone who has the link, signed in or not, and the people below.'));
    // people
    const inp = h('input', { type: 'text', placeholder: 'Add people by email, separated by commas', 'aria-label': 'Add people by email', style: { flex: '1' } });
    const add = () => {
      const emails = inp.value.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
      const bad = emails.filter(x => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
      if (bad.length) return say(bad.join(', ') + ' is not an email address', true);
      if (!emails.length) return;
      change({ people: [...draft.people, ...emails.filter(e => !draft.people.some(p => p.email === e)).map(email => ({ email }))] });
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
    body.append(h('div', { class: 'shd-k' }, 'People'), h('div', { class: 'row' }, inp, h('button', { class: 'btn', onclick: add }, 'Add')));
    if (!SHARE.email) body.append(h('div', { class: 'note' }, 'Matching people by email is off on this server (the user.email policy), so people added by email cannot open it yet: use an invite link.'));
    const plist = h('div', { class: 'shd-l' });
    for (const p of draft.people) plist.append(h('div', { class: 'shd-r' },
      h('span', null, p.email || p.name || 'Someone', p.id && !p.email ? h('span', { class: 'dim' }, ' · by an invite link') : ''),
      h('span', { class: 'sp' }), h('button', { class: 'link', onclick: () => change({ people: draft.people.filter(x => x !== p) }) }, 'Remove')));
    if (!draft.people.length) plist.append(h('div', { class: 'note' }, 'Nobody added.'));
    body.append(plist);
    // when
    const exp = draft.expiresAt;
    body.append(h('div', { class: 'shd-k' }, 'Expires'), h('div', { class: 'row' },
      seg([['0', 'Never'], ['1', '1 day'], ['7', '7 days'], ['30', '30 days']], exp ? '' : '0', d => change({ expiresAt: d === '0' ? 0 : Date.now() + Number(d) * 86400e3 }), 'seg sm'),
      exp ? h('span', { class: 'note' }, 'expires ' + until(exp) + ' (' + new Date(exp).toLocaleString() + ')') : ''),
      h('div', { class: 'row' }, toggle('Keep the shared copy updated while I work', draft.follow, v => change({ follow: v }))));
    if (!s) {
      body.append(h('div', { class: 'shd-f' }, status, h('span', { class: 'sp' }),
        h('button', { class: 'btn pri', onclick: async e => {
          e.currentTarget.disabled = true; say('Sharing…');
          try {
            s = await saveShare({ root: { view: t.view, ref: t.ref }, title: obj.title, ...draft });
            s = await publishShare(s);
            say('Shared'); draw();
            copyLink(s);
          } catch (err) { say(err.message, true); e.currentTarget.disabled = false; }
        } }, 'Share and copy the link')));
      return;
    }
    // the link
    const url = linkFor(s);
    body.append(h('div', { class: 'shd-k' }, 'Link'),
      h('div', { class: 'row' }, h('input', { type: 'text', readonly: true, value: url || '(copy fills the address bar)', 'aria-label': 'The link', style: { flex: '1' }, onfocus: e => e.target.select() }),
        h('button', { class: 'btn pri', onclick: () => copyLink(s) }, 'Copy link')),
      h('div', { class: 'note' }, (s.general === 'restricted' ? 'This link opens only for you and the people added. ' : '') + 'Shared copy updated ' + ago(s.publishedAt) + ' · opened ' + (s.opens || 0) + ' time' + (s.opens === 1 ? '' : 's') + (s.lastOpenAt ? ', last ' + ago(s.lastOpenAt) : '') + '. Images stay reachable by people who opened it, even after you stop sharing.'));
    // invites
    const uses = h('input', { type: 'text', value: '1', 'aria-label': 'How many people', style: { width: '48px' } });
    let guests = false, days = '7';
    body.append(h('div', { class: 'shd-k' }, 'Invite links'), h('div', { class: 'note' }, 'An invite link adds whoever opens it to the people above.'));
    const ilist = h('div', { class: 'shd-l' });
    for (const i of s.invites || []) ilist.append(h('div', { class: 'shd-r' },
      h('span', null, i.note || i.id, h('span', { class: 'dim' }, ` · ${i.used}/${i.uses || '∞'} used${i.expiresAt ? ' · expires ' + until(i.expiresAt) : ''}${i.guests ? ' · guests too' : ''}`)),
      h('span', { class: 'sp' }), h('button', { class: 'link', onclick: async () => { try { await SHARE.slop.call('share.uninvite', { id: s.id, invite: i.id }); s = { ...s, invites: s.invites.filter(x => x !== i) }; indexShare(s); draw(); } catch (e) { say(e.message, true); } } }, 'Revoke')));
    const made = h('div');
    body.append(ilist, h('div', { class: 'row' }, h('span', { class: 'note' }, 'For'), uses, h('span', { class: 'note' }, 'people, valid'),
      seg([['1', '1 day'], ['7', '7 days'], ['30', '30 days'], ['0', 'always']], days, d => { days = d; }), toggle('guests too', guests, v => { guests = v; }),
      h('button', { class: 'btn', onclick: async () => {
        const n = Number(uses.value);
        if (!Number.isInteger(n) || n < 0) return say('How many people: a whole number (0 for any number)', true);
        try {
          const r = await SHARE.slop.call('share.invite', { id: s.id, uses: n, hours: Number(days) * 24, guests });
          s = { ...s, invites: [...(s.invites || []), r.invite] }; indexShare(s);
          draw();
          const link = linkFor(s, r.token);
          made.replaceChildren(h('div', { class: 'row' }, h('input', { type: 'text', readonly: true, value: link || '', style: { flex: '1' }, onfocus: e => e.target.select() }), h('button', { class: 'btn pri', onclick: () => copyLink(s, r.token) }, 'Copy invite')), h('div', { class: 'note' }, 'Shown once: copy it now.'));
          body.append(made);
        } catch (e) { say(e.message, true); }
      } }, '+ Invite link')));
    // actions
    body.append(h('div', { class: 'shd-f' }, status, h('span', { class: 'sp' }),
      h('button', { class: 'btn', onclick: async () => { say('Updating…'); try { s = await publishShare(s); say('Updated'); draw(); } catch (e) { say(e.message, true); } } }, 'Update now'),
      h('button', { class: 'btn', title: 'A new link: the old one stops working for everyone not added', onclick: async () => { try { s = await saveShare({ id: s.id, resetKey: true }); say('A new link: the old one no longer works'); draw(); } catch (e) { say(e.message, true); } } }, 'Reset link'),
      h('button', { class: 'btn bad', onclick: async () => { try { await stopSharing(s); toast('Stopped sharing ' + obj.title); close(); } catch (e) { say(e.message, true); } } }, 'Stop sharing'),
      h('button', { class: 'btn pri', onclick: close }, 'Done')));
  }
  const off = on('shares', () => { const now_ = shareOf(t.ref); if (now_ && now_ !== s && now_.id === s?.id) { s = now_; } });
  draw();
  document.body.append(sc); addEventListener('keydown', key);
  $('input, button', body)?.focus();
}

// The Shares view: what I share, and what is shared with me.
VIEWS.shares = t => {
  const list = h('div', { class: 'sc' });
  const el = h('div', { class: 'view' }, h('div', { class: 'bar' }, h('b', { class: 'ttl' }, 'Shares')), list);
  let withMe = [];
  function draw() {
    list.textContent = '';
    const mine = [...SHARE.byRef.values()].sort((a, b) => (b.updated || 0) - (a.updated || 0));
    list.append(h('div', { class: 'shd-k', style: { padding: '10px 14px 4px' } }, 'Shared by you'));
    if (!SHARE.ok) list.append(h('div', { class: 'emptyd' }, 'Sharing is not available on this server.'));
    else if (!mine.length) list.append(h('div', { class: 'emptyd' }, 'Nothing shared yet. Share a chat or a tile from its ⋯ menu.'));
    for (const s of mine) {
      const here = S.objs.get(s.root.ref);
      list.append(h('div', { class: 'lrow shr' },
        h('span', { class: 'g' }, GLYPH[s.root.view]), h('b', null, s.title),
        h('span', { class: 's' }, GENERAL_LABEL[s.general] + (s.people.length ? ' · ' + s.people.length + ' people' : '') + ' · opened ' + (s.opens || 0) + '× · updated ' + ago(s.publishedAt) + (s.expiresAt ? ' · expires ' + until(s.expiresAt) : '') + (s.follow ? ' · kept updated' : '')),
        h('span', { class: 'row' },
          here && h('button', { class: 'btn sm', onclick: () => openTab(s.root.view, s.root.ref, { side: true }) }, 'Open'),
          here && h('button', { class: 'btn sm', onclick: () => openShareDialog({ view: s.root.view, ref: s.root.ref }) }, 'Manage'),
          h('button', { class: 'btn sm', onclick: () => copyLink(s) }, 'Copy link'),
          h('button', { class: 'btn sm bad', onclick: () => stopSharing(s).then(() => toast('Stopped sharing ' + s.title), shareErr) }, 'Stop'))));
    }
    list.append(h('div', { class: 'shd-k', style: { padding: '16px 14px 4px' } }, 'Shared with you'));
    if (!withMe.length) list.append(h('div', { class: 'emptyd' }, 'Nothing has been shared with you by name.'));
    for (const s of withMe) list.append(sharedRow(s));
  }
  const off = on('shares', draw);
  if (SHARE.slop) SHARE.slop.call('share.withMe').then(r => { withMe = r.shares; draw(); }, () => {});
  draw();
  return { el, destroy: off };
};
function sharedRow(s) {
  return h('div', { class: 'lrow shr', tabindex: 0, onclick: () => openShared(s.id) },
    h('span', { class: 'g' }, GLYPH[s.root.view]), h('b', null, s.title),
    h('span', { class: 's' }, (s.ownerName ? 'from ' + s.ownerName + ' · ' : '') + 'updated ' + ago(s.publishedAt)),
    h('span', { class: 'row' }, h('button', { class: 'btn sm' }, 'Open')));
}
// Open a share listing me: its link needs no key.
function openShared(id) { location.replace(location.href.split('#')[0] + '#share=' + id); location.reload(); }

/* ----- the viewer's side ----- */
let SHARED = null;   // {share, as, data} once a share is open
function readOnlyMode(note) {
  READONLY = true;
  ST.ok = false;                                  // nothing is saved: these are not the visitor's own
  AG.available = false; AG.reason = note;
  S.sidebar = false; $('#sb').classList.add('off'); renderSidebar();
  $('#mdl')?.remove(); $('#lay')?.remove(); $('#st')?.remove(); $('#hd .brand + .dim')?.remove();
}
function sharedBar(...kids) {
  $('#shbar')?.remove();
  const bar = h('span', { id: 'shbar', class: 'shbar' }, ...kids);
  $('#hd .sp').before(bar);
  return bar;
}
// What a viewer sees instead of a share, and the landing page, are views
// (tabs) like any other, so that redrawing the dock keeps them.
VIEWNAME.notice = 'Shared'; VIEWNAME.landing = 'Relay'; VIEWNAME.shares = 'Shares';
GLYPH.notice = '⤴'; GLYPH.landing = '▦'; GLYPH.shares = '⤴';
let NOTICE = null, LANDING = null;
VIEWS.notice = () => ({ el: h('div', { class: 'view' }, NOTICE ? h('div', { class: 'emptyd shmsg' }, h('b', { style: { color: 'var(--ink)', fontSize: '15px' } }, NOTICE.title), NOTICE.text, h('div', { class: 'row' }, ...NOTICE.actions)) : '') });
VIEWS.landing = () => ({ el: h('div', { class: 'view' }, h('div', { class: 'sc' }, LANDING || '')) });
function showOnly(view) {
  for (const k of treeTabs()) closeTab(k);
  S.tree = null;
  openTab(view);
}
function viewerMessage(title, text, ...actions) {
  NOTICE = { title, text, actions };
  showOnly('notice');
  window.__relay = { S, AG, ST, ready: true, shared: true, failed: title + ' ' + text };
}
const openMyRelay = () => h('button', { class: 'btn', onclick: () => { location.replace(location.href.split('#')[0] + '#'); location.reload(); } }, 'Open my Relay');

async function bootShared(link) {
  readOnlyMode('This is a shared copy: it does not talk to a model.');
  sharedBar(h('span', { class: 'dim' }, 'shared copy'));
  const [slop, user] = await Promise.all([claude.use('slop'), claude.use('user')]);
  if (!slop) return viewerMessage('This link cannot open here', 'This page has no connection to Relay\'s server.');
  const me = await user?.me?.().catch(() => null);
  let r;
  try { r = await slop.call('share.open', { id: link.id, key: link.key || undefined, invite: link.invite || undefined }); }
  catch (e) {
    const signIn = h('button', { class: 'btn pri', onclick: () => slop.signIn() }, me && !me.guest ? 'Use another account' : 'Sign in');
    if (e.code === 'audience_required') return viewerMessage(e.message || 'Sign in to open this.', 'What was shared with you opens after you sign in.', signIn);
    if (e.code === 'permission_denied') return viewerMessage('You do not have access to this', (me?.email ? 'You are signed in as ' + me.email + '. ' : '') + 'Ask the person who shared it to add you.', signIn);
    if (e.code === 'unavailable') return viewerMessage('Nothing here yet', e.message || '');
    const why = String(e.message || ''), detail = /invitation/.test(why);   // an invite's own reason is the headline
    return viewerMessage(detail ? why : 'This link does not work', detail ? 'Ask the person who shared it for a new link.' : why || 'It was removed, it expired, or it is incomplete.');
  }
  // an invite has done its job: the visitor is on the list, the token leaves the address bar
  if (link.invite) location.replace(location.href.split('#')[0] + RelayCore.shareHash({ id: link.id, key: link.key }));
  let data;
  for (let attempt = 0; ; attempt++) {
    try { data = await loadShared(slop, link, r.share); break; }
    catch (e) {
      if (e.code === 'conflict' && attempt < 2) { r = await slop.call('share.open', { id: link.id, key: link.key || undefined }); continue; }
      return viewerMessage('This share could not be loaded', e.message || String(e));
    }
  }
  SHARED = { share: r.share, as: r.as, data };
  ST.loadCode = async (a, i) => { const v = a.versions[i]; if (!v) return ''; if (typeof v.code !== 'string') v.code = String(data.code?.[a.id + '.' + (i + 1)] ?? ''); return v.code; };
  ST.loadMsgs = () => Promise.resolve();
  const dropped = restoreBundle(data);
  if (dropped) console.warn(dropped + ' objects of this share could not be shown');
  const s = r.share;
  sharedBar(h('b', { class: 'shbar-t', title: s.title }, s.title),
    h('span', { class: 'dim hide-n' }, (s.ownerName ? 'shared by ' + s.ownerName + ' · ' : '') + 'updated ' + ago(s.publishedAt)),
    r.as === 'owner' ? h('span', { class: 'pill' }, 'your share') : '',
    h('button', { class: 'btn sm', title: 'Save this as a file', onclick: e => { const t = S.tabs.get(focusTile()?.active) || tabFor(data.root.view, data.root.ref); exportMenuFor(t, e.currentTarget); } }, 'Export ▾'),
    me && ['interact', 'admin', 'owner'].includes(me.level) ? openMyRelay() : '');
  const root = data.root || {};
  if (!root.view || !S.objs.has(root.ref) || !openTab(root.view, root.ref)) viewerMessage('This share is empty', 'Its ' + (root.view || 'content') + ' could not be shown.');
  renderSidebar(); renderSidebarList(); updateStatus();
  window.__relay = { S, AG, ST, SHARED, ready: true, shared: true };
}
async function loadShared(slop, link, s) {
  const pieces = new Array(s.chunks);
  let next = 0;
  const worker = async () => { while (next < s.chunks) { const n = next++; pieces[n] = (await slop.call('share.chunk', { id: link.id, key: link.key || undefined, n, v: s.v })).s; } };
  await Promise.all(Array.from({ length: Math.min(4, s.chunks) }, worker));
  return JSON.parse(pieces.join(''));
}

// A visitor who may open Relay but not use it: what is shared with them.
async function bootLanding(me, slop) {
  readOnlyMode('Relay is not available to you here.');
  const signedIn = me && me.id && !me.guest && me.audience !== 'guest';
  const col = h('div', { class: 'land' }, h('h2', null, 'Relay'),
    h('p', { class: 'dim' }, 'People share chats, apps, docs and widgets from Relay with a link. Open the link you were given' + (signedIn ? ', or one shared with you below.' : '.')));
  if (!signedIn) col.append(h('p', null, 'Signed in, you also see what was shared with you by name.'), h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => slop?.signIn() }, 'Sign in')));
  else {
    col.append(h('p', { class: 'note' }, 'You can open what is shared with you; using Relay yourself needs an admin of this server to let you in.'));
    const list = h('div', { class: 'shd-l' }, h('div', { class: 'note' }, 'Loading what is shared with you…'));
    col.append(h('div', { class: 'shd-k' }, 'Shared with you'), list);
    slop?.call('share.withMe').then(r => list.replaceChildren(...(r.shares.length ? r.shares.map(sharedRow) : [h('div', { class: 'note' }, 'Nothing has been shared with you by name.')])),
      e => list.replaceChildren(h('div', { class: 'note' }, 'Could not list them: ' + (e.code || e.message))));
  }
  LANDING = col;
  showOnly('landing');
  window.__relay = { S, AG, ST, ready: true, landing: true };
}
