/* ---------- sharing, the viewer's side (SLOP3-048; SLOP3-049) ----------
 * bootShared: a link's #share=… opens one share read-only. bootLanding: a
 * visitor without a link (or who may open Relay but not use it) sees what
 * is shared with them. Relay runs this file with its workspace; relay-share
 * runs it with standins.js, and its actor forwards share.open, share.chunk
 * and share.withMe to Relay's. */
const ago = ms => { if (!ms) return 'never'; const s = Math.max(0, (Date.now() - ms) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const until = ms => { const d = (ms - Date.now()) / 86400e3; return d < 1 ? 'in ' + Math.max(1, Math.round(d * 24)) + ' h' : 'in ' + Math.round(d) + ' d'; };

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
let OPENING = null;  // the id of the share this page opens: a hash naming another reloads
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
VIEWNAME.notice = 'Shared'; VIEWNAME.landing = 'Relay';
GLYPH.notice = '⤴'; GLYPH.landing = '▦';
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
// Relay itself, or relay-share (SLOP3-049), which runs this file with
// standins.js: its ST has no init.
const inRelay = () => typeof ST.init === 'function';
const openMyRelay = () => h('button', { class: 'btn', onclick: () => { location.replace(location.href.split('#')[0] + '#'); location.reload(); } }, 'Open my Relay');

async function bootShared(link) {
  OPENING = link.id;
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
    inRelay() && me && ['interact', 'admin', 'owner'].includes(me.level) ? openMyRelay() : '');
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
    if (inRelay()) col.append(h('p', { class: 'note' }, 'You can open what is shared with you; using Relay yourself needs an admin of this server to let you in.'));
    const list = h('div', { class: 'shd-l' }, h('div', { class: 'note' }, 'Loading what is shared with you…'));
    col.append(h('div', { class: 'shd-k' }, 'Shared with you'), list);
    slop?.call('share.withMe').then(r => list.replaceChildren(...(r.shares.length ? r.shares.map(sharedRow) : [h('div', { class: 'note' }, 'Nothing has been shared with you by name.')])),
      e => list.replaceChildren(h('div', { class: 'note' }, 'Could not list them: ' + (e.code || e.message))));
  }
  LANDING = col;
  showOnly('landing');
  window.__relay = { S, AG, ST, ready: true, landing: true };
}
