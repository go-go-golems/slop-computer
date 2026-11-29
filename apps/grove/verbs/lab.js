// The lab: slop grove <lab> lab <verb>.
const cli = require('../lib/cli.js');

function check() { return cli.run(a => a.check()); }
__verb__('check', { parents: ['lab'], short: 'What breaks the lab\'s invariants (error, warning: a decision that would be refused) and what waits on a person (person: a decision to adopt); empty when neither. The whole picture in one call: lab overview' });

// overview: the lab in one call (round g-5 G5-4: agents asked "what is
// decided and what is open" tried lab snapshot, actor calls and the source).
// One row per line of the answer, so the table reads and -o json is data:
// section is states (how many in each), settled (adopted or imported),
// waiting (decisions a person adopts or that are blocked), person (a
// question in the decision state), flagged, or recent (the last records).
function overview(last) {
  return cli.run(a => {
    const qs = a.find({}), cfg = a.config(), rows = [];
    const row = (section, id, question, state, note) => rows.push({ section, id, question: question || '', state: state || '', note: note || '' });
    const n = {}; for (const q of qs) n[q.state] = (n[q.state] || 0) + 1;
    for (const st of Object.keys(cfg.states)) if (n[st]) row('states', st, '', st, `${n[st]} question${n[st] === 1 ? '' : 's'}: ${cfg.states[st]}`);
    const settled = qs.filter(q => q.state === cfg.settled);
    const adopted = settled.filter(q => q.adopted).length, imported = settled.filter(q => !q.adopted && q.imported_decision).length;
    row('settled', cfg.settled, '', cfg.settled, `${adopted} adopted in the page, ${imported} imported from the backlog (not adopted here)${settled.length - adopted - imported ? `, ${settled.length - adopted - imported} otherwise` : ''}`);
    for (const c of a.check()) {
      if (c.level === 'person' && /^r\d+$/.test(c.where)) row('waiting', c.where, (c.message.match(/ on (\S+) waits/) || [])[1], '', 'adoptable: a person adopts it in the lab\'s page');
      else if (c.level === 'warning' && /^decision r\d+ on /.test(c.message)) row('waiting', c.where, (c.message.match(/ on (\S+) cannot/) || [])[1], '', 'blocked: ' + c.message.replace(/^decision r\d+ on \S+ cannot be adopted: /, ''));
      else if (c.level === 'person') row('person', c.where, c.where, 'decision', c.message);
      else row(c.level, c.where, '', '', c.message);
    }
    for (const q of qs) if ((q.flags || []).length) row('flagged', q.id, q.id, q.state, q.flags.join(', ') + ' · ' + q.title);
    for (const r of a.records({ last: last || 8 }).slice().reverse()) row('recent', r.id, r.question, '', `${r.kind}${r.outcome ? ' (' + r.outcome + ')' : r.verdict ? ' (' + r.verdict + ' ' + r.target + ')' : r.action ? ' (' + r.action + ')' : ''} by ${(r.by || []).map(b => (b.label || b.id) + ((b.roles || []).includes('assistant') ? ' (assistant)' : '')).join(', ')}: ${r.title}`);
    return rows;
  });
}
__verb__('overview', { parents: ['lab'], short: 'The lab in one call: how many questions in each state, how the settled ones were settled (adopted or imported), the decisions waiting on a person (adoptable or blocked), flagged questions and the last records; one row per line, by section', fields: {
  last: { type: 'int', default: 8, help: 'How many recent records' },
} });

function exportLab(root, format) { return cli.run(a => a.export(cli.clean({ format, root }))); }
__verb__('exportLab', { name: 'export', parents: ['lab'], short: 'The lab as Markdown: tree (TREE.md), page or pages; lab export T2 --format page is one question', output: 'text', fields: {
  root: { argument: true, default: '', help: 'Only this question and what is under it (page: the question)' },
  format: { type: 'choice', choices: ['tree', 'page', 'pages'], default: 'tree', help: 'What to write' },
} });

function config() { return cli.run(a => a.config()); }
__verb__('config', { parents: ['lab'], short: "The lab's vocabulary: states, outcomes, verdicts, fields" });

function set(value) { return cli.run(a => a.configure(cli.kv(value, 'value') || {})); }
__verb__('set', { parents: ['lab'], short: 'Change a setting: title, adopters (sessions or people), settleBy, initial, settled, reopened', fields: {
  value: { type: 'stringList', required: true, help: 'name=value, e.g. adopters=people' },
} });

function schema() { return cli.run(a => a.schema().ops.map(o => ({ op: o.name, level: o.level, read: o.read, person: o.person, session: o.session, doc: o.doc }))); }
__verb__('schema', { parents: ['lab'], short: 'The operations agents can call, with who may (person: people only; session: a person in the lab\'s page)' });

function whoami() { return cli.run(a => a.whoami()); }
__verb__('whoami', { parents: ['lab'], short: "How this lab sees you: a person, an identity (your delegate's Grove claims: role, questions, model), or a guest" });

function checkClaims(claims) {
  let c;
  try { c = JSON.parse(claims); } catch (e) { throw Object.assign(new Error(`the claims are not JSON: ${e.message}`), { code: 'invalid_argument', extra: { fix: `lab check-claims '{"role":"research","questions":["T2"],"provider":"<provider>","model":"<model the agent runs>"}'` } }); }
  return cli.run(a => a.call('claims.check', { claims: c }));
}
__verb__('checkClaims', { name: 'check-claims', parents: ['lab'], short: "Would these Grove claims hold for a delegate you mint? Checked as the lab reads them, under your own claims; nothing is minted", fields: {
  claims: { argument: true, help: "The JSON you would give slop delegate new … --claims grove='…'" },
} });

function brief(question) { return cli.run(a => a.brief(question)); }
__verb__('brief', { parents: ['lab'], short: 'The Markdown brief an agent is given for a question', output: 'text', fields: { question: { argument: true, help: 'The question' } } });

// importBacklog: parsed counts (questions = items + sections + the root),
// the items whose index status and heading disagree (the index wins), and
// what the import does to states: moved forward, or kept (a re-import moves
// no question backwards; settled stay settled).
function importBacklog(text, root, apply) {
  const p = require('../lib/backlog.js').parse(text, cli.clean({ root }));
  return cli.run(a => {
    const res = a.import(p, { dry: !apply });
    for (const d of p.disagree) console.warn(`warning: ${d.id}: the index says '${d.index}', its heading '${d.heading}'; used the ${d.used}`);
    return Object.assign({ parsed: p.counts, disagree: p.disagree }, res);
  });
}
__verb__('importBacklog', { name: 'import-backlog', parents: ['lab'], short: "Import a BACKLOG.md (dry unless --apply): --text \"$(cat BACKLOG.md)\". It writes the lab's vocabulary (states idea…done, fields), a root question, one track question per section, one question per item (state from the index, fields from its text), an imported decision for each done item (imported_decision, not adopted), links from 'Depends on' lines and directions from the directions section; again: questions move only forward, settled stay settled", fields: {
  text: { required: true, help: "The backlog's Markdown (verbs read no files: pass \"$(cat BACKLOG.md)\")" },
  root: { default: 'BACKLOG', help: 'The id of the root question' },
  apply: { type: 'bool', help: 'Write it (without: report what would be written)' },
} });
