/* ---------- boot: capabilities, the saved workspace, the default layout ---------- */
function restoreWorkspace(data) {
  let seq = data.workspace?.seq || 0;
  const idNum = id => { const m = /^[a-zA-Z]+([0-9a-z]+)$/.exec(id || ''); return m ? parseInt(m[1], 36) || 0 : 0; };
  for (const d of data.chats) {
    seq = Math.max(seq, idNum(d.id));
    S.objs.set(d.id, { id: d.id, type: 'chat', title: d.title || 'Chat', msgs: [], events: [], queue: [], attach: [], run: null, parent: d.parent || null,
      created: d.created || Date.now(), updated: d.updated, t0: now(), model: d.model || 'balanced', mode: d.mode || 'auto',
      // before per-model levels a chat had thinking on (auto) or off (low effort)
      level: typeof d.level === 'string' ? d.level : d.thinking === false ? 'low' : '',
      auto: !!d.auto, branch: d.branch || 0, branchSeq: d.branchSeq || 0, count: d.count || 0, last: d.last || '', persisted: true, loaded: false });
  }
  for (const d of data.objs) {
    seq = Math.max(seq, idNum(d.id));
    const o = structuredClone(d);
    if (o.type === 'image') { if (!o.asset) continue; o.src = '/_blob/' + o.asset; }
    if (o.type === 'artifact') o.versions = (o.versions || []).map(v => ({ ...v }));
    if (o.type === 'widget') { o.state ||= {}; o.location = 'inline'; }
    S.objs.set(o.id, o);
  }
  S.seq = Math.max(S.seq, seq);
  const ws = data.workspace;
  if (ws?.tree && Array.isArray(ws.tabs)) {
    for (const t of ws.tabs) S.tabs.set(t.key, { key: t.key, view: t.view, ref: t.ref ?? null });
    S.tree = ws.tree; S.focus = ws.focus;
    for (const t of ws.tabs) {
      const gone = t.ref && !S.objs.has(t.ref);
      if (gone || !VIEWS[t.view]) { removeTabFromTree(t.key); S.tabs.delete(t.key); }
    }
    for (const t of S.tabs.values()) if (t.view === 'widget') { const w = S.objs.get(t.ref); if (w) w.location = 'tile'; }
    if (S.tree && !allTiles().length) S.tree = null;
    if (S.focus && !tileById(S.focus)) S.focus = allTiles()[0]?.id || null;
  }
}
function defaultLayout() {
  const c = mkChat();
  const left = mkTile([tabFor('chat', c.id).key]);
  S.tree = narrow() ? left : mkSplit('row', [left, mkSplit('col', [mkTile([tabFor('starters').key, tabFor('library').key]), mkTile([tabFor('inspector').key])], [1.4, 1])], [1.25, 1]);
  S.focus = left.id;
}

async function boot() {
  initHeader(); setSidebar(S.sidebar); renderSidebar();
  on('objs', renderSidebarList); on('focus', renderSidebarList);
  on('dock', () => ST.saveWorkspaceSoon());
  on('model', renderSidebarList);
  setInterval(() => { for (const p of S.live) bump(p); }, 250);
  addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); $('.scrim') ? $('.scrim').remove() : openPalette(); }
    else if (mod && e.key === '\\') { e.preventDefault(); setSidebar(!S.sidebar); }
    else if (e.key === 'Escape') closeMenu();
  });
  let wasNarrow = narrow();
  addEventListener('resize', () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); if (wasNarrow) setSidebar(false); renderDock(); } });
  dockEl.addEventListener('pointerdown', () => { if (narrow() && S.sidebar) setSidebar(false); });
  addEventListener('pagehide', () => { for (const [k, t] of ST.timers) { clearTimeout(t); } });

  setTimeout(downloadsNs, 1500);
  // a share link (#share=…) opens that share read-only (SLOP3-048); a link
  // pasted into an open Relay reloads into it
  addEventListener('hashchange', () => {
    const l = RelayCore.parseShareHash(location.hash);
    if (l && !SHARE.settingHash && (!SHARED || SHARED.share.id !== l.id)) location.reload();
    SHARE.settingHash = false;
  });
  const link = RelayCore.parseShareHash(location.hash);
  if (link) return bootShared(link);
  const [db, user, assets, agent, slop] = await Promise.all(['db', 'user', 'assets', 'agent', 'slop'].map(n => claude.use(n)));
  // someone who may open Relay but not use it (sharing lets guests in): what is shared with them
  const me = user ? await user.me().catch(() => null) : null;
  if (me && me.id && me.level && !['interact', 'admin', 'owner'].includes(me.level)) return bootLanding(me, slop);
  ST.loading = true;
  try {
    if (await ST.init({ db, user, assets })) restoreWorkspace(await ST.loadAll());
    else toast('Your work is not saved here: this view has no storage.', true);
  } catch (e) { console.error(e); toast('Could not load your workspace: ' + (e.code || e.message), true); }
  await initAgent(agent);
  if (!S.tree) defaultLayout();
  ST.loading = false;
  renderDock(); renderSidebarList(); updateStatus();
  await initSharing(slop, user);
  // the ⤴ marks and the chat bar's Share button change when something starts or stops being shared
  let shared = [...SHARE.byRef.keys()].sort().join();
  on('shares', () => { const now_ = [...SHARE.byRef.keys()].sort().join(); if (now_ !== shared) { shared = now_; renderDock(); } });
  if (shared) renderDock();
  window.__relay = { S, AG, ST, SHARE, ready: true };   // for the browser tests
}
boot();
