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
let index=0, calls=0;
mod.createLogin=options=>create({...options,
  storage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},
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
  w.webContents.on('console-message',(_,details)=>{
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
  return view('school',gate);
};
async function test() {
  const gate=await view('gate');
  const a=await start(gate);
  assert.equal(await run(a,'window.dashApp.account.role'),'teacher');
  assert.equal(await run(a,'document.querySelector("#viewer")===null'),true);
  assert.equal(await run(a,'window.dashApp.account.email'),members[0].email);
  assert.ok(await run(a,'window.dashApp.lock("save",{name:"test",kind:"기타",value:"demo"}).then(r=>!!r.error)'));
  await run(a,'localStorage.setItem("test-marker","first")');
  await go(a,'more');
  await click(a,'logout');
  index=1;
  const b=await start(await view('gate',a));
  assert.equal(await run(b,'localStorage.getItem("test-marker")'),null);
  await go(b,'more');await click(b,'logout');
  index=2;
  const admin=await start(await view('gate',b));
  assert.ok(await run(admin,'!!document.getElementById("adminLogout").offsetWidth'));
  await go(admin,'info-locks');
  await run(admin,'document.querySelector("#lkn").value="테스트";document.querySelector("#lkv").value="demo-only";document.querySelector("#lockf").requestSubmit()');
  await waitFor(()=>run(admin,'!!document.querySelector("[data-lshow]")'),'관리자 등록');
  assert.equal(await run(admin,'document.querySelector("[data-lv]").textContent'),'●●●●●●');
  await go(admin,'set-accounts');await click(admin,'adminLogout');
  index=0;
  const a2=await start(await view('gate',admin));
  assert.equal(await run(a2,'localStorage.getItem("test-marker")'),'first');
  await go(a2,'info-locks');
  await run(a2,'document.querySelector("[data-lshow]").click()');
  await waitFor(()=>run(a2,'document.querySelector("[data-lv]").textContent==="demo-only"'),'열람');
  assert.equal(await run(a2,'JSON.stringify(localStorage).includes("demo-only")'),false);
  assert.equal(await run(a2,'document.querySelector("#lockf").offsetWidth'),0);
  assert.equal(calls,4);
  console.log('PASS Electron · 학교 로그인 4회 · 계정 분리 · 로그아웃 · 관리자 등록 · 가림과 열람');
}
app.whenReady().then(test).then(()=>app.exit(0),e=>{console.error(e.message);app.exit(1)});
