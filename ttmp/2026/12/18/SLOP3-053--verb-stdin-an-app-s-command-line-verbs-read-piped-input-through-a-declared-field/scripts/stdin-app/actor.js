// SLOP3-053 e2e: an actor that stores events, so the verbs' stdin has somewhere to go.
const sql = use('sql');

defineActor({
  actions: {
    ingest: {
      requires: 'interact',
      run(ctx, args) {
        const events = (args && args.events) || [];
        if (!Array.isArray(events)) ctx.fail('invalid_argument', 'events is a list');
        for (const e of events) {
          if (!e || typeof e.type !== 'string') ctx.fail('invalid_argument', 'each event has a type');
          sql.run('INSERT INTO events(type, data, batch, at) VALUES (?, ?, ?, ?)',
            e.type, JSON.stringify(e.data === undefined ? null : e.data), args.batch || 0, ctx.now);
        }
        return { n: events.length };
      },
    },
    stats: {
      requires: 'view',
      run() {
        return {
          types: sql.all('SELECT type, count(*) AS n FROM events GROUP BY type ORDER BY type'),
          batches: sql.one('SELECT count(DISTINCT batch) AS n FROM events WHERE batch > 0').n,
          total: sql.one('SELECT count(*) AS n FROM events').n,
        };
      },
    },
    reset: {
      requires: 'admin',
      run() { sql.run('DELETE FROM events'); return { ok: true }; },
    },
  },
});
