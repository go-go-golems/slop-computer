// The supervisor against the real slop binary (make build): start, the
// desktop sign-in, the CLI login, stop, orphans and an occupied port.
// Skipped when the binary is missing.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { cliLogin, handoffURL } from './auth.ts';
import { LogFile } from './logs.ts';
import { choosePort, healthy, slopRequest } from './net.ts';
import { defaults, hosts, paths, slopYaml } from './settings.ts';
import { Supervisor } from './supervisor.ts';

const binary = process.env.SLOP_BINARY || resolve(import.meta.dirname, '../../../slop');
const skip = existsSync(binary) ? false : `no slop binary at ${binary} (make build)`;

async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'slop-desktop-'));
  const p = paths(root);
  const s = { ...defaults(await choosePort(18400, 50)), llm: 'fake' as const };
  const sup = new Supervisor({ binary, readyTimeoutMs: 60_000 }, new LogFile(p.log));
  return { root, p, s, sup };
}

// The review of PR #68: a binary the system cannot start emits an error
// and no exit; the supervisor fails the start and stop() returns.
test('a binary that cannot be started fails the start; stop returns', { timeout: 30_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'slop-desktop-'));
  const bad = join(root, 'slop');
  writeFileSync(bad, '#!/bin/sh\necho never\n', { mode: 0o644 }); // not executable
  const p = paths(root);
  const s = { ...defaults(await choosePort(18400, 50)), llm: 'fake' as const };
  const sup = new Supervisor({ binary: bad, readyTimeoutMs: 5_000 }, new LogFile(p.log));
  const st = await sup.start(s, p);
  assert.equal(st.state, 'failed');
  assert.match(st.message ?? '', /could not start .*EACCES/);
  await sup.stop(); // returns at once: nothing runs
  assert.equal(sup.current.state, 'failed');
});

test('start, sign in, CLI login, stop', { skip, timeout: 120_000 }, async () => {
  const { root, p, s, sup } = await setup();
  const states: string[] = [];
  sup.on('state', (st) => states.push(st.state));
  const st = await sup.start(s, p);
  assert.equal(st.state, 'running', st.message ?? '');
  assert.ok(sup.launchSecret.length >= 64);

  // The handoff link signs the owner in.
  const url = await handoffURL(s.port, sup.launchSecret, '/');
  const u = new URL(url);
  const cb = await slopRequest(s.port, 'GET', u.pathname + u.search, { host: hosts(s.port).main });
  assert.equal(cb.status, 303);
  assert.match(String(cb.headers['set-cookie']), /HttpOnly/i);
  await assert.rejects(handoffURL(s.port, 'x'.repeat(64)), /401/);

  // slop auth desktop stores a login in a credentials file of the test's.
  process.env.SLOP_CREDENTIALS = join(root, 'creds.json');
  process.env.SLOP_CONFIG = join(root, 'config.yaml');
  const login = await cliLogin(binary, s.port, sup.launchSecret, p.cliLogin);
  assert.equal(login.server, `http://slop.localhost:${s.port}`);
  assert.deepEqual(login.scopes, ['read', 'write', 'admin']);
  assert.ok(login.expiresAt && login.expiresAt > Date.now());

  await sup.stop();
  assert.equal(sup.current.state, 'stopped');
  assert.equal(existsSync(p.pid), false, 'the server removed its pidfile');
  assert.deepEqual(states, ['starting', 'running', 'stopping', 'stopped']);
});

test('a server another run left behind is stopped and replaced', { skip, timeout: 120_000 }, async () => {
  const { p, s, sup } = await setup();
  writeFileSync(p.yaml, slopYaml(s, p));
  const orphan = spawn(binary, ['serve', '--config', p.yaml, '--pidfile', p.pid], {
    env: { ...process.env, SLOP_DESKTOP_SECRET: 'o'.repeat(64) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 300 && !(await healthy(s.port)); i++) await new Promise((r) => setTimeout(r, 200));
  assert.ok(await healthy(s.port), 'the orphan is up');
  const st = await sup.start(s, p);
  assert.equal(st.state, 'running', st.message ?? '');
  assert.notEqual(st.pid, orphan.pid);
  assert.notEqual(orphan.exitCode ?? orphan.signalCode, null, 'the orphan was stopped');
  await sup.stop();
});

test('an occupied port fails; a foreign slop is external', { skip, timeout: 120_000 }, async () => {
  const { p, s, sup } = await setup();
  // The blocker reads its connections: a net.Server without a connection
  // handler never sees a client close, and close() would wait forever.
  const blocker = createServer((c) => c.resume()).listen(s.port, '127.0.0.1');
  await new Promise((r) => blocker.once('listening', r));
  const st = await sup.start(s, p);
  assert.equal(st.state, 'failed');
  assert.match(st.message ?? '', /in use by another program/);
  await new Promise((r) => blocker.close(r));

  // A slop server with a pidfile that is not ours: shown, never stopped.
  const other = mkdtempSync(join(tmpdir(), 'slop-other-'));
  const yaml = join(other, 'slop.yaml');
  writeFileSync(yaml, slopYaml(s, paths(other)));
  const foreign = spawn(binary, ['serve', '--config', yaml, '--pidfile', join(other, 'pid')], {
    env: { ...process.env, SLOP_DESKTOP_SECRET: 'f'.repeat(64) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 300 && !(await healthy(s.port)); i++) await new Promise((r) => setTimeout(r, 200));
  const ext = await sup.start(s, p);
  assert.equal(ext.state, 'external');
  await sup.stop();
  assert.equal(await healthy(s.port), true, 'stop() left the foreign server running');
  foreign.kill('SIGTERM');
  await new Promise((r) => foreign.once('exit', r));
});
