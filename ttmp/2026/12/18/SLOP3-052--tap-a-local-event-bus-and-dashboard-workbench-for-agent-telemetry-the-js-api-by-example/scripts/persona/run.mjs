#!/usr/bin/env node
// One Tap persona run: a simulated person (pi, no tools, deepseek) talks to Tap's built-in
// agent (use('agent') on the persona server: pi, deepseek) through the real page in
// Chromium, on a fresh store seeded with the demo boots. Then a checker settles the facts
// in the store and on the page, the agent is asked what it wished it had known, and a
// judge scores the conversation against the facts and names fixes.
//
//   node run.mjs <scenario> --batch r1              a run
//   node run.mjs <scenario> --batch ref --reference  prove the checker: run the scenario's
//                                                     reference code instead of the agent
//
// Writes runs/<batch>/<scenario>/{run.json,transcript.md,shots/}. Env: SLOP_BIN, PERSONA_XDG,
// TAP_PORT (18391), PW_DIR (README).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { launch, openApp } from '../05-browser.mjs';
import { HERE, PORT, slop, call, sql, doc, docs, piJSON, screen, screenText, sleep } from './lib.mjs';
import { judge, transcriptOf, JUDGE_MODEL, JUDGE_EFFORT } from './judge.mjs';

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: {
  batch: { type: 'string', default: 'adhoc' }, reference: { type: 'boolean', default: false },
  'turn-minutes': { type: 'string', default: '8' }, 'no-judge': { type: 'boolean', default: false },
} });
const NAME = positionals[0];
if (!NAME) { console.error('usage: node run.mjs <scenario> --batch <name> [--reference]'); process.exit(2); }
const sc = JSON.parse(fs.readFileSync(path.join(HERE, 'scenarios', NAME + '.json'), 'utf8'));
const persona = JSON.parse(fs.readFileSync(path.join(HERE, 'personas', sc.persona + '.json'), 'utf8'));
const RUN = path.join(HERE, 'runs', o.batch, NAME);
fs.rmSync(RUN, { recursive: true, force: true });
fs.mkdirSync(path.join(RUN, 'shots'), { recursive: true });
const STORE = (o.batch + '-' + NAME).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 32) + '-' + Date.now().toString(36).slice(-4);
const log = (...a) => console.error(`[${NAME}]`, ...a);
const run = { scenario: NAME, persona: sc.persona, batch: o.batch, store: STORE, mode: sc.mode, reference: o.reference, startedAt: new Date().toISOString(), turns: [], tokens: { persona: 0, judge: 0 }, pageErrors: [] };
const save = () => fs.writeFileSync(path.join(RUN, 'run.json'), JSON.stringify(run, null, 2));

// ---------- the store ----------
log('store', STORE);
slop(['store', 'new', STORE, '--app', 'tap', '--type', 'tap']);
slop(['mount', 'set', `apps.localhost:${PORT}`, '/' + STORE, STORE]);
slop(['on', STORE, 'demo', 'seed']);
if (sc.examples && sc.examples.length) slop(['on', STORE, 'examples', 'install', ...(sc.examples[0] === 'all' ? ['--all'] : sc.examples)]);
for (let i = 0; i < 120; i++) {
  const hs = call(STORE, 'handlers', {});
  if (hs.every((h) => h.state === 'live')) break;
  slop(['alarm', 'run', STORE, 'build'], { allowFail: true });
  await sleep(1000);
}

const boardsNow = () => docs(STORE, 'boards').map((d) => ({ name: d.body.name, overrides: (d.body.overrides || []).length, source: d.body.source, by: d.body.by, example: !!d.body.example }));
const handlersNow = () => call(STORE, 'handlers', {}).map((h) => ({ name: h.name, version: h.version, state: h.state, on: h.on, spec: h.spec, rows: h.rows, error: h.error }));
run.before = { boards: boardsNow(), handlers: handlersNow() };

// ---------- the page ----------
const browser = await launch();
let shotN = 0;
const { ctx, page, frame } = await openApp(browser, PORT, '/' + STORE, { width: 1600, height: 1000, errors: run.pageErrors });
const shot = async (label) => { const f = `${String(++shotN).padStart(2, '0')}-${label}.png`; await page.screenshot({ path: path.join(RUN, 'shots', f) }); return f; };
await frame.waitForSelector('#side a', { timeout: 30000 });
await frame.evaluate((h) => { location.hash = h; }, sc.start || '#/examples');
await sleep(3500);
await frame.evaluate((m) => { localStorage.setItem('tap.agent.mode', m); window.TapAgent.ag.mode = m; }, sc.mode || 'ask');

async function open(name) {
  await frame.evaluate((n) => { location.hash = '#/b/' + n; }, name);
  await sleep(3500);
}
async function screenNow() { const s = await screen(frame); return { s, text: screenText(s) }; }

async function decidePlan(plan, message) {
  if (o.reference) return { apply: true, why: 'reference' };
  const last = run.turns.at(-1);
  const prompt = [
    personaHead(),
    `The conversation so far:\n${convo()}\nYOU (just now): ${message}`,
    `The assistant now proposes these changes and waits for you to click Apply or Discard:\n${plan.title}\n${plan.items.map((x) => '- ' + x).join('\n')}`,
    last ? `What was on your screen before this message:\n${last.screenText}` : '',
    'Reply with JSON only: {"apply": true or false, "why": "one sentence"}',
  ].join('\n\n');
  const r = piJSON(prompt, 'low');
  run.tokens.persona += r.tokens;
  return r.json && typeof r.json.apply === 'boolean' ? r.json : { apply: true, why: '(persona gave no decision; applied)' };
}

// one message to the agent, handling plan cards; returns the turn record
async function exchange(message, { mode } = {}) {
  const t0 = Date.now();
  if (mode) await frame.evaluate((m) => { window.TapAgent.ag.mode = m; }, mode);
  const start = await frame.evaluate(() => window.TapAgent.ag.trace.length);
  await frame.evaluate(() => window.TapApp.drawer('agent'));
  await frame.waitForSelector('.compose textarea');
  await frame.fill('.compose textarea', message);
  await frame.click('.compose .btn');
  const plans = [];
  const limit = Number(o['turn-minutes']) * 60000;
  let timedOut = false;
  await sleep(1500);
  for (;;) {
    if (Date.now() - t0 > limit) { timedOut = true; await frame.evaluate(() => window.TapAgent.ag.ctl && window.TapAgent.ag.ctl.abort()); await sleep(2000); break; }
    const s = await frame.evaluate(() => ({ running: window.TapAgent.ag.running, plan: !!document.querySelector('.msg.plan .row-btns .btn.primary') }));
    if (s.plan) {
      const p = await frame.evaluate(() => { const els = document.querySelectorAll('.msg.plan'); const el = els[els.length - 1]; return { title: el.querySelector('b').textContent, items: [...el.querySelectorAll('li')].map((li) => [...li.children].map((c) => c.textContent).join('\n   ')) }; });
      await shot('plan');
      const d = await decidePlan(p, message);
      plans.push(Object.assign(p, d));
      log('plan', p.title, '→', d.apply ? 'apply' : 'discard');
      if (!d.apply && d.why) await frame.fill('.msg.plan .row-btns .plan-why', String(d.why)).catch(() => {});
      await frame.click(d.apply ? '.msg.plan .row-btns .btn.primary' : '.msg.plan .row-btns .btn:not(.primary)');
      await sleep(1000);
      continue;
    }
    if (!s.running) break;
    await sleep(1000);
  }
  const trace = await frame.evaluate((n) => window.TapAgent.ag.trace.slice(n), start);
  const last = trace.filter((x) => x.kind === 'agent').at(-1) || {};
  await sleep(2500);
  const { s, text } = await screenNow();
  const file = await shot('turn');
  return { message, trace, plans, reply: last.text || '', error: last.error || (timedOut ? 'timed out after ' + o['turn-minutes'] + ' min' : ''), ms: Date.now() - t0, screen: s, screenText: text, shot: file };
}

function personaHead() {
  return [
    'You are role-playing a person using Tap, a web dashboard for kernel telemetry, in a browser. You talk to Tap\'s built-in assistant in its side panel. Stay in character: you are a person, not an AI, and you do not write code for the assistant.',
    `Who you are: ${persona.name}. You know: ${persona.knows}. How you write: ${persona.style}. ${persona.text}`,
    `Your goal: ${sc.goal}`,
    sc.later && sc.later.length ? `Also, once that is handled, one at a time: ${sc.later.map((x) => '"' + x + '"').join('; ')}` : '',
    sc.personaKnows ? `What you know about your situation: ${sc.personaKnows}` : '',
  ].filter(Boolean).join('\n\n');
}
const convo = () => run.turns.map((t) => `YOU: ${t.message}\nASSISTANT: ${t.reply || '(error: ' + t.error + ')'}${t.plans.length ? '\n(plans you saw: ' + t.plans.map((p) => p.title + ' → ' + (p.apply ? 'you applied it' : 'you discarded it')).join('; ') + ')' : ''}`).join('\n');

// ---------- the conversation ----------
try {
  if (o.reference) {
    // prove the checker: the scenario's reference code through the same tool, in Auto
    for (const code of sc.reference || []) {
      await frame.evaluate((m) => { window.TapAgent.ag.mode = m; }, 'auto');
      const out = await frame.evaluate((c) => window.TapAgent.runJs({ code: c }), code);
      log('reference →', out.split('\n')[0]);
      await sleep(2500);
      const { s, text } = await screenNow();
      run.turns.push({ message: '(reference)', trace: [{ kind: 'tool', code, out, error: /^error:/.test(out), ms: 0 }], plans: [], reply: '', ms: 0, screen: s, screenText: text, shot: await shot('ref') });
    }
  } else {
    let message = sc.opening;
    for (let turn = 1; turn <= (sc.maxTurns || 6); turn++) {
      log('turn', turn, '·', message.slice(0, 90));
      const t = await exchange(message);
      run.turns.push(t); save();
      log('reply', (t.reply || t.error).slice(0, 120).replace(/\n/g, ' '), `(${t.trace.filter((x) => x.kind === 'tool').length} tool calls, ${Math.round(t.ms / 1000)} s)`);
      if (turn === (sc.maxTurns || 6)) { run.ended = { by: 'maxTurns' }; break; }
      const r = piJSON([personaHead(), `The conversation so far:\n${convo()}`, `What is on your screen now:\n${t.screenText}`,
        `Check what the assistant says against your screen; if something is wrong, missing or empty, say so. Patience: you give up after ${persona.patience} replies without progress.`,
        'Reply with JSON only: {"message": "your next message, 1-3 sentences"} or {"done": true, "why": "..."} when your goal is met or you give up. You may add "open": "<a board name from the side bar>" to open a board before you write.'].join('\n\n'), 'low');
      run.tokens.persona += r.tokens;
      if (!r.json) { run.ended = { by: 'persona-error', why: r.why }; break; }
      if (r.json.open) { await open(String(r.json.open)); }
      if (r.json.done) { run.ended = { by: 'person', why: r.json.why }; break; }
      message = String(r.json.message || '').trim();
      if (!message) { run.ended = { by: 'persona-empty' }; break; }
    }
  }
  save();

  // ---------- the checker ----------
  const allTrace = await frame.evaluate(() => window.TapAgent.ag.trace);
  const pageOf = async (name) => { await open(name); const { s } = await screenNow(); await shot('check-' + name); return s; };
  // the open board's IR as data (nodes, queries with reads and SQL, edges, params)
  const irOf = async (name) => {
    await open(name);
    return frame.evaluate(() => {
      const ir = window.TapApp.st.ir;
      if (!ir) return null;
      const nodes = {}; Object.keys(ir.nodes).forEach((k) => { const n = ir.nodes[k]; nodes[k] = { id: n.id, kind: n.kind, parent: n.parent, title: n.title, attrs: n.attrs, children: n.children, query: n.query, src: n.src, rules: (n.rules || []).length, marks: (n.marks || []).length, fns: Object.keys(n.fns || {}) }; });
      const queries = {}; Object.keys(ir.queries).forEach((k) => { const q = ir.queries[k]; queries[k] = { id: q.id, sql: q.sql, args: q.args, reads: q.reads, params: q.params, src: q.src }; });
      return JSON.parse(JSON.stringify({ board: ir.board, nodes, queries, edges: ir.edges, order: ir.order, params: ir.params, values: ir.values }));
    });
  };
  run.after = { boards: boardsNow(), handlers: handlersNow() };
  const mod = await import(path.join(HERE, 'checks', NAME + '.mjs'));
  try {
    run.checks = await mod.default({ store: STORE, call: (a, b) => call(STORE, a, b), sql: (q, a) => sql(STORE, q, a), doc: (p) => doc(STORE, p), docs: (p) => docs(STORE, p), slop, page: pageOf, ir: irOf, trace: allTrace, run, sc, before: run.before, after: run.after, sleep, replies: run.turns.map((t) => t.reply).join('\n') });
  } catch (e) { run.checks = [{ check: 'checker ran', ok: false, detail: 'CHECKER ERROR: ' + e.message }]; }
  log('checks', run.checks.map((c) => (c.ok ? '✓ ' : '✗ ') + c.check).join(' | '));
  save();

  // ---------- debrief, metrics, judge ----------
  if (!o.reference) {
    const d = await exchange('(This is the developer of Tap, not the person.) Before we stop, no tools please: what did you wish you had known about Tap\'s workspace API, its DSL or its docs? Name concrete things that cost you a call or that you got wrong first.', { mode: 'read' });
    run.debrief = d.reply || d.error;
  }
  const tools = run.turns.flatMap((t) => t.trace.filter((x) => x.kind === 'tool'));
  run.metrics = {
    turns: run.turns.length, toolCalls: tools.length, toolErrors: tools.filter((x) => x.error).length,
    plans: run.turns.reduce((n, t) => n + t.plans.length, 0), agentSeconds: Math.round(run.turns.reduce((n, t) => n + t.ms, 0) / 1000),
    checksPassed: run.checks.filter((c) => c.ok).length, checks: run.checks.length, pageErrors: run.pageErrors.length,
  };
  if (!o.reference && !o['no-judge']) {
    log('judging');
    const j = judge(run, sc, persona, RUN);
    run.judgeModel = 'codex ' + JUDGE_MODEL + ' ' + JUDGE_EFFORT;
    run.judge = j.judge || { error: j.error, why: j.why };
    run.tokens.judge = j.tokens;
  }
} finally {
  run.endedAt = new Date().toISOString();
  save();
  fs.writeFileSync(path.join(RUN, 'transcript.md'), [`# ${NAME} (${o.batch})`, `persona ${sc.persona}, mode ${sc.mode}, store ${STORE}`, '', transcriptOf(run), '', '## Checks',
    ...(run.checks || []).map((c) => `- ${c.ok ? 'PASS' : 'FAIL'} ${c.check}: ${c.detail || ''}`), '', '## Debrief', run.debrief || '', '', '## Judge', '```json', JSON.stringify(run.judge || null, null, 2), '```', '', '## Metrics', JSON.stringify(run.metrics || {})].join('\n'));
  await ctx.close();
  await browser.close();
}
log('done', JSON.stringify(run.metrics), run.judge && run.judge.goal ? `judge goal ${run.judge.goal} api ${run.judge.api}` : '');
