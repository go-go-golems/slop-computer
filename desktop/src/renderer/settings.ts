// The settings window, and on the first run the welcome form.
import { desktop, type InstStatus, type ParamView, type Settings, type Snapshot } from './api.ts';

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
  // The first save picks the port (and saves the rest): show what was saved.
  const firstRunDone = !!snap && !snap.settings && !!s.settings;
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

  if (!filled || firstRunDone) fill(s.settings);
  renderDesktop(s.desktop);
}

// ---- desktop apps (SLOP-015) -----------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
}

let candidatesLoaded = false;

function renderDesktop(list: InstStatus[] | null): void {
  $('desktop-apps').classList.toggle('hidden', list === null);
  if (list === null) return;
  // Leave a control alone while the person is using it.
  if ($('installed').contains(document.activeElement) && (document.activeElement as HTMLElement).dataset.param) return;
  $('installed').replaceChildren(
    ...(list.length ? list.map(instCard) : [el('p', { className: 'note', textContent: 'No desktop apps installed.' })]),
  );
  if (!candidatesLoaded) void loadCandidates();
}

function instCard(i: InstStatus): HTMLElement {
  const dotClass = { running: 'running', starting: 'starting', failed: 'failed', stopped: 'stopped' }[i.state];
  const card = el('div', { className: 'inst' },
    el('h3', {}, el('span', { className: `dot ${dotClass}` }), `${i.title}`),
    el('div', { className: 'meta', textContent: `${i.store} · ${i.app}@${i.snapshot} · ${i.features.join(', ')} · ${i.state}` }),
  );
  if (i.error) card.append(el('pre', { className: 'msg', textContent: i.error }));
  if (i.pending) {
    const more = i.pending.features.filter((f) => !i.features.includes(f));
    card.append(el('p', { className: 'note', textContent: `Version ${i.pending.snapshot} asks for more: ${more.join(', ') || `${i.pending.level} access`}.` }));
  }
  for (const p of i.params) card.append(paramRow(i.store, p));
  // Live changes by pages, leases and agents, each with an undo.
  const owners = (i.owners ?? []).filter((o) => !o.startsWith('host:'));
  if (owners.length) {
    card.append(el('p', { className: 'note', textContent: 'Changed live by:' }));
    for (const o of owners) {
      card.append(el('div', { className: 'row' }, el('code', { textContent: o }), button('Undo', () => desktop.desktopUndo(i.store, o))));
    }
  }
  const buttons = el('div', { className: 'row' });
  if (i.pending) buttons.append(button('Review update…', () => desktop.desktopApprove(i.store)));
  buttons.append(
    button('Restart', () => desktop.desktopRestart(i.store)),
    button('Remove', () => (confirm(`Remove ${i.title} from this computer? Its store stays.`) ? desktop.desktopUninstall(i.store) : Promise.resolve(null))),
  );
  card.append(buttons);
  if (i.log.length) card.append(el('pre', { textContent: i.log.slice(-8).join('\n') }));
  return card;
}

function button(text: string, f: () => Promise<unknown>): HTMLButtonElement {
  const b = el('button', { type: 'button', textContent: text });
  b.addEventListener('click', () => void act(f));
  return b;
}

function paramRow(store: string, p: ParamView): HTMLElement {
  const label = el('label', { textContent: String(p.props.label ?? p.id) });
  const shown = el('span', { className: 'note' });
  let input: HTMLInputElement | HTMLSelectElement;
  const send = (v: unknown) => void act(() => desktop.desktopParam(store, p.id, v));
  switch (p.kind) {
    case 'slider': {
      const r = el('input', { type: 'range', min: String(p.props.min), max: String(p.props.max), step: String(p.props.step ?? 'any'), value: String(p.value) });
      shown.textContent = String(p.value);
      r.addEventListener('input', () => (shown.textContent = r.value));
      r.addEventListener('change', () => send(Number(r.value)));
      input = r;
      break;
    }
    case 'toggle': {
      const c = el('input', { type: 'checkbox', checked: p.value === true });
      c.addEventListener('change', () => send(c.checked));
      input = c;
      break;
    }
    case 'choice': {
      const sel = el('select');
      for (const o of p.props.options as { value: string; label: string }[]) sel.append(new Option(o.label, o.value, false, o.value === p.value));
      sel.addEventListener('change', () => send(sel.value));
      input = sel;
      break;
    }
    case 'color': {
      const c = el('input', { type: 'color', value: String(p.value) });
      c.addEventListener('change', () => send(c.value));
      input = c;
      break;
    }
    default: {
      const t = el('input', { type: 'text', value: String(p.value ?? '') });
      t.addEventListener('change', () => send(t.value));
      input = t;
    }
  }
  input.dataset.param = p.id;
  input.id = `param-${store}-${p.id}`;
  label.htmlFor = input.id;
  return el('div', { className: 'param' }, label, input, shown);
}

async function loadCandidates(): Promise<void> {
  candidatesLoaded = true;
  const sel = $('candidates') as HTMLSelectElement;
  try {
    const list = await desktop.desktopCandidates();
    sel.replaceChildren(
      ...(list.length
        ? list.map((c) => new Option(`${c.title} (${c.store}): ${c.features.join(', ')}`, c.store))
        : [new Option('No other store runs an app with a desktop file', '')]),
    );
  } catch (err) {
    sel.replaceChildren(new Option(String((err as Error).message).slice(0, 80), ''));
  }
  ($('install') as HTMLButtonElement).disabled = !sel.value;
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
      !confirm(`Change the port from ${old.port} to ${next.port}? Your mounts move to the new port; apps start over with empty browser storage.`)) return;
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
$('install').addEventListener('click', () => {
  const store = ($('candidates') as HTMLSelectElement).value;
  if (!store) return;
  void act(async () => {
    const r = await desktop.desktopInstall(store);
    candidatesLoaded = false;
    return r;
  }, 'Installed.');
});
$('check').addEventListener('click', () => void act(() => desktop.desktopCheck(), 'Checked.'));

desktop.onState(render);
void desktop.state().then(render);
if (firstRun) document.title = 'Welcome to Slop Desktop';
