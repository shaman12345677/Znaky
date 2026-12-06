require('dotenv').config({ path: './.env' });

const { notarize } = require('@electron/notarize');

exports.default = async function notarizing(context) {
  const { electronPlatformName, appOutDir, packager } = context;
  if (electronPlatformName !== 'darwin') return;

  const appName = packager.appInfo.productFilename;
  const appPath = `${appOutDir}/${appName}.app`;

  console.log(`🔐 Notarizing ${appName}.app...`);
  console.log(`📂 App Path: ${appPath}`);

  const appleId = process.env.APPLE_ID;
  const appleIdPassword = process.env.APPLE_APP_SPECIFIC_PASSWORD || process.env.APPLE_ID_PASSWORD;
  const teamId = process.env.APPLE_TEAM_ID;
  if (!appleId || !appleIdPassword || !teamId) {
    console.log('Notarizace přeskočena, chybí APPLE_ID, heslo nebo APPLE_TEAM_ID v .env.');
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