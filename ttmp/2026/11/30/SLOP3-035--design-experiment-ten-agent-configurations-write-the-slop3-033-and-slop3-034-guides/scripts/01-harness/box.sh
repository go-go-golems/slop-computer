#!/bin/bash
# box.sh WORK HOME NET_DIR [KEY=VAL…] -- cmd…   (SLOP3-035 design box)
# SLOP3-032's coding box, for a git worktree: WORK is bound at its own path
# (and is the cwd), and the repository's shared .git (GITDIR) is bound rw at
# its own path, because a worktree's .git file points there.
# A bubblewrap box for a coding agent, derived from SLOP3-027's persona box.
# It holds: WORK (rw: the agent's own single-branch clone, as ~/work and the
# cwd), HOME (rw, as /home/agent: pi's keyless config, sessions, .gitconfig),
# the system (/usr, /etc; ro), the Go 1.26 toolchain the repo needs (ro, /opt/go;
# /usr/local/go is 1.25 and GOTOOLCHAIN=local keeps it from switching), node, npm and pi (ro), pi's
# npm packages (ro, /opt/pinpm), the Go module cache (ro, /opt/gomod), a Go
# build cache shared by the four boxes (rw, /opt/gocache), Playwright's
# node_modules and browsers (ro), and docmgr. Not there: the main checkout,
# other clones, the coordinator's tickets and hidden tests, ~/.config,
# ~/.claude, the real ~/.pi.
# Network: the box's own namespace (--unshare-net), loopback only. The model
# provider is net.mjs's llm.sock on 127.0.0.1:3129 (plain HTTP, a dummy key in
# the box; net.mjs adds the real one outside). The proxy admits nothing and
# logs every attempt (NET_DIR/denied.log). Code hosts resolve nowhere (hosts).
set -euo pipefail
W=$1; H=$2; N=$3; shift 3
ENVS=(); while [ "$1" != "--" ]; do ENVS+=("$1"); shift; done; shift
HERE=$(cd "$(dirname "$0")" && pwd)
NODE_DIR=$(dirname "$(dirname "$(command -v node)")")
: "${GITDIR:?}" "${GOROOT_DIR:?}" "${GOCACHE_DIR:?}" "${GOMOD_DIR:?}" "${PW_MODULES:?}" "${PW_BROWSERS:?}" "${DOCMGR_BIN:?}"
mkdir -p "$H/.boxtmp"
P=http://127.0.0.1:3128
exec bwrap --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind "$HERE/hosts" /etc/hosts \
  --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/sbin /sbin --ro-bind-try /lib64 /lib64 \
  --proc /proc --dev /dev --tmpfs /dev/shm --bind "$H/.boxtmp" /tmp \
  --tmpfs /home --bind "$H" /home/agent --bind "$W" "$W" --bind "$GITDIR" "$GITDIR" \
  --tmpfs /opt --ro-bind "$HOME/.pi/agent/npm" /opt/pinpm \
  --ro-bind "$NODE_DIR/bin/node" /opt/node/bin/node --ro-bind "$NODE_DIR/lib/node_modules/npm" /opt/node/lib/node_modules/npm \
  --ro-bind "$NODE_DIR/lib/node_modules/@earendil-works" /opt/node/lib/node_modules/@earendil-works \
  --symlink ../lib/node_modules/npm/bin/npm-cli.js /opt/node/bin/npm --symlink ../lib/node_modules/npm/bin/npx-cli.js /opt/node/bin/npx \
  --symlink ../lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js /opt/node/bin/pi \
  --ro-bind "$GOROOT_DIR" /opt/go --ro-bind "$GOMOD_DIR" /opt/gomod --bind "$GOCACHE_DIR" /opt/gocache \
  --ro-bind "$PW_MODULES" /opt/pw/node_modules --ro-bind "$PW_BROWSERS" /opt/ms-playwright \
  --ro-bind "$DOCMGR_BIN" /opt/bin/docmgr \
  --ro-bind "$N" /opt/net --ro-bind "$HERE/inbox.mjs" /opt/inbox.mjs \
  --chdir "$W" --unshare-pid --unshare-net --die-with-parent \
  /usr/bin/env -i HOME=/home/agent PATH=/opt/bin:/opt/node/bin:/opt/go/bin:/usr/bin TZ=UTC TERM=dumb LANG=C.UTF-8 \
  GOMODCACHE=/opt/gomod GOCACHE=/opt/gocache GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOTELEMETRY=off GOFLAGS=-buildvcs=false \
  NODE_PATH=/opt/pw/node_modules PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
  HTTPS_PROXY=$P HTTP_PROXY=$P https_proxy=$P http_proxy=$P NODE_USE_ENV_PROXY=1 \
  NO_PROXY=localhost,127.0.0.1,::1,.localhost no_proxy=localhost,127.0.0.1,::1,.localhost \
  "${ENVS[@]}" /opt/node/bin/node /opt/inbox.mjs -- "$@"
