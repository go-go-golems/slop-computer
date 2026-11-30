// Runs the textbook's calculator script against a stub DOM for chosen inputs
// and prints the trace each combination would show. Usage: node run-calc.js <html>
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) throw new Error('no script');
const src = m[1];

function runWith(state) {
  const els = {};
  const radios = { cred: state.cred, store: state.store };
  const mk = (id) => (els[id] = els[id] || { id, checked: false, textContent: '', children: [],
    appendChild(c) { this.children.push(c); }, addEventListener() {} });
  ['f-admin', 'f-d1admin', 'f-d1rev', 'f-olga'].forEach((id) => { mk(id).checked = !!state[id]; });
  mk('trace'); mk('r-store'); mk('r-level'); mk('calc');
  const document = {
    querySelector(sel) {
      const name = sel.match(/name="([^"]+)"/)[1];
      return radios[name] ? { value: radios[name] } : null;
    },
    getElementById(id) { return mk(id); },
    createElement() { return { textContent: '', className: '' }; },
  };
  new Function('document', src)(document);
  const lines = els['trace'].children.map((li) => (li.className ? '[' + li.className + '] ' : '') + li.textContent);
  return { lines, level: els['r-level'].textContent };
}

const cases = [
  ['default (d2, lab-cw, olga)', { cred: 'd2', store: 'lab-cw', 'f-olga': true }],
  ['session lab-cw', { cred: 'session', store: 'lab-cw', 'f-olga': true }],
  ['session kitchen olga', { cred: 'session', store: 'kitchen', 'f-olga': true }],
  ['session kitchen no olga', { cred: 'session', store: 'kitchen', 'f-olga': false }],
  ['d2 kitchen olga', { cred: 'd2', store: 'kitchen', 'f-olga': true }],
  ['d2 kitchen no olga', { cred: 'd2', store: 'kitchen', 'f-olga': false }],
  ['d2 lab-cw no olga (default + untick)', { cred: 'd2', store: 'lab-cw', 'f-olga': false }],
  ['exp1 admin d1 kitchen no Admin', { cred: 'd1', store: 'kitchen', 'f-olga': true, 'f-admin': true }],
  ['exp1 admin d1 kitchen with Admin', { cred: 'd1', store: 'kitchen', 'f-olga': true, 'f-admin': true, 'f-d1admin': true }],
  ['admin d2 lab-cw d1 with Admin', { cred: 'd2', store: 'lab-cw', 'f-olga': true, 'f-admin': true, 'f-d1admin': true }],
  ['admin session kitchen (empty chain)', { cred: 'session', store: 'kitchen', 'f-olga': false, 'f-admin': true }],
  ['exp3 d2 lab-cw d1 revoked', { cred: 'd2', store: 'lab-cw', 'f-olga': true, 'f-d1rev': true }],
  ['d1 lab-cw', { cred: 'd1', store: 'lab-cw', 'f-olga': true }],
];
for (const [name, st] of cases) {
  const r = runWith(st);
  console.log('== ' + name + ' -> ' + r.level);
  r.lines.forEach((l, i) => console.log('  ' + (i + 1) + '. ' + l));
}
