// 업무 대시보드 — 윈도우 앱 진입점
// 화면은 app/index.html 하나. 자료는 이 PC의 앱 저장소(localStorage)에 저장됩니다.
const { app, BrowserWindow, shell, ipcMain, Menu } = require('electron');
const path = require('node:path');
const setupUpdates = require('./updates.cjs');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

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
  // 이 앱 화면(index.html) 안에서의 이동만 허용하고, 바깥 주소는 기본 브라우저로 엽니다.
  const home = require('node:url').pathToFileURL(path.join(__dirname, 'index.html')).href;
  win.webContents.on('will-navigate', (e, url) => {
    if (url.split('#')[0] === home) return;
    e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url);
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

// 파일 저장: 표(CSV)·백업(JSON)을 '다른 이름으로 저장' 창으로 저장합니다. 글자 파일만 받습니다.
ipcMain.handle('dash:save-file', async (e, name, text) => {
  if (!win || e.sender !== win.webContents) return 'error';
  if (typeof name !== 'string' || typeof text !== 'string' || text.length > 20 * 1024 * 1024) return 'error';
  const safe = path.basename(name).replace(/[\\/:*?"<>|]/g, '').slice(0, 120) || '업무대시보드.txt';
  if (!/\.(csv|json|txt)$/i.test(safe)) return 'error';
  const { dialog } = require('electron');
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), safe) });
  if (r.canceled || !r.filePath) return 'cancel';
  try { await require('node:fs/promises').writeFile(r.filePath, text, 'utf8'); return 'ok'; } catch { return 'error'; }
});

// AI 창: 전북AI·ChatGPT 같은 AI 화면을 대시보드 옆에 따로 띄웁니다.
// 로그인은 그 AI 창에서 각자 계정으로 하고, 로그인 상태는 이 PC의 'persist:ai' 저장소에만 남습니다.
// 대시보드 자료는 이 창에 넘어가지 않습니다(질문 글은 선생님이 복사해 붙여넣기).
let aiWin = null;
function placeAi() {
  if (!win || !aiWin) return;
  const { screen } = require('electron');
  const b = win.getBounds(); const wa = screen.getDisplayMatching(b).workArea;
  const w = Math.min(560, Math.max(420, Math.round(wa.width * 0.32)));
  const right = b.x + b.width + w <= wa.x + wa.width;
  aiWin.setBounds({ x: right ? b.x + b.width : Math.max(wa.x, wa.x + wa.width - w), y: b.y, width: w, height: b.height });
}
ipcMain.handle('dash:open-ai', async (e, url) => {
  if (!win || e.sender !== win.webContents) return '허용되지 않은 요청';
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return 'https:// 주소만 열 수 있어요';
  if (!aiWin || aiWin.isDestroyed()) {
    aiWin = new BrowserWindow({
      width: 520, height: 820, title: 'AI', autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { partition: 'persist:ai', contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    // 로그인 팝업(구글 등)은 같은 저장소의 작은 창으로 엽니다.
    aiWin.webContents.setWindowOpenHandler(({ url: u }) => /^https:\/\//i.test(u)
      ? { action: 'allow', overrideBrowserWindowOptions: { parent: aiWin, autoHideMenuBar: true, webPreferences: { partition: 'persist:ai', contextIsolation: true, nodeIntegration: false, sandbox: true } } }
      : { action: 'deny' });
    // AI 창은 https 주소로만 이동합니다.
    aiWin.webContents.on('will-navigate', (ev, u) => { if (!/^https:\/\//i.test(u)) ev.preventDefault(); });
    aiWin.on('closed', () => { aiWin = null; });
    placeAi();
  }
  await aiWin.loadURL(url).catch(() => {});
  aiWin.show(); aiWin.focus();
  return '';
});

app.whenReady().then(() => {
  createWindow();
  setupUpdates(getMain);
});
app.on('window-all-closed', () => app.quit());
