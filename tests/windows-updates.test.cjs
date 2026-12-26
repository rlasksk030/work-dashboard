'use strict';
// 실제 설치판의 업데이트 처리에 가상 업데이터와 매번 다른 임시 저장소를 연결한다.
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function harness(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wd-update-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const auto=new EventEmitter(),app=new EventEmitter(),w=new EventEmitter(),handlers={};
 const h={auto,w,handlers,dir,installs:[],downloads:0,prompts:0,choice:0,scope:'demo',
  data:{events:['시작'],ui:{fontScale:100,sheetFolders:{recent:['local-test']}},locks:['예시'],lockLog:['예시']},timers:[]};
 Object.assign(app,{isPackaged:true,getPath:()=>dir,getVersion:()=>'0.1.1'});
 Object.assign(w,{isDestroyed:()=>false,webContents:{send:(_,s)=>{h.last=s},executeJavaScript:async()=>JSON.stringify(h.data)}});
 const electron={app,ipcMain:{handle:(op,fn)=>handlers[op]=fn},dialog:{
  showMessageBox:async(win,opts)=>{h.box=opts;if(opts.type==='info')h.prompts++;return {response:h.choice}}
 }};
 const fakeFS={...fs.promises,writeFile:async(...a)=>{
  if(h.failWrite)throw Error('full');
  await fs.promises.writeFile(...a);
 },readFile:async(...a)=>h.badCopy?'invalid':fs.promises.readFile(...a)};
 auto.downloadUpdate=async()=>{
  h.downloads++;
  if(h.offline){auto.emit('error',Error('offline'));throw Error('offline')}
  auto.emit('download-progress',{percent:49.5});
 };
 auto.quitAndInstall=(silent,open)=>{h.installs.push([silent,open])};
 h.available=()=>auto.listeners('update-available')[0]({version:'0.2.7'});
 auto.checkForUpdates=()=>h.available();
 const mod={};
 require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../app/updates.cjs'),'utf8'),{
  module:mod,require:n=>n==='electron'?electron:n==='electron-updater'?{autoUpdater:auto}:n==='node:fs/promises'?fakeFS:require(n),
  clearTimeout,setImmediate,setTimeout:(fn,ms)=>{if(ms===8000)return setTimeout(fn,ms);h.timers.push(ms);return {unref(){}}},
  setInterval:(_,ms)=>{h.timers.push(ms);return {unref(){}}}
 });
 mod.exports(()=>w,()=>h.scope);
 h.check=()=>handlers['update:check']({sender:w.webContents});
 h.close=()=>{let blocked=false;w.emit('close',{preventDefault:()=>blocked=true});return blocked};
 return h;
}
test('켜고 5초, 이후 4시간. 확인 중 중복 입력과 다른 창의 호출 차단',async t=>{
 const h=harness(t);
 assert.deepEqual(h.timers,[5000,14400000]);
 assert.throws(()=>h.handlers['update:check']({sender:{}}));
 let finish;h.auto.checkForUpdates=()=>new Promise(resolve=>{finish=resolve});
 const first=h.check();assert.equal((await h.check()).phase,'checking');
 finish();await first;
});
test('다운로드 실패 뒤 같은 버전 재시도와 설치 중 중복 방지',async t=>{
 const h=harness(t);h.offline=true;
 assert.equal((await h.check()).phase,'error');
 assert.equal(h.installs.length,0);h.offline=false;
 await Promise.all([h.check(),h.check()]);
 assert.equal(h.downloads,2);assert.equal(h.prompts,2);
 assert.deepEqual(h.installs,[[true,true]]);
});
test('로그인 전에는 자료 사본을 만들지 않으며, 만든 것처럼 알리지 않는다',async t=>{
 const h=harness(t);h.scope=null;await h.check();
 assert.match(h.box.detail,/사본은 새로 만들지 않아요/);assert.equal(fs.existsSync(path.join(h.dir,'update-backup')),false);
 const g=harness(t);await g.check();assert.doesNotMatch(g.box.detail,/새로 만들지 않아요/);
});
test('쓰기 실패와 재열람 불일치 모두 설치 보류, 복구한 뒤 재시도',async t=>{
 const h=harness(t);
 assert.equal(h.auto.autoInstallOnAppQuit,false);
 h.failWrite=true;await h.check();
 assert.equal(h.last.phase,'error');h.failWrite=false;h.badCopy=true;
 await h.check();assert.equal(h.last.phase,'error');assert.deepEqual(h.installs,[]);
 h.badCopy=false;await wait(10);await h.check();
 assert.deepEqual(h.installs,[[true,true]]);
});
test('나중에를 선택한 뒤 새로 적은 자료까지 보존하고 닫는 중 설치 한 번만 실행',async t=>{
 const h=harness(t);h.choice=1;await h.check();
 assert.equal(h.last.phase,'ready-on-quit');assert.deepEqual(h.installs,[]);
 await wait(10);h.data.events.push('퇴근 전');assert.ok(h.close());assert.ok(h.close());
 for(let i=0;i<80&&!h.installs.length;i++)await wait(10);
 assert.deepEqual(h.installs,[[true,false]]);assert.equal(h.close(),false);
 const root=path.join(h.dir,'update-backup',h.scope);
 const names=fs.readdirSync(root).sort();assert.equal(names.length,2);
 const saved=JSON.parse(fs.readFileSync(path.join(root,names[1]),'utf8'));
 assert.deepEqual(JSON.parse(saved['work-dash-v2']),{events:['시작','퇴근 전'],ui:{fontScale:100}});
});
test('종료 직전 저장 실패 시 강제 설치하지 않고 창 유지',async t=>{
 const h=harness(t);h.choice=1;await h.check();h.failWrite=true;
 assert.ok(h.close());
 for(let i=0;i<80&&h.last.phase!=='error';i++)await wait(10);
 assert.equal(h.last.phase,'error');assert.deepEqual(h.installs,[]);assert.equal(h.close(),false);
});
test('다운로드를 마친 뒤 지금 설치를 누르면 다시 받지 않음',async t=>{
 const h=harness(t);h.choice=1;await h.check();await wait(10);
 await h.check();assert.equal(h.downloads,1);assert.deepEqual(h.installs,[[true,true]]);
});

test('진행률은 실제 다운로드를 따르고 백업과 설치를 구분한다',async t=>{
 const h=harness(t),steps=[];
 h.w.webContents.send=(_,s)=>steps.push(s);
 h.auto.downloadUpdate=async()=>{
  h.auto.emit('download-progress',{total:5000,transferred:1200});
  h.auto.emit('download-progress',{percent:52.7});
 };
 await h.check();
 assert.deepEqual(steps.filter(x=>x.phase==='downloading').map(x=>x.percent),[null,24,52]);
 assert.deepEqual(steps.slice(-2).map(x=>x.phase),['backing-up','installing']);
});
