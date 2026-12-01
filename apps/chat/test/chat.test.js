// The chat room's rules and the page's room controller, with fakes for db,
// user, slop actions and agent: node --test apps/chat/test/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../chat.js');
const { createRoom } = require('../app.js');

test('names: trimmed, one line, at most 32 characters, not reserved', () => {
  assert.deepEqual(C.cleanName('  Bea   Smith \n'), { name: 'Bea Smith', key: 'bea smith' });
  assert.match(C.cleanName('   ').error, /pick a name/);
  assert.match(C.cleanName('x'.repeat(33)).error, /at most 32/);
  assert.equal(C.cleanName('x'.repeat(32)).name.length, 32);
  assert.match(C.cleanName('LLM').error, /reserved/);
  assert.match(C.cleanName('@llm').error, /reserved/);
  assert.equal(C.cleanName('llama').name, 'llama');
});

test('messages keep newlines, lose control characters, are bounded', () => {
  assert.deepEqual(C.cleanText(' a\r\nb\u0007 '), { text: 'a\nb' });
  assert.match(C.cleanText(' \n ').error, /empty/);
  assert.match(C.cleanText('x'.repeat(2001)).error, /at most 2000/);
  assert.equal(C.cleanText('a\n\n\n\n\n\nb').text, 'a\n\n\nb');
});

test('@llm is a mention only as a word', () => {
  for (const t of ['@llm hi', 'hi @llm', 'hey @LLM, what?', '(@llm)', 'line\n@llm']) assert.ok(C.mentionsLlm(t), t);
  for (const t of ['hi', 'mail me@llm.org', '@llms are fun', '@llm-ish', 'x@llm']) assert.ok(!C.mentionsLlm(t), t);
});

test('message ids sort by time and stay unique within a millisecond', () => {
  const a = C.messageId(1000), b = C.messageId(1000), c = C.messageId(1001);
  assert.match(a, /^[0-9a-z]{9}-[0-9a-z]{6}$/);
  assert.notEqual(a, b);
  assert.ok(a.slice(0, 9) < c.slice(0, 9));
  assert.ok(C.messageId(Date.UTC(2026, 10, 30)) < C.messageId(Date.UTC(2027, 0, 1)));
});

test('utf8Bytes counts like TextEncoder', () => {
  for (const s of ['', 'abc', 'ä', '€', '😀', 'a😀ä€']) assert.equal(C.utf8Bytes(s), Buffer.byteLength(s, 'utf8'), s);
});

test('the context is the recent room, oldest first, with current names, bounded', () => {
  const names = { v1: 'Bea', v2: 'Cy' };
  const at = Date.UTC(2026, 10, 30, 12, 5);
  const msgs = [
    { id: 'a', kind: 'person', author: 'v1', name: 'Old Bea', text: 'hi all', at },
    { id: 'b', kind: 'person', author: 'v2', name: 'Cy', text: '@llm what is 2+2?', at: at + 60000 },
    { id: 'c', kind: 'llm', author: 'v2', askedBy: 'v2', name: 'Cy', text: '4', status: 'done', at: at + 60001 },
    { id: 'd', kind: 'llm', author: 'v1', askedBy: 'v1', name: 'Bea', text: '', status: 'failed', error: 'no access', at: at + 70000 },
    { id: 'e', kind: 'person', author: 'v1', text: '@llm and 3+3?', at: at + 80000 },
  ];
  const ctx = C.buildContext(msgs, names, { skip: ['e'] });
  assert.equal(ctx, [
    'The chat room so far (oldest first, times UTC):',
    '[12:05] Bea: hi all',
    '[12:06] Cy: @llm what is 2+2?',
    '[12:06] llm (answering Cy): 4',
    '[12:06] llm (answering Bea): (no answer: no access)',
  ].join('\n'));
  // message bound
  assert.equal(C.buildContext(msgs, names, { max: 1 }).split('\n').length, 2);
  // byte bound: drops from the oldest end
  const many = Array.from({ length: 100 }, (_, i) => ({ id: 'm' + i, kind: 'person', author: 'v1', text: 'x'.repeat(100) + i, at }));
  const small = C.buildContext(many, names, { max: 100, bytes: 1000 });
  assert.ok(C.utf8Bytes(small) <= 1000);
  assert.ok(small.endsWith('x99'));
  assert.ok(!small.includes('x0\n'));
  // the defaults: 50 messages, 32 KiB
  const big = Array.from({ length: 80 }, (_, i) => ({ id: 'm' + i, kind: 'person', author: 'v1', text: 'y'.repeat(2000), at }));
  const lim = C.buildContext(big, names);
  assert.ok(C.utf8Bytes(lim) <= 32768);
  assert.equal(C.buildContext([], names), 'The chat room so far (oldest first, times UTC):\n(no earlier messages)');
});

test('throttle delivers at most once per interval, always the last value', () => {
  let t = 0; const timers = [];
  const clock = { now: () => t, set: (f, d) => { const x = { f, at: t + d }; timers.push(x); return x; }, clear: (x) => { x.f = null; } };
  const run = () => { for (const x of timers.splice(0)) if (x.f && x.at <= t) x.f(); else if (x.f) timers.push(x); };
  const got = [];
  const th = C.throttle((v) => got.push(v), 400, clock);
  t = 1000; th.push('a');            // first push goes now
  t = 1100; th.push('ab'); th.push('abc');
  run(); assert.deepEqual(got, ['a']);
  t = 1400; run(); assert.deepEqual(got, ['a', 'abc']);
  t = 1500; th.push('abcd'); th.cancel();
  t = 2000; run(); assert.deepEqual(got, ['a', 'abc']);
  th.push('z'); th.flush(); assert.deepEqual(got, ['a', 'abc', 'z']);
});

test('explainError and unavailableReason speak plainly', () => {
  assert.match(C.explainError({ code: 'quota_exceeded' }), /budget/);
  assert.match(C.explainError({ code: 'permission_denied' }), /no LLM access/);
  assert.match(C.explainError({ code: 'weird', message: 'boom' }), /boom/);
  assert.match(C.unavailableReason(null, null), /policy is off/);
  assert.match(C.unavailableReason({}, { available: true, allowed: false }), /no LLM access/);
  assert.match(C.unavailableReason({}, { available: true, allowed: true, remaining: 0 }), /used up/);
  assert.equal(C.unavailableReason({}, { available: true, allowed: true, remaining: 500 }), '');
  assert.equal(C.unavailableReason({}, { available: true, allowed: true, remaining: null }), '');
});

test('inFlight: pending or streaming, and touched recently', () => {
  const now = 1e6;
  assert.ok(C.inFlight({ kind: 'llm', status: 'streaming', at: now - 1000, updatedAt: now - 1000 }, now));
  assert.ok(!C.inFlight({ kind: 'llm', status: 'streaming', at: 0, updatedAt: now - 100000 }, now));
  assert.ok(!C.inFlight({ kind: 'llm', status: 'done', at: now }, now));
  assert.ok(!C.inFlight({ kind: 'person', at: now }, now));
});

// ---- the room controller, with fakes ----

function fakes({ agent = 'ok', limits = { available: true, allowed: true, remaining: 1000 }, reply = 'echo', chunks = ['ec', 'echo'], fail = null } = {}) {
  const rec = { calls: [], opens: [], sends: [] };
  const subs = {};
  const snap = (docs) => ({ docs: docs.map(([id, data]) => ({ id, exists: true, data: () => data })) });
  const db = {
    doc: (p) => ({ onSnapshot: (f) => { subs[p] = f; f({ exists: false, data: () => undefined }); return () => {}; } }),
    collection: (p) => {
      const q = { orderBy: () => q, limit: () => q, onSnapshot: (f) => { subs[p] = (docs) => f(snap(docs)); return () => {}; } };
      return q;
    },
  };
  const user = { me: async () => ({ id: 'vis_me', level: 'interact' }) };
  let n = 0;
  const slop = {
    call: async (name, args) => {
      rec.calls.push([name, JSON.parse(JSON.stringify(args))]);
      if (name === 'post') return { id: 'm' + (++n), bot: args.bot ? 'b' + n : null };
      if (name === 'setName') return { name: args.name };
      return { status: args.status };
    },
  };
  const ag = agent && {
    limits: async () => limits,
    open: async (key, o) => {
      rec.opens.push({ key, o });
      return {
        send: async (text, so) => {
          rec.sends.push({ text, context: so.context });
          if (fail) throw Object.assign(new Error('nope'), fail);
          for (const c of chunks) so.onText({ text: c, delta: '' });
          return { text: reply, truncated: false };
        },
        close() { rec.closed = true; },
      };
    },
  };
  return { deps: { db, user, slop, agent: ag }, rec, subs };
}

test('a plain message is posted without the bot', async () => {
  const f = fakes();
  const room = createRoom(f.deps);
  await room.start();
  f.subs.people([['vis_me', { name: 'Bea' }]]);
  assert.equal(room.state.myName, 'Bea');
  await room.send('  hello  ');
  assert.deepEqual(f.rec.calls, [['post', { text: 'hello', bot: false }]]);
  assert.equal(f.rec.opens.length, 0);
});

test('@llm opens the session, sends the room as context and streams into the reply', async () => {
  const f = fakes({ reply: 'echo: Bea: @llm hi' });
  const room = createRoom(f.deps);
  await room.start();
  f.subs.people([['vis_me', { name: 'Bea' }], ['vis_cy', { name: 'Cy' }]]);
  f.subs.messages([['m0', { kind: 'person', author: 'vis_cy', text: 'morning', at: 1 }]]);
  await room.send('@llm hi');
  await new Promise((r) => setTimeout(r, 10));
  await room.flush();
  assert.equal(f.rec.opens.length, 1);
  assert.equal(f.rec.opens[0].key, 'chat:room:default');
  assert.equal(f.rec.opens[0].o.system, C.SYSTEM);
  assert.equal(f.rec.sends[0].text, 'Bea: @llm hi');
  assert.match(f.rec.sends[0].context, /Cy: morning/);
  const [post, ...ups] = f.rec.calls;
  assert.deepEqual(post, ['post', { text: '@llm hi', bot: true }]);
  assert.equal(ups[0][0], 'botUpdate');
  assert.deepEqual(ups[0][1], { id: 'b1', status: 'streaming', text: 'ec' });
  assert.deepEqual(ups[ups.length - 1][1], { id: 'b1', status: 'done', text: 'echo: Bea: @llm hi', truncated: false });
  assert.equal(room.state.botBusy, false);
  // a second question reuses the session
  await room.send('@llm again');
  await new Promise((r) => setTimeout(r, 10));
  await room.flush();
  assert.equal(f.rec.opens.length, 1);
  assert.equal(f.rec.sends.length, 2);
});

test('an agent error marks the reply failed with a plain reason', async () => {
  const f = fakes({ fail: { code: 'quota_exceeded' } });
  const room = createRoom(f.deps);
  await room.start();
  f.subs.people([['vis_me', { name: 'Bea' }]]);
  await room.send('@llm hi');
  await new Promise((r) => setTimeout(r, 10));
  await room.flush();
  const last = f.rec.calls[f.rec.calls.length - 1];
  assert.deepEqual(last, ['botUpdate', { id: 'b1', status: 'failed', text: '', error: 'your LLM budget for this month is used up' }]);
  assert.match(room.state.botReason, /used up/);
});

test('without agent, @llm posts the message and explains why there is no answer', async () => {
  const f = fakes({ agent: null });
  const room = createRoom(f.deps);
  await room.start();
  f.subs.people([['vis_me', { name: 'Bea' }]]);
  assert.match(room.state.botReason, /not available/);
  await room.send('@llm are you there?');
  assert.deepEqual(f.rec.calls, [['post', { text: '@llm are you there?', bot: false }]]);
  assert.match(room.state.notices[0].text, /posted without asking the bot/);
});

test('without LLM access, @llm does not ask the bot', async () => {
  const f = fakes({ limits: { available: true, allowed: false } });
  const room = createRoom(f.deps);
  await room.start();
  f.subs.people([['vis_me', { name: 'Bea' }]]);
  await room.send('@llm hi');
  assert.deepEqual(f.rec.calls, [['post', { text: '@llm hi', bot: false }]]);
});

test('names are checked before they are sent', async () => {
  const f = fakes();
  const room = createRoom(f.deps);
  await room.start();
  await assert.rejects(room.setName('llm'), /reserved/);
  assert.equal(await room.setName('  Bea  '), 'Bea');
  assert.deepEqual(f.rec.calls, [['setName', { name: 'Bea' }]]);
});
