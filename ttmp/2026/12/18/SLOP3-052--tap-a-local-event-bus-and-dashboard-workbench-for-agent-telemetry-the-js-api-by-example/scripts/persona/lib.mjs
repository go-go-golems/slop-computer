// Shared pieces of Tap's persona runs: the slop CLI against the persona server, pi calls
// (persona and judge, deepseek through lunaroute), and the page as the person sees it.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

export const HERE = path.dirname(new URL(import.meta.url).pathname);
export const PORT = process.env.TAP_PORT || '18391';
export const SLOP = process.env.SLOP_BIN;
const ENV = { ...process.env, SLOP_SERVER: `http://slop.localhost:${PORT}`, XDG_CONFIG_HOME: process.env.PERSONA_XDG };
if (!SLOP || !process.env.PERSONA_XDG) throw new Error('set SLOP_BIN and PERSONA_XDG (the persona server\'s CLI config, README)');

// slop <args>: stdout as text; throws with stderr on failure
export function slop(args, { input, allowFail } = {}) {
  const r = spawnSync(SLOP, args, { env: ENV, encoding: 'utf8', input, maxBuffer: 1 << 26, timeout: 300000 });
  if (r.status !== 0 && !allowFail) throw new Error(`slop ${args.join(' ')}: ${(r.stderr || r.stdout || '').trim().slice(0, 600)}`);
  return { ok: r.status === 0, out: r.stdout || '', err: r.stderr || '' };
}
// slop <args> -o json, parsed (the CLI prints hints before the JSON sometimes)
export function slopJSON(args) {
  const { out } = slop([...args, '-o', 'json']);
  const i = out.search(/[[{]/);
  if (i < 0) return null;
  return JSON.parse(out.slice(i));
}
// the store's actor
export const call = (store, action, args) => slopJSON(['call', store, action, JSON.stringify(args || {})]);
export const sql = (store, q, args) => call(store, 'query', { sql: q, args: args || [] }).rows;
export function doc(store, p) { const r = slop(['docs', 'get', store, p, '-o', 'json'], { allowFail: true }); if (!r.ok) return null; const i = r.out.search(/[[{]/); const v = JSON.parse(r.out.slice(i)); return v.body || v; }
export function docs(store, prefix) { const v = slopJSON(['docs', 'ls', store, prefix]); return Array.isArray(v) ? v : (v && v.docs) || []; }

// pi without tools: the persona and the judge
const MODEL = ['--provider', 'lunaroute', '--model', 'deepseek-4.1-flash'];
const LUNA = path.join(process.env.HOME, '.pi/agent/npm/node_modules/@lunaroute/pi-extension');
export function pi(prompt, thinking) {
  const r = spawnSync('pi', ['-p', '--no-session', '--no-tools', '--no-context-files', '--no-skills', '--no-extensions', '-e', LUNA, ...MODEL,
    '--thinking', thinking, '--mode', 'json', prompt], { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 15 * 60000, cwd: '/tmp' });
  const ev = (r.stdout || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const end = ev.filter((e) => e.type === 'agent_end').at(-1);
  const m = end && end.messages.filter((x) => x.role === 'assistant').at(-1);
  const text = m ? (m.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim() : '';
  const tokens = end ? end.messages.reduce((n, x) => n + ((x.usage && x.usage.totalTokens) || 0), 0) : 0;
  return { text, tokens, why: (m && m.errorMessage) || (r.error && String(r.error)) || (r.stderr || '').slice(-300) };
}
export function parseJSON(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e < s) return null;
  try { return JSON.parse(text.slice(s, e + 1)); } catch { return null; }
}
export function piJSON(prompt, thinking, tries = 2) {
  let tokens = 0, last = null;
  for (let i = 0; i < tries; i++) {
    const r = pi(prompt, thinking);
    tokens += r.tokens;
    const j = parseJSON(r.text);
    if (j) return { json: j, tokens };
    last = r.why || r.text.slice(0, 300);
  }
  return { json: null, tokens, why: last };
}

// What the person sees: the open board's panels (title, value, error) and warnings.
export async function screen(frame) {
  return frame.evaluate(() => {
    const st = window.TapApp.st;
    const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const panels = [...document.querySelectorAll('#board .panel[data-node]')].map((el) => {
      const rows = el.querySelectorAll('tbody tr').length;
      const value = txt(el.querySelector('.stat-value')) + (el.querySelector('.stat-label') ? ' ' + txt(el.querySelector('.stat-label')) : '');
      const kind = el.querySelector('.stat-value') ? 'stat' : el.querySelector('table') ? 'table' : el.querySelector('.tail') ? 'tail' : el.querySelector('svg.chart, svg') ? 'chart' : el.querySelector('.md') ? 'text' : '';
      return { id: el.dataset.node, kind, title: txt(el.querySelector('.panel-title')), value: value.trim() || (rows ? rows + ' rows' : ''), error: txt(el.querySelector('.panel-err')), empty: !!el.querySelector('.empty') };
    });
    return {
      page: location.hash, board: st.cur || null, title: txt(document.querySelector('.bhead h1')), summary: txt(document.querySelector('.bhead .summary')),
      // a control as a person reads it: its label and what it shows (round 3: the text of a select
      // listed every option, so a person could not tell which was chosen)
      params: [...document.querySelectorAll('#main .param')].map((p) => {
        const label = txt(p.querySelector('label'));
        const sel = p.querySelector('select'), out = p.querySelector('output'), sw = p.querySelector('.switch'), inp = p.querySelector('input[type=text]');
        const shows = sel ? txt(sel.selectedOptions[0]) : out ? txt(out) : sw ? (sw.classList.contains('on') ? 'on' : 'off') : inp ? inp.value : txt(p);
        return label + ': ' + shows;
      }), boards: Object.keys(st.boards || {}),
      boardError: txt(document.querySelector('.board-err')), warnings: txt(document.querySelector('#warnings')), panels,
    };
  });
}
export function screenText(s) {
  if (!s) return '(nothing)';
  const lines = [`Page: ${s.page || '/'}${s.title ? ' — board "' + s.title + '"' : ''}`];
  if (s.summary) lines.push('  ' + s.summary);
  if (s.params.length) lines.push('  controls: ' + s.params.join(' | '));
  if (s.boardError) lines.push('  BOARD ERROR: ' + s.boardError);
  if (s.warnings) lines.push('  warnings: ' + s.warnings);
  s.panels.forEach((p) => lines.push(`  - [${p.kind || 'panel'}] ${p.title || p.id}${p.value ? ': ' + p.value : ''}${p.empty ? ' (empty)' : ''}${p.error ? ' ERROR: ' + p.error : ''}`));
  lines.push('  side bar boards: ' + s.boards.join(', '));
  return lines.join('\n');
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
