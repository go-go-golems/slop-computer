// Talking to the local server from the main process. Node resolves names
// through the operating system, and the macOS resolver does not map
// slop.localhost to the loopback address (dns.lookup → ENOTFOUND), so every
// request goes to 127.0.0.1 and names the host in the Host header, which is
// what slop routes by. /healthz and /readyz answer on any host.
import { request } from 'node:http';
import { createServer } from 'node:net';

export interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

export function slopRequest(
  port: number,
  method: string,
  path: string,
  opts: { host?: string; headers?: Record<string, string>; body?: unknown; timeoutMs?: number } = {},
): Promise<Reply> {
  const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.host) headers.Host = opts.host;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = String(Buffer.byteLength(body));
  }
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, method, path, headers, timeout: opts.timeoutMs ?? 5000 },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error(`${method} ${path}: timed out`)));
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

// healthy reports whether a slop server answers /healthz on port.
export async function healthy(port: number, timeoutMs = 1000): Promise<boolean> {
  try {
    const r = await slopRequest(port, 'GET', '/healthz', { timeoutMs });
    return r.status === 200 && r.body.trim() === 'ok';
  } catch {
    return false;
  }
}

// ready reports whether the server answers /readyz with {"ok":true}.
export async function ready(port: number, timeoutMs = 1000): Promise<boolean> {
  try {
    const r = await slopRequest(port, 'GET', '/readyz', { timeoutMs });
    return r.status === 200 && JSON.parse(r.body).ok === true;
  } catch {
    return false;
  }
}

// portFree reports whether nothing listens on 127.0.0.1:port.
export function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}

// choosePort is the first free port from start, trying count ports. It is
// used once, on the first run: afterwards the port stays (settings.ts).
export async function choosePort(start: number, count = 11): Promise<number> {
  for (let p = start; p < start + count; p++) {
    if (await portFree(p)) return p;
  }
  throw new Error(`no free port from ${start} to ${start + count - 1}`);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
