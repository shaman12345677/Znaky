const { app, BrowserWindow, ipcMain, session } = require('electron');
const { setupAutoUpdater, scheduleUpdateCheck, addUpdateMenu } = require('./updater');
const { validateCharacters } = require('./characters-validate');
const path = require('path');
const fs = require('fs');
const userDataPath = app.getPath('userData');

function createWindow () {
  const win = new BrowserWindow({
    width: 1000,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
    icon: path.join(__dirname, 'znaky.icns')
  });

  win.loadFile('index.html');
}

app.whenReady().then(() => {
  // Odepři kamera/mikrofon a další citlivá oprávnění (aplikace je nepotřebuje).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    const denied = new Set([
      'media',
      'microphone',
      'camera',
      'geolocation',
      'notifications',
      'mediaKeySystem',
      'pointerLock',
      'openExternal',
    ]);
    callback(!denied.has(permission));
  });

  createWindow();
  setupAutoUpdater();
  addUpdateMenu();
  scheduleUpdateCheck();
});

ipcMain.handle('save-characters', (_event, data) => {
  const filePath = path.join(userDataPath, 'characters.json');
  try {
    const sanitized = validateCharacters(data);
    fs.writeFileSync(filePath, JSON.stringify(sanitized, null, 2), 'utf-8');
    console.log('[Znaky] characters.json uložen do:', filePath);
    return { ok: true };
  } catch (error) {
    console.error('[Znaky] Chyba při ukládání:', error);
    return { ok: false, error: error.message || String(error) };
  }
});

ipcMain.handle('load-characters', () => {
  const userFilePath = path.join(userDataPath, 'characters.json');
  try {
    if (fs.existsSync(userFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(userFilePath, 'utf-8'));
      return validateCharacters(parsed);
    }
    const defaultPath = path.join(__dirname, 'characters.json');
    const parsed = JSON.parse(fs.readFileSync(defaultPath, 'utf-8'));
    return validateCharacters(parsed);
  } catch (err) {
    console.error('[Znaky] Chyba při načítání:', err);
    return [];
  }
});
