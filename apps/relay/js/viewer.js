/* ---------- viewer: a Relay export, read-only (SLOP3-047) ----------
 * An exported HTML file carries core, ui, chat, views and images, then this
 * file instead of store, agent, tools, export and boot. It stands in for the
 * names the renderers use from those files, rebuilds the exported objects from
 * the embedded JSON (the database's document shapes), and shows the exported
 * tile. Relay itself never runs this file: export.js fetches it as text. */
READONLY = true;
const DATA = JSON.parse(document.getElementById('relay-data').textContent);
const noop = () => {};
const resolved = () => Promise.resolve();

/* ----- stand-ins (design 6.2; test/viewer.test.js keeps the list complete) ----- */
let EXPORTING = false;
const EXPORTS = {};
function exportMenuFor() {}
// sharing (share.js) is not in an exported file
const shareOf = () => null;
const shareable = () => false;
function openShareDialog() {}
function tabMenu(t, tile) {
  const items = [];
  if (tile && !tile.virtual && tile.tabs.length > 1) items.push({ label: 'Move to a new tile on the right', on: () => placeTab(t.key, tile, 'r') }, { label: 'Move to a new tile below', on: () => placeTab(t.key, tile, 'b') });
  items.push({ label: 'Close', on: () => closeTab(t.key) });
  return items;
}
const ST = {
  ok: false, loading: false, timers: new Map(),
  path: (...p) => p.join('/'),
  save: resolved, remove: resolved, soon: noop, flushSoon: noop,
  saveChat: resolved, saveMsg: resolved, saveMsgSoon: noop, saveObj: resolved, saveObjSoon: noop, saveCode: resolved,
  saveWorkspaceSoon: noop, uploadImage: resolved,
  loadMsgs: resolved,                                // every exported chat arrives loaded
  loadCode(a, i) {                                   // every version's code is in the file
    const v = a.versions[i];
    if (!v) return Promise.resolve('');
    if (typeof v.code !== 'string') v.code = DATA.code?.[a.id + '.' + (i + 1)] ?? '';
    return Promise.resolve(v.code);
  },
};
const AG = { agent: null, available: false, reason: 'This is an exported copy: it does not talk to a model.',
  limits: { models: DATA.models || [] }, sessions: new Map(), runs: new Map(), MAX_IDLE: 0, budget: { proto: '', runs: 0, kids: 0, idle: 0 } };
const readOnlyNote = () => toast('This is an exported copy: it only shows what was exported', true);
function sendUser() { readOnlyNote(); }
const regenerate = readOnlyNote;
const runStarter = readOnlyNote;
const runStarterSomewhere = readOnlyNote;
const stopChat = noop;
const logEv = noop;

/* ----- the exported objects: restoreBundle (ui.js) ----- */

/* ----- boot ----- */
function viewerBoot() {
  restoreBundle(DATA);
  initHeader();
  S.sidebar = false; $('#sb').classList.add('off'); renderSidebar();
  on('objs', renderSidebarList); on('focus', renderSidebarList);
  addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); $('.scrim') ? $('.scrim').remove() : openPalette(); }
    else if (mod && e.key === '\\') { e.preventDefault(); setSidebar(!S.sidebar); }
    else if (e.key === 'Escape') closeMenu();
  });
  let wasNarrow = narrow();
  addEventListener('resize', () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); if (wasNarrow) setSidebar(false); renderDock(); } });
  dockEl.addEventListener('pointerdown', () => { if (narrow() && S.sidebar) setSidebar(false); });
  const root = DATA.root || {};
  if (!root.view || (root.ref && !S.objs.has(root.ref)) || !openTab(root.view, root.ref || null)) { S.tree = null; renderDock(); }
  renderSidebarList(); updateStatus();
  window.__relay = { S, AG, ST, DATA, ready: true, viewer: true };   // for the browser tests
}
viewerBoot();
