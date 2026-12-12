// The preload of the slop window and of desktop apps' windows (SLOP-015).
// It exposes window.slopDesktop only at the top of the live origin, where
// only slop's shell runs (app pages are sandboxed iframes on their own
// origins, which preloads do not reach; actor HTML there has an opaque
// origin). Everywhere else it does nothing. The main process checks the
// sender again and checks every operation.
import { contextBridge, ipcRenderer } from 'electron';

const flag = '--slop-live-origin=';
const live = process.argv.find((a) => a.startsWith(flag))?.slice(flag.length) ?? '';

if (live && location.origin === live) {
  contextBridge.exposeInMainWorld('slopDesktop', {
    send: (msg: unknown) => ipcRenderer.invoke('slop-desktop:send', msg),
    onMessage: (f: (data: unknown) => void) => {
      ipcRenderer.on('slop-desktop:message', (_e, data) => f(data));
    },
  });
}
