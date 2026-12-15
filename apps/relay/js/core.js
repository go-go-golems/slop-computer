/* Relay core: the logic shared by the page and the node tests (UMD).
 * No DOM, no slop runtime: tool specs, the system prompt, session keys,
 * context building, partial JSON reading, widget normalizers, and the
 * RunReducer that turns an agent session's events into transcript parts.
 * See the SLOP3-046 design guide, sections 7.1 to 7.3. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RelayCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- sessions ---------- */
  const PROMPT_VERSION = 2;
  // A chat's model is a tier (fast, balanced, deep → the server's quick,
  // default, complex) or a model reference "provider/id" from limits().models.
  const TIERS = { fast: 'quick', balanced: 'default', deep: 'complex' };
  const TIER_LABEL = { quick: 'Fast', default: 'Balanced', complex: 'Deep' };
  // A chat's thinking level: '' (auto: the server's default for the model) or
  // one of the levels its model lists.
  const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'];
  // relay:p<P>:<chat>:<tier or model>:<level>:b<branch> (design 7.1). Settings
  // are fixed when a session opens, so everything that changes them is in the key.
  function sessionKey(chatId, model, level, branch) {
    return ['relay', 'p' + PROMPT_VERSION, chatId, TIERS[model] || model || 'default', level || 'auto', 'b' + (branch || 0)].join(':');
  }
  const isTier = model => Object.prototype.hasOwnProperty.call(TIERS, model);
  const refOf = e => e.provider + '/' + e.id;
  // The limits() entry behind a chat's model choice, or null.
  function modelEntry(models, model) {
    const list = models || [];
    if (isTier(model)) return list.find(m => m.tier === TIERS[model]) || list.find(m => m.tier === 'all') || null;
    return list.find(m => refOf(m) === model) || null;
  }
  // The thinking levels a model offers ([] for one without reasoning).
  const levelsOf = e => (e && e.reasoning !== false && Array.isArray(e.thinkingLevels) ? e.thinkingLevels.filter(l => LEVELS.includes(l)) : []);
  // A level the model accepts, else '' (auto).
  function fitLevel(models, model, level) {
    return level && levelsOf(modelEntry(models, model)).includes(level) ? level : '';
  }
  // agent.open() options for a choice. A model reference may carry any of the
  // model's levels as "provider/id:level"; effort only takes low|medium|high,
  // so a level travels in the reference. A tier with a level names the tier's
  // model. A reference the server does not list falls back to the default tier
  // (the server would do the same, silently): missing says so.
  function openOptions(models, model, level) {
    const e = modelEntry(models, model), lv = fitLevel(models, model, level);
    if (isTier(model)) {
      const o = { modelTier: TIERS[model] };
      if (lv && e && e.tier !== 'all') o.model = refOf(e) + ':' + lv;
      return { opts: o, entry: e, level: lv, missing: false };
    }
    if (!e && (models || []).length) return { opts: { modelTier: 'default' }, entry: modelEntry(models, 'balanced'), level: '', missing: true };
    return { opts: { modelTier: 'default', model: model + (lv ? ':' + lv : '') }, entry: e, level: lv, missing: false };
  }
  // How a choice reads in the composer: "Balanced · deepseek-4.1-flash", "GPT-6 Astra".
  function modelLabel(models, model) {
    const e = modelEntry(models, model);
    if (isTier(model)) return TIER_LABEL[TIERS[model]] + (e && e.tier !== 'all' ? ' · ' + (e.name || e.id) : '');
    return e ? e.name || e.id : String(model || '').split('/').pop();
  }

  /* ---------- sharing (SLOP3-048) ---------- */
  // Text in pieces of at most max UTF-16 units, never cut between the two
  // halves of a surrogate pair (the server's JSON would replace a lone half).
  function chunkText(str, max) {
    const out = [];
    let i = 0;
    while (i < str.length) {
      let j = Math.min(str.length, i + max);
      if (j < str.length) { const c = str.charCodeAt(j - 1); if (c >= 0xd800 && c <= 0xdbff) j--; }
      out.push(str.slice(i, j));
      i = j;
    }
    return out.length ? out : [''];
  }
  const HEX32 = /^[0-9a-f]{32}$/;
  // A share link's fragment: #share=<id>&key=<hex>&invite=<hex> → {id, key, invite}, or null.
  function parseShareHash(hash) {
    const q = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    const id = q.get('share') || '';
    if (!/^sh[0-9a-f]{32}$/.test(id)) return null;
    const hex = v => (HEX32.test(v || '') ? v : '');
    return { id, key: hex(q.get('key')), invite: hex(q.get('invite')) };
  }
  const shareHash = o => '#share=' + o.id + (o.key ? '&key=' + o.key : '') + (o.invite ? '&invite=' + o.invite : '');
  // What content from someone else may become: an http(s) link, an image
  // source that is an asset or an inline raster image, a Relay object id.
  const safeUrl = u => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');
  const IMG_SRC = /^(\/_blob\/[0-9A-Za-z_-]{8,80}|data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*)$/;
  const OBJ_ID = /^[A-Za-z]{1,3}[0-9a-z]{1,16}$/;

  /* ---------- embedding in an exported HTML file (SLOP3-047) ---------- */
  // JSON inside <script type="application/json">: nothing in it may close the
  // element or start an HTML comment, whatever the model wrote.
  const embedJson = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  // A script's source inside <script>: no </script, no <!-- (both are inert in JS as <\/ and <\!).
  const embedJs = src => src.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

  /* ---------- bytes ---------- */
  const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const byteLen = s => (enc ? enc.encode(s).length : Buffer.byteLength(s, 'utf8'));
  // Cut from the front (the oldest part) until the text fits.
  function fitBytes(text, max) {
    text = String(text);
    if (byteLen(text) <= max) return text;
    let t = text;
    while (byteLen(t) > max) t = t.slice(Math.max(1, Math.ceil(t.length * 0.1)));
    return '…' + t.slice(1);
  }
  function cut(s, n) { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '… [cut: ' + (s.length - n) + ' more characters]' : s; }

  /* ---------- a tiny YAML writer for tool results ---------- */
  function yamlScalar(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    const s = String(v);
    if (s === '' || /[:#\-\n"'{}\[\],&*!|>%@`]|^\s|\s$/.test(s) || /^(true|false|null|yes|no|~|[\d.+-]+)$/i.test(s)) return JSON.stringify(s);
    return s;
  }
  function toYAML(v, ind = '') {
    if (v instanceof Error) v = 'Error: ' + v.message;
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      return v.map(x => {
        if (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length) {
          const body = toYAML(x, ind + '  ');
          return ind + '- ' + body.slice(ind.length + 2);
        }
        return ind + '- ' + (x && typeof x === 'object' ? toYAML(x, ind + '  ').trimStart() : yamlScalar(x));
      }).join('\n');
    }
    if (v && typeof v === 'object') {
      const ks = Object.keys(v);
      if (!ks.length) return '{}';
      return ks.map(k => {
        const x = v[k];
        if (x && typeof x === 'object' && (Array.isArray(x) ? x.length : Object.keys(x).length)) return ind + k + ':\n' + toYAML(x, ind + '  ');
        if (typeof x === 'string' && x.includes('\n')) return ind + k + ': |\n' + x.split('\n').map(l => ind + '  ' + l).join('\n');
        return ind + k + ': ' + (x && typeof x === 'object' ? toYAML(x) : yamlScalar(x));
      }).join('\n');
    }
    return ind + yamlScalar(v);
  }

  /* ---------- partial JSON ---------- */
  // The string value of a top-level field of a JSON object whose text may be
  // cut anywhere (a tool's streaming arguments). Returns null until the
  // field's string has started.
  function partialJsonString(raw, field) {
    if (typeof raw !== 'string') return null;
    const re = new RegExp('"' + field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"\\s*:\\s*"', 'g');
    let m, at = -1, depth = 0;
    // only a top-level key: track brace depth up to each match
    while ((m = re.exec(raw))) {
      depth = depthAt(raw, m.index);
      if (depth === 1) { at = m.index + m[0].length; break; }
    }
    if (at < 0) return null;
    let out = '';
    for (let i = at; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '"') return out;
      if (ch !== '\\') { out += ch; continue; }
      const nx = raw[i + 1];
      if (nx === undefined) return out;
      const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };
      if (nx === 'u') {
        const hex = raw.slice(i + 2, i + 6);
        if (hex.length < 4) return out;
        out += String.fromCharCode(parseInt(hex, 16)); i += 5; continue;
      }
      out += map[nx] ?? nx; i++;
    }
    return out;
  }
  function depthAt(s, end) {
    let d = 0, inStr = false;
    for (let i = 0; i < end; i++) {
      const c = s[i];
      if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{' || c === '[') d++; else if (c === '}' || c === ']') d--;
    }
    return d;
  }

  /* ---------- line diff (counts for tool results) ---------- */
  function diffCounts(a, b) {
    const A = String(a).split('\n'), B = String(b).split('\n');
    if (A.length * B.length > 4e6) return { adds: B.length, dels: A.length };
    const n = A.length, m = B.length, dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const same = dp[0][0];
    return { adds: m - same, dels: n - same };
  }

  /* ---------- widgets ---------- */
  const WIDGET_KINDS = ['chart', 'stats', 'table', 'meter', 'calc', 'pricing'];
  const bad = msg => { const e = new Error(msg); e.forModel = true; return e; };
  const num = (v, name) => { const n = typeof v === 'string' ? Number(v.replace(/[$,%\s]/g, '')) : v; if (typeof n !== 'number' || !isFinite(n)) throw bad(name + ' must be a number; got ' + JSON.stringify(v)); return n; };
  const str = (v, name, max = 200) => { if (v === undefined || v === null) throw bad(name + ' is required'); return String(v).slice(0, max); };
  // Each normalizer takes the model's props (the schema's names) and returns
  // {props, state, summary}: props in the renderer's shape (views.js WIDGETS).
  const WIDGET_NORMALIZERS = {
    chart(p) {
      const rows = p.rows;
      if (!Array.isArray(rows) || !rows.length || typeof rows[0] !== 'object') throw bad('props.rows must be a non-empty array of objects, one per x value; got ' + (Array.isArray(rows) ? rows.length + ' rows' : typeof rows));
      if (rows.length > 500) throw bad('props.rows has ' + rows.length + ' rows; at most 500');
      const x = str(p.x, 'props.x');
      if (!(x in rows[0])) throw bad('props.x is "' + x + '" but the rows have no such field; fields: ' + Object.keys(rows[0]).join(', '));
      let ys = Array.isArray(p.ys) ? p.ys.map(String) : p.ys ? [String(p.ys)] : Object.keys(rows[0]).filter(k => k !== x && typeof rows[0][k] === 'number');
      if (!ys.length || ys.length > 6) throw bad('props.ys must name 1 to 6 numeric fields of the rows');
      const clean = rows.map((r, i) => { const o = { [x]: r[x] }; for (const k of ys) o[k] = num(r[k], 'rows[' + i + '].' + k); return o; });
      const labels = Array.isArray(p.labels) && p.labels.length === ys.length ? p.labels.map(String) : ys;
      const format = ['usd', 'number', 'percent'].includes(p.format) ? p.format : 'number';
      return { props: { rows: clean, x, ys, labels, format }, state: {}, summary: rows.length + ' rows, ' + ys.length + ' series (' + ys.join(', ') + ')' };
    },
    stats(p) {
      const items = p.items;
      if (!Array.isArray(items) || !items.length || items.length > 8) throw bad('props.items must be an array of 1 to 8 {label, value, detail?}');
      const out = items.map((it, i) => ({ l: str(it.label ?? it.l, 'items[' + i + '].label', 60), n: str(it.value ?? it.n, 'items[' + i + '].value', 40), d: it.detail ?? it.d ? String(it.detail ?? it.d).slice(0, 120) : null }));
      return { props: { items: out }, state: {}, summary: out.map(o => o.l + ' ' + o.n).join(', ') };
    },
    table(p) {
      const rows = p.rows;
      let cols = p.columns ?? p.cols;
      if (!Array.isArray(rows) || !rows.length) throw bad('props.rows must be a non-empty array (objects keyed by column, or arrays in column order)');
      if (rows.length > 1000) throw bad('props.rows has ' + rows.length + ' rows; at most 1000');
      if (!Array.isArray(cols) || !cols.length) cols = Array.isArray(rows[0]) ? rows[0].map((_, i) => 'col' + (i + 1)) : Object.keys(rows[0]);
      const cs = cols.map((c, i) => typeof c === 'string' ? { k: 'c' + i, l: c } : { k: 'c' + i, l: str(c.label ?? c.key ?? c.name, 'columns[' + i + '].label', 60), key: c.key });
      const keys = cols.map(c => typeof c === 'string' ? c : (c.key ?? c.label ?? c.name));
      const out = rows.map(r => { const o = {}; cs.forEach((c, i) => { const v = Array.isArray(r) ? r[i] : r[keys[i]]; o[c.k] = v; }); return o; });
      cs.forEach(c => { c.n = out.every(o => typeof o[c.k] === 'number'); delete c.key; });
      return { props: { cols: cs, rows: out }, state: {}, summary: out.length + ' rows × ' + cs.length + ' columns' };
    },
    meter(p) {
      let sc = p.scores;
      if (Array.isArray(sc)) sc = Object.fromEntries(sc.map(s => [s.label ?? s.name, s.value ?? s.score]));
      if (!sc || typeof sc !== 'object' || !Object.keys(sc).length) throw bad('props.scores must be an object {name: 0..100} or [{label, value}]');
      const out = {};
      for (const [k, v] of Object.entries(sc).slice(0, 20)) out[String(k).slice(0, 60)] = Math.max(0, Math.min(100, num(v, 'scores.' + k)));
      const target = p.target === undefined ? 60 : Math.max(0, Math.min(100, num(p.target, 'props.target')));
      return { props: { scores: out }, state: { target }, summary: Object.keys(out).length + ' scores, target ' + target };
    },
    calc(p) {
      const P = p.principal === undefined ? 400000 : num(p.principal, 'props.principal');
      const rate = p.rate === undefined ? 6.25 : num(p.rate, 'props.rate');
      const years = p.years === undefined ? 30 : num(p.years, 'props.years');
      return { props: {}, state: { P, rate, years: [10, 15, 20, 30].includes(years) ? years : 30 }, summary: 'mortgage calculator, principal ' + P + ', rate ' + rate + '%, ' + years + ' years' };
    },
    pricing(p) {
      let plans = p.plans;
      if (Array.isArray(plans)) plans = Object.fromEntries(plans.map(x => [x.name ?? x.label, x.perSeat ?? x.price]));
      if (!plans || typeof plans !== 'object' || !Object.keys(plans).length) plans = { Free: 0, Pro: 20, Team: 30 };
      const out = {};
      for (const [k, v] of Object.entries(plans).slice(0, 5)) out[String(k).slice(0, 30)] = num(v, 'plans.' + k);
      const names = Object.keys(out);
      const seats = p.seats === undefined ? 25 : Math.max(1, Math.min(500, Math.round(num(p.seats, 'props.seats'))));
      return { props: { plans: out }, state: { plan: names[Math.min(1, names.length - 1)], seats }, summary: names.length + ' plans (' + names.join(', ') + '), ' + seats + ' seats' };
    },
  };
  function normalizeWidget(kind, props) {
    if (!WIDGET_KINDS.includes(kind)) throw bad('kind must be one of ' + WIDGET_KINDS.join(', ') + '; got ' + JSON.stringify(kind));
    return WIDGET_NORMALIZERS[kind](props && typeof props === 'object' ? props : {});
  }

  /* ---------- ask_user fields ---------- */
  const FIELD_TYPES = ['text', 'select', 'toggle', 'range', 'daterange'];
  function normalizeFields(fields) {
    if (!Array.isArray(fields) || !fields.length || fields.length > 12) throw bad('fields must be an array of 1 to 12 {name, label, type, options?, min?, max?, step?, value?}');
    const seen = new Set();
    return fields.map((f, i) => {
      const k = str(f.name ?? f.k, 'fields[' + i + '].name', 40).replace(/[^\w-]/g, '_');
      if (seen.has(k)) throw bad('fields[' + i + '].name "' + k + '" is used twice'); seen.add(k);
      const type = FIELD_TYPES.includes(f.type) ? f.type : 'text';
      const o = { k, label: str(f.label ?? f.name, 'fields[' + i + '].label', 120), type };
      if (type === 'select') {
        if (!Array.isArray(f.options) || !f.options.length) throw bad('fields[' + i + '] is a select and needs options');
        o.options = f.options.map(x => String(x).slice(0, 80)).slice(0, 30);
        o.value = o.options.includes(String(f.value)) ? String(f.value) : o.options[0];
      } else if (type === 'toggle') o.value = !!f.value;
      else if (type === 'range') {
        o.min = f.min === undefined ? 0 : num(f.min, 'min'); o.max = f.max === undefined ? 100 : num(f.max, 'max'); o.step = f.step === undefined ? 1 : num(f.step, 'step');
        o.unit = f.unit ? String(f.unit).slice(0, 8) : '';
        o.value = f.value === undefined ? o.min : Math.max(o.min, Math.min(o.max, num(f.value, 'value')));
      } else if (type === 'daterange') o.value = Array.isArray(f.value) && f.value.length === 2 ? f.value.map(String) : ['', ''];
      else o.value = f.value === undefined ? '' : String(f.value).slice(0, 2000);
      return o;
    });
  }

  /* ---------- the tool catalog ---------- */
  // writes: Read-only blocks it. interactive: already a question to the person,
  // so Ask mode does not ask again. waitsForPerson: the run waits for an answer
  // (registered with mode 'human'). At most 16 tools (limits().tools.maxCount).
  const obj = (properties, required) => ({ type: 'object', properties, required: required || [] });
  const S_ = (description, extra) => Object.assign({ type: 'string', description }, extra || {});
  const TOOL_SPECS = [
    { name: 'show_widget', writes: false,
      description: 'Show an interactive widget inline in the chat. Prefer this over a Markdown table of numbers. kinds and their props: chart {rows: [{<x>: label, <series>: number,…}], x: field name of the x axis, ys: [numeric field names, 1-6], labels?: [legend names], format?: "usd"|"number"|"percent"}; stats {items: [{label, value, detail?}], 1-8}; table {columns: [names or {key, label}], rows: [objects keyed by column, or arrays]}; meter {scores: {name: 0-100}, target?: 0-100}; calc {principal?, rate? (percent), years? (10|15|20|30)}: a mortgage calculator; pricing {plans: {name: price per seat per month}, seats?}. Returns a short confirmation.',
      inputSchema: obj({ kind: S_('chart, stats, table, meter, calc or pricing', { enum: WIDGET_KINDS }), title: S_('a short title'), props: { type: 'object', description: 'the widget\'s data; see the description for each kind' } }, ['kind', 'title', 'props']) },
    { name: 'create_artifact', writes: true,
      description: 'Create an artifact: a small app the person can use, as ONE complete HTML document with inline CSS and JavaScript (no external files unless asked). It runs in a sandboxed frame beside the chat. Returns the artifact id; use it with update_artifact.',
      inputSchema: obj({ title: S_('a short title'), code: S_('the complete HTML document, starting with <!doctype html>'), note: S_('one line: what this version does') }, ['title', 'code']) },
    { name: 'update_artifact', writes: true,
      description: 'Make a new version of an existing artifact. code is the FULL new HTML document, not a patch; the person sees a diff against the previous version. Read the current code first with read_artifact if it is not in your context.',
      inputSchema: obj({ id: S_('the artifact id, for example a7'), code: S_('the complete new HTML document'), note: S_('one line: what changed') }, ['id', 'code']) },
    { name: 'read_artifact', writes: false,
      description: 'Read an artifact\'s code (the latest version, or a given one).',
      inputSchema: obj({ id: S_('the artifact id'), version: { type: 'number', description: 'version number, 1-based; default the latest' } }, ['id']) },
    { name: 'create_doc', writes: true,
      description: 'Start a long document: a title and an outline of sections, each with the intent of what it will say. The doc opens beside the chat with every section pending. Then write each section with write_doc_section, one call per section. Keep a doc under 30,000 words.',
      inputSchema: obj({ title: S_('the document title'), sections: { type: 'array', description: '2 to 20 sections', items: obj({ heading: S_('section heading'), intent: S_('one line: what this section will say') }, ['heading']) } }, ['title', 'sections']) },
    { name: 'write_doc_section', writes: true,
      description: 'Write (replace) or append to one section of a doc, in Markdown. A heading that is not in the outline is added at the end.',
      inputSchema: obj({ id: S_('the doc id, for example d2'), heading: S_('the section heading, exactly as in the outline'), markdown: S_('the section body in Markdown, without the heading'), mode: S_('replace (default) or append', { enum: ['replace', 'append'] }) }, ['id', 'heading', 'markdown']) },
    { name: 'read_doc', writes: false,
      description: 'Read a doc as Markdown.',
      inputSchema: obj({ id: S_('the doc id') }, ['id']) },
    { name: 'list_workspace', writes: false,
      description: 'List the person\'s workspace: chats, artifacts, docs, widgets and images, newest first, with ids. Filter by type or by text in the title.',
      inputSchema: obj({ type: S_('chat, artifact, doc, widget or image'), query: S_('text the title contains') }) },
    { name: 'run_js', writes: false,
      description: 'Run JavaScript (the body of an async function) in an isolated worker, to compute or check something. env holds a read-only copy of the workspace: env.artifacts.list(), env.artifacts.get(idOrTitle) → {id, title, versions, code}, env.docs.list(), env.docs.get(idOrTitle) → {id, title, markdown}, env.chats.list(), env.images.list(). No DOM and no network. return a value to send it back (as YAML, cut at 9,000 characters) with console.log lines. Times out after 10 s.',
      inputSchema: obj({ code: S_('JavaScript, the body of an async function; use return'), label: S_('three to eight words saying what this step does') }, ['code']) },
    { name: 'ask_user', writes: false, interactive: true, waitsForPerson: true,
      description: 'Ask the person to fill in a short form, and wait for the answers. Use it when you need several answers at once. field types: text, select (with options), toggle, range (min, max, step, unit), daterange. Returns the values as JSON, or "declined".',
      inputSchema: obj({ title: S_('what the form is for'), fields: { type: 'array', items: obj({ name: S_('key in the result'), label: S_('label shown'), type: S_('text, select, toggle, range or daterange'), options: { type: 'array', items: { type: 'string' } }, min: { type: 'number' }, max: { type: 'number' }, step: { type: 'number' }, unit: { type: 'string' }, value: {} }, ['name', 'label']) }, submit: S_('the submit button label') }, ['title', 'fields']) },
    { name: 'confirm', writes: false, interactive: true, waitsForPerson: true,
      description: 'Ask the person to approve something before you do it (for example a broad change). Returns "approved" or "declined".',
      inputSchema: obj({ title: S_('the question'), items: { type: 'array', items: { type: 'string' }, description: 'what will happen, one line each' } }, ['title']) },
    { name: 'offer_choices', writes: false, interactive: true,
      description: 'Show 2 to 5 follow-up buttons under your answer; clicking one sends its message as the person. Does not wait.',
      inputSchema: obj({ options: { type: 'array', items: obj({ label: S_('button text'), message: S_('the message sent when clicked') }, ['label']) } }, ['options']) },
    { name: 'analyze_image', writes: false,
      description: 'Look at an image of the workspace (attached, uploaded or made by a tool): returns the image itself so you can see it, with its size, ratio, brightness, contrast, saturation and palette.',
      inputSchema: obj({ id: S_('the image id, for example i9') }, ['id']) },
    { name: 'edit_image', writes: true,
      description: 'Edit an image into a NEW image (the original stays): crop (arg: "square", or "x,y,w,h" as fractions 0-1), grayscale, posterize (arg: levels 2-8), invert, resize (arg: max side in pixels). Returns the new image so you can see it, and its id.',
      inputSchema: obj({ id: S_('the image id'), op: S_('crop, grayscale, posterize, invert or resize', { enum: ['crop', 'grayscale', 'posterize', 'invert', 'resize'] }), arg: S_('the operation\'s argument, if any') }, ['id', 'op']) },
    { name: 'render_svg', writes: true,
      description: 'Render an SVG you write (a plot, a diagram, a poster) to a PNG image in the workspace. Returns the image so you can check it, and its id.',
      inputSchema: obj({ title: S_('file name, for example revenue.png'), svg: S_('a complete <svg> element with width, height or viewBox'), width: { type: 'number', description: 'output width in pixels, default 800, at most 2000' } }, ['title', 'svg']) },
    { name: 'spawn_subagents', writes: false,
      description: 'Run 2 to 4 subagents in parallel, each in its own new chat with the same tools (except this one), and wait for all of them. Give each a self-contained prompt. Returns each one\'s final answer.',
      inputSchema: obj({ tasks: { type: 'array', items: obj({ title: S_('short title of the subagent\'s chat'), prompt: S_('the complete instructions') }, ['title', 'prompt']) } }, ['tasks']) },
  ];
  const TOOL_BY_NAME = Object.fromEntries(TOOL_SPECS.map(t => [t.name, t]));

  const SYSTEM = [
    'You are Relay, the model inside a workbench. Your answers appear in a chat, and they can contain more than text: interactive widgets, artifacts (small HTML apps), long documents, forms, images and subagents, all made with your tools. Everything you make is also listed in the person\'s workspace and can be opened in tiles beside the chat.',
    '',
    'How to work:',
    '- Show rather than describe. Numbers that compare or change over time go in show_widget (chart, stats, table, meter); an interactive tool or calculator the person asked for is an artifact (create_artifact).',
    '- An artifact is ONE complete HTML document with inline CSS and JS, no external files unless the person asks. Keep it tidy and usable at 600 to 1200 pixels wide. To change one, call update_artifact with the FULL new document; read_artifact first if its code is not in your context.',
    '- Long writing (specs, reports, guides) goes in a doc: create_doc with the outline, then one write_doc_section per section, in order. Say in the chat what the doc is; do not paste it.',
    '- Refer to objects by the ids given in the [workspace] context or by list_workspace (a7, d2, i9). Titles are not unique.',
    '- Use ask_user when you need several answers before you can go on, and confirm before a broad or destructive change. offer_choices adds follow-up buttons after your answer.',
    '- Images: attached images are listed under [attached]. analyze_image shows you an image again with its measurements; edit_image and render_svg make new images and show them to you, so check the result.',
    '- spawn_subagents splits independent research or drafting into parallel chats; give each a complete prompt and combine their answers.',
    '- run_js computes things over a read-only copy of the workspace; it has no network and no DOM.',
    '- Modes, given as [mode] in context: auto (your steps run), ask (the person approves each step; a declined step must not be retried: ask what they prefer), read (steps that change the workspace are blocked: say what you would change).',
    '- Keep the prose short when an object carries the content. Use Markdown. When a tool returns an error, read it and fix the call instead of repeating it.',
  ].join('\n');

  /* ---------- context ---------- */
  // design 7.3: [mode], [workspace] (newest objects with ids), [attached].
  function buildContext({ mode, objects = [], attached = [], extra }) {
    const lines = ['[mode] ' + (mode === 'read' ? 'read' : mode === 'ask' ? 'ask' : 'auto')];
    const work = objects.filter(o => o.type !== 'chat').slice(0, 24);
    if (work.length) {
      const counts = {};
      objects.forEach(o => { if (o.type !== 'chat') counts[o.type] = (counts[o.type] || 0) + 1; });
      lines.push('[workspace] ' + Object.entries(counts).map(([k, n]) => n + ' ' + k + (n > 1 ? 's' : '')).join(', ') + ' (newest first; ids for tools)');
      for (const o of work) lines.push('  ' + describeObject(o));
    }
    if (attached.length) {
      lines.push('[attached] ' + attached.length + (attached.length > 1 ? ' images' : ' image') + ' with this message');
      for (const im of attached) lines.push('  ' + describeObject(im));
    }
    if (extra) lines.push(extra);
    return lines.join('\n');
  }
  function describeObject(o) {
    const t = JSON.stringify(String(o.title || '').slice(0, 80));
    switch (o.type) {
      case 'artifact': return 'artifact ' + o.id + ' ' + t + ' v' + (o.versions?.length || 0) + (o.versions?.length ? ', ' + o.versions[o.versions.length - 1].lines + ' lines' : '');
      case 'doc': return 'doc ' + o.id + ' ' + t + ' rev ' + (o.rev || 1) + ', ' + (o.sections?.length || 0) + ' sections' + (o.sections?.some(s => s.state !== 'done') ? ' (' + o.sections.filter(s => s.state !== 'done').length + ' pending)' : '');
      case 'widget': return 'widget ' + o.id + ' ' + t + ' (' + o.kind + ')';
      case 'image': return 'image ' + o.id + ' ' + t + ' ' + o.w + 'x' + o.h + (o.source ? ' (' + o.source + ')' : '');
      case 'chat': return 'chat ' + o.id + ' ' + t;
      default: return o.type + ' ' + o.id + ' ' + t;
    }
  }
  // A fresh session gets the chat's earlier transcript once (design 7.1).
  function seedContext(transcript, live, maxBytes = 60000) {
    if (!transcript.length) return fitBytes(live, maxBytes);
    const lines = transcript.map(t => (t.role === 'user' ? 'Person: ' : 'Relay: ') + (t.text || '').trim()
      + (t.tools && t.tools.length ? '\n  [steps] ' + t.tools.join('; ') : '')
      + (t.objects && t.objects.length ? '\n  [made] ' + t.objects.join('; ') : ''));
    const head = '[earlier in this chat; it is not in your history, so here it is]\n';
    const tail = '\n[end of the earlier part]\n\n' + live;
    const budget = maxBytes - byteLen(head) - byteLen(tail) - 8;
    const body = budget > 200 ? fitBytes(lines.join('\n\n'), budget) : '';
    return head + body + tail;
  }

  /* ---------- the run reducer ---------- */
  // Turns the event stream of one run into parts (design 7.2). hooks:
  //   newPart(part)                      a part was appended (the caller assigns ids/bus fields)
  //   bump(part)                         a part changed
  //   log(type, data, cat, sum)          one line for the Events tile
  //   now()                              milliseconds, for durations
  const TOOL_RANK = { input: 0, pending: 1, ask: 2, run: 3, ok: 4, err: 4, declined: 4, stopped: 4, blocked: 4 };
  const APPEND = new Set(['CHAT_STREAM_PATCH_MODE_APPEND', 'CHAT_STREAM_PATCH_MODE_UNSPECIFIED', '', undefined, null]);
  const STREAMED_FIELD = { create_artifact: 'code', update_artifact: 'code', write_doc_section: 'markdown', run_js: 'code', render_svg: 'svg' };
  const evNum = v => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : 0);
  const shortJSON = (v, n = 90) => { let s; try { s = typeof v === 'string' ? v : JSON.stringify(v); } catch { s = String(v); } s = String(s).replace(/\s+/g, ' '); return s.length > n ? s.slice(0, n) + '…' : s; };

  class RunReducer {
    constructor(parts, hooks) {
      this.parts = parts;
      this.hooks = hooks;
      this.runId = '';
      this.segs = new Map();   // segment messageId -> part
      this.tools = new Map();  // toolCallId -> part
      this.usage = { input: 0, output: 0, cached: 0, rounds: 0 };
      this.model = '';
      this.status = 'running';
      this.error = null;
      this.truncated = false;
    }
    now() { return this.hooks.now ? this.hooks.now() : Date.now(); }
    // Does this event name another run? (design 7.2, "Belonging")
    foreign(p) {
      if (!this.runId) return false;
      const id = typeof p.messageId === 'string' ? p.messageId : '';
      // chat-msg-<run>, chat-msg-<run>-user, chat-msg-<run>:text:…, chat-msg-<run>:thinking:…
      if (/^chat-msg-/.test(id)) {
        const run = id.split(':')[0].replace(/-user$/, '');
        if (run !== this.runId) return true;
      }
      if (p.parentMessageId && p.parentMessageId !== this.runId) return true;
      return false;
    }
    apply(ev) {
      if (!ev || !ev.name) return false;
      const p = ev.payload || {};
      if (ev.name === 'ChatRunStarted' && !this.runId) this.runId = p.messageId || '';
      else if (this.foreign(p)) return false;
      const L = (type, cat, sum) => this.hooks.log(type, p, cat, sum);
      switch (ev.name) {
        case 'ChatUserMessageAccepted': L('message_accepted', 'meta', 'the server accepted the message'); return true;
        case 'ChatRunStarted': this.model = p.model || ''; L('message_start', 'meta', (p.model || 'model') + ' · run started'); return true;
        case 'ChatReasoningSegmentStarted': case 'ChatReasoningPatch': case 'ChatReasoningSegmentFinished':
          return this.segment('think', ev.name, p);
        case 'ChatTextSegmentStarted': case 'ChatTextPatch': case 'ChatTextSegmentFinished':
          return this.segment('text', ev.name, p);
        case 'ChatToolCallStarted': { const t = this.tool(p.toolCallId, p.toolName); L('tool_use_start', 'tool', 'tool_use · ' + (p.toolName || t?.name || '')); return !!t; }
        case 'ChatToolArgumentsPatch': return this.args(p.toolCallId, p.arguments, p.mode);
        case 'ChatToolCallRequested': { const t = this.tool(p.toolCallId, p.toolName); if (t && p.input !== undefined && !t.raw) this.setInput(t, p.input); this.advance(t, 'pending'); L('tool_use_ready', 'tool', 'tool_use ready · ' + (t?.name || '')); return true; }
        case 'ChatFrontendToolCallRequested': { const t = this.tool(p.toolCallId, p.toolName); if (t && p.input !== undefined) this.setInput(t, p.input); this.advance(t, 'pending'); L('tool_execution', 'tool', 'the page runs ' + (t?.name || '')); return true; }
        case 'ChatFrontendToolResultReceived': { const t = this.tools.get(p.toolCallId); L('tool_result', p.status === 'error' ? 'error' : 'tool', (p.status || 'success') + ' · ' + shortJSON(p.result ?? p.error, 60)); if (t && t.state === 'run') { t.state = p.status === 'error' ? 'err' : 'ok'; this.hooks.bump(t); } return true; }
        case 'ChatProviderCallFinished': {
          const u = p.usage || {};
          this.usage.input += evNum(u.inputTokens); this.usage.output += evNum(u.outputTokens); this.usage.cached += evNum(u.cachedTokens) + evNum(u.cacheReadInputTokens); this.usage.rounds++;
          L('provider_call', 'meta', 'round ' + this.usage.rounds + ' · ' + evNum(u.inputTokens) + ' in · ' + evNum(u.outputTokens) + ' out' + (p.durationMs ? ' · ' + evNum(p.durationMs) + ' ms' : '') + (p.finishClass ? ' · ' + p.finishClass : ''));
          return true;
        }
        case 'ChatRunFinished': this.truncated = !!p.truncated; return this.end('done', 'end_turn' + (p.truncated ? ' · truncated' : ''));
        case 'ChatRunStopped': return this.end('stopped', 'stopped');
        case 'ChatRunFailed': this.error = { code: p.code || 'upstream_error', message: p.error || 'the run failed' }; return this.end('error', 'error · ' + (p.code || '') + ' ' + (p.error || ''));
        default: L(ev.name, 'meta', ''); return false;
      }
    }
    segment(kind, name, p) {
      const id = p.messageId || kind + ':' + this.parts.length;
      let part = this.segs.get(id);
      const finished = /SegmentFinished$/.test(name);
      if (!part) {
        if (finished && !(p.content || p.text)) return false;
        part = kind === 'think' ? { t: 'think', text: '', t0: this.now(), done: false } : { t: 'text', md: '', live: true };
        this.segs.set(id, part); this.parts.push(part); this.hooks.newPart(part);
        this.hooks.log('content_block_start', p, kind === 'think' ? 'thinking' : 'text', kind === 'think' ? 'thinking' : 'text');
      }
      const field = kind === 'think' ? 'text' : 'md';
      if (/Patch$/.test(name)) {
        const t = typeof p.text === 'string' ? p.text : '';
        part[field] = APPEND.has(p.mode) ? part[field] + t : t;
        this.hooks.log('content_block_delta', p, kind === 'think' ? 'thinking' : 'text', JSON.stringify(shortJSON(t, 70)));
      } else if (finished) {
        const final = typeof p.content === 'string' && p.content ? p.content : typeof p.text === 'string' && p.text ? p.text : null;
        if (final !== null) part[field] = final;
        if (kind === 'think') { part.done = true; part.t1 = this.now(); } else part.live = false;
        this.hooks.log('content_block_stop', p, kind === 'think' ? 'thinking' : 'text', kind === 'think' ? 'thinking · ' + (((part.t1 || this.now()) - part.t0) / 1000).toFixed(1) + ' s' : 'text · ' + part.md.length + ' chars');
      }
      this.hooks.bump(part);
      return true;
    }
    // The card for a tool call; created on the first event or execute that names it.
    tool(callId, name) {
      if (!callId) return null;
      let t = this.tools.get(callId);
      if (!t) {
        // a text segment that was streaming is complete once a tool call starts
        for (const s of this.segs.values()) if (s.t === 'text' && s.live) { s.live = false; this.hooks.bump(s); }
        t = { t: 'tool', callId, name: name || '', input: '', raw: '', lang: 'json', state: 'input', output: null, writes: !!(TOOL_BY_NAME[name] && TOOL_BY_NAME[name].writes), t0: this.now() };
        this.tools.set(callId, t); this.parts.push(t); this.hooks.newPart(t);
      } else if (name && !t.name) { t.name = name; t.writes = !!(TOOL_BY_NAME[name] && TOOL_BY_NAME[name].writes); }
      this.hooks.bump(t);
      return t;
    }
    args(callId, delta, mode) {
      const t = this.tool(callId);
      if (!t) return false;
      t.raw = APPEND.has(mode) ? t.raw + (delta || '') : (delta || '');
      const f = STREAMED_FIELD[t.name];
      const s = f ? partialJsonString(t.raw, f) : null;
      t.streamed = s;
      t.input = s !== null ? s : t.raw;
      t.lang = s !== null ? (f === 'markdown' ? 'md' : f === 'code' && t.name === 'run_js' ? 'js' : 'html') : 'json';
      if (this.hooks.onArgs) this.hooks.onArgs(t);
      this.hooks.bump(t);
      return true;
    }
    setInput(t, input) {
      if (!t) return;
      t.args = input;
      const f = STREAMED_FIELD[t.name];
      if (f && input && typeof input[f] === 'string') { t.input = input[f]; t.lang = f === 'markdown' ? 'md' : t.name === 'run_js' ? 'js' : 'html'; }
      else { t.input = shortInput(input); t.lang = 'json'; }
      this.hooks.bump(t);
    }
    // Tool states only move forward (design 7.2, "Two writers, one card").
    advance(t, state) {
      if (!t) return false;
      if ((TOOL_RANK[state] ?? 0) <= (TOOL_RANK[t.state] ?? 0)) return false;
      t.state = state; if (state === 'run') t.tr = this.now();
      this.hooks.bump(t);
      return true;
    }
    end(status, sum) {
      this.status = status;
      this.hooks.log('message_delta', { usage: this.usage, status }, status === 'error' ? 'error' : 'meta', sum + ' · ' + this.usage.output + ' tokens out');
      this.closeLive(status);
      this.hooks.log('message_stop', {}, 'meta', '');
      return true;
    }
    // Close every part that is still live (end of run, stop, failure).
    closeLive(status) {
      for (const p of this.parts) {
        if (p.t === 'think' && !p.done) { p.done = true; p.t1 = this.now(); this.hooks.bump(p); }
        if (p.t === 'text' && p.live) { p.live = false; this.hooks.bump(p); }
        if (p.t === 'tool' && TOOL_RANK[p.state] < 4) { p.state = status === 'done' ? 'ok' : 'stopped'; this.hooks.bump(p); }
      }
    }
  }
  function shortInput(input) {
    if (input === undefined || input === null) return '';
    if (typeof input === 'string') return input;
    try { return JSON.stringify(input, null, 1).replace(/\n\s*/g, ' ').slice(0, 4000); } catch { return String(input); }
  }

  /* ---------- starters ---------- */
  const STARTERS = [
    { id: 'widgets', group: 'Inline', title: 'Inline widgets', blurb: 'a chart, stats and a calculator in the reply', prompt: 'Show me what inline widgets look like: chart a made-up revenue and cost by month for the last six months, add a few headline stats, and a mortgage calculator.' },
    { id: 'table', group: 'Inline', title: 'Sortable table', blurb: 'data as a table widget', prompt: 'Make a sortable table of the ten largest countries by area, with population and capital.' },
    { id: 'artifact', group: 'Artifacts', title: 'Build an artifact', blurb: 'a small HTML app beside the chat', prompt: 'Build a mortgage calculator app: sliders for principal, rate and years, the monthly payment, total interest, and a bar per year of principal against interest.' },
    { id: 'artedit', group: 'Artifacts', title: 'Edit the artifact', blurb: 'v2 of the newest artifact, with a diff', prompt: 'Edit the newest artifact: let the rate go to 12%, show money as currency, and add an extra-payment slider.' },
    { id: 'doc', group: 'Docs', title: 'Write a long doc', blurb: 'a spec written section by section', prompt: 'Write a spec for an offline mode in a notes app: summary, sync model, conflicts, edge cases, rollout. Use a doc.' },
    { id: 'form', group: 'Ask the person', title: 'Ask with a form', blurb: 'the run waits for your answers', prompt: 'Help me plan a team offsite. Ask me what you need to know in one form first.' },
    { id: 'ask', group: 'Ask the person', title: 'Approve each step', blurb: 'Ask mode: every step waits for you', prompt: 'Make a small artifact that shows the current time, then a doc that explains how it works.', mode: 'ask' },
    { id: 'readonly', group: 'Ask the person', title: 'Read-only', blurb: 'edits are blocked; the model says what it would do', prompt: 'Update the newest artifact to use a dark theme.', mode: 'read' },
    { id: 'agents', group: 'Agents', title: 'Subagents', blurb: 'parallel helpers, one summary', prompt: 'Use subagents to draft onboarding steps for three fictional products (a chat app, a docs site, a notes app) in parallel, then compare them in a table.' },
    { id: 'code', group: 'Tools', title: 'Run code', blurb: 'run_js over your workspace', prompt: 'Use run_js to count the artifacts and docs in my workspace and the total number of lines of artifact code, then show the result as stats.' },
    { id: 'vision', group: 'Images', title: 'Describe an image', blurb: 'attaches the harbour sample', prompt: 'Describe this image: composition, palette and mood.', attach: 'harbour' },
    { id: 'imgedit', group: 'Images', title: 'Edit an image', blurb: 'crop and posterize the poster sample', prompt: 'Crop this to a square, then posterize it to four levels, and tell me how the result differs.', attach: 'poster' },
    { id: 'plot', group: 'Images', title: 'Plot as an image', blurb: 'an SVG plot rendered to PNG', prompt: 'Plot y = sin(x) and y = cos(x) from 0 to 2π as an SVG with axes and a legend, render it to an image, and check it.' },
  ];

  return {
    embedJson, embedJs, chunkText, parseShareHash, shareHash, safeUrl, IMG_SRC, OBJ_ID, PROMPT_VERSION, TIERS, TIER_LABEL, LEVELS, sessionKey, isTier, modelEntry, levelsOf, fitLevel, openOptions, modelLabel, SYSTEM,
    byteLen, fitBytes, cut, toYAML, partialJsonString, diffCounts,
    WIDGET_KINDS, normalizeWidget, normalizeFields,
    TOOL_SPECS, TOOL_BY_NAME, buildContext, describeObject, seedContext,
    RunReducer, TOOL_RANK, STARTERS,
  };
});
