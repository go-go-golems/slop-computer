#!/usr/bin/env node
// status.mjs [LETTER…]: one block per agent from its run dir and clone —
// the current turn and its age, tool calls, help pages and source files it
// has read so far (from Pi's tool_execution_start events), commits since the
// base, and its last commands. Reads RUNS and CLONES from the environment.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const RUNS = process.env.RUNS, CLONES = process.env.CLONES;
const letters = process.argv.slice(2).length ? process.argv.slice(2) : ['A', 'B', 'C', 'D'];
for (const L of letters) {
  const RUN = path.join(RUNS, L), W = path.join(CLONES, `slop3-032-${L}`);
  const st = fs.existsSync(path.join(RUN, 'status.json')) ? JSON.parse(fs.readFileSync(path.join(RUN, 'status.json'), 'utf8')) : { turns: [] };
  const files = fs.readdirSync(RUN).filter((f) => /^turn-\d+-\w+\.jsonl$/.test(f)).sort();
  let calls = 0; const help = new Set(), docs = new Set(), src = new Set(), last = [];
  for (const f of files) for (const line of fs.readFileSync(path.join(RUN, f), 'utf8').split('\n')) {
    if (!line.includes('tool_execution_start')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.type !== 'tool_execution_start') continue;
    calls++;
    const a = e.args || {}; const cmd = a.command || ''; const p = a.path || a.file_path || '';
    for (const m of cmd.matchAll(/slop\S*\s+help\s+([\w-]+)/g)) help.add(m[1]);
    for (const m of (cmd + ' ' + p).matchAll(/pkg\/doc\/(?:topics|tutorials|applications)\/[\w.-]+\.md/g)) docs.add(m[0].split('/').pop());
    for (const m of (cmd + ' ' + p).matchAll(/(?:pkg|cmd|internal|web)\/[\w/.-]+\.(?:go|js|ts)/g)) src.add(m[0]);
    last.push(`${e.toolName}: ${(cmd || p).replace(/\s+/g, ' ').slice(0, 110)}`);
  }
  const cur = st.turns[st.turns.length - 1];
  const age = cur ? Math.round(((cur.end ? Date.parse(cur.end) : Date.now()) - Date.parse(cur.start)) / 60000) : 0;
  const commits = spawnSync('git', ['-C', W, 'log', '--oneline', 'eval-base..HEAD'], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
  console.log(`== ${L}: turn ${cur ? `${cur.n} (${cur.app})` : '-'}${cur && cur.end ? ` ended exit ${cur.exit}` : ''}, ${age} min; ${calls} tool calls; ${commits.length} commits${st.done ? '; DONE' : ''}`);
  console.log(`   help: ${[...help].join(' ') || '-'}`);
  console.log(`   doc files: ${[...docs].join(' ') || '-'}`);
  console.log(`   source read: ${src.size} files${src.size ? ' (' + [...src].slice(0, 6).join(' ') + (src.size > 6 ? ' …' : '') + ')' : ''}`);
  for (const c of commits.slice(0, 4)) console.log(`   commit ${c.slice(0, 100)}`);
  for (const c of last.slice(-3)) console.log(`   > ${c}`);
}
