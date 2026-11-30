#!/usr/bin/env bash
# SLOP3-027 G3a: approve a CLI device login on a --local slop server without a browser:
# sign in as <email> through /auth/local, then approve the code on /device with read, write, admin.
# usage: approve-device.sh <main host URL> <user code> <email>
set -euo pipefail
url=$1; code=$2; email=$3; jar=$(mktemp)
trap 'rm -f "$jar"' EXIT
curl -s -c "$jar" -b "$jar" -o /dev/null -X POST "$url/auth/local" --data-urlencode "email=$email" --data-urlencode "name=${email%@*}" --data-urlencode "return=/"
csrf=$(curl -s -c "$jar" -b "$jar" "$url/auth/session" | sed -n 's/.*"csrf":"\([^"]*\)".*/\1/p')
curl -s -c "$jar" -b "$jar" -o /dev/null -X POST "$url/device" --data-urlencode "code=$code" --data-urlencode "csrf=$csrf" \
  -d scope=read -d scope=write -d scope=admin -d days=30 -d decision=approve
