/* ---------- images: objects, pixels, edits, samples ---------- */
// sample data for the drawn chart sample
const ROWS = [
  { month: '2026-07', revenue: 182000, cost: 121000 }, { month: '2026-08', revenue: 194500, cost: 125300 },
  { month: '2026-09', revenue: 201200, cost: 131900 }, { month: '2026-10', revenue: 219800, cost: 134400 },
  { month: '2026-11', revenue: 236100, cost: 140700 }];
const imgCache = new Map();
function loadImg(src) {
  if (imgCache.has(src)) return imgCache.get(src);
  const p = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => { imgCache.delete(src); rej(new Error('Could not decode the image')); }; i.src = src; });
  imgCache.set(src, p); return p;
}
function canvas(w, hh) { const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(hh)); return [cv, cv.getContext('2d')]; }
function cvOut(cv, kind) { const png = kind === 'png' || (kind !== 'jpeg' && cv.width * cv.height <= 600000); return { src: cv.toDataURL(png ? 'image/png' : 'image/jpeg', .9), w: cv.width, h: cv.height }; }
const bytesOf = src => Math.round((src.length - src.indexOf(',') - 1) * 3 / 4);
const mimeOf = src => (/^data:([a-z]+\/[a-z0-9.+-]+)[;,]/i.exec(src || '') || [])[1] || 'image/png';   // a /_blob/ URL says nothing: PNG
const fmtBytes = n => n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const imgTokens = im => Math.min(1600, Math.ceil(im.w * im.h / 750));
const pct = v => Math.round(v * 100) + '%';
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
function mkImage(o) {
  const im = { id: uid('i'), type: 'image', title: o.title || 'image.png', src: o.src, w: o.w, h: o.h, bytes: o.bytes ?? bytesOf(o.src), mime: mimeOf(o.src), source: o.source || 'tool', chat: o.chat || null, desc: o.desc || null, created: Date.now() };
  S.objs.set(im.id, im); emit('objs'); return im;
}

async function analyzeImage(im) {
  if (im.stats) return im.stats;
  const img = await loadImg(im.src);
  const W = img.naturalWidth, H = img.naturalHeight, k = 96 / Math.max(W, H);
  const w = Math.max(1, Math.round(W * k)), hh = Math.max(1, Math.round(H * k));
  const [, x] = canvas(w, hh); x.drawImage(img, 0, 0, w, hh);
  const d = x.getImageData(0, 0, w, hh).data, lum = new Float32Array(w * hh), B = new Map();
  let n = 0, L = 0, L2 = 0, sat = 0, edges = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i], g = d[i + 1], b = d[i + 2]; if (d[i + 3] < 16) continue;
    const l = .2126 * r + .7152 * g + .0722 * b; lum[p] = l; L += l; L2 += l * l; n++;
    sat += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    const key = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5), e = B.get(key) || [0, 0, 0, 0];
    e[0] += r; e[1] += g; e[2] += b; e[3]++; B.set(key, e);
  }
  for (let yy = 0; yy < hh; yy++) for (let xx = 0; xx < w - 1; xx++) if (Math.abs(lum[yy * w + xx] - lum[yy * w + xx + 1]) > 28) edges++;
  n ||= 1;
  const mean = L / n, sd = Math.sqrt(Math.max(0, L2 / n - mean * mean));
  const palette = [...B.values()].sort((a, b) => b[3] - a[3]).slice(0, 5).map(e => ({ hex: toHex(e[0] / e[3], e[1] / e[3], e[2] / e[3]), share: e[3] / n }));
  return im.stats = { width: W, height: H, brightness: mean / 255, contrast: sd / 255, saturation: sat / n, edges: edges / Math.max(1, (w - 1) * hh), palette };
}
const toHex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
function hueName(hx) {
  const r = parseInt(hx.slice(1, 3), 16) / 255, g = parseInt(hx.slice(3, 5), 16) / 255, b = parseInt(hx.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < .18 || d < .08) return l < .18 ? 'black' : l > .85 ? 'white' : l < .45 ? 'dark grey' : 'grey';
  let hu = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hu = (hu * 60 + 360) % 360;
  const nm = hu < 15 ? 'red' : hu < 40 ? 'orange' : hu < 65 ? 'yellow' : hu < 160 ? 'green' : hu < 195 ? 'teal' : hu < 255 ? 'blue' : hu < 290 ? 'purple' : hu < 335 ? 'pink' : 'red';
  return (l < .3 ? 'dark ' : l > .75 ? 'pale ' : '') + nm;
}
function ratioOf(w, hh) {
  const r = w / hh, C = [[1, '1:1'], [4 / 3, '4:3'], [3 / 2, '3:2'], [16 / 9, '16:9'], [2, '2:1'], [3 / 4, '3:4'], [2 / 3, '2:3'], [9 / 16, '9:16']];
  const best = C.reduce((a, c) => Math.abs(Math.log(c[0] / r)) < Math.abs(Math.log(a[0] / r)) ? c : a);
  return { label: Math.abs(Math.log(best[0] / r)) < .04 ? best[1] : r.toFixed(2) + ':1', orient: r > 1.05 ? 'landscape' : r < .95 ? 'portrait' : 'square' };
}
function statsYaml(st) {
  const ro = ratioOf(st.width, st.height);
  return `size: ${st.width} × ${st.height} (${ro.label}, ${ro.orient})
brightness: ${st.brightness.toFixed(2)}
contrast: ${st.contrast.toFixed(2)}
saturation: ${st.saturation.toFixed(2)}
detail: ${st.edges.toFixed(2)}
palette:
${st.palette.map(p => `  - '${p.hex}' · ${pct(p.share)}`).join('\n')}`;
}
function describeImage(st, desc) {
  const ro = ratioOf(st.width, st.height), b = st.brightness, c = st.contrast, s = st.saturation, e = st.edges;
  const tone = b < .35 ? 'mostly dark' : b > .65 ? 'mostly light' : 'mid-toned';
  const con = c < .15 ? 'low in contrast' : c > .28 ? 'high in contrast' : 'moderate in contrast';
  const sat = s < .12 ? 'nearly colourless' : s > .35 ? 'strongly coloured' : 'muted in colour';
  const det = e > .14 ? 'busy, with many edges' : e < .05 ? 'smooth, with large flat areas' : 'moderately detailed';
  const names = [...new Set(st.palette.map(p => hueName(p.hex)))];
  const lead = desc ? `It shows ${desc}.` : 'Here is what its pixels say.';
  return `${lead}

From the pixels: a ${ro.orient} image (${ro.label}), ${tone}, ${con} and ${sat}. ${cap(names[0])} covers ${pct(st.palette[0].share)}${names[1] ? `, followed by ${names.slice(1, 3).join(' and ')}` : ''}. It is ${det}.

| Colour | Hex | Share |
| --- | --- | --- |
${st.palette.map(p => `| ${hueName(p.hex)} | \`${p.hex}\` | ${pct(p.share)} |`).join('\n')}

The swatch strip is the tool's image result: open it, drag it into the dock, or drop it on a message box to attach it.`;
}
function paletteSwatch(pal) {
  const W = 720, H = 150, [cv, x] = canvas(W, H), tot = pal.reduce((s, p) => s + p.share, 0); let px = 0;
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  pal.forEach((p, i) => {
    const w = i === pal.length - 1 ? W - px : Math.round(p.share / tot * W);
    x.fillStyle = p.hex; x.fillRect(px, 0, w, 104);
    if (w > 64) { x.fillStyle = '#1f1f1d'; x.font = '700 15px Arial, Helvetica, sans-serif'; x.fillText(p.hex, px + 8, 126); x.fillStyle = '#6c6c67'; x.font = '400 13px Arial, Helvetica, sans-serif'; x.fillText(pct(p.share), px + 8, 144); }
    px += w;
  });
  return cvOut(cv, 'png');
}
async function imgOp(src, op, arg) {
  const img = await loadImg(src), W = img.naturalWidth, H = img.naturalHeight;
  let sx = 0, sy = 0, sw = W, sh = H;
  if (op === 'crop') {
    if (arg.aspect) { sw = Math.min(W, H * arg.aspect); sh = sw / arg.aspect; sx = (W - sw) / 2; sy = (H - sh) / 2; }
    else { sx = arg.x; sy = arg.y; sw = Math.min(arg.w, W - sx); sh = Math.min(arg.h, H - sy); }
  }
  const lim = op === 'resize' ? arg : 1400; let ow = sw, oh = sh;
  if (Math.max(ow, oh) > lim) { const k = lim / Math.max(ow, oh); ow *= k; oh *= k; }
  const [cv, x] = canvas(ow, oh); x.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  if (op === 'grayscale' || op === 'posterize' || op === 'invert') {
    const id = x.getImageData(0, 0, cv.width, cv.height), d = id.data, lv = op === 'posterize' ? Math.max(2, arg) : 0;
    for (let i = 0; i < d.length; i += 4) {
      if (op === 'invert') { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; continue; }
      let l = .2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2];
      if (lv) l = Math.round(Math.round(l / 255 * (lv - 1)) / (lv - 1) * 255);
      d[i] = d[i + 1] = d[i + 2] = l;
    }
    x.putImageData(id, 0, 0);
  }
  return cvOut(cv, op === 'posterize' ? 'png' : undefined);
}

/* ---------- generated images ---------- */
function rng(s) { return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const FONT = 'Arial, Helvetica, sans-serif';
function ridge(x, pts, base, W) {
  x.beginPath(); x.moveTo(0, base); x.lineTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) { const [pa, pb] = pts[i - 1], [a, b] = pts[i]; x.quadraticCurveTo(pa, pb, (pa + a) / 2, (pb + b) / 2); }
  x.lineTo(W, pts[pts.length - 1][1]); x.lineTo(W, base); x.closePath(); x.fill();
}
function drawHarbour() {
  const W = 960, H = 640, [cv, x] = canvas(W, H);
  let g = x.createLinearGradient(0, 0, 0, 400); g.addColorStop(0, '#2f2a44'); g.addColorStop(.5, '#c9583b'); g.addColorStop(1, '#f2b469');
  x.fillStyle = g; x.fillRect(0, 0, W, 400);
  x.fillStyle = '#fbe3b0'; x.beginPath(); x.arc(610, 334, 58, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#6a3f4c'; ridge(x, [[0, 330], [150, 292], [310, 322], [470, 282], [640, 336], [800, 300], [960, 322]], 400, W);
  x.fillStyle = '#2a2030'; ridge(x, [[0, 372], [210, 340], [390, 378], [540, 350], [720, 386], [960, 360]], 400, W);
  g = x.createLinearGradient(0, 400, 0, H); g.addColorStop(0, '#d9774f'); g.addColorStop(1, '#1f1d2b');
  x.fillStyle = g; x.fillRect(0, 400, W, 240);
  for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(251,227,176,${(.55 - i * .02).toFixed(2)})`; const w = 170 - i * 4; x.fillRect(610 - w / 2 + Math.sin(i * 1.7) * 14, 404 + i * 9, w, 3); }
  x.fillStyle = '#16131d';
  x.beginPath(); x.moveTo(240, 470); x.lineTo(340, 470); x.lineTo(324, 488); x.lineTo(256, 488); x.closePath(); x.fill();
  x.fillRect(292, 404, 3, 66); x.beginPath(); x.moveTo(297, 410); x.lineTo(334, 464); x.lineTo(297, 464); x.closePath(); x.fill();
  return cvOut(cv, 'jpeg');
}
function drawPoster(seed, vary = 0, W = 480, H = 640) {
  const R = rng(seed), V = rng(seed * 977 + vary * 131 + 1), j = k => vary ? (V() - .5) * k : 0;
  const dark = R() < .3, bg = dark ? '#1d1d1b' : '#f3f0e9', ink = dark ? '#efece4' : '#1d1d1b';
  const acc = ['#c8553d', '#d29b3f', '#4f6f8f', '#4f8a7f'][Math.floor(R() * 4)];
  const [cv, x] = canvas(W, H), cw = W / 6, rh = H / 8;
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.strokeStyle = dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.07)'; x.lineWidth = 1;
  for (let i = 1; i < 6; i++) { x.beginPath(); x.moveTo(i * cw + .5, 0); x.lineTo(i * cw + .5, H); x.stroke(); }
  for (let i = 1; i < 8; i++) { x.beginPath(); x.moveTo(0, i * rh + .5); x.lineTo(W, i * rh + .5); x.stroke(); }
  x.fillStyle = ink;
  const nb = 3 + Math.floor(R() * 4);
  for (let i = 0; i < nb; i++) { const c0 = Math.floor(R() * 6), r0 = 1 + Math.floor(R() * 6), span = 1 + Math.floor(R() * (6 - c0)), th = rh * (.12 + R() * .3); x.fillRect(c0 * cw + j(cw), r0 * rh + j(rh), span * cw, th); }
  x.fillStyle = acc; x.beginPath();
  x.arc((1 + Math.floor(R() * 4)) * cw + j(cw * 1.5), (2 + Math.floor(R() * 4)) * rh + j(rh * 1.5), cw * (1.1 + R() * 1.4) * (1 + j(.4)), 0, Math.PI * 2); x.fill();
  if (R() < .5) { x.save(); x.translate(W * .5, H * .62); x.rotate((R() - .5) * .9 + j(.3)); x.fillStyle = ink; x.fillRect(-W * .35, -rh * .08, W * .7, rh * .16); x.restore(); }
  const words = ['Form', 'Grid', 'Rule', 'Ink', 'Relay', 'Field', 'Line'];
  x.fillStyle = ink; x.font = `700 ${Math.round(cw * 1.05)}px ${FONT}`;
  x.fillText(words[Math.floor(R() * words.length)], cw * .3, H - rh * .55);
  x.font = `400 ${Math.round(cw * .16)}px ${FONT}`;
  ['study ' + (seed % 97) + (vary ? '.' + vary : ''), 'relay workbench', 'sample image'].forEach((t, i) => x.fillText(t, cw * 4.1, rh * .5 + i * cw * .22));
  return cvOut(cv, 'png');
}
function drawChart(rows, note) {
  const W = 1200, H = 600, [cv, x] = canvas(W, H), L = 110, R = 60, T = 100, B = 70;
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#1f1f1d'; x.font = `700 30px ${FONT}`; x.fillText('Revenue by month', L, 56);
  const tw = x.measureText('Revenue by month').width; x.fillStyle = '#6c6c67'; x.font = `400 18px ${FONT}`; x.fillText('USD · July to November 2026 · sample data', L + tw + 18, 56);
  const lo = 150000, hi = 250000, X = i => L + i * (W - L - R) / (rows.length - 1), Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  x.lineWidth = 1;
  for (let v = lo; v <= hi; v += 25000) { x.strokeStyle = '#ebebe7'; x.beginPath(); x.moveTo(L, Y(v) + .5); x.lineTo(W - R, Y(v) + .5); x.stroke(); x.fillStyle = '#6c6c67'; x.font = `400 17px ${FONT}`; x.textAlign = 'right'; x.fillText(Math.round(v / 1000) + 'k', L - 14, Y(v) + 6); }
  x.textAlign = 'center';
  rows.forEach((r, i) => x.fillText(MONTHS.at(+r.month.slice(5) - 1), X(i), H - B + 34));
  x.strokeStyle = '#1f1f1d'; x.lineWidth = 3.5; x.beginPath(); rows.forEach((r, i) => i ? x.lineTo(X(i), Y(r.revenue)) : x.moveTo(X(i), Y(r.revenue))); x.stroke();
  x.fillStyle = '#1f1f1d'; rows.forEach((r, i) => x.fillRect(X(i) - 5, Y(r.revenue) - 5, 10, 10));
  x.textAlign = 'left';
  if (note) {
    const i = rows.length - 1, px = X(i), py = Y(rows[i].revenue);
    x.strokeStyle = '#b0503a'; x.fillStyle = '#b0503a'; x.lineWidth = 2;
    x.beginPath(); x.arc(px, py, 13, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(px - 16, py + 10); x.lineTo(px - 120, py + 90); x.stroke();
    x.font = `700 20px ${FONT}`; x.textAlign = 'right'; x.fillText(note, px - 128, py + 104); x.textAlign = 'left';
  }
  return cvOut(cv, 'png');
}
function drawPricing() {
  const W = 1280, H = 800, [cv, x] = canvas(W, H);
  x.fillStyle = '#fbfbfa'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#d9d9d4'; x.fillRect(0, 64, W, 1);
  x.fillStyle = '#1f1f1d'; x.font = `700 24px ${FONT}`; x.fillText('Relay', 40, 42);
  x.font = `400 16px ${FONT}`; [['Product', 860], ['Pricing', 960], ['Docs', 1050], ['Sign in', 1130]].forEach(([t, px]) => { x.font = (t === 'Pricing' ? '700' : '400') + ` 16px ${FONT}`; x.fillText(t, px, 40); if (t === 'Pricing') x.fillRect(px, 48, x.measureText(t).width, 2); });
  x.font = `700 44px ${FONT}`; x.fillText('Plans that grow with the team', 80, 150);
  x.fillStyle = '#6c6c67'; x.font = `400 18px ${FONT}`; x.fillText('Every plan includes chats, widgets and the library. Prices per month.', 80, 184);
  const plans = [
    ['Free', '$0', 'for one person', ['Chats and inline widgets', '3 artifacts', 'Private only']],
    ['Pro', '$20', 'per seat', ['Unlimited chats', 'Artifacts and docs', 'Publishing by link', 'Faster streams']],
    ['Team', '$30', 'per seat', ['Everything in Pro', 'Shared projects', 'Admin and SSO', '10% off from 50 seats', '20% off from 100 seats']]];
  plans.forEach(([nm, price, unit, feats], i) => {
    const cx = 80 + i * 380, cy = 220, cw = 360, ch = 500, team = nm === 'Team';
    x.strokeStyle = team ? '#1f1f1d' : '#d9d9d4'; x.lineWidth = team ? 2 : 1; x.strokeRect(cx + .5, cy + .5, cw, ch);
    if (team) { x.fillStyle = '#1f1f1d'; x.fillRect(cx, cy - 28, 118, 28); x.fillStyle = '#fbfbfa'; x.font = `700 14px ${FONT}`; x.fillText('Most teams', cx + 14, cy - 9); }
    x.fillStyle = '#1f1f1d'; x.font = `700 22px ${FONT}`; x.fillText(nm, cx + 28, cy + 50);
    x.font = `700 56px ${FONT}`; x.fillText(price, cx + 28, cy + 124);
    const pw = x.measureText(price).width; x.fillStyle = '#6c6c67'; x.font = `400 16px ${FONT}`; x.fillText(unit, cx + 36 + pw, cy + 124);
    x.fillStyle = '#ebebe7'; x.fillRect(cx + 28, cy + 150, cw - 56, 1);
    feats.forEach((f, k) => { x.fillStyle = '#1f1f1d'; x.fillRect(cx + 28, cy + 180 + k * 36, 8, 8); x.font = `400 17px ${FONT}`; x.fillText(f, cx + 48, cy + 189 + k * 36); });
    x.fillStyle = team ? '#1f1f1d' : '#fbfbfa'; x.strokeStyle = '#1f1f1d'; x.lineWidth = 1;
    x.fillRect(cx + 28, cy + ch - 76, cw - 56, 48); x.strokeRect(cx + 28.5, cy + ch - 75.5, cw - 56, 48);
    x.fillStyle = team ? '#fbfbfa' : '#1f1f1d'; x.font = `700 17px ${FONT}`; x.textAlign = 'center'; x.fillText(nm === 'Free' ? 'Start free' : 'Choose ' + nm, cx + cw / 2, cy + ch - 46); x.textAlign = 'left';
  });
  x.fillStyle = '#9b9b95'; x.font = `400 13px ${FONT}`; x.fillText('sample page drawn for Relay · relay.example/pricing', 80, 772);
  return cvOut(cv, 'png');
}
const SAMPLES = {
  harbour: { title: 'Harbour at sunset', desc: 'a stylised harbour at sunset: an orange sky, a low sun, dark hills and a striped sea with a small boat', make: drawHarbour, ext: 'jpg' },
  poster: { title: 'Swiss poster', desc: 'a Swiss-style poster study: bars on a six-column grid, one accent circle and bold type', make: () => drawPoster(11, 0, 600, 800), ext: 'png' },
  chart: { title: 'Revenue chart', desc: 'a line chart of monthly revenue from July to November, rising from $182k to $236k', make: () => drawChart(ROWS), ext: 'png' },
  pricing: { title: 'Pricing page', desc: 'a pricing page with three plans side by side: Free, Pro and Team', make: drawPricing, ext: 'png' }};
function sampleData(key) { const s = SAMPLES[key]; return s.data ||= s.make(); }
function sampleImage(key, chat) { const s = SAMPLES[key]; return mkImage({ ...sampleData(key), title: key + '.' + s.ext, desc: s.desc, source: 'sample', chat }); }

/* ---------- image UI ---------- */
function thumbs(ids, cls = '') {
  const el = h('div', { class: 'thumbs ' + cls });
  for (const id of ids) {
    const im = S.objs.get(id); if (!im) continue;
    const b = h('button', { type: 'button', class: 'thb', title: im.title + ' · click to look, drag into the dock or onto a message box' },
      h('img', { src: im.src, alt: im.desc || im.title, draggable: 'false' }), h('span', null, `${im.title} · ${im.w}×${im.h}`));
    b.addEventListener('pointerdown', e => startDrag(e, { kind: 'open', view: 'image', ref: id }, '▣ ' + im.title));
    b.addEventListener('click', () => { if (!S.justDragged) quickLook(id); });
    el.append(b);
  }
  return el;
}
function quickLook(id) {
  const im = S.objs.get(id); if (!im) return; $('.scrim')?.remove();
  const close = () => { sc.remove(); removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  const sc = h('div', { class: 'scrim lb', onpointerdown: e => { if (e.target === sc) close(); } },
    h('figure', { class: 'lbx', role: 'dialog', 'aria-label': im.title },
      h('img', { src: im.src, alt: im.desc || im.title }),
      h('figcaption', null, h('b', null, im.title), ` · ${im.w}×${im.h} · ${fmtBytes(im.bytes)} · ${im.source}`, im.desc && h('div', { class: 'dim' }, cap(im.desc))),
      h('div', { class: 'row' },
        h('button', { class: 'btn pri', onclick: () => { close(); openTab('image', id, { side: true }); } }, 'Open in a tile'),
        !READONLY && h('button', { class: 'btn', onclick: () => { close(); attachTo(focusedChatId(), id); } }, 'Attach to the chat'),
        !READONLY && h('button', { class: 'btn', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); close(); exportMenuFor(tabFor('image', id), { x: r.left, y: r.bottom }); } }, 'Export…'),
        h('button', { class: 'btn', onclick: close }, 'Close'))));
  document.body.append(sc); addEventListener('keydown', key); $('.btn', sc).focus();
}
function attachTo(cid, id, quiet) {
  const c = S.objs.get(cid);
  if (!c || c.type !== 'chat') { toast('Open a chat first', true); return; }
  if (!c.attach.includes(id)) c.attach.push(id);
  touch(c.id); if (!quiet) toast('Attached to ' + c.title);
}
async function addFiles(c, files) {
  const list = [...files].filter(f => f.type.startsWith('image/'));
  if (!list.length) { toast('Only image files can be attached', true); return; }
  for (const f of list) {
    try {
      const src = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
      const img = await loadImg(src);
      const im = mkImage({ src, w: img.naturalWidth, h: img.naturalHeight, bytes: f.size, title: f.name || 'pasted.png', source: 'upload', chat: c.id });
      ST.saveObj(im); ST.uploadImage(im);
      c.attach.push(im.id); touch(c.id);
    } catch { toast('Could not read ' + (f.name || 'that image'), true); }
  }
}
VIEWS.image = t => {
  const im = S.objs.get(t.ref);
  const box = h('div', { class: 'imgv' }, h('img', { src: im.src, alt: im.desc || im.title, draggable: 'false' }));
  const info = h('div', { class: 'iminfo' }, im.desc && h('p', null, cap(im.desc) + '.'), h('p', { class: 'dim' }, 'Reading the pixels…'));
  const from = S.objs.get(im.chat);
  const el = h('div', { class: 'view' },
    h('div', { class: 'bar' }, h('span', { class: 'dim' }, '▣'), h('b', { class: 'ttl' }, im.title), h('span', { class: 'dim' }, `${im.w}×${im.h} · ${fmtBytes(im.bytes)} · ${im.source}${from ? ' · from ' + from.title : ''}`), h('span', { class: 'sp' }),
      seg([['fit', 'Fit'], ['actual', 'Actual size']], 'fit', v => box.classList.toggle('actual', v === 'actual')),
      !READONLY && h('button', { class: 'btn sm', onclick: () => attachTo(focusedChatId(), im.id) }, 'Attach to the chat')),
    h('div', { class: 'sc' }, box, info));
  analyzeImage(im).then(st => {
    info.lastChild.remove();
    const ro = ratioOf(st.width, st.height);
    info.append(h('table', { class: 'rt' }, h('tbody', null, [['Size', `${st.width} × ${st.height} · ${ro.label} ${ro.orient}`], ['Brightness', st.brightness.toFixed(2)], ['Contrast', st.contrast.toFixed(2)], ['Saturation', st.saturation.toFixed(2)], ['Detail', st.edges.toFixed(2)], ['Input tokens', String(imgTokens(im))]].map(([k, v]) => h('tr', null, h('td', { class: 'dim' }, k), h('td', null, v))))),
      h('div', { class: 'pal5' }, st.palette.map(p => h('div', null, h('i', { style: { background: p.hex } }), h('code', null, p.hex), h('span', { class: 'dim' }, pct(p.share))))));
  }).catch(() => { info.lastChild.textContent = 'Could not read the pixels of this image.'; });
  return { el };
};
