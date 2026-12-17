// The grammar: every component kind, its props with their types, its events,
// and the feature an app must declare to use it. The IR never contains any
// other kind (fragments compile to these), so this table is what the host
// has to understand.

/** A prop type checks a value and returns why it is wrong, or null.
 * nullable: null means "unset" (the adapter shows nothing). fixed: only
 * the plan sets it; live changes may not (it is the node's identity: a
 * window's page, a shortcut's accelerator). */
export interface PropType {
  name: string;
  check(v: unknown): string | null;
  nullable?: boolean;
  fixed?: boolean;
}

const t = (name: string, check: (v: unknown) => string | null): PropType => ({ name, check });

export const str = t('a string', (v) => (typeof v === 'string' ? null : 'not a string'));
export const num = t('a number', (v) => (typeof v === 'number' && Number.isFinite(v) ? null : 'not a number'));
export const bool = t('true or false', (v) => (typeof v === 'boolean' ? null : 'not true or false'));
export const any = t('any JSON value', () => null);
/** nullable: the type, or null for "unset". */
export const nullable = (p: PropType): PropType => ({
  ...p,
  name: `${p.name} or null`,
  nullable: true,
  check: (v) => (v === null ? null : p.check(v)),
});
/** fixed: set by the plan only. */
export const fixed = (p: PropType): PropType => ({ ...p, fixed: true });
export const badge = nullable(t('a number or a short string', (v) =>
  (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 8)
    ? null
    : 'not a number, a string of at most 8 characters, or null',
));
export const asset = t('a path in the app\'s tree', (v) =>
  typeof v === 'string' && v !== '' && !v.startsWith('/') && !v.split('/').includes('..') ? null : 'not a relative path in the app\'s tree',
);
export const route = t('a route starting with /', (v) =>
  typeof v === 'string' && v.startsWith('/') && v.length <= 1000 && !/\s/.test(v) ? null : 'not a route starting with /',
);
export const opacity = t('a number from 0.1 to 1', (v) =>
  typeof v === 'number' && v >= 0.1 && v <= 1 ? null : 'not a number from 0.1 to 1',
);
export const size = t('[width, height] in pixels', (v) =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && n >= 100 && n <= 10000)
    ? null
    : 'not two numbers from 100 to 10000',
);
const POSITIONS = ['center', 'center-top', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'cursor'];
export const position = t(`one of ${POSITIONS.join(', ')}, or [x, y]`, (v) =>
  (typeof v === 'string' && POSITIONS.includes(v)) ||
  (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number'))
    ? null
    : `not one of ${POSITIONS.join(', ')}, or [x, y]`,
);
export const strings = t('a list of strings', (v) =>
  Array.isArray(v) && v.every((s) => typeof s === 'string') ? null : 'not a list of strings',
);
export function oneOf(...values: string[]): PropType {
  return t(`one of ${values.join(', ')}`, (v) =>
    typeof v === 'string' && values.includes(v) ? null : `not one of ${values.join(', ')}`,
  );
}
export function listOf(...values: string[]): PropType {
  return t(`a list of ${values.join(', ')}`, (v) =>
    Array.isArray(v) && v.every((s) => values.includes(s)) ? null : `not a list of ${values.join(', ')}`,
  );
}

// --- accelerators ----------------------------------------------------------

const MODIFIERS: Record<string, string> = {
  command: 'Command', cmd: 'Command', control: 'Control', ctrl: 'Control',
  commandorcontrol: 'CommandOrControl', cmdorctrl: 'CommandOrControl',
  alt: 'Alt', option: 'Alt', altgr: 'AltGr', shift: 'Shift', super: 'Super', meta: 'Super',
};
const NAMED_KEYS = [
  'Plus', 'Space', 'Tab', 'Capslock', 'Numlock', 'Scrolllock', 'Backspace', 'Delete', 'Insert',
  'Return', 'Enter', 'Up', 'Down', 'Left', 'Right', 'Home', 'End', 'PageUp', 'PageDown',
  'Escape', 'Esc', 'VolumeUp', 'VolumeDown', 'VolumeMute', 'MediaNextTrack', 'MediaPreviousTrack',
  'MediaStop', 'MediaPlayPause', 'PrintScreen',
];

/** normalizeAccel returns the canonical form of an accelerator, or throws a reason. */
export function normalizeAccel(a: string): string {
  const parts = a.split('+');
  // "CmdOrCtrl++" means the + key
  if (a.endsWith('++')) parts.splice(parts.length - 2, 2, '+');
  const key = parts.pop() ?? '';
  const mods = parts.map((p) => {
    const m = MODIFIERS[p.toLowerCase()];
    if (!m) throw new Error(`'${p}' is not a modifier (Command, Control, CommandOrControl, Alt, Shift, Super)`);
    return m;
  });
  let k: string;
  if (/^[A-Za-z0-9]$/.test(key)) k = key.toUpperCase();
  else if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(key)) k = key.toUpperCase();
  else if (/^[)!@#$%^&*(:;+=<,_\-.>?/~`{\][|\\}"']$/.test(key)) k = key;
  else {
    const named = NAMED_KEYS.find((n) => n.toLowerCase() === key.toLowerCase());
    if (!named) throw new Error(`'${key}' is not a key`);
    k = named === 'Esc' ? 'Escape' : named === 'Enter' ? 'Return' : named;
  }
  const order = ['CommandOrControl', 'Command', 'Control', 'Alt', 'AltGr', 'Shift', 'Super'];
  const uniq = [...new Set(mods)].sort((x, y) => order.indexOf(x) - order.indexOf(y));
  return [...uniq, k].join('+');
}

export const accel = t('an accelerator such as CmdOrCtrl+Shift+N', (v) => {
  if (typeof v !== 'string' || v === '') return 'not an accelerator';
  try {
    normalizeAccel(v);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
});

/** Accelerators the system keeps for itself; they cannot be registered. */
const RESERVED = [
  'Command+Q', 'CommandOrControl+Q', 'Command+Tab', 'Command+Space', 'Alt+Tab',
  'Control+Alt+Delete', 'Command+Alt+Escape', 'Command+Shift+3', 'Command+Shift+4',
].map((a) => normalizeAccel(a));

export function reserved(a: string): boolean {
  try {
    return RESERVED.includes(normalizeAccel(a));
  } catch {
    return false;
  }
}

// --- durations -------------------------------------------------------------

/** parseDuration turns "500ms", "15s", "10m", "1h" or "1d" into milliseconds. */
export function parseDuration(d: string): number {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(d);
  if (!m) throw new Error(`'${d}' is not a duration (500ms, 15s, 10m, 1h, 1d)`);
  const n = Number(m[1]) * { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as 'ms']!;
  if (n < 1000) throw new Error(`'${d}' is shorter than one second`);
  return n;
}

export const duration = t('a duration such as 15s, 10m or 1h', (v) => {
  if (typeof v !== 'string') return 'not a duration';
  try {
    parseDuration(v);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
});

// --- the kinds ---------------------------------------------------------------

export interface KindSpec {
  feature?: string;
  props: Record<string, PropType>;
  events: string[];
  /** props that take a per-instance lambda (ctx) => value, run at runtime */
  instanceProps?: string[];
  /** props an app must set */
  required?: string[];
}

/** The file types Slop Desktop's bundle declares (fixed when it is built:
 * desktop/electron-builder.yml); d.files.associate only routes these. */
export const FILE_TYPES = ['md', 'txt', 'json', 'csv', 'pdf', 'png', 'jpg', 'eml', 'ics'];

export const FEATURES = ['tray', 'menu', 'windows', 'shortcuts', 'notifications', 'files', 'drop', 'dock', 'timers', 'widgets'];

export const KINDS: Record<string, KindSpec> = {
  widget: {
    feature: 'widgets',
    props: {
      title: fixed(str), heading: fixed(str), list: fixed(strings), label: fixed(str), route: fixed(route),
      metric: fixed(t('a number or string', v => typeof v === 'string' ? null : num.check(v))),
      families: fixed(listOf('small', 'medium')),
    },
    events: [],
    required: ['title'],
  },
  tray: {
    feature: 'tray',
    props: { icon: asset, tooltip: nullable(str), label: nullable(str), badge, status: nullable(oneOf('idle', 'busy', 'error', 'attention')), visible: bool },
    events: ['click'],
    required: ['icon'],
  },
  menu: { props: { label: str, visible: bool }, events: ['open'] },
  item: {
    props: { label: str, accel, enabled: bool, checked: bool, visible: bool, ref: str },
    events: ['click'],
    required: ['label'],
  },
  separator: { props: {}, events: [] },
  menubar: { feature: 'menu', props: {}, events: [] },
  window: {
    feature: 'windows',
    props: {
      page: fixed(route), title: str, size, position, opacity, onTop: bool, frame: bool, resizable: bool,
      hideOn: listOf('blur', 'escape'), remember: listOf('bounds'),
    },
    events: ['open', 'closed', 'focus', 'blur', 'message'],
    instanceProps: ['page', 'title'],
    required: ['page'],
  },
  shortcut: {
    feature: 'shortcuts',
    props: { accel: fixed(accel), global: bool, fallback: accel },
    events: ['press', 'conflict'],
    required: ['accel'],
  },
  drop: {
    feature: 'drop',
    props: { targets: fixed(strings), accept: any, highlight: str },
    events: ['drop', 'reject'],
    required: ['targets'],
  },
  files: { feature: 'files', props: { ext: fixed(strings), role: oneOf('editor', 'viewer') }, events: ['open'], required: ['ext'] },
  dock: { feature: 'dock', props: { badge }, events: [] },
  timer: { feature: 'timers', props: { interval: duration }, events: ['tick'], required: ['interval'] },
  state: { props: { initial: any }, events: [] },
  local: { props: { initial: any }, events: [] },
  'param.slider': { props: { label: str, min: num, max: num, step: num, default: num }, events: [] },
  'param.toggle': { props: { label: str, default: bool }, events: [] },
  'param.choice': { props: { label: str, options: any, default: str }, events: [] },
  'param.text': { props: { label: str, default: str, pattern: str }, events: [] },
  'param.color': { props: { label: str, default: str }, events: [] },
  'param.shortcut': { props: { label: str, default: accel }, events: [] },
};

/** The native object kinds a host renders (the others are data or sugar). */
export const RENDERED = ['tray', 'menu', 'item', 'separator', 'menubar', 'window', 'shortcut', 'drop', 'files', 'dock', 'widget'];

/** propWhy says why v is wrong for kind.prop (the type's reason), or null.
 * One rule for every layer: the builder, the engine, the scene and the
 * bridge all ask here (nullable props take null as "unset"). */
export function propWhy(kind: string, prop: string, v: unknown): string | null {
  const type = KINDS[kind]?.props[prop];
  if (!type) return `not a prop of ${kind}`;
  return type.check(v);
}

/** checkProp is propWhy as a message, and with live, also refuses the
 * props only the plan sets. */
export function checkProp(kind: string, prop: string, v: unknown, live = false): string | null {
  const type = KINDS[kind]?.props[prop];
  if (!type) return `${kind} has no prop '${prop}'`;
  if (live && type.fixed) return `${kind}.${prop} is set by the plan only`;
  const why = type.check(v);
  return why ? `${kind}.${prop}: ${JSON.stringify(v)} is ${why}` : null;
}
