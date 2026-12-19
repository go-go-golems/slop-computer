// The desktop host in Electron (SLOP-015): app processes as utility
// processes, the Electron adapters, and a HostUI made of dialogs,
// notifications and windows. index.ts creates one per running server and
// drops it when the server stops or moves to another port.
import { writeFileSync } from 'node:fs';

import { type BrowserWindow, dialog, ipcMain, Notification, shell, utilityProcess } from 'electron';

import { widgetCatalog, type WidgetSink } from './widgets.ts';
import { type Spawn } from './appprocess.ts';
import { LiveBridge } from './bridge.ts';
import { electronAdapters } from './adapters/electron.ts';
import { fileItem } from './files.ts';
import { DesktopHost, type HostUI } from './host.ts';
import { type InstallInfo, Installations } from './installations.ts';

export function electronSpawn(entry: string): Spawn {
  return () => {
    const child = utilityProcess.fork(entry, [], { serviceName: 'Slop Desktop app', stdio: 'inherit', env: process.env });
    return {
      post: (m) => child.postMessage(m),
      onMessage: (f) => child.on('message', f),
      onExit: (f) => child.on('exit', (code) => f(code)),
      kill: () => void child.kill(),
    };
  };
}

export interface DesktopOptions {
  widgetSink?: WidgetSink;
  root: string; // Slop Desktop's userData
  binary: string;
  port: number;
  appproc: string; // dist/appproc.cjs
  preload: string; // dist/shell-preload.cjs
  liveOrigin: string; // http://apps.localhost:<port>
  log(text: string): void;
  /** the server's launch secret, for the desktop-mode delegate routes */
  launchSecret(): string;
  /** opens a URL of the live host in the slop window, signed in */
  openInSlop(url: string): Promise<void>;
  openSettings(): void;
  changed(): void;
  /** test mode: dialogs answer from here instead of asking */
  test?: TestAnswers;
}

export interface TestAnswers {
  approve: boolean;
  confirm: boolean;
  open: string[];
  save: string | null;
  /** which of several apps opens a file (an index), or null for none */
  choose: number | null;
  notifications: { store: string; title: string; body?: string }[];
  openedDefault: string[];
}

const FEATURE_TEXT: Record<string, string> = {
  tray: 'an icon in the menu bar',
  menu: 'menus in the menu bar while its windows have focus',
  windows: 'its own windows',
  shortcuts: 'keyboard shortcuts, including ones that work in other programs',
  notifications: 'notifications',
  files: 'opening and saving files you pick',
  drop: 'files and text you drop on its icons',
  dock: 'a badge on the dock icon',
  widgets: 'publish summaries in the macOS widget picker, on the desktop and in Notification Center',
  timers: 'work on a schedule while Slop Desktop runs',
};

export function createDesktop(o: DesktopOptions) {
  const installations = new Installations(o.root, o.binary, o.port, o.launchSecret);
  const saveTargets = new Set<string>();
  const ad = electronAdapters({
    port: o.port,
    preload: o.preload,
    preloadArgs: [`--slop-live-origin=${o.liveOrigin}`],
    log: (level, text) => o.log(`desktop ${level}: ${text}`),
    info: (store) => {
      const i = installations.get(store);
      if (!i) throw new Error(`${store} is not installed`);
      return { codeDir: installations.codeDir(i), url: installations.url(store), title: i.title, dir: installations.dir(store) };
    },
  });

  const approve = async (info: InstallInfo, more = false) => {
    if (o.test) return o.test.approve;
    const r = await dialog.showMessageBox({
      type: 'question',
      buttons: [more ? 'Update' : 'Install', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      message: more ? `${info.title} asks for more on this computer` : `Run ${info.title} on this computer?`,
      detail: [
        `${info.store} runs ${info.app} (version ${info.snapshot}). Its desktop file would get:`,
        ...info.features.map((f) => `• ${FEATURE_TEXT[f] ?? f}`),
        '',
        `It reaches slop only for ${info.store}, with ${info.level} access.`,
        'The desktop file runs on this computer as a program, with your permissions, like an app you download: install apps whose code you trust.',
      ].join('\n'),
    });
    return r.response === 0;
  };

  const ui: HostUI = {
    approve,
    open: (inst, route) => o.openInSlop(`${installations.url(inst.store)}#${route.startsWith('/') ? route : `/${route}`}`),
    window: (inst, id, action, args) => ad.windowAction(inst.store, id, action, args),
    async confirm(inst, message) {
      if (o.test) return o.test.confirm;
      const r = await dialog.showMessageBox({ type: 'question', buttons: ['OK', 'Cancel'], cancelId: 1, message, detail: `Asked by ${inst.title}` });
      return r.response === 0;
    },
    async dialogOpen(inst, opts) {
      const ext: string[] = Array.isArray(opts.ext) ? (opts.ext as string[]) : [];
      const paths = o.test
        ? o.test.open
        : (await dialog.showOpenDialog({
            title: String(opts.title ?? `Open — ${inst.title}`),
            properties: ['openFile', ...(opts.multiple ? (['multiSelections'] as const) : [])],
            filters: ext.length ? [{ name: 'Files', extensions: ext.map((e) => e.replace(/^\./, '')) }] : [],
          })).filePaths;
      return paths.map(fileItem);
    },
    async dialogSave(inst, opts) {
      const path = o.test
        ? o.test.save
        : (await dialog.showSaveDialog({ title: String(opts.title ?? `Save — ${inst.title}`), defaultPath: String(opts.name ?? '') })).filePath;
      if (!path) return null;
      saveTargets.add(path);
      return { path };
    },
    async write(path, data) {
      // Only where the person chose to save, once.
      if (!saveTargets.delete(path)) throw Object.assign(new Error('write: not a file you chose to save'), { code: 'permission_denied' });
      writeFileSync(path, typeof data === 'string' ? data : Buffer.from(data as Uint8Array));
    },
    async upload() {
      throw Object.assign(new Error('rt.assets.upload is not available yet'), { code: 'unimplemented' });
    },
    notify(inst, title, opts) {
      if (!inst.features.includes('notifications')) {
        o.log(`desktop: ${inst.store} notified without the notifications feature: ${title}`);
        return;
      }
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      if (o.test) {
        o.test.notifications.push({ store: inst.store, title, body });
        return;
      }
      if (Notification.isSupported()) new Notification({ title, body, silent: opts.silent === true }).show();
    },
    openSettings: () => o.openSettings(),
    changed: () => o.changed(),
    async choose(name, targets) {
      if (o.test) return o.test.choose === null ? null : (targets[o.test.choose] ?? null);
      const r = await dialog.showMessageBox({
        type: 'question',
        message: `Open ${name} with`,
        buttons: [...targets.map((t) => `${t.title} (${t.store})`), 'Cancel'],
        cancelId: targets.length,
      });
      return targets[r.response] ?? null;
    },
    async openDefault(path) {
      // Slop Desktop is never the default for these types (rank Alternate
      // in the bundle), so the system opens the file elsewhere.
      if (o.test) {
        o.test.openedDefault.push(path);
        return;
      }
      const err = await shell.openPath(path);
      if (err) o.log(`desktop: opening ${path}: ${err}`);
    },
  };

  const widgets = o.widgetSink && widgetCatalog(o.widgetSink,
    store => installations.get(store)?.features.includes('widgets') === true, o.log);
  if (widgets) ad.adapters.widget = widgets.adapter;

  const host = new DesktopHost({
    installations,
    ui,
    spawn: electronSpawn(o.appproc),
    adapters: ad.adapters,
    platform: process.platform,
    port: o.port,
    log: (level, text) => o.log(`desktop ${level}: ${text}`),
  });

  const bridge = new LiveBridge(host);

  return {
    host,
    bridge,
    widgets,
    async openWidget(key: string) {
      const dest = widgets?.destination(key);
      const inst = dest && installations.get(dest.store);
      if (dest && inst) await ui.open(inst, dest.route);
    },
    installations,
    port: o.port,
    /** windows of Slop Desktop itself take the application menu back */
    focusOther: (w: BrowserWindow | null) => {
      if (w) ad.setFocused(null);
    },
    inspect: () => ({
      ...ad.inspect(),
      statuses: host.statuses(),
      bridge: bridge.status(),
      scene: Object.fromEntries(host.scene.installed().map((s) => [s, host.scene.snapshot(s)])),
    }),
    stop: () => {
      bridge.stop();
      host.stopAll();
      widgets?.close();
      ad.setFocused(null);
    },
  };
}

export type Desktop = ReturnType<typeof createDesktop>;

/** registerBridgeIPC answers window.slopDesktop.send from the shell: only
 * the top frame of the live origin may call. A window that closes,
 * crashes or navigates away closes the views that called from it. */
export function registerBridgeIPC(get: () => LiveBridge | null, liveOrigin: () => string | null): void {
  const watched = new Set<number>();
  ipcMain.handle('slop-desktop:send', async (e, msg) => {
    const f = e.senderFrame;
    const origin = liveOrigin();
    if (!f || f.parent || !origin || f.origin !== origin) {
      return { error: { code: 'permission_denied', message: 'only slop\'s shell on the live host may call Slop Desktop' } };
    }
    const b = get();
    if (!b) {
      return msg?.op?.op === 'hello'
        ? { result: { installed: false } }
        : { error: { code: 'unavailable', message: 'desktop apps run while the server runs' } };
    }
    const wc = e.sender;
    if (!watched.has(wc.id)) {
      const id = wc.id;
      watched.add(id);
      wc.on('destroyed', () => {
        watched.delete(id);
        get()?.closeSender(id);
      });
      wc.on('render-process-gone', () => get()?.closeSender(id));
      wc.on('did-start-navigation', (d: any) => {
        if (d?.isMainFrame && !d?.isSameDocument) get()?.closeSender(id);
      });
    }
    return b.handle(msg, wc.id);
  });
}
