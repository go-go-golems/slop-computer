/* ---------- export: snapshots, markdown, html, svg, png, pdf ---------- */
let EXPORTING = false;
const slug = s => (String(s || 'export').toLowerCase().replace(/\.\w+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'export');
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
// The page's CSS for exported snapshots. Relay loads it from style.css (the
// prototype had it inline), so read the rules of the loaded stylesheets.
const pageCss = () => [...document.styleSheets].map(sh => { try { return [...sh.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } }).join('\n');
function htmlDoc(title, body, noTitle) {
  return '<!DOCTYPE html>\n<html lang="en">\n<he' + 'ad><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + esc(title) + '</title><style>' + pageCss() +
    '\nhtml,body{height:auto}body{display:block;overflow:auto;padding:28px 16px}.xw{max-width:840px;margin:0 auto}.xw>h1{font-size:24px;letter-spacing:-.01em;margin:0 0 4px}.xw>.xm{color:var(--ink-2);font-size:11px;margin:0 0 20px}\n</style></he' + 'ad>\n<body><main class="xw">' +
    (noTitle ? '' : '<h1>' + esc(title) + '</h1>') + '<p class="xm">Exported from Relay workbench · ' + esc(new Date().toLocaleString()) + '</p>' + body + '</main></body>\n</html>\n';
}
function freeze(root) {
  root.querySelectorAll('input').forEach(i => { if (i.type === 'checkbox') i.toggleAttribute('checked', i.checked); else i.setAttribute('value', i.value); i.setAttribute('disabled', ''); });
  root.querySelectorAll('select').forEach(s => s.replaceWith(h('span', { class: 'v' }, s.selectedOptions[0]?.textContent || '')));
  root.querySelectorAll('textarea').forEach(t => t.replaceWith(h('div', null, t.value)));
  root.querySelectorAll('.mf, .grip, .comp, .caret').forEach(e => e.remove());
  root.querySelectorAll('button').forEach(b => {
    if (b.closest('.seg') || b.matches('.thb, .tog, .hd')) { const s = document.createElement(b.matches('.hd') ? 'div' : 'span'); s.className = b.className; s.innerHTML = b.innerHTML; b.replaceWith(s); }
    else b.remove();
  });
}
async function snapshot(build, o = {}) {
  const width = o.width || 820;
  const host = h('div', { class: 'snaphost', style: { position: 'fixed', left: '-30000px', top: '0', width: width + 'px', colorScheme: o.light ? 'light' : '', background: 'var(--bg)', color: 'var(--ink)' } });
  document.body.append(host);
  let cleanup;
  try {
    cleanup = build(host);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await Promise.all([...host.querySelectorAll('img')].map(i => i.decode?.().catch(() => {})));
    o.after?.(host);
    freeze(host);
    return { html: host.innerHTML, height: host.scrollHeight, node: host.cloneNode(true) };
  } finally { cleanup?.(); host.remove(); }
}
function chatSnapshot(c, o) {
  return snapshot(host => {
    EXPORTING = true;
    try {
      const col = h('div', { class: 'col' }); host.append(col);
      for (const m of c.msgs) {
        const n = { el: h('div', { class: 'msg ' + m.role }), parts: [] };
        n.head = h('div', { class: 'who' }); n.body = h('div', { class: 'mb' }); n.foot = h('div', { class: 'mf' });
        n.el.append(n.head, n.body, n.foot); renderMsg(c, m, n); col.append(n.el);
      }
    } finally { EXPORTING = false; }
  }, o);
}
function docSnapshot(d, o) { return snapshot(host => { const v = VIEWS.doc({ ref: d.id }); host.append($('.doc', v.el)); return () => v.destroy?.(); }, o); }
function widgetSnapshot(w, o) { return snapshot(host => { const b = h('div', { class: 'app' }); host.append(b); WIDGETS[w.kind](b, w, 'tile'); }, o); }
function snapToSvg(s, width) {
  const ser = new XMLSerializer(), inner = [...s.node.childNodes].map(n => ser.serializeToString(n)).join('');
  const W = width + 32, H = Math.ceil(s.height) + 32;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${W}px;min-height:${H}px;box-sizing:border-box;padding:16px;background:var(--bg);color:var(--ink);font:400 12px/1.45 var(--f)"><style><![CDATA[${pageCss().replaceAll(']]>', ']] >')}]]></style>${inner}</div></foreignObject></svg>\n`;
}
function svgStandalone(svg, bg) {
  const c = svg.cloneNode(true), src = [svg, ...svg.querySelectorAll('*')], dst = [c, ...c.querySelectorAll('*')];
  src.forEach((e, i) => {
    const cs = getComputedStyle(e), d = dst[i];
    for (const p of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-size', 'font-family', 'font-weight']) { const v = cs.getPropertyValue(p); if (v && v !== 'normal') d.style.setProperty(p, v); }
    d.removeAttribute('class');
  });
  const vb = svg.viewBox.baseVal; c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', vb.width); c.setAttribute('height', vb.height); c.style.removeProperty('opacity');
  if (bg) { const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); r.setAttribute('width', '100%'); r.setAttribute('height', '100%'); r.setAttribute('fill', bg); c.insertBefore(r, c.firstChild); }
  return new XMLSerializer().serializeToString(c);
}
async function widgetSvg(w) {
  let out = '';
  await snapshot(host => { const b = h('div', { class: 'app' }); host.append(b); WIDGETS.chart(b, w, 'tile'); }, { width: 760, light: true, after: host => { out = svgStandalone($('svg', host), '#ffffff'); } });
  return out;
}
async function svgToPng(str, scale = 2) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('The browser could not rasterise the SVG')); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(str); });
  const w = img.naturalWidth, hh = img.naturalHeight, [cv, x] = canvas(w * scale, hh * scale);
  x.scale(scale, scale); x.drawImage(img, 0, 0, w, hh);
  return cv.toDataURL('image/png');
}
function dataUrlBytes(src) { const bin = atob(src.slice(src.indexOf(',') + 1)), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }

/* markdown builders */
async function chatMd(c, o = {}) {
  const out = [`# ${c.title}`, '', `_Exported from Relay, ${new Date().toLocaleString()}._`, ''];
  const img = id => { const im = S.objs.get(id); return im ? `![${im.title} · ${im.w}×${im.h}](${im.src})` : ''; };
  for (const m of c.msgs) {
    const parts = curParts(m);
    if (m.role === 'user') { out.push('## You', ''); for (const p of parts) { if (p.t === 'images') p.ids.forEach(id => out.push(img(id), '')); else if (p.md) out.push(p.md, ''); } continue; }
    out.push(`## ${m.agent || 'Relay'}${m.modelName ? ' · ' + m.modelName : ''}${m.status !== 'done' ? ' · ' + m.status : ''}`, '');
    for (const p of parts) {
      if (p.t === 'text') out.push(p.md, '');
      else if (p.t === 'think') out.push(`> **Thinking** (${(((p.t1 || now()) - p.t0) / 1000).toFixed(1)} s)`, '>', ...p.text.split('\n').map(l => '> ' + l), '');
      else if (p.t === 'tool') { out.push(`**Tool: ${p.name}** · ${p.state}${p.ms != null ? ' · ' + fmtMs(p.ms) : ''}`, '', '```' + (p.lang === 'text' ? '' : p.lang || ''), p.input, '```', ''); if (p.output) out.push('```yaml', p.output, '```', ''); (p.images || []).forEach(id => out.push(img(id), '')); }
      else if (p.t === 'images') { p.ids.forEach(id => out.push(img(id), '')); if (p.caption) out.push('_' + p.caption + '_', ''); }
      else if (p.t === 'widget') { const w = S.objs.get(p.wid); out.push(`**Widget: ${w.title}** (${w.kind})`, ''); if (o.raster && w.kind === 'chart') out.push(`![${w.title}](${await svgToPng(await widgetSvg(w))})`, ''); out.push(widgetMd(w), ''); }
      else if (p.t === 'artifact') { const a = S.objs.get(p.aid); out.push(`**Artifact: ${a.title}** · ${a.label} · v${a.versions.length}`, ''); }
      else if (p.t === 'doc') { const d = S.objs.get(p.did); out.push(`**Doc: ${d.title}** · ${d.sections.length} sections · rev ${d.rev}`, ''); }
      else if (p.t === 'confirm') out.push(`> **Approval:** ${p.title} · ${p.state === 'ok' ? 'approved' : p.state === 'no' ? 'declined' : 'waiting'}`, ...(p.items || []).map(i => '> - ' + i), '');
      else if (p.t === 'form') out.push(`**Form: ${p.title}** · ${p.state === 'sent' ? 'answered' : 'waiting'}`, '', ...p.fields.map(f => `- ${f.label}: ${Array.isArray(p.values[f.k]) ? p.values[f.k].join(' to ') : p.values[f.k]}`), '');
      else if (p.t === 'choices') out.push('Options: ' + p.options.map(x => x.label === p.picked ? '**' + x.label + '**' : x.label).join(' · '), '');
      else if (p.t === 'cites') out.push('**Sources**', '', ...p.list.map((s, i) => `${i + 1}. [${s.title}](${s.url}) · ${s.domain}`), '');
      else if (p.t === 'fail') out.push(`> **${p.title}:** ${p.message}`, '');
      else if (p.t === 'agents') out.push('**Subagents**', '', ...p.ids.map(id => `- ${S.objs.get(id).title}: ${lastLine(S.objs.get(id))}`), '');
      else if (p.t === 'receipt') out.push(`**${p.title}** · ${p.sub}${p.undone ? ' · undone' : ''}`, '');
      else if (p.t === 'note') out.push('_' + p.text + '_', '');
    }
  }
  return out.join('\n');
}
function widgetMd(w) {
  const p = w.props, st = w.state;
  if (w.kind === 'chart') return `| ${p.x} | ${p.labels.join(' | ')} |\n| --- | ${p.ys.map(() => '---').join(' | ')} |\n` + p.rows.map(r => `| ${r[p.x]} | ${p.ys.map(k => fmtUsd(r[k])).join(' | ')} |`).join('\n');
  if (w.kind === 'stats') return p.items.map(s => `- **${s.l}:** ${s.n}${s.d ? ' (' + s.d + ')' : ''}`).join('\n');
  if (w.kind === 'calc') { const P = st.P ?? 400000, r = st.rate ?? 6.25, y = st.years ?? 30, m = mortgage(P, r, y); return `- Principal: ${fmtUsd(P)}\n- Rate: ${r.toFixed(2)}%\n- Years: ${y}\n- Monthly payment: **${fmtUsd(m.pay)}**\n- Total interest: ${fmtUsd(m.tot)}`; }
  if (w.kind === 'pricing') { const plan = st.plan ?? 'Pro', seats = st.seats ?? 25, list = { Free: 0, Pro: 20, Team: 30 }[plan] * seats, disc = seats >= 100 ? .2 : seats >= 50 ? .1 : 0; return `- Plan: ${plan}\n- Seats: ${seats}\n- List price: ${fmtUsd(list)}\n- Discount: ${disc * 100}%\n- Monthly total: **${fmtUsd(list * (1 - disc))}**`; }
  if (w.kind === 'table') return `| ${p.cols.map(c => c.l).join(' | ')} |\n| ${p.cols.map(() => '---').join(' | ')} |\n` + p.rows.map(r => `| ${p.cols.map(c => r[c.k]).join(' | ')} |`).join('\n');
  if (w.kind === 'meter') return Object.entries(p.scores).map(([k, v]) => `- ${k}: ${v} (target ${st.target ?? 60})`).join('\n');
  return '';
}
function artMd(a, code) {
  const vi = a.versions.length - 1, v = a.versions[vi];
  return `# ${a.title}\n\napp · v${vi + 1} · ${v.note || ''}\n\n## Source\n\n\`\`\`html\n${code ?? v.code ?? ''}\n\`\`\`\n`;
}

/* pdf */
let pdfLib = null;
function loadPdf() {
  return pdfLib ||= new Promise((res, rej) => {
    if (window.jspdf) return res(window.jspdf.jsPDF);
    const s = document.createElement('script');
    s.src = 'vendor/jspdf.umd.min.js';   // vendored: no CDN at run time
    s.onload = () => window.jspdf ? res(window.jspdf.jsPDF) : rej(new Error('the PDF library did not start'));
    s.onerror = () => { pdfLib = null; rej(new Error('the PDF library could not be loaded')); };
    document.head.append(s);
  });
}
function mdBlocks(src) {
  const L = String(src).split('\n'), out = []; let i = 0, para = [];
  const fp = () => { if (para.length) { out.push({ t: 'p', s: para.join(' ') }); para = []; } };
  while (i < L.length) {
    const l = L[i]; let m;
    if ((m = l.match(/^!\[([^\]]*)\]\((data:image\/[^)]+)\)\s*$/))) { fp(); out.push({ t: 'img', alt: m[1], src: m[2] }); i++; continue; }
    if ((m = l.match(/^```\s*(\w*)/))) { fp(); const buf = []; i++; while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++]); i++; out.push({ t: 'code', s: buf.join('\n') }); continue; }
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { fp(); out.push({ t: 'h', n: m[1].length, s: m[2] }); i++; continue; }
    if ((m = l.match(/^(\s*)([-*]|\d+\.)\s+(.*)/))) {
      fp(); let s = m[3], mark = /\d/.test(m[2]) ? m[2] : '•'; const tm = s.match(/^\[( |x)\]\s+(.*)/);
      if (tm) { mark = tm[1] === 'x' ? '[x]' : '[ ]'; s = tm[2]; }
      out.push({ t: 'li', s, mark, ind: m[1].length >= 2 ? 1 : 0 }); i++; continue;
    }
    if (/^\|/.test(l) && /^\|?\s*:?-{2,}/.test(L[i + 1] || '')) { fp(); const cells = r => r.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim()); const rows = [cells(l)]; i += 2; while (i < L.length && /^\|/.test(L[i])) rows.push(cells(L[i++])); out.push({ t: 'table', rows }); continue; }
    if (/^>\s?/.test(l)) { fp(); const buf = []; while (i < L.length && /^>\s?/.test(L[i])) buf.push(L[i++].replace(/^>\s?/, '')); out.push({ t: 'quote', s: buf.join('\n') }); continue; }
    if (/^-{3,}\s*$/.test(l)) { fp(); out.push({ t: 'hr' }); i++; continue; }
    if (!l.trim()) { fp(); i++; continue; }
    para.push(l.trim()); i++;
  }
  fp(); return out;
}
const plain = s => String(s).replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]*)`/g, '$1').replace(/\[\^(\d+)\]/g, '[$1]').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)').replace(/(^|[\s(])[*_]([^*_]+)[*_]/g, '$1$2');
const PDFMAP = { '→': '->', '←': '<-', '↑': '^', '↓': 'v', '≥': '>=', '≤': '<=', '✖': 'x', '▸': '>', '▾': 'v', '◇': '*', '▢': '[]', '○': 'o', '■': '#', '─': '-', '┼': '+', '┐': '+', '└': '+', '┴': '+', '┘': '+', '┌': '+', '├': '+', '┬': '+', '│': '|', '►': '>', '⠿': '::', '▦': '#', '▣': '#', '✓': 'v', '‹': '<', '›': '>', '≡': '=' };
const pdfSafe = s => String(s).replace(/[^\x00-\xFF–—‘’“”•…]/g, ch => PDFMAP[ch] ?? '?');
async function mdToPdf(title, src) {
  const JsPDF = await loadPdf();
  const doc = new JsPDF({ unit: 'pt', format: 'a4' });
  const M = 50, PH = 841.89, W = 595.28 - 2 * M, ink = [31, 31, 29], ink2 = [108, 108, 103], rule = [217, 217, 212];
  let y = M;
  const room = hh => { if (y + hh > PH - M) { doc.addPage(); y = M; } };
  const txt = (s, size, o = {}) => {
    doc.setFont(o.font || 'helvetica', o.style || 'normal'); doc.setFontSize(size); doc.setTextColor(...(o.color || ink));
    const lh = size * (o.lh || 1.42), ind = o.ind || 0;
    for (const line of doc.splitTextToSize(pdfSafe(s), W - ind)) { room(lh); doc.text(line, M + ind, y + size * .82); y += lh; }
  };
  txt(title, 20, { style: 'bold', lh: 1.25 });
  txt('Relay · exported ' + new Date().toLocaleString(), 8.5, { color: ink2 }); y += 10;
  for (const b of mdBlocks(String(src).replace(/^# [^\n]*\n+/, ''))) {
    if (b.t === 'h') { y += b.n <= 2 ? 12 : 6; if (b.n <= 2) { room(40); doc.setDrawColor(...ink); doc.setLineWidth(.6); doc.line(M, y, M + W, y); y += 7; } txt(plain(b.s), b.n === 1 ? 16 : b.n === 2 ? 13 : 11, { style: 'bold', lh: 1.3 }); y += 3; }
    else if (b.t === 'p') { txt(plain(b.s), 10.5); y += 5; }
    else if (b.t === 'li') { const ind = 12 + b.ind * 14, off = b.mark.length > 2 ? 18 : 10; room(15); doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(...ink); doc.text(pdfSafe(b.mark), M + ind, y + 8.6); txt(plain(b.s), 10.5, { ind: ind + off }); y += 2; }
    else if (b.t === 'quote') { const y0 = y; txt(plain(b.s), 10, { color: ink2, ind: 12 }); doc.setDrawColor(...rule); doc.setLineWidth(1.5); if (y > y0) doc.line(M + 2, y0, M + 2, y - 2); y += 5; }
    else if (b.t === 'code') { y += 2; txt(b.s || ' ', 8.2, { font: 'courier', lh: 1.35, ind: 8, color: [60, 60, 56] }); y += 6; }
    else if (b.t === 'hr') { room(12); doc.setDrawColor(...rule); doc.setLineWidth(.5); doc.line(M, y + 4, M + W, y + 4); y += 12; }
    else if (b.t === 'table') {
      const n = b.rows[0].length, cw = W / n;
      b.rows.forEach((r, ri) => {
        doc.setFont('helvetica', ri ? 'normal' : 'bold'); doc.setFontSize(ri ? 9.5 : 8.5);
        const cells = r.map(c => doc.splitTextToSize(pdfSafe(plain(c)), cw - 8)), rh = Math.max(...cells.map(c => c.length)) * 12 + 6;
        room(rh); doc.setTextColor(...(ri ? ink : ink2));
        cells.forEach((c, ci) => c.forEach((ln, li) => doc.text(ln, M + ci * cw, y + 10 + li * 12)));
        y += rh; doc.setDrawColor(...(ri ? [235, 235, 231] : rule)); doc.setLineWidth(.5); doc.line(M, y - 2, M + W, y - 2);
      });
      y += 8;
    } else if (b.t === 'img') {
      try {
        const pr = doc.getImageProperties(b.src), k = Math.min(W / pr.width, 380 / pr.height, .75), iw = pr.width * k, ih = pr.height * k;
        room(ih + 18); doc.addImage(b.src, mimeOf(b.src).includes('png') ? 'PNG' : 'JPEG', M, y, iw, ih, undefined, 'FAST'); y += ih + 4;
        if (b.alt) txt(plain(b.alt), 8.5, { color: ink2 });
        y += 8;
      } catch { txt('[image could not be embedded: ' + b.alt + ']', 9, { color: ink2 }); }
    }
  }
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...ink2); doc.text(pdfSafe(title) + ' · ' + p + ' / ' + n, M, PH - 24); }
  return doc.output('arraybuffer');
}

/* saving */
let dlP = null;
function downloadsNs() {
  return dlP ||= (async () => { try { return window.claude?.use ? await window.claude.use('downloads') : null; } catch { return null; } })();
}
async function saveFile(filename, data) {
  const dl = await Promise.race([downloadsNs(), new Promise(r => setTimeout(() => r(null), 2500))]);
  if (dl) {
    try { const r = await dl.save({ filename, data }); toast(r?.status === 'delivered' ? 'Sent ' + filename : 'Saved ' + filename); return; }
    catch (e) {
      const code = e?.code;
      if (code === 'declined') { toast('Not saved'); return; }
      if (code === 'rate_limited') { toast('A save prompt is already open', true); return; }
      if (code === 'rejected_extension' || code === 'extension_not_enabled') { toast('This view cannot save .' + filename.split('.').pop() + ' files', true); return; }
      if (code === 'too_large') { toast('That file is too large to save here', true); return; }
      if (code === 'host_unavailable') { toast('This app cannot save files; open the artifact in a browser to save it', true); return; }
      if (code === 'bad_request') { toast('Could not save: ' + (e.message || code), true); return; }
    }
  }
  exportDialog(filename, data);
}
function exportDialog(filename, data) {
  $('.scrim')?.remove();
  const isText = typeof data === 'string', ext = filename.split('.').pop().toUpperCase();
  const size = isText ? new Blob([data]).size : data.byteLength ?? data.size ?? 0;
  const close = () => { sc.remove(); removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  const sc = h('div', { class: 'scrim', onpointerdown: e => { if (e.target === sc) close(); } },
    h('div', { class: 'pal xd', role: 'dialog', 'aria-label': 'Export ' + filename },
      h('div', { class: 'bar' }, h('b', null, filename), h('span', { class: 'dim' }, fmtBytes(size)), h('span', { class: 'sp' }),
        isText && h('button', { class: 'btn pri sm', onclick: () => copyText(data) }, 'Copy'), h('button', { class: 'btn sm', onclick: close }, 'Close')),
      h('p', { class: 'dim', style: { margin: '10px 14px' } }, (isText ? 'This view cannot save files, so the export is shown here to copy.' : `This view cannot save files, and a ${ext} cannot be copied as text.`) + ' Saving works on claude.ai, where the page asks for downloads.'),
      isText && h('textarea', { class: 'xt', readonly: true, 'aria-label': 'Export contents' }, data.length > 300000 ? data.slice(0, 300000) + '\n… cut for display; Copy takes all of it' : data)));
  document.body.append(sc); addEventListener('keydown', key);
}

/* what each view can become */
const job = (what, fn) => async () => { toast('Preparing ' + what + '…'); try { await fn(); } catch (e) { console.error(e); toast('Export failed: ' + (e?.message || e), true); } };
/* ---------- interactive HTML: a read-only Relay in one file (SLOP3-047) ----------
 * The file carries Relay's own renderers (core, ui, chat, views, images), then
 * viewer.js in place of the server-facing files, and the exported objects as
 * JSON in the database's document shapes. Artifacts run in the same sandboxed
 * srcdoc frames as in Relay; images are data: URLs. */
const VIEWER_FILES = ['js/core.js', 'js/ui.js', 'js/chat.js', 'js/views.js', 'js/images.js', 'js/standins.js', 'js/viewer.js'];
let viewerSrc = null;
function viewerSources() {
  return viewerSrc ||= Promise.all(VIEWER_FILES.map(f => fetch(f).then(r => r.ok ? r.text() : Promise.reject(new Error('could not read ' + f + ' (HTTP ' + r.status + ')')))))
    .catch(e => { viewerSrc = null; throw e; });
}
const { embedJson, embedJs } = RelayCore;
// Design decision D3: artifacts may load https libraries, as in Relay; nothing
// in the file can send data (connect-src 'none').
const EXPORT_CSP = "default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob:; frame-src about: data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";
const EXPORT_LIMIT = 25e6;

// The closure of what a tile shows (design 6.1).
async function collectExport(root) {
  const chats = new Map(), objs = new Map();
  const addObj = id => { const o = S.objs.get(id); if (o && o.type !== 'chat') objs.set(o.id, o); };
  const addChat = async id => {
    const c = S.objs.get(id);
    if (!c || c.type !== 'chat' || chats.has(id)) return;
    chats.set(id, c);
    if (c.persisted && !c.loaded) await ST.loadMsgs(c);
    for (const m of c.msgs) {
      (m.images || []).forEach(addObj);
      for (const b of m.branches) for (const p of b) {
        if (p.wid) addObj(p.wid);
        if (p.aid) addObj(p.aid);
        if (p.did) addObj(p.did);
        if (p.t === 'images') p.ids.forEach(addObj);
        if (p.t === 'tool' && p.images) p.images.forEach(addObj);
        if (p.t === 'agents') for (const k of p.ids) await addChat(k);
      }
    }
  };
  if (root.view === 'chat') await addChat(root.ref); else addObj(root.ref);
  return { chats: [...chats.values()], objs: [...objs.values()] };
}
async function dataUrlOf(src) {
  if (!src || src.startsWith('data:')) return src || '';
  const blob = await (await fetch(src)).blob();
  return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}
// Ask before saving a very large file; resolves 'all', 'noimg' or null.
function askExportSize(bytes, imageBytes) {
  return new Promise(res => {
    const done = v => { sc.remove(); res(v); };
    const mb = n => (n / 1e6).toFixed(1) + ' MB';
    const sc = h('div', { class: 'scrim', onpointerdown: e => { if (e.target === sc) done(null); } },
      h('div', { class: 'lbx', role: 'dialog', 'aria-label': 'A large export', style: { padding: '16px', maxWidth: '420px', background: 'var(--bg)' } },
        h('p', null, h('b', null, 'This export is ' + mb(bytes) + '.'), ' Images are ' + mb(imageBytes) + ' of it.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn pri', onclick: () => done('all') }, 'Save it all'),
          imageBytes > 0 && h('button', { class: 'btn', onclick: () => done('noimg') }, 'Leave out images'),
          h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    document.body.append(sc);
  });
}
// The bundle of what a tab shows, in the database's shapes: an export
// file's data, and a share's snapshot (SLOP3-048). images: 'inline' makes
// every image a data: URL (a file must stand alone); 'assets' keeps an
// uploaded image as its /_blob/ address (a share opens on this store's
// origin, where that address works) and inlines only small unsaved ones.
async function bundleData(root, { images = 'inline' } = {}) {
  const { chats, objs } = await collectExport(root);
  const code = {};
  for (const a of objs.filter(o => o.type === 'artifact')) for (let i = 0; i < a.versions.length; i++) code[a.id + '.' + (i + 1)] = await ST.loadCode(a, i);
  const objBodies = [];
  let imageBytes = 0;
  for (const o of objs) {
    const b = { id: o.id, ...DOCS.obj(o) };
    if (o.type === 'image') {
      if (images === 'assets' && o.asset) b.src = '/_blob/' + o.asset;
      else if (images === 'assets' && !String(o.src || '').startsWith('data:image/')) b.src = /^\/_blob\//.test(o.src || '') ? o.src : '';
      else { b.src = await dataUrlOf(o.src).catch(() => ''); if (images === 'assets' && b.src.length > 300e3) b.src = ''; }
      imageBytes += b.src.length;
    }
    objBodies.push(b);
  }
  const root_ = S.objs.get(root.ref);
  const data = { v: 1, app: 'relay', exportedAt: Date.now(), title: root_?.title || 'Relay', root: { view: root.view, ref: root.ref || null },
    chats: chats.map(c => ({ id: c.id, ...DOCS.chat(c), msgs: c.msgs.map(m => DOCS.msg(c, m)) })),
    objs: objBodies, code,
    models: (AG.limits?.models || []).map(({ provider, id, name }) => ({ provider, id, name })) };
  return { data, imageBytes, ids: [...chats.map(c => c.id), ...objs.map(o => o.id)] };
}
async function exportBundle(root) {
  const { data, imageBytes } = await bundleData(root, { images: 'inline' });
  let json = embedJson(data);
  if (json.length > EXPORT_LIMIT) {
    const pick = await askExportSize(json.length, imageBytes);
    if (!pick) return null;
    if (pick === 'noimg') { for (const b of data.objs) if (b.type === 'image') b.src = ''; json = embedJson(data); }
  }
  return viewerHtml(data.title, json, await viewerSources());
}
function viewerHtml(title, json, sources) {
  const when = new Date().toLocaleString();
  const [core, ...rest] = sources.map(embedJs);
  return '<!DOCTYPE html>\n<html lang="en" data-relay-export="1">\n<he' + 'ad>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<meta http-equiv="Content-Security-Policy" content="' + EXPORT_CSP + '">\n<title>' + esc(title) + ' · Relay export</title>\n<style>' + pageCss().replace(/<\/(style)/gi, '<\\/$1') + '</style>\n</he' + 'ad>\n<body>\n' +
    '<header id="hd"><button class="ib" id="sbt" title="Show or hide everything in this export (Ctrl+\\)" aria-label="Toggle sidebar">≡</button>' +
    '<b class="brand">Relay</b><span class="dim hide-n">exported copy</span><span class="sp"></span>' +
    '<span class="pill" title="Exported ' + esc(when) + '. It shows what was exported and changes nothing.">read-only · ' + esc(when) + '</span>' +
    '<span class="pill" id="st" style="display:none"><span id="stt"></span></span><button class="btn" id="lay" style="display:none"></button>' +
    '<button class="btn" id="pk">Search<span class="dim hide-n">&nbsp;⌘K</span></button></header>\n' +
    '<aside id="sb"></aside>\n<main id="dock"></main>\n<div id="toasts" aria-live="polite"></div>\n' +
    '<script type="application/json" id="relay-data">' + json + '</script>\n' +
    '<script>' + core + '</script>\n<script>const STARTERS = RelayCore.STARTERS;</script>\n' +
    rest.map(src => '<script>' + src + '</script>\n').join('') + '</body>\n</html>\n';
}
const exportName = (title, view) => slug(title) + (view === 'chat' ? '' : '-' + view);

const EXPORTS = {
  chat(t) {
    const c = S.objs.get(t.ref), b = slug(c.title);
    return [
      { label: 'Markdown', ext: 'md', sub: 'transcript, tool steps and images', on: job('Markdown', async () => saveFile(b + '.md', await chatMd(c))) },
      { label: 'HTML', ext: 'html', sub: 'the chat tile, interactive; everything in it, reasoning and steps included', on: job('HTML', async () => { const html = await exportBundle({ view: 'chat', ref: c.id }); if (html) await saveFile(b + '.html', html); }) },
      { label: 'HTML, no scripts', ext: 'html', sub: 'a static snapshot, for places that strip scripts', on: job('HTML', async () => saveFile(b + '-static.html', htmlDoc(c.title, (await chatSnapshot(c)).html))) },
      { label: 'PDF', ext: 'pdf', sub: 'A4: text, code, charts and images', on: job('PDF', async () => saveFile(b + '.pdf', await mdToPdf(c.title, await chatMd(c, { raster: true })))) },
      { label: 'Events', ext: 'json', sub: c.events.length + ' raw stream events', on: job('JSON', () => saveFile(b + '-events.json', JSON.stringify(c.events, null, 1))) }];
  },
  doc(t) {
    const d = S.objs.get(t.ref), b = slug(d.title);
    return [
      { label: 'Markdown', ext: 'md', sub: 'the doc as written', on: job('Markdown', () => saveFile(b + '.md', docMarkdown(d))) },
      { label: 'HTML', ext: 'html', sub: 'the doc tile, interactive', on: job('HTML', async () => { const html = await exportBundle({ view: 'doc', ref: d.id }); if (html) await saveFile(b + '.html', html); }) },
      { label: 'HTML, no scripts', ext: 'html', sub: 'a static page', on: job('HTML', async () => saveFile(b + '-static.html', htmlDoc(d.title, (await docSnapshot(d)).html, true))) },
      { label: 'PDF', ext: 'pdf', sub: 'A4 document', on: job('PDF', async () => saveFile(b + '.pdf', await mdToPdf(d.title, docMarkdown(d)))) },
      { label: 'SVG', ext: 'svg', sub: 'the page as one picture', on: job('SVG', async () => saveFile(b + '.svg', snapToSvg(await docSnapshot(d, { width: 720 }), 720))) }];
  },
  artifact(t) {
    const a = S.objs.get(t.ref), n = a.versions.length, v = a.versions[n - 1], b = slug(a.title) + '-v' + n, ttl = a.title + ' · v' + n;
    // The preview runs in an opaque-origin frame, which cannot be snapshotted:
    // an artifact exports as its own HTML (design 7.4, 7.12).
    const code = async () => (await ST.loadCode(a, n - 1)) || '';
    return [
      { label: 'HTML: the app alone', ext: 'html', sub: 'the app itself, runs in any browser', on: job('HTML', async () => saveFile(b + '.html', await code())) },
      { label: 'HTML: the tile', ext: 'html', sub: 'every version, with Code and Diff', on: job('HTML', async () => { const html = await exportBundle({ view: 'artifact', ref: a.id }); if (html) await saveFile(slug(a.title) + '-tile.html', html); }) },
      { label: 'Markdown', ext: 'md', sub: 'the note and the source', on: job('Markdown', async () => saveFile(b + '.md', artMd(a, await code()))) },
      { label: 'PDF', ext: 'pdf', sub: 'the note and the source', on: job('PDF', async () => saveFile(b + '.pdf', await mdToPdf(ttl, artMd(a, await code())))) },
      { label: 'Source', ext: 'txt', sub: 'the code as plain text', on: job('text', async () => saveFile(b + '.txt', await code())) }];
  },
  widget(t) {
    const w = S.objs.get(t.ref), b = slug(w.title), L = [];
    if (w.kind === 'chart') L.push({ label: 'SVG', ext: 'svg', sub: 'vector chart', on: job('SVG', async () => saveFile(b + '.svg', await widgetSvg(w))) }, { label: 'PNG', ext: 'png', sub: 'raster at 2×', on: job('PNG', async () => saveFile(b + '.png', dataUrlBytes(await svgToPng(await widgetSvg(w))))) });
    else L.push({ label: 'SVG', ext: 'svg', sub: 'the widget as one picture', on: job('SVG', async () => saveFile(b + '.svg', snapToSvg(await widgetSnapshot(w, { width: 760 }), 760))) });
    L.push(
      { label: 'HTML', ext: 'html', sub: 'the widget tile, interactive', on: job('HTML', async () => { const html = await exportBundle({ view: 'widget', ref: w.id }); if (html) await saveFile(b + '.html', html); }) },
      { label: 'HTML, no scripts', ext: 'html', sub: 'static snapshot with current values', on: job('HTML', async () => saveFile(b + '-static.html', htmlDoc(w.title, (await widgetSnapshot(w)).html))) },
      { label: 'Markdown', ext: 'md', sub: 'the data and current values', on: job('Markdown', () => saveFile(b + '.md', `# ${w.title}\n\n${widgetMd(w)}\n`)) },
      { label: 'PDF', ext: 'pdf', sub: 'one page', on: job('PDF', async () => saveFile(b + '.pdf', await mdToPdf(w.title, (w.kind === 'chart' ? `![${w.title}](${await svgToPng(await widgetSvg(w))})\n\n` : '') + widgetMd(w)))) });
    return L;
  },
  image(t) {
    // an asset-backed image (after a reload) has a /_blob/ src: its saved mime says what it is
    const im = S.objs.get(t.ref), mt = im.mime || mimeOf(im.src), sub = mt.split('/')[1] || '', b = slug(im.title);
    const ext = /jpe?g/.test(sub) ? 'jpg' : /^(png|gif|webp)$/.test(sub) ? sub : 'png';
    return [
      { label: 'HTML', ext: 'html', sub: 'the image tile', on: job('HTML', async () => { const html = await exportBundle({ view: 'image', ref: im.id }); if (html) await saveFile(b + '.html', html); }) },
      { label: ext.toUpperCase(), ext, sub: 'the original, ' + fmtBytes(im.bytes), on: job(ext.toUpperCase(), async () => saveFile(b + '.' + ext, dataUrlBytes(await dataUrlOf(im.src)))) },
      { label: 'PDF', ext: 'pdf', sub: 'one A4 page', on: job('PDF', async () => saveFile(b + '.pdf', await mdToPdf(im.title, `![${im.w} × ${im.h} · ${im.source}](${await dataUrlOf(im.src)})\n\n${im.desc ? cap(im.desc) + '.' : ''}`))) },
      { label: 'SVG', ext: 'svg', sub: 'the image wrapped in SVG', on: job('SVG', async () => { const src = await dataUrlOf(im.src); return saveFile(b + '.svg', `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${im.w}" height="${im.h}" viewBox="0 0 ${im.w} ${im.h}"><image width="${im.w}" height="${im.h}" href="${src}" xlink:href="${src}"/></svg>\n`); }) }];
  },
  inspector(t) {
    const c = S.objs.get(t.ref || focusedChatId()); if (!c) return [];
    const b = slug(c.title) + '-events';
    return [
      { label: 'JSON', ext: 'json', sub: c.events.length + ' events', on: job('JSON', () => saveFile(b + '.json', JSON.stringify(c.events, null, 1))) },
      { label: 'CSV', ext: 'csv', sub: 'one row per event', on: job('CSV', () => saveFile(b + '.csv', 't,type,category,message,summary\n' + c.events.map(e => [e.t.toFixed(3), e.type, e.cat, e.msg || '', e.sum || ''].map(csvCell).join(',')).join('\n') + '\n')) },
      { label: 'Markdown', ext: 'md', sub: 'a table', on: job('Markdown', () => saveFile(b + '.md', `# Events · ${c.title}\n\n| t | type | summary |\n| --- | --- | --- |\n` + c.events.map(e => `| +${e.t.toFixed(3)} | ${e.type} | ${String(e.sum || '').replace(/\|/g, '\\|')} |`).join('\n') + '\n')) }];
  },
  library() {
    const objs = [...S.objs.values()];
    return [
      { label: 'Markdown', ext: 'md', sub: objs.length + ' objects', on: job('Markdown', () => saveFile('library.md', '# Library\n\n' + objs.map(o => `- ${o.title} · ${o.type}`).join('\n') + '\n')) },
      { label: 'CSV', ext: 'csv', sub: 'id, type, title', on: job('CSV', () => saveFile('library.csv', 'id,type,title\n' + objs.map(o => [o.id, o.type, o.title].map(csvCell).join(',')).join('\n') + '\n')) }];
  },
  starters() {
    return [{ label: 'Markdown', ext: 'md', sub: 'every starter and its prompt', on: job('Markdown', () => saveFile('starters.md', '# Starters\n\n' + STARTERS.filter(s => !s.hidden).map(s => `- **${s.title}** (\`/${s.id}\`, ${s.group}): ${s.blurb}. Prompt: “${s.prompt}”`).join('\n') + '\n')) }];
  }
};
function exportItems(t) { return (EXPORTS[t.view]?.(t) || []).map(x => ({ label: x.label + (x.ext === '…' ? '' : ' · .' + x.ext), sub: x.sub, on: x.on })); }
// The export menu of one tab at an anchor (an element or {x, y}). The image
// lightbox's Export… called this before it existed.
function exportMenuFor(t, anchor) { openMenu(anchor, [{ group: 'Export ' + tabTitle(t) }, ...exportItems(t)]); }
function tabMenu(t, tile) {
  const items = [...(shareable(t) ? [{ label: shareOf(t.ref) ? 'Sharing…' : 'Share…', sub: shareOf(t.ref) ? 'who can open it, the link, invites' : 'a link, and who can open it', on: () => openShareDialog(t) }, 'sep'] : []),
    { group: 'Export ' + tabTitle(t) }, ...exportItems(t), 'sep'];
  if (tile && !tile.virtual && tile.tabs.length > 1) items.push({ label: 'Move to a new tile on the right', on: () => placeTab(t.key, tile, 'r') }, { label: 'Move to a new tile below', on: () => placeTab(t.key, tile, 'b') }, { label: 'Close the other tabs here', on: () => tile.tabs.filter(k => k !== t.key).forEach(k => closeTab(k)) });
  items.push({ label: 'Close', on: () => closeTab(t.key) });
  return items;
}
