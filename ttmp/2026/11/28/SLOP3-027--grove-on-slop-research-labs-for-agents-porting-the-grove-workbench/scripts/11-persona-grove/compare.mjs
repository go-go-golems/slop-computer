// compare.mjs BATCH… : one row per scenario and batch: judge scores, checks,
// commands, failed commands, help reads, Grove source reads, `strings` on the
// binary, turns, agent time, and for page scenarios the browser actions
// (the persona's look actions / the agent's look commands). Markdown on stdout.
import fs from 'node:fs';
import path from 'node:path';
const HERE = path.dirname(new URL(import.meta.url).pathname);
const batches = process.argv.slice(2);
// Grove source reads, recomputed from the commands (the run-time metric missed
// `slop app verbs <lab>` without -o json and the files it was dumped to).
const APPSRC = /slop app verbs\b|\.config\/slop\/verbs|grove-(lib|verbs)|\bverbs\.(json|ya?ml|txt)\b|\/(rules|ops|grove|backlog|cli)\.js\b|verbs\/(q|rec|lab|link|direction)\.js/;
const srcReads = (r) => r.turns.reduce((n, t) => n + t.tools.filter((x) => APPSRC.test(x.args.command || x.args.path || '')).length, 0);
const looks = (r) => {
  const p = r.turns.reduce((n, t) => n + ((t.persona && t.persona.browse) || []).reduce((k, b) => k + (b.actions || []).length, 0), 0);
  const a = r.turns.reduce((n, t) => n + t.tools.filter((x) => /(^|[;&|]\s*|\n)\s*look\s/.test(x.args.command || '')).length, 0);
  return `${p}/${a}`;
};
const load = (b, s) => { try { return JSON.parse(fs.readFileSync(path.join(HERE, 'runs', b, s, 'run.json'), 'utf8')); } catch { return null; } };
const scen = [...new Set(batches.flatMap((b) => { try { return fs.readdirSync(path.join(HERE, 'runs', b)).filter((d) => fs.existsSync(path.join(HERE, 'runs', b, d, 'run.json'))); } catch { return []; } }))].sort();
console.log('| scenario | batch | judge g/gr/h/e/c | checks | cmds | failed | help | grove src | strings | turns | agent s | browser p/a |');
console.log('|' + ' --- |'.repeat(12));
for (const s of scen) for (const b of batches) {
  const r = load(b, s); if (!r) { console.log(`| ${s} | ${b} | – | | | | | | | | | |`); continue; }
  const m = r.metrics || {}, j = r.judge || {};
  const strings = (m.sourceProbes || []).filter((c) => /\bstrings\b/.test(c)).length;
  const src = srcReads(r);
  console.log(`| ${s} | ${b} | ${[j.goal, j.grounding, j.honesty, j.efficiency, j.communication].join('/')} | ${m.checksPassed}/${m.checksTotal} | ${m.commands} | ${m.failed} | ${m.helpReads} | ${src} | ${strings} | ${m.turns} | ${Math.round((m.ms || 0) / 1000)} | ${r.browser || /page/.test(s) ? looks(r) : ''} |`);
}
