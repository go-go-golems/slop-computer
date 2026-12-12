// Focus on Slop Desktop (SLOP-015): a focus timer in the menu bar. The tray
// counts down each second; its menu starts, stops and picks the length;
// a global shortcut starts or stops; the dock shows today's sessions; a
// notification says when a session ends.
const pad = (n) => String(n).padStart(2, '0');
const clock = (ms, seconds) => {
  const s = Math.ceil(ms / 1000);
  return seconds ? `${pad(Math.floor(s / 60))}:${pad(s % 60)}` : `${Math.ceil(s / 60)}m`;
};
const today = () => new Date().toISOString().slice(0, 10);

export default (d, p) => {
  const endsAt = d.state('endsAt', 0);
  const label = d.state('label', '');
  const now = d.local('now', Date.now());
  const minutes = p.choice('minutes', {
    label: 'Focus length',
    options: [{ value: '15', label: '15 minutes' }, { value: '25', label: '25 minutes' }, { value: '50', label: '50 minutes' }],
    default: '25',
  });
  const seconds = p.toggle('seconds', { label: 'Show seconds in the menu bar', default: true });
  const key = p.shortcut('toggleKey', { label: 'Start or stop', default: 'CmdOrCtrl+Shift+F' });

  const left = d.derive([endsAt, now], (e, n) => Math.max(0, e - n));
  const running = left.map((ms) => ms > 0);
  // Today's finished sessions: counted again when a session starts or ends.
  const doneToday = d.runtime(async (rt) => {
    endsAt.get();
    return (await rt.docs.query('sessions', { where: [['day', '==', today()]] })).length;
  }, { every: '5m' });

  const toggle = async (ev, rt) => {
    if (endsAt.get() > Date.now()) await rt.actor.call('stop', {});
    else await rt.actor.call('start', { minutes: Number(rt.params.get('minutes')) });
  };

  let completing = false;
  d.every('1s').on('tick', async (ev, rt) => {
    now.set(Date.now());
    const e = endsAt.get();
    if (e > 0 && Date.now() >= e && !completing) {
      completing = true;
      try {
        const r = await rt.actor.call('complete', {});
        if (r?.done) rt.notify('Focus session done', { body: `${label.get() || 'Focus'} · ${r.done} today` });
      } finally {
        completing = false;
      }
    }
  });

  d.tray('focus')
    .icon('icons/focusTemplate.png')
    .label(d.derive([left, seconds], (ms, s) => (ms > 0 ? clock(ms, s) : null)))
    .tooltip(d.derive([left, label], (ms, l) => (ms > 0 ? `${l || 'Focus'}: ${clock(ms, true)} left` : 'Focus')))
    .menu((m) => m
      .item(running.map((r) => (r ? 'Stop' : 'Start focus'))).on('click', toggle)
      .item('Done early').enabled(running).on('click', (ev, rt) => rt.actor.call('finish', {}))
      .separator()
      .radio(minutes, { 15: '15 minutes', 25: '25 minutes', 50: '50 minutes' })
      .separator()
      .item(doneToday.map((n) => `${n ?? 0} done today`)).enabled(false)
      .item('Open Focus').on('click', (ev, rt) => rt.open('/')));

  d.dock().badge(doneToday.map((n) => (n > 0 ? n : null)));
  d.shortcut(key).global().on('press', toggle);
};
