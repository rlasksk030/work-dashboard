'use strict';
// 학교 설정이 프로그램 안에 남는지 실제 본체로 확인합니다. 일회용 프로필과 가상 학교(school.example)만 씁니다.
// 설정이 없는 PC에서 시작 → 적다 만 칸 보관 → 이 PC에 저장 → 로그인 화면 → 로그인 없이 돌아와도 칸에 그대로.
const {app,BrowserWindow}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')([]);
const path=require('node:path'),fs=require('node:fs');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'wd-keep-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',session=>session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const mod=require('../app/school-login.cjs');
const create=mod.createLogin,fileStore=mod.privateFile;
// 검사에서는 운영체제 암호화 대신 표시만 붙인다. 실제 프로그램은 Windows 사용자별 암호화를 쓴다.
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from('enc:'+s),decryptString:b=>b.toString().replace(/^enc:/,'')};
mod.privateFile=file=>fileStore(file,storage);
mod.createLogin=options=>create({...options,storage});
const errors=[];
app.on('browser-window-created',(_,w)=>w.webContents.on('console-message',d=>{
  if(d.level==='error'&&!/ERR_BLOCKED_BY_CLIENT|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,160))}));
let lookupCalls=0;
require('../app/school-lookup.cjs').find=async()=>{lookupCalls++;throw Error('unlisted')};
require('../app/main.cjs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const run=(w,code)=>w.webContents.executeJavaScript(code);
async function waitFor(read,what){for(let i=0;i<150;i++){const r=await read();if(r)return r;await wait(60)}throw Error('기다리기 실패 '+what)}
const view=(mode,previous)=>waitFor(async()=>{
  const w=BrowserWindow.getAllWindows().find(x=>x!==previous&&!x.isDestroyed());
  if(!w||w.webContents.isLoading())return;
  if(await run(w,'window.dashApp?.account?.mode').catch(()=>'')===mode)return w;
},mode);
const text=(w,id)=>run(w,'document.getElementById('+JSON.stringify(id)+').textContent');
const val=(w,id)=>run(w,'document.getElementById('+JSON.stringify(id)+').value');
const open=async w=>{
  await run(w,'(()=>{const d=document.getElementById("intro");if(d?.open)d.close();window.confirm=()=>true;location.hash="more";document.getElementById("schoolSetup").open=true;return true})()');
  await wait(150);
};
const kept=()=>path.join(profile,'school-setup.bin'),draft=()=>path.join(profile,'school-setup-draft.bin');
async function test(){
  let w=await view('local');
  await waitFor(()=>run(w,'!!document.querySelector("#homeX [data-staff-login]")'),'첫 화면 교직원 로그인');
  await run(w,'document.querySelector("#homeX [data-staff-login]").click();true');
  await waitFor(()=>run(w,'document.querySelector("#homeX [data-staff-note]").textContent.includes("자동 연결 명단")'),'미등록 계정 안내');
  assert.equal(lookupCalls,1);
  await open(w);
  await waitFor(()=>text(w,'sfKeep').then(t=>t.includes('아직 학교 설정이 없어요')),'설정 없음 안내');
  assert.equal(await run(w,'document.getElementById("sfImport").hidden||document.getElementById("sfToLogin").hidden'),false);
  // 1. 적다 만 칸: 저장하지 않고 창을 다시 열어도 남는다.
  await run(w,`(()=>{const set=(id,v)=>{const el=document.getElementById(id);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))};
    set('sfName','예시초등학교');set('sfStaff','teacher@school.example\\nki***@school.example');return true})()`);
  await waitFor(()=>fs.existsSync(draft()),'적다 만 칸 보관');
  assert.ok(!fs.readFileSync(draft(),'utf8').includes('teacher@school.example')||fs.readFileSync(draft(),'utf8').startsWith('enc:'));
  w.webContents.reload();await wait(300);
  await waitFor(async()=>!w.webContents.isLoading()&&await val(w,'sfName').catch(()=>'')==='예시초등학교','다시 연 뒤 적다 만 칸');
  await open(w);
  assert.equal(await val(w,'sfStaff'),'teacher@school.example\nki***@school.example');
  assert.ok((await text(w,'sfKeep')).includes('적어 둔 내용도 다시 불러왔어요'));
  // 2. 이 PC에 저장: 프로그램 안에 보관하고 로그인 화면으로 넘어간다.
  await run(w,`(()=>{const set=(id,v)=>{document.getElementById(id).value=v};
    set('sfId','example_school');set('sfDomain','school.example');set('sfClient','fixture-client.apps.googleusercontent.com');
    set('sfAdmin','admin@school.example');document.getElementById('sfApply').click();return true})()`);
  const gate=await view('gate',w);
  assert.equal(fs.existsSync(kept()),true);assert.equal(fs.existsSync(draft()),false);
  assert.equal(fs.existsSync(path.join(profile,'school-login.json')),false);
  assert.ok((await text(gate,'lgstatus')).includes('학교 설정을 이 PC에 저장했어요'));
  // 3. 아직 로그인할 수 없어도 이 PC 자료와 설정 화면으로 돌아갈 수 있다.
  assert.equal(await run(gate,'!document.getElementById("lglocal").hidden'),true);
  await run(gate,'document.getElementById("lglocal").click();true');
  w=await view('local',gate);
  await open(w);
  // 4. 저장한 학교 설정과 명단(가려진 주소 포함)이 칸에 그대로 보인다.
  await waitFor(()=>val(w,'sfName').then(v=>v==='예시초등학교'),'저장된 설정 채움');
  assert.equal(await val(w,'sfStaff'),'teacher@school.example\nki***@school.example');
  assert.equal(await val(w,'sfAdmin'),'admin@school.example');
  assert.ok((await text(w,'sfKeep')).includes('이 프로그램 안에 보관하고 있어요'));
  assert.equal(await run(w,'!document.getElementById("sfToLogin").hidden'),true);
  // 5. 명단을 고쳐 다시 저장하면 바로 앞 설정을 되돌릴 수 있다. 아직 로그인 전이라 화면은 그대로다.
  await run(w,`(()=>{document.getElementById('sfStaff').value='teacher@school.example\\nnew@school.example';document.getElementById('sfApply').click();return true})()`);
  await waitFor(()=>text(w,'sfStatus').then(t=>t.includes('이 PC에 저장했어요')),'명단 고쳐 저장');
  assert.deepEqual((await run(w,'window.dashApp.setup("fields")')).fields.sfStaff.split('\n'),['teacher@school.example','new@school.example']);
  await waitFor(()=>run(w,'!document.getElementById("sfUndo").hidden'),'되돌리기 단추');
  await run(w,'document.getElementById("sfUndo").click();true');
  await waitFor(()=>val(w,'sfStaff').then(v=>v.includes('ki***@school.example')),'되돌리기');
  // 6. 학교 계정으로 로그인 화면으로 다시 갈 수 있다.
  await run(w,'document.getElementById("sfToLogin").click();true');
  const again=await view('gate',w);
  assert.equal(await run(again,'!document.getElementById("lgbtn").hidden||!document.getElementById("lgcancel").hidden'),true);
  assert.deepEqual(errors,[]);
  console.log('PASS keep · 적다 만 칸 보관 · 프로그램 안에 저장 · 로그인 없이 돌아오기 · 되돌리기');
}
app.on('window-all-closed',()=>{});
app.whenReady().then(()=>test()).then(()=>app.exit(0)).catch(err=>{console.error(err,errors);app.exit(1)});
