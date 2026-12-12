require('dotenv').config({ path: './.env' });

const { notarize } = require('@electron/notarize');
const path = require('path');
const fs = require('fs');

exports.default = async function notarizing(context) {
  const { electronPlatformName, appOutDir, packager } = context;
  if (electronPlatformName !== 'darwin') return;

  const appName = packager.appInfo.productFilename;
  const appPath = path.join(appOutDir, `${appName}.app`);

  console.log(`🔐 Notarizing ${appName}.app...`);
  console.log(`📂 App Path: ${appPath}`);

  // Preferuj App Store Connect API key z env (bez hardcodovaného Key ID).
  const keyRel = process.env.APPLE_API_KEY;
  const appleApiKeyId = process.env.APPLE_API_KEY_ID;
  const appleApiIssuer = process.env.APPLE_API_ISSUER_ID || process.env.APPLE_API_ISSUER;

  if (keyRel && appleApiKeyId && appleApiIssuer) {
    const appleApiKey = path.isAbsolute(keyRel) ? keyRel : path.join(process.cwd(), keyRel);
    if (!fs.existsSync(appleApiKey) || !appleApiKey.endsWith('.p8')) {
      console.log('Notarizace přeskočena, APPLE_API_KEY není platný .p8 soubor.');
      return;
    }
    await notarize({
      tool: 'notarytool',
      appPath,
      appleApiKey,
      appleApiKeyId,
      appleApiIssuer,
    });
    console.log(`✅ Notarization completed for ${appName}.app`);
    return;
  }

  const appleId = process.env.APPLE_ID;
  const appleIdPassword = process.env.APPLE_APP_SPECIFIC_PASSWORD || process.env.APPLE_ID_PASSWORD;
  const teamId = process.env.APPLE_TEAM_ID;
  if (!appleId || !appleIdPassword || !teamId) {
    console.log('Notarizace přeskočena, chybí APPLE_API_KEY* nebo APPLE_ID / heslo / APPLE_TEAM_ID v .env.');
    return;
  }

  try {
    await notarize({
      tool: 'notarytool',
      appPath,
      teamId,
      appleId,
      appleIdPassword
    });
    console.log(`✅ Notarization completed for ${appName}.app`);
  } catch (error) {
    console.error('❌ Notarizace selhala:', error);
    throw error;
  }
};
