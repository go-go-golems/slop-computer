/* The frame around the tiles: the top bar with its menus, the command palette, the keyboard shortcuts, and the layouts
   that a person can choose and save. Everything a person can do is one entry in actions, so the bar, the palette and
   the keys never disagree. Copy it. */
(function (root) {
'use strict';
const { h, icon, menu, dialog, toast } = root.UI;
const MAC = /Mac|iP/.test(navigator.platform), shown = key => key ? key.replace('Mod+', MAC ? '⌘' : 'Ctrl ').replace('Alt+', MAC ? '⌥' : 'Alt ').replace('Shift+', MAC ? '⇧' : 'Shift ').replace('Enter', '↵') : '';
/* e.code too: with Alt, a Mac keyboard gives another letter in e.key */
const pressed = (e, key) => { const p = key.split('+'), k = p.pop(); return (e.key.toLowerCase() === k.toLowerCase() || e.code === 'Key' + k.toUpperCase()) && (e.metaKey || e.ctrlKey) === p.includes('Mod') && e.altKey === p.includes('Alt') && e.shiftKey === p.includes('Shift'); };

/* top, dock     the two elements of the page
   brand         [name, small text]
   tiles         see dock.js
   actions       { id: { title, desc?, key?, icon?, primary?, off?(), run() } }: primary ones are buttons in the bar, all are in the palette
   controls      more elements for the bar, such as a switch
   status()      { level: 'ok' | 'warn' | 'err' | 'run', text, note?, tile? }: a click shows the tile
   layouts       { all(), use(name), save(name) }; all() is { name: { title, desc, tree } }
   arranged(tree)  the person moved, resized, opened or closed a tile */
function createShell({ top, dock: place, brand, tiles, actions, controls = [], status, layouts, arranged }) {
  const dock = root.createDock(place, tiles, { changed: arranged });
  const attempt = async run => { try { await run(); } catch (e) { toast(e.message, 'error', 5000); } };
  const saveLayout = async () => { const name = await dialog({ title: 'Save this layout', body: 'It appears in the Layout menu, and the agent can use it by this name.', input: 'text', ok: 'Save' }); if (name) await attempt(() => { layouts.save(name); toast('Layout saved'); }); };
  const all = { ...actions, 'layout.save': { title: 'Save this layout…', run: saveLayout }, palette: { title: 'Command palette', key: 'Mod+K', run: palette } };

  /* ---- the bar ---- */
  const drop = (text, glyph, open, title) => { const b = h('button', { class: 'tb', type: 'button', 'aria-haspopup': 'menu', title: title || text, onclick: () => open(b) }, icon(glyph), h('span', { class: 'hide-s' }, text), h('span', { class: 'car' }, '▾')); return b; };
  const buttons = Object.values(actions).filter(a => a.primary).map(a => [a, h('button', { class: 'tb run', type: 'button', title: a.title + (a.key ? ` (${shown(a.key)})` : ''), onclick: () => attempt(a.run) }, icon(a.icon || 'play'), h('span', null, a.title))]);
  const state = h('button', { class: 'status', type: 'button', onclick: () => { const s = status(); if (s.tile) dock.show(s.tile); } });
  top.replaceChildren(h('div', { class: 'brand' }, h('span', { class: 'logo' }, brand[0]), h('span', { class: 'bn' }, brand[1])),
    ...buttons.map(([, b]) => b), ...controls, status ? state : '', h('span', { class: 'grow' }),
    layouts ? drop('Layout', 'grid', b => menu(b, [...Object.entries(layouts.all()).map(([name, l]) => ({ label: l.title, desc: l.desc, onClick: () => attempt(() => layouts.use(name)) })), { sep: true }, { label: 'Save this layout…', onClick: saveLayout }], { width: 300 })) : '',
    drop('Tiles', 'spark', b => dock.menu(b)),
    drop('Actions', 'list', b => menu(b, Object.values(all).map(a => ({ label: a.title, desc: a.desc, hint: shown(a.key), disabled: !!(a.off && a.off()), onClick: () => attempt(a.run) })), { width: 300 })));

  /* ---- the palette: every action, layout and tile, by typing a part of its name ---- */
  function palette() {
    if (document.querySelector('.palette')) return;
    const items = [...Object.entries(all).filter(([k, a]) => k !== 'palette' && !(a.off && a.off())).map(([, a]) => ({ label: a.title, hint: shown(a.key), run: a.run })),
      ...(layouts ? Object.entries(layouts.all()).map(([name, l]) => ({ label: 'Layout: ' + l.title, hint: 'layout', run: () => layouts.use(name) })) : []),
      ...Object.entries(tiles).map(([id, t]) => ({ label: 'Tile: ' + t.title, hint: 'tile', run: () => dock.show(id) }))];
    const back = document.activeElement, list = h('div', { class: 'plist', role: 'listbox' }), input = h('input', { class: 'dinput', type: 'text', placeholder: 'Type a command, a layout or a tile', 'aria-label': 'Command' });
    let at = 0, now = [];
    const close = () => { wrap.remove(); if (back && back.focus) back.focus(); }, go = it => { close(); if (it) attempt(it.run); };
    const draw = () => {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      now = items.filter(i => words.every(w => `${i.label} ${i.hint}`.toLowerCase().includes(w))); at = Math.max(0, Math.min(at, now.length - 1));
      list.replaceChildren(...now.map((it, i) => h('button', { class: 'pi' + (i === at ? ' on' : ''), type: 'button', role: 'option', 'aria-selected': String(i === at), onclick: () => go(it) }, h('span', null, it.label), h('small', null, it.hint))));
      if (!now.length) list.append(h('p', { class: 'muted' }, 'Nothing has that name.')); else list.children[at].scrollIntoView({ block: 'nearest' });
    };
    const wrap = h('div', { class: 'scrim', onclick: e => { if (e.target === wrap) close(); } }, h('div', { class: 'dialog palette', role: 'dialog', 'aria-label': 'Command palette' }, input, list));
    input.addEventListener('input', () => { at = 0; draw(); });
    wrap.addEventListener('keydown', e => {
      const f = { ArrowDown: () => { at++; draw(); }, ArrowUp: () => { at--; draw(); }, Enter: () => go(now[at]), Escape: close }[e.key];
      if (f) { e.preventDefault(); e.stopPropagation(); f(); }
    });
    document.body.append(wrap); draw(); input.focus();
  }
  document.addEventListener('keydown', e => {
    if (document.querySelector('.scrim')) return;
    const a = Object.values(all).find(a => a.key && pressed(e, a.key));
    if (a) { e.preventDefault(); if (!(a.off && a.off())) attempt(a.run); }
  });

  function refresh() {
    dock.refresh();
    for (const [a, b] of buttons) b.disabled = !!(a.off && a.off());
    if (!status) return;
    const s = status(); state.className = 'status ' + s.level; state.title = s.note || '';
    state.replaceChildren(h('span', { class: 'dot' }), s.text);
  }
  return { dock, palette, refresh, draw: tree => { dock.draw(tree); refresh(); } };
}
/* a switch for the bar or a tile. The label says what happens when it is on. */
const toggle = (label, on, onchange, title) => h('label', { class: 'switch', title }, h('input', { type: 'checkbox', checked: on, onchange: e => onchange(e.target.checked) }), h('span', { class: 'track' }), h('span', { class: 'sl' }, label));

root.Shell = { createShell, toggle };
})(globalThis);
