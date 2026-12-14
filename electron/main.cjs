const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, shell } = require('electron');

let mainWindow = null;
let serverHandle = null;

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

async function bootDesktopApp() {
  process.env.NODE_ENV = 'production';
  process.env.LIBRARY_EMBEDDED_SERVER = '1';
  process.env.LIBRARY_DATA_DIR = path.join(app.getPath('userData'), 'data');
  process.env.LIBRARY_TRIAL_ANCHOR_DIR = path.join(app.getPath('appData'), 'GharjistanLibrarySys');
  process.env.LIBRARY_DIST_DIR = path.join(__dirname, '..', 'dist');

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

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) {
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
