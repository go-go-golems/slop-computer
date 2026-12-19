/* Tap's examples: boards, the handlers they read, and the commands that feed them.
   Shared by the page (Examples → Install) and the verbs (slop tap <store> examples …).
   A board's source is what a person or the dashboard agent would write: plain JS with
   tap, ui, param, x, dash, handler, fragment, lib in scope. `feed` lists the commands that
   produce its data (demo generators, or what the OG would push). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TapCatalog = factory();
})(this, function () {
  'use strict';

  const RUN = "const run = param.select('run', tap.runs().latest(20), { default: 'latest' })";
  const WIN = "const win = param.slider('window', '2m', { steps: ['30s', '1m', '2m', '5m', '15m', '1h'] })";

  const handlers = {
    'faults-by-cpu': {
      summary: 'Fault count, slow faults and worst latency per run and vCPU.',
      source: `handler('faults-by-cpu')
  .on('mm.fault')
  .const({ slow_us: 250 })
  .key(e => e.run + '/' + e.data.cpu)
  .reduce((s, e, c) => ({ cpu: e.data.cpu, n: s.n + 1,
    slow: s.slow + (e.data.lat_us > c.const.slow_us ? 1 : 0),
    worst: Math.max(s.worst, e.data.lat_us) }), { n: 0, slow: 0, worst: 0 })
  .version(1)
  .doc({ summary: 'Fault count, slow faults (> 250 µs) and worst latency per run and vCPU.' })
  .install()`,
    },
    'irq-spans': {
      summary: 'IRQ handling time: one row per irq.enter / irq.exit pair.',
      source: `handler.spans('irq-spans')
  .start('irq.enter').end('irq.exit')
  .by(e => e.data.cpu + ':' + e.data.irq)
  .fields((a, b) => ({ cpu: a.data.cpu, irq: a.data.irq, name: a.data.name,
    t0: a.data.t_ns, t1: b.data.t_ns, dur_us: Math.round((b.data.t_ns - a.data.t_ns) / 100) / 10 }))
  .retain('15m')
  .doc({ summary: 'IRQ handling time, one row per enter/exit pair (kept 15 minutes).' })
  .install()`,
    },
    'boot-stages': {
      summary: 'Each boot stage as a span (t0, t1 in ms since power-on), per run.',
      source: `handler('boot-stages')
  .on('boot.stage')
  .key(e => e.run + '/' + e.data.stage)
  .reduce((s, e) => ({ stage: e.data.stage, idx: e.data.idx,
    t0: e.data.at_ms - e.data.dur_ms, t1: e.data.at_ms, dur_ms: e.data.dur_ms }), null)
  .doc({ summary: 'Boot stages as spans per run: t0 and t1 in ms since power-on.' })
  .install()`,
    },
    'slow-alert': {
      summary: 'Emits alert.slow_faults when 4 faults in one second take over 500 µs.',
      source: `handler('slow-alert')
  .on('mm.fault')
  .const({ threshold_us: 500, burst: 4 })
  .key(e => e.run + '/' + (e.ts - e.ts % 1000))
  .reduce((s, e, c) => {
    const slow = s.slow + (e.data.lat_us > c.const.threshold_us ? 1 : 0)
    if (slow === c.const.burst && s.slow < c.const.burst)
      c.emit('alert.slow_faults', { second: e.ts - e.ts % 1000, slow, cpu: e.data.cpu, lat_us: e.data.lat_us })
    return { slow }
  }, { slow: 0 })
  .retain('2m')
  .doc({ summary: '4 or more faults over 500 µs within one second: emits alert.slow_faults.' })
  .install()`,
    },
    'lock-waits': {
      summary: 'Contention per lock: count, total and worst wait, the last holder.',
      source: `handler('lock-waits')
  .on('lock.contended')
  .key(e => e.run + '/' + e.data.lock)
  .reduce((s, e) => ({ lock: e.data.lock, n: s.n + 1, total_us: s.total_us + e.data.wait_us,
    worst_us: Math.max(s.worst_us, e.data.wait_us), holder: e.data.holder }), { n: 0, total_us: 0, worst_us: 0 })
  .doc({ summary: 'Per lock and run: contended acquisitions, total and worst wait.' })
  .install()`,
    },
    'test-suites': {
      summary: "The OG's test suites: runs, the latest result, failures so far.",
      source: `handler('test-suites')
  .on('og.test')
  .key(e => e.data.suite)
  .reduce((s, e) => ({ suite: e.data.suite, runs: s.runs + 1, failed_total: s.failed_total + e.data.failed,
    last_failed: e.data.failed, last_passed: e.data.passed, green: e.data.failed === 0 ? s.green + 1 : 0 }),
    { runs: 0, failed_total: 0, green: 0 })
  .doc({ summary: 'Per suite: how often it ran, failures in all, and the current green streak.' })
  .install()`,
    },
  };

  const boards = [
    {
      name: 'first-look', title: 'First look', group: 'start',
      summary: 'What arrives: event types with their fields and rates, and the raw stream.',
      feed: ['slop tap <store> push og.note --set text="hello from the OG"', 'slop tap <store> demo gen kernel --seconds 60'],
      source: `dash('first-look')
  .title('First look')
  .group('start')
  .view(ui.grid(
    ui.stat(tap.events().count()).label('Events').id('n'),
    ui.stat(tap.events().latest(1).select(e => ({ v: e.type }))).label('Latest type').id('latest'),
    ui.stat(tap.runs()).label('Runs').value(rows => rows.length).id('runs-n'),
    ui.types().title('Event types').id('types').span(3),
    ui.tail(tap.events()).title('Everything, live').limit(40).id('tail').span(3),
  ).cols(3))
  .doc({ summary: 'Start here: what the OG has sent so far.', body: 'Push with slop tap <store> push <type> --set k=v, or POST NDJSON to /api/events.' })
  .register()`,
    },
    {
      name: 'kernel-boot', title: 'Kernel boot', group: 'kernel',
      summary: 'One boot: faults, their latency against a threshold, the current stage, the slowest faults and the raw stream.',
      feed: ['slop tap <store> run start boot-19', 'slop tap <store> demo gen boot', 'slop tap <store> demo live kernel --seconds 300'],
      source: `${RUN}
${WIN}
const threshold = param.slider('threshold', 250, { min: 0, max: 2000, step: 10, unit: 'µs' })
  .doc({ summary: 'Faults slower than this count as slow.' })

const faults = tap.events('mm.fault').run(run)
const lat = faults.since(win).bucket('1s')
  .agg({ p50: e => e.data.lat_us.p(50), p95: e => e.data.lat_us.p(95) })
const slow = faults.since(win)
  .where((e, p) => e.data.lat_us.gt(p.threshold))
  .select(e => ({ cpu: e.data.cpu, kind: e.data.kind, comm: e.data.comm, addr: e.data.addr, lat: e.data.lat_us }))
  .order(e => e.data.lat_us, 'desc').limit(15)

dash('kernel-boot')
  .title('Kernel boot')
  .group('kernel')
  .params(run, win, threshold)
  .view(ui.grid(
    ui.stat(faults.count()).label('Faults').id('faults')
      .sub((v, c) => c.rate('mm.fault') + ' per second'),
    ui.stat(faults.since(win).agg({ v: e => e.data.lat_us.p(95) }))
      .label('p95 latency').unit('µs').id('p95')
      .tone((v, c) => v > c.params.threshold ? 'bad' : 'ok'),
    ui.stat(tap.events('boot.stage').run(run).latest(1).select(e => ({ v: e.data.stage, ts: e.ts })))
      .label('Boot stage').id('stage').sub((v, c) => c.row ? 'at ' + c.clock(c.row.ts) : ''),
    ui.chart.line(lat).x('t').y('p50', 'p95').unit('µs')
      .rule(c => c.params.threshold, { label: 'threshold' })
      .title('Fault latency').id('lat').span(3),
    ui.table(slow).title('Slowest faults').id('slow').span(2).unit('lat', 'µs')
      .highlight((r, c) => r.lat > 4 * c.params.threshold && 'over 4× the threshold'),
    ui.tail(tap.events().run(run)).title('Events').limit(25).id('tail'),
  ).cols(3))
  .doc({ summary: 'One QEMU boot: faults, their latency, and the raw stream.' })
  .doc(c => ({ facts: [(c.board.value('faults') || 0).toLocaleString() + ' faults in ' + (c.params.run || 'all runs'),
                       'p95 ' + c.board.text('p95') + ' against a threshold of ' + c.params.threshold + ' µs'] }))
  .register()`,
    },
    {
      name: 'fault-latency', title: 'Fault latency', group: 'kernel',
      summary: 'Params in SQL and at runtime: window, threshold and only-slow; percentiles, thresholds fragment, a heat map per CPU.',
      feed: ['slop tap <store> demo gen faults --seconds 300', 'slop tap <store> demo live faults --seconds 600'],
      source: `${RUN}
${WIN}
const threshold = param.slider('threshold', 250, { min: 0, max: 2000, step: 10, unit: 'µs' })
const onlySlow = param.toggle('onlySlow', false, { label: 'only slow' })
  .doc({ summary: 'When on, the queries keep only faults over the threshold (it changes the SQL).' })

const faults = tap.events('mm.fault').run(run).since(win)
  .where((e, p) => x.when(p.onlySlow, e.data.lat_us.gt(p.threshold), true))
const lat = faults.bucket('2s')

dash('fault-latency')
  .title('Fault latency')
  .group('kernel')
  .params(run, win, threshold, onlySlow)
  .view(ui.stack(
    ui.grid(
      ui.stat(faults.agg({ v: e => e.data.lat_us.p(50) })).label('p50').unit('µs').id('p50'),
      ui.stat(faults.agg({ v: e => e.data.lat_us.p(95) })).label('p95').unit('µs').id('p95')
        .use('thresholds').warn(threshold).crit(1000),
      ui.stat(faults.agg({ v: e => e.data.lat_us.p(99) })).label('p99').unit('µs').id('p99')
        .use('thresholds').warn(threshold).crit(2000),
      ui.stat(faults.count()).label('Faults in window').id('n'),
    ).cols(4),
    ui.chart.line(lat.agg({ p50: e => e.data.lat_us.p(50), p95: e => e.data.lat_us.p(95), p99: e => e.data.lat_us.p(99) }))
      .x('t').y('p50', 'p95', 'p99').unit('µs').log()
      .use('thresholds').warn(threshold).crit(1000)
      .title('Percentiles per 2 s (log scale)').id('pct'),
    ui.heat(lat.groupBy(e => ({ cpu: e.data.cpu })).agg({ p95: e => e.data.lat_us.p(95) }))
      .x('t').y('cpu').v('p95').unit('µs').title('p95 per vCPU').id('heat'),
    ui.chart.bar(faults.groupBy(e => ({ kind: e.data.kind }))
        .agg({ n: x.count(), p95: e => e.data.lat_us.p(95) }))
      .x('kind').y('n').title('Faults by kind').id('kinds'),
  ))
  .doc({ summary: 'Fault latency with params: the window and only-slow change the SQL; the threshold moves lines and tones at runtime.' })
  .register()`,
    },
    {
      name: 'per-cpu', title: 'Per CPU', group: 'kernel',
      summary: 'ui.each: one tile per vCPU the query finds, with a spark of its latency; a handler-made bar chart.',
      feed: ['slop tap <store> demo live faults --seconds 600', 'slop tap <store> examples install per-cpu   # installs faults-by-cpu'],
      handlers: ['faults-by-cpu'],
      source: `${RUN}
const threshold = param.slider('threshold', 250, { min: 0, max: 2000, step: 10, unit: 'µs' })

const perCpu = tap.events('mm.fault').run(run).since('2m')
  .groupBy(e => ({ cpu: e.data.cpu }))
  .agg({ n: x.count(), p95: e => e.data.lat_us.p(95), spark: e => e.data.lat_us.series('5s', 'max') })

dash('per-cpu')
  .title('Per CPU')
  .group('kernel')
  .params(run, threshold)
  .view(ui.stack(
    ui.each(perCpu, r =>
      ui.stat(r.p95).label('cpu ' + r.cpu + ' · p95').unit('µs')
        .sub(r.n.toLocaleString() + ' faults in 2 min')
        .tone((v, c) => v > 4 * c.params.threshold ? 'bad' : v > c.params.threshold ? 'warn' : 'ok')
        .set('spark', r.spark))
      .key(r => r.cpu).cols(4).title('vCPUs (one tile per CPU found, ▶ runtime)').id('cpus'),
    ui.grid(
      ui.chart.bar(tap.derived('faults-by-cpu').run(run).order(d => d.cpu))
        .x('cpu').y('n', 'slow').title('Faults per CPU (handler faults-by-cpu)').id('percpu')
        .highlight((r, c) => r.worst === Math.max(...c.rows.map(o => o.worst)) && 'worst fault here'),
      ui.table(tap.derived('faults-by-cpu').run(run).order(d => d.worst, 'desc'))
        .columns('cpu', 'n', 'slow', 'worst').unit('worst', 'µs').title('Rows of faults-by-cpu').id('rows'),
    ).cols(2),
  ))
  .register()`,
    },
    {
      name: 'irq', title: 'Interrupts', group: 'kernel',
      summary: 'handler.spans pairs irq.enter/irq.exit; a timeline per CPU, p95 per IRQ, the longest handlers.',
      feed: ['slop tap <store> demo gen irq --seconds 120', 'slop tap <store> demo live irq --seconds 300'],
      handlers: ['irq-spans'],
      source: `${RUN}
const spans = tap.derived('irq-spans').run(run)

dash('irq')
  .title('Interrupts')
  .group('kernel')
  .params(run)
  .view(ui.stack(
    ui.timeline(spans.order(d => d.t0, 'desc').limit(160))
      .lane('cpu').start('t0').end('t1').clock('ns')
      .label(s => s.dur_us > 60 ? s.name + ' ' + s.dur_us + ' µs' : '')
      .tone(s => s.dur_us > 60 ? 'hot' : 'ok')
      .title('IRQ spans, newest 160, lanes per CPU').id('spans'),
    ui.grid(
      ui.chart.bar(spans.groupBy(d => ({ irq: d.name })).agg({ p50: d => d.dur_us.p(50), p95: d => d.dur_us.p(95) }))
        .x('irq').y('p50', 'p95').unit('µs').title('Handling time per IRQ').id('per-irq'),
      ui.table(spans.order(d => d.dur_us, 'desc').limit(10).select(d => ({ irq: d.name, cpu: d.cpu, dur_us: d.dur_us })))
        .unit('dur_us', 'µs').title('Longest handlers').id('longest'),
      ui.chart.area(tap.events('irq.enter').run(run).since('2m').bucket('5s').groupBy(e => ({ irq: e.data.name })).agg({ n: x.count() }))
        .x('t').y('n').split('irq').stacked().title('IRQs per 5 s').id('rate'),
    ).cols(3),
  ))
  .doc({ summary: 'IRQ handling: spans come from the irq-spans handler (enter/exit pairs per cpu and irq).' })
  .register()`,
    },
    {
      name: 'sched', title: 'Scheduler', group: 'kernel',
      summary: 'Wakeup latency percentiles, run-queue length per CPU, context switches per second.',
      feed: ['slop tap <store> demo gen sched --seconds 180'],
      source: `${RUN}
${WIN}
dash('sched')
  .title('Scheduler')
  .group('kernel')
  .params(run, win)
  .view(ui.grid(
    ui.stat(tap.events('sched.wakeup').run(run).since(win).agg({ v: e => e.data.lat_us.p(95) })).label('wakeup p95').unit('µs').id('wake-p95')
      .use('thresholds').warn(80).crit(200),
    ui.stat(tap.events('sched.switch').run(run).since(win).count()).label('Switches in window').id('switches'),
    ui.stat(tap.events('sched.switch').run(run).since(win).agg({ v: e => e.data.runq.max() })).label('Longest run queue').id('maxq'),
    ui.chart.line(tap.events('sched.wakeup').run(run).since(win).bucket('5s').agg({ p50: e => e.data.lat_us.p(50), p95: e => e.data.lat_us.p(95) }))
      .x('t').y('p50', 'p95').unit('µs').title('Wakeup latency').id('wake').span(3),
    ui.chart.line(tap.events('sched.switch').run(run).since(win).bucket('5s').groupBy(e => ({ cpu: e.data.cpu })).agg({ q: e => e.data.runq.avg() }))
      .x('t').y('q').split('cpu').title('Run queue (avg per 5 s)').id('runq').span(2),
    ui.chart.bar(tap.events('sched.switch').run(run).since(win).groupBy(e => ({ state: e.data.prev_state })).agg({ n: x.count() }))
      .x('state').y('n').title('Previous task state').id('states'),
  ).cols(3))
  .register()`,
    },
    {
      name: 'memory', title: 'Memory', group: 'kernel',
      summary: 'Allocator: free memory over time with OOM marks, failures, allocation orders and zones.',
      feed: ['slop tap <store> demo gen alloc --seconds 300'],
      source: `${RUN}
const allocs = tap.events('mm.alloc').run(run)
const ooms = tap.events('mm.oom').run(run)
dash('memory')
  .title('Memory')
  .group('kernel')
  .params(run)
  .view(ui.grid(
    ui.stat(allocs.agg({ v: e => e.data.free_mb.last() })).label('Free now').unit('MiB').id('free')
      .tone(v => v < 64 ? 'bad' : v < 256 ? 'warn' : 'ok'),
    ui.stat(allocs.where(e => e.data.ok.eq(false)).count()).label('Failed allocations').id('failed')
      .use('thresholds').warn(1).crit(20),
    ui.stat(ooms.count()).label('OOM kills').id('ooms').tone(v => v > 0 ? 'bad' : 'ok'),
    ui.chart.area(allocs.bucket('5s').agg({ free: e => e.data.free_mb.min() }))
      .x('t').y('free').unit('MiB').marks(ooms, { at: 'ts', label: e => 'OOM ' + e.data.victim })
      .title('Free memory (min per 5 s), OOM kills marked').id('free-t').span(3),
    ui.chart.bar(allocs.groupBy(e => ({ order: e.data.order })).agg({ n: x.count() })).x('order').y('n').title('Allocations by order').id('orders'),
    ui.chart.bar(allocs.groupBy(e => ({ zone: e.data.zone, result: x.when(e.data.ok.eq(true), 'ok', 'failed') })).agg({ n: x.count() }))
      .x('zone').y('n').split('result').stacked().title('By zone: ok and failed').id('zones'),
    ui.table(ooms.select(e => ({ time: e.ts, victim: e.data.victim, pid: e.data.pid, rss_mb: e.data.rss_mb })).latest(10))
      .format('time', (t, c) => c.clock(t)).unit('rss_mb', 'MiB').title('OOM kills').id('oom-table'),
  ).cols(3))
  .register()`,
    },
    {
      name: 'locks', title: 'Lock contention', group: 'kernel',
      summary: 'Which locks wait longest: per-lock rows from a handler, a heat map over time.',
      feed: ['slop tap <store> demo gen lock --seconds 300'],
      handlers: ['lock-waits'],
      source: `${RUN}
${WIN}
dash('locks')
  .title('Lock contention')
  .group('kernel')
  .params(run, win)
  .view(ui.stack(
    ui.grid(
      ui.chart.bar(tap.derived('lock-waits').run(run).order(d => d.total_us, 'desc'))
        .x('lock').y('total_us').unit('µs').title('Total wait per lock (handler lock-waits)').id('total'),
      ui.table(tap.derived('lock-waits').run(run).order(d => d.worst_us, 'desc'))
        .columns('lock', 'n', 'total_us', 'worst_us', 'holder').unit('total_us', 'µs').unit('worst_us', 'µs').title('Per lock').id('per-lock'),
    ).cols(2),
    ui.heat(tap.events('lock.contended').run(run).since(win).bucket('10s').groupBy(e => ({ lock: e.data.lock })).agg({ p95: e => e.data.wait_us.p(95) }))
      .x('t').y('lock').v('p95').unit('µs').title('Wait p95 per lock and 10 s').id('heat'),
  ))
  .register()`,
    },
    {
      name: 'block-io', title: 'Block I/O', group: 'kernel',
      summary: 'virtio disk: latency by operation, throughput, queue depth.',
      feed: ['slop tap <store> demo gen blk --seconds 300'],
      source: `${RUN}
${WIN}
const rq = tap.events('blk.rq').run(run).since(win)
dash('block-io')
  .title('Block I/O')
  .group('kernel')
  .params(run, win)
  .view(ui.grid(
    ui.chart.line(rq.bucket('5s').groupBy(e => ({ op: e.data.op })).agg({ p95: e => e.data.lat_us.p(95) }))
      .x('t').y('p95').split('op').unit('µs').title('p95 latency by op (R W F)').id('lat').span(2),
    ui.stat(rq.agg({ v: e => e.data.queue.avg().round(1) })).label('Avg queue depth').id('q'),
    ui.chart.area(rq.bucket('5s').agg({ kib: e => e.data.sectors.sum().div(2) }))
      .x('t').y('kib').unit('KiB').title('KiB per 5 s').id('tput').span(2),
    ui.chart.bar(rq.groupBy(e => ({ dev: e.data.dev })).agg({ n: x.count() })).x('dev').y('n').title('Requests per device').id('devs'),
  ).cols(3))
  .register()`,
    },
    {
      name: 'qemu-host', title: 'QEMU host', group: 'kernel',
      summary: "The host's view: VM exits per vCPU, exit reasons, host CPU.",
      feed: ['slop tap <store> demo gen qemu --seconds 300'],
      source: `${RUN}
const st = tap.events('qemu.stat').run(run).since('5m')
dash('qemu-host')
  .title('QEMU host')
  .group('kernel')
  .params(run)
  .view(ui.grid(
    ui.chart.area(st.bucket('5s').groupBy(e => ({ vcpu: e.data.vcpu })).agg({ exits: e => e.data.exits.sum() }))
      .x('t').y('exits').split('vcpu').stacked().title('VM exits per vCPU (per 5 s)').id('exits').span(2),
    ui.chart.bar(st.agg({ io: e => e.data.exit_io.sum(), mmio: e => e.data.exit_mmio.sum(), hlt: e => e.data.exit_hlt.sum() }))
      .y('io', 'mmio', 'hlt').title('Exit reasons').id('reasons'),
    ui.chart.line(st.bucket('5s').groupBy(e => ({ vcpu: e.data.vcpu })).agg({ pct: e => e.data.host_cpu_pct.avg() }))
      .x('t').y('pct').split('vcpu').unit('%').title('Host CPU per vCPU thread').id('cpu').span(2),
    ui.stat(st.agg({ v: e => e.data.guest_mem_mb.last() })).label('Guest memory in use').unit('MiB').id('mem'),
  ).cols(3))
  .register()`,
    },
    {
      name: 'boot', title: 'Boot stages', group: 'boot',
      summary: 'One boot: stages as spans (handler boot-stages), the slowest initcalls, printk warnings.',
      feed: ['slop tap <store> demo boots --n 5 --regress 3', 'slop tap <store> demo gen boot --run boot-20 --slow mm_init=1.6'],
      handlers: ['boot-stages'],
      source: `${RUN}
dash('boot')
  .title('Boot stages')
  .group('boot')
  .params(run)
  .view(ui.grid(
    ui.stat(tap.events('boot.done').run(run).latest(1).select(e => ({ v: e.data.total_ms }))).label('Boot time').unit('ms').id('total')
      .use('thresholds').warn(3200).crit(3800),
    ui.stat(tap.events('boot.initcall').run(run).agg({ v: e => e.data.dur_us.sum() })).label('Recorded initcall time').unit('µs').id('initcalls')
      .sub('the sum of boot.initcall durations; part of the stages, not added to them'),
    ui.stat(tap.events('boot.initcall').run(run).where(e => e.data.ret.ne(0)).count()).label('Failed initcalls').id('failed')
      .tone(v => v ? 'warn' : 'ok'),
    ui.timeline(tap.derived('boot-stages').run(run).order(d => d.t0))
      .lane('stage').start('t0').end('t1').clock('ms')
      .label(s => s.stage + ' ' + s.dur_ms + ' ms').tone(s => s.dur_ms > 500 ? 'hot' : 'ok')
      .title('Stages (ms since power-on)').id('stages').span(3),
    ui.chart.bar(tap.events('boot.initcall').run(run).select(e => ({ fn: e.data.fn, us: e.data.dur_us })).order('us', 'desc').limit(10))
      .x('fn').y('us').unit('µs').title('Slowest initcalls').id('slow').span(2),
    ui.tail(tap.events('printk').run(run).where(e => e.data.level.lte(4))).title('printk warnings').limit(20).id('warn'),
  ).cols(3))
  .register()`,
    },
    {
      name: 'boot-compare', title: 'Boot compare', group: 'boot',
      summary: "Two runs side by side (the compare fragment): boot time, faults, p95, a latency overlay aligned at start, stages that grew.",
      feed: ['slop tap <store> demo boots --n 5 --regress 3'],
      handlers: ['boot-stages'],
      source: `lib('common').compareBoard('boot-compare').register()`,
    },
    {
      name: 'subsystems', title: 'Subsystems', group: 'kernel',
      summary: "Composition: lib('common').subsystem per subsystem, with a slot each fills differently.",
      feed: ['slop tap <store> demo gen kernel --seconds 120'],
      source: `const { subsystem } = lib('common')
const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
const extras = {
  mm: ui.chart.bar(tap.events('mm.fault').run(run).groupBy(e => ({ kind: e.data.kind })).agg({ n: x.count() })).x('kind').y('n').title('faults by kind').id('mm-extra'),
  sched: ui.stat(tap.events('sched.wakeup').run(run).agg({ v: e => e.data.lat_us.p(95) })).label('wakeup p95').unit('µs').id('sched-extra'),
  irq: ui.stat(tap.events('irq.enter').run(run).agg({ v: e => x.countDistinct(e.data.irq) })).label('distinct irqs').id('irq-extra'),
}
dash('subsystems')
  .title('Subsystems')
  .group('kernel')
  .params(run)
  .view(ui.stack(...ui.list(Object.keys(extras), s => subsystem(s, run).fill('extra', extras[s]))))
  .register()`,
    },
    {
      name: 'og-work', title: "The OG's work", group: 'og',
      summary: "What the coding agent did: builds, test suites (handler test-suites), patches, its notes.",
      feed: ['slop tap <store> demo gen og --seconds 1800', 'slop tap <store> push og.note --set text="bisecting mm_init"'],
      handlers: ['test-suites'],
      source: `// The events a coding agent sends while it works: declared, so the board's contract
// (⧉ For agents, slop tap <store> board contract og-work) tells the agent what to send.
const build = tap.type('og.build', { doc: 'One per build the coding agent ran, sent when it ends.', fields: {
  target: ['string', 'the make target: bzImage, modules'],
  ok: ['boolean', 'whether it built'],
  dur_s: { type: 'number', unit: 's', doc: 'wall time of the build' },
  warnings: ['int', 'compiler warnings'],
  errors: ['int', 'compiler errors; 0 when ok'],
} })
tap.type('og.test', { doc: 'One per test-suite run; the test-suites handler keeps the latest run of each suite.', fields: {
  suite: ['string', 'the name of the suite'], passed: ['int', 'tests passed'], failed: ['int', 'tests failed'],
  dur_s: { type: 'number', unit: 's' },
} })
const patch = tap.type('og.patch', { doc: 'One per change the agent applied.', fields: {
  file: ['string', 'path of the changed file'], added: ['int', 'lines added'], removed: ['int', 'lines removed'],
  msg: ['string', 'what the change does, in one line'],
} })
const note = tap.type('og.note', { doc: 'A note for whoever watches: a finding, a decision, a question.', fields: { text: ['string', 'one or two sentences'] } })
const builds = tap.events(build)
dash('og-work')
  .title("The OG's work")
  .group('og')
  .doc(\`What the coding agent did: its builds, test suites, patches and notes.

Red build bars are broken builds; Failing tests now counts each suite's latest run.\`)
  .view(ui.grid(
    ui.stat(builds.count()).label('Builds').id('builds'),
    ui.stat(builds.agg({ v: e => x.when(e.data.ok.eq(false), 1, 0).sum() })).label('Broken builds').id('broken')
      .tone(v => v ? 'warn' : 'ok'),
    ui.stat(tap.derived('test-suites').agg({ v: d => d.last_failed.sum() })).label('Failing tests now').id('failing')
      .tone(v => v ? 'bad' : 'good'),
    ui.chart.bar(builds.select(e => ({ t: e.ts, dur_s: e.data.dur_s, ok: e.data.ok })).latest(30))
      .x('t').y('dur_s').unit('s').tone(r => r.ok ? 'ok' : 'bad').title('Build time (red: broken)').id('build-t').span(2),
    ui.table(tap.derived('test-suites').order(d => d.last_failed, 'desc'))
      .columns('suite', 'runs', 'last_failed', 'failed_total', 'green').tone(r => r.last_failed ? 'bad' : 'ok').title('Suites').id('suites'),
    ui.table(tap.events(patch).select(e => ({ time: e.ts, file: e.data.file, added: e.data.added, removed: e.data.removed, msg: e.data.msg })).latest(10))
      .format('time', (t, c) => c.clock(t)).title('Patches').id('patches').span(2),
    ui.md(c => (c.board.rows('notes') || []).map(n => '- **' + c.clock(n.ts) + '** ' + n.text).join('\\n') || 'No notes yet.').title('Notes').id('notes-md'),
    ui.json(tap.events(note).select(e => ({ ts: e.ts, text: e.data.text })).latest(8)).id('notes').hide(true),
  ).cols(3))
  .register()`,
    },
    {
      name: 'alerts', title: 'Alerts', group: 'kernel',
      summary: 'A handler that emits events: alert.slow_faults marked on the latency chart, listed, and toasted as they arrive.',
      feed: ['slop tap <store> demo live faults --seconds 600'],
      handlers: ['slow-alert'],
      source: `${RUN}
${WIN}
const alerts = tap.events('alert.*').run(run).since(win)
dash('alerts')
  .title('Alerts')
  .group('kernel')
  .params(run, win)
  .view(ui.grid(
    ui.stat(alerts.count()).label('Alerts in window').id('n').tone(v => v ? 'warn' : 'ok'),
    ui.stat(alerts.latest(1).select(e => ({ v: e.ts }))).label('Last alert').format((v, c) => v ? c.clock(v) : '—').id('last'),
    ui.chart.line(tap.events('mm.fault').run(run).since(win).bucket('2s').agg({ p95: e => e.data.lat_us.p(95), p99: e => e.data.lat_us.p(99) }))
      .x('t').y('p95', 'p99').unit('µs').marks(alerts, { at: 'ts', label: a => a.data.slow + ' slow' })
      .title('Fault latency, alerts marked').id('lat').span(3),
    ui.table(alerts.select(e => ({ time: e.ts, what: e.type, cpu: e.data.cpu, lat_us: e.data.lat_us })).latest(20))
      .format('time', (t, c) => c.clock(t)).unit('lat_us', 'µs').title('Alerts').id('list').span(3),
  ).cols(3))
  .on('alert.*', (e, c) => c.toast(e.type + ' on cpu ' + e.data.cpu + ': ' + e.data.slow + ' slow faults'))
  .doc({ summary: 'The slow-alert handler emits alert.slow_faults; this board marks, lists and toasts them.' })
  .register()`,
    },
    {
      name: 'oops', title: 'Warnings & oopses', group: 'kernel',
      summary: 'Kernel warnings and oopses with their stacks; the most common messages.',
      feed: ['slop tap <store> demo gen oops --seconds 1800'],
      source: `${RUN}
const bad = tap.events(['kernel.warn', 'kernel.oops']).run(run)
dash('oops')
  .title('Warnings & oopses')
  .group('kernel')
  .params(run)
  .view(ui.grid(
    ui.stat(tap.events('kernel.oops').run(run).count()).label('Oopses').id('oopses').use('thresholds').warn(1).crit(1),
    ui.stat(tap.events('kernel.warn').run(run).count()).label('Warnings').id('warns').use('thresholds').warn(1).crit(10),
    ui.chart.bar(bad.groupBy(e => ({ msg: e.data.msg })).agg({ n: x.count() }).order('n', 'desc')).x('msg').y('n').title('Most common').id('common'),
    ui.table(bad.select(e => ({ time: e.ts, type: e.type, cpu: e.data.cpu, comm: e.data.comm, msg: e.data.msg, top: e.data.stack[0] })).latest(20))
      .format('time', (t, c) => c.clock(t)).tone(r => r.type === 'kernel.oops' ? 'bad' : 'warn').title('Latest').id('latest').span(3),
  ).cols(3))
  .register()`,
    },
    {
      name: 'workbench', title: 'Workbench', group: 'start',
      summary: 'Handlers with their lag and rebuilds, runs, event types: the state of Tap itself.',
      feed: ['slop tap <store> examples install --all', 'slop tap <store> handler ls'],
      source: `dash('workbench')
  .title('Workbench')
  .group('start')
  .view(ui.grid(
    ui.handlers().title('Handlers').id('handlers').span(2),
    ui.runs().title('Runs').id('runs'),
    ui.chart.area(tap.events().since('5m').bucket('5s').groupBy(e => ({ src: e.source })).agg({ n: x.count() }))
      .x('t').y('n').split('src').stacked().title('Events per 5 s by source').id('rate').span(3),
    ui.types().title('Types').id('types').span(3),
  ).cols(3))
  .register()`,
    },
  ];

  // the verbs and the page install the same way: handlers first, then boards
  function find(name) { return boards.find((b) => b.name === name); }
  function handlersFor(names) {
    const out = [];
    names.forEach((n) => { const b = find(n); (b && b.handlers || []).forEach((h) => { if (out.indexOf(h) < 0) out.push(h); }); });
    return out;
  }
  return { boards, handlers, find, handlersFor };
});
