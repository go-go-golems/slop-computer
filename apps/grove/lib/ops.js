// Grove's operations: one table (design 9.3) that the actor's call action,
// plans (apply), the import and the schema all read. Each entry says the
// level it needs, whether only a person may run it, and its arguments; an
// identity (a delegate with Grove claims) may run what its role lists
// (rules.ROLE).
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
read('whoami', {}, t => Object.assign(publicWho(t.who), { adopt: adoptLine(t) }), "How Grove sees the caller: person, identity (its delegate's Grove claims: role, questions, model) or guest, and whether it can adopt.");
read('claims.check', { claims: 'object' }, (t, a) => claimsCheck(t, a.claims), "Would these Grove claims hold for a delegate you mint (slop delegate new … --claims grove='…')? Checked as the lab will read them, under your own claims.");
read('config', {}, t => clone(t.L.config), "The lab's vocabulary: states, outcomes, verdicts, fields.");
read('q.get', { id: 'string' }, (t, a) => R.node(t.L, a.id), 'A question with its flags, path, children, links, directions and record counts.');
read('q.find', { filter: 'object?' }, (t, a) => R.find(t.L, a.filter), 'Questions matching {state, flag, parent, under, …}.');
read('records', { question: 'string?', kind: 'string?', by: 'string?', all: 'bool?', last: 'number?' }, (t, a) => R.records(t.L, a), 'Current records (all: with superseded and withdrawn ones).');
read('record.get', { id: 'string' }, (t, a) => R.records(t.L, { all: true }).find(r => r.id === a.id) || R.unknown('record', a.id, t.L.rorder.slice(-16)), 'One record, current or not.');
read('links', { origin: 'string?', verb: 'string?', target: 'string?' }, (t, a) => R.links(t.L, a), 'Links between questions.');
read('directions', {}, t => Object.values(t.L.directions).map(clone), 'Who pointed the work where.');
read('brief', { question: 'string' }, (t, a) => R.brief(t.L, a.question, t.who), 'The Markdown brief an agent is given for a question, ending with how the caller files its work there.');
read('lab.check', {}, t => R.check(t.L), 'What breaks the invariants: errors and warnings.');
read('lab.attention', {}, t => R.attention(t.L), 'What waits on a person or needs a look, as data: waiting decisions (adoptable, or blocked with the problems), questions in the decision state, flagged questions.');
read('lab.snapshot', { since: 'number?' }, (t, a) => snapshot(t, a), "The whole lab for a page, as of the store's revision (rev): questions with flags, every record, links, directions, the decisions waiting and whether each can be adopted, contributors and the events derived from them. since: a revision you hold; unchanged: true when it is still current.");
read('lab.export', { format: 'string?', root: 'string?' }, (t, a) => R.exportText(t.L, a, t.meta), 'The lab or a subtree as Markdown: format tree (default), page or pages.');

// ---- writes
op('question.put', { level: 'interact', args: { id: 'string', set: 'object' }, run: R.questionPut, doc: 'Add a question (set needs title and parent) or change one.' });
op('record.add', { level: 'interact', args: 'record', run: R.recordAdd, doc: 'File a record: question, attempt, result, review or decision.' });
op('record.correct', { level: 'interact', args: { id: 'string', set: 'object', dry: 'bool?' }, run: R.recordCorrect, doc: 'A new record that supersedes one; the old one stays. dry: what it would file, nothing written.' });
op('record.withdraw', { level: 'interact', args: { id: 'string', why: 'string' }, run: R.recordWithdraw, doc: 'Withdraw a record, saying why.' });
op('link.add', { level: 'interact', args: { origin: 'string', verb: 'string', target: 'string', reason: 'string', source: 'string?' }, run: R.linkAdd, doc: 'Link two questions, with the reason it holds.' });
op('link.rm', { level: 'interact', args: { origin: 'string', verb: 'string', target: 'string' }, run: R.linkRm, doc: 'Remove a link.' });
op('direction.add', { level: 'interact', person: true, args: { id: 'string', person: 'string', date: 'string?', role: 'string?', quote: 'string?', title: 'string?', account: 'string?', questions: 'array?' }, run: R.directionAdd, doc: 'Record who pointed the work where (people only).' });
op('config.set', { level: 'admin', person: true, args: { set: 'object' }, run: R.setConfig, doc: "Change the lab's vocabulary (people only)." });
op('apply', { level: 'interact', args: { ops: 'array', dry: 'bool?' }, plan: true, doc: 'Run a plan of operations in one turn: all or nothing; dry: only report.' });
op('lab.import', { level: 'admin', person: true, args: { ops: 'array', dry: 'bool?' }, plan: true, doc: 'A plan that may set states and keep timestamps (people only; dry unless dry: false).' });
op('adopt', { level: 'admin', person: 'adopt', args: { question: 'string', decision: 'string' }, run: R.adopt, alone: true, doc: 'Adopt a decision: the one way a question settles (a person in the page).' });

const IMPORT_STEPS = ['config.set', 'question.put', 'record.add', 'link.add', 'direction.add'];

function schema() {
  return { version: 1, ops: ops.map(d => ({ name: d.name, doc: d.doc, level: d.level, read: !!d.read, person: !!d.person, session: d.person === 'adopt', args: d.args === 'record' ? 'see rules.recordAdd' : d.args })), roles: clone(R.ROLE) };
}

// snapshot: what the workbench page renders, in one read (G3a). The page
// keeps it by rev and asks again with since when the store changes.
function snapshot(t, a) {
  const L = t.L, rev = t.meta.rev;
  if (a.since !== undefined && a.since === rev) return { rev, unchanged: true };
  const who = t.who;
  const lacks = adoptNeeds(who, t.level, L);
  const writes = who.kind === 'identity' ? !who.invalid : who.kind === 'person' && (RANKS[t.level] || 0) >= RANKS.interact;
  const waiting = {}, independent = {};
  for (const k of L.order) {
    if (L.q[k].state !== L.config.group) independent[k] = R.independentReview(L, k);
    const ds = R.waiting(L, k);
    if (ds.length) waiting[k] = ds.map(d => ({ id: d.id, action: d.action, problems: R.adoptProblems(L, d) }));
  }
  return {
    rev, store: t.meta.store, config: clone(L.config),
    who: Object.assign(publicWho(who), { level: t.level || '', person: who.kind === 'person', writes, adopt: lacks.length ? `no: adopt needs ${lacks.join('; ')}` : 'yes', adoptable: !lacks.length }),
    questions: L.order.map(k => Object.assign(clone(L.q[k]), { flags: R.flags(L, k) })),
    records: R.records(L, { all: true }),
    links: R.links(L, {}),
    directions: Object.values(L.directions).map(clone),
    waiting, independent,
    contributors: R.contributors(L),
    events: R.events(L),
  };
}

// ------------------------------------------------------------------ who is calling
// identify: a person (in a session, or with one of their delegates whose
// chain carries no Grove claims at all), an identity (a delegate whose
// chain carries Grove claims at some link: via.delegate.claimed), the
// store itself, or a guest. A link whose Grove claims are not claims
// (null, a list, a string, {}) makes an identity that may only read,
// never a person: what decides is that the link has them, not what they
// are.
function identify(ctx, L) {
  const v = ctx.visitor || {};
  const via = v.via || { door: '', kind: 'none' };
  const dlg = via.kind === 'delegate' ? via.delegate || null : null;
  // agent: the assistant in the lab's page made this call for its person
  // (ctx.visitor.via.agent, which the page adds to every call its sandbox
  // asks for). It writes as the person, with less (authorize, recordAdd).
  const agent = !!via.agent;
  const door = via.door + (dlg ? ':' + dlg.id : '') + (agent ? ':assistant' : '');
  if (via.kind === 'delegate') {
    if (dlg && dlg.claimed.some(Boolean)) return Object.assign(identity(v, dlg, door, L), agent ? { agent } : {});
    return { kind: 'person', id: v.id, label: v.name || v.id, role: 'person', person: v.id, token: dlg && dlg.id, session: false, agent, lineage: [v.id], via: door };
  }
  if (via.kind === 'session' && v.id && !v.guest) return { kind: 'person', id: v.id, label: v.name || v.id, role: 'person', person: v.id, token: null, session: true, agent, lineage: [v.id], via: door };
  if (via.kind === 'store') return { kind: 'store', id: v.id, label: v.id, role: 'store', lineage: [v.id], via: door };
  return { kind: 'guest', id: v.id || 'anonymous', label: v.name || 'a guest', role: 'guest', lineage: [], via: door };
}

// identity is the caller as its delegate's Grove claims describe it. The
// claims are whatever their maker wrote (slop only keeps them an object,
// and not for delegates made before it did), so each link that carries
// them must be claims and narrow the one before, as registering an
// identity did: a lower role, inside its questions. A delegate that fails
// is an identity that may only read (invalid says why).
function identity(v, dlg, door, L) {
  const scopeOf = c => ({ questions: c.questions || [], subtree: !!c.subtree, targets: c.targets || [] });
  const links = dlg.chain.map((id, i) => ({ id, c: dlg.claims[i], has: !!dlg.claimed[i] })).filter(x => x.has);
  let invalid = null;
  for (let i = 0; i < links.length && !invalid; i++) {
    invalid = claimsProblem(links[i].c);
    if (invalid) { invalid = `${links[i].id}: ${invalid}`; break; }
    if (i === 0) continue;
    const up = links[i - 1].c, c = links[i].c;
    if (!(R.RANK[c.role] < R.RANK[up.role])) invalid = `${links[i].id} claims the role ${c.role}, which its parent's claims (${up.role}) cannot hand out`;
    else if (c.subtree && !up.subtree && (up.questions || []).length) invalid = `${links[i].id} claims a subtree its parent's claims do not`;
    else if ((up.questions || []).length && !(c.questions || []).length) invalid = `${links[i].id} claims the whole lab; its parent's claims cover only ${up.questions.join(', ')}`;
    else for (const q of c.questions || []) if (!R.covers(L, scopeOf(up), q)) { invalid = `${links[i].id} claims ${q}, outside its parent's questions`; break; }
  }
  // the nearest claimed link's claims (ctx.visitor.claims); {} when they
  // are not claims, and then invalid already says why
  const near = links[links.length - 1].c;
  const c = near && typeof near === 'object' && !Array.isArray(near) ? near : {};
  const disclose = c.model ? clean({ provider: c.provider, name: c.model, client: c.client, effort: c.effort }) : null;
  const parent = dlg.parent || null;
  // coordinator: the nearest link above this one that carries Grove claims
  // (the identity that minted it), or null when a person did
  const above = links.filter(x => x.id !== dlg.id);
  const coordinator = above.length ? above[above.length - 1].id : null;
  return { kind: 'identity', id: dlg.id, label: dlg.name || dlg.id, role: R.ROLES.includes(c.role) ? c.role : 'invalid', scope: scopeOf(c), disclose,
    claims: clone(c), invalid, lineage: [v.id].concat(dlg.chain || []), parent, coordinator, person: v.id, token: dlg.id, session: false, via: door };
}

const CLAIM_TYPES = { role: 'string', questions: 'array', subtree: 'boolean', targets: 'array', provider: 'string', model: 'string', client: 'string', effort: 'string' };
// claimsProblem: why c is not Grove's claims, or null.
function claimsProblem(c) {
  if (c === null || typeof c !== 'object' || Array.isArray(c)) return 'Grove claims are an object {role, questions, …}';
  for (const k of Object.keys(c)) {
    if (!(k in CLAIM_TYPES)) { const n = R.near(k, Object.keys(CLAIM_TYPES)); return `Grove claims have no '${k}'${n ? `; did you mean '${n}'?` : ''}`; }
    const ok = CLAIM_TYPES[k] === 'array' ? Array.isArray(c[k]) && c[k].every(x => typeof x === 'string') : typeof c[k] === CLAIM_TYPES[k];
    if (!ok) return `the claim ${k} is ${CLAIM_TYPES[k] === 'array' ? 'a list of strings' : 'a ' + CLAIM_TYPES[k]}`;
  }
  if (!R.ROLES.includes(c.role)) return `the role ${c.role === undefined ? 'is missing' : `'${c.role}' is not one of ${R.ROLES.join(', ')}`}`;
  if (c.role !== 'evaluator' && !c.model) return `a ${c.role} discloses the model behind it (claims model, and provider, client, effort)`;
  return null;
}
const clean = o => { const out = {}; for (const [k, x] of Object.entries(o)) if (x !== undefined && x !== null && x !== '') out[k] = x; return out; };

function publicWho(w) {
  const o = { kind: w.kind, id: w.id, label: w.label, role: w.role, via: w.via };
  if (w.kind === 'identity') Object.assign(o, { questions: w.scope.questions, subtree: w.scope.subtree, targets: w.scope.targets, disclose: w.disclose, claims: w.claims, parent: w.parent, lineage: w.lineage }, w.invalid ? { invalid: w.invalid } : {});
  if (w.kind === 'person') Object.assign(o, { session: w.session }, w.token ? { delegate: w.token } : {});
  if (w.agent) o.assistant = true;
  return o;
}

// adoptLine: lab whoami's answer to "can I adopt?" (round g-2 G2-3).
function adoptLine(t) {
  const lacks = adoptNeeds(t.who, t.level, t.L);
  // the page is the store's mount: the actor cannot see mounts, so it says
  // where to look (round g-3 G3-5: a new lab has no page until mounted)
  const page = 'the lab\'s page is its mount: slop store show ' + t.meta.store + ' lists it under mounted, or says it is not mounted yet';
  return lacks.length ? `no: adopt needs ${lacks.join('; ')} (${page})` : `yes${t.who.session ? '' : ' (this lab lets people adopt with their own delegate)'}`;
}

// claimsCheck: claims checked as identify would read them on a delegate
// the caller mints (round g-2 G2-7: claims Grove rejects were found only
// when the identity first wrote). slop does not read claims; Grove does,
// here, before the delegate exists.
function claimsCheck(t, c) {
  const problems = [];
  const p = claimsProblem(c);
  if (p) problems.push(p);
  for (const q of (c && c.questions) || []) if (!t.L.q[q]) problems.push(`no question ${q} in this lab`);
  const who = t.who;
  if (!p && who.kind === 'identity') {
    const up = who.claims;
    if (who.invalid) problems.push(`your own claims do not hold: ${who.invalid}`);
    else if (!(R.RANK[c.role] < R.RANK[up.role])) problems.push(`your role ${up.role} cannot hand out the role ${c.role}${up.role === 'coordinator' ? '' : ': only a coordinator mints identities'}`);
    else {
      if (c.subtree && !up.subtree && (up.questions || []).length) problems.push('subtree: your own claims have no subtree');
      if ((up.questions || []).length && !(c.questions || []).length) problems.push(`the whole lab: your claims cover only ${up.questions.join(', ')}; give questions`);
      for (const q of c.questions || []) if (t.L.q[q] && !R.covers(t.L, who.scope, q)) problems.push(`${q} is outside your questions (${up.questions.join(', ')})`);
    }
  }
  if (who.kind === 'guest' || who.kind === 'store') problems.push('only a person or an identity mints delegates');
  return problems.length ? { ok: false, problems, fix: "claims are {role, questions, subtree, targets, provider, model, client, effort}; slop help grove has one per role" }
    : { ok: true, claims: c, reads_as: `a ${c.role}${(c.questions || []).length ? ' on ' + c.questions.join(', ') + (c.subtree ? ' and below' : '') : ' on the whole lab'}${c.model ? ', disclosing ' + [c.provider, c.model].filter(Boolean).join(' ') : ''}`,
      mint: `slop delegate new <name> --store <lab> --level interact --claims grove='${JSON.stringify(c)}'` };
}

// The assistant in the lab's page (a call tagged via.agent) works for its
// person and is held to less: what only a person may do (def.person:
// adopting, directions, the vocabulary, imports, pairing) is never its.
const ASSISTANT_LACKS = "the person's own hand: this call comes from the assistant in the lab's page, which cannot adopt";
const ASSISTANT_FIX = "file a decision and give the person a link in your answer, [adopt r0012](lab:adopt?q=T6&d=r0012): the page asks them";

// adoptNeeds: what adopting asks of the caller that it lacks, all of it
// (round g-1 P-4: the refusal named the first only). Empty: it may.
function adoptNeeds(who, level, L) {
  const lacks = [];
  if (who.agent) lacks.push(ASSISTANT_LACKS);
  if (who.kind === 'identity') lacks.push(`a person: you are ${who.label}, a ${who.role} identity (by its delegate's Grove claims)`);
  else if (who.kind !== 'person') lacks.push(`a person: you are ${who.label}, ${who.kind === 'store' ? 'the store' : 'not signed in'}`);
  if (!who.session && L.config.adopters !== 'people') lacks.push(`in the lab's page: you are calling ${who.token ? 'with a delegate (' + who.token + ')' : 'from outside a session'}, and this lab adopts from sessions only`);
  if ((RANKS[level] || 0) < RANKS.admin) lacks.push(`admin on the lab: you have ${level || 'no level'}`);
  return lacks;
}

function authorize(def, who, level, L) {
  if (def.person === 'adopt') {
    const lacks = adoptNeeds(who, level, L);
    if (lacks.length) fail('permission_denied', `adopt needs ${lacks.join('; ')}`, { lacks,
      fix: who.agent ? ASSISTANT_FIX : who.kind === 'person' && L.config.adopters !== 'people' ? 'adopt in the workbench (the lab\'s page), or an admin sets adopters=people (lab set --value adopters=people) to allow your own delegate'
        : 'record a decision (rec add decision …) and ask a person who is an admin of the lab to adopt it in the lab\'s page' });
    return;
  }
  if (def.read) { if (who.kind === 'store') fail('permission_denied', `${def.name} is not for the store`); return; }
  if (who.kind === 'guest' || who.kind === 'store') fail('permission_denied', `${def.name} writes; sign in`, { fix: 'slop auth login (a person), or slop auth pair <code> with the code a person in the lab gave you' });
  if (who.agent && def.person) fail('permission_denied', `${def.name} is for a person, and this call comes from the assistant in the lab's page`, { fix: 'say what you would do and why; the person does it in the page' });
  if ((RANKS[level] || 0) < RANKS[def.level]) fail('permission_denied', `${def.name} needs ${def.level}; ${who.label} has ${level || 'no level'}`, { fix: `ask an admin of the lab for ${def.level} (slop grant …), or a delegate with it` });
  if (who.kind === 'identity') {
    if (who.invalid) fail('permission_denied', `${who.label}'s Grove claims do not hold: ${who.invalid}`, { fix: "mint it again with claims inside its parent's: slop delegate new … --claims grove='{…}'" });
    if (def.person) fail('permission_denied', `${def.name} is for a person; ${who.label} is a ${who.role} (by its delegate's Grove claims)`, def.name === 'adopt' ? { fix: 'record a decision and ask the person to adopt it in the workbench' } : undefined);
    if (!R.ROLE[who.role].ops.includes(def.name)) fail('permission_denied', `the role '${who.role}' may not run ${def.name}`, { fix: `the role ${who.role} runs: ${R.ROLE[who.role].ops.join(', ')}` });
  }
}

const TYPES = {
  string: v => typeof v === 'string', number: v => typeof v === 'number' && isFinite(v), bool: v => typeof v === 'boolean',
  object: v => v !== null && typeof v === 'object' && !Array.isArray(v), array: v => Array.isArray(v), any: () => true,
};
function checkArgs(def, a) {
  if (a === null || typeof a !== 'object' || Array.isArray(a)) fail('invalid_argument', `${def.name} takes one object of arguments`, { fix: def.args === 'record' ? '{ kind, question, title, … }' : `{ ${Object.keys(def.args).join(', ')} }` });
  if (def.args === 'record') { if (a.dry !== undefined && typeof a.dry !== 'boolean') fail('invalid_argument', `${def.name}: dry is a bool`); return; } // recordAdd checks the fields of each kind
  const names = Object.keys(def.args);
  for (const k of Object.keys(a)) if (!(k in def.args)) {
    const n = R.near(k, names);
    fail('invalid_argument', `${def.name} has no argument '${k}'${n ? `; did you mean '${n}'?` : ''}`, { near: n || undefined, fix: names.length ? `arguments: ${names.join(', ')}` : `${def.name} takes no arguments` });
  }
  for (const [k, spec] of Object.entries(def.args)) {
    const opt = spec.endsWith('?'), type = spec.replace('?', '');
    if (a[k] === undefined || a[k] === null) { if (!opt) fail('invalid_argument', `${def.name} needs ${k} (${type})`, { fix: `arguments: ${argList(def.args)}` }); continue; }
    if (!TYPES[type](a[k])) fail('invalid_argument', `${def.name}: ${k} is a ${type}`, { fix: `arguments: ${argList(def.args)}` });
  }
}

const argList = args => Object.entries(args).map(([k, t]) => `${k} (${t.endsWith('?') ? 'optional ' + t.slice(0, -1) : t})`).join(', ');

// resolveRefs replaces {$ref: i, field} with that field of step i's result.
function resolveRefs(v, out) {
  if (Array.isArray(v)) return v.map(x => resolveRefs(x, out));
  if (v && typeof v === 'object') {
    if ('$ref' in v) {
      const r = out[v.$ref];
      if (r === undefined) fail('invalid_argument', `$ref ${v.$ref} points at a later or missing step`, { fix: 'a $ref names an earlier step by its index, from 0' });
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
      if (!step || typeof step.op !== 'string') fail('invalid_argument', 'a step is { op, args }', { fix: "{ op: 'record.add', args: { kind: 'result', question: 'T6', … } }" });
      const sd = byName[step.op] || unknown('operation', step.op, ops.map(d => d.name));
      if (sd.plan || sd.alone) fail('invalid_argument', `${sd.name} cannot be a step of a plan`, sd.alone ? { fix: 'adopt on its own, so the person sees what they adopt' } : undefined);
      if (imp && !sd.read && !IMPORT_STEPS.includes(sd.name)) fail('invalid_argument', `lab.import runs ${IMPORT_STEPS.join(', ')}; not ${sd.name}`, { fix: `run ${sd.name} with apply, after the import` });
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

// stable: JSON with sorted keys, to compare documents.
const stable = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, key) => (o[key] = x[key], o), {}) : x);
// before: a write's document in the model before the transaction.
function before(L, path) {
  const [coll, ...rest] = path.split('/'), id = rest.join('/');
  switch (coll) {
    case 'q': return L.q[id]; case 'records': return L.records[id]; case 'links': return L.links[id];
    case 'directions': return L.directions[id]; case 'withdrawals': return L.withdrawn[id];
    case 'lab': return id === 'config' ? L.config : id === 'seq' ? L.seq : undefined;
  }
  return undefined;
}
// importReport: what an import changes, against the lab before it (round
// g-2 G2-8: an unchanged backlog reported 108 writes and no conflicts).
// writes counts only documents that change; questions: new, changed (which
// fields), moved (state, from → to), kept (the backlog would move it
// backwards), conflicts (settled in the lab, not done in the backlog),
// unchanged (how many).
function importReport(L, t) {
  const real = t.list().filter(w => w.rm ? before(L, w.path) !== undefined : stable(before(L, w.path)) !== stable(w.data));
  const q = { new: [], changed: [], moved: [], kept: t.kept || [], conflicts: t.conflicts || [], unchanged: 0 };
  for (const id of Object.keys(t.L.q)) {
    const a = L.q[id], b = t.L.q[id];
    if (!a) { q.new.push(id); continue; }
    if (a.state !== b.state) q.moved.push({ id, from: a.state, to: b.state });
    const fields = [...new Set(Object.keys(a).concat(Object.keys(b)))].filter(k => k !== 'state' && stable(a[k]) !== stable(b[k]));
    if (fields.length) q.changed.push({ id, fields });
    else if (a.state === b.state) q.unchanged++;
  }
  return { writes: real.length, questions: q };
}

// ------------------------------------------------------------------ pairing an agent
// pairSpec is what a person in the page asks slop to pair (the actor's
// pair action, through use('agents')): an agent with Grove claims, on this
// lab at interact. Its role is any but coordinator: a coordinator mints
// its workers, which needs a delegate made with --canDelegate, so it is
// made from the CLI (slop delegate new … --canDelegate --claims grove=…).
// The claims are checked as identify will read them.
const PAIR_ARGS = { name: 'string', role: 'string', questions: 'array?', subtree: 'bool?', targets: 'array?', provider: 'string?', model: 'string?',
  client: 'string?', effort: 'string?', hours: 'number?' };
function pairSpec(env, ctx, a) {
  const L = env.lab(ctx);
  const who = identify(ctx, L);
  if (who.kind !== 'person' || !who.session || who.agent) {
    fail('permission_denied', who.agent ? 'pairing an agent is for the person, not for the assistant in the page' : 'pairing an agent is for a person in the page', { fix: "open the lab in the browser; from the CLI: slop delegate pair … or slop delegate new … --claims grove='{…}'" });
  }
  checkArgs({ name: 'pair', args: PAIR_ARGS }, a);
  if (a.role === 'coordinator') fail('invalid_argument', 'a coordinator mints its workers, which a paired agent cannot', { fix: "slop delegate new <name> --store <lab> --canDelegate --claims grove='{\"role\":\"coordinator\",…}'" });
  for (const q of a.questions || []) if (!L.q[q]) unknown('question', q, Object.keys(L.q));
  for (const r of a.targets || []) if (!L.records[r]) unknown('record', r, L.rorder.slice(-16));
  const claims = clean({ role: a.role, questions: (a.questions || []).length ? a.questions : undefined, subtree: a.subtree || undefined,
    targets: (a.targets || []).length ? a.targets : undefined, provider: a.provider, model: a.model, client: a.client, effort: a.effort });
  const problem = claimsProblem(claims);
  if (problem) fail('invalid_argument', problem, { fix: `roles: ${R.ROLES.filter(r => r !== 'coordinator').join(', ')}; every role but evaluator names its model` });
  return { name: a.name, level: 'interact', effects: 'write', hours: a.hours || 24, claims };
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
  if (def.read) return def.run({ L, who, now: ctx.now, meta: env.meta(ctx), level }, args);
  const t = R.tx(L, who, ctx.now, { import: def.name === 'lab.import' });
  // record.add with dry: the record as it would be filed, and whether it
  // would count, without filing it (round g-2 G2-4)
  if ((def.name === 'record.add' || def.name === 'record.correct') && args.dry) {
    const a = Object.assign({}, args);
    delete a.dry;
    const r = def.run(t, a);
    return R.preflight(t.L, r);
  }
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
    else Object.assign(res, importReport(L, t));
    return res;
  }
  if (def.name === 'apply') { env.commit(ctx, t); return { results: out, writes: t.list().length }; }
  const rep = importReport(L, t);
  env.commit(ctx, t);
  return Object.assign({ steps: out.length, counts }, rep);
}
module.exports = { ops, byName, schema, identify, dispatch, authorize, checkArgs, pairSpec, ASSISTANT_LACKS };
