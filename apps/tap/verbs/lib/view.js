/* What a board's panels show, without a DOM (SLOP3-057). The page (js/render.js) draws
   with these functions and the CLI (board check --data) reports with them, so the two
   cannot disagree about a panel's value: round 2's r2b/flaky-tests board showed "0 tests"
   while the CLI's sample said tests=8.

   Rows arrive with their keys sorted (slop's JSON API writes Go maps), so a row's first
   key is not the query's first column: colsOf rebuilds the query's order from its spec. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TapView = factory();
})(this, function () {
  'use strict';

  /* ---------- numbers, units, time ---------- */
  // 12,345: by hand, because goja (the CLI) reads toLocaleString's argument as a radix
  function grouped(n) {
    const s = String(Math.abs(n));
    if (!/^\d+$/.test(s)) return String(n);
    let out = '';
    for (let i = 0; i < s.length; i++) { if (i && (s.length - i) % 3 === 0) out += ','; out += s[i]; }
    return (n < 0 ? '-' : '') + out;
  }
  function fmtNum(v) {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v !== 'number') return String(v);
    if (!isFinite(v)) return String(v);
    const a = Math.abs(v);
    if (Number.isInteger(v)) return grouped(v);
    if (a >= 100) return grouped(Math.round(v));
    if (a >= 10) return v.toFixed(1);
    if (a >= 1) return v.toFixed(2);
    return v.toPrecision(2);
  }
  function fmtUnit(v, u) {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v !== 'number' || !u) return fmtNum(v) + (u && typeof v === 'number' ? ' ' + u : '');
    const a = Math.abs(v);
    switch (u) {
      case 'ns': return a >= 1e6 ? fmtNum(v / 1e6) + ' ms' : a >= 1e3 ? fmtNum(v / 1e3) + ' µs' : fmtNum(v) + ' ns';
      case 'µs': case 'us': return a >= 1e6 ? fmtNum(v / 1e6) + ' s' : a >= 1e3 ? fmtNum(v / 1e3) + ' ms' : fmtNum(v) + ' µs';
      case 'ms': return a >= 1e4 ? fmtNum(v / 1e3) + ' s' : fmtNum(v) + ' ms';
      case 's': return a >= 120 ? fmtNum(v / 60) + ' min' : fmtNum(v) + ' s';
      case 'B': return a >= 1048576 ? fmtNum(v / 1048576) + ' MiB' : a >= 1024 ? fmtNum(v / 1024) + ' KiB' : fmtNum(v) + ' B';
      case 'KiB': return a >= 1048576 ? fmtNum(v / 1048576) + ' GiB' : a >= 1024 ? fmtNum(v / 1024) + ' MiB' : fmtNum(v) + ' KiB';
      case 'MiB': return a >= 1024 ? fmtNum(v / 1024) + ' GiB' : fmtNum(v) + ' MiB';
      case '%': return fmtNum(v) + '%';
      default: return fmtNum(v) + ' ' + u;
    }
  }
  const pad = (n, w) => String(n).padStart(w || 2, '0');
  function clock(ts, ms) { if (typeof ts !== 'number') return String(ts == null ? '—' : ts); const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + (ms ? '.' + pad(d.getMilliseconds(), 3) : ''); }
  function ago(ts) { const s = Math.round((Date.now() - ts) / 1000); return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; }

  /* ---------- columns ---------- */
  // a query's columns in the order the query names them (rows lose key order on the way)
  function colsOf(q, rows) {
    const sp = q && q.spec;
    const have = rows && rows[0] ? Object.keys(rows[0]) : [];
    let order = [];
    if (sp) {
      if (sp.count) order = ['v'];
      else if (sp.agg || sp.bucket || sp.groupBy) order = (sp.bucket ? ['t'] : []).concat(Object.keys(sp.groupBy || {}), Object.keys(sp.agg || { n: 1 }));
      else if (sp.select) order = Object.keys(sp.select);
      else if (sp.source === 'events') order = ['seq', 'ts', 'run', 'type', 'data'];
    }
    const out = order.filter((k) => have.indexOf(k) >= 0);
    have.forEach((k) => { if (out.indexOf(k) < 0 && !(k === 'data' && rows[0] && typeof rows[0].data === 'object')) out.push(k); });
    return sp && sp.source === 'derived' && !sp.select && !sp.agg ? out.filter((k) => ['seq', 'ts'].indexOf(k) < 0) : out;
  }

  /* ---------- the context runtime callbacks get ---------- */
  // hooks: { board: {rows, value, text}, rate(type), toast(msg) } — the page passes its own
  function ctx(ir, n, rows, hooks) {
    hooks = hooks || {};
    const attr = (k) => { const v = n.attrs[k]; return v && v._isParam ? ir.values[v.name] : v; };
    return {
      params: ir.values, rows: rows || [], row: rows && rows[0], node: n.id, attr,
      board: hooks.board || { rows: () => null, value: () => undefined, text: () => '—' },
      clock: (ts) => clock(ts), ago, fmt: (v) => fmtUnit(v, attr('unit')), num: fmtNum, unit: fmtUnit,
      rate: hooks.rate || (() => '—'), toast: hooks.toast || (() => {}), now: Date.now(),
    };
  }

  /* ---------- what a panel shows ---------- */
  // call(name, f, args, dflt): runs a ▶ callback; the page shows its exception on the panel
  function statValue(n, rows, q, call, c) {
    let v, column = null;
    if (n.fns.value) v = call('value', n.fns.value, [rows, c], null);
    else if (rows.length) { column = 'v' in rows[0] ? 'v' : colsOf(q, rows)[0]; v = column === undefined ? null : rows[0][column]; }
    else v = null;
    const text = n.fns.format ? String(call('format', n.fns.format, [v, c], v)) : fmtUnit(v, c.attr('unit'));
    return { v, text, column };
  }
  // a stat that may not show what its label says. Round 3, b/oversell-alert: an alerts stat over
  // tap.events('alert.orders') read "4,184", the seq of the first event (SLOP3-057). The query
  // decides, so a board says so before any event arrives too.
  function rawRows(q) {
    const sp = q && q.spec;
    return !!sp && !sp.count && !sp.agg && !sp.bucket && !sp.groupBy && !sp.select && !(sp.post && sp.post.length);
  }
  function statWarning(n, rows, q, column, v) {
    if (n.fns.value) return null;
    if (rawRows(q)) {
      const what = q.spec.source === 'derived' ? 'the rows of a view' : 'events';
      return 'this query returns ' + what + ', not a number' + (column ? ': the stat shows ' + column + '=' + (typeof v === 'number' ? fmtNum(v) : String(v)) + ' of the first one' : '') + '. Count them with .count(), or choose what to show with .value(rows => …)';
    }
    if (rows.length > 1) return 'first of ' + rows.length + ' rows: aggregate the query or use .value(…)';
    return null;
  }
  function cellText(n, k, v, c, r, call) {
    const f = n.fns['format:' + k], u = n.attrs['unit:' + k];
    const txt = f ? call('format ' + k, f, [v, c, r], v) : u ? fmtUnit(v, u) : v !== null && typeof v === 'object' ? JSON.stringify(v) : typeof v === 'number' ? fmtNum(v) : v;
    return txt === undefined || txt === null ? '—' : String(txt);
  }
  function tableRows(n, rows) {
    let data = rows.slice();
    if (n.attrs.sort) { const [k, d] = n.attrs.sort; data.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (d === 'desc' ? -1 : 1)); }
    if (n.attrs.limit) data = data.slice(0, n.attrs.limit);
    return data;
  }
  function tailLine(n, e, c, call) {
    const text = n.fns.format ? String(call('format', n.fns.format, [e, c], '')) : null;
    if (text !== null) return text;
    const data = e.data && typeof e.data === 'object' ? e.data : {};
    return [e.type].concat((n.attrs.columns || Object.keys(data)).slice(0, 7).map((k) => k + '=' + (typeof data[k] === 'object' ? JSON.stringify(data[k]) : String(data[k])))).join(' ');
  }

  const QUERY_KINDS = { stat: 1, table: 1, tail: 1, 'chart.line': 1, 'chart.bar': 1, 'chart.area': 1, timeline: 1, spark: 1, each: 1, json: 1, heat: 1 };

  // display(ir, data, hooks) → { nodeId: { kind, query, rows, column?, value?, text?, sub?, tone?, columns?, cells?, line?, errors } }
  // for every node that shows a query's rows (data: query id → rows; a missing id is skipped).
  // Every callback runs over every row the page would draw, so an error in row 9 is found too.
  function display(ir, data, hooks) {
    const out = {}, vals = {}, texts = {};
    const board = { rows: (id) => { const n = ir.nodes[id]; return n && n.query ? data[n.query] || [] : null; }, value: (id) => vals[id], text: (id) => texts[id] || fmtNum(vals[id]) };
    const H = Object.assign({}, hooks || {}, { board });
    const ids = (ir.order || Object.keys(ir.nodes)).filter((id) => { const n = ir.nodes[id]; return n && QUERY_KINDS[n.kind] && n.query && data[n.query] !== undefined; });
    const caller = (o) => (name, f, args, dflt) => {
      if (typeof f !== 'function') return f === undefined ? dflt : f;
      try { return f.apply(null, args); } catch (e) { if (o.errors.indexOf(name + ': ' + e.message) < 0) o.errors.push(name + ': ' + e.message); return dflt; }
    };
    // stats first: a sub or tone may read another panel's value (c.board.value(id))
    ids.forEach((id) => {
      const n = ir.nodes[id], rows = data[n.query] || [], q = ir.queries[n.query];
      const o = out[id] = { kind: n.kind, query: n.query, rows: rows.length, errors: [] };
      if (n.kind !== 'stat') return;
      const c = ctx(ir, n, rows, H);
      const s = statValue(n, rows, q, caller(o), c);
      vals[id] = s.v; texts[id] = s.text;
      o.value = s.v; o.text = s.text; if (s.column) o.column = s.column;
      const w = statWarning(n, rows, q, s.column, s.v);
      if (w) o.warning = w;
    });
    ids.forEach((id) => {
      const n = ir.nodes[id], rows = data[n.query] || [], q = ir.queries[n.query], o = out[id], call = caller(o);
      const c = ctx(ir, n, rows, H);
      if (n.kind === 'stat') {
        c.value = o.value;
        if (n.fns.sub !== undefined) o.sub = typeof n.fns.sub === 'string' ? n.fns.sub : String(call('sub', n.fns.sub, [o.value, c], '') || '');
        if (n.fns.tone !== undefined) o.tone = typeof n.fns.tone === 'string' ? n.fns.tone : call('tone', n.fns.tone, [o.value, c], 'ok');
      } else if (n.kind === 'table') {
        const cols = n.attrs.columns || colsOf(q, rows), rs = tableRows(n, rows).slice(0, 500);
        o.columns = cols;
        rs.forEach((r, i) => {
          const cells = cols.map((k) => cellText(n, k, r[k], c, r, call));
          if (i === 0) o.cells = cells;
          if (n.fns.tone) call('tone', n.fns.tone, [r, c], '');
          if (n.fns.highlight) call('highlight', n.fns.highlight, [r, c], false);
        });
      } else if (n.kind === 'tail') {
        rows.slice(0, n.attrs.limit || 30).forEach((e, i) => {
          const line = tailLine(n, e, c, call);
          if (i === 0) o.line = line;
          if (n.fns.tone) call('tone', n.fns.tone, [e, c], '');
        });
      } else {
        o.columns = colsOf(q, rows);
      }
    });
    return out;
  }

  // one short line: what the panel shows (for board check --data and the page agent)
  function shows(o) {
    if (!o) return '';
    if (o.kind === 'stat') return o.text + (o.column && o.column !== 'v' ? ' (' + o.column + ')' : '') + (o.sub ? ' · ' + o.sub : '');
    if (o.kind === 'table') return o.cells ? o.cells.map((x, i) => o.columns[i] + '=' + x).join(' ') : '';
    if (o.kind === 'tail') return o.line || '';
    return o.rows ? (o.columns || []).slice(0, 4).join(', ') : '';
  }

  return { fmtNum, fmtUnit, clock, ago, colsOf, ctx, statValue, statWarning, cellText, tableRows, tailLine, display, shows, QUERY_KINDS };
});
