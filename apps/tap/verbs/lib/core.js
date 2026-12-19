/* Tap core: shared by the page (window.TapCore), the actor (require('./verbs/lib/core.js')),
   the command-line verbs and the node tests. No DOM, no slop capabilities.

   - durations, names, the YAML printer the agent reads
   - symbolic expressions: a Proxy row whose property reads build SQL (⚙ build time)
   - queries: immutable builders over events / derived rows, compiled to SQL + args
   - handlers: compile a handler spec (lambdas as source) and run it over events (▶) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TapCore = factory();
})(this, function () {
  'use strict';

  /* ---------- small utilities ---------- */
  const DUR = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 };
  function dur(v, who) {
    if (typeof v === 'number' && isFinite(v) && v >= 0) return v;
    const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)\s*$/.exec(String(v));
    if (!m) throw new TypeError((who || 'duration') + '(' + JSON.stringify(v) + '): a duration is a number of ms or "500ms", "1s", "5m", "2h"');
    return Math.round(Number(m[1]) * DUR[m[2]]);
  }
  function lev(a, b) {
    const d = []; for (let i = 0; i <= a.length; i++) d[i] = [i];
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  function nearest(name, list) {
    const nm = String(name).toLowerCase();
    const pre = list.filter((n) => n.length >= 3 && nm.length >= 3 && (nm.indexOf(n.toLowerCase()) === 0 || n.toLowerCase().indexOf(nm) === 0));
    if (pre.length) return pre.sort((a, b) => Math.abs(a.length - nm.length) - Math.abs(b.length - nm.length))[0];
    let best = null; for (const n of list) { const s = lev(String(name), n); if (!best || s < best[0]) best = [s, n]; }
    return best && best[0] <= Math.max(2, Math.floor(String(name).length / 3)) ? best[1] : null;
  }
  const NAME = /^[a-z][a-z0-9_-]{0,63}$/;
  const TYPE = /^[A-Za-z][A-Za-z0-9_.:-]{0,95}$/;
  function globRe(g) { return new RegExp('^' + String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$'); }
  function typeMatcher(on) {
    const list = (Array.isArray(on) ? on : [on]).map(String);
    const res = list.map(globRe);
    return (t) => res.some((r) => r.test(t));
  }

  /* ---------- YAML (what the agent and the CLI read) ---------- */
  function yaml(v, depth, seen) {
    depth = depth || 0; seen = seen || new Set();
    const ind = '  '.repeat(depth);
    const scalar = (x) => {
      if (x === null || x === undefined) return 'null';
      if (typeof x === 'number') return isFinite(x) ? String(Math.round(x * 1e4) / 1e4) : String(x);
      if (typeof x === 'boolean') return String(x);
      if (typeof x === 'function') return 'λ';
      if (typeof x === 'string') {
        if (x.indexOf('\n') >= 0) return '|\n' + x.split('\n').map((l) => ind + '  ' + l).join('\n');
        return /^[\w .,:/()+\-·×→%'@#<>=µ]{0,160}$/.test(x) && x.trim() === x && x !== '' && !/^(true|false|null|-?\d)/.test(x) ? x : JSON.stringify(x);
      }
      return null;
    };
    const s = scalar(v); if (s !== null) return s;
    if (v && v._isQuery) return yaml(v.describe(), depth, seen);
    if (v && typeof v.toYAMLValue === 'function') return yaml(v.toYAMLValue(), depth, seen);
    if (seen.has(v)) return '[circular]';
    if (depth > 6) return Array.isArray(v) ? '[' + v.length + ' items]' : '{…}';
    seen.add(v);
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      if (v.every((x) => x === null || typeof x !== 'object')) return '[' + v.slice(0, 80).map((x) => scalar(x)).join(', ') + (v.length > 80 ? ', … ' + (v.length - 80) + ' more' : '') + ']';
      const items = v.slice(0, 60).map((x) => ind + '- ' + yaml(x, depth + 1, seen).replace(/^\n/, '').replace(/^\s+/, ''));
      if (v.length > 60) items.push(ind + '# … ' + (v.length - 60) + ' more');
      return '\n' + items.join('\n');
    }
    const keys = Object.keys(v).filter((k) => k[0] !== '_');
    if (!keys.length) return '{}';
    const lines = keys.slice(0, 80).map((k) => {
      const y = yaml(v[k], depth + 1, seen);
      // a key YAML would misread (# starts a comment) is quoted
      const kk = /^[#&*!|>'"%@`?,[\]{}-]|: | #|^\s|\s$|^$/.test(k) ? JSON.stringify(k) : k;
      return y.charAt(0) === '\n' ? ind + kk + ':' + y : ind + kk + ': ' + y;
    });
    if (keys.length > 80) lines.push(ind + '# … ' + (keys.length - 80) + ' more keys');
    return (depth ? '\n' : '') + lines.join('\n');
  }

  /* ---------- symbolic expressions (⚙ build time) ---------- */
  // An expression is a plain node: {k: 'col'|'path'|'lit'|'param'|'op'|'fn'|'agg'|'bool'|'not'|'when'|'runStart', …}.
  // E(node) wraps it in a Proxy: properties extend a JSON path, methods build bigger nodes.
  const IS_EXPR = typeof Symbol === 'function' ? Symbol('tapExpr') : '__tapExpr';
  const AGGS = ['count', 'countDistinct', 'avg', 'sum', 'min', 'max', 'p', 'last', 'first'];
  const BINOPS = { gt: '>', gte: '>=', lt: '<', lte: '<=', eq: '=', ne: '!=', like: 'LIKE', glob: 'GLOB', add: '+', sub: '-', mul: '*', div: '/', mod: '%' };
  const FNS = { round: 'round', lower: 'lower', upper: 'upper', abs: 'abs', length: 'length', num: 'num', int: 'int', str: 'str', coalesce: 'coalesce' };
  const NUMBER_METHODS = ['toFixed', 'toPrecision', 'toLocaleString', 'toExponential'];
  const STRING_METHODS = ['slice', 'substring', 'toLowerCase', 'toUpperCase', 'trim', 'split', 'startsWith', 'endsWith', 'includes', 'indexOf', 'replace', 'padStart', 'charAt'];

  function lit(v) {
    checkNotAggMethod(v);
    if (typeof v === 'function' && !isExpr(v)) throw new TypeError('a function where a value is expected. Lambdas go where a row is given: .agg({ n: e => x.countDistinct(e.data.comm) }), .where(e => …); x.when, x.and and the comparison methods take expressions: x.when(e.data.ok.eq(true), 1, 0)');
    return isExpr(v) ? v[IS_EXPR] : v && v._isParam ? { k: 'param', name: v.name } : { k: 'lit', v: v };
  }
  function isExpr(v) { return !!(v && (typeof v === 'object' || typeof v === 'function') && v[IS_EXPR]); }
  function nodeOf(v) { return isExpr(v) ? v[IS_EXPR] : lit(v); }
  function describeNode(n) {
    if (!n) return '?';
    switch (n.k) {
      case 'col': return 'e.' + n.name;
      case 'path': return (n.base === 'data' ? 'e.data' : 'e') + n.path.map((p) => typeof p === 'number' ? '[' + p + ']' : '.' + p).join('');
      case 'param': return 'p.' + n.name;
      default: return 'this expression';
    }
  }

  function E(node, ctx) {
    const target = function () {};
    return new Proxy(target, {
      get(_, name) {
        if (name === IS_EXPR) return node;
        if (typeof name === 'string' && name.slice(0, 3) === '_is') return undefined;
        if (name === 'then' || name === 'constructor' || name === 'toJSON' || name === 'asymmetricMatch' || name === 'nodeType' || name === '$$typeof') return name === 'toJSON' ? () => node : undefined;
        if (typeof name === 'symbol') {
          if (name === Symbol.toPrimitive) return () => { throw comparisonError(node); };
          return undefined;
        }
        if (name === 'valueOf' || name === 'toString') return () => { throw comparisonError(node); };
        if (NUMBER_METHODS.indexOf(name) >= 0) throw new TypeError(name + ' is a number method; ' + describeNode(node) + ' is a column here (⚙ build time). Format on the panel with .format(v => v.' + name + '(…)) (▶), or round in SQL with .round(n).');
        if (STRING_METHODS.indexOf(name) >= 0 && node.k !== 'lit') throw new TypeError(name + ' is a string method; ' + describeNode(node) + ' is a column here (⚙ build time). Use .like(\'abc%\') or .lower() in SQL, or .map(r => …) on the rows (▶).');
        if (BINOPS[name]) return (b) => { noLambda(name, [b]); return E({ k: 'op', op: BINOPS[name], a: node, b: nodeOf(b) }, ctx); };
        if (FNS[name]) return function () { return E({ k: 'fn', fn: FNS[name], args: [node].concat(Array.prototype.slice.call(arguments).map(nodeOf)) }, ctx); };
        if (name === 'in') return (list) => E({ k: 'in', a: node, list: list && list._isParam ? { k: 'param', name: list.name } : isExpr(list) ? nodeOf(list) : (Array.isArray(list) ? list : [list]).map(nodeOf) }, ctx);
        if (name === 'between') return (lo, hi) => E({ k: 'between', a: node, lo: nodeOf(lo), hi: nodeOf(hi) }, ctx);
        if (name === 'isNull') return () => E({ k: 'isNull', a: node }, ctx);
        if (name === 'notNull') return () => E({ k: 'not', a: { k: 'isNull', a: node } }, ctx);
        if (name === 'and' || name === 'or') return function () { noLambda(name, Array.prototype.slice.call(arguments)); return E({ k: 'bool', op: name.toUpperCase(), args: [node].concat(Array.prototype.slice.call(arguments).map(nodeOf)) }, ctx); };
        if (name === 'not') return () => E({ k: 'not', a: node }, ctx);
        if (name === 'p') return (pct) => { if (!(pct > 0 && pct <= 100)) throw new TypeError('p(n): a percentile between 1 and 100; got ' + JSON.stringify(pct)); return E({ k: 'agg', fn: 'p', pct: Number(pct), a: node }, ctx); };
        if (name === 'series') return (d, how) => {
          how = how || 'avg';
          if (['avg', 'count', 'sum', 'min', 'max'].indexOf(how) < 0) throw new TypeError("series(bucket, how): how is avg, count, sum, min or max; got " + JSON.stringify(how));
          return E({ k: 'agg', fn: 'series', ms: dur(d, 'series'), how, a: node }, ctx);
        };
        // synthesis of rounds 1-3: e.data.ret.ne(0).count() counted every row (false is not NULL)
        if (name === 'count' && (node.k === 'op' && /^(>|>=|<|<=|=|!=|LIKE|GLOB)$/.test(node.op) || node.k === 'bool' || node.k === 'not' || node.k === 'in' || node.k === 'between' || node.k === 'isNull'))
          return () => { throw new TypeError('.count() on a condition counts every row it is not NULL for, false included. Count the rows where it holds: x.countIf(e => …), or x.when(condition, 1).count()'); };
        if (AGGS.indexOf(name) >= 0) return aggMethod(node, name, ctx);
        if (name === 'at' || name === '$') return (key) => E(extend(node, key, ctx), ctx);
        // a property: one more step into the JSON
        return E(extend(node, name, ctx), ctx);
      },
      apply() {
        const last = node.k === 'path' ? String(node.path[node.path.length - 1]) : '';
        const MISS = { neq: 'ne', notEq: 'ne', ge: 'gte', le: 'lte', equals: 'eq', contains: 'like', includes: 'like', startsWith: 'like', endsWith: 'like', length: 'str().length is not SQL; count with x.count()', toFixed: 'round' };
        const near = last ? (MISS[last] || nearest(last, METHODS)) : null;
        throw new TypeError(describeNode(node) + ' is not a function' + (last ? ': "' + last + '" was read as a JSON field' + (near ? '. Did you mean .' + near + '(…)?' : '') : '') + ' Column methods: ' + METHODS.join(' ') + '.');
      },
      set() { throw new TypeError('expressions are immutable'); },
    });
  }
  // e.data.max is the aggregate max() of e.data, not a field named max (round 1: four runs
  // had JSON fields named max, count, sum). The method is kept; any other use of it says
  // how to read the field: e.data.at('max').
  function aggMisuse(node, name) {
    const base = describeNode(node);
    return new TypeError(base + '.' + name + ' is the aggregate ' + name + '() of ' + base + ', not a field. A JSON field named ' + name + ' is ' + base + ".at('" + name + "')" + (name === 'max' || name === 'min' || name === 'sum' || name === 'avg' ? ", and its aggregate " + base + ".at('" + name + "')." + name + '()' : '') + '.');
  }
  function aggMethod(node, name, ctx) {
    const f = function () { return E({ k: 'agg', fn: name, a: node }, ctx); };
    return new Proxy(f, {
      get(t, p) {
        if (p === AGG_OF) return { node, name };
        if (typeof p === 'symbol' || p === 'call' || p === 'apply' || p === 'bind' || p === 'length' || p === 'name' || p === 'prototype' || p === 'toString') return t[p];
        if (p === 'then' || p === 'toJSON' || p === 'constructor' || p === '$$typeof' || p === 'nodeType' || p === 'asymmetricMatch') return undefined;
        throw aggMisuse(node, name);
      },
    });
  }
  const AGG_OF = typeof Symbol === 'function' ? Symbol('tapAggOf') : '__tapAggOf';
  function checkNotAggMethod(v) { const a = v && typeof v === 'function' && v[AGG_OF]; if (a) throw aggMisuse(a.node, a.name); }
  const METHODS = ['gt', 'gte', 'lt', 'lte', 'eq', 'ne', 'in', 'between', 'like', 'glob', 'isNull', 'notNull', 'and', 'or', 'not', 'add', 'sub', 'mul', 'div', 'mod', 'round', 'abs', 'lower', 'upper', 'num', 'int', 'str', 'avg', 'sum', 'min', 'max', 'count', 'first', 'last', 'p', 'series'];
  // a lambda passed where an expression belongs: say which method and what to write
  function noLambda(name, args) {
    if (args.some((a) => typeof a === 'function' && !isExpr(a))) throw new TypeError('.' + name + '(…) takes an expression, not a lambda: the row is already in scope, so write .' + name + '(e.data.ret.ne(0)) inside the where\'s e => …, or x.' + (name === 'and' || name === 'or' ? name : 'and') + '(a, b) with expressions');
  }
  function extend(node, key, ctx) {
    const k = /^\d+$/.test(String(key)) ? Number(key) : String(key);
    if (node.k === 'path') return { k: 'path', base: node.base, path: node.path.concat([k]) };
    if (node.k === 'col' && node.name === 'data') return { k: 'path', base: 'data', path: [k] };
    throw new TypeError(describeNode(node) + ' has no field "' + key + '"' + (ctx && ctx.source === 'events' ? '; JSON fields are under e.data (e.data.' + key + ').' : '.'));
  }
  function comparisonError(node) {
    return new TypeError(describeNode(node) + ' is a column while the query is built (⚙), not a value. Compare with a method: ' + describeNode(node) + '.gt(100), .eq(…), .in([…]). For JavaScript on real rows, use .filter(r => …) after .select(…) (▶).');
  }

  const EVENT_COLS = ['seq', 'ts', 'run', 'source', 'type', 'data'];
  const DERIVED_COLS = ['view', 'key', 'seq', 'ts', 'run', 'data'];
  // the symbolic row a query lambda receives
  function row(source) {
    const ctx = { source };
    const cols = source === 'events' ? EVENT_COLS : DERIVED_COLS;
    return new Proxy({}, {
      get(_, name) {
        if (typeof name === 'symbol') { if (name === Symbol.toPrimitive) return () => { throw new TypeError('a row is not a value while the query is built (⚙); read a column: e.data.lat_us'); }; return undefined; }
        if (name === 'then' || name === 'toJSON') return undefined;
        if (cols.indexOf(name) >= 0) return E({ k: 'col', name }, ctx);
        if (source === 'derived') return E({ k: 'path', base: 'data', path: [String(name)] }, ctx);
        // r2: e.and(…) to combine conditions
        if (name === 'and' || name === 'or' || name === 'not') throw new TypeError('a row has no .' + name + ': combine conditions on them, e.data.cpu.eq(2).' + name + '(e.run.eq(\'boot-19\')), or x.' + name + '(a, b)');
        const near = nearest(name, cols);
        throw new TypeError('events have ' + cols.join(', ') + '; "' + name + '" is not one of them.' + (near ? ' Did you mean e.' + near + '?' : ' JSON fields are under e.data: e.data.' + name + '.'));
      },
    });
  }
  // the symbolic params a query lambda receives as its second argument
  function paramsProxy(known) {
    return new Proxy({}, {
      get(_, name) {
        if (typeof name === 'symbol' || name === 'then' || name === 'toJSON') return undefined;
        if (known && known.indexOf(name) < 0) {
          const near = nearest(name, known);
          throw new TypeError('this board has no param "' + name + '".' + (near ? ' Did you mean p.' + near + '?' : ' Params: ' + (known.join(', ') || 'none') + '.'));
        }
        return E({ k: 'param', name: String(name) }, {});
      },
    });
  }
  // a lambda made by x.countDistinct(fn), x.max(fn) …: its source is the call that made it, so a
  // node rebuilt from source (widgets, tiles, exports) makes it again (synthesis of rounds 1-3)
  // a lambda x.countIf(e => …), x.max(e => …) … returns: it also takes the arithmetic of an
  // expression, applied to what it returns per row (four round 2 runs: "x.countIf(...).mul is
  // not a function"); a lambda argument is called with the row too (….div(x.count()))
  const ARITH = ['add', 'sub', 'mul', 'div', 'mod', 'round', 'abs', 'num', 'int'];
  // an argument as source text: an expression refuses String() (comparisons in JavaScript are a mistake)
  const argText = (a) => { try { return typeof a === 'function' && !isExpr(a) ? String(a) : isExpr(a) ? exprSrc(nodeOf(a)) : JSON.stringify(a); } catch (e) { return '…'; } };
  function lamOf(f, text) {
    f.toString = () => text;
    ARITH.forEach((m) => {
      f[m] = function () {
        const args = Array.prototype.slice.call(arguments);
        return lamOf((r, p) => {
          const v = f(r, p), e = isExpr(v) ? v : E(nodeOf(v), {});
          return e[m].apply(null, args.map((a) => (typeof a === 'function' && !isExpr(a) ? a(r, p) : a)));
        }, text + '.' + m + '(' + args.map(argText).join(', ') + ')');
      };
    });
    return f;
  }
  const x = {
    count: () => E({ k: 'agg', fn: 'count' }, {}),
    // a lambda is fine too (agg calls it with the row): x.countDistinct(e => e.data.comm)
    countDistinct: (e) => typeof e === 'function' && !isExpr(e) ? lamOf((r, p) => x.countDistinct(e(r, p)), 'x.countDistinct(' + String(e) + ')') : E({ k: 'agg', fn: 'countDistinct', a: nodeOf(e) }, {}),
    lit: (v) => E({ k: 'lit', v }, {}),
    and: function () { return E({ k: 'bool', op: 'AND', args: Array.prototype.slice.call(arguments).map(nodeOf) }, {}); },
    or: function () { return E({ k: 'bool', op: 'OR', args: Array.prototype.slice.call(arguments).map(nodeOf) }, {}); },
    not: (a) => E({ k: 'not', a: nodeOf(a) }, {}),
    // without an else, NULL: sum() and count() skip it (x.when(cond, e.data.ms).sum() sums only the matching rows)
    when: (c, a, b) => E({ k: 'when', c: nodeOf(c), a: nodeOf(a), b: b === undefined ? { k: 'lit', v: null } : nodeOf(b) }, {}),
    runStart: (r) => E({ k: 'runStart', run: nodeOf(r) }, {}),
    now: () => E({ k: 'now' }, {}),
  };
  // x.max(e => e.ts) is e => e.ts.max() (r2: "x.max is not a function"); x.p(95, e => …) likewise
  ['max', 'min', 'sum', 'avg'].forEach((fn) => {
    x[fn] = (f) => {
      if (typeof f === 'function' && !isExpr(f)) return lamOf((r, p) => { const v = f(r, p); return (isExpr(v) ? v : E(nodeOf(v), {}))[fn](); }, 'x.' + fn + '(' + String(f) + ')');
      if (isExpr(f)) return f[fn]();
      throw new TypeError('x.' + fn + '(e => e.data.lat_us): a lambda that picks the column (or e => e.data.lat_us.' + fn + '())');
    };
  });
  // x.countIf(e => e.data.ret.ne(0)): the rows where a condition holds (CASE WHEN … THEN 1 END, counted)
  x.countIf = (f) => {
    if (typeof f === 'function' && !isExpr(f)) return lamOf((r, p) => x.when(f(r, p), 1).count(), 'x.countIf(' + String(f) + ')');
    if (isExpr(f)) return x.when(f, 1).count();
    throw new TypeError('x.countIf(e => e.data.ret.ne(0)): a condition, or a lambda that makes one');
  };
  // x.pct(e => cond): the percentage (0-100) of the group's rows where cond holds; NULL for an
  // empty group. CAST first: SQLite divides integers as integers.
  x.pct = (f) => {
    if (typeof f === 'function' && !isExpr(f)) return lamOf((r, p) => x.when(f(r, p), 1).count().num().mul(100).div(x.count()), 'x.pct(' + String(f) + ')');
    if (isExpr(f)) return x.when(f, 1).count().num().mul(100).div(x.count());
    throw new TypeError('x.pct(e => e.data.status.gte(500)): the percentage (0-100) of rows where a condition holds');
  };
  x.p = (n, f) => {
    if (typeof f === 'function' && !isExpr(f)) return lamOf((r, p) => { const v = f(r, p); return (isExpr(v) ? v : E(nodeOf(v), {})).p(n); }, 'x.p(' + JSON.stringify(n) + ', ' + String(f) + ')');
    throw new TypeError('x.p(95, e => e.data.lat_us): the percentile, then a lambda that picks the column');
  };

  function hasAgg(n) {
    if (!n || typeof n !== 'object') return false;
    if (n.k === 'agg') return true;
    return ['a', 'b', 'c', 'lo', 'hi', 'run'].some((k) => hasAgg(n[k])) || (n.args || []).some(hasAgg) || (Array.isArray(n.list) && n.list.some(hasAgg));
  }
  function paramsIn(n, out) {
    out = out || [];
    if (!n || typeof n !== 'object') return out;
    if (n.k === 'param' && out.indexOf(n.name) < 0) out.push(n.name);
    ['a', 'b', 'c', 'lo', 'hi', 'run', 'list'].forEach((k) => { if (n[k] && typeof n[k] === 'object') paramsIn(n[k], out); });
    (n.args || []).forEach((a) => paramsIn(a, out));
    if (Array.isArray(n.list)) n.list.forEach((a) => paramsIn(a, out));
    return out;
  }

  /* ---------- SQL generation ---------- */
  function jsonPath(path) {
    return '$' + path.map((p) => typeof p === 'number' ? '[' + p + ']' : /^[A-Za-z_][A-Za-z0-9_]*$/.test(p) ? '.' + p : '."' + p.replace(/"/g, '') + '"').join('');
  }
  const q1 = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  function paramValue(name, cx) {
    if (!cx.params || !(name in cx.params)) throw new TypeError('param "' + name + '" has no value; declare it on the board with .params(param.…(\'' + name + '\', …))');
    return cx.params[name];
  }
  function sqlOf(n, cx) {
    switch (n.k) {
      case 'col': return cx.qualify ? cx.table + '.' + n.name : n.name;
      case 'out': return qi(n.name);
      case 'path': return 'json_extract(' + (cx.qualify ? cx.table + '.' : '') + n.base + ', ' + q1(jsonPath(n.path)) + ')';
      case 'lit': {
        let v = n.v; if (typeof v === 'boolean') v = v ? 1 : 0;
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'object') v = JSON.stringify(v);
        cx.args.push(v); return '?';
      }
      case 'param': {
        let v = paramValue(n.name, cx); if (typeof v === 'boolean') v = v ? 1 : 0;
        if (v === null || v === undefined) return 'NULL';
        cx.args.push(v); return '?';
      }
      case 'op': return '(' + sqlOf(n.a, cx) + ' ' + n.op + ' ' + sqlOf(n.b, cx) + ')';
      case 'in': {
        let list = n.list;
        if (list && list.k === 'param') list = [].concat(paramValue(list.name, cx)).map((v) => ({ k: 'lit', v }));
        if (!list.length) return '0';
        return '(' + sqlOf(n.a, cx) + ' IN (' + list.map((l) => sqlOf(l, cx)).join(', ') + '))';
      }
      case 'between': return '(' + sqlOf(n.a, cx) + ' BETWEEN ' + sqlOf(n.lo, cx) + ' AND ' + sqlOf(n.hi, cx) + ')';
      case 'isNull': return '(' + sqlOf(n.a, cx) + ' IS NULL)';
      case 'not': return '(NOT ' + sqlOf(n.a, cx) + ')';
      case 'bool': return '(' + n.args.map((a) => sqlOf(a, cx)).join(' ' + n.op + ' ') + ')';
      case 'when': return '(CASE WHEN ' + sqlOf(n.c, cx) + ' THEN ' + sqlOf(n.a, cx) + ' ELSE ' + sqlOf(n.b, cx) + ' END)';
      case 'fn': {
        const a = n.args.map((x) => sqlOf(x, cx));
        if (n.fn === 'num') return 'CAST(' + a[0] + ' AS REAL)';
        if (n.fn === 'int') return 'CAST(' + a[0] + ' AS INTEGER)';
        if (n.fn === 'str') return 'CAST(' + a[0] + ' AS TEXT)';
        return n.fn + '(' + a.join(', ') + ')';
      }
      case 'runStart': {
        // the outer row's columns are qualified: unqualified, they would bind to rs
        const was = cx.qualify; cx.qualify = true;
        try { return '(SELECT min(rs.ts) FROM events AS rs WHERE rs.run = ' + sqlOf(n.run, cx) + ')'; } finally { cx.qualify = was; }
      }
      case 'now': cx.args.push(cx.now || Date.now()); return '?';
      case 'agg': if (cx.allowAgg) return aggSql(n, cx); throw new TypeError('an aggregate (' + n.fn + ') belongs in .agg({…}), not in .where or .select');
      default: throw new TypeError('unknown expression ' + JSON.stringify(n.k));
    }
  }

  /* ---------- queries ---------- */
  const QUERY_METHODS = ['run', 'since', 'until', 'where', 'select', 'bucket', 'groupBy', 'agg', 'having', 'order', 'latest', 'limit', 'count', 'map', 'filter', 'id', 'doc', 'toSQL', 'explain', 'reads', 'describe', 'spec', 'version', 'rows'];
  function Q(spec) {
    const s = Object.freeze(Object.assign({ where: [], post: [], docs: [] }, spec));
    const next = (patch) => Q(Object.assign({}, s, patch));
    const known = () => s.knownParams || null;
    const lam = (fn, what) => {
      if (typeof fn !== 'function') throw new TypeError('query.' + what + '(fn): pass a lambda of the row, e => …; got ' + typeof fn);
      return fn(row(s.source), paramsProxy(known()));
    };
    const api = {
      _isQuery: true,
      get _spec() { return s; },
      run: (r) => next({ run: r && r._isParam ? { param: r.name } : r === undefined || r === null || r === '' ? null : { value: String(r) } }),
      since: (d) => next({ since: d && d._isParam ? { param: d.name } : { ms: dur(d, 'since') } }),
      until: (d) => next({ until: d && d._isParam ? { param: d.name } : { ms: dur(d, 'until') } }),
      where: (fn) => {
        let r;
        try { r = nodeOf(lam(fn, 'where')); }
        catch (e) {
          // r2c/flaky-tests: .where(r => r.failed.gt(0)) on an output of .agg
          const m = /"(\w+)" is not one of them/.exec(String(e && e.message || '')), aggs = Object.keys(s.agg || {}), keys = Object.keys(s.groupBy || {});
          if (m && (aggs.indexOf(m[1]) >= 0 || keys.indexOf(m[1]) >= 0)) throw new TypeError(m[1] + ' is an output of .' + (aggs.indexOf(m[1]) >= 0 ? 'agg' : 'groupBy') + '; .where filters events before they are grouped. Filter the groups with .having(r => r.' + m[1] + (aggs.indexOf(m[1]) >= 0 ? '.gt(0)' : '.eq(…)') + ').');
          throw e;
        }
        if (hasAgg(r)) throw new TypeError('where(…) filters rows; an aggregate like .avg() or .p(95) belongs in .agg({…})');
        return next({ where: s.where.concat([r]) });
      },
      select: (fn) => {
        if (s.agg) throw new TypeError('.select(…) after .agg(…): .agg already names the output columns; keep the ones you want in .agg({ … }), or pick one on the panel with .value((rows) => …)');
        const r = lam(fn, 'select');
        const cols = isExpr(r) ? { v: nodeOf(r) } : mapObj(r, (v, k) => { checkNotAggMethod(v); if (!isExpr(v) && (v === null || typeof v === 'object' || typeof v === 'function')) throw new TypeError('select: "' + k + '" must be a column expression like e.data.' + k + " (a field named like a method: e.data.at('" + k + "'))"); return nodeOf(v); });
        return next({ select: cols });
      },
      bucket: (d, o) => {
        let by = null;
        if (o && o.by) {
          const r = lam(o.by, 'bucket by');
          if (!isExpr(r)) throw new TypeError(".bucket(d, { by }): by is the time to bucket (an expression like e.ts.sub(x.runStart(e.run))), not an object. To bucket per run or per CPU too, group first: .groupBy(e => ({ run: e.run })).bucket('1s')");
          by = nodeOf(r);
        }
        return next({ bucket: { ms: dur(d, 'bucket'), by } });
      },
      groupBy: (fn) => {
        const r = lam(fn, 'groupBy');
        if (isExpr(r)) throw new TypeError('groupBy(e => ({ name: e.data.x })): return an object of named columns');
        return next({ groupBy: mapObj(r, (v) => { checkNotAggMethod(v); return nodeOf(v); }) });
      },
      agg: (o) => {
        if (!o || typeof o !== 'object') throw new TypeError('agg({ name: x.count(), p95: e => e.data.v.p(95) })');
        const aggs = mapObj(o, (v, k) => {
          checkNotAggMethod(v);
          let r = typeof v === 'function' && !isExpr(v) ? v(row(s.source), paramsProxy(known())) : v;
          checkNotAggMethod(r);
          // e => x.countDistinct(e => e.data.comm) returns a lambda: call it too (synthesis of rounds 1-3)
          if (typeof r === 'function' && !isExpr(r)) r = r(row(s.source), paramsProxy(known()));
          const n = nodeOf(r);
          if (!hasAgg(n)) throw new TypeError('agg: "' + k + '" must be an aggregate: x.count(), e => e.data.' + k + '.avg(), .p(95), .max() …');
          return n;
        });
        return next({ agg: aggs });
      },
      order: (f, dir) => next({ order: { by: typeof f === 'string' ? { k: 'out', name: f } : nodeOf(lam(f, 'order')), dir: String(dir || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC' } }),
      latest: (n) => {
        // r2: .order('n', 'desc').latest(2) after .agg returned every group
        if (s.agg || s.groupBy || s.bucket) throw new TypeError('.latest(n) keeps the newest n events (by seq); rows of .agg have no seq. The top groups: .order(\'n\', \'desc\').limit(' + (Number(n) || 1) + ')');
        return next({ latest: Math.max(1, Math.min(10000, Number(n) || 1)) });
      },
      limit: (n) => next({ limit: Math.max(1, Math.min(10000, Number(n) || 1)) }),
      count: () => {
        if (s.post.length) throw new TypeError('.count() counts in SQL, but .' + s.post[s.post.length - 1].op + '() runs in the page after SQL. Filter the groups in SQL with .having(r => r.slow.gte(4)).count(), or count the rows on a stat: .value((v, c) => c.rows.length)');
        return next({ count: true });
      },
      // a filter on the output of agg/bucket/groupBy, in SQL: .having(r => r.slow.gte(4))
      having: (fn) => {
        if (!(s.agg || s.bucket || s.groupBy)) throw new TypeError('.having(r => …) filters the groups of .agg/.bucket/.groupBy; for single events use .where(e => …)');
        if (typeof fn !== 'function') throw new TypeError('.having(r => r.n.gte(4)): a function of the output row');
        const out = new Proxy({}, { get: (t, name) => typeof name === 'symbol' || String(name).startsWith('_') ? undefined : E({ k: 'out', name: String(name) }, {}) });
        return next({ having: (s.having || []).concat([nodeOf(fn(out, paramsProxy(known())))]) });
      },
      map: (fn) => { if (typeof fn !== 'function') throw new TypeError('map(r => …) takes a function of each row (▶ runtime)'); return next({ post: s.post.concat([{ op: 'map', fn }]) }); },
      filter: (fn) => { if (typeof fn !== 'function') throw new TypeError('filter(r => …) takes a predicate of each row (▶ runtime)'); return next({ post: s.post.concat([{ op: 'filter', fn }]) }); },
      id: (name) => next({ id: String(name) }),
      doc: (d) => next({ docs: s.docs.concat([d]) }),
      version: (v) => next({ version: v }),
      params: (names) => next({ knownParams: names }),
      toSQL: (params, opts) => compile(s, params || {}, opts),
      explain: (params, opts) => {
        const c = compile(s, params || {}, opts);
        return { sql: c.sql, args: c.args, reads: c.reads, params: c.params, post: s.post.map((p) => p.op), percentiles: c.window ? 'nearest rank, in SQL (window functions)' : undefined };
      },
      reads: () => reads(s),
      describe: () => ({ query: s.source === 'events' ? 'events(' + (s.types ? s.types.join(',') : '*') + ')' : 'derived(' + s.view + ')', id: s.id, run: s.run, since: s.since, count: s.count || undefined, latest: s.latest, limit: s.limit, select: s.select ? Object.keys(s.select) : undefined, agg: s.agg ? Object.keys(s.agg) : undefined, groupBy: s.groupBy ? Object.keys(s.groupBy) : undefined, bucket: s.bucket ? s.bucket.ms + 'ms' : undefined, post: s.post.length ? s.post.map((p) => p.op) : undefined }),
      spec: () => s,
    };
    api._withSrc = (src) => Q(Object.assign({}, s, { src }));
    return new Proxy(api, {
      get(t, name) {
        if (typeof name === 'symbol') return t[name];
        if (TRACKED.indexOf(name) >= 0) return function () {
          const args = Array.prototype.slice.call(arguments);
          const r = t[name].apply(null, args);
          return r && r._isQuery && s.src ? r._withSrc(s.src + '.' + name + '(' + args.map(srcOf).join(', ') + ')') : r;
        };
        if (name in t) return t[name];
        if (name.charAt(0) === '_') return undefined;
        if (name === 'then' || name === 'toJSON' || name === 'constructor' || name === 'asymmetricMatch' || name === 'nodeType' || name === '$$typeof' || name === 'inspect') return undefined;
        const near = nearest(name, QUERY_METHODS);
        throw new TypeError('query has no method "' + name + '".' + (near ? ' Did you mean "' + near + '"?' : ' Methods: ' + QUERY_METHODS.join(', ') + '.'));
      },
      set() { throw new TypeError('queries are immutable; every call returns a new one. Use q = q.since(…).'); },
    });
  }
  const TRACKED = ['run', 'since', 'until', 'where', 'select', 'bucket', 'groupBy', 'agg', 'having', 'order', 'latest', 'limit', 'count', 'map', 'filter', 'id', 'doc', 'version'];
  // srcOf(v): JavaScript that rebuilds v (boards are kept as source; added panels too)
  function srcOf(v) {
    if (v === undefined) return 'undefined';
    if (v === null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'function' && !isExpr(v)) return v.toString();
    if (isExpr(v)) { const n = nodeOf(v); return hasRow(n) ? '(e, p) => ' + exprSrc(n) : exprSrc(n); }
    if (v._isQuery) return v._spec.src || 'undefined /* a query without source */';
    if (v._isParam) return 'param.ref(' + JSON.stringify(v.name) + ')';
    if (typeof v._src === 'string') return v._src;
    if (typeof v.toSource === 'function') return v.toSource();
    if (Array.isArray(v)) return '[' + v.map(srcOf).join(', ') + ']';
    return '{ ' + Object.keys(v).map((k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ': ' + srcOf(v[k])).join(', ') + ' }';
  }
  function hasRow(n) {
    if (!n || typeof n !== 'object') return false;
    if (n.k === 'col' || n.k === 'path' || n.k === 'param') return true;
    return ['a', 'b', 'c', 'lo', 'hi', 'run'].some((k) => hasRow(n[k])) || (n.args || []).some(hasRow) || (Array.isArray(n.list) && n.list.some(hasRow)) || (n.list && n.list.k === 'param');
  }
  const OPNAME = {}; Object.keys(BINOPS).forEach((k) => { OPNAME[BINOPS[k]] = k; });
  function exprSrc(n) {
    switch (n.k) {
      case 'col': return 'e.' + n.name;
      case 'path': return 'e.data' + n.path.map((p) => typeof p === 'number' ? '[' + p + ']' : /^[A-Za-z_$][\w$]*$/.test(p) ? '.' + p : '[' + JSON.stringify(p) + ']').join('');
      case 'lit': return JSON.stringify(n.v);
      case 'param': return 'p.' + n.name;
      case 'op': return exprSrc(n.a) + '.' + OPNAME[n.op] + '(' + exprSrc(n.b) + ')';
      case 'in': return exprSrc(n.a) + '.in(' + (n.list.k === 'param' ? 'p.' + n.list.name : '[' + n.list.map(exprSrc).join(', ') + ']') + ')';
      case 'between': return exprSrc(n.a) + '.between(' + exprSrc(n.lo) + ', ' + exprSrc(n.hi) + ')';
      case 'isNull': return exprSrc(n.a) + '.isNull()';
      case 'not': return 'x.not(' + exprSrc(n.a) + ')';
      case 'bool': return 'x.' + n.op.toLowerCase() + '(' + n.args.map(exprSrc).join(', ') + ')';
      case 'when': return 'x.when(' + exprSrc(n.c) + ', ' + exprSrc(n.a) + ', ' + exprSrc(n.b) + ')';
      case 'fn': return exprSrc(n.args[0]) + '.' + n.fn + '(' + n.args.slice(1).map(exprSrc).join(', ') + ')';
      case 'runStart': return 'x.runStart(' + exprSrc(n.run) + ')';
      case 'now': return 'x.now()';
      case 'agg':
        if (!n.a) return 'x.' + n.fn + '()';
        if (n.fn === 'countDistinct') return 'x.countDistinct(' + exprSrc(n.a) + ')';
        if (n.fn === 'series') return exprSrc(n.a) + '.series(' + JSON.stringify(n.ms + 'ms') + ', ' + JSON.stringify(n.how) + ')';
        return exprSrc(n.a) + '.' + n.fn + '(' + (n.fn === 'p' ? n.pct : '') + ')';
      default: return 'undefined';
    }
  }
  function mapObj(o, f) { const r = {}; Object.keys(o).forEach((k) => { r[k] = f(o[k], k); }); return r; }
  function events(types) {
    let t = null;
    // a type declared with tap.type(…) stands for its name (SLOP3-058)
    const tn = (x) => (x && typeof x === 'object' && x._isType ? x.name : x);
    types = Array.isArray(types) ? types.map(tn) : tn(types);
    if (types !== undefined && types !== null && types !== '*') {
      t = (Array.isArray(types) ? types : [types]).map(String);
      t.forEach((x) => { if (!/^[A-Za-z0-9_.:*?-]+$/.test(x)) throw new TypeError('events(' + JSON.stringify(x) + '): a type is a name like "mm.fault", or a glob like "mm.*"'); });
    }
    return Q({ source: 'events', types: t, src: 'tap.events(' + (types === undefined ? '' : srcOf(types)) + ')' });
  }
  function derived(view) {
    if (!/^[a-z][a-z0-9_.@-]{0,80}$/.test(String(view))) throw new TypeError('derived(' + JSON.stringify(view) + '): a view is a handler name like "faults-by-cpu"');
    return Q({ source: 'derived', view: String(view), src: 'tap.derived(' + JSON.stringify(String(view)) + ')' });
  }
  function reads(s) {
    if (s.source === 'events') return { types: s.types || ['*'], views: [] };
    return { types: [], views: [s.view.split('@')[0]] };
  }
  function srcFilter(s, cx) {
    const w = [];
    if (s.source === 'events') {
      if (s.types) {
        const exact = s.types.filter((t) => !/[*?]/.test(t)), globs = s.types.filter((t) => /[*?]/.test(t));
        const parts = [];
        if (exact.length) { parts.push('type IN (' + exact.map(() => '?').join(', ') + ')'); exact.forEach((t) => cx.args.push(t)); }
        globs.forEach((g) => { parts.push('type GLOB ?'); cx.args.push(g); });
        w.push(parts.length > 1 ? '(' + parts.join(' OR ') + ')' : parts[0]);
      }
    } else { w.push('view = ?'); cx.args.push(s.view); }
    return w;
  }
  function runValue(s, cx) {
    if (!s.run) return null;
    const v = s.run.param ? paramValue(s.run.param, cx) : s.run.value;
    return v === null || v === undefined || v === '' || v === '*' ? null : String(v);
  }
  function windowMs(w, cx) { return w.param ? dur(paramValue(w.param, cx), 'since') : w.ms; }
  function qi(n) { return '"' + String(n).replace(/"/g, '') + '"'; }
  // ' WHERE …' for the source, run, window and the query's own conditions; args into cx
  function whereClause(s, cx, run, table) {
    const where = srcFilter(s, cx);
    if (run !== null) { where.push('run = ?'); cx.args.push(run); }
    if (s.since || s.until) {
      // relative to the newest row in scope, so a finished run still shows its last window
      const acx = { args: [], params: cx.params };
      const aw = srcFilter(s, acx); if (run !== null) { aw.push('run = ?'); acx.args.push(run); }
      const anchor = '(SELECT max(ts) FROM ' + table + (aw.length ? ' WHERE ' + aw.join(' AND ') : '') + ')';
      if (s.since) { where.push('ts >= ' + anchor + ' - ?'); cx.args.push.apply(cx.args, acx.args); cx.args.push(windowMs(s.since, cx)); }
      if (s.until) { where.push('ts <= ' + anchor + ' - ?'); cx.args.push.apply(cx.args, acx.args); cx.args.push(windowMs(s.until, cx)); }
    }
    s.where.forEach((n) => where.push(sqlOf(n, cx)));
    return where.length ? ' WHERE ' + where.join(' AND ') : '';
  }
  // compile(spec, params) → {sql, args, reads, params, window}. Each clause collects its own
  // args, and they are joined in the order the clauses appear in the SQL text.
  function compile(s, params, opts) {
    const P = params || {}, now = opts && opts.now;
    const table = s.source === 'events' ? 'events' : 'derived';
    const mk = () => ({ args: [], params: P, now, table });
    // having, and count() of groups: the grouped query as a subquery
    if ((s.having && s.having.length) || (s.count && (s.agg || s.bucket || s.groupBy))) {
      const inner = compile(Object.assign({}, s, { having: [], count: false, order: null, limit: null }), params, opts);
      const hv = mk(), used = inner.params.slice();
      const conds = (s.having || []).map((n) => { paramsIn(n, used); return sqlOf(n, hv); });
      const W = conds.length ? ' WHERE ' + conds.join(' AND ') : '';
      const sql = s.count ? 'SELECT count(*) AS v FROM (' + inner.sql + ') AS h' + W
        : 'SELECT * FROM (' + inner.sql + ') AS h' + W + (s.order && s.order.by.k === 'out' ? ' ORDER BY ' + qi(s.order.by.name) + ' ' + s.order.dir : '') + (s.limit ? ' LIMIT ' + s.limit : '');
      return { sql, args: inner.args.concat(hv.args), reads: inner.reads, params: used.filter((v, i) => used.indexOf(v) === i), window: inner.window };
    }
    const run = runValue(s, mk());
    const wh = mk();
    let W = whereClause(s, wh, run, table), from = table;
    // .latest(n) before .agg/.bucket/.groupBy/.count: the newest n events are the input
    // (round 1: latest(1).agg(sum) summed every suite). The conditions move inside; the
    // args keep their text order (select list, then this subquery).
    if (s.latest && (s.agg || s.bucket || s.groupBy || s.count)) {
      from = '(SELECT * FROM ' + table + W + ' ORDER BY seq DESC LIMIT ' + s.latest + ') AS ' + table;
      W = '';
    }
    const used = []; s.where.forEach((n) => paramsIn(n, used));
    if (s.run && s.run.param) used.push(s.run.param);
    if (s.since && s.since.param) used.push(s.since.param);
    let sql, args, window = false;
    if (s.count) {
      sql = 'SELECT count(*) AS v FROM ' + from + W; args = wh.args;
    } else if (s.agg || s.bucket || s.groupBy) {
      const sel = mk(), groups = [];
      if (s.bucket) {
        const by = s.bucket.by ? sqlOf(s.bucket.by, sel) : 'ts';
        groups.push(['t', '((' + by + ') / ' + s.bucket.ms + ') * ' + s.bucket.ms]);
        if (s.bucket.by) paramsIn(s.bucket.by, used);
      }
      if (s.groupBy) Object.keys(s.groupBy).forEach((k) => { groups.push([k, sqlOf(s.groupBy[k], sel)]); paramsIn(s.groupBy[k], used); });
      const aggs = s.agg || { n: { k: 'agg', fn: 'count' } };
      const keys = Object.keys(aggs);
      keys.forEach((k) => paramsIn(aggs[k], used));
      window = keys.some((k) => aggs[k].fn === 'p' || aggs[k].fn === 'last' || aggs[k].fn === 'first' || aggs[k].fn === 'series');
      const gnames = groups.map((g) => qi(g[0]));
      const order = s.order ? ' ORDER BY ' + (s.order.by.k === 'out' ? qi(s.order.by.name) : '1') + ' ' + s.order.dir : (groups.length ? ' ORDER BY ' + gnames.join(', ') : '');
      const lim = s.limit ? ' LIMIT ' + s.limit : '';
      if (!window) {
        const cols = groups.map((g) => g[1] + ' AS ' + qi(g[0])).concat(keys.map((k) => aggSql(aggs[k], sel) + ' AS ' + qi(k)));
        sql = 'SELECT ' + cols.join(', ') + ' FROM ' + from + W + (groups.length ? ' GROUP BY ' + gnames.join(', ') : '') + order + lim;
        args = sel.args.concat(wh.args);
      } else {
        // percentiles (nearest rank) and first/last with window functions:
        // b: group columns + one value column per aggregate; r: ranks; then GROUP BY.
        // An output that is arithmetic over aggregates (x.pct, p95 - p50) is computed after
        // the GROUP BY, from its aggregates under internal names (_a0, _a1, …): round 3
        // refused x.pct beside a percentile in six runs, both agents (SLOP3-057)
        const leaves = [];   // { name, n }: every aggregate the outputs use
        const outs = keys.map((k) => {
          const n = aggs[k];
          if (n.k === 'agg') { leaves.push({ name: k, n }); return null; }
          return lowerAggs(n, (a) => {
            if (a.fn === 'series') throw new TypeError('agg "' + k + '": x.series(…) is a list, not a number for arithmetic');
            const name = '_a' + leaves.length;
            leaves.push({ name, n: a });
            return { k: 'out', name };
          });
        });
        const vcols = [];
        leaves.forEach((l, j) => { if (l.n.a) vcols.push(sqlOf(l.n.a, sel) + ' AS v' + j); });
        const gi = groups.map((g, i) => 'g' + i);
        const part = gi.length ? 'PARTITION BY ' + gi.join(', ') + ' ' : '';
        const ranks = [];
        leaves.forEach((l, j) => {
          const n = l.n;
          // nulls sort last, so the ranks 1…n of the non-null values match count(v), which skips nulls
          if (n.fn === 'p') ranks.push('row_number() OVER (' + part + 'ORDER BY v' + j + ' IS NULL, v' + j + ') AS rn' + j, 'count(v' + j + ') OVER (' + part.trim() + ') AS n' + j);
          if (n.fn === 'last') ranks.push('row_number() OVER (' + part + 'ORDER BY seq DESC) AS rl' + j);
          if (n.fn === 'first') ranks.push('row_number() OVER (' + part + 'ORDER BY seq ASC) AS rf' + j);
        });
        const finals = leaves.map((l, j) => {
          const n = l.n;
          let e;
          switch (n.fn) {
            case 'p': e = 'min(CASE WHEN v' + j + ' IS NOT NULL AND rn' + j + ' * 100 >= ' + n.pct + ' * n' + j + ' THEN v' + j + ' END)'; break;
            case 'last': e = 'max(CASE WHEN rl' + j + ' = 1 THEN v' + j + ' END)'; break;
            case 'first': e = 'max(CASE WHEN rf' + j + ' = 1 THEN v' + j + ' END)'; break;
            case 'count': e = n.a ? 'count(v' + j + ')' : 'count(*)'; break;
            case 'countDistinct': e = 'count(DISTINCT v' + j + ')'; break;
            case 'series': {
              const corr = gi.map((g) => 'b2.' + g + ' IS r.' + g).join(' AND ');
              e = '(SELECT json_group_array(sv) FROM (SELECT ' + (n.how === 'count' ? 'count(*)' : n.how + '(b2.v' + j + ')') + ' AS sv FROM b AS b2' + (corr ? ' WHERE ' + corr : '') + ' GROUP BY b2.ts / ' + n.ms + ' ORDER BY b2.ts / ' + n.ms + '))';
              break;
            }
            default: e = n.fn + '(v' + j + ')';
          }
          return e + ' AS ' + qi(l.name);
        });
        const bcols = groups.map((g, i) => g[1] + ' AS g' + i).concat(vcols, ['seq', 'ts']);
        const grouped = 'SELECT ' + groups.map((g, i) => 'g' + i + ' AS ' + qi(g[0])).concat(finals).join(', ') + ' FROM r' + (gi.length ? ' GROUP BY ' + gi.join(', ') : '');
        sql = 'WITH b AS (SELECT ' + bcols.join(', ') + ' FROM ' + from + W + '), ' +
          'r AS (SELECT *' + (ranks.length ? ', ' + ranks.join(', ') : '') + ' FROM b) ';
        args = sel.args.concat(wh.args);
        if (outs.every((o) => o === null)) sql += grouped + order + lim;
        else {
          const oc = mk();
          const cols = groups.map((g) => qi(g[0])).concat(keys.map((k, i) => (outs[i] === null ? qi(k) : sqlOf(outs[i], oc) + ' AS ' + qi(k))));
          sql += ', f AS (' + grouped + ') SELECT ' + cols.join(', ') + ' FROM f' + order + lim;
          args = args.concat(oc.args);
        }
      }
    } else {
      const sel = mk(), ord = mk();
      const cols = s.select ? Object.keys(s.select).map((k) => { paramsIn(s.select[k], used); return sqlOf(s.select[k], sel) + ' AS ' + qi(k); })
        : (s.source === 'events' ? ['seq', 'ts', 'run', 'source', 'type', 'data'] : ['key', 'seq', 'ts', 'run', 'data']);
      let tail;
      if (s.latest) tail = ' ORDER BY seq DESC LIMIT ' + s.latest;
      else {
        tail = s.order ? ' ORDER BY ' + (s.order.by.k === 'out' ? qi(s.order.by.name) : sqlOf(s.order.by, ord)) + ' ' + s.order.dir : (s.source === 'events' ? ' ORDER BY seq' : '');
        tail += ' LIMIT ' + (s.limit || 2000);
      }
      sql = 'SELECT ' + cols.join(', ') + ' FROM ' + table + W + tail;
      args = sel.args.concat(wh.args, ord.args);
    }
    return { sql, args, reads: reads(s), params: used.filter((v, i) => used.indexOf(v) === i), window };
  }
  // a copy of an expression with each aggregate in it replaced by f(aggregate)
  function lowerAggs(n, f) {
    if (Array.isArray(n)) return n.map((x) => lowerAggs(x, f));
    if (!n || typeof n !== 'object') return n;
    if (n.k === 'agg') return f(n);
    const o = {};
    Object.keys(n).forEach((key) => { o[key] = lowerAggs(n[key], f); });
    return o;
  }
  // an aggregate expression: aggregates anywhere inside ops, functions and when
  function aggSql(n, cx) {
    if (n.k !== 'agg') { const was = cx.allowAgg; cx.allowAgg = true; try { return sqlOf(n, cx); } finally { cx.allowAgg = was; } }
    switch (n.fn) {
      case 'count': return n.a ? 'count(' + sqlOf(n.a, cx) + ')' : 'count(*)';
      case 'countDistinct': return 'count(DISTINCT ' + sqlOf(n.a, cx) + ')';
      case 'avg': case 'sum': case 'min': case 'max': return n.fn + '(' + sqlOf(n.a, cx) + ')';
      default: throw new TypeError('aggregate ' + n.fn + ' needs a window (p, first, last)');
    }
  }

  // rows from the actor → the page's shape: data parsed, derived data flattened
  function shapeRows(s, rows) {
    const series = s.agg ? Object.keys(s.agg).filter((k) => s.agg[k].fn === 'series') : [];
    return rows.map((r) => {
      if (series.length) { r = Object.assign({}, r); series.forEach((k) => { if (typeof r[k] === 'string') { try { r[k] = JSON.parse(r[k]); } catch (e) { /* keep */ } } }); return r; }
      if (s.select || s.agg || s.bucket || s.groupBy || s.count) return r;
      const o = Object.assign({}, r);
      if (typeof o.data === 'string') { try { o.data = JSON.parse(o.data); } catch (e) { /* keep */ } }
      if (s.source === 'derived' && o.data && typeof o.data === 'object') { const d = o.data; delete o.data; return Object.assign(d, o); }
      return o;
    });
  }
  // .map and .filter run in the page after SQL: (row, c, i) with c.params and c.rows (the rows before this step)
  function applyPost(s, rows, c) {
    let out = rows;
    for (const p of s.post) {
      const cc = Object.assign({}, c, { rows: out });
      try {
        if (p.op === 'map') out = out.map((r, i) => p.fn(r, cc, i));
        else if (p.op === 'filter') out = out.filter((r, i) => p.fn(r, cc, i));
      } catch (e) {
        throw new Error('.' + p.op + '(…): ' + e.message + ' (.' + p.op + ' gets (row, c, i) after SQL: c.params, c.rows)');
      }
    }
    return out;
  }

  /* ---------- handlers (▶ in the actor) ---------- */
  // A spec is plain JSON with lambdas as source text:
  // {name, kind: 'reduce'|'spans', on: [types], where?, key?, reduce?, init?, const?, version, retain?, doc?,
  //  spans?: {start, end, by, fields, timeout}}
  function compileFn(src, what, name) {
    if (src === undefined || src === null) return null;
    if (typeof src !== 'string') throw new TypeError(what + ' of handler ' + name + ' must be source text');
    let f;
    try { f = (new Function('"use strict"; return (' + src + ');'))(); }
    catch (e) { throw new TypeError('handler ' + name + ': ' + what + ' does not parse: ' + e.message); }
    if (typeof f !== 'function') throw new TypeError('handler ' + name + ': ' + what + ' must be a function, e => …');
    return f;
  }
  function checkSpec(spec) {
    if (!spec || typeof spec !== 'object') throw new TypeError('a handler spec is an object');
    if (!NAME.test(String(spec.name || ''))) throw new TypeError('handler names are lowercase words with - or _ (faults-by-cpu); got ' + JSON.stringify(spec.name));
    if (!spec.on || !(Array.isArray(spec.on) ? spec.on.length : spec.on)) throw new TypeError('handler ' + spec.name + ': .on(type) is required');
    const kind = spec.kind || 'reduce';
    if (kind === 'reduce' && !spec.reduce && !spec.row) throw new TypeError('handler ' + spec.name + ': .reduce((state, e, c) => …, init) is required');
    if (kind === 'spans' && !(spec.spans && spec.spans.start && spec.spans.end)) throw new TypeError('handler ' + spec.name + ': spans need .start(type) and .end(type)');
    return Object.assign({ kind, version: 1, const: {} }, spec, { on: [].concat(spec.on) });
  }
  function compileHandler(spec) {
    spec = checkSpec(spec);
    const fns = {
      where: compileFn(spec.where, 'where', spec.name),
      key: compileFn(spec.key, 'key', spec.name),
      reduce: compileFn(spec.reduce, 'reduce', spec.name),
      by: spec.spans ? compileFn(spec.spans.by, 'by', spec.name) : null,
      fields: spec.spans ? compileFn(spec.spans.fields, 'fields', spec.name) : null,
    };
    return { spec, fns, match: typeMatcher(spec.on) };
  }
  // run a compiled handler over events (each {seq, ts, run, source, type, data}).
  // io: {get(view, key) → state|undefined, put(view, key, data, ev), emit(type, data, ev), log(...)}
  // view: the view this run writes (name, or name@version during a rebuild)
  function runHandler(h, evs, io, view) {
    const spec = h.spec, self = 'handler:' + spec.name;
    let n = 0;
    for (const e of evs) {
      if (e.source === self || !h.match(e.type)) continue;
      try { n += stepOne(e); } catch (err) { if (err && typeof err === 'object' && err.seq === undefined) { err.seq = e.seq; err.type = e.type; } throw err; }
    }
    return n;
    function stepOne(e) {
      const c = {
        const: spec.const || {}, key: null, view,
        emit: (type, data) => { if (!TYPE.test(String(type))) throw new TypeError('emit(type, data): a type like "alert.slow"'); io.emit(String(type), data === undefined ? {} : data, e, self); },
        put: (part, key, data) => {
          const v = part === spec.name || part === '' ? view : view.replace(/(@[^@]*)?$/, '') === spec.name && String(part).indexOf(spec.name + '.') === 0 ? String(part) + (view.indexOf('@') > 0 ? view.slice(view.indexOf('@')) : '') : null;
          if (!v) throw new TypeError('put(view, …): handler ' + spec.name + ' may write the views ' + spec.name + ' and ' + spec.name + '.<part>; got ' + JSON.stringify(part));
          io.put(v, String(key), data, e);
        },
        log: function () { io.log && io.log.apply(null, arguments); },
      };
      if (h.fns.where && !h.fns.where(e, c)) return 0;
      if (spec.kind === 'spans') { spansStep(h, e, c, io, view); return 1; }
      // a key of null or undefined (an event without a run, keyed by e.run) counts under the
      // key '': round 1's alert keyed by e.run never saw orders outside a run. Skip with .where.
      const key = h.fns.key ? h.fns.key(e, c) : '';
      c.key = key === undefined || key === null ? '' : String(key);
      let st = io.get(view, c.key);
      if (st === undefined || st === null) st = clone(spec.init === undefined ? null : spec.init);
      const nx = h.fns.reduce(st, e, c);
      if (nx === undefined) throw new TypeError('reduce returned undefined for key ' + c.key + '; return the new state (or null to delete it)');
      io.put(view, c.key, nx, e);
      return 1;
    }
  }
  // spans: the state of a key is the open start event; a completed pair becomes a row
  function spansStep(h, e, c, io, view) {
    const sp = h.spec.spans, stateView = view.replace(/(@[^@]*)?$/, '.open$1');
    const key = String(h.fns.by ? h.fns.by(e, c) : '');
    c.key = key;
    const open = io.get(stateView, key);
    const isStart = globRe(sp.start).test(e.type), isEnd = globRe(sp.end).test(e.type);
    if (isEnd && open && open.seq !== e.seq) {
      const a = open, fields = h.fns.fields ? h.fns.fields(a, e, c) : {};
      const t0 = fields.t0 !== undefined ? fields.t0 : a.ts, t1 = fields.t1 !== undefined ? fields.t1 : e.ts;
      io.put(view, key + ':' + a.seq, Object.assign({ by: key, t0, t1, dur: t1 - t0, start: a.seq, end: e.seq }, fields), e);
      io.put(stateView, key, null, e);
    }
    if (isStart) io.put(stateView, key, { seq: e.seq, ts: e.ts, run: e.run, type: e.type, data: e.data }, e);
  }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

  // infer field shapes from sample data objects (for docs and autocomplete)
  function inferFields(samples) {
    const f = {};
    for (const d of samples) {
      if (!d || typeof d !== 'object') continue;
      for (const k of Object.keys(d)) {
        const v = d[k]; const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'number') : typeof v;
        const e = f[k] || (f[k] = { type: t, n: 0, min: null, max: null, example: v });
        e.n++;
        if (e.type !== t) e.type = (e.type === 'int' || e.type === 'number') && (t === 'int' || t === 'number') ? 'number' : 'mixed';
        if (typeof v === 'number') { e.min = e.min === null ? v : Math.min(e.min, v); e.max = e.max === null ? v : Math.max(e.max, v); }
      }
    }
    Object.keys(f).forEach((k) => { if (f[k].min === null) { delete f[k].min; delete f[k].max; } if (typeof f[k].example === 'object') f[k].example = JSON.stringify(f[k].example).slice(0, 60); });
    return f;
  }

  /* ---------- declared event types and docs (board contracts, SLOP3-058) ---------- */
  // the kinds inferFields reports, and any
  const KINDS = ['string', 'int', 'number', 'boolean', 'array', 'object', 'any'];
  const FIELD_PROPS = ['type', 'doc', 'unit', 'example', 'values', 'required'];
  const TYPE_PROPS = ['doc', 'summary', 'body', 'fields', 'run'];
  const RUN_MODES = ['required', 'optional', 'none'];
  function unknownProp(where, k, list, what) {
    const near = nearest(k, list);
    return new TypeError(where + JSON.stringify(k) + ' is not a ' + what + ' property' + (near ? '; did you mean "' + near + '"?' : '') + ' Properties: ' + list.join(', '));
  }
  // a field's declaration: 'number', ['number', 'doc'], or { type, doc, unit, example, values, required }
  function fieldSpec(type, name, v) {
    const where = "tap.type('" + type + "'): " + name + ': ';
    let o;
    if (typeof v === 'string') o = { type: v };
    else if (Array.isArray(v)) o = v.length > 1 ? { type: v[0], doc: v[1] } : { type: v[0] };
    else if (v && typeof v === 'object') {
      Object.keys(v).forEach((k) => { if (FIELD_PROPS.indexOf(k) < 0) throw unknownProp(where, k, FIELD_PROPS, 'field'); });
      o = {};
      FIELD_PROPS.forEach((k) => { if (v[k] !== undefined) o[k] = v[k]; });
    } else throw new TypeError(where + "a kind ('number'), [kind, doc], or { type, doc, unit, example, values, required }");
    if (KINDS.indexOf(o.type) < 0) throw new TypeError(where + 'kind ' + JSON.stringify(o.type) + ' is not one of ' + KINDS.join(', '));
    if (o.doc !== undefined) o.doc = String(o.doc);
    if (o.unit !== undefined) o.unit = String(o.unit);
    if (o.values !== undefined && !Array.isArray(o.values)) throw new TypeError(where + 'values is a list of the allowed values');
    if (o.required !== undefined) o.required = !!o.required;
    return o;
  }
  // a type's declaration: { doc | summary/body, fields, run }
  function typeSpec(type, spec) {
    if (!TYPE.test(String(type))) throw new TypeError('tap.type(name): a type is a name like "pantry.request"; got ' + JSON.stringify(type));
    const where = "tap.type('" + type + "'): ";
    if (spec === undefined || spec === null) return {};
    if (typeof spec !== 'object' || Array.isArray(spec)) throw new TypeError(where + 'the second argument is { doc, fields, run }');
    Object.keys(spec).forEach((k) => { if (TYPE_PROPS.indexOf(k) < 0) throw unknownProp(where, k, TYPE_PROPS, 'type'); });
    const o = {};
    if (spec.doc !== undefined) { const d = docOf(spec.doc); o.summary = d.summary || ''; o.body = d.body || ''; }
    if (spec.summary !== undefined) o.summary = String(spec.summary);
    if (spec.body !== undefined) o.body = String(spec.body);
    if (spec.run !== undefined) {
      if (RUN_MODES.indexOf(spec.run) < 0) throw new TypeError(where + 'run: ' + JSON.stringify(spec.run) + ' is not one of ' + RUN_MODES.join(', '));
      o.run = spec.run;
    }
    if (spec.fields !== undefined) {
      if (!spec.fields || typeof spec.fields !== 'object') throw new TypeError(where + 'fields is { name: kind | [kind, doc] | { type, doc, unit, … } }');
      o.fields = {};
      Object.keys(spec.fields).forEach((k) => { o.fields[k] = fieldSpec(type, k, spec.fields[k]); });
    }
    return o;
  }
  // text without the indentation a template literal adds
  function dedent(t) {
    const ls = String(t).replace(/\r/g, '').split('\n');
    const ind = Math.min.apply(null, ls.slice(1).filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length).concat([1e9]));
    return [ls[0]].concat(ls.slice(1).map((l) => (ind < 1e9 ? l.slice(Math.min(ind, l.length - l.trimStart().length)) : l))).join('\n');
  }
  // a doc as the page reads it: a string of markdown becomes { summary: its first paragraph,
  // body: the rest }; objects and functions (▶ computed in the page) stay as they are.
  // A string given to .doc() used to be dropped (evalDocs reads .summary).
  function docOf(x) {
    if (typeof x !== 'string') return x;
    const t = dedent(x).trim();
    const i = t.search(/\n[ \t]*\n/);
    return i < 0 ? { summary: t, body: '' } : { summary: t.slice(0, i).trim(), body: t.slice(i).trim() };
  }

  // fieldUse(spec) → { 'ms': { kinds: ['number'], uses: ['.p(95)'] }, … }: the event fields a
  // query reads (e.data paths, dotted), the kinds their use implies, and how each is used.
  // Queries are symbolic, so this reads the spec without running anything (SLOP3-058).
  const ARITH_OPS = { '+': 1, '-': 1, '*': 1, '/': 1, '%': 1 };
  // min and max imply nothing: SQLite compares strings too (max of a commit hash is fine)
  const AGG_KIND = { p: 'number', avg: 'number', sum: 'number', series: 'number' };
  const FN_KIND = { lower: 'string', upper: 'string', length: 'string', round: 'number', abs: 'number' };
  function kindOf(v) {
    if (typeof v === 'number') return 'number';
    if (typeof v === 'string') return 'string';
    if (typeof v === 'boolean') return 'boolean';
    return null;
  }
  function litText(n) {
    if (!n) return '';
    if (n.k === 'lit') return typeof n.v === 'string' ? "'" + n.v + "'" : String(n.v);
    if (n.k === 'param') return 'p.' + n.name;
    return '…';
  }
  function fieldUse(spec) {
    const out = {};
    const note = (path, kind, use) => {
      let f = out[path];
      // why: the first use that implied each kind (not enumerated: for messages only)
      if (!f) { f = out[path] = { kinds: [], uses: [] }; Object.defineProperty(f, 'why', { value: {}, enumerable: false }); }
      if (kind && !f.why[kind]) f.why[kind] = use;
      if (kind && f.kinds.indexOf(kind) < 0) f.kinds.push(kind);
      if (use && f.uses.indexOf(use) < 0) f.uses.push(use);
    };
    const visit = (n, kind, use) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach((x) => visit(x, kind, use)); return; }
      switch (n.k) {
        case 'path': if (n.base === 'data') note(n.path.join('.'), kind, use); return;
        case 'col': case 'lit': case 'param': case 'out': case 'now': return;
        case 'agg': visit(n.a, AGG_KIND[n.fn] || null, n.fn === 'p' ? '.p(' + n.pct + ')' : n.fn === 'count' || n.fn === 'countDistinct' ? 'x.' + n.fn : '.' + n.fn + '()'); return;
        case 'op': {
          const name = OPNAME[n.op] || n.op;
          const other = (x) => (x === n.a ? n.b : n.a);
          [n.a, n.b].forEach((x) => {
            const o = other(x);
            const k = ARITH_OPS[n.op] ? 'number' : n.op === 'LIKE' || n.op === 'GLOB' ? 'string' : o && o.k === 'lit' ? kindOf(o.v) : null;
            visit(x, k, '.' + name + '(' + litText(o) + ')');
          });
          return;
        }
        case 'fn': (n.args || []).forEach((a, i) => visit(a, i === 0 ? FN_KIND[n.fn] || null : null, '.' + n.fn + '()')); return;
        case 'between': visit(n.a, 'number', '.between()'); visit(n.lo, null, use); visit(n.hi, null, use); return;
        case 'in': {
          const l = Array.isArray(n.list) ? n.list : n.list && n.list.k === 'lit' && Array.isArray(n.list.v) ? n.list.v : null;
          const first = l && l.length ? l[0] : undefined;
          visit(n.a, first && typeof first === 'object' && first.k === 'lit' ? kindOf(first.v) : kindOf(first), '.in([…])');
          return;
        }
        case 'when': visit(n.c, null, use); visit(n.a, kind, use); visit(n.b, kind, use); return;
        default: Object.keys(n).forEach((key) => { if (key !== 'k') visit(n[key], kind, use); });
      }
    };
    (spec.where || []).forEach((n) => visit(n, null, 'filter'));
    Object.keys(spec.groupBy || {}).forEach((k) => visit(spec.groupBy[k], null, 'grouped by'));
    Object.keys(spec.select || {}).forEach((k) => visit(spec.select[k], null, 'shown as ' + k));
    Object.keys(spec.agg || {}).forEach((k) => visit(spec.agg[k], null, 'in ' + k));
    if (spec.bucket && spec.bucket.by) visit(spec.bucket.by, 'number', 'time buckets');
    if (spec.order && spec.order.by && spec.order.by.k !== 'out') visit(spec.order.by, null, 'order');
    return out;
  }
  // typeDecl(record) → the effective declaration of a type from the store's types/TYPE record:
  // { summary, body, run, fields: { name: { type, unit, doc, example, values, required, by } },
  //   declaredBy, conflicts, schema }. Boards' declarations (record.boards[name]) give kinds,
  // units and examples; describe's notes (record.fields[name], strings) win for doc. schema is
  // true when a board declared fields: notes alone are not a schema (SLOP3-058).
  function typeDecl(rec) {
    if (!rec) return null;
    const out = { type: rec.type, summary: rec.summary || '', body: '', run: 'optional', fields: {}, declaredBy: [], conflicts: [], schema: false };
    const notes = rec.fields || {}, boards = rec.boards || {};
    if (rec.summary || Object.keys(notes).length) out.declaredBy.push('describe');
    Object.keys(boards).sort().forEach((b) => {
      const d = boards[b] || {}, by = 'board:' + b;
      out.declaredBy.push(by);
      if (!out.summary && d.summary) out.summary = d.summary;
      if (!out.body && d.body) out.body = d.body;
      if (d.run === 'required') out.run = 'required';
      Object.keys(d.fields || {}).forEach((k) => {
        const f = d.fields[k] || {}, o = out.fields[k];
        out.schema = true;
        if (!o) { out.fields[k] = Object.assign({}, f, { by: [by] }); return; }
        if (!kindsAgree(o.type, f.type)) out.conflicts.push(k + ': ' + o.by.join(', ') + ' declares ' + o.type + ', ' + by + ' declares ' + f.type);
        ['unit', 'doc', 'example', 'values', 'required'].forEach((p) => { if (o[p] === undefined && f[p] !== undefined) o[p] = f[p]; });
        o.by.push(by);
      });
    });
    Object.keys(notes).forEach((k) => {
      const o = out.fields[k] = out.fields[k] || { type: 'any', by: [] };
      const n = notes[k];
      if (n) o.doc = typeof n === 'string' ? n : n.doc || o.doc;
      o.by.push('describe');
    });
    return out;
  }
  // a declared field a mistyped one probably meant: nearest, else one it ends or starts with
  // across an underscore (lat_ms → ms)
  function nearField(name, names) {
    const n = nearest(name, names);
    if (n) return n;
    const s = String(name);
    return names.filter((x) => s.endsWith('_' + x) || s.startsWith(x + '_') || x.endsWith('_' + s) || x.startsWith(s + '_')).sort((a, b) => b.length - a.length)[0] || null;
  }
  // do a declared kind and a kind implied by use agree? (int and number do; any agrees with all)
  function kindsAgree(declared, used) {
    if (!declared || !used || declared === 'any' || used === 'any' || declared === used) return true;
    const num = (k) => k === 'int' || k === 'number';
    return num(declared) && num(used);
  }

  /* ---------- status: is data arriving (the CLI's status verb and the page's ws.status) ---------- */
  // per type and run: events, newest seq and ts, events in the last 1 and 5 minutes, sources
  function statusSQL(o) {
    o = o || {};
    const now = o.now || Date.now(), w = [], args = [now - 60000, now - 300000];
    if (o.type) { w.push('type GLOB ?'); args.push(o.type); }
    if (o.run) { w.push('run = ?'); args.push(o.run); }
    args.push(Math.max(1, Math.min(200, o.limit || 50)));
    return { sql: 'SELECT type, run, count(*) AS n, max(seq) AS last_seq, max(ts) AS last_ts, sum(ts >= ?) AS m1, sum(ts >= ?) AS m5, group_concat(DISTINCT source) AS sources FROM events' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' GROUP BY type, run ORDER BY last_seq DESC LIMIT ?', args, now };
  }
  function ago(now, ts) { const s = Math.max(0, Math.round((now - ts) / 1000)); return s < 120 ? s + 's ago' : s < 7200 ? Math.round(s / 60) + 'm ago' : Math.round(s / 3600) + 'h ago'; }
  function statusRows(rows, now) {
    return rows.map((r) => ({ type: r.type, run: r.run, events: r.n, last_seq: r.last_seq, last_event: ago(now, r.last_ts), per_min_1m: r.m1, per_min_5m: Math.round(r.m5 / 5), sources: r.sources, note: '' }));
  }
  // what a store holds before (or besides) its events: declared types, boards and what they read,
  // handlers and what they listen to (r2 oversell-alert: the person relayed it by hand)
  function storeRows(o) {
    const out = [];
    (o.types || []).forEach((t) => {
      const d = t.decl, bs = d ? d.declaredBy.filter((x) => x.indexOf('board:') === 0).map((x) => x.slice(6)) : [];
      const nf = d && d.schema ? Object.keys(d.fields).filter((k) => d.fields[k].by.some((x) => x.indexOf('board:') === 0)).length : 0;
      out.push({ type: '(declared)', note: t.type + ': ' + (t.summary || '(no summary)') + (o.seen && o.seen[t.type] ? '' : ' (no events yet)') +
        (nf ? ' · ' + nf + ' field' + (nf === 1 ? '' : 's') + ' declared by board' + (bs.length === 1 ? ' ' : 's ') + bs.join(', ') + ' (slop tap <store> fields ' + t.type + ')' : '') +
        (d && d.conflicts.length ? ' · ⚠ ' + d.conflicts.join('; ') : '') });
    });
    (o.boards || []).forEach((b) => out.push({ type: '(board)', note: b.name + (b.error ? ' does not build: ' + b.error : ' reads ' + (b.reads.length ? b.reads.join(', ') : 'no events (runs, handlers or text only)')) }));
    (o.handlers || []).forEach((h) => out.push({ type: '(handler)', note: h.name + ' listens to ' + [].concat(h.on || []).join(', ') + ' (state: ' + (h.state || '?') + ')' }));
    return out;
  }

  return { srcOf, exprSrc, dur, nearest, lev, yaml, typeMatcher, globRe, E, row, paramsProxy, x, events, derived, Q, compile, shapeRows, applyPost, isExpr, nodeOf, compileHandler, checkSpec, runHandler, inferFields, NAME, TYPE, statusSQL, statusRows, storeRows, KINDS, fieldSpec, typeSpec, docOf, dedent, fieldUse, kindsAgree, nearField, typeDecl };
});
