/* ---------- the model: agent sessions and runs (design 6, 7.1, 7.2, 7.8, 7.11) ---------- */
const AG = { agent: null, limits: null, available: false, reason: 'Connecting to the model…', sessions: new Map(), runs: new Map(), MAX_IDLE: 2, budget: { proto: '', runs: 2, kids: 1, idle: 0 } };
const RC = RelayCore;

// Streams per connection: over HTTP/2 or 3 many streams share one connection; over
// HTTP/1.1 each open session holds one of the six connections the browser
// allows per host, and a run whose requests find none free hangs. So on HTTP/1.1
// run fewer chats at once and keep no idle sessions (see trimSessions).
function connectionBudget() {
  const proto = performance.getEntriesByType('navigation')[0]?.nextHopProtocol || '';
  const multiplexed = /^h[23]/.test(proto);
  return { proto, runs: multiplexed ? 6 : 2, kids: multiplexed ? 2 : 1, idle: multiplexed ? 2 : 0 };
}
// A slot for a top-level run; subagents run inside their parent's slot.
const slotWaiters = [];
function runningTop() { return [...AG.runs.values()].filter(r => !r.c.parent && r.slot).length; }
function acquireSlot(run) {
  if (run.c.parent || runningTop() < AG.budget.runs) { run.slot = true; return Promise.resolve(true); }
  return new Promise(res => {
    const w = { run, res };
    slotWaiters.push(w);
    run.ctl.signal.addEventListener('abort', () => { const i = slotWaiters.indexOf(w); if (i >= 0) slotWaiters.splice(i, 1); res(false); }, { once: true });
  });
}
function releaseSlot(run) {
  if (!run.slot) return;
  run.slot = false;
  while (slotWaiters.length && runningTop() < AG.budget.runs) { const w = slotWaiters.shift(); w.run.slot = true; w.res(true); }
}
async function initAgent(agent) {
  AG.agent = agent;
  AG.budget = connectionBudget(); AG.MAX_IDLE = AG.budget.idle;
  if (!agent) { AG.available = false; AG.reason = 'The model is not available for you here (the app has no agent access for this account).'; renderModelStatus(); return; }
  await refreshLimits();
}
async function refreshLimits() {
  if (!AG.agent) return;
  try {
    const l = AG.limits = await AG.agent.limits();
    AG.available = !!(l && l.available && l.allowed !== false && (l.remaining == null || l.remaining > 0));
    AG.reason = !l ? 'The model did not answer.' : !l.available ? 'The server has no model backend.' : l.allowed === false ? 'You have no model access on this server.' : l.remaining != null && l.remaining <= 0 ? 'Your model budget for this month is spent.' : '';
  } catch (e) { AG.available = false; AG.reason = 'Could not reach the model: ' + (e.code || e.message); }
  renderModelStatus();
}
function tierModel(tier) {
  const m = AG.limits?.models?.find(x => x.tier === tier) || AG.limits?.models?.find(x => x.tier === 'all');
  return m ? m.id || m.name : '';
}
// Whether the model behind a chat's tier reads images (limits().models[].images).
// Unknown counts as yes: the server is the judge and says images_unavailable.
function seesImages(c) {
  const m = RelayCore.modelEntry(AG.limits?.models, c?.model || 'balanced');
  return !m || m.images !== false;
}
function renderModelStatus() {
  const el = $('#mdl'); if (!el) return;
  el.classList.toggle('off', !AG.available);
  const rem = AG.limits?.remaining;
  el.textContent = AG.available ? 'model on' + (rem != null ? ' · ' + Math.round(rem).toLocaleString('en-US') + ' left' : '') : 'model off';
  el.title = AG.available ? 'Fast: ' + (tierModel('quick') || '?') + ' · Balanced: ' + (tierModel('default') || '?') + ' · Deep: ' + (tierModel('complex') || '?') : AG.reason;
  emit('model');
}

/* ----- events for the Events tile ----- */
function logEv(c, m, type, data, cat = 'meta', sum = '') {
  c.events.push({ t: (now() - c.t0) / 1000, type, cat, msg: m?.id, data, sum });
  if (c.events.length > 3000) c.events.splice(0, c.events.length - 3000);
  touch(c.id);
}

/* ----- sessions (design 7.1) ----- */
function toolsFor(chatId, isSub) {
  return RC.TOOL_SPECS.filter(spec => !(isSub && spec.name === 'spawn_subagents')).map(spec => ({
    name: spec.name, description: spec.description, inputSchema: spec.inputSchema,
    mode: spec.waitsForPerson ? 'human' : undefined,
    execute: (input, ctx) => {
      const run = AG.runs.get(chatId);
      if (!run) return Promise.reject(new Error('no message of this chat is running in this page'));
      return run.callTool(spec, input || {}, ctx);
    },
  }));
}
const models = () => AG.limits?.models || [];
const chatKey = c => RC.sessionKey(c.id, c.model, RC.fitLevel(models(), c.model, c.level), c.branch || 0);
async function sessionFor(c) {
  const key = chatKey(c);
  const hit = AG.sessions.get(key);
  if (hit) { hit.last = Date.now(); return { s: hit.s, fresh: false }; }
  const pick = RC.openOptions(models(), c.model, c.level);
  if (pick.missing) toast(c.model + ' is no longer offered here: this chat uses Balanced', true);
  const s = await AG.agent.open(key, {
    title: c.title, system: RC.SYSTEM, ...pick.opts,
    maxRounds: 30, toolTimeout: 30 * 60000, tools: toolsFor(c.id, !!c.parent),
  });
  AG.sessions.set(key, { s, chat: c.id, last: Date.now() });
  trimSessions(key);
  return { s, fresh: s.fresh };
}
// Each open session holds a streaming request. On an HTTP/1.1 origin the browser
// allows six connections per host, and streams that hold them all leave no room
// for the requests a run needs, so the run hangs. Closing costs nothing: open()
// with the same key attaches to the same conversation. Keep the sessions of
// running runs and at most MAX_IDLE others, the most recently used.
function closeSession(key) {
  const v = AG.sessions.get(key); if (!v) return;
  try { v.s.close(); } catch {}
  AG.sessions.delete(key);
}
function trimSessions(keep) {
  const busy = new Set([...AG.runs.values()].map(r => r.session).filter(Boolean));
  const idle = [...AG.sessions.entries()].filter(([k, v]) => k !== keep && !busy.has(v.s)).sort((a, b) => b[1].last - a[1].last);
  for (const [k] of idle.slice(AG.MAX_IDLE)) closeSession(k);
}
addEventListener('pagehide', () => { for (const v of AG.sessions.values()) try { v.s.close(); } catch {} });

/* ----- a run: one agent message in flight ----- */
class Run {
  constructor(c, m) {
    this.c = c; this.m = m; this.ctl = new AbortController(); this.t0 = now();
    this.parts = m.branches[m.bi];
    this.after = new Map(); // callId -> number of parts already inserted after its card
    this.waits = new Set(); // pending approvals/forms: resolve(false) on stop
    this.reducer = new RC.RunReducer(this.parts, {
      newPart: p => { p._c = c.id; p.v = 1; p.id ||= uid('p'); touch(c.id); },
      bump: p => { p._c = c.id; bump(p); ST.saveMsgSoon(c, m); },
      log: (type, data, cat, sum) => logEv(c, m, type, data, cat, sum),
      now,
    });
  }
  onEvent(ev) {
    if (this.done) return;
    this.reducer.apply(ev);
  }
  card(callId, spec, input) {
    const t = this.reducer.tool(callId, spec.name);
    if (t && input && t.args === undefined) this.reducer.setInput(t, input);
    if (spec.name === 'run_js' && input?.label) t.label = String(input.label).slice(0, 80);
    return t;
  }
  // Put an object part right after the card of the tool call that made it.
  insertAfter(callId, part) {
    const card = this.reducer.tools.get(callId);
    let i = card ? this.parts.indexOf(card) : -1;
    if (i < 0) i = this.parts.length - 1;
    const n = this.after.get(callId) || 0;
    this.parts.splice(i + 1 + n, 0, part);
    this.after.set(callId, n + 1);
    part._c = this.c.id; part.v = 1; part.id ||= uid('p');
    touch(this.c.id); ST.saveMsgSoon(this.c, this.m);
    return part;
  }
  // Wait for the person: resolves with what the button gives, or with `none` on stop.
  waitFor(p, signal, none = false) {
    return new Promise(res => {
      const done = v => { this.waits.delete(fin); p._resolve = null; signal?.removeEventListener('abort', ab); res(v); };
      const fin = () => done(none);
      const ab = () => done(none);
      p._resolve = v => done(v);
      this.waits.add(fin);
      signal?.addEventListener('abort', ab, { once: true });
      bump(p);
    });
  }
  async callTool(spec, input, ctx) {
    const c = this.c, card = this.card(ctx.callId, spec, input);
    if (c.mode === 'read' && spec.writes) {
      card.state = 'err'; card.output = 'ReadOnlyError: Read-only mode blocks every edit. Switch Mode to Auto or Ask to let it run.'; card.ms = 0; bump(card);
      logEv(c, this.m, 'tool_blocked', { tool: spec.name }, 'error', 'blocked by Read-only');
      return 'error: Read-only mode is on, so this step was not run (it would change the workspace). Tell the person what you would change, or ask them to switch Mode to Auto or Ask.';
    }
    if (c.mode === 'ask' && !spec.interactive) {
      this.reducer.advance(card, 'ask');
      logEv(c, this.m, 'approval_request', { tool: spec.name, callId: ctx.callId }, 'tool', 'waiting for Run this step or Decline');
      const ok = await this.waitFor(card, ctx.signal, false);
      logEv(c, this.m, 'approval_response', { decision: ok ? 'run' : 'decline' }, 'tool', ok ? 'you ran it' : 'you declined');
      if (!ok) { card.state = 'declined'; card.output = '# declined by you · nothing ran'; bump(card); return 'declined: the person declined this step. Do not retry it; ask what they would prefer instead.'; }
    }
    this.reducer.advance(card, 'run'); S.live.add(card);
    const t0 = now();
    try {
      const r = await TOOLS[spec.name](this, input, ctx, card);
      card.ms = now() - t0; card.output = r.output ?? ''; card.state = 'ok';
      return r.result !== undefined ? r.result : r.output;
    } catch (e) {
      card.ms = now() - t0; card.state = 'err'; card.output = 'Error: ' + (e?.message || e);
      throw e;
    } finally { S.live.delete(card); bump(card); ST.saveMsgSoon(c, this.m); }
  }
  stop() {
    this.ctl.abort();
    for (const f of [...this.waits]) f();
  }
}

/* ----- sending ----- */
function sendUser(c, text, starterId, att) {
  if (c.persisted && !c.loaded) {   // its stored messages first (see ST.loadMsgs)
    const a = att ?? c.attach.splice(0);
    ST.loadMsgs(c).then(() => { if (c.loaded) sendUser(c, text, starterId, a); else { c.attach.push(...a); touch(c.id); toast('This chat\'s messages are not available here, so nothing was sent', true); } },
      e => { c.attach.push(...a); touch(c.id); toast('This chat could not be loaded, so nothing was sent: ' + (e.code || e.message), true); });
    return;
  }
  if (c.run) { c.queue.push({ text, starterId, att: att ?? c.attach.splice(0) }); touch(c.id); toast('Queued: it is sent when this reply ends'); return; }
  const st = starterId ? RC.STARTERS.find(s => s.id === starterId) : null;
  if (st?.mode) c.mode = st.mode;
  let ids = att ?? c.attach.splice(0);
  if (st?.attach && !ids.length) { const im = sampleImage(st.attach, c.id); ST.uploadImage(im); ST.saveObj(im); ids = [im.id]; }
  if (!text && !ids.length) return;
  if (!AG.available) { toast(AG.reason || 'The model is not available', true); c.attach.push(...ids); touch(c.id); return; }
  const parts = [];
  if (ids.length) parts.push({ t: 'images', ids, v: 1 });
  if (text) parts.push({ t: 'text', md: text, v: 1 });
  const um = { id: uid('m'), n: c.msgs.length, role: 'user', branches: [parts], bi: 0, status: 'done', created: Date.now() };
  c.msgs.push(um);
  if (c.auto) { c.title = (text || S.objs.get(ids[0])?.title || 'Image').replace(/^\//, '').replace(/\s+/g, ' ').slice(0, 48); c.auto = false; emit('objs'); }
  ST.saveMsg(c, um); ST.saveChat(c);
  touch(c.id);
  startRun(c, { prompt: text, images: ids });
}
function runStarter(c, id) {
  const s = RC.STARTERS.find(x => x.id === id); if (!s) return;
  if (c.auto) { c.title = s.title; c.auto = false; emit('objs'); }
  sendUser(c, s.prompt, id);
}
function runStarterSomewhere(id) {
  const t = S.tabs.get(focusTile()?.active);
  let c = t?.view === 'chat' ? S.objs.get(t.ref) : null;
  if (!c || c.run || c.msgs.length) { c = newChat(); }
  runStarter(c, id);
}

// The earlier transcript of a chat, for seeding a fresh session (design 7.1).
function transcriptBefore(c, m) {
  const out = [];
  for (const x of c.msgs) {
    if (x === m) break;
    const ps = curParts(x);
    const text = ps.filter(p => p.t === 'text').map(p => p.md).join('\n\n');
    const tools = ps.filter(p => p.t === 'tool').map(p => p.name + (p.state && p.state !== 'ok' ? ' (' + p.state + ')' : ''));
    const objects = ps.filter(p => p.t === 'artifact' || p.t === 'doc' || p.t === 'widget' || p.t === 'images').map(p => p.t === 'artifact' ? 'artifact ' + p.aid : p.t === 'doc' ? 'doc ' + p.did : p.t === 'widget' ? 'widget ' + p.wid : 'images ' + p.ids.join(','));
    if (x.role === 'user' && ps.some(p => p.t === 'images')) objects.push('attached ' + ps.filter(p => p.t === 'images').flatMap(p => p.ids).join(','));
    out.push({ role: x.role === 'user' ? 'user' : 'agent', text, tools, objects });
  }
  return out;
}
function workspaceObjects() {
  return [...S.objs.values()].filter(o => o.type !== 'chat').sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
}

// Choice and Retry buttons are disabled while the chat runs; a part is redrawn
// only when its version changes, so bump them whenever a run starts or ends.
function refreshChoices(c) {
  for (const m of c.msgs) for (const b of m.branches) for (const p of b) if ((p.t === 'choices' && p.picked == null) || (p.t === 'fail' && p.retry)) bump(p);
}
async function startRun(c, o) {
  let m = o.msg;
  const images = (o.images || []).map(id => S.objs.get(id)).filter(Boolean);
  if (!m) {
    m = { id: uid('m'), n: c.msgs.length, role: 'agent', branches: [[]], bi: 0, status: 'streaming', prompt: o.prompt || '', images: images.map(i => i.id), model: c.model, agent: c.parent ? 'Subagent' : null, created: Date.now() };
    c.msgs.push(m);
  } else { m.status = 'streaming'; m.model = c.model; }
  const run = new Run(c, m);
  c.run = run; AG.runs.set(c.id, run);
  refreshChoices(c);
  touch(c.id); updateStatus();
  let off = null;
  try {
    if (!c.parent && runningTop() >= AG.budget.runs) {
      const note = { t: 'note', text: 'Waiting: ' + AG.budget.runs + ' chats are already running here (this connection allows no more at once).', v: 1, _c: c.id, id: uid('p') };
      run.parts.push(note);
      logEv(c, m, 'run_queued', { running: runningTop(), protocol: AG.budget.proto }, 'meta', 'waiting for a free slot');
      touch(c.id);
      const ok = await acquireSlot(run);
      run.parts.splice(run.parts.indexOf(note), 1); touch(c.id);
      if (!ok) throw Object.assign(new Error('stopped'), { code: 'cancelled' });
    } else await acquireSlot(run);
    const { s, fresh } = await sessionFor(c);
    run.session = s;
    off = s.on(ev => run.onEvent(ev));
    const sees = seesImages(c);
    let context = RC.buildContext({ mode: c.mode, objects: workspaceObjects(), attached: images,
      extra: images.length && !sees ? 'The model behind this chat cannot see images: the attached images are not in this message. Use analyze_image to read their size, colours and brightness, and say plainly that you cannot see what they depict.' : '' });
    const earlier = transcriptBefore(c, m).filter(t => t.text || t.tools.length);
    // the message being answered is the last user message before m: leave it out of the seed
    if (earlier.length && earlier[earlier.length - 1].role === 'user' && o.prompt && earlier[earlier.length - 1].text === o.prompt) earlier.pop();
    if (fresh && earlier.length) { context = RC.seedContext(earlier, context, 60000); logEv(c, m, 'session_seeded', { messages: earlier.length, bytes: RC.byteLen(context) }, 'meta', 'fresh session · sent ' + earlier.length + ' earlier messages'); }
    logEv(c, m, 'message_send', { key: chatKey(c), fresh, images: images.length, contextBytes: RC.byteLen(context) }, 'meta', (fresh ? 'new session' : 'session') + ' · ' + RC.modelLabel(models(), c.model) + (RC.fitLevel(models(), c.model, c.level) ? ' · thinking ' + c.level : '') + (images.length ? ' · ' + images.length + (images.length > 1 ? ' images' : ' image') : ''));
    const blobs = [];
    if (sees) for (const im of images) { try { blobs.push(await blobOf(im)); } catch (e) { toast(e.message, true); } }
    const prompt = o.prompt && o.prompt.trim() ? o.prompt : 'Look at the attached ' + (images.length > 1 ? 'images' : 'image') + '.';
    const r = await s.send(prompt, { context, images: blobs.length ? blobs : undefined, signal: run.ctl.signal });
    run.truncated = r.truncated;
  } catch (e) {
    run.error = e;
  } finally {
    if (off) off();
    finishRun(c, run);
  }
}

const ERR_TEXT = {
  permission_denied: ['No model access', 'You have no LLM access on this server. An admin can allow it with slop llm set.', false],
  not_granted: ['The model is off for this app', 'The app\'s model policy is off for you. An admin can turn it on with slop policy set relay sample.', false],
  not_declared: ['The model is not declared', 'This version of the app does not declare the agent capability.', false],
  quota_exceeded: ['Budget spent', 'Your model budget for this month is spent.', false],
  budget_exceeded: ['Budget spent', 'The budget of the credential that opened this page is spent.', false],
  images_unavailable: ['This model cannot read images', 'Choose a model that reads images (the model list says which), or remove the images, then Retry.', true],
  image_rejected: ['An image was rejected', 'Its type or size is not accepted. Try a smaller PNG or JPEG.', true],
  prompt_too_large: ['Too much context', 'The message and its context are too large. Start a new chat or attach less.', true],
  upstream_error: ['The model failed', 'The provider or the server failed.', true],
  unavailable: ['No model backend', 'The server has no model backend right now.', true],
  session_expired: ['The view expired', 'Reload the page to continue.', false],
  session_not_found: ['The conversation is gone', 'Its session was deleted on the server. Retry starts a new one.', true],
};

function finishRun(c, run) {
  const m = run.m;
  run.done = true;
  releaseSlot(run);
  for (const f of [...run.waits]) f();
  const e = run.error;
  let status = 'done';
  if (e) {
    if (e.code === 'cancelled') status = 'stopped';
    else if (e.code === 'run_active') { status = 'error'; toast('Another tab is answering in this chat', true); }
    else status = 'error';
  } else if (run.reducer.status === 'error') status = 'error';
  else if (run.reducer.status === 'stopped') status = 'stopped';
  run.reducer.closeLive(status === 'done' ? 'done' : 'stopped');
  for (const p of run.parts) {
    if ((p.t === 'form' || p.t === 'confirm') && p.state === 'wait') { p.state = p.t === 'form' ? 'sent' : 'no'; p.at = 'when the run stopped'; p._resolve = null; bump(p); }
  }
  if (status === 'stopped') run.parts.push({ t: 'note', text: 'Stopped by you. What streamed so far is kept.', v: 1, _c: c.id, id: uid('p') });
  if (status === 'error') {
    const err = e || run.reducer.error || {};
    const [title, message, retry] = ERR_TEXT[err.code] || ['Something failed', (err.message || 'the run failed') + (err.code ? ' (' + err.code + ')' : ''), true];
    run.parts.push({ t: 'fail', title, message: err.code && ERR_TEXT[err.code] ? message + (err.message && err.code === 'upstream_error' ? ' ' + err.message : '') : message, retry, v: 1, _c: c.id, id: uid('p') });
    logEv(c, m, 'error', { code: err.code, message: err.message }, 'error', (err.code || 'error') + ' · ' + (err.message || ''));
  }
  if (run.truncated) run.parts.push({ t: 'note', text: 'Cut short at the round limit. Ask to continue.', v: 1, _c: c.id, id: uid('p') });
  m.status = status;
  m.ms = now() - run.t0;
  m.inTok = run.reducer.usage.input; m.tokens = run.reducer.usage.output; m.rounds = run.reducer.usage.rounds;
  m.modelName = run.reducer.model || m.modelName || '';
  if (c.run === run) c.run = null;
  if (AG.runs.get(c.id) === run) AG.runs.delete(c.id);
  refreshChoices(c);
  ST.timers.has('msg:' + c.id + ':' + m.id) && clearTimeout(ST.timers.get('msg:' + c.id + ':' + m.id));
  ST.saveMsg(c, m); ST.saveChat(c);
  touch(c.id); emit('objs'); updateStatus();
  refreshLimits();
  trimSessions();
  const q = c.queue.shift();
  if (q) setTimeout(() => sendUser(c, q.text, q.starterId, q.att), 150);
}

function stopChat(c) { if (c.run) c.run.stop(); }

// Regenerate a reply: a new branch, so a new server conversation seeded with
// the transcript before this message (design 7.1, "Regenerate").
function regenerate(c, m) {
  if (c.run || m.role !== 'agent') return;
  c.branchSeq = (c.branchSeq || 0) + 1; c.branch = c.branchSeq;
  m.branches.push([]); m.bi = m.branches.length - 1;
  ST.saveChat(c);
  startRun(c, { prompt: m.prompt, images: m.images || [], msg: m });
}
