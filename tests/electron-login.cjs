'use strict';
// ./node_modules/.bin/electron tests/electron-login.cjs
// 일회용 프로필과 합성 로그인만 사용합니다. 배포 파일에는 포함되지 않습니다.
const {app, BrowserWindow} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'wd-electron-'));
app.setPath('userData',profile);
app.setPath('sessionData',profile);
app.on('session-created', session=>session.webRequest.onBeforeRequest(
  {urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const file=path.join(profile,'school-login.json');
const members=['teacher','teacher','admin'].map((role,i)=>({email:'demo'+i+'@school.example',role}));
fs.writeFileSync(file,JSON.stringify({schoolId:'test',domain:'school.example',clientId:'test.apps.googleusercontent.com',members}));
const mod=require('../app/school-login.cjs');
const create=mod.createLogin;
const fileStore=mod.privateFile;
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
mod.privateFile=file=>fileStore(file,storage);
let index=0, calls=0;
mod.createLogin=options=>create({...options,
  storage,
  openExternal:async url=>{
    const q=new URL(url).searchParams;
    calls++;
    await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=demo');
  },
  request:async()=>({id_token:'demo',refresh_token:'demo'}),
  validate:async()=>({email:members[index].email,hd:'school.example',email_verified:true,
    sub:'demo'+index,exp:Math.floor(Date.now()/1000)+3600})
});
app.on('browser-window-created',(_,w)=>{
  w.webContents.on('preload-error',()=>console.error('PRELOAD ERROR'));
  w.webContents.on('console-message',details=>{
    if(details.level==='error'&&!details.message.includes('ERR_BLOCKED_BY_CLIENT')) console.log(details.message.slice(0,120));
  });
});
require('../app/main.cjs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const run=(w,code)=>w.webContents.executeJavaScript(code);
async function waitFor(read,what) {
  for(let i=0;i<120;i++){const result=await read();if(result)return result;await wait(60)}
  throw Error('기다리기 실패 '+what);
}
async function view(mode,previous) {
  const w=await waitFor(async()=>{
    const w=BrowserWindow.getAllWindows().find(x=>x!==previous);
    if(!w||w.webContents.isLoading())return;
    if(await run(w,'window.dashApp?.account?.mode')===mode)return w;
  },mode);
  return w;
}
const click=(w,id)=>run(w,'document.getElementById('+JSON.stringify(id)+').click();true');
const go=async(w,key)=>{await run(w,'location.hash='+JSON.stringify(key));await wait(130)};
const start=async gate=>{
  await waitFor(()=>run(gate,'!document.getElementById("lgbtn").hidden'),'로그인 버튼');
  assert.equal(await run(gate,'localStorage.length'),0);
  await click(gate,'lgbtn');
  const w=await view('school',gate);
  if(await run(w,'document.getElementById("intro").open'))await click(w,'introOK');
  return w;
};
async function roleClick(w,op,target,confirm=true) {
  const selector=JSON.stringify('[data-op="'+op+'"][aria-label^="'+target+' "]');
  await waitFor(()=>run(w,'!!document.querySelector('+selector+')?.offsetWidth'),op);
  await run(w,'document.querySelector('+selector+').click()');
  assert.equal(await run(w,'document.getElementById("roleDialog").open'),true);
  assert.equal(await run(w,'document.getElementById("roleTarget").textContent'),target);
  await click(w,confirm?'roleConfirm':'roleCancel');
  await waitFor(()=>run(w,'!document.getElementById("roleDialog").open'),'권한 확인 창 닫기');
  await wait(90);
}
async function test() {
  const gate=await view('gate');
  const a=await start(gate);
  assert.equal(await run(a,'window.dashApp.account.role'),'teacher');
  assert.equal(await run(a,'document.querySelector("#viewer")===null'),true);
  assert.equal(await run(a,'window.dashApp.account.email'),members[0].email);
  assert.ok(await run(a,'window.dashApp.lock("save",{name:"test",kind:"기타",value:"demo"}).then(r=>!!r.error)'));
  assert.equal(await run(a,'window.dashApp.setupFields()'),null);
  await go(a,'set-accounts');
  assert.equal(await run(a,'location.hash'),'#home');
  assert.ok(await run(a,'window.dashApp.roles("list").then(x=>!!x.error)'));
  assert.ok(await run(a,'window.dashApp.roles("grant","demo0@school.example","teacher").then(x=>!!x.error)'));
  await run(a,'localStorage.setItem("test-marker","first")');
  await run(a,`document.getElementById('memoin').value='합성 업무 메모';document.getElementById('memof').requestSubmit();`);
  assert.ok(await run(a,'localStorage.getItem("work-dash-v2").includes("합성 업무 메모")'));
  await go(a,'more');
  await click(a,'logout');
  index=1;
  const b=await start(await view('gate',a));
  assert.equal(await run(b,'localStorage.getItem("test-marker")'),null);
  await go(b,'more');await click(b,'logout');
  index=2;
  const admin=await start(await view('gate',b));
  assert.ok(await run(admin,`!document.querySelector('#side a[href="#set-accounts"]')`));
  assert.ok(await run(admin,'!!document.getElementById("newbtn").offsetWidth'));
  assert.ok(await run(admin,'!!document.querySelector("#homeX").offsetWidth'));
  await run(admin,'localStorage.setItem("test-marker","original-admin")');
  await go(admin,'info-locks');
  await run(admin,'document.querySelector("#lkn").value="테스트";document.querySelector("#lkv").value="demo-only";document.querySelector("#lockf").requestSubmit()');
  await waitFor(()=>run(admin,'!!document.querySelector("[data-lshow]")'),'관리자 등록');
  assert.equal(await run(admin,'document.querySelector("[data-lv]").textContent'),'●●●●●●');
  await go(admin,'more');
  assert.ok(await run(admin,`!!document.querySelector('#tabs2 a[href="#set-accounts"]').offsetWidth`));
  await go(admin,'set-accounts');
  const {dialog}=require('electron');
  const saveDialog=dialog.showSaveDialog,initialConfig=fs.readFileSync(file,'utf8');
  dialog.showSaveDialog=async()=>({canceled:false,filePath:file});
  try{
   assert.equal(await run(admin,'window.dashApp.saveFile("school-login.json","{}")'),'exists');
   assert.equal(fs.readFileSync(file,'utf8'),initialConfig);
  }finally{dialog.showSaveDialog=saveDialog}
  assert.equal(await run(admin,'window.dashApp.installSchool("install")'),'blocked');
  await click(admin,'sfStart');await click(admin,'sfReady');await click(admin,'sfNext');
  await click(admin,'sfLoad');
  await waitFor(()=>run(admin,'document.getElementById("sfId").value==="test"'),'설치 설정 불러오기');
  assert.equal(await run(admin,'document.getElementById("sfAdmin").value'),members[2].email);
  assert.equal(await run(admin,'document.getElementById("sfStaff").value'),members.slice(0,2).map(m=>m.email).join('\n'));
  await click(admin,'sfClose');
  const other=members[0].email;
  await roleClick(admin,'grant',other,false);
  assert.equal(await run(admin,'document.querySelector("#roleSummary").textContent'),'관리자 1명 · 전체 3명');
  assert.ok(await run(admin,'window.dashApp.roles("revoke","demo2@school.example","admin").then(x=>!!x.error)'));
  await roleClick(admin,'grant',other);
  assert.equal(await run(admin,'document.querySelector("#roleSummary").textContent'),'관리자 2명 · 전체 3명');
  await roleClick(admin,'revoke',other);
  assert.equal(await run(admin,'document.querySelector("#roleSummary").textContent'),'관리자 1명 · 전체 3명');
  await roleClick(admin,'transfer',members[1].email);
  assert.equal(await run(admin,'document.querySelector("#roleList").childElementCount'),0);
  assert.equal(await run(admin,'window.dashApp.setupFields()'),null);
  assert.equal(await run(admin,'document.getElementById("sfAdmin").value'),'');
  assert.equal(await run(admin,'document.body.classList.contains("admin")'),false);
  assert.equal(await run(admin,'localStorage.getItem("test-marker")'),'original-admin');
  assert.ok(await run(admin,'window.dashApp.roles("list").then(x=>!!x.error)'));
  assert.ok(await run(admin,'window.dashApp.lock("save",{name:"test",kind:"기타",value:"demo"}).then(x=>!!x.error)'));
  await go(admin,'more');await click(admin,'logout');
  index=0;
  const a2=await start(await view('gate',admin));
  assert.equal(await run(a2,'localStorage.getItem("test-marker")'),'first');
  await go(a2,'info-locks');
  await run(a2,'document.querySelector("[data-lshow]").click()');
  await waitFor(()=>run(a2,'document.querySelector("[data-lv]").textContent==="demo-only"'),'열람');
  assert.equal(await run(a2,'JSON.stringify(localStorage).includes("demo-only")'),false);
  assert.equal(await run(a2,'document.querySelector("#lockf").offsetWidth'),0);
  await go(a2,'more');await click(a2,'logout');
  index=1;
  const next=await start(await view('gate',a2));
  assert.equal(await run(next,'window.dashApp.account.role'),'admin');
  await go(next,'info-locks');
  assert.ok(await run(next,'!!document.getElementById("lockf").offsetWidth'));
  assert.ok(await run(next,'document.getElementById("locklog").textContent.includes("demo0@school.example")'));
  await go(next,'set-accounts');
  await roleClick(next,'transfer',other);
  await go(next,'more');await click(next,'logout');
  index=0;
  const promoted=await start(await view('gate',next));
  assert.equal(await run(promoted,'window.dashApp.account.role'),'admin');
  assert.equal(await run(promoted,'localStorage.getItem("test-marker")'),'first');
  assert.ok(await run(promoted,'localStorage.getItem("work-dash-v2").includes("합성 업무 메모")'));
  await go(promoted,'more');await click(promoted,'logout');
  index=2;
  const former=await start(await view('gate',promoted));
  assert.equal(await run(former,'window.dashApp.account.role'),'teacher');
  assert.equal(await run(former,'localStorage.getItem("test-marker")'),'original-admin');
  assert.equal(calls,7);
  console.log('PASS Electron · 학교 로그인 7회 · 교사 업무 · 권한 주기와 회수 · 인계 2회 · 계정별 자료 유지 · 잠금 기록');
}
app.whenReady().then(test).then(()=>app.exit(0),e=>{console.error(e.stack);app.exit(1)});
