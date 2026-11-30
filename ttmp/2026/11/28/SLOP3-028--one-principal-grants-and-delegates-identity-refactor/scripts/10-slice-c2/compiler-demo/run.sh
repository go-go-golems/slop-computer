#!/usr/bin/env bash
# SLOP3-028 slice C2: the compiler demo. Copies platform.go.txt into a
# throwaway package of the worktree, builds it, prints what Go says, and
# removes it. Run from the worktree root.
set -u
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p internal/zzdemo
cp "$here/platform.go.txt" internal/zzdemo/platform.go
GOWORK=off go build ./internal/zzdemo/ 2>&1
echo "exit $?"
rm -rf internal/zzdemo
