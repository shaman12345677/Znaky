#!/bin/bash

# CESTA KE ZDROJI APLIKACE
APP_PATH="dist/mac-arm64/znaky.app"
APP_NAME="znaky"
DMG_NAME="znaky-1.0.0-arm64.dmg"
DMG_TEMP="znaky-temp.dmg"
VOLUME_NAME="Znaky"

# Smaž předchozí výstupy
rm -f "dist/$DMG_NAME" "dist/$DMG_TEMP"

# 1️⃣ Vytvoř DMG image s aplikací
hdiutil create -volname "$VOLUME_NAME" -srcfolder "$APP_PATH" -ov -format UDZO "dist/$DMG_TEMP"

# 2️⃣ Podepiš výsledný DMG pomocí Developer ID certifikátu
codesign --sign "F9C9720F7D55FE9E462E7BA31C988CC7F4AA72E1" \
--timestamp-server "http://timestamp.apple.com/ts01" \
--options runtime \
--verbose \
"dist/$DMG_TEMP"

# 3️⃣ Přejmenuj výsledný soubor
mv "dist/$DMG_TEMP" "dist/$DMG_NAME"

echo "✅ Hotovo! Vytvořen a podepsán: dist/$DMG_NAME"
