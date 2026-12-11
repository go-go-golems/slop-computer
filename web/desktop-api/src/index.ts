// The desktop API library (SLOP-015): the builder (plan), the runtime
// engine, the grammar and the diagnostics. Used by Slop Desktop's app
// process, by `slop desktop plan` (bundled for goja) and by tests.
export { type BuildContext, type Fragment, type IR, type IRNode, isSignal, type Plan, plan, type PlanOptions, type Ref, refId, runDynamic } from './builder.ts';
export { Engine, type EngineHost, type PropPatch, type StartValues, type Timers } from './engine.ts';
export { DesktopError, setSourceRoot, suggest } from './errors.ts';
export { checkProp, FEATURES, FILE_TYPES, KINDS, propWhy, normalizeAccel, parseDuration, RENDERED, reserved } from './kinds.ts';
export { file, type Sim, simulate, text } from './testing.ts';
export const VERSION = '1';
