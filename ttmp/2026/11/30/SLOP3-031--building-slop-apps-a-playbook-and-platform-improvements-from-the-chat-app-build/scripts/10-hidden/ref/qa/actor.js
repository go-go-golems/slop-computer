// Reference Q&A actor for the hidden acceptance suite (SLOP3-032). It
// follows apps/qa's brief literally and nothing more: every write goes
// through these actions, attribution comes from ctx.visitor.id.
const db = use('db');

function me(ctx) {
  if (!ctx.visitor.id) ctx.fail('permission_denied', 'open the room through its link');
  return ctx.visitor.id;
}
function isAdmin(ctx) { return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner'; }
function needAdmin(ctx) { if (!isAdmin(ctx)) ctx.fail('permission_denied', 'moderators (store admins) only'); }

function questionOf(ctx, a) {
  const id = a && typeof a.id === 'string' ? a.id : '';
  if (!/^[0-9a-z-]{1,64}$/.test(id)) ctx.fail('invalid_argument', 'no such question');
  const s = db.doc('questions/' + id).get();
  if (!s.exists) ctx.fail('invalid_argument', 'no such question');
  return { id, q: s.data() };
}
function nonEmpty(ctx, a) {
  const t = a && a.text;
  if (typeof t !== 'string' || t.length < 1) ctx.fail('invalid_argument', 'give text');
  return t;
}

defineActor({
  actions: {
    setName: {
      requires: 'interact',
      run(ctx, a) {
        const id = me(ctx);
        const name = a && typeof a.name === 'string' ? a.name.trim() : '';
        if (name.length < 1 || name.length > 32) ctx.fail('invalid_argument', 'a name is 1-32 characters');
        const key = name.toLowerCase();
        if (key === 'llm') ctx.fail('invalid_argument', '"llm" is reserved');
        const taken = db.collection('people').where('key', '==', key).get().docs.some((d) => d.id !== id);
        if (taken) ctx.fail('conflict', 'that name is taken');
        db.doc('people/' + id).set({ name, key });
        return { name };
      },
    },

    ask: {
      requires: 'interact',
      run(ctx, a) {
        const id = me(ctx);
        const text = a && a.text;
        if (typeof text !== 'string' || text.length < 1 || text.length > 1000) ctx.fail('invalid_argument', 'a question is 1-1000 characters');
        const c = db.doc('meta/counter').get();
        const seq = (c.exists ? c.data().n : 0) + 1;
        db.doc('meta/counter').set({ n: seq });
        const qid = Number(ctx.now).toString(36) + '-' + seq.toString(36);
        db.doc('questions/' + qid).set({ text, author: id, votes: 0, voters: {}, state: 'open', at: ctx.now, seq });
        return { id: qid };
      },
    },

    upvote: {
      requires: 'interact',
      run(ctx, a) {
        const who = me(ctx);
        const { id, q } = questionOf(ctx, a);
        if (q.author === who) ctx.fail('invalid_argument', 'you cannot upvote your own question');
        const voters = Object.assign({}, q.voters || {});
        if (voters[who]) return { votes: q.votes };
        voters[who] = true;
        const votes = q.votes + 1;
        db.doc('questions/' + id).update({ voters, votes });
        return { votes };
      },
    },

    answer: {
      requires: 'interact',
      run(ctx, a) {
        const who = me(ctx);
        needAdmin(ctx);
        const { id } = questionOf(ctx, a);
        const text = nonEmpty(ctx, a);
        db.doc('questions/' + id).update({ state: 'answered', answer: { text, by: who } });
        return { state: 'answered' };
      },
    },

    hide: {
      requires: 'interact',
      run(ctx, a) {
        const who = me(ctx);
        const { id, q } = questionOf(ctx, a);
        if (q.author !== who && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the asker or a moderator hides a question');
        db.doc('questions/' + id).update({ state: 'hidden' });
        return { state: 'hidden' };
      },
    },

    draft: {
      requires: 'interact',
      run(ctx, a) {
        const who = me(ctx);
        needAdmin(ctx);
        const { id } = questionOf(ctx, a);
        const text = nonEmpty(ctx, a);
        db.doc('questions/' + id).update({ draft: { text, by: who } });
        return { by: who };
      },
    },

    queue: {
      requires: 'view',
      run(ctx) {
        const names = {};
        for (const d of db.collection('people').get().docs) names[d.id] = d.data().name;
        const open = db.collection('questions').where('state', '==', 'open').get().docs.map((d) => Object.assign({ id: d.id }, d.data()));
        open.sort((x, y) => (y.votes - x.votes) || (x.at - y.at) || (x.seq - y.seq));
        return open.map((q) => ({ id: q.id, text: q.text, votes: q.votes, author: q.author, name: names[q.author] || null, state: q.state }));
      },
    },
  },
});
