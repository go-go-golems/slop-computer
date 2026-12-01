// assign.mjs SEED OUT: SLOP3-036's twelve sessions on blind letters A–L.
// Cells: arm (before: eval/slop3-036-before, the SLOP3-032 base; after:
// eval/slop3-036-after, the same plus the doc fixes and AGENTS.md) × model
// (deepseek-4.1-flash, glm-5.3-flash, both at low thinking) × app order (the
// three rotations of SLOP3-032's Latin square). Paired: each order runs once
// per arm and model. Prints only letter → order; the key goes to OUT.
import fs from 'node:fs';
const [seed, out] = process.argv.slice(2);
let s = Number(seed) >>> 0;
const rand = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 2 ** 32);
const orders = [['poll', 'board', 'qa'], ['board', 'qa', 'poll'], ['qa', 'poll', 'board']];
const cells = [];
for (const arm of ['before', 'after']) for (const model of ['deepseek-4.1-flash', 'glm-5.3-flash']) for (const order of orders)
  cells.push({ arm, base: `eval/slop3-036-${arm}`, model, thinking: 'low', provider: 'lunaroute', order });
for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
const key = {}; 'ABCDEFGHIJKL'.split('').forEach((L, i) => { key[L] = cells[i]; });
fs.writeFileSync(out, JSON.stringify({ seed: Number(seed), key }, null, 2));
for (const L of Object.keys(key)) console.log(L, key[L].order.join(' → '));
