#!/usr/bin/env node
// launch.mjs LETTER [--from N] [--dry] [--extra N NAME FILE [--minutes M]]:
// runs one agent's turns (SLOP3-032; SLOP3-036 with EXP=slop3-036). --extra runs one more turn N in the same
// session with FILE's text as the message (turn 4, the self-diagnosis),
// logged as turn-N-NAME.jsonl, with a limit of M minutes (default 150).
//
// Needs in the environment: AGENT_DIR (lunaroute-only pi dir: auth.json,
// models-store.json, settings.json; never mounted in a box), RUNS (the runs
// root), CLONES (the clones root: CLONES/slop3-032-LETTER is the agent's
// clone), KEY (the config key JSON), BRIEFS (the briefs dir), plus box.sh's
// GOCACHE_DIR GOMOD_DIR PW_MODULES PW_BROWSERS DOCMGR_BIN. Optional: EXP (default
// slop3-032; the clone is CLONES/EXP-LETTER, and system.md.tmpl's @EXP@ is EXP
// in capitals) and, when the key gives the letter an `arm`, RUNS/bin/ARM/slop is
// mounted in the box as /opt/bin/slop (SLOP3-036).
//
// One pi session per agent (--session-id run), one turn per app, in the
// key's order. Each turn's JSON events go to RUN/turn-N-APP.jsonl, stderr to
// .stderr.txt; RUN/status.json records start, end, exit and commits per turn.
// The model credential never enters the box: the box's pi config has a dummy
// key and points at net.mjs's socket, which adds the real one (SLOP3-027).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const L = args[0];
const from = args.includes('--from') ? Number(args[args.indexOf('--from') + 1]) : 1;
const dry = args.includes('--dry');
const xi = args.indexOf('--extra');
const extra = xi > 0 ? { n: Number(args[xi + 1]), app: args[xi + 2], msg: fs.readFileSync(args[xi + 3], 'utf8').trim() } : null;
const minutes = args.includes('--minutes') ? Number(args[args.indexOf('--minutes') + 1]) : 150;
const HERE = path.dirname(new URL(import.meta.url).pathname);
const need = (k) => { if (!process.env[k]) throw new Error(`set ${k}`); return process.env[k]; };
const AGENT_DIR = need('AGENT_DIR'), RUNS = need('RUNS'), CLONES = need('CLONES'), BRIEFS = need('BRIEFS');
const KEY = JSON.parse(fs.readFileSync(need('KEY'), 'utf8')).key[L];
if (!KEY) throw new Error(`no key for ${L}`);
const EXP = process.env.EXP || 'slop3-032';
if (KEY.arm) process.env.SLOP_BIN = path.join(RUNS, 'bin', KEY.arm, 'slop');
const RUN = path.join(RUNS, L), HOME = path.join(RUN, 'home'), NET = path.join(RUN, 'net'), WORK = path.join(CLONES, `${EXP}-${L}`);
for (const d of [HOME, NET]) fs.mkdirSync(d, { recursive: true });
const statusFile = path.join(RUN, 'status.json');
const status = fs.existsSync(statusFile) ? JSON.parse(fs.readFileSync(statusFile, 'utf8')) : { letter: L, turns: [] };
const save = () => fs.writeFileSync(statusFile, JSON.stringify(status, null, 2));
const log = (...a) => console.error(`[${L}]`, new Date().toISOString(), ...a);

// The box's pi config: a dummy key, the provider at net.mjs's plain-HTTP socket.
const REAL = JSON.parse(fs.readFileSync(path.join(AGENT_DIR, 'auth.json'), 'utf8'));
const LLM_KEY = (REAL.lunaroute || {}).access || '';
if (!LLM_KEY) throw new Error('AGENT_DIR/auth.json has no lunaroute key');
const CRED = (() => { const v = new Set(); const w = (o) => { if (o && typeof o === 'object') Object.values(o).forEach(w); else if (typeof o === 'string' && o.length >= 12) v.add(o); }; w(REAL); return [...v]; })();
const piDir = path.join(HOME, '.pi/agent');
fs.mkdirSync(piDir, { recursive: true, mode: 0o700 });
fs.writeFileSync(path.join(piDir, 'auth.json'), JSON.stringify({ lunaroute: { type: (REAL.lunaroute || {}).type || 'oauth', access: 'no-key-in-this-box', refresh: '', expires: 4102444800000 } }, null, 2));
fs.writeFileSync(path.join(piDir, 'models-store.json'), fs.readFileSync(path.join(AGENT_DIR, 'models-store.json'), 'utf8').replaceAll('https://gw.lunaroute.com/v1', 'http://127.0.0.1:3129/gw/v1'));
fs.writeFileSync(path.join(piDir, 'settings.json'), JSON.stringify({ defaultProvider: 'lunaroute', defaultModel: KEY.model, quietStartup: true }));
// The diary and docmgr skills, copied (not mounted) into the box's pi dir.
for (const sk of ['diary', 'docmgr']) fs.cpSync(path.join(process.env.HOME, '.pi/agent/skills', sk), path.join(piDir, 'skills', sk), { recursive: true });
fs.writeFileSync(path.join(HOME, '.gitconfig'), `[user]\n\tname = ${EXP.toUpperCase()} agent ${L}\n\temail = agent-${L.toLowerCase()}@${EXP}.invalid\n[safe]\n\tdirectory = *\n[init]\n\tdefaultBranch = main\n`);
fs.writeFileSync(path.join(HOME, 'system.md'), fs.readFileSync(path.join(BRIEFS, 'system.md.tmpl'), 'utf8').replaceAll('@LETTER@', L).replaceAll('@EXP@', EXP.toUpperCase()));
const LLM_ENV = ['LUNAROUTE_ROUTING_URL=http://127.0.0.1:3129/gw/v1', 'LUNAROUTE_API_URL=http://127.0.0.1:3129/api', 'LUNAROUTE_MCP_URL=http://127.0.0.1:3129/mcp/mcp',
  'LUNAROUTE_USAGE_INSIGHTS=off', 'LUNAROUTE_WEB_TOOLS=off', 'LUNAROUTE_IMAGE_TOOLS=off', 'LUNAROUTE_CONVERT_TOOLS=off'];

// net.mjs: this agent's model forwarder and refusing proxy.
fs.rmSync(path.join(NET, 'ready'), { force: true });
const netp = spawn(process.execPath, [path.join(HERE, 'net.mjs'), NET, '1'], { env: { ...process.env, LLM_KEY }, stdio: ['ignore', 'ignore', fs.openSync(path.join(RUN, 'net.stderr.txt'), 'a')] });
for (let i = 0; i < 100 && !fs.existsSync(path.join(NET, 'ready')); i++) spawnSync('sleep', ['0.1']);
if (!fs.existsSync(path.join(NET, 'ready'))) throw new Error('net.mjs did not start');
const stop = () => { try { netp.kill(); } catch {} };
process.on('exit', stop);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop(); process.exit(130); });

const git = (...a) => spawnSync('git', ['-C', WORK, ...a], { encoding: 'utf8' }).stdout.trim();
const base = git('rev-parse', 'eval-base');
const box = (msg) => ['bash', [path.join(HERE, 'box.sh'), WORK, HOME, NET, ...LLM_ENV, '--',
  'pi', '-p', '--mode', 'json', '--session-dir', '/home/agent/.pi/sessions', '--session-id', 'run',
  '--no-extensions', '--no-mcp', '-e', '/opt/pinpm/node_modules/@lunaroute/pi-extension',
  // Built-in tools only: the lunaroute extension's fetch tool runs outside the box.
  '--tools', 'read,bash,edit,write',
  '--provider', 'lunaroute', '--model', KEY.model, '--thinking', KEY.thinking,
  '--append-system-prompt', '/home/agent/system.md', msg]];

if (dry) {
  const [c, a] = box(process.env.DRY_MSG || 'Reply with one line: the names of the skills available to you, and nothing else. Do not run any tools.');
  const r = spawnSync(c, a, { encoding: 'utf8', timeout: 5 * 60000 });
  fs.writeFileSync(path.join(RUN, 'dry.jsonl'), r.stdout || ''); fs.writeFileSync(path.join(RUN, 'dry.stderr.txt'), r.stderr || '');
  log('dry exit', r.status); stop(); process.exit(r.status || 0);
}

const tmpl = fs.readFileSync(path.join(BRIEFS, 'turn.md.tmpl'), 'utf8');
const plan = extra ? [extra] : KEY.order.map((app, i) => ({ n: i + 1, app })).filter((x) => x.n >= from);
for (const { n, app, msg: given } of plan) {
  const msg = given || tmpl.replace('@N@', String(n)).replace('@BRIEF@', fs.readFileSync(path.join(BRIEFS, `${app}.md`), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '').trim());
  const out = path.join(RUN, `turn-${n}-${app}.jsonl`);
  const t = { n, app, start: new Date().toISOString() };
  status.turns = status.turns.filter((x) => x.n !== n).concat([t]); save();
  log(`turn ${n} (${app}) starts`);
  const [c, a] = box(msg);
  const r = await new Promise((ok) => {
    const p = spawn(c, a, { stdio: ['ignore', fs.openSync(out, 'w'), fs.openSync(out.replace(/\.jsonl$/, '.stderr.txt'), 'w')] });
    // 150 minutes a turn: these models took 43–77 minutes for one stage in IRWB-019.
    // bwrap did not exit on SIGTERM (agent B's turn 3 ran five hours past the
    // limit); SIGKILL ten seconds later ends bwrap, and --die-with-parent
    // ends everything inside the box with it.
    const timer = setTimeout(() => { t.timedOut = true; p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 10000); }, minutes * 60000);
    p.on('exit', (code, sig) => { clearTimeout(timer); ok({ code, sig }); });
  });
  Object.assign(t, { end: new Date().toISOString(), exit: r.code, signal: r.sig, commits: git('rev-list', '--count', `${base}..HEAD`), dirty: git('status', '--porcelain').split('\n').filter(Boolean).length });
  save();
  log(`turn ${n} (${app}) ended: exit ${r.code}${t.timedOut ? ' (timed out)' : ''}, ${t.commits} commits since base, ${t.dirty} uncommitted paths`);
}
// Credential scan: where any real credential value appears (never the value).
const where = [];
const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of es) { const p = path.join(d, e.name); if (e.name === '.git' || e.name === 'gocache') continue;
    if (e.isDirectory()) walk(p); else { try { if (fs.statSync(p).size < 5e6) { const s = fs.readFileSync(p, 'utf8'); if (CRED.some((v) => s.includes(v))) where.push(path.relative(RUNS, p)); } } catch {} } } };
walk(RUN); walk(WORK);
status.credscan = where.length ? where : 'clean'; status.done = new Date().toISOString(); save();
log('done; credential scan:', where.length ? `FOUND in ${where.length} files` : 'clean');
stop();
