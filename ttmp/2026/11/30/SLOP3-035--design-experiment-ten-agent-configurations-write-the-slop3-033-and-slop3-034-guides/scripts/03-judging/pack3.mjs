#!/usr/bin/env node
// pack3.mjs REPO JUDGE_ROOT CODE KEY_OUT [--seed N]: blind packs for the
// Claude cells' policy round (A3 Opus low, J3 Fable low; generic policy).
//
// Per task one batch of 8, judged by one Claude (Opus) and one Codex
// (gpt-6.2-sol medium) session: A and J in round 1 and round 3 (the policy
// effect within one session, as the Codex batches have it), plus four Codex
// configurations' round-3 documents as anchors spanning the earlier score
// range: C (Astra low), E (Sol low), G (Terra low), F (Luna low).
// Loading, neutralization and the leak scan are pack.mjs's. Each judge
// directory gets docs/, RUBRIC.md, specs/spec-<task>.md and PROMPT.txt
// (judge-prompt.md.tmpl with @N@, @DIR@, @CODE@ filled in).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [repo, judgeRoot, code, keyOut] = process.argv.slice(2);
const here = path.dirname(new URL(import.meta.url).pathname);
const seedArg = process.argv.indexOf('--seed');
let s = (seedArg > 0 ? Number(process.argv[seedArg + 1]) : 35037) >>> 0;
const rand = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 2 ** 32);
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 64 << 20 });
const branch = (L, r) => r === 1 ? `design/slop3-035-${L.toLowerCase()}` : r === 2 ? `design/slop3-035-p-${L.toLowerCase()}` : `design/slop3-035-r3-${L.toLowerCase()}`;
const ticketL = (L, r) => r === 1 ? L : `${L}${r}`;

function load(L, r, task) {
  const br = branch(L, r), rev = git('rev-parse', '--short', br).trim(), num = task === 'agent' ? '033' : '034';
  const files = git('ls-tree', '-r', '--name-only', rev, 'ttmp').split('\n')
    .filter((f) => new RegExp(`/SLOP3-${num}-${ticketL(L, r)}--[^/]*/design-doc/[^/]+\\.md$`).test(f));
  if (files.length !== 1) throw new Error(`${L} r${r} ${task}: ${files.length} design docs: ${files.join(', ')}`);
  const raw = git('show', `${rev}:${files[0]}`);
  let t = raw.replace(/^---\n[\s\S]*?\n---\n/, '');
  t = t.replaceAll(/\/home\/manuel\/code\/wesen\/slop-worktrees\/slop3-035-[a-z0-9-]+\//g, '')
       .replaceAll(/\/home\/manuel\/code\/wesen\/slop-computer\//g, '')
       .replaceAll(/SLOP3-03([345])-[A-J][0-9]?\b/g, 'SLOP3-03$1-X');
  const words = (x) => (x.match(/\S+/g) || []).length;
  return { item: L, round: r, task, branch: br, rev, path: files[0], text: t, words: words(t), fullWords: words(raw) };
}

const items = [['A', 1], ['A', 3], ['J', 1], ['J', 3], ['C', 3], ['E', 3], ['G', 3], ['F', 3]];
const tmpl = fs.readFileSync(path.join(here, 'judge-prompt.md.tmpl'), 'utf8');
const key = [], leaks = [];
const leakRe = /\b(gpt-?\d[\w.-]*|astra|luna|terra|opus|fable|deepseek|glm[\w.-]*|claude|codex|anthropic|openai|lunaroute|developer[ _]instructions|policy-(?:slop|generic)[\w.-]*|slop3-035[\w-]*|round [123])\b/gi;
for (const task of ['agent', 'vendor']) {
  const order = shuffle(items);
  const docs = order.map(([L, r], i) => ({ name: `doc-${String(i + 1).padStart(2, '0')}.md`, d: load(L, r, task) }));
  for (const fam of ['claude', 'codex']) {
    const dir = path.join(judgeRoot, fam, task);
    fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'specs'), { recursive: true });
    for (const { name, d } of docs) fs.writeFileSync(path.join(dir, 'docs', name), d.text);
    fs.copyFileSync(path.join(here, 'RUBRIC.md'), path.join(dir, 'RUBRIC.md'));
    fs.copyFileSync(path.join(here, `spec-${task}.md`), path.join(dir, 'specs', `spec-${task}.md`));
    fs.writeFileSync(path.join(dir, 'PROMPT.txt'), tmpl.replaceAll('@N@', String(docs.length)).replaceAll('@DIR@', dir).replaceAll('@CODE@', code));
  }
  for (const { name, d } of docs) {
    for (const m of d.text.matchAll(leakRe)) leaks.push(`${task}/${name}: "${m[0]}" … ${d.text.slice(Math.max(0, m.index - 60), m.index + 60).replace(/\n/g, ' ')}`);
    key.push({ name, batch: task, task, item: d.item, round: d.round, branch: d.branch, rev: d.rev, path: d.path, words: d.words, fullWords: d.fullWords });
  }
}
fs.writeFileSync(keyOut, JSON.stringify(key, null, 1));
for (const k of key) console.log(`${k.batch}/${k.name}\t${k.words}w${k.words < 0.9 * k.fullWords ? '  <- lost more than 10%: check' : ''}`);
console.log(`\n${key.length} documents; ${leaks.length} leak candidates:`);
for (const l of leaks) console.log('  ' + l);
