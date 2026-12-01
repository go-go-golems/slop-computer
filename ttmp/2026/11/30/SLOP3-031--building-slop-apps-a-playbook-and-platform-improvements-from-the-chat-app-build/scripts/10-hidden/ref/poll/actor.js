// Reference poll actor for the hidden acceptance suite (SLOP3-032). It
// follows apps/poll's brief literally and nothing more: every write goes
// through these actions, attribution comes from ctx.visitor.id.
const db = use('db');

function me(ctx) {
  if (!ctx.visitor.id) ctx.fail('permission_denied', 'open the room through its link');
  return ctx.visitor.id;
}
function isAdmin(ctx) { return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner'; }
function isInt(x) { return typeof x === 'number' && Math.floor(x) === x; }

function pollOf(ctx, a) {
  const id = a && typeof a.poll === 'string' ? a.poll : '';
  if (!/^[0-9a-z-]{1,64}$/.test(id)) ctx.fail('invalid_argument', 'no such poll');
  const s = db.doc('polls/' + id).get();
  if (!s.exists) ctx.fail('invalid_argument', 'no such poll');
  return { id, p: s.data() };
}

function newId(ctx) {
  const c = db.doc('meta/counter').get();
  const n = (c.exists ? c.data().n : 0) + 1;
  db.doc('meta/counter').set({ n });
  return Number(ctx.now).toString(36) + '-' + n.toString(36);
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

    create: {
      requires: 'interact',
      run(ctx, a) {
        const id = me(ctx);
        const q = a && a.question;
        if (typeof q !== 'string' || q.length < 1 || q.length > 200) ctx.fail('invalid_argument', 'a question is 1-200 characters');
        const o = a && a.options;
        if (!Array.isArray(o) || o.length < 2 || o.length > 10) ctx.fail('invalid_argument', '2-10 options');
        const seen = {};
        for (const x of o) {
          if (typeof x !== 'string' || x.length < 1 || x.length > 100) ctx.fail('invalid_argument', 'an option is 1-100 characters');
          if (seen[x]) ctx.fail('invalid_argument', 'options must be distinct');
          seen[x] = true;
        }
        const pid = newId(ctx);
        db.doc('polls/' + pid).set({ question: q, options: o.slice(), creator: id, closed: false, votes: {}, summary: null, at: ctx.now });
        return { id: pid };
      },
    },

    vote: {
      requires: 'interact',
      run(ctx, a) {
        const id = me(ctx);
        const { id: pid, p } = pollOf(ctx, a);
        const o = a.option;
        if (!isInt(o) || o < 0 || o >= p.options.length) ctx.fail('invalid_argument', 'option is a 0-based index');
        if (p.closed) ctx.fail('conflict', 'this poll is closed');
        const votes = Object.assign({}, p.votes || {});
        votes[id] = o;
        db.doc('polls/' + pid).update({ votes });
        return { option: o };
      },
    },

    close: {
      requires: 'interact',
      run(ctx, a) {
        const id = me(ctx);
        const { id: pid, p } = pollOf(ctx, a);
        if (p.creator !== id && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the creator or a store admin closes a poll');
        db.doc('polls/' + pid).update({ closed: true });
        return { closed: true };
      },
    },

    results: {
      requires: 'view',
      run(ctx, a) {
        const { p } = pollOf(ctx, a);
        const counts = p.options.map(() => 0);
        let total = 0;
        const votes = p.votes || {};
        for (const k of Object.keys(votes)) { counts[votes[k]] += 1; total += 1; }
        return { question: p.question, options: p.options, counts, total, closed: !!p.closed, summary: p.summary || null };
      },
    },

    saveSummary: {
      requires: 'interact',
      run(ctx, a) {
        const id = me(ctx);
        const { id: pid } = pollOf(ctx, a);
        const text = a && typeof a.text === 'string' ? a.text : '';
        if (!text) ctx.fail('invalid_argument', 'give the summary text');
        db.doc('polls/' + pid).update({ summary: { text, by: id } });
        return { by: id };
      },
    },
  },
});
