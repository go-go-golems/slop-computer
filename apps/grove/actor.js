// Grove's actor (SLOP3-027 G1, design section 9). Its actions:
//   call  {op, args}       any operation of lib/ops.js, checked there for the
//                           caller (person, identity by its delegate's
//                           Grove claims, or guest);
//   adopt {question, decision}  the one way a question settles;
//   pair  {name, role, questions, …, model}  a person in the page pairs an
//                           agent with Grove claims (use('agents'), SLOP3-028);
//   agents, unpair {id}    the agents this person paired through Grove.
// The lab lives in documents (lab/config, q/, records/, withdrawals/, links/,
// directions/); app.json makes them writable only through this
// actor. flags/ is derived: a reactor keeps it current.
const db = use('db');
const R = require('./lib/rules.js');
const ops = require('./lib/ops.js');

// The whole lab, in memory, as of a revision. A turn that writes advances
// the store's revision by one, so after our own commit the model is the
// lab at ctx.rev + 1; any other write (an import from elsewhere, an owner's
// direct edit) moves the revision past it and the next turn reloads.
let model = null;
const list = coll => db.collection(coll).get().docs.map(d => d.data());
const get = p => { const s = db.doc(p).get(); return s.exists ? s.data() : null; };
function lab(ctx) {
  if (!model || model.rev !== ctx.rev) model = R.load(list, get, ctx.rev);
  return model;
}

const env = {
  lab,
  meta: ctx => ({ store: ctx.store.id, rev: ctx.rev, app: ctx.app.id, version: ctx.app.version }),
  commit(ctx, t) {
    const ws = t.list();
    if (!ws.length) return;
    for (const w of ws) w.rm ? db.doc(w.path).delete() : db.doc(w.path).set(w.data);
    model = t.L;
    model.rev = ctx.rev + 1;
  },
};

// reflag recomputes the flags of each question a commit touched.
function reflag(ctx, commit) {
  const L = lab(ctx);
  const qs = new Set();
  for (const c of commit.changes || []) {
    if (c.kind !== 'doc') continue;
    const [coll, id] = String(c.key).split('/');
    if (coll === 'q') qs.add(id);
    else if (coll === 'records' || coll === 'withdrawals') { const r = L.records[id]; if (r) qs.add(r.question); }
  }
  let wrote = false;
  for (const q of qs) {
    const cur = get('flags/' + q);
    if (!L.q[q]) { if (cur) { db.doc('flags/' + q).delete(); wrote = true; } continue; }
    const f = R.flags(L, q);
    if (!cur || cur.flags.join() !== f.join()) { db.doc('flags/' + q).set({ question: q, flags: f, rev: ctx.rev }); wrote = true; }
  }
  if (wrote && model === L) model.rev = ctx.rev + 1;   // flags are not in the model: it stays current
}

// agents is use('agents'): null unless this server's admin lets Grove pair
// agents (the agents policy cell).
function agents() {
  const ag = use('agents');
  if (!ag) R.fail('unavailable', 'this server does not let Grove pair agents', { fix: 'an admin: slop policy set grove agents @member on' });
  return ag;
}

defineActor({
  setup(ctx) {
    if (!get('lab/config')) db.doc('lab/config').set(Object.assign(R.clone(R.DEFAULT_CONFIG), { title: ctx.store.id }));
  },
  actions: {
    call: {
      requires: 'view',
      run(ctx, a) {
        a = a || {};
        for (const k of Object.keys(a)) if (k !== 'op' && k !== 'args') R.fail('invalid_argument', `call takes {op, args}; not '${k}'`, { fix: "call({ op: 'q.get', args: { id: 'T6' } })" });
        if (!a.op) R.fail('invalid_argument', 'call needs op', { fix: "call({ op: 'schema' }) lists the operations" });
        return ops.dispatch(env, ctx, a.op, a.args || {});
      },
    },
    adopt: {
      // ops.authorize checks admin with the rest of what adopting needs, so
      // a refusal lists everything the caller lacks (round g-1 P-4)
      requires: 'view',
      run(ctx, a) { return ops.dispatch(env, ctx, 'adopt', { question: a && a.question, decision: a && a.decision }); },
    },
    pair: {
      requires: 'interact',
      run(ctx, a) {
        const spec = ops.pairSpec(env, ctx, a || {});
        const r = agents().pair(spec);   // slop asks the person to allow it, then pairs once
        return { id: r.id, name: r.name, code: r.code, codeExpiresAt: r.codeExpiresAt, expiresAt: r.expiresAt, claims: r.claims, how: `slop auth pair ${r.code}` };
      },
    },
    agents: { requires: 'view', run() { return agents().ls(); } },
    unpair: {
      requires: 'view',
      run(ctx, a) {
        if (ctx.visitor && ctx.visitor.via && ctx.visitor.via.agent) R.fail('permission_denied', 'unpairing an agent is for the person, not for the assistant in the page');
        return agents().revoke(a && a.id);
      },
    },
  },
  on: {
    'doc:q/*'(ctx, c) { reflag(ctx, c); },
    'doc:records/*'(ctx, c) { reflag(ctx, c); },
    'doc:withdrawals/*'(ctx, c) { reflag(ctx, c); },
  },
});
