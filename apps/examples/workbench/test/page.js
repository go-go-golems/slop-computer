/* The frame and the ready tiles in the real page: tiles by mouse and by API, layouts, the palette, the editor, and the
   agent tile with a scripted model. No model is needed. After a copy, change only what names a tile or a step.
     node test/page.js [a word of a test's name …]
   Needs slop (SLOP_BIN), Chrome, and Playwright in NODE_PATH. */
const http = require('http'), path = require('path'), assert = require('assert/strict');
const { chromium } = require('playwright-core'), { start } = require('./server');
const wait = ms => new Promise(r => setTimeout(r, ms)), words = process.argv.slice(2);

/* The scripted model. The first word of the message says what it does; when the page asks for the answer, all but "dumb" give it. */
const textOf = m => Array.isArray(m.content) ? m.content.map(x => x.text || '').join('') : String(m.content), seen = [];
const model = http.createServer((q, r) => {
  let body = ''; q.on('data', d => body += d); q.on('end', async () => {
    const j = JSON.parse(body), users = j.messages.filter(m => m.role === 'user').map(textOf), rounds = j.messages.filter(m => m.role === 'tool').length; seen.push({ model: j.model, users });
    const way = users.map(t => (/^(work|circle|mute|dumb|table)\b/.exec(t) || [])[1]).filter(Boolean).at(-1), closing = users.some(t => /^You stopped without an answer/.test(t));
    const say = (k, t) => t.split(/(?= )/).map(w => ({ delta: { [k]: w } })), end = why => [{ delta: {}, finish_reason: why }];
    const call = code => [{ delta: { tool_calls: [{ index: 0, id: 'c' + seen.length, type: 'function', function: { name: 'run_js', arguments: JSON.stringify({ code }) } }] } }, ...end('tool_calls')];
    const out = closing && way !== 'dumb' ? [...say('content', 'You are right: here it is.'), ...end('stop')]
      : way === 'circle' ? call(['return bench.steps().count()', 'return bench.steps().ids()'][rounds % 2])
      : way === 'mute' || way === 'dumb' ? [...say('reasoning_content', 'let me think and think'), ...end('length')]
      : way === 'table' ? [...say('content', 'Two **facts** and <img src=x onerror=alert(1)>:\n\n| step | check |\n| --- | --- |\n| db | backup |'), ...end('stop')]
      : way === 'work' && !rounds ? [...say('reasoning_content', 'first I look at it'), ...say('content', 'Looking at it.'), ...call('return bench.params.set({ replicas: 5 })')]
      : way === 'work' ? [...say('reasoning_content', 'now I know'), ...say('content', 'It has **5** replicas.'), ...end('stop')] : [...say('content', `I am ${j.model}.`), ...end('stop')];
    r.setHeader('content-type', 'text/event-stream');
    for (const c of out) { r.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, ...c }] })}\n\n`); await wait(20); }
    r.end(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [], usage: { prompt_tokens: 9, completion_tokens: 9, total_tokens: 18 } })}\n\ndata: [DONE]\n\n`);
  });
});

const tab = (f, id) => f.locator(`.tab[data-tab=${id}]`), layout = f => f.evaluate(() => PAGE.st.layout.tree), shown = f => f.evaluate(() => [...document.querySelectorAll('.stack')].map(s => [...s.querySelectorAll('.tab')].map(t => t.dataset.tab)));
/* what the page shows is what the API says */
const stacks = t => !t ? [] : t.t === 'stack' ? [t.tabs] : t.kids.flatMap(stacks);
const agree = async f => assert.deepEqual(await shown(f), stacks(await layout(f)));
async function drag(p, from, to, at) {
  const a = await from.boundingBox(), b = await to.boundingBox();
  await p.mouse.move(a.x + 30, a.y + a.height / 2); await p.mouse.down(); await p.mouse.move(a.x + 45, a.y + 30, { steps: 3 });
  await p.mouse.move(b.x + b.width * at[0], b.y + b.height * at[1], { steps: 8 }); await p.mouse.up();
}
const send = async (f, text) => { await f.locator('.ain').fill(text); await f.locator('.ain').press('Enter'); };
const idle = f => f.waitForFunction(() => !PAGE.busy, null, { timeout: 15000 }), log = f => f.evaluate(() => PAGE.log.map(m => m.me ? 'me' : m.note ? 'note' : m.think != null ? 'think' : m.code != null ? 'code' : m.bad ? 'bad' : 'say'));

/* Stands between the page and slop's agent: TEST.fail opens fail, TEST.models changes the list, TEST.pass(event) false loses
   an event. slop locks window.claude, so this runs before slop does and leaves the lock open. */
async function between({ p, site }) {
  await p.addInitScript(() => { const def = Object.defineProperty; Object.defineProperty = (o, k, d) => def(o, k, o === window && k === 'claude' ? { ...d, configurable: true } : d); });
  await p.reload(); const f = await site.frame(p);
  await f.evaluate(() => {
    const real = window.claude; window.TEST = { opened: [], lost: 0 };
    const over = (o, more) => new Proxy({}, { get: (_, k) => { if (k in more) return more[k]; const v = o[k]; return typeof v === 'function' ? v.bind(o) : v; } });
    Object.defineProperty(window, 'claude', { configurable: true, value: over(real, { use: async (name, ...a) => {
      const agent = await real.use(name, ...a); if (name !== 'agent' || !agent) return agent;
      return over(agent, {
        limits: async () => { const l = await agent.limits(); return TEST.models ? { ...l, models: TEST.models(l.models) } : l; },
        open: async (key, o) => { TEST.opened.push(o); if (TEST.fail) { TEST.fail--; throw Object.assign(new Error('not now'), { code: 'unavailable' }); } const s = await agent.open(key, o); return over(s, { on: fn => s.on(ev => { if (!TEST.pass || TEST.pass(ev)) fn(ev); else TEST.lost++; }) }); },
      });
    } }) });
  });
  return f;
}

const tests = {
  'drag a tab to an edge, to the middle, to the window': async ({ p, f }) => {
    await drag(p, tab(f, 'params'), f.locator('.stack:has([data-tab=editor]) .body'), [0.1, 0.5]); await agree(f);
    assert.deepEqual((await shown(f))[0], ['params']);
    await drag(p, tab(f, 'params'), f.locator('.stack:has([data-tab=steps]) .body'), [0.5, 0.5]); await agree(f);
    assert.ok((await shown(f)).some(s => s.join() === 'steps,params'));
    await drag(p, tab(f, 'docs'), f.locator('.dock'), [0.5, 0.995]); await agree(f);
    assert.deepEqual((await shown(f)).at(-1), ['docs']);
  },
  'resize by mouse and by keyboard': async ({ p, f }) => {
    const before = (await layout(f)).sizes, box = await f.locator('.split.row > .splitter').first().boundingBox();
    await p.mouse.move(box.x + 3, box.y + 200); await p.mouse.down(); await p.mouse.move(box.x + 153, box.y + 200, { steps: 5 }); await p.mouse.up();
    const after = (await layout(f)).sizes; assert.ok(after[0] > before[0] && after[1] < before[1], `${before} → ${after}`);
    await f.locator('.split.row > .splitter').first().press('ArrowLeft'); assert.ok((await layout(f)).sizes[0] < after[0]);
  },
  'maximize, Escape, close, add': async ({ p, f }) => {
    const before = await layout(f); await tab(f, 'steps').dblclick(); assert.deepEqual(await shown(f), [['steps']]); assert.deepEqual(await layout(f), before);
    await p.keyboard.press('Escape'); await agree(f);
    for (const id of ['editor', 'console', 'steps', 'params', 'docs', 'agent']) { await tab(f, id).hover(); await tab(f, id).locator('.x').click(); }
    assert.equal(await layout(f), null); assert.match(await f.locator('.dock').innerText(), /No tiles open/);
    await f.getByRole('button', { name: 'Add a tile' }).click(); await f.locator('.mi', { hasText: 'Steps' }).click(); await agree(f); assert.deepEqual(await shown(f), [['steps']]);
    await f.getByRole('button', { name: 'Add a tile here' }).click(); await f.locator('.mi', { hasText: 'Docs' }).click(); await agree(f); assert.deepEqual(await shown(f), [['steps', 'docs']]);
  },
  'a tile keeps its state when the agent moves it': async ({ f }) => {
    await f.locator('.ain').fill('half a mess'); await tab(f, 'docs').click(); await f.evaluate(() => { document.querySelector('[data-tile=docs]').scrollTop = 300; }); await f.locator('.ain').focus();
    const text = await f.evaluate(() => PAGE.evaluate("return bench.layout.set(l => l.row('docs', 'steps'))")); await agree(f);
    assert.match(text, /agent tile stays open/); assert.equal(await f.locator('.ain').inputValue(), 'half a mess');
    assert.equal(await f.evaluate(() => document.querySelector('[data-tile=docs]').scrollTop), 300); assert.ok(await f.evaluate(() => document.activeElement.className === 'ain'));
  },
  'the palette, a saved layout, and the next visit': async ({ p, f, site }) => {
    await f.locator('.ain').focus(); await p.keyboard.press('ControlOrMeta+k'); await f.locator('.palette input').fill('lay rev'); await p.keyboard.press('Enter'); await agree(f);
    assert.deepEqual(await shown(f), [['steps', 'editor'], ['agent'], ['params']]);
    await tab(f, 'params').hover(); await tab(f, 'params').locator('.x').click();
    await f.getByRole('button', { name: 'Layout' }).click(); await f.locator('.mi', { hasText: 'Save this layout' }).click(); await f.locator('.dialog input').fill('Friday view'); await p.keyboard.press('Enter');
    await f.waitForFunction(() => PAGE.st.layouts['friday-view']); const left = await shown(f);
    await p.reload(); f = await site.frame(p); assert.deepEqual(await shown(f), left);
    await f.evaluate(() => PAGE.evaluate("return bench.layout.use('learn')")); assert.match(await f.evaluate(() => PAGE.evaluate("return bench.layout.use('friday-view')")), /open: \[steps, editor, agent\]/); await agree(f);
    assert.match(await f.evaluate(() => PAGE.evaluate("return bench.layout.use('fridayview')")), /Did you mean friday-view/);
  },
  'a narrow window is one stack, and the layout stays': async ({ p, f }) => {
    const before = await layout(f); await p.setViewportSize({ width: 420, height: 800 }); await f.waitForSelector('.stack.narrow');
    await tab(f, 'steps').click(); assert.match(await f.locator('.body').innerText(), /dump/); assert.deepEqual(await layout(f), before);
    await p.setViewportSize({ width: 1500, height: 900 }); await f.waitForSelector('.split'); await agree(f);
  },
  'the editor runs as I type, and shows a problem and an edit': async ({ p, f }) => {
    await f.locator('.CodeMirror').click(); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type("return plan('x').steps(step('one').runs('a'))"); await f.waitForFunction(() => PAGE.st.ir.plan === 'x');
    assert.match(await f.locator('.status').innerText(), /^1 step$/);
    await p.keyboard.type('.nope()'); await f.waitForFunction(() => PAGE.st.problem); assert.match(await f.locator('[data-tile=editor] .problem').innerText(), /nope/); assert.match(await f.locator('.status').innerText(), /1 problem/);
    await f.evaluate(() => PAGE.evaluate("bench.files.edit('plan.js', '.nope()', ''); return bench.run()")); assert.doesNotMatch(await f.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), /nope/);
  },
  'a slider that a person moved still follows the API': async ({ f }) => {
    const slider = f.locator('[data-tile=params] input[type=range]'); await slider.focus(); await slider.press('ArrowRight'); assert.equal(await f.evaluate(() => PAGE.st.ir.params.replicas), 4);
    await f.evaluate(() => PAGE.evaluate('return bench.params.set({ replicas: 8 })')); assert.equal(await slider.inputValue(), '8');
  },
  'a shortcut with Alt works on a Mac keyboard': async ({ f }) => {
    await f.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '®', code: 'KeyR', altKey: true, bubbles: true }))); await f.waitForFunction(() => PAGE.st.done.length === 5, null, { timeout: 5000 });
  },
  'the console prints what the agent would get': async ({ p, f }) => {
    await f.locator('.cin').fill('return bench.steps().count()'); await p.keyboard.press('Enter'); await f.waitForSelector('.cout pre'); assert.match(await f.locator('.cout').innerText(), /result: 5/);
    await f.locator('.cin').press('ArrowUp'); assert.equal(await f.locator('.cin').inputValue(), 'return bench.steps().count()');
  },
  'agent: thinking, text and code in their order': async ({ f }) => {
    await send(f, 'work'); await idle(f); assert.deepEqual(await log(f), ['me', 'think', 'say', 'code', 'think', 'say']);
    assert.equal(await f.locator('.amsg.bot strong').last().innerText(), '5'); assert.match(await f.locator('.ecard.ok pre').last().textContent(), /now:/); assert.equal(await f.evaluate(() => PAGE.st.ir.params.replicas), 5);
  },
  'agent: Markdown, and nothing that a model writes becomes HTML': async ({ f }) => {
    await send(f, 'table'); await idle(f); assert.equal(await f.locator('.bub table td').first().innerText(), 'db'); assert.equal(await f.locator('.bub img').count(), 0);
  },
  'agent: going round in circles ends in an answer': async ({ f }) => {
    await send(f, 'circle'); await idle(f); const l = await log(f); assert.deepEqual(l.slice(-2), ['note', 'say']); assert.ok(l.filter(x => x === 'code').length <= 7, l.join());
    await send(f, 'hello'); await idle(f); assert.deepEqual((await log(f)).slice(-2), ['me', 'say']);
  },
  'agent: no answer is asked for once, and then said': async ({ f }) => {
    await send(f, 'mute'); await idle(f); assert.deepEqual((await log(f)).slice(-2), ['note', 'say']);
    await f.getByRole('button', { name: 'New chat' }).click(); await f.waitForFunction(() => !PAGE.log.length); await send(f, 'dumb'); await idle(f); assert.equal((await log(f)).at(-1), 'bad'); assert.match(await f.locator('.alog').innerText(), /gave no answer/);
  },
  'agent: asks before it runs code, until the switch says otherwise': async ({ f }) => {
    const sw = f.locator('.switch', { hasText: 'Run without asking' }); await sw.click(); await send(f, 'work'); await f.getByRole('button', { name: 'Skip' }).waitFor(); await wait(200); assert.equal(await f.evaluate(() => PAGE.st.ir.params.replicas), 3);
    await sw.click(); await idle(f); assert.equal(await f.evaluate(() => PAGE.st.ir.params.replicas), 5); assert.equal((await log(f)).at(-1), 'say');
  },
  'agent: another model knows the chat so far': async ({ f }) => {
    await send(f, 'hello, my name is Kim'); await idle(f); await f.locator('.mpick').click(); await f.locator('.mi', { hasText: 'Second' }).click(); await send(f, 'who am I'); await idle(f);
    const last = seen.filter(s => s.model === 'second').at(-1); assert.ok(last, 'the second model got no message'); assert.match(last.users.join('\n'), /Earlier in this chat:[\s\S]*my name is Kim/);
  },
  'agent: a model that does not open leaves no dead chat': async page => {
    const f = await between(page); const to = async name => { await f.locator('.mpick').click(); await f.locator('.mi', { hasText: name }).last().click(); };
    await to('main'); await send(f, 'hello'); await idle(f); await to('Second'); await f.evaluate(() => { TEST.fail = 1; }); await send(f, 'are you there'); await idle(f); assert.equal((await log(f)).at(-1), 'bad');
    await to('main'); await send(f, 'and you'); await idle(f); assert.match(await f.locator('.amsg.bot').last().innerText(), /I am main\./);
  },
  'agent: a tier that shares its model with another one can be chosen': async page => {
    const f = await between(page); await f.evaluate(() => { TEST.models = m => m.slice(0, 2).map((x, i) => ({ ...x, tier: ['quick', 'default'][i] })); });
    await send(f, 'hello'); await idle(f); await f.locator('.mpick').click(); await f.locator('.mi', { hasText: 'Complex' }).click(); await send(f, 'again'); await idle(f);
    assert.deepEqual(await f.evaluate(() => TEST.opened.map(o => o.modelTier)), ['default', 'complex']);
  },
  'agent: an answer whose events were lost is shown in full': async page => {
    const f = await between(page); await f.evaluate(() => { let n = 0; TEST.pass = ev => !/^ChatText/.test(ev.name) || ++n < 3; }); await send(f, 'hello'); await idle(f);
    assert.equal((await f.locator('.amsg.bot .bub').allInnerTexts()).join('|').trim(), 'I am main.'); assert.ok(await f.evaluate(() => TEST.lost > 0), 'no event was lost, so this shows nothing');
    /* the first text arrives, and the second one without its end */
    await f.evaluate(() => { let ended = 0, n = 0; TEST.lost = 0; TEST.pass = ev => !/^ChatText/.test(ev.name) || (/Finished$/.test(ev.name) ? !ended++ : !ended || ++n < 5); }); await send(f, 'work'); await idle(f);
    assert.deepEqual((await f.locator('.amsg.bot .bub').allInnerTexts()).slice(1).map(t => t.trim()), ['Looking at it.', 'It has 5 replicas.']); assert.ok(await f.evaluate(() => TEST.lost > 0));
  },
};

(async () => {
  await new Promise(r => model.listen(0, '127.0.0.1', r));
  const names = Object.keys(tests).filter(n => !words.length || words.some(w => n.includes(w))); let b, site, bad = 0;
  try {
    site = await start({ app: path.join(__dirname, '..'), url: `http://127.0.0.1:${model.address().port}/v1`, models: [{ id: 'main' }, { id: 'second', name: 'Second' }] });
    b = await chromium.launch({ channel: 'chrome', headless: true });
    const one = async name => {
      const page = await site.open(b), wrong = []; page.p.on('pageerror', e => wrong.push(e.message)); page.p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) wrong.push(m.text()); });
      try { await tests[name]({ ...page, site }); assert.deepEqual(wrong, []); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 14).join('\n     ')}`); } finally { await page.cx.close(); }
    };
    const rest = names.slice(); await Promise.all([1, 2, 3, 4].map(async () => { while (rest.length) await one(rest.shift()); }));
  } finally { if (b) await b.close(); if (site) await site.stop(); model.close(); }
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
