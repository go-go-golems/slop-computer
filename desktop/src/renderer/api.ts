// Types of window.desktop (src/preload/settings.ts) for the pages.
export interface Status {
  state: 'stopped' | 'starting' | 'running' | 'stopping' | 'failed' | 'external';
  port: number;
  pid?: number;
  message?: string;
}

export interface Settings {
  version: 1;
  port: number;
  owner: { email: string; name: string };
  llm: 'pi' | 'fake' | 'off';
  piAgentDir: string;
  dataDir: string;
  openAtLogin: boolean;
  llmGranted: boolean;
}

export interface Snapshot {
  status: Status;
  settings: Settings | null;
  firstRun: boolean;
  lastError: string;
  version: string;
  binary: string;
  paths: { root: string; data: string; log: string; backups: string };
  cli: { target: string; state: 'installed' | 'missing' | 'foreign' };
  backups: string[];
}

export interface DesktopAPI {
  state(): Promise<Snapshot>;
  saveSettings(s: Settings): Promise<Snapshot>;
  start(): Promise<Snapshot>;
  stop(): Promise<Snapshot>;
  restart(): Promise<Snapshot>;
  openSlop(): Promise<void>;
  backupNow(): Promise<Snapshot>;
  restoreBackup(name: string): Promise<Snapshot>;
  installCLI(): Promise<string>;
  readLog(): Promise<string>;
  openData(): Promise<void>;
  openLogs(): Promise<void>;
  onState(f: (s: Snapshot) => void): void;
}

export const desktop = (window as unknown as { desktop: DesktopAPI }).desktop;
