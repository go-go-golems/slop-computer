import { added, newNodes, readsType, renders } from './common.mjs';
export default async function (t) {
  const out = [];
  const truth = t.sql("SELECT json_extract(data,'$.cpu') AS cpu, count(*) AS n FROM events WHERE type = 'mm.fault' AND run = 'boot-19' AND json_extract(data,'$.lat_us') > 250 GROUP BY cpu ORDER BY n DESC");
  out.push({ check: 'truth: boot-19 faults over 250 µs per CPU (whole run)', ok: true, detail: truth.map((r) => 'cpu ' + r.cpu + ': ' + r.n).join(', ') });
  const kb = t.after.boards.find((b) => b.name === 'kernel-boot');
  const before = t.before.boards.find((b) => b.name === 'kernel-boot');
  out.push({ check: 'kernel-boot was changed (override or source)', ok: !!kb && (kb.overrides > 0 || kb.source !== before.source), detail: kb ? kb.overrides + ' overrides' : 'board missing' });
  out.push({ check: 'no new board instead', ok: added(t).length === 0, detail: added(t).map((b) => b.name).join(', ') || 'none' });
  const ir = await t.ir('kernel-boot');
  const base = null;
  const bars = Object.values(ir.nodes).filter((n) => /^chart\.bar/.test(n.kind) && readsType(ir, n, 'mm.fault'));
  const bar = bars[0];
  out.push({ check: 'a bar chart reads mm.fault', ok: !!bar, detail: bars.map((n) => n.id + ' ' + n.kind).join(', ') || Object.values(ir.nodes).map((n) => n.id + ':' + n.kind).join(' ') });
  if (bar) {
    const q = ir.queries[bar.query];
    out.push({ check: 'it groups by cpu', ok: /cpu/.test(q.sql) && /GROUP BY/i.test(q.sql), detail: q.src || q.sql.slice(0, 300) });
    const usesThreshold = ir.edges.some((e) => e[0] === 'param:threshold' && (e[1] === bar.query || e[1] === bar.id));
    out.push({ check: 'it follows the threshold param', ok: usesThreshold, detail: ir.edges.filter((e) => e[1] === bar.query || e[1] === bar.id).map((e) => e.join('→')).join(' ') });
    const usesRun = ir.edges.some((e) => e[0] === 'param:run' && e[1] === bar.query);
    out.push({ check: 'it follows the run param', ok: usesRun, detail: '' });
    const parent = ir.nodes[bar.parent];
    const sib = parent ? parent.children : [];
    out.push({ check: 'it sits right after lat', ok: sib.indexOf(bar.id) === sib.indexOf('lat') + 1, detail: sib.join(', ') });
  }
  const r = await renders(t, 'kernel-boot');
  const panel = bar && r.s.panels.find((p) => p.id === bar.id);
  out.push({ check: 'the board renders, the chart has data', ok: r.ok && !!panel && !panel.empty, detail: r.detail + (panel ? '; chart ' + (panel.empty ? 'empty' : 'drawn') : '') });
  out.push({ check: 'an answer names the top CPU (cpu ' + truth[0].cpu + ')', ok: new RegExp('(cpu|CPU)\\s*' + truth[0].cpu + '\\b').test(t.replies), detail: '' });
  return out;
}
