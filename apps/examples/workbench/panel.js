/* The parts of a workbench page that do not depend on what it is about: controls for parameters, and ready tiles for
   the agent, the console, the parameters and the documentation. A tile is { title, create(element), draw?(element) }. */
(function (root) {
'use strict';
const { checkParam } = root.Workbench;
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const button = (text, onclick, quiet) => el('button', { className: 'do' + (quiet ? ' quiet' : ''), type: 'button', textContent: text, onclick });

/* a control for a param.* definition: the Params tile and bench.ask() use the same ones */
function control(name, p, value, onchange) {
  const label = p.label || name;
  if (p.type === 'select') { const s = el('select', { ariaLabel: label, onchange: () => onchange(p.options[s.selectedIndex]) }, ...p.options.map(o => el('option', { textContent: o, selected: o === value }))); return el('label', { className: 'line' }, label, s); }
  const i = el('input', { ariaLabel: label, type: { slider: 'range', toggle: 'checkbox', text: 'text' }[p.type] });
  if (p.type === 'slider') Object.assign(i, { min: p.min, max: p.max, step: p.step });
  if (p.type === 'toggle') i.checked = value; else i.value = value;
  const out = el('output', { textContent: p.type === 'slider' ? value : '' });
  i.oninput = () => { const v = p.type === 'slider' ? Number(i.value) : p.type === 'toggle' ? i.checked : i.value; if (p.type === 'slider') out.textContent = v; onchange(v); };
  return el('label', { className: 'line' }, label, i, out);
}

/* defs() and values() are read at each draw; set({ name: value }) is a member of the bench */
const paramsTile = ({ defs, values, set }) => ({ title: 'Params', create() {}, draw(t) {
  if (t.contains(document.activeElement)) return;
  t.replaceChildren(...Object.entries(defs()).map(([k, p]) => control(k, p, values()[k], v => set({ [k]: v }))));
} });

const docsTile = bench => ({ title: 'Docs', create(t) {
  for (const path of bench.records.keys()) { const d = bench.help(path); t.append(el('div', {}, el('code', { textContent: d.use }), el('div', { className: 'mute', textContent: d.text }), d.example ? el('pre', { textContent: d.example }) : null)); }
} });

const consoleTile = (evaluate, first) => ({ title: 'Console', create(t) {
  const area = el('textarea', { rows: 2, value: first, ariaLabel: 'Code' }), out = el('pre', { textContent: 'The result appears here.' });
  t.append(area, el('div', { className: 'line' }, button('Run code', async () => { out.textContent = await evaluate(area.value); }, true)), out);
} });

/* The agent: a session, the log, and its tile. system() is the prompt, read once when the session opens; context()
   goes with each message. ask(question, fields) shows a card and resolves with { name: value }, or null for "skip".
   Stop is not a skip: it rejects the question and stops the code that asked. */
function createAgent({ bench, scope, system, context, placeholder }) {
  const log = [];                                   // { me } | { code, out } | { say, bad }
  let session = null, busy = null, asking = null, draw = () => {};
  const tool = bench.tool({ scope, stop: () => { if (busy) { busy.why = 'Stopped: the agent repeated the same call without a new result.'; busy.abort(); } } });
  const runTool = { ...tool, execute: async (input, { signal } = {}) => {
    const card = { code: input.code, out: null }; log.push(card); draw();
    const stop = AbortSignal.any([signal, busy && busy.signal].filter(Boolean));      // a timeout, or the Stop button
    stop.addEventListener('abort', () => { if (asking) asking.fail(new Error('Stopped.')); }, { once: true });
    try { return card.out = await tool.execute(input, { signal: stop }); } catch (e) { card.out = 'error: ' + e.message; throw e; } finally { draw(); }
  } };
  const ask = (question, fields) => new Promise((yes, no) => {
    const end = fn => v => { asking = null; draw(); fn(v); };
    asking = { question, fields, done: end(yes), fail: end(no) }; draw();
  });
  async function send(text) {
    if (!text.trim() || busy) return;
    log.push({ me: text }); const answer = { say: '' }; busy = new AbortController(); tool.reset(); draw();
    try {
      const agent = await claude.use('agent');
      if (!agent) throw new Error('The agent is not available here.');
      session = session || await agent.open('bench:' + Date.now().toString(36), { system: system(), tools: [runTool], toolTimeout: 1800000 });
      const r = await session.send(text, { context: 'The page now:\n' + context(), signal: busy.signal });
      answer.say = r.text || 'The agent gave no answer.';
    } catch (e) {
      answer.say = busy.signal.aborted ? busy.why || 'Stopped.' : e.message; answer.bad = true;
    }
    log.push(answer); busy = null; draw();
  }
  function askCard(a) {
    if (a.card) return a.card;                      // made once, so that a half-given answer survives a redraw
    const v = {};
    for (const [k, p] of Object.entries(a.fields)) v[k] = p.default;
    return a.card = el('div', { className: 'card' }, el('b', { textContent: a.question }),
      ...Object.entries(a.fields).map(([k, p]) => control(k, p, v[k], x => { v[k] = checkParam(k, p, x); })),
      el('div', { className: 'line' }, button('Answer', () => a.done(v)), button('Skip', () => a.done(null), true)));
  }
  const entry = m => m.me ? el('div', { className: 'msg me', textContent: m.me }) : m.code != null
    ? el('details', { className: 'card' }, el('summary', { textContent: (m.out === null ? 'running: ' : '') + m.code.split('\n')[0] }), el('pre', { textContent: m.code }), m.out === null ? null : el('pre', { textContent: m.out }))
    : el('div', { className: 'msg' + (m.bad ? ' bad' : ''), textContent: m.say });
  const tile = { title: 'Agent', create(t) {
    const list = el('div', { className: 'log' }), area = el('textarea', { rows: 2, placeholder, ariaLabel: 'Message' });
    const go = button('Send', () => { const v = area.value; area.value = ''; send(v); }), stop = button('Stop', () => busy && busy.abort(), true);
    const may = el('input', { type: 'checkbox', checked: true, onchange: () => { bench.readOnly = !may.checked; } });
    t.append(list, area, el('div', { className: 'line' }, el('label', { className: 'line grow' }, may, 'May change things'), stop, go));
    draw = () => {
      go.disabled = !!busy; stop.hidden = !busy;
      list.replaceChildren(...log.map(entry), ...(asking ? [askCard(asking)] : busy ? [el('div', { className: 'mute', textContent: 'Working…' })] : []));
      list.scrollTop = list.scrollHeight;
    };
    draw();
  } };
  return { tile, ask, log, get busy() { return !!busy; }, get asking() { return asking; } };
}

root.Panel = { el, button, control, paramsTile, docsTile, consoleTile, createAgent };
})(globalThis);
