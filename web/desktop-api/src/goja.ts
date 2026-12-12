// The goja entry: `slop desktop plan` loads the bundle and calls
// SlopDesktop.plan(entry, optionsJSON), which returns the IR as JSON or
// throws a DesktopError.
import { plan } from './builder.ts';
import { setSourceRoot } from './errors.ts';

(globalThis as any).SlopDesktop = Object.freeze({
  version: '1',
  plan(entry: unknown, optsJSON: string): string {
    const opts = JSON.parse(optsJSON || '{}');
    if (opts.sourceRoot) setSourceRoot(opts.sourceRoot);
    return JSON.stringify(plan(entry, opts).ir);
  },
});
