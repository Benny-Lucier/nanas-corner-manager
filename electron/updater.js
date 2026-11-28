'use strict';
/**
 * In-app updates from the GitHub releases page.
 *
 * Checks shortly after the app opens and every few hours. When a newer
 * version is out it asks first; only after "Update now" does it download the
 * installer, then the app closes, installs it and reopens by itself. Data in
 * Documents is never touched by an update.
 *
 * Releases must include latest.yml and the .blockmap next to the installer
 * (see "Releasing a new version" in the README), or no update is offered.
 */

const { app, dialog, ipcMain, shell } = require('electron');
const { autoUpdater } = require('electron-updater');

const RELEASES_URL = 'https://github.com/Benny-Lucier/nanas-corner-manager/releases/latest';
const FIRST_CHECK_MS = 8 * 1000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const TITLE = "Nana's Corner Manager";

let getWin = () => null;
let busy = false;          // a check, prompt or download is in progress
let manual = false;        // the current check was asked for from the footer
let declined = null;       // version the user said "Later" to (asked again on a manual check)
let lastStatus = { state: 'idle' };

autoUpdater.autoDownload = false;          // never download without asking
autoUpdater.autoInstallOnAppQuit = false;  // never install without asking
autoUpdater.logger = null;

function send(status) {
  lastStatus = status;
  const win = getWin();
  if (win && !win.isDestroyed()) win.webContents.send('ncm-update-status', status);
}

function showBox(opts) {
  const win = getWin();
  const o = Object.assign({ title: TITLE, noLink: true }, opts);
  return win && !win.isDestroyed() ? dialog.showMessageBox(win, o) : dialog.showMessageBox(o);
}

// Release notes come from GitHub as HTML; keep them short and plain for the dialog.
function plainNotes(notes) {
  if (Array.isArray(notes)) notes = notes.map((n) => n && n.note).filter(Boolean).join('\n');
  if (typeof notes !== 'string') return '';
  const text = notes
    .replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > 600 ? text.slice(0, 600).trimEnd() + '…' : text;
}

function friendlyError(err) {
  const m = String((err && err.message) || err || '');
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|EAI_AGAIN|net::|network/i.test(m)) {
    return "Couldn't reach GitHub. Check the internet connection and try again.";
  }
  if (/latest\.yml|404/i.test(m)) {
    return "The newest release on GitHub doesn't include the update files yet.";
  }
  return m.split('\n')[0].slice(0, 200) || 'Something went wrong.';
}

async function check(isManual) {
  if (busy) return;
  busy = true;
  manual = isManual;
  send({ state: 'checking' });
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    // The 'error' event below handles the message.
    if (busy && !lastStatus.state.startsWith('error')) onError(err);
  }
}

function onError(err) {
  const wasDownloading = lastStatus.state === 'downloading';
  busy = false;
  const msg = friendlyError(err);
  send({ state: 'error', message: msg });
  if (manual || wasDownloading) {
    showBox({
      type: 'warning',
      message: wasDownloading ? "The update couldn't be downloaded." : "Couldn't check for updates.",
      detail: msg + '\n\nYou can also download the newest version from the releases page.',
      buttons: ['OK', 'Open releases page'],
      defaultId: 0,
      cancelId: 0,
    }).then(({ response }) => { if (response === 1) shell.openExternal(RELEASES_URL); });
  }
}

autoUpdater.on('error', onError);

autoUpdater.on('update-not-available', () => {
  busy = false;
  send({ state: 'current', version: app.getVersion() });
  if (manual) {
    showBox({ type: 'info', message: "You're up to date.", detail: 'Version ' + app.getVersion() + ' is the newest.', buttons: ['OK'] });
  }
});

autoUpdater.on('update-available', async (info) => {
  if (!manual && declined === info.version) {
    busy = false;
    send({ state: 'available', version: info.version });
    return;
  }
  const notes = plainNotes(info.releaseNotes);
  const { response } = await showBox({
    type: 'info',
    message: 'A new version (' + info.version + ') is available.',
    detail:
      "You have version " + app.getVersion() + ". Updating takes about a minute: the app closes, " +
      "installs the update and opens again by itself. Your bookings and other data are kept." +
      (notes ? "\n\nWhat's new:\n" + notes : ''),
    buttons: ['Update now', 'Later'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) {
    declined = info.version;
    busy = false;
    send({ state: 'available', version: info.version });
    return;
  }
  send({ state: 'downloading', version: info.version, percent: 0 });
  autoUpdater.downloadUpdate().catch(() => { /* reported by the 'error' event */ });
});

autoUpdater.on('download-progress', (p) => {
  const percent = Math.max(0, Math.min(100, Math.round(p.percent || 0)));
  const win = getWin();
  if (win && !win.isDestroyed()) win.setProgressBar(percent / 100);
  send({ state: 'downloading', version: lastStatus.version, percent });
});

autoUpdater.on('update-downloaded', (info) => {
  const win = getWin();
  if (win && !win.isDestroyed()) win.setProgressBar(-1);
  send({ state: 'installing', version: info.version });
  // Short pause so the "Installing…" note is visible, then close, install quietly and reopen.
  setTimeout(() => autoUpdater.quitAndInstall(true, true), 1200);
});

/**
 * Turn updates on. `win` returns the main window; `appUrl` is the dashboard's
 * address, so only the dashboard page can ask for a check.
 */
function initUpdates(windowGetter, appUrl) {
  getWin = windowGetter;
  const fromApp = (e) => {
    const url = (e.senderFrame && e.senderFrame.url) || '';
    return url.startsWith(appUrl);
  };
  ipcMain.handle('ncm-app-info', (e) => (fromApp(e) ? { version: app.getVersion(), updates: app.isPackaged } : null));
  ipcMain.handle('ncm-update-status', (e) => (fromApp(e) ? lastStatus : null));
  ipcMain.handle('ncm-check-updates', (e) => {
    if (!fromApp(e) || !app.isPackaged) return false;
    check(true);
    return true;
  });

  // Running from source (npm run app) has nothing to update.
  if (!app.isPackaged) return;
  setTimeout(() => check(false), FIRST_CHECK_MS);
  setInterval(() => check(false), CHECK_EVERY_MS);
}

module.exports = { initUpdates };
