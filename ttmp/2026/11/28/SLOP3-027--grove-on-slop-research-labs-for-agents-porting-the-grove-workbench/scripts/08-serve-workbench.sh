#!/usr/bin/env bash
# SLOP3-027: a local slop server for looking at the Grove workbench, with real models (Pi,
# lunaroute/deepseek-4.1-flash, from ~/.pi/agent) so the page's assistant answers. Runs in the
# foreground on :18498; 08-setup-workbench.sh fills it.
# usage: 08-serve-workbench.sh <slop binary> <scratch dir>
set -euo pipefail
slop=$1; S=$2; mkdir -p "$S"
cat > "$S/slop.yaml" <<YAML
listen: 127.0.0.1:18498
data: $S/data
local: true
admin_emails: [admin@example.com]
llm: pi
pi:
  models: { quick: lunaroute/deepseek-4.1-flash, default: lunaroute/deepseek-4.1-flash, complex: lunaroute/deepseek-4.1-flash }
YAML
exec "$slop" serve --config "$S/slop.yaml"
