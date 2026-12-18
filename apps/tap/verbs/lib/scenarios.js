/* Tap's demo telemetry: what an OG instrumenting a kernel in QEMU might push.
   Shared by the verbs (slop tap <store> demo …, events with synthetic times, in batches)
   and the actor's live simulator (slop tap <store> demo live …, one slice per second).

   A scenario is step(rng, t0, t1, st, o) → events in [t0, t1): {ts, type, data}.
   st is the scenario's JSON state (it survives between the simulator's turns).
   Deterministic for a seed, so a run can be regenerated. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TapScenarios = factory();
})(this, function () {
  'use strict';

  function rng(seed) {   // mulberry32
    let a = (Number(seed) >>> 0) || 1;
    const r = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    r.int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
    r.pick = (xs) => xs[Math.floor(r() * xs.length)];
    r.exp = (mean) => -Math.log(1 - r()) * mean;                 // waiting times
    r.logn = (median, spread) => median * Math.exp(spread * gauss(r)); // latencies: long tails
    r.chance = (p) => r() < p;
    return r;
  }
  function gauss(r) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  // events of a Poisson process with `rate` per second in [t0, t1)
  function poisson(r, t0, t1, rate, f) {
    const out = [];
    if (rate <= 0) return out;
    let t = t0 + r.exp(1000 / rate);
    while (t < t1) { const e = f(Math.round(t)); if (e) out.push.apply(out, Array.isArray(e) ? e : [e]); t += r.exp(1000 / rate); }
    return out;
  }
  const hex = (r, n) => { let s = ''; for (let i = 0; i < n; i++) s += '0123456789abcdef'[r.int(0, 15)]; return s; };
  const COMMS = ['systemd', 'kworker/0:1', 'ksoftirqd/1', 'bash', 'make', 'cc1', 'ld', 'sshd', 'journald', 'rcu_sched', 'init', 'udevd'];

  const STAGES = [
    ['firmware', 180], ['decompress', 95], ['early_init', 60], ['mm_init', 140], ['sched_init', 30],
    ['rcu_init', 25], ['drivers', 420], ['initcalls', 610], ['rootfs', 230], ['init', 160], ['userspace', 900],
  ];
  const INITCALLS = ['pci_subsys_init', 'virtio_pci_driver_init', 'virtio_blk_init', 'virtio_net_driver_init', 'e1000_init_module', 'ext4_init_fs', 'acpi_init', 'serial8250_init', 'i8042_init', 'rtc_cmos_init', 'tcp_congestion_default', 'inet_init', 'crypto_algapi_init', 'zswap_init', 'kvm_guest_init', 'cpufreq_core_init', 'hugetlb_init', 'audit_init'];

  const S = {};

  /* boot: one boot of the guest, stage by stage. o.slow: {stage: factor} makes a regression */
  S.boot = {
    title: 'A QEMU boot: stages, initcalls, printk',
    types: ['boot.stage', 'boot.initcall', 'printk', 'boot.done'],
    step(r, t0, t1, st, o) {
      const out = [];
      if (st.i === undefined) { st.i = 0; st.at = t0; st.total = 0; }
      while (st.i < STAGES.length && st.at < t1) {
        const s = STAGES[st.i], slow = (o.slow && o.slow[s[0]]) || 1;
        const dur = Math.round(r.logn(s[1], 0.12) * slow);
        if (s[0] === 'initcalls') {
          let t = st.at;
          INITCALLS.forEach((fn) => {
            const slowFn = (o.slowInitcall && o.slowInitcall[fn]) || 1;
            const d = Math.round(r.logn(1800, 0.9) * slowFn);
            out.push({ ts: Math.round(t), type: 'boot.initcall', data: { fn, dur_us: d, ret: r.chance(0.03) ? -19 : 0 } });
            t += d / 1000 + r.int(1, 8);
          });
        }
        out.push({ ts: st.at, type: 'printk', data: { level: 6, subsys: s[0], msg: s[0] + ': start' } });
        if (r.chance(0.25)) out.push({ ts: st.at + 3, type: 'printk', data: { level: 4, subsys: s[0], msg: s[0] + ': ' + r.pick(['deferred probe pending', 'clock skew detected', 'no IRQ handler for vector', 'firmware bug: tsc unstable']) } });
        st.at += dur; st.total += dur;
        out.push({ ts: st.at, type: 'boot.stage', data: { stage: s[0], idx: st.i, dur_ms: dur, at_ms: st.total } });
        st.i++;
        if (st.i === STAGES.length) out.push({ ts: st.at + 1, type: 'boot.done', data: { total_ms: st.total, ok: true, stages: STAGES.length } });
      }
      return out;
    },
    done: (st) => st.i >= STAGES.length,
  };

  /* faults: page faults, tens per second, with bursts */
  S.faults = {
    title: 'Page faults per CPU, with bursts',
    types: ['mm.fault'],
    step(r, t0, t1, st, o) {
      const cpus = o.cpus || 4, base = o.rate || 30;
      if (st.burst === undefined) st.burst = 0;
      const out = [];
      for (let t = t0; t < t1; t += 250) {
        if (st.burst <= 0 && r.chance(0.02)) st.burst = r.int(4, 16);
        const rate = base * (st.burst > 0 ? 6 : 1);
        if (st.burst > 0) st.burst--;
        out.push.apply(out, poisson(r, t, Math.min(t + 250, t1), rate, (ts) => {
          const kind = r() < 0.86 ? 'minor' : r() < 0.7 ? 'cow' : 'major';
          const cpu = r() < 0.4 ? 0 : r.int(0, cpus - 1);
          const lat = Math.round(kind === 'major' ? r.logn(900, 0.6) : kind === 'cow' ? r.logn(40, 0.5) : r.logn(12, 0.5));
          return { ts, type: 'mm.fault', data: { cpu, kind, lat_us: lat, addr: '0x7f' + hex(r, 9), pid: r.int(1, 4200), comm: r.pick(COMMS), write: r.chance(0.4) } };
        }));
      }
      return out;
    },
  };

  /* irq: enter/exit pairs, for spans */
  S.irq = {
    title: 'Interrupts: irq.enter / irq.exit pairs',
    types: ['irq.enter', 'irq.exit'],
    step(r, t0, t1, st, o) {
      const IRQS = [[11, 'virtio0', 4, 18], [24, 'virtio1-input', 2, 30], [0, 'timer', 10, 3], [1, 'i8042', 0.3, 8], [9, 'acpi', 0.2, 60]];
      const out = [];
      IRQS.forEach(([irq, name, rate, us]) => {
        out.push.apply(out, poisson(r, t0, t1, rate * (o.scale || 1), (ts) => {
          const cpu = r.int(0, (o.cpus || 4) - 1), t_ns = ts * 1e6 + r.int(0, 999999), d = Math.round(r.logn(us, 0.7) * 1000);
          return [{ ts, type: 'irq.enter', data: { cpu, irq, name, t_ns } }, { ts: ts + Math.floor(d / 1e6), type: 'irq.exit', data: { cpu, irq, name, t_ns: t_ns + d } }];
        }));
      });
      return out.sort((a, b) => a.ts - b.ts || (a.data.t_ns - b.data.t_ns));
    },
  };

  /* sched: context switches and wakeup latency */
  S.sched = {
    title: 'Scheduler: switches, wakeup latency, run queue',
    types: ['sched.switch', 'sched.wakeup'],
    step(r, t0, t1, st, o) {
      const out = [];
      out.push.apply(out, poisson(r, t0, t1, o.rate || 20, (ts) => {
        const cpu = r.int(0, (o.cpus || 4) - 1);
        return { ts, type: 'sched.switch', data: { cpu, prev: r.pick(COMMS), next: r.pick(COMMS), prev_state: r.pick(['R', 'S', 'S', 'S', 'D']), runq: r.int(0, cpu === 0 ? 7 : 3) } };
      }));
      out.push.apply(out, poisson(r, t0, t1, (o.rate || 20) / 2, (ts) => ({ ts, type: 'sched.wakeup', data: { cpu: r.int(0, (o.cpus || 4) - 1), comm: r.pick(COMMS), lat_us: Math.round(r.logn(o.wake || 35, 0.8)) } })));
      return out.sort((a, b) => a.ts - b.ts);
    },
  };

  /* alloc: page allocations, failures, a rare OOM */
  S.alloc = {
    title: 'Allocator: orders, zones, failures, OOM',
    types: ['mm.alloc', 'mm.oom'],
    step(r, t0, t1, st, o) {
      // memory drifts down under load; at the bottom the OOM killer frees a few hundred MiB
      const mem = o.memMb || 512;
      if (st.free === undefined) st.free = Math.round(mem * 0.6);
      const out = poisson(r, t0, t1, o.rate || 15, (ts) => {
        const order = r() < 0.7 ? 0 : r.int(1, 4);
        st.free = Math.max(4, Math.min(mem, st.free + (r() < 0.6 ? -1 : 1) * r.int(0, 6)));
        const ok = st.free > 32 ? !(order >= 3 && st.free < 160 && r.chance(0.35)) : r.chance(0.5);
        return { ts, type: 'mm.alloc', data: { order, bytes: 4096 << order, zone: r.pick(['DMA32', 'Normal', 'Normal', 'Normal']), gfp: r.pick(['GFP_KERNEL', 'GFP_ATOMIC', 'GFP_NOWAIT']), ok, free_mb: st.free } };
      });
      if (st.free < 24) {
        const rss = r.int(120, 360);
        out.push({ ts: t1 - 1, type: 'mm.oom', data: { victim: r.pick(COMMS), pid: r.int(100, 4000), rss_mb: rss, free_mb: st.free } });
        st.free = Math.min(mem, st.free + rss);
      }
      return out;
    },
  };

  /* lock: contended locks */
  S.lock = {
    title: 'Lock contention',
    types: ['lock.contended'],
    step(r, t0, t1, st, o) {
      const LOCKS = [['zone->lock', 30, 3], ['rq->lock', 12, 5], ['mmap_lock', 80, 2], ['inode->i_rwsem', 150, 0.6], ['tasklist_lock', 20, 1]];
      const out = [];
      LOCKS.forEach(([lock, us, rate]) => out.push.apply(out, poisson(r, t0, t1, rate * (o.scale || 1), (ts) => ({ ts, type: 'lock.contended', data: { lock, wait_us: Math.round(r.logn(us, 0.9)), cpu: r.int(0, (o.cpus || 4) - 1), holder: r.pick(COMMS) } }))));
      return out.sort((a, b) => a.ts - b.ts);
    },
  };

  /* blk: block requests on the virtio disk */
  S.blk = {
    title: 'Block I/O on the virtio disk',
    types: ['blk.rq'],
    step(r, t0, t1, st, o) {
      return poisson(r, t0, t1, o.rate || 12, (ts) => {
        const op = r() < 0.65 ? 'R' : r() < 0.9 ? 'W' : 'F';
        const sectors = op === 'F' ? 0 : 8 << r.int(0, 6);
        return { ts, type: 'blk.rq', data: { dev: r.pick(['vda', 'vda', 'vdb']), op, sectors, lat_us: Math.round(r.logn(op === 'W' ? 260 : op === 'F' ? 900 : 140, 0.7) * (1 + sectors / 2048)), queue: r.int(0, 32) } };
      });
    },
  };

  /* qemu: the host's view of the guest, once a second */
  S.qemu = {
    title: 'QEMU host stats, one sample a second',
    types: ['qemu.stat'],
    step(r, t0, t1, st, o) {
      const out = [];
      if (st.next === undefined) st.next = t0;
      while (st.next < t1) {
        for (let v = 0; v < (o.cpus || 4); v++) {
          out.push({ ts: st.next, type: 'qemu.stat', data: { vcpu: v, exits: r.int(800, 4000) + (v === 0 ? 2000 : 0), exit_io: r.int(100, 900), exit_mmio: r.int(50, 500), exit_hlt: r.int(200, 1500), host_cpu_pct: Math.round(r.logn(35, 0.3) * 10) / 10, guest_mem_mb: 2048 - r.int(200, 900) } });
        }
        st.next += 1000;
      }
      return out;
    },
  };

  /* og: the coding agent's own work: builds, tests, patches, notes */
  S.og = {
    title: "The OG's work: builds, tests, patches, notes",
    types: ['og.build', 'og.test', 'og.patch', 'og.note'],
    step(r, t0, t1, st, o) {
      const out = [];
      if (st.n === undefined) { st.n = 0; st.next = t0; }
      const FILES = ['mm/memory.c', 'mm/page_alloc.c', 'kernel/sched/core.c', 'kernel/irq/manage.c', 'drivers/virtio/virtio_ring.c', 'init/main.c', 'mm/mmap.c'];
      const SUITES = ['mm', 'sched', 'irq', 'boot', 'virtio', 'kunit'];
      while (st.next < t1) {
        const t = st.next, k = st.n % 4;
        if (k === 0) out.push({ ts: t, type: 'og.patch', data: { file: r.pick(FILES), added: r.int(1, 80), removed: r.int(0, 40), msg: r.pick(['tighten fault path locking', 'defer initcall', 'batch irq ack', 'avoid rq lock in wakeup', 'shrink early mm_init', 'retry alloc with NOWAIT']) } });
        if (k === 1) { const ok = r.chance(0.85); out.push({ ts: t, type: 'og.build', data: { target: r.pick(['bzImage', 'modules', 'bzImage']), ok, dur_s: Math.round(r.logn(95, 0.25)), warnings: r.int(0, 12), errors: ok ? 0 : r.int(1, 5) } }); }
        if (k === 2) SUITES.forEach((suite) => { const n = r.int(10, 60), failed = r.chance(0.2) ? r.int(1, 4) : 0; out.push({ ts: t + r.int(0, 900), type: 'og.test', data: { suite, passed: n - failed, failed, dur_s: Math.round(r.logn(14, 0.5)) } }); });
        if (k === 3) out.push({ ts: t, type: 'og.note', data: { text: r.pick(['mm_init regressed after the zone change; bisecting', 'irq 11 storms on cpu0 under load', 'boot-17 is 18% slower in initcalls', 'fault latency p95 back under 50us', 'lockdep splat in rq->lock: investigating', 'kunit mm suite green again']), tags: [r.pick(['mm', 'sched', 'irq', 'boot'])] } });
        st.n++; st.next += Math.round(r.logn(o.every || 6000, 0.4));
      }
      return out;
    },
  };

  /* oops: rare kernel warnings and oopses with a stack */
  S.oops = {
    title: 'Kernel warnings and oopses',
    types: ['kernel.warn', 'kernel.oops'],
    step(r, t0, t1, st, o) {
      const FN = ['do_page_fault', 'handle_mm_fault', '__alloc_pages', 'try_to_wake_up', 'enqueue_task_fair', 'virtqueue_add_split', 'irq_exit_rcu', 'ext4_writepages', 'kmem_cache_alloc'];
      return poisson(r, t0, t1, o.rate || 0.15, (ts) => {
        const oops = r.chance(0.2), depth = r.int(4, 9), stack = [];
        for (let i = 0; i < depth; i++) stack.push(r.pick(FN) + '+0x' + hex(r, 2) + '/0x' + hex(r, 3));
        return { ts, type: oops ? 'kernel.oops' : 'kernel.warn', data: { cpu: r.int(0, 3), comm: r.pick(COMMS), msg: oops ? r.pick(['BUG: unable to handle page fault', 'general protection fault', 'NULL pointer dereference']) : r.pick(['WARNING: lock held when returning to user space', 'WARNING: suspicious RCU usage', 'WARNING: possible circular locking dependency']), stack, tainted: r.pick(['G', 'G W', 'G D']) } };
      });
    },
  };

  // a mix: what a running guest under test looks like
  S.kernel = {
    title: 'Everything a running guest emits (faults, irq, sched, alloc, lock, blk, qemu, oops)',
    types: [],
    parts: ['faults', 'irq', 'sched', 'alloc', 'lock', 'blk', 'qemu', 'oops'],
    step(r, t0, t1, st, o) {
      let out = [];
      // tens of events a second in all, as the OG would push them
      const rates = { faults: { rate: 12 }, irq: { scale: 0.5 }, sched: { rate: 8 }, alloc: { rate: 5, memMb: 400 }, lock: { scale: 0.4 }, blk: { rate: 4 }, qemu: {}, oops: {} };
      this.parts.forEach((p) => { st[p] = st[p] || {}; out = out.concat(S[p].step(r, t0, t1, st[p], Object.assign({}, rates[p], o))); });
      return out.sort((a, b) => a.ts - b.ts);
    },
  };
  S.kernel.types = S.kernel.parts.reduce((a, p) => a.concat(S[p].types), []);

  // generate(name, {seconds, seed, t0, run, …}) → events with ts, type, data, run
  function generate(name, o) {
    o = o || {};
    const sc = S[name];
    if (!sc) throw new Error('no scenario ' + JSON.stringify(name) + '; scenarios: ' + Object.keys(S).join(', '));
    const r = rng(o.seed || 7), st = {};
    const t0 = o.t0 || Date.now() - (o.seconds || 60) * 1000;
    const t1 = t0 + (o.seconds || 60) * 1000;
    let out = [];
    for (let t = t0; t < t1; t += 1000) {
      out = out.concat(sc.step(r, t, Math.min(t + 1000, t1), st, o));
      if (sc.done && sc.done(st)) break;
    }
    return out.map((e) => ({ ts: e.ts, type: e.type, data: e.data, run: o.run || undefined }));
  }
  // what slop tap <store> demo seed (and the page's "Seed demo data") pushes:
  // a series of boots with a regression, then boot-19: two minutes of a running guest
  function seedPlan(now) {
    now = now || Date.now();
    const out = [];
    for (let i = 0; i < 5; i++) {
      const id = 'boot-' + (14 + i), t0 = now - (8 - i) * 60000;
      const slow = i >= 3 ? { mm_init: 1.55, initcalls: 1.2 } : {};
      const evs = generate('boot', { run: id, seed: 11 + i, slow, slowInitcall: i >= 4 ? { virtio_blk_init: 5 } : {}, t0, seconds: 10 })
        .concat(generate('faults', { run: id, seed: 111 + i, t0, seconds: 4, rate: 20 + (i >= 3 ? 14 : 0) }));
      evs.sort((a, b) => a.ts - b.ts);
      out.push({ label: id, events: evs, source: 'demo' });
    }
    const t0 = now - 120000;
    out.push({ label: 'boot-19 boot', events: generate('boot', { run: 'boot-19', seed: 19, t0: t0 - 10000, seconds: 10 }), source: 'demo', runStart: { id: 'boot-19', title: 'boot-19: mm_init fix under test' } });
    out.push({ label: 'boot-19 kernel', events: generate('kernel', { run: 'boot-19', seed: 19, t0, seconds: 120 }), source: 'demo' });
    out.push({ label: 'boot-19 alloc', events: generate('alloc', { run: 'boot-19', seed: 23, t0, seconds: 120, memMb: 300, rate: 10 }), source: 'demo' });
    out.push({ label: 'boot-19 oops', events: generate('oops', { run: 'boot-19', seed: 3, t0, seconds: 120, rate: 0.2 }), source: 'demo' });
    out.push({ label: 'og', events: generate('og', { run: 'boot-19', seed: 5, t0, seconds: 120, every: 2500 }), source: 'og' });
    return out;
  }
  const TYPE_NOTES = {
    'mm.fault': ['A page fault in the guest', { cpu: 'the vCPU that faulted', kind: 'minor | major | cow', lat_us: 'time in the fault handler, µs', addr: 'faulting address', comm: 'the task' }],
    'boot.stage': ['One stage of the boot finished', { stage: "the stage's name", dur_ms: 'how long the stage took', at_ms: 'time since power-on when it ended' }],
    'boot.initcall': ['One initcall returned', { fn: 'the initcall', dur_us: 'how long it ran, µs', ret: 'its return value; nonzero failed' }],
    'irq.enter': ['An interrupt handler started', { t_ns: 'guest time, ns', irq: 'the IRQ number', name: 'the IRQ name' }],
    'irq.exit': ['An interrupt handler returned', { t_ns: 'guest time, ns' }],
    'sched.wakeup': ['A task woke up', { lat_us: 'wakeup latency, µs' }],
    'mm.alloc': ['A page allocation', { order: 'pages = 2^order', ok: 'whether it succeeded', free_mb: 'free memory after it, MiB' }],
    'og.build': ['The OG built the kernel', { ok: 'whether it built', dur_s: 'build time, s' }],
    'og.test': ['The OG ran a test suite', { suite: 'the suite', failed: 'failures' }],
    'alert.slow_faults': ['Emitted by the slow-alert handler', { slow: 'slow faults in that second' }],
  };
  function list() { return Object.keys(S).map((k) => ({ name: k, title: S[k].title, types: S[k].types.join(', ') })); }
  return { scenarios: S, generate, list, rng, seedPlan, TYPE_NOTES, STAGES, INITCALLS };
});
