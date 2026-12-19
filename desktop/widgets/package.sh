#!/bin/bash
# Run from desktop/ after building the Electron sources and both Slop binaries.
set -euo pipefail
: "${APPLE_TEAM_ID:?Set the signing team ID}"
: "${WIDGET_SIGN_IDENTITY:?Set the full Developer ID Application signing identity}"
export SLOP_WIDGET_GROUP="$APPLE_TEAM_ID.dev.go-go-golems.slop-desktop.widgets"
SLOP_WIDGET_VERSION=$(node -p 'require("./package.json").version')
export SLOP_WIDGET_VERSION
out="$PWD/resources/bin/widgets"
python3 widgets/config.py
bash widgets/build-addon.sh "$out"
xcodebuild -project widgets/SlopWidgets.xcodeproj -target SlopWidgets -configuration Release \
  SYMROOT="$out/build" OBJROOT="$out/obj" CONFIGURATION_BUILD_DIR="$out/product" \
  ARCHS="arm64 x86_64" ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO \
  MARKETING_VERSION="$SLOP_WIDGET_VERSION" CURRENT_PROJECT_VERSION="$SLOP_WIDGET_VERSION" \
  SLOP_WIDGET_GROUP="$SLOP_WIDGET_GROUP" clean build

ext="$out/product/SlopWidgets.appex"
if ! test -d "$ext/Contents/Resources/Metadata.appintents"; then
  echo "Missing App Intents metadata in $ext" >&2
  exit 1
fi
lipo "$ext/Contents/MacOS/SlopWidgets" -verify_arch arm64 x86_64
codesign --force --timestamp --options runtime --sign "$WIDGET_SIGN_IDENTITY" \
  --entitlements "$out/extension.plist" "$ext"
# Keep the extension's sandbox entitlements intact when signing the parent.
npx electron-builder --config "$out/builder.json" --mac --arm64 --x64 --publish never
for dir in mac-arm64 mac; do
  app="release/$dir/Slop Desktop.app"
  test -f "$app/Contents/Resources/SlopWidgets.node"
  codesign --verify --deep --strict "$app"
  for bundle in "$app" "$app/Contents/PlugIns/SlopWidgets.appex"; do
    codesign -dv "$bundle" 2>&1 | grep -Fx "TeamIdentifier=$APPLE_TEAM_ID"
    codesign -d --entitlements - "$bundle" | grep -F "$SLOP_WIDGET_GROUP"
  done
done
