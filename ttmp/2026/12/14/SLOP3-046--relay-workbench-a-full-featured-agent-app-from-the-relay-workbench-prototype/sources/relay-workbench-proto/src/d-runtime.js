/* ---------- the fake model runtime ---------- */
const ABORT = Symbol('abort'), FAIL = Symbol('fail');
const EVCAT = { thinking: 'thinking', text: 'text', tool_use: 'tool', artifact: 'ui', ui: 'ui', doc_edit: 'doc' };
function logEv(c, m, type, data, cat = 'meta', sum = '') {
  c.events.push({ t: (now() - c.t0) / 1000, type, cat, msg: m?.id, data, sum });
  touch(c.id);
}
const trunc = (s, n = 90) => { s = String(s).replace(/\s+/g, ' '); return s.length > n ? s.slice(0, n) + '…' : s; };
const RATE = { think: 15, text: 22, code: 6, line: 45 };
const MODEL_X = { fast: .55, balanced: 1, deep: 1.45 };

async function runAgent(c, s, o = {}) {
  let m = o.msg;
  if (!m) { m = { id: uid('m'), role: 'agent', branches: [[]], bi: 0, status: 'streaming', scen: s.id, prompt: o.prompt, model: c.model, agent: o.agent }; c.msgs.push(m); }
  else { m.status = 'streaming'; m.model = c.model; }
  const ims = o.images || [];
  m.images = ims.map(i => i.id);
  m.inTok = Math.ceil((o.prompt || '').length / 4) + 12 + ims.reduce((s, i) => s + imgTokens(i), 0);
  const arr = m.branches[m.bi];
  const R = c.run = { abort: false, msg: m, wakers: new Set() };
  const a = makeApi(c, m, arr, R, o);
  const t0 = now();
  logEv(c, m, 'message_start', { id: m.id, model: 'mock-' + c.model, scenario: s.id, variant: o.variant || 0, mode: c.mode, thinking: c.thinking,
    input: [...ims.map(i => ({ type: 'image', source: i.source, media_type: mimeOf(i.src), width: i.w, height: i.h, bytes: i.bytes, tokens: imgTokens(i) })), { type: 'text', chars: (o.prompt || '').length }], usage: { input_tokens: m.inTok } },
    'meta', 'mock-' + c.model + ' · ' + s.id + (o.variant ? ' · version ' + (o.variant + 1) : '') + (ims.length ? ' · ' + ims.length + (ims.length > 1 ? ' images in' : ' image in') : '') + ' · ' + m.inTok + ' input tokens');
  let stop = 'end_turn';
  try { await s.run(a, o); }
  catch (e) {
    if (e === ABORT) { stop = 'stopped_by_user'; m.status = 'stopped'; a.closeAll(); arr.push({ t: 'note', text: 'Stopped by you. What streamed so far is kept.', v: 1, _c: c.id }); }
    else if (e === FAIL) { stop = 'error'; m.status = 'error'; a.closeAll(); }
    else { console.error(e); stop = 'error'; m.status = 'error'; a.closeAll(); arr.push({ t: 'fail', title: 'Script error in the mock backend', message: String(e?.message || e), retry: true, v: 1, _c: c.id }); }
  }
  a.closeAll();
  if (m.status === 'streaming') m.status = 'done';
  for (const p of arr) if (p.t === 'fail' || p.t === 'choices') bump(p);
  m.ms = now() - t0; m.tokens = a.tokens();
  logEv(c, m, 'message_delta', { stop_reason: stop, usage: { input_tokens: m.inTok, output_tokens: m.tokens } }, stop === 'end_turn' ? 'meta' : 'error', stop + ' · ' + m.tokens + ' tokens · ' + fmtMs(m.ms));
  logEv(c, m, 'message_stop', {}, 'meta');
  if (c.run === R) c.run = null;
  touch(c.id); emit('objs');
  const q = c.queue.shift();
  if (q) setTimeout(() => sendUser(c, q.text, q.scen, q.att), 150);
  return m;
}

function makeApi(c, m, arr, R, o) {
  let tok = 0, idx = 0, textPart = null;
  const builds = [], docs = new Set();
  const instant = () => S.speed === Infinity || o.instant;
  const check = () => { if (R.abort) throw ABORT; };
  const rate = k => RATE[k] * (MODEL_X[c.model] || 1);
  const sleep = ms => new Promise(res => {
    if (instant()) { setTimeout(res, 0); return; }
    const done = () => { R.wakers.delete(done); clearTimeout(id); res(); };
    const id = setTimeout(done, ms / S.speed); R.wakers.add(done);
  }).then(check);
  const waitUser = p => new Promise((res, rej) => {
    const wake = () => { if (R.abort) { R.wakers.delete(wake); p._resolve = null; rej(ABORT); } };
    R.wakers.add(wake);
    p._resolve = v => { R.wakers.delete(wake); p._resolve = null; res(v); };
    bump(p);
  });
  const ev = (type, data, cat, sum) => logEv(c, m, type, data, cat, sum);
  const closeText = () => { if (textPart) { textPart.live = false; bump(textPart); ev('content_block_stop', { index: textPart._i }, 'text', 'text · ' + textPart.md.length + ' chars'); textPart = null; } };
  const P = part => { if (part.t !== 'text') closeText(); part._c = c.id; part.v = 1; part.id ||= uid('p'); arr.push(part); touch(c.id); return part; };
  const start = (type, extra = {}) => { const i = idx++; ev('content_block_start', { index: i, content_block: { type, ...extra } }, EVCAT[type] || 'meta', type + (extra.name ? ' · ' + extra.name : extra.title ? ' · ' + extra.title : '')); return i; };
  async function stream(p, field, text, r, i, dtype, onTick) {
    const toks = text.match(/\S+\s*|\s+/g) || [];
    const cat = dtype === 'thinking_delta' ? 'thinking' : dtype === 'text_delta' ? 'text' : 'tool';
    if (instant()) { p[field] += text; tok += toks.length; bump(p); onTick?.(); ev('content_block_delta', { index: i, delta: { type: dtype, text } }, cat, trunc(text)); await sleep(0); return; }
    let buf = '';
    for (let k = 0; k < toks.length; k++) {
      check();
      p[field] += toks[k]; buf += toks[k]; tok++;
      bump(p); onTick?.();
      if (buf.length > 28 || k === toks.length - 1) { ev('content_block_delta', { index: i, delta: { type: dtype, text: buf } }, cat, JSON.stringify(trunc(buf, 70))); buf = ''; }
      await sleep(r * (.45 + Math.random() * 1.1) * (/[.!?:]\s*$/.test(toks[k]) ? 2.2 : 1));
    }
  }
  const api = {
    variant: o.variant || 0, prompt: o.prompt || '', images: o.images || [], chat: c, chatId: c.id,
    pick: list => list[(o.variant || 0) % list.length],
    tokens: () => tok,
    wait: ms => sleep(ms),
    async think(text) {
      if (!c.thinking) { ev('thinking_skipped', { reason: 'Thinking is off for this chat' }, 'meta', 'thinking off · block skipped'); return; }
      const p = P({ t: 'think', text: '', t0: now(), done: false });
      const i = start('thinking');
      await stream(p, 'text', text, rate('think'), i, 'thinking_delta');
      p.done = true; p.t1 = now(); bump(p);
      ev('content_block_stop', { index: i }, 'thinking', 'thinking · ' + ((p.t1 - p.t0) / 1000).toFixed(1) + ' s');
    },
    async say(text, so = {}) {
      if (!textPart) { textPart = P({ t: 'text', md: '', live: true }); textPart._i = start('text'); }
      else if (textPart.md && !/\n\n$/.test(textPart.md)) textPart.md += '\n\n';
      textPart.live = true;
      await stream(textPart, 'md', text, rate('text') * (so.slow || 1), textPart._i, 'text_delta');
    },
    async tool(s) {
      const p = P({ t: 'tool', name: s.name, input: '', lang: s.lang || (s.name === 'eval' ? 'js' : 'text'), state: 'input', writes: !!s.writes });
      const i = start('tool_use', { id: p.id, name: s.name });
      await stream(p, 'input', s.input, rate('code'), i, 'input_json_delta');
      p.state = 'pending'; bump(p);
      ev('content_block_stop', { index: i, input: s.name === 'eval' ? { code: s.input } : s.name === 'fetch' ? { url: s.input } : { query: s.input } }, 'tool', 'tool_use ready · ' + s.name);
      if (s.ask || c.mode === 'ask') {
        p.state = 'ask'; bump(p);
        ev('approval_request', { tool_use_id: p.id, reason: s.writes ? 'this step changes files' : 'Ask mode is on' }, 'tool', 'waiting for Run this step or Decline');
        const ok = await waitUser(p);
        ev('approval_response', { tool_use_id: p.id, decision: ok ? 'run' : 'decline' }, 'tool', ok ? 'you ran it' : 'you declined');
        if (!ok) { p.state = 'declined'; p.output = '# declined by you · nothing ran'; bump(p); ev('tool_result', { tool_use_id: p.id, is_error: true, content: 'declined by the user' }, 'tool', 'declined'); return { declined: true }; }
      }
      if (c.mode === 'read' && s.writes) {
        p.state = 'err'; p.ms = 2; p.output = `ReadOnlyError: ${s.blocked || 'this step edits the workspace'}.\nRead-only mode blocks every edit. Switch Mode to Auto or Ask to let it run.`; bump(p);
        ev('tool_result', { tool_use_id: p.id, is_error: true, content: p.output }, 'error', 'blocked by Read-only');
        return { error: true, readonly: true };
      }
      p.state = 'run'; p.tr = now(); S.live.add(p); bump(p);
      ev('tool_execution', { tool_use_id: p.id, status: 'running' }, 'tool', 'running ' + s.name);
      if (s.during) await s.during(); else await sleep(s.ms ?? 700);
      S.live.delete(p);
      p.ms = s.fakeMs ?? (instant() ? (s.ms ?? 700) : now() - p.tr);
      const out = typeof s.output === 'function' ? s.output() : s.output;
      const imgs = typeof s.images === 'function' ? s.images() : s.images;
      if (imgs?.length) p.images = imgs.map(im => im.id || mkImage({ ...im, source: 'tool', chat: c.id }).id);
      p.output = out ?? ''; p.state = s.err ? 'err' : 'ok'; bump(p);
      const ic = (p.images || []).map(id => { const im = S.objs.get(id); return { type: 'image', media_type: mimeOf(im.src), width: im.w, height: im.h, bytes: im.bytes }; });
      ev('tool_result', { tool_use_id: p.id, is_error: !!s.err, content: ic.length ? [...ic, { type: 'text', text: p.output }] : p.output, ms: Math.round(p.ms) }, s.err ? 'error' : 'tool', (s.err ? 'error · ' : 'ok · ') + fmtMs(p.ms) + (ic.length ? ' · ' + ic.length + (ic.length > 1 ? ' images' : ' image') : '') + ' · ' + trunc(firstLine(p.output), 50));
      return { ok: !s.err, error: !!s.err, output: p.output };
    },
    tools(list) { return Promise.all(list.map(s => api.tool(s))); },
    async widget(kind, props, title) {
      const w = { id: uid('w'), type: 'widget', kind, title, props: props || {}, state: {}, location: 'inline', chat: c.id, created: Date.now() };
      S.objs.set(w.id, w);
      const p = P({ t: 'widget', wid: w.id }); w.part = p;
      const i = start('ui', { component: kind, title });
      ev('content_block_stop', { index: i, props: Object.keys(props || {}) }, 'ui', 'rendered ' + kind);
      emit('objs'); await sleep(260); return w;
    },
    async artifact(s) {
      let a = s.aid && S.objs.get(s.aid);
      if (!a) { a = { id: uid('a'), type: 'artifact', kind: s.kind, label: s.label, title: s.title, versions: [], state: {}, chat: c.id, created: Date.now() }; S.objs.set(a.id, a); }
      const ver = { code: '', building: true, note: s.note, props: s.props || {} };
      a.versions.push(ver); builds.push(ver); emit('objs');
      const p = P({ t: 'artifact', aid: a.id });
      const i = start('artifact', { id: a.id, title: a.title, version: a.versions.length });
      if (!narrow() && s.open !== false && !o.instant) { const ct = tabFor('chat', c.id); openTab('artifact', a.id, { side: true, keepFocus: true, from: ct.key }); }
      const lines = s.code.split('\n');
      for (let k = 0; k < lines.length; k++) {
        ver.code += (k ? '\n' : '') + lines[k]; tok += Math.ceil(lines[k].length / 4); touch(a.id);
        if (k % 4 === 0) bump(p);
        if (k % 8 === 0) ev('content_block_delta', { index: i, delta: { type: 'artifact_delta', lines: k + 1 } }, 'ui', (k + 1) + ' lines');
        await sleep(rate('line') * (s.fast ? .3 : 1) * (.6 + Math.random() * .8));
      }
      ver.building = false; touch(a.id); bump(p); emit('objs');
      ev('content_block_stop', { index: i, version: a.versions.length, lines: lines.length }, 'ui', `v${a.versions.length} ready · ${lines.length} lines`);
      return a;
    },
    async doc(s) {
      const d = { id: uid('d'), type: 'doc', title: s.title, rev: 1, at: clock(), sections: s.sections.map(x => ({ id: uid('s'), h: x.h, intent: x.intent || '', body: x.body || '', state: x.body ? 'done' : 'pending', marks: [] })), chat: c.id, created: Date.now(), writing: !s.done };
      S.objs.set(d.id, d); docs.add(d); emit('objs');
      d.part = P({ t: 'doc', did: d.id });
      ev('ui_render', { component: 'doc', id: d.id, sections: d.sections.map(x => x.h) }, 'doc', 'doc created · ' + d.sections.length + ' sections');
      if (!narrow() && s.open !== false && !o.instant) { const ct = tabFor('chat', c.id); openTab('doc', d.id, { side: true, keepFocus: true, from: ct.key }); }
      return d;
    },
    async docWrite(d, head, text, so = {}) {
      const s = d.sections.find(x => x.h === head); docs.add(d);
      s.state = 'writing'; if (!so.append) s.body = ''; d.writing = true; touch(d.id);
      const i = start('doc_edit', { doc: d.id, section: head });
      const toks = text.match(/\S+\s*|\s+/g) || [];
      if (instant()) { s.body += text; tok += toks.length; }
      else for (const t of toks) { check(); s.body += t; tok++; touch(d.id); await sleep(rate('text') * .75 * (.5 + Math.random())); }
      s.state = 'done'; d.writing = d.sections.some(x => x.state !== 'done'); d.rev++; d.at = clock();
      touch(d.id); bump(d.part); emit('objs');
      ev('content_block_stop', { index: i, rev: d.rev }, 'doc', head + ' · rev ' + d.rev);
    },
    async form(s) {
      const p = P({ t: 'form', title: s.title, submit: s.submit, fields: s.fields, values: Object.fromEntries(s.fields.map(f => [f.k, Array.isArray(f.value) ? [...f.value] : f.value])), state: 'wait' });
      ev('elicitation_request', { id: p.id, fields: s.fields.map(f => ({ name: f.k, type: f.type })) }, 'ui', 'form · ' + s.fields.length + ' fields · run paused');
      const vals = await waitUser(p);
      p.state = 'sent'; p.at = clock(); bump(p);
      ev('elicitation_response', { id: p.id, values: vals }, 'ui', trunc(JSON.stringify(vals), 80));
      return vals;
    },
    async confirm(s) {
      const p = P({ t: 'confirm', ...s, state: 'wait' });
      ev('approval_request', { id: p.id, title: s.title, items: s.items }, 'tool', 'confirmation · ' + trunc(s.title, 60));
      const ok = await waitUser(p);
      p.state = ok ? 'ok' : 'no'; p.at = clock(); bump(p);
      ev('approval_response', { id: p.id, decision: ok ? 'approve' : 'decline' }, 'tool', ok ? 'approved' : 'declined');
      return ok;
    },
    showDoc(d) {
      d.part = P({ t: 'doc', did: d.id }); docs.add(d);
      if (!narrow() && !o.instant) { const ct = tabFor('chat', c.id); openTab('doc', d.id, { side: true, keepFocus: true, from: ct.key }); }
    },
    event(type, data, cat, sum) { ev(type, data, cat, sum); },
    choices(options) { P({ t: 'choices', options }); ev('ui_render', { component: 'choices', options: options.map(x => x.label) }, 'ui', 'choices · ' + options.length); },
    cites(list) { P({ t: 'cites', list }); ev('citations', { sources: list }, 'meta', list.length + ' sources'); },
    note(text) { P({ t: 'note', text }); },
    showImages(list, caption) {
      const ids = list.map(im => typeof im === 'string' ? im : im.id || mkImage({ ...im, source: 'tool', chat: c.id }).id);
      P({ t: 'images', ids, caption });
      ev('ui_render', { component: 'images', count: ids.length }, 'ui', ids.length + (ids.length > 1 ? ' images' : ' image') + (caption ? ' · ' + caption : ''));
    },
    receipt(title, sub) { P({ t: 'receipt', title, sub }); ev('receipt', { title, sub }, 'meta', title); },
    fail(title, message, retry = true) {
      P({ t: 'fail', title, message, retry });
      ev('error', { type: title, message }, 'error', title);
      throw FAIL;
    },
    async agents(specs) {
      const kids = specs.map(sp => { const k = mkChat(sp.title, { parent: c.id }); k.thinking = c.thinking; k.model = c.model; return k; });
      const p = P({ t: 'agents', ids: kids.map(k => k.id) });
      ev('subagents_started', { ids: kids.map(k => k.id), titles: specs.map(x => x.title) }, 'tool', kids.length + ' subagents');
      const offs = kids.map(k => on('obj:' + k.id, () => bump(p)));
      const stopKids = () => kids.forEach(k => stopChat(k)); R.wakers.add(stopKids);
      try {
        await Promise.all(kids.map((k, j) => {
          k.msgs.push({ id: uid('m'), role: 'user', branches: [[{ t: 'text', md: specs[j].brief, v: 1 }]], bi: 0, status: 'done' });
          return runAgent(k, SCEN[specs[j].scen], { prompt: specs[j].prompt, agent: 'Subagent', instant: o.instant });
        }));
      } finally { offs.forEach(f => f()); R.wakers.delete(stopKids); bump(p); }
      check();
      ev('subagents_finished', { ids: kids.map(k => k.id) }, 'tool', 'all subagents done');
      return kids;
    },
    closeAll() {
      closeText();
      for (const p of arr) {
        if (p.t === 'think' && !p.done) { p.done = true; p.t1 = now(); bump(p); }
        if (p.t === 'text' && p.live) { p.live = false; bump(p); }
        if (p.t === 'tool' && ['input', 'pending', 'run', 'ask'].includes(p.state)) { p.state = 'stopped'; S.live.delete(p); p._resolve = null; bump(p); }
        if ((p.t === 'form' || p.t === 'confirm') && p.state === 'wait') { p.state = p.t === 'form' ? 'sent' : 'no'; p.at = 'when the run stopped'; p._resolve = null; bump(p); }
      }
      for (const v of builds) if (v.building) { v.building = false; v.note += ' · stopped before the end'; }
      for (const d of docs) { d.sections.forEach(s => { if (s.state === 'writing') s.state = 'done'; }); d.writing = false; touch(d.id); }
      builds.forEach(() => emit('objs'));
    }
  };
  return api;
}

/* ---------- routing free text to a script ---------- */
const IMG_ROUTES = [[/screenshot|screen shot/i, 'screenshot'], [/generat|poster stud|variation/i, 'imagegen'], [/\bpng\b|as an image|plot/i, 'plot'], [/crop|grayscale|greyscale|posteri[sz]e|invert/i, 'imgedit'], [/describe|this image|picture|photo/i, 'vision']];
const ROUTES = [
  [/12 ?%|v2|extra.?payment|edit the (app|artifact)/i, 'artedit'],
  [/conflict|lock a version/i, 'conflict'],
  [/dashboard|health/i, 'dashboard'],
  [/subagent|in parallel|competitor/i, 'agents'],
  [/archive|90 days|cleanup with|dry.?run/i, 'cleanup'],
  [/clean ?up|form/i, 'form'],
  [/publish|share/i, 'publish'],
  [/rename|approve|ask mode/i, 'ask'],
  [/connector|status|parallel/i, 'parallel'],
  [/price|pricing|seat|dag/i, 'pricing'],
  [/fail|error|retry|timeout/i, 'errors'],
  [/typo|margin|fix/i, 'fix'],
  [/chart|widget|calculator|inline/i, 'widgets'],
  [/artifact|app|build/i, 'artifact'],
  [/doc|spec|write/i, 'doc'],
  [/search|research|cite|source|compare/i, 'research'],
  [/eval|library|chats|group/i, 'eval'],
  [/think|reason|should/i, 'think'],
  [/long|stop|changelog/i, 'long'],
  [/tour|everything|kitchen/i, 'kitchen'],
  [/summar/i, 'choices'],
  [/tile|tab|quick|what/i, 'quick']];
function route(text, img) {
  const t = text.trim(), m = t.match(/^\/([\w-]+)/);
  if (m && SCEN[m[1]]) return SCEN[m[1]];
  if (img) return /crop|square|gr[ae]y|black and white|mono|poster|tones?|invert|negative|resize|smaller|edit/i.test(t) ? SCEN.imgedit : SCEN.vision;
  for (const [re, id] of IMG_ROUTES) if (re.test(t)) return SCEN[id];
  for (const [re, id] of ROUTES) if (re.test(t)) return SCEN[id];
  return SCEN.fallback;
}
