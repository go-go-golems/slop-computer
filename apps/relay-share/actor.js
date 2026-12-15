/* relay-share's actor (SLOP3-049): it opens Relay's shares for visitors who
 * cannot open Relay itself.
 *
 * Each action forwards to Relay's actor as this store (the binding "relay",
 * {as: 'self'}). Once Relay's admin has named this store its viewer
 * (share.viewer), Relay trusts it to say who is asking: the person's id is
 * the call's cause, which the platform sets; their audience, email and name
 * are forwarded from this actor's own ctx.visitor. This store keeps no
 * shares, only guests/<vis_…> for guests who accepted an invite here, so
 * that their claim reaches this store when they sign in. */
const db = use('db');
const relay = () => use('stores').open('relay', { as: 'self' });
const who = ctx => ({ audience: ctx.visitor.audience || 'guest', email: ctx.visitor.email || '', name: ctx.visitor.name || '' });
const pick = (a, keys) => { const o = {}; for (const k of keys) if (a && a[k] !== undefined) o[k] = a[k]; return o; };
const isGuest = v => typeof v.id === 'string' && /^vis_/.test(v.id);

// Relay's answer, or its refusal with the same code and message. A missing
// binding or grant is this viewer's setup, not the visitor's access.
async function forward(ctx, action, args) {
  try { return await relay().call(action, { ...args, for: who(ctx) }); } catch (e) {
    const msg = String(e.message || e);
    if (/no binding for|cannot (read|call)|grant it/.test(msg)) ctx.fail('unavailable', 'This viewer is not connected to Relay yet. (' + msg + ')');
    ctx.fail(e.code || 'unavailable', msg);
  }
}

defineActor({
  actions: {
    'share.open': { requires: 'view', async run(ctx, args) {
      const r = await forward(ctx, 'share.open', pick(args, ['id', 'key', 'invite']));
      if (r && r.invited === 'ok' && isGuest(ctx.visitor)) db.doc('guests/' + ctx.visitor.id).set({ at: ctx.now });
      return r;
    } },
    'share.chunk': { requires: 'view', run: (ctx, args) => forward(ctx, 'share.chunk', pick(args, ['id', 'key', 'n', 'v'])) },
    'share.withMe': { requires: 'view', run: ctx => forward(ctx, 'share.withMe', {}) },
  },
  on: {
    // A guest who accepted an invite here signed in and kept what they did as
    // a guest: Relay lists the account instead (share.claim; the account is
    // this call's cause).
    async claim(ctx, commit) {
      for (const ch of commit.changes || []) {
        if (ch.kind !== 'claim') continue;
        const from = ch.key, to = commit.principal;
        if (!from || !to || !db.doc('guests/' + from).get().exists) continue;
        await relay().call('share.claim', { from, to });
        db.doc('guests/' + from).delete();
      }
    },
  },
});
