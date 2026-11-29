/* The Grove assistant: one tool, eval, over Grove's client library (lab, lib/grove.js), the workbench (wb) and
   the widget DSL (ui), working on the real lab through the lab's actor (SLOP3-027 G3a). Threads per lab.
   On slop the conversation is an agent session (claude.use('agent'), slop help sample-to-agent): one per
   thread, tier and effort, kept on the server, which runs the tool loop; this page runs eval and keeps its
   own record of the steps. Without the agent capability it falls back to sample.
   The assistant writes as the person, with less: it cannot adopt, add directions, change the vocabulary or
   import, and the records it files disclose AI use. Its eval runs in the page (G3b moves it into a sandbox,
   which is what makes these refusals hold against code that goes around the library). */
(function () {
'use strict';
const { h, md, hl, ui } = GroveUI;
const G = GroveLab;
const App = window.GroveApp;
const store = App.store;

const S = { byPreset: {}, settings: store.get('agentSettings', { mode: 'auto', tier: 'default', effort: '' }), busy: false, ctl: null,
  model: undefined, agent: null, sample: null, sessions: new Map(), sys: null, cur: null, off: null, prefill: '' };
const pid = () => (G.S && G.S.store) || '-';
const T = () => {
  if (!S.byPreset[pid()]) {
    const t = S.byPreset[pid()] = { list: store.get('threads.' + pid(), []), active: null };
    if (!t.list.length) t.list.push(newThread());
    t.active = t.list[0].id;
  }
  return S.byPreset[pid()];
};
const newThread = (title = 'New thread') => ({ id: 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), title, turns: [] });
function persist() {
  const t = T(); const keep = t.list.map(x => ({ id: x.id, title: x.title, stopped: x.stopped || undefined, turns: x.turns.slice(-30).map(u => u.role === 'user' ? u : { role: 'agent', text: u.text, note: u.note, steps: (u.steps || []).map(s => ({ code: s.code, result: (s.result || '').slice(0, 3000), error: s.error, ms: s.ms, changed: s.changed })) }) }));
  store.set('threads.' + pid(), keep); store.set('agentSettings', S.settings);
}

// ------------------------------------------------------------------ eval
// The assistant's library: Grove's, over the actor, with the person-only calls refused and every
// record it files disclosing that AI was used. Read-only mode refuses every write.
const PERSON_ONLY = ['adopt', 'direction.add', 'config.set', 'lab.import'];
const WRITES = ['question.put', 'record.add', 'record.correct', 'record.withdraw', 'link.add', 'link.rm', 'apply'].concat(PERSON_ONLY);
const ASSISTANT_TOOL = () => ({ kind: 'model', name: 'the workbench assistant' + (S.settings.tier && S.settings.tier !== 'default' ? ' (' + S.settings.tier + ')' : ''), client: 'Grove workbench', contribution: 'filed from the lab\'s page for its person' });
function agentLab(ro) {
  const refuse = (op, why) => { throw new G.GroveError(`${op} is not for the assistant: ${why}`, op === 'adopt' ? 'file a decision and give the person a link in your answer: [adopt r0012](lab:adopt?q=T6&d=r0012); the page asks them' : 'say what you would do; the person does it in the page'); };
  const check = (op, args) => {
    if (op === 'adopt') refuse('adopt', 'adopting is the person\'s, in this page');
    if (PERSON_ONLY.includes(op)) refuse(op, 'it is for a person');
    if (ro && WRITES.includes(op)) throw new G.GroveError(`read-only mode: ${op} is off`, 'say what you would change instead');
    if (op === 'apply') for (const st of (args && args.ops) || []) check(st && st.op, st && st.args);
    if (op === 'record.add' && args && !args.tools && !args.dry) { args.tools = [ASSISTANT_TOOL()]; args.ai_use = 'used'; }
  };
  const store = {
    call: async (action, args) => {
      if (action === 'adopt') refuse('adopt', 'adopting is the person\'s, in this page');
      if (action !== 'call') throw new G.GroveError(`the assistant calls the lab's operations only (lab.call), not the action '${action}'`);
      args = JSON.parse(JSON.stringify(args || {}));
      check(args.op, args.args);
      const before = G.S && G.S.rev;
      const v = await G.slop.call('call', args);
      if (WRITES.includes(args.op) && !(args.args && args.args.dry)) await G.pull();
      return v === undefined && before ? null : v;
    },
  };
  return GroveLib.create(store);
}
function fmt(v) { return typeof v === 'string' ? v : G.yaml(v).replace(/^\n/, ''); }
async function runEval(code, o = {}) {
  const logs = [];
  const cons = { log: (...a) => logs.push(a.map(fmt).join(' ')), warn: (...a) => logs.push('warn: ' + a.map(fmt).join(' ')), error: (...a) => logs.push('error: ' + a.map(fmt).join(' ')) };
  if (!G.slop) return { text: 'Error: this page is not open on a lab', error: true, ms: 0 };
  const scope = { lab: agentLab(o.readOnly), wb: App.wb({ readOnly: o.readOnly, agent: true }), ui, yaml: G.yaml, console: cons, log: cons.log };
  const names = Object.keys(scope);
  const t0 = performance.now(); let value, error = null;
  try {
    const fn = new Function(...names, '"use strict";\nreturn (async () => {\n' + code + '\n})();\n//# sourceURL=agent-eval.js');
    value = await Promise.race([fn(...names.map(k => scope[k])), new Promise((_, rej) => setTimeout(() => rej(new Error('eval timed out after 25 s')), 25000))]);
  } catch (e) { error = e; }
  const ms = Math.round(performance.now() - t0);
  let text;
  if (error) {
    const m = String(error.stack || '').match(/agent-eval\.js:(\d+)/);
    const line = m ? ` (line ${Math.max(1, +m[1] - 4)})` : '';
    const fix = error.fix || (error.extra && error.extra.fix);
    text = `${error.name && error.name !== 'Error' ? error.name : error.code || 'Error'}: ${error.message}${fix ? `\n  fix: ${fix}` : ''}${line}`;
  } else {
    const v = value === undefined ? '(no value returned: use return)' : fmt(value);
    text = logs.length ? 'logs:\n' + logs.join('\n') + '\n---\n' + v : v;
  }
  if (text.length > 9000) text = text.slice(0, 9000) + `\n… cut (${text.length} chars). Return less: pick fields, slice arrays.`;
  return { text, error: !!error, ms };
}

// ------------------------------------------------------------------ prompt
function instructions() {
  return `You are the assistant inside Grove, a research workbench, open on one lab: a store on slop. A lab is a tree of questions, append-only records of the work on them (question, attempt, result, review, decision), links between questions that each carry a reason, and directions (who pointed the work where). Agents file work from the CLI and MCP; the person you help reads it in this page and decides what is settled. The person sees these views: ${Object.keys(App.VIEWS).join(', ')}.

You have one tool, eval: it runs an async JavaScript function body in the page and returns the value as YAML, plus anything you console.log. Its scope:
- lab: Grove's client library over the lab's actor. Every call returns a promise: await it. The lab is real and shared: what you write, everyone sees, and records are never deleted.
- wb: the workbench: state, views, show, select, layout, dock, highlight, filter, pin and unpin widgets, notes (both kept in this browser), link.
- ui: the widget DSL for wb.pin.

Rules of the lab:
- You act for the person, with less than they may do: you cannot adopt a decision, add directions, change the vocabulary or import. Propose a decision record and give the person a link: [adopt r0012](lab:adopt?q=T6&d=r0012); the page asks them.
- Records you file say AI was used (the workbench assistant). Records are never edited: lab.correct(id, fields) supersedes one.
- A link needs a reason, a result an outcome, a review a target and a verdict, a decision an action and a basis on its own question.
- A refusal says what to do in its fix: read it before you try again.

How to work:
- Look before you change: wb.state(), await lab.find({...}), await lab.node(id), await lab.records({ question, kind }). Keep results small: pick fields, slice arrays, map to short objects.
- After you change the lab, show the person where: wb.select(id), wb.show(view), wb.highlight(ids), or pin a widget with wb.pin(ui.card(…).body(…), { title, anchor }).
- In Ask mode the person approves each eval; in Read-only mode writes are refused: say what you would do instead.
- Answer in a few short paragraphs of Markdown. Name questions and records by id and include lab: links the person can click: [T6](lab:select?id=T6), [r0012](lab:record?id=r0012), [the review](lab:show?view=review), [adopt r0012](lab:adopt?q=T6&d=r0012), [ask](lab:ask?q=…).

${window.GROVE_REFERENCE || ''}`;
}
function context() {
  const L = G.S;
  if (!L) return '[context: no lab is open in this page]';
  const counts = {}; for (const k of L.order) { const st = L.questions[k].state; counts[st] = (counts[st] || 0) + 1; }
  const waiting = L.order.map(k => [k, G.flags(k)]).filter(([, f]) => f.length).map(([k, f]) => `${k} ${f.join(', ')}`);
  const lines = [
    `lab: ${L.store} "${L.config.title || L.store}" at revision ${L.rev}`,
    `you act for: ${L.who.label || L.who.id} (${L.who.kind}, ${L.who.level || 'no level'}; adopt: ${L.who.adopt})`,
    `lab: ${L.order.length} questions (${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}), ${L.records.length} records, ${L.links.length} links, ${Object.keys(L.directions).length} directions, ${L.contributors.length} contributors`,
    `states: ${Object.keys(L.config.states).join(', ')} · settled state: ${L.config.settled}`,
  ];
  if (waiting.length) lines.push('waiting for a person: ' + waiting.slice(0, 10).join('; '));
  const sel = Object.entries(App.sel).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`); if (sel.length) lines.push('selection: ' + sel.join(', '));
  lines.push('visible views: ' + App.visible().join(', '));
  if (App.hl.size) lines.push('highlighted: ' + [...App.hl].join(', '));
  const ev = L.events.slice(-5).map(e => `${G.when(e.at)} ${e.by || '?'}: ${e.text}`); if (ev.length) lines.push('last events:\n  ' + ev.join('\n  '));
  return '[context: the lab and the workbench now]\n' + lines.join('\n') + '\n[/context]';
}
const agentText = t => [...(t.steps || []).map(s => `[eval] ${String(s.code).split('\n')[0].slice(0, 100)} → ${String(s.result || '').replace(/\s+/g, ' ').slice(0, 160)}`), t.text || '(no answer)'].join('\n');
function toTurns(th) {
  const out = [];
  for (const t of th.turns) {
    if (t.role === 'user') out.push({ role: 'user', content: t.text });
    else out.push({ role: 'assistant', content: agentText(t) });
  }
  while (out.length && out[out.length - 1].role === 'assistant') out.pop();
  if (!out.length) return out;
  const last = out.length - 1; out[last] = { role: 'user', content: context() + '\n' + out[last].content };
  out[0] = { role: 'user', content: instructions() + '\n---\n' + out[0].content };
  const merged = []; for (const t of out) { if (merged.length && merged[merged.length - 1].role === t.role) merged[merged.length - 1].content += '\n\n' + t.content; else merged.push(Object.assign({}, t)); }
  return merged;
}
// 'agent' (a session on the server), 'sample' (claude.ai, or a server without agent) or null
async function getModel() {
  if (S.model !== undefined) return S.model;
  const use = window.claude && window.claude.use ? n => window.claude.use(n).catch(() => null) : async () => null;
  try { S.agent = await use('agent'); if (!S.agent) S.sample = await use('sample'); } catch { /* neither */ }
  S.model = S.agent ? 'agent' : S.sample ? 'sample' : null;
  if (S.agent) { try { const lim = await S.agent.limits(); if (lim && lim.available === false) S.off = 'Claude is not available for you here: no model access, or no budget left this month.'; } catch { /* ask on send */ } }
  if (!S.model) S.off = 'Claude is not available in this view, so the agent cannot run. Everything else in the workbench works.';
  render(); return S.model;
}
// claude.ai's codes and slop's (slop help capability-agent, "Errors")
const OFF = { not_granted: 'Claude is not allowed for this page.', sampling_disabled: 'Claude is not available for this account.', not_declared: 'This page no longer asks for Claude.', capability_disabled: 'Claude is unavailable in this view.', tools_unavailable: 'This view cannot run the agent’s tool.', capability_removed: 'This app version cannot run the agent.',
  permission_denied: 'You have no model access on this server; an admin can turn it on.', unavailable: 'This server has no model backend.' };
const NOTE = { cancelled: 'Stopped.', rate_limited: 'Too many requests just now; try again in a little while.', prompt_too_large: 'The conversation is too long. Start a new thread.', refused: 'Claude declined this request.', empty_completion: 'Claude produced no answer; ask for less at a time.',
  run_active: 'An answer is still running in this thread, perhaps in another tab. Wait for it, or stop it there.', quota_exceeded: 'Your model budget for this month is used up.',
  session_expired: 'This page’s view expired: reload the page.', session_not_found: 'This conversation was deleted on the server: start a new thread.' };

// ------------------------------------------------------------------ the eval tool
// Registered once, when a session opens, and run for whichever message is in flight (S.cur).
const evalTool = {
  name: 'eval',
  description: 'Run an async JavaScript function body in the Grove workbench with lab (Grove\'s client library over the real lab: await every call), wb (workbench) and ui (widgets) in scope. Returns the value as YAML plus console.log output. Use return.',
  inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'the body of an async function; return what you want to see' } }, required: ['code'] },
  execute: (input, c) => S.cur ? runStep(S.cur, input, c) : Promise.reject(new Error('no message of this thread is running in this page')),
};
async function runStep(cur, { code }, c = {}) {
  const turn = cur.turn;
  code = String(code || '');
  const step = { code, result: null, running: true, ms: 0, rev: G.S && G.S.rev };
  turn.steps.push(step); render();
  if (S.settings.mode === 'ask') {
    step.asking = true; render();
    const ok = await new Promise(res => {
      step.resolve = res;
      cur.ctl.signal.addEventListener('abort', () => res(false));
      if (c.signal) c.signal.addEventListener('abort', () => res(false));   // the call timed out or the run stopped
    });
    step.asking = false; step.resolve = null;
    if (!ok) { step.running = false; step.error = true; step.result = 'The person declined this step.'; render(); return 'Declined by the person. Ask what they want instead, or explain the change without running it.'; }
  }
  const r = await runEval(code, { readOnly: S.settings.mode === 'read' });
  step.running = false; step.result = r.text; step.error = r.error; step.ms = r.ms; step.changed = !!(G.S && G.S.rev !== step.rev);
  render(); App.refresh();
  return r.text;
}

// ------------------------------------------------------------------ sessions (the agent capability)
function hash(t) { let x = 5381; for (let i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return (x >>> 0).toString(36); }
function fitBytes(t, max) { const enc = new TextEncoder(); while (enc.encode(t).length > max) t = '…' + t.slice(Math.ceil(t.length * 0.1)); return t; }
// One session per thread, tier and effort (fixed when a session opens), and version of the instructions:
// a new version starts a new server conversation, which gets the thread's earlier turns once.
async function session(th) {
  if (!S.sys) { const text = instructions(); S.sys = { text, v: hash(text) }; }
  const key = ['grove', pid(), th.id, S.settings.tier, S.settings.effort || 'auto', S.sys.v].join(':');
  let e = S.sessions.get(key);
  if (e) return e;
  S.sessions.forEach(o => o.s.close()); S.sessions.clear();   // one event stream: the thread being used
  const o = { title: 'Grove · ' + th.title, system: S.sys.text, modelTier: S.settings.tier, toolTimeout: 30 * 60000, tools: [evalTool] };
  if (S.settings.effort) o.effort = S.settings.effort;
  const s = await S.agent.open(key, o);
  e = { s, fresh: s.fresh, primed: false };
  S.sessions.set(key, e);
  return e;
}
async function sendAgent(th, text, cur) {
  const e = await session(th);
  let ctx = context();
  if (th.stopped) ctx = '[the person stopped the previous request; do not continue it]\n' + ctx;
  if (e.fresh && !e.primed) {   // a new session for a thread with history: its earlier turns, once
    const earlier = th.turns.slice(0, -2).map(t => (t.role === 'user' ? 'Person: ' + t.text : 'Agent: ' + agentText(t))).join('\n\n');
    if (earlier) ctx = '[earlier in this thread]\n' + earlier.slice(-20000) + '\n\n' + ctx;
  }
  const r = await e.s.send(text, { context: fitBytes(ctx, 60000), signal: cur.ctl.signal, onText: ({ text: t }) => { cur.turn.text = t; render(); } });
  e.primed = true; th.stopped = false;
  return r;
}
function sendSample(th, cur) {
  const opts = { signal: cur.ctl.signal, modelTier: S.settings.tier, tools: [evalTool], onText: ({ text }) => { cur.turn.text = text; render(); } };
  if (S.settings.effort) opts.effort = S.settings.effort;
  return S.sample(toTurns(th), opts);
}
window.addEventListener('pagehide', () => S.sessions.forEach(o => o.s.close()));

async function send(text) {
  text = String(text || '').trim(); if (!text || S.busy) return;
  const model = await getModel();
  const t = T(); let th = t.list.find(x => x.id === t.active);
  if (!th) { th = newThread(); t.list.push(th); t.active = th.id; }
  if (!model) { S.off = S.off || 'Claude is not available here, so the agent is off. Everything else in the workbench works.'; render(); return; }
  th.turns.push({ role: 'user', text }); if (th.title === 'New thread') th.title = text.slice(0, 36);
  const turn = { role: 'agent', text: '', steps: [], pending: true }; th.turns.push(turn);
  S.busy = true; if (S.composer) S.composer.value = ''; render(); persist();
  const ctl = S.ctl = new AbortController();
  const cur = S.cur = { turn, ctl };
  try {
    const res = model === 'agent' ? await sendAgent(th, text, cur) : await sendSample(th, cur);
    turn.text = res.text || turn.text; if (res.truncated) turn.note = 'The answer hit the round or length limit: ask for less at a time.';
  } catch (e) {
    const code = e && e.code;
    if (code === 'cancelled' && model === 'agent') th.stopped = true;   // the stopped message stays in the conversation
    if (OFF[code]) { S.off = OFF[code]; turn.note = OFF[code]; }
    else turn.note = NOTE[code] || ('Interrupted: ' + (e && (e.message || e.code) || e));
    if (code === 'refused') turn.text = ''; else if (e && e.text) turn.text = e.text;
    if (!turn.text && !turn.steps.length) turn.error = true;
  }
  S.cur = null; turn.pending = false; S.busy = false; S.ctl = null; render(); persist(); App.refresh();
}
// ------------------------------------------------------------------ view
const V = {};
function mount(el) {
  V.threads = h('div', { class: 'threads' });
  const seg = (label, key, opts) => {
    const wrap = h('div', { class: 'seg sm' }, opts.map(([v, l, tip]) => h('button', { class: S.settings[key] === v ? 'on' : null, title: tip, onclick: () => { S.settings[key] = v; persist(); [...wrap.children].forEach((b, i) => b.classList.toggle('on', opts[i][0] === v)); renderMeta(); } }, l)));
    return [h('span', { class: 'l' }, label), wrap];
  };
  V.set = h('div', { class: 'agent-set' },
    seg('Mode', 'mode', [['auto', 'Auto', 'runs each step'], ['ask', 'Ask', 'you approve each step'], ['read', 'Read-only', 'no writes to the lab']]),
    seg('Model', 'tier', [['quick', 'Fast'], ['default', 'Balanced'], ['complex', 'Deep']]),
    seg('Thinking', 'effort', [['', 'Auto'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High']]));
  V.off = h('div', { class: 'agent-off', hidden: true });
  V.log = h('div', { class: 'agent-log' });
  V.ta = S.composer = h('textarea', { placeholder: 'Ask the assistant: “why is T2 disputed?”, “which decisions can I adopt?”, “pin a chart of the open questions”', 'aria-label': 'message to the agent' });
  V.ta.value = S.prefill || '';
  V.ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(V.ta.value); } });
  V.meta = h('span', { class: 'meta' });
  V.send = h('button', { class: 'btn primary sm', onclick: () => S.busy ? S.ctl?.abort() : send(V.ta.value) }, 'Send');
  el.append(h('div', { class: 'agent' }, V.threads, V.set, V.off, V.log, h('div', { class: 'composer' }, V.ta, h('div', { class: 'row' }, V.meta, V.send))));
  getModel();
  render();
  let shown = null;   // the lab whose threads are drawn: draw them again only when it changes
  return { update() { if (G.S && shown !== G.S.store) { shown = G.S.store; render(); } else renderMeta(); } };
}
function renderMeta() {
  if (!V.meta) return;
  V.meta.textContent = 'Enter sends · Shift+Enter for a new line · ' + ({ auto: 'steps run as they come', ask: 'you approve each step', read: 'read-only' }[S.settings.mode]) + (S.model === 'agent' ? ' · kept on the server' : '');
  V.send.textContent = S.busy ? 'Stop' : 'Send'; V.send.classList.toggle('danger', S.busy); V.send.classList.toggle('primary', !S.busy);
  V.send.disabled = !S.busy && !!S.off && S.model === null;
}
function render() {
  if (!V.log) return;
  if (!G.S) { V.log.replaceChildren(h('p', { class: 'empty' }, 'Opening the lab…')); return; }
  const t = T();
  V.threads.replaceChildren(...t.list.map(th => h('div', { class: 'th' + (th.id === t.active ? ' on' : '') },
    h('button', { title: th.title, onclick: () => { t.active = th.id; render(); } }, th.title),
    h('button', { class: 'x', title: 'Close this thread', disabled: S.busy, onclick: () => { t.list = t.list.filter(x => x !== th); if (!t.list.length) t.list.push(newThread()); if (t.active === th.id) t.active = t.list[0].id; persist(); render(); } }, '×'))),
    h('button', { class: 'new', disabled: S.busy, onclick: () => { const n = newThread(); t.list.push(n); t.active = n.id; render(); V.ta.focus(); } }, '+ New'));
  V.off.hidden = !S.off; V.off.replaceChildren(h('b', null, 'The agent is off here.'), S.off || '');
  const th = t.list.find(x => x.id === t.active);
  const items = [];
  if (!th || !th.turns.length) {
    const sug = ['Summarise this lab: what is settled, what is open, and what waits for me', 'Which decisions can I adopt now, and why?', 'What did agents file in the last day?', 'Pin a widget that shows questions by state'];
    items.push(h('div', null, h('p', { class: 'empty', style: { marginBottom: '10px' } }, 'The assistant reads and writes this lab for you (it cannot adopt), drives the workbench and pins widgets. It works through one tool, ', h('b', null, 'eval'), ', with the library in the Reference.'),
      h('div', { class: 'sugg' }, sug.map(s => h('button', { disabled: !!S.off, onclick: () => send(s) }, s)))));
  }
  if (th) th.turns.forEach(u => {
    if (u.role === 'user') { items.push(h('div', { class: 'msg user' }, h('div', { class: 'whohd' }, 'You'), h('div', { class: 'body' }, u.text))); return; }
    const m = h('div', { class: 'msg bot' + (u.error ? ' error' : '') }, h('div', { class: 'whohd' }, 'Agent', u.pending ? h('span', { class: 'thinking' }, u.steps.some(s => s.running) ? 'Working' : 'Thinking') : null));
    (u.steps || []).forEach((s, i) => m.append(stepEl(u, s, i)));
    if (u.text) m.append(h('div', { class: 'answer', html: md(u.text) }));
    if (u.note) m.append(h('div', { class: 'note' }, u.note));
    items.push(m);
  });
  const atBottom = V.log.scrollHeight - V.log.scrollTop - V.log.clientHeight < 40;
  V.log.replaceChildren(...items);
  if (atBottom || S.busy) V.log.scrollTop = V.log.scrollHeight;
  renderMeta();
}
function stepEl(turn, s, i) {
  const cls = 'step' + (s.asking ? ' ask' : s.running ? ' run' : '') + (s.error ? ' err' : '');
  const d = h('details', { class: cls, open: s.asking ? true : null },
    h('summary', null, h('span', { class: 'dot' }), h('span', { class: 'nm' }, 'eval'), h('span', { class: 'first' }, String(s.code).split('\n').find(l => l.trim()) || ''), h('span', { class: 'ms' }, s.asking ? 'waiting for you' : s.running ? '…' : s.ms + ' ms')),
    h('div', { class: 'tb' }, h('pre', { class: 'src', html: hl(s.code) }),
      s.asking ? h('div', { class: 'actions' }, h('button', { class: 'btn primary sm', onclick: () => s.resolve && s.resolve(true) }, 'Run this step'), h('button', { class: 'btn sm', onclick: () => s.resolve && s.resolve(false) }, 'Decline')) : null,
      s.result != null ? h('pre', { class: 'res' + (s.error ? ' bad' : '') }, s.result) : null,
      s.changed ? h('div', { class: 'note' }, 'this step changed the lab (records are never deleted: correct or withdraw to undo)') : null));
  return d;
}

window.GroveAgent = { mount, runEval, prefill(q) { S.prefill = q; if (S.composer) { S.composer.value = q; S.composer.focus(); } }, send, instructions, context, state: S };
})();
