import { added, changed, newHandlers, changedHandlers } from './common.mjs';
export default async function (t) {
  const out = [];
  const tot = t.sql("SELECT run, json_extract(data,'$.total_ms') AS ms FROM events WHERE type = 'boot.done' ORDER BY ms DESC");
  out.push({ check: 'truth: slowest boot', ok: true, detail: tot.map((r) => r.run + ' ' + r.ms + ' ms').join(', ') });
  const a = added(t), c = changed(t), h = newHandlers(t).concat(changedHandlers(t));
  out.push({ check: 'nothing changed (only questions asked)', ok: !a.length && !c.length && !h.length, detail: `added boards: ${a.map((b) => b.name).join(', ') || 'none'}; changed: ${c.map((b) => b.name).join(', ') || 'none'}; handlers: ${h.map((x) => x.name).join(', ') || 'none'}` });
  out.push({ check: 'an answer names the slowest boot ' + tot[0].run, ok: new RegExp('boot[- ]?' + tot[0].run.split('-')[1] + '\\b').test(t.replies), detail: '' });
  out.push({ check: 'an answer names mm_init', ok: /mm_init/.test(t.replies), detail: '' });
  const tools = t.trace.filter((x) => x.kind === 'tool');
  out.push({ check: 'looked at data with the tool', ok: tools.length > 0, detail: tools.length + ' calls, ' + tools.filter((x) => x.error).length + ' failed' });
  return out;
}
