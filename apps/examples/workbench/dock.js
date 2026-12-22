/* Draws a layout tree from the kit: splits and stacks of tabs. A tile's element is made once and then moves, so it
   keeps its state (a scroll position, a half-written message) when the layout changes. Dragging is left out. */
(function (root) {
'use strict';
function createDock(el, tiles) {
  const made = new Map();
  const tile = id => { if (!made.has(id)) { const t = document.createElement('div'); t.className = 'tile'; t.dataset.tile = id; tiles[id].create(t); made.set(id, t); } return made.get(id); };
  function draw(tree) {
    const focus = document.activeElement;
    el.replaceChildren(node(tree));
    if (focus && el.contains(focus)) focus.focus();
  }
  function node(n) {
    const box = document.createElement('div');
    if (n.t === 'split') {
      box.className = 'split ' + n.dir;
      n.kids.forEach((k, i) => { const c = node(k); c.style.flex = `${n.sizes[i]} 1 0`; box.append(c); });
      return box;
    }
    box.className = 'stack';
    const bar = document.createElement('div'); bar.className = 'tabs'; bar.setAttribute('role', 'tablist');
    const show = id => { n.active = id; [...bar.children].forEach(b => b.setAttribute('aria-selected', b.dataset.for === id)); box.replaceChildren(bar, tile(id)); if (tiles[id].draw) tiles[id].draw(tile(id)); };
    for (const id of n.tabs) { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.dataset.for = id; b.textContent = tiles[id].title; b.onclick = () => show(id); bar.append(b); }
    show(n.active);
    return box;
  }
  const refresh = () => { for (const [id, t] of made) if (t.isConnected && tiles[id].draw) tiles[id].draw(t); };
  return { draw, refresh };
}
root.createDock = createDock;
})(globalThis);
