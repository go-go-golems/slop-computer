// Tap's API help, for the agent (run_js: help(), help('ws.install'), help.search('…')) and the
// CLI (slop tap <store> api …): one set of entries for the workspace, the board handle,
// queries, x, components, params, handlers, concepts and recipes, searched together with
// the example boards' source and the store's own event types and fields.
// UMD: window.TapHelp in the page, require() in the verbs and in node tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dsl.js'), require('./catalog.js'), require('./core.js'));
  else root.TapHelp = factory(root.TapDSL, root.TapCatalog, root.TapCore);
})(typeof self !== 'undefined' ? self : this, function (D, CAT, C) {
  'use strict';
  // [name, sig, returns, doc, example, tags]
  const WS = [
    ['ws.types', '()', '{ type: { n, rate, summary, fields } }', 'Every event type with its count, rate per second, notes, and inferred fields (type, range, notes).', "ws.types()['mm.fault'].fields", 'schema fields data what look types'],
    ['ws.peek', '(type, n = 3)', 'Promise<[{ seq, at, run, data }]>', 'The newest events of a type, newest first.', "await ws.peek('kernel.oops', 5)", 'sample example events raw look'],
    ['ws.rows', '(query, params?)', 'Promise<rows>', 'Run a query built with tap.events(…)/tap.derived(…). Params default to the open board\'s values; give missing ones here. Plain row queries stop at 2000 rows unless .limit(n) (a note says so): count and aggregate in SQL instead.', "await ws.rows(tap.events('mm.fault').groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count() }))", 'query run data rows execute'],
    ['ws.sql', "('SELECT …', args?)", 'Promise<rows>', 'Read-only SQL on events(seq, ts, run, source, type, data JSON) and derived(view, key, data, seq, ts, run). One SELECT or WITH; json_extract(data, \'$.field\').', "await ws.sql(\"SELECT run, count(*) AS n FROM events WHERE type = ? GROUP BY run\", ['mm.fault'])", 'sql select raw query'],
    ['ws.runs', '()', '[{ id, n, start, started, open }]', 'Runs (boots), newest first. start is epoch ms, like ts (started is the clock time). In a query, x.runStart(e.run) is the same start.', 'ws.runs()[0].id', 'runs boots latest previous'],
    ['ws.boards', '()', '[{ name, title, group, overrides }]', 'The boards in this store.', 'ws.boards()', 'boards list dashboards'],
    ['ws.board', '(name = the open board)', 'a board handle: show, source, ir, explain, set, add, remove, move, param, overrides, rows, open', 'A handle on one board. help(\'board\') lists its methods.', "const b = ws.board('kernel-boot')", 'board handle dashboard'],
    ['ws.create', '(source | () => { … }, { replace }?)', 'Promise<{ created, check }> (Ask: waits for the person)', 'A new board from its source: params, queries, then dash(\'name\')….register(). Pass the source text (a template literal) or a function whose body is the source; a built dash() object cannot be saved.', "await ws.create(`dash('oops').title('Oopses').view(ui.table(tap.events('kernel.oops').latest(20)).id('t')).register()`)", 'new board create dashboard'],
    ['ws.open', '(name)', '{ opened }', 'Show a board to the person.', "ws.open('kernel-boot')", 'open navigate show'],
    ['ws.install', '(handler(…)… | source, { wait, keep }?)', 'Promise<{ name, version, building, state, rows }>', 'Install or update a handler (runs in the actor on every new event). A new version replays the whole log into new rows and swaps them in; the same version with other code is refused unless { keep: true }. { wait: true } waits until it is live.', "await ws.install(handler('oops-by-comm').on('kernel.oops').key(e => e.data.comm).reduce((s, e) => ({ n: s.n + 1 }), { n: 0 }), { wait: true })", 'handler install live count derived state version'],
    ['ws.handlers', '()', '[{ name, v, state, on, lag, rows, error }]', 'Installed handlers and their state.', 'ws.handlers()', 'handlers state lag'],
    ['ws.handler', '(name)', '{ name, version, state, on, const, init, retain, key, reduce, … }', 'One handler\'s spec: configuration first, then its key and reduce source.', "ws.handler('slow-alert').const", 'handler spec source const'],
    ['ws.retune', "(name, { const, init, retain, where, doc, keep, wait }?)", 'Promise<{ name, version, state, rows }>', 'Install a handler again with new constants (or init, retain, where, doc: a string is the summary), keeping the rest of its spec. Reinstalling by hand instead drops what you leave out (a note names it, e.g. retain). Bumps the version (replays the log) unless { keep: true }; waits until live.', "await ws.retune('slow-alert', { const: { threshold_us: 800, burst: 6 } })", 'retune change constants threshold handler version tweak'],
    ['ws.uninstall', '(name)', 'Promise', 'Remove a handler and its rows (the events it emitted stay). A change: follows the mode.', "await ws.uninstall('probe')", 'uninstall remove delete handler drop'],
    ['ws.rebuild', '(name)', 'Promise', 'Replay the log into a handler (same version).', "await ws.rebuild('faults-by-cpu')", 'rebuild replay'],
    ['ws.describe', '(name)', 'a board\'s source, a handler\'s spec, or a type\'s fields', 'Explain a board, handler or event type by name.', "ws.describe('slow-alert')", 'describe explain what is'],
    ['ws.plan', "('title', async () => { … })", 'Promise<{ plan, ops | applied }>', 'Group changes under one title (one plan card in Ask mode).', "await ws.plan('Per-CPU view', async () => { await b.add(…); await b.set(…) })", 'plan group changes ask'],
    ['ws.undo', '(board)', 'Promise', 'Remove the board\'s last override.', "await ws.undo('kernel-boot')", 'undo revert'],
    ['ws.bake', '(board)', '{ source, overrides, hint }', 'The source and overrides, to fold them into new source with ws.board(name).source(text, { bake: true }).', "ws.bake('kernel-boot')", 'bake fold overrides'],
    ['ws.save.query', '(name, query)', 'Promise<{ saved, use }>', 'Save a query; boards read it with tap.query(name).', "await ws.save.query('slow-faults', tap.events('mm.fault').where(e => e.data.lat_us.gt(500)))", 'save query reuse'],
    ['ws.save.note', '(title, text)', 'Promise', 'Save a note for the person.', "await ws.save.note('Boot regression', 'mm_init +72 ms in boot-17')", 'note save'],
    ['ws.show', "(ui.… node | query | 'source', { title, params }?)", 'Promise<{ widget, title, shows, issues? }>', 'Draw a live widget in the chat: it updates as events arrive. Any mode (it changes nothing). The person can pin it as a tile, add it to the open board, or export it (PNG, SVG, HTML, CSV, JSON). A query shows as a table.', "await ws.show(ui.chart.bar(tap.events('mm.fault').groupBy(e => ({ cpu: e.data.cpu })).agg({ n: x.count() })).x('cpu').y('n'), { title: 'Faults per CPU' })", 'show chat widget inline chart answer display live visualize'],
    ['ws.screenshot', "(board name | ws.board(name) | 'board/panel' | panel id | 'w1' or what ws.show returned | 'tiles' | ui node | query, { width }?)", 'Promise<{ screenshot, size, image, issues, checked, shows? }>', 'A PNG of what the person sees, checked for clipped text, tables that scroll sideways, overlapping or cut-off labels, empty charts and errors. The image goes to the model when it reads images; otherwise shows gives the same view as text. The check does not say whether the numbers are right. No argument: the open board; a panel id on a board that is not open opens it. A node or query is drawn offscreen first (a preview).', "await ws.screenshot('lat') · await ws.screenshot(ui.table(q), { width: 400 })", 'screenshot image see look visual check validate layout verify picture png'],
    ['ws.tile', "(node | 'source' | 'w1', { title, span }?)", 'Promise<{ tile }> (Ask: waits for the person)', 'Pin a widget as a tile (the Tiles view, live). A change: follows the mode.', "await ws.tile('w1', { title: 'Faults per CPU', span: 2 })", 'tile pin save widget keep'],
    ['ws.tiles', '()', '[{ id, title, src, span }]', 'The pinned tiles.', 'ws.tiles()', 'tiles pinned list'],
    ['ws.untile', '(id)', 'Promise', 'Unpin a tile.', "await ws.untile('t1x2y3')", 'untile unpin remove tile'],
    ['ws.examples', '()', '[{ name, summary, installed }]', 'The example boards (17), to start from.', 'ws.examples()', 'examples start template'],
    ['ws.example', '(name)', '{ name, source, handlers, feed }', 'One example board\'s source and its handlers\' source.', "ws.example('per-cpu').source", 'example source template'],
  ];
  const BOARD = [
    ['b.show', '()', 'Promise<{ params, panels: [{ id, title, shows, error?, note? }] }>', 'What the person sees now on the board (opens it): each panel\'s value, row count, EMPTY or error. Check your changes with it.', 'await b.show()', 'verify check see screen panels values'],
    ['b.source', '(text?, { bake }?)', 'the source (no argument) · Promise (with text)', 'Read the board\'s source, or replace it (must build; same dash name).', 'b.source()', 'source code read replace'],
    ['b.ir', '()', 'a summary of nodes, queries, params', 'The built board: node ids, kinds, queries.', 'b.ir()', 'ir nodes ids structure'],
    ['b.explain', "('mm.fault' | 'threshold')", 'what reruns or repaints', 'What a new event of a type, or a param change, touches.', "b.explain('threshold')", 'explain edges dependencies'],
    ['b.set', "('node.setting', value)", 'Promise<{ op, overrides }>', "An override: title, label, span, unit, x, y, attrs.<name>, query.since, query.until, query.limit, query.latest, query.run, query.bucket. A wrong path lists what is settable.", "await b.set('lat.query.since', '5m')", 'set change title label window since threshold attrs'],
    ['b.add', '(ui.….id(\'x\'), { after | before | into: id })', 'Promise<{ op, overrides }>', 'Add a node (it needs .id). Queries in it may use the board\'s params by name: param.ref(\'run\'), (e, p) => p.threshold.', "await b.add(ui.chart.bar(q).x('cpu').y('n').title('Per CPU').id('per-cpu'), { after: 'lat' })", 'add panel chart node insert'],
    ['b.remove', '(id)', 'Promise', 'Remove a node.', "await b.remove('tail')", 'remove delete panel'],
    ['b.move', '(id, { after | before | into: id })', 'Promise', 'Move a node.', "await b.move('slow', { before: 'lat' })", 'move reorder'],
    ['b.param', "('name').value(v) | .value() | .reset()", 'Promise<{ param, view, value }> | { name, default, view, value }', 'value(v) sets a param for the person\'s view (not saved) and waits for the panels; value() reads it (default, view, and value: what queries use, a run id for latest); reset() returns to the default.', "await b.param('run').value('boot-18') · b.param('run').value()", 'param slider select run picker value'],
    ['b.screenshot', '(panel id?, { width }?)', 'Promise<{ screenshot, size, image, issues }>', 'ws.screenshot for this board (opens it): the whole board, or one panel.', "await ws.board('kernel-boot').screenshot('lat')", 'screenshot board panel image check'],
    ['b.overrides', '()', '[ops]', 'The board\'s overrides.', 'b.overrides()', 'overrides changes'],
    ['b.rows', '(id)', 'Promise<rows>', 'The rows a panel drew with the person\'s params (opens the board).', "await b.rows('lat')", 'rows panel data drawn'],
    ['b.params', '()', '[{ name, kind, default, view, value }]', 'Each param: its saved default, the person\'s choice (view), and the value queries use (latest → the run id).', 'b.params()', 'params defaults view resolved run latest previous'],
  ];
  const QUERY = [
    ['tap.events', "('mm.fault' | 'mm.*' | ['a', 'b'] | nothing)", 'a query (⚙ symbolic)', 'Events of some types. e has seq, ts, run, source, type and data.<field>.', "tap.events('mm.fault')", 'events source query'],
    ['tap.derived', "('handler-name')", 'a query', 'A handler\'s rows: key, data fields, seq, ts, run.', "tap.derived('faults-by-cpu').order('n', 'desc')", 'derived handler rows view'],
    ['tap.runs', '()', 'the runs, for param.select', 'The runs list (for run pickers).', "param.select('run', tap.runs().latest(20), { default: 'latest' })", 'runs picker'],
    ['tap.query', "('saved-name')", 'a query', 'A query saved with ws.save.query.', "tap.query('slow-faults')", 'saved query'],
    ['.run', '(id | param)', 'query', 'Only one run.', ".run('boot-19') · .run(run)", 'run filter boot'],
    ['.since', "('2m' | param)", 'query', 'The last window before the newest event in scope (not the clock).', ".since('5m')", 'window time recent last'],
    ['.where', '((e, p) => condition)', 'query', 'Filter events in SQL. Compare with methods: e.data.lat_us.gt(p.threshold); combine with x.and/x.or.', '.where((e, p) => e.data.lat_us.gt(p.threshold))', 'filter where condition'],
    ['.select', '(e => ({ name: e.data.x, … }))', 'query', 'Columns per event.', ".select(e => ({ cpu: e.data.cpu, lat: e.data.lat_us }))", 'columns fields select'],
    ['.groupBy', '(e => ({ name: expr }))', 'query', 'Group, then aggregate with .agg.', '.groupBy(e => ({ cpu: e.data.cpu }))', 'group by per each'],
    ['.bucket', "('1s', { by }?)", 'query (column t)', 'Time buckets; x is t. With .groupBy, per group and bucket.', ".bucket('1s').agg({ n: x.count() })", 'time series bucket per second'],
    ['.agg', '({ name: x.count() | e => e.data.v.p(95) | … })', 'query', 'Aggregates: x.count(), x.countDistinct(e => …), .sum() .avg() .min() .max() .p(n) .first() .last() .series(bucket, how).', '.agg({ n: x.count(), p95: e => e.data.lat_us.p(95) })', 'aggregate count sum avg percentile'],
    ['.having', '(r => r.n.gte(4))', 'query', 'Filter the groups of .agg/.bucket/.groupBy in SQL (r has the output columns).', '.having(r => r.slow.gte(4))', 'having filter groups buckets threshold'],
    ['.count', '()', 'query → { v }', 'Count in SQL: events, or the groups of a grouped query.', ".bucket('1s').agg({ slow: … }).having(r => r.slow.gte(4)).count()", 'count total how many'],
    ['.order', "('column' | e => expr, 'asc' | 'desc')", 'query', 'Order rows.', ".order('n', 'desc')", 'order sort top'],
    ['.latest', '(n)', 'query', 'The newest n events (by seq).', '.latest(20)', 'latest newest recent tail'],
    ['.limit', '(n)', 'query', 'At most n rows (plain row queries default to 2000).', '.limit(10)', 'limit top n'],
    ['.map / .filter', '((row, c) => …)', 'query (▶ in the page, after SQL)', 'Page-side steps on the rows. They run after SQL, so .count() cannot follow them: use .having.', '.map(r => ({ ...r, ms: r.us / 1000 }))', 'map filter post'],
    ['.toSQL', '(params?)', '{ sql, args }', 'The compiled SQL.', ".toSQL({ run: 'boot-19' }).sql", 'sql explain compile'],
  ];
  const X = [
    ['x.count', '()', 'aggregate', 'Count rows.', '.agg({ n: x.count() })', 'count'],
    ['x.countDistinct', '(expr | e => expr)', 'aggregate', 'Count distinct values.', '.agg({ procs: x.countDistinct(e => e.data.comm) })', 'distinct unique count'],
    ['x.when', '(cond, a, b?)', 'expression', 'CASE WHEN: a where cond, else b (NULL when b is left out, so sums skip it).', ".agg({ b16: e => x.when(e.run.eq('boot-16'), e.data.dur_ms).sum() })", 'conditional case if compare runs side by side'],
    ['x.and / x.or / x.not', '(a, b, …)', 'expression', 'Combine conditions.', '.where(e => x.and(e.data.ok.eq(false), e.data.zone.eq(\'Normal\')))', 'and or not combine'],
    ['x.max / x.min / x.sum / x.avg / x.p', '(e => expr) · x.p(95, e => expr)', 'aggregate lambda', 'The same as e => expr.max() …: an aggregate for .agg.', '.agg({ last: x.max(e => e.ts), p95: x.p(95, e => e.data.lat_us) })', 'max min sum avg percentile aggregate'],
    ['x.runStart', '(e.run)', 'expression', 'The first ts of the event\'s run, to align runs at 0.', ".bucket('250ms', { by: e => e.ts.sub(x.runStart(e.run)) })", 'align runs compare start'],
    ['x.lit / x.now', '(v) / ()', 'expression', 'A literal; the newest ts.', 'x.lit(1)', 'literal now'],
    ['operators', 'expr.gt gte lt lte eq ne in([…]) between(a, b) like glob isNull notNull · add sub mul div mod · round abs lower upper num int str', 'expression', 'Methods on columns and expressions (⚙): never JS operators (>, ==, +).', 'e.data.lat_us.gt(500) · e.data.dur_ms.div(1000).round(1)', 'compare greater less equal arithmetic'],
  ];
  const HANDLER = [
    ['handler', "('name').on('type' | ['a', 'b'])", 'a handler builder', 'Runs in the actor on every new event; keeps one row per key in derived(name).', "handler('faults-by-cpu').on('mm.fault')", 'handler live state derived running count'],
    ['handler .key', '(e => key)', '', 'The row key.', '.key(e => e.run + \'/\' + e.data.cpu)', 'key per'],
    ['handler .where', '(e => boolean)', '', 'Skip events (real JS, runs in the actor).', '.where(e => e.data.lat_us > 800)', 'filter'],
    ['handler .reduce', '((state, e, c) => newState, init)', '', 'Fold events into the row; c.const, c.emit(type, data), c.put(view, key, data).', '.reduce((s, e) => ({ n: s.n + 1, max: Math.max(s.max, e.data.lat_us) }), { n: 0, max: 0 })', 'reduce fold count max'],
    ['handler .const', '({ name: value })', '', 'Values the lambdas read as c.const.name (lambdas cannot see outside variables).', '.const({ threshold_us: 800, burst: 6 })', 'const threshold settings parameters'],
    ['handler .version', '(n)', '', 'A new version replays the log into new rows; the same version with other code is refused unless keep.', '.version(2)', 'version rebuild replay'],
    ['handler .retain', "('15m')", '', 'Drop rows older than this.', ".retain('2m')", 'retain ttl'],
    ['handler.spans', "('name').start('irq.enter').end('irq.exit').by(e => e.data.irq)", '', 'Pair start and end events into rows with start, end, dur.', "handler.spans('irq-spans').start('irq.enter').end('irq.exit').by(e => e.data.cpu + '/' + e.data.irq)", 'spans duration pair start end'],
    ['c.emit', '(type, data)', '', 'In a handler: push a new event (an alert, a summary).', "c.emit('alert.slow_faults', { second, slow })", 'emit alert event'],
  ];
  const PARAMS = [
    ['param.select', "('run', tap.runs().latest(20), { default: 'latest' | 'previous' | id })", 'a param', 'A picker; for runs, the run list.', "const run = param.select('run', tap.runs().latest(20), { default: 'latest' })", 'select picker run dropdown'],
    ['param.slider', "('threshold', 250, { min, max, step, unit } | { steps: ['30s', '1m'] })", 'a param', 'A slider.', "const threshold = param.slider('threshold', 250, { min: 0, max: 2000, unit: 'µs' })", 'slider threshold window'],
    ['param.toggle', "('name', false)", 'a param', 'A switch.', "param.toggle('onlySlow', false)", 'toggle switch'],
    ['param.text', "('name', '')", 'a param', 'A text field.', "param.text('comm', '')", 'text input'],
    ['param.ref', "('name')", 'the board\'s param by name', 'In a node added to a board, use the board\'s param.', ".run(param.ref('run'))", 'ref existing param add'],
  ];
  const CONCEPTS = [
    ['⚙ and ▶', '', '', '⚙ build time: queries and conditions are symbolic and compile to SQL (e.data.lat_us.gt(5)). ▶ runtime: lambdas given to .value, .format, .tone, .sub, .label, .highlight, .map, .filter run in the page on real rows: (v or row, c) with c.rows, c.params, c.fmt, c.clock.', '', 'build runtime symbolic lambda proxy column'],
    ['modes', '', '', 'Auto applies changes at once; Ask collects them in a plan card and the tool call returns the person\'s decision (plan.status, plan.reason); Read-only refuses changes.', '', 'auto ask read-only plan approve'],
    ['live', '', '', 'Every query on a board, widget or tile reruns when events of the types it reads arrive (about once a second): a grouped count on a board is a live count. A handler is for state kept event by event (running totals past retention, alerts with c.emit, spans) or for work too costly to recompute.', '', 'live update refresh stream realtime handler or query when'],
    ['ts and runs', '', '', 'ts is epoch milliseconds (the OG\'s clock); seq orders events; a run is one boot. x.runStart(e.run) is a run\'s first ts, to align runs at 0. .since(\'2m\') is the last 2 minutes before the newest event in scope.', "e.ts.sub(x.runStart(e.run))", 'ts time timestamp epoch run boot seq clock'],
    ['x.count vs x.count(e)', '', '', 'x.count() counts rows; x.when(cond, 1).count() counts rows where cond holds; x.countDistinct(e => e.data.comm) counts distinct values.', ".agg({ n: x.count(), slow: e => x.when(e.data.lat_us.gt(500), 1).count() })", 'count conditional distinct'],
    ['overrides', '', '', 'Board changes by ws.board(…).set/add/remove/move are overrides kept beside the source; the person sees and removes them in the IR drawer.', '', 'overrides changes source'],
    ['dash', "('name').title(t).group(g).params(a, b).view(ui.grid(…).cols(3)).doc({ summary }).register()", 'a board', 'A board definition, saved with ws.create.', "dash('faults').title('Faults').params(run).view(ui.grid(ui.stat(q.count()).label('Faults').id('n')).cols(3)).register()", 'dash board define title group'],
  ];
  const RECIPES = [
    ['recipe: per-group counts', '', '', 'Count events per value, biggest first.', "tap.events('kernel.oops').groupBy(e => ({ comm: e.data.comm })).agg({ n: x.count() }).order('n', 'desc')", 'count per group process cpu top'],
    ['recipe: seconds over a threshold', '', '', 'Buckets where a condition holds often enough, counted in SQL.', "tap.events('mm.fault').groupBy(e => ({ run: e.run })).bucket('1s').agg({ slow: e => x.when(e.data.lat_us.gt(500), 1).count() }).having(r => r.slow.gte(4)).count()", 'alert burst seconds threshold having'],
    ['recipe: two runs side by side', '', '', 'Per stage, one column per run.', "tap.events('boot.stage').where(e => e.run.in(['boot-16', 'boot-17'])).groupBy(e => ({ stage: e.data.stage })).agg({ a: e => x.when(e.run.eq('boot-16'), e.data.dur_ms).sum(), b: e => x.when(e.run.eq('boot-17'), e.data.dur_ms).sum() })", 'compare runs boots diff regression stage'],
    ['recipe: a board with two run pickers', '', '', 'Compare any two runs.', "const a = param.select('a', tap.runs().latest(20), { default: 'previous' })\nconst b = param.select('b', tap.runs().latest(20), { default: 'latest' })\nconst st = (r) => tap.events('boot.stage').run(r).select(e => ({ stage: e.data.stage, ms: e.data.dur_ms }))\ndash('stage-diff').params(a, b).view(ui.grid(ui.table(st(a)).title('A').id('a'), ui.table(st(b)).title('B').id('b')).cols(2)).register()", 'compare two runs pickers board'],
    ['recipe: a live per-key count', '', '', 'A handler and a board on its rows.', "await ws.install(handler('oops-by-comm').on('kernel.oops').key(e => e.data.comm).reduce((s, e) => ({ comm: e.data.comm, n: s.n + 1 }), { n: 0 }), { wait: true })\nawait ws.create(`dash('oopses').view(ui.table(tap.derived('oops-by-comm').order('n', 'desc')).id('t')).register()`)", 'live running count handler board'],
    ['recipe: retune a handler', '', '', 'New constants, the rest kept: ws.retune. Other code: reinstall with .version(n + 1).', "ws.handler('slow-alert').const\nawait ws.retune('slow-alert', { const: { threshold_us: 800, burst: 6 } })", 'retune change threshold handler version'],
    ['recipe: a time series with marks', '', '', 'A line over time with events marked.', "ui.chart.line(tap.events('mm.alloc').run(run).bucket('2s').agg({ free: e => e.data.free_mb.min() })).x('t').y('free').unit('MiB').marks(tap.events('mm.oom').run(run), { at: 'ts', label: e => e.data.victim }).id('free')", 'chart line marks over time oom'],
    ['recipe: a panel that follows the board\'s params', '', '', 'Add a node using the board\'s run and threshold.', "await ws.board('kernel-boot').add(ui.chart.bar(tap.events('mm.fault').run(param.ref('run')).where((e, p) => e.data.lat_us.gt(p.threshold)).groupBy(e => ({ cpu: e.data.cpu })).agg({ slow: x.count() })).x('cpu').y('slow').id('slow-cpu'), { after: 'lat' })", 'add panel param threshold run follow'],
    ['recipe: a stat that counts rows', '', '', 'Stats show the first column of the first row: aggregate first, or pick with .value, which gets the rows (.format, .tone and .sub get the value).', "ui.stat(q.count()).label('Events') · ui.stat(q).value((rows, c) => rows.length) · ui.stat(q.agg({ p95: e => e.data.lat_us.p(95) })).unit('µs').tone(v => v > 500 ? 'warn' : 'ok')", 'stat count number value'],
  ];

  const norm = (s) => String(s || '').toLowerCase();
  const words = (s) => norm(s).split(/[^a-z0-9_.µ]+/).filter((w) => w.length > 1);
  function entries(ctx) {
    const out = [];
    const add = (kind) => (r) => out.push({ kind, name: r[0], sig: r[1], returns: r[2], doc: r[3], example: r[4], tags: r[5] || '' });
    WS.forEach(add('ws')); BOARD.forEach(add('board')); QUERY.forEach(add('query')); X.forEach(add('x')); HANDLER.forEach(add('handler')); PARAMS.forEach(add('param')); CONCEPTS.forEach(add('concept')); RECIPES.forEach(add('recipe'));
    const g = ctx.grammar || (D && D.create({}).grammar());
    if (g) {
      Object.keys(g.components).forEach((k) => {
        const c = g.components[k];
        out.push({ kind: 'component', name: 'ui.' + k, sig: '(' + (/^(grid|row|stack|section|tabs)$/.test(k) ? 'children…' : /^(md|json)$/.test(k) ? 'text | value' : 'query') + ')', doc: c.doc, example: '', tags: 'component panel ' + k, methods: c.methods });
        c.methods.forEach((m) => { const i = m.indexOf(':'); out.push({ kind: 'method', name: 'ui.' + k + '.' + m.slice(0, i), sig: '', doc: m.slice(i + 1).trim(), example: '', tags: k }); });
      });
      (g.common || []).forEach((m) => { const i = m.indexOf(':'); out.push({ kind: 'method', name: 'node.' + m.slice(0, i), sig: '', doc: m.slice(i + 1).trim() + ' (every node)', example: '', tags: 'node common' }); });
    }
    const types = ctx.types ? ctx.types() : {};
    Object.keys(types).forEach((t) => {
      const ty = types[t] || {};
      out.push({ kind: 'type', name: t, sig: '', doc: (ty.summary ? ty.summary + '. ' : '') + (ty.n || 0) + ' events', example: "tap.events('" + t + "')", tags: 'type event data ' + t.replace(/\./g, ' '), fields: ty.fields });
      Object.keys(ty.fields || {}).forEach((f) => { const fd = ty.fields[f] || {}; out.push({ kind: 'field', name: t + ' ' + f, sig: fd.type || '', doc: (fd.note || '') + (fd.min !== undefined ? ' (' + fd.min + '…' + fd.max + ')' : ''), example: 'e.data.' + f, tags: 'field ' + t.replace(/\./g, ' ') + ' ' + f.replace(/_/g, ' ') }); });
    });
    (ctx.boards ? ctx.boards() : []).forEach((b) => out.push({ kind: 'stored-board', name: 'board ' + b.name, sig: '', doc: (b.title || '') + (b.group ? ' (' + b.group + ')' : ''), example: "ws.board('" + b.name + "').show()", tags: 'board ' + b.name }));
    return out;
  }
  // example boards' source lines, searched by word
  function exampleHits(qw, limit) {
    const hits = [];
    ((CAT && CAT.boards) || []).forEach((b) => {
      const lines = b.source.split('\n');
      lines.forEach((l, i) => {
        const L = norm(l);
        const s = qw.reduce((n, w) => n + (L.indexOf(w) >= 0 ? (w.length > 3 ? 2 : 1) : 0), 0);
        if (s >= Math.max(2, Math.min(qw.length, 3))) hits.push({ s, kind: 'example', name: 'example ' + b.name + ':' + (i + 1), doc: b.summary, example: lines.slice(Math.max(0, i - 1), i + 2).join('\n').trim() });
      });
    });
    return hits.sort((a, b) => b.s - a.s).slice(0, limit);
  }
  function score(e, qw, q) {
    const name = norm(e.name), bag = norm([e.sig, e.doc, e.tags, e.returns].join(' ')), ex = norm(e.example);
    let s = 0;
    if (name === q || name.endsWith('.' + q) || name.endsWith(' ' + q)) s += 20;
    qw.forEach((w) => {
      if (name === w || name.endsWith('.' + w) || name.endsWith(' ' + w)) s += 8;
      else if (name.indexOf(w) >= 0) s += 4;
      if (bag.indexOf(w) >= 0) s += 2;
      if (ex.indexOf(w) >= 0) s += 1;
    });
    if (e.kind === 'recipe') s *= 1.2;
    return s;
  }
  const brief = (e) => {
    const o = { name: e.name };
    if (e.sig) o.sig = e.sig;
    if (e.returns) o.returns = e.returns;
    if (e.doc) o.doc = e.doc;
    if (e.example) o.example = e.example;
    return o;
  };
  const SECTIONS = { ws: 'ws', workspace: 'ws', board: 'board', query: 'query', queries: 'query', x: 'x', handler: 'handler', handlers: 'handler', params: 'param', param: 'param', recipes: 'recipe', recipe: 'recipe', concepts: 'concept', ui: 'component', components: 'component', types: 'type', data: 'type', boards: 'board-list', examples: 'examples' };

  function create(ctx) {
    ctx = ctx || {};
    const all = () => entries(ctx);
    function help(x) {
      if (x === undefined) {
        const E = all();
        const count = (k) => E.filter((e) => e.kind === k).length;
        return [
          "help('name') one method or term · help.search('words') methods, recipes, example code and this store's types and fields · help('section') a list",
          'sections: ws (' + count('ws') + ') · board (' + count('board') + ', on ws.board(name)) · query (' + count('query') + ') · x (' + count('x') + ') · ui (' + count('component') + ' components) · params (' + count('param') + ') · handler (' + count('handler') + ') · recipes (' + count('recipe') + ') · concepts (' + count('concept') + ') · types (' + count('type') + ' in this store) · examples (' + ((CAT && CAT.boards) || []).length + ')',
          'start: ws.types() to see the data, await ws.board(name).show() to see a board, help.search(\'per cpu count\') for how',
        ].join('\n');
      }
      if (typeof x === 'function' && x.__help) x = x.__help;
      if (x && typeof x === 'object' && x._isQuery) return { query: x.describe(), sql: x.toSQL(ctx.params ? ctx.params() : {}).sql, hint: "help('query') for its methods" };
      const q = norm(x);
      const sec = SECTIONS[q];
      if (sec === 'examples') return ((CAT && CAT.boards) || []).map((b) => b.name + ': ' + b.summary);
      if (sec === 'board-list') return (ctx.boards ? ctx.boards() : []).map((b) => b.name + (b.title ? ': ' + b.title : ''));
      if (sec) return all().filter((e) => e.kind === sec).map((e) => e.name + (e.sig ? ' ' + e.sig : '') + (e.doc ? ' — ' + e.doc : ''));
      const E = all();
      const exact = E.filter((e) => { const n = norm(e.name); return n === q || n === 'ws.' + q || n === 'b.' + q || n === '.' + q || n === 'x.' + q || n === 'ui.' + q || n === 'param.' + q || n === 'handler .' + q; });
      if (exact.length) {
        const e = exact[0];
        const o = brief(e);
        if (e.methods) o.methods = e.methods.map((m) => '.' + m.split(':')[0]).join(' ');
        if (e.fields) o.fields = Object.keys(e.fields).map((f) => f + ':' + e.fields[f].type).join(', ');
        if (exact.length > 1) o.also = exact.slice(1).map((y) => y.name);
        return o;
      }
      const near = C && C.nearest ? C.nearest(q, E.map((e) => norm(e.name))) : null;
      return { notFound: String(x), didYouMean: near || undefined, search: search(String(x), 5) };
    }
    function search(query, n) {
      n = n || 8;
      const q = norm(query), qw = words(query);
      if (!qw.length) return [];
      const ranked = all().map((e) => ({ e, s: score(e, qw, q) })).filter((r) => r.s > 0).sort((a, b) => b.s - a.s);
      const top = ranked.slice(0, n).map((r) => brief(r.e));
      const ex = exampleHits(qw, Math.max(2, Math.ceil(n / 3)));
      return top.concat(ex.map(brief));
    }
    help.search = search;
    help.entries = all;
    return help;
  }
  // the ws reference for the agent's prompt, from the same entries
  function reference() {
    const line = (r) => r[0] + r[1] + (r[2] ? ' → ' + r[2] : '');
    return ['ws: ' + WS.map(line).join(' · '), 'board (const b = ws.board(name)): ' + BOARD.map(line).join(' · ')].join('\n');
  }
  return { create, reference, WS, BOARD, QUERY, X, HANDLER, PARAMS, RECIPES, CONCEPTS };
});
