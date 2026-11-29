/* The assistant's sandbox, Grove's side (SLOP3-027 G3b).

   The assistant's eval runs in slop's QuickJS sandbox (sandbox/host.js and
   sandbox/worker.js, built from web/sandbox), not in this page. This file
   is what Grove puts on each side of it:

   prelude({ grove, ui })  the JavaScript the sandbox runs before the
       assistant's code, from the text of lib/grove.js and ui.js: lab (Grove's
       library, whose store sends every call to the page as lab.<action>),
       wb (the workbench: each method a call to the page as wb.<method>; pin
       sends the widget's IR, computed inside), ui (the widget DSL), yaml,
       console and log. Nothing else of the page is there.

   handler({ lab, wb, readOnly })  the page's answer to a call from the
       sandbox: the whitelist. lab.call runs an operation through lab (the
       page's Lab.assistant: every call tagged via 'agent', so the actor
       refuses what is the person's own and discloses what the assistant
       files); any other lab action is refused (adopt included); wb runs only
       the methods listed in WB, read-only mode refuses the writing ones, a
       pinned widget is static data of known types, and a lab:adopt link is
       never followed.

   The refusals here are for the assistant's sake (a clear message and the
   next step); the actor's are the ones that hold. Loaded by the page as a
   script (window.GroveBridge) and by Node's tests (module.exports). */
(function (root) {
'use strict';

const PERSON_ONLY = ['adopt', 'direction.add', 'config.set', 'lab.import'];
const WRITES = ['question.put', 'record.add', 'record.correct', 'record.withdraw', 'link.add', 'link.rm', 'apply'].concat(PERSON_ONLY);
// the workbench, as the assistant has it: reads, moves of the view, and writes to this browser's widgets and notes
const WB = {
  read: ['state', 'views', 'layouts', 'widgets', 'notes'],
  act: ['show', 'select', 'layout', 'dock', 'highlight', 'filter', 'toast', 'link'],
  write: ['pin', 'unpin', 'setNotes', 'appendNotes'],
};
const WB_ALL = WB.read.concat(WB.act, WB.write);
// static widgets: what grove-ui.js renders from data (ui.live is not one)
const WIDGETS = ['card', 'stack', 'row', 'md', 'stats', 'kv', 'list', 'table', 'bars', 'dumbbell', 'progress', 'matrix', 'tree'];
const ADOPT_FIX = 'file a decision and give the person a link in your answer: [adopt r0012](lab:adopt?q=T6&d=r0012); the page asks them';

class Refusal extends Error {
  constructor(message, fix) { super(message); this.name = 'GroveError'; if (fix) this.fix = fix; }
}

// prelude: the sandbox's scope, from the text of lib/grove.js and ui.js.
function prelude(src) {
  if (!src || typeof src.grove !== 'string' || typeof src.ui !== 'string') throw new TypeError('prelude({ grove, ui }) takes the text of lib/grove.js and ui.js');
  const load = text => `(() => { const module = { exports: {} }; (function (module, exports) {\n${text}\n})(module, module.exports); return module.exports; })()`;
  return [
    '// Grove: the assistant\'s scope in the sandbox (apps/grove/bridge.js)',
    'const { lab, wb, ui, yaml, log } = (() => {',
    '  const S = globalThis.sandbox;',
    '  delete globalThis.sandbox;',
    `  const G = ${load(src.grove)};`,
    `  const D = ${load(src.ui)};`,
    // every action of the library's store is a call to the page; the page runs only call
    '  const lab = G.create({ call: (action, args) => S.call("lab." + action, args === undefined ? {} : args) });',
    '  const wb = {};',
    `  for (const n of ${JSON.stringify(WB_ALL)}) wb[n] = (...a) => S.call("wb." + n, a);`,
    // a widget is built here (its functions run here); the page gets its IR
    '  wb.pin = (widget, o) => S.call("wb.pin", [D.norm(widget), o === undefined ? {} : o]);',
    '  return { lab, wb: Object.freeze(wb), ui: D.ui, yaml: D.yaml, log: console.log };',
    '})();',
    '',
  ].join('\n');
}

// checkOp: the assistant's own refusals for an operation, before the actor's.
function checkOp(op, args, ro) {
  if (typeof op !== 'string' || !op) throw new Refusal('lab.call needs the name of an operation', "await lab.call('q.get', { id: 'T6' }); await lab.schema() lists them");
  if (op === 'adopt') throw new Refusal("adopt is not for the assistant: adopting is the person's, in this page", ADOPT_FIX);
  if (PERSON_ONLY.includes(op)) throw new Refusal(`${op} is not for the assistant: it is for a person`, 'say what you would do and why; the person does it in the page');
  if (ro && WRITES.includes(op)) throw new Refusal(`read-only mode: ${op} is off`, 'say what you would change instead');
  if (op === 'apply') for (const st of (args && Array.isArray(args.ops) ? args.ops : [])) checkOp(st && st.op, st && st.args, ro);
}

// checkWidget: a pinned widget is data of the static types, small and shallow.
function checkWidget(ir) {
  let size;
  try { size = JSON.stringify(ir).length; } catch (e) { throw new Refusal('wb.pin takes a widget built with ui'); }
  if (size > 200000) throw new Refusal(`that widget is ${size} bytes: pin less (a widget is at most 200000)`, 'aggregate the rows first, or ui.table(rows).limit(40)');
  const walk = (x, d) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Refusal('wb.pin takes a widget', "wb.pin(ui.card('Title').body(ui.bars(rows)), { title, anchor })");
    if (d > 8) throw new Refusal('that widget is nested too deep');
    if (x.t === 'live') throw new Refusal('live widgets are off: a live widget would run code in every viewer\'s page', 'compute the rows now and pin a static widget');
    if (!WIDGETS.includes(x.t)) throw new Refusal(`no widget type '${x.t}'`, 'widgets: ' + WIDGETS.join(', '));
    for (const k of x.body || []) walk(k, d + 1);
  };
  walk(ir, 0);
}

// linkAction: the action of a lab: link, as App.link reads it.
function linkAction(href) {
  try { return new URL(String(href).trim().replace(/^lab:/i, 'lab://x/')).pathname.replace(/^[/.]+/, '').toLowerCase(); } catch (e) { return ''; }
}

// handler: the page's answer to a call from the sandbox. o.lab(op, args)
// runs an operation as the assistant (tagged via 'agent'); o.wb is the
// page's workbench for the assistant; o.readOnly refuses writes.
function handler(o) {
  if (!o || typeof o.lab !== 'function' || !o.wb) throw new TypeError('handler({ lab, wb, readOnly })');
  return async function (name, args) {
    name = String(name);
    if (name === 'lab.call') {
      const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
      const opArgs = a.args && typeof a.args === 'object' && !Array.isArray(a.args) ? a.args : {};
      checkOp(a.op, opArgs, o.readOnly);
      return o.lab(a.op, opArgs);
    }
    if (name === 'lab.adopt') throw new Refusal("adopt is not for the assistant: adopting is the person's, in this page", ADOPT_FIX);
    if (name.startsWith('lab.')) throw new Refusal(`the assistant calls the lab's operations only (lab.call), not the action '${name.slice(4)}'`, 'await lab.schema() lists the operations');
    if (name.startsWith('wb.')) {
      const m = name.slice(3);
      if (!WB_ALL.includes(m)) throw new Refusal(`wb has no '${m}'`, 'wb has: ' + WB_ALL.join(', '));
      if (o.readOnly && WB.write.includes(m)) throw new Refusal(`read-only mode: wb.${m}() is off`);
      const list = Array.isArray(args) ? args : [];
      if (m === 'pin') checkWidget(list[0]);
      if (m === 'link' && linkAction(list[0]) === 'adopt') throw new Refusal("adopting is the person's: the assistant cannot follow an adopt link", ADOPT_FIX);
      return o.wb[m](...list);
    }
    throw new Refusal(`the sandbox has no '${name}'`, 'the assistant has lab, wb, ui, yaml and console');
  };
}

const GroveBridge = { prelude, handler, PERSON_ONLY, WRITES, WB, WIDGETS };
if (typeof module !== 'undefined' && module.exports) module.exports = GroveBridge;
else root.GroveBridge = GroveBridge;
})(typeof window !== 'undefined' ? window : this);
