// DesktopError and the diagnostics helpers: where a call came from, and
// "did you mean" suggestions. Plain JavaScript: this file runs in Node and,
// bundled, in goja.

export interface ErrorExtra {
  at?: string; // file:line:col of the app's call
  hint?: string;
  choices?: string[];
}

export class DesktopError extends Error {
  code: string;
  at?: string;
  hint?: string;
  choices?: string[];
  constructor(code: string, message: string, extra: ErrorExtra = {}) {
    const lines = [message];
    if (extra.hint) lines.push(`  ${extra.hint}`);
    if (extra.at) lines.push(`  at ${extra.at}`);
    super(lines.join('\n'));
    this.name = 'DesktopError';
    this.code = code;
    this.at = extra.at;
    this.hint = extra.hint;
    this.choices = extra.choices;
  }
  toJSON() {
    return { code: this.code, message: this.message.split('\n')[0], at: this.at, hint: this.hint };
  }
}

// Stack frames from these files are the library's own, not the app's.
const INTERNAL = [/desktop-api\/src\//, /desktop-api\.js/, /appproc\.cjs/, /\(?node:/, /^\s*at (new )?Proxy/, /<native>/];

let srcRoot = '';
/** setSourceRoot strips a directory prefix from reported locations. */
export function setSourceRoot(root: string) {
  srcRoot = root.endsWith('/') ? root : root + '/';
}

/** where is the location of the first stack frame outside the library. */
export function where(): string | undefined {
  const E = Error as unknown as { stackTraceLimit?: number };
  const limit = E.stackTraceLimit;
  E.stackTraceLimit = 50;
  const stack = new Error().stack ?? '';
  E.stackTraceLimit = limit;
  for (const line of stack.split('\n').slice(1)) {
    if (INTERNAL.some((r) => r.test(line))) continue;
    // V8: "    at fn (file:///x/desktop.js:3:18)" or "    at file:///x/desktop.js:3:18"
    // goja: "	at desktop.js:3:18(12)" or "	at fn (desktop.js:3:18(12))"
    const m = /((?:file:\/\/)?[^\s()]+?):(\d+):(\d+)/.exec(line);
    if (!m) continue;
    let file = m[1].replace(/^file:\/\//, '');
    if (srcRoot && file.startsWith(srcRoot)) file = file.slice(srcRoot.length);
    return `${file}:${m[2]}:${m[3]}`;
  }
  return undefined;
}

/** distance is the Damerau-Levenshtein distance (optimal string alignment). */
export function distance(a: string, b: string): number {
  const d: number[][] = [];
  for (let i = 0; i <= a.length; i++) d.push([i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/** suggest is the closest name within distance 2, or undefined. */
export function suggest(name: string, choices: string[]): string | undefined {
  let best: string | undefined;
  let bestD = 3;
  for (const c of choices) {
    const dd = distance(name.toLowerCase(), c.toLowerCase());
    if (dd < bestD) {
      best = c;
      bestD = dd;
    }
  }
  return best;
}

export function unknownName(what: string, name: string, choices: string[], at?: string, noun = 'method'): DesktopError {
  const s = suggest(name, choices);
  const sorted = [...choices].sort();
  return new DesktopError(
    `unknown_${noun}`,
    `${what} has no ${noun} '${name}'.${s ? ` Did you mean '${s}'?` : ''}`,
    { at, hint: `${what} ${noun}s: ${sorted.join(', ')}`, choices: sorted },
  );
}

/** describe names a JavaScript value's type for messages. */
export function describe(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'an array';
  if (typeof v === 'string') return JSON.stringify(v.length > 40 ? v.slice(0, 40) + '…' : v);
  if (typeof v === 'function') return 'a function';
  if (typeof v === 'object') return 'an object';
  return String(v);
}
