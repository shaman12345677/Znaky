#!/bin/bash

echo "🧪 Kontroluji proměnné prostředí..."

if [ -z "$APPLE_ID" ] || [ -z "$APPLE_ID_PASSWORD" ] || [ -z "$APPLE_TEAM_ID" ]; then
  if [ -f .env ]; then
    echo "✅ Načítám proměnné z .env..."
    export $(grep -v '^#' .env | xargs)
  else
    echo "❌ Chybí proměnné prostředí nebo soubor .env!"
    echo "Ukončuji skript."
    exit 1
  fi
fi

echo "🏗️ Spouštím build a podepisování..."
npm run dist

echo "📦 Odesílám k notarizaci..."
DMG=$(ls dist/*.dmg | head -n 1)

if [ -f "$DMG" ]; then
  echo "➡️ Odesílám $DMG k Apple..."
  xcrun notarytool submit "$DMG" \
    --keychain-profile "znaky" \
    --wait

  echo "📌 Připojuji razítko (staple)..."
  xcrun stapler staple "$DMG"
  echo "✅ Hotovo: $DMG je připraven pro distribuci!"
else
  echo "❌ Nenalezen žádný .dmg soubor v dist/"
  exit 1
fi
