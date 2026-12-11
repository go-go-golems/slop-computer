---
Title: "Slop Desktop: the desktop mode of slop serve, its sign-in and the CLI login"
Slug: "desktop-app"
Short: "Slop Desktop runs slop serve for one owner: the desktop: block of slop.yaml, the launch secret in $SLOP_DESKTOP_SECRET, the /auth/desktop/* sign-in, slop auth desktop, and why the CLI dials *.localhost on 127.0.0.1."
Topics:
- desktop
- server
- configuration
- auth
Commands:
- serve
- auth
Flags:
- config
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
Slop Desktop is an app (Electron, in `desktop/` of the repository) that runs
a slop server on your own computer for one person, its **owner**: it starts
`slop serve` as a child process, opens a window on the main host already
signed in, and sets up this CLI for the local server. This page describes the
parts of slop it relies on. Running the app itself needs nothing from this
page; read it to understand, debug or script a desktop server.

## The app

Slop Desktop keeps its files in its own folder (macOS:
`~/Library/Application Support/Slop Desktop/`):

| File | Holds |
|------|-------|
| `desktop.json` | Your settings: port, name and email, model backend, data folder |
| `slop.yaml` | The server configuration, generated from `desktop.json` on every start |
| `data/` | The server's data directory (unless you chose another) |
| `logs/slop.log` | The server's output, rotated at 10 MB (three old files kept) |
| `backups/` | Copies of `data/`, the five newest; updates make one first |
| `slop.pid` | The running server's PID |
| `cli-login.json` | When the CLI login expires (no secret) |
| `installations.json` | The desktop apps installed (below) |
| `installations/<store>/` | Per desktop app: its delegate's secret, parameters, journal, window positions, and the code of the snapshot it runs |

The first run asks for a name, an email and the model backend, picks the
first free port from 18300, and starts the server. **The port then stays**:
every app keeps its browser storage per origin, and the port is part of
every origin (`s<label>.sbx.localhost:<port>`). Change it in Settings only
if you must. A port change moves your mounts to the new port's hosts
(`slop mount rehost --from apps.localhost:<old> --to apps.localhost:<new>`,
which Slop Desktop runs for you), but apps start over with empty browser
storage and the windows sign in again.

The tray menu shows the server's state and opens Slop, the apps
(`apps.localhost`) in the same window, the log, the data folder, a backup,
the settings and "Install slop command", which links `/usr/local/bin/slop`
to the app's own binary (it asks for an administrator password once, and
never replaces a `slop` it did not install). Closing the windows keeps the
server running; quitting the app stops it.

If a slop server the app did not start already answers on the port, the app
shows it as **attached** and never stops it. A server a previous run of the
app left behind (its PID in `slop.pid`) is stopped and started again, since
its launch secret is gone.

Building it from the repository: `make desktop` (slop for arm64 and x86_64,
then the app with electron-builder; unsigned without a Developer ID),
`make desktop-test` (type check and unit tests) and `make desktop-smoke`
(drives the real app). Automatic updates come from the repository's GitHub
releases and only work in a signed app.

## Desktop apps

An app that declares `capabilities.desktop` ships a desktop file: a tray
icon, menus, windows, global shortcuts, notifications and file handling
for this computer (`slop help capability-desktop`). **Settings → Desktop
apps** lists the stores whose app has one; **Install** shows what the
file gets and asks first. Each installed app runs in its own process
with a delegate for its store only (a root delegate, independent of the
CLI login, replaced before it expires); its
windows open the store's page at `http://apps.localhost:<port>/desktop/<store>`.
The section shows each app's state, log, parameters and live changes
(with **Undo**), and offers **Restart**, **Remove** and **Review
update…** for a new version that asks for more.

Files opened with Slop Desktop (Open With, or dropped on its dock icon)
go to the desktop app that associates their type; with several, it asks
which. Slop Desktop opens `md`, `txt`, `json`, `csv`, `pdf`, `png`,
`jpg`, `eml` and `ics`, and is never their default program.

## Desktop mode

The app writes a `slop.yaml` with a `desktop:` block and every host spelled
out, for example:

```yaml
listen: 127.0.0.1:18300
data: /Users/me/Library/Application Support/Slop Desktop/data
hosts:
  main: slop.localhost:18300
  live: [apps.localhost:18300]
  static: [site.localhost:18300]
  sandbox: sbx.localhost:18300
llm: pi
desktop:
  owner_email: me@desktop.local
  owner_name: Me
```

| Key | Meaning |
|-----|---------|
| `desktop.owner_email` | Turns desktop mode on. The owner signs in with this address and is an admin (it is added to `admin_emails`). |
| `desktop.owner_name` | The owner's display name (default: the part of the email before `@`). |

In desktop mode the server needs a **launch secret**: at least 32 bytes in
the environment variable `SLOP_DESKTOP_SECRET` when `slop serve` starts. The
app makes a new one at every launch. The server reads it once and removes it
from its environment, so the processes it starts (eval workers) do not
inherit it. It is never written to a file.

`slop serve` refuses to start in desktop mode when:

- the secret is missing or shorter than 32 bytes;
- `local: true` (or `--local`) is also set: the local sign-in form signs
  anyone in without a secret, which a server that runs every day on a shared
  machine must not offer;
- `desktop.owner_email` is not an email address.

On a desktop server, `/auth/login` shows "Open Slop Desktop to sign in" and
`POST /auth/local` answers 404.

## The desktop sign-in

Three routes on the main host exist only in desktop mode (404 otherwise).
Two of them take the launch secret as `Authorization: Desktop <secret>`;
a wrong or missing secret is `401 unauthenticated`.

| Route | Who calls it | What it does |
|-------|--------------|--------------|
| `POST /auth/desktop/handoff` `{"return": "/"}` | the app | Signs the owner in (creating the person on first use) and answers `{"url": "…/auth/desktop/callback?code=hnd_…"}` |
| `GET /auth/desktop/callback?code=…` | the app's window | Takes the one-time code (two minutes, once, main host only), starts the owner's session cookie, redirects to `return` |
| `POST /auth/desktop/approve` `{"userCode": "…"}` | `slop auth desktop` | Approves a device login as the owner, with every scope the owner's role allows, for 90 days |

The window never sees the secret: the app trades it for the code, and the
server is the only component that makes sessions. The live host
(`apps.localhost`) signs the owner in through the usual handoff from the main
host.

## slop auth desktop

```
SLOP_DESKTOP_SECRET=… slop auth desktop \
  --server http://slop.localhost:18300 [--remote desktop]
```

The app runs this once the server is ready and again before the stored
login expires. It is a device login (`slop auth login`'s flow) approved with
the launch secret instead of in the browser, so the result is an ordinary
CLI login: stored in `credentials.json`, listed among your delegates, ended
by `slop auth logout`. It names the server as the remote `desktop` (the app
owns that remote and moves it if the port changes). It makes the server the
default only when you have no default yet. On stdout it prints one JSON line
with `server`, `remote`, `tokenId`, `expiresAt` and `scopes`.

A renewal stores a new login and leaves the old delegate to expire: revoking
it would also end the agents minted from it.

## The CLI and *.localhost names

A local server's hosts are names under `localhost` (`slop.localhost`,
`apps.localhost`, `s<label>.sbx.localhost`). Chromium and curl send such
names to 127.0.0.1 themselves; the macOS resolver, which Go, Node, Python and
Safari's engine use, does not. The CLI therefore dials every `localhost` name
on 127.0.0.1 itself and keeps the name in the `Host` header, which is what
the server routes by. `--server http://127.0.0.1:18300` does not work: that
is not one of the server's hosts (`421 unknown host`).

For the same reason, open a desktop server in the Slop Desktop window or a
Chromium-based browser (Chrome, Edge, Brave, Arc). Safari's engine
(WKWebView) was tested and does not resolve the names.

## See also

- `slop help capability-desktop`: desktop files: the grammar, installing, testing.
- `slop help server-configuration`: every `slop.yaml` key, hosts, backups.
- `slop help cli-configuration`: remotes, the default server, credentials.
- `slop help troubleshooting`: "Local servers and Slop Desktop", the
  messages above and what settles them.
