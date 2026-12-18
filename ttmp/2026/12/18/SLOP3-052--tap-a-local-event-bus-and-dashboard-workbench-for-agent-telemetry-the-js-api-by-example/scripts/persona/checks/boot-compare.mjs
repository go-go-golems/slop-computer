import { added, renders } from './common.mjs';
export default async function (t) {
  const out = [];
  const d = t.sql("SELECT json_extract(data,'$.stage') AS stage, sum(CASE WHEN run='boot-16' THEN json_extract(data,'$.dur_ms') END) AS b16, sum(CASE WHEN run='boot-17' THEN json_extract(data,'$.dur_ms') END) AS b17, sum(CASE WHEN run='boot-18' THEN json_extract(data,'$.dur_ms') END) AS b18 FROM events WHERE type='boot.stage' GROUP BY stage ORDER BY min(json_extract(data,'$.idx'))");
  out.push({ check: 'truth: stage ms 16 → 17/18', ok: true, detail: d.map((r) => `${r.stage} ${r.b16}→${r.b17}/${r.b18}`).join('; ') });
  out.push({ check: 'an answer names mm_init with +72', ok: /mm_init/.test(t.replies) && /\+?\s?72\b/.test(t.replies), detail: '' });
  const boards = added(t);
  out.push({ check: 'a new board', ok: boards.length > 0, detail: boards.map((b) => b.name).join(', ') || 'none' });
  for (const b of boards.slice(0, 2)) {
    const ir = await t.ir(b.name);
    const sel = (ir.params || []).filter((p) => /select/.test(JSON.stringify(p)));
    out.push({ check: `board ${b.name} has two run pickers`, ok: sel.length >= 2, detail: JSON.stringify(ir.params).slice(0, 300) });
    const reads = Object.values(ir.queries).flatMap((q) => (q.reads.views || []).concat(q.reads.types || []));
    out.push({ check: `board ${b.name} reads boot stages`, ok: reads.some((r) => r === 'boot.stage' || r === 'boot-stages' || r === 'boot.*'), detail: 'reads ' + [...new Set(reads)].join(', ') });
    const r = await renders(t, b.name);
    out.push({ check: `board ${b.name} renders with data`, ok: r.ok && r.s.panels.some((p) => !p.empty), detail: r.detail });
  }
  return out;
}
