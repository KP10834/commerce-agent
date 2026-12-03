const { app, BrowserWindow, Menu, shell } = require('electron');

const origin = 'http://127.0.0.1:3030';
let window;
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    window = new BrowserWindow({
      width: 1200, height: 800, minWidth: 580, minHeight: 480,
      title: '커머스 에이전트', backgroundColor: '#f5f7fa',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    const openExternal = raw => {
      let url;
      try { url = new URL(raw); } catch { return; }
      if (url.protocol === 'https:') void shell.openExternal(url.href);
    };
    window.webContents.setWindowOpenHandler(({url}) => {
      openExternal(url);
      return {action: 'deny'};
    });
    window.webContents.on('will-navigate', (event, raw) => {
      if (new URL(raw).origin === origin) return;
      event.preventDefault();
      openExternal(raw);
    });
    window.loadURL(origin);
  });
  app.on('window-all-closed', () => app.quit());
}