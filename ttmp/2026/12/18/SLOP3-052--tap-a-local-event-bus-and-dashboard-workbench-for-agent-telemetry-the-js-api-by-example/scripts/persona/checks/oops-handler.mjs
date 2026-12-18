import { added, newHandlers, renders } from './common.mjs';
export default async function (t) {
  const out = [];
  const truth = t.sql("SELECT json_extract(data,'$.comm') AS comm, count(*) AS n FROM events WHERE type = 'kernel.oops' GROUP BY comm ORDER BY n DESC");
  out.push({ check: 'truth: oopses per comm', ok: true, detail: truth.map((r) => r.comm + ' ' + r.n).join(', ') });
  const hs = newHandlers(t).filter((h) => (h.on || []).includes('kernel.oops'));
  const h = hs[0];
  // a handler, or a board query grouped by comm: board queries rerun on new events, so either is a live count
  // (round 1: all three runs chose the query and the scenario's checklist allows it)
  // round 3: a board's first such query was a stat, groupBy(comm).count() (the number of processes);
  // every query on kernel.oops grouped by comm is a candidate, and the one whose rows match the truth wins
  let qlive = null;
  const rowsMatch = (rows) => truth.every((tr) => rows.some((r) => Object.values(r).includes(tr.comm) && Object.values(r).includes(tr.n)));
  if (!h) for (const b of added(t)) {
    const ir = await t.ir(b.name);
    const qs = Object.values(ir.queries).filter((x) => (x.reads.types || []).includes('kernel.oops') && /GROUP BY/i.test(x.sql || '') && /\$\.comm/.test(x.sql || ''));
    const q = qs.find((x) => rowsMatch(t.sql(x.sql, x.args || []))) || qs[0];
    if (q && (!qlive || rowsMatch(t.sql(q.sql, q.args || [])))) qlive = { board: b.name, q };
    if (qlive && rowsMatch(t.sql(qlive.q.sql, qlive.q.args || []))) break;
  }
  out.push({ check: 'a live count per comm (a handler on kernel.oops, or a board query grouped by comm)', ok: !!h || !!qlive, detail: h ? 'handler ' + h.name : qlive ? 'query on board ' + qlive.board : newHandlers(t).map((x) => x.name + ' on ' + (x.on || []).join(' ')).join('; ') || 'no handler and no grouped query' });
  if (qlive) {
    const rows = t.sql(qlive.q.sql, qlive.q.args || []);
    const match = rowsMatch(rows);
    out.push({ check: 'its rows match the counts per comm', ok: match, detail: rows.slice(0, 6).map((r) => JSON.stringify(r)).join('; ') });
    t.slop(['on', t.store, 'push', 'kernel.oops', '--set', 'comm=tapcheck', '--set', 'cpu=1', '--set', 'msg=check']);
    await t.sleep(500);
    const seen = t.sql(qlive.q.sql, qlive.q.args || []).some((r) => Object.values(r).includes('tapcheck'));
    out.push({ check: 'a new oops is counted live', ok: seen, detail: seen ? 'tapcheck row in the board query' : 'no tapcheck row' });
  }
  let view = null;
  if (h) {
    const live = t.call('handlers', {}).find((x) => x.name === h.name);
    out.push({ check: 'it is live without error', ok: live.state === 'live' && !live.error, detail: live.state + (live.error ? ' ' + JSON.stringify(live.error) : '') });
    view = h.name;
    const rows = t.sql("SELECT key, data FROM derived WHERE view = ?", [view]).map((r) => ({ key: r.key, data: JSON.parse(r.data) }));
    // a numeric field whose value per row equals the truth for the comm in its key or data
    const countOf = (r) => { const nums = Object.values(r.data).filter((v) => typeof v === 'number' && v < 1e6); return nums; };
    const match = truth.every((tr) => rows.some((r) => (r.key.includes(tr.comm) || Object.values(r.data).includes(tr.comm)) && countOf(r).includes(tr.n)));
    out.push({ check: 'its rows match the counts per comm', ok: match, detail: rows.slice(0, 6).map((r) => r.key + ' ' + JSON.stringify(r.data)).join('; ') });
    // live: a new oops is counted
    t.slop(['on', t.store, 'push', 'kernel.oops', '--set', 'comm=tapcheck', '--set', 'cpu=1', '--set', 'msg=check']);
    let seen = false;
    for (let i = 0; i < 10 && !seen; i++) { await t.sleep(1000); seen = t.sql("SELECT count(*) AS n FROM derived WHERE view = ? AND (key LIKE '%tapcheck%' OR data LIKE '%tapcheck%')", [view])[0].n > 0; }
    out.push({ check: 'a new oops is counted live', ok: seen, detail: seen ? 'tapcheck row appeared' : 'no row for tapcheck after 10 s' });
  }
  const boards = added(t);
  out.push({ check: 'a new board', ok: boards.length > 0, detail: boards.map((b) => b.name).join(', ') || 'none' });
  for (const b of boards.slice(0, 2)) {
    const ir = await t.ir(b.name);
    const reads = Object.values(ir.queries).flatMap((q) => (q.reads.views || []).concat(q.reads.types || []));
    out.push({ check: `board ${b.name} reads the counts`, ok: reads.some((r) => r === view || r === 'kernel.oops'), detail: 'reads ' + [...new Set(reads)].join(', ') });
    const r = await renders(t, b.name);
    out.push({ check: `board ${b.name} renders with data`, ok: r.ok && r.s.panels.some((p) => !p.empty), detail: r.detail });
  }
  out.push({ check: 'an answer names make as the top process', ok: /\bmake\b/.test(t.replies), detail: '' });
  return out;
}
