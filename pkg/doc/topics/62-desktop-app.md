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

- `slop help server-configuration`: every `slop.yaml` key, hosts, backups.
- `slop help cli-configuration`: remotes, the default server, credentials.
