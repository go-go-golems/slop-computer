// The main process's end of an app process (SLOP-015). A Channel hides how
// the process was started: Electron's utilityProcess in the app,
// child_process.fork in tests. AppProcess numbers requests both ways and
// turns the app process's messages into calls on its handlers.
import { fork } from 'node:child_process';

import type { IR, IRNode } from '../../../../web/desktop-api/src/index.ts';
import type { StartMsg } from '../../appproc/main.ts';

export interface Channel {
  post(m: unknown): void;
  onMessage(f: (m: any) => void): void;
  onExit(f: (code: number | null) => void): void;
  kill(): void;
}

export type Spawn = () => Channel;

/** nodeSpawn starts the app process with Node (tests, and node --test). */
export function nodeSpawn(entry: string, execArgv: string[] = []): Spawn {
  return () => {
    const child = fork(entry, [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], execArgv });
    return {
      post: (m) => child.connected && child.send(m as any),
      onMessage: (f) => child.on('message', f),
      onExit: (f) => child.on('exit', (code) => f(code)),
      kill: () => child.kill(),
    };
  };
}

export interface AppHandlers {
  plan(ir: IR, props: Record<string, Record<string, unknown>>): void;
  patch(ops: { node: string; prop: string; value: unknown }[]): void;
  live(op: Record<string, unknown>): void;
  param(id: string, value: unknown): void;
  request(op: string, args: Record<string, unknown>): Promise<unknown>;
  log(level: string, text: string): void;
  failed(error: { code: string; message: string; at?: string; hint?: string }): void;
  exit(code: number | null): void;
}

export class AppProcess {
  private ch: Channel;
  private seq = 0;
  private waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private ready: Promise<void>;
  private h: AppHandlers;
  exited = false;

  constructor(spawn: Spawn, h: AppHandlers) {
    this.h = h;
    this.ch = spawn();
    let readyNow: () => void = () => {};
    this.ready = new Promise((r) => (readyNow = r));
    this.ch.onMessage((m) => {
      switch (m?.t) {
        case 'ready':
          readyNow();
          return;
        case 'plan':
          h.plan(m.ir, m.props);
          return;
        case 'patch':
          h.patch(m.ops);
          return;
        case 'live':
          h.live(m.op);
          return;
        case 'param':
          h.param(m.id, m.value);
          return;
        case 'log':
          h.log(m.level, m.text);
          return;
        case 'failed':
          h.failed(m.error);
          return;
        case 'done': {
          const w = this.waiting.get(m.seq);
          this.waiting.delete(m.seq);
          if (!w) return;
          if (m.error) w.reject(Object.assign(new Error(m.error.message), m.error));
          else w.resolve(m.result);
          return;
        }
        case 'request':
          h.request(m.op, m.args ?? {}).then(
            (result) => this.ch.post({ t: 'reply', seq: m.seq, result }),
            (e: any) => this.ch.post({ t: 'reply', seq: m.seq, error: { code: e?.code ?? 'error', message: String(e?.message ?? e) } }),
          );
      }
    });
    this.ch.onExit((code) => {
      this.exited = true;
      for (const w of this.waiting.values()) w.reject(new Error('the app process exited'));
      this.waiting.clear();
      h.exit(code);
    });
  }

  async start(m: Omit<StartMsg, 't'>): Promise<void> {
    await this.ready;
    this.ch.post({ t: 'start', ...m });
  }

  private ask(m: Record<string, unknown>, timeoutMs = 120_000): Promise<any> {
    if (this.exited) return Promise.reject(new Error('the app process is not running'));
    const seq = ++this.seq;
    this.ch.post({ ...m, seq });
    return new Promise((resolve, reject) => {
      this.waiting.set(seq, { resolve, reject });
      setTimeout(() => {
        if (this.waiting.delete(seq)) reject(new Error(`${m.t} took longer than ${timeoutMs / 1000} s`));
      }, timeoutMs).unref?.();
    });
  }

  event(node: string, event: string, payload: Record<string, unknown> = {}): Promise<unknown> {
    return this.ask({ t: 'event', node, event, payload });
  }

  instance(lambda: string, args: Record<string, unknown>): Promise<unknown> {
    return this.ask({ t: 'instance', lambda, args }, 10_000);
  }

  dynamic(menu: string): Promise<IRNode[]> {
    return this.ask({ t: 'dynamic', menu }, 30_000);
  }

  param(id: string, value: unknown): void {
    this.ch.post({ t: 'param', id, value });
  }

  stop(): void {
    if (this.exited) return;
    this.ch.post({ t: 'stop' });
    setTimeout(() => !this.exited && this.ch.kill(), 2000).unref?.();
  }
}
