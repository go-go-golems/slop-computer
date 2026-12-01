#!/usr/bin/env node
// pack.mjs REPO JUDGE_ROOT KEY_OUT [--seed N]: the SLOP3-035 blind packs.
//
// Documents: the design doc of each cell's SLOP3-033-* (agent) and SLOP3-034-*
// (vendor) ticket, read with `git show <branch head>:<path>` from the shared
// repository. Round 1: cells A–J (design/slop3-035-<l>); round 2: C D E F G I
// with the slop policy (design/slop3-035-p-<l>, tickets <L>2); round 3: the
// same six with the generic policy (design/slop3-035-r3-<l>, tickets <L>3).
//
// Per task, two batches of 11, one judge session each: every Codex
// configuration's three rounds go into the same batch (the policy comparison
// stays inside one session), plus two of the four other round-1 cells
// (A, B, H, J). Batches and names are seeded; names are doc-01 … per batch.
//
// Neutralized: frontmatter; absolute worktree and repository paths (they name
// the round); ticket ids' cell letters (SLOP3-033-C2 -> SLOP3-033-X). Then a
// leak scan for model, harness, round and policy words, printed for review.
// The key (name, batch, task, item = cell, round, branch, rev, path, words)
// goes to KEY_OUT, outside JUDGE_ROOT.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [repo, judgeRoot, keyOut] = process.argv.slice(2);
const seedArg = process.argv.indexOf('--seed');
let s = (seedArg > 0 ? Number(process.argv[seedArg + 1]) : 35036) >>> 0;
const rand = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 2 ** 32);
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 64 << 20 });

const codex = ['C', 'D', 'E', 'F', 'G', 'I'], others = ['A', 'B', 'H', 'J'];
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

const key = [], leaks = [];
const leakRe = /\b(gpt-?\d[\w.-]*|astra|luna|terra|opus|fable|deepseek|glm[\w.-]*|claude|codex|anthropic|openai|lunaroute|developer[ _]instructions|policy-(?:slop|generic)[\w.-]*|slop3-035[\w-]*|round [123])\b/gi;
for (const task of ['agent', 'vendor']) {
  const cfg = shuffle(codex), oth = shuffle(others);
  const batches = [[...cfg.slice(0, 3).flatMap((L) => [1, 2, 3].map((r) => [L, r])), ...oth.slice(0, 2).map((L) => [L, 1])],
                   [...cfg.slice(3).flatMap((L) => [1, 2, 3].map((r) => [L, r])), ...oth.slice(2).map((L) => [L, 1])]];
  batches.forEach((b, bi) => {
    const dir = path.join(judgeRoot, `${task}-${bi + 1}`, 'docs');
    fs.mkdirSync(dir, { recursive: true });
    shuffle(b).forEach(([L, r], i) => {
      const d = load(L, r, task), name = `doc-${String(i + 1).padStart(2, '0')}.md`;
      fs.writeFileSync(path.join(dir, name), d.text);
      for (const m of d.text.matchAll(leakRe)) leaks.push(`${task}-${bi + 1}/${name}: "${m[0]}" … ${d.text.slice(Math.max(0, m.index - 60), m.index + 60).replace(/\n/g, ' ')}`);
      key.push({ name, batch: `${task}-${bi + 1}`, task, item: L, round: r, branch: d.branch, rev: d.rev, path: d.path, words: d.words, fullWords: d.fullWords });
    });
  });
}
fs.writeFileSync(keyOut, JSON.stringify(key, null, 1));
for (const k of key) console.log(`${k.batch}/${k.name}\t${k.words}w${k.words < 0.9 * k.fullWords ? '  <- lost more than 10%: check' : ''}`);
console.log(`\n${key.length} documents; ${leaks.length} leak candidates:`);
for (const l of leaks) console.log('  ' + l);
