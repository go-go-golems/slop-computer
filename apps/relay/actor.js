/* Relay's actor: sharing (SLOP3-048, design section 8).
 *
 * Everything else in Relay is the page's: a person's chats, objects and
 * artifact code live under data/users/<id>/relay, private to them. A share
 * is a record here (shares/<id>, invites/<hash>: actor-only paths, see the
 * rules in app.json) that says who may open a snapshot the owner's page wrote
 * to data/users/<owner>/relay/shared/<id>.<v>.<n>. This actor reads that
 * snapshot for the visitors the record admits: an actor reads its own
 * store's private paths, a page never reads another person's. */
const db = use('db');
const crypto = use('crypto');
const A = require('./share/access.js');

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const rand = () => crypto.randomBytes(16).toString('hex');
const shareDoc = id => db.doc('shares/' + id);

function load(id) {
  if (typeof id !== 'string' || !A.ID.test(id)) return null;
  const d = shareDoc(id).get();
  return d.exists ? d.data() : null;
}
function fail(ctx, why) { const f = A.FAIL[why]; ctx.fail(f.code, f.msg); }

// The store an admin named as Relay's viewer (share.viewer; SLOP3-049), or null.
function viewerConfig() {
  const d = db.doc('config/viewer').get();
  return d.exists ? d.data() : null;
}
const isViewer = (ctx, cfg) => !!cfg && ctx.visitor.audience === 'store' && ctx.visitor.id === 'store:' + cfg.store;
// Who a view action decides for. From the designated viewer store (relay-share),
// the person it speaks for: the id is the call's cause, set by the platform;
// audience, email and name are the viewer's forward (args.for). Any other
// store is itself, which no share lists and which is not signed in.
function visitor(ctx, args) {
  const v = ctx.visitor;
  if (v.audience === 'store') {
    if (isViewer(ctx, viewerConfig())) return A.forwarded(v.cause, args && args.for);
    return { id: v.id || '', audience: 'store', email: '', name: '' };
  }
  return { id: v.id || '', audience: v.audience || '', email: v.email || '', name: v.name || '' };
}
// A guest became an account: move what the shares keep under the guest's id.
function moveGuest(from, to) {
  for (const d of db.collection('shares').where('peopleIds', 'array-contains', from).get().docs) {
    const s = A.moveGuestShare(d.data(), from, to);
    if (s) shareDoc(d.id).set(s);
  }
  for (const d of db.collection('invites').where('by', 'array-contains', from).get().docs) {
    const i = A.moveGuestInvite(d.data(), from, to);
    if (i) db.doc('invites/' + d.id).set(i);
  }
}
// An owner-only action: the share must exist and be the caller's.
function mine(ctx, id) {
  const s = load(id);
  if (!s || !ctx.visitor.id || s.owner !== ctx.visitor.id) ctx.fail('not_found', 'You have no share ' + String(id).slice(0, 40));
  return s;
}
function owner(ctx) {
  const v = ctx.visitor;
  if (!v.id || !A.signedIn(v)) ctx.fail('audience_required', 'Sign in to share.');
  return v;
}
function invitesOf(id) { return db.collection('invites').where('share', '==', id).get().docs.map(d => d.data()); }
function admit(ctx, s, args) {
  const d = A.decide(s, visitor(ctx, args), args.key, ctx.now, sha);
  if (!d.ok) fail(ctx, d.why);
  return d;
}

defineActor({
  actions: {
    // Create a share, or change one's settings; resetKey makes a new link.
    // The key comes back only here, when it is made.
    'share.save': { requires: 'interact', run(ctx, args) {
      const v = owner(ctx);
      args = args || {};
      let s = args.id ? mine(ctx, args.id) : null, key = null;
      const r = A.settings(args, s, ctx.now);
      if (r.error) ctx.fail('invalid_argument', r.error);
      if (!s) {
        if (db.collection('shares').where('owner', '==', v.id).get().size >= A.LIMITS.shares) ctx.fail('quota_exceeded', 'You have ' + A.LIMITS.shares + ' shares: stop sharing some first.');
        key = rand();
        s = { id: 'sh' + rand(), owner: v.id, root: r.root, created: ctx.now, v: 0, chunks: 0, bytes: 0, opens: 0, lastOpenAt: 0, publishedAt: 0, keyHash: sha(key), keyAt: ctx.now };
      } else if (args.resetKey) {
        key = rand();
        s.keyHash = sha(key);
        s.keyAt = ctx.now;
      }
      Object.assign(s, r.fields, { ownerName: v.name || s.ownerName || '', updated: ctx.now });
      A.flatten(s);
      shareDoc(s.id).set(s);
      return { share: A.ownerView(s, invitesOf(s.id)), key };
    } },

    // Point the share at a new snapshot the owner's page has written.
    'share.publish': { requires: 'interact', run(ctx, args) {
      owner(ctx);
      args = args || {};
      const s = mine(ctx, args.id);
      const v = args.v, n = args.chunks, bytes = args.bytes;
      if (!Number.isInteger(n) || n < 1 || n > A.LIMITS.chunks) ctx.fail('invalid_argument', 'chunks is 1 to ' + A.LIMITS.chunks);
      if (v !== (s.v || 0) + 1) ctx.fail('conflict', 'This share was updated meanwhile (now v' + s.v + '): update again.');
      for (let i = 0; i < n; i++) {
        const c = db.doc(A.chunkPath(s.owner, s.id, v, i)).get();
        if (!c.exists || c.data().v !== v || c.data().n !== i || typeof c.data().s !== 'string') ctx.fail('invalid_argument', 'chunk ' + i + ' of v' + v + ' is missing');
      }
      const old = { v: s.v, chunks: s.chunks };
      Object.assign(s, { v, chunks: n, bytes: Number.isInteger(bytes) ? bytes : 0, publishedAt: ctx.now, updated: ctx.now });
      shareDoc(s.id).set(s);
      return { share: A.ownerView(s, invitesOf(s.id)), old };
    } },

    // The caller's shares, with their invites.
    'share.mine': { requires: 'interact', run(ctx) {
      const v = owner(ctx);
      const invs = db.collection('invites').where('owner', '==', v.id).get().docs.map(d => d.data());
      const shares = db.collection('shares').where('owner', '==', v.id).get().docs.map(d => d.data());
      shares.sort((a, b) => (b.updated || 0) - (a.updated || 0));
      const cfg = viewerConfig();   // links open in the viewer store when there is one
      return { shares: shares.map(s => A.ownerView(s, invs.filter(i => i.share === s.id))), viewer: cfg ? { url: cfg.url } : null };
    } },

    // Stop sharing: the record and its invites go; the page deletes the chunks.
    'share.remove': { requires: 'interact', run(ctx, args) {
      owner(ctx);
      const s = mine(ctx, (args || {}).id);
      for (const d of db.collection('invites').where('share', '==', s.id).get().docs) db.doc('invites/' + d.id).delete();
      shareDoc(s.id).delete();
      return { removed: true, v: s.v, chunks: s.chunks };
    } },

    // A link that adds whoever opens it to the share's people. The token
    // comes back once; only its hash is kept.
    'share.invite': { requires: 'interact', run(ctx, args) {
      const v = owner(ctx);
      args = args || {};
      const s = mine(ctx, args.id);
      const r = A.inviteSettings(args, ctx.now);
      if (r.error) ctx.fail('invalid_argument', r.error);
      if (invitesOf(s.id).length >= A.LIMITS.invites) ctx.fail('quota_exceeded', 'A share has at most ' + A.LIMITS.invites + ' invite links.');
      const token = rand(), h = sha(token).slice(0, 40);
      const inv = { share: s.id, owner: v.id, ref: 'inv_' + h.slice(0, 12), note: r.note, uses: r.uses, used: 0, expiresAt: r.expiresAt, guests: r.guests, by: [], created: ctx.now };
      db.doc('invites/' + h).set(inv);
      return { invite: A.inviteView(inv), token };
    } },

    'share.uninvite': { requires: 'interact', run(ctx, args) {
      owner(ctx);
      args = args || {};
      const s = mine(ctx, args.id);
      const ds = db.collection('invites').where('share', '==', s.id).get().docs.filter(d => d.data().ref === args.invite);
      for (const d of ds) db.doc('invites/' + d.id).delete();
      return { removed: ds.length > 0 };
    } },

    // A viewer opens a share: an invite in the link is redeemed first, then
    // the record decides. Returns what the page needs to fetch the chunks.
    'share.open': { requires: 'view', run(ctx, args) {
      args = args || {};
      let s = load(args.id), invited = null;
      if (s && typeof args.invite === 'string' && A.HEX.test(args.invite)) {
        const h = sha(args.invite).slice(0, 40);
        const d = db.doc('invites/' + h).get();
        const r = A.redeem(d.exists ? d.data() : null, s, visitor(ctx, args), ctx.now);
        invited = r.result;
        if (r.result === 'ok' && r.changed) {
          db.doc('invites/' + h).set(r.inv);
          s = r.s;
          shareDoc(s.id).set(s);
        }
      }
      const d = A.decide(s, visitor(ctx, args), args.key, ctx.now, sha);
      if (!d.ok) fail(ctx, invited && invited !== 'ok' && d.why !== 'empty' ? invited : d.why);
      if (d.as !== 'owner') {
        s.opens = (s.opens || 0) + 1;
        s.lastOpenAt = ctx.now;
        shareDoc(s.id).set(s);
      }
      return { share: A.publicView(s), as: d.as, invited };
    } },

    // One chunk of the published snapshot, for a visitor the record admits.
    'share.chunk': { requires: 'view', run(ctx, args) {
      args = args || {};
      const s = load(args.id);
      admit(ctx, s, args);
      const n = args.n;
      if (!Number.isInteger(n) || n < 0 || n >= s.chunks) ctx.fail('invalid_argument', 'no chunk ' + n);
      if (args.v !== undefined && args.v !== s.v) ctx.fail('conflict', 'This share was updated while it loaded: open it again.');
      const c = db.doc(A.chunkPath(s.owner, s.id, s.v, n)).get();
      if (!c.exists) ctx.fail('unavailable', 'This share is being updated: open it again in a moment.');
      return { s: c.data().s, n, of: s.chunks, v: s.v };
    } },

    // Shares that list the caller, by account or by email.
    'share.withMe': { requires: 'view', run(ctx, args) {
      const v = visitor(ctx, args || {});
      if (!v.id) return { shares: [] };
      const found = new Map();
      for (const d of db.collection('shares').where('peopleIds', 'array-contains', v.id).get().docs) found.set(d.id, d.data());
      const email = A.normEmail(v.email);
      if (email) for (const d of db.collection('shares').where('peopleEmails', 'array-contains', email).get().docs) found.set(d.id, d.data());
      const out = [...found.values()].filter(s => s.v && s.owner !== v.id && !(s.expiresAt && s.expiresAt <= ctx.now)).map(A.publicView);
      out.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
      return { shares: out };
    } },

    // The store that opens shares for Relay's visitors (SLOP3-049): read it,
    // name it ({store, url}), or forget it ({clear: true}). Its visitors'
    // identities are trusted from it, so only an admin of relay decides.
    'share.viewer': { requires: 'admin', run(ctx, args) {
      args = args || {};
      if (args.clear) { db.doc('config/viewer').delete(); return { viewer: null }; }
      if (args.store === undefined && args.url === undefined) return { viewer: viewerConfig() };
      const r = A.viewerSettings(args);
      if (r.error) ctx.fail('invalid_argument', r.error);
      const cfg = { store: r.store, url: r.url, at: ctx.now, by: ctx.visitor.id || '' };
      db.doc('config/viewer').set(cfg);
      return { viewer: cfg };
    } },

    // The viewer forwards a claim it received: its guest `from` became the
    // account `to`, who is the cause of this call.
    'share.claim': { requires: 'view', run(ctx, args) {
      args = args || {};
      if (!isViewer(ctx, viewerConfig())) ctx.fail('permission_denied', 'Only Relay\'s viewer store forwards claims.');
      const from = args.from, to = args.to;
      if (typeof from !== 'string' || !/^vis_/.test(from) || !A.PERSON.test(from)) ctx.fail('invalid_argument', 'from is a guest (vis_…)');
      if (typeof to !== 'string' || !/^usr_/.test(to) || !A.PERSON.test(to)) ctx.fail('invalid_argument', 'to is an account (usr_…)');
      if (ctx.visitor.cause !== to) ctx.fail('permission_denied', 'A claim is forwarded by the account that made it.');
      moveGuest(from, to);
      return { moved: true };
    } },
  },

  on: {
    // A guest who redeemed an invite in Relay signed in and kept what they
    // did as a guest: list the account instead of the guest. Safe to run
    // twice. (Through the viewer, relay-share forwards it: share.claim.)
    claim(ctx, commit) {
      for (const ch of commit.changes || []) {
        if (ch.kind !== 'claim') continue;
        const from = ch.key, to = commit.principal;
        if (from && to) moveGuest(from, to);
      }
    },
  },
});
