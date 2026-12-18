// Generates the SVG wireframes of SLOP3-052's examples into ../examples/NN-name.svg.
// Run: node scripts/01-wireframes.mjs   (from the ticket folder or anywhere)
// One small kit (boxes, panels, charts, tables, controls, callouts) so every wireframe
// shares one look. Colours come from CSS variables with fallbacks, so the files read
// on their own and follow the artifact's light and dark themes when inlined.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples');
mkdirSync(OUT, { recursive: true });

// Colours: literal in the files (any SVG viewer renders them); the artifact build swaps in
// STYLE_PAGE, the same rules on CSS variables, so the inlined copies follow light and dark.
const C_FILE = { p: '#ffffff', i: '#06222e', m: '#5d7682', a: '#ff2e7e', n: '#eef7fa', l: '#b9d3dc', g: '#dff1f7' };
const C_PAGE = { p: 'var(--wf-paper)', i: 'var(--wf-ink)', m: 'var(--wf-muted)', a: 'var(--wf-accent)', n: 'var(--wf-tint)', l: 'var(--wf-line)', g: 'var(--wf-ground)' };
const styleFor = (c) => `.wf{font-family:Inter,system-ui,sans-serif}.wf text{white-space:pre;font-variant-ligatures:none;font-feature-settings:'calt' 0,'liga' 0}
.wf .bg{fill:${c.g}}.wf .bx{fill:${c.p};stroke:${c.i};stroke-width:1.5}.wf .pn{fill:${c.p};stroke:${c.l};stroke-width:1}
.wf .hd{fill:${c.n}}.wf .fl{fill:${c.n}}.wf .t{fill:${c.i};font-size:13px}.wf .ts{fill:${c.m};font-size:11px}
.wf .tb{fill:${c.i};font-size:14px;font-weight:600}.wf .th{fill:${c.i};font-size:16px;font-weight:600}.wf .tx{fill:${c.i};font-size:30px;font-weight:600}.wf .txa{fill:${c.a};font-size:30px;font-weight:600}
.wf .tm{fill:${c.i};font:12px 'JetBrains Mono',ui-monospace,monospace}.wf .tma{fill:${c.a};font:12px 'JetBrains Mono',ui-monospace,monospace}
.wf .tmm{fill:${c.m};font:12px 'JetBrains Mono',ui-monospace,monospace}.wf .ta{fill:${c.a};font-size:12px;font-weight:600}
.wf .ln{fill:none;stroke:${c.i};stroke-width:2}.wf .la{fill:none;stroke:${c.a};stroke-width:2}.wf .lm{fill:none;stroke:${c.m};stroke-width:1.2}
.wf .ax{stroke:${c.l};stroke-width:1}.wf .br{fill:${c.i};opacity:.78}.wf .ba{fill:${c.a}}.wf .ac{fill:${c.a}}.wf .mk{fill:${c.m}}.wf .mka{fill:${c.a}}
.wf .hl{fill:${c.a};opacity:.14}.wf .term{fill:#06222e}.wf .tt{fill:#dff1f7;font:12px 'JetBrains Mono',ui-monospace,monospace}
.wf .tta{fill:#ff6fa5;font:12px 'JetBrains Mono',ui-monospace,monospace}.wf .dsh{stroke-dasharray:5 4}.wf .dot{stroke-dasharray:2 4}.wf .sh{fill:${c.i};opacity:.08}
.wf .ar{fill:none;stroke:${c.m};stroke-width:1.5}.wf .ara{fill:none;stroke:${c.a};stroke-width:1.8}.wf .hot{stroke:${c.a};stroke-width:2}
.wf .cot{fill:#fff;font-size:12px;font-weight:700}.wf .bt{fill:${c.i}}.wf .btt{fill:${c.p};font-size:12px;font-weight:600}
.wf .ghost{fill:none;stroke:${c.a};stroke-width:1.8;stroke-dasharray:6 4}
.wf .tm,.wf .tma,.wf .tmm,.wf .tt,.wf .tta{font-variant-ligatures:none;font-feature-settings:'calt' 0,'liga' 0}`;
export const STYLE = styleFor(C_FILE);
export const STYLE_PAGE = styleFor(C_PAGE);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const T = (x, y, s, c = 't', a = '') => `<text x="${x}" y="${y}" class="${c}"${a ? ' ' + a : ''}>${esc(s)}</text>`;
const R = (x, y, w, h, c = 'pn', rx = 6) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" class="${c}"/>`;
const L = (x1, y1, x2, y2, c = 'ax') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${c}"/>`;
const P = (pts, c = 'ln') => `<polyline points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" class="${c}"/>`;
const mk = (c) => ` marker-end="url(#${c === 'ara' ? 'arra' : 'arr'})"`;
const arrow = (x1, y1, x2, y2, c = 'ar') => `<path d="M${x1},${y1} L${x2},${y2}" class="${c}"${mk(c)}/>`;
const curve = (x1, y1, x2, y2, c = 'ar') => `<path d="M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}" class="${c}"${mk(c)}/>`;

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const series = (n, base, amp, drift = 0, s = 7) => { seed = s; let v = base; return Array.from({ length: n }, (_, i) => (v = Math.max(1, base + drift * i + (rnd() - 0.5) * amp + (v - base) * 0.4))); };

function svg(w, h, label, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" class="wf" xml:space="preserve" role="img" aria-label="${esc(label)}">
<style>${STYLE}</style>
<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="mk"/></marker>
<marker id="arra" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="mka"/></marker></defs>
<rect width="${w}" height="${h}" class="bg"/>
${body}
</svg>
`;
}

// a window with a title bar
const win = (x, y, w, h, title, sub = '') => R(x + 3, y + 4, w, h, 'sh', 10) + R(x, y, w, h, 'bx', 10) + `<path d="M${x + 1},${y + 30} h${w - 2}" class="ax"/>` +
  `<circle cx="${x + 16}" cy="${y + 15}" r="4" class="fl"/><circle cx="${x + 30}" cy="${y + 15}" r="4" class="fl"/>` + T(x + 46, y + 20, title, 'tb') + (sub ? T(x + w - 12, y + 20, sub, 'ts', 'text-anchor="end"') : '');
const panel = (x, y, w, h, title, id = '') => R(x, y, w, h, 'pn') + (title ? T(x + 10, y + 18, title, 'tb') : '') + (id ? T(x + w - 8, y + 18, '#' + id, 'ts', 'text-anchor="end"') : '');
const callout = (n, x, y) => `<circle cx="${x}" cy="${y}" r="10" class="ac"/>` + T(x, y + 4, String(n), 'cot', 'text-anchor="middle"');
const note = (x, y, lines, c = 'ta') => lines.map((l, i) => T(x, y + i * 15, l, c)).join('');
const code = (x, y, w, lines, c = 'fl') => R(x, y, w, lines.length * 17 + 14, c, 6) + lines.map((l, i) => {
  const hot = l.startsWith('!'); return T(x + 10, y + 20 + i * 17, hot ? l.slice(1) : l, hot ? 'tma' : 'tm');
}).join('');
const term = (x, y, w, lines) => R(x, y, w, lines.length * 17 + 30, 'term', 8) + `<circle cx="${x + 14}" cy="${y + 12}" r="3.5" fill="#ff6fa5"/><circle cx="${x + 26}" cy="${y + 12}" r="3.5" fill="#5d7682"/>` +
  lines.map((l, i) => { const hot = l.startsWith('!'); return T(x + 12, y + 36 + i * 17, hot ? l.slice(1) : l, hot ? 'tta' : 'tt'); }).join('');
const stat = (x, y, w, h, label, value, sub = '', hot = false) => R(x, y, w, h, 'pn') + T(x + 12, y + 22, label, 'ts') + T(x + 12, y + 56, value, hot ? 'txa' : 'tx') + (sub ? T(x + 12, y + h - 12, sub, hot ? 'ta' : 'ts') : '');
const card = (x, y, w, title, lines) => { const h = 34 + lines.length * 16; return R(x + 3, y + 5, w, h, 'sh', 8) + R(x, y, w, h, 'bx', 8) + T(x + 12, y + 22, title, 'tb') + lines.map((l, i) => { const hot = l.startsWith('!'); return T(x + 12, y + 42 + i * 16, hot ? l.slice(1) : l, hot ? 'ta' : 't'); }).join(''); };
const button = (x, y, w, label, ghost = false) => ghost ? R(x, y, w, 26, 'pn', 13) + T(x + w / 2, y + 17, label, 't', 'text-anchor="middle"') : R(x, y, w, 26, 'bt', 13) + T(x + w / 2, y + 17, label, 'btt', 'text-anchor="middle"');

function chart(x, y, w, h, lines, opts = {}) {
  const max = opts.max ?? Math.max(...lines.flatMap((l) => l.v)) * 1.1, n = lines[0].v.length;
  let s = L(x, y + h, x + w, y + h) + L(x, y, x, y + h);
  for (let k = 1; k <= 3; k++) s += L(x, y + h - (h * k) / 4, x + w, y + h - (h * k) / 4, 'ax dot');
  if (opts.band) { const [a, b] = opts.band; s += `<rect x="${x}" y="${y + h - (h * b) / max}" width="${w}" height="${(h * (b - a)) / max}" class="hl"/>`; }
  if (opts.thr != null) { const ty = y + h - (h * opts.thr) / max; s += L(x, ty, x + w, ty, 'la dsh') + T(x + w - 4, ty - 5, opts.thrLabel || '', 'ta', 'text-anchor="end"'); }
  for (const l of lines) {
    const pts = l.v.map((v, i) => [x + (w * i) / (n - 1), y + h - (h * v) / max]);
    s += P(pts, l.c || 'ln');
    if (l.label) { const [lx, ly] = pts[pts.length - 1]; s += T(lx - 4, ly - 8, l.label, l.c === 'la' ? 'ta' : 'ts', 'text-anchor="end"'); }
  }
  for (const m of opts.marks || []) { const mx = x + (w * m) / (n - 1); s += `<path d="M${mx - 6},${y + 4} h12 l-6,9 z" class="ac"/>` + L(mx, y + 13, mx, y + h, 'la dsh'); }
  (opts.xl || []).forEach((t, i, a) => { s += T(x + (w * i) / (a.length - 1), y + h + 15, t, 'ts', `text-anchor="${i === 0 ? 'start' : i === a.length - 1 ? 'end' : 'middle'}"`); });
  if (opts.unit) s += T(x + 4, y + 12, opts.unit, 'ts');
  return s;
}
function bars(x, y, w, h, vals, labels, hot = -1) {
  const max = Math.max(...vals) * 1.1, bw = w / vals.length;
  return L(x, y + h, x + w, y + h) + vals.map((v, i) => R(x + i * bw + 4, y + h - (h * v) / max, bw - 8, (h * v) / max, i === hot ? 'ba' : 'br', 2) +
    T(x + i * bw + bw / 2, y + h + 15, labels[i], 'ts', 'text-anchor="middle"')).join('');
}
function table(x, y, w, cols, rows, opts = {}) {
  const rh = opts.rh || 22; let s = R(x, y, w, rh, 'hd', 4); let cx = x + 8; const cw = opts.cw || cols.map(() => (w - 16) / cols.length);
  cols.forEach((c, i) => { s += T(cx, y + 15, c, 'ts'); cx += cw[i]; });
  rows.forEach((r, j) => {
    const ry = y + rh * (j + 1); if ((opts.hot || []).includes(j)) s += R(x, ry, w, rh, 'hl', 0);
    s += L(x, ry + rh, x + w, ry + rh); cx = x + 8;
    r.forEach((v, i) => { s += T(cx, ry + 15, v, (opts.hot || []).includes(j) && i === (opts.hotCol ?? -1) ? 'ta' : opts.mono ? 'tm' : 't'); cx += cw[i]; });
  });
  return s;
}
const slider = (x, y, w, label, f, val) => T(x, y, label, 'ts') + L(x, y + 14, x + w, y + 14, 'lm') + `<path d="M${x},${y + 14} H${x + w * f}" class="la"/><circle cx="${x + w * f}" cy="${y + 14}" r="7" class="bx"/>` + T(x + w + 8, y + 18, val, 't');
const select = (x, y, w, label, val) => T(x, y, label, 'ts') + R(x, y + 5, w, 24, 'pn', 5) + T(x + 8, y + 22, val, 't') + T(x + w - 14, y + 22, '▾', 'ts');
const toggle = (x, y, label, on) => R(x, y + 4, 34, 18, on ? 'ba' : 'fl', 9) + `<circle cx="${on ? x + 25 : x + 9}" cy="${y + 13}" r="6" class="bx"/>` + T(x + 42, y + 18, label, 't');
const sparkTile = (x, y, w, h, label, v, hot) => R(x, y, w, h, 'pn') + T(x + 8, y + 16, label, 'ts') + chart(x + 8, y + 24, w - 16, h - 34, [{ v, c: hot ? 'la' : 'ln' }]);
function timeline(x, y, w, lanes, spans, opts = {}) {
  const lh = opts.lh || 26; let s = '';
  lanes.forEach((ln, i) => { s += T(x, y + i * lh + 17, ln, 'ts') + L(x + 44, y + i * lh + lh, x + w, y + i * lh + lh); });
  for (const [lane, a, b, hot, lab] of spans) {
    const sx = x + 44 + (w - 44) * a, sw = Math.max(3, (w - 44) * (b - a));
    s += R(sx, y + lane * lh + 6, sw, lh - 12, hot ? 'ba' : 'br', 3) + (lab ? T(sx + sw + 4, y + lane * lh + 17, lab, hot ? 'ta' : 'ts') : '');
  }
  (opts.xl || []).forEach((t, i, a) => { s += T(x + 44 + ((w - 44) * i) / (a.length - 1), y + lanes.length * lh + 16, t, 'ts', `text-anchor="${i === 0 ? 'start' : i === a.length - 1 ? 'end' : 'middle'}"`); });
  return s;
}
const node = (x, y, w, label, kind, hot = false) => R(x, y, w, 30, hot ? 'bx hot' : 'bx', 15) + T(x + 12, y + 19, kind, hot ? 'ta' : 'ts') + T(x + 18 + kind.length * (hot ? 7.4 : 6.6), y + 19, label, 't');
const tailRows = (x, y, w, rows, hot = 0) => rows.map((r, i) => (i === hot ? R(x, y + i * 21, w, 21, 'hl', 0) : '') + T(x + 6, y + i * 21 + 15, r[0], 'tmm') + T(x + 62, y + i * 21 + 15, r[1], 'tmm') + T(x + 140, y + i * 21 + 15, r[2], 'tm') + T(x + 240, y + i * 21 + 15, r[3], 'tm')).join('');

const W = {};

W['00-overview'] = svg(720, 330, 'Tap at a glance: the OG pushes events into one log; handlers in the actor turn them into derived rows and events; boards query both and update on room ticks; the builder agent reads and edits boards and handlers', [
  term(16, 40, 168, ['$ slop tap k1 push', '  mm.fault {…}', '$ slop tap k1 batch', '!seq 1042']),
  T(16, 28, 'the OG (producer)', 'tb'),
  arrow(186, 80, 226, 80),
  T(230, 28, 'actor (server)', 'tb'),
  R(230, 40, 236, 250, 'pn', 10),
  R(244, 56, 208, 52, 'bx', 8), T(256, 78, 'events', 'tb'), T(256, 96, 'seq · ts · run · type · data JSON', 'ts'),
  arrow(348, 110, 348, 132),
  R(244, 134, 208, 52, 'bx hot', 8), T(256, 156, 'handlers', 'tb'), T(256, 174, 'reactor turn, per event (▶)', 'ts'),
  arrow(348, 188, 348, 210), `<path d="M452,160 C492,160 492,86 456,86" class="ar" marker-end="url(#arr)"/>`, T(484, 126, 'emit', 'ts'),
  R(244, 212, 208, 52, 'bx', 8), T(256, 234, 'derived', 'tb'), T(256, 252, 'view · key · data JSON', 'ts'),
  T(244, 282, 'room tick {seq, types, views}', 'ta'),
  arrow(454, 238, 508, 180), arrow(454, 66, 508, 66),
  T(512, 28, 'the page', 'tb'),
  win(512, 40, 192, 160, 'Kernel boot'),
  stat(522, 78, 84, 56, 'Faults', '12k'), R(612, 78, 82, 56, 'pn'), chart(618, 98, 70, 30, [{ v: series(20, 30, 20, 0, 3), c: 'la' }]),
  R(522, 142, 172, 48, 'pn'), bars(530, 150, 156, 28, [5, 6, 5, 8, 6], ['', '', '', '', '']),
  R(512, 212, 192, 80, 'bx', 10), T(524, 234, 'builder agent', 'tb'), T(524, 252, 'run_js with ws:', 'ts'), T(524, 268, 'read, save, plan, mutate', 'ts'),
  arrow(608, 212, 608, 202, 'ara'),
  T(16, 318, 'boards are programs (⚙ built into an IR); the agent edits the same programs, or patches the live board by id', 'ts'),
].join(''));

W['01-push-and-tail'] = svg(720, 330, 'A terminal pushes one event; the Tap page shows it at the top of a live tail', [
  term(16, 24, 300, ['$ slop tap k1 push mm.fault \\', "    '{\"cpu\":3,\"addr\":\"0x7f3a\",", "      \"lat_us\":41}' --run boot-17", '!seq: 1042', 'type: mm.fault', '', '# many: batch every second', "$ slop tap k1 batch \"$(cat buf.json)\""]),
  arrow(320, 110, 372, 110),
  win(376, 24, 328, 284, 'Tap · k1', 'live'),
  panel(388, 64, 304, 232, 'Events', 'tail'),
  T(396, 102, 'seq', 'ts') + T(452, 102, 'time', 'ts') + T(530, 102, 'type', 'ts') + T(630, 102, 'data', 'ts'),
  tailRows(390, 110, 300, [['1042', '14:02:11', 'mm.fault', 'cpu 3'], ['1041', '14:02:11', 'sched.sw', 'pid 12'], ['1040', '14:02:10', 'mm.fault', 'cpu 0'], ['1039', '14:02:10', 'irq.enter', 'irq 11'], ['1038', '14:02:10', 'irq.exit', 'irq 11'], ['1037', '14:02:09', 'boot.phase', 'init'], ['1036', '14:02:09', 'mm.fault', 'cpu 1'], ['1035', '14:02:09', 'mm.fault', 'cpu 3']]),
  callout(1, 346, 94), note(16, 260, ['1  the actor appends a row to events', '    and emits a room tick {seq, types}', '2  open pages re-run what reads mm.fault']), callout(2, 690, 120),
].join(''));

W['02-stat'] = svg(720, 260, 'A stat tile showing a live count, with its doc card open on hover', [
  win(16, 20, 400, 220, 'Tap · k1'),
  stat(36, 66, 170, 110, 'Page faults · boot-17', '12,408', '+38 per second'),
  stat(222, 66, 174, 110, 'Boot phase', 'initcalls', 'since 14:01:52'),
  T(196, 86, 'ⓘ', 'ts'), callout(1, 196, 200),
  card(432, 40, 272, 'Page faults', ['Count of mm.fault events in this run.', 'Pushed by the OG from the QEMU', 'tracepoint hook, one per fault.', '!type mm.fault · 12,408 so far', '!rate 38/s over the last minute']),
  arrow(206, 82, 428, 70),
  note(36, 224, ['1  doc({…}) is static; the last two lines come from doc(ctx => …)'], 'ts'),
].join(''));

W['03-json-fields'] = svg(720, 380, 'A query that reaches into JSON fields, the table it fills, the SQL it compiles to and the error a mistake gets', [
  code(16, 20, 330, ["tap.events('mm.fault')", '  .where(e => e.data.lat_us.gt(100))', '  .select(e => ({', '    cpu: e.data.cpu,', '    addr: e.data.addr,', '    lat: e.data.lat_us }))', '  .latest(50)']),
  win(362, 20, 342, 196, 'slow faults', '50 rows'),
  table(374, 60, 318, ['cpu', 'addr', 'lat'], [['3', '0x7f3a…', '412'], ['0', '0x5521…', '188'], ['3', '0x7f3b…', '1,204'], ['1', '0x6c00…', '131'], ['2', '0x7f3a…', '240'], ['3', '0x7f40…', '102']], { hot: [2], hotCol: 2 }),
  code(16, 172, 330, ["SELECT json_extract(data,'$.cpu') AS cpu,", "  json_extract(data,'$.addr') AS addr,", "  json_extract(data,'$.lat_us') AS lat", "FROM events WHERE type = 'mm.fault'", "  AND json_extract(data,'$.lat_us') > ?", 'ORDER BY seq DESC LIMIT 50   -- [100]']),
  card(362, 232, 342, 'TypeError at build time', ['.where(e => e.data.lat_us > 100)', '!e.data.lat_us is a column while the', '!query is built: compare with .gt(100).', 'For JavaScript on real rows, use', '.filter(r => r.lat > 100) after select.']),
  callout(1, 338, 32), callout(2, 338, 184), callout(3, 696, 244),
].join(''));

W['04-time-series'] = svg(720, 300, 'A line chart of fault latency p50 and p95 per second over five minutes', [
  win(16, 16, 688, 268, 'Fault latency · boot-17', 'last 5m, 1s buckets'),
  chart(64, 70, 600, 170, [{ v: series(60, 40, 18, 0, 3), label: 'p50' }, { v: series(60, 170, 120, 0.6, 11), c: 'la', label: 'p95' }], { unit: 'µs', xl: ['14:00', '14:01', '14:02', '14:03', '14:04', '14:05'] }),
  T(40, 76, '300', 'ts') + T(40, 160, '150', 'ts') + T(48, 244, '0', 'ts'),
].join(''));

W['05-params'] = svg(720, 360, 'A parameter bar with a run select, two sliders and a toggle above a chart with a threshold line, and the DAG edges they create', [
  win(16, 16, 688, 250, 'Fault latency', 'params'),
  select(32, 58, 140, 'run', 'boot-17'), slider(196, 58, 130, 'window', 0.55, '5m'), slider(400, 58, 130, 'threshold', 0.4, '250 µs'), toggle(600, 58, 'only slow', true),
  chart(56, 110, 620, 120, [{ v: series(50, 140, 160, 0.5, 5), label: 'p95' }], { thr: 250, max: 520, thrLabel: 'threshold 250 µs', xl: ['−5m', 'now'] }),
  node(16, 300, 128, 'run', 'param'), node(152, 300, 140, 'window', 'param'), node(300, 300, 150, 'threshold', 'param'),
  node(500, 286, 140, 'lat', 'query', true), node(500, 322, 140, 'lat', 'chart'),
  curve(144, 315, 500, 301, 'ar'), curve(292, 315, 500, 301, 'ar'), curve(450, 315, 500, 301, 'ar'), arrow(570, 316, 570, 322, 'ar'),
  T(660, 306, 'moves', 'ta') + T(660, 320, 're-run', 'ta'),
].join(''));

W['06-dashboard'] = svg(720, 470, 'A full dashboard: title, params bar, three stats, a wide chart, a table and a live tail, each panel labelled with its id', [
  win(16, 14, 688, 442, 'Kernel boot', 'k1 · boot-17 · live'),
  select(32, 54, 120, 'run', 'boot-17'), slider(176, 54, 110, 'window', 0.5, '5m'), slider(350, 54, 110, 'threshold', 0.4, '250 µs'),
  stat(32, 98, 210, 84, 'Faults', '12,408', '#faults'), stat(255, 98, 210, 84, 'p95 latency', '212 µs', '#p95', true), stat(478, 98, 210, 84, 'Phase', 'initcalls', '#phase'),
  panel(32, 194, 656, 130, 'Fault latency', 'lat'), chart(52, 222, 616, 86, [{ v: series(70, 40, 15, 0, 3) }, { v: series(70, 160, 110, 0.4, 9), c: 'la' }], { thr: 250, max: 330 }),
  panel(32, 336, 380, 108, 'Slowest faults', 'slow'), table(40, 362, 364, ['cpu', 'addr', 'lat µs'], [['3', '0x7f3b…', '1,204'], ['3', '0x7f3a…', '412'], ['2', '0x7f3a…', '240']], { rh: 20, hot: [0], hotCol: 2 }),
  panel(424, 336, 264, 108, 'Events', 'tail'), tailRows(428, 362, 256, [['1042', '14:02', 'mm.fault', ''], ['1041', '14:02', 'sched.sw', ''], ['1040', '14:02', 'mm.fault', ''], ['1039', '14:02', 'irq.enter', '']]),
].join(''));

W['07-lambdas'] = svg(720, 360, 'Left: three panels made at build time from a list of subsystems. Right: one tile per CPU made at runtime from the rows, one tile toned as hot', [
  T(16, 26, 'build time: ui.list(subsystems, s => …)', 'tb'), T(16, 44, 'expands once, when the dashboard is built', 'ts'),
  panel(16, 58, 320, 80, 'mm', 'mm'), chart(28, 84, 296, 44, [{ v: series(30, 30, 20, 0, 2) }]),
  panel(16, 148, 320, 80, 'sched', 'sched'), chart(28, 174, 296, 44, [{ v: series(30, 30, 20, 0, 4) }]),
  panel(16, 238, 320, 80, 'irq', 'irq'), chart(28, 264, 296, 44, [{ v: series(30, 30, 20, 0, 6) }]),
  L(360, 20, 360, 340, 'ax'),
  T(384, 26, 'runtime: ui.each(cpus, r => …)', 'tb'), T(384, 44, 'one tile per row the query returns, now', 'ts'),
  ...Array.from({ length: 8 }, (_, i) => sparkTile(384 + (i % 2) * 162, 58 + Math.floor(i / 2) * 66, 154, 58, 'cpu ' + i + (i === 3 ? ' · p95 1.2 ms' : ''), series(20, 30, 25, i === 3 ? 2 : 0, 20 + i), i === 3)),
  note(384, 338, ['.tone(r => r.p95 > p.threshold ? "hot" : "ok") runs on each row']),
].join(''));

W['08-docs'] = svg(720, 420, 'An editor with an autocomplete list built from docs, a hover card on a panel, and a table whose rows are highlighted by a doc', [
  win(16, 16, 360, 250, 'board source', 'kernel-boot.js'),
  code(28, 56, 336, ["tap.events('mm.fault')", '!  .where(e => e.data.▍']),
  R(70, 104, 280, 130, 'bx', 6),
  T(82, 124, 'cpu', 'tm') + T(170, 124, 'int · 0–7 · vCPU index', 'ts'),
  R(71, 132, 278, 22, 'hl', 0), T(82, 147, 'lat_us', 'tma') + T(170, 147, 'µs · p95 212 · handler time', 'ts'),
  T(82, 170, 'addr', 'tm') + T(170, 170, 'hex string · faulting address', 'ts'),
  T(82, 193, 'ip', 'tm') + T(170, 193, 'hex string · instruction ptr', 'ts'),
  T(82, 222, 'from doc(t => t.fields()) on mm.fault', 'ta'),
  win(392, 16, 312, 250, 'Kernel boot'),
  panel(404, 56, 288, 96, 'Fault latency  ⓘ', 'lat'), chart(416, 84, 264, 52, [{ v: series(30, 60, 50, 0.4, 12), c: 'la' }]),
  card(420, 140, 272, 'Fault latency', ['p50 and p95 of lat_us per second.', '!Now: p95 212 µs, 3 buckets over', '!the 250 µs threshold.', 'Reads mm.fault · window 5m']),
  win(16, 282, 688, 124, 'Slowest faults', 'highlights from doc'),
  table(28, 320, 664, ['cpu', 'addr', 'lat µs', 'why'], [['3', '0x7f3b…', '1,204', 'over 4× p95'], ['3', '0x7f3a…', '412', 'same page as 1037'], ['0', '0x5521…', '188', '']], { hot: [0, 1], hotCol: 3 }),
].join(''));

W['09-handler'] = svg(720, 330, 'Events flow into a handler that keeps one derived row per CPU; a bar chart reads the derived rows', [
  panel(16, 20, 190, 210, 'events', ''), tailRows(18, 46, 186, [['1042', '', 'mm.fault', ''], ['1041', '', 'sched.sw', ''], ['1040', '', 'mm.fault', ''], ['1039', '', 'irq.enter', ''], ['1036', '', 'mm.fault', ''], ['1035', '', 'mm.fault', ''], ['1034', '', 'boot.phase', ''], ['1033', '', 'mm.fault', '']].map((r) => [r[0], '', r[2], '']), -1),
  arrow(210, 124, 248, 124),
  R(252, 70, 170, 110, 'bx', 10), T(266, 94, 'handler', 'ts'), T(266, 114, 'faults-by-cpu', 'tb'), T(266, 136, 'on mm.fault · v1', 't'), T(266, 156, 'lag 0 · reactor', 'ts'),
  arrow(426, 124, 464, 124),
  panel(468, 20, 236, 150, 'derived: faults-by-cpu', ''), table(476, 46, 220, ['key', 'n', 'worst µs'], [['0', '2,911', '188'], ['1', '3,020', '131'], ['2', '2,866', '240'], ['3', '3,611', '1,204']], { hot: [3], hotCol: 2 }),
  panel(468, 182, 236, 130, 'Faults per CPU', 'percpu'), bars(484, 208, 204, 74, [2911, 3020, 2866, 3611], ['0', '1', '2', '3'], 3),
  note(16, 262, ['runs in the actor, in a reactor turn after each ingest commit;', 'writes derived rows (view, key, data JSON);', 'the room tick names the view, so the chart re-reads it'], 'ts'),
].join(''));

W['10-rebuild'] = svg(720, 300, 'A handler card shows version 1 serving and version 2 rebuilding at 63 percent, with the swap step after it catches up', [
  win(16, 16, 688, 268, 'Handlers', 'k1'),
  R(36, 60, 648, 96, 'pn'), T(52, 84, 'faults-by-cpu', 'tb'), T(180, 84, 'v1 serving · 4 keys · lag 0', 't'),
  T(52, 112, 'v2 rebuilding from seq 0', 'ta'), R(52, 120, 460, 14, 'fl', 7), R(52, 120, 290, 14, 'ba', 7), T(522, 132, '63% · 812,000 / 1,290,000', 'ts'),
  T(52, 150, 'chunks of 2,000 events per turn, continued by an alarm', 'ts'),
  node(36, 186, 150, 'v2 caught up', 'when'), arrow(186, 201, 222, 201), node(226, 186, 200, 'apply events since', 'then'), arrow(426, 201, 462, 201), node(466, 186, 218, 'v2 serves, v1 dropped', 'swap', true),
  T(36, 252, 'The dashboard keeps reading v1 until the swap, then the tick names the view and panels re-read.', 'ts'),
].join(''));

W['11-spans'] = svg(720, 300, 'A timeline with one lane per CPU and bars for IRQ handling spans; one long span is highlighted', [
  win(16, 16, 688, 268, 'IRQ spans', 'irq.enter → irq.exit'),
  timeline(36, 56, 648, ['cpu 0', 'cpu 1', 'cpu 2', 'cpu 3', 'cpu 4', 'cpu 5'], [[0, 0.05, 0.09], [0, 0.3, 0.33], [0, 0.62, 0.66], [1, 0.12, 0.15], [1, 0.48, 0.5], [2, 0.2, 0.24], [2, 0.7, 0.73], [3, 0.36, 0.71, true, 'irq 11 · 1.9 ms'], [4, 0.08, 0.1], [4, 0.55, 0.59], [5, 0.25, 0.28], [5, 0.8, 0.84]], { lh: 30, xl: ['14:02:10.000', '.250', '.500', '.750', '14:02:11.000'] }),
].join(''));

W['12-emit-alerts'] = svg(720, 300, 'A latency chart with alert markers where a handler emitted alert events, and the list of alerts beside it', [
  win(16, 16, 450, 268, 'Fault latency', 'marks: alert.*'),
  chart(40, 70, 400, 170, [{ v: series(40, 130, 140, 0.8, 21), label: 'p95' }], { thr: 250, max: 520, thrLabel: '250 µs', marks: [12, 27, 33], xl: ['−5m', 'now'] }),
  win(482, 16, 222, 268, 'Alerts', '3'),
  table(492, 56, 202, ['time', 'what'], [['14:01:24', 'p95 412 µs'], ['14:03:02', 'p95 305 µs'], ['14:03:41', 'p95 1.2 ms']], { hot: [2], hotCol: 1 }),
  T(494, 160, 'emitted by slow-alert as', 'ts'), T(494, 176, 'alert.slow_faults events:', 'ts'), T(494, 192, 'same log, same tail,', 'ts'), T(494, 208, 'source handler:slow-alert', 'ts'),
].join(''));

W['13-fragments'] = svg(720, 330, 'A stat and a chart that gained warn and crit methods from a fragment, and the error when the fragment is missing', [
  win(16, 16, 440, 200, 'With .use(thresholds)'),
  stat(32, 58, 150, 100, 'p95 latency', '412 µs', 'over crit (400)', true),
  chart(206, 60, 230, 120, [{ v: series(30, 200, 170, 2, 31), c: 'la' }], { band: [250, 400], thr: 400, max: 560, thrLabel: 'crit' }),
  T(208, 198, 'warn band 250–400 µs, crit line 400 µs', 'ts'),
  card(472, 24, 232, 'Error at build time', ['ui.stat(q).warn(250)', '!stat has no method "warn".', '!It comes from fragment thresholds;', '!add .use(thresholds) first.']),
  code(16, 232, 688, ["const thresholds = fragment('thresholds').attr('warn', null).attr('crit', null)", "  .method('warn', (b, v) => b.set('warn', v), { doc: 'amber above this value' })", "  .decorate(b => b.tone((v, c) => v >= c.attrs.crit ? 'bad' : v >= c.attrs.warn ? 'warn' : 'ok'))"]),
].join(''));

W['14-composition'] = svg(720, 330, 'A template with a dashed slot, filled three times to make the mm, sched and irq sections', [
  win(16, 16, 230, 296, 'template subsystem(s)'),
  panel(28, 56, 206, 70, 'count', ''), T(40, 104, "tap.events(s + '.*').count()", 'tmm'),
  panel(28, 134, 206, 70, 'rate', ''), chart(40, 158, 182, 36, [{ v: series(20, 20, 12, 0, 8) }]),
  R(28, 212, 206, 88, 'ghost', 6), T(40, 250, "ui.slot('extra')", 'tma'),
  arrow(250, 164, 286, 164),
  ...['mm', 'sched', 'irq'].map((s, i) => win(290 + i * 140, 16, 132, 296, s) + R(300 + i * 140, 56, 112, 56, 'pn') + T(308 + i * 140, 90, ['12,408', '98,113', '6,021'][i], 'tb') +
    R(300 + i * 140, 120, 112, 56, 'pn') + chart(306 + i * 140, 130, 100, 36, [{ v: series(20, 20, 12, 0, 40 + i) }]) +
    R(300 + i * 140, 184, 112, 116, 'pn') + T(308 + i * 140, 204, ['spans', 'runqueue', 'per irq'][i], 'ta') +
    (i === 2 ? bars(306 + i * 140, 214, 100, 60, [5, 9, 3, 7], ['9', '11', '14', '24']) : chart(306 + i * 140, 216, 100, 60, [{ v: series(20, 30, 20, 0, 50 + i), c: 'la' }]))),
].join(''));

W['15-ir-dag'] = svg(720, 380, 'The dashboard as a DAG: event types and params feed queries, queries feed panels; the path that re-runs on an mm.fault tick is highlighted', [
  T(16, 24, 'sources', 'ts'), T(262, 24, 'queries', 'ts'), T(508, 24, 'panels', 'ts'),
  node(16, 36, 190, 'mm.fault', 'type', true), node(16, 92, 190, 'sched.switch', 'type'), node(16, 148, 190, 'boot.phase', 'type'),
  node(16, 230, 190, 'run', 'param', true), node(16, 278, 190, 'window', 'param', true), node(16, 326, 190, 'threshold', 'param'),
  ...[['faults (count)', 1], ['lat (bucket 1s)', 1], ['slow (latest 50)', 1], ['phase (latest 1)', 0], ['tail (latest 100)', 1]].map(([l, h], i) => node(262, 36 + i * 56, 196, l, 'query', !!h)),
  ...[['faults', 'stat', 1], ['lat', 'chart', 1], ['slow', 'table', 1], ['phase', 'stat', 0], ['tail', 'tail', 1]].map(([l, k, h], i) => node(508, 36 + i * 56, 196, l, k, !!h) + arrow(458, 51 + i * 56, 506, 51 + i * 56, h ? 'ara' : 'ar')),
  curve(206, 51, 260, 51, 'ara'), curve(206, 51, 260, 107, 'ara'), curve(206, 51, 260, 163, 'ara'), curve(206, 51, 260, 275, 'ara'),
  curve(206, 107, 260, 275, 'ar'), curve(206, 163, 260, 219, 'ar'), curve(206, 163, 260, 275, 'ar'),
  L(236, 36, 236, 300, 'lm dsh'), curve(206, 245, 236, 245, 'ar'), T(222, 318, 'run → every query', 'ts', 'text-anchor="middle"'),
  curve(206, 293, 260, 115, 'ar'), curve(206, 293, 260, 171, 'ar'), curve(206, 341, 260, 175, 'ar'), curve(206, 341, 506, 115, 'ar'),
  T(16, 372, 'ir.explain({ type: "mm.fault" }) → faults, lat, slow, tail re-run; phase does not', 'ta'),
].join(''));

W['16-agent-explore'] = svg(720, 440, 'The dashboard on the left; on the right the agent panel, where the agent runs ws.types() and ws.peek(), reads the YAML and saves a query', [
  win(16, 16, 300, 408, 'Kernel boot'),
  stat(28, 54, 136, 78, 'Faults', '12,408'), stat(170, 54, 136, 78, 'p95', '212 µs'),
  panel(28, 142, 278, 120, 'Fault latency', 'lat'), chart(40, 170, 254, 78, [{ v: series(40, 120, 100, 0.5, 9), c: 'la' }]),
  panel(28, 272, 278, 140, 'Events', 'tail'),
  win(332, 16, 372, 408, 'Agent', 'Ask mode'),
  R(452, 52, 240, 40, 'fl', 10), T(464, 70, 'what do the faults carry? save', 't'), T(464, 86, 'a query for the slow ones', 't'),
  code(344, 104, 348, ['run_js', 'ws.types()', "ws.peek('mm.fault', 2)"]),
  code(344, 176, 348, ['mm.fault: { n: 12408, rate: 38/s,', '  fields: { cpu: int 0–7, addr: hex,', '    lat_us: int p50 41 p95 212, ip: hex } }', 'sched.switch: { n: 98113, rate: 310/s }'], 'pn'),
  code(344, 266, 348, ['run_js', "!ws.save.query('slow-faults', tap.events('mm.fault')", "!  .where(e => e.data.lat_us.gt(250)).latest(50)", "!  .doc({ summary: 'faults over 250 µs' }))"]),
  R(344, 354, 348, 58, 'fl', 10), T(356, 374, 'Faults carry cpu, addr, lat_us and ip. Saved', 't'), T(356, 392, 'slow-faults (it autocompletes now).', 't'),
].join(''));

W['17-agent-mutate'] = svg(720, 440, 'A dashboard with a proposed new panel drawn dashed, and a plan card listing three operations with Apply and Discard', [
  win(16, 16, 440, 408, 'Kernel boot', 'plan pending'),
  stat(28, 54, 132, 78, 'Faults', '12,408'), stat(166, 54, 132, 78, 'p95', '212 µs'), stat(304, 54, 140, 78, 'Phase', 'initcalls'),
  panel(28, 142, 416, 110, 'Fault latency · 15m', 'lat'), chart(40, 170, 392, 70, [{ v: series(50, 120, 100, 0.3, 9), c: 'la' }]), T(196, 158, 'window 5m → 15m', 'ta'),
  R(28, 262, 416, 150, 'ghost', 6), T(40, 284, '+ Faults per CPU', 'ta'), bars(48, 296, 380, 92, [2911, 3020, 2866, 3611, 2950, 3102, 2777, 3010], ['0', '1', '2', '3', '4', '5', '6', '7'], 3),
  win(472, 16, 232, 408, 'Plan · 3 operations'),
  code(484, 56, 208, ['set lat.since', '  5m → 15m', 'add percpu', '  after lat', 'install handler', '  faults-by-cpu v1']),
  button(484, 196, 100, 'Apply'), button(592, 196, 100, 'Discard', true),
  T(484, 252, 'Applied changes are overrides:', 'ts'), T(484, 268, '{op, at, from, to} by node id,', 'ts'), T(484, 284, 'kept beside the source until', 'ts'), T(484, 300, 'ws.bake() folds them in.', 'ts'),
  button(484, 324, 208, 'Undo last change', true),
].join(''));

W['18-capstone'] = svg(720, 520, 'A dashboard comparing two boots: run selects, stats with deltas, an overlaid latency chart, span timelines for both runs and an alerts table', [
  win(16, 14, 688, 492, 'Boot compare', 'k1 · live'),
  select(32, 52, 130, 'run A', 'boot-16'), select(178, 52, 130, 'run B', 'boot-17'), slider(330, 52, 120, 'window', 0.7, 'whole boot'), toggle(560, 60, 'align at start', true),
  stat(32, 96, 156, 84, 'Boot time', '4.82 s', 'B +0.61 s vs A', true), stat(198, 96, 156, 84, 'Faults', '12,408', 'B +9% vs A'), stat(364, 96, 156, 84, 'p95 latency', '212 µs', 'B +38 µs', true), stat(530, 96, 158, 84, 'Alerts', '3', 'A had 0'),
  panel(32, 192, 656, 138, 'Fault latency p95 · A vs B', 'cmp'), chart(52, 222, 616, 90, [{ v: series(60, 140, 70, 0, 8), label: 'boot-16' }, { v: series(60, 170, 130, 0.5, 9), c: 'la', label: 'boot-17' }], { xl: ['0 s', '1', '2', '3', '4', '4.8 s'] }),
  panel(32, 342, 400, 152, 'Boot phases', 'phases'),
  timeline(44, 366, 376, ['A', 'B'], [[0, 0, 0.2, false, ''], [0, 0.2, 0.55], [0, 0.55, 0.8], [1, 0, 0.22], [1, 0.22, 0.72, true, 'initcalls +0.6 s'], [1, 0.72, 0.95]], { lh: 34, xl: ['0 s', '2.5 s', '5 s'] }),
  panel(444, 342, 244, 152, 'Alerts in B', 'alerts'), table(452, 368, 228, ['time', 'what'], [['+1.4 s', 'p95 412 µs'], ['+3.0 s', 'p95 305 µs'], ['+3.6 s', 'irq 11 1.9 ms']], { hot: [2], hotCol: 1 }),
].join(''));

W['19-runtime-tables'] = svg(720, 300, 'Later: a handler materializes mm.fault events into a typed table t_faults with an index, and swaps in v2 after a rebuild', [
  panel(16, 30, 180, 150, 'events (JSON)', ''), T(28, 70, "data: {\"cpu\":3,", 'tmm'), T(28, 88, '  "addr":"0x7f3a",', 'tmm'), T(28, 106, '  "lat_us":41}', 'tmm'), T(28, 140, 'one table, every type', 'ts'),
  arrow(200, 105, 244, 105),
  R(248, 60, 160, 90, 'bx', 10), T(262, 84, 'handler', 'ts'), T(262, 104, 'faults-table', 'tb'), T(262, 124, '.materialize(…)', 'tma'),
  arrow(412, 105, 456, 105),
  panel(460, 30, 244, 150, 't_faults (typed)', ''), table(468, 56, 228, ['seq', 'cpu', 'addr', 'lat_us'], [['1042', '3', '0x7f3a', '41'], ['1040', '0', '0x5521', '188'], ['1036', '1', '0x6c00', '131']], { mono: true }),
  T(468, 160, 'INDEX t_faults_cpu (cpu, lat_us)', 'tmm'),
  node(16, 220, 210, 'build t_faults__v2', 'rebuild'), arrow(226, 235, 262, 235), node(266, 220, 200, 'replay in chunks', 'then'), arrow(466, 235, 502, 235), node(506, 220, 198, 'drop + rename', 'swap', true),
  T(16, 284, 'needs SLOP3-051 (slop.tables {prefix: "t_"}); step 1 keeps derived rows as JSON instead', 'ta'),
].join(''));

for (const [name, s] of Object.entries(W)) writeFileSync(join(OUT, name + '.svg'), s);
console.log('wrote ' + Object.keys(W).length + ' wireframes to ' + OUT);
