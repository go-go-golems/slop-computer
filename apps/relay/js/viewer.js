/* ---------- viewer: a Relay export, read-only (SLOP3-047) ----------
 * An exported HTML file carries core, ui, chat, views and images, then
 * standins.js and this file instead of export, store, agent, tools, sharing
 * and boot. This file stands in for export.js, reads the embedded JSON (the
 * database's document shapes) into DATA, and shows the exported tile.
 * Relay itself never runs it: export.js fetches it as text. */
DATA = JSON.parse(document.getElementById('relay-data').textContent);
AG.reason = 'This is an exported copy: it does not talk to a model.';
AG.limits.models = DATA.models || [];

/* ----- stand-ins for export.js (test/viewer.test.js keeps the list complete) ----- */
let EXPORTING = false;
const EXPORTS = {};
function exportMenuFor() {}
function tabMenu(t, tile) {
  const items = [];
  if (tile && !tile.virtual && tile.tabs.length > 1) items.push({ label: 'Move to a new tile on the right', on: () => placeTab(t.key, tile, 'r') }, { label: 'Move to a new tile below', on: () => placeTab(t.key, tile, 'b') });
  items.push({ label: 'Close', on: () => closeTab(t.key) });
  return items;
}

/* ----- boot ----- */
function viewerBoot() {
  restoreBundle(DATA);
  initHeader();
  S.sidebar = false; $('#sb').classList.add('off'); renderSidebar();
  on('objs', renderSidebarList); on('focus', renderSidebarList);
  viewerKeys();
  const root = DATA.root || {};
  if (!root.view || (root.ref && !S.objs.has(root.ref)) || !openTab(root.view, root.ref || null)) { S.tree = null; renderDock(); }
  renderSidebarList(); updateStatus();
  window.__relay = { S, AG, ST, DATA, ready: true, viewer: true };   // for the browser tests
}
viewerBoot();
