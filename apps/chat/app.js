// app.js: the chat page. createRoom() holds the state and talks to slop
// (db, user, slop actions, agent); it knows nothing of the DOM, so the node
// tests drive it with fakes. mount() draws it.
(function (root, factory) {
  const A = factory(root.ChatCore || (typeof require === 'function' ? require('./chat.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = A;
  else { root.ChatApp = A; if (root.document && root.claude) A.boot(root); }
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const SESSION_KEY = 'chat:room:default';   // one session per person in this store (agent sessions are per person per store)
  const UPDATE_MS = 400;                     // how often a streaming answer is written to the room
  const SHOWN = 200;                         // messages kept on screen

  function createRoom(deps) {
    const { db, user, slop, agent } = deps;
    const now = deps.now || (() => Date.now());
    const listeners = [];
    const s = {
      me: { id: null, level: 'view' },
      myName: '',
      namesLoaded: false,
      messagesLoaded: false,
      names: {},          // visitor id -> current name
      messages: [],       // time order
      notices: [],        // [{id, at, text, warn}] local to this page
      botReason: 'checking whether the bot is available…',
      botBusy: false,
      title: 'Chat',
      error: '',
    };
    let session = null;
    let noticeSeq = 0;
    const changed = () => listeners.forEach((f) => f(s));

    function notice(text, warn) {
      s.notices.push({ id: 'n' + (++noticeSeq), at: now(), text, warn: !!warn });
      if (s.notices.length > 20) s.notices.shift();
      changed();
    }

    const canPost = () => ['interact', 'admin', 'owner'].indexOf(s.me.level) >= 0 && !!s.me.id;

    async function start() {
      const me = user ? await user.me() : null;
      if (me) s.me = { id: me.id, level: me.level || 'view' };
      const fail = (what) => (e) => { s.error = what + ' stopped: ' + (e && (e.code || e.message)); changed(); };
      db.doc('room/meta').onSnapshot((d) => { s.title = (d.exists && d.data().title) || 'Chat'; changed(); }, fail('the room title'));
      db.collection('people').onSnapshot((snap) => {
        const names = {};
        snap.docs.forEach((d) => { names[d.id] = d.data().name; });
        s.names = names;
        s.myName = (s.me.id && names[s.me.id]) || '';
        s.namesLoaded = true;
        changed();
      }, fail('the people list'));
      db.collection('messages').orderBy('at', 'desc').limit(SHOWN).onSnapshot((snap) => {
        s.messages = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).reverse();
        s.messagesLoaded = true;
        changed();
      }, fail('the message list'));
      let limits = null;
      if (agent) { try { limits = await agent.limits(); } catch (e) { limits = null; } }
      s.botReason = C.unavailableReason(agent, limits);
      changed();
    }

    async function setName(raw) {
      const n = C.cleanName(raw);
      if (n.error) throw Object.assign(new Error(n.error), { code: 'invalid_argument' });
      const r = await slop.call('setName', { name: n.name });
      s.myName = r.name;
      changed();
      return r.name;
    }

    // Post a message; when it addresses @llm and the bot is available, the
    // reply is created with it and this page streams the answer into it.
    async function send(raw) {
      const t = C.cleanText(raw);
      if (t.error) throw Object.assign(new Error(t.error), { code: 'invalid_argument' });
      const mention = C.mentionsLlm(t.text);
      const bot = mention && !s.botReason;
      if (bot && s.botBusy) throw Object.assign(new Error('the bot is still answering your previous question'), { code: 'run_active' });
      const r = await slop.call('post', { text: t.text, bot });
      if (mention && !bot) notice('@llm: ' + s.botReason + '. Your message was posted without asking the bot.', true);
      if (r.bot) ask(r.bot, r.id, t.text);   // not awaited: the answer streams in
      return r;
    }

    // Serialised botUpdate calls: each waits for the one before, so the
    // room never sees an older text after a newer one, and "done" comes last.
    let queue = Promise.resolve();
    function update(p) {
      queue = queue.then(() => slop.call('botUpdate', p)).catch((e) => { if (e && e.code === 'conflict') return; notice('Could not update the bot\'s answer: ' + (e && (e.code || e.message)), true); });
      return queue;
    }

    async function ask(botId, msgId, text) {
      s.botBusy = true; changed();
      const stream = C.throttle((t) => update({ id: botId, status: 'streaming', text: t }), UPDATE_MS, deps.clock);
      try {
        session = session || await agent.open(SESSION_KEY, { title: 'Chat room', system: C.SYSTEM });
        const context = C.buildContext(s.messages, s.names, { skip: [msgId, botId] });
        const r = await session.send(C.promptFor(s.myName || 'someone', text), {
          context,
          onText: ({ text: so }) => stream.push(so),
        });
        stream.cancel();
        await update({ id: botId, status: 'done', text: r.text, truncated: !!r.truncated });
      } catch (e) {
        stream.cancel();
        await update({ id: botId, status: 'failed', text: (e && e.text) || '', error: C.explainError(e) });
        if (e && (e.code === 'permission_denied' || e.code === 'quota_exceeded' || e.code === 'not_granted' || e.code === 'unavailable')) s.botReason = C.explainError(e);
      } finally {
        s.botBusy = false; changed();
      }
    }

    function close() { if (session) { try { session.close(); } catch (e) { /* closing */ } session = null; } }

    return {
      state: s,
      start, setName, send, close, notice, canPost,
      onChange(f) { listeners.push(f); },
      flush: () => queue,
    };
  }

  // ---- the DOM ----

  function boot(win) {
    const doc = win.document;
    const $ = (id) => doc.getElementById(id);
    (async () => {
      const [db, user, slop, agent] = await Promise.all(['db', 'user', 'slop', 'agent'].map((n) => win.claude.use(n)));
      if (!db || !slop) { $('empty').textContent = 'Open this chat through its link.'; return; }
      const room = createRoom({ db, user, slop, agent });
      mount(win, room);
      await room.start();
      win.addEventListener('pagehide', () => room.close());
    })();
  }

  function el(doc, tag, cls, text) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Text with @llm highlighted, built from text nodes (names and messages
  // are other people's input: never innerHTML).
  function fillText(doc, node, text) {
    node.textContent = '';
    const parts = String(text).split(/(@llm(?![\w-]))/i);
    parts.forEach((p, i) => { if (!p) return; node.append(i % 2 ? el(doc, 'span', 'mention', p) : doc.createTextNode(p)); });
  }

  function timeOf(at) {
    const d = new Date(at), today = new Date();
    const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === today.toDateString() ? t : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + t;
  }

  function mount(win, room) {
    const doc = win.document;
    const $ = (id) => doc.getElementById(id);
    const s = room.state;
    const log = $('log'), list = $('list'), input = $('input');
    const rows = new Map();   // message id -> li
    let stick = true;         // keep the view at the bottom
    let sending = false;

    log.addEventListener('scroll', () => { stick = log.scrollHeight - log.scrollTop - log.clientHeight < 60; });

    function nameFor(id, fallback) { return s.names[id] || fallback || 'someone'; }

    function row(m) {
      let li = rows.get(m.id);
      if (!li) {
        li = el(doc, 'li', 'msg');
        const head = el(doc, 'div', 'head');
        head.append(el(doc, 'span', 'who'), el(doc, 'span', 'badge'), el(doc, 'span', 'meta'), el(doc, 'time', 'time'));
        li.append(head, el(doc, 'div', 'text'));
        li.dataset.id = m.id;
        rows.set(m.id, li);
      }
      const [who, badge, meta, time] = li.firstChild.children;
      const body = li.lastChild;
      time.textContent = timeOf(m.at);
      if (m.kind === 'llm') {
        const stale = !C.inFlight(m, Date.now()) && (m.status === 'pending' || m.status === 'streaming');
        const status = stale ? 'failed' : m.status;
        li.className = 'msg llm ' + status;
        who.textContent = C.BOT_NAME;
        badge.textContent = 'bot';
        badge.hidden = false;
        const asker = nameFor(m.askedBy, m.name);
        meta.textContent = 'asked by ' + asker + (m.askedBy === s.me.id ? ' (you)' : '') + (m.truncated ? ' · cut short' : '');
        meta.title = 'The bot answers on the budget of the person who asked.';
        if (status === 'pending') body.textContent = 'thinking…';
        else if (status === 'failed') body.textContent = (m.text ? m.text + '\n\n' : '') + 'No answer: ' + (stale ? 'interrupted (the asker left the page)' : (m.error || 'failed'));
        else body.textContent = m.text;
      } else {
        li.className = 'msg' + (m.author === s.me.id ? ' mine' : '');
        who.textContent = nameFor(m.author, m.name);
        who.style.color = 'hsl(' + C.hue(m.author) + ' 55% 42%)';
        badge.hidden = true;
        meta.textContent = '';
        fillText(doc, body, m.text);
      }
      return li;
    }

    function noteRow(n) {
      let li = rows.get(n.id);
      if (!li) { li = el(doc, 'li', 'note' + (n.warn ? ' warn' : ''), n.text); rows.set(n.id, li); }
      return li;
    }

    function render() {
      $('title').textContent = s.title;
      doc.title = s.title;
      const people = Object.keys(s.names).length;
      $('count').textContent = people ? people + (people === 1 ? ' person' : ' people') : '';
      // the name chip and the first-visit form
      $('namechip').hidden = !s.myName;
      $('myname').textContent = s.myName;
      $('namechip').querySelector('.dot').style.background = s.me.id ? 'hsl(' + C.hue(s.me.id) + ' 55% 42%)' : '';
      if (s.namesLoaded && !s.myName && room.canPost() && $('namedlg').hidden) openName(true);
      // the composer
      const can = room.canPost() && !!s.myName;
      input.disabled = !can;
      $('sendbtn').disabled = !can || sending;
      input.placeholder = !room.canPost() ? 'You can read this room but not write in it' : (s.myName ? 'Message the room' : 'Pick a name first');
      $('hint').innerHTML = '';
      $('hint').append('Enter sends · Shift+Enter for a new line · ', el(doc, 'b', null, '@llm'), s.botReason ? ' is not available to you: ' + s.botReason : ' asks the bot' + (s.botBusy ? ' (answering you now…)' : ''));
      if (s.error) setNotice(s.error, true);
      // the messages, with this page's notices in time order
      const items = s.messages.map((m) => ({ at: m.at, li: () => row(m) })).concat(s.notices.map((n) => ({ at: n.at, li: () => noteRow(n) })));
      items.sort((a, b) => a.at - b.at);
      const keep = new Set();
      let i = 0;
      for (const it of items) {
        const li = it.li();
        keep.add(li);
        if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null);
        i++;
      }
      for (const [id, li] of rows) if (!keep.has(li)) { li.remove(); rows.delete(id); }
      $('empty').hidden = items.length > 0 || !s.messagesLoaded;
      $('empty').textContent = s.messagesLoaded ? 'No messages yet. Say hello.' : 'Loading…';
      if (!items.length && s.messagesLoaded) $('empty').hidden = false;
      if (stick) log.scrollTop = log.scrollHeight;
    }

    function setNotice(text, warn) {
      const n = $('notice');
      n.textContent = text || '';
      n.hidden = !text;
      n.className = 'notice' + (warn ? ' warn' : '');
    }

    // ---- name form ----
    function openName(first) {
      $('namedlg').hidden = false;
      $('nametitle').textContent = first ? 'What should people call you?' : 'Change your name';
      $('namecancel').hidden = first;
      $('nameform').querySelector('button.primary').textContent = first ? 'Join the chat' : 'Save';
      $('nameinput').value = s.myName || '';
      $('nameerr').textContent = '';
      setTimeout(() => $('nameinput').focus(), 0);
    }
    $('namechip').onclick = () => openName(false);
    $('namecancel').onclick = () => { $('namedlg').hidden = true; };
    $('nameform').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await room.setName($('nameinput').value);
        $('namedlg').hidden = true;
        input.focus();
      } catch (err) {
        $('nameerr').textContent = err.message || String(err.code);
      }
    };

    // ---- composer ----
    function grow() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight + 2, win.innerHeight * 0.4) + 'px'; }
    input.addEventListener('input', grow);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('send').requestSubmit(); }
    });
    $('send').onsubmit = async (e) => {
      e.preventDefault();
      if (sending || !input.value.trim()) return;
      sending = true; render();
      try {
        await room.send(input.value);
        input.value = ''; grow();
        setNotice('');
        stick = true;
      } catch (err) {
        setNotice(err.message || String(err.code), true);
      } finally {
        sending = false; render(); input.focus();
      }
    };

    room.onChange(render);
    render();
    win.setInterval(render, 15000);   // a reply whose asker left turns "interrupted" without any write
  }

  return { createRoom, mount, boot, SESSION_KEY, UPDATE_MS };
});
