/* ---------- stand-ins: Relay without its store, agent, tools or sharing ----------
 * Loaded after core, ui, chat, views and images (and export) wherever Relay's
 * renderers run read-only without a workspace: an exported file (with
 * viewer.js, SLOP3-047) and relay-share, the viewer of Relay's shares
 * (SLOP3-049). It stands in for the names the renderers use from store.js,
 * agent.js, tools.js and share.js; test/viewer.test.js keeps the list
 * complete. DATA is the embedded bundle of an exported file (viewer.js sets
 * it), or null. */
READONLY = true;
let DATA = null;
const noop = () => {};
const resolved = () => Promise.resolve();

// sharing (share.js) is Relay's own: a read-only copy shares nothing
const shareOf = () => null;
const shareable = () => false;
function openShareDialog() {}
const ST = {
  ok: false, loading: false, timers: new Map(),
  path: (...p) => p.join('/'),
  save: resolved, remove: resolved, soon: noop, flushSoon: noop,
  saveChat: resolved, saveMsg: resolved, saveMsgSoon: noop, saveObj: resolved, saveObjSoon: noop, saveCode: resolved,
  saveWorkspaceSoon: noop, uploadImage: resolved,
  loadMsgs: resolved,                                // every chat of a bundle arrives loaded
  loadCode(a, i) {                                   // every version's code is in the bundle
    const v = a.versions[i];
    if (!v) return Promise.resolve('');
    if (typeof v.code !== 'string') v.code = DATA?.code?.[a.id + '.' + (i + 1)] ?? '';
    return Promise.resolve(v.code);
  },
};
const AG = { agent: null, available: false, reason: 'This is a read-only copy: it does not talk to a model.',
  limits: { models: [] }, sessions: new Map(), runs: new Map(), MAX_IDLE: 0, budget: { proto: '', runs: 0, kids: 0, idle: 0 } };
const readOnlyNote = () => toast(AG.reason, true);
function sendUser() { readOnlyNote(); }
const regenerate = readOnlyNote;
const runStarter = readOnlyNote;
const runStarterSomewhere = readOnlyNote;
const stopChat = noop;
const logEv = noop;

// ⌘K, Ctrl+\ and Escape, and the sidebar on a narrow screen, as boot.js sets them up in Relay
function viewerKeys() {
  addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); $('.scrim') ? $('.scrim').remove() : openPalette(); }
    else if (mod && e.key === '\\') { e.preventDefault(); setSidebar(!S.sidebar); }
    else if (e.key === 'Escape') closeMenu();
  });
  let wasNarrow = narrow();
  addEventListener('resize', () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); if (wasNarrow) setSidebar(false); renderDock(); } });
  dockEl.addEventListener('pointerdown', () => { if (narrow() && S.sidebar) setSidebar(false); });
}
