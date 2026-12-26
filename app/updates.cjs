// 자동 업데이트: 앱을 켜고 5초 뒤, 그리고 4시간마다 깃허브 Release(rlasksk030/work-dashboard)에 새 버전이 있는지 확인합니다.
// 새 버전이 있으면 "지금 업데이트 / 나중에" 창을 띄우고, 고르면 내려받은 뒤 다시 시작해서 설치합니다.
// 업데이트 직전에 이 PC의 대시보드 자료(localStorage)를 userData/update-backup 에 한 벌 남깁니다.
const { app, dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = function setupUpdates(getMain, getScope) {
  let status = { phase: 'idle', currentVersion: app.getVersion() };
  const emit = patch => { status = { ...status, ...patch }; const w = getMain(); if (w && !w.isDestroyed()) {
    w.webContents.send('update:state', status);
    w.setProgressBar?.(status.phase==='downloading'?(status.percent==null?2:status.percent/100):['backing-up','installing'].includes(status.phase)?2:-1);
  } };
  const allowed = e => e.sender === getMain()?.webContents;
  // 재로그인 직전 닫힌 창에서 온 늦은 조회에는 현재 창의 정보를 주지 않습니다.
  ipcMain.handle('update:state', e => allowed(e) ? status : {phase:'inactive'});

  if (!app.isPackaged) { emit({ phase: 'dev' }); ipcMain.handle('update:check', () => status); return; }

  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  // 자동 설치를 맡기면 백업 실패나 계정 전환 시에도 설치가 시작될 수 있다.
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  let checking=false,busy=false,installing=false;

  // 백업에는 잠금 정보(locks)와 열람 기록(lockLog)을 넣지 않습니다. 최근 5개만 남깁니다.
  async function backupLocal() {
    const w = getMain(), scope = getScope();
    if (!w || w.isDestroyed()) return false;
    if (scope === null) return true;
    try {
      const raw = await w.webContents.executeJavaScript("localStorage.getItem(localStorage.getItem('work-dash-space-v1')==='live'?'work-dash-live-v1':'work-dash-v2')");
      if (getMain() !== w || w.isDestroyed() || getScope() !== scope) return false;
      if (raw === null) return true;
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
        delete data.ui.sheetFolders;
      }
      const all = { 'work-dash-v2':JSON.stringify(data) };
      const dir = path.join(app.getPath('userData'), 'update-backup', scope); await fs.mkdir(dir, { recursive: true });
      const file=path.join(dir,`before-${status.version || 'update'}-${Date.now()}.json`);
      const json=JSON.stringify(all);
      await fs.writeFile(file,json,{encoding:'utf8',flag:'wx'});
      if(await fs.readFile(file,'utf8')!==json)return false;
      const old = (await fs.readdir(dir)).filter(f => /^before-.*\.json$/.test(f)).sort((a, b) => (+b.match(/-(\d+)\.json$/)?.[1] || 0) - (+a.match(/-(\d+)\.json$/)?.[1] || 0)).slice(5);
      for (const f of old) await fs.unlink(path.join(dir, f)).catch(() => {});
      return true;
    } catch {return false}
  }
  const backupFailure=()=>{
    busy=false;installing=false;
    emit({phase:'error',message:'업데이트를 보류했어요. PC 저장 공간을 확인하고 업데이트를 다시 시도해 주세요.'});
  };
  async function safeCopy(){
    let timeout;
    try{
      return await Promise.race([backupLocal(),new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),8000)})]);
    }finally{clearTimeout(timeout)}
  }
  async function install(reopen){
    if(installing)return;
    busy=true;
    emit({phase:'backing-up'});
    const source=getMain(),scope=getScope();
    if(!await safeCopy()||source!==getMain()||scope!==getScope()){backupFailure();return}
    installing=true;
    emit({phase:'installing'});
    try{autoUpdater.quitAndInstall(true,reopen)}
    catch{installationError()}
  }
  function installationError(){
    busy=false;installing=false;
    emit({phase:'error',message:'업데이트하지 못했어요. 지금 버전을 계속 쓸 수 있어요.'});
  }
  // 닫기 직전의 자료까지 확인한 뒤에만 설치한다. 백업 실패 시 현재 창을 유지한다.
  const hooked=new WeakSet();
  function backupOnClose(){
    const w=getMain();if(!w||w.isDestroyed()||hooked.has(w))return;
    hooked.add(w);
    w.on('close',e=>{
      if(installing||w!==getMain()||!['ready-on-quit','backing-up'].includes(status.phase))return;
      e.preventDefault();
      if(!busy)void install(false);
    });
  }
  app.on('browser-window-created',()=>{
    if(status.phase==='ready-on-quit')setImmediate(backupOnClose);
  });
  async function check(manual){
    if(checking||busy||installing)return status;
    if(status.phase==='ready-on-quit'){
      if(manual)await install(true);
      return status;
    }
    checking=true;
    emit({phase:'checking',message:'',percent:0});
    try{
      await autoUpdater.checkForUpdates();
      if(manual&&status.phase==='current'){
        const w=getMain();
        if(w&&!w.isDestroyed())await dialog.showMessageBox(w,{type:'info',buttons:['확인'],title:'업무 대시보드',
          message:'지금 쓰는 '+app.getVersion()+'이 가장 새 버전이에요.'});
      }
    }catch{
      if(!busy)emit({phase:'check-error',message:'업데이트를 확인하지 못했어요. 인터넷 연결을 확인해 주세요.'});
    }finally{checking=false}
    return status;
  }
  ipcMain.handle('update:check',e=>{if(!allowed(e))throw Error('허용되지 않은 요청');return check(true)});

  autoUpdater.on('update-not-available',()=>emit({phase:'current'}));
  autoUpdater.on('update-available',async info=>{
    if(busy||installing||(status.phase==='ready-on-quit'&&status.version===info.version))return;
    const w=getMain();if(!w||w.isDestroyed())return;
    busy=true;
    emit({phase:'available',version:info.version,message:''});
    try{
      const r=await dialog.showMessageBox(w,{
        type:'info',buttons:['지금 업데이트','나중에'],defaultId:0,cancelId:1,
        title:'업무 대시보드 업데이트',
        message:'새 버전 '+info.version+'이 나왔어요. 지금 업데이트할까요?',
        // 로그인 화면에서는 어느 선생님의 자료인지 몰라 사본을 만들 수 없다. 만든 것처럼 안내하지 않는다.
        detail:getScope()===null?'로그인하기 전이라 자료 사본은 새로 만들지 않아요. 이 PC에 저장된 자료는 그대로 두고 프로그램만 바꿔요. 사본까지 남기려면 나중에를 고르고 로그인한 뒤 대시보드를 닫아 주세요.':'지금 업데이트하면 자료를 백업한 뒤 앱을 다시 열어요. 나중에를 선택하면 먼저 내려받고 대시보드를 닫을 때 설치해요.'
      });
      if(w!==getMain()||w.isDestroyed()){emit({phase:'idle'});return}
      backupOnClose();
      emit({phase:'downloading',percent:null,total:null,transferred:null});
      await autoUpdater.downloadUpdate();
      if(r.response===0){await install(true);return}
      emit({phase:'backing-up'});
      if(!await safeCopy()){backupFailure();return}
      backupOnClose();
      emit({phase:'ready-on-quit'});
    }catch{
      emit({phase:'error',message:'새 버전을 받지 못했어요. 인터넷 연결과 저장 공간을 확인한 뒤 다시 시도해 주세요.'});
    }finally{if(!installing)busy=false}
  });
  autoUpdater.on('download-progress',p=>{
    if(status.phase!=='downloading')return;
    const total=Number.isFinite(p.total)&&p.total>0?p.total:null;
    const transferred=total&&Number.isFinite(p.transferred)?Math.max(0,Math.min(p.transferred,total)):null;
    const percent=Number.isFinite(p.percent)?p.percent:transferred!==null?100*transferred/total:null;
    emit({phase:'downloading',total,transferred,percent:percent===null?null:Math.max(0,Math.min(100,Math.floor(percent)))});
  });
  // 확인·다운로드 오류는 위의 Promise에서 처리하고, 설치 단계의 오류만 여기서 처리한다.
  autoUpdater.on('error',()=>{if(installing)installationError()});
  setTimeout(()=>check(false),5000).unref();
  setInterval(()=>check(false),4*60*60*1000).unref();
};
