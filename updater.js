const { app, dialog, Menu, MenuItem, shell } = require('electron');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const {
  UPDATE_OWNER,
  UPDATE_REPO,
  RELEASES_URL,
  ALLOWED_UPDATE_HOSTS,
  assertAllowedUrl,
  assertAllowedUpdateInfo,
} = require('./update-allowlist');

let autoUpdater;
function getAutoUpdater() {
  if (!autoUpdater) {
    ({ autoUpdater } = require('electron-updater'));
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
  }
  return autoUpdater;
}

let configured = false;
let manualCheck = false;

function verifyDownloadedUpdate() {
  if (process.platform !== 'darwin') return;
  try {
    const appPath = app.getAppPath();
    let bundle = appPath;
    if (bundle.includes('.app/')) {
      bundle = bundle.slice(0, bundle.indexOf('.app/') + 4);
    }
    if (fs.existsSync(bundle) && bundle.endsWith('.app')) {
      execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], {
        stdio: 'pipe',
      });
    }
  } catch (err) {
    throw new Error(
      `Ověření podpisu aplikace selhalo: ${err.message || err}`,
    );
  }
}

function setupAutoUpdater() {
  if (configured) return;
  configured = true;
  if (!app.isPackaged) return;

  const updater = getAutoUpdater();
  updater.setFeedURL({
    provider: 'github',
    owner: UPDATE_OWNER,
    repo: UPDATE_REPO,
  });

  updater.on('update-available', (info) => {
    try {
      assertAllowedUpdateInfo(info);
    } catch (err) {
      console.error('[updater] odmítnuta update info:', err);
      dialog.showErrorBox('Aktualizace odmítnuta', err.message || String(err));
      return;
    }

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
        if (canInstall) {
          updater.downloadUpdate().catch((err) => {
            console.error('[updater]', err);
            dialog.showErrorBox('Chyba stahování', err.message || String(err));
          });
        } else {
          const url = `${RELEASES_URL}/latest`;
          try {
            assertAllowedUrl(url, 'releases');
            shell.openExternal(url);
          } catch (err) {
            dialog.showErrorBox('Odkaz odmítnut', err.message || String(err));
          }
        }
      });
  });

  updater.on('update-not-available', () => {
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

  updater.on('update-downloaded', () => {
    try {
      verifyDownloadedUpdate();
    } catch (err) {
      console.error('[updater]', err);
      dialog.showErrorBox('Aktualizace odmítnuta', err.message || String(err));
      return;
    }
    dialog
      .showMessageBox({
        type: 'info',
        title: 'Aktualizace připravena',
        message: 'Aktualizace byla stažena.',
        detail: 'Aplikace se teď restartuje a nainstaluje novou verzi.',
        buttons: ['OK'],
      })
      .then(() => updater.quitAndInstall());
  });

  updater.on('error', (err) => {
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
    getAutoUpdater().checkForUpdates().catch((err) => console.error('[updater]', err));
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
  getAutoUpdater().checkForUpdates().catch((err) => {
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
  assertAllowedUrl,
  assertAllowedUpdateInfo,
  ALLOWED_UPDATE_HOSTS,
  UPDATE_OWNER,
  UPDATE_REPO,
};
