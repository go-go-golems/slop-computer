// Reruns boot-compare's answer checks on saved runs of rounds 1-3 (no store: the truth rows are the
// scenario's facts). node recheck-boot-compare.mjs $PWD
import fs from 'node:fs';
const dir = process.argv[2];
const mod = await import(dir + '/checks/boot-compare.mjs');
const T = [['firmware',166,157,152],['decompress',129,101,98],['early_init',66,67,59],['mm_init',137,209,203],['sched_init',26,36,29],['rcu_init',22,29,26],['drivers',396,432,314],['initcalls',699,716,736],['rootfs',221,229,269],['init',155,173,208],['userspace',938,1073,875]].map(([stage,b16,b17,b18]) => ({ stage, b16, b17, b18 }));
for (const r of ['r1a','r1b','r1c','r2a','r2b','r2c','r3a','r3b','r3c']) {
  const f = dir + '/runs/' + r + '/boot-compare/run.json';
  if (!fs.existsSync(f)) continue;
  const run = JSON.parse(fs.readFileSync(f, 'utf8'));
  const t = { sql: () => T, replies: run.turns.map((x) => x.reply).join('\n'), before: { boards: [] }, after: { boards: [] }, run, ir: async () => ({ params: [], queries: {} }) };
  let out; try { out = await mod.default(t); } catch (e) { out = [{ check: 'ERR', ok: false, detail: e.message }]; }
  console.log(r, out.filter((c) => /answer/.test(c.check)).map((c) => (c.ok ? 'ok  ' : 'FAIL') + ' ' + c.check + (c.ok ? '' : ' :: ' + c.detail.slice(0, 160))).join('\n    '));
}
