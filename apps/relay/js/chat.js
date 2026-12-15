/* ---------- markdown ---------- */
const KW = new Set('const let var function return await async if else for of in new class import export default from true false null undefined this while try catch throw typeof yield'.split(' '));
function hl(code, lang) {
  if (lang === 'yaml' || lang === 'yml') return code.split('\n').map(l => {
    const m = l.match(/^(\s*-?\s*)([\w./$@-]+)(:)(.*)$/);
    if (/^\s*#/.test(l)) return `<span class="tc">${esc(l)}</span>`;
    return m ? `${esc(m[1])}<span class="tk">${esc(m[2])}</span>${m[3]}<span class="ts">${esc(m[4])}</span>` : esc(l);
  }).join('\n');
  if (lang && !/^(js|javascript|ts|json|jsx)$/.test(lang)) return esc(code);
  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\.|[^`\\])*`?)|(\b\d[\d_.]*\b)|(=>)|([A-Za-z_$][\w$]*)|([{}()[\];,.:?+\-*/%=<>!&|^~])/g;
  let out = '', last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index)); last = re.lastIndex; const t = m[0];
    if (m[1]) out += `<span class="tc">${esc(t)}</span>`;
    else if (m[2]) out += `<span class="ts">${esc(t)}</span>`;
    else if (m[3]) out += `<span class="tn">${esc(t)}</span>`;
    else if (m[4]) out += '<span class="te">=&gt;</span>';
    else if (m[5]) out += KW.has(t) ? `<span class="tk">${t}</span>` : esc(t);
    else out += `<span class="tp">${esc(t)}</span>`;
  }
  return out + esc(code.slice(last));
}
function inline(s) {
  return esc(s).split(/(`[^`]*`)/).map(seg => {
    if (/^`[^`]*`$/.test(seg)) return `<code>${seg.slice(1, -1)}</code>`;
    return seg
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>')
      .replace(/(^|[\s(])_([^_\s][^_]*?)_(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>')
      .replace(/\[\^(\d+)\]/g, '<sup class="cite" data-n="$1">$1</sup>')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\[([^\]]+)\]\(obj:([\w-]+)\)/g, '<a class="olink" data-ref="$2">$1</a>');
  }).join('');
}
function codeBlock(code, lang, open) {
  return `<div class="cb"><div class="cbh"><span>${esc(lang || 'text')}</span><button class="link cpy">Copy</button></div><pre class="src">${hl(code, lang)}${open ? '<span class="caret"></span>' : ''}</pre></div>`;
}
function md(src, live) {
  const L = String(src || '').replace(/\r/g, '').split('\n');
  let out = '', i = 0; const para = [];
  const fp = () => { if (para.length) { out += '<p>' + inline(para.join(' ')) + '</p>'; para.length = 0; } };
  while (i < L.length) {
    const l = L[i]; let m;
    if ((m = l.match(/^```\s*(\w*)/))) {
      fp(); const buf = []; i++;
      while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++]);
      const open = i >= L.length; i++;
      out += codeBlock(buf.join('\n'), m[1], open && live); continue;
    }
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { fp(); const n = Math.min(5, m[1].length + 1); out += `<h${n}>${inline(m[2])}</h${n}>`; i++; continue; }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      fp(); const ordered = /^\s*\d+\./.test(l); let html = '', depth = 0;
      while (i < L.length && /^\s*([-*]|\d+\.)\s+/.test(L[i])) {
        const ind = L[i].match(/^\s*/)[0].length >= 2 ? 1 : 0;
        let txt = L[i].replace(/^\s*([-*]|\d+\.)\s+/, '');
        let cls = '';
        const tm = txt.match(/^\[( |x)\]\s+(.*)/);
        if (tm) { cls = ' class="task"'; txt = `<span class="box${tm[1] === 'x' ? ' x' : ''}"></span>` + inline(tm[2]); } else txt = inline(txt);
        if (ind > depth) { html = html.replace(/<\/li>$/, ''); html += ordered ? '<ol>' : '<ul>'; depth = 1; }
        else if (ind < depth) { html += (ordered ? '</ol>' : '</ul>') + '</li>'; depth = 0; }
        html += `<li${cls}>${txt}</li>`; i++;
      }
      if (depth) html += (ordered ? '</ol>' : '</ul>') + '</li>';
      out += (ordered ? '<ol>' : '<ul>') + html + (ordered ? '</ol>' : '</ul>'); continue;
    }
    if (/^\|/.test(l) && /^\|?\s*:?-{2,}/.test(L[i + 1] || '')) {
      fp(); const cells = r => r.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim());
      const head = cells(l); i += 2; let rows = '';
      while (i < L.length && /^\|/.test(L[i])) { rows += '<tr>' + cells(L[i]).map(c => `<td>${inline(c)}</td>`).join('') + '</tr>'; i++; }
      out += `<div class="tw"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`; continue;
    }
    if (/^>\s?/.test(l)) { fp(); const buf = []; while (i < L.length && /^>\s?/.test(L[i])) buf.push(L[i++].replace(/^>\s?/, '')); out += `<blockquote>${inline(buf.join(' '))}</blockquote>`; continue; }
    if (/^-{3,}\s*$/.test(l)) { fp(); out += '<hr>'; i++; continue; }
    if (!l.trim()) { fp(); i++; continue; }
    para.push(l.trim()); i++;
  }
  fp();
  if (live) out = out.replace(/(<\/(p|li|td)>)(?![\s\S]*<\/(p|li|td)>)/, '<span class="caret"></span>$1');
  return out;
}
function mdEl(src, live, cls = 'md') { return h('div', { class: cls, html: md(src, live) }); }

/* ---------- message model helpers ---------- */
const curParts = m => m.branches[m.bi];
function partsText(m) { return curParts(m).filter(p => p.t === 'text').map(p => p.md).join('\n\n'); }

/* ---------- transcript view ---------- */
VIEWS.chat = t => {
  const c = S.objs.get(t.ref);
  const el = h('div', { class: 'view chatv' });
  const ttl = h('b', { class: 'ttl' }), cnt = h('span', { class: 'dim' });
  const bar = h('div', { class: 'bar' }, ttl, cnt, h('span', { class: 'sp' }), ...(READONLY ? [] : [
    h('button', { class: 'btn sm', title: 'Raw stream events for this chat', onclick: () => openTab('inspector', c.id, { side: true, from: t.key }) }, '≡ Events'),
    h('button', { class: 'btn sm', title: 'Send a starter prompt here', onclick: e => openMenu(e.currentTarget, STARTERS.filter(s => !s.hidden).map(s => ({ label: s.title, sub: s.group, on: () => runStarter(c, s.id) }))) }, '▸ Starters ▾'),
    h('button', { class: 'btn sm', title: 'Remove every message of this chat (the model also forgets: a new conversation starts)', onclick: () => clearChat(c) }, 'Clear'),
    h('button', { class: 'btn sm shb', onclick: () => openShareDialog(t) })]));
  // the Share button follows whether this chat is shared (share.js emits 'shares')
  const shb = $('.shb', bar);
  const shareBtn = () => { if (!shb) return; const on_ = !!shareOf(c.id); shb.hidden = !shareable(t); shb.classList.toggle('pri', on_); shb.textContent = on_ ? '⤴ Shared' : '⤴ Share'; shb.title = on_ ? 'Shared: manage who can open it' : 'Share this chat by link'; };
  shareBtn();
  const offShare = on('shares', shareBtn);
  const log = h('div', { class: 'log sc' }), col = h('div', { class: 'col' });
  log.append(col);
  const comp = READONLY ? { el: null, sync() {} } : composer(c);   // an export has no composer
  el.append(bar, log); if (comp.el) el.append(comp.el);
  const nodes = new Map();
  let stick = true, emptyEl = null, depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  el.addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; el.classList.add('over'); } });
  el.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  el.addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; el.classList.remove('over'); } });
  el.addEventListener('drop', e => { if (!hasFiles(e) || READONLY) return; e.preventDefault(); depth = 0; el.classList.remove('over'); addFiles(c, e.dataTransfer.files); });
  log.addEventListener('scroll', () => { stick = log.scrollHeight - log.scrollTop - log.clientHeight < 60; });
  log.addEventListener('click', e => {
    const cp = e.target.closest('.cpy'); if (cp) { copyText(cp.closest('.cb').querySelector('pre').textContent); return; }
    const a = e.target.closest('.olink'); if (a) { const o = S.objs.get(a.dataset.ref); if (o) openTab(o.type, o.id, { side: true, from: t.key }); }
  });
  function sync() {
    ttl.textContent = c.title;
    cnt.textContent = c.msgs.length ? c.msgs.length + (c.msgs.length === 1 ? ' message' : ' messages') : '';
    if (!c.msgs.length) {
      nodes.forEach(n => n.el.remove()); nodes.clear();
      if (!emptyEl) { emptyEl = emptyState(c); col.append(emptyEl); }
    } else if (emptyEl) { emptyEl.remove(); emptyEl = null; }
    const ids = new Set(c.msgs.map(m => m.id));
    for (const [id, n] of nodes) if (!ids.has(id)) { n.el.remove(); nodes.delete(id); }
    let prev = null;
    for (const m of c.msgs) {
      let n = nodes.get(m.id);
      if (!n) { n = { el: h('div', { class: 'msg ' + m.role }), parts: [] }; n.head = h('div', { class: 'who' }); n.body = h('div', { class: 'mb' }); n.foot = h('div', { class: 'mf' }); n.el.append(n.head, n.body, n.foot); nodes.set(m.id, n); }
      if (prev ? prev.nextSibling !== n.el : col.firstChild !== n.el) prev ? prev.after(n.el) : col.prepend(n.el);
      renderMsg(c, m, n); prev = n.el;
    }
    if (stick) log.scrollTop = log.scrollHeight;
    comp.sync();
  }
  const off = on('obj:' + c.id, sync);
  const offm = on('model', () => comp.sync());
  if (!c.loaded && c.persisted) { ST.loadMsgs(c).catch(e => toast('Could not load ' + c.title + ': ' + (e.code || e.message), true)); }
  sync();
  return { el, destroy: () => { off(); offm(); offShare(); }, shown: () => { if (stick) log.scrollTop = log.scrollHeight; } };
};
function emptyState(c) {
  if (READONLY) return h('div', { class: 'empty' }, h('p', { class: 'dim' }, 'This chat was empty.'));
  const picks = ['widgets', 'artifact', 'doc', 'form', 'agents', 'vision', 'imgedit', 'code'].map(id => STARTERS.find(x => x.id === id)).filter(Boolean);
  if (c.persisted && !c.loaded) return h('div', { class: 'empty' }, h('p', { class: 'dim' }, 'Loading this chat…'));
  return h('div', { class: 'empty' },
    h('h2', null, AG.available ? 'Ask for anything; the answer can be more than text' : 'The model is not available'),
    h('p', null, AG.available
      ? 'Replies can stream reasoning, run steps, draw widgets, build artifacts, write docs, ask you questions and work on images. Try a starter, or type your own. Attach images with + Image, paste them, or drop files here. Right-click a tab to export it.'
      : (AG.reason || 'The model is not available here.') + ' Your work is still here to browse and export.'),
    AG.available && h('div', { class: 'sugg' }, picks.map(s => h('button', { onclick: () => runStarter(c, s.id) }, h('b', null, s.title), h('span', null, s.blurb)))));
}
function clearChat(c) {
  c.queue = [];                     // nothing queued is sent into the cleared chat
  if (c.run) stopChat(c);           // its last save is skipped: the message is no longer in c.msgs
  const n = c.msgs.length;
  for (let i = 0; i < Math.max(n, c.count || 0); i++) ST.remove(ST.path('msgs', c.id + '.' + i));
  c.msgs = []; c.events = []; c.t0 = now(); c.count = 0;
  c.branchSeq = (c.branchSeq || 0) + 1; c.branch = c.branchSeq;   // a new server conversation
  ST.saveChat(c); touch(c.id); emit('objs');
}
function renderMsg(c, m, n) {
  if (m.role === 'user') {
    n.head.textContent = 'You';
    const ps = curParts(m), k = ps.map(p => p.t === 'images' ? p.ids.join(',') : p.md).join('|');
    n.head.textContent = 'You';
    if (n.key !== k) { n.key = k; n.body.textContent = ''; for (const p of ps) n.body.append(p.t === 'images' ? thumbs(p.ids, 'in-user') : h('div', { class: 'ut' }, p.md)); }
    n.foot.hidden = true; return;
  }
  n.head.textContent = '';
  add(n.head, [h('span', null, m.agent || 'Relay'), h('span', null, '·'), h('span', { title: 'the model that answered' }, m.modelName || RelayCore.TIER_LABEL[RelayCore.TIERS[m.model]] || m.model || ''),
    m.status === 'streaming' && h('span', null, '· streaming'), m.status === 'stopped' && h('span', null, '· stopped'), m.status === 'error' && h('span', { style: { color: 'var(--accent)' } }, '· failed')]);
  const parts = curParts(m);
  if (n.branch !== m.bi) { n.body.textContent = ''; n.parts = []; n.branch = m.bi; }
  parts.forEach((p, i) => {
    const pn = n.parts[i];
    if (!pn || pn.p !== p || pn.v !== p.v) {
      const el = renderPart(c, m, p);
      if (pn) pn.el.replaceWith(el); else n.body.append(el);
      n.parts[i] = { p, v: p.v, el };
      p.after?.(el);
    }
  });
  while (n.parts.length > parts.length) n.parts.pop().el.remove();
  n.foot.textContent = '';
  n.foot.hidden = EXPORTING || m.status === 'streaming';
  if (m.status !== 'streaming' && !EXPORTING) {
    const nb = m.branches.length;
    add(n.foot, [
      nb > 1 && h('span', { class: 'row', style: { gap: '0' } },
        h('button', { disabled: m.bi === 0, title: 'Previous version', onclick: () => { m.bi--; touch(c.id); } }, '‹'),
        h('span', null, `${m.bi + 1}/${nb}`),
        h('button', { disabled: m.bi === nb - 1, title: 'Next version', onclick: () => { m.bi++; touch(c.id); } }, '›')),
      h('span', { title: (m.rounds || 0) + ' model rounds; input tokens include ' + (m.images?.length || 0) + ' image(s)' }, fmtMs(m.ms || 0) + ' · ' + (m.inTok || 0) + ' in · ' + (m.tokens || 0) + ' out'),
      h('button', { onclick: () => copyText(partsText(m)) }, 'Copy'),
      !READONLY && h('button', { disabled: !!c.run || !AG.available, title: 'Answer again as a new version (a new conversation on the server, given the chat so far)', onclick: () => regenerate(c, m) }, 'Regenerate'),
      !READONLY && h('button', { onclick: () => openTab('inspector', c.id, { side: true }) }, 'Events')]);
  }
}
// A chat's server conversation is keyed by model, thinking level and branch.
// After a switch, going back to a model used before would resume its old
// conversation, which never saw the turns in between: start a new one
// instead, which the next message seeds with the whole transcript.
function newConversation(c) { c.branchSeq = (c.branchSeq || 0) + 1; c.branch = c.branchSeq; }
function renderPart(c, m, p) {
  const R = Object.hasOwn(PARTS, p.t) ? PARTS[p.t] : null; if (!R) return h('div', { class: 'note' }, '[' + p.t + ']');
  try { return R(c, m, p); }
  catch (e) { console.warn('could not draw a part', p.t, e); return h('div', { class: 'note' }, '[a ' + p.t + ' part that could not be drawn]'); }
}
const PARTS = {
  text(c, m, p) {
    const el = mdEl(p.md, p.live);
    const src = curParts(m).find(x => x.t === 'cites');
    if (src) $$('.cite', el).forEach(s => { const it = src.list[+s.dataset.n - 1]; if (it) s.title = it.title + ' · ' + it.domain; });
    return el;
  },
  think(c, m, p) {
    const open = EXPORTING || (p.open ?? !p.done);
    const sec = ((p.t1 || now()) - p.t0) / 1000;
    const el = h('div', { class: 'think' + (p.done ? '' : ' live') },
      h('button', { class: 'hd', 'aria-expanded': String(open), onclick: () => { p.open = !open; bump(p); } },
        h('i', { class: 'dot' }), h('span', { class: 'lb' }, p.done ? `Thought for ${sec.toFixed(1)} s` : 'Thinking'), h('span'), h('span', { class: 'dim' }, open ? '▾' : '▸')),
      open && h('div', { class: 'tx' }, p.text));
    if (open && !p.done) p.after = e => { const tx = $('.tx', e); if (tx) tx.scrollTop = tx.scrollHeight; };
    else p.after = null;
    return el;
  },
  tool(c, m, p) {
    const st = p.state, open = EXPORTING || (p.open ?? (st === 'input' || st === 'ask' || st === 'err'));
    const ms = st === 'ask' ? 'waiting for you' : st === 'declined' ? 'declined' : st === 'stopped' ? 'stopped' : st === 'input' ? 'writing' + (p.raw ? ' · ' + p.raw.length + ' chars' : '') : st === 'pending' ? 'queued' : fmtMs(p.ms ?? (p.tr ? now() - p.tr : 0));
    const el = h('div', { class: 'tool ' + st },
      h('button', { class: 'hd', 'aria-expanded': String(open), onclick: () => { p.open = !open; bump(p); } },
        h('i', { class: 'dot' }), h('b', { class: 'nm' }, p.name), h('span', { class: 'first' }, p.label || firstLine(p.input)), h('span', { class: 'ms' }, ms + (p.images?.length ? ' · ' + p.images.length + (p.images.length > 1 ? ' images' : ' image') : ''))));
    if (p.images?.length) el.append(thumbs(p.images, 'in-tool'));
    if (open) {
      const bd = h('div', { class: 'bd' });
      bd.append(h('pre', { class: 'src', html: hl(p.input, p.lang || 'js') + (st === 'input' ? '<span class="caret"></span>' : '') }));
      if (p.output != null) bd.append(h('pre', { class: 'res' + (st === 'err' ? ' bad' : '') }, p.output));
      if (st === 'ask' && !READONLY) bd.append(h('div', { class: 'row' },
        h('button', { class: 'btn pri sm', onclick: () => p._resolve?.(true) }, 'Run this step'),
        h('button', { class: 'btn sm', onclick: () => p._resolve?.(false) }, 'Decline'),
        h('span', { class: 'note' }, p.writes ? 'this step changes your workspace' : 'Ask mode: every step waits for you')));
      el.append(bd);
    }
    return el;
  },
  widget(c, m, p) {
    const w = S.objs.get(p.wid); if (!w) return h('div', { class: 'note' }, 'A widget that is no longer in the workspace');
    w.part = p; p._c = c.id;
    if (w.location === 'tile' && !EXPORTING) return h('div', { class: 'moved' }, h('span', { style: { color: 'var(--ui)' } }, '◇'), h('span', null, w.title + ' is in a tile'),
      h('button', { class: 'link', onclick: () => openTab('widget', w.id) }, 'show it'),
      h('button', { class: 'link', onclick: () => { const tt = tabFor('widget', w.id); closeTab(tt.key); } }, 'bring it back here'));
    const body = h('div', { class: 'wb' });
    const grip = h('button', { class: 'grip', title: 'Drag into the dock to give this widget its own tile' }, '⠿ drag out');
    grip.addEventListener('pointerdown', e => startDrag(e, { kind: 'widget', wid: w.id }, '◇ ' + w.title));
    const el = h('div', { class: 'wg' }, h('div', { class: 'wh' }, h('span', { class: 'g' }, '◇'), h('b', null, w.title), h('span', null, w.kind), h('span', { class: 'sp' }), grip,
      h('button', { class: 'grip', title: 'Open in a tile beside the chat', onclick: () => { w.location = 'tile'; bump(p); openTab('widget', w.id, { side: true }); } }, '↗ tile')), body);
    WIDGETS[w.kind](body, w, 'inline');
    persistWidget(body, w);
    return el;
  },
  artifact(c, m, p) {
    const a = S.objs.get(p.aid);
    if (!a) return h('div', { class: 'note' }, 'An artifact that is no longer in the workspace');
    const v = a.versions[a.versions.length - 1];
    const el = h('div', { class: 'card art' + (v.building ? ' building' : ''), title: 'Click Open, or drag into the dock' },
      h('div', { class: 'ci' }, '▢'),
      h('div', { class: 'cm' }, h('b', null, a.title), h('span', null, `app · v${a.versions.length}${v.building ? ' · building' : ''} · ${v.lines ?? String(v.code || '').split('\n').length} lines`)),
      h('div', { class: 'ca' }, h('button', { class: 'btn sm', onpointerdown: e => e.stopPropagation(), onclick: () => openTab('artifact', a.id, { side: true }) }, 'Open')));
    el.addEventListener('pointerdown', e => startDrag(e, { kind: 'open', view: 'artifact', ref: a.id }, '▢ ' + a.title));
    return el;
  },
  doc(c, m, p) {
    const d = S.objs.get(p.did);
    if (!d) return h('div', { class: 'note' }, 'A doc that is no longer in the workspace');
    const pend = d.sections.filter(s => s.state !== 'done').length;
    const el = h('div', { class: 'card dk' + (pend && c.run ? ' building' : '') },
      h('div', { class: 'ci' }, '¶'),
      h('div', { class: 'cm' }, h('b', null, d.title), h('span', null, `doc · ${d.sections.length} sections${pend ? ' · ' + pend + ' to write' : ''} · rev ${d.rev}`)),
      h('div', { class: 'ca' }, h('button', { class: 'btn sm', onpointerdown: e => e.stopPropagation(), onclick: () => openTab('doc', d.id, { side: true }) }, 'Open')));
    el.addEventListener('pointerdown', e => startDrag(e, { kind: 'open', view: 'doc', ref: d.id }, '¶ ' + d.title));
    return el;
  },
  confirm(c, m, p) {
    const done = p.state !== 'wait';
    return h('div', { class: 'ask' + (done ? ' done' : '') },
      h('div', { class: 'k' }, done ? (p.state === 'ok' ? 'Approved by you · ' + p.at : 'Declined by you · ' + p.at) : 'Needs your approval'),
      h('p', null, p.title),
      p.items && h('ul', null, p.items.map(x => h('li', null, x))),
      p.foot && h('div', { class: 'note' }, p.foot),
      !done && !READONLY && h('div', { class: 'row' },
        h('button', { class: 'btn pri', onclick: () => p._resolve?.(true) }, p.yes || 'Approve'),
        h('button', { class: 'btn', onclick: () => p._resolve?.(false) }, p.no || 'Decline')));
  },
  form(c, m, p) {
    const done = p.state !== 'wait' || READONLY;   // an export shows the answers, never a waiting form
    const el = h('form', { class: 'frm' + (done ? ' done' : '') }, h('div', { class: 'k' }, p.title));
    for (const f of p.fields) {
      const id = `f-${p.id}-${f.k}`, val = p.values[f.k];
      if (f.type === 'select') el.append(h('label', { for: id }, f.label, h('select', { id, disabled: done, onchange: e => p.values[f.k] = e.target.value }, f.options.map(o => h('option', { selected: o === val }, o)))));
      else if (f.type === 'toggle') el.append(h('div', null, toggle(f.label, val, v => p.values[f.k] = v)));
      else if (f.type === 'range') {
        const out = h('b', { class: 'v' }, val + (f.unit || ''));
        el.append(h('label', { for: id }, h('span', { class: 'l' }, f.label, out), h('input', { id, type: 'range', min: f.min, max: f.max, step: f.step || 1, value: val, disabled: done, oninput: e => { p.values[f.k] = +e.target.value; out.textContent = e.target.value + (f.unit || ''); } })));
      } else if (f.type === 'daterange') el.append(h('label', null, f.label, h('div', { class: 'two' },
        h('input', { type: 'date', id: id + 'a', value: val[0], disabled: done, 'aria-label': 'From', onchange: e => val[0] = e.target.value }),
        h('input', { type: 'date', id: id + 'b', value: val[1], disabled: done, 'aria-label': 'To', onchange: e => val[1] = e.target.value }))));
      else el.append(h('label', { for: id }, f.label, h('input', { type: 'text', id, value: val, disabled: done, oninput: e => p.values[f.k] = e.target.value })));
    }
    el.append(done ? h('div', { class: 'note' }, p.state === 'wait' ? 'Not answered' : 'Sent ' + p.at) : h('div', { class: 'row' }, h('button', { class: 'btn pri', type: 'submit' }, p.submit || 'Send'), h('span', { class: 'note' }, 'the run is paused until you answer')));
    el.addEventListener('submit', e => { e.preventDefault(); if (!done) p._resolve?.(p.values); });
    if (done) $$('.tog', el).forEach(b => b.disabled = true);
    return el;
  },
  choices(c, m, p) {
    return h('div', { class: 'row' }, p.options.map(o => h('button', { class: 'btn' + (p.picked === o.label ? ' pri' : ''), disabled: p.picked != null || !!c.run || READONLY, title: READONLY ? 'This is a read-only copy' : '', onclick: () => { p.picked = o.label; bump(p); ST.saveMsgSoon(c, m); sendUser(c, o.message || o.label); } }, o.label)));
  },
  cites(c, m, p) {
    return h('div', { class: 'srcs' }, h('div', { class: 'note' }, 'Sources · sample pages, not real'), p.list.map((s, i) => h('div', null, h('span', { class: 'n' }, i + 1), h('a', { href: RelayCore.safeUrl(s.url) || null, target: '_blank', rel: 'noopener noreferrer' }, s.title), ' ', h('span', { class: 'd' }, s.domain))));
  },
  fail(c, m, p) {
    return h('div', { class: 'fail' }, h('b', null, p.title), h('span', null, p.message),
      p.retry && !READONLY && h('div', { class: 'row' }, h('button', { class: 'btn sm', disabled: !!c.run || !AG.available, onclick: () => regenerate(c, m) }, 'Retry'), h('span', { class: 'note' }, 'a retry runs as a new version of this reply')));
  },
  agents(c, m, p) {
    const el = h('div', { class: 'agents' });
    for (const id of p.ids) {
      const a = S.objs.get(id); if (!a) continue; const run = !!a.run;
      const row = h('div', { class: 'ag' + (run ? ' run' : ''), title: 'Drag into the dock, or press Open' },
        h('i', { class: 'dot' }), h('b', null, a.title), h('button', { class: 'btn sm', onpointerdown: e => e.stopPropagation(), onclick: () => openTab('chat', a.id, { side: true }) }, 'Open'),
        h('span', { class: 's' }, (run ? 'working · ' : 'done · ') + lastLine(a)));
      row.addEventListener('pointerdown', e => startDrag(e, { kind: 'open', view: 'chat', ref: a.id }, '○ ' + a.title));
      el.append(row);
    }
    return el;
  },
  receipt(c, m, p) {
    return h('div', { class: 'rcpt' + (p.undone ? ' undone' : '') }, h('b', null, p.title), h('span', { class: 'dim' }, p.sub), h('span', { class: 'sp' }),
      p.undone ? h('span', { class: 'note' }, 'undone ' + p.at) : h('button', { class: 'btn sm', onclick: () => { p.undone = true; p.at = clock(); bump(p); logEv(c, m, 'undo', { receipt: p.id }); toast('Undone: ' + p.title); } }, 'Undo'));
  },
  note(c, m, p) { return h('div', { class: 'note' }, p.text); },
  images(c, m, p) { return h('div', { class: 'imgs' }, thumbs(p.ids, p.ids.length > 2 ? '' : 'big'), p.caption && h('div', { class: 'note' }, p.caption)); }
};
function firstLine(s) { return String(s || '').split('\n').find(l => l.trim() && !/^\s*\/\//.test(l))?.trim() || String(s || '').split('\n')[0]; }

/* ---------- the model picker: tiers, then every model limits() lists ---------- */
function openModelPicker(anchor, cur, pick) {
  closeMenu();
  const models = AG.limits?.models || [];
  const RC = RelayCore;
  const q = h('input', { type: 'search', placeholder: 'Filter ' + models.length + ' models', 'aria-label': 'Filter models' });
  const list = h('div', { class: 'list' });
  const about = e => [e.images ? 'reads images' : 'text only', RC.levelsOf(e).length ? 'thinking ' + RC.levelsOf(e).filter(l => l !== 'off').join(' ') : 'no thinking'].join(' · ');
  const item = (val, label, sub) => h('button', { role: 'menuitem', class: val === cur ? 'on' : '', onclick: () => { closeMenu(); pick(val); } }, h('span', null, label), sub && h('span', { class: 's' }, sub));
  const sorted = [...models].sort((a, b) => (a.provider + '/' + a.id).localeCompare(b.provider + '/' + b.id));
  const draw = () => {
    const f = q.value.trim().toLowerCase();
    list.textContent = '';
    if (!f) {
      list.append(h('div', { class: 'gh' }, 'Tiers: the server\'s choice for each'));
      for (const k of Object.keys(RC.TIERS)) { const e = RC.modelEntry(models, k); list.append(item(k, RC.modelLabel(models, k), e && e.tier !== 'all' ? e.provider + '/' + e.id + ' · ' + about(e) : '')); }
    }
    let prov = null;
    for (const e of sorted) {
      const ref = e.provider + '/' + e.id;
      if (f && !(ref + ' ' + (e.name || '')).toLowerCase().includes(f)) continue;
      if (e.provider !== prov) { prov = e.provider; list.append(h('div', { class: 'gh' }, prov)); }
      list.append(item(ref, e.name || e.id, (e.name && e.name !== e.id ? e.id + ' · ' : '') + about(e)));
    }
    if (!list.querySelector('button')) list.append(h('div', { class: 'gh' }, models.length ? 'No model matches' : 'The server listed no models'));
  };
  q.addEventListener('input', draw);
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button')?.click(); } else if (e.key === 'Escape') closeMenu(); });
  draw();
  placeMenu(h('div', { class: 'menu mp', role: 'menu' }, q, list), anchor);
  q.focus();
  list.querySelector('button.on')?.scrollIntoView({ block: 'nearest' });
}

/* ---------- composer ---------- */
function composer(c) {
  const ta = h('textarea', { id: 'ta-' + c.id, rows: 2, placeholder: 'Message Relay, or type / for a starter', 'aria-label': 'Message' });
  const send = h('button', { class: 'btn pri' });
  const meta = h('span', { class: 'meta' });
  const slash = h('div', { class: 'slash', hidden: true });
  let sl = [], si = 0;
  const submit = () => { const v = ta.value.trim(); if (!v && !c.attach.length) return; ta.value = ''; slash.hidden = true; sendUser(c, v); };
  send.onclick = () => c.run && !ta.value.trim() && !c.attach.length ? stopChat(c) : submit();
  const att = h('div', { class: 'att', hidden: true }); let attKey = '';
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, id: 'file-' + c.id, 'aria-label': 'Choose images' });
  file.addEventListener('change', () => { addFiles(c, file.files); file.value = ''; });
  const plus = h('button', { type: 'button', class: 'btn sm', title: 'Attach images: upload, paste or drop, or pick a sample', onclick: e => openMenu(e.currentTarget, [
    { label: 'Upload images…', sub: 'or paste with Ctrl+V, or drop files on the chat', on: () => file.click() }, 'sep', { group: 'Sample images' },
    ...Object.entries(SAMPLES).map(([k, s]) => ({ label: s.title, sub: cap(s.desc), on: () => { const im = sampleImage(k, c.id); ST.saveObj(im); ST.uploadImage(im); attachTo(c.id, im.id, true); } }))]) }, '+ Image');
  ta.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/')); if (fs.length) { e.preventDefault(); addFiles(c, fs); } });
  const drawAtt = () => {
    const k = c.attach.join(','); if (k === attKey) return; attKey = k;
    att.textContent = ''; att.hidden = !c.attach.length;
    for (const id of c.attach) { const im = S.objs.get(id); if (!im) continue;
      att.append(h('div', { class: 'chip', title: im.title }, h('img', { src: im.src, alt: '', draggable: 'false' }), h('span', null, im.title, h('br'), h('span', { class: 'dim' }, `${im.w}×${im.h} · ${fmtBytes(im.bytes)} · ${imgTokens(im)} tokens`)),
        h('button', { type: 'button', class: 'x', title: 'Remove', 'aria-label': 'Remove ' + im.title, onclick: () => { c.attach = c.attach.filter(x => x !== id); touch(c.id); } }, '×'))); }
  };
  const drawSlash = () => {
    const v = ta.value; if (!v.startsWith('/') || v.includes(' ')) { slash.hidden = true; return; }
    const q = v.slice(1).toLowerCase();
    sl = STARTERS.filter(s => !s.hidden && (s.id.includes(q) || s.title.toLowerCase().includes(q))).sort((x, y) => (y.id === q) - (x.id === q) || (y.id.startsWith(q)) - (x.id.startsWith(q))).slice(0, 10);
    si = Math.min(si, Math.max(0, sl.length - 1));
    slash.textContent = ''; slash.hidden = !sl.length;
    sl.forEach((s, i) => slash.append(h('button', { class: i === si ? 'on' : '', onclick: () => { ta.value = ''; slash.hidden = true; runStarter(c, s.id); } }, h('code', null, '/' + s.id), h('span', null, s.title + ' · ' + s.blurb))));
  };
  ta.addEventListener('input', () => { si = 0; drawSlash(); });
  ta.addEventListener('keydown', e => {
    if (!slash.hidden && sl.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); si = (si + 1) % sl.length; drawSlash(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); si = (si - 1 + sl.length) % sl.length; drawSlash(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const s = sl[si]; ta.value = ''; slash.hidden = true; runStarter(c, s.id); return; }
      if (e.key === 'Escape') { slash.hidden = true; return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    else if (e.key === 'Escape' && c.run) stopChat(c);
  });
  const mode = seg([['auto', 'Auto'], ['ask', 'Ask'], ['read', 'Read-only']], c.mode, v => { c.mode = v; ST.saveChat(c); sync(); });
  // Model and Thinking are part of the session key: a change starts a new server
  // conversation, which is given the chat so far (design 7.1); newConversation
  // makes that so when going back to a model used before, too.
  const model = h('button', { type: 'button', class: 'btn sm mpick', title: 'Choose the model: a tier, or any model this server offers',
    onclick: e => openModelPicker(e.currentTarget, c.model, v => { if (v === c.model) return; c.model = v; c.level = RelayCore.fitLevel(AG.limits?.models, v, c.level); newConversation(c); ST.saveChat(c); sync(); }) });
  const think = h('select', { class: 'lvl', title: 'Thinking: auto is the server\'s default for this model', 'aria-label': 'Thinking level',
    onchange: () => { if (think.value === c.level) return; c.level = think.value; newConversation(c); ST.saveChat(c); } });
  let shownMode = c.mode, levelsKey = null;
  const el = h('div', { class: 'comp', 'data-chat': c.id }, slash, file, h('div', { class: 'in' }, att, ta,
    h('div', { class: 'row' }, plus, h('span', { class: 'ctl-l' }, 'Mode'), mode, h('span', { class: 'ctl-l hide-n' }, 'Model'), model, h('span', { class: 'mdl' }, think), meta, h('span', { class: 'sp2' }), send)));
  function sync() {
    drawAtt();
    const run = !!c.run, typed = !!ta.value.trim() || c.attach.length > 0;
    send.textContent = run ? (typed ? 'Queue' : 'Stop') : 'Send';
    send.className = 'btn ' + (run && !typed ? 'bad' : 'pri');
    send.disabled = !run && !AG.available;
    send.title = !run && !AG.available ? AG.reason : '';
    if (shownMode !== c.mode) { shownMode = c.mode; mode.set(c.mode); }
    const ms = AG.limits?.models || [];
    model.textContent = RelayCore.modelLabel(ms, c.model) + ' ▾';
    const lv = RelayCore.levelsOf(RelayCore.modelEntry(ms, c.model));
    if (levelsKey !== lv.join()) {
      levelsKey = lv.join(); think.textContent = '';
      think.append(h('option', { value: '' }, 'Thinking: auto'), ...lv.map(l => h('option', { value: l }, 'Thinking: ' + l)));
    }
    think.hidden = !lv.length;
    think.value = lv.includes(c.level) ? c.level : '';
    const q = c.queue.length;
    meta.textContent = (q ? q + ' queued · ' : '') + (c.attach.length ? c.attach.length + (c.attach.length > 1 ? ' images · ' : ' image · ') : '') + (c.mode === 'ask' ? 'each step waits for you' : c.mode === 'read' ? 'edits are blocked' : run ? 'Esc stops' : 'Enter sends');
  }
  ta.addEventListener('input', sync);
  return { el, sync };
}

/* sending, running, stopping and regenerating live in agent.js */
