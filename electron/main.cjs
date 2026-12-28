const { app, BrowserWindow, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const { fork } = require('child_process');

let serverProcess = null;
let mainWindow = null;

function findFreePort(preferred = 3000) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => {
      const fallback = net.createServer();
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        fallback.close(() => resolve(addr.port));
      });
    });
    tester.once('listening', () => {
      tester.close(() => resolve(preferred));
    });
    tester.listen(preferred, '127.0.0.1');
  });
}

function waitForHealth(url, timeoutMs = 25000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else if (Date.now() - start > timeoutMs) {
          reject(new Error(`Server responded with status ${res.statusCode}`));
        } else {
          setTimeout(check, 250);
        }
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Timed out waiting for local backend server to start.'));
        } else {
          setTimeout(check, 250);
        }
      });
      req.end();
    };
    check();
  });
}

function loadOptionalEnvFile(filePath, targetEnv) {
  if (!fs.existsSync(filePath)) return;
  try {
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      const value = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !(key in targetEnv)) {
        targetEnv[key] = value;
      }
    }
  } catch {
    // Ignore malformed optional .env file
  }
}

async function startBackend(port) {
  const isPackaged = app.isPackaged;
  const appRoot = isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
  const serverEntry = path.join(appRoot, 'dist-server', 'server.mjs');
  const distDir = path.join(appRoot, 'dist');

  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Bundled server not found at ${serverEntry}. Run npm run build && npm run build:server first.`);
  }

  const env = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    ZEDCOM_DIST_DIR: distDir,
  };

  // Load optional user-configured .env from AppData or install directory
  loadOptionalEnvFile(path.join(app.getPath('userData'), '.env'), env);
  loadOptionalEnvFile(path.join(path.dirname(process.execPath), '.env'), env);
  if (!isPackaged) {
    loadOptionalEnvFile(path.join(appRoot, '.env'), env);
  }

  // Fork using Electron's embedded Node runtime with ELECTRON_RUN_AS_NODE=1
  serverProcess = fork(serverEntry, [], {
    cwd: appRoot,
    env: {
      ...env,
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });

  serverProcess.stdout?.on('data', (chunk) => {
    process.stdout.write(`[backend] ${chunk}`);
  });
  serverProcess.stderr?.on('data', (chunk) => {
    process.stderr.write(`[backend] ${chunk}`);
  });
  serverProcess.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`Backend exited unexpectedly with code ${code}`);
    }
    serverProcess = null;
  });

  await waitForHealth(`http://127.0.0.1:${port}/api/health`);
}

function stopBackend() {
  if (serverProcess) {
    try {
      serverProcess.kill('SIGTERM');
    } catch {
      // Ignore cleanup errors
    }
    serverProcess = null;
  }
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'ZEDCOM VideoAgent AI',
    backgroundColor: '#0A0D12',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const port = await findFreePort(3000);
      await startBackend(port);
      createWindow(port);
    } catch (err) {
      dialog.showErrorBox(
        'ZEDCOM VideoAgent AI — Startup Error',
        err instanceof Error ? err.message : String(err)
      );
      app.quit();
    }
  });

  app.on('before-quit', stopBackend);
  app.on('window-all-closed', () => {
    stopBackend();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
