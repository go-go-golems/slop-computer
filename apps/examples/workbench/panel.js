/* Ready tiles that do not depend on what the page is about: a code editor, controls for parameters, the documentation,
   a console and the agent. A tile is { title, icon?, desc?, fill?, create(element), draw?(element), resize?(element) }. */
(function (root) {
'use strict';
const { checkParam } = root.Workbench, { h, button, icon, menu, codeBlock, yamlBlock, markdown, store } = root.UI, { toggle } = root.Shell;

/* ---- Controls: the Params tile and bench.ask() use the same ones. The element has set(value), which does not call onchange. ---- */
function control(name, p, value, onchange) {
  const label = p.label || name, text = h('span', { class: 'pl' }, label);
  const row = (tag, ...kids) => h(tag, { class: 'prow' }, text, ...kids);
  if (p.type === 'select') {
    const s = h('select', { 'aria-label': label, onchange: () => onchange(p.options[s.selectedIndex]) }, p.options.map(o => h('option', null, String(o)))), el = row('label', s);
    el.set = v => { s.selectedIndex = p.options.indexOf(v); }; el.set(value); return el;
  }
  if (p.type === 'toggle') { const t = toggle('', value, onchange), el = row('label', t); t.querySelector('input').setAttribute('aria-label', label); el.set = v => { t.querySelector('input').checked = v; }; return el; }
  if (p.type === 'slider') {
    const out = h('output'), i = h('input', { type: 'range', min: p.min, max: p.max, step: p.step, 'aria-label': label, oninput: () => { out.textContent = i.value; onchange(Number(i.value)); } });
    const el = row('label', h('span', { class: 'prange' }, i, out)); el.set = v => { i.value = v; out.textContent = v; }; el.set(value); return el;
  }
  const i = h('input', { type: 'text', 'aria-label': label, oninput: () => onchange(i.value) }), el = row('label', i);
  el.set = v => { if (i.value !== v) i.value = v; }; el.set(value); return el;
}

/* defs() and values() are read at each draw; set({ name: value }) is a member of the bench */
const paramsTile = ({ defs, values, set }) => {
  let made = null, rows = {};
  return { title: 'Params', icon: 'sliders', desc: 'Controls for the declared parameters', create() {}, draw(t) {
    const now = defs(), key = JSON.stringify(now);
    if (key !== made) {
      made = key; rows = {}; for (const [k, p] of Object.entries(now)) rows[k] = control(k, p, values()[k], v => set({ [k]: v }));
      t.replaceChildren(Object.keys(rows).length ? h('div', { class: 'pform' }, Object.values(rows)) : h('p', { class: 'muted' }, 'Nothing here can be set.'));
    }
    for (const [k, el] of Object.entries(rows)) el.set(values()[k]);
  } };
};

/* ---- The editor. text() is the text of now; write(text) gets each change; problem() is a text or null. ---- */
const editorTile = ({ title, text, write, problem = () => null, mode = 'javascript' }) => ({ title, icon: 'code', desc: 'The text, with colours', fill: true, create(t) {
  const host = h('div', { class: 'cmhost' }), bad = h('div', { class: 'problem', role: 'status' }), CM = root.CodeMirror; t.append(host, bad);
  let get, put;
  if (CM) {
    const cm = CM(host, { value: text(), mode, lineNumbers: true, matchBrackets: true, autoCloseBrackets: true, indentUnit: 2, tabSize: 2, extraKeys: { Tab: c => c.somethingSelected() ? c.indentSelection('add') : c.replaceSelection('  ', 'end') } });
    cm.getInputField().setAttribute('aria-label', title);
    cm.on('change', (c, e) => { if (e.origin !== 'setValue') write(c.getValue()); });
    get = () => cm.getValue(); put = v => { const at = cm.getCursor(), { left, top } = cm.getScrollInfo(); cm.setValue(v); cm.setCursor(at, null, { scroll: false }); cm.scrollTo(left, top); };
    t.fit = () => cm.refresh();
  } else {
    const area = h('textarea', { class: 'code', spellcheck: 'false', 'aria-label': title, oninput: () => write(area.value) });
    host.append(area); get = () => area.value; put = v => { area.value = v; }; put(text());
  }
  t.sync = () => { if (get() !== text()) put(text()); bad.textContent = problem() || ''; bad.hidden = !problem(); };
}, draw: t => t.sync(), resize: t => t.fit && t.fit() });

/* ---- The documentation, from the records of the bench, and searchable ---- */
const docsTile = bench => ({ title: 'Docs', icon: 'book', desc: 'Every name of the API', create(t) {
  const find = h('input', { type: 'search', class: 'search', placeholder: 'Search the API', 'aria-label': 'Search the API', oninput: () => draw() }), list = h('div', { class: 'docs' });
  const draw = () => list.replaceChildren(...[...bench.records.keys()].map(k => bench.help(k)).filter(d => `${d.use} ${d.text}`.toLowerCase().includes(find.value.toLowerCase()))
    .map(d => h('section', null, h('h3', null, h('code', null, d.use)), h('p', null, d.text), d.example ? codeBlock(d.example) : null)));
  t.append(find, list); draw();
} });

/* ---- The console: evaluate(code) resolves with the same text that the agent gets ---- */
const consoleTile = (evaluate, first) => ({ title: 'Console', icon: 'terminal', desc: 'Run code against the API', fill: true, create(t) {
  const out = h('div', { class: 'cout', role: 'log' }), old = []; let at = 0;
  const area = h('textarea', { class: 'cin', rows: 1, 'aria-label': 'Code', spellcheck: 'false', placeholder: 'Enter runs, Shift+Enter adds a line, ↑ brings back' });
  const fit = () => { area.style.height = 'auto'; area.style.height = Math.min(area.scrollHeight, 160) + 'px'; };
  async function run() {
    const code = area.value.trim(); if (!code) return;
    old.push(code); at = old.length; area.value = ''; fit();
    const res = h('div', { class: 'cl result' }, 'Running…'); out.append(h('div', { class: 'cl in' }, h('span', { class: 'ct' }, code)), res); out.scrollTop = out.scrollHeight;
    const text = await evaluate(code), bad = /^error/.test(text);
    res.replaceWith(yamlBlock(text, bad ? 'bad' : '')); out.scrollTop = out.scrollHeight;
  }
  area.addEventListener('input', fit);
  area.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); run(); }
    else if (e.key === 'ArrowUp' && !area.value.slice(0, area.selectionStart).includes('\n') && at > 0) { e.preventDefault(); area.value = old[--at]; fit(); }
    else if (e.key === 'ArrowDown' && !area.value.slice(area.selectionEnd).includes('\n') && at < old.length) { e.preventDefault(); area.value = old[++at] || ''; fit(); }
  });
  area.value = first || '';
  t.append(h('div', { class: 'tbar' }, h('span', { class: 'muted small' }, 'The same API as the agent'), h('span', { class: 'grow' }), button('Clear', () => out.replaceChildren(), 'sm')), out, h('div', { class: 'crow' }, h('span', { class: 'pr' }, '›'), area, button('Run code', run, 'sm')));
} });

/* ---- The agent: a session, the log, and its tile ----
   system() is the prompt, read once when a session opens; context() goes with each message. ask(question, fields) shows a
   card and resolves with { name: value }, or null for "skip". Stop is not a skip: it rejects the question and stops the
   code that asked. log holds what is on the screen, in the order it came:
     { me } | { think } | { say, bad?, model? } | { code, out, ok } | { note } */
const TIERS = { quick: 'Quick', default: 'Balanced', complex: 'Complex' };
const refOf = m => m.provider + '/' + m.id, nameOf = m => m.name || m.id, levelsOf = m => m && m.reasoning !== false && Array.isArray(m.thinkingLevels) ? m.thinkingLevels : [];
const WHY = {
  cancelled: 'Stopped.', permission_denied: 'Your account has no model access for this page. An admin can turn it on.', quota_exceeded: 'Your model budget is used up. An admin can raise it.', budget_exceeded: 'Your model budget is used up. An admin can raise it.',
  prompt_too_large: 'The message is too long. Shorten it.', session_expired: 'This page has expired. Reload it to go on.', revoked: 'This page has expired. Reload it to go on.', unavailable: 'The server or its model is not answering. Try again in a moment.',
};
WHY.not_granted = WHY.not_declared = WHY.permission_denied;

function createAgent({ bench, scope, system, context, placeholder, hello = {} }) {
  const log = [], saved = store.get('agent', {}), folds = new WeakMap(), bodies = new WeakMap();
  let model = saved.model || 'default', level = saved.level || '', free = saved.free !== false, models = [], blocked = null;
  let session = null, key = '', busy = null, stopped = null, closing = false, run = null, asking = null, draw = () => {}, head = () => {};
  const keep = () => store.set('agent', { model, level, free });

  /* ---- its tool ---- */
  const tool = bench.tool({ scope, stop: () => { if (busy) { stopped = 'it repeated calls that gave nothing new'; busy.abort(); } } });
  const runTool = { ...tool, execute: async (input, { signal } = {}) => {
    const card = { code: String(input.code || ''), out: null }; for (const m of log) m.live = false; log.push(card); draw();
    const stop = AbortSignal.any([signal, busy && busy.signal].filter(Boolean));      // a timeout, or the Stop button
    stop.addEventListener('abort', () => { if (asking) asking.fail(new Error('Stopped.')); if (card.go) card.go(false); }, { once: true });
    try {
      if (closing) throw new Error('Not run. Answer in words now, without a call.');
      if (!free) { const yes = await new Promise(done => { card.go = v => { card.go = null; done(v); }; draw(); }); if (!yes) throw new Error(stop.aborted ? 'Not run: the message was stopped.' : 'Not run: the person skipped this call. Say what it was for, and what you know without it.'); }
      card.running = true; draw();
      card.out = await tool.execute(input, { signal: stop }); card.ok = !/^error/.test(card.out); return card.out;
    } catch (e) { card.out = 'error: ' + e.message; card.ok = false; throw e; } finally { card.running = false; draw(); }
  } };
  const ask = (question, fields) => new Promise((yes, no) => {
    const end = fn => v => { asking = null; draw(); fn(v); };
    asking = { question, fields, done: end(yes), fail: end(no) }; draw(true);
  });

  /* ---- its session ---- */
  /* the server lists a model once, with the first tier it serves: with one model that has a tier, that one serves all */
  const entryOf = c => { if (!TIERS[c]) return models.find(m => refOf(m) === c); const t = models.filter(m => m.tier); return t.find(m => m.tier === c || m.tier === 'all') || (t.length === 1 ? t[0] : undefined); };
  /* A model may be gone from this server. A tier never is: when it shares its model with another tier, only the list lacks it. */
  const choice = () => TIERS[model] || !models.length || entryOf(model) ? model : 'default';
  const levelNow = () => levelsOf(entryOf(choice())).includes(level) ? level : '';
  async function connect() {
    const agent = root.claude && root.claude.use ? await root.claude.use('agent').catch(() => null) : null;
    const lim = agent && agent.limits ? await agent.limits().catch(() => null) : null;
    models = lim && lim.models || [];
    blocked = !agent ? 'The agent is not available here: sign in, or ask an admin to turn on model use for this page.' : lim && lim.allowed === false ? WHY.permission_denied
      : lim && lim.remaining != null && lim.remaining <= 0 ? WHY.budget_exceeded : lim && lim.available === false ? 'This server has no model, so the agent is off.' : null;
    head(); draw();
    if (blocked) throw new Error(blocked);
    return agent;
  }
  async function open() {
    const use = choice(), lv = levelNow(), want = use + ':' + lv;
    if (session && key === want) return { s: session, fresh: false };
    const agent = await connect(), e = entryOf(use);
    if (session) { session.close(); session = null; key = ''; }      // now: if open() fails, the closed one must not be used again
    const ref = TIERS[use] ? (lv && e && e.tier !== 'all' ? refOf(e) : '') : use;
    session = await agent.open('bench:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), { title: document.title, system: system(), modelTier: TIERS[use] ? use : 'default', model: ref ? ref + (lv ? ':' + lv : '') : undefined, tools: [runTool], toolTimeout: 1800000 });
    session.on(heard); key = want;
    return { s: session, fresh: true };
  }
  /* what was said so far, newest kept, for a new session: another model does not know the chat on the screen */
  function earlier() {
    const out = []; let n = 0;
    for (const m of log.slice().reverse()) {
      const line = m.me ? 'Person: ' + m.me : m.say && !m.bad ? 'You: ' + m.say : m.code != null ? `You ran: ${m.code.slice(0, 300)} → ${String(m.out).replace(/\s+/g, ' ').slice(0, 300)}` : '';
      if (!line) continue;
      if ((n += line.length) > 8000) break; out.unshift(line);
    }
    return out.join('\n');
  }
  /* Text and thinking arrive in parts, each with its own id: started, patches, finished. A patch changes only its own
     element, so the log is not drawn again for every word. */
  function heard(ev) {
    const p = ev.payload; if (!busy || !p) return;
    if (ev.name === 'ChatRunStarted') { run = { id: p.messageId, model: p.model }; return; }
    const kind = /^Chat(Text|Reasoning)(Segment|Patch)/.exec(ev.name);
    if (!kind || !run || !String(p.messageId).startsWith(run.id)) return;         // a stopped run can still send a little
    const k = kind[1] === 'Text' ? 'say' : 'think', done = /Finished$/.test(ev.name), text = done ? p.content || p.text || '' : p.text || '';
    let m = log.find(x => x.seg === p.messageId && x.live) || (done ? log.findLast(x => x.seg === p.messageId && x[k] != null) : undefined);
    const fresh = !m;
    if (fresh) { if (!text.trim()) return; m = { [k]: '', seg: p.messageId, live: true }; log.push(m); }
    m[k] = done ? text || m[k] : p.mode && !/APPEND|UNSPECIFIED/.test(p.mode) ? text : m[k] + text;
    const body = bodies.get(m);
    if (fresh || done || !body) { m.live = !done; draw(); return; }
    const end = atEnd(), low = body.scrollHeight - body.scrollTop - body.clientHeight < 30;
    body.replaceChildren(markdown(m[k]));
    if (low) body.scrollTop = body.scrollHeight;
    if (end) list.scrollTop = list.scrollHeight;
  }
  async function send(text) {
    if (!text.trim() || busy) return;
    const before = earlier(), from = log.length + 1;
    log.push({ me: text }); busy = new AbortController(); stopped = null; closing = false; run = null; tool.reset(); draw(true);
    const last = () => log.slice(from).filter(m => m.think == null && !m.note).at(-1), answered = () => { const m = last(); return !!(m && m.say && /\S/.test(m.say)); };
    /* The log can lack a part of the answer: events are lost while the connection is down. r.text has it all, or only the
       last round when the provider gives every round the same id. So: is a paragraph of it missing? Then show it in full. */
    const bare = t => t.replace(/\s+/g, '');
    const say = async (s, words, extra) => {
      run = null;
      try {
        const r = await s.send(words, { context: extra, signal: busy.signal }), got = log.filter(m => m.say && m.seg && run && m.seg.startsWith(run.id));
        const all = bare(r.text || ''), shown = got.map(m => bare(m.say)).join('\n');
        if ((r.text || '').split(/\n\s*\n/).some(t => !shown.includes(bare(t)))) { for (const m of got) if (all.includes(bare(m.say))) log.splice(log.indexOf(m), 1); log.push({ say: r.text }); }
        return r;
      } catch (e) { if (stopped && !closing) return {}; throw e; }
    };
    try {
      const { s, fresh } = await open();
      const r = await say(s, text, 'The page now:\n' + context() + (fresh && before ? `\n\nEarlier in this chat:\n${before}` : ''));
      if (r.truncated) log.push({ say: 'The agent used all its calls for this message. Write "go on" for the rest.', bad: true });
      else if (!answered()) {
        /* It went round in circles, or used up its length while thinking. Without this the person sees no answer and no error. */
        const why = stopped || 'it stopped without an answer';
        closing = true; busy = new AbortController(); log.push({ note: `The page asked the agent for its answer, because ${why}.` }); draw();
        await say(s, 'You stopped without an answer to my last message. Answer it now in two or three sentences, with what you found or changed, and what is missing. Make no more calls, and do not think it over again.', '');
        if (!answered()) log.push({ say: `The agent gave no answer: ${why}. Say what to do differently.`, bad: true });
      }
    } catch (e) {
      log.push({ say: busy.signal.aborted ? 'Stopped.' : WHY[e.code] || e.message, bad: true });
      if (/^session_/.test(e.code || '')) { session = null; key = ''; }
    }
    for (const m of log) m.live = false;
    if (run && run.model && last()) last().model = run.model;
    busy = null; draw();
  }
  async function clear() {
    if (busy) return;
    const old = session; log.length = 0; session = null; key = ''; draw(true);
    if (old) try { await old.delete(); } catch (e) { console.warn('the old chat stays on the server:', e.code || e.message); }
  }

  /* ---- its tile ---- */
  let list = null; const atEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  const bodyOf = (m, text, cls) => { const b = h('div', { class: cls }, markdown(text)); bodies.set(m, b); return b; };
  /* a card stays as the person left it when the log is drawn again */
  const card = (m, cls, badge, line, open, ...kids) => { const d = h('details', { class: 'ecard ' + cls, open: folds.has(m) ? folds.get(m) : open }, h('summary', { onclick: () => folds.set(m, !d.open) }, h('span', { class: 'eb' }, badge), h('code', null, line)), ...kids); return d; };
  function entry(m) {
    if (m.me) return h('div', { class: 'amsg user' }, h('div', { class: 'bub' }, m.me));
    if (m.note) return h('div', { class: 'amodel' }, m.note);
    if (m.think != null) return card(m, 'think' + (m.live ? ' live' : ''), m.live ? 'thinking' : 'thought', m.live ? '' : m.think.replace(/[*`#\s]+/g, ' ').trim().slice(0, 90), !!m.live, bodyOf(m, m.think, 'tbody'));
    if (m.code != null) {
      const st = m.out === null ? 'run' : m.ok ? 'ok' : 'bad';
      return card(m, st, m.go ? 'waiting' : st === 'run' ? 'running' : st === 'ok' ? 'code' : 'error', m.code.split('\n')[0].slice(0, 90), !!m.go, codeBlock(m.code), m.out === null ? null : yamlBlock(m.out),
        m.go ? h('div', { class: 'arow' }, h('span', null, 'Run this code?'), h('span', { class: 'grow' }), button('Skip', () => m.go(false), 'sm'), button('Run', () => m.go(true), 'sm primary')) : null);
    }
    return h('div', { class: 'amsg bot' }, m.bad ? h('div', { class: 'problem' }, m.say) : bodyOf(m, m.say, 'bub'), m.model ? h('div', { class: 'amodel' }, m.model) : null);
  }
  function question(a) {
    if (a.card) return a.card;                      // made once, so that a half-given answer survives a redraw
    const v = {}; for (const [k, p] of Object.entries(a.fields)) v[k] = p.default;
    return a.card = h('div', { class: 'askcard' }, h('b', null, a.question), h('div', { class: 'pform' }, Object.entries(a.fields).map(([k, p]) => control(k, p, v[k], x => { v[k] = checkParam(k, p, x); }))),
      h('div', { class: 'arow' }, h('span', { class: 'grow' }), button('Skip', () => a.done(null), 'sm'), button('Answer', () => a.done(v), 'sm primary')));
  }
  function pick(anchor) {
    const by = {}, choose = v => () => { model = v; keep(); head(); }; for (const m of models) (by[m.provider] = by[m.provider] || []).push(m);
    menu(anchor, [{ group: 'Chosen by the server' }, ...Object.keys(TIERS).map(t => ({ label: TIERS[t], desc: entryOf(t) ? nameOf(entryOf(t)) : '', check: choice() === t, onClick: choose(t) })),
      ...Object.keys(by).sort().flatMap(g => [{ group: g }, ...by[g].map(m => ({ label: nameOf(m), desc: [m.images ? 'reads images' : 'text only', levelsOf(m).length ? 'thinking' : 'no thinking'].join(' · '), check: choice() === refOf(m), onClick: choose(refOf(m)) }))])], { search: 'Filter models', width: 330 });
  }
  const tile = { title: 'Agent', icon: 'spark', desc: 'Ask for an answer or a change', fill: true, create(t) {
    t.classList.add('agent');
    const which = h('button', { class: 'btn sm mpick', type: 'button', 'aria-haspopup': 'menu', onclick: () => pick(which) });
    const levels = h('select', { class: 'mlevel', 'aria-label': 'Thinking level', title: 'How much the model thinks before it answers. Auto is the default of the server.', onchange: e => { level = e.target.value; keep(); } });
    const area = h('textarea', { class: 'ain', rows: 2, placeholder, 'aria-label': 'Message to the agent' }), go = button('Send', () => submit(), 'primary'), stop = button('Stop', () => busy && busy.abort());
    const submit = () => { if (busy || !area.value.trim()) return; const v = area.value; area.value = ''; send(v); };
    area.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
    const fresh = button('New chat', clear, 'sm');
    list = h('div', { class: 'alog', role: 'log', 'aria-live': 'polite' });
    t.append(h('div', { class: 'tbar' }, which, levels,
      toggle('Run without asking', free, on => { free = on; keep(); if (on) for (const m of log) if (m.go) m.go(true); }, 'On: the agent runs its code at once. Off: it asks before each call. Works while the agent is busy, too.'), h('span', { class: 'grow' }), fresh), list,
      h('div', { class: 'acomp' }, area, h('div', { class: 'arow' }, toggle('May change things', !bench.readOnly, on => { bench.readOnly = !on; }, 'Off: the agent can read everything and change nothing.'), h('span', { class: 'grow' }), stop, go)));
    head = () => {
      const c = choice(), e = entryOf(c), ls = levelsOf(e);
      which.textContent = (TIERS[c] ? TIERS[c] + (e && e.tier !== 'all' ? ' · ' + nameOf(e) : '') : e ? nameOf(e) : c.split('/').pop()) + ' ▾'; which.title = 'Model: ' + (e ? refOf(e) : c);
      levels.hidden = !ls.length; levels.replaceChildren(...['', ...ls].map(l => h('option', { value: l, selected: l === levelNow() }, 'Thinking: ' + (l || 'auto'))));
    };
    const start = () => blocked ? h('div', { class: 'empty' }, h('p', null, blocked)) : h('div', { class: 'ahello' }, hello.title ? h('h3', null, hello.title) : null, hello.text ? h('p', null, hello.text) : null, h('div', { class: 'chips' }, (hello.examples || []).map(x => h('button', { class: 'chipbtn', type: 'button', onclick: () => send(x) }, x))));
    draw = toEnd => {
      const top = list.scrollTop, end = toEnd === true || atEnd();
      go.disabled = !!busy; stop.hidden = !busy; fresh.disabled = !!busy || !log.length;
      list.replaceChildren(...(log.length ? log.map(entry) : [start()]), ...(asking ? [question(asking)] : busy && !log.some(m => m.live || m.running || m.go) ? [h('div', { class: 'bub thinking' }, 'Working…')] : []));
      list.scrollTop = !log.length ? 0 : end ? list.scrollHeight : top;
    };
    head(); draw(); connect().catch(() => {});
  } };
  root.addEventListener('pagehide', () => { if (session) session.close(); });
  return { tile, ask, log, send, get busy() { return !!busy; }, get asking() { return asking; } };
}

root.Panel = { control, editorTile, paramsTile, docsTile, consoleTile, createAgent };
})(globalThis);
