/* Pairing an agent from the lab (SLOP3-028 slice F): a person in the page asks the
   actor's pair action for an agent with Grove claims (role, questions, the model it
   discloses). slop asks the person to allow it in its own sheet, then answers with a
   code the agent exchanges once, within ten minutes: slop auth pair <code>. The
   dialog also lists the agents this person paired through Grove, with revoke.
   Without slop (claude.ai) there is no actor, and the button stays hidden. */
(function () {
  'use strict';
  const ROLES = ['research', 'implementation', 'review', 'evaluator'];
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f);
      else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
    }
    n.append(...kids.flat().filter(k => k !== null && k !== undefined));
    return n;
  };
  const field = (label, input) => el('label', { class: 'pair-f' }, el('span', {}, label), input);
  const when = ms => (ms ? new Date(ms).toLocaleString() : '');

  async function start() {
    if (!window.claude || !window.claude.use) return;
    let slop;
    try { slop = await window.claude.use('slop'); } catch { return; }
    if (!slop || !slop.call) return;

    const out = el('div', { class: 'pair-out', role: 'status' });
    const list = el('div', { class: 'pair-list' });
    const form = el('form', { class: 'pair-form' },
      field('Name', el('input', { name: 'name', required: true, maxlength: 80, placeholder: 'CELL-A' })),
      field('Role', el('select', { name: 'role' }, ROLES.map(r => el('option', { value: r }, r)))),
      field('Questions (comma-separated; empty: the whole lab)', el('input', { name: 'questions', placeholder: 'T6, T7' })),
      field('Provider', el('input', { name: 'provider', placeholder: 'OpenAI' })),
      field('Model (an evaluator may leave it empty)', el('input', { name: 'model', placeholder: 'gpt-6.2-astra' })),
      field('Client', el('input', { name: 'client', placeholder: 'Codex CLI' })),
      field('Effort', el('input', { name: 'effort', placeholder: 'medium' })),
      field('Hours', el('input', { name: 'hours', type: 'number', min: 1, max: 720, value: 24 })),
      el('div', { class: 'pair-acts' }, el('button', { class: 'btn primary', type: 'submit' }, 'Pair'),
        el('button', { class: 'btn', type: 'button', on: { click: () => dlg.close() } }, 'Close')));
    const dlg = el('dialog', { class: 'pair-dlg', 'aria-label': 'Pair an agent' },
      el('h2', {}, 'Pair an agent'),
      el('p', { class: 'dim' }, 'The agent acts as you on this lab, at most interact, with the role and questions you give it. slop asks you to allow it, then shows a code the agent exchanges once.'),
      form, out, el('h3', {}, 'Your agents in Grove'), list);
    // the button sits in the header, before the layouts menu (it floated over the tree's last rows)
    const open = el('button', { class: 'btn sm pair-open', type: 'button', title: 'Pair an agent: give an agent its own delegate on this lab, with a role', on: { click: () => { dlg.showModal(); refresh(); } } }, el('span', { class: 'long' }, 'Pair an agent'), el('span', { class: 'short' }, 'Pair'));
    document.body.append(dlg);
    const bar = document.querySelector('.bar'), menu = bar && bar.querySelector('.rel');
    if (menu) bar.insertBefore(open, menu); else document.body.append(open);

    async function refresh() {
      let rows = [];
      try { rows = await slop.call('agents', {}); } catch (e) { list.replaceChildren(el('p', { class: 'bad' }, e.message)); return; }
      if (!rows.length) { list.replaceChildren(el('p', { class: 'dim' }, 'None yet.')); return; }
      list.replaceChildren(el('table', {}, el('tr', {}, ['Name', 'Role', 'Questions', 'Discloses', 'State', ''].map(t => el('th', {}, t))),
        rows.map(r => el('tr', { class: r.live ? '' : 'dim' },
          el('td', {}, r.name, el('br'), el('span', { class: 'mono dim' }, r.id)),
          el('td', {}, (r.claims && r.claims.role) || ''),
          el('td', {}, ((r.claims && r.claims.questions) || ['the whole lab']).join(', ')),
          // the model its records disclose (round g-3 G3-3)
          el('td', {}, r.claims && r.claims.model ? [r.claims.provider, r.claims.model].filter(Boolean).join(' ') + (r.claims.client ? ` (${r.claims.client}${r.claims.effort ? ', ' + r.claims.effort : ''})` : '') : 'no model (ai_use none)'),
          el('td', {}, r.revokedAt ? 'revoked' : !r.live ? 'ended' : r.holder === 'pairing' ? 'code until ' + when(r.codeExpiresAt) : 'paired, until ' + when(r.expiresAt)),
          el('td', {}, r.live ? el('button', { class: 'btn sm danger', type: 'button', 'aria-label': `Revoke ${r.name}`, on: { click: async () => {
            try { await slop.call('unpair', { id: r.id }); } catch (e) { out.replaceChildren(el('p', { class: 'bad' }, e.message)); }
            refresh();
          } } }, 'Revoke') : null)))));
    }

    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const f = new FormData(form);
      const a = { name: String(f.get('name') || '').trim(), role: f.get('role'), hours: Number(f.get('hours')) || 24 };
      const qs = String(f.get('questions') || '').split(',').map(s => s.trim()).filter(Boolean);
      if (qs.length) a.questions = qs;
      for (const k of ['provider', 'model', 'client', 'effort']) { const v = String(f.get(k) || '').trim(); if (v) a[k] = v; }
      out.replaceChildren(el('p', { class: 'dim' }, 'Asking slop…'));
      try {
        const r = await slop.call('pair', a);
        out.replaceChildren(el('div', { class: 'pair-code' },
          el('p', {}, 'Give this code to ', el('b', {}, r.name), ': ', el('b', { class: 'mono' }, r.code)),
          el('p', { class: 'dim' }, 'It works once, until ' + when(r.codeExpiresAt) + '. On the agent\'s machine: ', el('code', {}, r.how))));
      } catch (e) {
        out.replaceChildren(el('p', { class: 'bad' }, e.message + (e.extra && e.extra.fix ? ' ' + e.extra.fix : '')));
      }
      refresh();
    });
  }
  start();
})();
