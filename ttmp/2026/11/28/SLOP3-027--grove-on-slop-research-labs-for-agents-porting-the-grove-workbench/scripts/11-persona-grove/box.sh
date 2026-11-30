#!/bin/bash
# box.sh WORK HOME SLOPBIN [KEY=VAL…] -- cmd…
# Runs cmd in a bubblewrap box that holds only: WORK (rw, as ~/work and the
# cwd), HOME (rw, as /home/agent), the system (/usr, /etc, ro), node and pi
# (ro), pi's npm packages (ro, /opt/pinpm) and the slop binary (/opt/bin).
# The repository, ~/.config, ~/.claude and the real ~/.pi are not there.
# Code hosts resolve nowhere (hosts.blocked): no git clone of slop.
# Node is only node, npm and pi at /opt/node: the real install (under the real
# home, with global packages) is not there (round 3 loaded puppeteer from it).
# The environment is empty but for HOME, PATH, TZ=UTC, TERM, the proxy
# variables and the KEY=VALs.
# The network is the box's own (--unshare-net): loopback only. NET_DIR (the
# sockets of net.mjs) and NET_PORT (the test server's port) come from the
# caller's environment; inbox.mjs puts them on loopback. There is no way out
# but those sockets: the proxy admits nothing, and the model provider is net.mjs's
# llm.sock on 127.0.0.1:3129, plain HTTP with a dummy key (net.mjs adds the
# real one outside). Round 4's agent, on the host's network, probed the host's
# services and opened public tunnels.
set -euo pipefail
W=$1; H=$2; SB=$3; shift 3
ENVS=()
while [ "$1" != "--" ]; do ENVS+=("$1"); shift; done; shift
NODE_DIR=$(dirname "$(dirname "$(command -v node)")")
# /tmp lasts the whole run, as on a real machine: round g-1's agents wrote
# /tmp/verbs.json in one turn and failed to read it in the next (a fresh tmpfs each turn).
mkdir -p "$H/.boxtmp"
: "${NET_DIR:?NET_DIR: the directory of net.mjs's sockets}" "${NET_PORT:?NET_PORT: the test server's port}"
P=http://127.0.0.1:3128
# BROWSER=1: a browser for the agent too (look, Playwright and Chrome, ro). Chrome
# reaches only what the box reaches: the test server on loopback.
BX=() BE=()
if [ "${BROWSER:-}" = 1 ]; then
  : "${PW_DIR:?PW_DIR}" "${CHROME:?CHROME}"
  BX=(--ro-bind "$PW_DIR/node_modules" /opt/pw/node_modules --ro-bind "$(dirname "$CHROME")" /opt/chrome
      --ro-bind "$(dirname "$0")/look.mjs" /opt/look.mjs --ro-bind "$(dirname "$0")/look.sh" /opt/bin/look --tmpfs /dev/shm)
  BE=(PW_DIR=/opt/pw CHROME=/opt/chrome/$(basename "$CHROME") PORT="$NET_PORT")
fi
exec bwrap --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind "$(dirname "$0")/hosts.blocked" /etc/hosts --symlink usr/bin /bin --symlink usr/lib /lib \
  --symlink usr/sbin /sbin --ro-bind-try /lib64 /lib64 --proc /proc --dev /dev --bind "$H/.boxtmp" /tmp \
  --ro-bind-try /run/systemd/resolve /run/systemd/resolve \
  --tmpfs /home --bind "$H" /home/agent \
  --tmpfs /opt --ro-bind "$HOME/.pi/agent/npm" /opt/pinpm \
  --ro-bind "$NODE_DIR/bin/node" /opt/node/bin/node --ro-bind "$NODE_DIR/lib/node_modules/npm" /opt/node/lib/node_modules/npm \
  --ro-bind "$NODE_DIR/lib/node_modules/@earendil-works" /opt/node/lib/node_modules/@earendil-works \
  --symlink ../lib/node_modules/npm/bin/npm-cli.js /opt/node/bin/npm --symlink ../lib/node_modules/npm/bin/npx-cli.js /opt/node/bin/npx \
  --symlink ../lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js /opt/node/bin/pi --bind "$W" /home/agent/work \
  --ro-bind "$SB" /opt/bin/slop --ro-bind "$NET_DIR" /opt/net --ro-bind "$(dirname "$0")/inbox.mjs" /opt/inbox.mjs "${BX[@]}" \
  --chdir /home/agent/work --unshare-pid --unshare-net --die-with-parent \
  /usr/bin/env -i HOME=/home/agent PATH=/opt/bin:/opt/node/bin:/usr/bin TZ=UTC TERM=dumb \
  HTTPS_PROXY=$P HTTP_PROXY=$P https_proxy=$P http_proxy=$P NODE_USE_ENV_PROXY=1 \
  NO_PROXY=localhost,127.0.0.1,::1,.localhost no_proxy=localhost,127.0.0.1,::1,.localhost \
  "${BE[@]}" "${ENVS[@]}" /opt/node/bin/node /opt/inbox.mjs "$NET_PORT" -- "$@"
