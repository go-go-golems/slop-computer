// Helpers for the scenario checkers. A checker returns [{check, ok, detail}].
export const added = (t) => t.after.boards.filter((b) => !t.before.boards.some((x) => x.name === b.name));
export const changed = (t) => t.after.boards.filter((b) => { const x = t.before.boards.find((y) => y.name === b.name); return x && (x.overrides !== b.overrides || x.source !== b.source); });
export const newHandlers = (t) => t.after.handlers.filter((h) => !t.before.handlers.some((x) => x.name === h.name));
export const changedHandlers = (t) => t.after.handlers.filter((h) => { const x = t.before.handlers.find((y) => y.name === h.name); return x && JSON.stringify(x.spec) !== JSON.stringify(h.spec); });
export const toolCalls = (t) => t.trace.filter((x) => x.kind === 'tool');
// a page check: the board renders, no panel errors; what is empty
export async function renders(t, name) {
  const s = await t.page(name);
  const errs = s.panels.filter((p) => p.error);
  return { s, ok: !s.boardError && errs.length === 0 && s.board === name, detail: s.boardError ? 'board error: ' + s.boardError : errs.length ? errs.map((p) => (p.title || p.id) + ': ' + p.error).join('; ') : `${s.panels.length} panels, ${s.panels.filter((p) => p.empty).length} empty` };
}
// nodes of a built board that are not in the base IR
export function newNodes(ir, base) { return Object.values(ir.nodes).filter((n) => !base || !base.nodes[n.id]); }
export const readsType = (ir, n, type) => { const q = ir.queries[n.query]; return !!q && (q.reads.types || []).some((x) => x === type || x === '*' || (x.endsWith('*') && type.startsWith(x.slice(0, -1)))); };
export const readsView = (ir, n) => { const q = ir.queries[n.query]; return q ? (q.reads.views || []) : []; };
export const mentions = (text, re) => re.test(text || '');
export const truthRows = (t, q, a) => t.sql(q, a);
