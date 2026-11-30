/* The lab as the workbench sees it (SLOP3-027 G3a). The page holds one snapshot
   of the store, read through the actor (lab.snapshot, by lib/grove.js), kept by
   the store's revision. When a lab collection changes (db.onSnapshot on lab, q,
   links, directions and withdrawals; every record bumps lab/seq), it asks again
   with since, and the actor answers unchanged or the new lab. Every write goes
   through the actor; a refusal keeps its code, message and fix.
   Nothing here is stored in the browser: selection, layout and the assistant's
   threads are app.js's and agent.js's, per viewer. */
(function () {
'use strict';

class GroveError extends Error {
  constructor(message, fix, name) { super(message); this.name = name || 'GroveError'; if (fix) this.fix = fix; }
  toString() { return `${this.name}: ${this.message}${this.fix ? `\n  fix: ${this.fix}` : ''}`; }
}
const lev = (a, b) => {
  a = String(a).toLowerCase(); b = String(b).toLowerCase();
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; }
  }
  return d[b.length];
};
const near = (k, list) => {
  const best = list.map(x => [lev(k, x), x]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.max(2, Math.floor(String(k).length / 3)) ? best[1] : null;
};

const yaml = window.GroveDSL.yaml;   // the printer for the assistant's eval results (ui.js)

// refusal: an actor's error as the page shows it (message, then the fix)
function refusal(e) {
  const fix = e && (e.fix || (e.extra && e.extra.fix));
  return { code: (e && e.code) || 'error', message: (e && e.message) || String(e), fix: fix || null };
}

// S: the snapshot in the shape the views read
function shape(snap) {
  const S = { rev: snap.rev, store: snap.store, config: snap.config, who: snap.who, questions: {}, order: [], records: snap.records, byId: {}, links: snap.links,
    directions: {}, adopted: {}, waiting: snap.waiting || {}, independent: snap.independent || {}, contributors: snap.contributors || [], events: snap.events || [], kids: {} };
  for (const q of snap.questions) {
    S.questions[q.id] = q; S.order.push(q.id);
    if (q.adopted) S.adopted[q.id] = q.adopted.decision;
    (S.kids[q.parent || ''] = S.kids[q.parent || ''] || []).push(q.id);
  }
  for (const r of snap.records) S.byId[r.id] = r;
  for (const d of snap.directions) S.directions[d.id] = d;
  S.people = new Set(S.contributors.filter(c => c.kind === 'person').map(c => c.id).concat(snap.who && snap.who.kind === 'person' ? [snap.who.id] : []));
  return S;
}

const Lab = window.GroveLab = {
  S: null, app: null, slop: null, db: null, error: null, pulling: null, again: false,
  GroveError, near, yaml, refusal,
  listeners: new Set(),
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },

  // connect: slop and db from the page runtime, the first snapshot, then the
  // change subscriptions. Without slop (claude.ai) there is no lab to show.
  async connect() {
    const use = n => (window.claude && window.claude.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null));
    this.slop = await use('slop');
    if (!this.slop || !this.slop.call) { this.error = { code: 'not_granted', message: 'This page shows a lab: open it through the lab store\'s mount on slop.', fix: null }; this.emit(); return false; }
    this.app = window.GroveLib.create({ call: (a, x) => this.slop.call(a, x) });
    await this.pull();
    this.db = await use('db');
    if (this.db) {
      // a write anywhere in the lab touches one of these: records and corrections bump lab/seq
      for (const coll of ['lab', 'q', 'links', 'directions', 'withdrawals']) {
        this.db.collection(coll).onSnapshot(() => this.changed(), e => { this.error = { code: e.code, message: 'live updates stopped: ' + e.message, fix: 'reload the page' }; this.emit(); });
      }
    }
    return true;
  },
  // changed: a lab document moved; coalesce bursts (an import, a plan)
  changed() { clearTimeout(this.t); this.t = setTimeout(() => this.pull(), 60); },
  async pull() {
    if (this.pulling) { this.again = true; return this.pulling; }
    this.pulling = (async () => {
      try {
        const snap = await this.app.snapshot(this.S ? this.S.rev : undefined);
        if (!snap.unchanged) { this.S = shape(snap); this.error = null; this.emit(); }
      } catch (e) { this.error = refusal(e); this.emit(); }
    })();
    try { await this.pulling; } finally { this.pulling = null; }
    if (this.again) { this.again = false; return this.pull(); }
  },
  emit() { for (const fn of this.listeners) try { fn(this.S); } catch (e) { console.error(e); } },

  // reads over the snapshot (synchronous)
  flags(id) { const q = this.S && this.S.questions[id]; return q ? q.flags || [] : []; },
  isPerson(id) { return !!this.S && this.S.people.has(id); },
  // label: a person's or identity's name as the records give it, for an id
  label(id) { const S = this.S; if (!S || !id) return id; if (S.who && S.who.id === id) return S.who.label || id; const c = S.contributors.find(x => x.id === id); return c ? c.label : id; },
  when(at) {
    if (at == null || at === '') return '';
    if (typeof at === 'string' && !/T\d\d:/.test(at)) return at;     // an imported date, as the backlog wrote it
    const d = new Date(at); if (isNaN(d)) return String(at);
    return d.toLocaleString('en-GB', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  },
  path(id) { const p = []; let k = id; const Q = this.S.questions; while (k && Q[k] && p.length < 64) { p.unshift(k); k = Q[k].parent; } return p; },
  children(id) { return (this.S.kids[id] || []).map(k => this.S.questions[k]); },
  linksOf(id) { return this.S.links.filter(l => l.origin === id || l.target === id); },
  directionsOf(id) { return Object.values(this.S.directions).filter(d => (d.questions || []).includes(id)); },
  recordsOf(id, all) { return this.S.records.filter(r => r.question === id && (all || (!r.superseded_by && !r.withdrawn))); },
  current(r) { return r && !r.superseded_by && !r.withdrawn; },

  // writes, through the actor; each pulls the new lab before it resolves
  async write(fn) {
    if (!this.app) throw new GroveError('no lab: this page is not open on slop');
    const v = await fn(this.app);
    await this.pull();
    return v;
  },
  question: (id, set) => Lab.write(a => a.question(id, set)),
  record: (kind, q, fields) => Lab.write(a => a.record(kind, q, fields)),
  link: (o, verb, t, opts) => Lab.write(a => a.link(o, verb, t, opts)),
  direction: (id, o) => Lab.write(a => a.direction(id, o)),
  correct: (id, set) => Lab.write(a => a.correct(id, set)),
  withdraw: (id, why) => Lab.write(a => a.withdraw(id, why)),
  adopt: (q, d) => Lab.write(a => a.adopt(q, d)),

  // assistant runs an operation for the assistant (its sandbox's lab.call,
  // bridge.js): always tagged via 'agent', so the actor holds it to less
  // than the person and discloses what it files. The assistant cannot
  // reach slop.call, so it cannot leave the tag off.
  async assistant(op, args) {
    if (!this.slop) throw new GroveError('no lab: this page is not open on slop');
    const v = await this.slop.call('call', { op, args: args || {} }, { via: 'agent' });
    if (!/^(schema|whoami|claims\.check|config|q\.|records|record\.get|links|directions|brief|lab\.(check|attention|snapshot|export))/.test(op) && !(args && args.dry)) await this.pull();
    return v === undefined ? null : v;
  },
};
})();
