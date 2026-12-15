/* ---------- utilities ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
const now = () => performance.now();
function h(tag, a, ...kids) {
  const el = document.createElement(tag);
  if (a) for (const k in a) {
    const v = a[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  return el;
}
const fmtMs = ms => ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + ' s';
const fmtUsd = (v, d = 0) => '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const clock = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const store = {
  get(k, d) { try { const v = localStorage.getItem('relay.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('relay.' + k, JSON.stringify(v)); } catch {} }
};

/* ---------- state and bus ---------- */
// true in an exported file (viewer.js, SLOP3-047): a read-only Relay that
// shows what it carries and changes nothing.
let READONLY = false;
const S = { objs: new Map(), tabs: new Map(), tree: null, focus: null, seq: 0, sidebar: store.get('sidebar', innerWidth >= 720), live: new Set(), justDragged: false };
const uid = p => p + (++S.seq).toString(36);
const subs = new Map();
function on(topic, fn) { if (!subs.has(topic)) subs.set(topic, new Set()); subs.get(topic).add(fn); return () => subs.get(topic)?.delete(fn); }
function emit(topic, d) { const s = subs.get(topic); if (s) for (const f of [...s]) { try { f(d); } catch (e) { console.error(e); } } }
const dirty = new Set(); let rafId = 0;
function touch(id) { dirty.add(id); if (!rafId) rafId = requestAnimationFrame(flush); }
function flush() { rafId = 0; const ids = [...dirty]; dirty.clear(); for (const id of ids) emit('obj:' + id, id); emit('any', ids); }
function bump(p) { if (!p) return; p.v = (p.v || 0) + 1; if (p._c) touch(p._c); }

/* ---------- objects ---------- */
function mkChat(title, o = {}) {
  const c = { id: uid('c'), type: 'chat', title: title || 'New chat', msgs: [], events: [], queue: [], attach: [], run: null, parent: o.parent || null, created: Date.now(), t0: now(), model: 'balanced', mode: 'auto', level: '', auto: !title };
  S.objs.set(c.id, c); emit('objs'); return c;
}
function objTitle(o) { return o?.title || '…'; }
const GLYPH = { chat: '○', artifact: '▢', doc: '¶', widget: '◇', image: '▣', library: '▦', inspector: '≡', starters: '▸' };
const VIEWNAME = { library: 'Library', inspector: 'Events', starters: 'Starters' };

/* ---------- tabs and views ---------- */
const VIEWS = {};
const mounted = new Map();
function tabFor(view, ref = null) {
  for (const t of S.tabs.values()) if (t.view === view && t.ref === ref) return t;
  const t = { key: uid('t'), view, ref };
  S.tabs.set(t.key, t); return t;
}
function tabTitle(t) {
  if (t.view === 'inspector') return 'Events' + (t.ref ? ' · ' + objTitle(S.objs.get(t.ref)) : '');
  return t.ref ? objTitle(S.objs.get(t.ref)) : VIEWNAME[t.view];
}
function mountTab(t) {
  let m = mounted.get(t.key);
  if (!m) { m = VIEWS[t.view](t); mounted.set(t.key, m); }
  return m;
}
function closeTab(key) {
  const t = S.tabs.get(key); if (!t) return;
  removeTabFromTree(key);
  const m = mounted.get(key); if (m) { m.destroy?.(); mounted.delete(key); }
  S.tabs.delete(key);
  if (t.view === 'widget') { const w = S.objs.get(t.ref); if (w) { w.location = 'inline'; w.part && bump(w.part); } }
  renderDock();
}

/* ---------- dock tree ---------- */
const mkTile = (tabs, active) => ({ k: 'tile', id: uid('L'), tabs: [...tabs], active: active || tabs[0] });
const mkSplit = (dir, kids, sizes) => ({ k: 'split', dir, kids, sizes: sizes || kids.map(() => 1) });
function allTiles(n = S.tree, out = []) { if (!n) return out; if (n.k === 'tile') out.push(n); else n.kids.forEach(k => allTiles(k, out)); return out; }
function treeTabs() { return allTiles().flatMap(t => t.tabs); }
function tileOfTab(key) { return allTiles().find(t => t.tabs.includes(key)); }
function tileById(id) { return allTiles().find(t => t.id === id); }
function parentOf(node, n = S.tree) {
  if (!n || n.k === 'tile') return null;
  if (n.kids.includes(node)) return n;
  for (const k of n.kids) { const p = parentOf(node, k); if (p) return p; }
  return null;
}
function replaceNode(old, nw) {
  if (S.tree === old) { S.tree = nw; return; }
  const p = parentOf(old); if (p) p.kids[p.kids.indexOf(old)] = nw;
}
function norm(n) {
  if (!n || n.k === 'tile') return n && n.tabs.length ? n : null;
  const kids = [], sizes = [];
  n.kids.forEach((k, i) => {
    const c = norm(k); if (!c) return;
    if (c.k === 'split' && c.dir === n.dir) {
      const tot = c.sizes.reduce((a, b) => a + b, 0);
      c.kids.forEach((cc, j) => { kids.push(cc); sizes.push(n.sizes[i] * c.sizes[j] / tot); });
    } else { kids.push(c); sizes.push(n.sizes[i]); }
  });
  if (!kids.length) return null;
  if (kids.length === 1) return kids[0];
  n.kids = kids; n.sizes = sizes; return n;
}
function removeTabFromTree(key) {
  const tl = tileOfTab(key); if (!tl) return;
  tl.tabs = tl.tabs.filter(k => k !== key);
  if (tl.active === key) tl.active = tl.tabs[tl.tabs.length - 1];
  S.tree = norm(S.tree);
}
function splitBeside(target, nt, zone) {
  const dir = zone === 'l' || zone === 'r' ? 'row' : 'col';
  const before = zone === 'l' || zone === 't';
  const p = parentOf(target);
  if (p && p.dir === dir) {
    const i = p.kids.indexOf(target), half = p.sizes[i] / 2;
    p.sizes[i] = half; p.kids.splice(before ? i : i + 1, 0, nt); p.sizes.splice(before ? i : i + 1, 0, half);
  } else replaceNode(target, mkSplit(dir, before ? [nt, target] : [target, nt]));
}
function placeTab(key, target, zone = 'c', index) {
  const src = tileOfTab(key);
  if (src === target && zone !== 'c' && target.tabs.length === 1) return;
  if (src === target && zone === 'c' && index != null && index > target.tabs.indexOf(key)) index--;
  if (src) { src.tabs = src.tabs.filter(k => k !== key); if (src.active === key) src.active = src.tabs[src.tabs.length - 1]; }
  if (zone === 'c') {
    const i = index == null ? target.tabs.length : Math.min(index, target.tabs.length);
    target.tabs.splice(i, 0, key); target.active = key; S.focus = target.id;
  } else { const nt = mkTile([key]); splitBeside(target, nt, zone); S.focus = nt.id; }
  S.tree = norm(S.tree);
  renderDock();
}
function focusTile() { return tileById(S.focus) || allTiles()[0]; }
function openTab(view, ref = null, o = {}) {
  if (ref && !S.objs.has(ref)) { toast(READONLY ? 'That is not included in this export' : 'That is no longer in the workspace', true); return null; }
  const t = tabFor(view, ref);
  const has = tileOfTab(t.key);
  if (has) { has.active = t.key; S.focus = has.id; renderDock(); return t; }
  if (!S.tree) { S.tree = mkTile([t.key]); S.focus = S.tree.id; }
  else if (narrow() || !o.side) { const f = focusTile(); f.tabs.push(t.key); f.active = t.key; S.focus = f.id; }
  else {
    const f = o.from ? tileOfTab(o.from) || focusTile() : focusTile();
    const tiles = allTiles().filter(x => x !== f);
    const work = tiles.find(x => x.tabs.some(k => ['artifact', 'doc', 'widget'].includes(S.tabs.get(k)?.view)));
    const target = work || tiles.find(x => !x.tabs.some(k => S.tabs.get(k)?.view === 'chat')) || null;
    if (target) { target.tabs.push(t.key); target.active = t.key; if (!o.keepFocus) S.focus = target.id; }
    else { const nt = mkTile([t.key]); splitBeside(f, nt, 'r'); if (!o.keepFocus) S.focus = nt.id; }
  }
  renderDock(); return t;
}
const narrow = () => innerWidth < 720;

/* ---------- dock rendering ---------- */
const dockEl = $('#dock');
function saveScroll(el) { el._scr = $$('.sc', el).map(s => [s, s.scrollTop, s.scrollLeft]); }
function restoreScroll(el) { (el._scr || []).forEach(([s, t, l]) => { s.scrollTop = t; s.scrollLeft = l; }); }
function renderDock() {
  for (const m of mounted.values()) if (m.el.isConnected) saveScroll(m.el);
  dockEl.textContent = '';
  if (!S.tree) { dockEl.append(emptyDock()); emit('dock'); return; }
  if (!tileById(S.focus)) S.focus = allTiles()[0].id;
  if (narrow()) {
    const keys = treeTabs(); const f = focusTile();
    const virt = { k: 'tile', id: 'narrow', tabs: keys, active: f.active, virtual: true };
    dockEl.append(renderTile(virt));
  } else dockEl.append(renderNode(S.tree));
  for (const m of mounted.values()) if (m.el.isConnected) { restoreScroll(m.el); m.shown?.(); }
  emit('dock');
}
function emptyDock() {
  return h('div', { class: 'emptyd' },
    h('b', { style: { color: 'var(--ink)', fontSize: '15px' } }, 'Nothing open'),
    READONLY ? 'Open something from the library.' : 'Start a chat, or drag a starter or library item here.',
    h('div', { class: 'row' },
      !READONLY && h('button', { class: 'btn pri', onclick: () => newChat() }, 'New chat'),
      !READONLY && h('button', { class: 'btn', onclick: () => openTab('starters') }, 'Starters'),
      h('button', { class: 'btn', onclick: () => openTab('library') }, 'Library')));
}
function renderNode(n) {
  if (n.k === 'tile') return renderTile(n);
  const el = h('div', { class: 'split ' + (n.dir === 'row' ? 'sx' : 'sy') });
  n.kids.forEach((k, i) => {
    if (i) el.append(gutter(n, i, el));
    const w = renderNode(k); w.style.flex = `${n.sizes[i]} 1 0`; el.append(w);
  });
  return el;
}
function renderTile(n) {
  const el = h('section', { class: 'tile' + (S.focus === n.id || n.virtual ? ' focus' : ''), 'data-tile': n.id });
  el._node = n;
  const strip = h('div', { class: 'strip', role: 'tablist' });
  for (const key of n.tabs) {
    const t = S.tabs.get(key); if (!t) continue;
    const busy = t.view === 'chat' && S.objs.get(t.ref)?.run;
    const tab = h('div', { class: 'tab' + (n.active === key ? ' on' : '') + (busy ? ' busy' : ''), 'data-key': key, role: 'tab', tabindex: 0, title: tabTitle(t) + ' · drag to move' },
      h('span', { class: 'g' }, GLYPH[t.view]), h('span', { class: 'tl' }, tabTitle(t)), shareOf(t.ref) ? h('span', { class: 'shm', title: 'Shared' }, '⤴') : '',
      h('button', { class: 'x', title: 'Close', 'aria-label': 'Close tab', onpointerdown: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); closeTab(key); } }, '×'));
    tab.addEventListener('pointerdown', e => startDrag(e, { kind: 'tab', key }, GLYPH[t.view] + ' ' + tabTitle(t)));
    const act = () => { if (S.justDragged) return; const real = n.virtual ? tileOfTab(key) : n; if (real) { real.active = key; S.focus = real.id; } renderDock(); };
    tab.addEventListener('click', act);
    tab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); openMenu(tab, tabMenu(t, n.virtual ? tileOfTab(key) : n)); } });
    tab.addEventListener('contextmenu', e => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, tabMenu(t, n.virtual ? tileOfTab(key) : n)); });
    strip.append(tab);
  }
  strip.append(h('button', { class: 'plus', title: 'Open a view in this tile', 'aria-label': 'Open a view', onclick: e => openMenu(e.currentTarget, plusItems(n)) }, '+'),
    h('button', { class: 'plus more', title: 'Export this tab, move or close it (or right-click a tab)', 'aria-label': 'Export and tab actions', onclick: e => { const at = S.tabs.get(n.active); if (at) openMenu(e.currentTarget, tabMenu(at, n.virtual ? tileOfTab(at.key) : n)); } }, '⋯'));
  const body = h('div', { class: 'tbody' });
  const t = S.tabs.get(n.active); if (t) body.append(mountTab(t).el);
  el.append(strip, body);
  strip.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && strip.scrollWidth > strip.clientWidth) { strip.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  requestAnimationFrame(() => { const on = strip.querySelector('.tab.on'); if (on && (on.offsetLeft < strip.scrollLeft || on.offsetLeft + on.offsetWidth > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = on.offsetLeft - 24; });
  el.addEventListener('pointerdown', () => { const real = n.virtual ? focusTile() : n; if (S.focus !== real.id) { S.focus = real.id; markFocus(); emit('focus'); } }, true);
  return el;
}
function markFocus() { $$('.tile', dockEl).forEach(el => el.classList.toggle('focus', el._node.id === S.focus || el._node.virtual)); }
function plusItems(n) {
  const real = n.virtual ? focusTile() : n;
  const here = (view, ref) => () => { const t = tabFor(view, ref); if (tileOfTab(t.key)) placeTab(t.key, real, 'c'); else { real.tabs.push(t.key); real.active = t.key; S.focus = real.id; renderDock(); } };
  const items = READONLY ? [{ label: 'Library', sub: 'everything in this export', on: here('library') }] : [
    { label: 'New chat', sub: 'an empty transcript', on: () => { const c = mkChat(); here('chat', c.id)(); } },
    { label: 'Starters', sub: 'prompts that show what Relay can do', on: here('starters') },
    { label: 'Library', sub: 'everything made in this session', on: here('library') },
    { label: 'Events', sub: 'raw stream of the focused chat', on: here('inspector') }];
  const objs = [...S.objs.values()].filter(o => o.type !== 'chat' || !o.parent).slice(READONLY ? -40 : -8).reverse();
  if (objs.length) items.push('sep', { group: 'Open here' }, ...objs.map(o => ({ label: GLYPH[o.type] + ' ' + o.title, sub: o.type, on: here(o.type, o.id) })));
  return items;
}
function gutter(n, i, splitEl) {
  const g = h('div', { class: 'gut', role: 'separator' });
  g.addEventListener('pointerdown', e => {
    e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add('on');
    const rect = splitEl.getBoundingClientRect(), horiz = n.dir === 'row';
    const total = n.sizes.reduce((a, b) => a + b, 0), px = horiz ? rect.width : rect.height;
    const a = i - 1, b = i, start = horiz ? e.clientX : e.clientY, sa = n.sizes[a], sb = n.sizes[b];
    const kidsEls = [...splitEl.children].filter(c => !c.classList.contains('gut'));
    const min = total * 140 / px;
    const move = ev => {
      const d = ((horiz ? ev.clientX : ev.clientY) - start) / px * total;
      let na = sa + d, nb = sb - d;
      if (na < min) { nb -= min - na; na = min; }
      if (nb < min) { na -= min - nb; nb = min; }
      n.sizes[a] = na; n.sizes[b] = nb;
      kidsEls[a].style.flex = `${na} 1 0`; kidsEls[b].style.flex = `${nb} 1 0`;
    };
    const up = () => { g.classList.remove('on'); g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); emit('resize'); };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  });
  g.addEventListener('dblclick', () => { n.sizes = n.sizes.map(() => 1); renderDock(); });
  return g;
}

/* ---------- drag and drop ---------- */
let drag = null;
function startDrag(e, payload, label) {
  if (e.button !== 0 || e.target.closest('input,select,textarea')) return;
  if (e.pointerType === 'mouse') e.preventDefault();
  const x0 = e.clientX, y0 = e.clientY;
  const move = ev => {
    if (!drag) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      drag = { payload, ghost: h('div', { class: 'ghost' }, label), hint: h('div', { class: 'drop', hidden: true }) };
      document.body.append(drag.ghost, drag.hint); document.body.classList.add('dragging');
      getSelection()?.removeAllRanges();
    }
    ev.preventDefault();
    drag.ghost.style.transform = `translate(${ev.clientX + 12}px,${ev.clientY + 12}px)`;
    drag.target = dropTarget(ev.clientX, ev.clientY, payload);
    const r = drag.target?.rect;
    drag.hint.hidden = !r;
    if (r) Object.assign(drag.hint.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' });
  };
  const end = cancel => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cc); removeEventListener('keydown', key);
    if (!drag) return;
    const d = drag; drag = null;
    d.ghost.remove(); d.hint.remove(); document.body.classList.remove('dragging');
    S.justDragged = true; setTimeout(() => S.justDragged = false, 0);
    if (!cancel && d.target) doDrop(d.payload, d.target);
  };
  const up = () => end(false), cc = () => end(true);
  const key = ev => { if (ev.key === 'Escape') end(true); };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cc); addEventListener('keydown', key);
}
function dropTarget(x, y, pl) {
  const el = document.elementFromPoint(x, y); if (!el) return null;
  const comp = pl?.view === 'image' && el.closest('.comp');
  if (comp) { const r = comp.getBoundingClientRect(); return { comp: comp.dataset.chat, rect: [r.left, r.top, r.width, r.height] }; }
  const tileEl = el.closest('.tile');
  if (!tileEl) {
    if (el.closest('#dock')) { const r = dockEl.getBoundingClientRect(); return { empty: true, rect: [r.left, r.top, r.width, r.height] }; }
    return null;
  }
  const node = tileEl._node.virtual ? focusTile() : tileEl._node;
  const r = tileEl.getBoundingClientRect();
  if (el.closest('.strip')) {
    const tabEl = el.closest('.tab'); let index = node.tabs.length;
    if (tabEl) { const i = node.tabs.indexOf(tabEl.dataset.key), tr = tabEl.getBoundingClientRect(); index = x < tr.left + tr.width / 2 ? i : i + 1; }
    const sr = el.closest('.strip').getBoundingClientRect();
    return { node, zone: 'c', index, rect: [sr.left, sr.top, sr.width, sr.height] };
  }
  if (narrow()) return { node, zone: 'c', rect: [r.left, r.top, r.width, r.height] };
  const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
  const m = Math.min(fx, 1 - fx, fy, 1 - fy);
  let zone = 'c';
  if (m < 0.24) zone = m === fx ? 'l' : m === 1 - fx ? 'r' : m === fy ? 't' : 'b';
  const R = { l: [r.left, r.top, r.width / 2, r.height], r: [r.left + r.width / 2, r.top, r.width / 2, r.height], t: [r.left, r.top, r.width, r.height / 2], b: [r.left, r.top + r.height / 2, r.width, r.height / 2], c: [r.left + 6, r.top + 6, r.width - 12, r.height - 12] };
  return { node, zone, rect: R[zone] };
}
function doDrop(p, tg) {
  if (tg.comp) { attachTo(tg.comp, p.ref); return; }
  let key;
  if (p.kind === 'tab') key = p.key;
  else if (p.kind === 'widget') { const w = S.objs.get(p.wid); if (!w) return; key = tabFor('widget', w.id).key; w.location = 'tile'; bump(w.part); toast('Widget moved to a tile. Close the tab to bring it back.'); }
  else if (p.kind === 'open') key = tabFor(p.view, p.ref).key;
  else if (p.kind === 'starter') { const c = mkChat(); key = tabFor('chat', c.id).key; setTimeout(() => runStarter(c, p.id), 60); }
  if (!key) return;
  if (tg.empty || !S.tree) { removeTabFromTree(key); S.tree = mkTile([key]); S.focus = S.tree.id; renderDock(); return; }
  placeTab(key, tg.node, tg.zone, tg.index);
}

/* ---------- menus and toasts ---------- */
let menuEl = null;
function closeMenu() { menuEl?.remove(); menuEl = null; }
function openMenu(anchor, items) {
  closeMenu();
  const m = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (it === 'sep') { m.append(h('hr')); continue; }
    if (it.group) { m.append(h('div', { class: 'gh' }, it.group)); continue; }
    m.append(h('button', { role: 'menuitem', onclick: () => { closeMenu(); it.on(); } }, h('span', null, it.label), it.sub && h('span', { class: 's' }, it.sub)));
  }
  placeMenu(m, anchor);
  m.querySelector('button')?.focus();
}
// Show a menu element next to its anchor, above it when there is no room below.
function placeMenu(m, anchor) {
  document.body.append(m); menuEl = m;
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, top: anchor.y, bottom: anchor.y }, mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - mw - 8)) + 'px';
  m.style.top = (r.bottom + mh + 4 > innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + 'px';
}
addEventListener('pointerdown', e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); });
function toast(msg, bad) {
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, msg);
  $('#toasts').append(t); setTimeout(() => t.remove(), 2600);
}
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); toast('Copied'); } catch { toast('Copy was blocked by the browser', true); }
}

/* ---------- header ---------- */
function seg(opts, val, set, cls = 'seg sm') {
  const el = h('div', { class: cls, role: 'group' });
  const draw = v => { el.textContent = ''; opts.forEach(([k, l]) => el.append(h('button', { type: 'button', class: k === v ? 'on' : '', 'aria-pressed': k === v ? 'true' : 'false', onclick: () => { set(k); draw(k); } }, l))); };
  draw(val); el.set = draw; return el;
}
function toggle(label, val, set) {
  const b = h('button', { type: 'button', class: 'tog' + (val ? ' on' : ''), 'aria-pressed': String(!!val) }, label);
  b.addEventListener('click', () => { val = !val; b.classList.toggle('on', val); b.setAttribute('aria-pressed', String(val)); set(val); });
  return b;
}
function initHeader() {
  $('#sbt').onclick = () => setSidebar(!S.sidebar);
  $('#lay').onclick = e => openMenu(e.currentTarget, LAYOUTS.map(l => ({ label: l.name, sub: l.sub, on: () => applyLayout(l.id) })));
  $('#pk').onclick = () => openPalette();
  on('any', updateStatus);
}
function updateStatus() {
  const n = [...S.objs.values()].filter(o => o.type === 'chat' && o.run).length;
  $('#st')?.classList.toggle('busy', n > 0);
  const stt = $('#stt'); if (stt) stt.textContent = n ? (n === 1 ? '1 stream' : n + ' streams') : 'idle';
  $$('.tab', dockEl).forEach(el => { const t = S.tabs.get(el.dataset.key); if (!t) return; el.classList.toggle('busy', t.view === 'chat' && !!S.objs.get(t.ref)?.run); const tl = $('.tl', el); const tt = tabTitle(t); if (tl.textContent !== tt) tl.textContent = tt; });
  $$('.it[data-obj]').forEach(el => el.classList.toggle('busy', !!S.objs.get(el.dataset.obj)?.run));
}
function setSidebar(v) { S.sidebar = v; store.set('sidebar', v); $('#sb').classList.toggle('off', !v); }

/* ---------- sidebar ---------- */
let sbFilter = '';
function renderSidebar() {
  const sb = $('#sb'); const keep = $('.sbl', sb)?.scrollTop || 0;
  sb.textContent = '';
  const f = h('input', { type: 'search', class: 'sbf', id: 'sb-filter', placeholder: READONLY ? 'Filter this export' : 'Filter chats, work and starters', value: sbFilter, 'aria-label': 'Filter the sidebar' });
  f.addEventListener('input', () => { sbFilter = f.value; renderSidebarList(); });
  sb.append(...(READONLY ? [] : [h('div', { class: 'sbtop' },
    h('button', { class: 'btn pri', onclick: () => newChat() }, '+ New chat'),
    h('button', { class: 'btn', onclick: () => openTab('starters', null, { side: true }) }, 'Starters'))]), f, h('div', { class: 'sbl' }));
  renderSidebarList(); $('.sbl', sb).scrollTop = keep;
}
function renderSidebarList() {
  const l = $('#sb .sbl'); if (!l) return; l.textContent = '';
  const q = sbFilter.trim().toLowerCase(), hit = s => !q || s.toLowerCase().includes(q);
  const objs = [...S.objs.values()];
  const chats = objs.filter(o => o.type === 'chat' && hit(o.title)).reverse();
  const work = objs.filter(o => o.type !== 'chat' && hit(o.title)).reverse();
  const focusRef = S.tabs.get(focusTile()?.active)?.ref;
  const item = (o, sub) => {
    const b = h('button', { class: 'it' + (o.id === focusRef ? ' on' : '') + (o.run ? ' busy' : ''), 'data-obj': o.id, title: 'Click to open, drag to place' },
      h('span', { class: 'g' }, GLYPH[o.type]), h('span', { class: 't' }, o.title), sub && h('span', { class: 's' }, sub));
    b.addEventListener('pointerdown', e => startDrag(e, { kind: 'open', view: o.type, ref: o.id }, GLYPH[o.type] + ' ' + o.title));
    b.addEventListener('click', () => { if (S.justDragged) return; openTab(o.type, o.id, { side: o.type !== 'chat' }); if (narrow()) setSidebar(false); });
    return b;
  };
  if (chats.length) { l.append(h('div', { class: 'gl' }, h('span', null, 'Chats'), h('span', null, String(chats.length)))); chats.forEach(c => l.append(item(c, c.parent ? 'subagent of ' + objTitle(S.objs.get(c.parent)) : lastLine(c)))); }
  if (work.length) { l.append(h('div', { class: 'gl' }, h('span', null, 'Your work'), h('span', null, String(work.length)))); work.forEach(o => l.append(item(o, o.type + (o.type === 'artifact' ? ' · v' + o.versions.length : o.type === 'doc' ? ' · rev ' + o.rev : o.type === 'image' ? ' · ' + o.w + '×' + o.h + ' · ' + o.source : o.location === 'tile' ? ' · in a tile' : '')))); }
  const groups = {};
  if (!READONLY) STARTERS.filter(s => !s.hidden && hit(s.title + ' ' + s.blurb + ' ' + s.id)).forEach(s => (groups[s.group] ||= []).push(s));
  for (const [g, list] of Object.entries(groups)) {
    l.append(h('div', { class: 'gl' }, h('span', null, g)));
    for (const s of list) {
      const b = h('button', { class: 'it', title: s.blurb + ' · click to send in a new chat, drag to open it in a new tile' }, h('span', { class: 'g' }, '▸'), h('span', { class: 't' }, s.title), h('span', { class: 's' }, s.blurb));
      b.addEventListener('pointerdown', e => startDrag(e, { kind: 'starter', id: s.id }, '▸ ' + s.title));
      b.addEventListener('click', () => { if (S.justDragged) return; runStarterSomewhere(s.id); if (narrow()) setSidebar(false); });
      l.append(b);
    }
  }
}
function lastLine(c) {
  const m = c.msgs[c.msgs.length - 1]; if (!m) return c.last || 'empty';
  const p = curParts(m).filter(p => p.t === 'text').pop();
  return (p?.md || '').replace(/[#*`>|_]/g, ' ').replace(/(^|\s)-{1,3}(?=\s|$)/g, ' ').replace(/\[\^\d+\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || m.status;
}

/* ---------- command palette ---------- */
function openPalette() {
  closeMenu(); $('.scrim')?.remove();
  const items = READONLY ? [
    { g: '▦', label: 'Open library', sub: 'view', on: () => openTab('library', null, { side: true }) },
    ...[...S.objs.values()].map(o => ({ g: GLYPH[o.type], label: o.title, sub: o.type, on: () => openTab(o.type, o.id, { side: o.type !== 'chat' }) }))] : [
    ...STARTERS.filter(s => !s.hidden).map(s => ({ g: '▸', label: 'Starter: ' + s.title, sub: s.group, on: () => runStarterSomewhere(s.id) })),
    { g: '○', label: 'New chat', sub: 'action', on: () => newChat() },
    { g: '▦', label: 'Open library', sub: 'view', on: () => openTab('library', null, { side: true }) },
    { g: '≡', label: 'Open events', sub: 'view', on: () => openTab('inspector', null, { side: true }) },
    { g: '▸', label: 'Open starters', sub: 'view', on: () => openTab('starters', null, { side: true }) },
    ...LAYOUTS.map(l => ({ g: '▦', label: 'Layout: ' + l.name, sub: 'layout', on: () => applyLayout(l.id) })),
    { g: '■', label: 'Stop every stream', sub: 'action', on: () => [...S.objs.values()].forEach(o => o.run && stopChat(o)) },
    { g: '⤴', label: 'Open shares', sub: 'view', on: () => openTab('shares', null, { side: true }) },
    ...treeTabs().map(k => S.tabs.get(k)).filter(t => shareable(t)).map(t => ({ g: '⤴', label: 'Share ' + tabTitle(t) + '…', sub: 'share', on: () => openShareDialog(t) })),
    ...treeTabs().flatMap(k => { const t = S.tabs.get(k); return t ? (EXPORTS[t.view]?.(t) || []).filter(x => x.ext !== '…').map(x => ({ g: '↓', label: `Export ${tabTitle(t)} as ${x.label}`, sub: '.' + x.ext, on: x.on })) : []; }),
    ...[...S.objs.values()].map(o => ({ g: GLYPH[o.type], label: o.title, sub: o.type, on: () => openTab(o.type, o.id, { side: o.type !== 'chat' }) }))];
  const inp = h('input', { type: 'text', id: 'pal-q', placeholder: 'Send a starter, open a view or a chat, change the layout', 'aria-label': 'Search commands' });
  const ls = h('div', { class: 'ls', role: 'listbox' });
  let sel = 0, shown = [];
  const draw = () => {
    const q = inp.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    shown = items.filter(it => q.every(w => (it.label + ' ' + it.sub).toLowerCase().includes(w))).slice(0, 60);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    ls.textContent = '';
    shown.forEach((it, i) => ls.append(h('button', { class: 'pi' + (i === sel ? ' on' : ''), role: 'option', onclick: () => run(i), onpointermove: () => { if (sel !== i) { sel = i; draw(); } } }, h('span', { class: 'g' }, it.g), h('span', null, it.label), h('span', { class: 's' }, it.sub))));
    if (!shown.length) ls.append(h('div', { class: 'pi' }, '', h('span', { class: 'dim' }, 'Nothing matches. Esc closes.')));
    ls.children[sel]?.scrollIntoView({ block: 'nearest' });
  };
  const close = () => scrim.remove();
  const run = i => { const it = shown[i]; close(); it?.on(); };
  inp.addEventListener('input', () => { sel = 0; draw(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    else if (e.key === 'Escape') close();
  });
  const scrim = h('div', { class: 'scrim', onpointerdown: e => { if (e.target === scrim) close(); } },
    h('div', { class: 'pal', role: 'dialog', 'aria-label': 'Command palette' }, inp, ls, h('div', { class: 'ft' }, '↑ ↓ to move · Enter to run · Esc to close')));
  document.body.append(scrim); draw(); inp.focus();
}

/* ---------- layouts ---------- */
const LAYOUTS = [
  { id: 'side', name: 'Chat beside its work', sub: 'transcript left, artifacts and docs right' },
  { id: 'bench', name: 'Workbench', sub: 'chat and events left, work and library right' },
  { id: 'two', name: 'Two transcripts', sub: 'two chats side by side, events below' },
  { id: 'solo', name: 'Everything in one tile', sub: 'one strip of tabs' }];
function applyLayout(id) {
  const all = treeTabs();
  const view = k => S.tabs.get(k)?.view;
  let chats = all.filter(k => view(k) === 'chat');
  const work = all.filter(k => ['artifact', 'doc', 'widget'].includes(view(k)));
  const rest = all.filter(k => !chats.includes(k) && !work.includes(k));
  const need = v => { const k = all.find(x => view(x) === v); return k || tabFor(v).key; };
  if (!chats.length) chats = [tabFor('chat', mkChat().id).key];
  const pick = (list, extra) => [...new Set([...list, ...extra])];
  if (id === 'solo') S.tree = mkTile(all.length ? all : chats);
  else if (id === 'side') S.tree = mkSplit('row', [mkTile(chats), mkTile(pick(work.length ? work : [need('library')], rest))], [1.1, 1]);
  else if (id === 'bench') {
    const lib = need('library'), ins = need('inspector');
    S.tree = mkSplit('row', [mkSplit('col', [mkTile(chats), mkTile(pick([ins], rest.filter(k => k !== lib && view(k) !== 'starters')))], [1.7, 1]),
      mkSplit('col', [mkTile(work.length ? work : [need('starters')]), mkTile(pick([lib], rest.filter(k => view(k) === 'starters' && work.length)))], [1.6, 1])], [1.1, 1]);
  } else if (id === 'two') {
    if (chats.length < 2) chats.push(tabFor('chat', mkChat().id).key);
    const [a, ...b] = chats;
    S.tree = mkSplit('col', [mkSplit('row', [mkTile([a]), mkTile(b)]), mkTile(pick([need('inspector')], [...work, ...rest]))], [2.2, 1]);
  }
  S.tree = norm(S.tree);
  for (const k of all) if (!treeTabs().includes(k)) { const t = allTiles().pop(); t.tabs.push(k); }
  S.focus = allTiles()[0].id;
  renderDock();
}
/* ---------- a bundle: an export's or a share's objects (SLOP3-047/048) ----------
 * The database's document shapes (ST.chatBody, msgBody, objBody) back into
 * objects. A bundle is somebody else's content, drawn in this origin: ids,
 * types, widget kinds, image sources and the shapes the renderers index into
 * are checked here; text is escaped by the renderers. Returns how many
 * objects were dropped. */
function restoreBundle(data) {
  const RC = RelayCore, arr = v => (Array.isArray(v) ? v : []), okId = id => typeof id === 'string' && RC.OBJ_ID.test(id);
  const idNum = id => { const m = /^[a-zA-Z]+([0-9a-z]+)$/.exec(id || ''); return m ? parseInt(m[1], 36) || 0 : 0; };
  let seq = 0, dropped = 0;
  for (const d of arr(data && data.chats)) {
    if (!d || !okId(d.id)) { dropped++; continue; }
    seq = Math.max(seq, idNum(d.id));
    const msgs = arr(d.msgs).filter(m => m && arr(m.branches).length && (m.role === 'user' || m.role === 'agent'))
      .sort((a, b) => (a.n || 0) - (b.n || 0)).map((m, i) => {
        const branches = m.branches.map(b => arr(b).filter(p => p && typeof p.t === 'string').map(p => ({ ...p, v: 1, _c: d.id, id: typeof p.id === 'string' ? p.id : uid('p') })));
        const bi = Number.isInteger(m.bi) && m.bi >= 0 && m.bi < branches.length ? m.bi : branches.length - 1;
        return { ...m, n: i, bi, branches, images: arr(m.images).filter(okId), id: 'm' + d.id + '.' + i };
      });
    S.objs.set(d.id, { ...d, id: d.id, type: 'chat', title: String(d.title || 'Chat'), parent: okId(d.parent) ? d.parent : null, msgs, events: [], queue: [], attach: [], run: null,
      t0: now(), level: typeof d.level === 'string' ? d.level : '', persisted: false, loaded: true });
  }
  for (const d of arr(data && data.objs)) {
    if (!d || !okId(d.id) || !['artifact', 'doc', 'widget', 'image'].includes(d.type)) { dropped++; continue; }
    const o = { ...d, title: String(d.title || d.type) };
    if (o.type === 'artifact') { o.versions = arr(o.versions).filter(v => v && typeof v === 'object').map(v => ({ ...v })); if (!o.versions.length) { dropped++; continue; } }
    if (o.type === 'doc') { o.sections = arr(o.sections).filter(x => x && typeof x === 'object').map(x => ({ ...x, h: String(x.h || ''), body: String(x.body || '') })); }
    if (o.type === 'widget') { if (typeof WIDGETS === 'undefined' || !Object.hasOwn(WIDGETS, o.kind) || !o.props || typeof o.props !== 'object') { dropped++; continue; } o.state = o.state && typeof o.state === 'object' ? o.state : {}; o.location = 'inline'; }
    if (o.type === 'image' && !RC.IMG_SRC.test(o.src || '')) o.src = '';
    seq = Math.max(seq, idNum(o.id));
    S.objs.set(o.id, o);
  }
  S.seq = Math.max(S.seq, seq);
  return dropped;
}
function newChat() { if (READONLY) return null; const c = mkChat(); openTab('chat', c.id); setTimeout(() => $('#ta-' + c.id)?.focus(), 30); return c; }
