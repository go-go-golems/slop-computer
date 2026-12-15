/* Sharing's rules (SLOP3-048, design sections 5 and 6): pure functions over
 * a share record, loaded by actor.js (require) and by the node tests. Nothing
 * here touches the database: the actor reads and writes, this decides. */

const GENERAL = ['restricted', 'members', 'anyone'];
const VIEWS = ['chat', 'artifact', 'widget', 'doc', 'image'];
const SIGNED_IN = ['member', 'subscriber', 'admin'];
const LIMITS = { people: 200, invites: 50, chunks: 64, title: 200, note: 120, shares: 500, uses: 1000, hours: 24 * 366 };
const ID = /^sh[0-9a-f]{32}$/;                  // a share
const REF = /^[A-Za-z]{1,3}[0-9a-z]{1,16}$/;     // a Relay object id (uid())
const PERSON = /^(usr|vis)_[0-9a-z]{6,40}$/;
const EMAIL = /^[^\s@<>()",;:]{1,64}@[^\s@<>()",;:.]+(\.[^\s@<>()",;:.]+)+$/;
const HEX = /^[0-9a-f]{32}$/;                   // keys and invite tokens

// What a refusal means to the viewer: the error code the page sees and the message.
const FAIL = {
  gone: { code: 'not_found', msg: 'It was removed, it expired, or the link is incomplete.' },
  empty: { code: 'unavailable', msg: 'Nothing has been shared here yet.' },
  sign_in: { code: 'audience_required', msg: 'Sign in to open this.' },
  not_listed: { code: 'permission_denied', msg: 'You do not have access to this.' },
  used_up: { code: 'not_found', msg: 'This invitation has been used up.' },
  expired: { code: 'not_found', msg: 'This invitation has expired.' },
  invalid: { code: 'not_found', msg: 'This invitation does not work: it was revoked, or the link is incomplete.' },
  sign_in_invite: { code: 'audience_required', msg: 'Sign in to accept this invitation.' },
};

const signedIn = v => SIGNED_IN.includes(v && v.audience);
const normEmail = e => String(e || '').trim().toLowerCase();

/** decide: may visitor v open share s with key (from the link's fragment)?
 *  v: {id, audience, email}; hash: the SHA-256 function. Returns {ok, as} or {ok: false, why}. */
function decide(s, v, key, now, hash) {
  if (!s) return { ok: false, why: 'gone' };
  if (v.id && v.id === s.owner) return { ok: true, as: 'owner' };
  if (s.expiresAt && s.expiresAt <= now) return { ok: false, why: 'gone' };
  if (!s.v) return { ok: false, why: 'empty' };
  const email = normEmail(v.email);
  const listed = (s.people || []).some(p => (p.id && p.id === v.id) || (p.email && email && p.email === email));
  if (listed) return { ok: true, as: 'person' };
  const keyOk = typeof key === 'string' && HEX.test(key) && !!s.keyHash && hash(key) === s.keyHash;
  if (keyOk && s.general === 'anyone') return { ok: true, as: 'link' };
  if (keyOk && s.general === 'members') return signedIn(v) ? { ok: true, as: 'link' } : { ok: false, why: 'sign_in' };
  if (!signedIn(v)) return { ok: false, why: 'sign_in' };   // they may be listed under an account
  return { ok: false, why: keyOk ? 'not_listed' : 'gone' }; // a wrong key looks like a missing share
}

/** redeem: what an invite does for visitor v. Returns {result, inv, s} with
 *  result ok | sign_in_invite | used_up | expired | invalid; on ok the
 *  returned inv and s carry the change (the caller writes both). */
function redeem(inv, s, v, now) {
  if (!inv || !s || inv.share !== s.id) return { result: 'invalid' };
  if (inv.expiresAt && inv.expiresAt <= now) return { result: 'expired' };
  if (!v.id || !PERSON.test(v.id)) return { result: 'invalid' };
  if (!signedIn(v) && !inv.guests) return { result: 'sign_in_invite' };
  if ((inv.by || []).includes(v.id)) return { result: 'ok', inv, s, changed: false };
  if (inv.uses && inv.used >= inv.uses) return { result: 'used_up' };
  if ((s.people || []).length >= LIMITS.people) return { result: 'used_up' };
  const people = (s.people || []).some(p => p.id === v.id) ? s.people : [...(s.people || []), { id: v.id, via: inv.ref, at: now, name: String(v.name || '').slice(0, 80) }];
  const ns = flatten({ ...s, people });
  const ni = { ...inv, used: (inv.used || 0) + 1, by: [...(inv.by || []), v.id] };
  return { result: 'ok', inv: ni, s: ns, changed: true };
}

/** settings: validate what the owner's dialog sends. prev is the existing
 *  record (null when creating). Returns {error} or {root, fields}. */
function settings(a, prev, now) {
  a = a && typeof a === 'object' ? a : {};
  let root = prev ? prev.root : null;
  if (!prev) {
    const r = a.root || {};
    if (!VIEWS.includes(r.view)) return { error: 'root.view is one of ' + VIEWS.join(', ') };
    if (typeof r.ref !== 'string' || !REF.test(r.ref)) return { error: 'root.ref is a Relay object id' };
    root = { view: r.view, ref: r.ref };
  }
  const f = {};
  if ('title' in a || !prev) {
    const t = String(a.title == null ? '' : a.title).trim().replace(/\s+/g, ' ');
    if (t.length > LIMITS.title) return { error: 'the title is at most ' + LIMITS.title + ' characters' };
    f.title = t || 'Shared from Relay';
  }
  if ('general' in a || !prev) {
    const g = a.general == null ? 'restricted' : a.general;
    if (!GENERAL.includes(g)) return { error: 'general is one of ' + GENERAL.join(', ') };
    f.general = g;
  }
  if ('expiresAt' in a || !prev) {
    const e = a.expiresAt == null ? 0 : a.expiresAt;
    if (typeof e !== 'number' || !isFinite(e) || e < 0) return { error: 'expiresAt is a time in ms, or 0 for never' };
    if (e && e <= now) return { error: 'expiresAt is in the past' };
    f.expiresAt = Math.floor(e);
  }
  if ('follow' in a || !prev) f.follow = !!a.follow;
  if ('people' in a || !prev) {
    const list = a.people == null ? [] : a.people;
    if (!Array.isArray(list)) return { error: 'people is a list' };
    if (list.length > LIMITS.people) return { error: 'at most ' + LIMITS.people + ' people' };
    const old = (prev && prev.people) || [];
    const out = [], seen = new Set();
    for (const p of list) {
      const email = p && p.email != null ? normEmail(p.email) : '';
      const id = p && p.id != null ? String(p.id) : '';
      if (email && !EMAIL.test(email)) return { error: email + ' is not an email address' };
      if (id && !PERSON.test(id)) return { error: 'a person id is usr_… or vis_…' };
      if (!email && !id) return { error: 'each person has an email or an id' };
      const k = id || 'e:' + email;
      if (seen.has(k)) continue;
      seen.add(k);
      const was = old.find(o => (id && o.id === id) || (email && o.email === email));
      out.push(was ? { ...was } : { ...(id ? { id } : {}), ...(email ? { email } : {}), via: 'owner', at: now, name: '' });
    }
    f.people = out;
  }
  return { root, fields: f };
}

/** flatten keeps peopleIds and peopleEmails, for array-contains queries. */
function flatten(s) {
  s.peopleIds = (s.people || []).filter(p => p.id).map(p => p.id);
  s.peopleEmails = (s.people || []).filter(p => p.email).map(p => p.email);
  return s;
}

/** Where the owner's page writes chunk n of version v (design 5.3). */
const chunkPath = (owner, id, v, n) => 'data/users/' + owner + '/relay/shared/' + id + '.' + v + '.' + n;

/** What a viewer learns about a share. */
function publicView(s) {
  return { id: s.id, title: s.title, ownerName: s.ownerName || '', root: { view: s.root.view }, general: s.general,
    updated: s.updated, publishedAt: s.publishedAt || 0, v: s.v, chunks: s.chunks, bytes: s.bytes };
}
/** What its owner sees (never the key's hash). */
function ownerView(s, invites) {
  const { keyHash, peopleIds, peopleEmails, ...rest } = s;
  return { ...rest, invites: (invites || []).map(inviteView) };
}
function inviteView(i) {
  return { id: i.ref, note: i.note || '', uses: i.uses || 0, used: i.used || 0, expiresAt: i.expiresAt || 0, guests: !!i.guests, created: i.created, people: (i.by || []).length };
}

/** invite: validate the owner's request for an invite link. */
function inviteSettings(a, now) {
  a = a && typeof a === 'object' ? a : {};
  const uses = a.uses == null ? 1 : a.uses, hours = a.hours == null ? 168 : a.hours;
  if (!Number.isInteger(uses) || uses < 0 || uses > LIMITS.uses) return { error: 'uses is 0 (unbounded) to ' + LIMITS.uses };
  if (typeof hours !== 'number' || !isFinite(hours) || hours < 0 || hours > LIMITS.hours) return { error: 'hours is 0 (never expires) to ' + LIMITS.hours };
  const note = String(a.note == null ? '' : a.note).trim().slice(0, LIMITS.note);
  return { uses, expiresAt: hours ? Math.floor(now + hours * 3600e3) : 0, guests: !!a.guests, note };
}

/* ----- a viewer store (SLOP3-049) ----- */
const STORE = /^[a-z0-9][a-z0-9-]{0,62}$/;       // a store id (registry.ValidStoreID)
const AUDIENCES = ['guest', 'member', 'subscriber', 'admin'];

/** forwarded: the visitor a designated viewer store speaks for. The id is
 *  the call's cause, which the platform sets (the person behind the
 *  viewer's action); audience, email and name are what the viewer read
 *  from its own ctx.visitor (f), checked here. */
function forwarded(cause, f) {
  f = f && typeof f === 'object' ? f : {};
  const id = typeof cause === 'string' && PERSON.test(cause) ? cause : '';
  const audience = AUDIENCES.includes(f.audience) ? f.audience : 'guest';
  const email = normEmail(f.email);
  return { id, audience, email: audience !== 'guest' && email.length <= 254 && EMAIL.test(email) ? email : '',
    name: String(f.name == null ? '' : f.name).slice(0, 80), via: 'viewer' };
}

/** viewerSettings: validate share.viewer's {store, url}. */
function viewerSettings(a) {
  a = a && typeof a === 'object' ? a : {};
  if (typeof a.store !== 'string' || !STORE.test(a.store)) return { error: 'store is a store id (lower-case letters, digits and -)' };
  if (typeof a.url !== 'string' || a.url.length > 500 || !/^https?:\/\/[^\s?#]+$/.test(a.url)) return { error: 'url is the viewer\'s http(s) address, without ? or #' };
  return { store: a.store, url: a.url.replace(/\/+$/, '') };
}

/** moveGuest: a share's people and an invite's `by` after guest `from`
 *  became account `to`. Returns the changed copies, or null when nothing
 *  of from's is there (so a second delivery changes nothing). */
function moveGuestShare(s, from, to) {
  if (!(s.people || []).some(p => p.id === from)) return null;
  const has = s.people.some(p => p.id === to);
  const people = s.people.filter(p => !(has && p.id === from)).map(p => (p.id === from ? { ...p, id: to } : p));
  return flatten({ ...s, people });
}
function moveGuestInvite(i, from, to) {
  if (!(i.by || []).includes(from)) return null;
  return { ...i, by: [...new Set(i.by.map(x => (x === from ? to : x)))] };
}

module.exports = { GENERAL, VIEWS, SIGNED_IN, LIMITS, ID, REF, PERSON, EMAIL, HEX, FAIL, STORE, AUDIENCES,
  decide, redeem, settings, flatten, chunkPath, publicView, ownerView, inviteView, inviteSettings, normEmail, signedIn,
  forwarded, viewerSettings, moveGuestShare, moveGuestInvite };
