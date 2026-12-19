#!/bin/bash
set -euo pipefail
out=release/widget-test
mkdir -p "$out"
plutil -lint widgets/Info.plist widgets/SlopWidgets.xcodeproj/project.pbxproj
node widgets/fixture.mjs > "$out/catalog.json"
swiftc widgets/Catalog.swift widgets/Publisher.swift widgets/Check.swift -o "$out/check"
"$out/check" "$out/catalog.json"
swiftc -target "$(uname -m)-apple-macos14.0" -parse-as-library -application-extension \
  widgets/Catalog.swift widgets/SlopWidgets.swift -o "$out/SlopWidgets"
bash widgets/build-addon.sh "$out"
node - <<'JS'
const assert = require('node:assert/strict');
const addon = require('./release/widget-test/SlopWidgets.node');
assert.throws(() => addon.publish(4), /expected widget catalog JSON/);
// A command-line Node process has no configured App Group.
assert.throws(() => addon.publish('[]'), /App Group/);
console.log('Node loaded the universal addon and rejected unentitled publication');
JS
