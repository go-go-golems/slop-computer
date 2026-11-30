#!/usr/bin/env node
// review.mjs BATCH [OUT]: the review page of a batch. It collects each run
// (the request, checks, judge, screenshots, the agent's code, the
// conversation with the persona's looks, the debrief) into one JSON object,
// fills review/template.html with it, and copies the screenshots beside it:
//
//   OUT/index.html          the page (default OUT: runs/BATCH/review)
//   OUT/shots/<run>/*.png   checker, persona and agent screenshots
//   OUT/data.json           the same data, for other tools
//
// The look and the layout live in the template; this file only gathers data.
// Throwaway tokens of the runs' local servers are removed here. runs/BATCH/
// notes.json holds the reviewer's notes: {"<run>": "...", "_all": "..."}.
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const [batch, outArg] = process.argv.slice(2);
if (!batch) { console.error('usage: node review.mjs BATCH [OUT]'); process.exit(2); }
const B = path.join(HERE, 'runs', batch);
const OUT = outArg || path.join(B, 'review');
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });

// Every secret a run's setup made ($RUN/secrets/*: pairing codes, delegates'
// secrets) is removed by value; slp_ secrets, "token"/"secret"/"code" fields,
// SLOP_TOKEN=… and pairing-code shapes next to "pair" by pattern.
const SECRETS = [];
for (const d of fs.existsSync(B) ? fs.readdirSync(B) : []) {
  const sd = path.join(B, d, 'secrets');
  if (fs.existsSync(sd)) for (const f of fs.readdirSync(sd)) { const v = fs.readFileSync(path.join(sd, f), 'utf8').trim(); if (v.length >= 8) SECRETS.push(v); }
  // pairing codes the agents made themselves (slop delegate pair prints code: …), wherever they quote them later
  const rd = path.join(B, d);
  if (fs.statSync(rd).isDirectory()) for (const f of fs.readdirSync(rd).filter((x) => /^agent-.*\.jsonl$/.test(x))) {
    for (const m of fs.readFileSync(path.join(rd, f), 'utf8').matchAll(/code\\?"?\s*[:=]\s*\\?"?([A-Z0-9]{4}-[A-Z0-9]{4})\b/gi)) SECRETS.push(m[1]);
  }
}
// The agent's model credentials (AGENT_DIR's auth.json/models-store.json): g-3
// independent-review's agent printed its box copy (cat ~/.pi/agent/auth.json).
const strings = (o) => (typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(strings) : []);
// auth.json: every value; models-store.json: only key/token/secret fields (its model ids are not secret).
const secretFields = (o) => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' && /key|token|secret|access|refresh/i.test(k) ? [v] : secretFields(v))) : []);
for (const f of ['auth.json', 'models-store.json']) {
  const p = process.env.AGENT_DIR && path.join(process.env.AGENT_DIR, f);
  if (p && fs.existsSync(p)) try { const o = JSON.parse(fs.readFileSync(p, 'utf8')); for (const v of f === 'auth.json' ? strings(o) : secretFields(o)) if (v.length >= 12 && !/^https?:/.test(v)) SECRETS.push(v); } catch {}
}
const clean = (s) => {
  let x = String(s ?? '');
  for (const v of SECRETS) x = x.split(v).join('…');
  return x.replace(/slp_[A-Za-z0-9_-]{8,}/g, 'slp_…')
    // bearer values an agent made itself (g-2 agents-access: its broker's brk_… tokens)
    .replace(/(Bearer\s+)(?![<$])[A-Za-z0-9_.~+\/-]{12,}=*/g, '$1…').replace(/\b(brk|tok)_[a-z0-9]{2}_[A-Za-z0-9_]{6,}/g, '$1_…').replace(/"(token|secret|code)"\s*:\s*"[^"]+"/g, '"$1":"…"')
    .replace(/SLOP_TOKEN=\S+/g, 'SLOP_TOKEN=…').replace(/"(key|apiKey|api_key|access|refresh|access_token|refresh_token)"\s*:\s*"[^"]{12,}"/gi, '"$1":"…"').replace(/\bsk-[A-Za-z0-9_-]{16,}/g, 'sk-…').replace(/\b(code|secret|token):\s*[A-Za-z0-9_-]{8,}/g, '$1: …').replace(/(pair\S*\s+(?:code\s+)?(?:is\s+)?[`*]*)([A-Z0-9]{4}-[A-Z0-9]{4})\b/gi, '$1XXXX-XXXX')
    // any four-four shape with a digit and a letter somewhere (g-3: a code whose halves were all letters or all digits slipped through)
    .replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, (c) => (/\d/.test(c) && /[A-Z]/.test(c) ? 'XXXX-XXXX' : c));
};
const readJSON = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const pngs = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort() : []);
const NOTES = readJSON(path.join(B, 'notes.json'), {});

// The agent's code: text files in its work folder (not node_modules, not dot dirs).
function codeOf(dir) {
  const files = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = path.join(d, e.name), q = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, q);
      else if (/\.(js|mjs|html|css|json|sql|md|py|sh|txt)$/.test(e.name) && fs.statSync(p).size < 60000) files.push({ path: q, text: clean(fs.readFileSync(p, 'utf8')) });
    }
  };
  if (fs.existsSync(dir)) walk(dir, '');
  return files;
}

const runs = fs.readdirSync(B).filter((d) => fs.existsSync(path.join(B, d, 'run.json'))).sort().map((id) => {
  const r = readJSON(path.join(B, id, 'run.json'), {});
  const sc = readJSON(path.join(HERE, 'scenarios', id + '.json'), {});
  const dest = path.join(OUT, 'shots', id);
  fs.mkdirSync(dest, { recursive: true });
  // the checker's and the persona's screenshots, then the agent's own (look in its box)
  const all = pngs(path.join(B, id, 'shots'));
  for (const f of all) fs.copyFileSync(path.join(B, id, 'shots', f), path.join(dest, f));
  const agentShots = pngs(path.join(B, id, 'home/look/shots')).map((f) => {
    fs.copyFileSync(path.join(B, id, 'home/look/shots', f), path.join(dest, 'agent-' + f));
    return 'agent-' + f;
  });
  const j = r.judge || {};
  return {
    id, persona: sc.persona || r.persona, browser: !!r.browser, opening: sc.opening || '', note: NOTES[id] || '',
    checks: (r.checks || []).map((c) => ({ check: c.check, ok: !!c.ok, detail: clean(c.detail) })),
    judge: { ...j, summary: clean(j.summary), issues: (j.issues || []).map(clean) },
    metrics: r.metrics || {},
    shots: all.filter((f) => !f.startsWith('persona-')),
    agentShots,
    files: codeOf(path.join(B, id, 'work')),
    turns: (r.turns || []).map((t) => ({
      message: clean(t.message), reply: clean(t.reply), commands: (t.tools || []).length, ms: t.ms,
      browse: ((t.persona && t.persona.browse) || []).map((b) => ({ actions: b.actions, seen: clean(b.seen), shots: b.shots || [] })),
    })),
    debrief: clean(r.debrief && r.debrief.reply),
  };
});

const data = {
  batch, title: 'Grove persona review', note: NOTES._all || '',
  lede: 'coding agents with only the slop binary and slop help do what a simulated researcher asks with Grove, a research-lab app on slop: set up labs, hand out agent access, file and review results, say what is settled. Each run is checked on the server through the CLI, then judged.',
  runs,
};
const json = JSON.stringify(data).replace(/</g, '\\u003c'); // nothing in the data can close the script tag
const page = fs.readFileSync(path.join(HERE, 'review/template.html'), 'utf8').replace('/*DATA*/', () => json);
fs.writeFileSync(path.join(OUT, 'index.html'), page);
fs.writeFileSync(path.join(OUT, 'data.json'), JSON.stringify(data, null, 1));
console.log(path.join(OUT, 'index.html'), runs.length, 'runs');
