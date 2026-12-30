'use strict';
// ./node_modules/.bin/electron tests/electron-login.cjs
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
// 학교 공용 계정이 지정된 학교(관리자 인계 뒤에도 시트가 막히지 않는지 본다). 인터넷 요청은 모두 막혀 있어 실제 구글에는 가지 않는다.
fs.writeFileSync(file,JSON.stringify({schoolId:'test',domain:'school.example',clientId:'test.apps.googleusercontent.com',members,
  sheets:{enabled:true,sharedFolderId:'fixtureFolder0001',sharedDriveManager:'drive@school.example'}}));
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
  // 창 안 구글 화면의 로그인(계정별 저장 공간의 쿠키)은 로그아웃해도 남는다. ‘이 PC의 내 업무 자료 지우기’로 나갈 때만 지운다.
  const {session}=require('electron');
  const spaceOf=(w,i)=>{
    const hash=x=>require('node:crypto').createHash('sha256').update(JSON.stringify(x)).digest('base64url');
    const id=hash([hash(['test','school.example']),'demo'+i]);
    assert.equal(w.webContents.session,session.fromPartition('persist:school-'+id+'-'+members[i].role),'계정 저장 공간 이름');
    return session.fromPartition('persist:school-sheets-'+id+'-'+members[i].role);
  };
  const mark=space=>space.cookies.set({url:'https://docs.google.com',name:'wd_keep',value:'1',secure:true,expirationDate:Math.floor(Date.now()/1000)+86400});
  const marked=async space=>(await space.cookies.get({name:'wd_keep'})).length;
  const spaceA=spaceOf(a,0);
  await mark(spaceA);assert.equal(await marked(spaceA),1);
  // 저장해 둔 통합 로그인 아이디(계정별 파일)도 로그아웃으로는 남고, 자료를 지우며 나갈 때만 지운다.
  const keptFile=i=>{
    const hash=x=>require('node:crypto').createHash('sha256').update(JSON.stringify(x)).digest('base64url');
    const name='persist:school-sheets-'+hash([hash(['test','school.example']),'demo'+i])+'-'+members[i].role;
    return path.join(profile,'sso-login-'+require('node:crypto').createHash('sha256').update(name).digest('hex').slice(0,24)+'.bin');
  };
  // 통합 로그인 화면이 아닐 때는 저장을 받지 않는다(본체 연결 확인). 지우기는 화면이 닫혀 있어도 된다.
  assert.ok((await run(a,'window.dashApp.embed("loginSave",{user:"teacher01",secret:"fixture-pass",go:true})')).error);
  assert.equal(fs.existsSync(keptFile(0)),false);
  fs.writeFileSync(keptFile(0),'fixture');
  await go(a,'more');
  assert.equal(await run(a,'document.getElementById("staffAddress").textContent'),members[0].email);
  assert.ok(await run(a,'document.getElementById("switchStaff").offsetWidth>0'));
  await run(a,'window.confirm=()=>false;true');
  await click(a,'switchStaff');
  assert.equal(await run(a,'window.dashApp.account.email'),members[0].email);
  await run(a,'window.confirm=()=>true;true');
  index=1;
  await click(a,'switchStaff');
  const b=await view('school',a);
  assert.equal(await run(b,'window.dashApp.account.email'),members[1].email);
  if(await run(b,'document.getElementById("intro").open'))await click(b,'introOK');
  assert.equal(await run(b,'localStorage.getItem("test-marker")'),null);
  await wait(300);
  assert.equal(await marked(spaceA),1,'로그아웃해도 창 안 구글 로그인은 남는다');
  assert.equal(fs.existsSync(keptFile(0)),true,'로그아웃해도 저장한 통합 로그인 아이디는 남는다');
  // 다른 계정의 저장 공간은 따로다. 그 계정이 자료를 지우며 나가면 그 계정의 구글 로그인만 지운다.
  const spaceB=spaceOf(b,1);
  assert.notEqual(spaceB,spaceA);assert.equal(await marked(spaceB),0);
  await mark(spaceB);
  fs.writeFileSync(keptFile(1),'fixture');
  await go(b,'more');
  // 창이 곧 닫히므로 답을 기다리지 않는다.
  await run(b,'window.dashApp.logout(true);true');
  await waitFor(async()=>await marked(spaceB)===0,'자료를 지우며 나가면 그 계정의 구글 로그인도 지움');
  assert.equal(await marked(spaceA),1);
  assert.deepEqual([fs.existsSync(keptFile(1)),fs.existsSync(keptFile(0))],[false,true],'자료를 지우며 나간 계정의 것만 지운다');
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
  assert.ok(await run(admin,`!document.querySelector('#tabs2 a[href="#set-accounts"]')&&!!document.getElementById('adminEntry').offsetWidth`));
  await run(admin,'document.getElementById("adminEntry").click();true');
  await waitFor(()=>run(admin,'location.hash==="#set-accounts"'),'상단 관리자 설정');
  const {dialog}=require('electron');
  const saveDialog=dialog.showSaveDialog,initialConfig=fs.readFileSync(file,'utf8');
  dialog.showSaveDialog=async()=>({canceled:false,filePath:file});
  try{
   assert.equal(await run(admin,'window.dashApp.saveFile("school-login.json","{}")'),'exists');
   assert.equal(fs.readFileSync(file,'utf8'),initialConfig);
  }finally{dialog.showSaveDialog=saveDialog}
  // 저장된 학교 설정은 누르지 않아도 칸에 채워져 있다.
  await waitFor(()=>run(admin,'document.getElementById("sfId").value==="test"'),'저장된 설정 자동 채움');
  assert.equal(await run(admin,'document.getElementById("sfId").readOnly&&document.getElementById("sfAdmin").readOnly'),true);
  // 명단에 한 명을 더해 '이 PC에 저장'을 누르면 실제 설정에 바로 들어가고, 다시 읽어도 그대로다.
  await run(admin,`window.confirm=()=>true;document.getElementById('sfName').value='예시초등학교';
    const box=document.getElementById('sfStaff');box.value+='\\nnew@school.example';box.dispatchEvent(new Event('input',{bubbles:true}));true`);
  await waitFor(()=>fs.existsSync(path.join(profile,'school-setup-draft.bin')),'적다 만 칸 보관');
  await click(admin,'sfApply');
  await waitFor(()=>run(admin,'document.getElementById("sfStatus").textContent.includes("이 PC에 저장했어요")'),'학교 설정 저장');
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).members.length,4);
  assert.equal(fs.existsSync(path.join(profile,'school-setup-draft.bin')),false);
  assert.equal((await run(admin,'window.dashApp.setup("fields")')).fields.sfStaff.split('\n').length,3);
  assert.equal(await run(admin,'document.getElementById("sfStaff").value.split("\\n").length'),3);
  // 관리자가 아닌 주소를 관리자로 바꾸거나 학교 식별자를 바꾸는 요청은 본체가 받지 않는다.
  const tryApply=change=>run(admin,'window.dashApp.setup("apply",'+JSON.stringify(change)+').then(r=>r.error||"ok")');
  const now=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(await tryApply({...now,schoolId:'other'}),'school');
  assert.equal(await tryApply({...now,members:now.members.map(m=>({...m,role:m.email===members[0].email?'admin':'teacher'}))}),'admin');
  assert.equal(await tryApply({...now,clientSecret:'fixture-secret-000000'}),'shape');
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).members.length,4);
  // 바로 앞 설정으로 되돌린다.
  await waitFor(()=>run(admin,'!document.getElementById("sfUndo").hidden'),'되돌리기 단추');
  await click(admin,'sfUndo');
  await waitFor(()=>run(admin,'document.getElementById("sfStatus").textContent.includes("되돌렸어요")'),'설정 되돌리기');
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')).members,members);
  // 학교 기본 자료: 실제 본체로 넣고, 목록에 보이고, 열어서 같은 내용을 받는다.
  assert.deepEqual(await run(admin,`window.dashApp.docs('save',{slot:'accounts',name:'계정 안내.png',bytes:new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]),text:'',confirmed:true})`),{ok:true});
  assert.equal((await run(admin,`window.dashApp.docs('list')`)).slots.find(s=>s.slot==='accounts').file.name,'계정 안내.png');
  assert.equal(await run(admin,`window.dashApp.docs('open',{slot:'accounts'}).then(r=>r.bytes.length+':'+r.type)`),'11:image/png');
  await click(admin,'sfLoad');
  await waitFor(()=>run(admin,'document.getElementById("sfLoadNote").textContent.includes("불러왔어요")'),'설치 설정 불러오기');
  assert.equal(await run(admin,'document.getElementById("sfAdmin").value'),members[2].email);
  assert.equal(await run(admin,'document.getElementById("sfStaff").value'),members.slice(0,2).map(m=>m.email).join('\n'));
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
  // 권한을 넘긴 사람은 그 자리에서 교사로 시트를 계속 쓴다(계정 오류가 나지 않고, 공용 계정 관리 자리는 아니다).
  const handed=await run(admin,'window.dashApp.sheets("status")');
  assert.equal(handed.error,undefined,JSON.stringify(handed));assert.equal(handed.managerMode,false);assert.equal(handed.schoolOnly,true);
  await go(admin,'more');await click(admin,'logout');
  index=0;
  const a2=await start(await view('gate',admin));
  assert.equal(await run(a2,'localStorage.getItem("test-marker")'),'first');
  await go(a2,'info-locks');
  await run(a2,'document.querySelector("[data-lshow]").click()');
  await waitFor(()=>run(a2,'document.querySelector("[data-lv]").textContent==="demo-only"'),'열람');
  assert.equal(await run(a2,'JSON.stringify(localStorage).includes("demo-only")'),false);
  assert.equal(await run(a2,'document.querySelector("#lockf").offsetWidth'),0);
  // 골라 둔 보기는 로그아웃했다가 같은 사람이 다시 들어와도 그대로다.
  await go(a2,'sched-week');await run(a2,'document.querySelector("[data-wkmonth]").click();true');await wait(130);
  await go(a2,'data-budget');await run(a2,'document.querySelector("[data-btab=cls]").click();true');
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
  await go(promoted,'sched-week');
  assert.deepEqual(await run(promoted,'[document.querySelector(".calbar").offsetWidth>0,document.getElementById("wkedit").offsetWidth,document.querySelector(".calbar [data-cv=month]").getAttribute("aria-pressed")]'),[true,0,'true'],'로그아웃 뒤에도 월간');
  await go(promoted,'data-budget');
  assert.equal(await run(promoted,'document.querySelector("[data-btab=cls]").getAttribute("aria-pressed")'),'true','로그아웃 뒤에도 고른 예산 탭');
  await go(promoted,'more');await click(promoted,'logout');
  index=2;
  const former=await start(await view('gate',promoted));
  assert.equal(await run(former,'window.dashApp.account.role'),'teacher');
  assert.equal(await run(former,'localStorage.getItem("test-marker")'),'original-admin');
  // 다른 사람의 화면에는 옮겨 가지 않는다.
  await go(former,'sched-week');assert.ok(await run(former,'document.getElementById("wkedit").offsetWidth>0'));
  assert.equal(calls,7);
  // 다시 로그인한 뒤에도 넘겨준 사람(설정에는 아직 관리자)은 교사로 시트를 쓴다.
  const stale=await run(former,'window.dashApp.sheets("status")');
  assert.equal(stale.error,undefined,JSON.stringify(stale));assert.equal(stale.managerMode,false);
  assert.equal((await run(former,'window.dashApp.setup("fields")')).error,'denied');
  await go(former,'more');await click(former,'logout');
  // 넘겨받은 사람: 설정에 반영하기 전에는 공용 계정 관리 자리가 아니고, 설정 화면이 관리자 칸을 그 사람 주소로 채워 알려 준다.
  index=0;
  const heir=await start(await view('gate',former));
  assert.equal(await run(heir,'window.dashApp.account.role'),'admin');
  assert.equal((await run(heir,'window.dashApp.sheets("status")')).managerMode,false);
  await go(heir,'set-accounts');
  await waitFor(()=>run(heir,'document.getElementById("sfAdmin").value==="demo0@school.example"'),'넘겨받은 관리자 주소 채움');
  assert.ok(await run(heir,'document.getElementById("sfKeep").textContent.includes("관리자 칸을 선생님 주소로")'));
  assert.ok(await run(heir,'document.getElementById("sfStaff").value.split("\\n").includes("demo2@school.example")'));
  // 남을 관리자로 적은 설정은 받지 않는다.
  const stored=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal((await run(heir,'window.dashApp.setup("apply",'+JSON.stringify(stored)+')')).error,'admin');
  // ‘이 PC에 저장’을 누르면 설정의 관리자가 바뀌고 로그인부터 다시 연다. 그 뒤에는 공용 계정 관리 자리가 된다(연결은 새로 승인해야 한다).
  fs.writeFileSync(path.join(profile,'school-drive-link.bin'),JSON.stringify({school:'test',clientId:'test.apps.googleusercontent.com',account:'drive@school.example',folder:'fixtureFolder0001',sub:'drive-sub',refresh:'old-link'}));
  // 이 검사의 설정에는 학교 이름이 없다(저장하려면 있어야 한다).
  await run(heir,`window.confirm=()=>true;const n=document.getElementById('sfName');n.value='예시초등학교';n.dispatchEvent(new Event('input',{bubbles:true}));true`);
  await click(heir,'sfApply');
  await waitFor(()=>JSON.parse(fs.readFileSync(file,'utf8')).members.find(m=>m.role==='admin').email==='demo0@school.example','설정의 관리자 바뀜');
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).members.find(m=>m.email==='demo2@school.example').role,'teacher');
  assert.equal(fs.existsSync(path.join(profile,'school-drive-link.bin')),false,'앞 관리자가 승인해 둔 연결은 지운다');
  // 로그인 화면이 다시 열리고, 보관된 로그인으로 곧바로 이어진다.
  const lead=await waitFor(async()=>{
    const w=BrowserWindow.getAllWindows().find(x=>x!==heir&&!x.isDestroyed());
    if(w&&!w.webContents.isLoading()&&await run(w,'window.dashApp?.account?.mode').catch(()=>'')==='school')return w;
  },'설정 저장 뒤 다시 로그인');
  assert.equal(await run(lead,'window.dashApp.account.role'),'admin');
  const led=await run(lead,'window.dashApp.sheets("status")');
  assert.equal(led.error,undefined,JSON.stringify(led));assert.equal(led.managerMode,true);assert.equal(led.connected,false);
  console.log('PASS Electron · 학교 로그인 · 교사 업무 · 권한 주기와 회수 · 인계 2회 · 계정별 자료 유지 · 잠금 기록 · 인계 뒤 시트와 설정');
}
app.whenReady().then(test).then(()=>app.exit(0),e=>{console.error(e.stack);app.exit(1)});
