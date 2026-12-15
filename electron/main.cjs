const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');

const DEFAULT_ZOOM_PERCENT = 90;
const MIN_ZOOM_PERCENT = 65;
const MAX_ZOOM_PERCENT = 140;
const ZOOM_STEP_PERCENT = 5;

let mainWindow = null;
let serverHandle = null;
let currentZoomPercent = DEFAULT_ZOOM_PERCENT;

function clampZoomPercent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_ZOOM_PERCENT;
  }
  return Math.min(MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, Math.round(value)));
}

function getZoomPrefPath() {
  return path.join(app.getPath('userData'), 'ui-zoom.json');
}

function loadSavedZoomPercent() {
  try {
    const raw = fs.readFileSync(getZoomPrefPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return clampZoomPercent(Number(parsed?.zoomPercent));
  } catch {
    return DEFAULT_ZOOM_PERCENT;
  }
}

function saveZoomPercent(percent) {
  try {
    const dir = path.dirname(getZoomPrefPath());
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(getZoomPrefPath(), JSON.stringify({ zoomPercent: percent }), 'utf8');
  } catch {
    // Ignore disk write error for non-critical UI preference
  }
}

function applyZoomPercent(nextPercent, notifyRenderer = true) {
  currentZoomPercent = clampZoomPercent(nextPercent);
  saveZoomPercent(currentZoomPercent);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(currentZoomPercent / 100);
    if (notifyRenderer) {
      mainWindow.webContents.send('desktop-zoom:changed', currentZoomPercent);
    }
  }
  return currentZoomPercent;
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getAppIconPath() {
  const iconPng = path.join(__dirname, '..', 'build', 'icon.png');
  return fs.existsSync(iconPng) ? iconPng : undefined;
}

function registerZoomIpcHandlers() {
  ipcMain.removeHandler('desktop-zoom:get');
  ipcMain.removeHandler('desktop-zoom:set');
  ipcMain.removeHandler('desktop-zoom:adjust');
  ipcMain.removeHandler('desktop-zoom:reset');

  ipcMain.handle('desktop-zoom:get', (event) => {
    if (mainWindow && event.sender !== mainWindow.webContents) return currentZoomPercent;
    return currentZoomPercent;
  });

  ipcMain.handle('desktop-zoom:set', (event, rawPercent) => {
    if (mainWindow && event.sender !== mainWindow.webContents) return currentZoomPercent;
    return applyZoomPercent(Number(rawPercent), true);
  });

  ipcMain.handle('desktop-zoom:adjust', (event, rawDelta) => {
    if (mainWindow && event.sender !== mainWindow.webContents) return currentZoomPercent;
    const delta = Number(rawDelta);
    if (!Number.isFinite(delta)) return currentZoomPercent;
    return applyZoomPercent(currentZoomPercent + delta, true);
  });

  ipcMain.handle('desktop-zoom:reset', (event) => {
    if (mainWindow && event.sender !== mainWindow.webContents) return currentZoomPercent;
    return applyZoomPercent(DEFAULT_ZOOM_PERCENT, true);
  });
}

async function bootDesktopApp() {
  process.env.NODE_ENV = 'production';
  process.env.LIBRARY_EMBEDDED_SERVER = '1';
  process.env.LIBRARY_DATA_DIR = path.join(app.getPath('userData'), 'data');
  process.env.LIBRARY_TRIAL_ANCHOR_DIR = path.join(app.getPath('appData'), 'GharjistanLibrarySys');
  process.env.LIBRARY_DIST_DIR = path.join(__dirname, '..', 'dist');

  currentZoomPercent = loadSavedZoomPercent();
  registerZoomIpcHandlers();

  const serverBundlePath = path.join(__dirname, '..', 'dist-electron', 'server.cjs');
  const { startLibraryServer } = require(serverBundlePath);

  serverHandle = await startLibraryServer({
    port: 0,
    host: '127.0.0.1',
    distDir: process.env.LIBRARY_DIST_DIR,
  });

  const localUrl = `http://127.0.0.1:${serverHandle.port}`;

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'کتابخانه مرکزی پوهنتون غرجستان',
    backgroundColor: '#F3F6FA',
    autoHideMenuBar: true,
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
    },
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.setZoomFactor(currentZoomPercent / 100);
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (!(input.control || input.meta) || input.alt) return;

    const isZoomIn =
      input.key === '+' ||
      input.key === '=' ||
      input.code === 'Equal' ||
      input.code === 'NumpadAdd';

    const isZoomOut =
      input.key === '-' ||
      input.key === '_' ||
      input.code === 'Minus' ||
      input.code === 'NumpadSubtract';

    const isZoomReset =
      input.key === '0' ||
      input.key === '۰' ||
      input.code === 'Digit0' ||
      input.code === 'Numpad0';

    if (isZoomIn) {
      event.preventDefault();
      applyZoomPercent(currentZoomPercent + ZOOM_STEP_PERCENT, true);
    } else if (isZoomOut) {
      event.preventDefault();
      applyZoomPercent(currentZoomPercent - ZOOM_STEP_PERCENT, true);
    } else if (isZoomReset) {
      event.preventDefault();
      applyZoomPercent(DEFAULT_ZOOM_PERCENT, true);
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) {
      mainWindow.webContents.setZoomFactor(currentZoomPercent / 100);
      mainWindow.show();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(localUrl)) {
      return { action: 'allow' };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(localUrl);
}

app.whenReady().then(async () => {
  if (!hasLock) return;
  try {
    await bootDesktopApp();
  } catch (err) {
    dialog.showErrorBox(
      'خطا در اجرای سامانه کتابخانه',
      `راه‌اندازی سرور داخلی ناموفق بود:\n${err instanceof Error ? err.message : String(err)}`
    );
    app.quit();
  }
});

let shuttingDown = false;
app.on('before-quit', async (event) => {
  if (serverHandle && !shuttingDown) {
    shuttingDown = true;
    event.preventDefault();
    try {
      await serverHandle.close();
    } catch {
      // Ignore shutdown error
    }
    serverHandle = null;
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
