// The supervisor owns at most one slop server process. Pure Node (no
// Electron), so it is tested against the real slop binary.
//
//              start()             /readyz ok
//   stopped ----------> starting -------------> running
//      ^                   | child exits or         | child exits
//      |                   v 30 s timeout           v
//      +---- start() --- failed <-------------------+
//      +--- child exits after SIGTERM <-- stopping <-- stop()
//
//   external: /healthz answers on the port, and the server is not one this
//   app started (no live PID in our pidfile). Shown, never stopped.
import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, rmSync } from 'node:fs';

import type { LogFile } from './logs.ts';
import { healthy, portFree, ready, sleep } from './net.ts';
import { type Paths, type Settings, slopYaml, writeAtomic } from './settings.ts';

export type State = 'stopped' | 'starting' | 'running' | 'stopping' | 'failed' | 'external';

export interface Status {
  state: State;
  port: number;
  pid?: number;
  message?: string; // why it failed, or what external means
}

export interface SupervisorOptions {
  binary: string; // the slop executable
  readyTimeoutMs?: number; // 30 s
  stopTimeoutMs?: number; // 10 s; the server's own drain is 5 s
}

export class Supervisor extends EventEmitter {
  private child: ChildProcess | null = null;
  private ended: Promise<void> | null = null;
  private status: Status = { state: 'stopped', port: 0 };
  // The launch secret of the running server, made new at every start.
  // Only the main process holds it; it never reaches a renderer.
  private secret = '';
  private opts: SupervisorOptions;
  private log: LogFile;

  constructor(opts: SupervisorOptions, log: LogFile) {
    super();
    this.opts = opts;
    this.log = log;
  }

  get current(): Status {
    return { ...this.status };
  }

  get launchSecret(): string {
    return this.status.state === 'running' ? this.secret : '';
  }

  private set(s: Status): void {
    this.status = s;
    this.emit('state', this.current);
  }

  // start brings the server up for settings s. It resolves when the state
  // is running, failed or external.
  async start(s: Settings, p: Paths): Promise<Status> {
    if (this.child) return this.current;
    const port = s.port;
    await this.stopOrphan(p, port);
    if (await healthy(port)) {
      this.set({ state: 'external', port, message: `a slop server this app did not start answers on port ${port}` });
      return this.current;
    }
    if (!(await portFree(port))) {
      this.set({ state: 'failed', port, message: `port ${port} is in use by another program; choose another port in Settings` });
      return this.current;
    }
    writeAtomic(p.yaml, slopYaml(s, p));
    rmSync(p.pid, { force: true });
    this.secret = randomBytes(32).toString('hex');
    this.set({ state: 'starting', port });
    this.log.note(`starting ${this.opts.binary} serve --config ${p.yaml}`);
    const child = spawn(this.opts.binary, ['serve', '--config', p.yaml, '--pidfile', p.pid], {
      // An argument would be visible to other users in ps; the server
      // removes the variable from its own environment once read.
      env: { ...process.env, SLOP_DESKTOP_SECRET: this.secret },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    child.stdout?.on('data', (c: Buffer) => this.log.write(c));
    child.stderr?.on('data', (c: Buffer) => this.log.write(c));
    // The child ends once: by exiting, or by an error from a process that
    // never started (not executable, wrong architecture), which emits no
    // exit. stop() waits for this ending, not for an exit.
    let exited = false;
    let endedNow: () => void = () => {};
    this.ended = new Promise<void>((r) => (endedNow = r));
    const end = (note: string, why: string) => {
      if (exited) return;
      exited = true;
      this.child = null;
      this.secret = '';
      this.log.note(note);
      if (this.status.state === 'stopping') {
        this.set({ state: 'stopped', port });
      } else {
        this.set({ state: 'failed', port, message: why });
      }
      endedNow();
    };
    child.once('error', (err) => {
      if (child.pid === undefined) end(`could not start: ${err.message}`, `could not start ${this.opts.binary}: ${err.message}`);
      else this.log.note(`server process error: ${err.message}`);
    });
    child.once('exit', (code, signal) => {
      const last = this.log.tail(5).join('\n');
      end(`server exited (code ${code}, signal ${signal})`, `the server exited (code ${code ?? signal})\n${last}`);
    });
    const deadline = Date.now() + (this.opts.readyTimeoutMs ?? 30_000);
    while (!exited && Date.now() < deadline) {
      if (await ready(port)) {
        this.set({ state: 'running', port, pid: child.pid });
        return this.current;
      }
      await sleep(200);
    }
    if (!exited) {
      this.log.note('the server did not become ready in time');
      await this.stop();
      this.set({ state: 'failed', port, message: 'the server did not become ready within 30 s; see the log' });
    }
    return this.current;
  }

  // stop ends the server this app started: SIGTERM, then SIGKILL after the
  // timeout. An external server is never stopped.
  async stop(): Promise<void> {
    const child = this.child;
    if (!child) {
      if (this.status.state === 'external') this.set({ state: 'stopped', port: this.status.port });
      return;
    }
    this.set({ ...this.status, state: 'stopping' });
    const done = this.ended ?? Promise.resolve();
    child.kill('SIGTERM');
    const timeout = sleep(this.opts.stopTimeoutMs ?? 10_000).then(() => 'timeout');
    if ((await Promise.race([done.then(() => 'done'), timeout])) === 'timeout') {
      this.log.note('the server did not stop in time; killing it');
      child.kill('SIGKILL');
      await done;
    }
  }

  async restart(s: Settings, p: Paths): Promise<Status> {
    await this.stop();
    return this.start(s, p);
  }

  // stopOrphan ends a server a previous run of this app started and left
  // behind (the app crashed, the child lived on): its PID is in our own
  // pidfile and it answers on our port. Its launch secret is lost with the
  // old app, so it cannot be used; it is stopped and started again.
  private async stopOrphan(p: Paths, port: number): Promise<void> {
    if (!existsSync(p.pid)) return;
    const pid = Number(readFileSync(p.pid, 'utf8').trim());
    if (!Number.isInteger(pid) || pid <= 0 || !alive(pid) || !(await healthy(port))) return;
    this.log.note(`stopping the server a previous run left behind (pid ${pid})`);
    process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 50 && alive(pid); i++) await sleep(200);
    if (alive(pid)) process.kill(pid, 'SIGKILL');
    for (let i = 0; i < 25 && !(await portFree(port)); i++) await sleep(200);
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
