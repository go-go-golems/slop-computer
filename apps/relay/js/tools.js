/* ---------- the tool catalog's execute functions (design 7.3 to 7.7) ----------
 * Each tool is (run, input, ctx, card) => {output, result?}: output is shown on
 * the step card; result (default: output) goes back to the model. A thrown
 * Error reaches the model as "error: <message>". */
const forModel = e => { const x = new Error(e); x.forModel = true; return x; };

function findObj(type, id) {
  const key = String(id ?? '').trim();
  let o = S.objs.get(key);
  if (o && o.type === type) return o;
  const lower = key.toLowerCase();
  o = [...S.objs.values()].reverse().find(x => x.type === type && x.title.toLowerCase() === lower);
  if (o) return o;
  const ids = [...S.objs.values()].filter(x => x.type === type).slice(-8).map(x => x.id + ' "' + x.title + '"');
  throw forModel('no ' + type + ' with id ' + JSON.stringify(key) + (ids.length ? '; the newest are: ' + ids.join(', ') : '; there are none yet'));
}
function openBeside(run, view, id) {
  if (narrow() || run.c.parent) return;
  const ct = tabFor('chat', run.c.id);
  if (treeTabs().includes(ct.key)) openTab(view, id, { side: true, keepFocus: true, from: ct.key });
}
function docSection(d, heading) {
  const want = String(heading).trim().toLowerCase();
  return d.sections.find(s => s.h.trim().toLowerCase() === want);
}
function checkHtml(code) {
  if (typeof code !== 'string' || !code.trim()) throw forModel('code must be a complete HTML document; it was empty');
  if (code.length > 200000) throw forModel('code is ' + code.length + ' characters; keep an artifact under 200,000');
  return code;
}

const TOOLS = {
  async show_widget(run, input, ctx) {
    const { props, state, summary } = RelayCore.normalizeWidget(input.kind, input.props);
    const title = String(input.title || input.kind).slice(0, 120);
    const w = { id: uid('w'), type: 'widget', kind: input.kind, title, props, state, location: 'inline', chat: run.c.id, created: Date.now() };
    S.objs.set(w.id, w);
    w.part = run.insertAfter(ctx.callId, { t: 'widget', wid: w.id });
    logEv(run.c, run.m, 'ui_render', { component: w.kind, id: w.id }, 'ui', 'rendered ' + w.kind);
    ST.saveObj(w); emit('objs');
    return { output: 'shown ' + w.kind + ' widget ' + w.id + ' "' + title + '": ' + summary };
  },

  async create_artifact(run, input, ctx) {
    const code = checkHtml(input.code);
    const lines = code.split('\n').length;
    const a = { id: uid('a'), type: 'artifact', title: String(input.title || 'Untitled app').slice(0, 120), chat: run.c.id, created: Date.now(), updated: Date.now(),
      versions: [{ code, note: String(input.note || 'first version').slice(0, 200), lines, at: Date.now() }] };
    S.objs.set(a.id, a);
    run.insertAfter(ctx.callId, { t: 'artifact', aid: a.id });
    logEv(run.c, run.m, 'artifact', { id: a.id, version: 1, lines }, 'ui', a.id + ' v1 · ' + lines + ' lines');
    ST.saveCode(a, 1, code); ST.saveObj(a); emit('objs');
    openBeside(run, 'artifact', a.id);
    return { output: 'artifact ' + a.id + ' v1 "' + a.title + '" (' + lines + ' lines). It is open beside the chat.' };
  },

  async update_artifact(run, input, ctx) {
    const a = findObj('artifact', input.id);
    const code = checkHtml(input.code);
    const prev = await ST.loadCode(a, a.versions.length - 1) || a.versions[a.versions.length - 1].code || '';
    const d = RelayCore.diffCounts(prev, code);
    const lines = code.split('\n').length;
    a.versions.push({ code, note: String(input.note || 'new version').slice(0, 200), lines, at: Date.now() });
    a.updated = Date.now();
    const n = a.versions.length;
    run.insertAfter(ctx.callId, { t: 'artifact', aid: a.id });
    logEv(run.c, run.m, 'artifact', { id: a.id, version: n, lines, adds: d.adds, dels: d.dels }, 'ui', a.id + ' v' + n + ' · +' + d.adds + ' −' + d.dels);
    ST.saveCode(a, n, code); ST.saveObj(a); touch(a.id); emit('objs');
    openBeside(run, 'artifact', a.id);
    return { output: 'artifact ' + a.id + ' v' + n + ' (' + lines + ' lines, +' + d.adds + ' −' + d.dels + ' against v' + (n - 1) + ')' };
  },

  async read_artifact(run, input) {
    const a = findObj('artifact', input.id);
    const i = input.version ? Math.max(1, Math.min(a.versions.length, Math.round(input.version))) - 1 : a.versions.length - 1;
    const code = await ST.loadCode(a, i);
    return { output: 'artifact ' + a.id + ' "' + a.title + '" v' + (i + 1) + ' of ' + a.versions.length + ' (' + String(code).split('\n').length + ' lines)\n' + RelayCore.cut(code, 16000) };
  },

  async create_doc(run, input, ctx) {
    const secs = Array.isArray(input.sections) ? input.sections : [];
    if (secs.length < 1 || secs.length > 30) throw forModel('sections must be an array of 1 to 30 {heading, intent}');
    const d = { id: uid('d'), type: 'doc', title: String(input.title || 'Untitled').slice(0, 160), rev: 1, at: clock(), chat: run.c.id, created: Date.now(), updated: Date.now(),
      sections: secs.map((s, i) => ({ id: uid('s'), h: String(s.heading ?? s.h ?? 'Section ' + (i + 1)).slice(0, 160), intent: String(s.intent || '').slice(0, 300), body: '', state: 'pending' })) };
    S.objs.set(d.id, d);
    run.insertAfter(ctx.callId, { t: 'doc', did: d.id });
    logEv(run.c, run.m, 'doc', { id: d.id, sections: d.sections.map(s => s.h) }, 'doc', 'doc created · ' + d.sections.length + ' sections');
    ST.saveObj(d); emit('objs');
    openBeside(run, 'doc', d.id);
    return { output: 'doc ' + d.id + ' "' + d.title + '" with ' + d.sections.length + ' pending sections: ' + d.sections.map(s => s.h).join(' | ') };
  },

  async write_doc_section(run, input, ctx) {
    const d = findObj('doc', input.id);
    const md = typeof input.markdown === 'string' ? input.markdown : '';
    if (!md.trim()) throw forModel('markdown is empty');
    let s = docSection(d, input.heading ?? '');
    if (!s) { s = { id: uid('s'), h: String(input.heading || 'Section').slice(0, 160), intent: '', body: '', state: 'pending' }; d.sections.push(s); }
    s.body = input.mode === 'append' && s.body ? s.body.replace(/\s*$/, '') + '\n\n' + md : md;
    s.state = 'done'; d.rev++; d.at = clock(); d.updated = Date.now();
    const size = JSON.stringify(d.sections).length;
    if (size > 220000) { s.body = s.body.slice(0, Math.max(0, s.body.length - (size - 220000))); }
    if (!run.parts.some(p => p.t === 'doc' && p.did === d.id)) run.insertAfter(ctx.callId, { t: 'doc', did: d.id });
    logEv(run.c, run.m, 'doc_edit', { id: d.id, section: s.h, rev: d.rev }, 'doc', s.h + ' · rev ' + d.rev);
    ST.saveObj(d); touch(d.id); emit('objs');
    const words = s.body.split(/\s+/).filter(Boolean).length;
    const pend = d.sections.filter(x => x.state !== 'done').map(x => x.h);
    return { output: 'doc ' + d.id + ' rev ' + d.rev + ': "' + s.h + '" written (' + words + ' words).' + (pend.length ? ' Still pending: ' + pend.join(' | ') : ' Every section is written.') + (size > 220000 ? ' The doc is at its size limit; the section was cut.' : '') };
  },

  async read_doc(run, input) {
    const d = findObj('doc', input.id);
    return { output: RelayCore.cut(docMarkdown(d), 16000) };
  },

  async list_workspace(run, input) {
    const q = String(input.query || '').toLowerCase();
    const list = [...S.objs.values()].filter(o => (!input.type || o.type === input.type) && (!q || o.title.toLowerCase().includes(q)))
      .sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0)).slice(0, 60);
    const yaml = list.length ? RelayCore.toYAML(list.map(o => ({ id: o.id, type: o.type, title: o.title, about: RelayCore.describeObject(o).replace(/^\w+ \S+ "[^"]*"\s*/, '') }))) : 'nothing matches';
    return { output: yaml };
  },

  async run_js(run, input, ctx) {
    const code = String(input.code || '');
    if (!code.trim()) throw forModel('code is empty');
    const env = await workspaceSnapshot();
    const r = await runInWorker(code, env, ctx.signal);
    const logs = r.logs.length ? r.logs.join('\n') + '\n' : '';
    if (!r.ok) throw forModel(r.error + (logs ? '\nconsole output before it:\n' + logs : ''));
    return { output: logs + (r.value === undefined ? '(no value returned)' : RelayCore.cut(typeof r.value === 'string' ? r.value : RelayCore.toYAML(r.value), 9000)) };
  },

  async ask_user(run, input, ctx) {
    const fields = RelayCore.normalizeFields(input.fields);
    const p = run.insertAfter(ctx.callId, { t: 'form', title: String(input.title || 'A few questions').slice(0, 200), submit: input.submit ? String(input.submit).slice(0, 40) : 'Send', fields, values: Object.fromEntries(fields.map(f => [f.k, Array.isArray(f.value) ? [...f.value] : f.value])), state: 'wait' });
    logEv(run.c, run.m, 'elicitation_request', { fields: fields.map(f => ({ name: f.k, type: f.type })) }, 'ui', 'form · ' + fields.length + ' fields · run paused');
    const vals = await run.waitFor(p, ctx.signal, null);
    if (vals === null) { p.state = 'sent'; p.at = 'never (stopped)'; bump(p); return { output: 'declined: the form was not answered' }; }
    p.state = 'sent'; p.at = clock(); bump(p);
    logEv(run.c, run.m, 'elicitation_response', { values: vals }, 'ui', JSON.stringify(vals).slice(0, 80));
    return { output: JSON.stringify(vals) };
  },

  async confirm(run, input, ctx) {
    const p = run.insertAfter(ctx.callId, { t: 'confirm', title: String(input.title || 'Go ahead?').slice(0, 300), items: Array.isArray(input.items) ? input.items.slice(0, 20).map(x => String(x).slice(0, 200)) : null, state: 'wait' });
    logEv(run.c, run.m, 'approval_request', { title: p.title }, 'tool', 'confirmation · ' + p.title.slice(0, 60));
    const ok = await run.waitFor(p, ctx.signal, false);
    p.state = ok ? 'ok' : 'no'; p.at = clock(); bump(p);
    logEv(run.c, run.m, 'approval_response', { decision: ok ? 'approve' : 'decline' }, 'tool', ok ? 'approved' : 'declined');
    return { output: ok ? 'approved' : 'declined' };
  },

  async offer_choices(run, input, ctx) {
    const options = (Array.isArray(input.options) ? input.options : []).slice(0, 5).map(o => ({ label: String(o.label ?? o).slice(0, 80), message: String(o.message ?? o.label ?? o).slice(0, 2000) }));
    if (!options.length) throw forModel('options must be 1 to 5 {label, message}');
    run.insertAfter(ctx.callId, { t: 'choices', options });
    logEv(run.c, run.m, 'ui_render', { component: 'choices', options: options.map(x => x.label) }, 'ui', 'choices · ' + options.length);
    return { output: 'shown ' + options.length + ' choices' };
  },

  async analyze_image(run, input, ctx, card) {
    const im = findObj('image', input.id);
    const st = await analyzeImage(im);
    card.images = [im.id];
    const text = 'image ' + im.id + ' "' + im.title + '"\n' + statsYaml(st);
    if (!seesImages(run.c)) return { output: text, result: text + '\n(the model behind this chat cannot see images; these statistics are all it gets)' };
    let blob = null; try { blob = await blobOf(im); } catch {}
    return { output: text, result: blob && AG.agent ? AG.agent.imageResult(text, [blob]) : text };
  },

  async edit_image(run, input, ctx, card) {
    const im = findObj('image', input.id);
    const op = input.op, arg = input.arg;
    let a = arg;
    if (op === 'crop') {
      if (!arg || /square/i.test(arg)) a = { aspect: 1 };
      else {
        const f = String(arg).split(/[,\s]+/).map(Number);
        if (f.length !== 4 || f.some(x => !(x >= 0 && x <= 1))) throw forModel('crop arg is "square" or "x,y,w,h" as fractions 0-1');
        a = { x: f[0] * im.w, y: f[1] * im.h, w: f[2] * im.w, h: f[3] * im.h };
      }
    } else if (op === 'posterize') a = Math.max(2, Math.min(8, Number(arg) || 4));
    else if (op === 'resize') { a = Math.max(16, Math.min(2000, Number(arg) || 512)); }
    else if (!['grayscale', 'invert'].includes(op)) throw forModel('op must be crop, grayscale, posterize, invert or resize');
    const out = await imgOp(im.src, op, a);
    const base = im.title.replace(/\.\w+$/, '');
    const ni = mkImage({ ...out, title: base + '-' + op + (out.src.startsWith('data:image/png') ? '.png' : '.jpg'), source: 'tool', chat: run.c.id, desc: op + ' of ' + im.title });
    ST.saveObj(ni); ST.uploadImage(ni);
    card.images = [ni.id];
    run.insertAfter(ctx.callId, { t: 'images', ids: [ni.id], caption: op + (op === 'crop' || op === 'posterize' || op === 'resize' ? ' (' + (typeof a === 'object' ? (a.aspect ? 'square' : arg) : a) + ')' : '') + ' of ' + im.title });
    const text = 'new image ' + ni.id + ' "' + ni.title + '" ' + ni.w + 'x' + ni.h + ' (' + op + ' of ' + im.id + ')';
    if (!seesImages(run.c)) return { output: text };
    return { output: text, result: AG.agent.imageResult(text, [await blobOf(ni)]) };
  },

  async render_svg(run, input, ctx, card) {
    const svg = String(input.svg || '').trim();
    if (!/^<svg[\s>]/i.test(svg.replace(/^<\?xml[^>]*>\s*/, ''))) throw forModel('svg must be a complete <svg …>…</svg> element');
    if (svg.length > 400000) throw forModel('svg is too large (' + svg.length + ' characters)');
    const out = await rasterizeSvg(svg, Math.max(64, Math.min(2000, Number(input.width) || 800)));
    const ni = mkImage({ ...out, title: String(input.title || 'render.png').replace(/[^\w.\- ]/g, '').slice(0, 80) || 'render.png', source: 'tool', chat: run.c.id, desc: 'rendered from an SVG' });
    ST.saveObj(ni); ST.uploadImage(ni);
    card.images = [ni.id];
    run.insertAfter(ctx.callId, { t: 'images', ids: [ni.id], caption: ni.title });
    const text = 'new image ' + ni.id + ' "' + ni.title + '" ' + ni.w + 'x' + ni.h;
    if (!seesImages(run.c)) return { output: text };
    return { output: text, result: AG.agent.imageResult(text, [await blobOf(ni)]) };
  },

  async spawn_subagents(run, input, ctx) {
    const tasks = Array.isArray(input.tasks) ? input.tasks : [];
    if (tasks.length < 1 || tasks.length > 4) throw forModel('tasks must be 1 to 4 {title, prompt}');
    const parent = run.c;
    const kids = tasks.map(tk => { const k = mkChat(String(tk.title || 'Subagent').slice(0, 60), { parent: parent.id }); k.auto = false; k.model = parent.model; k.thinking = parent.thinking; k.mode = parent.mode; return k; });
    const p = run.insertAfter(ctx.callId, { t: 'agents', ids: kids.map(k => k.id) });
    kids.forEach(k => ST.saveChat(k));
    logEv(parent, run.m, 'subagents_started', { ids: kids.map(k => k.id) }, 'tool', kids.length + ' subagents');
    const offs = kids.map(k => on('obj:' + k.id, () => bump(p)));
    const stopKids = () => kids.forEach(k => stopChat(k));
    ctx.signal.addEventListener('abort', stopKids, { once: true });
    // a few at a time: each running child holds an event stream (see connectionBudget)
    const one = async j => {
      const k = kids[j];
      if (ctx.signal.aborted) return;
      const um = { id: uid('m'), n: 0, role: 'user', branches: [[{ t: 'text', md: String(tasks[j].prompt || ''), v: 1 }]], bi: 0, status: 'done', created: Date.now() };
      k.msgs.push(um); ST.saveMsg(k, um);
      await startRun(k, { prompt: String(tasks[j].prompt || '') });
      closeSession(RelayCore.sessionKey(k.id, k.model, k.thinking, k.branch || 0));
    };
    try {
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(AG.budget.kids, kids.length) }, async () => { while (next < kids.length) await one(next++); }));
    } finally { offs.forEach(f => f()); ctx.signal.removeEventListener('abort', stopKids); bump(p); }
    const answers = kids.map(k => { const m = k.msgs[k.msgs.length - 1]; return { title: k.title, chat: k.id, status: m.status, answer: RelayCore.cut(partsText(m) || (curParts(m).find(x => x.t === 'fail')?.message ?? ''), 6000) }; });
    logEv(parent, run.m, 'subagents_finished', { ids: kids.map(k => k.id) }, 'tool', 'all subagents done');
    return { output: RelayCore.toYAML(answers) };
  },
};

/* ----- run_js: a dedicated worker per call (design 7.6) ----- */
async function workspaceSnapshot() {
  const objs = [...S.objs.values()];
  const artifacts = [];
  for (const a of objs.filter(o => o.type === 'artifact')) artifacts.push({ id: a.id, title: a.title, versions: a.versions.length, code: await ST.loadCode(a, a.versions.length - 1) || '' });
  return {
    artifacts,
    docs: objs.filter(o => o.type === 'doc').map(d => ({ id: d.id, title: d.title, rev: d.rev, sections: d.sections.map(s => ({ heading: s.h, state: s.state, words: s.body.split(/\s+/).filter(Boolean).length })), markdown: docMarkdown(d) })),
    chats: objs.filter(o => o.type === 'chat').map(c => ({ id: c.id, title: c.title, messages: c.msgs.length || c.count || 0, parent: c.parent || null })),
    images: objs.filter(o => o.type === 'image').map(i => ({ id: i.id, title: i.title, w: i.w, h: i.h, source: i.source })),
    widgets: objs.filter(o => o.type === 'widget').map(w => ({ id: w.id, title: w.title, kind: w.kind })),
  };
}
const WORKER_PRELUDE = `
'use strict';
const block = name => function () { throw new Error(name + ' is not available in run_js'); };
self.fetch = () => Promise.reject(new Error('fetch is not available in run_js (no network)'));
self.XMLHttpRequest = block('XMLHttpRequest'); self.WebSocket = block('WebSocket'); self.importScripts = block('importScripts'); self.EventSource = block('EventSource');
onmessage = async (e) => {
  const { code, env: data } = e.data;
  const logs = [];
  const fmt = a => typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })();
  const console = { log: (...a) => logs.push(a.map(fmt).join(' ')), info: (...a) => logs.push(a.map(fmt).join(' ')), warn: (...a) => logs.push('warn: ' + a.map(fmt).join(' ')), error: (...a) => logs.push('error: ' + a.map(fmt).join(' ')) };
  const find = (list, k) => list.find(x => x.id === k) || list.find(x => String(x.title).toLowerCase() === String(k).toLowerCase()) || null;
  const env = {
    artifacts: { list: () => data.artifacts.map(({ code, ...r }) => r), get: k => find(data.artifacts, k) },
    docs: { list: () => data.docs.map(({ markdown, ...r }) => r), get: k => find(data.docs, k) },
    chats: { list: () => data.chats }, images: { list: () => data.images }, widgets: { list: () => data.widgets },
  };
  try {
    const fn = new (Object.getPrototypeOf(async function () {}).constructor)('env', 'console', code);
    const value = await fn(env, console);
    let v = value; try { v = JSON.parse(JSON.stringify(value)); } catch { v = String(value); }
    postMessage({ ok: true, value: v, logs: logs.slice(0, 200) });
  } catch (err) {
    // name: message, plus the line in the model's code when the stack has one
    const at = String(err && err.stack || '').match(/<anonymous>:(\\d+):(\\d+)/);
    postMessage({ ok: false, error: String(err && err.name ? err.name + ': ' + err.message : err) + (at ? ' (line ' + (at[1] - 2) + ')' : ''), logs: logs.slice(0, 200) });
  }
};`;
let workerUrl = null;
function runInWorker(code, env, signal, ms = 10000) {
  workerUrl ||= URL.createObjectURL(new Blob([WORKER_PRELUDE], { type: 'text/javascript' }));
  const w = new Worker(workerUrl);
  return new Promise(res => {
    let done = false;
    const end = r => { if (done) return; done = true; clearTimeout(timer); w.terminate(); signal?.removeEventListener('abort', ab); res(r); };
    const timer = setTimeout(() => end({ ok: false, error: 'timed out after ' + ms / 1000 + ' s', logs: [] }), ms);
    const ab = () => end({ ok: false, error: 'stopped', logs: [] });
    signal?.addEventListener('abort', ab, { once: true });
    w.onmessage = e => end(e.data);
    w.onerror = e => { e.preventDefault?.(); end({ ok: false, error: e.message || 'the worker failed', logs: [] }); };
    w.postMessage({ code, env });
  });
}

/* ----- SVG → PNG ----- */
async function rasterizeSvg(svg, width) {
  let s = svg.replace(/^<\?xml[^>]*>\s*/, '');
  if (!/xmlns=/.test(s)) s = s.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(forModel('the SVG did not render (check that it is well-formed XML)')); i.src = url; });
  let w = img.naturalWidth || 800, hh = img.naturalHeight || 600;
  const vb = s.match(/viewBox\s*=\s*"[\d.\s-]*?([\d.]+)\s+([\d.]+)"/i);
  if ((!img.naturalWidth || !img.naturalHeight) && vb) { w = +vb[1]; hh = +vb[2]; }
  const k = width / w;
  const [cv, x] = canvas(width, hh * k);
  x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
  x.drawImage(img, 0, 0, cv.width, cv.height);
  return cvOut(cv, 'png');
}
