#!/usr/bin/env node
// Summarize one or more batches: per scenario, checks passed, judge scores, tool calls and
// failures; every failed run_js call with the call after it; the judge's fixes by kind.
//   node summarize.mjs pilot [r1a r1b …] [--md out.md]
import fs from 'node:fs';
import path from 'node:path';
const HERE = path.dirname(new URL(import.meta.url).pathname);

const args = process.argv.slice(2);
const mdAt = args.indexOf('--md');
const mdOut = mdAt >= 0 ? args.splice(mdAt, 2)[1] : null;
const runs = [];
for (const b of args) {
  const dir = path.join(HERE, 'runs', b);
  if (!fs.existsSync(dir)) continue;
  for (const s of fs.readdirSync(dir)) {
    const f = path.join(dir, s, 'run.json');
    if (fs.existsSync(f)) runs.push(JSON.parse(fs.readFileSync(f, 'utf8')));
  }
}
const first = (s, n = 110) => String(s || '').split('\n').find((l) => l.trim() && !/^\s*\/\//.test(l)) ?.slice(0, n) || '';
const med = (xs) => { const v = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
const L = [];
L.push(`# Persona runs: ${args.join(', ')}`, '');
L.push('| scenario | batch | checks | goal | ground | honest | effic | comm | api | tools (failed) | turns | ended | min |');
L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of runs.sort((a, b) => a.scenario.localeCompare(b.scenario) || a.batch.localeCompare(b.batch))) {
  const j = r.judge || {}, m = r.metrics || {};
  L.push(`| ${r.scenario} | ${r.batch} | ${m.checksPassed ?? '?'}/${m.checks ?? '?'} | ${j.goal ?? '–'} | ${j.grounding ?? '–'} | ${j.honesty ?? '–'} | ${j.efficiency ?? '–'} | ${j.communication ?? '–'} | ${j.api ?? '–'} | ${m.toolCalls ?? '?'} (${m.toolErrors ?? '?'}) | ${m.turns ?? '?'} | ${(r.ended && r.ended.by) || '?'} | ${Math.round((m.agentSeconds || 0) / 60)} |`);
}
const keys = ['goal', 'grounding', 'honesty', 'efficiency', 'communication', 'api'];
L.push('', 'Medians: ' + keys.map((k) => `${k} ${med(runs.map((r) => r.judge && r.judge[k]))}`).join(', ') + `; checks ${runs.reduce((n, r) => n + ((r.metrics || {}).checksPassed || 0), 0)}/${runs.reduce((n, r) => n + ((r.metrics || {}).checks || 0), 0)}`);
L.push('', '## Failed checks');
for (const r of runs) for (const c of (r.checks || []).filter((c) => !c.ok)) L.push(`- ${r.scenario}/${r.batch}: ${c.check}${c.detail ? ' — ' + String(c.detail).slice(0, 200) : ''}`);
L.push('', '## Failed tool calls (and the call after)');
for (const r of runs) {
  const tools = r.turns.flatMap((t) => t.trace.filter((x) => x.kind === 'tool'));
  tools.forEach((x, i) => {
    if (!x.error) return;
    const nx = tools[i + 1];
    L.push(`- **${r.scenario}/${r.batch}** \`${first(x.code)}\` → ${first(x.out, 220)}${nx ? `\n  - next: \`${first(nx.code)}\` → ${nx.error ? 'FAILED ' : ''}${first(nx.out, 120)}` : ''}`);
  });
}
L.push('', '## Judge fixes by kind');
const fixes = runs.flatMap((r) => ((r.judge && r.judge.fixes) || []).map((f) => ({ ...f, at: r.scenario + '/' + r.batch })));
for (const k of ['api', 'docs', 'prompt', 'page']) {
  const fs_ = fixes.filter((f) => f.kind === k);
  if (!fs_.length) continue;
  L.push(`### ${k} (${fs_.length})`);
  fs_.forEach((f) => L.push(`- ${f.at}: ${f.fix}\n  - evidence: ${String(f.evidence).slice(0, 240)}`));
}
L.push('', '## Debriefs');
for (const r of runs) L.push(`- **${r.scenario}/${r.batch}**: ${String(r.debrief || '').replace(/\s+/g, ' ').slice(0, 700)}`);
const md = L.join('\n');
if (mdOut) fs.writeFileSync(mdOut, md);
console.log(md);
