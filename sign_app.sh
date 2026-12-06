#!/bin/bash

APP_PATH="dist/mac-arm64/znaky.app"
IDENTITY="Apple Distribution: s TOMÁŠ SAMEK (5VL45NGMHA)"
ENTITLEMENTS="entitlements.mac.plist"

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