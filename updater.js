const { app, dialog, Menu, MenuItem } = require('electron');
const { autoUpdater } = require('electron-updater');

const RELEASES_URL = 'https://github.com/shaman12345677/Znaky/releases';

autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;

let configured = false;
let manualCheck = false;

function setupAutoUpdater() {
  if (configured) return;
  configured = true;
  if (!app.isPackaged) return;

  autoUpdater.on('update-available', (info) => {
    const version = info?.version || '?';
    const canInstall = process.platform === 'darwin';
    dialog
      .showMessageBox({
        type: 'info',
        title: 'Dostupná aktualizace',
        message: `Je dostupná nová verze ${version}.`,
        detail: canInstall
          ? 'Chceš ji stáhnout a nainstalovat? Po stažení se aplikace restartuje.'
          : 'Automatická instalace je jen na macOS. Otevři stránku se stažením.',
        buttons: canInstall ? ['Ano', 'Ne'] : ['Otevřít stahování', 'Později'],
        defaultId: 0,
        cancelId: 1,
      })
      .then((result) => {
        if (result.response !== 0) return;
        if (canInstall) autoUpdater.downloadUpdate();
        else require('electron').shell.openExternal(`${RELEASES_URL}/latest`);
      });
  });

  autoUpdater.on('update-not-available', () => {
    if (!manualCheck) return;
    manualCheck = false;
    dialog.showMessageBox({
      type: 'info',
      title: 'Aktualizace',
      message: 'Máš nejnovější verzi.',
      detail: `Aktuální verze: ${app.getVersion()}`,
      buttons: ['OK'],
    });
  });

  autoUpdater.on('update-downloaded', () => {
    dialog
      .showMessageBox({
        type: 'info',
        title: 'Aktualizace připravena',
        message: 'Aktualizace byla stažena.',
        detail: 'Aplikace se teď restartuje a nainstaluje novou verzi.',
        buttons: ['OK'],
      })
      .then(() => autoUpdater.quitAndInstall());
  });

  autoUpdater.on('error', (err) => {
    console.error('[updater]', err);
    if (!manualCheck) return;
    manualCheck = false;
    dialog.showErrorBox(
      'Chyba aktualizace',
      `Nepodařilo se zkontrolovat aktualizace.\n\n${err.message || err}`,
    );
  });
}

function scheduleUpdateCheck(delayMs = 5000) {
  if (!app.isPackaged) return;
  setTimeout(() => {
    manualCheck = false;
    autoUpdater.checkForUpdates().catch((err) => console.error('[updater]', err));
  }, delayMs);
}

function checkForUpdatesManual() {
  if (!app.isPackaged) {
    dialog.showMessageBox({
      type: 'info',
      title: 'Aktualizace',
      message: 'Kontrola funguje jen v nainstalované aplikaci.',
      buttons: ['OK'],
    });
    return;
  }
  manualCheck = true;
  autoUpdater.checkForUpdates().catch((err) => {
    manualCheck = false;
    dialog.showErrorBox('Chyba aktualizace', err.message || String(err));
  });
}

function addUpdateMenu() {
  if (process.platform !== 'darwin') return;
  const menu = Menu.getApplicationMenu();
  const submenu = menu?.items?.[0]?.submenu;
  if (!submenu) return;
  submenu.insert(
    1,
    new MenuItem({
      label: 'Zkontrolovat aktualizace…',
      click: () => checkForUpdatesManual(),
    }),
  );
  Menu.setApplicationMenu(menu);
}

module.exports = {
  setupAutoUpdater,
  scheduleUpdateCheck,
  checkForUpdatesManual,
  addUpdateMenu,
};
