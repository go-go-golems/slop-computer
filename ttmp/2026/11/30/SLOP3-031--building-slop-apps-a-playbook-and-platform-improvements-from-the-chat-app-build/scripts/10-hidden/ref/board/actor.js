// Reference board actor for the hidden acceptance suite (SLOP3-032). It
// follows apps/board's brief literally and nothing more: every write goes
// through these actions, attribution comes from ctx.visitor.id.
const db = use('db');
const COLUMNS = ['todo', 'doing', 'done'];

function me(ctx) {
  if (!ctx.visitor.id) ctx.fail('permission_denied', 'open the board through its link');
  return ctx.visitor.id;
}
function isAdmin(ctx) { return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner'; }

function cardOf(ctx, a) {
  const id = a && typeof a.id === 'string' ? a.id : '';
  if (!/^[0-9a-z-]{1,64}$/.test(id)) ctx.fail('invalid_argument', 'no such card');
  const s = db.doc('cards/' + id).get();
  if (!s.exists) ctx.fail('invalid_argument', 'no such card');
  return { id, c: s.data() };
}
function textOf(ctx, a) {
  const t = a && a.text;
  if (typeof t !== 'string' || t.length < 1 || t.length > 500) ctx.fail('invalid_argument', 'text is 1-500 characters');
  return t;
}
function columnOf(ctx, a) {
  const c = a && a.column;
  if (COLUMNS.indexOf(c) < 0) ctx.fail('invalid_argument', 'column is todo, doing or done');
  return c;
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

    add: {
      requires: 'interact',
      run(ctx, a) {
        const id = me(ctx);
        const text = textOf(ctx, a);
        const column = columnOf(ctx, a);
        const cid = newId(ctx);
        db.doc('cards/' + cid).set({ text, column, author: id, at: ctx.now });
        return { id: cid };
      },
    },

    move: {
      requires: 'interact',
      run(ctx, a) {
        me(ctx);
        const { id } = cardOf(ctx, a);
        const column = columnOf(ctx, a);
        db.doc('cards/' + id).update({ column });
        return { column };
      },
    },

    edit: {
      requires: 'interact',
      run(ctx, a) {
        const who = me(ctx);
        const { id, c } = cardOf(ctx, a);
        if (c.author !== who && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the card\'s author or a store admin edits it');
        const text = textOf(ctx, a);
        db.doc('cards/' + id).update({ text });
        return { text };
      },
    },

    remove: {
      requires: 'interact',
      run(ctx, a) {
        const who = me(ctx);
        const { id, c } = cardOf(ctx, a);
        if (c.author !== who && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the card\'s author or a store admin removes it');
        db.doc('cards/' + id).delete();
        return { removed: id };
      },
    },

    suggest: {
      requires: 'interact',
      run(ctx, a) {
        const who = me(ctx);
        const { id, c } = cardOf(ctx, a);
        if (c.author !== who) ctx.fail('permission_denied', 'only the card\'s author asks for a suggestion');
        const text = textOf(ctx, a);
        db.doc('cards/' + id).update({ suggestion: { text, by: who } });
        return { by: who };
      },
    },
  },
});
