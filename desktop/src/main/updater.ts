// Updates through electron-updater (GitHub releases, electron-builder.yml
// publish). Only a packaged app checks; $SLOP_DESKTOP_NO_UPDATES=1 turns it
// off. An update is installed only after the person agrees, and only after
// beforeInstall stopped the server and backed up the data directory.
import { app, dialog } from 'electron';

import type { LogFile } from './logs.ts';

export interface UpdaterOptions {
  log: LogFile;
  beforeInstall: (version: string) => Promise<void>;
}

export function startUpdater(opts: UpdaterOptions): void {
  if (!app.isPackaged || process.env.SLOP_DESKTOP_NO_UPDATES === '1') return;
  // electron-updater reads app-update.yml from the bundle; load it only in
  // a packaged app.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('error', (err) => opts.log.note(`update: ${err.message}`));
  autoUpdater.on('update-downloaded', async (info) => {
    const r = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Restart and update', 'Later'],
      cancelId: 1,
      message: `Slop Desktop ${info.version} is ready`,
      detail: 'The server stops and the data folder is backed up before the update is installed.',
    });
    if (r.response !== 0) return;
    try {
      await opts.beforeInstall(info.version);
    } catch (err) {
      dialog.showErrorBox('Update postponed', `The backup failed: ${(err as Error).message}`);
      return;
    }
    autoUpdater.quitAndInstall();
  });
  void autoUpdater.checkForUpdates().catch((err) => opts.log.note(`update check: ${err.message}`));
  setInterval(() => void autoUpdater.checkForUpdates().catch(() => {}), 6 * 3600 * 1000);
}
