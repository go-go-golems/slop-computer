// Desktop Notes on Slop Desktop (SLOP-015): a tray icon with the unread
// count, a quick-note window on a global shortcut, notes from templates,
// recent notes, text dropped on the tray becoming notes, .md and .txt
// files opened with Slop Desktop becoming notes, import and export.
import { confirm } from './fragments/confirm.js';

export default (d, p) => {
  d.use(confirm);
  const unread = d.state('unread', 0);
  const opacity = p.slider('quickOpacity', {
    label: 'Quick note opacity', min: 0.3, max: 1, step: 0.05, default: 0.95,
  });
  const key = p.shortcut('quickKey', { label: 'Quick note', default: 'CmdOrCtrl+Shift+Y' });

  d.tray('notes')
    .icon('icons/tray.png')
    .tooltip(unread.map((n) => (n ? `Notes: ${n} unread` : 'Notes')))
    .badge(unread.map((n) => (n > 0 ? n : null)))
    .menu((m) => m
      .item('Open Notes').on('click', (ev, rt) => rt.open('/'))
      .item('Quick note…').on('click', (ev, rt) => rt.window('quick').open())
      .submenu('New from template', (sm) => {
        for (const t of d.build.files('templates/*.md')) {
          sm.item(t.stem).on('click', (ev, rt) => rt.actor.call('add', { text: t.text() }));
        }
      })
      .submenu('Recent', (sm) => sm.dynamic(async (rt, menu) => {
        const docs = await rt.docs.query('notes', { orderBy: 'at', desc: true, limit: 5 });
        for (const doc of docs) {
          menu.item(String(doc.body.text).split('\n')[0].slice(0, 40) || '(empty)')
            .on('click', (ev, rt2) => rt2.open(`/note/${doc.id}`));
        }
      }))
      .separator()
      .item('Mark all read')
        .id('markRead')
        .enabled(unread.map((n) => n > 0))
        .on('click', (ev, rt) => rt.actor.call('markAllRead', {}))
      .item('Delete all notes')
        .confirm('Delete every note?')
        .on('click', (ev, rt) => rt.actor.call('deleteAll', {}))
      .separator()
      .item('Import…').on('click', async (ev, rt) => {
        for (const f of await rt.dialog.open({ ext: ['md', 'txt'], multiple: true })) {
          await rt.actor.call('add', { text: await f.read('utf8') });
        }
      })
      .item('Export…').on('click', async (ev, rt) => {
        const target = await rt.dialog.save({ name: 'notes.md' });
        if (!target) return;
        const docs = await rt.docs.query('notes', { orderBy: 'at' });
        await target.write(docs.map((doc) => `- ${doc.body.text}`).join('\n') + '\n');
      }));

  d.files.associate({ ext: ['md', 'txt'], role: 'viewer' })
    .on('open', async (ev, rt) => {
      for (const f of ev.files) await rt.actor.call('add', { text: await f.read('utf8') });
      rt.notify(`Imported ${ev.files.length} note${ev.files.length === 1 ? '' : 's'}`);
    });

  d.widget('unread')
    .title('Desktop Notes')
    .families('small', 'medium')
    .content(w => {
      w.heading('Unread notes');
      w.metric(unread);
      w.link('Open Notes', '/');
    });

  d.window('quick')
    .page('/quick')
    .title('Quick note')
    .size(420, 180)
    .position('center-top')
    .alwaysOnTop()
    .opacity(opacity)
    .hideOn('blur');

  d.shortcut(key).global().on('press', (ev, rt) => rt.window('quick').toggle());

  d.drop('capture')
    .targets('tray:notes')
    .accept({ types: ['text/*'] })
    .highlight('Drop text to add a note')
    .on('drop', async (ev, rt) => {
      for (const it of ev.items) {
        const text = it.text ?? (await it.read('utf8'));
        await rt.actor.call('add', { text });
      }
      rt.notify(`Added ${ev.items.length} note${ev.items.length === 1 ? '' : 's'}`);
    });
};
