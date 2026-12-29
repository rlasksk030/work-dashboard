'use strict';
// 학교 설정이 프로그램 안에 남는지 실제 본체로 확인합니다. 일회용 프로필과 가상 학교(school.example)만 씁니다.
// 첫 PC와 로그인 없이 돌아온 화면은 명단 비공개. 관리자 본인만 초안·저장·복구 가능.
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
let login,who='admin';
mod.createLogin=options=>login=create({...options,storage,
  openExternal:async url=>{
    const q=new URL(url).searchParams;
    await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=demo');
  },
  request:async()=>({id_token:'demo',refresh_token:'demo'}),
  validate:async()=>({email:who+'@school.example',hd:'school.example',email_verified:true,
    sub:who,exp:Math.floor(Date.now()/1000)+3600})
});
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
async function show(w,hash){
 await run(w,'document.getElementById("intro")?.close();window.confirm=()=>true;location.hash='+JSON.stringify(hash)+';true');
 await wait(180);
}
async function captureSettings(w,name){
 if(!process.env.WD_SHOTS)return;
 const shot=await w.webContents.capturePage();
 fs.writeFileSync(path.join(process.env.WD_SHOTS,'settings-'+name+'.png'),shot.resize({width:1260}).toPNG());
}
async function hidden(w){
 await show(w,'more');
 await captureSettings(w,await run(w,'window.dashApp.account.mode==="school"?"teacher":"local"'));
 assert.ok(await run(w,'document.getElementById("adminEntry").hidden && !document.getElementById("adminEntry").getClientRects().length'));
 assert.equal(await run(w,`document.querySelectorAll('#tabs2 a[href="#set-accounts"], #tiles a[href="#set-accounts"]').length`),0);
 assert.equal(await run(w,`document.querySelector('#schoolSetup').hidden && !document.querySelector('#schoolSetup').getClientRects().length && !document.querySelector('#sfStaff').value`),true);
 assert.doesNotMatch(await run(w,'document.body.innerText'),/학교 담당자용 초기 설정|관리자 설정|최초 관리자 이메일|권한 주기·회수/);
 for(const op of ['fields','apply','draft','restore','import','enroll','enrollSaved']){
  assert.equal((await run(w,'window.dashApp.setup('+JSON.stringify(op)+',{})')).error,'denied',op);
 }
 await show(w,'set-accounts');assert.equal(await run(w,'location.hash'),'#home');
}
const open=async w=>{
 await show(w,'set-accounts');
 await run(w,'document.getElementById("schoolSetup").open=true;true');
 await waitFor(()=>run(w,'!!document.getElementById("sfName").offsetWidth'),'관리자 설정 표시');
};
const kept=()=>path.join(profile,'school-setup.bin'),draft=()=>path.join(profile,'school-setup-draft.bin');
async function test(){
  let w=await view('local');
  // 학교에 연결하지 않은 PC는 처음에 로그인 카드부터 보인다. 뒤의 화면은 누를 수 없다.
  await waitFor(()=>run(w,'!document.getElementById("loginx").hidden&&document.activeElement.id==="lgbtn"'),'처음 켜면 로그인 카드');
  assert.equal(await run(w,'document.querySelector(".shell").inert&&document.getElementById("lgbtn").textContent'),'교직원 로그인 · 본인 AIEP 계정');
  assert.equal(await run(w,'document.getElementById("lglocal").offsetWidth>0&&document.getElementById("lglocal").textContent'),'로그인 없이 이 PC 자료만 쓰기');
  await run(w,'document.getElementById("lgbtn").click();true');
  await waitFor(()=>run(w,'document.getElementById("lgstatus").textContent.includes("자동 연결 명단")'),'카드에서 미등록 계정 안내');
  assert.equal(lookupCalls,1);
  // 로그인 없이 쓰기를 고르면 카드를 닫고 이 PC에서는 다시 묻지 않는다. 오늘 화면의 로그인 줄은 그대로 남는다.
  await run(w,'document.getElementById("lglocal").click();true');
  assert.equal(await run(w,'document.getElementById("loginx").hidden&&!document.querySelector(".shell").inert&&localStorage.getItem("work-dash-entry-v1")'),'1');
  await waitFor(()=>run(w,'!!document.querySelector("#homeX [data-staff-login]")'),'첫 화면 교직원 로그인');
  // 처음 쓰는 PC의 오늘 화면에는 할 일 세 가지가 한 줄로 보인다: 학교 로그인 → 내 이름 확인 → 주간업무 보기.
  assert.deepEqual(await run(w,'[...document.querySelectorAll("#homeX .startGuide li")].map(l=>[l.querySelector("span").textContent,l.dataset.done,(l.querySelector("button,a")||{}).textContent||""])'),
   [['학교 로그인','false','교직원 로그인 · 본인 AIEP 계정'],['내 이름 확인','false','내 이름 등록'],['주간업무 보기','false','주간업무 열기']]);
  await run(w,'document.querySelector("#homeX [data-guide-name]").click();true');
  await waitFor(()=>run(w,'!!document.getElementById("weekSetInput")'),'안내에서 내 이름 등록 열기');
  await run(w,'document.getElementById("weekSetInput").closest("dialog,form,.modal")?.querySelector("[data-close],.x,button[value=cancel]")?.click();true');
  await run(w,'document.querySelector("#homeX [data-staff-login]").click();true');
  await waitFor(()=>run(w,'document.querySelector("#homeX [data-staff-note]").textContent.includes("자동 연결 명단")'),'미등록 계정 안내');
  assert.equal(lookupCalls,2);
  console.log('PASS 처음 켜면 로그인 카드부터, 로그인 없이 쓰기를 고르면 다시 묻지 않음');
  await hidden(w);
  // 설치 마법사로 학교 설정을 마친 기존 관리자 PC를 가상으로 준비한다.
  login.setup.apply({name:'처음학교',schoolId:'example_school',domain:'school.example',clientId:'fixture-client.apps.googleusercontent.com',
   members:[{email:'admin@school.example',role:'admin'},{email:'teacher@school.example',role:'teacher'}]},null);
  await show(w,'more');await run(w,'document.getElementById("sfToLogin").click();true');
  const gate=await view('gate',w);
  await waitFor(()=>run(gate,'!document.getElementById("lgbtn").hidden'),'관리자 로그인');
  await run(gate,'document.getElementById("lgbtn").click();true');
  w=await view('school',gate);
  // 로그인한 뒤에는 첫 걸음이 ‘완료’로 바뀌고, 닫기를 누르면 다시 보이지 않는다.
  await show(w,'home');await waitFor(()=>run(w,'!!document.querySelector("#homeX .startGuide")'),'로그인 뒤 시작 안내');
  assert.deepEqual(await run(w,'[...document.querySelectorAll("#homeX .startGuide li")].map(l=>l.dataset.done)'),['true','false','false']);
  await run(w,'document.querySelector("#homeX [data-guide-off]").click();true');
  assert.equal(await run(w,'document.querySelector("#homeX .startGuide")===null&&JSON.parse(localStorage.getItem("work-dash-v2")).ui.guideOff'),true);
  await show(w,'more');
  assert.ok(await run(w,`!!document.getElementById("adminEntry").offsetWidth && !document.querySelector('#tabs2 a[href="#set-accounts"]')`));
  await captureSettings(w,'admin');await open(w);
  await waitFor(()=>val(w,'sfName').then(v=>v==='처음학교'),'관리자 설정 채움');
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
  // 관리자만 설정을 저장한다.
  await run(w,'document.getElementById("sfApply").click();true');
  await waitFor(()=>text(w,'sfStatus').then(t=>t.includes('이 PC에 저장했어요')),'관리자 저장');
  assert.equal(fs.existsSync(kept()),true);assert.equal(fs.existsSync(draft()),false);
  assert.equal(fs.existsSync(path.join(profile,'school-login.json')),false);
  assert.equal(await val(w,'sfAdmin'),'admin@school.example');
  await waitFor(()=>run(w,'!document.getElementById("sfApply").disabled'),'저장 완료');
  // 관리자가 명단을 다시 저장하고 앞 설정으로 되돌린다.
  await run(w,`(()=>{document.getElementById('sfStaff').value='teacher@school.example\\nnew@school.example';document.getElementById('sfApply').click();return true})()`);
  await waitFor(()=>text(w,'sfStatus').then(t=>t.includes('이 PC에 저장했어요')),'명단 고쳐 저장');
  assert.deepEqual((await run(w,'window.dashApp.setup("fields")')).fields.sfStaff.split('\n'),['teacher@school.example','new@school.example']);
  await waitFor(()=>run(w,'!document.getElementById("sfUndo").hidden'),'되돌리기 단추');
  await run(w,'document.getElementById("sfUndo").click();true');
  await waitFor(()=>val(w,'sfStaff').then(v=>v.includes('ki***@school.example')),'되돌리기');
  const saved=fs.readFileSync(kept());
  await show(w,'more');await run(w,'document.getElementById("logout").click();true');
  const out=await view('gate',w);
  await run(out,'document.getElementById("lglocal").click();true');
  const local=await view('local',out);await hidden(local);
  assert.deepEqual(fs.readFileSync(kept()),saved);
  who='teacher';await show(local,'more');
  await run(local,'document.getElementById("sfToLogin").click();true');
  const again=await view('gate',local);
  await waitFor(()=>run(again,'!document.getElementById("lgbtn").hidden'),'교직원 로그인');
  await run(again,'document.getElementById("lgbtn").click();true');
  const teacher=await view('school',again);
  assert.equal(await run(teacher,'window.dashApp.account.role'),'teacher');
  await hidden(teacher);
  assert.deepEqual(errors,[]);
  console.log('PASS keep · 적다 만 칸 보관 · 프로그램 안에 저장 · 되돌리기 · 로그인 전과 관리자 PC의 일반 계정 명단 차단');
}
app.on('window-all-closed',()=>{});
app.whenReady().then(()=>test()).then(()=>app.exit(0)).catch(err=>{console.error(err,errors);app.exit(1)});
