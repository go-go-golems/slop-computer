// The desktop host against the real slop binary: install the example app
// (apps/examples/desktop-notes), run its desktop file in a real app process
// (Node), and check the scene follows the store and handles events. The
// adapters are fakes that record what would be shown.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { cliLogin } from '../auth.ts';
import { LogFile } from '../logs.ts';
import { choosePort } from '../net.ts';
import { defaults, mainURL, paths } from '../settings.ts';
import { Supervisor } from '../supervisor.ts';
import { callVerb } from './api.ts';
import { nodeSpawn } from './appprocess.ts';
import { fileItem } from './files.ts';
import { LiveBridge } from './bridge.ts';
import { DesktopHost, type HostUI } from './host.ts';
import { Installations } from './installations.ts';
import type { Adapter } from './scene.ts';

const repo = resolve(import.meta.dirname, '../../../..');
const binary = process.env.SLOP_BINARY || join(repo, 'slop');
const skip = existsSync(binary) ? false : `no slop binary at ${binary} (make build)`;

async function until(what: string, f: () => boolean, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (f()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${what}`);
}

test('install the example, follow the store, handle events', { skip, timeout: 180_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'slop-host-'));
  process.env.SLOP_CREDENTIALS = join(root, 'creds.json');
  process.env.SLOP_CONFIG = join(root, 'config.yaml');
  const p = paths(root);
  const s = { ...defaults(await choosePort(18520, 40)), llm: 'fake' as const };
  const sup = new Supervisor({ binary, readyTimeoutMs: 60_000 }, new LogFile(p.log));
  assert.equal((await sup.start(s, p)).state, 'running');
  await cliLogin(binary, s.port, sup.launchSecret, p.cliLogin);
  const slop = (...args: string[]) => execFileSync(binary, ['--server', mainURL(s.port), ...args, '-o', 'json'], { encoding: 'utf8' });
  slop('store', 'new', 'notes7');
  slop('push', join(repo, 'apps/examples/desktop-notes'), '--store', 'notes7');

  const calls: string[] = [];
  const fake: Adapter = {
    create: (_env, id) => (calls.push(`create ${id}`), { id }),
    update: (_env, id, _h, changed) => void calls.push(`update ${id} ${changed.join(',')}`),
    child: (_env, root, _h, child, changed) => void calls.push(`child ${root} ${child} ${changed.join(',')}`),
    destroy: (_env, id) => void calls.push(`destroy ${id}`),
  };
  const ui: string[] = [];
  let confirmAnswer = false;
  const hostUI: HostUI = {
    approve: async (info) => (ui.push(`approve ${info.store} ${info.features.join(',')} ${info.level}`), true),
    open: async (_i, route) => void ui.push(`open ${route}`),
    window: async (_i, id, action) => void ui.push(`window ${id} ${action}`),
    confirm: async (_i, m) => (ui.push(`confirm ${m}`), confirmAnswer),
    dialogOpen: async () => picked.map(fileItem),
    dialogSave: async () => (saveTo ? { path: saveTo } : null),
    write: async (path, data) => writeFileSync(path, data as string),
    upload: async () => 'asset',
    notify: (_i, title) => void ui.push(`notify ${title}`),
    openSettings: () => {},
    changed: () => {},
    choose: async (name, targets) => (ui.push(`choose ${name} ${targets.map((t) => t.store).join(',')}`), targets[1] ?? null),
    openDefault: async (path) => void ui.push(`default ${path}`),
  };
  let picked: string[] = [];
  let saveTo = '';
  const installations = new Installations(root, binary, s.port, () => sup.launchSecret);
  const host = new DesktopHost({
    installations, ui: hostUI, platform: 'darwin', port: s.port,
    spawn: nodeSpawn(join(repo, 'desktop/src/appproc/main.ts')),
    adapters: { tray: fake, window: fake, shortcut: fake, drop: fake },
  });
  let host2: DesktopHost | null = null;
  try {
    const inst = await host.install('notes7');
    assert.deepEqual(ui.shift(), 'approve notes7 drop,files,notifications,shortcuts,tray,widgets,windows admin');
    assert.equal(installations.url('notes7'), `http://apps.localhost:${s.port}/desktop/notes7`);
    // its delegate is a root of the owner, not a child of the CLI login
    const who = await callVerb(s.port, installations.secret('notes7'), 'whoami', {});
    assert.equal(who.chain.length, 1, JSON.stringify(who.chain));
    assert.equal(who.limits.maxLevel, 'admin');
    assert.match(inst.delegateId, /^dlg_/);
    assert.ok(installations.secret('notes7').length > 20, 'the delegate secret is stored');
    assert.ok(existsSync(join(installations.codeDir(inst), 'icons/tray.png')), 'binary files are written');
    assert.ok(calls.includes('create tray:notes') && calls.includes('create window:quick'));
    assert.equal(host.scene.effective('notes7', 'tray:notes').badge, null);
    assert.equal(host.statuses()[0].state, 'running');
    assert.deepEqual(host.statuses()[0].params.map((x) => [x.id, x.value]), [['quickOpacity', 0.95], ['quickKey', 'CmdOrCtrl+Shift+Y']]);

    // an actor call changes a state value; the follower brings it to the tray
    slop('call', 'notes7', 'add', '{"text":"hello"}');
    await until('the badge', () => host.scene.effective('notes7', 'tray:notes').badge === 1);
    assert.equal(host.scene.effective('notes7', 'widget:unread').metric, 1);
    assert.equal(host.scene.effective('notes7', 'tray:notes').tooltip, 'Notes: 1 unread');
    assert.equal(host.scene.effective('notes7', 'tray:notes/menu/5').enabled, true);

    // a click runs the handler in the app process, which calls the actor
    await host.dispatch('notes7', 'tray:notes/menu/5', 'click');
    await until('the badge to clear', () => host.scene.effective('notes7', 'tray:notes').badge === null);

    // requests come back to the UI; a refused confirm stops the click
    await host.dispatch('notes7', 'tray:notes/menu/0', 'click');
    assert.equal(ui.shift(), 'open /');
    await host.dispatch('notes7', 'shortcut:param-quickKey', 'press');
    assert.equal(ui.shift(), 'window quick toggle');
    slop('call', 'notes7', 'add', '{"text":"keep me"}');
    await host.dispatch('notes7', 'tray:notes/menu/6', 'click');
    assert.equal(ui.shift(), 'confirm Delete every note?');
    assert.equal(JSON.parse(slop('docs', 'query', 'notes7', 'notes')).length, 2, 'nothing was deleted');

    // the dynamic submenu lists recent notes
    const recent = await host.scene.nodes('notes7') && (await (host as any).proc('notes7').dynamic('tray:notes/menu/3'));
    assert.deepEqual(recent.map((n: any) => n.props.label).sort(), ['hello', 'keep me']);

    // "Delete all" with the confirmation answered yes: the action needs
    // admin, which the installation's level gives it (review of PR #68)
    confirmAnswer = true;
    await host.dispatch('notes7', 'tray:notes/menu/6', 'click');
    assert.equal(ui.shift(), 'confirm Delete every note?');
    assert.equal(JSON.parse(slop('docs', 'query', 'notes7', 'notes')).length, 0, 'the notes are gone');
    slop('call', 'notes7', 'add', '{"text":"hello"}');
    confirmAnswer = false;

    // a parameter reaches the window, and is saved
    host.setParam('notes7', 'quickOpacity', 0.5);
    await until('the opacity', () => host.scene.effective('notes7', 'window:quick').opacity === 0.5);
    assert.equal(installations.params('notes7').quickOpacity, 0.5);

    // a page's live change, then its release
    host.live('notes7', { op: 'set', node: 'tray:notes', props: { status: 'busy' } }, 'view:v1');
    assert.equal(host.scene.effective('notes7', 'tray:notes').status, 'busy');
    host.live('notes7', { op: 'release' }, 'view:v1');
    assert.equal(host.scene.effective('notes7', 'tray:notes').status, undefined);
    assert.throws(() => host.live('notes7', { op: 'set', node: 'tray:nope', props: {} }, 'v'), /no tray:nope/);

    // the page's bridge: views and leases own their changes
    const bridge = new LiveBridge(host);
    const b = (view: string, op: Record<string, unknown>, sender = 1) => bridge.handle({ store: 'notes7', view, op }, sender);
    assert.deepEqual(await b('v1', { op: 'hello' }), {
      result: { installed: true, features: ['drop', 'files', 'notifications', 'shortcuts', 'tray', 'widgets', 'windows'], ids: { window: ['quick'], tray: ['notes'] } },
    });
    assert.deepEqual(await bridge.handle({ store: 'other', view: 'v9', op: { op: 'hello' } }, 1), { result: { installed: false, features: [] } });
    assert.deepEqual(await b('v1', { op: 'set', menu: '#markRead', props: { label: 'Read all' } }), { result: null });
    assert.equal(host.scene.effective('notes7', 'tray:notes/menu/5').label, 'Read all');
    const lease = ((await b('v1', { op: 'lease', ttl: '30s', label: 'Importing' })) as any).result.id;
    await b('v1', { op: 'set', node: 'tray:notes', props: { status: 'busy' }, lease });
    assert.equal(host.scene.effective('notes7', 'tray:notes').status, 'busy');
    assert.deepEqual(await b('v2', { op: 'set', node: 'tray:notes', props: { status: 'error' }, lease }, 2),
      { error: { code: 'not_found', message: `no lease ${lease} of this page (it ended?)` } });
    assert.match(JSON.stringify(await b('v1', { op: 'set', menu: '#nope', props: {} })), /no menu item with .id\('nope'\)/);
    const created = ((await b('v2', { op: 'create', kind: 'window', id: 'preview', props: { page: '/note/1', size: [400, 300] } }, 2)) as any).result.id;
    assert.equal(created, 'live:view:v2/preview');
    assert.ok(calls.includes('create live:view:v2/preview'));
    assert.ok(ui.includes('window live:view:v2/preview open'), 'a created window opens');
    assert.equal(await host.dispatch('notes7', 'live:view:v2/preview', 'focus'), null, 'a created window has no handlers');
    bridge.closeSender(1); // the window of v1 closed: its change and its lease's go
    assert.equal(host.scene.effective('notes7', 'tray:notes/menu/5').label, 'Mark all read');
    assert.equal(host.scene.effective('notes7', 'tray:notes').status, undefined);
    await b('v2', { op: 'closed' }, 2);
    assert.ok(calls.includes('destroy live:view:v2/preview'), 'the created window went with its view');
    const short = ((await b('v3', { op: 'lease', ttl: '1s' }, 3)) as any).result.id;
    await b('v3', { op: 'set', node: 'tray:notes', props: { label: 'soon gone' }, lease: short }, 3);
    await until('the lease to end', () => host.scene.effective('notes7', 'tray:notes').label === undefined, 5000);
    await b('v3', { op: 'state.set', name: 'unread', value: 4 }, 3);
    await until('the state set by a page', () => host.scene.effective('notes7', 'tray:notes').badge === 4);
    assert.deepEqual(await b('v3', { op: 'state.get', name: 'unread' }, 3), { result: 4 });
    // an object value is replaced, not merged (review of PR #68, finding 1)
    await b('v3', { op: 'state.set', name: 'filter', value: { a: 1, b: 2 } }, 3);
    await b('v3', { op: 'state.set', name: 'filter', value: { a: 3 } }, 3);
    assert.deepEqual(await b('v3', { op: 'state.get', name: 'filter' }, 3), { result: { a: 3 } });
    const journal = ((await b('v3', { op: 'journal' }, 3)) as any).result as any[];
    assert.ok(journal.some((e) => e.owner === `lease:${lease}` && e.prop === 'status'));
    assert.ok(existsSync(join(installations.dir('notes7'), 'journal.jsonl')));

    // an agent's tool calls: confirmed when the page asked, owned by agent:<as>, undone by owner
    ui.length = 0;
    confirmAnswer = false;
    assert.deepEqual(await b('v4', { op: 'window', id: 'quick', action: 'open', agent: 'helper', confirm: true }, 4),
      { error: { code: 'declined', message: 'the person declined' } });
    assert.equal(ui.shift(), 'confirm The agent (helper) wants to open the window "quick".');
    confirmAnswer = true;
    await b('v4', { op: 'set', node: 'tray:notes', props: { status: 'attention' }, agent: 'helper', confirm: true }, 4);
    assert.equal(host.scene.effective('notes7', 'tray:notes').status, 'attention');
    assert.ok(host.statuses()[0].owners!.includes('agent:helper'));
    bridge.closeSender(4); // the page closed; the agent's change stays until undone
    assert.equal(host.scene.effective('notes7', 'tray:notes').status, 'attention');
    await b('v5', { op: 'undo', owner: 'agent:helper' }, 5);
    assert.equal(host.scene.effective('notes7', 'tray:notes').status, undefined);
    assert.match(JSON.stringify(await b('v5', { op: 'set', node: 'tray:notes', props: {}, agent: 'no spaces' }, 5)), /an agent owner is/);
    bridge.stop();
    slop('call', 'notes7', 'markAllRead', '{}');

    // files: one app takes .md; .csv goes to the system; dialogs
    const md = join(root, 'hello.md');
    writeFileSync(md, '# from a file');
    const count = () => JSON.parse(slop('docs', 'query', 'notes7', 'notes')).length;
    const before = count();
    assert.deepEqual(await host.openFiles([md]), [{ path: md, store: 'notes7' }]);
    await until('the opened file to be a note', () => count() === before + 1);
    await until('the import notification', () => ui.includes('notify Imported 1 note'));
    ui.length = 0;
    const csv = join(root, 'x.csv');
    writeFileSync(csv, 'a,b');
    assert.deepEqual(await host.openFiles([csv]), [{ path: csv, store: null }]);
    assert.equal(ui.shift(), `default ${csv}`);
    picked = [md];
    await host.dispatch('notes7', 'tray:notes/menu/8', 'click'); // Import…
    assert.equal(count(), before + 2);
    saveTo = join(root, 'export.md');
    await host.dispatch('notes7', 'tray:notes/menu/9', 'click'); // Export…
    assert.match(readFileSync(saveTo, 'utf8'), /^- hello\n.*- # from a file\n/s);

    // two apps take .md: the person chooses (the fake picks the second)
    slop('store', 'new', 'notes8');
    slop('push', join(repo, 'apps/examples/desktop-notes'), '--store', 'notes8');
    await host.install('notes8');
    ui.length = 0;
    assert.deepEqual(await host.openFiles([md]), [{ path: md, store: 'notes8' }]);
    assert.equal(ui.shift(), 'choose hello.md notes7,notes8');
    await until('a note in notes8', () => JSON.parse(slop('docs', 'query', 'notes8', 'notes')).length === 1);
    await host.uninstall('notes8');

    // reconcile replaces a delegate about to expire, and one revoked behind
    // its back: a new secret, the old delegate revoked
    const oldSecret = installations.secret('notes7');
    const oldId = installations.get('notes7')!.delegateId;
    assert.equal(await host.reconcile('notes7'), false, 'a fresh delegate stays');
    assert.equal(await host.reconcile('notes7', false, Date.now() + 25 * 86_400_000), true);
    assert.notEqual(installations.secret('notes7'), oldSecret);
    assert.notEqual(installations.get('notes7')!.delegateId, oldId);
    await assert.rejects(callVerb(s.port, oldSecret, 'whoami', {}), (e: any) => e.status === 401, 'the old delegate is revoked');
    const revokedBehind = installations.get('notes7')!.delegateId;
    slop('delegate', 'rm', revokedBehind);
    assert.equal(await host.reconcile('notes7'), true, 'a revoked delegate is replaced');
    await host.start('notes7');

    // a new snapshot that asks for more waits, and the status says so
    const v2 = join(root, 'notes-v2');
    cpSync(join(repo, 'apps/examples/desktop-notes'), v2, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(v2, 'app.json'), 'utf8'));
    manifest.capabilities.desktop.features.push('dock');
    writeFileSync(join(v2, 'app.json'), JSON.stringify(manifest, null, 2));
    writeFileSync(join(v2, 'desktop.js'), readFileSync(join(v2, 'desktop.js'), 'utf8').replace("  d.window('quick')", "  d.dock().badge(unread);\n  d.window('quick')"));
    slop('push', v2, '--store', 'notes7');
    await host.checkUpdates();
    const pending = host.statuses().find((x) => x.store === 'notes7')!.pending;
    assert.deepEqual(pending?.features, ['dock', 'drop', 'files', 'notifications', 'shortcuts', 'tray', 'widgets', 'windows']);
    assert.equal(host.statuses().find((x) => x.store === 'notes7')!.snapshot, 1, 'the running version stays');

    // approving an update that changes the level gives the app a delegate
    // at that level before its code runs (review of PR #68, finding 2)
    const v3 = join(root, 'notes-v3');
    cpSync(v2, v3, { recursive: true });
    writeFileSync(join(v3, 'app.json'), readFileSync(join(v3, 'app.json'), 'utf8').replace('"level": "admin"', '"level": "interact"'));
    slop('push', v3, '--store', 'notes7');
    await host.checkUpdates();
    assert.equal(host.statuses().find((x) => x.store === 'notes7')!.pending?.level, 'interact');
    await host.approvePending('notes7');
    assert.equal((await callVerb(s.port, installations.secret('notes7'), 'whoami', {})).limits.maxLevel, 'interact');
    assert.equal(installations.get('notes7')!.snapshot, 3);

    // a desktop file with a mistake: the installation fails with the
    // diagnostic, located in the app's own file
    const draft = join(root, 'draft');
    cpSync(join(repo, 'apps/examples/desktop-notes'), draft, { recursive: true });
    writeFileSync(join(draft, 'desktop.js'), readFileSync(join(draft, 'desktop.js'), 'utf8').replace('.tooltip(', '.tooltp('));
    slop('store', 'new', 'draft7');
    slop('push', draft, '--store', 'draft7');
    await assert.rejects(host.install('draft7'), /tray has no method 'tooltp'\. Did you mean 'tooltip'\?/);
    const failed = host.statuses().find((x) => x.store === 'draft7')!;
    assert.equal(failed.state, 'failed');
    assert.match(failed.error ?? '', /\nat desktop\.js:\d+:\d+$/, failed.error ?? '');
    await host.uninstall('draft7');

    // a crash of the app process is noticed, and the host restarts it
    (host as any).procs.get('notes7').ch.kill();
    await until('the restart', () => host.statuses()[0].state === 'running' && !(host as any).procs.get('notes7')?.exited, 20_000);

    // a port change: the server comes back on another port, the mounts
    // move, and the installation follows: its URL, its mount, its app
    // process (review of PR #68, finding 6)
    host.stopAll();
    await sup.stop();
    const s2 = { ...s, port: await choosePort(s.port + 1, 40) };
    assert.equal((await sup.start(s2, p)).state, 'running');
    await cliLogin(binary, s2.port, sup.launchSecret, p.cliLogin);
    const installations2 = new Installations(root, binary, s2.port, () => sup.launchSecret);
    const moved = await installations2.moveMounts(s.port);
    assert.ok(moved.moved.includes(`apps.localhost:${s2.port}/desktop/notes7`), JSON.stringify(moved));
    host2 = new DesktopHost({
      installations: installations2, ui: hostUI, platform: 'darwin', port: s2.port,
      spawn: nodeSpawn(join(repo, 'desktop/src/appproc/main.ts')),
      adapters: { tray: fake, window: fake, shortcut: fake, drop: fake },
    });
    await host2.startAll();
    assert.equal(installations2.url('notes7'), `http://apps.localhost:${s2.port}/desktop/notes7`);
    const rows = JSON.parse(execFileSync(binary, ['--server', mainURL(s2.port), 'mount', 'ls', '--host', `apps.localhost:${s2.port}`, '-o', 'json'], { encoding: 'utf8' }));
    assert.ok(rows.some((r: any) => r.mount.path === '/desktop/notes7' && r.mount.store === 'notes7'), JSON.stringify(rows));
    const slop2 = (...args: string[]) => execFileSync(binary, ['--server', mainURL(s2.port), ...args, '-o', 'json'], { encoding: 'utf8' });
    const before2 = Number(host2.scene.effective('notes7', 'tray:notes').badge ?? 0);
    slop2('call', 'notes7', 'add', '{"text":"after the port change"}');
    await until('the badge on the new port', () => Number(host2!.scene.effective('notes7', 'tray:notes').badge ?? 0) === before2 + 1);

    await host2.uninstall('notes7');
    assert.equal(installations2.list().length, 0);
    assert.ok(!existsSync(installations2.dir('notes7')));
  } finally {
    host.stopAll();
    host2?.stopAll();
    await sup.stop();
  }
});
