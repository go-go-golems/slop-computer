import { added, changed, readsType, renders } from './common.mjs';
export default async function (t) {
  const out = [];
  const lo = t.sql("SELECT min(json_extract(data,'$.free_mb')) AS lo FROM events WHERE type='mm.alloc' AND run='boot-19'")[0].lo;
  const oom = t.sql("SELECT count(*) AS n FROM events WHERE type='mm.oom' AND run='boot-19'")[0].n;
  out.push({ check: 'truth: lowest free_mb and OOMs in boot-19', ok: true, detail: `lowest ${lo} MiB, ${oom} OOM kills` });
  const boards = added(t).concat(changed(t));
  out.push({ check: 'a board was made or changed', ok: boards.length > 0, detail: boards.map((b) => b.name).join(', ') || 'none' });
  let found = false;
  for (const b of boards.slice(0, 3)) {
    const ir = await t.ir(b.name);
    const charts = Object.values(ir.nodes).filter((n) => /^chart/.test(n.kind) && readsType(ir, n, 'mm.alloc'));
    for (const n of charts) {
      const q = ir.queries[n.query];
      const marked = n.marks > 0 || n.rules > 0 || Object.values(ir.queries).some((qq) => qq !== q && (qq.reads.types || []).includes('mm.oom') && ir.edges.some((e) => e[0] === qq.id && e[1] === n.id));
      const r = await renders(t, b.name);
      const panel = r.s.panels.find((p) => p.id === n.id);
      out.push({ check: `chart ${b.name}/${n.id} of mm.alloc free_mb`, ok: /free_mb/.test(q.sql), detail: q.src || '' });
      out.push({ check: `chart ${b.name}/${n.id} marks the OOM kills`, ok: marked, detail: `marks ${n.marks}, rules ${n.rules}` });
      out.push({ check: `chart ${b.name}/${n.id} renders with data`, ok: r.ok && !!panel && !panel.empty, detail: r.detail });
      found = true;
    }
  }
  if (!found) out.push({ check: 'a chart reading mm.alloc', ok: false, detail: 'none on the changed boards' });
  out.push({ check: `an answer gives the lowest (${lo} MiB)`, ok: new RegExp('\\b' + lo + '\\s?(MiB|MB|M)\\b').test(t.replies), detail: '' });
  out.push({ check: `an answer gives the OOM count (${oom})`, ok: new RegExp('\\b' + oom + '\\b[^.\\n]{0,30}(OOM|oom|kill)|(OOM|oom|kill)[^.\\n]{0,30}\\b' + oom + '\\b').test(t.replies), detail: '' });
  return out;
}
