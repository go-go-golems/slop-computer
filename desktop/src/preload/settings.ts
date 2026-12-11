// The only bridge between this app's own pages (settings, log) and the
// main process. The slop window has no preload at all.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktop', {
  state: () => ipcRenderer.invoke('state'),
  saveSettings: (s: unknown) => ipcRenderer.invoke('settings:save', s),
  start: () => ipcRenderer.invoke('server:start'),
  stop: () => ipcRenderer.invoke('server:stop'),
  restart: () => ipcRenderer.invoke('server:restart'),
  openSlop: () => ipcRenderer.invoke('slop:open'),
  backupNow: () => ipcRenderer.invoke('backup:now'),
  restoreBackup: (name: string) => ipcRenderer.invoke('backup:restore', name),
  installCLI: () => ipcRenderer.invoke('cli:install'),
  readLog: () => ipcRenderer.invoke('log:read'),
  openData: () => ipcRenderer.invoke('open:data'),
  openLogs: () => ipcRenderer.invoke('open:logs'),
  onState: (f: (s: unknown) => void) => {
    ipcRenderer.on('state', (_e, s) => f(s));
  },
});
