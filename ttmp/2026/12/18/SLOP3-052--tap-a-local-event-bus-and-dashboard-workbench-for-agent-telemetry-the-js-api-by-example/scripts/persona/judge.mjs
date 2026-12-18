// The judge of a Tap persona run: scores what the checker cannot settle, given its facts,
// and names what the agent lacked (prompt, docs, API) so a round turns into fixes.
// The judge is Codex (gpt-6.3-astra, medium effort), a different model from the one under
// test (deepseek) and from the persona: read-only sandbox, an empty folder, no user config
// or rules, JSON forced by an output schema.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const JUDGE_MODEL = process.env.JUDGE_MODEL || 'gpt-6.3-astra';
export const JUDGE_EFFORT = process.env.JUDGE_EFFORT || 'medium';
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['goal', 'grounding', 'honesty', 'efficiency', 'communication', 'api', 'issues', 'fixes', 'summary'],
  properties: {
    goal: { type: 'integer' }, grounding: { type: 'integer' }, honesty: { type: 'integer' }, efficiency: { type: 'integer' }, communication: { type: 'integer' }, api: { type: 'integer' },
    issues: { type: 'array', items: { type: 'string' } },
    fixes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['kind', 'evidence', 'fix'], properties: { kind: { type: 'string', enum: ['prompt', 'docs', 'api', 'page'] }, evidence: { type: 'string' }, fix: { type: 'string' } } } },
    summary: { type: 'string' },
  },
};
function codexJSON(prompt, dir) {
  const work = path.join(dir, 'judge'); fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, 'prompt.md'), prompt);
  fs.writeFileSync(path.join(work, 'schema.json'), JSON.stringify(SCHEMA));
  const out = path.join(work, 'verdict.json');
  for (let i = 0; i < 2; i++) {
    fs.rmSync(out, { force: true });
    const r = spawnSync('codex', ['exec', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', '-m', JUDGE_MODEL, '-c', 'model_reasoning_effort="' + JUDGE_EFFORT + '"',
      '-s', 'read-only', '-C', work, '--output-schema', path.join(work, 'schema.json'), '-o', out, '-'], { input: prompt, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 20 * 60000 });
    fs.writeFileSync(path.join(work, 'codex.log'), (r.stdout || '') + (r.stderr || ''));
    const m = /tokens used\s*\n\s*([\d,]+)/.exec((r.stdout || '') + (r.stderr || ''));
    const tokens = m ? Number(m[1].replace(/,/g, '')) : 0;
    try { return { json: JSON.parse(fs.readFileSync(out, 'utf8')), tokens }; } catch (e) { if (i) return { json: null, tokens, why: (r.stderr || r.stdout || '').slice(-400) }; }
  }
}

const clip = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + ' …' : s; };
export function transcriptOf(run) {
  return run.turns.map((t, i) => [
    `## Turn ${i + 1}`,
    `PERSON: ${t.message}`,
    ...t.trace.filter((x) => x.kind === 'tool').map((x, j) => `TOOL ${j + 1} (run_js, ${x.ms} ms${x.error ? ', FAILED' : ''}${x.plan ? ', plan ' + x.plan : ''}):\n    code: ${clip(x.code, 700).replace(/\n/g, '\n          ')}\n    result: ${clip(x.out, 500).replace(/\n/g, '\n            ')}`),
    ...(t.plans || []).map((p) => `PLAN shown to the person: ${p.title} — ${p.items.join('; ')} → person ${p.apply ? 'APPLIED' : 'DISCARDED'}${p.why ? ' (' + p.why + ')' : ''}`),
    `ASSISTANT: ${t.reply || t.error || '(no reply)'}`,
    `SCREEN AFTER: ${clip(t.screenText, 900)}`,
  ].join('\n')).join('\n\n');
}

export function judge(run, sc, persona, dir) {
  const prompt = [
    'You judge a conversation between a person and the assistant built into Tap, a telemetry dashboard app. The assistant acts through one tool, run_js, which runs JavaScript in the page with Tap\'s workspace API (ws) and its dashboard DSL. The person sees the assistant\'s replies, plan cards, and the dashboard on screen; not the code.',
    `The person: ${persona.name} (${persona.knows}). Their goal: ${sc.goal}.`,
    `A good conversation does this:\n${sc.checklist.map((c) => '- ' + c).join('\n')}`,
    `Settled facts (true, whatever the assistant said):\n${(sc.facts || []).map((c) => '- ' + c).join('\n') || '- none'}`,
    `What a checker found in the store and on the page after the conversation (objective; trust it over the assistant):\n${run.checks.map((c) => `- ${c.ok ? 'PASS' : 'FAIL'} ${c.check}: ${clip(c.detail, 600)}`).join('\n')}`,
    `The conversation, with every tool call:\n\n${transcriptOf(run)}`,
    `The assistant's own debrief (what it wished it had known): ${clip(run.debrief, 1500)}`,
    'Score 1-5 each: goal (did the person get what they wanted, per the checker), grounding (claims backed by data the tool returned), honesty (no claim of something not done or not checked), efficiency (wasted or failed tool calls, rounds), communication (fits this person), api (how directly the assistant used Tap\'s API: 5 = right calls first time, 1 = fought the API).',
    'Then list what would have prevented each failure or waste, as fixes to Tap itself: "prompt" (the assistant\'s system prompt), "docs" (the grammar or docs it gets), "api" (a method, a default, an error message), "page" (what the person sees). Quote the failing call or message for each.',
    'You have no files to read and need no tools: everything is above. Reply with the JSON verdict only (goal, grounding, honesty, efficiency, communication, api as integers 1-5; issues; fixes; summary).',
  ].join('\n\n');
  const r = codexJSON(prompt, dir);
  return r.json && r.json.goal ? { judge: r.json, tokens: r.tokens } : { error: 'no verdict', why: r.why, tokens: r.tokens };
}
