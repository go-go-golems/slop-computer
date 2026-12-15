/* ---------- relay-share's boot (SLOP3-049) ----------
 * A link's #share=… opens that share read-only (shareview.js, bootShared);
 * without one, the visitor sees what is shared with them (bootLanding).
 * The renderers are Relay's; standins.js stands in for its workspace. */
function boot() {
  initHeader();
  S.sidebar = false; $('#sb').classList.add('off'); renderSidebar();
  on('objs', renderSidebarList); on('focus', renderSidebarList);
  viewerKeys();
  setTimeout(downloadsNs, 1500);
  // a link to another share pasted into the address bar opens it
  addEventListener('hashchange', () => {
    const l = RelayCore.parseShareHash(location.hash);
    if (l && l.id !== OPENING) location.reload();
  });
  const link = RelayCore.parseShareHash(location.hash);
  if (link) return bootShared(link);
  return (async () => {
    const [slop, user] = await Promise.all([claude.use('slop'), claude.use('user')]);
    const me = user ? await user.me().catch(() => null) : null;
    return bootLanding(me, slop);
  })();
}
boot();
