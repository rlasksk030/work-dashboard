// 업무 대시보드 — 윈도우 앱 진입점
// 화면은 app/index.html 하나. 자료는 이 PC의 앱 저장소(localStorage)에 저장됩니다.
const { app, BrowserWindow, shell, ipcMain, Menu } = require('electron');
const path = require('node:path');
const setupUpdates = require('./updates.cjs');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
const getMain = () => win;

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600,
    title: '업무 대시보드',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'index.html'));
  // 바깥 링크(구글 시트, 나이스, 에듀파인 등)는 기본 브라우저로 엽니다.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
  });
  win.on('closed', () => { win = null; });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

// 바로가기의 '내 컴퓨터 폴더'를 탐색기로 엽니다. 폴더만 열고 프로그램은 실행하지 않습니다.
ipcMain.handle('dash:open-folder', async (e, p) => {
  if (!win || e.sender !== win.webContents) return '허용되지 않은 요청';
  if (typeof p !== 'string' || !p.trim()) return '폴더 주소가 비어 있어요';
  const fs = require('node:fs/promises');
  try { const st = await fs.stat(p); if (!st.isDirectory()) return '폴더가 아니에요'; } catch { return '폴더를 찾지 못했어요'; }
  const err = await shell.openPath(p); return err || '';
});

app.whenReady().then(() => {
  createWindow();
  setupUpdates(getMain);
});
app.on('window-all-closed', () => app.quit());
