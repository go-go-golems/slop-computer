// node --test apps/relay/test/core.test.js
// The fixtures are agent event streams recorded from a real pi server and the
// fake engine (SLOP3-046 phase 1, scripts/01-event-probe).
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');
const pi = require('./fixtures/pi.json');
const fake = require('./fixtures/fake.json');

function replay(events, { parts = [], onArgs } = {}) {
  const log = [];
  let t = 0;
  const r = new C.RunReducer(parts, { newPart() {}, bump() {}, log: (type, data, cat, sum) => log.push({ type, cat, sum }), now: () => (t += 10), onArgs });
  for (const ev of events) r.apply(ev);
  return { r, parts, log };
}

test('a plain answer on pi becomes one text part', () => {
  const { r, parts } = replay(pi.runs.text);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].t, 'text');
  assert.equal(parts[0].md, 'Hello there, my friend.');
  assert.equal(parts[0].live, false);
  assert.equal(r.status, 'done');
  assert.match(r.runId, /^chat-msg-/);
  assert.equal(r.usage.rounds, 1);
});

test('a tool call on pi: a card before the text, closed when the run ends', () => {
  const { r, parts } = replay(pi.runs.tool);
  assert.deepEqual(parts.map(p => p.t), ['tool', 'text']);
  const [tool, text] = parts;
  assert.equal(tool.name, 'probe_echo');
  assert.equal(tool.callId, pi.calls[0].callId, 'the card id is the callId execute receives');
  assert.deepEqual(JSON.parse(tool.raw), { text: 'hi' });
  assert.equal(tool.state, 'ok');
  assert.equal(text.md, 'It returned: `echo: hi`');
  assert.equal(r.usage.rounds, 2);
  assert.ok(r.usage.input > 0 && r.usage.output > 0);
});

test('reasoning on pi becomes a finished think part before the text', () => {
  const { parts } = replay(pi.runs.think);
  assert.deepEqual(parts.map(p => p.t), ['think', 'text']);
  assert.equal(parts[0].done, true);
  assert.ok(parts[0].text.length > 0);
  assert.equal(parts[1].md, '399');
});

test('streaming arguments: the long field reads while it arrives', () => {
  const seen = [];
  const events = pi.runs.long;
  // pretend the probe tool streams like create_artifact
  const renamed = events.map(e => e.name === 'ChatToolCallStarted' ? { ...e, payload: { ...e.payload, toolName: 'create_artifact' } } : e);
  const { parts } = replay(renamed, { onArgs: t => seen.push(t.streamed) });
  const tool = parts.find(p => p.t === 'tool');
  const grew = seen.filter(s => s !== null);
  assert.ok(grew.length > 10, 'the code field was readable during streaming');
  for (let i = 1; i < grew.length; i++) assert.ok(grew[i].length >= grew[i - 1].length, 'it only grows');
  assert.equal(grew[grew.length - 1], JSON.parse(tool.raw).code);
  assert.equal(tool.lang, 'html');
});

test('the fake engine sends no ChatToolCall*: the card comes from the frontend request', () => {
  const { parts } = replay(fake.runs.tool);
  assert.deepEqual(parts.map(p => p.t), ['tool', 'text']);
  assert.equal(parts[0].name, 'probe_echo');
  assert.equal(parts[0].callId, fake.calls[0].callId);
  assert.equal(parts[1].md, 'probe_echo returned: "echo: hi"');
});

test('events of another run are dropped', () => {
  const parts = [];
  const { r } = replay(pi.runs.text, { parts });
  const other = pi.runs.tool.filter(e => e.name !== 'ChatRunStarted');
  for (const ev of other) r.apply(ev);
  assert.equal(parts.length, 1, 'only the first run\'s text');
});

test('tool states only move forward', () => {
  const parts = [];
  const r = new C.RunReducer(parts, { newPart() {}, bump() {}, log() {} });
  const t = r.tool('c1', 'show_widget');
  assert.equal(r.advance(t, 'run'), true);
  assert.equal(r.advance(t, 'pending'), false);
  assert.equal(t.state, 'run');
  r.closeLive('stopped');
  assert.equal(t.state, 'stopped');
});

test('partialJsonString', () => {
  const full = JSON.stringify({ title: 'T "x"', code: '<p>a\n"b"\\c é</p>', note: 'n' });
  assert.equal(C.partialJsonString(full, 'code'), '<p>a\n"b"\\c é</p>');
  for (let i = 0; i < full.length; i++) {
    const v = C.partialJsonString(full.slice(0, i), 'code');
    if (v !== null) assert.ok('<p>a\n"b"\\c é</p>'.startsWith(v), 'prefix at ' + i + ': ' + JSON.stringify(v));
  }
  assert.equal(C.partialJsonString('{"a":{"code":"inner"},"code":"outer"', 'code'), 'outer', 'top-level key only');
  assert.equal(C.partialJsonString('{"title":"x"', 'code'), null);
});

test('widget normalizers accept the schema\'s names and explain bad input', () => {
  const st = C.normalizeWidget('stats', { items: [{ label: 'Revenue', value: '$1.2M', detail: '+8%' }] });
  assert.deepEqual(st.props.items[0], { l: 'Revenue', n: '$1.2M', d: '+8%' });
  const ch = C.normalizeWidget('chart', { rows: [{ m: 'Jan', a: 1, b: '2' }, { m: 'Feb', a: 3, b: 4 }], x: 'm', ys: ['a', 'b'] });
  assert.equal(ch.props.rows[0].b, 2);
  assert.throws(() => C.normalizeWidget('chart', { rows: [], x: 'm' }), /non-empty array/);
  assert.throws(() => C.normalizeWidget('chart', { rows: [{ m: 1, a: 2 }], x: 'month' }), /no such field/);
  assert.throws(() => C.normalizeWidget('pie', {}), /kind must be one of/);
  const tb = C.normalizeWidget('table', { columns: ['Name', 'Area'], rows: [['A', 3], ['B', 1]] });
  assert.deepEqual(tb.props.cols.map(c => [c.l, c.n]), [['Name', false], ['Area', true]]);
  const tb2 = C.normalizeWidget('table', { rows: [{ name: 'A', n: 1 }] });
  assert.deepEqual(tb2.props.cols.map(c => c.l), ['name', 'n']);
  const me = C.normalizeWidget('meter', { scores: [{ label: 'x', value: 140 }] });
  assert.equal(me.props.scores.x, 100);
  const ca = C.normalizeWidget('calc', { principal: '$300,000', rate: 5 });
  assert.deepEqual(ca.state, { P: 300000, rate: 5, years: 30 });
  const pr = C.normalizeWidget('pricing', { plans: [{ name: 'Basic', price: 5 }, { name: 'Plus', price: 9 }], seats: 10 });
  assert.deepEqual(pr.state, { plan: 'Plus', seats: 10 });
});

test('form fields', () => {
  const f = C.normalizeFields([{ name: 'size', label: 'Team size', type: 'range', min: 1, max: 50, value: 80 }, { name: 'where', label: 'Where', type: 'select', options: ['A', 'B'] }]);
  assert.deepEqual(f.map(x => [x.k, x.type, x.value]), [['size', 'range', 50], ['where', 'select', 'A']]);
  assert.throws(() => C.normalizeFields([{ name: 'a', label: 'A' }, { name: 'a', label: 'B' }]), /used twice/);
});

test('tool catalog fits the server limit and is well formed', () => {
  assert.ok(C.TOOL_SPECS.length <= 16, C.TOOL_SPECS.length + ' tools');
  assert.equal(new Set(C.TOOL_SPECS.map(t => t.name)).size, C.TOOL_SPECS.length);
  for (const t of C.TOOL_SPECS) {
    assert.match(t.name, /^[a-z_]+$/);
    assert.equal(t.inputSchema.type, 'object');
    assert.ok(t.description.length > 20);
    for (const r of t.inputSchema.required) assert.ok(r in t.inputSchema.properties, t.name + ' requires ' + r);
  }
  assert.ok(C.TOOL_BY_NAME.ask_user.waitsForPerson && C.TOOL_BY_NAME.confirm.waitsForPerson);
  assert.ok(C.TOOL_BY_NAME.create_artifact.writes && !C.TOOL_BY_NAME.show_widget.writes);
});

test('session keys put the settings in the key', () => {
  assert.equal(C.sessionKey('c4', 'balanced', true, 0), 'relay:p1:c4:default:std:b0');
  assert.equal(C.sessionKey('c4', 'deep', false, 2), 'relay:p1:c4:complex:low:b2');
  assert.notEqual(C.sessionKey('c4', 'fast', true, 0), C.sessionKey('c4', 'balanced', true, 0));
});

test('context stays small and seeding stays under the byte limit', () => {
  const objects = Array.from({ length: 40 }, (_, i) => ({ type: 'artifact', id: 'a' + i, title: 'App ' + i, versions: [{ lines: 10 }] }));
  const ctx = C.buildContext({ mode: 'ask', objects, attached: [{ type: 'image', id: 'i1', title: 'x.png', w: 10, h: 20 }] });
  assert.match(ctx, /^\[mode\] ask/);
  assert.match(ctx, /\[attached\] 1 image/);
  assert.ok(C.byteLen(ctx) < 4000, C.byteLen(ctx) + ' bytes');
  const transcript = Array.from({ length: 400 }, (_, i) => ({ role: i % 2 ? 'agent' : 'user', text: 'message ' + i + ' ' + 'é'.repeat(300), tools: ['show_widget chart'], objects: [] }));
  const seeded = C.seedContext(transcript, ctx, 60000);
  assert.ok(C.byteLen(seeded) <= 60000, C.byteLen(seeded) + ' bytes');
  assert.match(seeded, /message 399/, 'keeps the newest');
  assert.ok(seeded.endsWith(ctx));
});

test('toYAML', () => {
  assert.equal(C.toYAML({ a: 1, b: 'x: y', c: [1, { d: 'e' }] }), 'a: 1\nb: "x: y"\nc:\n  - 1\n  - d: e');
});

test('starters are well formed', () => {
  const ids = new Set();
  for (const s of C.STARTERS) {
    assert.ok(!ids.has(s.id)); ids.add(s.id);
    assert.ok(s.prompt.length > 10);
    if (s.mode) assert.ok(['auto', 'ask', 'read'].includes(s.mode));
  }
});
