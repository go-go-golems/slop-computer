// Desktop Notes: notes as documents; the unread count as desktop state, which
// Slop Desktop follows (d.state('unread') in desktop.js).
const db = use('db'), desktop = use('desktop');

function recount() {
  const n = db.collection('notes').where('read', '==', false).get().size;
  desktop.state('unread').set(n);
  return n;
}

defineActor({
  actions: {
    add: {
      requires: 'interact',
      run(ctx, args) {
        const text = String(args.text ?? '').trim().slice(0, 2000);
        if (!text) ctx.fail('invalid_argument', 'a note needs text');
        const id = 'n' + ctx.now.toString(36) + Math.floor(Math.random() * 1e6).toString(36);
        db.doc('notes/' + id).set({ text, read: false, at: ctx.now });
        return { id, unread: recount() };
      },
    },
    markAllRead: {
      requires: 'interact',
      run() {
        for (const d of db.collection('notes').where('read', '==', false).get().docs) {
          db.doc('notes/' + d.id).update({ read: true });
        }
        return { unread: recount() };
      },
    },
    deleteAll: {
      requires: 'admin',
      run() {
        for (const d of db.collection('notes').get().docs) db.doc('notes/' + d.id).delete();
        return { unread: recount() };
      },
    },
  },
});
