// A slop server of its own for the page test: a temporary folder, a free port, the app pushed and mounted as the README
// says, and one login file for each person. Nobody's real login or server is touched.

import { execFile, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url));

const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

/** Waits until `probe` answers something true; answers that. */
export async function until(probe, what, seconds = 15) {
  let failure;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((next) => setTimeout(next, 50))) {
    try {
      const answer = await probe();
      if (answer) return answer;
    } catch (error) {
      failure = error;
    }
  }
  throw new Error(`timed out waiting for ${what}`, { cause: failure });
}

export async function startSite() {
  const folder = mkdtempSync(join(tmpdir(), 'tumblr-slop-'));
  const port = await freePort();
  const main = `http://slop.localhost:${port}`;
  const live = `apps.localhost:${port}`;
  const pidfile = join(folder, 'server.pid');

  // The help pages say "slop": SLOP_BIN stands under that name at the front of the path.
  const bin = join(folder, 'bin');
  mkdirSync(bin);
  if (process.env.SLOP_BIN) symlinkSync(resolve(process.env.SLOP_BIN), join(bin, 'slop'));
  const environment = (person) => ({
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    SLOP_SERVER: main,
    SLOP_CONFIG: join(folder, 'config.yaml'),
    SLOP_CREDENTIALS: join(folder, `${person}.json`),
  });

  /** Runs a program as one person; answers its output, or throws with what it printed as the message. */
  const run = (person, file, words, input = '') =>
    new Promise((done, fail) => {
      const child = execFile(file, words, { env: environment(person) }, (error, stdout, stderr) =>
        error ? fail(new Error(`${stdout}${stderr}`.trim() || error.message)) : done(stdout.trimEnd()),
      );
      child.stdin.end(input);
    });
  const slop = (...words) => run('owner', 'slop', words);

  const words = ['serve', '--local', '--llm', 'fake', '--data', join(folder, 'data'), '--listen', `127.0.0.1:${port}`];
  words.push('--admin-email', 'owner@example.com', '--pidfile', pidfile);
  const server = spawn('slop', words, { env: environment('owner'), stdio: 'ignore' });
  const ended = new Promise((done) => server.once('exit', done).once('error', done));
  const site = {
    live,
    url: `http://${live}/tumblr`,
    slop,
    /** Runs shell commands as a help page prints them. */
    shell: (script, person = 'owner') => run(person, 'bash', ['-ec', script]),
    /** One of the app's verbs, as the owner's agents run it. */
    verb: (list, input) => run('owner', 'slop', ['on', 'tumblr', ...list], input),
    /** An action of the actor, as the owner's agents call it. For many calls: it starts no program for each. */
    call(action, args) {
      const { token } = JSON.parse(readFileSync(join(folder, 'owner.json'), 'utf8')).servers[main];
      // By number, with the name in Host: not every system finds *.localhost outside a browser.
      const call = request({
        host: '127.0.0.1',
        port,
        path: '/api/v1/actor.call',
        method: 'POST',
        headers: { Host: new URL(main).host, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      call.end(JSON.stringify({ store: 'tumblr', action, args }));
      return new Promise((done, fail) => {
        call.once('error', fail).once('response', async (response) => {
          const answer = await text(response);
          if (response.statusCode === 200) done(JSON.parse(answer));
          else fail(new Error(answer));
        });
      });
    },
    async stop() {
      server.kill();
      await ended;
      rmSync(folder, { recursive: true, force: true });
    },
  };

  try {
    await until(() => readFileSync(pidfile, 'utf8').trim(), 'the slop server (SLOP_BIN, or slop in the path)');
    await slop('auth', 'login', '--local', 'owner@example.com', '--server', main);
    await slop('store', 'new', 'tumblr');
    await slop('push', APP, '--store', 'tumblr');
    await slop('mount', 'set', live, '/tumblr', 'tumblr');
  } catch (error) {
    await site.stop();
    throw error;
  }
  return site;
}
