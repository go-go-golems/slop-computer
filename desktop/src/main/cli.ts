// "Install slop command": a symlink on the PATH to the slop binary inside
// the app, so the command upgrades with the app. Pure Node.
import { execFile } from 'node:child_process';
import { lstatSync, mkdirSync, readlinkSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export function cliTarget(platform = process.platform): string {
  return platform === 'darwin' ? '/usr/local/bin/slop' : join(homedir(), '.local', 'bin', 'slop');
}

export type CLIState = 'installed' | 'missing' | 'foreign';

// cliState says whether target is our symlink, absent, or something else
// (another slop the person installed, which we never replace).
export function cliState(binary: string, target = cliTarget()): CLIState {
  let st;
  try {
    st = lstatSync(target);
  } catch {
    return 'missing';
  }
  if (!st.isSymbolicLink()) return 'foreign';
  const to = resolve(dirname(target), readlinkSync(target));
  return to === resolve(binary) ? 'installed' : 'foreign';
}

// shellQuote quotes s for /bin/sh.
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

// appleScriptString quotes s as an AppleScript string literal.
export function appleScriptString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export async function installCLI(binary: string, target = cliTarget()): Promise<string> {
  const state = cliState(binary, target);
  if (state === 'installed') return `${target} already runs Slop Desktop's slop.`;
  if (state === 'foreign') {
    throw new Error(`${target} already exists and is not Slop Desktop's; remove it first to install this one.`);
  }
  try {
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(binary, target);
    return `Installed ${target} → ${binary}.`;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (process.platform !== 'darwin' || (code !== 'EACCES' && code !== 'EPERM')) throw err;
  }
  // /usr/local/bin belongs to root on a fresh Mac: ask for an
  // administrator's password once, through the system's own dialog.
  const sh = `mkdir -p ${shellQuote(dirname(target))} && ln -s ${shellQuote(binary)} ${shellQuote(target)}`;
  const script = `do shell script ${appleScriptString(sh)} with administrator privileges`;
  await new Promise<void>((res, rej) =>
    execFile('/usr/bin/osascript', ['-e', script], (e, _o, stderr) => (e ? rej(new Error(stderr.trim() || e.message)) : res())),
  );
  return `Installed ${target} → ${binary}.`;
}
