#!/bin/bash
set -euo pipefail

APP_PATH="dist/mac-arm64/znaky.app"
# Developer ID Application (mimo Mac App Store), ne Apple Distribution
IDENTITY="${CODESIGN_IDENTITY:-${CSC_NAME:-}}"
ENTITLEMENTS="entitlements.mac.plist"

if [ -z "$IDENTITY" ]; then
  echo "❌ Nastav CODESIGN_IDENTITY nebo CSC_NAME (např. \"Developer ID Application: …\")."
  exit 1
fi

# 1. Podepiš všechny frameworky
codesign --deep --force --verify --verbose \
  --options runtime \
  --entitlements "$ENTITLEMENTS" \
  --sign "$IDENTITY" "$APP_PATH/Contents/Frameworks"/*

# 2. Podepiš samotnou app
codesign --deep --force --verify --verbose \
  --options runtime \
  --entitlements "$ENTITLEMENTS" \
  --sign "$IDENTITY" "$APP_PATH"

# 3. Zkontroluj
codesign --verify --deep --verbose=2 "$APP_PATH"
