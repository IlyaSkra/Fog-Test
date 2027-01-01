#!/bin/bash
# Build on macOS with the installed iOS SDK. TEAM_ID enables development signing.
set -euo pipefail
cd "$(dirname "$0")/.."
dest="$PWD/build"
mkdir -p "$dest"
work="$(mktemp -d "$dest/package.XXXXXX")"
mkdir -p "$work/Payload"
args=(CODE_SIGNING_ALLOWED=NO)
kind=unsigned
if [[ -n "${TEAM_ID:-}" ]]; then
  args=(-allowProvisioningUpdates "DEVELOPMENT_TEAM=$TEAM_ID" CODE_SIGN_STYLE=Automatic "CODE_SIGN_IDENTITY=Apple Development")
  kind=development
fi
xcodebuild -project FogPlay.xcodeproj -scheme FogPlay -configuration Debug \
  -destination 'generic/platform=iOS' -derivedDataPath "$dest/DerivedData" \
  "PRODUCT_BUNDLE_IDENTIFIER=${BUNDLE_ID:-dev.local.fogplay.webtest}" "${args[@]}" build
app="$work/Payload/FogPlay.app"
ditto "$dest/DerivedData/Build/Products/Debug-iphoneos/FogPlay.app" "$app"
if [[ "$kind" == development ]]; then
  codesign --verify --strict "$app"
  test -s "$app/embedded.mobileprovision"
fi
(cd "$work" && /usr/bin/zip -qr "FogPlay-$kind.ipa" Payload)
mv "$work/FogPlay-$kind.ipa" "$dest/"
printf '%s\n' "$dest/FogPlay-$kind.ipa"
