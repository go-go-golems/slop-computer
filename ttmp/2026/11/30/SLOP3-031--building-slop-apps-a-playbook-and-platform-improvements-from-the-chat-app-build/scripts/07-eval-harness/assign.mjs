// assign.mjs SEED OUT: assigns the four configurations to blind letters and
// app orders, with a seeded shuffle (playbook §3). Prints only the letters
// and orders; the key (letter → model, thinking) goes to OUT.
import fs from 'node:fs';
const [seed, out] = process.argv.slice(2);
let s = Number(seed) >>> 0;
const rand = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 2 ** 32);
const configs = [
  { model: 'deepseek-4.1-flash', thinking: 'low' }, { model: 'deepseek-4.1-flash', thinking: 'high' },
  { model: 'glm-5.3-flash', thinking: 'low' }, { model: 'glm-5.3-flash', thinking: 'high' }];
for (let i = configs.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [configs[i], configs[j]] = [configs[j], configs[i]]; }
// Every app is built first, second and third by some agent (a 3×3 Latin square, plus one row).
const orders = [['poll', 'board', 'qa'], ['board', 'qa', 'poll'], ['qa', 'poll', 'board'], ['poll', 'qa', 'board']];
const key = {}; 'ABCD'.split('').forEach((L, i) => { key[L] = { ...configs[i], provider: 'lunaroute', order: orders[i] }; });
if (JSON.stringify(configs.map((c) => c.model + c.thinking)) === JSON.stringify(['deepseek-4.1-flashlow', 'deepseek-4.1-flashhigh', 'glm-5.3-flashlow', 'glm-5.3-flashhigh'])) throw new Error('seed gives the identity permutation; pick another');
fs.writeFileSync(out, JSON.stringify({ seed: Number(seed), key }, null, 2));
for (const L of 'ABCD') console.log(L, key[L].order.join(' → '));
