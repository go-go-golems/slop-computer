/* ---------- the database's document shapes (SLOP3-046; moved here in SLOP3-049) ----------
 * What Relay saves for a chat, a message (and its parts) and an object.
 * store.js saves them; export.js's bundleData builds the export bundle and
 * a share's snapshot from them, in Relay and in relay-share; restoreBundle
 * (ui.js) reads them back. Pure: no storage here. */
const DOCS = {
  chat(c) {
    return { title: c.title, created: c.created, updated: c.updated || Date.now(), parent: c.parent || null, model: c.model, mode: c.mode, level: c.level || '',
      branch: c.branch || 0, branchSeq: c.branchSeq || 0, auto: !!c.auto, count: c.msgs.length, last: lastLine(c).slice(0, 160) };
  },
  part(p) {
    const o = {};
    for (const [k, v] of Object.entries(p)) {
      if (k.startsWith('_') || k === 'after' || k === 'v' || k === 'raw' || k === 'streamed' || k === 'open' || typeof v === 'function') continue;
      o[k] = v;
    }
    if (o.t === 'tool') { if (typeof o.output === 'string') o.output = RelayCore.cut(o.output, 4000); if (typeof o.input === 'string') o.input = RelayCore.cut(o.input, 12000); delete o.args; }
    return o;
  },
  msg(c, m) {
    const body = { chat: c.id, n: m.n ?? c.msgs.indexOf(m), role: m.role, status: m.status === 'streaming' ? 'stopped' : m.status, bi: m.bi,
      branches: m.branches.map(b => b.map(p => this.part(p))), created: m.created || Date.now(),
      ms: m.ms || 0, inTok: m.inTok || 0, tokens: m.tokens || 0, modelName: m.modelName || '', model: m.model || '', prompt: m.prompt || '', images: m.images || [], agent: m.agent || null, branchOf: m.branchOf || null };
    // keep every message document well under the 256 KiB limit
    let s = JSON.stringify(body);
    if (s.length > 200000) {
      for (const b of body.branches) for (const p of b) { if (p.t === 'tool') { p.input = RelayCore.cut(p.input, 1000); p.output = RelayCore.cut(p.output, 1000); } if (p.t === 'text' && p.md.length > 60000) p.md = RelayCore.cut(p.md, 60000); }
      body.cut = true;
    }
    return body;
  },
  obj(o) {
    const base = { type: o.type, title: o.title, chat: o.chat || null, created: o.created || Date.now(), updated: Date.now() };
    if (o.type === 'artifact') return { ...base, versions: o.versions.map((v, i) => ({ n: i + 1, note: v.note || '', lines: v.lines ?? String(v.code || '').split('\n').length, at: v.at || Date.now() })) };
    if (o.type === 'doc') return { ...base, rev: o.rev, at: o.at || '', sections: o.sections.map(s => ({ id: s.id, h: s.h, intent: s.intent || '', body: s.body || '', state: s.state === 'writing' ? 'done' : s.state })) };
    if (o.type === 'widget') return { ...base, kind: o.kind, props: o.props, state: o.state || {}, location: 'inline' };
    if (o.type === 'image') return { ...base, asset: o.asset || null, w: o.w, h: o.h, bytes: o.bytes, mime: o.mime || '', source: o.source || '', desc: o.desc || null };
    return base;
  },
};
