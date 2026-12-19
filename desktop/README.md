# Slop Desktop

Slop Desktop is an Electron app that runs a slop server on the person's own
computer. Its main process starts `slop serve` as a child process, opens a
window on the main host already signed in as the owner, keeps a tray menu
(state, restart, log, backups, settings), and sets up the `slop` CLI for the
local server.

- What it does for users, its files and its rules: `slop help desktop-app`.
- Why it is built this way (the `*.localhost` probes, the launch-secret
  sign-in, the port rule): the SLOP-014 guide,
  `ttmp/2026/12/10/SLOP-014--slop-desktop-a-self-contained-app-to-start-and-manage-a-local-slop-server/design-doc/01-slop-desktop-analysis-design-and-implementation-guide.md`.

## Layout

| Path | What it is |
| --- | --- |
| `src/main/index.ts` | the Electron main process: window, tray, IPC, quit, updater |
| `src/main/supervisor.ts` | the server's state machine (stopped, starting, running, stopping, failed, external) |
| `src/main/settings.ts` | `desktop.json`, the generated `slop.yaml`, `isSlopURL` |
| `src/main/net.ts` | requests to `127.0.0.1` with a `Host` header, probes, port choice |
| `src/main/auth.ts` | the desktop sign-in link, `slop auth desktop`, LLM access |
| `src/main/logs.ts`, `backup.ts`, `cli.ts`, `updater.ts` | log rotation, backups, the `slop` symlink, updates |
| `src/preload/settings.ts` | the IPC bridge for the app's own pages only |
| `src/renderer/` | the settings (and first-run) page and the log page |
| `test/smoke.mjs` | Playwright drives the real app and the real `slop` binary |
| `scripts/make-icons.py` | draws the PNG icons in `resources/icons/` |
| `electron-builder.yml`, `resources/entitlements.mac.plist` | packaging |

Everything under `src/main/` except `index.ts` and `updater.ts` is plain
Node.js: it imports nothing from Electron and is tested with `node --test`.
Keep it that way; put Electron calls in `index.ts`.

## Setting up

```sh
make build                    # ../slop, which the app runs in development
cd desktop
npm ci
node node_modules/electron/install.js   # Electron's binary
```

npm 11 runs a dependency's install script only when `allowScripts` in
`package.json` lists it. `esbuild` is approved there; `electron-winstaller`
is denied (Windows only). Electron 45 has no install script and downloads its
binary on first use; the command above does it ahead of time. If
`node_modules/electron/dist/Electron.app/Contents/Frameworks` is missing,
delete `node_modules/electron/dist` and run it again.

## Running

```sh
npm start                     # build with esbuild, then electron .
```

The app runs `../slop` (or `$SLOP_BINARY`) and keeps its files in
`~/Library/Application Support/Slop Desktop/` (macOS). For a throwaway
profile, a separate port and no update checks:

```sh
SLOP_DESKTOP_USER_DATA=/tmp/sd-profile SLOP_DESKTOP_PORT=18450 \
  SLOP_DESKTOP_NO_UPDATES=1 npm start
```

The first run's CLI login goes to your real credentials file unless you set
`SLOP_CREDENTIALS` and `SLOP_CONFIG` too.

## Testing

```sh
npx tsc -p tsconfig.json      # type check
npm test                      # node --test src/**/*.test.ts
npm run smoke                 # the real app, end to end
```

From the repository root, `make desktop-test` runs the first two after a
clean `npm ci`, and `make desktop-smoke` the third. Three of the unit tests
start the real `slop` binary; they are skipped when `../slop` is missing.

The smoke test uses a throwaway profile, credentials and configuration, and
these variables:

| Variable | Effect |
| --- | --- |
| `SLOP_DESKTOP_PORT` | the first-run port (default 18450 in the smoke test) |
| `SMOKE_SHOTS=<dir>` | save screenshots of the windows |
| `SMOKE_APP=<executable>` | test a package instead of the development build |

## Packaging

```sh
make desktop                  # from the repository root
```

`make desktop-bin` builds `slop` for arm64 and x86_64 (cgo; clang with
`-arch x86_64` for the second) into `resources/bin/<arch>/`, and
electron-builder copies the one for each package's architecture to
`Contents/Resources/bin/slop`. Without a Developer ID the packages are
unsigned (`CSC_IDENTITY_AUTO_DISCOVERY=false`); automatic updates install
only into signed apps on macOS.

To test a package:

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder \
  --config electron-builder.yml --mac dir --arm64
SMOKE_APP="$PWD/release/mac-arm64/Slop Desktop.app/Contents/MacOS/Slop Desktop" \
  SLOP_BINARY=/nonexistent npm run smoke
```

`SLOP_BINARY=/nonexistent` makes sure the package runs its own `slop`.

## All environment variables

| Variable | Read by | Effect |
| --- | --- | --- |
| `SLOP_DESKTOP_USER_DATA` | app | the profile folder instead of the default |
| `SLOP_DESKTOP_PORT` | app | the first free port on the first run starts here |
| `SLOP_DESKTOP_NO_UPDATES=1` | app | no update checks |
| `SLOP_BINARY` | app (development build only) | the `slop` executable |
| `SLOP_CREDENTIALS`, `SLOP_CONFIG` | the `slop` CLI the app runs | where the CLI login and the `desktop` remote go |
| `SLOP_DESKTOP_SECRET` | `slop serve`, `slop auth desktop` | the launch secret; the app sets it, never a file |

## Rules to keep

- The slop window has no preload: pages from slop, including other people's
  apps, get no access to the app. IPC answers only the app's own pages
  (`file://` under `dist/renderer`).
- The main process never resolves `slop.localhost`: Node cannot on macOS.
  Use `net.ts` (127.0.0.1 and a `Host` header).
- The supervisor never stops a server it did not start (`external`). A
  server in the app's own pidfile is one an earlier run left behind and is
  replaced.
- The port is chosen once. Changing it changes every app's origin, so their
  browser storage starts over.
- Backups copy `data/` with the server stopped, `secret.key` included.

## Native Mac widgets (SLOP3-051)

`make desktop` retains the existing package. For the WidgetKit variant use
`make desktop-widgets` from the repository root on a Mac with full Xcode
selected, the macOS 14+ SDK, Node headers, Python 3 and a Developer ID
Application signing identity. Set `APPLE_TEAM_ID` and `WIDGET_SIGN_IDENTITY`
(the full identity for codesign) for the same team electron-builder uses.
Set `NODE_INCLUDE_DIR` to the directory containing `node_api.h` if your
Node distribution does not install headers next to its bin directory.
This target packages locally. Distribution still requires notarization.

`widgets/package.sh` builds the universal Node-API addon and the Xcode
extension. Xcode extracts the App Intents metadata. `widgets/config.py`
extends the existing electron-builder configuration with a URL scheme,
the two native files and separate entitlement files. The Mac team-prefixed
App Group is shared only by the main application and the sandboxed
extension. The addon runs in main. Custom `SLOP_DESKTOP_USER_DATA`
profiles skip publication to keep the production catalog separate.

`make desktop-widget-test` only needs the command-line SDK, Node with
TypeScript support and its headers. It decodes a real scene export, links
the SwiftUI widget, builds both addon slices and verifies that plain Node
cannot publish without group configuration. `make desktop-smoke` uses
a fake sink to exercise the Electron integration. Neither checks system
discovery. For release testing use a signed install in Applications.

1. Launch the app with the default profile and approve Desktop Notes.
2. Place Slop in Edit Widgets and choose Notes. Check both sizes, then
   change the count. WidgetKit determines the actual refresh time.
3. Test navigation while running and a cached click during cold launch.
   Try two stores with the same widget ID. Remove one store and confirm
   that the other selection survives and stale URLs cannot open the removed app.
4. Inspect `codesign -d --entitlements -` on the outer app and its
   `Contents/PlugIns/SlopWidgets.appex`. Confirm matching groups, the
   extension sandbox and no inherited JIT entitlement on the extension.

See `slop help capability-desktop` for the author API.
