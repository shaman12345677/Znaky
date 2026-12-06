const { app, BrowserWindow, ipcMain } = require('electron');
const { setupAutoUpdater, scheduleUpdateCheck, addUpdateMenu } = require('./updater');
const path = require('path');
const fs = require('fs');
const userDataPath = app.getPath('userData');
const filePath = path.join(userDataPath, 'characters.json');

function createWindow () {
  const win = new BrowserWindow({
    width: 1000,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js')
    },
    icon: path.join(__dirname, 'znaky.icns')
  });

  win.loadFile('index.html');
}

app.whenReady().then(() => {
  createWindow();
  setupAutoUpdater();
  addUpdateMenu();
  scheduleUpdateCheck();
});

ipcMain.on('save-characters', (event, data) => {
  const filePath = path.join(userDataPath, 'characters.json');
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
    console.log('[Znaky] characters.json uložen do:', filePath);
  } catch (error) {
    console.error('[Znaky] Chyba při ukládání:', error);
  }
});

ipcMain.handle('load-characters', () => {
  const userFilePath = path.join(userDataPath, 'characters.json');
  try {
    if (fs.existsSync(userFilePath)) {
      return JSON.parse(fs.readFileSync(userFilePath, 'utf-8'));
    } else {
      const defaultPath = path.join(__dirname, 'characters.json');
      return JSON.parse(fs.readFileSync(defaultPath, 'utf-8'));
    }
  } catch (err) {
    console.error('[Znaky] Chyba při načítání:', err);
    return [];
  }
});
