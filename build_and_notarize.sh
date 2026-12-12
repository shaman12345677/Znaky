#!/bin/bash
set -euo pipefail

# Bezpečné načtení KEY=VALUE z .env bez shell interpolace hodnot.
load_dotenv() {
  local file="$1"
  [ -f "$file" ] || return 0
  echo "✅ Načítám proměnné z $file..."
  eval "$(node -e '
    const fs = require("fs");
    const text = fs.readFileSync(process.argv[1], "utf8");
    for (const raw of text.split(/\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const i = line.indexOf("=");
      if (i <= 0) continue;
      const key = line.slice(0, i).trim();
      let val = line.slice(i + 1).trim();
      if (
        (val.startsWith("\"") && val.endsWith("\"")) ||
        (val.startsWith("'\''") && val.endsWith("'\''"))
      ) {
        val = val.slice(1, -1);
      }
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      process.stdout.write("export " + key + "=" + JSON.stringify(val) + ";\n");
    }
  ' "$file")"
}

echo "🧪 Kontroluji proměnné prostředí..."

if [ -z "${APPLE_ID:-}" ] || [ -z "${APPLE_ID_PASSWORD:-}" ] || [ -z "${APPLE_TEAM_ID:-}" ]; then
  if [ -f .env ]; then
    load_dotenv .env
  else
    echo "❌ Chybí proměnné prostředí nebo soubor .env!"
    echo "Ukončuji skript."
    exit 1
  fi
fi

if [ -z "${APPLE_ID:-}" ] || [ -z "${APPLE_ID_PASSWORD:-}" ] || [ -z "${APPLE_TEAM_ID:-}" ]; then
  echo "❌ Po načtení .env stále chybí APPLE_ID / APPLE_ID_PASSWORD / APPLE_TEAM_ID."
  exit 1
fi

echo "🏗️ Spouštím build a podepisování..."
npm run dist

echo "📦 Odesílám k notarizaci..."
shopt -s nullglob
DMGS=(dist/*.dmg)
if [ ${#DMGS[@]} -eq 0 ]; then
  echo "❌ Nenalezen žádný .dmg soubor v dist/"
  exit 1
fi
DMG="${DMGS[0]}"

echo "➡️ Odesílám $DMG k Apple..."
xcrun notarytool submit "$DMG" \
  --keychain-profile "znaky" \
  --wait

echo "📌 Připojuji razítko (staple)..."
xcrun stapler staple "$DMG"
echo "✅ Hotovo: $DMG je připraven pro distribuci!"
