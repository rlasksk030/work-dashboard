'use strict';
// GitHub 임시 Windows에서만 실행한다. 시험용 실행 폴더에는 설치된 버전과 같은 버전 번호를 쓴다.
// 이 파일은 공개 설치판에 들어가지 않으며, 테스트가 만든 폴더나 프로그램을 배포하지 않는다.
const fs=require('node:fs'),path=require('node:path');
if(process.platform!=='win32'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||
 process.env.GITHUB_REPOSITORY!=='rlasksk030/work-dashboard')throw Error('Windows CI only');
const dir=path.join(process.env.RUNNER_TEMP,'wd-update-test');
if(!process.versions.electron){
 const {build,Platform,Arch}=require('electron-builder');
 const conf=require('../electron-builder.json');
 const version=process.argv[2];
 if(version!=='0.1.14')throw Error('Unexpected baseline');
 build({targets:Platform.WINDOWS.createTarget('dir',Arch.x64),publish:'never',config:{
   ...conf,extends:null,directories:{...conf.directories,output:dir},
   files:[...conf.files,'tests/windows-live.cjs'],
   extraMetadata:{version,main:'tests/windows-live.cjs'}
 }}).catch(e=>{console.error(e);process.exitCode=1});
}else{
 const {app,dialog,BrowserWindow}=require('electron');
 const log=msg=>fs.appendFileSync(path.join(dir,'check.txt'),msg+'\n');
 const fail=msg=>{log('FAIL '+msg);app.exit(1)};
 app.setPath('userData',fs.mkdtempSync(path.join(dir,'profile-')));
 app.whenReady().then(async()=>{
  const {autoUpdater}=require('electron-updater');
  autoUpdater.logger=null;
  autoUpdater.on('error',e=>fail('UPDATE ERROR '+String(e.code||e.statusCode||'unknown')+' '+(String(e.message).match(/net::ERR_[A-Z_]+|\b[45]\d\d\b|ENOENT/)||[''])[0]));
  autoUpdater.on('update-not-available',()=>fail('no newer release'));
  autoUpdater.on('update-downloaded',info=>log('DOWNLOAD '+info.version+' PASS'));
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}});
  await win.loadFile(path.join(__dirname,'../app/index.html'));
  await win.webContents.executeJavaScript("localStorage.setItem('work-dash-v2',JSON.stringify({events:[],test:'fixture',locks:['example'],lockLog:['example']}))");
  // 대화상자의 선택만 대신한다. 확인, 내려받기, 백업과 설치는 제품 코드를 거친다.
  dialog.showMessageBox=async(parent,options)=>{
   if(parent!==win||options.buttons[0]!=='지금 업데이트')throw Error('unexpected dialog');
   log('UPDATE PROMPT PASS');return {response:0};
  };
  app.on('before-quit',()=>{
   const root=path.join(app.getPath('userData'),'update-backup','demo');
   const f=fs.readdirSync(root).find(n=>n.endsWith('.json'));
   const data=JSON.parse(JSON.parse(fs.readFileSync(path.join(root,f),'utf8'))['work-dash-v2']);
   if(data.test==='fixture'&&!('locks' in data)&&!('lockLog' in data))log('BACKUP PASS');
  });
  log('UPDATE TEST '+app.getVersion());
  require('../app/updates.cjs')(()=>win,()=>'demo');
  setTimeout(()=>fail('timeout'),125000).unref();
 }).catch(e=>fail(e.name+' '+String(e.code||'fixture start')));
}
