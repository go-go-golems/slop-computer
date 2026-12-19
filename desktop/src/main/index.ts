// Slop Desktop's main process: it supervises the slop server, opens the
// slop window signed in as the owner, keeps the tray menu current, serves
// the settings and log windows over IPC, and installs updates after a
// backup. The pieces that do not need Electron live in the modules it
// imports and are tested on their own.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} from 'electron';

import { cliLogin, grantLLM, handoffURL, needsCLILogin } from './auth.ts';
import { backupNow, list as listBackups, restore } from './backup.ts';
import { cliState, cliTarget, installCLI } from './cli.ts';
import { createDesktop, type Desktop, registerBridgeIPC, type TestAnswers } from './desktop/electron.ts';
import { widgetKey, type WidgetSink } from './desktop/widgets.ts';
import { Installations } from './desktop/installations.ts';
import { LogFile } from './logs.ts';
import { choosePort } from './net.ts';
import { DEFAULT_PORT, hosts, isSlopURL, load, mainURL, type Paths, paths, save, type Settings, validate } from './settings.ts';
import { type Status, Supervisor } from './supervisor.ts';
import { startUpdater } from './updater.ts';

// Tests and a second profile set their own userData directory.
if (process.env.SLOP_DESKTOP_USER_DATA) app.setPath('userData', process.env.SLOP_DESKTOP_USER_DATA);

const root = app.getPath('userData');
let settings: Settings | null = load(join(root, 'desktop.json'));
let P: Paths = paths(root, settings?.dataDir);
const log = new LogFile(P.log);

// The slop binary: inside the bundle when packaged, else the repository's
// own build (make build) or $SLOP_BINARY.
const binary = app.isPackaged
  ? join(process.resourcesPath, 'bin', process.platform === 'win32' ? 'slop.exe' : 'slop')
  : process.env.SLOP_BINARY || resolve(__dirname, '..', '..', 'slop');

const sup = new Supervisor({ binary }, log);
let tray: Tray | null = null;
let slopWindow: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let logsWindow: BrowserWindow | null = null;
let quitting = false;
let lastError = '';

// Desktop apps (SLOP-015): one host per running server.
let desk: Desktop | null = null;
let updateTimer: NodeJS.Timeout | null = null;
let loginTimer: NodeJS.Timeout | null = null;
const testMode = process.env.SLOP_DESKTOP_TEST === '1';
const testAnswers: TestAnswers = { approve: true, confirm: true, open: [], save: null, choose: 0, notifications: [], openedDefault: [] };
let deskReady = false;
let changedTimer: NodeJS.Timeout | null = null;

// Files the system opens with Slop Desktop (Open With, a drop on the dock
// icon) wait until the desktop apps run, then go to the app that takes
// them (SLOP-015).
const pendingFiles: string[] = [];
async function flushFiles(): Promise<void> {
  if (!desk || !deskReady || pendingFiles.length === 0) return;
  const paths = pendingFiles.splice(0);
  try {
    const routed = await desk.host.openFiles(paths);
    for (const r of routed) log.note(`desktop: ${r.path} → ${r.store ?? 'no app'}`);
  } catch (err) {
    log.note(`desktop: opening files: ${(err as Error).message}`);
  }
}
function fileArgs(argv: string[]): string[] {
  if (process.platform === 'darwin') return []; // macOS sends open-file
  return argv.slice(1).filter((a) => !a.startsWith('-') && existsSync(a) && statSync(a).isFile());
}
// A cold launch can receive the URL before there is a server or a plan.
// Only the latest pending selection matters in the single Slop window.
let initialWindowReady = false;
let pendingWidget: string | undefined;
function flushWidget() {
  if (!initialWindowReady || !deskReady || !desk || !pendingWidget) return;
  const key = pendingWidget;
  pendingWidget = undefined;
  void desk.openWidget(key).catch(err => log.note(`opening widget: ${err.message}`));
}

app.on('will-finish-launching', () => {
  app.on('open-url', (event, url) => {
    event.preventDefault();
    const key = widgetKey(url);
    if (key) {
      pendingWidget = key;
      flushWidget();
    }
  });
  app.on('open-file', (e, path) => {
    e.preventDefault();
    pendingFiles.push(path);
    void flushFiles();
  });
});
pendingFiles.push(...fileArgs(process.argv));
const STORE_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

const iconDir = join(__dirname, 'icons');
const rendererDir = join(__dirname, 'renderer');

// ---- server ---------------------------------------------------------

async function startServer(): Promise<Status> {
  if (!settings) return sup.current;
  P = paths(root, settings.dataDir);
  if (!existsSync(binary)) {
    lastError = `the slop binary is missing at ${binary}`;
    log.note(lastError);
    return sup.current;
  }
  const st = await sup.start(settings, P);
  if (st.state === 'running') await afterRunning();
  return st;
}

// afterRunning keeps the CLI login fresh and grants the owner LLM access
// once. Failures are logged and shown, but do not stop the server.
async function afterRunning(): Promise<void> {
  if (!settings) return;
  try {
    await renewCLILogin();
    if (settings.llm !== 'off' && !settings.llmGranted) {
      await grantLLM(binary, settings.port, settings.owner.email);
      settings = { ...settings, llmGranted: true };
      save(P.settings, settings);
      log.note(`LLM access on for ${settings.owner.email}`);
    }
    lastError = '';
  } catch (err) {
    lastError = (err as Error).message;
    log.note(lastError);
  }
  await moveMountsAfterPortChange();
  startDesktop();
}

// renewCLILogin keeps the owner's CLI login: after each start, and once a
// day while the server runs (it lasts 90 days; a tray app stays open).
async function renewCLILogin(): Promise<void> {
  if (!settings || !sup.launchSecret || !needsCLILogin(P.cliLogin, settings.port)) return;
  const l = await cliLogin(binary, settings.port, sup.launchSecret, P.cliLogin);
  log.note(`CLI login ${l.tokenId} for ${l.server} (remote ${l.remote})`);
}

// After a port change the server's hosts carry the new port, and slop keys
// mounts by host: move the old port's mounts (SLOP-014 14.4), and recreate
// the Slop window, whose preload trusts one live origin.
let movedFrom: number | null = null;
async function moveMountsAfterPortChange(): Promise<void> {
  if (!settings || movedFrom === null || movedFrom === settings.port) return;
  const from = movedFrom;
  movedFrom = null;
  try {
    const r = await new Installations(root, binary, settings.port, () => sup.launchSecret).moveMounts(from);
    log.note(`port ${from} → ${settings.port}: moved ${r.moved.length} mounts${r.kept.length ? `, kept ${r.kept.join(', ')}` : ''}`);
  } catch (err) {
    log.note(`moving mounts from port ${from}: ${(err as Error).message}`);
  }
  slopWindow?.destroy();
  slopWindow = null;
}

let testCatalog = '[]';
function widgetSink(): WidgetSink | undefined {
  if (testMode) return { publish(json) { testCatalog = json; } };
  if (process.platform !== 'darwin' || !app.isPackaged || process.env.SLOP_DESKTOP_USER_DATA) return;
  const path = join(process.resourcesPath, 'SlopWidgets.node');
  if (!existsSync(path)) return;
  try {
    return require(path) as WidgetSink;
  } catch (err) {
    log.note(`widgets unavailable: ${(err as Error).message}`);
    return;
  }
}

// startDesktop runs the installed desktop apps against the server; a new
// port means new installations (their delegates live in that server).
function startDesktop(): void {
  if (!settings) return;
  if (desk && desk.port === settings.port) return;
  stopDesktop();
  desk = createDesktop({
    widgetSink: widgetSink(),
    root,
    binary,
    port: settings.port,
    appproc: join(__dirname, 'appproc.cjs'),
    launchSecret: () => sup.launchSecret,
    preload: join(__dirname, 'shell-preload.cjs'),
    liveOrigin: liveOrigin(settings.port),
    log: (t) => log.note(t),
    openInSlop,
    openSettings: () => openSettings(false),
    changed: () => {
      // live changes come in bursts; send the settings window one update
      if (changedTimer) return;
      changedTimer = setTimeout(() => {
        changedTimer = null;
        settingsWindow?.webContents.send('state', snapshot());
      }, 150);
    },
    test: testMode ? testAnswers : undefined,
  });
  const started = desk;
  void desk.host.startAll().then(() => {
    if (desk !== started) return;
    deskReady = true;
    desk.widgets?.flush();
    flushWidget();
    void flushFiles();
  });
  updateTimer = setInterval(() => void desk?.host.checkUpdates(), testMode ? 3000 : 120_000);
  loginTimer = setInterval(() => void renewCLILogin().catch((e) => log.note(`CLI login: ${(e as Error).message}`)), 24 * 3600_000);
}

const liveOrigin = (port: number) => `http://${hosts(port).live}`;

function stopDesktop(): void {
  deskReady = false;
  if (loginTimer) clearInterval(loginTimer);
  loginTimer = null;
  if (updateTimer) clearInterval(updateTimer);
  updateTimer = null;
  desk?.stop();
  desk = null;
}

sup.on('state', (st: Status) => {
  if (st.state === 'stopping' || st.state === 'stopped' || st.state === 'failed') stopDesktop();
  updateTray(st);
  for (const w of [settingsWindow, logsWindow]) w?.webContents.send('state', snapshot());
});

// ---- the slop window ------------------------------------------------

async function openSlop(returnPath = '/'): Promise<void> {
  if (!settings) return openSettings(true);
  const st = sup.current;
  if (st.state !== 'running' && st.state !== 'external') {
    const started = await startServer();
    if (started.state !== 'running' && started.state !== 'external') return openSettings(false);
  }
  if (!slopWindow || slopWindow.isDestroyed()) slopWindow = createSlopWindow();
  await loadSignedIn(slopWindow, returnPath);
  slopWindow.show();
  slopWindow.focus();
}

// openApps shows the live host (apps.localhost) in the slop window; it
// signs in through the main host's handoff on its own.
async function openApps(): Promise<void> {
  await openSlop('/');
  if (slopWindow && settings) await slopWindow.loadURL(`http://apps.localhost:${settings.port}/`);
}

// openInSlop shows a page of the live host (a desktop app's page) in the
// slop window, which is signed in.
async function openInSlop(url: string): Promise<void> {
  if (!slopWindow || slopWindow.isDestroyed()) await openSlop('/');
  if (!slopWindow) return;
  await slopWindow.loadURL(url);
  slopWindow.show();
  slopWindow.focus();
}

function createSlopWindow(): BrowserWindow {
  const port = settings!.port;
  const w = new BrowserWindow({
    width: 1280,
    height: 860,
    title: 'Slop',
    show: false,
    webPreferences: {
      // The shell preload exposes Slop Desktop's live bridge only at the
      // top of the live origin, where only slop's shell runs; pages from
      // slop (apps, other people's apps) get no access to this app.
      preload: join(__dirname, 'shell-preload.cjs'),
      additionalArguments: [`--slop-live-origin=${liveOrigin(port)}`],
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (isSlopURL(url, port)) return { action: 'allow' };
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, url) => {
    if (!isSlopURL(url, port)) {
      e.preventDefault();
      void shell.openExternal(url);
    }
  });
  // A session that expired lands on /auth/login: sign in again.
  w.webContents.on('did-navigate', (_e, url) => {
    const u = new URL(url);
    if (u.host === `slop.localhost:${port}` && u.pathname === '/auth/login' && sup.launchSecret) {
      void loadSignedIn(w, u.searchParams.get('return') || '/');
    }
  });
  w.on('closed', () => {
    if (slopWindow === w) slopWindow = null;
  });
  return w;
}

async function loadSignedIn(w: BrowserWindow, returnPath: string): Promise<void> {
  const port = settings!.port;
  if (sup.launchSecret) {
    try {
      await w.loadURL(await handoffURL(port, sup.launchSecret, returnPath));
      return;
    } catch (err) {
      log.note(`sign-in link: ${(err as Error).message}`);
    }
  }
  // An external server: sign in the way it offers.
  await w.loadURL(mainURL(port) + returnPath);
}

// ---- settings and log windows ---------------------------------------

function localWindow(file: string, opts: { width: number; height: number; title: string }, query: Record<string, string> = {}) {
  const w = new BrowserWindow({
    ...opts,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  w.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  void w.loadFile(join(rendererDir, file), { query });
  w.once('ready-to-show', () => w.show());
  return w;
}

function openSettings(firstRun = false): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = localWindow(
    'settings.html',
    { width: 620, height: 760, title: firstRun ? 'Welcome to Slop Desktop' : 'Slop Desktop Settings' },
    firstRun ? { firstRun: '1' } : {},
  );
  settingsWindow.on('closed', () => (settingsWindow = null));
}

function openLogs(): void {
  if (logsWindow && !logsWindow.isDestroyed()) {
    logsWindow.show();
    return;
  }
  logsWindow = localWindow('logs.html', { width: 900, height: 600, title: 'Slop server log' });
  logsWindow.on('closed', () => (logsWindow = null));
}

// ---- tray -----------------------------------------------------------

function trayImage(running: boolean) {
  const img = nativeImage.createFromPath(join(iconDir, running ? 'trayTemplate.png' : 'trayStoppedTemplate.png'));
  img.setTemplateImage(true);
  return img;
}

const stateLine: Record<Status['state'], string> = {
  stopped: 'Slop is stopped',
  starting: 'Slop is starting…',
  running: 'Slop is running',
  stopping: 'Slop is stopping…',
  failed: 'Slop failed to start',
  external: 'Attached to a server started elsewhere',
};

function updateTray(st: Status = sup.current): void {
  if (!tray) return;
  tray.setImage(trayImage(st.state === 'running' || st.state === 'external'));
  const port = settings?.port ?? DEFAULT_PORT;
  const ours = st.state !== 'external';
  const up = st.state === 'running' || st.state === 'external';
  const busy = st.state === 'starting' || st.state === 'stopping';
  tray.setToolTip(`${stateLine[st.state]} (port ${port})`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `${stateLine[st.state]} (port ${port})`, enabled: false },
      ...(st.state === 'failed' && st.message ? [{ label: st.message.split('\n')[0].slice(0, 80), enabled: false }] : []),
      ...(lastError ? [{ label: lastError.slice(0, 80), enabled: false }] : []),
      { type: 'separator' },
      { label: 'Open Slop', enabled: !!settings && !busy, click: () => void openSlop('/') },
      // In the slop window, not the default browser: Safari's engine
      // cannot resolve *.localhost names.
      { label: `Open apps (apps.localhost:${port})`, enabled: up, click: () => void openApps() },
      { type: 'separator' },
      { label: 'Restart server', enabled: ours && !busy && !!settings, click: () => void restartServer() },
      up && ours
        ? { label: 'Stop server', enabled: !busy, click: () => void sup.stop() }
        : { label: 'Start server', enabled: !busy && !!settings && ours, click: () => void startServer() },
      { label: 'Show log', click: openLogs },
      { label: 'Open data folder', click: () => void shell.openPath(P.data) },
      { label: 'Desktop apps…', enabled: !!desk, click: () => openSettings(false) },
      { label: 'Back up now', enabled: ours && !busy && !!settings, click: () => void backupWithDialog() },
      { type: 'separator' },
      { label: 'Settings…', click: () => openSettings(!settings) },
      { label: 'Install "slop" command…', enabled: cliState(binary) !== 'installed', click: () => void installCLIWithDialog() },
      { type: 'separator' },
      { label: 'Quit Slop Desktop', click: () => app.quit() },
    ]),
  );
}

async function restartServer(): Promise<Status> {
  if (!settings) return sup.current;
  P = paths(root, settings.dataDir);
  const st = await sup.restart(settings, P);
  if (st.state === 'running') await afterRunning();
  return st;
}

// withServerStopped runs f with our server stopped, and starts it again
// if it was running. Backups need the databases at rest (WAL mode).
async function withServerStopped<T>(f: () => T): Promise<T> {
  if (sup.current.state === 'external') throw new Error('the server was started elsewhere; stop it there first');
  const was = sup.current.state === 'running';
  await sup.stop();
  try {
    return f();
  } finally {
    if (was) await startServer();
  }
}

async function backupWithDialog(): Promise<void> {
  try {
    const b = await withServerStopped(() => backupNow(P.data, P.backups, 'manual'));
    log.note(`backup ${b.name}`);
    await dialog.showMessageBox({ message: 'Backup made', detail: b.path });
  } catch (err) {
    dialog.showErrorBox('Backup failed', (err as Error).message);
  }
}

async function installCLIWithDialog(): Promise<void> {
  try {
    const msg = await installCLI(binary);
    await dialog.showMessageBox({
      message: 'The slop command is installed',
      detail: `${msg}\n\nTry: slop --server desktop whoami`,
    });
  } catch (err) {
    dialog.showErrorBox('Could not install the slop command', (err as Error).message);
  }
  updateTray();
}

// ---- IPC for the settings and log windows ---------------------------

function snapshot() {
  return {
    status: sup.current,
    settings,
    firstRun: !settings,
    lastError,
    version: app.getVersion(),
    binary,
    paths: { root, data: P.data, log: P.log, backups: P.backups },
    cli: { target: cliTarget(), state: cliState(binary) },
    backups: listBackups(P.backups).map((b) => b.name),
    desktop: desk ? desk.host.statuses() : null,
  };
}

function needDesk(): Desktop {
  if (!desk) throw new Error('desktop apps run while the server runs');
  return desk;
}

function storeArg(v: unknown): string {
  if (typeof v !== 'string' || !STORE_ID.test(v)) throw new Error('not a store id');
  return v;
}

// Only this app's own pages (file:// in dist/renderer) may call.
function handle(channel: string, f: (...args: any[]) => unknown): void {
  ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: any[]) => {
    const url = e.senderFrame?.url ?? '';
    if (!url.startsWith('file://') || !decodeURIComponent(new URL(url).pathname).startsWith(rendererDir)) {
      throw new Error(`refused IPC ${channel} from ${url}`);
    }
    return f(...args);
  });
}

function registerIPC(): void {
  handle('state', () => snapshot());
  handle('settings:save', async (input: unknown) => {
    const next = validate(input);
    const first = !settings;
    // The first run picks the first free port from 18300 (or from
    // $SLOP_DESKTOP_PORT, for tests); after that the port stays.
    if (first && next.port === DEFAULT_PORT) next.port = await choosePort(Number(process.env.SLOP_DESKTOP_PORT) || DEFAULT_PORT);
    const prev = settings;
    const restart =
      !prev ||
      prev.port !== next.port ||
      prev.llm !== next.llm ||
      prev.piAgentDir !== next.piAgentDir ||
      prev.dataDir !== next.dataDir ||
      prev.owner.email !== next.owner.email ||
      prev.owner.name !== next.owner.name;
    if (prev && prev.port !== next.port) movedFrom = prev.port;
    if (prev && prev.owner.email !== next.owner.email) next.llmGranted = false;
    else next.llmGranted = prev?.llmGranted ?? false;
    settings = next;
    P = paths(root, next.dataDir);
    save(P.settings, next);
    app.setLoginItemSettings({ openAtLogin: next.openAtLogin });
    if (first) {
      const st = await startServer();
      if (st.state === 'running') void openSlop('/');
    } else if (restart && sup.current.state !== 'external') {
      await restartServer();
    }
    updateTray();
    return snapshot();
  });
  handle('server:start', async () => (await startServer(), snapshot()));
  handle('server:stop', async () => (await sup.stop(), snapshot()));
  handle('server:restart', async () => (await restartServer(), snapshot()));
  handle('slop:open', () => openSlop('/'));
  handle('backup:now', async () => {
    const b = await withServerStopped(() => backupNow(P.data, P.backups, 'manual'));
    log.note(`backup ${b.name}`);
    return snapshot();
  });
  handle('backup:restore', async (name: string) => {
    const r = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Restore', 'Cancel'],
      cancelId: 1,
      message: `Restore the backup ${name}?`,
      detail: 'The server stops, the current data folder is moved aside (not deleted), and the backup takes its place.',
    });
    if (r.response !== 0) return snapshot();
    const aside = await withServerStopped(() => restore(name, P.data, P.backups));
    log.note(`restored ${name}; the previous data is in ${aside}`);
    return snapshot();
  });
  handle('cli:install', async () => {
    const msg = await installCLI(binary);
    updateTray();
    return msg;
  });
  handle('log:read', () => {
    try {
      const text = readFileSync(P.log, 'utf8');
      return text.slice(-200_000);
    } catch {
      return '';
    }
  });
  handle('open:data', () => shell.openPath(P.data));
  handle('open:log', () => shell.showItemInFolder(P.log));
  handle('open:logs', () => openLogs());
  registerBridgeIPC(() => desk?.bridge ?? null, () => (desk ? liveOrigin(desk.port) : null));
  handle('desktop:candidates', () => (desk ? desk.installations.candidates() : []));
  handle('desktop:install', async (store: unknown) => (await needDesk().host.install(storeArg(store)), snapshot()));
  handle('desktop:uninstall', async (store: unknown) => (await needDesk().host.uninstall(storeArg(store)), snapshot()));
  handle('desktop:restart', async (store: unknown) => {
    await needDesk().host.start(storeArg(store)).catch(() => {});
    return snapshot();
  });
  handle('desktop:approve', async (store: unknown) => (await needDesk().host.approvePending(storeArg(store)), snapshot()));
  handle('desktop:undo', (store: unknown, owner: unknown) => {
    if (typeof owner !== 'string' || !owner) throw new Error('not an owner');
    needDesk().host.live(storeArg(store), { op: 'undo', owner }, 'settings');
    return snapshot();
  });
  handle('desktop:check', async () => (await needDesk().host.checkUpdates(), snapshot()));
  handle('desktop:param', (store: unknown, id: unknown, value: unknown) => {
    if (typeof id !== 'string') throw new Error('not a parameter id');
    needDesk().host.setParam(storeArg(store), id, value);
    return snapshot();
  });
}

// Test introspection (SLOP_DESKTOP_TEST=1): the smoke test drives desktop
// apps through this from the main process (Playwright's app.evaluate).
if (testMode) {
  (globalThis as any).slopDesktopTest = {
    answers: testAnswers,
    catalog: () => JSON.parse(testCatalog),
    ready: () => !!desk,
    inspect: () => desk?.inspect() ?? null,
    install: (store: string) => needDesk().host.install(store).then((i) => i.store),
    dispatch: (store: string, id: string, event: string, payload?: Record<string, unknown>) =>
      needDesk().host.dispatch(store, id, event, payload),
    live: (store: string, op: Record<string, unknown>, owner: string) => needDesk().host.live(store, op, owner),
    setParam: (store: string, id: string, value: unknown) => needDesk().host.setParam(store, id, value),
    uninstall: (store: string) => needDesk().host.uninstall(store),
    openFiles: (paths: string[]) => needDesk().host.openFiles(paths),
    openSettings: () => openSettings(false),
  };
}

// ---- lifecycle ------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const files = fileArgs(argv);
    if (files.length === 0) return void openSlop('/');
    pendingFiles.push(...files);
    void flushFiles();
  });

  app.whenReady().then(async () => {
    registerIPC();
    tray = new Tray(trayImage(false));
    updateTray();
    if (!settings) {
      openSettings(true);
    } else {
      await openSlop('/');
    }
    initialWindowReady = true;
    flushWidget();
    startUpdater({
      log,
      beforeInstall: async (version) => {
        // The new slop migrates system.db forward and cannot go back:
        // the backup is the way back.
        quitting = true;
        await sup.stop();
        if (settings && existsSync(P.data)) backupNow(P.data, P.backups, `pre-${version}`);
      },
    });
  });

  // A tray app: closing every window keeps the server running.
  app.on('window-all-closed', () => {});
  // Slop Desktop's own windows take the application menu back from a
  // desktop app's menu bar.
  app.on('browser-window-focus', (_e, w) => {
    if (w === slopWindow || w === settingsWindow || w === logsWindow) desk?.focusOther(w);
  });
  app.on('activate', () => void openSlop('/'));

  app.on('before-quit', (e) => {
    stopDesktop();
    if (quitting || !['running', 'starting'].includes(sup.current.state)) return;
    e.preventDefault();
    quitting = true;
    void sup.stop().finally(() => app.quit());
  });
}

