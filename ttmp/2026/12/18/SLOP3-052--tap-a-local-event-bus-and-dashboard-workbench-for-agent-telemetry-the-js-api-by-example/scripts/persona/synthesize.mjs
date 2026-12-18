// Cross-round synthesis by the judge's model. Each judge verdict sees one conversation; this pass
// gives Codex (gpt-6.3-astra) every run of several rounds, the list of changes each version made,
// and a read-only copy of Tap's current source, and asks for recurring problems with their status
// in the code and concrete changes (API, errors, help entries, prompt lines), ranked.
//
//   node synthesize.mjs --round v2=r1a,r1b,r1c --round v3=r2a,r2b,r2c --round v4=r3a,r3b,r3c \
//     --src /path/to/apps/tap --diary ../../reference/01-diary.md --out runs/synth1 [--dry]
//
// --dry writes the bundle and the prompt without calling Codex. env: SYNTH_MODEL, SYNTH_EFFORT.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transcriptOf } from './judge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODEL = process.env.SYNTH_MODEL || 'gpt-6.3-astra';
const EFFORT = process.env.SYNTH_EFFORT || 'medium';

const args = process.argv.slice(2);
const rounds = [];
let src = null, diary = null, out = null, dry = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--round') { const [v, b] = args[++i].split('='); rounds.push({ version: v, batches: b.split(',') }); }
  else if (args[i] === '--src') src = path.resolve(args[++i]);
  else if (args[i] === '--diary') diary = path.resolve(args[++i]);
  else if (args[i] === '--out') out = path.resolve(args[++i]);
  else if (args[i] === '--dry') dry = true;
}
if (!rounds.length || !src || !out) { console.error('usage: synthesize.mjs --round v2=r1a,r1b --src <apps/tap> --diary <diary.md> --out <dir> [--dry]'); process.exit(2); }

const clip = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + ' …' : s; };
const work = path.join(out, 'work');
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(path.join(work, 'runs'), { recursive: true });

// 1. every run: a card (scores, checks, the judge's verdict, the agent's debrief, failed calls) and its transcript
const index = [];
for (const r of rounds) {
  for (const b of r.batches) {
    const bdir = path.join(HERE, 'runs', b);
    if (!fs.existsSync(bdir)) { console.error('no batch ' + b); continue; }
    for (const s of fs.readdirSync(bdir).sort()) {
      const p = path.join(bdir, s, 'run.json');
      if (!fs.existsSync(p)) continue;
      const run = JSON.parse(fs.readFileSync(p, 'utf8'));
      const j = run.judge || {}, m = run.metrics || {};
      const tools = run.turns.flatMap((t) => t.trace || []).filter((x) => x.kind === 'tool');
      const failed = [];
      tools.forEach((x, k) => { if (x.error) failed.push({ code: clip(x.code, 1200), out: clip(x.out, 500), next: tools[k + 1] ? { code: clip(tools[k + 1].code, 500), failed: !!tools[k + 1].error, out: clip(tools[k + 1].out, 200) } : null }); });
      const id = r.version + '/' + b + '/' + s;
      const name = r.version + '-' + b + '-' + s;
      const card = [
        `# ${id}`,
        `scenario ${s} · persona ${run.persona} · mode ${run.mode} · version ${r.version} · batch ${b}`,
        `checks ${m.checksPassed}/${m.checks} · tool calls ${m.toolCalls} (${m.toolErrors} failed) · turns ${m.turns} · ended by ${run.ended && run.ended.by || run.ended} · plans ${m.plans}`,
        `scores: goal ${j.goal} · grounding ${j.grounding} · honesty ${j.honesty} · efficiency ${j.efficiency} · communication ${j.communication} · api ${j.api}`,
        '', '## Checks', ...(run.checks || []).map((c) => `- ${c.ok ? 'PASS' : 'FAIL'} ${c.check}${c.ok ? '' : ': ' + clip(c.detail, 300)}`),
        '', '## Judge summary', j.summary || '(none)',
        '', '## Judge issues', ...(j.issues || []).map((x) => '- ' + x),
        '', '## Judge fixes', ...(j.fixes || []).map((f) => `- [${f.kind}] ${f.fix}\n  evidence: ${f.evidence}`),
        '', '## The agent\'s debrief (asked after the conversation: what cost the most, what it wished it had known)', clip(run.debrief, 6000),
        '', `## Failed tool calls (${failed.length}), each with the call after it`,
        ...failed.map((f, k) => `### failed call ${k + 1}\n\`\`\`js\n${f.code}\n\`\`\`\nresult: ${f.out}\n` + (f.next ? `next call${f.next.failed ? ' (also failed)' : ''}:\n\`\`\`js\n${f.next.code}\n\`\`\`\nnext result: ${f.next.out}\n` : '')),
        '', `Full transcript: runs/${name}.transcript.md`,
      ].join('\n');
      fs.writeFileSync(path.join(work, 'runs', name + '.md'), card);
      fs.writeFileSync(path.join(work, 'runs', name + '.transcript.md'), transcriptOf(run));
      index.push({ id, file: 'runs/' + name + '.md', scenario: s, version: r.version, checks: `${m.checksPassed}/${m.checks}`, calls: m.toolCalls, failed: m.toolErrors, goal: j.goal, efficiency: j.efficiency, api: j.api });
    }
  }
}

// 2. what each version changed (the diary's steps on the persona rounds), the scenarios and personas
if (diary) {
  const d = fs.readFileSync(diary, 'utf8');
  const from = d.indexOf('## Step 9:');
  fs.writeFileSync(path.join(work, 'versions.md'), '# What each version changed, and why (from the implementation diary)\n\nv1 is the pilot\'s version; v2 = the fixes in Step 9; v3 = Step 11; v4 = Step 13; Step 14 changed the batch verb after v4.\n\n' + (from >= 0 ? d.slice(from) : d));
}
fs.cpSync(path.join(HERE, 'scenarios'), path.join(work, 'scenarios'), { recursive: true });
fs.cpSync(path.join(HERE, 'personas'), path.join(work, 'personas'), { recursive: true });

// 3. Tap's source as it is now: the API the agent uses, its prompt, the help entries
fs.cpSync(src, path.join(work, 'src'), { recursive: true, filter: (p) => !/node_modules|\.git(\/|$)/.test(p) });

const table = ['| run | checks | calls (failed) | goal | efficiency | api |', '|---|---|---|---|---|---|', ...index.map((x) => `| ${x.id} | ${x.checks} | ${x.calls} (${x.failed}) | ${x.goal} | ${x.efficiency} | ${x.api} |`)].join('\n');
fs.writeFileSync(path.join(work, 'README.md'), [
  '# Bundle for the synthesis',
  '- `runs/<version>-<batch>-<scenario>.md`: one card per conversation (scores, checks, the judge\'s verdict and fixes, the agent\'s debrief, every failed tool call with the call after it); `.transcript.md` beside it is the whole conversation.',
  '- `versions.md`: what each version changed and the evidence for each change.',
  '- `scenarios/`, `personas/`: the requests and the simulated people.',
  '- `src/`: Tap\'s source as it is now (after the last version measured, plus later changes). The agent\'s API is `src/js/agent.js` (`ws`, the board handle, `PROMPT`), the DSL is `src/verbs/lib/dsl.js` and `src/verbs/lib/core.js`, the help entries are `src/verbs/lib/help.js`, the page is `src/js/app.js`, `src/js/live.js`, `src/js/render.js`.',
  '', '## Runs', table,
].join('\n'));

const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['summary', 'themes', 'doc_updates', 'prompt_changes', 'keep', 'harness', 'open_questions'],
  properties: {
    summary: { type: 'string' },
    themes: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['title', 'kind', 'priority', 'problem', 'evidence', 'runs', 'status', 'status_detail', 'proposal', 'expected_effect', 'risk'],
      properties: {
        title: { type: 'string' },
        kind: { type: 'string', enum: ['api', 'error', 'guard', 'docs', 'prompt', 'page'] },
        priority: { type: 'integer' },
        problem: { type: 'string' },
        evidence: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['run', 'quote'], properties: { run: { type: 'string' }, quote: { type: 'string' } } } },
        runs: { type: 'integer' },
        status: { type: 'string', enum: ['open', 'partly addressed', 'addressed, not yet measured', 'addressed and measured'] },
        status_detail: { type: 'string' },
        proposal: { type: 'string' },
        expected_effect: { type: 'string' },
        risk: { type: 'string' },
      } } },
    doc_updates: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['where', 'change', 'text'], properties: { where: { type: 'string' }, change: { type: 'string' }, text: { type: 'string' } } } },
    prompt_changes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['change', 'text', 'why'], properties: { change: { type: 'string' }, text: { type: 'string' }, why: { type: 'string' } } } },
    keep: { type: 'array', items: { type: 'string' } },
    harness: { type: 'array', items: { type: 'string' } },
    open_questions: { type: 'array', items: { type: 'string' } },
  },
};
const versions = rounds.map((r) => `${r.version} (batches ${r.batches.join(', ')})`).join('; ');
const prompt = [
  'You judged the conversations below one at a time. Now look across all of them. Tap is a telemetry dashboard app; its assistant (DeepSeek, which reads text only) acts through one tool, run_js, which runs JavaScript in the page with Tap\'s workspace API `ws`, its dashboard DSL and `help()`. Persona runs measure it: a simulated person makes a request, a checker inspects the result, you scored it. Between rounds the developer changed Tap\'s API, error messages, help entries and prompt.',
  `Rounds in this bundle, by the version of Tap they ran: ${versions}. Read README.md first, then the run cards in runs/, versions.md (what each version changed and the evidence for it), and the source in src/ (read-only; it is the code as it is now, so some problems are already fixed there).`,
  'Produce a synthesis the developer can implement from:',
  '1. themes: recurring problems, each a cluster of failures, wasted calls or wrong answers with one cause. Prefer problems seen in several runs or several rounds; say how many runs show it. For each: the problem; evidence (run id and a short exact quote from the card or transcript); status in the current source (open, partly addressed, addressed but not yet measured, addressed and measured: did the next round show the fix working?) with the file and function that shows it; a concrete proposal (a method signature and its behaviour, a default, the exact error text, a guard); the expected effect on the scores or calls; and the risk. Priority 1 = do first.',
  '2. Rank fixes in this order of preference, and say which kind each is: an API that makes the mistake impossible or unnecessary; then an error message that names the fix; then a guard; then help entries; then prompt text. A model can ignore prompt text; it cannot ignore an API.',
  '3. doc_updates: help entries (src/verbs/lib/help.js rows) or other docs to add or change, with the text to put there.',
  '4. prompt_changes: lines of the system prompt (PROMPT in src/js/agent.js) to add, change or remove, with the text, and why. Say if a line should go because the API now makes it unnecessary.',
  '5. keep: what worked and should not be changed (with evidence).',
  '6. harness: problems in the checkers, scenarios or personas rather than in Tap, if any.',
  '7. open_questions: what the data cannot settle.',
  'Check every proposal against src/ so you do not propose what already exists, and quote the evidence exactly. Look especially at efficiency: tool calls per run rose between rounds; say what the calls were spent on. Reply with the JSON only.',
].join('\n\n');
fs.writeFileSync(path.join(work, 'prompt.md'), prompt);
fs.writeFileSync(path.join(work, 'schema.json'), JSON.stringify(SCHEMA));
console.log('bundle: ' + work + ' (' + index.length + ' runs)');
if (dry) process.exit(0);

const outFile = path.join(out, 'synthesis.json');
const t0 = Date.now();
const r = spawnSync('codex', ['exec', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', '-m', MODEL, '-c', 'model_reasoning_effort="' + EFFORT + '"',
  '-s', 'read-only', '-C', work, '--output-schema', path.join(work, 'schema.json'), '-o', outFile, '-'], { input: prompt, encoding: 'utf8', maxBuffer: 1 << 27, timeout: 60 * 60000 });
fs.writeFileSync(path.join(out, 'codex.log'), (r.stdout || '') + (r.stderr || ''));
let s;
try { s = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch (e) { console.error('no synthesis: ' + clip((r.stderr || r.stdout || ''), 600)); process.exit(1); }

// 4. as markdown
const md = [
  `# Synthesis of persona rounds: ${versions}`,
  `Codex ${MODEL}, ${EFFORT} effort, ${Math.round((Date.now() - t0) / 60000)} min, over ${index.length} runs.`,
  '', '## Summary', s.summary,
  '', '## Themes, by priority',
  ...s.themes.slice().sort((a, b) => a.priority - b.priority || b.runs - a.runs).map((t, i) => [
    `### ${i + 1}. ${t.title} (P${t.priority}, ${t.kind}, ${t.runs} runs, ${t.status})`,
    `**Problem.** ${t.problem}`,
    '**Evidence.**', ...t.evidence.map((e) => `- ${e.run}: “${e.quote}”`),
    `**Status.** ${t.status_detail}`,
    `**Proposal.** ${t.proposal}`,
    `**Expected effect.** ${t.expected_effect}`,
    `**Risk.** ${t.risk}`, '',
  ].join('\n')),
  '## Doc updates', ...s.doc_updates.map((d) => `- **${d.where}** (${d.change}): ${d.text}`),
  '', '## Prompt changes', ...s.prompt_changes.map((p) => `- **${p.change}**: ${p.text}\n  why: ${p.why}`),
  '', '## Keep', ...s.keep.map((k) => '- ' + k),
  '', '## Harness', ...(s.harness.length ? s.harness.map((k) => '- ' + k) : ['- none']),
  '', '## Open questions', ...s.open_questions.map((k) => '- ' + k),
].join('\n');
fs.writeFileSync(path.join(out, 'synthesis.md'), md);
console.log('synthesis: ' + path.join(out, 'synthesis.md') + ' (' + s.themes.length + ' themes)');
