// actor.js: every write to the room goes through these actions, so the
// author of a message is always the caller (ctx.visitor.id), never what the
// page claims. The db rules make `people` and `messages` write: "self"
// (only the actor writes them); see app.json.
const db = use('db');
const C = require('./chat.js');

function personOf(id) {
  const s = db.doc('people/' + id).get();
  return s.exists ? s.data() : null;
}

function needId(ctx) {
  if (!ctx.visitor.id) ctx.fail('permission_denied', 'open the room through its link to get an id');
  return ctx.visitor.id;
}

defineActor({
  actions: {
    // Set or change the caller's display name. Names are unique in the room
    // (ignoring case and spacing) and cannot be "llm".
    setName: {
      requires: 'interact',
      run(ctx, a) {
        const id = needId(ctx);
        const n = C.cleanName(a && a.name);
        if (n.error) ctx.fail('invalid_argument', n.error);
        const taken = db.collection('people').where('key', '==', n.key).limit(2).get().docs.some((d) => d.id !== id);
        if (taken) ctx.fail('conflict', '"' + n.name + '" is taken: pick another name');
        const old = personOf(id);
        db.doc('people/' + id).set({ name: n.name, key: n.key, since: (old && old.since) || ctx.now, at: ctx.now });
        return { name: n.name };
      },
    },

    // Post a message as the caller. With bot: true and an @llm mention, also
    // create the bot's reply (pending), which only the caller's page fills
    // in through botUpdate.
    post: {
      requires: 'interact',
      run(ctx, a) {
        const id = needId(ctx);
        const me = personOf(id);
        if (!me) ctx.fail('invalid_argument', 'set a name first');
        const t = C.cleanText(a && a.text);
        if (t.error) ctx.fail('invalid_argument', t.error);
        const recent = db.collection('messages').where('author', '==', id).where('at', '>', ctx.now - 60000).get().docs.filter((d) => d.data().kind === 'person');
        if (recent.length >= C.LIMITS.perMinute) ctx.fail('resource_exhausted', 'slow down: at most ' + C.LIMITS.perMinute + ' messages a minute');
        const wantBot = !!(a && a.bot) && C.mentionsLlm(t.text);
        if (wantBot) {
          const busy = db.collection('messages').where('askedBy', '==', id).get().docs.some((d) => C.inFlight(d.data(), ctx.now));
          if (busy) ctx.fail('run_active', 'your previous question is still being answered');
        }
        const mid = C.messageId(ctx.now);
        db.doc('messages/' + mid).set({ kind: 'person', author: id, name: me.name, text: t.text, at: ctx.now });
        let bot = null;
        if (wantBot) {
          bot = C.messageId(ctx.now + 1);
          db.doc('messages/' + bot).set({ kind: 'llm', author: id, askedBy: id, name: me.name, replyTo: mid, text: '', status: 'pending', at: ctx.now + 1, updatedAt: ctx.now });
        }
        return { id: mid, bot };
      },
    },

    // The asker's page streams the bot's answer into its reply: text so far,
    // then status done or failed. Nobody else may touch it, and a finished
    // reply stays as it is.
    botUpdate: {
      requires: 'interact',
      run(ctx, a) {
        const id = needId(ctx);
        const mid = String((a && a.id) || '');
        const s = mid && /^[0-9a-z]{9}-[0-9a-z]{6}$/.test(mid) ? db.doc('messages/' + mid).get() : null;
        if (!s || !s.exists) ctx.fail('not_found', 'no such reply');
        const m = s.data();
        if (m.kind !== 'llm' || m.askedBy !== id) ctx.fail('permission_denied', 'only the person who asked fills in this reply');
        if (m.status === 'done' || m.status === 'failed') ctx.fail('conflict', 'this reply is finished');
        const status = String((a && a.status) || 'streaming');
        if (['streaming', 'done', 'failed'].indexOf(status) < 0) ctx.fail('invalid_argument', 'status is streaming, done or failed');
        const patch = { status, updatedAt: ctx.now };
        if (a && a.text != null) patch.text = String(a.text).slice(0, C.LIMITS.botText);
        if (status === 'failed') patch.error = C.squash(a && a.error, C.LIMITS.error) || 'failed';
        if (a && a.truncated) patch.truncated = true;
        db.doc('messages/' + mid).update(patch);
        return { status };
      },
    },
  },

  // A guest who signs in and keeps what they did (slop's claim, slop help
  // access-control): their name and messages become the account's. slop
  // delivers the claim once per guest, to the room itself, with
  // commit.principal the account and the change's key the guest's id. The
  // account's own name in this room, if it has one, wins.
  on: {
    claim(ctx, commit) {
      for (const ch of commit.changes) {
        if (ch.kind !== 'claim') continue;
        const from = ch.key, to = commit.principal;
        const was = personOf(from);
        if (was) {
          if (!personOf(to)) db.doc('people/' + to).set(was);
          db.doc('people/' + from).delete();
        }
        for (const d of db.collection('messages').where('author', '==', from).get().docs) db.doc('messages/' + d.id).update({ author: to });
        for (const d of db.collection('messages').where('askedBy', '==', from).get().docs) db.doc('messages/' + d.id).update({ askedBy: to });
      }
    },
  },
});
