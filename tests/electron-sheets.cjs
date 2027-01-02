'use strict';
// 네트워크를 차단하고 합성 교사와 가상 구글 응답으로 실제 렌더러를 확인합니다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','school:setup','sheet:embed']);
const {plan}=require('../app/school-sheets.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sheet-ui-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const staff=['second@school.example','third@school.example'];
const id='fixtureFileId1234';
let schoolOnly=false,managerMode=false,expire='',gone=false;
let waitStaff=[],joins=[];
// 학교 폴더에 남아 있는 명단 밖 계정(전출 간 선생님 등)과, 내 드라이브에서 학교 폴더로 옮긴 시트.
let outsiders=[],drops=[],moved=[],teamOn=false;
let file,connected=false,offline=false,people=[],writes=0,mode='school',errors=[],delay=0;
ipcMain.on('school:state',e=>{e.returnValue={mode,role:managerMode?'admin':'teacher',email:'first@school.example'}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:[{email:'first@school.example',role:'admin'}]}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:sheets',async(e,op,x)=>{
 if(expire===op){expire='';connected=false;gone=true;return {error:'connect'}}
 // 진짜 프로그램은 연결이 끝나면 다시 연결할 때까지 모든 요청에 같은 답을 한다.
 if(gone&&!['status','connect'].includes(op))return {error:'connect'};
 if(op==='status')return {enabled:true,connected,staff:managerMode?[]:staff,schoolOnly,managerMode,team:schoolOnly||teamOn,folderId:schoolOnly?'fixtureFolder01':undefined};
 if(op==='checkFolder'&&schoolOnly&&connected&&outsiders.length)return {error:'outsider'};
 if(op==='folderOthers'){assert.ok(managerMode&&connected);assert.deepEqual(x,{managerMode:true});return {emails:[...outsiders],other:1}}
 if(op==='dropStaff'){assert.ok(managerMode&&connected);assert.deepEqual(x,{confirmed:true,managerMode:true,emails:outsiders});drops.push([...outsiders]);const removed=outsiders;outsiders=[];return {removed,left:[],other:1}}
 if(op==='checkFolder'&&schoolOnly&&connected)return waitStaff.length?{verified:true,waiting:managerMode?[...waitStaff]:waitStaff.length}:{verified:true};
 if(op==='joinStaff'){assert.ok(managerMode&&connected);assert.deepEqual(x,{confirmed:true,managerMode:true});joins.push([...waitStaff]);const added=waitStaff;waitStaff=[];return {added,waiting:[]}}
 if(op==='connect'){assert.equal(x.managerMode,managerMode);gone=false;return {connected:connected=true}}
 if(!connected || mode!=='school')return {error:'disabled'};
 if(offline)return {error:'network'};
 if(op==='create'){
  if(schoolOnly&&(!x.schoolOnly||!x.team||x.folderId!=='fixtureFolder01'||x.choice.scope!=='all'))return {error:'folder'};
  file={id,name:x.name,editable:true,team:schoolOnly,managed:!schoolOnly,trashable:true,tab:0,tabName:'첫 탭',tabs:[{tab:0,name:'첫 탭'}],height:1000,width:26,rows:[['']]};
  return {file};
 }
 if(op==='toSchool'){assert.deepEqual(x,{id:file.id,name:file.name,confirmed:true});file={...file,team:true,managed:false};moved.push(file.id);return {file:{...file}}}
 if(op==='trash'){assert.deepEqual(x,{id:file.id,name:file.name,confirmed:true});trashedFiles.push(file.id);return {trashed:true}}
 if(op==='list')return {files:[file]};
 if(op==='audience')return {people};
 if(op==='share'){people=x.choice.people;return {people}}
 if(op==='tabs')return {book:{id:file.id,name:file.name,tabs:file.tabs}};
 if(op==='read')return {doc:file};
 if(op==='sync'){
  if(delay)await wait(delay);
  const m=plan(x.base,x.local,file,x.deletes);
  writes++;
  if(m.conflict)return {conflict:file};
  file={...file,name:m.name,rows:m.rows};return {doc:file};
 }
 throw Error('예상하지 않은 요청 '+op);
});
const trashedFiles=[];
async function check(width,local=false){
 mode=local?'local':'school';connected=false;offline=false;file=null;people=[];writes=0;
 const height=width===1366?860:844;
 const w=new BrowserWindow({show:false,useContentSize:true,width,height,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-'+width+mode+schoolOnly+managerMode}});
 w.webContents.setZoomFactor(1);
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,140))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=q=>run('document.querySelector('+JSON.stringify(q)+').click();true');
 const value=(q,v)=>run('(()=>{const i=document.querySelector('+JSON.stringify(q)+');i.value='+JSON.stringify(v)+';i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 const until=async(expr)=>{
   for(let i=0;i<100;i++){if(await run(expr))return;await wait(50)}
   throw Error('대기 실패 '+expr+' / '+await run('document.querySelector("#sheetError")?.textContent+" "+document.getElementById("smeta").innerText'));
 };
 async function shot(tag){
  await wait(180);
  const issues=await run('('+function(){
    const problems=[],d=document.querySelector('dialog[open]'),width=document.documentElement.clientWidth;
    if(document.documentElement.scrollWidth>width+1)problems.push('페이지 넘침');
    const root=d||document.querySelector(location.hash==='#set-accounts'?'#adminDrive':'[data-p="sheet"]');
    if(root.scrollWidth>root.clientWidth+2)problems.push('영역 넘침');
    const b=[...root.querySelectorAll('button,a,select,input')].filter(e=>e.offsetWidth&&!e.closest('.ownwrap,#stable'));
    for(const [i,e] of b.entries()){
      const r=e.getBoundingClientRect();
      if(r.left<0||r.right>width+1)problems.push('화면 밖 '+e.outerHTML.slice(0,55));
      if(e.tagName==='BUTTON'&&(e.scrollWidth>e.clientWidth+2||e.scrollHeight>e.clientHeight+2))problems.push('잘림 '+e.innerText);
      for(const o of b.slice(i+1)){
        const s=o.getBoundingClientRect();
        if(Math.min(s.right,r.right)-Math.max(s.left,r.left)>2&&Math.min(s.bottom,r.bottom)-Math.max(s.top,r.top)>2)
         problems.push('겹침 '+e.innerText+' '+o.innerText);
      }
    }
    return problems;
  }.toString()+')()');
  const img=await w.webContents.capturePage();
  fs.writeFileSync(path.join(out,width+'-'+tag+'.png'),img.resize({width}).toPNG());
  assert.deepEqual(issues,[],tag+' '+JSON.stringify(issues));
 }
 await w.loadFile(path.join(__dirname,'../app/index.html'),{hash:'data-sheet'});
 await run("document.getElementById('introOK').click();true");
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="data-sheet"]')}
 await until("document.querySelector('#ownnew')?.offsetWidth>0");
 assert.equal(await run('innerWidth'),width);
 if(!local){
  await until("!document.getElementById('sheetConnect').hidden");
  if(managerMode){
   assert.equal(await run("!!document.querySelector('#sheetTools #sheetConnect')"),false);
   await run('location.hash="set-accounts"');
   await until("document.querySelector('#adminDrive #sheetConnect')?.offsetWidth>0");
   await shot('manager-menu');
  }else{
   assert.ok(await run("document.querySelector('#adminDrive').hidden && !document.querySelector('#adminDrive #sheetConnect')"));
  }
  await click('#sheetConnect');
  if(managerMode){
   assert.ok(await run("document.getElementById('sheetHeading').textContent.includes('공용 AIEP')"));
   await shot('manager-consent');await click('#sheetCancel');assert.equal(connected,false);
   await click('#sheetConnect');
  }
  await click('#sheetAccept');
  await until("document.getElementById('sheetConnect').hidden && document.getElementById('sheetNote').textContent.includes('자동 저장')");
 }
 if(schoolOnly){
  if(!managerMode)await click('#sheetCheck');
  await until("document.getElementById('folderCheck').textContent.includes('편집 권한을 확인했어요')");
  assert.equal(file,null);
  await shot(managerMode?'manager-check':'folder-check');
  // 아직 폴더에 없는 명단의 선생님: 공용 계정을 연결한 관리자 PC는 바로 넣고, 일반 교원 PC는 몇 명인지만 알린다.
  waitStaff=['second@school.example','third@school.example'];joins=[];
  await click('#sheetCheck');
  if(managerMode){
   await until("document.getElementById('folderCheck').textContent.includes('2명을 학교 공유 폴더에 넣었어요')");
   assert.deepEqual(joins,[['second@school.example','third@school.example']]);
   assert.ok(!(await run("document.getElementById('folderCheck').textContent")).includes('들어 있지 않아'));
  }else{
   await until("document.getElementById('folderCheck').textContent.includes('2명은 아직 학교 공유 폴더에 들어 있지 않아')");
   assert.deepEqual(joins,[]);waitStaff=[];
  }
  assert.equal(file,null);
  if(managerMode){
   // 학교 연결 점검: 드라이브와 공유 폴더 줄이 ‘됨’. 학교 서버를 쓰지 않는 학교라 승인함 줄은 보이지 않는다.
   const sc=(k,part)=>'document.querySelector("#scList [data-sc='+k+']'+(part?' '+part:'')+'")';
   await click('#scRun');
   await until(sc('drive','.sc-state')+'?.textContent==="됨"&&'+sc('folder','.sc-state')+'.textContent==="됨"');
   assert.ok(await run(sc('admit')+'.hidden&&'+sc('link')+'.hidden'));
   // 명단에 없는 계정이 폴더에 남아 있으면 누구인지 보여 주고, 확인한 뒤에만 뺀다.
   outsiders=['moved@school.example'];drops=[];
   await click('#scRun');
   await until(sc('folder','.sc-state')+'.textContent==="안 됨"&&'+sc('folder','small')+'.textContent.includes("명단에 없는 계정 1개")');
   assert.equal(await run(sc('folder','button')+'.textContent'),'폴더에서 빼기');
   await run('document.getElementById("schoolCheck").scrollIntoView();true');
   await shot('manager-outsider','#schoolCheck');
   await click('#scList [data-sc=folder] button');
   await until("document.getElementById('sheetHeading')?.textContent.includes('학교 공유 폴더에서 뺄까요')");
   assert.ok(await run("document.getElementById('sheetForm').textContent.includes('moved@school.example')"));
   await shot('manager-drop');
   assert.deepEqual(drops,[]);await click('#sheetAccept');
   await until("document.getElementById('scNote').textContent.includes('1개 계정을 학교 공유 폴더에서 뺐어요')");
   await until(sc('folder','.sc-state')+'.textContent==="됨"');
   assert.deepEqual(drops,[['moved@school.example']]);
   await run('location.hash="data-sheet"');
   await until("document.querySelector('#ownnew')?.offsetWidth>0");
  }
  await click('#ownnew');await value('#sheetForm [name=title]','내 초안');
  // 학교 자료는 학교 폴더에 모은다: 새 시트는 ‘전체 공유(학교 폴더)’가 먼저 골라져 있다. 이 PC에만 두려면 직접 고른다.
  assert.equal(await run("document.querySelector('[name=share]:checked').value"),'all');
  assert.equal(await run("!!document.querySelector('[name=share][value=some]')"),false);
  await click('[name=share][value=private]');
  await click('[name=safe]');await click('#sheetAccept');
  await until("document.getElementById('smeta').innerText.includes('이 PC에만 저장')");
  assert.equal(file,null);assert.equal(writes,0);
  await click('[data-cloud=options]');await click('[name=share][value=all]');
  await click('[name=safe]');await click('#sheetAccept');
  await until("document.getElementById('sheetForm').innerText.includes('학교 공유 드라이브')");
  assert.equal(file,null);await shot(managerMode?'manager-confirm':'folder-confirm');
  await click('#sheetAccept');
  await until("document.getElementById('smeta').innerText.includes('구글 저장됨')");
  assert.ok(file.team);assert.ok(writes>0);assert.equal(people.length,0);
  // 학교 폴더에 만든 시트도 ‘시트 지우기’ 하나로 구글 원본까지 휴지통으로 보낸다. 두 번 확인한다.
  assert.equal(await run("document.querySelector('#ownbox [data-owndel]').textContent"),'시트 지우기');
  await click('#ownbox [data-owndel]');
  await until("document.getElementById('sheetDialog').open&&!!document.querySelector('#sheetForm [name=trash]')");
  assert.ok(await run("document.querySelector('#sheetForm [name=trash]').checked&&document.getElementById('sheetForm').innerText.includes('30일 안에 되살릴')"));
  await shot(managerMode?'manager-delete':'folder-delete');
  await click('#sheetAccept');
  await until("document.getElementById('sheetHeading').textContent.includes('휴지통으로 보낼까요')");
  assert.deepEqual(trashedFiles,[]);await click('#sheetAccept');
  await until("document.querySelector('#ownbox [data-ownname]')?.value!=='내 초안'");
  assert.deepEqual(trashedFiles,[id]);trashedFiles.length=0;
  await lost();w.destroy();return;
 }
 await click('#ownnew');
 await value('#sheetForm [name=title]','공동 연수 일정');
 assert.equal(await run("document.querySelector('input[name=share]:checked').value"),await run("typeof drive==='object'&&drive.connected&&drive.team&&(drive.staff||[]).length?'all':'private'"));
 if(local){
  assert.equal(await run("document.querySelectorAll('[name=person]').length"),0);
  assert.ok(await run("document.querySelector('[name=share][value=some]').disabled"));
 }else{await click('[name=share][value=some]');await click('[name=person]')}
 await click('[name=safe]');
 await shot(local?'local-create':'create');
 await click('#sheetAccept');
 if(!local){
  await until("document.getElementById('sheetHeading').textContent.includes('확인')");
  assert.equal(writes,0);await click('#sheetAccept');
  await until("document.getElementById('smeta').innerText.includes('구글 저장됨')");
  assert.deepEqual(people,[staff[0]]);
 }
 await until("!!document.querySelector('#ownbox')");
 await run("document.querySelector('#smeta').scrollIntoView({block:'center'});true");
 await shot(local?'local-edit':'edit');
 const cell='input[data-or="1"][data-oc="0"]';
 await value(cell,'수정 중');
 if(local){
  await w.reload();await wait(800);
  assert.ok(await run("localStorage.getItem('work-dash-v2').includes('수정 중')"));
  assert.equal(writes,0);w.destroy();return;
 }
 await until("document.getElementById('smeta').innerText.includes('구글 저장됨')");
 assert.equal(file.rows[1][0],'수정 중');
 await click('[data-cloud=options]');await until('!!document.querySelector("[name=share]")');
 await click('[name=share][value=all]');await click('[name=safe]');await click('#sheetAccept');
 await click('#sheetAccept');await wait(130);assert.deepEqual(people,staff);
 offline=true;await value(cell,'오프라인');
 await until("document.getElementById('smeta').innerText.includes('원활하지')");
 assert.equal(file.rows[1][0],'수정 중');
 await shot('offline');
 offline=false;await run("window.dispatchEvent(new Event('online'))");
 await until("document.getElementById('smeta').innerText.includes('구글 저장됨')");
 assert.equal(file.rows[1][0],'오프라인');
 delay=300;await value(cell,'중간');await click('[data-cloud=sync]');await wait(50);await value(cell,'마지막');
 await until("document.getElementById('smeta').innerText.includes('구글 저장됨')");
 assert.equal(file.rows[1][0],'마지막');delay=0;
 file.rows[1][1]='다른 칸';await value(cell,'내 입력');
 await until("document.getElementById('smeta').innerText.includes('구글 저장됨')");
 assert.deepEqual(file.rows[1].slice(0,2),['내 입력','다른 칸']);
 file.rows[1][0]='다른 교사';await value(cell,'내 초안');
 await until("!!document.querySelector('[data-cloud=resolve]')");
 assert.ok(await run("document.getElementById('smeta').innerText.includes('원본과 다름')"));
 assert.ok(await run("[...document.querySelectorAll('.localbadge,.mlocal')].every(e=>!e.textContent.includes('수정 충돌'))"));
 assert.equal(await run('document.querySelector('+JSON.stringify(cell)+').value'),'내 초안');
 await shot('conflict');
 assert.equal(file.rows[1][0],'다른 교사');
 await click('[data-cloud=resolve]');await click('#sheetAccept');await wait(180);
 assert.ok(await run("localStorage.getItem('work-dash-v2').includes('내 초안')"));
 assert.equal(await run('document.querySelector('+JSON.stringify(cell)+').value'),'다른 교사');
 await click('[data-owndel]');await click('#sheetAccept');await wait(150);
 assert.ok(file);await click('#sheetOpen');await until("document.getElementById('schoolFiles')?.options.length===2");
 await run("document.getElementById('schoolFiles').selectedIndex=1");await click('#sheetForm input[type=checkbox]');await click('#sheetAccept');
 await until('!!document.querySelector("[data-cloud=sync]")');
 assert.equal(await run('document.querySelector('+JSON.stringify(cell)+').value'),'다른 교사');
 // 내 계정 드라이브에 만든 시트는 학교 공유 폴더로 옮길 수 있다(학교 폴더가 있는 학교에서만 단추가 보인다).
 assert.equal(await run('!!document.querySelector("[data-cloud=toSchool]")'),false);
 if(width===1366){
  teamOn=true;moved=[];await w.reload();
  await until("document.querySelector('#sheetOpen')?.offsetWidth>0");
  await click('#sheetOpen');await until("document.getElementById('schoolFiles')?.options.length===2");
  await run("document.getElementById('schoolFiles').selectedIndex=1");await click('#sheetForm input[type=checkbox]');await click('#sheetAccept');
  await until('!!document.querySelector("[data-cloud=toSchool]")');
  await run("document.querySelector('#smeta').scrollIntoView({block:'center'});true");
  await shot('to-school');
  await click('[data-cloud=toSchool]');
  await until("document.getElementById('sheetHeading')?.textContent.includes('학교 공유 폴더로 옮길까요')");
  assert.deepEqual(moved,[]);await click('#sheetAccept');
  await until('!document.querySelector("[data-cloud=toSchool]")');
  assert.deepEqual(moved,[id]);teamOn=false;
 }
 w.destroy();
 // 연결이 만료되면(공용 계정은 7일마다 끊길 수 있다) 보던 화면에 안내가 보이고, 관리자는 학교 공용 계정, 교사는 본인 계정으로 다시 연결한다(WD-111 12번).
 async function lost(){
  const on="document.getElementById('sheetConnect').hidden",off='!'+on;
  const seen=q=>run('(()=>{const n=document.querySelector('+JSON.stringify(q)+');return n&&n.checkVisibility()&&n.offsetHeight>0?n.textContent:""})()');
  const connect=async()=>{
   await run('location.hash='+JSON.stringify(managerMode?'set-accounts':'data-sheet'));await until("document.getElementById('sheetConnect').offsetWidth>0");
   assert.equal(await seen('#sheetConnect'),managerMode?'학교 공용 AIEP 연결':'내 AIEP 파일 사용 승인');
   await click('#sheetConnect');await until("!!document.getElementById('sheetAccept')");
   assert.match(await run("document.getElementById('sheetForm').textContent"),managerMode?/지정된 학교 공용 AIEP를 선택/:/본인의 AIEP 계정을 선택/);
   await click('#sheetAccept');await until(on+"&&!document.getElementById('sheetForm')");await wait(150)
  };
  // 관리자 화면을 열면 ‘학교 연결 점검’도 0.25초 뒤 저절로 같은 것을 확인한다. 그 점검이 끝난 다음 누른다.
  const checked=async()=>{await wait(managerMode?400:200);if(managerMode)await until("!document.getElementById('scRun').disabled")};
  const mine=()=>run("JSON.stringify((({events,memos,sheets})=>[events,memos,sheets.length])(JSON.parse(localStorage.getItem('work-dash-v2'))))"),kept=await mine();
  assert.ok(await run(on));
  const own=managerMode?/학교 공용/:/본인 AIEP/;
  // 1) ‘저장 위치 확인’을 눌렀을 때
  await run('location.hash='+JSON.stringify(managerMode?'set-accounts':'data-sheet'));await until("document.getElementById('sheetCheck').offsetWidth>0");await checked();
  await run("document.getElementById('mini-toast')?.setAttribute('hidden','');true");
  expire='checkFolder';await click('#sheetCheck');await until(off);await wait(150);
  assert.match(await seen('#folderCheck'),/다시 연결/,'누른 자리에 안내');
  assert.match(await seen(managerMode?'#adminDriveNote':'#sheetNote'),/연결이 끝났어요/);assert.match(await seen(managerMode?'#adminDriveNote':'#sheetNote'),own);
  await shot((managerMode?'manager':'school')+'-drive-lost');
  // 2) 업무 시트·공유 폴더 화면에서도 같은 구분으로 안내한다.
  await run("location.hash='data-sheet'");await wait(200);assert.match(await seen('#sheetNote'),/연결이 끝났어요/);assert.match(await seen('#sheetNote'),own);
  await run("location.hash='data-folder'");await wait(200);assert.match(await seen('#folderNote'),/연결이 끝났어요/);assert.match(await seen('#folderNote'),own);
  await run("location.hash='req-poll'");await wait(200);assert.match(await seen('#surveyStatus'),/연결이 끝났어요/);
  // 3) 다시 켜도 처음 연결하는 것처럼 안내하지 않는다.
  await w.reload();await until("document.getElementById('sheetNote').textContent.includes('연결이 끝났어요')");
  if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="data-sheet"]')}
  await connect();
  assert.doesNotMatch(await run("document.getElementById('sheetNote').textContent+document.getElementById('adminDriveNote').textContent"),/연결이 끝났어요/);
  assert.doesNotMatch(await seen('#folderCheck'),/다시 연결/);
  // 4) 다른 화면을 보는 동안 만료되면 그 화면에서 알리고, 단추 하나로 다시 연결하는 곳에 간다.
  expire='surveys';await run("location.hash='req-poll'");await until(off);await wait(100);
  assert.match(await seen('#surveyStatus'),own);
  assert.match(await seen('#mini-toast'),/연결이 끝났어요/);await click('#mini-toast button');
  await until("document.getElementById('sheetConnect').offsetWidth>0");
  assert.equal(await run('location.hash'),managerMode?'#set-accounts':'#data-sheet');
  await run("document.getElementById('sheetCancel')?.click();true");await connect();
  // 5) 새로고침 없이 바로 다시 연결해도 ‘먼저 다시 연결해 주세요’가 남지 않는다.
  await run('location.hash='+JSON.stringify(managerMode?'set-accounts':'data-sheet'));await until("document.getElementById('sheetCheck').offsetWidth>0");await checked();
  expire='checkFolder';await click('#sheetCheck');await until(off);await wait(150);assert.match(await seen('#folderCheck'),/다시 연결/);
  await connect();assert.doesNotMatch(await run("document.getElementById('folderCheck').hidden?'':document.getElementById('folderCheck').textContent"),/다시 연결/,'다시 연결한 뒤 예전 안내');
  assert.equal(await mine(),kept,'이 PC의 자료는 그대로')
 }
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const only=require('./only.cjs').only(['teacher','school','manager']); // WD_ONLY로 한 묶음만 볼 수 있다.
 if(only.includes('teacher')){
 for(const n of [1366,390,320]){await check(n);console.log('PASS teacher',n)}
 await check(320,true);assert.deepEqual(errors,[]);console.log('PASS local-only 320 and console');
 }
 schoolOnly=true;
 if(only.includes('school'))for(const n of [1366,390,320]){await check(n);console.log('PASS school folder',n)}
 managerMode=true;
 if(only.includes('manager'))for(const n of [1366,390,320]){await check(n);console.log('PASS manager',n)}
 assert.deepEqual(errors,[]);app.exit(0);
}).catch(e=>{console.error(e,errors);app.exit(1)});
