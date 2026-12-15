# Run a local slop server with systemd (Linux)

This playbook runs slop as a persistent, single-user **development** server on Linux. The server listens only on loopback, uses Pi's model configuration, and gives the browser separate localhost main, live, static and sandbox hosts. It is not the recipe for a LAN or Tailscale deployment: `--local` accepts an email without proving ownership. Network access needs real OIDC, HTTPS, wildcard DNS and appropriately restricted ingress; see `slop help server-configuration`. macOS service management is outside this playbook.

## Prerequisites and boundaries

- Install a slop binary at `~/.local/bin/slop` and configure Pi's `~/.pi/agent` model and credential files. Do not copy these files into an app tree or Git.
- Choose an unused port and persistent data directory. The examples use `127.0.0.1:18300` and `~/.local/share/slop-local`. Verify with `ss -ltn '( sport = :18300 )'` before starting.
- Run under the user who owns the Pi configuration. This service's binary is copied to its own stable path, so installing another CLI build does not silently change it; updating it requires an intentional replacement and restart.
- The local mode can impersonate any email including an admin. Loopback limits network exposure, but is not strong multi-user authentication and does not protect against other local users or every browser-origin attack. Never forward it to the network or enable it on a public listener.
- To use OpenAI Codex with this worktree, the server build must include the Codex `store: false` handling in both the agent and sample paths, or an equivalent upstream fix. The original commit `7022ba2f` covered only the agent path.

## Install the service

```bash
mkdir -p ~/.local/lib/slop-local ~/.local/share/slop-local ~/.config/systemd/user
chmod 700 ~/.local/share/slop-local
install -m 0755 ~/.local/bin/slop ~/.local/lib/slop-local/slop
sha256sum ~/.local/lib/slop-local/slop
```

Create `~/.config/systemd/user/slop-local.service`:

```ini
[Unit]
Description=Slop local development server (loopback only)
After=network.target

[Service]
Type=simple
ExecStart=%h/.local/lib/slop-local/slop serve --local --llm pi --data %h/.local/share/slop-local --listen 127.0.0.1:18300 --admin-email jig@example.test
Restart=on-failure
RestartSec=3
UMask=0077

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now slop-local.service
systemctl --user status slop-local.service
journalctl --user -u slop-local.service -f
```

`Type=simple` means systemd may say active before the listener is ready. Check `curl -f http://slop.localhost:18300/healthz` after startup and inspect the journal on failure. The journal reports how many Pi models loaded, not that each model's credentials work. To run at boot without a logged-in session, `loginctl enable-linger "$USER"` enables the user manager to remain active; this may require authorization. Back up the data directory, including its generated `secret.key`; losing it invalidates encrypted app secrets and changes sandbox origins.

## Register the server and deploy an app

```bash
slop remote add local http://slop.localhost:18300
slop auth login --local jig@example.test --server local
slop server hosts --server local
slop whoami --server local
```

Default hosts are `slop.localhost:18300` (main), `apps.localhost:18300` (live), `site.localhost:18300` (static), and `*.sbx.localhost:18300` (sandbox). The browser must send `*.localhost` names to the loopback address: Chromium-based browsers (Chrome, Edge, Brave, Arc) do, and Safari's engine does not on macOS (Firefox was not tested). The `slop` CLI connects these names to 127.0.0.1 itself, so it does not depend on the system's resolver; other tools may (`curl` handles them; Go, Node and Python programs on macOS do not). Configuration precedence is `--server`, `SLOP_SERVER`, the directory's config, then the stored default; `slop remote ls` and `slop config show` reveal the selection. Logins and data are separate from other remotes. Use `--server local` on all mutations to avoid publishing to the wrong server.

For JigCAD, in the Jig repository:

```bash
make slop-app
slop store new jigcad --server local
slop push build/slop-app --store jigcad --server local --ifAt 0 -m 'Local JigCAD'
slop app status jigcad --server local
slop mount set apps.localhost:18300 /jigcad jigcad --server local
slop grant set jigcad @guest view --server local
slop policy set jigcad sample @admin on --server local
```

Open `http://apps.localhost:18300/jigcad`. Guest viewing is optional and does not permit model spending. For the agent, sign in as `jig@example.test`, open the Agent panel, select an available `openai-codex/gpt-6-astra` model and a thinking level, and send a small test. The slop agent policy uses the `sample` cell; it also requires LLM budget and valid model credentials. `slop app status` must show `broken: ""`. Push replaces the whole target store tree; verify the server and store before each update.

## Troubleshooting and lifecycle

- Listener: `ss -ltn '( sport = :18300 )'` should show `127.0.0.1`, never `0.0.0.0`. If a port is in use, choose another and update every URL, login and mount accordingly.
- Model availability: inspect the Agent model selector and `journalctl --user -u slop-local.service`. A successful startup is not a provider test. Check Pi's login separately; do not paste credentials into logs.
- Login: local mode takes an email without a password. Use this only on a trusted single-user development machine. A future real-auth deployment must replace this mode, not expose it.
- Restart: `systemctl --user restart slop-local`. Upgrade by checking the desired binary, reinstalling it to `~/.local/lib/slop-local/slop`, and restarting. Preserve a known-good binary and back up data before upgrades.
- Stop or disable: `systemctl --user disable --now slop-local`. This leaves the data directory and CLI login intact; remove them only when intentionally retiring the instance.

## Observed local validation

On host `f`, 2026-12-09, the service bound `127.0.0.1:18300`, reported 61 Pi models, and JigCAD activated as snapshot 1 with an empty `broken` field. A browser signed in as the local admin and selected `openai-codex/gpt-6-astra` with low thinking; a real agent turn returned `HELLO`. This checks one model turn, not image handling, tool execution, LAN reachability, OIDC or macOS.

## The separate OIDC/Tailscale installation on f

A second, independent instance on f uses `slop-f.service` and `~/.local/share/slop-f`, leaving the loopback development instance unchanged. Its upstream listens only at `127.0.0.1:18343`; the systemd-managed Caddy container binds HTTPS **only** to the Tailscale address `100.72.131.20:443`. DNS for `slop.f.scapegoat.dev`, `*.slop.f.scapegoat.dev` and `*.sbx.slop.f.scapegoat.dev` points to f's Tailscale hostname. The ZITADEL `slop-f` public PKCE client has callback `https://slop.f.scapegoat.dev/auth/callback`; `local: false`, signup approval and an explicit admin email replace development login. Those exact names and address are machine-specific, not portable defaults.

The f server pins `pi.models.quick` to `lunaroute/glm-5.3-flash:low`, `default` to `lunaroute/deepseek-4.1-flash:medium`, and `complex` to `openai-codex/gpt-6-astra:high`. These settings affect both sample and newly opened agent sessions using a tier. An explicitly requested available model takes precedence. Existing agent sessions retain their original model and effort. The server reads Pi configuration at startup: restart after changing it, then verify each tier by checking the returned `model` from `slop sample run --modelTier <tier> --server f`.

The HTTPS certificate is issued by cert-manager on crib using DNS-01. Crib GitOps owns Certificate `slop/slop-f-tls` (crib PR #17). `slop-f-tls.service` copies the Ready certificate and key via the user's crib kubeconfig into `~/.config/slop-f/tls`, verifies key/certificate correspondence and expiry, and reloads Caddy. `slop-f-tls.timer` repeats this every six hours. This arrangement depends on crib, Tailscale, its DNS-01 issuer and the local kubeconfig; the kubeconfig currently grants broad cluster access and should eventually be replaced by a least-privilege credential scoped to that one certificate and secret. The private key stays in mode-0600 files under a mode-0700 directory. Alerting for renewal failures and f's Tailscale IP changes is not yet implemented.

```bash
systemctl --user status slop-f slop-f-proxy slop-f-tls.timer
journalctl --user -u slop-f -u slop-f-proxy -u slop-f-tls -n 50
curl -f https://slop.f.scapegoat.dev/readyz
slop auth login --server f
slop server hosts --server f
```

To replace f's binary, stop the server, back up `~/.local/share/slop-f` and the old binary, install the new one, then start **both** units: `slop-f-proxy` `Requires=` `slop-f`, so stopping the server stops the proxy too, and Caddy exits with 137 under `docker stop`, which leaves the proxy `failed` rather than restarted. Until it is started again, HTTPS on `100.72.131.20:443` refuses connections.

```bash
systemctl --user stop slop-f
cp -a ~/.local/share/slop-f ~/.local/share/slop-f.bak-$(date +%F)
cp -a ~/.local/lib/slop-f/slop-codex-sample ~/.local/lib/slop-f/slop-codex-sample.bak-$(date +%F)
install -m 0755 <new binary> ~/.local/lib/slop-f/slop-codex-sample
systemctl --user start slop-f slop-f-proxy
curl -f https://slop.f.scapegoat.dev/readyz
```

The Caddy container uses the host network to reach the loopback upstream, runs as the local UID, drops capabilities except `NET_BIND_SERVICE`, and preserves streaming. Docker must be available at user-service startup. Its configuration, sync script and unit files are local machine state under `~/.config/slop-f/`, `~/.local/lib/slop-f/`, and `~/.config/systemd/user/`; back them up separately. The source certificate and OIDC registration are managed in GitOps/Terraform. This is an example specific to f and crib, not an automated turnkey installer: another host needs its own DNS, certificate delivery, OIDC registration, Pi credentials, and firewall/access review. DNS resolution and `/readyz` do not by themselves prove OIDC callback, visitor access, agent use or images.
