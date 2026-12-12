// The desktop sign-in (slop help desktop-app): a one-time link for the
// window, and the CLI login made with slop auth desktop. Pure Node.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import { slopRequest } from './net.ts';
import { hosts, mainURL, writeAtomic } from './settings.ts';

// handoffURL trades the launch secret for a link that signs the owner in
// when the window loads it (POST /auth/desktop/handoff). The secret stays
// in the main process; the link works once, for two minutes.
export async function handoffURL(port: number, secret: string, returnPath = '/'): Promise<string> {
  const r = await slopRequest(port, 'POST', '/auth/desktop/handoff', {
    host: hosts(port).main,
    headers: { Authorization: `Desktop ${secret}` },
    body: { return: returnPath },
  });
  if (r.status !== 200) throw new Error(`desktop handoff: ${r.status} ${r.body.trim()}`);
  const url = JSON.parse(r.body).url;
  if (typeof url !== 'string' || !url.startsWith(`${mainURL(port)}/auth/desktop/callback?`)) {
    throw new Error(`desktop handoff: unexpected answer ${r.body.trim()}`);
  }
  return url;
}

export interface CLILogin {
  server: string;
  remote: string;
  tokenId: string;
  expiresAt: number | null; // ms since the epoch
  scopes: string[];
}

function run(binary: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(binary, args, { env, timeout: 60_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`slop ${args.join(' ')}: ${stderr.trim() || err.message}`));
      else resolve(stdout);
    });
  });
}

// cliLogin runs slop auth desktop with the launch secret in its
// environment, and returns (and records in file) what it stored.
export async function cliLogin(binary: string, port: number, secret: string, file: string): Promise<CLILogin> {
  const out = await run(binary, ['auth', 'desktop', '--server', mainURL(port), '--remote', 'desktop'], {
    ...process.env,
    SLOP_DESKTOP_SECRET: secret,
  });
  const line = out.trim().split('\n').pop() ?? '';
  const res = JSON.parse(line) as CLILogin;
  writeAtomic(file, JSON.stringify(res, null, 2) + '\n');
  return res;
}

export const RENEW_BEFORE_MS = 14 * 24 * 3600 * 1000;

// needsCLILogin reports whether the recorded CLI login is missing, for
// another server URL (the port changed), or expires within 14 days.
export function needsCLILogin(file: string, port: number, now = Date.now()): boolean {
  if (!existsSync(file)) return true;
  try {
    const l = JSON.parse(readFileSync(file, 'utf8')) as CLILogin;
    if (l.server !== mainURL(port)) return true;
    return l.expiresAt !== null && l.expiresAt - now < RENEW_BEFORE_MS;
  } catch {
    return true;
  }
}

// grantLLM gives the owner LLM access with no monthly limit, with the CLI
// login just made (slop llm set <email> on).
export async function grantLLM(binary: string, port: number, email: string): Promise<void> {
  await run(binary, ['--server', mainURL(port), 'llm', 'set', email, 'on'], process.env);
}
