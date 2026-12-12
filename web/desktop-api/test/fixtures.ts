// The guide's running example (SLOP-015 design-doc 1.1).
export const notes = (d: any, p: any) => {
  const unread = d.state('unread', 0);
  const opacity = p.slider('quickOpacity', { min: 0.3, max: 1, step: 0.05, default: 0.9 });
  d.tray('notes')
    .icon('icons/tray.png')
    .badge(unread.map((n: number) => (n > 0 ? n : null)))
    .menu((m: any) => m
      .item('Open Notes').on('click', (ev: any, rt: any) => rt.open('/'))
      .item('Mark all read')
        .enabled(unread.map((n: number) => n > 0))
        .on('click', (ev: any, rt: any) => rt.actor.call('markAllRead', {})));
  d.window('quick').page('/quick').size(420, 160).opacity(opacity);
  d.shortcut('CmdOrCtrl+Shift+N').global().on('press', (ev: any, rt: any) => rt.window('quick').toggle());
};
