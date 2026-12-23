# slop

slop is a computer made of stores. A store holds documents, files with
snapshots and refs, and tables; an app is a store type with code: pages that
run in the browser on the `window.claude` runtime, and an actor (JavaScript
on goja) that runs on the server with one turn at a time per store. Mounts
put stores on hosts; grants and audiences decide who may view, interact or
administer; the same verb table serves the CLI, HTTP and `eval`.

This is v3. It replaced v2 (artifacts, versions, routes and the Workshop SPA)
in one cutover; v2 is in this repository's history up to the commit that
removed it.

## Running it

```sh
make run-local       # a development server on *.localhost:18300 with a sign-in form
make test            # Go tests
make build           # ./slop, server and CLI (cgo: SQLite)
```

`slop.localhost:18300` is the main host (back office, sign-in, API),
`apps.localhost:18300` the live host (apps in the shell),
`site.localhost:18300` the static host. Open them in a Chromium-based
browser: Safari does not resolve `*.localhost` names on macOS. The CLI
connects them to 127.0.0.1 itself.

**Slop Desktop** (`desktop/`) runs the same server as a desktop app, with a
window, a tray menu, backups and a CLI login (`slop help desktop-app`):

```sh
make build && cd desktop && npm ci && npm start   # from source
make desktop          # packages: dmg and zip per macOS architecture
make desktop-test     # type check and unit tests
make desktop-smoke    # drives the real app end to end
```

**Documentation is in the binary:** `slop help` (start with `slop help slop-overview`;
`slop help --all` lists every page). The pages are `pkg/doc/`. Production: `slop help server-configuration`.

## Where things are

| Path | What it is |
| --- | --- |
| `cmd/slop` | the binary: `serve` and every verb as a command |
| `pkg/` | the server (`server`), stores (`store`), actors (`actor`), the system database (`system`), access, verbs, identity (OIDC), LLM access (`llm`), blobs |
| `apps/` | every app pushed as a store: the Workshop, the back office as an app (`/office`) and `blocks-site`, which ship with slop |
| `apps/examples/` | small example apps (guestbook, journal, tumblr, a static site, an agent workbench), deployed and used by the tests |
| `apps/upstream/` | Claude Blocks and Pinup: unmodified claude.ai artifacts with their build steps (`make blocks pinup`) |
| `web/runtime` | the page runtime (`window.claude`), built into `pkg/doors/pages/assets/claude.js`; `conformance/` checks it in a browser (`make conformance`) |
| `web/admin` | the back office, built into `pkg/doors/office/admin/` (`/admin`) and `apps/backoffice/` (`make admin`) |
| `desktop/` | Slop Desktop: an Electron app that supervises `slop serve`, signs its window in and sets up the CLI (`desktop/README.md`) |
| `pkg/doc/` | the help pages `slop help` shows: building, deploying, every capability, actors, verbs, operations |
| `doc/` | the v3 design (`doc/design/slop-v3.md`) and the claude.ai artifact guides slop's runtime is checked against (`doc/claude-apis/`) |
| `scripts/` | `deploy-apps.sh`: every app and example with its mounts (`make deploy-apps`) |
| `ttmp/` | tickets: designs, intern guides and diaries (v3: `ttmp/2026/11/01/SLOP3-*`) |

The intern guide to v3 is
`ttmp/2026/11/01/SLOP3-001--…/design-doc/01-slop-v3-core-design-and-implementation-guide-for-interns.md`.
