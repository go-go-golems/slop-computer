// The Electron adapters (SLOP-015): each turns a root node of the scene
// into a native object. Constraints they handle (design-doc section 10):
// one application menu per process (composed from the focused
// installation's menus), one dock badge (the sum), file types fixed in the
// bundle (files nodes only route), tray drops on macOS only.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, basename } from 'node:path';

import {
  app,
  BrowserWindow,
  globalShortcut,
  Menu,
  type MenuItemConstructorOptions,
  nativeImage,
  screen,
  shell,
  Tray,
} from 'electron';

import type { IRNode } from '../../../../../web/desktop-api/src/index.ts';
import { isSlopURL } from '../../settings.ts';
import type { Adapter, AdapterEnv } from '../scene.ts';

export interface InstInfo {
  codeDir: string;
  url: string;
  title: string;
  dir: string; // the installation's folder (window bounds)
}

export interface ElectronAdapterOptions {
  info(inst: string): InstInfo;
  port: number;
  /** the preload for windows of installations (the shell bridge) */
  preload?: string;
  preloadArgs?: string[];
  log(level: string, text: string): void;
}

const MIME: Record<string, string> = {
  '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json', '.html': 'text/html',
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.eml': 'message/rfc822', '.ics': 'text/calendar', '.zip': 'application/zip',
};
export const mimeOf = (p: string) => MIME[extname(p).toLowerCase()] ?? 'application/octet-stream';

export function fileItem(p: string) {
  return { kind: 'file', name: basename(p), path: p, size: statSync(p).size, type: mimeOf(p) };
}

function accepts(accept: any, type: string): boolean {
  const types: string[] = accept?.types ?? ['*/*'];
  return types.some((t) => t === '*/*' || t === type || (t.endsWith('/*') && type.startsWith(t.slice(0, -1))));
}

/** menuTemplate builds an Electron menu template from a menu node. */
function menuTemplate(env: AdapterEnv, menuId: string, dyn: Map<string, IRNode[]>): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = [];
  const kids = [...env.children(menuId).map((id) => env.node(id)!).filter(Boolean), ...(dyn.get(menuId) ?? [])];
  for (const n of kids) {
    const p = (dyn.get(menuId)?.includes(n) ? n.props : env.props(n.id)) as Record<string, any>;
    if (p.visible === false) continue;
    if (n.kind === 'separator') items.push({ type: 'separator' });
    else if (n.kind === 'item') {
      items.push({
        id: n.id, label: String(p.label ?? ''), enabled: p.enabled !== false,
        type: p.checked === undefined ? 'normal' : 'checkbox', checked: p.checked === true,
        accelerator: typeof p.accel === 'string' ? p.accel : undefined, registerAccelerator: false,
        click: () => void env.dispatch(n.id, 'click').catch(() => {}),
      });
    } else if (n.kind === 'menu') {
      items.push({ id: n.id, label: String(p.label ?? ''), submenu: menuTemplate(env, n.id, dyn) });
    }
  }
  return items;
}

function dynamicMenus(env: AdapterEnv, root: string): string[] {
  const out: string[] = [];
  const walk = (id: string) => {
    const n = env.node(id);
    if (n?.kind === 'menu' && n.props.dynamic) out.push(id);
    for (const c of env.children(id)) walk(c);
  };
  walk(root);
  return out;
}

export function electronAdapters(o: ElectronAdapterOptions) {
  // --- the application menu: Slop Desktop's own, plus the focused installation's ---
  const menubars = new Map<string, { env: AdapterEnv; id: string; dyn: Map<string, IRNode[]> }>();
  const localKeys = new Map<string, { env: AdapterEnv; id: string }>(); // non-global shortcuts
  let focused: string | null = null;
  const composeMenu = () => {
    const tpl: MenuItemConstructorOptions[] = [];
    if (process.platform === 'darwin') tpl.push({ role: 'appMenu' });
    tpl.push({ role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' });
    const mb = focused ? menubars.get(focused) : undefined;
    if (mb) for (const m of mb.env.children(mb.id)) {
      const p = mb.env.props(m) as any;
      if (p.visible !== false) tpl.push({ label: String(p.label ?? ''), submenu: menuTemplate(mb.env, m, mb.dyn) });
    }
    const keys: MenuItemConstructorOptions[] = [];
    for (const [k, s] of localKeys) {
      if (!focused || !k.startsWith(`${focused}\0`)) continue;
      const accel = String(s.env.props(s.id).accel ?? '');
      keys.push({ label: accel, accelerator: accel, visible: false, click: () => void s.env.dispatch(s.id, 'press').catch(() => {}) });
    }
    if (keys.length) tpl.push({ label: 'Shortcuts', visible: false, submenu: keys });
    tpl.push({ role: 'windowMenu' });
    Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
  };
  const setFocused = (inst: string | null) => {
    if (focused === inst) return;
    focused = inst;
    composeMenu();
  };

  // --- tray ---------------------------------------------------------------------------
  interface TrayH { tray: Tray | null; dyn: Map<string, IRNode[]>; timer?: NodeJS.Timeout; flashing?: boolean }
  const trays = new Map<string, TrayH>(); // `${inst}\0${id}`, for inspect
  const image = (env: AdapterEnv, icon: unknown) => {
    const p = join(o.info(env.inst).codeDir, String(icon ?? ''));
    const img = existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
    if (/template/i.test(basename(p)) || /tray/i.test(basename(p))) img.setTemplateImage(true);
    return img;
  };
  const title = (p: Record<string, any>) => {
    const mark = { busy: '⋯', error: '!', attention: '•' }[p.status as string] ?? '';
    return [p.label, p.badge === null || p.badge === undefined ? '' : String(p.badge), mark].filter((x) => x !== undefined && x !== '').join(' ');
  };
  const trayMenu = (env: AdapterEnv, id: string, h: TrayH) => {
    const menuId = env.children(id).find((c) => env.node(c)?.kind === 'menu');
    if (!h.tray) return;
    if (!menuId) {
      h.tray.setContextMenu(null);
      return;
    }
    const menu = Menu.buildFromTemplate(menuTemplate(env, menuId, h.dyn));
    menu.on('menu-will-close', () => void refreshDynamic(env, id, h));
    h.tray.setContextMenu(menu);
  };
  const refreshDynamic = async (env: AdapterEnv, id: string, h: TrayH) => {
    const menus = dynamicMenus(env, id);
    if (menus.length === 0) return;
    for (const m of menus) {
      try {
        h.dyn.set(m, await env.dynamic(m));
      } catch (e) {
        o.log('warn', `${env.inst} ${m}: ${(e as Error).message}`);
      }
    }
    trayMenu(env, id, h);
  };
  const dropTargets = (env: AdapterEnv, trayId: string) =>
    env.nodes().filter((n) => n.kind === 'drop' && ((env.props(n.id).targets as string[]) ?? []).some((t) => t === 'tray' || t === trayId));
  const deliverDrop = (env: AdapterEnv, trayId: string, items: any[]) => {
    for (const d of dropTargets(env, trayId)) {
      const p = env.props(d.id) as any;
      const ok = items.filter((it) => accepts(p.accept, it.type));
      const max = p.accept?.maxFiles ?? 20;
      if (ok.length === 0 || ok.length > max) {
        void env.dispatch(d.id, 'reject', { target: trayId, reason: ok.length === 0 ? 'nothing it accepts' : `more than ${max} items` }).catch(() => {});
        continue;
      }
      void env.dispatch(d.id, 'drop', { target: trayId, items: ok }).catch(() => {});
    }
  };
  const tray: Adapter = {
    create(env, id) {
      const p = env.props(id) as any;
      const h: TrayH = { tray: null, dyn: new Map() };
      trays.set(`${env.inst}\0${id}`, h);
      if (p.visible !== false) build(env, id, h);
      h.timer = setInterval(() => void refreshDynamic(env, id, h), 60_000);
      void refreshDynamic(env, id, h);
      return h;
    },
    update(env, id, h0, changed) {
      const h = h0 as TrayH;
      const p = env.props(id) as any;
      if (changed.includes('visible')) {
        if (p.visible === false) {
          h.tray?.destroy();
          h.tray = null;
        } else if (!h.tray) build(env, id, h);
        return;
      }
      if (!h.tray) return;
      if (changed.includes('icon')) h.tray.setImage(image(env, p.icon));
      if (changed.some((c) => ['label', 'badge', 'status'].includes(c))) h.tray.setTitle(title(p));
      if (changed.includes('tooltip')) h.tray.setToolTip(String(p.tooltip ?? o.info(env.inst).title));
    },
    child(env, root, h0, childId, changed) {
      const h = h0 as TrayH;
      const item = h.tray && (h.tray as any)._menu?.getMenuItemById?.(childId);
      if (item && changed.every((c) => ['enabled', 'checked', 'visible'].includes(c))) {
        const p = env.props(childId) as any;
        item.enabled = p.enabled !== false;
        item.checked = p.checked === true;
        item.visible = p.visible !== false;
        return;
      }
      trayMenu(env, root, h);
    },
    destroy(env, id, h0) {
      const h = h0 as TrayH;
      trays.delete(`${env.inst}\0${id}`);
      if (h.timer) clearInterval(h.timer);
      h.tray?.destroy();
      h.tray = null;
    },
    act(env, id, h0, action) {
      const h = h0 as TrayH;
      if (action !== 'flash' || !h.tray || h.flashing) return;
      h.flashing = true;
      const base = title(env.props(id) as any);
      let n = 0;
      const step = setInterval(() => {
        h.tray?.setTitle(n % 2 === 0 ? `${base} ●`.trim() : base);
        if (++n >= 6) {
          clearInterval(step);
          h.flashing = false;
          h.tray?.setTitle(title(env.props(id) as any));
        }
      }, 250);
    },
  };
  function build(env: AdapterEnv, id: string, h: TrayH) {
    const p = env.props(id) as any;
    h.tray = new Tray(image(env, p.icon));
    h.tray.setToolTip(String(p.tooltip ?? o.info(env.inst).title));
    h.tray.setTitle(title(p));
    const trayRef = h.tray;
    const origSet = trayRef.setContextMenu.bind(trayRef);
    trayRef.setContextMenu = (m: Menu | null) => {
      (trayRef as any)._menu = m;
      origSet(m);
    };
    trayMenu(env, id, h);
    h.tray.on('click', () => void env.dispatch(id, 'click').catch(() => {}));
    h.tray.on('drop-files', (_e, files: string[]) => deliverDrop(env, id, files.filter((f) => existsSync(f)).map(fileItem)));
    h.tray.on('drop-text', (_e, text: string) => deliverDrop(env, id, [{ kind: 'text', text, type: 'text/plain' }]));
  }

  // --- the menu bar --------------------------------------------------------------------
  const menubar: Adapter = {
    create(env, id) {
      const h = { env, id, dyn: new Map<string, IRNode[]>() };
      menubars.set(env.inst, h);
      void (async () => {
        for (const m of dynamicMenus(env, id)) h.dyn.set(m, await env.dynamic(m).catch(() => []));
        if (focused === env.inst) composeMenu();
      })();
      if (focused === env.inst) composeMenu();
      return h;
    },
    update(env) {
      if (focused === env.inst) composeMenu();
    },
    child(env) {
      if (focused === env.inst) composeMenu();
    },
    destroy(env) {
      menubars.delete(env.inst);
      if (focused === env.inst) composeMenu();
    },
  };

  // --- windows -------------------------------------------------------------------------
  interface WinH { id: string; env: AdapterEnv; win: BrowserWindow | null }
  const windows = new Map<string, WinH>(); // `${inst}\0${id}`
  const boundsFile = (inst: string) => join(o.info(inst).dir, 'windows.json');
  const loadBounds = (inst: string, id: string) => {
    try {
      return JSON.parse(readFileSync(boundsFile(inst), 'utf8'))[id];
    } catch {
      return undefined;
    }
  };
  const saveBounds = (inst: string, id: string, b: Electron.Rectangle) => {
    let all: Record<string, unknown> = {};
    try {
      all = JSON.parse(readFileSync(boundsFile(inst), 'utf8'));
    } catch {
      /* none yet */
    }
    all[id] = b;
    writeFileSync(boundsFile(inst), JSON.stringify(all, null, 2));
  };
  const place = (w: BrowserWindow, pos: unknown) => {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const [ww, wh] = w.getSize();
    if (Array.isArray(pos)) return w.setPosition(pos[0], pos[1]);
    const at: Record<string, [number, number]> = {
      center: [area.x + (area.width - ww) / 2, area.y + (area.height - wh) / 2],
      'center-top': [area.x + (area.width - ww) / 2, area.y + 40],
      'top-left': [area.x + 20, area.y + 20],
      'top-right': [area.x + area.width - ww - 20, area.y + 20],
      'bottom-left': [area.x + 20, area.y + area.height - wh - 20],
      'bottom-right': [area.x + area.width - ww - 20, area.y + area.height - wh - 20],
    };
    if (pos === 'cursor') {
      const c = screen.getCursorScreenPoint();
      return w.setPosition(c.x, c.y);
    }
    const xy = at[String(pos ?? 'center')] ?? at.center;
    w.setPosition(Math.round(xy[0]), Math.round(xy[1]));
  };
  const resolve = async (env: AdapterEnv, v: unknown, args: Record<string, unknown>) =>
    v && typeof v === 'object' && '$instance' in (v as any) ? env.instance((v as any).$instance, args) : v;
  const openWindow = async (h: WinH, args: Record<string, unknown> = {}) => {
    if (h.win) {
      h.win.show();
      h.win.focus();
      return;
    }
    const env = h.env;
    const p = env.props(h.id) as any;
    const node = env.node(h.id)!;
    const page = String((await resolve(env, node.props.page, args)) ?? '/');
    const winTitle = String((await resolve(env, node.props.title ?? p.title, args)) ?? o.info(env.inst).title);
    const [width, height] = (p.size as number[]) ?? [800, 600];
    const remembered = (p.remember ?? []).includes('bounds') ? loadBounds(env.inst, h.id) : undefined;
    const w = new BrowserWindow({
      width, height, title: winTitle, show: false, frame: p.frame !== false, resizable: p.resizable !== false,
      alwaysOnTop: p.onTop === true, opacity: typeof p.opacity === 'number' ? p.opacity : 1,
      ...(remembered ?? {}),
      webPreferences: {
        contextIsolation: true, sandbox: true, nodeIntegration: false,
        ...(o.preload ? { preload: o.preload, additionalArguments: o.preloadArgs ?? [] } : {}),
      },
    });
    h.win = w;
    if (!remembered) place(w, p.position);
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (isSlopURL(url, o.port)) return { action: 'allow' };
      void shell.openExternal(url);
      return { action: 'deny' };
    });
    w.webContents.on('will-navigate', (e, url) => {
      if (!isSlopURL(url, o.port)) {
        e.preventDefault();
        void shell.openExternal(url);
      }
    });
    w.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape' && ((env.props(h.id).hideOn as string[]) ?? []).includes('escape')) w.hide();
    });
    w.on('focus', () => {
      setFocused(env.inst);
      void env.dispatch(h.id, 'focus').catch(() => {});
    });
    w.on('blur', () => {
      void env.dispatch(h.id, 'blur').catch(() => {});
      if (((env.props(h.id).hideOn as string[]) ?? []).includes('blur')) w.hide();
    });
    w.on('show', () => void env.dispatch(h.id, 'open', { args }).catch(() => {}));
    w.on('close', () => {
      if ((env.props(h.id).remember as string[] | undefined)?.includes('bounds')) saveBounds(env.inst, h.id, w.getBounds());
    });
    w.on('closed', () => {
      h.win = null;
      void env.dispatch(h.id, 'closed').catch(() => {});
    });
    w.once('ready-to-show', () => {
      w.show();
      w.focus();
    });
    await w.loadURL(`${o.info(env.inst).url}#${page}`);
  };
  const window: Adapter = {
    create(env, id) {
      const h: WinH = { id, env, win: null };
      windows.set(`${env.inst}\0${id}`, h);
      return h;
    },
    update(env, id, h0, changed) {
      const w = (h0 as WinH).win;
      if (!w) return;
      const p = env.props(id) as any;
      for (const c of changed) {
        if (c === 'opacity' && typeof p.opacity === 'number') w.setOpacity(p.opacity);
        if (c === 'size' && Array.isArray(p.size)) w.setSize(p.size[0], p.size[1]);
        if (c === 'onTop') w.setAlwaysOnTop(p.onTop === true);
        if (c === 'resizable') w.setResizable(p.resizable !== false);
        if (c === 'title' && typeof p.title === 'string') w.setTitle(p.title);
        if (c === 'position') place(w, p.position);
      }
    },
    destroy(env, id, h0) {
      (h0 as WinH).win?.destroy();
      windows.delete(`${env.inst}\0${id}`);
    },
  };
  const windowAction = async (inst: string, id: string, action: string, args: Record<string, unknown> = {}) => {
    const h = windows.get(`${inst}\0window:${id}`) ?? windows.get(`${inst}\0${id}`);
    if (!h) throw Object.assign(new Error(`no window '${id}' in ${inst}'s plan`), { code: 'not_found' });
    switch (action) {
      case 'open':
        return openWindow(h, args);
      case 'toggle':
        if (h.win?.isVisible() && h.win.isFocused()) return h.win.hide();
        return openWindow(h, args);
      case 'focus':
        return h.win ? h.win.focus() : openWindow(h, args);
      case 'hide':
        return h.win?.hide();
      case 'close':
        return h.win?.close();
      case 'send':
        h.win?.webContents.send('slop-desktop:message', args.data);
        return;
    }
    throw Object.assign(new Error(`unknown window action ${action}`), { code: 'invalid_argument' });
  };

  // --- shortcuts -----------------------------------------------------------------------
  interface KeyH { accel: string | null; local: boolean }
  const keys = new Map<string, KeyH>(); // for inspect
  const register = (env: AdapterEnv, id: string): KeyH => {
    const p = env.props(id) as any;
    if (!p.global) {
      localKeys.set(`${env.inst}\0${id}`, { env, id });
      if (focused === env.inst) composeMenu();
      return { accel: String(p.accel), local: true };
    }
    for (const a of [p.accel, p.fallback].filter(Boolean)) {
      try {
        if (globalShortcut.register(String(a), () => void env.dispatch(id, 'press').catch(() => {}))) return { accel: String(a), local: false };
      } catch (e) {
        o.log('warn', `${env.inst} ${id}: ${(e as Error).message}`);
      }
    }
    void env.dispatch(id, 'conflict', { accel: p.accel, owner: 'another program' }).catch(() => {});
    o.log('warn', `${env.inst} ${id}: ${p.accel} is taken by another program`);
    return { accel: null, local: false };
  };
  const unregister = (env: AdapterEnv, id: string, h: KeyH) => {
    if (h.local) {
      localKeys.delete(`${env.inst}\0${id}`);
      if (focused === env.inst) composeMenu();
    } else if (h.accel) globalShortcut.unregister(h.accel);
  };
  const shortcut: Adapter = {
    create: (env, id) => {
      const h = register(env, id);
      keys.set(`${env.inst}\0${id}`, h);
      return h;
    },
    update(env, id, h0, changed) {
      if (!changed.some((c) => ['accel', 'global', 'fallback'].includes(c))) return;
      const h = h0 as KeyH;
      unregister(env, id, h);
      Object.assign(h, register(env, id));
    },
    destroy: (env, id, h) => {
      keys.delete(`${env.inst}\0${id}`);
      unregister(env, id, h as KeyH);
    },
  };

  // --- the dock: one badge for every installation -----------------------------------------
  const badges = new Map<string, unknown>();
  const showBadge = () => {
    if (!app.dock) return;
    let sum = 0;
    let other = false;
    for (const b of badges.values()) {
      if (typeof b === 'number') sum += b;
      else if (b !== null && b !== undefined && b !== '') other = true;
    }
    app.dock.setBadge(sum > 0 ? String(sum) : other ? '•' : '');
  };
  const dock: Adapter = {
    create(env, id) {
      badges.set(env.inst, env.props(id).badge);
      showBadge();
      return { id };
    },
    update(env, id) {
      badges.set(env.inst, env.props(id).badge);
      showBadge();
    },
    destroy(env) {
      badges.delete(env.inst);
      showBadge();
    },
  };

  // --- drop targets and file types: registries the tray, the dock and open-file use ---
  const registry: Adapter = { create: (_env, id) => ({ id }), update() {}, destroy() {} };

  return {
    adapters: { tray, menubar, window, shortcut, dock, drop: registry, files: registry } as Record<string, Adapter>,
    windowAction,
    setFocused,
    composeMenu,
    /** test introspection: what the adapters show now */
    inspect() {
      const name = (k: string) => k.replace('\0', ' ');
      return {
        trays: [...trays.entries()].map(([k, h]) => {
          const labels = (m: Menu | undefined): unknown[] =>
            (m?.items ?? []).filter((i) => i.visible).map((i) => (i.type === 'separator' ? '—' : i.submenu ? { [i.label]: labels(i.submenu) } : `${i.label}${i.enabled ? '' : ' (off)'}`));
          return { key: name(k), shown: !!h.tray, title: h.tray?.getTitle() ?? null, menu: labels((h.tray as any)?._menu) };
        }),
        shortcuts: [...keys.entries()].map(([k, h]) => ({
          key: name(k), accel: h.accel, local: h.local, registered: !!h.accel && !h.local && globalShortcut.isRegistered(h.accel),
        })),
        windows: [...windows.entries()].map(([k, h]) => ({ key: name(k), url: h.win?.webContents.getURL() ?? null, open: !!h.win, visible: !!h.win?.isVisible(), opacity: h.win?.getOpacity() })),
        dockBadge: app.dock?.getBadge?.() ?? '',
      };
    },
  };
}
