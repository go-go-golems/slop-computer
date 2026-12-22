/* What every part of the page draws with: elements, icons, menus, dialogs, short messages, and code, YAML and Markdown as
   elements. Nothing here knows the kit or your domain. Copy it. */
(function (root) {
'use strict';

/* h('button', { class: 'btn', onclick: f }, 'Run'): attributes, on… listeners, then children. Empty children are left out. */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) { if (c == null || c === false) continue; el.append(c instanceof Node ? c : String(c)); }
  return el;
}
const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v); else if (k === 'text') el.textContent = v; else el.setAttribute(k, v); }
  for (const c of kids.flat(Infinity)) { if (c == null || c === false) continue; el.append(c instanceof Node ? c : document.createTextNode(String(c))); }
  return el;
}
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const button = (text, onclick, cls = '') => h('button', { class: 'btn ' + cls, type: 'button', onclick }, text);

/* ---- Menus: menu(button, [{ label, desc, hint, check, disabled, onClick } | { group } | { sep: true }], { width, search }) ---- */
let openMenu = null;
function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', menuKey, true); } }
function outside(e) { if (openMenu && !openMenu.contains(e.target) && !(openMenu._anchor && openMenu._anchor.contains(e.target))) closeMenu(); }
function menuKey(e) {
  if (!openMenu) return;
  if (e.key === 'Escape') { e.preventDefault(); const a = openMenu._anchor; closeMenu(); if (a && a.focus) a.focus(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const items = [...openMenu.querySelectorAll('button.mi:not([disabled])')];
    const i = items.indexOf(document.activeElement);
    const n = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    if (items[n]) items[n].focus();
  }
}
function menu(anchor, items, o = {}) {
  if (openMenu && openMenu._anchor === anchor) { closeMenu(); return; }
  closeMenu();
  const el = h('div', { class: 'menu', role: 'menu' });
  if (o.search) {
    const inp = h('input', { class: 'msearch', placeholder: o.search, 'aria-label': o.search });
    inp.addEventListener('input', () => { const q = inp.value.toLowerCase(); for (const b of el.querySelectorAll('.mi')) b.hidden = !b.textContent.toLowerCase().includes(q); for (const g of el.querySelectorAll('.mg')) { let n = g.nextElementSibling, any = false; while (n && !n.classList.contains('mg')) { if (!n.hidden && n.classList.contains('mi')) any = true; n = n.nextElementSibling; } g.hidden = !any; } });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = [...el.querySelectorAll('.mi')].find(x => !x.hidden && !x.disabled); if (b) b.click(); } if (e.key === 'ArrowDown') { e.preventDefault(); const b = [...el.querySelectorAll('.mi')].find(x => !x.hidden && !x.disabled); if (b) b.focus(); } });
    el.append(inp);
  }
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { el.append(h('div', { class: 'msep' })); continue; }
    if (it.group) { el.append(h('div', { class: 'mg' }, it.group)); continue; }
    const b = h('button', { class: 'mi' + (it.check ? ' on' : ''), role: 'menuitem', disabled: it.disabled, type: 'button' },
      h('span', { class: 'mck' }, it.check ? '✓' : ''), h('span', { class: 'ml' }, it.label, it.desc ? h('small', null, it.desc) : null), it.hint ? h('kbd', null, it.hint) : null);
    b.addEventListener('click', () => { closeMenu(); it.onClick && it.onClick(); });
    el.append(b);
  }
  document.body.append(el);
  el._anchor = anchor;
  const r = anchor.getBoundingClientRect();
  const w = Math.min(o.width || 280, innerWidth - 16);
  el.style.width = w + 'px';
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  const below = r.bottom + 4, maxH = innerHeight - below - 8;
  if (maxH < 220 && r.top > maxH) { el.style.bottom = (innerHeight - r.top + 4) + 'px'; el.style.maxHeight = (r.top - 12) + 'px'; }
  else { el.style.top = below + 'px'; el.style.maxHeight = maxH + 'px'; }
  openMenu = el;
  document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', menuKey, true);
  setTimeout(() => { const f = el.querySelector('.msearch') || el.querySelector('.mi'); if (f) f.focus(); }, 0);
  return el;
}

/* ---- Dialogs. A sandboxed page has no alert(), confirm() or prompt(). Resolves with the text, true, or null for Cancel. ---- */
function dialog({ title, body, input, value = '', ok = 'OK', cancel = 'Cancel', danger }) {
  return new Promise(resolve => {
    const prev = document.activeElement;
    const inp = input ? h(input === 'area' ? 'textarea' : 'input', { class: 'dinput', value, 'aria-label': title, rows: input === 'area' ? 8 : null }) : null;
    const done = v => { wrap.remove(); document.removeEventListener('keydown', key, true); if (prev && prev.focus) prev.focus(); resolve(v); };
    const okB = h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), type: 'button', onclick: () => done(inp ? inp.value : true) }, ok);
    const box = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h3', null, title), body ? (body instanceof Node ? body : h('p', null, body)) : null, inp,
      h('div', { class: 'drow' }, cancel ? h('button', { class: 'btn', type: 'button', onclick: () => done(null) }, cancel) : null, okB));
    const wrap = h('div', { class: 'scrim', onclick: e => { if (e.target === wrap) done(null); } }, box);
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); done(null); } if (e.key === 'Enter' && input !== 'area' && document.activeElement !== null && wrap.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); done(inp ? inp.value : true); } };
    document.addEventListener('keydown', key, true);
    document.body.append(wrap);
    setTimeout(() => (inp || okB).focus(), 0);
    if (inp && inp.select) inp.select();
  });
}
let toastBox = null;
function toast(msg, kind = 'info', ms = 2600) {
  if (!toastBox) { toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = h('div', { class: 'toast ' + kind }, msg);
  toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

/* ---- Code and YAML ---- */
/* Tiny JS highlighter for read-only code blocks */
const KW = new Set('const let var await async return import from export new if else for of in function this true false null undefined try catch throw while do break continue class extends typeof instanceof'.split(' '));
const NAMES = new Set();        /* names to show in bold, such as the one of your bench: UI.NAMES.add('bench') */
const RE = /(\/\/[^\n]*)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|(\b\d[\d.]*\b)|([A-Za-z_$][\w$]*)|(=>)/g;
function highlight(src) {
  let o = '', i = 0, m; RE.lastIndex = 0;
  while ((m = RE.exec(src))) {
    o += esc(src.slice(i, m.index)); const t = m[0]; let c = '';
    if (m[1]) c = 'hc'; else if (m[2]) c = 'hs'; else if (m[3]) c = 'hn';
    else if (m[4]) { if (KW.has(t)) c = 'hk'; else if (src[m.index - 1] === '.' && src[RE.lastIndex] === '(') c = 'hm'; else if (NAMES.has(t)) c = 'hj'; }
    else c = 'hk';
    o += c ? `<span class="${c}">${esc(t)}</span>` : esc(t); i = RE.lastIndex;
  }
  return o + esc(src.slice(i));
}
/* YAML, or text that is close to it, as the kit prints it */
function highlightYaml(src) {
  const sp = (c, t) => t ? `<span class="${c}">${esc(t)}</span>` : '';
  const val = t => {
    if (/^(\[|\{)/.test(t)) return t.replace(/("(?:[^"\\]|\\.)*")|([^\s,[\]{}][^,[\]{}]*)|([\s,[\]{}]+)/g, (m, q, w) => q ? sp('hs', q) : w ? val(w) : esc(m));
    return sp(/^(-?[\d.]+(e[-+]?\d+)?|true|false|null)$/i.test(t) ? 'hn' : /^#/.test(t) ? 'hc' : /^\|-?$/.test(t) ? 'hk' : 'hs', t);
  };
  let block = -1;                       /* inside a | text: the indent of the line that opened it */
  return String(src).split('\n').map(line => {
    const ind = line.search(/\S/);
    if (block >= 0) { if (ind < 0 || ind > block) return sp('hs', line); block = -1; }
    const m = /^(\s*(?:- )*)(?:("(?:[^"\\]|\\.)*"|[^\s"#[{|][^:]*(?::[^\s:][^:]*)*)(:)(?= |$))?( ?)(.*)$/.exec(line);
    if (/^\|-?$/.test(m[5])) block = m[2] ? m[1].length : Math.max(0, m[1].length - 2) - (m[1] ? 0 : 1);
    return esc(m[1]) + (m[2] ? sp('hy', m[2]) + m[3] : '') + m[4] + val(m[5]);
  }).join('\n');
}
function yamlBlock(src, cls) { const pre = h('pre', { class: 'code ' + (cls || '') }); const c = h('code'); c.innerHTML = highlightYaml(src); pre.append(c); return pre; }
function codeBlock(src, cls) { const pre = h('pre', { class: 'code ' + (cls || '') }); const c = h('code'); c.innerHTML = highlight(String(src)); pre.append(c); return pre; }

/* ---- Markdown from a model. HTML in it is shown as text, and pictures are not loaded: their address could carry data
   out of the page. Bare addresses are not made links, because names like bench.is would become one. Without the
   markdown-it script in index.html, the text is shown as it is. ---- */
const md = root.markdownit && root.markdownit({ html: false, linkify: false, breaks: true }).disable('image');
function markdown(text) {
  if (!md) return h('div', { class: 'md plain' }, String(text));
  const box = h('div', { class: 'md' });
  box.innerHTML = md.render(String(text));
  for (const c of box.querySelectorAll('pre > code')) {
    const src = c.textContent.replace(/\n$/, '');
    c.parentNode.replaceWith(/language-ya?ml/.test(c.className) ? yamlBlock(src) : /language-(text|txt|plain)/.test(c.className) ? h('pre', { class: 'code' }, h('code', null, src)) : codeBlock(src));
  }
  for (const t of box.querySelectorAll('table')) { const w = h('div', { class: 'mdtable' }); t.replaceWith(w); w.append(t); }
  for (const a of box.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  return box;
}

/* ---- Icons: lines on a 16 px grid. Add yours to UI.ICONS. ---- */
const ICONS = {
  code: 'M5 4 1 8l4 4M11 4l4 4-4 4', sliders: 'M2 4h12M2 8h12M2 12h12M5 2v4M10 6v4M7 10v4', graph: 'M3 3h3v3H3zM10 3h3v3h-3zM6.5 10h3v3h-3zM4.5 6v2l3.5 2M11.5 6v2L8 10',
  cube: 'M8 1.5 14 5v6l-6 3.5L2 11V5zM2 5l6 3.5L14 5M8 8.5v6', import: 'M8 1.5v8M4.8 6.4 8 9.6l3.2-3.2M2.5 10.5v3.5h11v-3.5', play: 'M4 2.5v11l9-5.5z', terminal: 'M2 3h12v10H2zM4.5 6l2 2-2 2M8 10.5h3.5', alert: 'M8 1.8 15 14H1zM8 6v4M8 11.6v.4',
  info: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM8 7v4.5M8 4.6v.4', list: 'M5 4h9M5 8h9M5 12h9M2 4h.5M2 8h.5M2 12h.5', clock: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM8 4.5V8l2.5 1.5',
  file: 'M4 1.5h5l3 3v10H4zM9 1.5v3h3', target: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', hand: 'M5 8V3.5a1 1 0 0 1 2 0V7M7 7V2.5a1 1 0 0 1 2 0V7M9 7V3.5a1 1 0 0 1 2 0V9c0 3-2 5.5-4.5 5.5S3 13 2.5 11L1.8 8.6a1 1 0 0 1 1.8-.8L5 10',
  spark: 'M8 1.5 9.4 6.6 14.5 8 9.4 9.4 8 14.5 6.6 9.4 1.5 8 6.6 6.6z', grid: 'M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z', book: 'M2.5 2.5h4.5a1.5 1.5 0 0 1 1 .5 1.5 1.5 0 0 1 1-.5h4.5v10H9a1 1 0 0 0-1 1 1 1 0 0 0-1-1H2.5zM8 3v10', folder: 'M1.5 4h5l1.5 1.5h6.5v8h-13z',
};
function icon(name) { return s('svg', { class: 'ic', viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true' }, s('path', { d: ICONS[name] || ICONS.info })); }

/* ---- What the page remembers in this browser. Fails quietly: storage can be full or switched off. ---- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('bench.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('bench.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
};

root.UI = { h, s, esc, button, icon, ICONS, NAMES, menu, closeMenu, dialog, toast, highlight, codeBlock, highlightYaml, yamlBlock, markdown, store };
})(globalThis);
