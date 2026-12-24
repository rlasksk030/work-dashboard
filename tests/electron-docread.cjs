'use strict';
// npx --no-install electron tests/electron-docread.cjs
// 학교 기본 자료에 넣은 캡처에서 내용을 뽑아 정리해 보여 주는지 봅니다.
// 가상으로 그린 업무배정표와 계정 안내를 캡처해, 프로그램의 실제 읽기 경로(readGrid)로 읽습니다.
// 예시초등학교의 가상 이름과 fixture 값만 씁니다. 네트워크는 모두 막습니다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:setup','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {docs}=require('../app/school-docs.cjs'),{access}=require('../app/school-locks.cjs'),{readGrid}=require('../app/read-capture.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'school-docread-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const actor='00000000-0000-4000-8000-000000000001';
const who=()=>({role,email:role==='admin'?'admin@school.example':'teacher@school.example'});
let role='admin',kept=new Map(),errors=[],reads=0;
const cell=key=>({read:()=>kept.has(key)?structuredClone(kept.get(key)):null,write:v=>kept.set(key,structuredClone(v)),clear:()=>kept.delete(key)});
const stores={index:cell('index'),file:(slot,gen)=>cell(slot+':'+gen)};
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role,email:who().email}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:[{id:actor,email:who().email,role}]}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:team',(_,op)=>op==='sheetLinks'?{links:[]}:{data:{actor,people:[{id:actor,email:who().email,role}],role,requests:[],answers:[],events:[]},drafts:[]});
ipcMain.handle('school:sheets',(_,op)=>op==='status'?{enabled:false,connected:false,staff:[]}:{error:'disabled'});
ipcMain.handle('school:lock',(_,op,input)=>{try{return access(cell('locks'),who(),op,input)}catch{return {error:'잠금 정보를 저장할 수 없어요.'}}});
ipcMain.handle('school:docs',(_,op,input)=>{try{return docs(stores,who(),op,input||{})}catch(err){return {error:['size','kind','name'].includes(err?.message)?err.message:'failed'}}});
let lastGrid=null;
ipcMain.handle('dash:read-table',async(_,pixels,w,h)=>{reads++;lastGrid=await readGrid(pixels,w,h);return lastGrid});
const css=`body{margin:10px;background:#fff;font:13px 'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#222}table{border-collapse:collapse}td,th{border:1px solid #777;padding:5px 9px}th{background:#e6e6e6}h2{text-align:center;font-size:20px}`;
const duty=`<h2>2027학년도 교직원 업무 배정표</h2><table><tr><th>부서</th><th>직위</th><th>성명</th><th>담당 업무</th><th>장소</th></tr>
<tr><td rowspan=2>교무부</td><td>부장</td><td>김가람</td><td>교육과정 운영, 학사 일정,<br>교직원 회의</td><td>교무실</td></tr>
<tr><td>교사</td><td>이나래</td><td>생활기록부, 전입·전출</td><td>과학실</td></tr>
<tr><td rowspan=2>연구부</td><td>부장</td><td>박다온</td><td>연수, 수업 공개, 평가 계획</td><td>연구실</td></tr>
<tr><td>교사</td><td>최라온</td><td>독서 교육, 도서관 운영</td><td>도서실</td></tr>
<tr><td>행정실</td><td>실장</td><td>정마루</td><td>예산, 계약, 시설 관리</td><td>행정실</td></tr></table>`;
const accounts=`<table><tr><th>사이트</th><th>아이디</th><th>비밀번호</th><th>비고</th></tr>
<tr><td>학교 누리집</td><td>fixture-web</td><td>fixture-7391</td><td>정보 담당</td></tr>
<tr><td>도서관 프로그램</td><td>lib_example</td><td>books-0412</td><td>도서실</td></tr>
<tr><td>방송실</td><td>broadcast</td><td>onair7788</td><td>방송실</td></tr></table>`;
async function capture(html,width,height,tag){
 const w=new BrowserWindow({show:false,useContentSize:true,width,height,webPreferences:{sandbox:true,partition:'docread-draw-'+tag}});
 try{
  await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<meta charset=utf-8><style>'+css+'</style>'+html));
  await wait(250);
  return (await w.webContents.capturePage()).resize({width}).toPNG().toString('base64');
 }finally{w.destroy()}
}
const tight=t=>String(t).replace(/\s/g,'');
async function check(width,shots){
 role='admin';kept=new Map();reads=0;
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:860,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-docread-'+width}});
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,160))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=async q=>{assert.ok(await run('!!document.querySelector('+JSON.stringify(q)+')'),q);await run('document.querySelector('+JSON.stringify(q)+').click();true')};
 const until=async(expr,what)=>{
  for(let i=0;i<400;i++){if(await run(expr))return;await wait(100)}
  throw Error('대기 실패 '+width+' '+(what||expr)+' / '+await run('document.getElementById("docNote")?.textContent+" | "+document.getElementById("docFacts")?.innerText')+' '+errors);
 };
 const shot=async tag=>{
  await wait(150);
  assert.deepEqual(await run(`(()=>{const d=document.querySelector('dialog[open]'),bad=[];if(!d)return bad;
   if(document.documentElement.scrollWidth>document.documentElement.clientWidth+1)bad.push('페이지 넘침');
   const r=d.getBoundingClientRect();
   for(const e of d.querySelectorAll('button,input'))if(e.offsetWidth){const q=e.getBoundingClientRect();if(q.left<r.left-1||q.right>r.right+1)bad.push('밖으로 나감 '+(e.textContent||e.name))}
   return bad})()`),[],width+' '+tag);
  fs.writeFileSync(path.join(out,width+'-docread-'+tag+'.png'),(await w.webContents.capturePage()).toPNG());
 };
 let loaded=false;
 const open=async hash=>{
  await w.loadFile(path.join(__dirname,'../app/index.html'),{hash});
  if(loaded){const done=new Promise(r=>w.webContents.once('did-finish-load',r));w.webContents.reload();await done}
  loaded=true;
  await wait(300);await run('(()=>{const d=document.getElementById("intro");if(d.open)d.close();return true})()');
  await run(`window.testFile=null;(()=>{const real=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){
    if(this.type!=='file')return real.call(this);
    const dt=new DataTransfer();dt.items.add(window.testFile);this.files=dt.files;this.dispatchEvent(new Event('change',{bubbles:true}))}})();true`);
 };
 const put=async(slot,name,png)=>{
  await run(`window.testFile=new File([Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0))],${JSON.stringify(name)},{type:'image/png'});true`);
  await click('[data-docput="'+slot+'"]');
 };
 const table=()=>run('[...document.querySelectorAll("#docFacts .docTable tr")].map(tr=>[...tr.cells].map(c=>c.textContent))');
 const state=()=>run('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const dutyRows=async()=>((await state()).sheets||[]).find(s=>/업무\s*분장/.test(s.name))?.rows||[];
 const log=()=>docs(stores,{role:'admin',email:'check@school.example'},'list').log.map(x=>x.who.split('@')[0]+' '+x.name+' '+x.act);

 await open('set-accounts');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="set-accounts"]')}
 await until('!document.getElementById("adminDocs").hidden&&document.querySelectorAll("#adminDocRows [data-doc]").length===3','관리자 설정에 세 칸');

 // 1. 업무배정표 캡처를 넣으면 내용을 읽어 정리된 표로 바로 보여 준다. 원본은 그 아래에 둔다.
 await put('duty','업무배정표.png',shots.duty);
 await until('document.getElementById("docView").open&&!!document.querySelector("#docFacts .docTable")','넣자마자 정리된 표');
 assert.equal(reads,1);
 const rows=await table();
 assert.deepEqual(rows[1].map(tight),['부서','직위','성명','담당업무','장소']);
 assert.equal(rows.length,7);
 assert.deepEqual(rows.slice(2).map(r=>tight(r[2])),['김가람','이나래','박다온','최라온','정마루']);
 // 여러 줄에 걸친 부서 칸은 걸친 줄마다 같은 값을 넣고, 두 줄짜리 담당 업무는 한 칸으로 읽는다.
 assert.deepEqual(rows.slice(2).map(r=>tight(r[0])),['교무부','교무부','연구부','연구부','행정실']);
 assert.equal(tight(rows[2][3]),'교육과정운영,학사일정,교직원회의');
 assert.equal(await run('!!document.querySelector("#docBody img")&&document.querySelector("#docFacts").compareDocumentPosition(document.querySelector("#docBody img"))===4'),true);
 assert.match(await run('document.querySelector("#docFacts p").textContent'),/캡처에서 읽은 내용이에요.*원본과 대조/);
 // 넣는 순간 읽은 사람들이 업무분장표에 바로 들어가 있다(단추를 더 누르지 않는다). 되돌릴 수 있다.
 assert.match(await run('document.getElementById("docFactNote").textContent'),/5명을 업무분장표에 바로 넣었어요.*한 번 확인해 주세요/);
 let sheet=await dutyRows();
 assert.deepEqual(sheet[0],['이름','직위','부서','담당 업무','장소']);
 assert.deepEqual(sheet.slice(1).map(r=>r[0]),['김가람','이나래','박다온','최라온','정마루']);
 assert.deepEqual(sheet[1].map(tight),['김가람','부장','교무부','교육과정운영,학사일정,교직원회의','교무실']);
 assert.equal((await state()).ui.dutyDoc,true);
 await shot('duty-table');
 await click('#dutyUndo');
 await until('/되돌렸어요/.test(document.getElementById("docFactNote").textContent)');
 assert.equal((await dutyRows()).length,1,'되돌리면 넣기 전의 빈 표');
 assert.equal((await state()).ui.dutyDoc,undefined);
 // 되돌린 뒤에는 같은 파일을 다시 알아서 넣지 않는다.
 await wait(400);
 assert.equal((await dutyRows()).length,1);

 // 2. 업무분장표에 넣기: 읽은 사람을 고칠 수 있는 줄로 보여 주고, 넣은 뒤에는 되돌릴 수 있다.
 await click('#docToDuty');
 await until('document.querySelectorAll("#dutyPutF .docRow").length===5','다섯 사람 줄');
 assert.match(await run('document.querySelector("#dutyPutF p").textContent'),/5명을 읽었어요/);
 await run(`(()=>{const r=document.querySelectorAll('#dutyPutF .docRow')[1];r.querySelector('[name=work]').value='생활기록부, 전입·전출, 학적';return true})()`);
 await run(`document.querySelectorAll('#dutyPutF .docRow')[4].querySelector('[data-rowdrop]').click();true`);
 await shot('duty-form');
 await run('document.getElementById("dutyPutF").requestSubmit();true');
 await until('!!document.getElementById("dutyUndo")','넣은 뒤 되돌리기 단추');
 assert.match(await run('document.getElementById("docFactNote").textContent'),/새로 4명을 더하고 넣었어요/);
 sheet=await dutyRows();
 assert.deepEqual(sheet[0],['이름','직위','부서','담당 업무','장소']);
 assert.deepEqual(sheet.slice(1).map(r=>r[0]),['김가람','이나래','박다온','최라온']);
 assert.deepEqual(sheet[2],['이나래','교사','교무부','생활기록부, 전입·전출, 학적','과학실']);
 // 같은 표를 다시 넣으면 이름이 같은 사람은 바꾸고 새 사람만 더한다.
 await click('#docToDuty');
 await until('document.querySelectorAll("#dutyPutF .docRow").length===5');
 await run('document.getElementById("dutyPutF").requestSubmit();true');
 await until('/새로 1명을 더하고 4명을 읽은 내용으로 바꾸고/.test(document.getElementById("docFactNote").textContent)','다시 넣기');
 assert.equal((await dutyRows()).length,6);
 await click('#dutyUndo');
 await until('/되돌렸어요/.test(document.getElementById("docFactNote").textContent)');
 sheet=await dutyRows();
 assert.equal(sheet.length,5);assert.equal(sheet[2][3],'생활기록부, 전입·전출, 학적');
 // 이름이 같은 두 사람(부서가 다름)을 넣어도 한 사람이 다른 사람을 덮지 않는다. 부서가 같은 줄만 고치고, 나머지는 새 줄로 더한다.
 await click('#docToDuty');
 await until('document.querySelectorAll("#dutyPutF .docRow").length===5');
 await run(`(()=>{const rows=[...document.querySelectorAll('#dutyPutF .docRow')];
  const set=(r,k,v)=>{r.querySelector('[name='+k+']').value=v};
  set(rows[1],'n','김가람');set(rows[1],'g','연구부');set(rows[1],'work','직무연수 운영');set(rows[1],'room','과학실');
  for(const r of rows.slice(2).reverse())r.querySelector('[data-rowdrop]').click();return true})()`);
 await until('document.querySelectorAll("#dutyPutF .docRow").length===2','두 줄만 남김');
 await run('document.getElementById("dutyPutF").requestSubmit();true');
 await until('/새로 1명을 더하고 1명을 읽은 내용으로 바꾸고/.test(document.getElementById("docFactNote").textContent)','같은 이름 두 사람');
 sheet=await dutyRows();
 assert.deepEqual(sheet.slice(1).map(r=>r[0]),['김가람','이나래','박다온','최라온','김가람']);
 assert.deepEqual([sheet[1][2],sheet[5][2],sheet[5][3],sheet[5][4]],['교무부','연구부','직무연수 운영','과학실']);
 assert.equal(sheet[2][3],'생활기록부, 전입·전출, 학적','다른 사람의 줄은 그대로');
 // 같은 두 사람을 다시 넣으면 각자 제 줄만 고친다(더 늘지 않는다).
 await click('#docToDuty');
 await until('document.querySelectorAll("#dutyPutF .docRow").length===5');
 await run(`(()=>{const rows=[...document.querySelectorAll('#dutyPutF .docRow')];
  const set=(r,k,v)=>{r.querySelector('[name='+k+']').value=v};
  set(rows[1],'n','김가람');set(rows[1],'g','연구부');set(rows[1],'work','직무연수 운영, 장학');set(rows[1],'room','과학실');
  for(const r of rows.slice(2).reverse())r.querySelector('[data-rowdrop]').click();return true})()`);
 await until('document.querySelectorAll("#dutyPutF .docRow").length===2');
 await run('document.getElementById("dutyPutF").requestSubmit();true');
 await until('/2명을 읽은 내용으로 바꾸고/.test(document.getElementById("docFactNote").textContent)','제 줄만 고침');
 sheet=await dutyRows();
 assert.equal(sheet.length,6);assert.deepEqual([sheet[1][2],sheet[5][2],sheet[5][3]],['교무부','연구부','직무연수 운영, 장학']);
 await click('#dutyUndo');
 await until('/되돌렸어요/.test(document.getElementById("docFactNote").textContent)');
 await click('#dutyUndo').catch(()=>{});

 // 3. 읽은 내용 고치기: 고친 내용은 자료와 함께 보관되어 다시 열어도 그대로다.
 await click('#docFix');
 await run(`(()=>{const c=document.querySelectorAll('#docFacts .docTable tr')[2].cells[4];c.textContent='교무실 2층';return true})()`);
 await click('#docFixSave');
 await until('/고친 내용을 저장했어요/.test(document.getElementById("docFactNote")?.textContent||"")','고친 내용 저장');
 assert.equal(log()[0],'admin 업무배정표 읽은 내용 고침');
 await click('#docClose');
 await click('[data-docview="duty"]');
 await until('document.getElementById("docView").open&&!!document.querySelector("#docFacts .docTable")');
 assert.equal((await table())[2][4],'교무실 2층');
 assert.equal(reads,1,'보관해 둔 내용은 다시 읽지 않는다');
 await click('#docClose');

 // 4. 학교 계정 안내: 아이디·비밀번호 칸을 찾아 잠금 정보에 하나씩 넣는다. 넣은 값은 가려서 보인다.
 await put('accounts','학교 계정 안내.png',shots.accounts);
 await until('/넣었어요/.test(document.getElementById("docNote").textContent)','계정 안내 넣기');
 // 넣는 순간 아이디·비밀번호가 잠금 정보에 바로 들어간다. 목록에는 값이 없고, 화면 안내에도 값이 나오지 않는다.
 assert.match(await run('document.getElementById("docNote").textContent'),/잠금 정보에 3개를 넣었어요.*가려서 보이고 볼 때마다 기록돼요/);
 assert.equal(await run('/fixture-7391|books-0412|onair7788/.test(document.getElementById("docNote").textContent)'),false);
 const auto=access(cell('locks'),{role:'admin',email:'check@school.example'},'list',{}).items;
 assert.deepEqual(auto.map(x=>tight(x.name)).sort(),['도서관프로그램','방송실','학교누리집']);
 assert.equal(JSON.stringify(auto).includes('fixture-7391'),false,'목록에는 값이 없다');
 assert.equal(await run('document.getElementById("docView").open'),false,'열면 기록이 남는 자료는 저절로 열지 않는다');
 await click('[data-docview="accounts"]');
 await until('document.getElementById("docView").open&&!!document.querySelector("#docFacts .docTable")','계정 안내 표');
 assert.equal(log()[0],'admin 학교 계정 안내 보기');
 const acc=await table();
 assert.deepEqual(acc[0].map(tight),['사이트','아이디','비밀번호','비고']);
 assert.deepEqual(acc.slice(1).map(r=>r[1]),['fixture-web','lib_example','broadcast']);
 assert.deepEqual(acc.slice(1).map(r=>r[2]),['fixture-7391','books-0412','onair7788']);
 assert.match(await run('document.querySelector("#docFacts p").textContent'),/0과 O, 1과 l처럼 비슷한 글자를 꼭 확인/);
 await click('#docToLock');
 await until('document.querySelectorAll("#lockPutF .docRow").length===3','세 계정 줄');
 assert.equal(await run('document.querySelector("#lockPutF [name=value]").value'),'아이디 fixture-web / 비밀번호 fixture-7391');
 await shot('lock-form');
 await run('document.getElementById("lockPutF").requestSubmit();true');
 // 이미 알아서 넣었으므로, 다시 눌러도 이름이 같은 것은 그대로 둔다.
 await until('/이름이 같은 3개는 이미 있어 그대로 두었어요/.test(document.getElementById("docFactNote").textContent)','다시 넣기는 겹치지 않게');
 assert.equal(access(cell('locks'),{role:'admin',email:'check@school.example'},'list',{}).items.length,3);
 await click('#docClose');

 // 관리자에게는 공유 폴더를 왜 못 만드는지 알려 주고, 설정의 공유 폴더 칸으로 바로 보낸다.
 await run('location.hash="#data-folder";true');await wait(250);
 assert.match(await run('document.getElementById("folderNote").textContent'),/학교 공유 폴더가 아직 정해지지 않아 공유 폴더를 만들 수 없어요.*구글 드라이브에 만든.*설정에 넣어 주세요/);
 assert.equal(await run('document.getElementById("folderSetup").hidden'),false);
 await click('#folderSetup');
 await until('location.hash==="#set-accounts"&&document.activeElement?.id==="sfFolder"&&document.getElementById("schoolSetup").open','설정의 공유 폴더 칸으로');
 // 5. 전에 넣어 둔 캡처(읽은 내용이 없는 것)는 열 때 읽는다. 선생님에게는 고치기·넣기 단추가 없다.
 const body=stores.file('duty','current').read();stores.file('duty','current').write({data:body.data,text:''});
 role='teacher';
 await open('info-duty');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="info-duty"]')}
 await until('!!document.querySelector("#dutyDoc [data-docview=duty]")','업무분장에 업무배정표 보기');
 await click('#dutyDoc [data-docview="duty"]');
 await until('document.getElementById("docView").open&&!!document.querySelector("#docFacts .docTable")','선생님 화면에서 열 때 읽기');
 assert.equal(reads,3);
 assert.equal(await run('document.querySelectorAll("#docFix,#docToDuty,#docToLock").length'),0);
 await run('document.getElementById("docView").close();location.hash="#data-folder";true');await wait(250);
 assert.match(await run('document.getElementById("folderNote").textContent'),/관리자가 학교 공유 폴더를 정하면/);
 assert.equal(await run('document.getElementById("folderSetup").hidden'),true);
 await run('location.hash="#info-duty";true');await wait(200);
 await click('#dutyDoc [data-docview="duty"]');
 await until('document.getElementById("docView").open&&!!document.querySelector("#docFacts .docTable")','선생님 화면에서 다시 열기');
 assert.equal(stores.file('duty','current').read().text,'','선생님이 읽은 내용은 보관하지 않는다');
 assert.equal((await run('window.dashApp.docs("text",{slot:"duty",text:"x",confirmed:true})')).error,'failed');
 await shot('teacher');
 w.destroy();
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const shots={duty:await capture(duty,760,330,'duty'),accounts:await capture(accounts,620,170,'acct')};
 for(const n of [1366,390]){await check(n,shots);console.log('PASS docread',n)}
 assert.deepEqual(errors,[]);app.exit(0);
}).catch(err=>{console.error(err,errors);console.error('LAST GRID '+JSON.stringify(lastGrid));app.exit(1)});
