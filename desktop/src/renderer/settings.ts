// The settings window, and on the first run the welcome form.
import { desktop, type Settings, type Snapshot } from './api.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const firstRun = new URLSearchParams(location.search).get('firstRun') === '1';

const label: Record<string, string> = {
  stopped: 'Stopped',
  starting: 'Starting…',
  running: 'Running',
  stopping: 'Stopping…',
  failed: 'Failed to start',
  external: 'Attached to a server started elsewhere',
};

let snap: Snapshot;
let filled = false;

function render(s: Snapshot): void {
  snap = s;
  const st = s.status;
  const first = !s.settings;
  $('welcome').classList.toggle('hidden', !first);
  $('title').classList.toggle('hidden', first);
  $('more').classList.toggle('hidden', first);
  $('version').textContent = `Version ${s.version}`;
  $('dot').className = `dot ${st.state}`;
  $('status-text').textContent = first
    ? 'Not set up yet'
    : `${label[st.state]}${st.port ? ` on port ${st.port}` : ''}${st.pid ? ` (pid ${st.pid})` : ''}`;
  const msg = [st.state === 'failed' ? st.message : '', s.lastError].filter(Boolean).join('\n');
  $('status-msg').textContent = msg;
  $('status-msg').classList.toggle('hidden', !msg);
  $('server-actions').classList.toggle('hidden', first);
  const busy = st.state === 'starting' || st.state === 'stopping';
  const up = st.state === 'running' || st.state === 'external';
  const ours = st.state !== 'external';
  ($('open') as HTMLButtonElement).disabled = busy;
  ($('restart') as HTMLButtonElement).disabled = busy || !ours;
  ($('startstop') as HTMLButtonElement).disabled = busy || !ours;
  $('startstop').textContent = up ? 'Stop server' : 'Start server';
  ($('backup') as HTMLButtonElement).disabled = busy || !ours;
  $('save').textContent = first ? 'Start Slop' : 'Save';

  const sel = $('backups') as HTMLSelectElement;
  sel.replaceChildren(...s.backups.map((b) => new Option(b, b)));
  ($('restore') as HTMLButtonElement).disabled = s.backups.length === 0 || busy || !ours;

  $('cli-state').textContent =
    s.cli.state === 'installed'
      ? `${s.cli.target} runs this app's slop.`
      : s.cli.state === 'foreign'
        ? `${s.cli.target} is another slop; remove it to install this one.`
        : `Not installed. It goes to ${s.cli.target}.`;
  ($('cli') as HTMLButtonElement).disabled = s.cli.state !== 'missing';
  $('folders').textContent = `Data: ${s.paths.data}\nLog: ${s.paths.log}`;

  if (!filled) fill(s.settings);
}

function fill(set: Settings | null): void {
  filled = true;
  const v = set ?? {
    port: 18300,
    owner: { email: 'me@desktop.local', name: 'Me' },
    llm: 'pi',
    piAgentDir: '',
    dataDir: '',
    openAtLogin: false,
  };
  ($('name') as HTMLInputElement).value = v.owner.name;
  ($('email') as HTMLInputElement).value = v.owner.email;
  ($('llm') as HTMLSelectElement).value = v.llm;
  ($('pi') as HTMLInputElement).value = v.piAgentDir;
  ($('port') as HTMLInputElement).value = String(v.port);
  ($('data') as HTMLInputElement).value = v.dataDir;
  ($('login') as HTMLInputElement).checked = v.openAtLogin;
}

function read(): Settings {
  return {
    version: 1,
    port: Number(($('port') as HTMLInputElement).value),
    owner: { name: ($('name') as HTMLInputElement).value, email: ($('email') as HTMLInputElement).value },
    llm: ($('llm') as HTMLSelectElement).value as Settings['llm'],
    piAgentDir: ($('pi') as HTMLInputElement).value,
    dataDir: ($('data') as HTMLInputElement).value,
    openAtLogin: ($('login') as HTMLInputElement).checked,
    llmGranted: snap.settings?.llmGranted ?? false,
  };
}

async function act(f: () => Promise<unknown>, done?: string): Promise<void> {
  $('saved').textContent = '';
  try {
    const r = await f();
    if (r && typeof r === 'object' && 'status' in r) render(r as Snapshot);
    if (done) $('saved').textContent = done;
  } catch (err) {
    $('saved').textContent = String((err as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }
}

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const next = read();
  const old = snap.settings;
  if (old && old.port !== next.port &&
      !confirm(`Change the port from ${old.port} to ${next.port}? Apps start over with empty browser storage.`)) return;
  void act(() => desktop.saveSettings(next), snap.settings ? 'Saved.' : 'Starting…');
});
$('open').addEventListener('click', () => void desktop.openSlop());
$('restart').addEventListener('click', () => void act(() => desktop.restart()));
$('startstop').addEventListener('click', () => {
  const up = snap.status.state === 'running';
  void act(() => (up ? desktop.stop() : desktop.start()));
});
$('show-log').addEventListener('click', () => void desktop.openLogs());
$('backup').addEventListener('click', () => void act(() => desktop.backupNow(), 'Backup made.'));
$('restore').addEventListener('click', () => {
  const name = ($('backups') as HTMLSelectElement).value;
  if (name) void act(() => desktop.restoreBackup(name));
});
$('cli').addEventListener('click', () =>
  void act(async () => {
    const msg = await desktop.installCLI();
    render(await desktop.state());
    $('saved').textContent = msg;
  }),
);
$('open-data').addEventListener('click', () => void desktop.openData());

desktop.onState(render);
void desktop.state().then(render);
if (firstRun) document.title = 'Welcome to Slop Desktop';
