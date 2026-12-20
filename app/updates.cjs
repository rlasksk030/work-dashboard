// 자동 업데이트: 앱을 켜고 5초 뒤, 그리고 4시간마다 깃허브 Release(rlasksk030/work-dashboard)에 새 버전이 있는지 확인합니다.
// 새 버전이 있으면 "지금 업데이트 / 나중에" 창을 띄우고, 고르면 내려받은 뒤 다시 시작해서 설치합니다.
// 업데이트 직전에 이 PC의 대시보드 자료(localStorage)를 userData/update-backup 에 한 벌 남깁니다.
const { app, dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = function setupUpdates(getMain, getScope) {
  let status = { phase: 'idle', currentVersion: app.getVersion() };
  const emit = patch => { status = { ...status, ...patch }; const w = getMain(); if (w && !w.isDestroyed()) w.webContents.send('update:state', status); };
  const allowed = e => e.sender === getMain()?.webContents;
  ipcMain.handle('update:state', e => { if (!allowed(e)) throw Error('허용되지 않은 요청'); return status; });

  if (!app.isPackaged) { emit({ phase: 'dev' }); ipcMain.handle('update:check', () => status); return; }

  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  let asked = null, busy = false;

  // 백업에는 잠금 정보(locks)와 열람 기록(lockLog)을 넣지 않습니다. 최근 5개만 남깁니다.
  async function backupLocal() {
    const w = getMain(), scope = getScope();
    if (!w || w.isDestroyed() || scope === null) return;
    try {
      const raw = await w.webContents.executeJavaScript("localStorage.getItem('work-dash-v2')");
      if (!raw) return;
      const data = JSON.parse(raw);
      delete data.locks;
      delete data.lockLog;
      // 대상 명단과 보류 요청을 백업에서 다시 실행하지 않도록 로컬 표만 남깁니다.
      for (const sh of data.sheets || []) {
        if (sh.gsId || sh.publish) {sh.own=true;sh.live=false;sh.url='';delete sh.sid;}
        for (const k of ['gsId','gsBase','team','publish','pending','pendingShare','shareCheck','audience',
          'cuts','editable','managed','trashable','clash','draftChoice']) delete sh[k];
      }
      delete data.signups;
      delete data.accounts;
      if (data.ui) {
        delete data.ui.login;
        delete data.ui.masked;
        delete data.ui.domain;
        delete data.ui.oneAcct;
      }
      const all = { 'work-dash-v2':JSON.stringify(data) };
      const dir = path.join(app.getPath('userData'), 'update-backup', scope); await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, `before-${status.version || 'update'}-${Date.now()}.json`), JSON.stringify(all), 'utf8');
      const old = (await fs.readdir(dir)).filter(f => /^before-.*\.json$/.test(f)).sort((a, b) => (+b.match(/-(\d+)\.json$/)?.[1] || 0) - (+a.match(/-(\d+)\.json$/)?.[1] || 0)).slice(5);
      for (const f of old) await fs.unlink(path.join(dir, f)).catch(() => {});
    } catch {}
  }
  // '나중에'를 골랐으면 창을 닫기 직전에 한 번 더 백업해서 그날 적은 내용까지 남깁니다.
  let closeHooked = null;
  function backupOnClose() {
    const w = getMain(); if (!w || w.isDestroyed() || closeHooked === w) return; closeHooked = w;
    let done = false;
    w.on('close', e => { if (done) return; e.preventDefault(); const t = setTimeout(() => { done = true; w.destroy(); }, 4000); backupLocal().finally(() => { clearTimeout(t); done = true; if (!w.isDestroyed()) w.destroy(); }); });
  }

  app.on('browser-window-created', (_event, w) => {
    if (status.phase === 'ready-on-quit') setImmediate(() => { if (w === getMain()) backupOnClose(); });
  });

  async function check(manual) {
    if (busy) return status;
    emit({ phase: 'checking' });
    try { await autoUpdater.checkForUpdates(); }
    catch { emit({ phase: 'check-error', message: '업데이트를 확인하지 못했어요. 인터넷 연결을 확인해 주세요.' }); }
    if (manual && status.phase === 'current') {
      const w = getMain(); if (w) dialog.showMessageBox(w, { type: 'info', buttons: ['확인'], title: '업무 대시보드', message: `지금 쓰는 ${app.getVersion()}이 가장 새 버전이에요.` });
    }
    return status;
  }
  ipcMain.handle('update:check', e => { if (!allowed(e)) throw Error('허용되지 않은 요청'); return check(true); });

  autoUpdater.on('update-not-available', () => emit({ phase: 'current' }));
  autoUpdater.on('update-available', async info => {
    emit({ phase: 'available', version: info.version });
    if (asked === info.version) return; asked = info.version;
    const w = getMain(); if (!w) return;
    const r = await dialog.showMessageBox(w, {
      type: 'info', buttons: ['지금 업데이트', '나중에'], defaultId: 0, cancelId: 1,
      title: '업무 대시보드 업데이트',
      message: `새 버전 ${info.version}이 나왔어요. 지금 업데이트할까요?`,
      detail: '내려받은 뒤 대시보드가 잠깐 닫혔다가 다시 열려요. 적어 둔 내용은 그대로 남아요.\n\'나중에\'를 고르면 대시보드를 닫을 때 설치돼요.'
    });
    busy = true; emit({ phase: 'downloading', percent: 0 });
    try { await autoUpdater.downloadUpdate(); }
    catch { busy = false; emit({ phase: 'error', message: '내려받지 못했어요. 지금 버전을 계속 쓸 수 있어요.' }); return; }
    if (r.response === 0) { await backupLocal(); setImmediate(() => autoUpdater.quitAndInstall(true, true)); }
    else { await backupLocal(); backupOnClose(); emit({ phase: 'ready-on-quit' }); }
  });
  autoUpdater.on('download-progress', p => emit({ phase: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('error', () => { if (busy) { busy = false; emit({ phase: 'error', message: '업데이트하지 못했어요. 지금 버전을 계속 쓸 수 있어요.' }); } });

  setTimeout(() => check(false), 5000).unref();
  setInterval(() => check(false), 4 * 60 * 60 * 1000).unref();
};
