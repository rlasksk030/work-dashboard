'use strict';
// 관리자 설정의 학교 기본 자료(업무배정표·비상연락망·학교 계정 안내)를 가상 파일로 확인합니다.
// 보관은 실제 모듈(school-docs.cjs)에 메모리 저장소를 물려 씁니다. 네트워크는 모두 막습니다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','dash:read-pdf','school:setup','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {docs}=require('../app/school-docs.cjs'),{access}=require('../app/school-locks.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'school-docs-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const actor='00000000-0000-4000-8000-000000000001';
const who=()=>({role,email:role==='admin'?'admin@school.example':'teacher@school.example'});
let role='admin',kept=new Map(),errors=[];
const cell=key=>({read:()=>kept.has(key)?structuredClone(kept.get(key)):null,write:v=>kept.set(key,structuredClone(v)),clear:()=>kept.delete(key)});
const stores={index:cell('index'),file:(slot,gen)=>cell(slot+':'+gen)};
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role,email:who().email}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:[{id:actor,email:who().email,role}]}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:team',(_,op)=>op==='sheetLinks'?{links:[]}:{data:{actor,people:[{id:actor,email:who().email,role}],role,requests:[],answers:[],events:[]},drafts:[]});
ipcMain.handle('school:sheets',(_,op)=>op==='status'?{enabled:false,connected:false,staff:[]}:{error:'disabled'});
ipcMain.handle('school:lock',(_,op,input)=>{try{return access(cell('locks'),who(),op,input)}catch{return {error:'잠금 정보를 저장할 수 없어요.'}}});
ipcMain.handle('school:docs',(_,op,input)=>{try{return docs(stores,who(),op,input||{})}catch(err){return {error:['size','kind','name'].includes(err?.message)?err.message:'failed'}}});
async function check(width){
 role='admin';kept=new Map();
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:860,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-docs-'+width}});
 w.webContents.setZoomFactor(1);
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,160))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=async q=>{assert.ok(await run('!!document.querySelector('+JSON.stringify(q)+')'),q);await run('document.querySelector('+JSON.stringify(q)+').click();true')};
 const until=async(expr,what)=>{
  for(let i=0;i<120;i++){if(typeof expr==='function'?await expr():await run(expr))return;await wait(50)}
  throw Error('대기 실패 '+width+' '+(what||expr)+' / '+await run('document.getElementById("docNote")?.textContent+" | "+document.getElementById("adminDocRows")?.innerText'));
 };
 const shot=async tag=>{
  await wait(150);
  const issues=await run('('+function(){
   const root=document.querySelector('dialog[open]')||document.querySelector('#adminDocs')||document.body,bad=[],width=document.documentElement.clientWidth;
   if(document.documentElement.scrollWidth>width+1)bad.push('페이지 넘침');
   if(root.scrollWidth>root.clientWidth+2)bad.push('영역 넘침');
   const b=[...root.querySelectorAll('button,a,select,input')].filter(e=>e.offsetWidth);
   for(const [i,e] of b.entries()){
    const r=e.getBoundingClientRect();
    if(r.left<-1||r.right>width+1)bad.push('밖으로 나감 '+(e.textContent||e.id));
    for(const o of b.slice(i+1)){
     const q=o.getBoundingClientRect();
     if(Math.min(r.right,q.right)-Math.max(r.left,q.left)>2&&Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top)>2)bad.push('겹침 '+(e.textContent||e.id)+' / '+(o.textContent||o.id));
    }
   }
   return bad;
  }+')()');
  assert.deepEqual(issues,[],width+' '+tag);
  fs.writeFileSync(path.join(out,width+'-docs-'+tag+'.png'),(await w.webContents.capturePage()).toPNG());
 };
 let loaded=false;
 const open=async hash=>{
  await w.loadFile(path.join(__dirname,'../app/index.html'),{hash});
  // 주소의 # 뒤만 다르면 새로 읽지 않으므로, 역할을 바꾼 뒤에는 직접 다시 읽는다.
  if(loaded){const done=new Promise(r=>w.webContents.once('did-finish-load',r));w.webContents.reload();await done}
  loaded=true;
  await wait(300);await run('(()=>{const d=document.getElementById("intro");if(d.open)d.close();return true})()');
  // 파일 고르는 창 대신 검사용 파일을 건넨다.
  await run(`window.testFile=null;window.fileOf=(name,head)=>new File([new Uint8Array(head),'가상 내용'],name);
   (()=>{const real=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){
    if(this.type!=='file')return real.call(this);
    const dt=new DataTransfer();dt.items.add(window.testFile);this.files=dt.files;this.dispatchEvent(new Event('change',{bubbles:true}))}})();true`);
 };
 const PNG='[137,80,78,71,13,10,26,10]',PDF='[37,80,68,70,45,49,46,55,10]',EXE='[77,90,144,0]';
 const put=async(slot,name,head)=>{await run('window.testFile=fileOf('+JSON.stringify(name)+','+head+');true');await click('[data-docput="'+slot+'"]')};
 const rowText=slot=>run('document.querySelector(\'#adminDocRows [data-doc="'+slot+'"]\').innerText');
 const name=slot=>docs(stores,{role:'admin',email:'check@school.example'},'list').slots.find(s=>s.slot===slot).file?.name;

 await open('set-accounts');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="set-accounts"]')}
 await until('!document.getElementById("adminDocs").hidden&&document.querySelectorAll("#adminDocRows [data-doc]").length===3','관리자 설정에 세 칸');
 assert.deepEqual(await run('[...document.querySelectorAll("#adminDocRows b")].map(b=>b.textContent)'),['업무배정표','비상연락망','학교 계정 안내']);
 assert.ok((await rowText('duty')).includes('아직 넣지 않았어요'));
 assert.equal(await run('document.querySelector("#docPick").accept'),'.png,.jpg,.jpeg,.pdf,.hwp,.hwpx,.xlsx');
 await shot('empty');

 // 1. 사진을 넣는다. 화면 저장소에는 파일 내용이 남지 않는다.
 await put('duty','업무배정표.png',PNG);
 await until(()=>name('duty')==='업무배정표.png','업무배정표 넣기');
 await until('document.getElementById("docNote").textContent.includes("넣었어요")');
 assert.ok((await rowText('duty')).includes('업무배정표.png'));
 assert.equal(await run('JSON.stringify(localStorage).includes("업무배정표.png")'),false);
 // 2. 보기: 사진은 창 안에 그대로 보이고, 닫으면 화면에서 지운다.
 await click('[data-docview="duty"]');
 await until('document.getElementById("docView").open&&!!document.querySelector("#docBody img")','사진 보기');
 assert.equal(await run('document.getElementById("docViewName").textContent'),'업무배정표 · 업무배정표.png');
 await shot('view');
 await click('#docClose');
 await until('!document.getElementById("docView").open&&document.getElementById("docBody").childElementCount===0','닫으면 지움');
 // 3. 바꾸기는 한 번 더 묻고, 앞의 파일은 되돌릴 수 있다.
 await put('duty','새 업무배정표.png',PNG);
 await until('!!document.querySelector("[data-docyes=duty]")','바꾸기 전에 묻기');
 assert.equal(name('duty'),'업무배정표.png');
 await shot('ask');
 await click('[data-docno]');await until('!document.querySelector("[data-docyes]")');
 assert.equal(name('duty'),'업무배정표.png');
 await put('duty','새 업무배정표.png',PNG);await until('!!document.querySelector("[data-docyes=duty]")');
 await click('[data-docyes="duty"]');
 await until(()=>name('duty')==='새 업무배정표.png','바꾸기');
 await until('!!document.querySelector("[data-docback=duty]")','되돌리기 단추');
 await click('[data-docback="duty"]');
 await until(()=>name('duty')==='업무배정표.png','되돌리기');
 // 4. 지우기는 두 번 눌러야 하고 되돌릴 수 있다.
 await until('!document.querySelector("[data-docdel=duty]").disabled');
 await click('[data-docdel="duty"]');
 await until('document.querySelector("[data-docdel=duty]").textContent==="한 번 더 누르면 지워요"');
 assert.equal(name('duty'),'업무배정표.png');
 await click('[data-docdel="duty"]');
 await until(()=>name('duty')===undefined,'지우기');
 await until('!!document.querySelector("[data-docback=duty]")&&!document.querySelector("[data-docback=duty]").disabled');
 await click('[data-docback="duty"]');
 await until(()=>name('duty')==='업무배정표.png','지운 것 되돌리기');
 // 5. PDF는 글자를 뽑지 못해도 넣고, 볼 때는 파일로 저장하라고 알려 준다. 열 때마다 기록한다.
 await put('contacts','비상연락망.pdf',PDF);
 await until(()=>name('contacts')==='비상연락망.pdf','비상연락망 넣기');
 assert.ok((await rowText('contacts')).includes('열면 기록'));
 await until('!document.querySelector("[data-docview=contacts]").disabled');
 await click('[data-docview="contacts"]');
 await until('document.getElementById("docView").open','PDF 보기');
 assert.ok(await run('document.getElementById("docBody").textContent.includes("파일로 저장")'));
 assert.equal(await run('!!document.querySelector("#docBody img")'),false);
 await click('#docClose');
 const log=()=>docs(stores,{role:'admin',email:'check@school.example'},'list').log.map(l=>l.who.split('@')[0]+' '+l.name+' '+l.act);
 await until(()=>log()[0]==='admin 비상연락망 보기','열람 기록');
 await until('document.getElementById("docLog").textContent.includes("비상연락망 보기")','기록이 화면에 보임');
 // 6. 받지 않는 파일은 까닭을 알려 주고 넣지 않는다.
 await put('accounts','계정.png',EXE);
 await until('document.getElementById("docNote").textContent.includes("사진(PNG·JPG), PDF, 한글")','받지 않는 파일');
 assert.equal(name('accounts'),undefined);
 await put('accounts','학교 계정 안내.png',PNG);
 await until(()=>name('accounts')==='학교 계정 안내.png','계정 안내 넣기');
 // 7. 아이디·비밀번호 하나씩 넣기: 관리자 설정에서 넣으면 잠금 정보에 가려서 보인다.
 await click('#adminLockf button');
 await until('document.getElementById("adminLockNote").textContent.includes("모두 적어")');
 await run('document.getElementById("alkn").value="과학실 문";document.getElementById("alkv").value="fixture-0000";true');
 await click('#adminLockf button');
 await until('document.getElementById("adminLockNote").textContent.includes("넣었어요")','잠금 정보 넣기');
 assert.equal(kept.get('locks').items[0].name,'과학실 문');
 assert.equal(await run('document.getElementById("alkv").value'),'');
 assert.equal(await run('document.body.innerText.includes("fixture-0000")||JSON.stringify(localStorage).includes("fixture-0000")'),false);
 await shot('filled');

 // 8. 선생님 화면: 넣기·바꾸기·지우기는 없고 보기만 있다. 관리자 설정의 칸은 보이지 않는다.
 role='teacher';
 await open('info-duty');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="info-duty"]')}
 await until('!!document.querySelector("#dutyDoc [data-docview=duty]")','업무분장에 업무배정표 보기');
 assert.equal(await run('document.querySelectorAll("[data-docput],[data-docdel],[data-docback],[data-docpaste]").length'),0);
 assert.equal(await run('document.getElementById("adminDocs").hidden'),true);
 await shot('teacher-duty');
 await run('location.hash="#info-locks";true');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="info-locks"]')}
 await until('document.querySelectorAll("#lockDocs [data-docview]").length===2&&document.querySelector("#lockDocs").offsetWidth>0','잠금 정보에 두 자료');
 assert.equal(await run('document.getElementById("locks").innerText.includes("과학실 문")'),true);
 assert.equal(await run('document.getElementById("locks").innerText.includes("fixture-0000")'),false);
 await click('#lockDocs [data-docview="accounts"]');
 await until('document.getElementById("docView").open&&!!document.querySelector("#docBody img")','선생님이 계정 안내 보기');
 await until(()=>log()[0]==='teacher 학교 계정 안내 보기','선생님 열람 기록');
 await shot('teacher-view');
 await click('#docClose');
 // 선생님이 본체에 직접 넣기·지우기를 보내도 받지 않는다.
 assert.equal((await run('window.dashApp.docs("remove",{slot:"accounts",confirmed:true})')).error,'failed');
 assert.equal((await run('window.dashApp.docs("save",{slot:"duty",name:"x.png",bytes:new Uint8Array([137,80,78,71]),confirmed:true})')).error,'failed');
 assert.equal(name('accounts'),'학교 계정 안내.png');assert.equal(name('duty'),'업무배정표.png');
 w.destroy();
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 for(const n of [1366,390]){await check(n);console.log('PASS docs',n)}
 assert.deepEqual(errors,[]);app.exit(0);
}).catch(err=>{console.error(err,errors);app.exit(1)});
