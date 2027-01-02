'use strict';
// 실제 렌더러와 합성 계정. 외부 네트워크와 실제 학교 자료는 사용하지 않습니다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'team-ui-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const actor=randomUUID(),other=randomUUID(),rid=randomUUID(),date=new Date().toLocaleDateString('sv-SE');
const people=[{id:actor,email:'a@school.example',role:'admin'},{id:other,email:'second.teacher@school.example',role:'teacher'}];
let data,delay,roster,exported,alerts,existing;
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role:'admin',email:people[0].email,windows:true}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:sheets',()=>({enabled:false}));
// later.teacher는 아직 한 번도 로그인하지 않은 선생님: 로그인(joined)하기 전에는 서버가 승인을 받지 못한다.
let joined=false,approvals=[];
ipcMain.handle('school:roles',(_,op,email)=>{
 if(op==='approve'){
  approvals.push(email);
  if(email==='later.teacher@school.example'&&!joined)return {members:roster,notYet:email};
  roster.find(r=>r.email===email).role='teacher';
 }
 return {members:roster};
});
ipcMain.handle('school:neis',()=>({enabled:true,year:2026,at:Date.now(),items:[{date,title:'예시 학사 행사'}]}));
ipcMain.handle('school:notify',(_,count)=>{alerts.push(count);return true});
let searches=[];
ipcMain.handle('school:find-school',(_,x)=>{
 searches.push(x);
 if(x.name==='없는학교')return {schools:[],total:0};
 return {total:7,schools:[{office:'Z00',code:'0000001',name:'예시초등학교',officeName:'예시교육청',kind:'초등학교',address:'예시시 예시로 1'},
  {office:'Z00',code:'0000002',name:'예시중앙초등학교 아주 긴 이름의 분교장',officeName:'예시교육청',kind:'초등학교',address:'예시시 예시구 아주 긴 도로 이름이 이어지는 예시대로 123번길 45'}]};
});
ipcMain.handle('dash:save-file',(_,name,text)=>{if(existing)return 'exists';exported={name,cfg:JSON.parse(text)};return 'ok'});
// 학교 설정 보관은 가짜로 받는다. 실제 보관 규칙은 school-apply.test.cjs와 electron-login.cjs에서 본다.
let applied=null,drafted=null,enrolled=null;
// 교직원 승인함: 처음에는 없고, 관리자 설정에서 만들면 학교 등록 전(unseeded), 명단을 연결하면 준비됨.
let admit={state:'missing'},installs=0,extras=0,extraFail='',installFail='',enrollFail='';
ipcMain.handle('school:setup',(_,op,input)=>op==='fields'?{fields:null,source:'file',used:true,previous:!!applied,draft:null}:
  op==='admission'&&input===undefined?admit:
  op==='serverExtras'&&input===undefined?(extraFail?{error:extraFail}:(extras++,admit={...admit,extras:true},{installed:true,...admit})):
  op==='admissionInstall'&&input===undefined?(installFail?{error:installFail,detail:installFail==='install'?'400 ERROR: 42501: permission denied':''}:(installs++,admit={state:'unseeded'},{installed:true,...admit})):
  op==='enrollSaved'&&input===undefined?(enrollFail?{error:enrollFail}:(admit={state:'ready',allow:7,pending:1},{registered:7})):op==='enroll'?(enrolled=input,{registered:1}):op==='apply'?(applied=input,{ok:true,reload:false}):op==='draft'?(drafted=input,{ok:true}):{error:'failed'});
ipcMain.handle('school:team',(_,op,x)=>{
 if(op==='newEvent')data.events.push({id:randomUUID(),revision:1,author_id:actor,event_date:x.date,title:x.title,place:x.place});
 if(op==='newRequest'){
  const id=randomUUID();
  data.requests.push({id,revision:1,author_id:actor,due:x.date,title:x.title,kind:x.kind});
  for(const respondent_id of x.targets)data.answers.push({request_id:id,respondent_id,revision:1,answer:null});
 }
 if(op==='editRequest'){
  const req=data.requests.find(r=>r.id===x.id&&r.author_id===actor);
  assert.equal(req.revision,x.revision);req.title=x.title;req.due=x.date;req.revision++;
 }
 if(op==='deleteRequest'||op==='deleteEvent'){
  const key=op==='deleteRequest'?'requests':'events';
  assert.ok(x.confirm);assert.ok(data[key].some(y=>y.id===x.id&&y.author_id===actor&&y.revision===x.revision));
  data[key]=data[key].filter(r=>r.id!==x.id);
  if(key==='requests')data.answers=data.answers.filter(y=>y.request_id!==x.id)
 }
 if(op==='answer'){
  const a=data.answers.find(a=>a.request_id===x.id&&a.respondent_id===actor);
  assert.equal(a.revision,x.revision);a.answer=x.answer;a.revision++;
 }
 if(delay)return {offline:true,drafts:[{key:randomUUID(),title:'전송 대기 중인 가상 일정'}]};
 // 관리자가 볼 수 있지만 작성자도 대상자도 아닌 요청은 내 목록에 섞이지 않는다.
 const unrelated={id:'other-only',kind:'check',title:'다른 사람 전용 요청',author_id:other,due:date};
 return {data:{...data,requests:[...data.requests,unrelated,...(!data.events.length?[{...unrelated,id:'sent-only',title:'보내기만 한 요청',author_id:actor}]:[])]},drafts:[]};
});
async function check(width){
 delay=false;alerts=[];exported=null;
 data={actor,people,role:'admin',requests:[{id:rid,title:'다음 학기 학교 공동 업무 준비 회의 참석 여부',due:date,kind:'poll',author_id:other}],
  answers:[{request_id:rid,respondent_id:actor,revision:1,answer:null}],events:[]};
 roster=[...people,{email:'pending.teacher@school.example',role:'pending'},{email:'later.teacher@school.example',role:'pending'}];joined=false;approvals=[];
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:width===1366?860:844,
  webPreferences:{contextIsolation:true,sandbox:true,preload:path.join(__dirname,'../app/preload.cjs'),partition:'team'+width}});
 const errors=[];
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,160))});
 const js=code=>w.webContents.executeJavaScript(code);
 const click=q=>js('document.querySelector('+JSON.stringify(q)+').click();true');
 const value=(id,v)=>js('document.getElementById('+JSON.stringify(id)+').value='+JSON.stringify(v));
 const until=async expr=>{for(let i=0;i<80;i++){if(await js(expr))return;await wait(50)}throw Error('대기 실패 '+expr+' '+JSON.stringify(errors))};
 const nav=async id=>{
  if(width<701){
   if(await js('document.body.classList.contains("mfull")'))await click('#mback');
   await click('[data-mtab="all"]');await click('[data-mgo="'+id+'"]');
  }else await js('location.hash='+JSON.stringify(id));
  await until('location.hash==="#'+id+'"');await wait(220);
 };
 async function shot(tag,selector){
  await wait(160);
  const issues=await js('('+function(selector){
   const root=document.querySelector(selector),bad=[],vw=document.documentElement.clientWidth;
   if(!root||root.offsetWidth===0)return ['영역 안 보임'];
   if(document.documentElement.scrollWidth>vw+1||root.scrollWidth>root.clientWidth+2)bad.push('가로 넘침');
   const controls=[...root.querySelectorAll('button,select,textarea,input,summary,a')].filter(x=>x.offsetWidth);
   for(const [i,el] of controls.entries()){
    const r=el.getBoundingClientRect(),name=el.id||el.innerText;
    if(r.left<-1||r.right>vw+1)bad.push('화면 밖 '+name);
    if(el.tagName==='BUTTON'&&(el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+2))bad.push('글자 잘림 '+name);
    for(const other of controls.slice(i+1)){
     const z=other.getBoundingClientRect();
     if(Math.min(r.right,z.right)-Math.max(r.left,z.left)>2&&Math.min(r.bottom,z.bottom)-Math.max(r.top,z.top)>2)bad.push('겹침 '+(name||el.textContent)+' / '+(other.id||other.textContent));
    }
   }
   return bad;
  }.toString()+')('+JSON.stringify(selector)+')');
  const img=await w.webContents.capturePage();
  fs.writeFileSync(path.join(out,width+'-'+tag+'.png'),img.resize({width}).toPNG());
  assert.deepEqual(issues,[],width+' '+tag+' '+JSON.stringify(issues));
 }
 await w.loadFile(path.join(__dirname,'../app/index.html'));
 await js("document.getElementById('introOK').click();true");
 await js('window.confirm=()=>true;true');
 await until('!!document.querySelector("[data-reply]")');
 const tap=async selector=>{
  const q=JSON.stringify(selector);
  await js('document.querySelector('+q+').scrollIntoView({block:"center",behavior:"instant"});true');
  await wait(100);
  const [x,y,ok]=await js('('+function(selector){
   const el=document.querySelector(selector),r=el.getBoundingClientRect();
   const x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2);
   return [x,y,el.contains(document.elementFromPoint(x,y))];
  }.toString()+')('+q+')');
  assert.ok(ok,'눌리는 위치가 가려짐 '+selector);
  for(const type of ['mouseDown','mouseUp'])w.webContents.sendInputEvent({type,x,y,button:'left',clickCount:1});
  await wait(130);
 };
 const home=width<701?'#mapp':'#homeX';
 const goHome=async()=>{if(width<701){await click('#mback');await click('[data-mtab=today]')}else await nav('home');await wait(150)};
 await until('!!document.querySelector("'+home+' [data-reply=yes]")');
 if(width===1366){
  // 퇴근 전 확인 창 안에서 답하면 창 안의 요청 줄과 건수도 바로 바뀐다.
  await click('[data-eod]');await until('document.querySelector("#eod").open');
  const left=()=>js('document.querySelector("#eod p").textContent');
  const before=+(await left()).match(/(\d+)건/)[1];
  assert.equal(await js('document.querySelectorAll("#eod .teamrequest").length'),1);
  await click('#eod [data-reply=yes]');
  await until('!document.querySelector("#eod [data-reply]")');
  assert.equal(before>1?+(await left()).match(/(\d+)건/)[1]:/모두 마쳤어요/.test(await left())?0:-1,before-1);
  await click('#eod [data-eodx]');assert.equal(await js('document.querySelector("#eod").open'),false);
 }else await tap(home+' [data-reply=yes]');
 await until('!document.querySelector("'+home+' [data-reply=yes]")');
 assert.equal(data.answers[0].answer,'yes');
 await nav('req-poll');
 const chosen='#linkedPolls [data-reply=yes]';
 assert.equal(await js('document.querySelector("'+chosen+'").getAttribute("aria-pressed")'),'true');
 await js('window.confirm=()=>false;true');await tap('#linkedPolls [data-reply=no]');
 assert.equal(data.answers[0].answer,'yes');await js('window.confirm=()=>true;true');
 console.log('FLOW',width,'오늘 참여 1회, 목록 반영, 변경 취소');
 await nav('req-ck');
 const sentOnly=()=>js('!!document.querySelector("#linkedChecks [data-teamrow=sent-only]")');
 assert.ok(await sentOnly());await click('#ckmine');assert.equal(await sentOnly(),false);
 await click('#ckmine');assert.ok(await sentOnly());
 await nav('req-team');await shot('work','[data-p=team] .wdteam');
 const aligned=await js(`(()=>{
   const row=document.querySelector('#teamRequests .teamrequest').getBoundingClientRect(),q=document.querySelector('#teamRequests .teamquestion').getBoundingClientRect();
   const b=[...document.querySelectorAll('#teamRequests [data-reply]')].map(x=>x.getBoundingClientRect());
   return [Math.abs(row.right-b[2].right)<2,b.every(x=>x.top===b[0].top),innerWidth>700?b[0].left>=q.right:b[0].top>=q.bottom,b[0].height];
 })()`);
 assert.deepEqual(aligned.slice(0,3),[true,true,true]);if(width<701)assert.ok(aligned[3]>=44);
 console.log('RIGHT',width,aligned);
 assert.equal(await js('document.getElementById("teamCalendar").open'),false);
 assert.equal(await js('document.querySelectorAll("[data-teamrow=other-only]").length'),0);
 assert.equal(await js('document.querySelector("#teamRequests").innerText.includes("받은 요청")'),true);
 await click('[data-teamnew="event"]');await value('tfTitle','가상 협의회');await value('tfPlace','회의실');
 await click('#tfSafe');await click('#tfSend');await until('document.querySelector("#teamEvents").innerText.includes("가상 협의회")');
 await click('[data-teamnew="check"]');await tap('#tfTitle');
 assert.equal(await js('document.activeElement.id'),'tfTitle');
 await w.webContents.insertText('예시 자료 확인');
 assert.equal(await js('document.getElementById("tfTitle").value'),'예시 자료 확인');
 await tap('#tfDate');
 assert.ok(await js('document.getElementById("wdDateGrid").open'));
 await js('document.getElementById("wdDateGrid").close()');await wait(80);
 // 내용 칸: 제목과 함께 보내고, 받은 쪽에서는 제목 아래에 따로 보인다.
 assert.equal(await js('document.getElementById("tfBodyBox").hidden'),false);
 await tap('#tfBody');assert.equal(await js('document.activeElement.id'),'tfBody');
 await w.webContents.insertText('1월 5일까지 올려 주세요.');
 await js('(()=>{const b=document.getElementById("tfBody");b.value+="\\n파일 이름은 과목과 이름으로";b.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 assert.ok((await js('document.getElementById("tfBodyNote").textContent')).includes('내용 31 / 136자'));
 await click('#tfAll');await click('#tfSafe');
 await shot('request','#teamForm');await click('#tfSend');await until('document.querySelector("#teamRequests").innerText.includes("예시 자료 확인")');
 assert.equal(data.requests.length,2);
 if(width===1366){
  await nav('ask');
  await click('#aipick [data-aipk]:not([data-aipk=inside])');
  for(const q of ['이번 주 내가 할 일은?','아직 제출 안 한 사람은?','업무 예산 얼마 남았어?']){
   await value('q',q);await click('#askf button');
   const a=await js('document.getElementById("ans").textContent');
   assert.match(a,/대시보드에서 확인한 내용/);
   assert.doesNotMatch(a,/다른 사람 전용 요청/);
   if(q.includes('제출'))assert.match(a,/예시 자료 확인/);
   assert.ok(await js('document.getElementById("aiext").hidden&&!document.getElementById("aiq").value'));
  }
  console.log('PASS 대시보드 직접 답변과 제출 대상 격리')
 }
 await goHome();
 await until('!!document.querySelector("'+home+' [data-reply=done]")');
 if(width===1366){
  // 창 안에서 ‘제목·마감 수정’을 누르면 창이 닫히고 수정 칸이 가려지지 않는다.
  await click('[data-eod]');await until('document.querySelector("#eod").open');
  await js('document.querySelector("#eod details").open=true');await click('#eod [data-requestedit]');
  await until('location.hash==="#req-team"&&!document.querySelector("#teamForm").hidden');
  assert.equal(await js('document.querySelector("#eod").open'),false);
  assert.ok(await js('(()=>{const f=document.querySelector("#tfTitle"),r=f.getBoundingClientRect();return f.contains(document.elementFromPoint(r.x+8,r.y+8))})()'),'수정 칸이 가려짐');
  await click('#tfCancel');await goHome();
  await until('!!document.querySelector("'+home+' [data-reply=done]")');
 }
 await tap(home+' [data-reply=done]');
 await until('!document.querySelector("'+home+' [data-reply=done]")');
 assert.ok(data.answers.some(a=>a.answer==='done'&&a.respondent_id===actor));
 await nav('req-ck');assert.equal(await js('document.querySelector("#linkedChecks [data-reply=done]").getAttribute("aria-pressed")'),'true');
 // 주말에는 달력이 다음 월요일을 펼치므로 오늘을 직접 고른다.
 await nav('sched-cal');await js('goDate("'+date+'")');
 assert.ok(await js('document.querySelector("#dayview").textContent.includes("가상 협의회")'));
 assert.ok(await js('!!document.querySelector("#dayview [data-eid^=deadline-]")'));
 await tap('#dayview [data-eid^=deadline-]');
 await until('location.hash==="#req-team"');
 await nav('sched-week');
 if(new Date().getDay()%6!==0)assert.ok(await js('!!document.querySelector("#wkedit [data-eid^=team-]")'));
 await nav('req-team');
 console.log('FLOW',width,'오늘 제출 완료 1회, 제출 목록·달력 연결, 마감에서 요청 1회, 학교 일정 반영');
 const own=data.requests.find(r=>r.author_id===actor);
 const row='#teamRequests [data-teamrow="'+own.id+'"] ',packed='\u20281월 5일까지 올려 주세요.\u2028파일 이름은 과목과 이름으로';
 assert.equal(own.title,'예시 자료 확인'+packed);
 assert.equal(await js('document.querySelector('+JSON.stringify(row+'strong')+').textContent'),'예시 자료 확인');
 assert.equal(await js('document.querySelector('+JSON.stringify(row+'.teambody')+').textContent'),'1월 5일까지 올려 주세요.\n파일 이름은 과목과 이름으로');
 assert.equal(await js('document.querySelectorAll("#teamRequests [data-requestedit]").length'),1);
 await click(row+'summary');await shot('manage','#teamRequests');await click(row+'[data-requestedit]');
 // 수정 창에는 보낸 내용이 그대로 들어 있고, 제목만 바꿔도 내용은 남는다.
 assert.equal(await js('document.getElementById("tfBody").value'),'1월 5일까지 올려 주세요.\n파일 이름은 과목과 이름으로');
 await value('tfTitle','변경한 요청');await value('tfDate','2027-05-17');await click('#tfSafe');await click('#tfSend');
 await until('document.querySelector("#teamRequests").innerText.includes("변경한 요청")');
 assert.equal(own.title,'변경한 요청'+packed);
 assert.equal(own.due,'2027-05-17');assert.ok(data.answers.some(y=>y.request_id===own.id&&y.answer==='done'));
 const toggle=async()=>{
  const label='document.querySelector('+JSON.stringify(row+'[data-requestpause]')+')?.textContent',was=await js(label);
  await click(row+'[data-requestpause]');await until('(t=>t&&t!=='+JSON.stringify(was)+')('+label+')');
  // 펴 둔 관리 칸은 취소하거나 되살린 뒤에도 펴진 채로 남는다.
  assert.equal(await js('document.querySelector('+JSON.stringify(row+'details')+').open'),true);
 };
 await toggle();assert.equal(own.title,'[취소] 변경한 요청'+packed);
 assert.equal(await js('!!document.querySelector("#teamRequests [data-reply=done]")'),false);
 await toggle();assert.equal(own.title,'변경한 요청'+packed);
 assert.ok(data.answers.some(y=>y.request_id===own.id&&y.answer==='done'));
 await toggle();
 console.log('FLOW',width,'요청 취소와 복구 뒤 기존 응답 유지');
 await js('window.confirm=()=>false;true');await click(row+'[data-requestremove]');
 assert.ok(data.requests.includes(own));await js('window.confirm=()=>true;true');await click(row+'[data-requestremove]');
 await until('!document.querySelector("#teamRequests [data-requestremove]")');
 await click('#teamEvents [data-eventremove]');await until('!document.querySelector("#teamEvents [data-eventremove]")');
 console.log('FLOW',width,'작성자만 마감 수정, 기존 응답 유지, 삭제 취소와 확정');
 delay=true;await click('#teamRefresh');await until('document.querySelector("#teamDrafts").innerText.includes("전송 대기")');
 await shot('offline','[data-p=team] .wdteam');delay=false;
 w.webContents.send('school:changed');await until('!document.getElementById("teamDrafts").innerText');
 await nav('sched-cal');assert.ok(await js('document.getElementById("neisHint").textContent.includes("1건")'));
 await click('#neisRefresh');await wait(120);await shot('calendar','[data-p="dayview"]');
 assert.ok(await js('!JSON.stringify(localStorage).includes("가상 협의회")'));
 await nav('set-accounts');await until('!!document.querySelector("[data-op=approve]")');
 const rowOf=mail=>'[...document.querySelectorAll("#roleList .role-entry")].find(r=>r.textContent.includes("'+mail+'"))';
 const press=(mail,op)=>js(rowOf(mail)+'.querySelector("[data-op='+op+']").click();true');
 await shot('admin','#adminRoster');await press('pending.teacher@school.example','approve');await shot('approval','#roleDialog');await click('#roleConfirm');
 // 승인하면 그 줄의 ‘사용 승인’ 단추가 사라지고, 안내도 승인했다고 말한다(전에는 ‘관리자 권한을 회수했어요’라고 나왔다).
 await until('document.querySelectorAll("[data-op=approve]").length===1');
 assert.equal(await js('document.getElementById("roleNotice").textContent'),'pending.teacher@school.example 계정의 사용을 승인했어요.');
 // 아직 한 번도 로그인하지 않은 선생님: 그대로 두지 않고 승인을 예약해 두었다고 알린다.
 await press('later.teacher@school.example','approve');await click('#roleConfirm');
 await until('!document.querySelector("[data-op=approve]")');
 assert.match(await js('document.getElementById("roleNotice").textContent'),/later\.teacher@school\.example 선생님은 아직 학교 구글 계정으로 로그인한 적이 없어.*승인을 예약해 두었어요.*자동으로 승인돼요/);
 assert.ok(await js('[...document.querySelectorAll("#roleList .role-entry")].some(r=>r.textContent.includes("later.teacher@school.example")&&r.textContent.includes("승인 예약 · 첫 로그인 뒤 자동 승인")&&r.querySelector("[data-op=unreserve]")?.textContent==="예약 취소")'));
 assert.deepEqual(await js('JSON.parse(localStorage.getItem("wd-approve-later"))'),['later.teacher@school.example']);
 await shot('approve-later','#adminRoster');
 // 예약을 취소하면 다시 ‘사용 승인’으로 돌아가고, 다시 누르면 또 예약된다.
 await click('[data-op=unreserve]');
 await until('!!document.querySelector("[data-op=approve]")');
 assert.deepEqual(await js('JSON.parse(localStorage.getItem("wd-approve-later"))'),[]);
 await click('[data-op=approve]');await click('#roleConfirm');
 await until('!!document.querySelector("[data-op=unreserve]")');
 // 그 선생님이 로그인한 뒤 명단을 다시 열면, 누르지 않아도 승인된다.
 joined=true;const sent=approvals.length;
 await nav('sched-cal');await nav('set-accounts');
 await until('[...document.querySelectorAll("#roleList .role-entry")].some(r=>r.textContent.includes("later.teacher@school.example")&&!r.textContent.includes("승인 예약")&&!r.textContent.includes("승인 대기"))');
 assert.equal(approvals.length,sent+1);assert.equal(approvals.at(-1),'later.teacher@school.example');
 assert.deepEqual(await js('JSON.parse(localStorage.getItem("wd-approve-later"))'),[]);
 assert.ok(!await js('!!document.querySelector("[data-op=approve],[data-op=unreserve]")'));
 assert.ok(await js('!!document.querySelector("#adminDrive #schoolSetup")?.offsetWidth'));
 await until('!!document.getElementById("roleEnroll").offsetWidth');
 // 학교 연결 점검: 승인함이 없으면 여기서 만들고, 이어서 저장된 명단까지 연결한다(설치 마법사를 다시 열지 않는다).
 admit={state:'missing'};installs=extras=0;await js('document.getElementById("scRun").click();true');
 const sc=(k,part)=>'document.querySelector("#scList [data-sc='+k+']'+(part?' '+part:'')+'")';
 await until(sc('admit','.sc-state')+'?.textContent==="안 됨"');
 assert.equal(await js(sc('admit','button')+'.textContent'),'승인함 만들기');
 assert.ok(await js(sc('link','button')+'.hidden&&'+sc('link','small')+'.textContent.includes("승인함을 만든 다음")'));
 // 업무 시트를 쓰지 않는 학교에는 드라이브·공유 폴더 줄이 보이지 않는다.
 assert.ok(await js(sc('drive')+'.hidden&&'+sc('folder')+'.hidden&&!'+sc('admit')+'.hidden'));
 await js('document.getElementById("schoolCheck").scrollIntoView();true');
 await shot('check-missing','#schoolCheck');
 // 승인함이 없는데 명단 연결을 먼저 누르면, 설치 마법사가 아니라 위쪽 점검의 ‘승인함 만들기’로 이끈다.
 enrollFail='admission';await click('#roleEnroll');
 await until('document.getElementById("roleConnectResult").textContent.includes("‘학교 연결 점검’에서 ‘승인함 만들기’")');
 assert.ok(!(await js('document.getElementById("roleConnectResult").textContent')).includes('마법사 첫 화면'));
 enrollFail='';await js('document.getElementById("roleConnectResult").textContent="";true');
 // 서버 주인이 다르면 아무것도 바꾸지 않고 까닭을 알린다.
 installFail='ownerRole';await click('#scList [data-sc=admit] button');
 await until('document.getElementById("scNote").textContent.includes("조직의 주인(Owner)이 아니에요")');
 // 서버가 거절하면 그 답을 짧게 붙여 보여 준다.
 installFail='install';await click('#scList [data-sc=admit] button');
 await until('document.getElementById("scNote").textContent.includes("(서버 응답: 400 ERROR: 42501: permission denied)")');
 assert.equal(installs,0);assert.equal(await js(sc('admit','.sc-state')+'.textContent'),'안 됨');
 installFail='';await click('#scList [data-sc=admit] button');
 await until('document.getElementById("roleConnectResult").textContent.includes("등록 완료 · 7명")');
 await until(sc('admit','.sc-state')+'.textContent==="됨"&&'+sc('link','.sc-state')+'.textContent==="됨"');
 assert.equal(installs,1);
 assert.ok(await js(sc('admit','small')+'.textContent.includes("미리 승인 7명 · 승인 대기 1명")&&'+sc('admit','button')+'.hidden'));
 assert.equal(await js('document.getElementById("schoolCheck").scrollWidth<=document.getElementById("schoolCheck").clientWidth+1'),true);
 // 승인함이 먼저 있던 학교 서버: ‘할 일 진행 상황 설정’만 한 번 맞춘다. 맞춘 뒤에는 다시 권하지 않는다.
 assert.equal(await js(sc('extras','.sc-state')+'.textContent'),'한 번 필요');
 extraFail='ownerRole';await click('#scList [data-sc=extras] button');
 await until('document.getElementById("scNote").textContent.includes("조직의 주인(Owner)이 아니에요")');assert.equal(extras,0);
 extraFail='';await click('#scList [data-sc=extras] button');
 await until(sc('extras','.sc-state')+'.textContent==="됨"&&'+sc('extras','button')+'.hidden');
 assert.equal(extras,1);assert.equal(installs,1);assert.equal(await js('document.getElementById("scNote").textContent'),'학교 서버를 맞췄어요.');
 // 나중에 더해진 규칙만 없는 서버는 ‘됨’으로 두고, 더 맞출 수 있다고만 알린다. 맞추면 그 단추도 사라진다.
 admit.keep=false;await js('document.getElementById("scRun").click();true');await until(sc('extras','button')+'.textContent==="한 번 더 맞추기"&&!'+sc('extras','button')+'.hidden');
 assert.equal(await js(sc('extras','.sc-state')+'.textContent'),'됨');
 delete admit.keep;await click('#scList [data-sc=extras] button');await until(sc('extras','.sc-state')+'.textContent==="됨"&&'+sc('extras','button')+'.hidden');extras=1;
 await shot('check-ready','#schoolCheck');
 await js('document.getElementById("roleConnectResult").textContent="";true');
 await click('#roleEnroll');
 await until('document.getElementById("roleConnectResult").textContent.includes("등록 완료 · 7명")');
 assert.ok(await js('!document.getElementById("schoolSetup").open'));
 await click('#schoolSetup summary');
 await js('document.getElementById("schoolSetup").scrollIntoView();true');
 await shot('school','#schoolSetup');
 for(const [id,v] of Object.entries({sfName:'연습 학교',sfId:'training',sfDomain:'school.example',sfClient:'test.apps.googleusercontent.com',sfAdmin:people[0].email,sfStaff:people[1].email}))await value(id,v);
 // 학교 이름으로 나이스 코드를 찾아 두 칸을 채운다.
 searches=[];
 await value('sfFindName','없는학교');await click('#sfFindGo');
 await until('document.getElementById("sfFindNote").textContent.includes("찾는 학교가 없어요")');
 await value('sfFindName','예시');await js('document.getElementById("sfFindOffice").value="Z00";true');
 await js('document.getElementById("sfFindName").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));true');
 await until('document.querySelectorAll("#sfFindList .sfpick").length===2');
 assert.ok(await js('document.getElementById("sfFindNote").textContent.includes("7곳 중 2곳")'));
 assert.equal(exported,null);
 await shot('find','#schoolSetup');
 await click('#sfFindList .sfpick');
 assert.deepEqual(await js('["sfOffice","sfCode","sfName"].map(id=>document.getElementById(id).value)'),['Z00','0000001','연습 학교']);
 assert.ok(await js('!document.querySelector("#sfFindList .sfpick")&&document.getElementById("sfFindNote").textContent.includes("채웠어요")'));
 assert.deepEqual(searches.map(x=>x.name),['없는학교','예시']);
 // 복사한 명단을 붙여넣으면 주소만 골라 넣고, 가려진 주소도 표시해 함께 넣는다.
 await js(`(()=>{const el=document.getElementById('sfStaff'),dt=new DataTransfer();
  dt.setData('text','이름\\t아이디\\n가나다\\tthird.teacher@school.example\\n라*마\\tfo***@school.example\\n바사아\\t'+el.value+'\\n자차카\\tout@other.example');
  el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return true})()`);
 assert.equal(await js('document.getElementById("sfStaff").value'),people[1].email+'\nthird.teacher@school.example\nfo***@school.example');
 assert.ok(await js('(()=>{const t=document.getElementById("sfRosterNote").textContent;return t.includes("2명의 주소")&&t.includes("가려진 주소 1개도 그대로")&&t.includes("다른 주소 1개")})()'));
 assert.equal(await js('document.getElementById("sfRosterList").innerText.trim()'),'가나다 · third.teacher@school.example\nfo***@school.example · 가려진 주소(나중에 고치기)');
 // 이름과 주소의 짝은 읽자마자 적지 않는다. 칸에서 주소를 바로잡으면 짝도 따라가고, 저장할 때 그때의 주소로만 맞춘다.
 await js('saveLists({});true');
 const type=v=>js('(()=>{const t=document.getElementById("sfStaff");t.focus();t.value='+JSON.stringify(v)+';t.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 const stored=()=>js('Object.values(localStorage).map(v=>{try{return JSON.parse(v)}catch{}}).filter(s=>Array.isArray(s?.events)&&s.ui).sort((a,b)=>b.events.length-a.events.length)[0].ui'),mates=async()=>(await stored()).mates||null,mail=n=>js('mailOf('+JSON.stringify(n)+')'),had=await mates();
 assert.equal(await mail('가나다'),'');
 const paste=t=>js(`(()=>{const el=document.getElementById('sfStaff'),dt=new DataTransfer();dt.setData('text/plain',`+JSON.stringify(t)+`);el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return true})()`);
 await type('');await paste('김가상\tgaramkim@school.example\n이가상\tnarae.lee@school.example\n박가상\tdaon.park@school.example\n최가상\tmaru.choi@school.example\n정가상\tbada.jung@school.example');
 assert.match(await js('document.getElementById("sfRosterList").innerText'),/김가상 · garamkim@school.example · 점이 빠졌을 수 있는 주소\(확인\)/);
 await type((await js('document.getElementById("sfStaff").value')).replace('garamkim','garam.kim'));
 // 점 하나만 바로잡아도 묻는다. 표시한 줄만 잇는다(WD-069).
 const ask=()=>js('[...document.querySelectorAll("[data-rosterok]")].map(b=>[b.dataset.rosterok,b.checked])'),yes=a=>js('document.querySelector("[data-rosterok=\\"'+a+'\\"]").click();true');
 assert.deepEqual(await ask(),[['garam.kim@school.example',false]]);await yes('garam.kim@school.example');
 // 다른 사람의 것일 수 있는 주소로 바꾸면 이름과 새 주소를 함께 보여 주고, 같은 선생님이라고 표시해야 잇는다.
 await type((await js('document.getElementById("sfStaff").value')).replace('bada.jung','other.person'));
 assert.match(await js('document.getElementById("sfRosterList").innerText'),/정가상 · other.person@school.example · 바꾼 주소예요/);
 assert.deepEqual(await mates(),had,'저장하기 전에는 적지 않는다');
 // 예전에 잘못 적힌 짝도 저장할 때 바로잡고, 명단에 없는 주소의 짝은 지운다. 다른 학교 주소는 그대로 둔다.
 const setMates=async m=>js('saveLists({ui:'+JSON.stringify({...await stored(),mates:m})+'});true');
 const settle=()=>js('keepMates({domain:"school.example",members:document.getElementById("sfStaff").value.split(/\\s+/).map(email=>({email}))});true');
 await setMates({'김가상':'garamkim@school.example','떠난이':'gone@school.example','바깥이':'out@other.example'});await settle();
 assert.deepEqual(await mates(),{'바깥이':'out@other.example','김가상':'garam.kim@school.example','이가상':'narae.lee@school.example','박가상':'daon.park@school.example','최가상':'maru.choi@school.example'});
 assert.equal(await mail('김가상'),'garam.kim@school.example');
 // 비슷한 주소로 바꾼 한 줄도, 함께 고친 여러 줄도 기준이 같다. 표시한 줄만 잇고, 순서만 바꾼 줄은 그대로다(WD-068).
 await setMates({});await type('');await paste('김가상\twork01@school.example\n이가상\twork02@school.example');
 await type('work03@school.example\nwork02@school.example');assert.deepEqual(await ask(),[['work03@school.example',false]]);
 await settle();assert.deepEqual(await mates(),{'이가상':'work02@school.example'});assert.equal(await mail('김가상'),'');
 await yes('work03@school.example');await settle();assert.deepEqual(await mates(),{'김가상':'work03@school.example','이가상':'work02@school.example'});
 await type('work04@school.example\nwork02@school.example');assert.deepEqual(await ask(),[['work04@school.example',false]],'또 바꾸면 다시 묻는다');
 await setMates({});await type('');await paste('박가상\tmerge01@school.example\n정가상\tmerge02@school.example');
 await type('merge03@school.example\nmerge04@school.example');assert.deepEqual(await ask(),[['merge03@school.example',false],['merge04@school.example',false]]);
 await settle();assert.deepEqual(await mates(),{});await yes('merge03@school.example');await yes('merge04@school.example');await shot('mates','#schoolSetup');
 await settle();assert.deepEqual(await mates(),{'박가상':'merge03@school.example','정가상':'merge04@school.example'});
 await setMates({});await type('');await paste('박가상\tmerge01@school.example\n정가상\tmerge02@school.example');
 await type('merge02@school.example\nmerge01@school.example');assert.deepEqual(await ask(),[]);await settle();assert.deepEqual(await mates(),{'박가상':'merge01@school.example','정가상':'merge02@school.example'});
 // 닮은 글자(1과 l, 0과 o)와 점·밑줄만 다른 주소도 다른 주소다(WD-069).
 await setMates({});await type('');await paste('김가상\troom101@school.example\n이가상\twork-one.two_a@school.example');
 await type('roomlol@school.example\nworkonetwoa@school.example');assert.deepEqual(await ask(),[['roomlol@school.example',false],['workonetwoa@school.example',false]]);
 await settle();assert.deepEqual(await mates(),{});
 // 표시하고 저장한 뒤 표시를 빼고 다시 저장하면 이은 짝도 빠진다. 다른 사람의 짝과 다른 학교의 짝은 그대로다(WD-069).
 await setMates({'바깥이':'out@other.example'});await yes('roomlol@school.example');await yes('workonetwoa@school.example');await settle();
 assert.deepEqual(await mates(),{'바깥이':'out@other.example','김가상':'roomlol@school.example','이가상':'workonetwoa@school.example'});
 await yes('roomlol@school.example');await settle();assert.deepEqual(await mates(),{'바깥이':'out@other.example','이가상':'workonetwoa@school.example'});assert.equal(await mail('김가상'),'');
 // 이름이 같은 두 사람은 어느 쪽인지 모르므로 전에 이은 짝도 남기지 않는다.
 await setMates({'김가상':'same01@school.example'});await type('');await paste('김가상\tsame01@school.example\n김가상\tsame02@school.example');await settle();assert.deepEqual(await mates(),{});
 // 두 줄을 같은 주소로 고쳤다가 한 줄만 바로잡아도 줄마다 제 이름을 따라간다. 둘째만 표시하면 둘째만 잇는다(WD-070).
 const rows=()=>js('document.getElementById("sfRosterList").innerText.trim()'),two='김가상\twork01@school.example\n이가상\twork02@school.example',mark=async(n,a)=>js('[...document.querySelectorAll("[data-rosterok]")].find(b=>b.dataset.rosterok==='+JSON.stringify(a)+'&&b.parentElement.textContent.trim().startsWith('+JSON.stringify(n)+')).click();true');
 for(const fix of ['work04@school.example\nwork03@school.example','work03@school.example\nwork04@school.example']){
  await setMates({});await type('');await paste(two);await type('work03@school.example\nwork02@school.example');await type('work03@school.example\nwork03@school.example');
  await mark('김가상','work03@school.example');await mark('이가상','work03@school.example');assert.deepEqual(await ask(),[['work03@school.example',false],['work03@school.example',true]],'한 주소는 한 선생님만 고른다');await mark('이가상','work03@school.example');
  await type(fix);const [a,b]=fix.split('\n');assert.match(await rows(),new RegExp('^김가상 · '+a+'.*\\n이가상 · '+b));assert.deepEqual(await ask(),[[a,false],[b,false]]);
  await mark('이가상',b);await settle();assert.deepEqual(await mates(),{'이가상':b});assert.deepEqual(await ask(),[[a,false],[b,true]])
 }
 // 이미 다른 선생님에게 이은 주소를 다른 이름으로 다시 읽으면 두 이름을 함께 보여 주고, 표시하기 전에는 앞의 짝을 그대로 둔다(WD-070).
 for(const again of [false,true]){
  await setMates({});await type('');await paste(two);await settle();
  if(again)await js('(()=>{const l=document.getElementById("sfStaff"),v=l.value,f=[...document.querySelectorAll("#schoolForm input,#schoolForm textarea,#schoolForm select")].filter(e=>e.id).map(e=>[e,e.type==="checkbox"?e.checked:e.value]);document.getElementById("schoolForm").reset();for(const [e,x] of f)if(e.type==="checkbox")e.checked=x;else e.value=x;l.value=v;return true})()');
  await paste('이가상\twork01@school.example');assert.match(await rows(),/이가상 · work01@school.example · 지금은 김가상 선생님 주소로 이어져 있어요/);if(!again)await shot('claim','#schoolSetup');
  await settle();assert.deepEqual(await mates(),{'김가상':'work01@school.example','이가상':'work02@school.example'});
  await mark('이가상','work01@school.example');await settle();assert.deepEqual(await mates(),{'이가상':'work01@school.example'});assert.equal(await mail('김가상'),'');assert.deepEqual(await ask(),[])
 }
 // 업무분장표에 다른 선생님 주소로 적혀 있으면, 그 짝을 따로 저장해 두었더라도 넘겨받지 못한다(WD-071).
 const sheetWas=await js('Object.values(localStorage).map(v=>{try{return JSON.parse(v)}catch{}}).filter(s=>Array.isArray(s?.events)&&s.ui).sort((a,b)=>b.events.length-a.events.length)[0].sheets'),putSheet=x=>js('saveLists({sheets:'+JSON.stringify(x)+'});true');
 for(const saved of [false,true]){
  await setMates({});await putSheet([{id:'duty',name:'업무분장표',own:true,rows:[['이름','담당 업무','학교 이메일'],['김가상','연수','work01@school.example'],['이가상','행사','work02@school.example']]}]);
  await type('');if(saved){await paste(two);await settle()}else await type('work01@school.example\nwork02@school.example');
  await paste('이가상\twork01@school.example');assert.match(await rows(),/이가상 · work01@school.example · 업무분장표에는 김가상 선생님 주소로 적혀 있어요/);assert.deepEqual(await ask(),[]);
  await settle();assert.deepEqual([await mail('김가상'),await mail('이가상')],['work01@school.example','work02@school.example'])
 }
 // 업무분장표를 바로잡으면 물어보고 넘겨받는다.
 await putSheet([{id:'duty',name:'업무분장표',own:true,rows:[['이름','담당 업무','학교 이메일'],['김가상','연수','work05@school.example'],['이가상','행사','']]}]);await paste('이가상\twork01@school.example');
 await mark('이가상','work01@school.example');await settle();assert.deepEqual([await mail('김가상'),await mail('이가상')],['work05@school.example','work01@school.example']);await putSheet(sheetWas);
 // 같은 주소를 다른 이름 두 줄에 적어 한꺼번에 붙이면 두 이름을 모두 보여 주고, 고르기 전에는 누구에게도 잇지 않는다(WD-071).
 for(const who of ['김가상','이가상']){
  await setMates({});await type('');await paste('김가상\twork01@school.example\n이가상\twork01@school.example\n이가상\twork01@school.example\n박가상\twork02@school.example');
  assert.match(await js('document.getElementById("sfRosterNote").textContent'),/2명의 주소.*서로 다른 이름에 적혀 있어요\(김가상·이가상 · work01@school.example\)/);assert.equal(await js('document.getElementById("sfStaff").value'),'work01@school.example\nwork02@school.example');
  assert.deepEqual(await ask(),[['work01@school.example',false],['work01@school.example',false]]);if(who==='김가상')await shot('twins','#schoolSetup');
  await settle();assert.deepEqual(await mates(),{'박가상':'work02@school.example'});
  await mark(who,'work01@school.example');await settle();assert.deepEqual(await mates(),{'박가상':'work02@school.example',[who]:'work01@school.example'});assert.deepEqual(await ask(),[])
 }
 // 같은 이름과 같은 주소가 엇갈려 겹쳐도 한 줄도 말없이 빠지지 않고, 어느 쪽에도 잇지 않는다.
 await setMates({});await type('');await paste('박가상\twork02@school.example\n김가상\twork01@school.example\n김가상\twork02@school.example');
 for(const one of ['박가상 · work02','김가상 · work01','김가상 · work02'])assert.ok((await rows()).includes(one),one);
 await settle();assert.deepEqual(await mates(),{});
 // 이은 주소가 명단에 남아 있는데 같은 이름을 다른 주소로 읽어도 묻는다.
 await setMates({});await type('');await paste(two);await settle();await paste('김가상\twork05@school.example');assert.match(await rows(),/김가상 · work05@school.example · 지금은 work01@school.example로 이어져 있어요/);
 await settle();assert.equal(await mail('김가상'),'work01@school.example');await mark('김가상','work05@school.example');await settle();assert.equal(await mail('김가상'),'work05@school.example');
 // 짝을 저장하지 못하면 알려 주고, 표시도 저장된 짝에 맞춰 되돌린다. 지울 때도 새로 이을 때도 같다(WD-070).
 await setMates({});await type('');await paste(two);await type('work03@school.example\nwork04@school.example');await mark('김가상','work03@school.example');await settle();
 const full=async()=>{await js('window.__set=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException("full","QuotaExceededError")};true');await settle();await js('Storage.prototype.setItem=window.__set;true')};
 await mark('김가상','work03@school.example');await full();assert.deepEqual(await mates(),{'김가상':'work03@school.example'});assert.deepEqual(await ask(),[['work03@school.example',true],['work04@school.example',false]]);
 await mark('이가상','work04@school.example');await full();assert.deepEqual(await mates(),{'김가상':'work03@school.example'});assert.deepEqual(await ask(),[['work03@school.example',true],['work04@school.example',false]]);
 // 초기화하면 읽어 둔 짝도 버린다.
 await js('window.__form=[...document.querySelectorAll("#schoolForm input,#schoolForm textarea,#schoolForm select")].filter(el=>el.id).map(el=>[el.id,el.type==="checkbox"?el.checked:el.value]);document.getElementById("schoolForm").reset();true');await wait(80);
 await setMates({});await type('garam.kim@school.example');await settle();assert.deepEqual(await mates(),{});
 await js('for(const [id,v] of __form){const el=document.getElementById(id);if(el.type==="checkbox")el.checked=v;else el.value=v}true');await setMates(had||undefined);
 // 캡처를 복사해 서식의 다른 칸에서 붙여넣어도 명단으로 읽는다(주소 칸이 아니어도 된다).
 assert.ok(await js('document.getElementById("sfRosterPaste").offsetWidth>0'));
 await js(`(()=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array([137,80,78,71])],'capture.png',{type:'image/png'}));
  const e=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true});
  document.getElementById('sfName').dispatchEvent(e);window.__rosterPaste=e.defaultPrevented;return true})()`);
 assert.equal(await js('window.__rosterPaste'),true);
 await shot('roster','#schoolSetup');
 await value('sfStaff',people[1].email);
 await click('#sfSheets');await value('sfDriveManager','drive@school.example');
 await click('#sfApply');
 assert.ok(await js('document.activeElement.id==="sfFolder"&&document.getElementById("sfStatus").textContent.includes("업무 폴더")'));
 await value('sfFolder','https://drive.google.com/drive/u/1/folders/fixtureFolder01?usp=sharing');
 await click('#sfServer');await value('sfUrl','https://abcdefghijklmnopqrst.supabase.co');
 await click('#sfApply');
 assert.ok(await js('document.activeElement.id==="sfSchool"'));
 await click('#sfServer');
 existing=true;await click('#sfExport');
 await until('document.getElementById("sfStatus").innerText.includes("보호했어요")');
 assert.equal(exported,null);assert.equal(await js('document.getElementById("sfFolder").value'),'fixtureFolder01');
 existing=false;
 await click('#sfExport');await until('document.getElementById("sfStatus").innerText.includes("파일로 저장했어요")');
 // 다른 PC용 파일로 내보내도 적어 둔 칸은 비우지 않는다.
 assert.equal(await js('document.getElementById("sfFolder").value'),'fixtureFolder01');
 // '이 PC에 저장'은 파일로 내보내지 않고 프로그램 안에 보관한다. 저장한 뒤에도 칸은 그대로다.
 exported=null;applied=null;
 await click('#sfApply');await until('document.getElementById("sfStatus").innerText.includes("이 PC에 저장했어요")');
 assert.equal(exported,null);assert.equal(applied.members.length,2);assert.equal(applied.sheets.sharedFolderId,'fixtureFolder01');
 assert.equal(await js('document.getElementById("sfStaff").value'),people[1].email);
 assert.equal(await js('!document.getElementById("sfUndo").hidden'),true);
 // 설정은 저장됐는데 이름의 짝만 저장하지 못했으면 저장했다고만 알리지 않는다(WD-070).
 await js('document.getElementById("sfStaff").focus();true');await paste('나래솔\t'+people[1].email);await js('window.__set=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException("full","QuotaExceededError")};true');
 await click('#sfApply');await until('document.getElementById("sfStatus").innerText.includes("연결은 저장하지 못했어요")');await js('Storage.prototype.setItem=window.__set;true');
 await click('#sfApply');await until('!document.getElementById("sfStatus").innerText.includes("못했어요")&&!document.getElementById("sfApply").disabled');assert.equal(await mail('나래솔'),people[1].email);await setMates(had||undefined);
 exported={name:'school-login.json',cfg:applied};
 assert.deepEqual(exported.cfg.sheets,{enabled:true,sharedFolderId:'fixtureFolder01',sharedDriveManager:'drive@school.example'});
 assert.ok(!exported.cfg.members.some(m=>m.email==='drive@school.example'));
 assert.equal(exported.name,'school-login.json');assert.equal(exported.cfg.members.length,2);assert.equal(exported.cfg.server,undefined);
 assert.deepEqual(exported.cfg.neis,{office:'Z00',code:'0000001'});
 assert.ok(await js('!document.getElementById("sfConnect").hidden'));
 await click('#sfServer');await value('sfUrl','https://abcdefghijklmnopqrst.supabase.co');
 await value('sfSchool',randomUUID());await value('sfPublic','sb_publishable_'+'f'.repeat(24));
 await click('#sfEnroll');
 await until('document.getElementById("sfConnectResult").textContent.includes("등록 완료 · 1명")');
 assert.equal(enrolled.members[1].email,people[1].email);
 // 설정을 연 채로 학교에서 일반 교원으로 전환되어도 이전 관리 메뉴가 남지 않아야 한다.
 await nav('more');
 assert.ok(await js(`!document.querySelector('#tabs2 a[href="#set-accounts"]')&&!document.getElementById('adminEntry').hidden`));
 data.role='teacher';w.webContents.send('school:changed');
 await until('document.getElementById("staffRole").textContent==="교직원"');
 assert.ok(await js('document.getElementById("adminEntry").hidden'));
 assert.equal(await js(`document.querySelectorAll('#tabs2 a[href="#set-accounts"],#subnav a[href="#set-accounts"],#mapp [data-mgo="set-accounts"]').length`),0);
 assert.ok(await js('document.getElementById("schoolSetup").hidden&&document.getElementById("adminDrive").hidden'));
 assert.deepEqual(errors,[]);w.destroy();console.log('PASS · 공동 업무, 응답, 등록, 대기, 달력, 승인, 설정 · '+width);
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 for(const n of [1366,390,320])await check(n);
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
