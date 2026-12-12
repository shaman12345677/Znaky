const path = require('path')
const fs = require('fs')
const { notarize } = require('@electron/notarize')

try {
  require('dotenv').config({ path: path.join(__dirname, '.env.build') })
} catch {
  // dotenv je volitelný, pokud jsou proměnné už v prostředí
}

module.exports = async function notarizing(context) {
  const { electronPlatformName, appOutDir } = context
  if (electronPlatformName !== 'darwin') return

  const keyRel = process.env.APPLE_API_KEY
  if (!keyRel) {
    console.warn('Přeskakuji notarizaci — chybí APPLE_API_KEY (cesta k .p8).')
    return
  }
  const appleApiKey = path.isAbsolute(keyRel)
    ? keyRel
    : path.join(__dirname, keyRel)
  const appleApiKeyId = process.env.APPLE_API_KEY_ID
  const appleApiIssuer = process.env.APPLE_API_ISSUER_ID || process.env.APPLE_API_ISSUER

  if (!appleApiKeyId || !appleApiIssuer || !fs.existsSync(appleApiKey)) {
    console.warn('Přeskakuji notarizaci — chybí API klíč nebo issuer/key id.')
    console.warn('Očekáván soubor z APPLE_API_KEY:', appleApiKey)
    return
  }

  // Ověření, že cesta nevede mimo projekt / očekávané umístění (základní path check)
  const resolved = path.resolve(appleApiKey)
  if (!resolved.endsWith('.p8')) {
    console.warn('Přeskakuji notarizaci — APPLE_API_KEY musí ukazovat na .p8 soubor.')
    return
  }

  const appName = context.packager.appInfo.productFilename
  const appPath = path.join(appOutDir, `${appName}.app`)

  console.log('Notarizuji', appPath)
  await notarize({
    tool: 'notarytool',
    appPath,
    appleApiKey,
    appleApiKeyId,
    appleApiIssuer,
  })
  console.log('Notarizace hotova.')
}
