// SLOP3-048: sharing's rules (share/access.js), the table of design 6.2 and
// the invite rules of 6.3, without a server. Run: node --test apps/relay/test/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const A = require('../share/access.js');

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const KEY = 'a'.repeat(32), NOW = 1_800_000_000_000;
const OWNER = { id: 'usr_owner01', audience: 'member', email: 'own@example.com' };
const BEA = { id: 'usr_bea0001', audience: 'member', email: 'Bea@Example.com' };
const CAL = { id: 'usr_cal0001', audience: 'member', email: 'cal@example.com' };
const GUEST = { id: 'vis_guest01', audience: 'guest', email: '' };
const PENDING = { id: 'usr_pend001', audience: 'guest', email: 'pend@example.com' };
const share = o => A.flatten({ id: 'sh' + '0'.repeat(32), owner: OWNER.id, v: 1, chunks: 1, general: 'restricted', people: [], keyHash: sha(KEY), expiresAt: 0, root: { view: 'chat', ref: 'c1' }, ...o });
const verdict = (s, v, key) => { const d = A.decide(s, v, key, NOW, sha); return d.ok ? d.as : '✖ ' + d.why; };

test('the access table (design 6.2)', () => {
  const restricted = share({ general: 'restricted', people: [{ email: 'bea@example.com' }] });
  const members = share({ general: 'members' });
  const anyone = share({ general: 'anyone' });
  const rows = [
    // visitor, share, key → verdict
    [OWNER, restricted, null, 'owner'], [OWNER, anyone, 'b'.repeat(32), 'owner'],
    [BEA, restricted, null, 'person'],                   // listed by email, matched case-insensitively
    [CAL, restricted, null, '✖ gone'], [CAL, restricted, KEY, '✖ not_listed'],
    [CAL, members, KEY, 'link'], [CAL, anyone, KEY, 'link'], [CAL, anyone, null, '✖ gone'], [CAL, anyone, 'b'.repeat(32), '✖ gone'],
    [GUEST, restricted, KEY, '✖ sign_in'], [GUEST, members, KEY, '✖ sign_in'], [GUEST, anyone, KEY, 'link'], [GUEST, anyone, null, '✖ sign_in'],
    [PENDING, members, KEY, '✖ sign_in'],                 // a pending account is not signed in for sharing
  ];
  for (const [v, s, key, want] of rows) assert.equal(verdict(s, v, key), want, `${v.id} on ${s.general} with ${key ? 'a key' : 'no key'}`);
});

test('expiry, nothing published, a missing share', () => {
  assert.equal(verdict(share({ general: 'anyone', expiresAt: NOW - 1 }), CAL, KEY), '✖ gone');
  assert.equal(verdict(share({ general: 'anyone', expiresAt: NOW - 1 }), OWNER, null), 'owner');   // the owner still sees it
  assert.equal(verdict(share({ general: 'anyone', v: 0 }), CAL, KEY), '✖ empty');
  assert.equal(verdict(null, CAL, KEY), '✖ gone');
  assert.equal(verdict(share({ general: 'anyone' }), CAL, 'not hex at all'), '✖ gone');
});

test('a visitor with no email is never matched by an email entry', () => {
  const s = share({ people: [{ email: 'bea@example.com' }] });
  assert.equal(verdict(s, { ...BEA, email: '' }, null), '✖ gone');
});

test('settings: defaults, validation, people kept and merged', () => {
  const r = A.settings({ root: { view: 'chat', ref: 'c1a' } }, null, NOW);
  assert.deepEqual(r.fields, { title: 'Shared from Relay', general: 'restricted', expiresAt: 0, follow: false, people: [] });
  for (const [bad, msg] of [
    [{ root: { view: 'inspector', ref: 'c1' } }, /root.view/], [{ root: { view: 'chat', ref: '../x' } }, /root.ref/],
    [{ root: { view: 'chat', ref: 'c1' }, general: 'public' }, /general/], [{ root: { view: 'chat', ref: 'c1' }, expiresAt: NOW - 5 }, /past/],
    [{ root: { view: 'chat', ref: 'c1' }, people: [{ email: 'nope' }] }, /not an email/], [{ root: { view: 'chat', ref: 'c1' }, people: [{ id: 'dlg_x' }] }, /usr_/],
    [{ root: { view: 'chat', ref: 'c1' }, title: 'x'.repeat(201) }, /200/],
  ]) assert.match(A.settings(bad, null, NOW).error || '', msg, JSON.stringify(bad));
  const prev = share({ people: [{ id: 'usr_bea0001', via: 'inv_abc', at: 5, name: 'Bea' }] });
  const u = A.settings({ people: [{ id: 'usr_bea0001' }, { email: ' Cal@Example.COM ' }, { email: 'cal@example.com' }] }, prev, NOW);
  assert.deepEqual(u.fields.people, [{ id: 'usr_bea0001', via: 'inv_abc', at: 5, name: 'Bea' }, { email: 'cal@example.com', via: 'owner', at: NOW, name: '' }]);
  assert.equal(u.root, prev.root);                            // the root never changes
  assert.deepEqual(Object.keys(A.settings({ general: 'anyone' }, prev, NOW).fields), ['general']);   // an update changes only what it names
});

test('redeem: uses, a second open, expiry, guests, the wrong share', () => {
  const s = share({ general: 'restricted' });
  const inv = { share: s.id, ref: 'inv_1', uses: 1, used: 0, expiresAt: 0, guests: false, by: [] };
  const r1 = A.redeem(inv, s, BEA, NOW);
  assert.equal(r1.result, 'ok');
  assert.deepEqual(r1.s.peopleIds, ['usr_bea0001']);
  assert.equal(r1.inv.used, 1);
  assert.equal(verdict(r1.s, BEA, null), 'person');
  assert.equal(A.redeem(r1.inv, r1.s, BEA, NOW).changed, false);      // opening it again uses nothing
  assert.equal(A.redeem(r1.inv, r1.s, CAL, NOW).result, 'used_up');
  assert.equal(A.redeem({ ...inv, expiresAt: NOW }, s, CAL, NOW).result, 'expired');
  assert.equal(A.redeem(inv, s, GUEST, NOW).result, 'sign_in_invite');
  assert.equal(A.redeem({ ...inv, guests: true }, s, GUEST, NOW).result, 'ok');
  assert.equal(A.redeem({ ...inv, share: 'sh' + '1'.repeat(32) }, s, BEA, NOW).result, 'invalid');
  assert.equal(A.redeem(null, s, BEA, NOW).result, 'invalid');
  assert.equal(A.redeem({ ...inv, uses: 0, used: 99 }, s, CAL, NOW).result, 'ok');   // 0 uses: unbounded
});

test('what viewers and owners see never includes the key hash', () => {
  const s = share({ general: 'anyone' });
  assert.ok(!('keyHash' in A.publicView(s)) && !('owner' in A.publicView(s)));
  assert.ok(!('keyHash' in A.ownerView(s, [])));
  assert.ok(!JSON.stringify(A.ownerView(s, [{ ref: 'inv_x', by: ['usr_a'], share: s.id }])).includes(sha(KEY)));
});

test('invite settings', () => {
  assert.deepEqual(A.inviteSettings({}, NOW), { uses: 1, expiresAt: NOW + 168 * 3600e3, guests: false, note: '' });
  assert.equal(A.inviteSettings({ hours: 0, uses: 0 }, NOW).expiresAt, 0);
  assert.match(A.inviteSettings({ uses: -1 }, NOW).error, /uses/);
  assert.match(A.inviteSettings({ hours: 1e9 }, NOW).error, /hours/);
});

const C = require('../js/core.js');
test('chunkText: sizes, and never between a surrogate pair', () => {
  assert.deepEqual(C.chunkText('', 5), ['']);
  assert.deepEqual(C.chunkText('abcdefg', 3), ['abc', 'def', 'g']);
  const s = 'ab😀cd😀';
  const parts = C.chunkText(s, 3);
  assert.equal(parts.join(''), s);
  for (const p of parts) assert.ok(!/[\ud800-\udbff]$/.test(p) && !/^[\udc00-\udfff]/.test(p), JSON.stringify(parts));
  const big = 'x'.repeat(200001);
  assert.deepEqual(C.chunkText(big, 80000).map(p => p.length), [80000, 80000, 40001]);
});

test('parseShareHash and shareHash', () => {
  const id = 'sh' + 'a'.repeat(32), key = 'b'.repeat(32), invite = 'c'.repeat(32);
  assert.deepEqual(C.parseShareHash('#share=' + id + '&key=' + key), { id, key, invite: '' });
  assert.deepEqual(C.parseShareHash(C.shareHash({ id, invite })), { id, key: '', invite });
  assert.equal(C.parseShareHash('#share=nope'), null);
  assert.equal(C.parseShareHash(''), null);
  assert.deepEqual(C.parseShareHash('#share=' + id + '&key=<script>'), { id, key: '', invite: '' });   // a malformed key is dropped
});

test('safeUrl and IMG_SRC keep only what may be drawn', () => {
  for (const u of ['https://example.com/a?b=1', 'http://x.y']) assert.equal(C.safeUrl(u), u);
  for (const u of ['javascript:alert(1)', 'data:text/html,x', ' https://x', 'https://x"onmouseover=1', '', null]) assert.equal(C.safeUrl(u), '', String(u));
  for (const s of ['/_blob/afa3100987b9cb4477d6e62a5a9f4ab89', 'data:image/png;base64,iVBORw0KGgo=']) assert.ok(C.IMG_SRC.test(s), s);
  for (const s of ['javascript:x', 'data:image/svg+xml;base64,PHN2Zz4=', '/_blob/../x', 'https://evil/x.png', 'data:image/png;base64,iVBOR"x']) assert.ok(!C.IMG_SRC.test(s), s);
  assert.ok(C.OBJ_ID.test('c1a') && !C.OBJ_ID.test('../x') && !C.OBJ_ID.test('__proto__'));
});

/* ----- a viewer store (SLOP3-049) ----- */
test('forwarded: the id comes from the cause, the rest is checked', () => {
  const m = A.forwarded('usr_abc123', { audience: 'member', email: ' Bea@Example.com ', name: 'Bea' });
  assert.deepEqual(m, { id: 'usr_abc123', audience: 'member', email: 'bea@example.com', name: 'Bea', via: 'viewer' });
  assert.equal(A.forwarded('vis_abc123', { audience: 'guest', email: 'g@example.com' }).email, '', 'a guest has no email');
  assert.equal(A.forwarded('', { audience: 'member' }).id, '', 'anonymous: no cause, no id');
  assert.equal(A.forwarded('store:x', { audience: 'member' }).id, '', 'a store is not a person');
  assert.equal(A.forwarded('usr_abc123', { audience: 'owner' }).audience, 'guest', 'an unknown audience is a guest');
  assert.equal(A.forwarded('usr_abc123', { audience: 'member', email: 'not an email' }).email, '');
  assert.equal(A.forwarded('usr_abc123', null).audience, 'guest');
  assert.equal(A.forwarded('usr_abc123', { name: 'x'.repeat(200) }).name.length, 80);
});

test('forwarded visitors decide like direct ones', () => {
  const s = { id: 'sh' + 'a'.repeat(32), owner: 'usr_owner1', v: 1, general: 'restricted', keyHash: 'k', people: [{ email: 'bea@example.com' }, { id: 'vis_guest1' }] };
  const fake = () => 'nope';
  assert.deepEqual(A.decide(s, A.forwarded('usr_owner1', { audience: 'member' }), '', 0, fake), { ok: true, as: 'owner' });
  assert.deepEqual(A.decide(s, A.forwarded('usr_bea111', { audience: 'member', email: 'bea@example.com' }), '', 0, fake), { ok: true, as: 'person' });
  assert.deepEqual(A.decide(s, A.forwarded('vis_guest1', { audience: 'guest' }), '', 0, fake), { ok: true, as: 'person' });
  assert.equal(A.decide(s, A.forwarded('', { audience: 'guest' }), '', 0, fake).why, 'sign_in');
  // a store that is not the viewer is itself: not signed in, listed nowhere
  assert.equal(A.decide(s, { id: 'store:other', audience: 'store', email: '' }, '', 0, fake).why, 'sign_in');
});

test('viewerSettings', () => {
  assert.deepEqual(A.viewerSettings({ store: 'relay-share', url: 'https://apps.example.com/relay-share/' }), { store: 'relay-share', url: 'https://apps.example.com/relay-share' });
  for (const bad of [{}, { store: 'Relay', url: 'https://x' }, { store: 'relay-share', url: 'javascript:alert(1)' }, { store: 'relay-share', url: 'https://x/?a=1' }, { store: 'relay-share', url: 'https://x/#y' }, { store: '-x', url: 'https://x' }])
    assert.ok(A.viewerSettings(bad).error, JSON.stringify(bad));
});

test('moveGuestShare and moveGuestInvite', () => {
  const s = A.flatten({ people: [{ id: 'vis_g1', via: 'inv_1' }, { email: 'a@b.co' }] });
  const m = A.moveGuestShare(s, 'vis_g1', 'usr_u1');
  assert.deepEqual(m.peopleIds, ['usr_u1']);
  assert.equal(A.moveGuestShare(m, 'vis_g1', 'usr_u1'), null, 'a second delivery changes nothing');
  const both = A.flatten({ people: [{ id: 'vis_g1' }, { id: 'usr_u1' }] });
  assert.deepEqual(A.moveGuestShare(both, 'vis_g1', 'usr_u1').peopleIds, ['usr_u1'], 'the account was listed already: the guest goes');
  assert.deepEqual(A.moveGuestInvite({ by: ['vis_g1', 'usr_u1'] }, 'vis_g1', 'usr_u1').by, ['usr_u1']);
  assert.equal(A.moveGuestInvite({ by: ['usr_u1'] }, 'vis_g1', 'usr_u1'), null);
});
