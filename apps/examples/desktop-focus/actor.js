// Focus: the session being run lives in desktop state (endsAt, label,
// minutes), which the desktop file follows; finished sessions are
// documents under sessions/.
const db = use('db'), desktop = use('desktop');
const day = (t) => new Date(t).toISOString().slice(0, 10);

function record(ctx, minutes) {
  const id = 's' + ctx.now.toString(36);
  db.doc('sessions/' + id).set({ label: desktop.state('label').get() || 'Focus', minutes, at: ctx.now, day: day(ctx.now) });
  desktop.state('endsAt').set(0);
  return { done: db.collection('sessions').where('day', '==', day(ctx.now)).get().size };
}

defineActor({
  actions: {
    start: {
      requires: 'interact',
      run(ctx, a) {
        const minutes = Math.min(180, Math.max(1, Number(a.minutes) || 25));
        if (a.label !== undefined) desktop.state('label').set(String(a.label).trim().slice(0, 120));
        desktop.state('minutes').set(minutes);
        desktop.state('startedAt').set(ctx.now);
        desktop.state('endsAt').set(ctx.now + minutes * 60_000);
        return { endsAt: ctx.now + minutes * 60_000 };
      },
    },
    stop: {
      requires: 'interact',
      run() {
        desktop.state('endsAt').set(0);
        return {};
      },
    },
    // The timer ran out: record the session (once).
    complete: {
      requires: 'interact',
      run(ctx) {
        const ends = desktop.state('endsAt').get();
        if (!ends || ctx.now < ends - 2000) return { done: null };
        return record(ctx, desktop.state('minutes').get() || 25);
      },
    },
    // Done before the timer ran out: record what was spent.
    finish: {
      requires: 'interact',
      run(ctx) {
        const started = desktop.state('startedAt').get();
        if (!desktop.state('endsAt').get() || !started) return { done: null };
        return record(ctx, Math.max(1, Math.round((ctx.now - started) / 60_000)));
      },
    },
  },
});
