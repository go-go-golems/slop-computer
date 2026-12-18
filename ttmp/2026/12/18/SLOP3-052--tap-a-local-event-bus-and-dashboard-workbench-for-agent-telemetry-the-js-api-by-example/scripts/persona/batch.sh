#!/usr/bin/env bash
# Run scenarios as one batch, N at a time:  batch.sh <batch> [N] [scenario …]   (default: every scenario)
set -uo pipefail
cd "$(dirname "$0")"
batch=$1; par=${2:-3}; shift 2 || true
scen=("$@"); [ ${#scen[@]} -eq 0 ] && scen=($(ls scenarios | sed 's/\.json$//'))
mkdir -p runs/$batch
printf '%s\n' "${scen[@]}" | xargs -P "$par" -I{} sh -c 'node run.mjs {} --batch '"$batch"' > runs/'"$batch"'/{}.log 2>&1; echo "{} exit $?"'
