// Grove's operations: one table (design 9.3) that the actor's call action,
// plans (apply), the import and the schema all read. Each entry says the
// level it needs, whether only a person may run it, and its arguments; a
// registered identity may run what its role lists (rules.ROLE).
'use strict';
const R = require('./rules.js');
const { fail, unknown, clone } = R;

const RANKS = { '': 0, none: 0, self: 0, view: 1, interact: 2, admin: 3, owner: 4 };

const ops = [];
const byName = {};
function op(name, def) {
  const d = Object.assign({ name, level: 'view', args: {} }, def);
  ops.push(d); byName[name] = d;
}
const read = (name, args, run, doc) => op(name, { read: true, args, run, doc });

// ---- reads
read('schema', {}, () => schema(), 'The operations, their arguments and who may run them.');
read('whoami', {}, t => publicWho(t.who), 'How Grove sees the caller: person, identity (with its role and questions) or guest.');
read('config', {}, t => clone(t.L.config), "The lab's vocabulary: states, outcomes, verdicts, fields.");
read('q.get', { id: 'string' }, (t, a) => R.node(t.L, a.id), 'A question with its flags, path, children, links, directions and record counts.');
read('q.find', { filter: 'object?' }, (t, a) => R.find(t.L, a.filter), 'Questions matching {state, flag, parent, under, …}.');
read('records', { question: 'string?', kind: 'string?', by: 'string?', all: 'bool?', last: 'number?' }, (t, a) => R.records(t.L, a), 'Current records (all: with superseded and withdrawn ones).');
read('record.get', { id: 'string' }, (t, a) => R.records(t.L, { all: true }).find(r => r.id === a.id) || R.unknown('record', a.id, t.L.rorder.slice(-16)), 'One record, current or not.');
read('links', { origin: 'string?', verb: 'string?', target: 'string?' }, (t, a) => R.links(t.L, a), 'Links between questions.');
read('directions', {}, t => Object.values(t.L.directions).map(clone), 'Who pointed the work where.');
read('brief', { question: 'string' }, (t, a) => R.brief(t.L, a.question), 'The Markdown brief an agent is given for a question.');
read('lab.check', {}, t => R.check(t.L), 'What breaks the invariants: errors and warnings.');
read('lab.export', { format: 'string?', root: 'string?' }, (t, a) => R.exportText(t.L, a, t.meta), 'The lab or a subtree as Markdown: format tree (default), page or pages.');
read('identity.ls', {}, t => Object.values(t.L.identities).map(clone), 'Registered identities: tokens with a role.');

// ---- writes
op('question.put', { level: 'interact', args: { id: 'string', set: 'object' }, run: R.questionPut, doc: 'Add a question (set needs title and parent) or change one.' });
op('record.add', { level: 'interact', args: 'record', run: R.recordAdd, doc: 'File a record: question, attempt, result, review or decision.' });
op('record.correct', { level: 'interact', args: { id: 'string', set: 'object' }, run: R.recordCorrect, doc: 'A new record that supersedes one; the old one stays.' });
op('record.withdraw', { level: 'interact', args: { id: 'string', why: 'string' }, run: R.recordWithdraw, doc: 'Withdraw a record, saying why.' });
op('link.add', { level: 'interact', args: { origin: 'string', verb: 'string', target: 'string', reason: 'string', source: 'string?' }, run: R.linkAdd, doc: 'Link two questions, with the reason it holds.' });
op('link.rm', { level: 'interact', args: { origin: 'string', verb: 'string', target: 'string' }, run: R.linkRm, doc: 'Remove a link.' });
op('direction.add', { level: 'interact', person: true, args: { id: 'string', person: 'string', date: 'string?', role: 'string?', quote: 'string?', title: 'string?', account: 'string?', questions: 'array?' }, run: R.directionAdd, doc: 'Record who pointed the work where (people only).' });
op('identity.register', { level: 'admin', args: { token: 'string', name: 'string', role: 'string', questions: 'array?', subtree: 'bool?', targets: 'array?', disclose: 'object?' }, run: R.identityRegister, doc: "Give an agent's token a role, questions and the model it discloses." });
op('identity.rm', { level: 'admin', args: { token: 'string' }, run: R.identityRm, doc: 'Forget a registered identity.' });
op('config.set', { level: 'admin', person: true, args: { set: 'object' }, run: R.setConfig, doc: "Change the lab's vocabulary (people only)." });
op('apply', { level: 'interact', args: { ops: 'array', dry: 'bool?' }, plan: true, doc: 'Run a plan of operations in one turn: all or nothing; dry: only report.' });
op('lab.import', { level: 'admin', person: true, args: { ops: 'array', dry: 'bool?' }, plan: true, doc: 'A plan that may set states and keep timestamps (people only; dry unless dry: false).' });
op('adopt', { level: 'admin', person: 'adopt', args: { question: 'string', decision: 'string' }, run: R.adopt, alone: true, doc: 'Adopt a decision: the one way a question settles (a person in the page).' });

const IMPORT_STEPS = ['config.set', 'question.put', 'record.add', 'link.add', 'direction.add'];

function schema() {
  return { version: 1, ops: ops.map(d => ({ name: d.name, doc: d.doc, level: d.level, read: !!d.read, person: d.person === true, args: d.args === 'record' ? 'see rules.recordAdd' : d.args })), roles: clone(R.ROLE) };
}

// ------------------------------------------------------------------ who is calling
// identify: a person (in a session, or with their own token), a registered
// identity (a token in identities/), the store itself, or a guest.
function identify(ctx, L) {
  const v = ctx.visitor || {};
  const via = v.via || { door: '', kind: 'anonymous' };
  const door = via.door + (via.token ? ':' + via.token : '');
  if (via.kind === 'token') {
    const reg = L.identities[via.token];
    if (reg) return { kind: 'identity', id: via.token, label: reg.name, role: reg.role, scope: reg, disclose: reg.disclose, lineage: reg.lineage.concat([via.token]), person: v.id, token: via.token, session: false, via: door };
    return { kind: 'person', id: v.id, label: v.name || v.id, role: 'person', person: v.id, token: via.token, session: false, lineage: [v.id], via: door };
  }
  if (via.kind === 'session' && v.id && !v.guest) return { kind: 'person', id: v.id, label: v.name || v.id, role: 'person', person: v.id, token: null, session: true, lineage: [v.id], via: door };
  if (via.kind === 'store') return { kind: 'store', id: v.id, label: v.id, role: 'store', lineage: [v.id], via: door };
  return { kind: 'guest', id: v.id || 'anonymous', label: v.name || 'a guest', role: 'guest', lineage: [], via: door };
}
function publicWho(w) {
  const o = { kind: w.kind, id: w.id, label: w.label, role: w.role, via: w.via };
  if (w.kind === 'identity') Object.assign(o, { questions: w.scope.questions, subtree: w.scope.subtree, targets: w.scope.targets, disclose: w.disclose, lineage: w.lineage });
  if (w.kind === 'person') o.session = w.session;
  return o;
}

function authorize(def, who, level, L) {
  if (def.read) { if (who.kind === 'store') fail('permission_denied', `${def.name} is not for the store`); return; }
  if (who.kind === 'guest' || who.kind === 'store') fail('permission_denied', `${def.name} writes; sign in`);
  if ((RANKS[level] || 0) < RANKS[def.level]) fail('permission_denied', `${def.name} needs ${def.level}; ${who.label} has ${level || 'no level'}`);
  if (who.kind === 'identity') {
    if (def.person) fail('permission_denied', `${def.name} is for a person; ${who.label} is a registered ${who.role}`, def.name === 'adopt' ? { fix: 'record a decision and ask the person to adopt it in the workbench' } : undefined);
    if (!R.ROLE[who.role].ops.includes(def.name)) fail('permission_denied', `the role '${who.role}' may not run ${def.name}`, { fix: `the role ${who.role} runs: ${R.ROLE[who.role].ops.join(', ')}` });
  }
  if (def.person === 'adopt' && !who.session && L.config.adopters !== 'people') {
    fail('permission_denied', 'adopt is for a person in the page: this lab adopts from sessions only', { fix: 'adopt in the workbench, or set config adopters: people to allow your own token' });
  }
}

const TYPES = {
  string: v => typeof v === 'string', number: v => typeof v === 'number' && isFinite(v), bool: v => typeof v === 'boolean',
  object: v => v !== null && typeof v === 'object' && !Array.isArray(v), array: v => Array.isArray(v), any: () => true,
};
function checkArgs(def, a) {
  if (a === null || typeof a !== 'object' || Array.isArray(a)) fail('invalid_argument', `${def.name} takes one object of arguments`);
  if (def.args === 'record') return; // recordAdd checks the fields of each kind
  const names = Object.keys(def.args);
  for (const k of Object.keys(a)) if (!(k in def.args)) {
    const n = R.near(k, names);
    fail('invalid_argument', `${def.name} has no argument '${k}'${n ? `; did you mean '${n}'?` : ''}`, { near: n || undefined, fix: names.length ? `arguments: ${names.join(', ')}` : `${def.name} takes no arguments` });
  }
  for (const [k, spec] of Object.entries(def.args)) {
    const opt = spec.endsWith('?'), type = spec.replace('?', '');
    if (a[k] === undefined || a[k] === null) { if (!opt) fail('invalid_argument', `${def.name} needs ${k} (${type})`); continue; }
    if (!TYPES[type](a[k])) fail('invalid_argument', `${def.name}: ${k} is a ${type}`);
  }
}

// resolveRefs replaces {$ref: i, field} with that field of step i's result.
function resolveRefs(v, out) {
  if (Array.isArray(v)) return v.map(x => resolveRefs(x, out));
  if (v && typeof v === 'object') {
    if ('$ref' in v) {
      const r = out[v.$ref];
      if (r === undefined) fail('invalid_argument', `$ref ${v.$ref} points at a later or missing step`);
      return v.field ? r[v.field] : r;
    }
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = resolveRefs(x, out);
    return o;
  }
  return v;
}

function runPlan(t, def, a, level) {
  const imp = def.name === 'lab.import';
  const out = [];
  const counts = {};
  a.ops.forEach((step, i) => {
    try {
      if (!step || typeof step.op !== 'string') fail('invalid_argument', 'a step is { op, args }');
      const sd = byName[step.op] || unknown('operation', step.op, ops.map(d => d.name));
      if (sd.plan || sd.alone) fail('invalid_argument', `${sd.name} cannot be a step of a plan`, sd.alone ? { fix: 'adopt on its own, so the person sees what they adopt' } : undefined);
      if (imp && !sd.read && !IMPORT_STEPS.includes(sd.name)) fail('invalid_argument', `lab.import runs ${IMPORT_STEPS.join(', ')}; not ${sd.name}`);
      const args = resolveRefs(step.args || {}, out);
      authorize(sd, t.who, level, t.L);
      checkArgs(sd, args);
      out.push(sd.run(t, args));
      counts[sd.name] = (counts[sd.name] || 0) + 1;
    } catch (e) {
      fail(e.code || 'invalid_argument', `step ${i} (${step && step.op}): ${e.message}`, Object.assign({ step: i }, e.extra || {}));
    }
  });
  return { out, counts };
}

// dispatch runs one operation for ctx's caller against env's lab. env:
// lab(ctx) → model; commit(ctx, tx) writes a transaction; meta(ctx) for exports.
function dispatch(env, ctx, name, args) {
  const def = byName[name] || unknown('operation', name, ops.map(d => d.name), 'schema lists them');
  args = args || {};
  const L = env.lab(ctx);
  const who = identify(ctx, L);
  const level = (ctx.visitor && ctx.visitor.level) || '';
  authorize(def, who, level, L);
  checkArgs(def, args);
  if (def.read) return def.run({ L, who, now: ctx.now, meta: env.meta(ctx) }, args);
  const t = R.tx(L, who, ctx.now, { import: def.name === 'lab.import' });
  if (!def.plan) {
    const v = def.run(t, args);
    env.commit(ctx, t);
    return v;
  }
  const dry = def.name === 'lab.import' ? args.dry !== false : !!args.dry;
  const { out, counts } = runPlan(t, def, args, level);
  if (dry) {
    const qs = [...new Set(t.list().filter(w => w.path.startsWith('q/') || w.path.startsWith('records/')).map(w => w.data ? (w.path.startsWith('q/') ? w.data.id : w.data.question) : null).filter(Boolean))];
    const flags = {};
    for (const q of qs) if (t.L.q[q]) { const f = R.flags(t.L, q); if (f.length) flags[q] = f; }
    const res = { dry: true, steps: out.length, counts, writes: t.list().length, flags, check: R.check(t.L).filter(p => p.level === 'error') };
    if (def.name === 'apply') res.results = out;
    return res;
  }
  env.commit(ctx, t);
  return def.name === 'apply' ? { results: out, writes: t.list().length } : { steps: out.length, counts, writes: t.list().length };
}
module.exports = { ops, byName, schema, identify, dispatch, authorize, checkArgs };
