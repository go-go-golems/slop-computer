/* Draws a layout tree from the kit, and lets a person change it: splits, and stacks of tabs. Drag a tab to the middle of
   a stack to join it, to an edge to split it, or to the edge of the window. Drag the space between tiles to resize,
   double-click a tab to maximize it, press + to add a tile. Under 720px everything is one stack.
   The mouse and the API change the same thing: each change by hand ends in changed(tree), with the plain data that
   layout() in kit.js takes and gives. A tile's element is made once and then moves, so it keeps its state. */
(function (root) {
'use strict';
const { h, icon, menu } = root.UI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* no empty stacks, no split with one child, no row directly in a row */
function normalize(n) {
  if (!n) return null;
  if (n.t === 'stack') return n.tabs.length ? n : null;
  const kids = [], sizes = [];
  n.kids.forEach((k, i) => {
    const nk = normalize(k); if (!nk) return;
    const sz = n.sizes[i] || 1;
    if (nk.t === 'split' && nk.dir === n.dir) { const tot = nk.sizes.reduce((a, b) => a + b, 0) || 1; nk.kids.forEach((kk, j) => { kids.push(kk); sizes.push(sz * nk.sizes[j] / tot); }); }
    else { kids.push(nk); sizes.push(sz); }
  });
  if (!kids.length) return null;
  if (kids.length === 1) return kids[0];
  n.kids = kids; n.sizes = sizes; return n;
}
function walk(n, fn, parent = null, index = -1) { if (!n) return; fn(n, parent, index); if (n.t === 'split') n.kids.forEach((k, i) => walk(k, fn, n, i)); }

/* tiles: { id: { title, icon?, desc?, fill?, create(element), draw?(element), resize?(element) } }. create runs once, draw
   after each change while the tile is visible. A tile scrolls by itself; with fill: true it arranges its own parts. */
class Dock {
  constructor(el, tiles, { changed = () => {} } = {}) {
    this.root = el; this.tiles = tiles; this.onChange = changed;
    this.made = new Map(); this.visible = []; this.tree = null; this.maxed = null; this.narrow = el.clientWidth < 720;
    this.sizes = new ResizeObserver(list => { for (const { target } of list) this.call(target.dataset.tile, 'resize'); });
    new ResizeObserver(() => { const n = el.clientWidth < 720; if (n !== this.narrow) { this.narrow = n; this.render(); } }).observe(el);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.maxed && !document.querySelector('.scrim,.menu')) this.restore(); });
  }
  /* ---- for the page ---- */
  draw(tree) { this.tree = normalize(tree && JSON.parse(JSON.stringify(tree))); this.maxed = null; this.render(); }
  refresh() { for (const id of this.visible) this.call(id, 'draw'); }
  data() { const strip = n => n.t === 'stack' ? { t: 'stack', tabs: n.tabs.slice(), active: n.active } : { t: 'split', dir: n.dir, sizes: n.sizes.map(x => +x.toFixed(4)), kids: n.kids.map(strip) }; return this.tree ? strip(this.tree) : null; }
  openTiles() { const out = []; walk(this.tree, n => { if (n.t === 'stack') out.push(...n.tabs); }); return out; }
  /* brings a tile to the front, and opens it in the largest stack when it is closed */
  show(id) {
    let st = this.stackOf(id);
    if (!st) {
      let area = -1;
      walk(this.tree, n => { if (n.t !== 'stack') return; const r = n._el && n._el.isConnected ? n._el.getBoundingClientRect() : { width: 0, height: 0 }; if (r.width * r.height > area) { area = r.width * r.height; st = n; } });
      if (st) st.tabs.push(id); else st = this.tree = this.newStack([id]);
    }
    st.active = this.front = id; this.maxed = null; this.render(); this.changed();
  }
  close(id) { this.removeTab(id); if (this.maxed === id) this.maxed = null; this.render(); this.changed(); }
  maximize(id) { this.maxed = id; this.render(); }
  restore() { this.maxed = null; this.render(); }
  /* the menu of all tiles; with a stack, the chosen tile goes there */
  menu(anchor, stack) {
    menu(anchor, Object.entries(this.tiles).map(([id, t]) => ({ label: t.title, desc: t.desc, check: this.openTiles().includes(id), onClick: () => {
      if (!stack || stack.tabs.includes(id)) return this.show(id);
      this.removeTab(id); stack.tabs.push(id); stack.active = id;
      this.render(); this.changed();
    } })), { width: 300 });
  }
  /* ---- the tree ---- */
  changed() { this.onChange(this.data()); }
  newStack(tabs) { return { t: 'stack', tabs: tabs.slice(), active: tabs[0] }; }
  stackOf(id) { let s = null; walk(this.tree, n => { if (n.t === 'stack' && n.tabs.includes(id)) s = n; }); return s; }
  removeTab(id) {
    walk(this.tree, n => { if (n.t === 'stack' && n.tabs.includes(id)) { n.tabs = n.tabs.filter(x => x !== id); if (n.active === id) n.active = n.tabs[0]; } });
    this.tree = normalize(this.tree);
  }
  parentOf(node) { let res = null; walk(this.tree, (n, p, i) => { if (n === node) res = { parent: p, index: i }; }); return res; }
  splitStack(target, side, ns) {
    const dir = side === 'left' || side === 'right' ? 'row' : 'col';
    const before = side === 'left' || side === 'top';
    const pi = this.parentOf(target);
    if (pi && pi.parent && pi.parent.dir === dir) {
      const sz = pi.parent.sizes[pi.index];
      pi.parent.kids.splice(before ? pi.index : pi.index + 1, 0, ns);
      pi.parent.sizes.splice(pi.index, 1, sz / 2, sz / 2);
    } else {
      const sp = { t: 'split', dir, kids: before ? [ns, target] : [target, ns], sizes: [1, 1] };
      if (!pi || !pi.parent) this.tree = sp; else pi.parent.kids[pi.index] = sp;
    }
  }
  dockRoot(side, id) {
    const ns = this.newStack([id]);
    const dir = side === 'left' || side === 'right' ? 'row' : 'col';
    const before = side === 'left' || side === 'top';
    if (!this.tree) { this.tree = ns; return; }
    this.tree = { t: 'split', dir, kids: before ? [ns, this.tree] : [this.tree, ns], sizes: before ? [0.32, 1] : [1, 0.32] };
    this.tree = normalize(this.tree);
  }
  /* ---- drawing ---- */
  call(id, what) { const t = this.made.get(id), f = this.tiles[id][what]; if (t && f) try { f.call(this.tiles[id], t); } catch (e) { console.error(e); } }
  tile(id) {
    if (!this.made.has(id)) {
      const t = h('div', { class: 'tile' + (this.tiles[id].fill ? ' fill' : ''), 'data-tile': id, role: 'tabpanel', 'aria-label': this.tiles[id].title });
      this.made.set(id, t);
      try { this.tiles[id].create(t); } catch (e) { console.error(e); t.append('This tile failed to start: ' + e.message); }
      this.sizes.observe(t);
    }
    return this.made.get(id);
  }
  render() {
    /* an element that leaves the page forgets its focus and how far it was scrolled */
    const focus = document.activeElement;
    for (const id of this.visible) { const t = this.made.get(id); t.scrolls = [t, ...t.querySelectorAll('*')].filter(e => e.scrollTop || e.scrollLeft).map(e => [e, e.scrollTop, e.scrollLeft]); }
    this.visible = [];
    if (this.maxed && !this.stackOf(this.maxed)) this.maxed = null;
    this.root.replaceChildren(!this.tree ? h('div', { class: 'dockempty' }, h('p', null, 'No tiles open.'), h('button', { class: 'btn primary', type: 'button', onclick: e => this.menu(e.currentTarget) }, 'Add a tile'))
      : this.maxed ? this.stack({ tabs: [this.maxed], active: this.maxed }, 'max')
      : this.narrow ? this.stack({ tabs: this.openTiles(), active: this.openTiles().includes(this.front) ? this.front : this.openTiles()[0] }, 'narrow')
      : this.node(this.tree));
    for (const id of this.visible) { this.call(id, 'draw'); for (const [e, top, left] of this.made.get(id).scrolls || []) { e.scrollTop = top; e.scrollLeft = left; } }
    if (focus && focus !== document.activeElement && this.root.contains(focus)) focus.focus({ preventScroll: true });
  }
  node(n) {
    if (n.t === 'stack') return this.stack(n);
    const el = h('div', { class: 'split ' + n.dir });
    n.kids.forEach((k, i) => { if (i) el.append(this.splitter(n, i)); const c = this.node(k); c.style.flex = `${n.sizes[i]} 1 0`; el.append(c); });
    return el;
  }
  stack(n, alone) {
    const bar = h('div', { class: 'tabs', role: 'tablist' });
    const to = id => { if (alone) this.front = id; n.active = id; this.render(); if (!alone) this.changed(); };
    for (const id of n.tabs) {
      const def = this.tiles[id], on = id === n.active;
      const tab = h('div', { class: 'tab' + (on ? ' on' : ''), role: 'tab', 'aria-selected': String(on), tabindex: on ? 0 : -1, 'data-tab': id, title: def.title + (alone ? '' : ' (drag to move, double-click to maximize)') },
        def.icon ? icon(def.icon) : null, h('span', { class: 'tl' }, def.title),
        alone ? null : h('button', { class: 'x', type: 'button', title: 'Close ' + def.title, 'aria-label': 'Close ' + def.title, onpointerdown: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); this.close(id); } }, '×'));
      if (alone) tab.addEventListener('click', () => { if (!on) to(id); }); else this.wireTab(tab, id, n);
      tab.addEventListener('dblclick', () => this.maxed ? this.restore() : alone || this.maximize(id));
      tab.addEventListener('keydown', e => {
        const step = { ArrowRight: 1, ArrowLeft: n.tabs.length - 1 }[e.key];
        if (e.target !== tab || !step) return;
        e.preventDefault(); const next = n.tabs[(n.tabs.indexOf(id) + step) % n.tabs.length];
        to(next); const t = this.root.querySelector(`.tab[data-tab="${next}"]`); if (t) t.focus();
      });
      bar.append(tab);
    }
    bar.append(alone === 'max' ? h('button', { class: 'addt wide', type: 'button', title: 'Restore the layout (Esc)', onclick: () => this.restore() }, 'Restore layout')
      : h('button', { class: 'addt', type: 'button', title: 'Add a tile here', 'aria-label': 'Add a tile here', onclick: e => this.menu(e.currentTarget, alone ? null : n) }, '+'));
    this.visible.push(n.active);
    return n._el = h('section', { class: 'stack' + (alone ? ' ' + alone : '') }, bar, h('div', { class: 'body' }, this.tile(n.active)));
  }
  splitter(n, i) {
    const sp = h('div', { class: 'splitter', role: 'separator', tabindex: 0, 'aria-orientation': n.dir === 'row' ? 'vertical' : 'horizontal', 'aria-label': 'Resize' });
    const apply = () => { const a = sp.previousElementSibling, b = sp.nextElementSibling; a.style.flex = `${n.sizes[i - 1]} 1 0`; b.style.flex = `${n.sizes[i]} 1 0`; };
    sp.addEventListener('pointerdown', e => {
      e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('drag');
      const a = sp.previousElementSibling, b = sp.nextElementSibling;
      const horiz = n.dir === 'row';
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const total = horiz ? ra.width + rb.width : ra.height + rb.height;
      const a0 = horiz ? ra.width : ra.height, start = horiz ? e.clientX : e.clientY;
      const sum = n.sizes[i - 1] + n.sizes[i];
      const move = ev => { const na = clamp(a0 + (horiz ? ev.clientX : ev.clientY) - start, 80, total - 80); n.sizes[i - 1] = sum * na / total; n.sizes[i] = sum - n.sizes[i - 1]; apply(); };
      const up = () => { sp.classList.remove('drag'); sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', up); sp.removeEventListener('pointercancel', up); this.changed(); };
      sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', up); sp.addEventListener('pointercancel', up);
    });
    sp.addEventListener('keydown', e => {
      const k = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!k) return;
      e.preventDefault(); const sum = n.sizes[i - 1] + n.sizes[i]; const step = sum * 0.04 * k;
      n.sizes[i - 1] = clamp(n.sizes[i - 1] + step, sum * 0.08, sum * 0.92); n.sizes[i] = sum - n.sizes[i - 1]; apply(); this.changed();
    });
    return sp;
  }
  wireTab(tab, id, stack) {
    tab.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY; let drag = null;
      const move = ev => {
        if (!drag && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) drag = this.startDrag(id, ev);
        if (drag) this.dragMove(drag, ev);
      };
      const up = ev => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (drag) this.drop(drag, ev); else if (stack.active !== id) this.show(id); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
  }
  startDrag(id, ev) {
    const def = this.tiles[id];
    const ghost = h('div', { class: 'dragghost' }, icon(def.icon), def.title);
    const zone = h('div', { class: 'dropzone' });
    document.body.append(ghost, zone);
    document.body.classList.add('dragging');
    return { id, ghost, zone, target: null };
  }
  dragMove(d, ev) {
    d.ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 10}px)`;
    const rr = this.root.getBoundingClientRect();
    const edge = 18;
    let tgt = null, rect = null;
    if (ev.clientX - rr.left < edge && ev.clientX >= rr.left) { tgt = { root: 'left' }; rect = { l: rr.left, t: rr.top, w: rr.width * 0.3, h: rr.height }; }
    else if (rr.right - ev.clientX < edge && ev.clientX <= rr.right) { tgt = { root: 'right' }; rect = { l: rr.right - rr.width * 0.3, t: rr.top, w: rr.width * 0.3, h: rr.height }; }
    else if (rr.bottom - ev.clientY < edge && ev.clientY <= rr.bottom) { tgt = { root: 'bottom' }; rect = { l: rr.left, t: rr.bottom - rr.height * 0.3, w: rr.width, h: rr.height * 0.3 }; }
    else {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const st = el && el.closest && el.closest('.stack');
      if (st && this.root.contains(st)) {
        let node = null; walk(this.tree, n => { if (n.t === 'stack' && n._el === st) node = n; });
        if (node) {
          const r = st.getBoundingClientRect(); const tb = st.querySelector('.tabs').getBoundingClientRect();
          const fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
          let side = 'center';
          if (ev.clientY > tb.bottom) { if (fx < 0.25) side = 'left'; else if (fx > 0.75) side = 'right'; else if (fy < 0.3) side = 'top'; else if (fy > 0.75) side = 'bottom'; }
          if (node.tabs.length === 1 && node.tabs[0] === d.id) side = null;      // on itself: nothing to do
          if (side) {
            tgt = { node, side };
            const b = { l: r.left, t: tb.bottom, w: r.width, h: r.bottom - tb.bottom };
            rect = side === 'left' ? { l: b.l, t: b.t, w: b.w / 2, h: b.h } : side === 'right' ? { l: b.l + b.w / 2, t: b.t, w: b.w / 2, h: b.h } : side === 'top' ? { l: b.l, t: b.t, w: b.w, h: b.h / 2 } : side === 'bottom' ? { l: b.l, t: b.t + b.h / 2, w: b.w, h: b.h / 2 } : { l: r.left, t: r.top, w: r.width, h: r.height };
          }
        }
      }
    }
    d.target = tgt;
    if (rect) Object.assign(d.zone.style, { display: 'block', left: rect.l + 'px', top: rect.t + 'px', width: rect.w + 'px', height: rect.h + 'px' });
    else d.zone.style.display = 'none';
  }
  drop(d) {
    d.ghost.remove(); d.zone.remove(); document.body.classList.remove('dragging');
    const t = d.target; if (!t) return;
    if (t.root) { this.removeTab(d.id); this.dockRoot(t.root, d.id); }
    else if (t.side === 'center') { if (t.node.tabs.includes(d.id)) return; this.removeTab(d.id); t.node.tabs.push(d.id); t.node.active = d.id; if (!this.tree) this.tree = t.node; }
    else { this.removeTab(d.id); if (!this.tree) { this.tree = this.newStack([d.id]); } else { let still = false; walk(this.tree, n => { if (n === t.node) still = true; }); if (still) this.splitStack(t.node, t.side, this.newStack([d.id])); else this.dockRoot(t.side, d.id); } }
    this.tree = normalize(this.tree);
    this.render(); this.changed();
  }
}
root.createDock = (el, tiles, options) => new Dock(el, tiles, options);
})(globalThis);
