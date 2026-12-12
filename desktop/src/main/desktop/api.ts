// Verb calls to the local server with a token (an installation's delegate),
// over net.ts (127.0.0.1 and a Host header: Node cannot resolve
// slop.localhost on macOS). POST /api/v1/<verb> answers {result} or {error}.
import { slopRequest } from '../net.ts';
import { hosts } from '../settings.ts';

export class VerbError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(`${code}: ${message}`);
    this.code = code;
    this.status = status;
  }
}

export async function callVerb(port: number, token: string, verb: string, args: Record<string, unknown>, timeoutMs = 60_000): Promise<any> {
  const r = await slopRequest(port, 'POST', `/api/v1/${verb}`, {
    host: hosts(port).main,
    headers: { Authorization: `Bearer ${token}`, 'X-Slop-Via': 'desktop' },
    body: args,
    timeoutMs,
  });
  let body: any;
  try {
    body = JSON.parse(r.body);
  } catch {
    throw new VerbError(`http_${r.status}`, r.body.trim().slice(0, 200), r.status);
  }
  if (r.status >= 400 || body?.error) {
    throw new VerbError(body?.error?.code ?? `http_${r.status}`, body?.error?.message ?? r.body.slice(0, 200), r.status);
  }
  return body.result;
}
