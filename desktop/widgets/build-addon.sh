#!/bin/bash
# Run from desktop/. Build both slices because make desktop packages both.
set -euo pipefail
out=$1
mkdir -p "$out"
headers=${NODE_INCLUDE_DIR:-$(node -p "require('node:path').resolve(process.execPath,'../../include/node')")}
for arch in arm64 x86_64; do
  clang -target "$arch-apple-macos14.0" -I"$headers" -c widgets/Addon.c -o "$out/$arch.o"
  swiftc -target "$arch-apple-macos14.0" -emit-library -Xlinker -undefined -Xlinker dynamic_lookup \
    widgets/Catalog.swift widgets/Publisher.swift "$out/$arch.o" -o "$out/$arch.node"
done
lipo -create "$out/arm64.node" "$out/x86_64.node" -output "$out/SlopWidgets.node"
lipo "$out/SlopWidgets.node" -verify_arch arm64 x86_64
