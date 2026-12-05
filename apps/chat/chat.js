// chat.js: the rules of the chat room, shared by the page (window.ChatCore),
// the actor (require('./chat.js')) and the node tests. No DOM, no Intl, no
// TextEncoder: the actor runs on goja.
(function (root, factory) {
  const C = factory();
  if (typeof module === 'object' && module.exports) module.exports = C;
  else root.ChatCore = C;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = {
    name: 32,            // characters of a display name
    text: 2000,          // characters of a person's message
    botText: 16000,      // characters of the bot's answer kept in the room
    error: 300,          // characters of a failure note
    perMinute: 30,       // messages one person may post per minute
    contextMessages: 50, // messages of the room sent to the bot as context
    contextBytes: 32768, // bytes of that context
    staleMs: 90000,      // a bot reply not updated for this long counts as interrupted
  };

  const BOT_NAME = 'llm';
  const RESERVED = ['llm', 'bot', 'system', 'admin'];

  // Collapse whitespace, drop control characters, trim, cut to max.
  function squash(s, max) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  // A display name: 1..32 characters, one line, not one of the reserved
  // names (so nobody can pass for the bot). Returns {name, key} or {error}.
  function cleanName(raw) {
    const name = squash(raw, LIMITS.name + 1);
    if (!name) return { error: 'pick a name' };
    if (name.length > LIMITS.name) return { error: 'a name is at most ' + LIMITS.name + ' characters' };
    const key = nameKey(name);
    if (RESERVED.indexOf(key.replace(/^@/, '')) >= 0) return { error: '"' + name + '" is reserved' };
    return { name, key };
  }

  // Two names that differ only in case or spacing are the same name.
  function nameKey(name) { return squash(name, 200).toLowerCase(); }

  // A message: keep newlines, drop other control characters, trim the ends.
  // Returns {text} or {error}.
  function cleanText(raw) {
    const text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\n{4,}/g, '\n\n\n').trim();
    if (!text) return { error: 'empty message' };
    if (text.length > LIMITS.text) return { error: 'a message is at most ' + LIMITS.text + ' characters' };
    return { text };
  }

  // Does the text address the bot? "@llm" as a word, any case; not "@llms"
  // or "me@llm.org".
  function mentionsLlm(text) { return /(^|[^\w@.])@llm(?![\w-])/i.test(String(text || '')); }

  // A document id that sorts by time: 9 base-36 digits of ms, then a random
  // tail, so ties in one millisecond stay unique.
  function messageId(now, rand) {
    const r = rand || Math.random;
    let tail = '';
    for (let i = 0; i < 6; i++) tail += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(r() * 36)];
    return Number(now).toString(36).padStart(9, '0') + '-' + tail;
  }

  // UTF-8 length of a string, without TextEncoder.
  function utf8Bytes(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(at) { const d = new Date(at); return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()); }

  // The name to show for a message: the author's current name, else the
  // name they had when they wrote it.
  function authorName(m, names) {
    return (names && names[m.author]) || m.name || 'someone';
  }

  // One transcript line for the bot's context.
  function contextLine(m, names) {
    if (m.kind === 'llm') {
      const asker = (names && names[m.askedBy]) || m.name || 'someone';
      const body = m.status === 'failed' ? '(no answer: ' + (m.error || 'failed') + ')' : (m.text || '(no answer yet)');
      return '[' + hhmm(m.at) + '] ' + BOT_NAME + ' (answering ' + asker + '): ' + body;
    }
    return '[' + hhmm(m.at) + '] ' + authorName(m, names) + ': ' + m.text;
  }

  // The room's recent transcript for the bot: the last `contextMessages`
  // messages before (and not including) `skipIds`, oldest first, cut from
  // the oldest end to `contextBytes`. `messages` is in time order.
  function buildContext(messages, names, opts) {
    const o = Object.assign({ max: LIMITS.contextMessages, bytes: LIMITS.contextBytes, skip: [] }, opts || {});
    const skip = new Set(o.skip);
    const lines = messages.filter((m) => !skip.has(m.id)).slice(-o.max).map((m) => contextLine(m, names));
    const head = 'The chat room so far (oldest first, times UTC):';
    let total = utf8Bytes(head) + 1;
    const kept = [];
    for (let i = lines.length - 1; i >= 0; i--) {
      const n = utf8Bytes(lines[i]) + 1;
      if (total + n > o.bytes) break;
      total += n;
      kept.unshift(lines[i]);
    }
    if (!kept.length) return head + '\n(no earlier messages)';
    return head + '\n' + kept.join('\n');
  }

  const SYSTEM = [
    'You are "llm", a participant in a small group chat. Several people talk in the room;',
    'a person addresses you by writing @llm. You answer that person, by name when it helps,',
    'in the room where everyone reads along.',
    'Each message you get starts with the name of the person who wrote it. The recent room',
    'transcript comes after the message, as context: use it to know who is here and what',
    'they talked about, but answer only the message addressed to you.',
    'Be concise and friendly: a few sentences, plain text, no headings. Use short lists only',
    'when they really help. If you are unsure, say so.',
  ].join(' ');

  // The prompt sent to the agent: who is asking, then what they wrote.
  function promptFor(name, text) { return name + ': ' + text; }

  // Explain an agent failure to the person, in one sentence.
  function explainError(e) {
    const code = (e && e.code) || '';
    switch (code) {
      case 'permission_denied': return 'you have no LLM access on this server';
      case 'quota_exceeded': return 'your LLM budget for this month is used up';
      case 'budget_exceeded': return 'the budget of this login is used up';
      case 'not_granted': return 'the bot is switched off for you in this app';
      case 'not_declared': return 'this app does not declare the agent capability';
      case 'unavailable': return 'the server has no model right now';
      case 'run_active': return 'your previous question is still being answered';
      case 'cancelled': return 'stopped';
      case 'session_expired': return 'the page expired: reload it';
      case 'prompt_too_large': return 'the message is too long for the bot';
      default: return (e && e.message ? String(e.message) : 'the bot failed').slice(0, LIMITS.error);
    }
  }

  // Why the bot is not available to this viewer, from agent and limits().
  function unavailableReason(agent, limits) {
    if (!agent) return 'the bot is not available to you here (the app\'s LLM policy is off for your audience, or you are not admitted)';
    if (!limits) return 'the bot could not be reached';
    if (limits.available === false) return 'the server has no model configured';
    if (limits.allowed === false) return 'you have no LLM access on this server';
    if (limits.remaining === 0) return 'your LLM budget for this month is used up';
    return '';
  }

  // Calls fn(value) at most once per `ms`, always delivering the last value;
  // flush() delivers a pending value now. now() and the timer are injected
  // for the tests.
  function throttle(fn, ms, clock) {
    const c = clock || { now: () => Date.now(), set: (f, d) => setTimeout(f, d), clear: (t) => clearTimeout(t) };
    let last = 0, timer = null, pending, has = false;
    function fire() {
      timer = null;
      if (!has) return;
      has = false; last = c.now();
      fn(pending);
    }
    return {
      push(v) {
        pending = v; has = true;
        const wait = ms - (c.now() - last);
        if (wait <= 0) { if (timer) { c.clear(timer); timer = null; } fire(); }
        else if (!timer) timer = c.set(fire, wait);
      },
      flush() { if (timer) { c.clear(timer); timer = null; } fire(); },
      cancel() { if (timer) { c.clear(timer); timer = null; } has = false; },
    };
  }

  // Is a bot reply still in flight (and not abandoned)?
  function inFlight(m, now) {
    return m.kind === 'llm' && (m.status === 'pending' || m.status === 'streaming') && now - (m.updatedAt || m.at) < LIMITS.staleMs;
  }

  // A stable hue per id, for name colours.
  function hue(id) {
    let h = 0;
    const s = String(id || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }

  return { LIMITS, BOT_NAME, SYSTEM, squash, cleanName, nameKey, cleanText, mentionsLlm, messageId, utf8Bytes, hhmm, authorName, contextLine, buildContext, promptFor, explainError, unavailableReason, throttle, inFlight, hue };
});
