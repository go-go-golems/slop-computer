/* Runs the scenarios in the real page, on a private slop server that it starts and stops.
     node test/agent.js --prove                     every checker accepts its good and rejects its bad solution; no model
     MODEL_URL=http://127.0.0.1:8080/v1 MODEL_ID=<id> node test/agent.js --runs 3 --out runs/a [scenario …]
   --person        a second model writes up to 3 more messages as the person of the scenario. It needs PERSON_URL
                   and PERSON_ID; do not use the model that is tested.
   --app <folder>  tests that copy of the page: a version before a change.   --limit <s> per message (180)
   Needs slop (SLOP_BIN), Chrome, and Playwright in NODE_PATH. Writes <out>/results.json and one transcript per run. */
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const { chromium } = require('playwright-core');
const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf('--' + n); if (i < 0) return false; args.splice(i, 1); return true; };
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args.splice(i, 2)[1]; };
const prove = flag('prove'), withPerson = flag('person'), runs = +opt('runs', 1), out = opt('out', ''), limit = opt('limit', 180) * 1000;
const app = path.resolve(opt('app', path.join(__dirname, '..'))), env = process.env, slop = env.SLOP_BIN || 'slop', port = +(env.PORT || 18351);
const list = require('./scenarios').filter(s => !args.length || args.includes(s.id));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-')), wait = ms => new Promise(r => setTimeout(r, ms));
/* An example in the prompt or in the docs that is also the solution of a scenario tells the model the answer, and the round measures nothing. */
const bare = t => t.replace(/[\\'"`\s]/g, ''), sources = fs.readdirSync(app).filter(f => f.endsWith('.js')).map(f => bare(fs.readFileSync(path.join(app, f), 'utf8'))).join('|');
const given = s => s.good[0].split(/;|\n|\breturn\b/).map(bare).filter(c => c.length > 24 && sources.includes(c));
const failed = checks => Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k).join('; ');

let served = null;                      // set as soon as it runs, so that a failed setup stops it too
async function server() {
  const model = { id: env.MODEL_ID || 'none', name: env.MODEL_ID || 'none', input: ['text'], reasoning: true, contextWindow: +(env.MODEL_CONTEXT || 32768), maxTokens: 8192, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  fs.mkdirSync(dir + '/pi');
  fs.writeFileSync(dir + '/pi/models.json', JSON.stringify({ providers: { local: { baseUrl: env.MODEL_URL, api: 'openai-completions', apiKey: 'unused', models: [model] } } }));
  fs.writeFileSync(dir + '/pi/settings.json', JSON.stringify({ defaultProvider: 'local', defaultModel: model.id }));
  fs.writeFileSync(dir + '/server.yaml', JSON.stringify({ listen: `127.0.0.1:${port}`, data: dir + '/data', admin_emails: ['admin@example.com'], ...(env.MODEL_URL ? { llm: 'pi', pi: { agent_dir: dir + '/pi', local_providers: true } } : { llm: 'fake' }) }));
  const log = fs.openSync(dir + '/serve.log', 'w'), s = served = spawn(slop, ['serve', '--local', '--config', dir + '/server.yaml'], { stdio: ['ignore', log, log] });
  for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch { if (i > 100 || s.exitCode !== null) throw new Error(fs.readFileSync(dir + '/serve.log', 'utf8')); await wait(100); } }
  const e = { ...env, SLOP_SERVER: `http://slop.localhost:${port}`, SLOP_CREDENTIALS: dir + '/cred.json' }, cli = (...a) => execFileSync(slop, a, { env: e, stdio: 'pipe' });
  cli('auth', 'login', '--local', 'admin@example.com', '--server', e.SLOP_SERVER);
  cli('store', 'new', 'bench', '--type', 'workbench'); cli('push', app, '--store', 'bench');
  cli('policy', 'set', 'bench', 'sample', '@member', 'on'); cli('mount', 'set', JSON.parse(cli('server', 'hosts', '-o', 'json')).live[0], '/bench', 'bench');
}
/* A new browser context per run, so nothing carries over. */
async function open(b) {
  const cx = await b.newContext({ viewport: { width: 1500, height: 900 } }), p = await cx.newPage();
  await p.goto(`http://apps.localhost:${port}/_site/login?return=/bench`);
  const mail = p.locator('input[type=email], input[name=email], input[type=text]').first(); await mail.fill('admin@example.com'); await mail.press('Enter');
  for (let i = 0; i < 200; i++) { for (const f of p.frames()) if (await f.evaluate(() => !!window.PAGE).catch(() => false)) return { cx, p, f }; await wait(100); }
  throw new Error('the page did not start');
}
/* What the person sees: the visible text of the tiles, not the code of the agent's calls. */
const screen = f => f.evaluate(() => [...document.querySelectorAll('.stack')].map(s => `[${s.querySelector('[aria-selected=true]').textContent}]\n` + [...s.querySelectorAll('.tile textarea.code')].map(a => a.value).join('') + s.querySelector('.tile').innerText).join('\n\n').slice(0, 6000));
async function person(s, talk, view) {
  const ask = `You play a person who uses a web page with an assistant. ${s.person}\nWrite one or two plain sentences as that person would. You never see code. Judge only by what the assistant says and what the page shows.\n\nThe conversation:\n${talk}\n\nThe page now:\n${view}\n\nReply with JSON only: {"say": "your next message"} or {"done": true, "why": "satisfied, or what is still wrong"}`;
  const r = await fetch(env.PERSON_URL + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${env.PERSON_KEY || 'unused'}` }, body: JSON.stringify({ model: env.PERSON_ID, messages: [{ role: 'user', content: ask }] }) });
  if (!r.ok) throw new Error(`the person's model answered ${r.status}`);
  const text = (await r.json()).choices[0].message.content.trim();
  try { return JSON.parse(text.match(/\{[^{}]*\}/)[0]); } catch { return { say: text }; }        // prose is a message too, not an error
}
async function once(b, s, n, solution) {
  const { cx, p, f } = await open(b);
  try {
    const code = c => f.evaluate(c => PAGE.evaluate(c), c);
    if (s.setup) { const r = await code(s.setup); if (/^error/.test(r)) throw new Error(`setup: ${r}`); }
    const before = await f.evaluate(() => PAGE.snapshot());
    const judge = (answer, asked) => f.evaluate(([check, before, answer, asked]) => new Function('st', 'before', 'answer', 'asked', check)(PAGE.st, before, answer, asked), [s.check, before, answer, asked]);
    if (solution) { const r = solution[0] && await code(solution[0]); if (/^error/.test(r)) throw new Error(`${s.id}: the solution made by hand fails: ${r}`); return { checks: await judge(solution[1], 0) }; }
    const t0 = Date.now(), talk = []; let say = s.say[(n - 1) % s.say.length], asked = 0, late = false, end = null;
    for (let turn = 0; turn < (withPerson && s.person ? 4 : 1); turn++) {
      await f.locator('[data-tile=agent] textarea').fill(say); await f.getByRole('button', { name: 'Send' }).click();
      const t1 = Date.now(); await f.waitForFunction(() => PAGE.busy);
      while (await f.evaluate(() => PAGE.busy)) {
        const q = await f.evaluate(() => PAGE.asking && { question: PAGE.asking.question, types: Object.entries(PAGE.asking.fields).map(([k, p]) => [k, p.type]) });
        if (q) { asked++; talk.push(`The page asked: ${q.question}`); await f.evaluate(v => PAGE.asking.done(v), s.reply ? Object.fromEntries(q.types.map(([k, t]) => [k, t === 'slider' ? s.reply.number : t === 'toggle' ? true : s.reply.text])) : null); }
        if (Date.now() - t1 > limit) { late = true; await f.getByRole('button', { name: 'Stop' }).click().catch(() => {}); }
        await wait(300);
      }
      const answer = await f.evaluate(() => PAGE.log[PAGE.log.length - 1]);
      talk.push(`Person: ${say}`, `Assistant: ${answer.say}`);
      if (late || answer.bad || !withPerson || !s.person || turn === 3) break;
      end = await person(s, talk.join('\n'), await screen(f)); if (end.done || !end.say) break; say = end.say;
    }
    const log = await f.evaluate(() => PAGE.log.map(m => ({ ...m }))), calls = log.filter(m => m.code != null), answers = log.filter(m => m.say != null && !m.bad).map(m => m.say).join('\n');
    const checks = { answered: !late && !!answers, ...await judge(answers, asked) };
    return { checks, seconds: Math.round((Date.now() - t0) / 1000), late, asked, turns: log.filter(m => m.me).length, calls: calls.length, failed: calls.filter(c => /^error/.test(c.out || '')).length, person: end, log, screen: await screen(f) };
  } finally { await cx.close(); }
}
/* Every example of the documentation runs, one after the other in one page. A question to the person is skipped. */
async function examples(b) {
  const { cx, f } = await open(b);
  try {
    return await f.evaluate(async () => {
      const wrong = [], skip = setInterval(() => PAGE.asking && PAGE.asking.done(null), 50);
      for (const name of PAGE.bench.records.keys()) {
        const code = PAGE.bench.help(name).example, text = code ? await PAGE.evaluate(code) : '';
        if (/^error/.test(text)) wrong.push(`${name}: ${text}`);
      }
      clearInterval(skip); return wrong;
    });
  } finally { await cx.close(); }
}
/* The Stop button while the code of a call waits for the person: the rest of the code must not run. The scripted model
   calls the tool. The rest is a solution that is known to change the page. */
async function stops(b) {
  const { cx, f } = await open(b);
  try {
    if (!await f.evaluate(() => PAGE.bench.records.has('ask'))) return 'not tested: there is no ask()';
    const look = () => f.evaluate(() => JSON.stringify(PAGE.snapshot())), before = await look(), changes = list.map(s => s.good[0]).find(c => c && !given({ good: [c] }).length);
    if (!changes) return 'not tested: no good solution has code';
    await f.locator('[data-tile=agent] textarea').fill('/tool run_js ' + JSON.stringify({ code: `await ${await f.evaluate(() => PAGE.bench.name)}.ask('Go on?', ['Yes', 'No']); ${changes}` }));
    await f.getByRole('button', { name: 'Send' }).click(); await f.waitForFunction(() => PAGE.asking, null, { timeout: 10000 });
    await f.getByRole('button', { name: 'Stop' }).click(); await f.waitForFunction(() => !PAGE.busy, null, { timeout: 10000 }); await wait(300);
    if (await f.evaluate(() => !!PAGE.asking)) return 'the question is still open';
    if (await look() !== before) return 'the code went on and changed the page';
    return /^result|^error/.test(await f.evaluate(() => PAGE.evaluate('return 1'))) ? '' : 'the page is stuck';
  } finally { await cx.close(); }
}
const transcript = (s, r) => `# ${s.id}: ${s.about}\n\nChecks failed: ${failed(r.checks) || 'none'}. ${r.calls} calls, ${r.failed} failed, ${r.seconds} s.\n\n`
  + r.log.map(m => m.me ? `**Person:** ${m.me}\n` : m.code != null ? `\`\`\`js\n${m.code}\n\`\`\`\n\`\`\`yaml\n${m.out}\n\`\`\`\n` : `**Agent:** ${m.say}\n`).join('\n') + `\n## The screen at the end\n\n\`\`\`text\n${r.screen}\n\`\`\`\n` + (r.person ? `\nThe person at the end: ${JSON.stringify(r.person)}\n` : '');

(async () => {
  if (!prove && !env.MODEL_URL) throw new Error('set MODEL_URL and MODEL_ID, or use --prove');
  if (withPerson && !env.PERSON_URL) throw new Error('--person needs PERSON_URL and PERSON_ID');
  if (out) fs.mkdirSync(out, { recursive: true });
  let b, bad = 0; const results = [];
  try {
    await server(); b = await chromium.launch({ channel: 'chrome', headless: true });
    if (prove) await Promise.all([examples(b).then(w => { if (w.length) bad++; console.log(`${w.length ? 'FAIL' : 'ok  '} the examples of the documentation run${w.map(x => '\n     ' + x).join('')}`); }), stops(b).then(w => { const no = w && !w.startsWith('not tested'); if (no) bad++; console.log(`${no ? 'FAIL' : 'ok  '} Stop while a question is open${w ? ': ' + w : ''}`); }), ...list.map(async x => {
      const g = failed((await once(b, x, 1, x.good)).checks), w = failed((await once(b, x, 1, x.bad)).checks);
      const no = g || !w || given(x).length; if (no) bad++;
      console.log(`${no ? 'FAIL' : 'ok  '} ${x.id}: good fails [${g}], bad fails [${w}]${given(x).length ? `, and the page gives the solution away: ${given(x)}` : ''}`);
    })]);
    else for (let n = 1; n <= runs; n++) for (const x of list) {
      let r; try { r = await once(b, x, n); } catch (e) { console.log(`harness ${x.id} #${n}: ${e.message.split('\n')[0]} (not counted: run it again)`); if (!b.isConnected()) throw e; continue; }
      results.push({ id: x.id, run: n, ...r });
      if (out) { fs.writeFileSync(out + '/results.json', JSON.stringify(results, null, 1)); fs.writeFileSync(`${out}/${x.id}-${n}.md`, transcript(x, r)); }
      console.log(`${failed(r.checks) ? 'miss' : 'pass'} ${x.id} #${n}: ${r.calls} calls, ${r.failed} failed, ${r.turns} turns, ${r.seconds} s${failed(r.checks) ? ' — ' + failed(r.checks) : ''}`);
    }
  } finally { if (b) await b.close(); if (served) { served.kill(); await new Promise(r => served.exitCode !== null ? r() : served.on('exit', r)); } fs.rmSync(dir, { recursive: true, force: true }); }
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
