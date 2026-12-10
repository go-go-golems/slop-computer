import assert from 'node:assert/strict';
import { test } from 'node:test';

import { defaults, isSlopURL, paths, slopYaml, validate } from './settings.ts';

test('validate accepts defaults and refuses bad fields', () => {
  assert.deepEqual(validate(defaults()), defaults());
  assert.throws(() => validate({ ...defaults(), port: 80 }), /port/);
  assert.throws(() => validate({ ...defaults(), owner: { email: 'me' } }), /owner.email/);
  assert.throws(() => validate({ ...defaults(), llm: 'gpt' }), /llm/);
  const s = validate({ ...defaults(), owner: { email: ' bea@example.com ', name: '' } });
  assert.deepEqual(s.owner, { email: 'bea@example.com', name: 'bea' });
});

test('slopYaml spells out the hosts, desktop mode and the backend', () => {
  const s = { ...defaults(18305), piAgentDir: '/Users/me/pi "agent"' };
  const y = slopYaml(s, paths('/tmp/root'));
  assert.match(y, /^listen: "127\.0\.0\.1:18305"$/m);
  assert.match(y, /^data: "\/tmp\/root\/data"$/m);
  assert.match(y, /^ {2}main: "slop\.localhost:18305"$/m);
  assert.match(y, /^ {2}live: \["apps\.localhost:18305"\]$/m);
  assert.match(y, /^ {2}sandbox: "sbx\.localhost:18305"$/m);
  assert.match(y, /^ {2}owner_email: "me@desktop\.local"$/m);
  assert.match(y, /^llm: pi$/m);
  assert.match(y, /^ {2}agent_dir: "\/Users\/me\/pi \\"agent\\""$/m);
  assert.doesNotMatch(y, /secret/i);
  assert.doesNotMatch(slopYaml({ ...s, llm: 'off' }, paths('/r')), /^llm:/m);
});

test('isSlopURL keeps slop hosts in the window and sends the rest out', () => {
  const p = 18300;
  for (const u of [
    'http://slop.localhost:18300/',
    'http://apps.localhost:18300/boards',
    'http://site.localhost:18300/x',
    'http://s0123456789abcdef0123.sbx.localhost:18300/v/1/',
  ]) assert.equal(isSlopURL(u, p), true, u);
  for (const u of [
    'http://slop.localhost:18301/',
    'https://slop.localhost:18300/',
    'http://sbx.localhost:18300/',
    'http://evil.example/sbx.localhost:18300',
    'https://github.com/',
    'file:///etc/passwd',
    'not a url',
  ]) assert.equal(isSlopURL(u, p), false, u);
});
