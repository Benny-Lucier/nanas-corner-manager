'use strict';
/**
 * Desktop app wrapper: runs the dashboard server inside this process (no
 * console window) and shows it in its own app window (no browser tab).
 *
 * Data lives in Documents\Nana's Corner Manager, outside the install folder,
 * so updating or reinstalling the app never touches it.
 */

const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { initUpdates } = require('./updater');

const DATA_DIR = path.join(app.getPath('documents'), "Nana's Corner Manager");

let win = null;

function openExternal(url) {
  if (/^(https?:|mailto:|tel:)/i.test(url)) shell.openExternal(url);
}

async function createWindow() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  process.env.NCM_DATA_DIR = DATA_DIR; // must be set before server.js loads

  let port;
  try {
    const { start } = require('../server.js');
    port = await start({ port: 0, host: '127.0.0.1' }); // any free port, this computer only
  } catch (e) {
    dialog.showErrorBox("Nana's Corner Manager", 'The app could not start:\n\n' + (e && e.message ? e.message : e));
    app.quit();
    return;
  }

  const appUrl = 'http://localhost:' + port + '/';
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1280,
    height: 880,
    minWidth: 900,
    minHeight: 600,
    title: "Nana's Corner Manager",
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#f7f4ec',
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  initUpdates(() => win, appUrl);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });

  // Links to websites and email addresses open in your normal browser / mail app.
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(appUrl)) { e.preventDefault(); openExternal(url); }
  });

  win.on('closed', () => { win = null; });
  win.loadURL(appUrl);
}

// Only one copy at a time: opening it again just brings the window forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
