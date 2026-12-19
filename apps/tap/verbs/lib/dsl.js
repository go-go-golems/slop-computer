/* Tap's board DSL: ui components, params, dash(), handler(), fragment(), lib(), and the
   IR a board builds to (nodes, queries, edges; explain and diff), plus overrides (the
   agent's mutations). No DOM: the page renders the IR (render.js), the verbs check and
   install from the command line, node tests run it.

   ⚙ build time: everything here runs when a board's source is evaluated.
   ▶ runtime: lambdas given to .value/.sub/.tone/.format/.label/.highlight/.rule/each(…)
     are kept and called by the renderer with the rows and a context c. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.TapDSL = factory(root.TapCore);
})(this, function (C) {
  'use strict';
  const { nearest, srcOf, dur } = C;

  /* ---------- the grammar: components and their methods ---------- */
  // method → [what it stores, doc]; kinds list the methods beyond COMMON
  const COMMON = {
    id: ['id', 'A stable name for this node: overrides, docs and the agent address it.'],
    title: ['title', 'The panel title.'],
    span: ['span', 'Columns this node spans in a grid.'],
    doc: ['docs+', 'Docs: an object {summary, body, facts, see} or a function of c (▶).'],
    use: ['uses+', 'Apply a fragment: its methods and attributes become available.'],
    set: ['attrs', 'Set an attribute: .set(name, value). Fragments read them with c.attr(name).'],
    fill: ['fills', 'Fill a slot inside this node: .fill(name, node).'],
    hide: ['hide', 'Hide when true or when a function of c returns true (▶).'],
    note: ['note', 'A one-line note under the title.'],
  };
  const Q_KINDS = { stat: 1, table: 1, tail: 1, 'chart.line': 1, 'chart.bar': 1, 'chart.area': 1, timeline: 1, spark: 1, each: 1, json: 1, heat: 1 };
  const KINDS = {
    stat: { label: ['label', 'The caption under the number.'], value: ['fn', 'Pick the value from the rows: (rows, c) => … (▶). Default: the first column of the first row.'], sub: ['fn', 'A line under the value: string, or (v, c) => … (▶).'], format: ['fn', 'Format the value: v => … (▶).'], tone: ['fn', "ok | warn | bad | hot | dim, or (v, c) => one of them (▶)."], unit: ['unit', 'Format in this unit: µs, ns, ms, s, B, KiB, MiB, %.'], spark: ['spark', 'A sparkline under the value: the column of a bucketed query.'] },
    table: { columns: ['columns', 'Show these columns, in order.'], format: ['fmap', "Format a column: .format('lat', v => …) or .format({ lat: v => …, d17: v => … }) (▶)."], sort: ['sort', "Sort by a column: .sort('lat', 'desc')."], highlight: ['fn', 'Mark rows: (r, c) => true | "note" (▶).'], tone: ['fn', "Tone a row, (r, c) => ok | warn | bad | hot | dim, or a column's cells, .tone('d17', v => …) or .tone({ d17: v => … }) (▶)."], limit: ['limit', 'Show at most this many rows.'], unit: ['unitmap', "A column's unit: .unit('lat', 'µs')."] },
    tail: { limit: ['limit', 'Keep this many events.'], fields: ['columns', 'Show these data fields inline.'], format: ['fn', 'One line per event: (e, c) => … (▶).'], tone: ['fn', 'Tone an event line: (e, c) => … (▶).'] },
    'chart.line': null, 'chart.bar': null, 'chart.area': null,
    timeline: { lane: ['lane', 'The column that names the lane.'], start: ['start', 'The start column.'], end: ['end', 'The end column.'], clock: ['clock', 'The unit of start and end: ms (default), ns, us, s.'], label: ['fn', 'Text on a span: (s, c) => … (▶).'], tone: ['fn', 'Tone a span: (s, c) => … (▶).'] },
    spark: { y: ['y', 'The value column.'], tone: ['fn', 'Tone: (v, c) => … (▶).'], unit: ['unit', 'The unit of the value.'] },
    grid: { cols: ['cols', 'Number of columns.'] },
    row: {}, stack: {}, section: {}, tabs: {},
    each: { key: ['fn:key', 'A stable key per row: r => r.cpu (▶).'], cols: ['cols', 'Lay the tiles out in this many columns.'] },
    when: {},
    slot: {},
    handlers: {}, runs: {}, types: {},
    md: {},
    json: { limit: ['limit', 'At most this many rows.'] },
    heat: { x: ['x', 'The x column (often t).'], y: ['y', 'The row column.'], v: ['v', 'The value column.'], unit: ['unit', 'The unit of the value.'] },
  };
  const CHART = { x: ['x', 'The x column (t for bucketed queries).'], y: ['y', 'One or more y columns.'], split: ['split', 'One series per value of this column.'], yLabel: ['yLabel', 'The y axis label.'], rule: ['rules+', 'A horizontal line: a number, a param, or c => … (▶); {label}.'], band: ['band', 'A shaded band: [lo, hi] or c => [lo, hi] (▶).'], marks: ['marks+', "Markers from another query: .marks(alerts, { at: 'ts', label: a => … })."], highlight: ['fn', 'Highlight points or bars: (r, c) => … (▶).'], stacked: ['stacked', 'Stack the series.'], unit: ['unit', 'The unit of y.'], log: ['log', 'A log y axis.'], tone: ['fn', 'Tone of bars: (r, c) => … (▶).'] };
  KINDS['chart.line'] = CHART; KINDS['chart.bar'] = CHART; KINDS['chart.area'] = CHART;
  const KIND_DOCS = {
    stat: 'One number: a count, the latest value, a percentile.', table: 'Rows of a query.', tail: 'The newest events, live.',
    'chart.line': 'Lines over x (time, usually).', 'chart.bar': 'Bars per x.', 'chart.area': 'Filled lines over time.',
    timeline: 'Spans on lanes: start → end.', spark: 'A small line of one value.', grid: 'Children in columns.', row: 'Children side by side.',
    stack: 'Children top to bottom.', section: 'A titled group.', tabs: 'One child at a time.', each: 'One child per row of a query (▶).',
    when: 'A child shown when a param or c => … is true.', slot: 'A hole a library node leaves for .fill(name, node).',
    handlers: 'The state of every handler.', runs: 'The runs with their counts.', types: 'The event types with fields and rates.',
    md: 'Text: a string, or c => string (▶). **bold**, `code` and - lists.', json: 'Raw rows of a query.', heat: 'A heat map: x × y → v.',
  };

  function isNode(v) { return !!(v && (typeof v === 'object' || typeof v === 'function') && v._isNode); }
  function flatKids(list) { const out = []; (list || []).forEach((k) => { if (Array.isArray(k)) out.push.apply(out, flatKids(k)); else if (k !== null && k !== undefined && k !== false) out.push(k); }); return out; }

  /* ---------- a scope: one evaluation environment ---------- */
  // env: { register(board), install(spec, opts), libSource(name), querySource(name), boardSource(name),
  //        fragmentSources(), types(), warn(msg) }
  function create(env) {
    env = env || {};
    const frags = {};          // name → fragment spec
    const libs = {};           // name → exports
    const registered = [];
    const warnings = [];
    const warn = (m) => { warnings.push(m); if (env.warn) env.warn(m); };
    // event types declared in source (tap.type, SLOP3-058): name → { type, summary, body,
    // fields, run, from, evals }. evals lists the board evaluations that declared (or loaded a
    // lib that declared) the type, so a board's IR gets its own declarations only.
    const decls = {};
    const libDecls = {};       // lib name → the types it declared
    let curEval = 0, evalSeq = 0, curLib = null;

    /* ----- nodes ----- */
    function mk(st) {
      const target = {};
      const self = new Proxy(target, {
        get(_, name) {
          if (typeof name === 'symbol') return undefined;
          switch (name) {
            case '_isNode': return true;
            case '_state': return st;
            case '_src': return st.src;
            case 'kind': return st.kind;
            case 'then': case 'toJSON': case 'constructor': case '$$typeof': case 'nodeType': case 'asymmetricMatch': return undefined;
          }
          if (name.charAt(0) === '_') return undefined;
          switch (name) {
            case 'toSource': return () => st.src;
            case 'toYAMLValue': return () => ({ node: st.kind, id: st.id, title: st.title });
            case 'describe': return () => ({ kind: st.kind, id: st.id, title: st.title, query: st.query ? st.query.describe() : undefined, attrs: st.attrs, uses: st.uses });
          }
          const m = methodOf(st, name);
          if (m) return function () {
            const args = Array.prototype.slice.call(arguments);
            const next = m(self, args);
            return next;
          };
          throw new TypeError(noMethod(st, name));
        },
        set() { throw new TypeError('nodes are immutable; every method returns a new node'); },
      });
      return self;
    }
    function withSrc(st, name, args) { return st.src + '.' + name + '(' + args.map(srcOf).join(', ') + ')'; }
    function methodOf(st, name) {
      const own = (KINDS[st.kind] || {})[name] || COMMON[name];
      if (own) return (self, args) => mk(apply(st, name, own[0], args, withSrc(st, name, args)));
      // fragments: used ones, then global ones
      const fs = st.uses.map((u) => frags[u]).concat(Object.keys(frags).map((k) => frags[k]).filter((f) => f.global));
      for (const f of fs) {
        if (f && f.methods[name] && fragFor(f, st.kind)) {
          return (self, args) => {
            const r = f.methods[name].fn.apply(null, [self].concat(args));
            if (!isNode(r)) throw new TypeError('fragment ' + f.name + ': method ' + name + ' must return the node (b.set(…), b.tone(…) …)');
            return mk(Object.assign({}, r._state, { src: withSrc(st, name, args) }));
          };
        }
      }
      return null;
    }
    function noMethod(st, name) {
      const owners = Object.keys(frags).filter((k) => frags[k].methods[name]);
      if (owners.length) {
        const f = frags[owners[0]];
        if (!fragFor(f, st.kind)) return 'fragment ' + f.name + ' (which has .' + name + ') is for ' + f.kinds.join(', ') + '; this is a ' + st.kind + '.';
        return st.kind + ' has no method "' + name + '". It comes from fragment ' + f.name + "; add .use('" + f.name + "') first.";
      }
      const names = Object.keys(KINDS[st.kind] || {}).concat(Object.keys(COMMON));
      const near = nearest(name, names);
      return st.kind + ' has no method "' + name + '".' + (near ? ' Did you mean "' + near + '"?' : '') + ' Methods: ' + names.join(', ') + '.';
    }
    function fragFor(f, kind) {
      if (f.global || !f.kinds.length) return true;
      return f.kinds.some((k) => k === kind || (k.slice(-2) === '.*' && kind.indexOf(k.slice(0, -1)) === 0) || (k === 'chart' && kind.indexOf('chart.') === 0));
    }
    function apply(st, name, how, args, src) {
      const n = Object.assign({}, st, { attrs: Object.assign({}, st.attrs), fns: Object.assign({}, st.fns), src });
      const a0 = args[0];
      switch (how) {
        case 'id': if (!/^[A-Za-z][\w-]{0,63}$/.test(String(a0))) throw new TypeError(".id(" + JSON.stringify(a0) + "): an id is a word like 'lat' or 'slow-faults'"); n.id = String(a0); break;
        case 'title': case 'label': case 'note': case 'clock': case 'lane': case 'start': case 'end': case 'x': case 'split': case 'yLabel': case 'unit': case 'v':
          n.attrs[how] = a0; if (how === 'title') n.title = a0; break;
        case 'span': case 'cols': case 'limit': n.attrs[how] = Math.max(1, Number(a0) || 1); break;
        case 'y': n.attrs.y = args.length > 1 ? args.slice() : a0; break;
        case 'columns': n.attrs.columns = flatKids(args).map(String); break;
        case 'sort': n.attrs.sort = [String(a0), String(args[1] || 'asc')]; break;
        case 'stacked': case 'log': n.attrs[how] = a0 === undefined ? true : !!a0; break;
        case 'spark': n.attrs.spark = a0; break;
        case 'hide': n.fns.hide = a0; break;
        case 'band': n.fns.band = a0; break;
        case 'fn':
          // a table tones a row, (r, c) => …, or a column's cells: .tone('d17', v => …), .tone({ d17: v => …, d18: v => … })
          if (name === 'tone' && n.kind === 'table' && ((typeof a0 === 'string' && typeof args[1] === 'function') || (a0 && typeof a0 === 'object' && !Array.isArray(a0) && !isNode(a0)))) {
            const m = typeof a0 === 'string' ? { [a0]: args[1] } : a0;
            Object.keys(m).forEach((k) => { if (typeof m[k] !== 'function') throw new TypeError(".tone({ " + k + ": v => … }): each column's tone is a function of its value (▶ runtime)"); n.fns['tone:' + k] = m[k]; });
            break;
          }
          if (typeof a0 !== 'function' && !(typeof a0 === 'string' && (name === 'tone' || name === 'sub'))) {
            if (name === 'tone') throw new TypeError(n.kind === 'table'
              ? ".tone on a table: a row, .tone((r, c) => r.d17 > 0 ? 'hot' : 'ok'), or a column's cells, .tone('d17', v => v > 0 ? 'hot' : 'ok') or .tone({ d17: v => …, d18: v => … }) (▶ runtime)"
              : ".tone(v => v < 40 ? 'bad' : 'ok') (▶ runtime), or a tone: 'ok', 'warn', 'bad', 'hot', 'dim'. Thresholds: .warn(250).crit(500) (amber and red at or above)");
            throw new TypeError('.' + name + '(fn): pass a function (▶ runtime)' + (name === 'sub' ? ', or a string' : ''));
          }
          n.fns[name] = a0; break;
        case 'fn:key': n.fns.key = a0; break;
        // .format(fn) | .format('lat', fn) | .format({ lat: fn, d17: fn }); r2: an object was stored under "format:[object Object]"
        case 'fmap':
          if (typeof a0 === 'function') n.fns.format = a0;
          else if (a0 && typeof a0 === 'object') Object.keys(a0).forEach((k) => { if (typeof a0[k] !== 'function') throw new TypeError(".format({ " + k + ": v => … }): each column's format is a function (▶ runtime)"); n.fns['format:' + k] = a0[k]; });
          else { if (typeof args[1] !== 'function') throw new TypeError(".format('" + a0 + "', v => …): a column, then a function of its value (▶ runtime)"); n.fns['format:' + a0] = args[1]; }
          break;
        case 'unitmap':
          if (a0 && typeof a0 === 'object') Object.keys(a0).forEach((k) => { n.attrs['unit:' + k] = a0[k]; });
          else if (args.length > 1) n.attrs['unit:' + a0] = args[1]; else n.attrs.unit = a0; break;
        case 'docs+': n.docs = st.docs.concat([C.docOf(a0)]); break;
        case 'rules+': n.rules = (st.rules || []).concat([{ v: a0, opts: args[1] || {} }]); break;
        case 'marks+': if (!a0 || !a0._isQuery) throw new TypeError('.marks(query, { at, label }): the first argument is a query'); n.marks = (st.marks || []).concat([{ query: a0, opts: args[1] || {} }]); break;
        case 'uses+': {
          const f = frags[a0];
          if (!f) { const near = nearest(a0, Object.keys(frags)); throw new TypeError("no fragment '" + a0 + "'." + (near ? " Did you mean '" + near + "'?" : ' Fragments: ' + (Object.keys(frags).join(', ') || 'none') + '.')); }
          if (!fragFor(f, st.kind)) throw new TypeError('fragment ' + f.name + ' is for ' + f.kinds.join(', ') + '; this is a ' + st.kind + '.');
          if (st.uses.indexOf(a0) >= 0) return st;
          n.uses = st.uses.concat([a0]);
          Object.keys(f.attrs).forEach((k) => { if (!(k in n.attrs)) n.attrs[k] = f.attrs[k]; });
          if (f.decorate) {
            const r = f.decorate(mk(n));
            if (!isNode(r)) throw new TypeError('fragment ' + f.name + ': decorate must return the node');
            return Object.assign({}, r._state, { src });
          }
          break;
        }
        case 'attrs': if (typeof a0 !== 'string') throw new TypeError(".set(name, value): name is a string"); n.attrs[a0] = args[1]; break;
        case 'fills': n.fills = Object.assign({}, st.fills, { [a0]: args[1] }); break;
        // round 1 saw "internal: undefined" here: name the component and the method
        default: throw new TypeError(st.kind + (st.id ? " '" + st.id + "'" : '') + ': .' + name + '(…) is listed for ' + st.kind + ' but cannot be applied (' + (how === undefined ? 'no rule for it' : how) + '). ' + noMethod(Object.assign({}, st, { kind: st.kind }), '\u0000').replace(/^[^.]*\. /, ''));
      }
      return n;
    }
    function base(kind, query, extra, src) {
      if (Q_KINDS[kind] && kind !== 'each' && !(extra && extra.values) && !(query && (query._isQuery || query._isRuns))) {
        throw new TypeError('ui.' + kind + '(query): pass a query, tap.events(…)… or tap.derived(…); got ' + (query === undefined ? 'nothing' : typeof query));
      }
      return mk(Object.assign({ kind, id: null, title: null, query: query || null, attrs: {}, fns: {}, docs: [], uses: [], children: [], fills: {}, src }, extra || {}));
    }
    const kidsSrc = (args) => args.map(srcOf).join(', ');
    const ui = {
      // a query, or (inside ui.each) a value: ui.stat(r.p95)
      stat: (q) => base('stat', q && (q._isQuery || q._isRuns) ? q : null, q && (q._isQuery || q._isRuns) ? null : { values: [{ v: q === undefined ? null : q }] }, 'ui.stat(' + srcOf(q) + ')'),
      table: (q) => base('table', q, null, 'ui.table(' + srcOf(q) + ')'),
      tail: (q) => base('tail', q || C.events(), null, 'ui.tail(' + (q ? srcOf(q) : '') + ')'),
      chart: {
        line: (q) => base('chart.line', q, null, 'ui.chart.line(' + srcOf(q) + ')'),
        bar: (q) => base('chart.bar', q, null, 'ui.chart.bar(' + srcOf(q) + ')'),
        area: (q) => base('chart.area', q, null, 'ui.chart.area(' + srcOf(q) + ')'),
      },
      timeline: (q) => base('timeline', q, null, 'ui.timeline(' + srcOf(q) + ')'),
      spark: (q) => base('spark', q && q._isQuery ? q : null, q && q._isQuery ? null : { values: (Array.isArray(q) ? q : []).map((v) => ({ v })) }, 'ui.spark(' + srcOf(q) + ')'),
      heat: (q) => base('heat', q, null, 'ui.heat(' + srcOf(q) + ')'),
      json: (q) => base('json', q, null, 'ui.json(' + srcOf(q) + ')'),
      grid: function () { const a = Array.prototype.slice.call(arguments); return base('grid', null, { children: kids(a, 'grid') }, 'ui.grid(' + kidsSrc(a) + ')'); },
      row: function () { const a = Array.prototype.slice.call(arguments); return base('row', null, { children: kids(a, 'row') }, 'ui.row(' + kidsSrc(a) + ')'); },
      stack: function () { const a = Array.prototype.slice.call(arguments); return base('stack', null, { children: kids(a, 'stack') }, 'ui.stack(' + kidsSrc(a) + ')'); },
      section: function (title) { const a = Array.prototype.slice.call(arguments, 1); return base('section', null, { title: String(title), attrs: { title: String(title) }, children: kids(a, 'section') }, 'ui.section(' + JSON.stringify(String(title)) + (a.length ? ', ' + kidsSrc(a) : '') + ')'); },
      tabs: (o) => {
        if (!o || typeof o !== 'object' || isNode(o)) throw new TypeError("ui.tabs({ 'Faults': node, 'IRQs': node })");
        const labels = Object.keys(o);
        return base('tabs', null, { children: labels.map((k) => { const n = o[k]; if (!isNode(n)) throw new TypeError('ui.tabs: "' + k + '" is not a node'); return n; }), attrs: { labels } }, 'ui.tabs(' + srcOf(o) + ')');
      },
      list: (items, fn) => {
        if (!Array.isArray(items)) throw new TypeError('ui.list(items, item => node): items is an array (⚙ build time; for rows of a query use ui.each)');
        return items.map((it, i) => { const n = fn(it, i); if (!isNode(n)) throw new TypeError('ui.list: the function must return a node for ' + JSON.stringify(it)); return n; });
      },
      each: (q, fn) => {
        if (!q || !q._isQuery) throw new TypeError('ui.each(query, row => node): one node per row, at runtime (▶); for a fixed list use ui.list');
        if (typeof fn !== 'function') throw new TypeError('ui.each(query, row => node): the second argument is a function');
        return base('each', q, { fns: { item: fn } }, 'ui.each(' + srcOf(q) + ', ' + fn.toString() + ')');
      },
      when: (cond, child) => {
        if (!isNode(child)) throw new TypeError('ui.when(cond, node): cond is a param, true/false, or c => … (▶)');
        return base('when', null, { children: [child], fns: { when: cond } }, 'ui.when(' + srcOf(cond) + ', ' + srcOf(child) + ')');
      },
      slot: (name) => base('slot', null, { attrs: { slot: String(name) } }, 'ui.slot(' + JSON.stringify(String(name)) + ')'),
      handlers: () => base('handlers', null, null, 'ui.handlers()'),
      runs: () => base('runs', null, null, 'ui.runs()'),
      types: () => base('types', null, null, 'ui.types()'),
      md: (text) => base('md', null, { fns: typeof text === 'function' ? { text } : {}, attrs: typeof text === 'function' ? {} : { text: String(text) } }, 'ui.md(' + srcOf(text) + ')'),
    };
    function kids(args, kind) {
      return flatKids(args).map((k, i) => {
        if (!isNode(k)) throw new TypeError('ui.' + kind + '(…): child ' + (i + 1) + ' is not a node' + (k && k._isQuery ? ' but a query; wrap it: ui.table(q), ui.stat(q), ui.chart.line(q)' : ''));
        return k;
      });
    }

    /* ----- params ----- */
    function mkParam(p) {
      const o = Object.assign({ _isParam: true, docs: [] }, p);
      o.doc = (d) => mkParam(Object.assign({}, o, { docs: o.docs.concat([d]), src: o.src + '.doc(' + srcOf(d) + ')' }));
      o.label = (l) => mkParam(Object.assign({}, o, { opts: Object.assign({}, o.opts, { label: l }), src: o.src + '.label(' + srcOf(l) + ')' }));
      o.toSource = () => o.src;
      return Object.freeze(o);
    }
    const pname = (n, who) => { if (!/^[A-Za-z][\w]{0,40}$/.test(String(n))) throw new TypeError('param.' + who + '(name, …): a name like threshold or window'); return String(n); };
    const param = {
      slider: (name, dflt, opts) => {
        opts = opts || {};
        if (opts.steps && !Array.isArray(opts.steps)) throw new TypeError('param.slider: steps is a list of values');
        if (!opts.steps && typeof dflt !== 'number') throw new TypeError("param.slider('" + name + "', default, {min, max, step}): a number default, or give steps: ['1m', '5m', …]");
        if (typeof dflt === 'string') dur(dflt, 'param.slider');
        return mkParam({ name: pname(name, 'slider'), kind: 'slider', default: dflt, opts, src: 'param.slider(' + [name, dflt, opts].map(srcOf).join(', ') + ')' });
      },
      select: (name, options, opts) => {
        opts = opts || {};
        if (!(Array.isArray(options) || (options && (options._isRuns || options._isQuery)))) throw new TypeError("param.select(name, options): a list, tap.runs()…, or a query whose first column is the value");
        return mkParam({ name: pname(name, 'select'), kind: 'select', options, default: opts.default !== undefined ? opts.default : Array.isArray(options) ? optVal(options[0]) : 'latest', opts, src: 'param.select(' + [name, options, opts].map(srcOf).join(', ') + ')' });
      },
      toggle: (name, dflt, opts) => mkParam({ name: pname(name, 'toggle'), kind: 'toggle', default: !!dflt, opts: opts || {}, src: 'param.toggle(' + [name, !!dflt, opts || {}].map(srcOf).join(', ') + ')' }),
      text: (name, dflt, opts) => mkParam({ name: pname(name, 'text'), kind: 'text', default: dflt === undefined ? '' : String(dflt), opts: opts || {}, src: 'param.text(' + [name, dflt || '', opts || {}].map(srcOf).join(', ') + ')' }),
      current: (name) => mkParam({ name: pname(name || 'run', 'current'), kind: 'current', default: 'current', opts: { label: 'run' }, src: 'param.current(' + srcOf(name || 'run') + ')' }),
      ref: (name) => mkParam({ name: pname(name, 'ref'), kind: 'ref', ref: true, src: 'param.ref(' + srcOf(name) + ')' }),
    };
    function optVal(o) { return o && typeof o === 'object' ? o.value : o; }

    /* ----- tap: data sources ----- */
    function runsQ(n) {
      const o = { _isRuns: true, n: n || 50, src: 'tap.runs()' + (n ? '.latest(' + n + ')' : '') };
      o.latest = (k) => runsQ(k);
      o.describe = () => ({ runs: o.n });
      o.reads = () => ({ types: ['*'], views: [] });
      return o;
    }
    const tap = {
      events: C.events,
      derived: C.derived,
      runs: () => runsQ(),
      query: (name) => {
        const s = env.querySource && env.querySource(name);
        if (!s) throw new TypeError('no saved query ' + JSON.stringify(name) + (env.queryNames ? '; saved: ' + (env.queryNames().join(', ') || 'none') : ''));
        const q = evaluate('return (' + s + ');', {});
        return q._withSrc('tap.query(' + JSON.stringify(name) + ')');
      },
      board: (name) => {
        const s = env.boardSource && env.boardSource(name);
        if (!s) throw new TypeError('no board ' + JSON.stringify(name));
        const sub = create(Object.assign({}, env, { register: null }));
        const r = sub.evaluateBoard(s);
        return r;
      },
      // tap.type('pantry.request', { doc, fields, run }), or chained: .doc(…).field(name, spec)
      type: (t, spec) => declare(t, spec),
    };

    /* ----- declared event types ----- */
    function mark(d) {
      if (curEval && d.evals.indexOf(curEval) < 0) d.evals.push(curEval);
      if (curLib) { const l = libDecls[curLib] = libDecls[curLib] || []; if (l.indexOf(d.type) < 0) l.push(d.type); }
    }
    function addField(d, name, f) {
      const old = d.fields[name];
      if (old && old.type !== f.type && !(old.type === 'any' || f.type === 'any')) warn(d.type + ': field ' + name + ' is declared ' + old.type + ' and ' + f.type);
      d.fields[name] = Object.assign({}, old || {}, f);
    }
    function declare(name, spec) {
      const o = C.typeSpec(name, spec);
      const d = decls[name] = decls[name] || { type: String(name), summary: '', body: '', fields: {}, run: 'optional', from: curLib ? 'lib:' + curLib : 'board', evals: [] };
      mark(d);
      if (o.summary !== undefined) d.summary = o.summary;
      if (o.body !== undefined) d.body = o.body;
      if (o.run !== undefined) d.run = o.run;
      Object.keys(o.fields || {}).forEach((k) => addField(d, k, o.fields[k]));
      return declApi(d);
    }
    function declApi(d) {
      const api = {
        _isType: true,
        name: d.type,
        doc: (x) => declare(d.type, { doc: x }),
        field: (name, f) => { mark(d); addField(d, String(name), C.fieldSpec(d.type, String(name), f)); return api; },
        fields: (o) => declare(d.type, { fields: o }),
        run: (mode) => declare(d.type, { run: mode }),
        events: () => C.events(d.type),
        spec: () => declCopy(d),
        toSource: () => 'tap.type(' + JSON.stringify(d.type) + ')',
      };
      return new Proxy(api, { get(t, k) { if (typeof k === 'symbol' || k in t) return t[k]; if (k === 'then' || k === 'toJSON' || k.charAt(0) === '_') return undefined; const near = nearest(k, Object.keys(api)); throw new TypeError("tap.type('" + d.type + "') has no method \"" + k + '".' + (near ? ' Did you mean "' + near + '"?' : ' Methods: doc, field, fields, run, events, spec')); } });
    }
    function declCopy(d) {
      const f = {};
      Object.keys(d.fields).forEach((k) => { f[k] = Object.assign({}, d.fields[k]); });
      return { type: d.type, summary: d.summary, body: d.body, fields: f, run: d.run, from: d.from };
    }
    // the declarations a board's evaluation made (or loaded from libs); all of them outside an evaluation
    function declsOf(evalId) {
      const out = {};
      Object.keys(decls).forEach((k) => { const d = decls[k]; if (!evalId || d.evals.indexOf(evalId) >= 0) out[k] = declCopy(d); });
      return out;
    }

    /* ----- boards ----- */
    function dash(name) {
      if (!C.NAME.test(String(name))) throw new TypeError("dash(name): a lowercase word like 'kernel-boot'");
      return mkDash({ name: String(name), title: String(name), params: [], view: null, ons: [], docs: [], group: '' });
    }
    function mkDash(d) {
      const api = {
        _isDash: true,
        title: (t) => mkDash(Object.assign({}, d, { title: String(t) })),
        group: (g) => mkDash(Object.assign({}, d, { group: String(g) })),
        params: function () {
          const ps = flatKids(Array.prototype.slice.call(arguments));
          ps.forEach((p) => { if (!p || !p._isParam) throw new TypeError('dash.params(…): pass params made with param.slider/select/toggle/text'); });
          return mkDash(Object.assign({}, d, { params: d.params.concat(ps) }));
        },
        view: (n) => { if (!isNode(n)) throw new TypeError('dash.view(node): one node; wrap several in ui.grid(…), ui.row(…) or ui.stack(…)'); return mkDash(Object.assign({}, d, { view: n })); },
        on: (glob, fn) => { if (typeof fn !== 'function') throw new TypeError("dash.on('alert.*', (e, c) => …): a function per new event (▶)"); return mkDash(Object.assign({}, d, { ons: d.ons.concat([{ glob: String(glob), fn }]) })); },
        doc: (x) => mkDash(Object.assign({}, d, { docs: d.docs.concat([C.docOf(x)]) })),
        register: () => {
          if (!d.view) throw new TypeError('dash(' + JSON.stringify(d.name) + ').register(): give it a .view(…) first');
          const b = board(d);
          registered.push(b);
          if (env.register) env.register(b);
          return b;
        },
      };
      return new Proxy(api, { get(t, k) { if (typeof k === 'symbol' || k in t) return t[k]; if (k === 'then' || k === 'toJSON' || k.charAt(0) === '_') return undefined; const near = nearest(k, Object.keys(api)); throw new TypeError('dash has no method "' + k + '".' + (near ? ' Did you mean "' + near + '"?' : '')); } });
    }
    function board(d0) {
      // the evaluation that registered it: its IR gets that evaluation's declarations (ir.types)
      const d = d0.evalId !== undefined ? d0 : Object.assign({}, d0, { evalId: curEval });
      return {
        _isBoard: true, name: d.name, title: d.title, group: d.group, params: d.params, view: d.view, ons: d.ons, docs: d.docs,
        types: () => declsOf(d.evalId),
        build: (opts) => build(d, opts || {}),
        edit: (id, fn) => {
          const ov = { op: 'edit', id, fn };
          const nd = Object.assign({}, d, { view: applyOps(d.view, [ov]) });
          return board(nd);
        },
      };
    }

    /* ----- handlers ----- */
    function handler(name) {
      if (!C.NAME.test(String(name))) throw new TypeError("handler(name): a lowercase word like 'faults-by-cpu'");
      return mkHandler({ name: String(name), kind: 'reduce', version: 1, const: {} });
    }
    handler.spans = (name) => {
      if (!C.NAME.test(String(name))) throw new TypeError("handler.spans(name): a lowercase word like 'irq-spans'");
      return mkHandler({ name: String(name), kind: 'spans', version: 1, const: {}, spans: {} });
    };
    const fnSrc = (f, what) => { if (typeof f !== 'function') throw new TypeError(what + ': pass a function (it runs in the actor, ▶)'); return f.toString(); };
    function mkHandler(h) {
      const set = (patch) => mkHandler(Object.assign({}, h, patch));
      const api = {
        _isHandler: true,
        on: function () { return set({ on: flatKids(Array.prototype.slice.call(arguments)).map(String) }); },
        where: (f) => set({ where: fnSrc(f, 'where') }),
        key: (f) => set({ key: fnSrc(f, 'key') }),
        reduce: (f, init) => set({ reduce: fnSrc(f, 'reduce'), init: init === undefined ? null : init }),
        const: (o) => set({ const: Object.assign({}, h.const, o) }),
        version: (v) => set({ version: Math.max(1, Number(v) || 1) }),
        retain: (d) => { dur(d, 'retain'); return set({ retain: d }); },
        replay: (o) => set({ replay: o }),
        doc: (d) => set({ doc: typeof d === 'function' ? null : d }),
        start: (t) => set({ spans: Object.assign({}, h.spans, { start: String(t) }) }),
        end: (t) => set({ spans: Object.assign({}, h.spans, { end: String(t) }) }),
        by: (f) => set({ spans: Object.assign({}, h.spans, { by: fnSrc(f, 'by') }) }),
        fields: (f) => set({ spans: Object.assign({}, h.spans, { fields: fnSrc(f, 'fields') }) }),
        timeout: (d) => set({ spans: Object.assign({}, h.spans, { timeout: dur(d, 'timeout') }) }),
        spec: () => spec(h),
        install: (opts) => {
          const s = spec(h);
          C.compileHandler(s);   // parse errors here, before the actor sees it
          if (!env.install) throw new TypeError('handlers are installed from the page, the agent (ws.install) or the CLI (slop tap <store> handler install)');
          return env.install(s, opts || {});
        },
        toSource: () => 'handler(' + JSON.stringify(h.name) + ')',
      };
      return new Proxy(api, { get(t, k) { if (typeof k === 'symbol' || k in t) return t[k]; if (k === 'then' || k === 'toJSON' || k.charAt(0) === '_') return undefined; const near = nearest(k, Object.keys(api)); throw new TypeError('handler has no method "' + k + '".' + (near ? ' Did you mean "' + near + '"?' : ' Methods: ' + Object.keys(api).filter((x) => x[0] !== '_').join(', '))); } });
    }
    function spec(h) {
      const s = Object.assign({}, h);
      if (h.kind === 'spans') {
        if (!h.spans.start || !h.spans.end) throw new TypeError('handler.spans(' + JSON.stringify(h.name) + '): give .start(type) and .end(type)');
        s.on = h.on || (h.spans.start === h.spans.end ? [h.spans.start] : [h.spans.start, h.spans.end]);
      }
      if (!s.on || !s.on.length) throw new TypeError('handler ' + h.name + ': .on(type) is required');
      return s;
    }

    /* ----- fragments ----- */
    function fragment(name) {
      if (!/^[a-z][\w-]{0,40}$/.test(String(name))) throw new TypeError("fragment(name): a word like 'thresholds'");
      const f = frags[name] = frags[name] || { name: String(name), kinds: [], attrs: {}, methods: {}, decorate: null, global: false, docs: [] };
      const api = {
        for: function () { f.kinds = flatKids(Array.prototype.slice.call(arguments)).map(String); return api; },
        attr: (k, v) => { f.attrs[k] = v === undefined ? null : v; return api; },
        method: (k, fn, o) => {
          const builtin = f.kinds.concat(f.global || !f.kinds.length ? Object.keys(KINDS) : []).filter((kind) => KINDS[kind] && (KINDS[kind][k] || COMMON[k]));
          if (builtin.length || COMMON[k]) throw new TypeError('fragment ' + f.name + ': "' + k + '" is a built-in method of ' + (builtin[0] || 'every node') + '; a fragment adds methods, it does not replace them. Name it differently, or use .decorate(b => b.' + k + '(…)).');
          if (typeof fn !== 'function') throw new TypeError('fragment.method(name, (b, …args) => b…, {doc})');
          f.methods[k] = { fn, doc: o && o.doc };
          return api;
        },
        decorate: (fn) => { f.decorate = fn; return api; },
        global: () => { f.global = true; return api; },
        doc: (d) => { f.docs.push(d); return api; },
        spec: () => f,
      };
      return api;
    }

    /* ----- lib ----- */
    function lib(name) {
      if (libs[name]) { (libDecls[name] || []).forEach((t) => mark(decls[t])); return libs[name]; }
      const s = BUILTIN_LIBS[name] || (env.libSource && env.libSource(name));
      if (!s) throw new TypeError('no lib ' + JSON.stringify(name) + (env.libNames ? '; libs: ' + env.libNames().concat(Object.keys(BUILTIN_LIBS)).join(', ') : ''));
      const exp = libs[name] = {};
      const was = curLib; curLib = name;
      try { evaluate(s, { exports: exp }); } finally { curLib = was; }
      return exp;
    }

    /* ----- evaluation ----- */
    const scope = { tap, ui, param, x: C.x, dash, handler, fragment, lib, dur, events: C.events, derived: C.derived };
    function evaluate(source, extra) {
      const names = Object.keys(scope).concat(Object.keys(extra || {}));
      const vals = names.map((k) => (extra && k in extra ? extra[k] : scope[k]));
      const f = new Function(names.join(', '), '"use strict";\n' + source);
      return f.apply(null, vals);
    }
    function evaluateBoard(source) {
      const before = registered.length;
      const was = curEval; curEval = ++evalSeq;
      try {
        const r = evaluate(source);
        const b = registered.slice(before);
        if (b.length) return b[b.length - 1];
        if (r && r._isDash) return r.register();
        if (r && r._isBoard) return r;
      } finally { curEval = was; }
      throw new TypeError('the source registered no board: end it with dash(name)….register()');
    }
    // load fragments from the store and the built-ins; done once per scope
    Object.keys(BUILTIN_FRAGMENTS).forEach((k) => evaluate(BUILTIN_FRAGMENTS[k]));
    if (env.fragmentSources) env.fragmentSources().forEach((s) => { try { evaluate(s.source); } catch (e) { warn('fragment ' + s.name + ': ' + e.message); } });

    // page-side steps (.map, .filter) are functions that may close over values: only the same query object shares them
    const specIds = new WeakMap();
    let specN = 0;
    function specId(sp) { if (!specIds.has(sp)) specIds.set(sp, ++specN); return specIds.get(sp); }

    /* ----- the IR ----- */
    function build(d, opts) {
      // a param op saves a param's default (b.param(name).setDefault(v)); the rest change the view
      const allOps = opts.overrides || [];
      const pdef = {};
      allOps.filter((o) => o.op === 'param').forEach((o) => {
        if (!d.params.some((p) => p.name === o.name)) throw new TypeError('the board has no param "' + o.name + '". Params: ' + (d.params.map((p) => p.name).join(', ') || 'none'));
        pdef[o.name] = o.default;
      });
      const dparams = d.params.map((p) => (p.name in pdef ? Object.assign({}, p, { default: pdef[p.name] }) : p));
      const view = applyOps(d.view, allOps.filter((o) => o.op !== 'param'));
      const pvals = {};
      const runs = opts.runs || [];   // run ids, newest first
      const resolve = (p, v) => {
        if (p.kind === 'current' || (p.kind === 'select' && p.options && p.options._isRuns)) {
          if (v === 'current') return opts.openRun || runs[0] || null;
          if (v === 'latest') return runs[0] || null;
          if (v === 'previous') return runs[1] || runs[0] || null;
          if (v === 'all' || v === '*') return null;
        }
        return v;
      };
      dparams.forEach((p) => { pvals[p.name] = resolve(p, opts.params && p.name in opts.params ? opts.params[p.name] : p.default); });
      Object.keys(opts.params || {}).forEach((k) => { if (!(k in pvals)) pvals[k] = opts.params[k]; });
      const nodes = {}, order = [], queries = {}, edges = [], qByKey = {};
      let auto = 0;
      const pnames = d.params.map((p) => p.name);
      function addQuery(q, nodeId, role) {
        if (q._isRuns) { const id = 'runs'; queries[id] = queries[id] || { id, runs: q.n, reads: { types: ['*'], views: [] }, params: [], src: q.src, nodes: [] }; queries[id].nodes.push(nodeId); edges.push(['types:*', id]); edges.push([id, nodeId]); return id; }
        // Two nodes share a query only when it is the same SQL with the same arguments and the same
        // page-side steps. Source text is not identity: a helper that captures a value, or
        // x.countDistinct(fn), gives different queries the same text (synthesis of rounds 1-3:
        // three stats on one board showed the same count)
        let c;
        try { c = q.toSQL(pvals); } catch (e) { throw new TypeError('node ' + nodeId + ': ' + e.message); }
        const post = q._spec.post || [];
        const key = c.sql + '\u0000' + JSON.stringify(c.args) + (post.length ? '\u0000' + specId(q._spec) : '');
        let id = qByKey[key];
        if (!id) {
          id = 'q' + (Object.keys(queries).length + 1);
          qByKey[key] = id;
          queries[id] = { id, sql: c.sql, args: c.args, reads: c.reads, params: c.params, window: c.window, src: q._spec.src, spec: q._spec, nodes: [] };
          c.reads.types.forEach((t) => edges.push(['type:' + t, id]));
          c.reads.views.forEach((v) => edges.push(['view:' + v, id]));
          c.params.forEach((p) => edges.push(['param:' + p, id]));
        }
        queries[id].nodes.push(nodeId + (role ? ':' + role : ''));
        edges.push([id, nodeId]);
        return id;
      }
      function walk(n, parent, fills) {
        let st = n._state;
        fills = Object.assign({}, fills, st.fills);
        if (st.kind === 'slot') {
          const f = fills[st.attrs.slot];
          if (!f) return null;
          return walk(f, parent, fills);
        }
        const id = st.id || (st.kind.replace('.', '-') + '-' + (++auto));
        if (nodes[id]) throw new TypeError('two nodes have the id "' + id + '"; ids must be unique on a board');
        const out = { id, kind: st.kind, parent, title: st.title || st.attrs.title || null, attrs: st.attrs, fns: st.fns, rules: st.rules || [], marks: [], docs: st.docs, uses: st.uses, values: st.values, children: [], query: null, src: st.src, runtimeParams: [] };
        nodes[id] = out; order.push(id);
        // a tail reads the newest events unless its query says otherwise
        if (st.query && st.kind === 'tail' && st.query._isQuery && !st.query._spec.latest && !st.query._spec.order) out.query = addQuery(st.query.latest(st.attrs.limit || 50), id);
        else if (st.query) out.query = addQuery(st.query, id);
        (st.marks || []).forEach((m) => out.marks.push({ query: addQuery(m.query, id, 'marks'), opts: m.opts }));
        // synthesis of rounds 1-3: a chart of one run with marks from every run
        if (st.marks && st.marks.length && st.query && st.query._isQuery && st.query._spec.run) {
          st.marks.forEach((m) => { if (m.query._isQuery && !m.query._spec.run) { const r = st.query._spec.run; warn('chart ' + id + ' shows one run, but its marks read every run: .marks(tap.events(…).run(' + (r.param ? r.param : JSON.stringify(r.value)) + '), …)'); } });
        }
        if (st.attrs.spark && st.attrs.spark._isQuery) out.spark = addQuery(st.attrs.spark, id, 'spark');
        // params a runtime lambda reads: c.params.x, or attrs that are params
        const fsrc = Object.keys(st.fns).map((k) => typeof st.fns[k] === 'function' ? st.fns[k].toString() : '').concat((st.rules || []).map((r) => typeof r.v === 'function' ? r.v.toString() : '')).join('\n');
        const rp = []; let m; const re = /c\.params\.([A-Za-z_]\w*)/g;
        while ((m = re.exec(fsrc))) if (rp.indexOf(m[1]) < 0) rp.push(m[1]);
        Object.keys(st.attrs).forEach((k) => { const v = st.attrs[k]; if (v && v._isParam && rp.indexOf(v.name) < 0) rp.push(v.name); });
        (st.rules || []).forEach((r) => { if (r.v && r.v._isParam && rp.indexOf(r.v.name) < 0) rp.push(r.v.name); });
        if (st.fns.when && st.fns.when._isParam) rp.push(st.fns.when.name);
        out.runtimeParams = rp;
        rp.forEach((p) => edges.push(['param:' + p, id, { runtime: true }]));
        out.children = st.children.map((k) => walk(k, id, fills)).filter(Boolean);
        return id;
      }
      const root = walk(view, null, {});
      // params referenced but not declared
      const used = {};
      Object.keys(queries).forEach((q) => (queries[q].params || []).forEach((p) => { used[p] = 1; }));
      Object.keys(nodes).forEach((n) => nodes[n].runtimeParams.forEach((p) => { used[p] = 1; }));
      Object.keys(used).forEach((p) => { if (pnames.indexOf(p) < 0 && !(opts.params && p in opts.params)) warn('board ' + d.name + ': param "' + p + '" is used but not declared with .params(…)'); });
      checkDeclared(d, queries);
      const ir = { board: d.name, title: d.title, group: d.group, root, nodes, order, queries, edges, params: dparams, values: pvals, ons: d.ons, docs: d.docs, types: declsOf(d.evalId) };
      ir.explain = (what) => explain(ir, what);
      ir.diff = (other) => diff(ir, other && other.nodes ? other : other.build());
      ir.toYAML = () => C.yaml(irSummary(ir));
      ir.summary = () => irSummary(ir);
      return ir;
    }
    // build checks against declared event types (SLOP3-058): a field a query reads that its
    // type does not declare, and a use against the declared kind. Declarations: the board's own,
    // then the store's (env.typeDecl). A type nobody declared, or declared without fields, is
    // not checked, so boards that do not declare anything get no warnings.
    function checkDeclared(d, queries) {
      const own = declsOf(d.evalId);
      const declOf = (t) => {
        if (own[t] && Object.keys(own[t].fields).length) return own[t];
        const s = env.typeDecl ? env.typeDecl(t) : null;
        return s && s.fields && Object.keys(s.fields).length ? s : null;
      };
      // boards that declare a type differently: every board that reads it hears of it
      const told = {};
      Object.keys(queries).forEach((qid) => ((queries[qid].spec || {}).types || []).forEach((t) => {
        const s = !told[t] && env.typeDecl ? env.typeDecl(t) : null;
        told[t] = 1;
        if (s && s.conflicts && s.conflicts.length) s.conflicts.forEach((c) => warn(t + ': boards disagree: ' + c));
      }));
      Object.keys(queries).forEach((qid) => {
        const q = queries[qid], sp = q.spec;
        if (!sp || sp.source !== 'events' || !sp.types || sp.types.some((t) => /[*?]/.test(t))) return;
        const ds = sp.types.map(declOf);
        if (ds.some((x) => !x)) return;    // a field could belong to the undeclared type
        const declared = {};
        ds.forEach((x) => Object.keys(x.fields).forEach((k) => { if (!declared[k]) declared[k] = x.fields[k]; }));
        const names = Object.keys(declared);
        const panel = String(q.nodes[0] || qid).split(':')[0];
        const use = C.fieldUse(sp);
        Object.keys(use).forEach((f) => {
          // a field under a declared object (or any) is covered by it, and its kind is unknown
          const ps = f.split('.');
          let under = null;
          for (let i = ps.length - 1; i > 0 && !under; i--) { const x = declared[ps.slice(0, i).join('.')]; if (x && (x.type === 'object' || x.type === 'any')) under = x; }
          const dec = declared[f] || null;
          if (!dec && under) return;
          if (!dec) {
            const near = C.nearField(f, names);
            warn('panel ' + panel + ': e.data.' + f + ' is not a declared field of ' + sp.types.join(', ') + ' (declared: ' + names.join(', ') + ').' + (near ? ' Did you mean ' + near + '?' : ''));
            return;
          }
          use[f].kinds.forEach((k) => { if (!C.kindsAgree(dec.type, k)) warn('panel ' + panel + ': ' + f + ' is declared ' + dec.type + ', but ' + use[f].why[k] + ' uses it as a ' + k); });
        });
      });
    }
    function irSummary(ir) {
      const nodes = {};
      ir.order.forEach((id) => {
        const n = ir.nodes[id], o = { kind: n.kind };
        if (n.query) o.query = n.query;
        if (n.title) o.title = n.title;
        ['label', 'x', 'y', 'lane', 'cols', 'span', 'unit'].forEach((k) => { if (n.attrs[k] !== undefined && !(n.attrs[k] && n.attrs[k]._isParam)) o[k] = n.attrs[k]; });
        const lam = Object.keys(n.fns).filter((k) => typeof n.fns[k] === 'function').map((k) => k.replace('format:', 'format ') + ' ▶');
        if (n.rules.length) lam.push('rule ▶');
        if (lam.length) o.lambdas = lam;
        if (n.uses.length) o.uses = n.uses;
        if (n.children.length) o.children = n.children;
        nodes[id] = o;
      });
      const queries = {};
      Object.keys(ir.queries).forEach((q) => { const x = ir.queries[q]; queries[q] = { reads: x.reads.types.concat(x.reads.views.map((v) => 'view ' + v)), params: x.params, plan: x.runs ? 'runs' : 'sql' + (x.window ? ' (window: percentile)' : '') }; });
      return { board: ir.board, params: ir.params.map((p) => p.name + ' (' + p.kind + (p.default !== undefined ? ' ' + srcOf(p.default).replace(/"/g, '') : '') + ')'), nodes, queries };
    }
    function explain(ir, w) {
      const rerun = [], repaint = [], skip = [];
      const qHit = (q) => {
        if (w.type) return q.reads.types.some((t) => t === '*' || C.globRe(t).test(w.type));
        if (w.view) return q.reads.views.indexOf(w.view) >= 0;
        if (w.param) return (q.params || []).indexOf(w.param) >= 0 || (q.runs && false);
        return false;
      };
      const hitQ = {}; Object.keys(ir.queries).forEach((q) => { if (qHit(ir.queries[q])) hitQ[q] = 1; });
      ir.order.forEach((id) => {
        const n = ir.nodes[id];
        const qs = [n.query, n.spark].concat(n.marks.map((m) => m.query)).filter(Boolean);
        if (!qs.length && !n.runtimeParams.length) return;
        if (qs.some((q) => hitQ[q])) rerun.push(id);
        else if (w.param && n.runtimeParams.indexOf(w.param) >= 0) repaint.push(id);
        else skip.push(id);
      });
      return { rerun, repaint, skip, statements: Object.keys(hitQ).length };
    }
    function diff(a, b) {
      const out = [];
      const ids = a.order.concat(b.order.filter((x) => a.order.indexOf(x) < 0));
      ids.forEach((id) => {
        const x = a.nodes[id], y = b.nodes[id];
        if (!x) { out.push({ op: 'add', at: id, kind: y.kind, parent: y.parent }); return; }
        if (!y) { out.push({ op: 'remove', at: id }); return; }
        if (x.kind !== y.kind) out.push({ op: 'set', at: id + '/kind', from: x.kind, to: y.kind });
        if (x.parent !== y.parent) out.push({ op: 'move', at: id, from: x.parent, to: y.parent });
        const qa = x.query && a.queries[x.query], qb = y.query && b.queries[y.query];
        if ((qa && qa.src) !== (qb && qb.src)) {
          const sa = qa ? qa.spec : {}, sb = qb ? qb.spec : {};
          ['run', 'since', 'until', 'latest', 'limit', 'bucket', 'types', 'view'].forEach((k) => { if (JSON.stringify(sa[k]) !== JSON.stringify(sb[k])) out.push({ op: 'set', at: id + '/query/' + k, from: show(sa[k]), to: show(sb[k]) }); });
          if (JSON.stringify(sa.where) !== JSON.stringify(sb.where) || JSON.stringify(sa.agg) !== JSON.stringify(sb.agg) || JSON.stringify(sa.select) !== JSON.stringify(sb.select) || JSON.stringify(sa.groupBy) !== JSON.stringify(sb.groupBy)) out.push({ op: 'set', at: id + '/query', from: qa && qa.src, to: qb && qb.src });
        }
        const keys = {}; Object.keys(x.attrs).concat(Object.keys(y.attrs)).forEach((k) => { keys[k] = 1; });
        Object.keys(keys).forEach((k) => { if (srcOf(x.attrs[k]) !== srcOf(y.attrs[k])) out.push({ op: 'set', at: id + '/' + (k in COMMON || /^(title|label|x|y|cols|span|unit|lane|start|end|clock|yLabel|split|columns|sort|limit|stacked|log|text)$/.test(k) ? k : 'attrs/' + k), from: show(x.attrs[k]), to: show(y.attrs[k]) }); });
        const fk = {}; Object.keys(x.fns).concat(Object.keys(y.fns)).forEach((k) => { fk[k] = 1; });
        Object.keys(fk).forEach((k) => { if (String(x.fns[k]) !== String(y.fns[k])) out.push({ op: 'set', at: id + '/' + k, from: 'λ', to: 'λ' }); });
        if (JSON.stringify(x.children) !== JSON.stringify(y.children) && out.every((o) => o.op !== 'add' && o.op !== 'remove')) out.push({ op: 'order', at: id, from: x.children, to: y.children });
      });
      return out;
    }
    function show(v) {
      if (v === undefined) return undefined;
      if (v && v.ms !== undefined && Object.keys(v).length === 1) return C.yaml ? fmtMs(v.ms) : v.ms;
      if (v && v.value !== undefined && Object.keys(v).length === 1) return v.value;
      if (v && v.param) return 'p.' + v.param;
      if (v && v.ms !== undefined) return fmtMs(v.ms);
      return v;
    }
    function fmtMs(ms) { return ms % 3600000 === 0 ? ms / 3600000 + 'h' : ms % 60000 === 0 ? ms / 60000 + 'm' : ms % 1000 === 0 ? ms / 1000 + 's' : ms + 'ms'; }

    /* ----- overrides: the agent's mutations, kept beside the source ----- */
    // ops: {op:'set', at:'lat/query/since', value} {op:'add', src, after|before|into} {op:'remove', id} {op:'move', id, after|before|into}
    // {op:'edit', id, fn} (programmatic, from board.edit)
    function applyOps(view, ops) {
      let root = view;
      for (const op of ops) root = applyOp(root, op);
      return root;
    }
    function ids(n, out) { out = out || []; const st = n._state; if (st.id) out.push(st.id); st.children.forEach((k) => ids(k, out)); Object.keys(st.fills || {}).forEach((k) => ids(st.fills[k], out)); return out; }
    function findPath(n, id, path) {
      path = path || [];
      if (n._state.id === id) return path.concat([n]);
      for (const k of n._state.children) { const p = findPath(k, id, path.concat([n])); if (p) return p; }
      return null;
    }
    function replaceIn(root, path, fn) {
      // path: nodes from root to target; rebuild upwards
      let cur = fn(path[path.length - 1]);
      for (let i = path.length - 2; i >= 0; i--) {
        const parent = path[i], st = parent._state, old = path[i + 1];
        const kids = [];
        st.children.forEach((k) => { if (k === old) { if (Array.isArray(cur)) kids.push.apply(kids, cur); else if (cur) kids.push(cur); } else kids.push(k); });
        cur = mk(Object.assign({}, st, { children: kids }));
      }
      return Array.isArray(cur) ? cur[0] : cur;
    }
    function need(root, id, what) {
      const p = findPath(root, id);
      if (!p) { const all = ids(root); const near = nearest(id, all); throw new TypeError('the board has no node "' + id + '".' + (near ? ' Did you mean "' + near + '"?' : '') + ' Ids: ' + all.join(', ') + '.'); }
      return p;
    }
    const SETTABLE = ['title', 'label', 'x', 'y', 'yLabel', 'split', 'span', 'cols', 'unit', 'lane', 'start', 'end', 'clock', 'columns', 'sort', 'limit', 'stacked', 'log', 'note', 'text'];
    const QSET = ['since', 'until', 'limit', 'latest', 'run', 'bucket'];
    function applyOp(root, op) {
      if (op.op === 'edit') return replaceIn(root, need(root, op.id), (n) => { const r = op.fn(n); if (!isNode(r)) throw new TypeError('board.edit(id, n => …): return the node'); return r; });
      if (op.op === 'set') {
        const parts = String(op.at).split(/[./]/);
        const id = parts[0], path = parts.slice(1);
        return replaceIn(root, need(root, id), (n) => {
          const st = n._state;
          if (path[0] === 'query') {
            if (!st.query) throw new TypeError(id + ' is a ' + st.kind + ' without a query');
            if (path.length < 2) throw new TypeError(id + '.query: a whole query is not set by path; set one of ' + QSET.map((k) => id + '.query.' + k).join(', ') + ', or replace the node: b.remove(\'' + id + '\') then b.add(ui.…(newQuery).id(\'' + id + '\'), { after: … }), or edit the source');
            if (QSET.indexOf(path[1]) < 0) throw new TypeError(id + '.query.' + path[1] + ' is not settable; settable: ' + QSET.map((k) => 'query.' + k).join(', '));
            const q = st.query[path[1]](op.value);
            return mk(Object.assign({}, st, { query: q, src: st.src }));
          }
          if (path[0] === 'attrs') { const a = Object.assign({}, st.attrs); a[path[1]] = op.value; return mk(Object.assign({}, st, { attrs: a })); }
          if (SETTABLE.indexOf(path[0]) >= 0) {
            const a = Object.assign({}, st.attrs); a[path[0]] = op.value;
            return mk(Object.assign({}, st, { attrs: a, title: path[0] === 'title' ? op.value : st.title }));
          }
          // r2: b.set('freemem', q) to replace a node
          if (!path.length || path[0] === '') throw new TypeError("b.set('" + id + "', …) needs an attribute: b.set('" + id + ".title', 'Free memory'), b.set('" + id + ".query.bucket', '10s'). To replace the node: b.remove('" + id + "') then b.add(node, { after }), or b.source(text) for the whole board");
          const qhint = QSET.indexOf(path[0]) >= 0 && st.query ? " \"" + path[0] + "\" belongs to its query. Use '" + id + ".query." + path[0] + "'." : '';
          throw new TypeError(id + ' is a ' + st.kind + '; "' + path.join('.') + '" is not settable.' + qhint + ' Settable here: ' + SETTABLE.filter((k) => k === 'title' || (KINDS[st.kind] || {})[k] || ['span'].indexOf(k) >= 0).concat(['attrs.*']).concat(st.query ? QSET.map((k) => 'query.' + k) : []).join(', ') + '.');
        });
      }
      if (op.op === 'remove') return replaceIn(root, need(root, op.id), () => null);
      // b.replace(id, node): the new node in the old one's place; it keeps the old id unless it has its own
      if (op.op === 'replace') {
        let node = op.node || evaluate('return (' + op.src + ');');
        if (!isNode(node)) throw new TypeError('replace: the source must evaluate to a node');
        if (!node._state.id) node = node.id(op.id);
        if (node._state.id !== op.id && findPath(root, node._state.id)) throw new TypeError('the board has a node "' + node._state.id + '" already');
        return replaceIn(root, need(root, op.id), () => node);
      }
      if (op.op === 'add' || op.op === 'move') {
        let node;
        if (op.op === 'add') {
          node = op.node || evaluate('return (' + op.src + ');');
          if (!isNode(node)) throw new TypeError('add: the source must evaluate to a node');
          if (!node._state.id) throw new TypeError("an added node needs an id, so later ops can address it: ui.table(q).id('…')");
          if (findPath(root, node._state.id)) throw new TypeError('the board has a node "' + node._state.id + '" already');
        } else {
          const p = need(root, op.id);
          node = p[p.length - 1];
          root = replaceIn(root, p, () => null);
        }
        const anchor = op.after || op.before;
        if (anchor) return replaceIn(root, need(root, anchor), (a) => op.after ? [a, node] : [node, a]);
        const into = op.into || root._state.id;
        if (into) return replaceIn(root, need(root, into), (p) => mk(Object.assign({}, p._state, { children: p._state.children.concat([node]) })));
        return mk(Object.assign({}, root._state, { children: root._state.children.concat([node]) }));
      }
      throw new TypeError('unknown op ' + JSON.stringify(op.op));
    }

    /* ----- grammar description: autocomplete, docs, the agent's prompt ----- */
    function grammar() {
      const g = { components: {}, fragments: {}, params: ['slider(name, default, {min, max, step, unit, steps})', 'select(name, options | tap.runs(), {default: latest|previous|value, label})', 'toggle(name, default, {label})', 'text(name, default)', 'current(name)', 'ref(name)'], query: QUERY_DOC };
      Object.keys(KINDS).forEach((k) => {
        const ms = Object.assign({}, KINDS[k] || {});
        g.components[k] = { doc: KIND_DOCS[k], methods: Object.keys(ms).map((m) => m + ': ' + ms[m][1]) };
      });
      g.common = Object.keys(COMMON).map((m) => m + ': ' + COMMON[m][1]);
      Object.keys(frags).forEach((k) => { const f = frags[k]; g.fragments[k] = { for: f.global ? 'every node' : f.kinds.join(', '), attrs: Object.keys(f.attrs), methods: Object.keys(f.methods).map((m) => m + (f.methods[m].doc && f.methods[m].doc.summary ? ': ' + f.methods[m].doc.summary : '')), doc: (f.docs[0] && f.docs[0].summary) || '' }; });
      return g;
    }

    // a one-node IR, for the tiles ui.each makes at runtime (values, no queries)
    function buildView(view, opts) { return build({ name: 'each', title: '', params: [], view, ons: [], docs: [], group: '' }, opts || {}); }
    return { scope, evaluate, evaluateBoard, build, buildView, applyOps, grammar, registered, warnings, frags, ui, param, tap, dash, handler, fragment, lib, x: C.x, declsOf };
  }

  const QUERY_DOC = [
    "tap.events('mm.fault' | 'mm.*' | ['a','b']) or tap.derived('view'): a query (⚙ build time, compiled to SQL)",
    '.run(r | param) .since(d | param) .until(d)  d: 500ms, 1s, 5m, 2h',
    '.where((e, p) => e.data.lat_us.gt(p.threshold))  e: seq, ts, run, source, type, data.<field>; p: the params',
    '   operators: gt gte lt lte eq ne in([…]) between(a, b) like glob isNull notNull and or not; add sub mul div mod; round lower upper num int str',
    '   x.when(cond, a, b?): a when cond, else b (NULL without b, so sums skip it);  x.and/or/not;  x.runStart(e.run)',
    '.select(e => ({ cpu: e.data.cpu, lat: e.data.lat_us }))  .order(e => e.data.lat_us, "desc") | .order("col", "desc")  .latest(n) .limit(n) .count()',
    ".bucket('1s' [, {by: (e, p) => …}]) .groupBy(e => ({ cpu: e.data.cpu })) .agg({ n: x.count(), p95: e => e.data.lat_us.p(95), avg: e => e.data.x.avg() })",
    '   aggregates: x.count() x.countDistinct(e) .avg() .sum() .min() .max() .p(n) .first() .last(); arithmetic between aggregates without percentiles',
    '.map(r => …) .filter(r => …)  ▶ runtime, in the page, on the rows',
    '.toSQL(params) .explain(params) .doc({summary}) .id(name)',
  ];

  // fragments every board has
  const BUILTIN_FRAGMENTS = {
    thresholds: `fragment('thresholds')
  .for('stat', 'chart.*', 'timeline', 'spark')
  .attr('warn', null).attr('crit', null)
  .method('warn', (b, v) => b.set('warn', v), { doc: { summary: 'Amber at or above this value.', examples: ['.warn(250)'] } })
  .method('crit', (b, v) => b.set('crit', v), { doc: { summary: 'Red at or above this value.', examples: ['.crit(threshold)'] } })
  .decorate(b => b.kind === 'stat' || b.kind === 'spark'
    ? b.tone((v, c) => c.attr('crit') != null && v >= c.attr('crit') ? 'bad' : c.attr('warn') != null && v >= c.attr('warn') ? 'warn' : 'ok')
    : b.kind === 'timeline' ? b : b.band(c => [c.attr('warn'), c.attr('crit')]).rule(c => c.attr('crit'), { label: 'crit' }))
  .doc({ summary: 'warn and crit levels for stats and charts.' })`,
    compare: `fragment('compare').for('stat')
  .attr('better', 'lower')
  .decorate(b => b
    .value((rows, c) => { const r = rows.find(r => r.run === c.params.b); return r ? r.v : null })
    .sub((v, c) => {
      const ra = c.rows.find(r => r.run === c.params.a), a = ra ? ra.v : null
      if (a == null || v == null) return (c.params.a || 'A') + ' has none'
      const d = v - a, pct = a ? Math.round(100 * d / a) : 0
      return 'B ' + (d >= 0 ? '+' : '−') + c.fmt(Math.abs(d)) + ' (' + (pct >= 0 ? '+' : '') + pct + '%) vs A'
    })
    .tone((v, c) => { const ra = c.rows.find(r => r.run === c.params.a), a = ra ? ra.v : null
      return a == null || v == null ? 'ok' : (c.attr('better') === 'lower' ? v > a * 1.05 : v < a * 0.95) ? 'bad' : (c.attr('better') === 'lower' ? v < a * 0.95 : v > a * 1.05) ? 'good' : 'ok' }))
  .doc({ summary: 'A stat over rows {run, v}: shows run B and its difference from run A (params a and b).' })`,
  };
  const BUILTIN_LIBS = {
    common: `
exports.subsystem = (s, run) =>
  ui.section(s,
    ui.grid(
      ui.stat(tap.events(s + '.*').run(run || param.ref('run')).count()).label('events').id(s + '-n'),
      ui.chart.area(tap.events(s + '.*').run(run || param.ref('run')).since('2m').bucket('5s').agg({ n: x.count() }))
        .x('t').y('n').title(s + ' events / 5 s').id(s + '-rate').span(2),
      ui.slot('extra'),
    ).cols(3),
  ).id(s)
   .doc(c => ({ summary: s + ' at a glance', facts: [(c.board.value(s + '-n') || 0).toLocaleString() + ' events this run'] }))

exports.compareBoard = (name) => {
  const a = param.select('a', tap.runs().latest(20), { default: 'previous', label: 'run A' })
  const b = param.select('b', tap.runs().latest(20), { default: 'latest', label: 'run B' })
  const align = param.toggle('align', true, { label: 'align at start' })
  const both = (q) => q.where((e, p) => e.run.in([p.a, p.b]))
  const byRun = (q, agg) => both(q).groupBy(e => ({ run: e.run })).agg(agg)
  const t = (e, p) => x.when(p.align, e.ts.sub(x.runStart(e.run)), e.ts)
  const grew = (s, rows) => {
    const o = rows.find(r => r.stage === s.stage && r.run !== s.run)
    return o ? (s.t1 - s.t0 - (o.t1 - o.t0)) / 1000 : 0
  }
  const stages = both(tap.derived('boot-stages')).limit(500)
  return dash(name).title('Boot compare').group('boot').params(a, b, align)
    .view(ui.stack(
      ui.grid(
        ui.stat(byRun(tap.events('boot.done'), { v: e => e.data.total_ms.max() })).use('compare').label('Boot time').unit('ms').id('boot'),
        ui.stat(byRun(tap.events('mm.fault'), { v: x.count() })).use('compare').label('Faults').id('faults'),
        ui.stat(byRun(tap.events('mm.fault'), { v: e => e.data.lat_us.p(95) })).use('compare').label('p95 fault latency').unit('µs').id('p95'),
        ui.stat(byRun(tap.events('boot.initcall'), { v: e => e.data.dur_us.sum() })).use('compare').label('Initcalls').unit('µs').id('initcalls'),
      ).cols(4),
      ui.chart.line(both(tap.events('mm.fault')).bucket('250ms', { by: t })
          .groupBy(e => ({ run: e.run })).agg({ p95: e => e.data.lat_us.p(95) }))
        .x('t').y('p95').split('run').unit('µs').title('Fault latency p95 · A vs B').id('cmp'),
      ui.grid(
        ui.timeline(stages).lane('run').start('t0').end('t1').clock('ms')
          .label((s, c) => s.run === c.params.b && grew(s, c.rows) > 0.02 ? s.stage + ' +' + Math.round(grew(s, c.rows) * 1000) + ' ms' : s.stage)
          .tone((s, c) => s.run === c.params.b && grew(s, c.rows) > 0.02 ? 'hot' : 'ok')
          .title('Boot stages').id('stages').span(2),
        ui.table(byRun(tap.events('boot.initcall'), { us: e => e.data.dur_us.sum() }).groupBy(e => ({ run: e.run, fn: e.data.fn })).order('us', 'desc').limit(12))
          .title('Slowest initcalls').id('slow-initcalls').unit('us', 'µs'),
      ).cols(3),
    ))
    .doc(c => {
      const rows = c.board.rows('stages') || []
      const worst = rows.filter(s => s.run === c.params.b).map(s => ({ s, d: grew(s, rows) })).sort((p, q) => q.d - p.d)[0]
      return { summary: c.params.b + ' vs ' + c.params.a + ': boot ' + c.board.text('boot') + (worst && worst.d > 0.02 ? ', ' + Math.round(worst.d * 1000) + ' ms of it in ' + worst.s.stage : ''), see: ['boot'] }
    })
}
`,
  };

  return { create, KINDS, COMMON, KIND_DOCS, QUERY_DOC, BUILTIN_FRAGMENTS, BUILTIN_LIBS };
});
