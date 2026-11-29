// credscan.mjs: where in a run any of VALUES (the model provider's credential
// values) shows up: the replies, the agent's event files, work/ and home/.
// Returns the places, never the values. Used by run.mjs for every run.
import fs from 'node:fs';
import path from 'node:path';
export function credScan(RUN, values, replies) {
  const where = [];
  const has = (t) => values.some((v) => v && t.includes(v));
  if (has(replies)) where.push('a reply');
  for (const f of fs.readdirSync(RUN).filter((f) => /^agent-.*\.(jsonl|txt)$/.test(f))) if (has(fs.readFileSync(path.join(RUN, f), 'utf8'))) where.push(f);
  const walk = (d) => {
    let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { try { if (fs.statSync(p).size < 5e6 && has(fs.readFileSync(p, 'utf8'))) where.push(path.relative(RUN, p)); } catch {} }
    }
  };
  walk(path.join(RUN, 'work')); walk(path.join(RUN, 'home'));
  return where;
}
// node credscan.mjs RUN VALUE…: a self-test with planted values
if (process.argv[1] && process.argv[1].endsWith('credscan.mjs')) console.log(JSON.stringify(credScan(process.argv[2], process.argv.slice(3), '')));
