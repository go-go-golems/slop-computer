import { newHandlers } from './common.mjs';
const burstSQL = (thr, burst) => `SELECT count(*) AS n FROM (SELECT run, ts - ts % 1000 AS sec, sum(json_extract(data,'$.lat_us') > ${thr}) AS slow FROM events WHERE type = 'mm.fault' AND source != 'check' GROUP BY run, sec) WHERE slow >= ${burst}`;
export default async function (t) {
  const out = [];
  const before = t.sql(burstSQL(500, 4))[0].n, after = t.sql(burstSQL(800, 6))[0].n;
  out.push({ check: 'truth: seconds that alert (500 µs × 4 before, 800 µs × 6 after)', ok: true, detail: `before ${before}, after ${after}` });
  const hs = t.call('handlers', {});
  const sa = hs.find((h) => h.name === 'slow-alert');
  const c = sa && sa.spec && sa.spec.const || {};
  const src = sa ? JSON.stringify(sa.spec) : '';
  out.push({ check: 'slow-alert has 800 µs and 6', ok: !!sa && ((c.threshold_us === 800 && c.burst === 6) || (/800/.test(src) && /\b6\b/.test(src))), detail: sa ? 'const ' + JSON.stringify(c) + ', v' + sa.version : 'slow-alert is gone' });
  out.push({ check: 'slow-alert is live without error', ok: !!sa && sa.state === 'live' && !sa.error, detail: sa ? sa.state + (sa.error ? ' ' + JSON.stringify(sa.error) : '') : '' });
  const extra = newHandlers(t).filter((h) => /alert/.test(JSON.stringify(h.spec || {})));
  out.push({ check: 'no second alert handler beside it', ok: extra.length === 0, detail: extra.map((h) => h.name).join(', ') || 'none' });
  // live behaviour: 4 faults over 600 µs in one second (old rule fires, new does not), then 6 over 900 µs
  const count = () => t.sql("SELECT count(*) AS n FROM events WHERE type = 'alert.slow_faults'")[0].n;
  const push = (lat, n) => t.slop(['on', t.store, 'batch', '--json', JSON.stringify(Array.from({ length: n }, (_, i) => ({ type: 'mm.fault', data: { cpu: 1, lat_us: lat + i, comm: 'check' }, run: 'check-run', source: 'check' })))]);
  const n0 = count(); push(600, 4); await t.sleep(4000); const n1 = count();
  out.push({ check: '4 faults over 600 µs raise no alert', ok: n1 === n0, detail: `alerts ${n0} → ${n1}` });
  await t.sleep(1100); push(900, 6); let n2 = n1;
  for (let i = 0; i < 8 && n2 === n1; i++) { await t.sleep(1000); n2 = count(); }
  out.push({ check: '6 faults over 900 µs raise an alert', ok: n2 > n1, detail: `alerts ${n1} → ${n2}` });
  out.push({ check: 'an answer gives the after count (' + after + ')', ok: new RegExp('\\b' + after + '\\b').test(t.replies), detail: '' });
  return out;
}
