// Demo telemetry: slop tap <store> demo …. The same generators the actor's live
// simulator uses (examples/scenarios.js), for trying boards without a real OG.

const SC = require("./lib/scenarios.js");
function tap() { return require("slop").board(); }
function pushAll(evs, source) {
  const b = tap();
  let n = 0, first = 0, last = 0;
  for (let i = 0; i < evs.length; i += 2000) {
    const r = b.call("batch", { events: evs.slice(i, i + 2000), source });
    if (!first) first = r.first; last = r.seq; n += r.n;
  }
  return { events: n, first, last };
}
function factors(list) {
  const o = {};
  (list || []).forEach((s) => { const i = s.indexOf("="); if (i < 1) throw new Error("--slow takes stage=factor: mm_init=1.6"); o[s.slice(0, i)] = Number(s.slice(i + 1)); });
  return o;
}

function ls() { return SC.list(); }
__verb__("ls", { parents: ["demo"], short: "The demo scenarios and the types they push" });

doc`---
verb: gen
---
Push a scenario's events, timed over the past --seconds (or from --t0), in batches:

  slop tap <store> demo gen kernel --seconds 120 --run boot-17
  slop tap <store> demo gen boot --run boot-18 --slow mm_init=1.6
  slop tap <store> demo gen og --seconds 600`;
function gen(scenario, seconds, run, seed, slow, t0) {
  const evs = SC.generate(scenario, { seconds, run: run || undefined, seed, slow: factors(slow), t0: t0 || undefined });
  return Object.assign({ scenario, run: run || "(open run)" }, pushAll(evs, "demo"));
}
__verb__("gen", {
  parents: ["demo"],
  short: "Push a scenario's events over the past N seconds",
  fields: {
    scenario: { argument: true, help: "boot, faults, irq, sched, alloc, lock, blk, qemu, og, oops, kernel" },
    seconds: { type: "int", default: 60, help: "How much time to cover" },
    run: { help: "The run (default: the open run)" },
    seed: { type: "int", default: 7, help: "The random seed (same seed, same events)" },
    slow: { type: "stringList", help: "boot only: stage=factor slows a stage (mm_init=1.6)" },
    t0: { type: "int", help: "Start here (ms since the epoch) instead of seconds ago" },
  },
});

doc`---
verb: live
---
Ask the store's actor to push a scenario live, one slice a second, for --seconds:

  slop tap <store> demo live kernel --seconds 300 --run boot-19
  slop tap <store> demo stop`;
function live(scenario, seconds, run, seed) { return tap().call("simStart", { scenario, seconds, run, seed }); }
__verb__("live", {
  parents: ["demo"],
  short: "Stream a scenario live from the actor, one slice a second",
  fields: {
    scenario: { argument: true, help: "A scenario (demo ls)" },
    seconds: { type: "int", default: 120, help: "For how long" },
    run: { help: "The run (default: the open run)" },
    seed: { type: "int", help: "The random seed" },
  },
});

function stop(scenario) { return tap().call("simStop", { scenario }); }
__verb__("stop", { parents: ["demo"], short: "Stop the live simulator (one scenario or all)", fields: { scenario: { argument: true, default: "", help: "Only this scenario" } } });

function sims() { return tap().call("sims", {}); }
__verb__("sims", { name: "status", parents: ["demo"], short: "What the live simulator is pushing" });

doc`---
verb: boots
---
A series of boots to compare (example 17, "boot compare"): boot-14 … boot-N, one a
minute apart, with mm_init slowed from --regress on and one initcall slowed after.`;
function boots(n, regress, seed) {
  const now = Date.now(), out = [];
  for (let i = 0; i < n; i++) {
    const id = "boot-" + (14 + i);
    const slow = i >= regress ? { mm_init: 1.55, initcalls: 1.2 } : {};
    const slowInitcall = i >= regress + 1 ? { virtio_blk_init: 5 } : {};
    const t0 = now - (n - i) * 60000;
    const evs = SC.generate("boot", { run: id, seed: (seed || 11) + i, slow, slowInitcall, t0, seconds: 10 })
      .concat(SC.generate("faults", { run: id, seed: (seed || 11) + 100 + i, t0, seconds: 4, rate: 20 + (i >= regress ? 14 : 0) }));
    evs.sort((a, b) => a.ts - b.ts);
    out.push(Object.assign({ run: id, regressed: i >= regress }, pushAll(evs, "demo")));
  }
  return out;
}
__verb__("boots", {
  parents: ["demo"],
  short: "Push a series of boots with a regression, to compare runs",
  fields: {
    n: { type: "int", default: 5, help: "How many boots" },
    regress: { type: "int", default: 3, help: "Boots from this index on are slower" },
    seed: { type: "int", default: 11, help: "The random seed" },
  },
});

doc`---
verb: seed
---
Everything the example boards read: a series of boots, then two minutes of a running
guest (kernel), the OG's work over ten minutes, and some notes on the types.`;
function seed() {
  const b = tap();
  const out = { boots: boots(5, 3, 11).length };
  b.call("runStart", { id: "boot-19", title: "boot-19: mm_init fix under test" });
  const t0 = Date.now() - 120000;
  out.boot = pushAll(SC.generate("boot", { run: "boot-19", seed: 19, t0: t0 - 10000, seconds: 10 }), "demo").events;
  out.kernel = pushAll(SC.generate("kernel", { run: "boot-19", seed: 19, t0, seconds: 120 }), "demo").events;
  out.og = pushAll(SC.generate("og", { run: "boot-19", seed: 5, t0: Date.now() - 600000, seconds: 600 }), "og").events;
  const notes = {
    "mm.fault": ["A page fault in the guest", { cpu: "the CPU that faulted", kind: "minor | major | cow", lat_us: "time in the fault handler, µs", addr: "faulting address", comm: "the task" }],
    "boot.stage": ["One stage of the boot finished", { stage: "the stage's name", dur_ms: "how long the stage took", at_ms: "time since power-on when it ended" }],
    "boot.initcall": ["One initcall returned", { fn: "the initcall", dur_us: "how long it ran, µs", ret: "its return value; nonzero failed" }],
    "irq.enter": ["An interrupt handler started", { t_ns: "guest time, ns" }],
    "og.build": ["The OG built the kernel", { ok: "whether it built", dur_s: "build time, s" }],
    "og.test": ["The OG ran a test suite", { suite: "the suite", failed: "failures" }],
  };
  Object.keys(notes).forEach((t) => b.call("describe", { type: t, summary: notes[t][0], fields: notes[t][1] }));
  return out;
}
__verb__("seed", { parents: ["demo"], short: "Push everything the example boards read" });
