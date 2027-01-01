'use strict';
// 한 번 넣으면 일정·내 할 일·다른 선생님의 할 일·예산까지 이어지는지 실제 화면에서 본다. 합성 계정과 가상 자료만 쓴다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'one-input-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms)),log=t=>console.log('PASS '+t);
const ids=[randomUUID(),randomUUID(),randomUUID()],mail=['a@school.example','b@school.example','c@school.example'];
const data={actor:ids[0],role:'teacher',people:ids.map((id,i)=>({id,email:mail[i],role:'teacher'})),requests:[],answers:[],events:[]};
let offline=false,away=false;const sent=[],later=[];
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role:'teacher',email:mail[0],windows:true}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:sheets',()=>({enabled:false}));
ipcMain.handle('school:roles',()=>({members:[]}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:setup',()=>({fields:null}));
ipcMain.handle('school:team',(_,op,x)=>{
 if(op==='newRequest'){
  if(offline)return {error:'storage'};
  if(away){later.push(x);return {offline:true,drafts:[],queued:true}}
  assert.equal(x.reviewed,true);sent.push({title:x.title,date:x.date,to:x.targets.map(t=>mail[ids.indexOf(t)])});
  const id=randomUUID();data.requests.push({id,revision:1,author_id:ids[0],due:x.date,title:x.title,kind:x.kind});
  for(const respondent_id of x.targets)data.answers.push({request_id:id,respondent_id,revision:1,answer:null})
 }
 return {data:structuredClone(data),drafts:[]}
});
// 검사하는 사이 자정을 넘겨도 기한이 어긋나지 않게 시작한 날을 기준으로 삼는다.
const day0=new Date(),day=n=>{const t=new Date(day0);t.setDate(t.getDate()+n);return t},iso=t=>t.toLocaleDateString('sv-SE');
const dot=t=>t.getFullYear()+'. '+(t.getMonth()+1)+'. '+t.getDate()+'.',ko=t=>(t.getMonth()+1)+'월 '+t.getDate()+'일';
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,useContentSize:true,width:1366,height:860,webPreferences:{contextIsolation:true,sandbox:true,preload:path.join(__dirname,'../app/preload.cjs'),partition:'one-input'}});
 const js=c=>w.webContents.executeJavaScript(c),errors=[];
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,200))});
 const until=async(q,why)=>{for(let i=0;i<80;i++){if(await js(q))return;await wait(50)}throw Error('대기 실패 '+(why||q)+' '+errors)};
 const text=q=>js('document.querySelector('+JSON.stringify(q)+')?.innerText||""'),click=q=>js('document.querySelector('+JSON.stringify(q)+').click();true');
 await w.loadFile(path.join(__dirname,'../app/index.html'));
 await until('!!document.getElementById("introOK")');await js("document.getElementById('introOK').click();window.confirm=()=>true;true");
 await click('#auto');await click('#auto');
 const key=await js('Object.keys(localStorage).sort((a,b)=>localStorage[b].length-localStorage[a].length)[0]');
 const state=()=>js('JSON.parse(localStorage['+JSON.stringify(key)+'])');
 const seed=async fn=>{await js('('+fn+')('+JSON.stringify(key)+')');await w.reload();await wait(500);await until('!!document.getElementById("spsay")');await js('window.confirm=()=>true;true');await wait(700)};
 await seed(function(key){
  const s=JSON.parse(localStorage[key]);
  s.sheets.find(x=>/업무분장/.test(x.name)).rows=[['이름','직위','부서','담당 업무','장소','이메일'],['가온별','교사','교무부','정보','','a@school.example'],['나래솔','교사','연구부','방송','','b@school.example'],['다은결','교사','생활부','안전','','']];
  s.bud={items:[{id:'b1',kind:'work',name:'학습 지원',b:500000},{id:'b2',kind:'work',name:'독서교육',b:300000},{id:'b3',kind:'cls',name:'학급운영비',b:200000}]};
  localStorage[key]=JSON.stringify(s)
 }.toString());
 const paste=async t=>{await js("location.hash='sched-cal'");await wait(250);await js('('+function(t){const d=document.getElementById('drop');d.value='';const dt=new DataTransfer();dt.setData('text/plain',t);document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}.toString()+')('+JSON.stringify(t)+')');await wait(500)};

 // 이름을 적어 부탁한 일: 다른 선생님의 일은 내 할 일로 저절로 넣지 않고, 내 일은 이름을 빼고 넣는다.
 // 예전에 내 계정으로 골랐지만 표에는 다른 계정인 경우, 확인 전에 '나'로 결정하지 않는다(WD-076).
 const initial=await state();
 await seed(function(key){
  const s=JSON.parse(localStorage[key]),rows=s.sheets.find(x=>/업무분장/.test(x.name)).rows;
  rows[1][5]='c@school.example';s.ui.mates={'가온별':'a@school.example'};delete s.ui.mateBase;delete s.ui.mailOwn;
  localStorage[key]=JSON.stringify(s)
 }.toString());
 assert.equal(await js('myName()'),'');
 assert.deepEqual(await js('[weekWho("가온별"),weekWho("나",true)]'),['가온별','']);
 await paste('가온별 선생님은 '+ko(day(20))+'까지 정보 기기 목록을 보내 주세요.');
 assert.equal((await state()).events.length,initial.events.length);assert.match(await text('#cands'),/가온별 선생님에게 부탁한 일/);
 await click('#clear');await js('document.activeElement?.blur();true');
 const heldPlan=['별빛 축제 운영 계획','1. 개요','일시: '+dot(day(20))+' 10:00','장소: 강당','2. 추진 일정','일시\t추진 내용\t담당',dot(day(10))+'\t안내장 만들기\t가온별',dot(day(12))+'\t음향 점검\t나래솔','3. 업무 분담','역할\t담당자\t세부 내용','사회\t나래솔\t대본 준비','안전\t가온별\t동선 안내'].join('\n');
 await paste(heldPlan);await until('document.getElementById("planmsg").textContent.includes("추가했어요")','계획서 담당자 유지');
 const held=await state();
 assert.equal(held.events.find(x=>x.title==='안내장 만들기')?.owner,'가온별');
 assert.equal(held.checklists[0].items.filter(x=>x.who==='가온별').length,2);
 assert.equal(sent.length,0);
 await seed('(key=>{localStorage[key]='+JSON.stringify(JSON.stringify(initial))+'})');
 log('계정 확인 전에는 쪽지·계획서·주간업무에서 담당자 이름을 유지');
 // 막기만 하지 않고 그 자리에서 본인인지 한 번 묻는다. 취소하면 아무것도 바뀌지 않고, 확인하면 이름으로 남겨 둔 일도 내 일이 된다(WD-078 2번).
 const self=(mail,ui={},more=[])=>seed('(key=>{const s='+JSON.stringify(initial)+',rows=s.sheets.find(x=>/업무분장/.test(x.name)).rows;rows[1][5]='+JSON.stringify(mail)+';rows.push(...'+JSON.stringify(more)+');for(const k of ["mates","mateBase","mateSame","mailOwn"])delete s.ui[k];s.ui.sheetFolders={self:"가온별"};Object.assign(s.ui,'+JSON.stringify(ui)+');localStorage[key]=JSON.stringify(s)})');
 const answer=v=>js('window.asks=[];window.confirm=t=>{asks.push(t);return '+v+'};true'),mineNote='가온별 선생님은 '+ko(day(20))+'까지 정보 기기 목록을 보내 주세요.';
 for(const [mail,ui] of [['c@school.example',{}],['gaon@office.example',{}],['c@school.example',{sheetFolders:null,mates:{'가온별':'a@school.example'}}]]){
  await self(mail,ui);assert.equal(await js('myName()'),'');await paste(mineNote);
  assert.match(await text('#noteMe'),/‘가온별’ 이름으로 적힌 일이 내 일인지/);
  await answer(false);await click('#noteMe [data-iam]');await wait(200);
  assert.equal(await js('myName()'),'');assert.equal((await state()).events.length,initial.events.length);assert.deepEqual((await state()).ui.mates||{},ui.mates||{});
  await answer(true);await click('#noteMe [data-iam]');await until('!document.getElementById("noteMe")','본인 확인');
  assert.ok((await js('asks[0]')).includes(mail)&&/지금 로그인한 계정\(a@school\.example\)/.test(await js('asks[0]')));
  assert.equal(await js('myName()'),'가온별');assert.equal((await state()).events.filter(x=>/정보 기기 목록/.test(x.title)).length,1,mail);
  await seed('(()=>{})');assert.equal(await js('myName()'),'가온별','다시 켜도 묻지 않는다');
  // 그 뒤에 표의 이메일이 또 바뀌면 다시 묻는다.
  await seed('(key=>{const s=JSON.parse(localStorage[key]);s.sheets.find(x=>/업무분장/.test(x.name)).rows[1][5]="b2@school.example";localStorage[key]=JSON.stringify(s)})');assert.equal(await js('myName()'),'');
 }
 await self('c@school.example');await paste(heldPlan);await until('document.getElementById("planmsg").textContent.includes("추가했어요")','계획서');
 assert.equal((await state()).events.find(x=>x.title==='안내장 만들기')?.owner,'가온별');await answer(true);await click('#plansend [data-iam]');await wait(300);
 const own=await state();assert.equal(own.events.find(x=>x.title==='안내장 만들기')?.owner,'나');assert.equal(own.events.find(x=>x.title==='음향 점검')?.owner,'나래솔');
 assert.deepEqual(own.checklists[0].items.map(x=>x.who).sort(),['나','나','나래솔','나래솔']);assert.equal(sent.length,0);
 // 표에 내 이름과 내 계정이 함께 적혀 있으면 묻지 않는다. 업무별로 두 줄이거나 다른 줄이 같은 이메일을 써도 같다(WD-078 2·3번).
 const line=(n,m)=>[n,'교사','','체육','',m];
 for(const more of [[line('가온별','a@school.example')],[line('교무실','a@school.example')]]){await self('a@school.example',{},more);assert.equal(await js('myName()'),'가온별');assert.deepEqual(await js('[weekWho("가온별"),weekWho("나",true)]'),['나','가온별'])}
 // 이름이 같은 다른 사람일 수 있으면 주간업무에 내 이름만 붙이고, 내 일로 담는 것은 한 번 확인받는다. 표가 달라지면 다시 묻는다.
 await self('',{},[line('가온별','')]);assert.equal(await js('myName()'),'');assert.deepEqual(await js('[weekWho("가온별"),weekWho("나",true)]'),['가온별','가온별']);
 await answer(false);assert.match(await js('setMyName("가온별")'),/같은 이름이 둘/);assert.equal(await js('myName()'),'');
 await answer(true);assert.equal(await js('setMyName("가온별")'),'');assert.equal(await js('myName()'),'가온별');
 await seed('(key=>{const s=JSON.parse(localStorage[key]);s.sheets.find(x=>/업무분장/.test(x.name)).rows[1][5]="c@school.example";localStorage[key]=JSON.stringify(s)})');assert.equal(await js('myName()'),'');
 // 두 줄이 모두 다른 계정이면 이름만 보고 내 일정으로 보내지 않는다.
 await self('c@school.example',{},[line('가온별','b2@school.example')]);assert.equal(await js('weekWho("나",true)'),'');
 // 이름이 같은 줄이 나중에 생겼다가 한 줄만 남아도 다시 확인받는다. 모두 내 업무라고 확인했던 줄이면 하나를 지워도 묻지 않는다(WD-079).
 const put=mails=>js('(()=>{const s=JSON.parse(localStorage['+JSON.stringify(key)+']).sheets.map(x=>/업무분장/.test(x.name)?{...x,rows:[x.rows[0],...'+JSON.stringify(mails.map(m=>line('가온별',m)))+']}:x);return saveLists({sheets:s})})()'),me=()=>js('myName()');
 for(const ui of [{},{sheetFolders:null,mates:{'가온별':'a@school.example'},mateBase:{'가온별':''}}]){
  await self('',ui);assert.equal(await me(),'가온별');await put(['','']);assert.equal(await me(),'');await put(['']);assert.equal(await me(),'');await seed('(()=>{})');assert.equal(await me(),'');assert.equal(await js('selfAsk()'),'가온별');
  await answer(true);assert.equal(await js('setMyName("가온별")'),'');assert.equal((await js('asks')).length,1);assert.equal(await me(),'가온별');
  await put(['','']);await answer(true);assert.equal(await js('setMyName("가온별")'),'');assert.equal(await me(),'가온별');await put(['']);assert.equal(await me(),'가온별');await seed('(()=>{})');assert.equal(await me(),'가온별')
 }
 // 모두 확인한 뒤에 또 다른 줄이 생겼으면 그 확인은 맞지 않는다.
 await self('',{},[line('가온별','')]);await answer(true);await js('setMyName("가온별")');await put(['','','']);await put(['']);assert.equal(await me(),'');await put(['a@school.example']);assert.equal(await me(),'가온별');
 // 확인받은 줄을 지우면 남은 줄만 확인된 것이다. 이름이 같은 새 줄을 넣어 전과 같은 모양이 되어도 다시 묻는다(WD-080).
 for(const mine of ['a@school.example','']){
  await self(mine,{},[line('가온별','')]);await answer(true);assert.equal(await js('setMyName("가온별")'),'');await put([mine]);assert.equal(await me(),'가온별');
  await put([mine,'']);assert.equal(await me(),'');await put(['']);assert.equal(await me(),'');await seed('(()=>{})');assert.equal(await me(),'');
  await paste(mineNote);assert.ok(await text('#noteMe'));assert.equal((await state()).events.filter(x=>/정보 기기 목록/.test(x.title)).length,0);
  await answer(true);await click('#noteMe [data-iam]');await until('!document.getElementById("noteMe")','본인 확인');assert.equal((await state()).events.filter(x=>/정보 기기 목록/.test(x.title)).length,1);await seed('(()=>{})');assert.equal(await me(),'가온별')
 }
 // 내 이름이 표에서 빠졌다가 다시 들어와도 같다. 빠져 있는 동안에도 묻지 않고 담지 않는다.
 await self('');assert.equal(await me(),'가온별');await put([]);assert.equal(await me(),'');await paste(mineNote);assert.ok(await text('#noteMe'));assert.equal((await state()).events.filter(x=>/정보 기기 목록/.test(x.title)).length,0);
 await put(['']);await seed('(()=>{})');assert.equal(await me(),'');await put(['a@school.example']);assert.equal(await me(),'가온별');
 // 0.1.88까지의 자료는 처음 한 번 확인받는다. 표에 내 계정이 적혀 있으면 묻지 않는다.
 const old=()=>seed('(key=>{const s=JSON.parse(localStorage[key]);delete s.ui.mateIn;localStorage[key]=JSON.stringify(s)})');
 await self('a@school.example');await old();assert.equal(await me(),'가온별');
 await self('');await old();assert.equal(await me(),'');await answer(true);assert.equal(await js('setMyName("가온별")'),'');assert.equal(await me(),'가온별');await seed('(()=>{})');assert.equal(await me(),'가온별');
 await seed('(key=>{localStorage[key]='+JSON.stringify(JSON.stringify(initial))+'})');
 log('내 이름이 표와 어긋나면 그 자리에서 한 번 확인하고 이어 가기');
 const ownBefore=(await state()).events.length;
 await paste('나래솔 선생님은 '+ko(day(20))+'까지 방송 장비 점검표를 작성해 주세요.');
 assert.equal((await state()).events.length,ownBefore,'다른 선생님의 일');assert.match(await text('#cands'),/나래솔 선생님에게 부탁한 일로 보여요/);
 await paste('가온별 선생님은 '+ko(day(20))+'까지 정보 기기 목록을 보내 주세요.');
 assert.deepEqual((await state()).events.slice(ownBefore).map(e=>[e.cal,e.date,e.title]),[['me',iso(day(20)),'정보 기기 목록 보내기']]);
 await click('#undoNote');await wait(250);assert.equal((await state()).events.length,ownBefore);
 await click('#clear');await js('document.activeElement?.blur();true');
 log('이름을 적어 부탁한 일은 그 사람 것으로 읽음');

 // 담당 칸에 이름 대신 맡은 자리를 적은 계획서도 업무분장표에서 사람을 찾는다. 제목 속 ‘교무’는 담당으로 보지 않는다.
 {const kept=[sent.length,data.requests.length,data.answers.length],was=await js('localStorage['+JSON.stringify(key)+']');
  await seed(function(key){const s=JSON.parse(localStorage[key]),R=s.sheets.find(x=>/업무분장/.test(x.name)).rows;R[2][1]='교무부장';R[3][1]='6-1 담임';s.events=[];s.checklists=[];localStorage[key]=JSON.stringify(s)}.toString());
  const roles=['달빛 축제 운영 계획','일시: '+dot(day(20))+' 10:00','추진 일정','일시\t추진 내용\t담당',dot(day(10))+'\t교무 회의 자료 만들기\t교무',dot(day(12))+'\t교무 안건 모으기\t','업무 분담','역할\t담당자','동선 안내\t6학년 담임','음향 점검\t교무, 다은결'].join('\n');
  await paste(roles);await until('document.getElementById("planmsg").textContent.includes("추가했어요")','자리로 적은 계획서');
  const s=await state(),it=s.checklists[0].items.map(i=>i.who+':'+i.text.replace(/^.*까지 /,'')).sort();
  assert.equal(s.events.find(e=>e.title==='교무 회의 자료 만들기').owner,'나래솔');assert.ok(!/나래솔/.test(s.events.find(e=>e.title==='교무 안건 모으기').owner));
  assert.deepEqual(it,['나래솔:교무 회의 자료 만들기','나래솔:음향 점검','다은결:동선 안내','다은결:음향 점검']);
  await js('localStorage['+JSON.stringify(key)+']='+JSON.stringify(was)+';true');await w.reload();await wait(500);await until('!!document.getElementById("spsay")');await js('window.confirm=()=>true;true');await wait(700);
  [sent.length,data.requests.length,data.answers.length]=kept;
  log('담당 칸의 맡은 자리(교무·6학년 담임)도 사람에게 배정')}
 // 계획서 글 하나를 붙여넣으면 일정, 내 할 일, 다른 선생님의 할 일로 나뉜다.
 const plan=['별빛 축제 운영 계획','1. 개요','일시: '+dot(day(20))+' 10:00','장소: 강당','2. 추진 일정','일시\t추진 내용\t담당',dot(day(10))+'\t안내장 만들기\t가온별',dot(day(12))+'\t음향 점검\t나래솔','3. 업무 분담','역할\t담당자\t세부 내용','사회\t나래솔\t대본 준비','안전\t다은결\t동선 안내'].join('\n');
 await paste(plan);await until('document.getElementById("planmsg").textContent.includes("추가했어요")','계획서 자동 등록');
 let s=await state();
 assert.deepEqual(s.events.map(e=>[e.cal,e.date,e.title,e.owner]).sort((a,b)=>a[1].localeCompare(b[1])),[['school',iso(day(10)),'안내장 만들기','나'],['school',iso(day(12)),'음향 점검','나래솔'],['school',iso(day(20)),'별빛 축제','']]);
 assert.deepEqual(s.checklists[0].items.map(i=>i.who+':'+i.text.replace(/^.*까지 /,'')),['나래솔:사회 - 대본 준비','다은결:안전 - 동선 안내','나:안내장 만들기','나래솔:음향 점검']);
 assert.match(await js("location.hash='home';document.getElementById('todo').textContent"),/안내장 만들기/);
 log('계획서 글을 붙여넣으면 주간업무·내 할 일·선생님별 배정에 한 번에 등록');
 await js("location.hash='data-plan'");await wait(250);
 // 계정을 아는 선생님의 일은 등록하자마자 간다. 모르는 선생님만 고르는 칸에 남는다.
 await until('document.querySelector("#plansend").innerText.includes("계정을 고르면 보낼 수 있어요")','아는 계정에는 바로 보냄');
 assert.deepEqual(sent.map(x=>x.to.join()),['b@school.example','b@school.example']);
 assert.match(await text('#plansend'),/다은결[\s\S]*동선 안내/);assert.doesNotMatch(await text('#plansend [data-assign]'),/나래솔/);
 fs.writeFileSync(path.join(out,'assign.png'),(await w.webContents.capturePage()).toPNG());
 // 계정을 모르는 선생님은 한 번 고르면 기억한다.
 await js("{const s=document.querySelector('[data-mate]');s.value='c@school.example';s.dispatchEvent(new Event('change',{bubbles:true}))}true");
 await until('document.querySelector("#plansend").innerText.includes("선생님 1명에게 보내기")');
 offline=true;await click('#plansend [data-assigngo]');await wait(500);
 assert.equal((await state()).checklists[0].items.filter(i=>i.sent).length,2,'보내지 못했으면 보냈다고 적지 않음');
 offline=false;await until('!!document.querySelector("#plansend [data-assigngo]:not([disabled])")');await click('#plansend [data-assigngo]');
 await until('!document.querySelector("#plansend [data-assign]")','모두 보낸 뒤 사라짐');
 assert.deepEqual(sent.map(x=>[x.title,x.date,x.to.join()]).sort(),[['별빛 축제 · 사회 - 대본 준비',iso(day(20)),'b@school.example'],['별빛 축제 · 안전 - 동선 안내',iso(day(20)),'c@school.example'],['별빛 축제 · 음향 점검',iso(day(12)),'b@school.example']].sort());
 s=await state();assert.equal(s.ui.mates['다은결'],'c@school.example');assert.ok(s.checklists[0].items.filter(i=>i.who!=='나').every(i=>i.sent&&i.req));
 log('단추 한 번으로 맡은 선생님들께 할 일 보내기, 두 번 보내지 않음, 실패하면 그대로');
 data.answers.find(a=>a.request_id===data.requests.find(r=>/음향/.test(r.title)).id).answer='done';
 await click('#teamRefresh');await until('JSON.parse(localStorage['+JSON.stringify(key)+']).checklists[0].items.some(i=>/음향/.test(i.text)&&i.done)');
 assert.equal((await state()).checklists[0].items.filter(i=>i.done).length,1);
 log('받은 선생님이 끝내면 내 체크리스트도 완료');

 // 업무분장표에 없는 이름은 말없이 빠지지 않는다.
 await paste(['달빛 음악회 운영 계획','1. 추진 일정','일시\t추진 내용\t담당',dot(day(15))+'\t무대 꾸미기\t김가상','2. 업무 분담','역할\t담당자\t세부 내용','조명\t이가상\t조명 점검'].join('\n'));
 assert.match(await js('document.getElementById("planmsg").textContent'),/업무분장표에 없는 이름\(김가상, 이가상\)/);
 log('업무분장표에 없는 이름은 빠졌다고 알림');

 // 사람마다 맡은 일이 적힌 쪽지
 await paste(ko(day(8))+'까지 준비해 주세요. 가온별 선생님은 명단 정리, 나래솔 선생님은 의자 배치 부탁드립니다.');
 s=await state();const mine=s.events.find(e=>e.cal==='me');assert.ok(mine,await text('#cands'));assert.deepEqual([mine.title,mine.date],['명단 정리',iso(day(8))]);
 assert.equal(sent.length,3,'다른 선생님 몫은 누르기 전에 보내지 않음');
 await js("document.querySelector('#cands details').open=true");await click('#cands [data-assigngo]');await until('!document.querySelector("#cands [data-assign]")');
 assert.deepEqual([sent[3].title,sent[3].date,sent[3].to],['쪽지 · 의자 배치',iso(day(8)),['b@school.example']]);
 log('쪽지에서 내가 맡은 일만 내 할 일로, 다른 선생님 몫은 골라 보내기');

 // 일을 먼저 적고 맡은 사람을 뒤에 적은 쪽지. 주제와 같은 제목은 겹쳐 쓰지 않고, 내 기한은 내 일에만 쓴다(다른 선생님 일은 행사 날을 따른다).
 // 주말이면 기한을 한 번 확인받으므로 평일을 고른다.
 const wd=n=>{let t=day(n);while([0,6].includes(t.getDay()))t=day(++n);return t},d18=wd(18),d22=wd(22),d26=wd(26);
 await click('#clear');let had=(await state()).events.map(e=>e.id),n0=sent.length;
 await paste('별빛 발표회 안내드립니다. '+ko(d22)+' 10시 강당에서 별빛 발표회를 합니다. 상장은 나래솔 선생님이 준비하고, 무대는 다은결 선생님이 준비해 주세요. 가온별 선생님은 '+ko(d18)+'까지 사회 원고를 보내 주세요.');
 s=await state();
 assert.deepEqual(s.events.filter(e=>!had.includes(e.id)).map(e=>[e.cal,e.date,e.time,e.title]).sort((x,y)=>x[1].localeCompare(y[1])),
  [['me',iso(d18),'','사회 원고 보내기'],['school',iso(d22),'10:00','별빛 발표회']],await text('#cands'));
 assert.match(await text('#cands'),/다른 선생님이 맡은 일 2건/);
 await js("document.querySelector('#cands details').open=true");
 assert.match(await text('#cands [data-assign]'),/상장 준비[\s\S]*무대 준비/);
 await click('#cands [data-assigngo]');await until('!document.querySelector("#cands [data-assign]")');
 assert.deepEqual(sent.slice(n0).map(x=>[x.title,x.date,x.to]),[['쪽지 · 상장 준비',iso(d22),['b@school.example']],['쪽지 · 무대 준비',iso(d22),['c@school.example']]]);
 assert.deepEqual(await js('noteRoles("자료는 나래솔 선생님이 보내셨습니다. 내일은 다은결 선생님이 출장입니다.",["나래솔","다은결"])'),[],'이미 한 일과 부재는 맡긴 일이 아니다');
 log('‘○○은 △△ 선생님이 준비’라고 풀어 쓴 쪽지에서도 맡은 일을 읽음');
 // 기한 없이 역할만 적힌 안내에서도 내 몫은 내 할 일로 담는다.
 await click('#clear');had=(await state()).events.map(e=>e.id);
 await paste(['한마음 잔치 준비 역할 안내 ('+ko(d26)+')','- 조명: 나래솔','- 사회: 가온별'].join('\n'));
 s=await state();
 assert.deepEqual(s.events.filter(e=>!had.includes(e.id)).map(e=>[e.cal,e.kind,e.date,e.title]).sort(),
  [['me','마감',iso(d26),'사회 · 한마음 잔치 준비 역할 안내'],['school','일정',iso(d26),'한마음 잔치 준비 역할 안내']],await text('#cands'));
 await click('#clear');
 log('역할만 적힌 안내에서도 내 몫은 내 할 일로');

 // 쓴 돈을 쪽지 칸이나 예산 칸에 말로 적기
 await paste('어제 학습 지원에서 색종이 12,000원 샀어');
 s=await state();assert.deepEqual(s.spends.map(x=>[x.kind,x.biz,x.title,x.amt,x.date]),[['work','학습 지원','색종이',12000,iso(day(-1))]]);
 assert.match(await text('#cands'),/예산에 넣었어요[\s\S]*남은 돈 488,000원/);
 await js("location.hash='data-budget'");await wait(250);
 const say=async t=>{await js("document.getElementById('spsayt').value="+JSON.stringify(t)+";document.getElementById('spsay').requestSubmit()");await wait(200)};
 await say('책갈피 9,000원 샀어');assert.equal((await state()).spends.length,1,'사업을 모르면 묻는다');
 await click('[data-biz="work|독서교육"]');await wait(200);
 fs.writeFileSync(path.join(out,'say.png'),(await w.webContents.capturePage()).toPNG());
 await say('책갈피 3천원, 학급운영비 간식 2만원 썼어');
 s=await state();assert.deepEqual(s.spends.map(x=>x.biz+':'+x.title+':'+x.amt).sort(),['독서교육:책갈피:3000','독서교육:책갈피:9000','학급운영비:간식:20000','학습 지원:색종이:12000'].sort());
 log('말로 적으면 사업을 찾아 등록, 한 번 고른 사업은 기억, 여러 건 한 번에');
 await click('[data-sayundo]');await wait(200);assert.equal((await state()).spends.length,3);
 await say('색종이 3,000원짜리 5개 샀어');assert.equal((await state()).spends.length,3,'합친 값인지 모르면 넣지 않는다');
 await click('[data-sayfix]');await wait(200);assert.match(await text('#spconf'),/15,000원[\s\S]*3,000원/);
 assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'가로로 넘치지 않음');
 log('등록 취소, 모호한 금액은 확인 칸으로');
 // 같은 내역을 또 적고 더 넣지 않기로 하면, 넣지 않았다고 알린다.
 await js("location.hash='data-budget'");await wait(250);await js('window.confirm=()=>false;true');
 await say('어제 학습 지원에서 색종이 12,000원 샀어');assert.equal((await state()).spends.length,3);
 assert.match(await text('#sayout'),/색종이 12,000원은 넣지 않았어요/);await js('window.confirm=()=>true;true');
 log('같은 내역을 더 넣지 않으면 그렇게 알림');

 // 예산을 넘기면 넘긴 만큼 알린다.
 await say('독서교육 전집 400,000원 샀어');assert.match(await text('#sayout'),/예산보다 [\d,]+원 더 썼어요/);
 await click('[data-sayundo]');await wait(200);
 log('예산을 넘긴 지출은 바로 알림');
 // 쓴 돈과 할 일이 한 글에 있으면 예산과 일정에 나눠 넣는다.
 {
  const b=await state();await paste('학습 지원 도화지 7,000원 샀고 '+ko(day(18))+'까지 정산서 제출해야 해');const n=await state();
  assert.deepEqual(n.spends.filter(x=>!b.spends.some(y=>y.id===x.id)).map(x=>[x.biz,x.title,x.amt]),[['학습 지원','도화지',7000]]);
  assert.deepEqual(n.events.slice(b.events.length).map(e=>[e.date,e.title]),[[iso(day(18)),'정산서 제출']]);
  log('쓴 돈과 할 일이 섞인 글은 예산과 일정에 함께 등록');
 }
 // 뒤에 환불이 따라오거나 다른 선생님이 산 것은 예산에 바로 넣지 않고 묻는다. 할 일은 그대로 넣는다.
 for(const [t,why] of [['학습 지원 도화지 7,100원 샀는데 환불해야 해. '+ko(day(18))+'까지 결과표 제출해 주세요',/환불이나 취소/],['나래솔 선생님이 학습 지원 도화지 7,200원 샀고 '+ko(day(17))+'까지 명단표 제출해 주세요',/‘나래솔 선생님’/],['나래솔이 학습 지원 도화지 7,300원 샀어',/‘나래솔’/]]){
  const b=(await state()).spends.length;await paste(t);assert.equal((await state()).spends.length,b,t);
  assert.match(await js('document.getElementById("spnote").textContent+document.getElementById("cands").textContent'),why,t)
 }
 {
  const b=(await state()).spends.length;await js("document.querySelector('[data-saybiz]').click();true");await wait(200);assert.equal((await state()).spends.length,b+1,'고르면 넣는다');
  await js("document.querySelector('[data-sayundo]').click();true");await wait(200);
  // 산 것이 둘이고 할 일이 이어져도 모두 넣는다. 나누지 못하면 예산에 넣지 않았다고 알린다.
  await paste('학습 지원 도화지 7,400원 샀고 학습 지원 가위 5,100원도 샀어. '+ko(day(16))+'까지 물품표 제출해 주세요');
  const n=await state();assert.deepEqual(n.spends.slice(0,n.spends.length-b).map(x=>x.amt).sort(),[5100,7400]);
  await js("document.getElementById('drop').value='';true");
  // ‘씀’ 뒤에 예산 이름이 오거나 ‘법인카드’로 끝나도 예산이다. 달력에 넣지 않는다.
  const e=(await state()).events.length,p=(await state()).spends.length;
  await paste('오늘 간식비 2,700원 씀 학급운영비');await paste('학습 지원 풀 외 3건 3,900원 법인카드');
  const m=await state();assert.equal(m.events.length,e);assert.deepEqual(m.spends.slice(0,m.spends.length-p).map(x=>x.biz+x.amt).sort(),['학급운영비2700','학습 지원3900'].sort());
  log('환불·다른 선생님의 지출은 묻고, 여러 지출과 할 일은 함께 등록');

  // 바깥 검토(v0.1.78) 1차: 받는 사람, 연가의 주인, 날씨, 줄임말, 짧은 기간
  const mark=d=>(d.getMonth()+1)+'월 '+d.getDate()+'일',mon=day(((8-new Date().getDay())%7||7)+7),plus=n=>new Date(mon.getFullYear(),mon.getMonth(),mon.getDate()+n);
  const count=async t=>{const n=(await state()).events.length;await paste(t);await wait(200);return (await state()).events.length-n};
  for(const t of ['다은결 선생님, '+mark(mon)+'까지 안전점검표 보내 주세요.','다은결 쌤 '+mark(mon)+'까지 비품 점검표 보내 주세요.','다은결 선생님,\n'+mark(mon)+'까지 소방 점검표 보내 주세요.',
    mark(mon)+' 14시 가을 체육대회 (비 오면 강당에서 진행)',mark(mon)+'('+'월)~'+mark(plus(3))+'(금) 진로 체험',mark(mon)+'~'+mark(plus(3))+' 중 하루 상담 주간'])assert.equal(await count(t),0,t);
  assert.equal(await count('가온별 선생님, '+mark(mon)+'까지 교구 목록 보내 주세요.'),1);
  assert.equal(await count(mark(mon)+'(월)~'+plus(3).getDate()+'일(목) 독서 주간 운영'),4);
  await paste(mark(plus(1))+' 나래솔 연가입니다');await paste('나래솔 쌤 '+mark(plus(2))+' 조퇴입니다');await paste(mark(plus(3))+' 병가입니다');await wait(200);
  const own=(await state()).events.filter(e=>/(?:연가|조퇴|병가)$/.test(e.title)).map(e=>e.title+'|'+e.cal).sort();
  assert.deepEqual(own,['나래솔 연가|school','나래솔 쌤 조퇴|school','병가|me'].sort());
  const localState=await state();
  for(const e of localState.events.filter(e=>/^나래솔.*(?:연가|조퇴)$/.test(e.title))){
   assert.equal(localState.ui.weekPc[e.id],2,'연결 전 다른 교사의 일정은 내 업무로 바꾸지 않고 이 PC에만 둔다');
   assert.equal(localState.ui.weekSent?.at?.[e.id],undefined)
  }
  // ‘…, 안 합니다’는 여러 번 그대로 등록해도 배우지 않는다.
  assert.deepEqual(await js("[okTeach('동아리 활동, 안 합니다.'),okTeach('독서 활동. 하지 않습니다.'),okTeach('체육대회 (비 오면 강당)'),okTeach('준비물 없음')].map(x=>x.length)"),[0,0,0,1]);
  log('받는 사람·연가의 주인을 가리고, 날씨에 달린 일정은 묻고, 짧은 기간은 날마다 등록');

  // 바깥 검토(v0.1.78) 2차: 백 원 단위, 조사 없는 다른 사람 지출, 학년 범위, 띄어 쓴 이름, 모르는 이름, 예산표
  const say=t=>js('spendSay('+JSON.stringify(t)+').map(x=>x.title+x.amt)');
  // 물건마다 금액 뒤에 적은 사업은 그 물건의 것이다. 끝에 한 번 적은 사업은 전처럼 모두에 쓰고, 하나에만 적었으면 나머지는 묻는다.
  const biz=t=>js('spendSay('+JSON.stringify(t)+').map(x=>[x.title,x.amt,x.biz,x.doubt.length])');
  assert.deepEqual(await biz('어제 색도화지 32,000원 학급운영비로 샀고 동화책 12권 148,000원은 독서교육으로 결제했어'),[['색도화지',32000,'cls|학급운영비',0],['동화책 12권',148000,'work|독서교육',0]]);
  assert.deepEqual((await biz('자석 3,000원, 깃발 5,000원 학습 지원에서 샀어')).map(x=>x[2]),['work|학습 지원','work|학습 지원']);
  assert.deepEqual((await biz('자석 3,000원 학습 지원으로 샀고 깃발 5,000원 샀어')).map(x=>x[2]),['work|학습 지원','']);
  assert.deepEqual((await biz('자석 3,000원 문구점에서 샀고 깃발 5,000원 독서교육으로 샀어')).map(x=>x[2]),['work|독서교육','work|독서교육']);
  assert.deepEqual(await say('풀 3천원, 가위 5천5백원, 도화지 1.2만원 오늘 샀어'),['풀3000','가위5500','도화지12000']);
  assert.deepEqual(await say('풀 오천원, 가위 만 이천원, 도화지 3만5천5백원, 색지 5백원 샀어'),['풀5000','가위12000','도화지35500','색지500']);
  assert.equal(await js("plainWon('몇천원 수만원 만원 버스비')"),'몇천원 수만원 10000원 버스비');
  assert.deepEqual(await js("['나래솔 쌤 학습 지원 보드마카 18,000원 결제함','나래솔 보드마카 18,000원 결제함','어제 다은결 부장님 간식 9,000원 샀음'].map(t=>!!spOther(t))"),[true,true,true]);
  assert.deepEqual(await js("['학년 부장 협의회 간식 3만원 샀어','가온별 색종이 3,000원 샀어','제가 나래솔 쌤 선물 3,000원 샀어'].map(t=>spOther(t))"),['','','']);
  const dutyWas=(await state()).sheets.find(x=>/업무분장/.test(x.name)).rows;
  const putDuty=rows=>seed('(key=>{const s=JSON.parse(localStorage[key]);s.sheets.find(x=>/업무분장/.test(x.name)).rows='+JSON.stringify(rows)+';localStorage[key]=JSON.stringify(s)})');
  await putDuty([['이름','직위','부서','담당 업무','장소','이메일'],['백하린','5학년 1반 담임','교원','','',''],['송별하','5학년 2반 담임','교원','','',''],['임도윤','6학년 담임','교원','','',''],['최민','4학년 담임','교원','','','']]);
  const people=await js("['5~6학년 담임','4, 6학년 담임','5학년 담임','백 하 린','백 하린 선생님','최 민','최 민속놀이'].map(t=>whoIn(t).join())");
  await putDuty(dutyWas);
  // 붙여넣은 계획서에 띄어 쓴 이름이나 모르는 이름이 섞여도 담당을 나누고, 모르는 이름은 알린다.
  await paste(['2026학년도 가상 발표회 운영 계획','1. 일시: '+ko(day(23)),'2. 장소: 시청각실','3. 역할 분담','재료 배부: 박서연','방송 송출: 나 래 솔','다은결: 안전 지도','준비물: 고무줄'].join('\n'));
  assert.deepEqual((await state()).checklists.flatMap(c=>c.items.map(i=>i.who+':'+i.text)).filter(x=>/송출|안전 지도/.test(x)).sort(),['나래솔:방송 송출','다은결:안전 지도']);
  assert.match(await js('document.getElementById("planmsg").textContent'),/없는 이름\(박서연\)/);
  assert.deepEqual(people,['백하린,송별하,임도윤','최민,임도윤','백하린,송별하','백하린','백하린','최민','']);
  assert.deepEqual(await js("planStrangers([['3. 역할 분담'],['재료 배부: 박서연'],['정하늘: 뒷정리'],['장소: 시청각실'],['준비물: 고무줄'],['안내: 나래솔']])"),['박서연','정하늘']);
  const L=await js("budgetList([['2027년 예산 현황 (단위: 원)'],['연번','세부사업','예산현액','집행액','잔액'],['1','가상 독서','300,000','45,000','255,000'],['2','가상 과학','200,000','-','200,000'],['','합계','500,000','45,000','455,000']])");
  assert.deepEqual(L.map(x=>[x.n,x.b,x.x]),[['가상 독서',300000,45000],['가상 과학',200000,0]]);
  assert.equal(await js("budgetList([['예산과목','품명','수량','단가','금액'],['운영비','색종이','2','3,000','6,000']])"),null);
  assert.deepEqual(await js("budgetList([['사업명','배정액(천원)'],['가상 체육','1,200'],['가상 음악','30 0'],['가상 미술','500']]).map(x=>x.n+x.b)"),['가상 체육1200000','가상 미술500000']);
  // 잔액과 맞지 않는 줄은 틀린 금액 대신 비워 두고, 한 칸으로 붙은 머리줄과 벌어진 이름은 풀어 읽는다.
  const G=await js("(()=>{const L=budgetList([['연번 세 부 사업 예 산 현 액 집 행 액 잔액 비고','','','',''],['1','가 상 과 학 활동','200,000','135,400','1,964,600'],['2','독 서 교육','500,000','','500,000'],['합계','','700,000','135,400','2,464,600']]);return [L.map(x=>[x.n,x.b,x.x]),L.lost.map(x=>x.n)]})()");
  assert.deepEqual(G,[[['독서교육',500000,0]],['가상과학 활동']]);
  // 표를 넣고, 적은 지출이 있는 뒤에 새 표를 다시 넣어도 쓴 돈을 두 번 세지 않는다.
  await js("location.hash='data-budget';showBudgetList(Object.assign([{n:'가상 독서',b:300000,x:45000}],{spent:true}));document.getElementById('budgo').click()");
  const now=()=>js("budParts().work.items.filter(i=>i.name==='가상 독서').map(i=>[i.b,i.x])");
  assert.deepEqual(await now(),[[300000,45000]]);
  await js('saveLists({spends:'+JSON.stringify([{id:'g79',kind:'work',biz:'가상 독서',title:'책',amt:5000,date:iso(day(0))},...(await state()).spends])+'})');
  assert.deepEqual(await now(),[[300000,50000]]);
  await js("showBudgetList(Object.assign([{n:'가상 독서',b:320000,x:50000}],{spent:true}));document.getElementById('budgo').click()");
  assert.deepEqual(await now(),[[320000,50000]]);
  // 5차: 직접 등록한 연수도 묻는 말에 답하고, 담당자가 빈 업무의 인수인계에 상관없는 자료를 섞지 않는다.
  await js("saveLists({trainings:[{id:'t79',name:'아동학대 예방 연수',target:['가온별','나래솔'],extra:[],by:'가온별',mgr:'가온별',done:{'가온별':1}},{id:'t80',name:'청렴 연수',target:['다은결'],extra:[],by:'가온별',done:{}}]})");
  const said=await js("localAnswer('아동학대 예방 연수 누가 아직 안 들었어?')");
  assert.match(said,/아동학대 예방 연수: 나래솔/);assert.doesNotMatch(said,/청렴|다은결/);
  const pack=await js("(()=>{const h=handover({id:'w1',name:'없는 가상 업무',owner:''}),o=handover({id:'w1',name:'없는 가상 업무'});return [h.E,h.C,h.G,h.SH,o.E,o.SH].map(x=>x.length)})()");
  assert.deepEqual(pack,[0,0,0,0,0,0]);
  log('백 원 단위·다른 사람 지출·학년 범위·띄어 쓴 이름을 읽고, 예산표에서 사업별 예산을 정리');
 }
 // 표에 해가 없는 계획서: 요일이 맞으면 넣고, 요일이 어긋난 지난해 계획서는 까닭을 적고 멈춘다.
 {
  const week=d=>'일월화수목금토'[d.getDay()],short=d=>(d.getMonth()+1)+'. '+d.getDate()+'.('+week(d)+')',wrong=d=>(d.getMonth()+1)+'. '+d.getDate()+'.('+'일월화수목금토'[(d.getDay()+6)%7]+')';
  const table=(name,f)=>[name+' 운영 계획','1. 목적: 함께하기','2. 일시: '+dot(day(26))+' 10:00','3. 장소: 강당','4. 추진 일정','일시\t추진 내용\t담당',f(day(22))+'\t안내판 만들기\t가온별',f(day(24))+'\t예행연습\t나래솔'].join('\n');
  let b=(await state()).events.length;await paste(table('은하 발표회',short));await until('document.getElementById("planmsg").textContent.includes("추가했어요")','요일만 적힌 계획서');
  assert.deepEqual((await state()).events.slice(b).map(e=>e.date+' '+e.title).sort(),[iso(day(22))+' 안내판 만들기',iso(day(24))+' 예행연습',iso(day(26))+' 은하 발표회']);
  // 요일이 맞아도 적힌 학년도가 다르면 예전 계획서일 수 있다. 기간 가운데 하루만 표에 있으면 나머지 날을 묻는다.
  b=(await state()).events.length;await paste('2020학년도 '+table('산들 발표회',short).replace('2. 일시: '+dot(day(26))+' 10:00','2. 대상: 모두').replace('안내판 만들기','초대장 만들기').replace('예행연습','무대 점검'));await until('/학년도나 해가/.test(document.getElementById("planmsg").textContent)','예전 학년도');
  await js("location.hash='data-plan'");await wait(200);await click('#plancancel');
  // 기간이 짧고 분명하면 표에 없는 날도 함께 넣는다. ‘중 하루’라고 적히면 날을 고르게 한다.
  let mon=day(20);while(mon.getDay()!==1)mon.setDate(mon.getDate()+1);const at=n=>{const d=new Date(mon);d.setDate(d.getDate()+n);return d};
  const camp=(name,tail)=>[name+' 운영 계획','기간: '+dot(at(0))+' ~ '+dot(at(3))+tail,'일시\t추진 내용\t담당',dot(day(10))+'\t'+name+' 안내장 배부\t가온별',dot(at(0))+'\t'+name+' 개회식\t나래솔'].join('\n');
  await paste(camp('바람 캠프',' 중 하루'));await until('/여러 날/.test(document.getElementById("planmsg").textContent)','고를 날');
  assert.equal((await state()).events.length,b);await js("location.hash='data-plan'");await wait(200);await click('#plancancel');
  await paste(camp('구름 캠프',''));await until('/새 일정 5개/.test(document.getElementById("planmsg").textContent)','기간 전체');
  assert.deepEqual((await state()).events.filter(e=>/구름 캠프/.test(e.title)&&e.date>=iso(at(0))).map(e=>e.date+e.title).sort(),[iso(at(0))+'구름 캠프 개회식',...[1,2,3].map(n=>iso(at(n))+'구름 캠프')]);
  // 이름이 앞에 오는 역할 줄과 시간표의 담당도 사람마다 할 일로 나눈다.
  const last=async()=>(await state()).checklists[0].items.map(x=>x.who+':'+x.text);
  await paste(['별빛 졸업식 운영 계획','일시: '+dot(day(27))+' 10:00','장소: 강당','담당 업무','- 가온별: 사회 대본 작성','- 나래솔: 음향, 영상 준비','- 다은결 선생님: 좌석 배치'].join('\n'));await wait(300);
  assert.deepEqual(await last(),['나:사회 대본 작성','나래솔:음향, 영상 준비','다은결:좌석 배치']);
  await paste(['별빛 공개수업 운영 계획','일자: '+dot(day(28)),'시간\t활동\t담당','09:00~09:20\t등록 안내\t나래솔','09:20~10:00\t공개수업\t가온별'].join('\n'));await wait(300);
  assert.deepEqual(await last(),['나래솔:등록 안내 (09:00~09:20)','나:공개수업 (09:20~10:00)']);
  await paste(['달빛 과학 행사 운영 계획','일시: '+dot(day(27))+' 09:00','담당: 가온별','업무 분장','- 결과 보고('+(day(35).getMonth()+1)+'. '+day(35).getDate()+'.): 나래솔'].join('\n'));await wait(300);
  assert.deepEqual(await last(),['나:전체 담당','나래솔:'+ko(day(35))+'('+'일월화수목금토'[day(35).getDay()]+')까지 결과 보고']);
  log('역할 줄·시간표·짧은 기간이 적힌 계획서도 한 번에 등록');
  b=(await state()).events.length;await paste(table('바다 발표회',wrong));await until('/요일/.test(document.getElementById("planmsg").textContent)','요일이 다른 계획서');
  assert.equal((await state()).events.length,b,'요일이 어긋나면 등록하지 않음');await js("location.hash='data-plan'");await wait(200);await click('#plancancel');
  log('해가 없는 계획서 표는 요일로 확인하고, 어긋나면 멈춤');
 }
 // 제목과 기한이 같은 일을 두 번 맡겨도, 하나를 끝냈다고 둘 다 완료되지 않는다.
 const note=ko(day(9))+'까지 준비해 주세요. 가온별 선생님은 명단 정리, 나래솔 선생님은 화분 정리 부탁드립니다.';
 for(let n=0;n<2;n++){
  await paste(note);await until('!!document.querySelector("#cands [data-assigngo]")','보낼 칸 '+n);
  await js("document.querySelector('#cands details').open=true");await click('#cands [data-assigngo]');await until('!document.querySelector("#cands [data-assign]")')
 }
 const pots=async()=>(await state()).checklists.flatMap(c=>c.items).filter(i=>/화분/.test(i.text));
 assert.equal(new Set((await pots()).map(i=>i.req)).size,2,'요청마다 따로 이어짐');
 data.answers.find(a=>a.request_id===data.requests.find(r=>/화분/.test(r.title)).id).answer='done';
 await click('#teamRefresh');await wait(600);assert.equal((await pots()).filter(i=>i.done).length,1);
 log('같은 제목으로 두 번 맡긴 일은 끝낸 것만 완료');
 // 인터넷이 끊긴 채 보내면 보관했다고 알리고, 제목과 기한이 같은 예전 요청에 잇지 않는다.
 const add=(title,date)=>{const id=randomUUID();data.requests.push({id,revision:1,author_id:ids[0],due:date,title,kind:'check'});data.answers.push({request_id:id,respondent_id:ids[1],revision:1,answer:null});return id};
 const title=data.requests.find(r=>/화분/.test(r.title)).title,older=add(title,iso(day(9)));await click('#teamRefresh');await wait(500);
 await paste(note);await until('!!document.querySelector("#cands [data-assigngo]")','끊긴 채 보낼 칸');
 away=true;await js("document.querySelector('#cands details').open=true");await click('#cands [data-assigngo]');await until('!document.querySelector("#cands [data-assign]")');
 assert.match(await js('document.body.textContent'),/1건을 이 PC에 보관했어요/);
 assert.equal((await pots()).filter(i=>!i.req).length,1,'아직 이어지지 않음');
 away=false;data.answers.find(a=>a.request_id===older).answer='done';await click('#teamRefresh');await wait(600);
 assert.equal((await pots()).filter(i=>i.done).length,1,'예전 요청이 끝나도 완료로 바꾸지 않음');
 const fresh=add(later[0].title,later[0].date);await click('#teamRefresh');await wait(600);
 assert.ok((await pots()).some(i=>i.req===fresh)&&!(await pots()).some(i=>i.req===older));
 log('인터넷이 끊긴 채 보낸 일은 보관했다고 알리고, 연결된 뒤 새 요청에 이어짐');
 // 두 이름이 한 계정으로 이어져 있으면 어느 쪽에도 보내지 않고, 두 이름을 보여 주며 계정을 다시 고르게 한다(WD-071).
 // 업무분장표와 저장한 짝이 엇갈린 때, 그리고 짝만 겹치고 한 사람의 일만 있을 때.
 const row=(n,m)=>[n,'교사','','','',m],head=['이름','직위','부서','담당 업무','장소','이메일'];
 const make=(duty,mates,items)=>seed('(key=>{const s=JSON.parse(localStorage[key]);s.sheets.find(x=>/업무분장/.test(x.name)).rows='+JSON.stringify([head,...duty])+';s.ui.mates='+JSON.stringify(mates)+';delete s.ui.mateSame;delete s.ui.mailOwn;delete s.ui.mateBase;s.checklists=[{id:"clash",title:"가상 연수 업무 분담",owner:"나",due:'+JSON.stringify(iso(day(12)))+',needFile:false,items:'+JSON.stringify(items.map(([who,text],i)=>({id:'c'+i,who,text,done:false,by:'',at:'',file:'',due:''})))+'}];localStorage[key]=JSON.stringify(s)})');
 const box=async()=>{await js("location.hash='home'");await wait(200);await js("location.hash='req-ck'");await wait(200);await js("document.getElementById('ckmine').checked=false;drawChecklists();true");await until('!!document.querySelector("[data-ckassign=clash]")','보낼 칸 단추');await click('[data-ckassign=clash]');return again()},again=()=>js('document.querySelector("[data-assign]").innerText');
 const choose=(n,v,yes)=>js('window.confirm=t=>{window.__ask=t;return '+yes+'};window.__ask="";(()=>{const s=document.querySelector("[data-mate='+n+']");s.value='+JSON.stringify(v)+';s.dispatchEvent(new Event("change",{bubbles:true}));return window.__ask})()');
 await make([row('가온별','a@school.example'),row('나래솔','b@school.example'),row('다은결','c@school.example')],{'다은결':'b@school.example'},[['나래솔','좌석 준비'],['다은결','물품 준비']]);
 let seenText=await box();assert.match(seenText,/나래솔[\s\S]*다은결 선생님과 같은 계정\(b@school.example\)[\s\S]*다은결[\s\S]*나래솔 선생님과 같은 계정/);assert.match(seenText,/계정을 고르면 보낼 수 있어요/);
 let before=sent.length;assert.equal(await js('document.querySelector("[data-assigngo]")?.disabled??true'),true);await js('document.querySelector("[data-assign]").insertAdjacentHTML("beforeend","<button type=button data-assigngo=clash id=forced></button>");document.getElementById("forced").click();true');await wait(300);assert.equal(sent.length,before,'단추를 거치지 않아도 보내지 않는다');
 // 다른 선생님의 계정을 고르면 같은 분인지 묻고, 취소하면 그대로 둔다. 제 계정을 고르면 두 사람에게 따로 간다.
 assert.match(await choose('다은결','b@school.example',false),/나래솔 선생님에게 이어져 있어요/);assert.equal((await state()).ui.mates['다은결'],'b@school.example');assert.equal(await js('document.querySelector("[data-assigngo]")?.disabled??true'),true);
 assert.equal(await choose('다은결','c@school.example',true),'');assert.match(await again(),/선생님 2명에게 보내기/);await click('[data-assigngo]');await until('(JSON.parse(localStorage['+JSON.stringify(key)+']).checklists.find(c=>c.id==="clash")?.items||[]).every(i=>i.sent)');
 assert.deepEqual(sent.slice(before).map(x=>[x.title.split(' · ')[1],x.to]),[['좌석 준비',['b@school.example']],['물품 준비',['c@school.example']]]);
 await make([row('가온별','a@school.example')],{'나래솔':'b@school.example','다은결':'b@school.example'},[['다은결','물품 준비']]);
 assert.match(await box(),/나래솔 선생님과 같은 계정/);before=sent.length;
 // 같은 분을 다르게 적은 이름이라고 확인하면 기억하고, 다시 켜도 묻지 않는다.
 await choose('다은결','b@school.example',true);assert.match(await again(),/선생님 1명에게 보내기/);await seed('(()=>{})');assert.match(await box(),/선생님 1명에게 보내기/);assert.equal(sent.length,before);
 log('두 이름이 한 계정이면 보내지 않고 다시 고르기');
 assert.deepEqual(errors,[]);app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});
