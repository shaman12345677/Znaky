#!/bin/bash

APP_PATH=$(find dist -name "*.app" | head -n 1)

if [ -z "$APP_PATH" ]; then
  echo "❌ Nebyla nalezena žádná .app aplikace ve složce dist/"
  exit 1
fi

echo "🔍 Ověřuji podpis aplikace..."
codesign --verify --deep --strict --verbose=2 "$APP_PATH"

echo ""
echo "🛡️  Ověřuji razítko (notarizaci)..."
spctl --assess --type execute --verbose "$APP_PATH"

echo ""
echo "✅ Hotovo: ověření dokončeno."
