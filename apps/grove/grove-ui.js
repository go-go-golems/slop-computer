/* Grove UI kit: a DOM helper, Markdown, code highlighting, and the widget DSL (ui.*) with its renderer.
   Widgets are data (IR); a live widget keeps the source of a function and is evaluated at render. */
(function (global) {
'use strict';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const svg = (tag, attrs, ...kids) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};

// ------------------------------------------------------------------ code highlighting (JavaScript, enough for the scope)
const KW = /^(const|let|var|function|return|await|async|if|else|for|of|in|new|throw|try|catch|while|true|false|null|undefined|this|typeof|class|import|from|export|default)$/;
function hl(code) {
  const out = []; const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")|(\b\d+(?:\.\d+)?\b)|(=>)|([A-Za-z_$][\w$]*)|([^\w\s])/g;
  let last = 0, m;
  while ((m = re.exec(code))) {
    out.push(esc(code.slice(last, m.index))); last = re.lastIndex;
    if (m[1]) out.push(`<span class="tk-c">${esc(m[1])}</span>`);
    else if (m[2]) out.push(`<span class="tk-s">${esc(m[2])}</span>`);
    else if (m[3]) out.push(`<span class="tk-n">${esc(m[3])}</span>`);
    else if (m[4]) out.push(`<span class="tk-e">=&gt;</span>`);
    else if (m[5]) out.push(KW.test(m[5]) ? `<span class="tk-k">${m[5]}</span>` : /^(lab|wb|ui|views|harness|research)$/.test(m[5]) ? `<span class="tk-g">${m[5]}</span>` : esc(m[5]));
    else out.push(`<span class="tk-p">${esc(m[6])}</span>`);
  }
  out.push(esc(code.slice(last)));
  return out.join('');
}

// ------------------------------------------------------------------ Markdown (the subset answers, notes and the Reference use)
const TEX = { Omega: 'Ω', omega: 'ω', Theta: 'Θ', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', delta: 'δ', Delta: 'Δ', epsilon: 'ε', varepsilon: 'ε', lambda: 'λ', mu: 'μ', pi: 'π', Pi: 'Π', sigma: 'σ', Sigma: 'Σ', tau: 'τ', phi: 'φ', varphi: 'φ', psi: 'ψ', rho: 'ρ', kappa: 'κ', eta: 'η', xi: 'ξ', zeta: 'ζ', chi: 'χ', nu: 'ν', ell: 'ℓ',
  le: ' ≤ ', leq: ' ≤ ', ge: ' ≥ ', geq: ' ≥ ', ne: ' ≠ ', neq: ' ≠ ', cdot: '·', times: ' × ', infty: '∞', to: ' → ', rightarrow: ' → ', Rightarrow: ' ⇒ ', leftarrow: ' ← ', mapsto: ' ↦ ', in: ' ∈ ', notin: ' ∉ ', subseteq: ' ⊆ ', subset: ' ⊂ ', supseteq: ' ⊇ ', cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅', varnothing: '∅',
  sum: 'Σ', prod: 'Π', log: 'log', ln: 'ln', exp: 'exp', max: 'max', min: 'min', arg: 'arg', deg: 'deg', poly: 'poly', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', langle: '⟨', rangle: '⟩', mid: '|', vert: '|', dots: '…', ldots: '…', cdots: '⋯', approx: ' ≈ ', sim: '∼', equiv: ' ≡ ', pm: '±', mp: '∓',
  forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨', wedge: '∧', vee: '∨', oplus: '⊕', otimes: '⊗', circ: '∘', star: '⋆', prime: '′', sqrt: '√', partial: '∂', nabla: '∇', top: '⊤', bot: '⊥', quad: ' ', qquad: '  ', left: '', right: '', big: '', Big: '', bigl: '', bigr: '' };
const BB = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', E: '𝔼' };
// a little TeX for $…$ spans: Greek, relations, sub- and superscripts, \frac and \text; enough for one-line maths in summaries
function tex(m) {
  let t = m.replace(/\\\{/g, '\u0001').replace(/\\\}/g, '\u0002');
  t = t.replace(/\\mathbb\{([A-Z])\}/g, (_, c) => BB[c] || c);
  t = t.replace(/\\(?:text|textrm|textsf|mathrm|operatorname|mathit|mathsf|mathcal|mathbf|mathtt)\{([^{}]*)\}/g, '$1');
  for (let k = 0; k < 3; k++) t = t.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => `${/^\w+$/.test(a) ? a : '(' + a + ')'}/${/^\w+$/.test(b) ? b : '(' + b + ')'}`);
  t = t.replace(/\\([A-Za-z]+)/g, (all, k) => TEX[k] ?? k).replace(/\\[,;:! ]/g, ' ').replace(/\\\|/g, '‖');
  for (let k = 0; k < 3; k++) t = t.replace(/\^\{([^{}]*)\}/g, '<sup>$1</sup>').replace(/_\{([^{}]*)\}/g, '<sub>$1</sub>');
  t = t.replace(/\^([^\s{}<&])/g, '<sup>$1</sup>').replace(/_([^\s{}<&])/g, '<sub>$1</sub>');
  return t.replace(/[{}]/g, '').replace(/\u0001/g, '{').replace(/\u0002/g, '}');
}
function inline(s) {
  let t = esc(s);
  t = t.replace(/(^|[^\\$\w])\$([^$\s](?:[^$]*?[^$\s])?)\$(?![\w$])/g, (_, pre, m) => `${pre}<span class="math">${tex(m)}</span>`);
  t = t.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+(?:\([^)\s]*\))?[^)\s]*)\)/g, (_, txt, href) => {
    const raw = href.replace(/&amp;/g, '&');
    if (raw.startsWith('lab:')) return `<a href="#" class="lablink" data-lab="${esc(raw)}">${txt}</a>`;
    if (/^https:\/\//.test(raw)) return `<a href="${esc(raw)}" target="_blank" rel="noopener">${txt}</a>`;
    return txt;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return t;
}
function md(src, o = {}) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  const out = []; let i = 0; const toc = [];
  const slug = s => s.toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const lang = l.slice(3).trim(); const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre class="src">${lang === 'js' || lang === 'javascript' ? hl(buf.join('\n')) : esc(buf.join('\n'))}</pre>`);
      continue;
    }
    const hm = l.match(/^(#{1,4})\s+(.*)$/);
    if (hm) { const s = slug(hm[2]); if (hm[1].length === 2) toc.push([s, hm[2]]); out.push(`<h${hm[1].length} id="${o.prefix || ''}${s}">${inline(hm[2])}</h${hm[1].length}>`); i++; continue; }
    if (/^\|/.test(l)) {
      const rows = []; while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(rows[0]); const body = rows.slice(2).map(cells);
      out.push(`<div class="tablewrap-x"><table class="doc-t"><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(l) || /^\s*\d+\.\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l); const items = [];
      while (i < lines.length && (/^\s*[-*]\s+/.test(lines[i]) || /^\s*\d+\.\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (/^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) items[items.length - 1] += ' ' + lines[i].trim();
        else items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
        i++;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    if (/^>\s?/.test(l)) { const buf = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, '')); out.push(`<div class="callout">${md(buf.join('\n'))}</div>`); continue; }
    if (!l.trim()) { i++; continue; }
    const buf = []; while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\||>|\s*[-*]\s+|\s*\d+\.\s+)/.test(lines[i])) buf.push(lines[i++]);
    if (!buf.length) { buf.push(lines[i++]); }
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  if (o.toc && toc.length > 2) out.splice(1, 0, `<nav class="toc">${toc.map(([s, t]) => `<a href="#${o.prefix || ''}${s}" data-jump="${o.prefix || ''}${s}">${esc(t)}</a>`).join('')}</nav>`);
  return out.join('\n');
}

// ------------------------------------------------------------------ the widget DSL
const IR = Symbol('ir');
const pick = (row, k) => typeof k === 'function' ? k(row) : row?.[k];
function builder(type, init, methods, build) {
  const st = Object.assign({}, init);
  const b = {};
  for (const m of methods) b[m] = (...a) => { st[m] = a.length > 1 ? a : a[0]; return b; };
  b.toJSON = () => build(st);
  b[IR] = true;
  return b;
}
const norm = x => x == null ? null : x[IR] ? x.toJSON() : typeof x === 'string' ? { t: 'md', text: x } : x;
const ui = {
  card: (title) => {
    const st = { title, sub: null, body: [] };
    const b = { sub(s) { st.sub = s; return b; }, body(...k) { st.body.push(...k.flat()); return b; }, toJSON: () => ({ t: 'card', title: st.title, sub: st.sub, body: st.body.map(norm) }), [IR]: true };
    return b;
  },
  stack: (...k) => ({ [IR]: true, toJSON: () => ({ t: 'stack', body: k.flat().map(norm) }) }),
  row: (...k) => ({ [IR]: true, toJSON: () => ({ t: 'row', body: k.flat().map(norm) }) }),
  md: (text) => ({ [IR]: true, toJSON: () => ({ t: 'md', text: String(text) }) }),
  stats: (items) => ({ [IR]: true, toJSON: () => ({ t: 'stats', items: items.map(x => ({ label: String(x.label), value: String(x.value), sub: x.sub == null ? null : String(x.sub) })) }) }),
  kv: (obj) => ({ [IR]: true, toJSON: () => ({ t: 'kv', pairs: Object.entries(obj).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]) }) }),
  list: (items) => ({ [IR]: true, toJSON: () => ({ t: 'list', items: items.map(x => typeof x === 'string' ? { text: x } : { text: String(x.text), href: x.href || null, mark: x.mark || null }) }) }),
  table: (rows) => builder('table', { rows, columns: null, limit: 40 }, ['columns', 'limit'], st => {
    const cols = (st.columns || Object.keys(st.rows[0] || {})).map(c => typeof c === 'string' ? { key: c, label: c } : c);
    return { t: 'table', cols: cols.map(c => ({ label: c.label ?? c.key, align: c.align || null })), rows: st.rows.slice(0, st.limit).map(r => cols.map(c => { const v = pick(r, c.key); return v == null ? '—' : typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v); })), more: Math.max(0, st.rows.length - st.limit) };
  }),
  bars: (rows) => builder('bars', { rows, label: 'label', value: 'value', max: null, unit: '', mark: null, threshold: null }, ['label', 'value', 'max', 'unit', 'mark', 'threshold'], st => {
    const vals = st.rows.map(r => +pick(r, st.value) || 0);
    return { t: 'bars', unit: st.unit, max: st.max ?? Math.max(...vals, 0), threshold: st.threshold, rows: st.rows.map((r, i) => ({ label: String(pick(r, st.label)), value: vals[i], mark: st.mark ? !!pick(r, st.mark) : false })) };
  }),
  dumbbell: (rows) => builder('dumbbell', { rows, x: 'x', y: 'y', y2: null, label: 'label', group: null, threshold: null, xLabel: '', yLabel: '', yMin: null, yMax: null, mark: null }, ['x', 'y', 'y2', 'label', 'group', 'threshold', 'xLabel', 'yLabel', 'yMin', 'yMax', 'mark'], st => ({
    t: 'dumbbell', xLabel: st.xLabel, yLabel: st.yLabel, threshold: st.threshold, yMin: st.yMin, yMax: st.yMax,
    points: st.rows.map(r => ({ label: String(pick(r, st.label) ?? ''), x: +pick(r, st.x), y: +pick(r, st.y), y2: st.y2 ? +pick(r, st.y2) : null, group: st.group ? String(pick(r, st.group)) : null, mark: st.mark ? !!pick(r, st.mark) : false })),
  })),
  progress: (rows) => builder('progress', { rows, label: 'label', value: 'value', note: null }, ['label', 'value', 'note'], st => ({ t: 'progress', rows: st.rows.map(r => ({ label: String(pick(r, st.label)), value: Math.max(0, Math.min(1, +pick(r, st.value) || 0)), note: st.note ? String(pick(r, st.note) ?? '') : '' })) })),
  matrix: (rows, cols, cell) => ({ [IR]: true, toJSON: () => ({ t: 'matrix', cols: cols.map(String), rows: rows.map(r => ({ label: String(r.label ?? r), cells: cols.map(c => { const v = cell(r, c); return v == null ? { text: '—' } : typeof v === 'object' ? { text: String(v.text ?? ''), tone: v.tone || null } : { text: String(v) }; }) })) }) }),
  tree: (root, depth) => ({ [IR]: true, toJSON: () => ({ t: 'tree', root: String(root), depth: depth ?? 3 }) }),
  live: (fn) => { if (typeof fn !== 'function') throw new Error('ui.live takes a function (lab, ui) => widget'); return { [IR]: true, toJSON: () => ({ t: 'live', src: fn.toString() }) }; },
};
ui.ir = norm;

// ------------------------------------------------------------------ rendering
function renderWidget(ir, ctx, depth = 0) {
  ir = norm(ir);
  if (!ir) return h('div', { class: 'empty' }, 'nothing to show');
  if (depth > 6) return h('div', { class: 'fail' }, 'widget nested too deep');
  const R = x => renderWidget(x, ctx, depth + 1);
  switch (ir.t) {
    case 'card': return h('section', { class: 'wcard' }, h('header', null, h('b', null, ir.title || ''), ir.sub ? h('span', { class: 'sub' }, ir.sub) : null), h('div', { class: 'wbody' }, (ir.body || []).map(R)));
    case 'stack': return h('div', { class: 'wstack' }, ir.body.map(R));
    case 'row': return h('div', { class: 'wrow' }, ir.body.map(R));
    case 'md': return h('div', { class: 'doc-inline', html: md(ir.text) });
    case 'stats': return h('div', { class: 'wstats' }, ir.items.map(s => h('div', { class: 'bignum' }, h('b', null, s.value), h('span', null, s.label), s.sub ? h('small', null, s.sub) : null)));
    case 'kv': return h('dl', { class: 'kv' }, ir.pairs.map(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
    case 'list': return h('ul', { class: 'wlist' }, ir.items.map(x => h('li', { class: x.mark ? 'mark' : null }, x.href && x.href.startsWith('lab:') ? h('a', { href: '#', class: 'lablink', 'data-lab': x.href }, x.text) : x.text)));
    case 'table': return h('div', { class: 'tablewrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ir.cols.map(c => h('th', { class: c.align === 'right' ? 'num' : null }, c.label)))), h('tbody', null, ir.rows.map(r => h('tr', null, r.map((v, i) => h('td', { class: ir.cols[i].align === 'right' || /^[-−]?[\d.,]+\s?(×|%|ms|min|s)?$/.test(v) ? 'num' : null }, v)))))), ir.more ? h('div', { class: 'note' }, `… ${ir.more} more rows`) : null);
    case 'bars': {
      const max = ir.max || 1;
      return h('div', { class: 'wbars' }, ir.rows.map(r => h('div', { class: 'wbar' + (r.mark ? ' mark' : '') }, h('span', { class: 'l' }, r.label), h('span', { class: 'track' }, h('i', { style: { width: Math.max(0, Math.min(100, r.value / max * 100)) + '%' } }), ir.threshold != null ? h('em', { style: { left: Math.min(100, ir.threshold / max * 100) + '%' } }) : null), h('span', { class: 'v' }, (Math.round(r.value * 1000) / 1000) + (ir.unit || '')))));
    }
    case 'progress': return h('div', { class: 'wbars' }, ir.rows.map(r => h('div', { class: 'wbar' }, h('span', { class: 'l' }, r.label), h('span', { class: 'track' }, h('i', { class: 'live', style: { width: (r.value * 100) + '%' } })), h('span', { class: 'v' }, r.note || Math.round(r.value * 100) + '%'))));
    case 'matrix': return h('div', { class: 'wmatrix', style: { '--cols': ir.cols.length } }, h('div', { class: 'mr' }, h('span'), ir.cols.map(c => h('span', { class: 'mh' }, c))), ir.rows.map(r => h('div', { class: 'mr' }, h('span', { class: 'mh' }, r.label), r.cells.map(c => h('span', { class: 'mc ' + (c.tone || '') }, c.text)))));
    case 'dumbbell': return dumbbell(ir);
    case 'tree': {
      const lab = ctx.lab; const out = h('div', { class: 'wtree' });
      const walk = (k, d) => { let n; try { n = lab.node(k); } catch { return; } out.append(h('div', { class: 'trow', style: { paddingLeft: (d * 14) + 'px' } }, stateMark(n.state, ctx), h('a', { href: '#', class: 'qid', 'data-lab': 'lab:select?id=' + k }, k), ' ', n.title)); if (d < ir.depth) n.children().forEach(c => walk(c.id, d + 1)); };
      walk(ir.root, 0); return out;
    }
    case 'live': {
      try {
        const fn = new Function('lab', 'ui', 'views', '"use strict"; return (' + ir.src + ')(lab, ui, views);');
        return R(fn(ctx.lab, ui, ctx.views));
      } catch (e) { return h('div', { class: 'fail' }, 'live widget failed: ' + e.message); }
    }
    default: return h('div', { class: 'fail' }, `unknown widget type '${ir.t}'`);
  }
}
function stateMark(state, ctx) {
  const role = (ctx && ctx.markOf) ? ctx.markOf(state) : 'hollow';
  return h('i', { class: 'smark ' + role, title: state });
}
// tick values at 1, 2, 2.5 or 5 times a power of ten, covering [lo, hi]
function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || Math.abs(hi) || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(st => st >= raw * 0.999);
  const a = Math.floor(lo / step + 1e-9) * step, out = [];
  for (let v = a; v <= hi + step * 0.999; v += step) out.push(+v.toFixed(10));
  return out;
}
function dumbbell(ir) {
  const W = 560, H = 270, L = 42, Rm = 24, T = 16, B = 36;
  const pts = ir.points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) return h('div', { class: 'empty' }, 'no points');
  const xs = pts.map(p => p.x), ys = pts.flatMap(p => [p.y, p.y2].filter(v => v != null && Number.isFinite(v)));
  if (ir.threshold != null) ys.push(ir.threshold);
  const xt = niceTicks(0, Math.max(...xs) * 1.04 || 1), yt = niceTicks(ir.yMin ?? Math.min(0, ...ys), ir.yMax ?? Math.max(...ys) * 1.04);
  const x0 = xt[0], x1 = xt[xt.length - 1], y0 = yt[0], y1 = yt[yt.length - 1];
  const X = v => L + (v - x0) / (x1 - x0) * (W - L - Rm), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const groups = [...new Set(pts.map(p => p.group).filter(Boolean))];
  const shape = g => ['circle', 'square', 'diamond'][Math.max(0, groups.indexOf(g)) % 3];
  const mark = (s, cx, cy, cls) => s === 'circle' ? svg('circle', { cx, cy, r: 5, class: cls }) : s === 'square' ? svg('rect', { x: cx - 4.5, y: cy - 4.5, width: 9, height: 9, class: cls }) : svg('path', { d: `M${cx} ${cy - 6}L${cx + 6} ${cy}L${cx} ${cy + 6}L${cx - 6} ${cy}z`, class: cls });
  const el = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  const fmt = v => String(Math.round(v * 1000) / 1000);
  for (const v of yt) el.append(svg('line', { x1: L, x2: W - Rm, y1: Y(v), y2: Y(v), class: 'gl' }), svg('text', { x: L - 6, y: Y(v) + 3.5, 'text-anchor': 'end', class: 'ax' }, fmt(v)));
  for (const v of xt) el.append(svg('text', { x: X(v), y: H - B + 16, 'text-anchor': 'middle', class: 'ax' }, fmt(v)));
  if (ir.xLabel) el.append(svg('text', { x: W - Rm, y: H - 4, 'text-anchor': 'end', class: 'ax' }, ir.xLabel));
  if (ir.yLabel) el.append(svg('text', { x: L, y: 10, class: 'ax' }, ir.yLabel));
  if (ir.threshold != null) el.append(svg('line', { x1: L, x2: W - Rm, y1: Y(ir.threshold), y2: Y(ir.threshold), class: 'thr' }));
  // marks first, then labels where they collide with neither a mark nor another label
  const boxes = [];
  const sorted = pts.slice().sort((a, b) => (b.mark - a.mark) || (b.y - a.y));
  for (const p of sorted) {
    const cx = X(p.x), cy = Y(p.y);
    if (p.y2 != null && Number.isFinite(p.y2)) el.append(svg('line', { x1: cx, x2: cx, y1: cy, y2: Y(p.y2), class: 'rng' + (p.mark ? ' sel' : '') }), svg('line', { x1: cx - 5, x2: cx + 5, y1: Y(p.y2), y2: Y(p.y2), class: 'tick' + (p.y2 < (ir.threshold ?? -Infinity) ? ' bad' : '') }));
    boxes.push([cx - 6, cy - 6, cx + 6, cy + 6]);
  }
  for (const p of sorted) el.append(mark(shape(p.group), X(p.x), Y(p.y), 'pt' + (p.mark ? ' sel' : '')));
  const hit = (b) => boxes.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) || b[0] < L || b[2] > W;
  for (const p of sorted) {
    if (!p.label) continue;
    const cx = X(p.x), cy = Y(p.y), w = String(p.label).length * 5.9 + 4;
    const tries = [[cx + 8, cy - 7, 'start'], [cx - 8 - w, cy - 7, 'end'], [cx - w / 2, cy - 21, 'middle'], [cx - w / 2, cy + 8, 'middle']];
    for (const [bx, by, anchor] of tries) {
      const box = [bx, by, bx + w, by + 13];
      if (hit(box)) continue;
      boxes.push(box);
      el.append(svg('text', { x: anchor === 'start' ? bx : anchor === 'end' ? bx + w : cx, y: by + 10, 'text-anchor': anchor, class: 'lb' + (p.mark ? ' sel' : '') }, p.label));
      break;
    }
  }
  const legend = groups.length > 1 || ir.threshold != null ? h('div', { class: 'legend' },
    groups.length > 1 ? groups.map(g => h('span', null, (() => { const m = svg('svg', { viewBox: '0 0 14 14', width: 12, height: 12 }); m.append(mark(shape(g), 7, 7, 'pt')); return m; })(), g)) : null,
    ir.threshold != null ? h('span', null, h('i', { class: 'thr-key' }), String(ir.threshold)) : null) : null;
  return h('div', { class: 'wchart' }, el, legend);
}

global.GroveUI = { h, svg, esc, md, hl, inline, ui, renderWidget, stateMark };
})(window);
