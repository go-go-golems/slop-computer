/* Grove's widget DSL (ui.*) and the YAML printer: pure JavaScript, no DOM, no page (SLOP3-027 G3b).
   The page loads it as a script (window.GroveDSL) for the renderer in grove-ui.js; the assistant's
   sandbox loads the same text into QuickJS (bridge.js's prelude), where the assistant builds widgets
   as data and wb.pin sends their IR to the page. Live widgets (stored code run at render) are off. */
(function (root) {
'use strict';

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
  // live widgets ran stored code in every viewer's page as that viewer: off on a real lab (SLOP3-027 G3a)
  live: () => { throw new Error('ui.live is off: a live widget would run code in every viewer\'s page. Compute the rows now and pin a static widget.'); },
};
ui.ir = norm;


// yaml: a compact printer for the assistant's eval results
function yaml(v, depth = 0, seen = new WeakSet()) {
  const ind = '  '.repeat(depth);
  const scalar = x => {
    if (x === null || x === undefined) return 'null';
    if (typeof x === 'number') return Number.isFinite(x) ? String(Math.round(x * 1e5) / 1e5) : String(x);
    if (typeof x === 'boolean') return String(x);
    if (typeof x === 'function') return `[function ${x.name || ''}]`.replace(' ]', ']');
    if (typeof x === 'string') {
      if (x.includes('\n')) return '|\n' + x.split('\n').map(l => ind + '  ' + l).join('\n');
      return /^[\w .,:/()+\-·×→%'’]{0,120}$/.test(x) && x.trim() === x && x !== '' && !/^(true|false|null|-?\d)/.test(x) ? x : JSON.stringify(x);
    }
    return null;
  };
  const s = scalar(v); if (s !== null) return s;
  if (seen.has(v)) return '[circular]';
  if (depth > 5) return Array.isArray(v) ? `[array ${v.length}]` : '{…}';
  seen.add(v);
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    if (v.every(x => typeof x === 'number')) return '[' + v.slice(0, 64).map(scalar).join(', ') + (v.length > 64 ? `, … ${v.length - 64} items` : '') + ']';
    const items = v.slice(0, 60).map(x => ind + '- ' + yaml(x, depth + 1, seen).trimStart());
    if (v.length > 60) items.push(ind + `# … ${v.length - 60} more`);
    return '\n' + items.join('\n');
  }
  const keys = Object.keys(v);
  if (!keys.length) return '{}';
  const lines = keys.slice(0, 80).map(k => {
    const y = yaml(v[k], depth + 1, seen);
    return y.startsWith('\n') ? `${ind}${k}:${y}` : `${ind}${k}: ${y}`;
  });
  if (keys.length > 80) lines.push(ind + `# … ${keys.length - 80} more keys`);
  return (depth ? '\n' : '') + lines.join('\n');
}

const GroveDSL = { ui, norm, yaml };
if (typeof module !== 'undefined' && module.exports) module.exports = GroveDSL;
else root.GroveDSL = GroveDSL;
})(typeof window !== 'undefined' ? window : this);
