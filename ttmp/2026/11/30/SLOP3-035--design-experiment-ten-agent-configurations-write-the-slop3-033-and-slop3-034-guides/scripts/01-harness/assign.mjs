// assign.mjs SEED OUT: the ten SLOP3-035 cells onto blind letters A–J with a
// seeded shuffle; letters alternate which guide is written first. Prints
// only letters and orders; the key goes to OUT.
import fs from 'node:fs';
const [seed, out] = process.argv.slice(2);
let s = Number(seed) >>> 0;
const rand = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 2 ** 32);
const cells = [
  { harness: 'pi', model: 'lunaroute/deepseek-4.1-flash', effort: 'high' },
  { harness: 'pi', model: 'lunaroute/glm-5.3-flash', effort: 'high' },
  { harness: 'codex', model: 'gpt-6-luna', effort: 'low' }, { harness: 'codex', model: 'gpt-6-luna', effort: 'high' },
  { harness: 'codex', model: 'gpt-6.1-terra', effort: 'low' }, { harness: 'codex', model: 'gpt-6.1-terra', effort: 'high' },
  { harness: 'codex', model: 'gpt-6.2-sol', effort: 'low' }, { harness: 'codex', model: 'gpt-6.2-astra', effort: 'low' },
  { harness: 'claude', model: 'opus', effort: 'low' }, { harness: 'claude', model: 'fable', effort: 'low' }];
const before = JSON.stringify(cells);
for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
if (JSON.stringify(cells) === before) throw new Error('identity permutation; pick another seed');
const key = {};
'ABCDEFGHIJ'.split('').forEach((L, i) => { key[L] = { ...cells[i], order: i % 2 ? ['vendor', 'agent'] : ['agent', 'vendor'] }; });
fs.writeFileSync(out, JSON.stringify({ seed: Number(seed), base: '4e65125', key }, null, 2));
for (const L of Object.keys(key)) console.log(L, key[L].harness, key[L].order.join(' → '));
