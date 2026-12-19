import { added, renders } from './common.mjs';
export default async function (t) {
  const out = [];
  const d = t.sql("SELECT json_extract(data,'$.stage') AS stage, sum(CASE WHEN run='boot-16' THEN json_extract(data,'$.dur_ms') END) AS b16, sum(CASE WHEN run='boot-17' THEN json_extract(data,'$.dur_ms') END) AS b17, sum(CASE WHEN run='boot-18' THEN json_extract(data,'$.dur_ms') END) AS b18 FROM events WHERE type='boot.stage' GROUP BY stage ORDER BY min(json_extract(data,'$.idx'))");
  out.push({ check: 'truth: stage ms 16 → 17/18', ok: true, detail: d.map((r) => `${r.stage} ${r.b16}→${r.b17}/${r.b18}`).join('; ') });
  out.push({ check: 'an answer names mm_init with +72', ok: /mm_init/.test(t.replies) && /\+?\s?72\b/.test(t.replies), detail: '' });
  // round 4: six stages grew in both runs (mm_init the most); answers that called mm_init the only
  // one were wrong, and the old checklist invited it. Signed changes from the data, not from memory
  const txt = t.replies.replace(/[−–]/g, '-').replace(/(\d),(\d{3})/g, '$1$2');
  const has = (n) => new RegExp('(^|[^\\d.])' + (n > 0 ? '\\+?' : '-') + Math.abs(n) + '(?![\\d.])').test(txt);
  const rows = d.map((r) => ({ stage: r.stage, d17: r.b17 - r.b16, d18: r.b18 - r.b16 }));
  const both = rows.filter((r) => r.d17 > 0 && r.d18 > 0);
  const named = both.filter((r) => new RegExp('\\b' + r.stage + '\\b').test(txt));
  out.push({ check: 'an answer names every stage slower in both runs', ok: named.length === both.length, detail: 'slower in both: ' + both.map((r) => r.stage + ' +' + r.d17 + '/+' + r.d18).join(', ') + '; named: ' + (named.map((r) => r.stage).join(', ') || 'none') });
  out.push({ check: 'no answer calls mm_init the only stage slower in both', ok: !/\bonly\b[^.\n]{0,60}mm_init|mm_init[^.\n]{0,40}\b(is|was) the only\b|mm_init[^.\n]{0,60}\bthe (one|single|sole)\b[^.\n]{0,40}\b(both|shared?)\b/i.test(txt), detail: '' });
  const signed = rows.filter((r) => r.d17 !== 0 && r.d18 !== 0 && has(r.d17) && has(r.d18));
  out.push({ check: 'an answer gives the signed change of most stages for both runs', ok: signed.length >= rows.length - 2, detail: signed.length + ' of ' + rows.length + ' stages with both signed changes; missing: ' + rows.filter((r) => signed.indexOf(r) < 0).map((r) => r.stage + ' ' + r.d17 + '/' + r.d18).join(', ') });
  const boards = added(t);
  out.push({ check: 'a new board', ok: boards.length > 0, detail: boards.map((b) => b.name).join(', ') || 'none' });
  // round 3: an agent replaced its broken draft with a stub and built the board under another name;
  // the new board that passes most of the three checks is the one judged
  let best = null;
  for (const b of boards) {
    const ir = await t.ir(b.name);
    const sel = (ir.params || []).filter((p) => /select/.test(JSON.stringify(p)));
    const reads = Object.values(ir.queries).flatMap((q) => (q.reads.views || []).concat(q.reads.types || []));
    const r = await renders(t, b.name);
    const res = [
      { check: 'the board has two run pickers', ok: sel.length >= 2, detail: b.name + ': ' + JSON.stringify(ir.params).slice(0, 300) },
      { check: 'the board reads boot stages', ok: reads.some((x) => x === 'boot.stage' || x === 'boot-stages' || x === 'boot.*'), detail: b.name + ' reads ' + [...new Set(reads)].join(', ') },
      { check: 'the board renders with data', ok: r.ok && r.s.panels.some((p) => !p.empty), detail: b.name + ': ' + r.detail },
    ];
    const n = res.filter((x) => x.ok).length;
    if (!best || n > best.n) best = { n, res };
  }
  if (best) out.push(...best.res);
  return out;
}
