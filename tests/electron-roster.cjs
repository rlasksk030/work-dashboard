'use strict';
// ./node_modules/.bin/electron tests/electron-roster.cjs
// 일회용 프로필과 합성 로그인만 사용합니다. 배포 파일에는 포함되지 않습니다.
const {app, BrowserWindow} = require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')([]);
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
// 학교 공용 계정과 일반 교원을 분리한 가상 학교. 인터넷 요청은 모두 막혀 있어 실제 구글에는 가지 않는다.
fs.writeFileSync(file,JSON.stringify({schoolId:'test',domain:'school.example',clientId:'test.apps.googleusercontent.com',members,
  sheets:{enabled:true,sharedFolderId:'fixtureFolder0001',sharedDriveManager:'drive@school.example'}}));
const mod=require('../app/school-login.cjs');
const create=mod.createLogin;
const fileStore=mod.privateFile;
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
mod.privateFile=file=>fileStore(file,storage);
const index=2;
mod.createLogin=options=>create({...options,
  storage,
  openExternal:async url=>{
    const q=new URL(url).searchParams;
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

const actual=JSON.parse(fs.readFileSync(file));
const sid='11111111-1111-4111-8111-111111111111';
const server={project:'b'.repeat(20),schoolId:sid,key:'sb_publishable_'+'z'.repeat(24)};
actual.server=server;actual.name='가상초등학교'; for(let i=0;i<5;i++)actual.members.push({role:'teacher',email:'example'+i+'@school.example'});fs.writeFileSync(file,JSON.stringify(actual));
const key=mod.policy(actual).school;
fs.writeFileSync(path.join(profile,'desktop-registration.bin'),JSON.stringify({school:key,clientId:actual.clientId,clientSecret:'fixture-only-12345'}));
const lkp=require('../app/school-lookup.cjs');
const sample={email:members[2].email,sub:'demo2',nonce:'example',proof:'example'};
let fail=false,wrong=false,cancel=false,offline=false,requests=0,confirms=0;
lkp.identify=async io=>{
 assert.equal(io.loginHint,sample.email);
 return wrong?{...sample,sub:'other'}:sample;
};
let packet,roster=members,excluded=0;
lkp.submit=async(io,identity,input)=>{
 requests++;packet=input;assert.equal(input.op,'merge');
 if(fail)throw Error('directory');
 return {registered:input.addresses.length,total:input.addresses.length,withdrawn:0,excluded};
};
require('electron').dialog.showMessageBox=async()=>{confirms++;return {response:cancel?1:0}};
require('../app/school-team.cjs').schoolTeam=async()=>({role:'admin',watch(){},close(){},verify:async()=>{if(offline)throw Error('offline');return 'admin'},
 approved:()=>new Set(members.map(m=>m.email)),manage:async()=>({members:roster}),
 updateRoster:async cfg=>{roster=[...cfg.members.keys()].map(email=>members.find(m=>m.email===email)||{email,role:'pending'})},
 dispatch:async()=>({data:{actor:sid,role:'admin',members:[],events:[],requests:[],answers:[]}}),
 registerRoster:async(items,same,send)=>{assert.ok(same());return send(items,'fixture')}});
const real=globalThis.fetch;
globalThis.fetch=(url,...args)=>{assert.equal(new URL(url).hostname,'127.0.0.1');return real(url,...args)};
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


async function check(){
 const w=await start(await view('gate'));
 const read=()=>JSON.parse(fs.readFileSync(file,'utf8'));
 const open=async()=>{
  await go(w,'more');await go(w,'set-accounts');
  await waitFor(()=>run(w,'document.getElementById("sfId").value==="test"'),'설정');
  await run(w,'document.getElementById("schoolSetup").open=true;true');
 };
 const edit=async value=>run(w,"(()=>{const el=document.getElementById('sfStaff');el.value="+JSON.stringify(value)+";el.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
 const save=async (expected,id='sfApply')=>{
  await click(w,id);
  await waitFor(()=>run(w,'!document.getElementById("sfApply").disabled && document.getElementById("sfStatus").textContent.includes('+JSON.stringify(expected)+')'),expected);
 };
 // 설치 마법사에서 넣은 명단처럼 한 번도 연결하지 않은 명단: 오늘 화면에서 관리자에게 알리고, 누르면 확인 창까지 바로 간다.
 await waitFor(()=>run(w,'!!document.querySelector("#homeX [data-staff-link]:not([hidden])")'),'미연결 명단 안내');
 assert.equal((await run(w,'window.dashApp.setup("fields")')).unlinked,7);
 assert.ok((await run(w,'document.querySelector("#homeX [data-staff-link]").textContent')).includes('7명'));
 cancel=true;const asked=confirms;
 await run(w,'document.querySelector("#homeX [data-link-go]").click();true');
 await waitFor(()=>confirms===asked+1,'안내에서 바로 확인 창');
 await waitFor(()=>run(w,'location.hash==="#set-accounts"&&!document.getElementById("roleEnroll").disabled&&document.activeElement.id==="roleEnroll"'),'관리자 설정으로 이동');
 cancel=false;assert.equal(requests,0);
 assert.equal((await run(w,'window.dashApp.setup("fields")')).unlinked,7,'취소하면 안내 유지');
 await open();
 const original=await run(w,'document.getElementById("sfStaff").value');
 assert.equal(original.split('\n').length,7);
 const eight=original+'\nnew@school.example';
 await edit(eight);
 await wait(750);
 assert.equal(requests,0);assert.equal(read().members.length,8);
 offline=true;await save('인터넷 연결');offline=false;
 cancel=true;await save('취소');cancel=false;
 wrong=true;await save('관리자 본인');wrong=false;
 assert.equal(requests,0);assert.equal(read().members.length,8);
 const prior=confirms;
 await save('등록 완료 · 8명');
 await waitFor(()=>run(w,'document.getElementById("roleList").textContent.includes("new@school.example")'),'관리자 화면에 새 교원 표시');
 assert.equal(confirms,prior+1);assert.equal(requests,1);
 assert.equal((await run(w,'window.dashApp.setup("fields")')).unlinked,0,'연결 뒤 안내 없음');
 await go(w,'home');
 assert.ok(await run(w,'!document.querySelector("[data-staff-link]:not([hidden])")'),'연결 뒤 오늘 화면 안내 숨김');
 await open();
 assert.deepEqual(packet.addresses,eight.split('\n'));
 assert.deepEqual(packet.edits.map(x=>[x.mail,x.adding]),[['new@school.example',true]]);
 assert.equal(packet.doc.members.length,1);assert.equal(read().members.length,9);
 await edit(eight.split('\n').reverse().join('\n').toUpperCase());
 await run(w,'window.confirm=()=>true;true');
 await save('이 PC에 저장');assert.equal(requests,1);
 await edit(eight+'\nnine@school.example');
 fail=true;await save('이 PC에만 저장');fail=false;
 assert.equal(requests,2);assert.equal(read().members.length,10);
 const retry=packet.edits;
 assert.deepEqual(retry.map(x=>[x.mail,x.adding]),[['nine@school.example',true]]);
 assert.equal((await run(w,'window.dashApp.setup("fields")')).pending,true);
 w.webContents.reload();await wait(300);
 await waitFor(()=>!w.webContents.isLoading(),'새로 열기');
 await open();
 await save('등록 완료 · 9명');
 assert.equal(requests,3);assert.equal(packet.addresses.length,9);assert.deepEqual(packet.edits,retry);
 assert.equal((await run(w,'window.dashApp.setup("fields")')).pending,false);
 await edit(eight);await save('등록 완료 · 8명','sfEnroll');
 assert.deepEqual(packet.addresses,eight.split('\n'));
 assert.deepEqual(packet.edits.map(x=>[x.mail,x.adding]),[['nine@school.example',false]]);
 await edit(original);fail=true;await save('이 PC에만 저장');fail=false;
 const removal=packet.edits[0];
 await edit(original+'\nthird@school.example');await save('등록 완료 · 8명');
 assert.deepEqual(packet.edits[0],removal);
 assert.deepEqual(packet.edits.map(x=>[x.mail,x.adding]),[['new@school.example',false],['third@school.example',true]]);
 await click(w,'sfUndo');
 await waitFor(()=>run(w,'!document.getElementById("sfUndo").disabled'),'되돌리기');
 assert.equal((await run(w,'window.dashApp.setup("fields")')).pending,true,'되돌리기 후 연결 변경 보관');
 await save('등록 완료 · 7명');
 assert.deepEqual(packet.edits.map(x=>[x.mail,x.adding]),[['third@school.example',false]]);
 await run(w,'document.getElementById("sfName").value="새 가상초등학교";true');
 await save('등록 완료 · 7명');assert.equal(packet.doc.name,'새 가상초등학교');
 await edit(original+'\nki***@school.example');await save('가려진');
 // @ 자리까지 가려진 명단은 주소를 지어내지 않고, 가려져서 못 넣었다고 알린다.
 const hidden=await run(w,'(()=>{const box=document.getElementById("sfStaff"),was=box.value;fillRoster("이름 아이디\\n가*람 gar***school.example");return [box.value===was,document.getElementById("sfRosterNote").textContent]})()');
 assert.equal(hidden[0],true);assert.match(hidden[1],/가려져 있어요/);
 assert.ok(!packet.addresses.some(x=>x.includes('*')));
 assert.ok(read().members.some(x=>x.email.includes('*')));
 await edit(original);await save('등록 완료 · 7명');
 excluded=1;await save('승인함','sfEnroll');
 const partial=await run(w,'window.dashApp.setup("fields")');
 assert.equal(partial.pending,false);assert.equal(partial.excluded,1);
 excluded=0;await save('등록 완료 · 7명','sfEnroll');
 await edit('');await save('자동 연결 명단이 비어');
 assert.equal(packet.edits.filter(x=>!x.adding).length,7);
 await edit(eight);
 await run(w,'document.getElementById("sfFolder").value="newFolder000001";true');
 await click(w,'sfApply');
 await waitFor(()=>w.isDestroyed(),'연결 설정 변경 뒤 창 전환');
 assert.equal(read().sheets.sharedFolderId,'newFolder000001');
 assert.equal(packet.doc.sheets.sharedFolderId,'newFolder000001');
 assert.deepEqual(packet.addresses,eight.split('\n'));
 console.log('PASS 되돌리기 후 설정 저장, 학교명, 가려진 주소, 공유 폴더와 명단 동시 변경');
 console.log('PASS 명단 저장 → 7+1, 취소·다른 계정 차단, 정렬만 변경, 실패 후 새로 열고 재시도, 기존 교원 유지');
}
app.on('window-all-closed',()=>{});
app.whenReady().then(check).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1)});
