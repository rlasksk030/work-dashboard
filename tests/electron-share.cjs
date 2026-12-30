'use strict';
// 일정과 할 일을 나눠 넣고, 자리 이름으로 적은 일이 그 선생님 계정으로 바로 가는지, 교직원 등록의 이름·이메일 두 칸이 이름과 계정을 잇는지 실제 화면에서 본다. 합성 계정과 가상 자료만 쓴다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'share-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms)),log=t=>console.log('PASS '+t);
const ids=[randomUUID(),randomUUID(),randomUUID()],mail=['a@school.example','b@school.example','c@school.example'];
const data={actor:ids[0],role:'admin',people:ids.map((id,i)=>({id,email:mail[i],role:'teacher'})),requests:[],answers:[],events:[]};
let offline=false,away=false;const sent=[],later=[];
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role:'admin',email:mail[0],windows:true}});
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
 const w=new BrowserWindow({show:false,useContentSize:true,width:1366,height:860,webPreferences:{contextIsolation:true,sandbox:true,preload:path.join(__dirname,'../app/preload.cjs'),partition:'share'}});
 const js=c=>w.webContents.executeJavaScript(c),errors=[];
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,200))});
 const until=async(q,why)=>{for(let i=0;i<80;i++){if(await js(q))return;await wait(50)}throw Error('대기 실패 '+(why||q)+' '+errors)};
 const text=q=>js('document.querySelector('+JSON.stringify(q)+')?.innerText||""'),click=q=>js('document.querySelector('+JSON.stringify(q)+').click();true');
 await w.loadFile(path.join(__dirname,'../app/index.html'));
 await until('!!document.getElementById("introOK")');await js("document.getElementById('introOK').click();window.confirm=()=>true;true");
 await click('#auto');await click('#auto');
 const key=await js('Object.keys(localStorage).sort((a,b)=>localStorage[b].length-localStorage[a].length)[0]');
 const state=()=>js('JSON.parse(localStorage['+JSON.stringify(key)+'])');
 const seed=async fn=>{await js('('+fn+')('+JSON.stringify(key)+')');await w.reload();await wait(150);await until('!!document.getElementById("spsay")');await js('window.confirm=()=>true;true')};
 const A=mail[0],B=mail[1],C=mail[2],head=['이름','직위','부서','담당 업무','장소','이메일'];
 await seed('(key=>{const s=JSON.parse(localStorage[key]);s.sheets.find(x=>/업무분장/.test(x.name)).rows='+JSON.stringify([head,['가온별','교무부장','교무부','교무 총괄','',A],['나래솔','교무실무사','교무실','','',B],['다은결','6-1 담임','6학년','','',C],['라온결','6-2 담임','6학년','','','']])+';s.checklists=[];s.ui.mates={};localStorage[key]=JSON.stringify(s)})');
 await js("location.hash='home'");await wait(300);
 const type=(q,v)=>js('(()=>{const e=document.querySelector('+JSON.stringify(q)+');e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 const shot=async n=>{await wait(200);fs.writeFileSync(path.join(out,n+'.png'),(await w.webContents.capturePage()).toPNG())};
 // 1. 넣기 창에서 일정과 할 일을 고른다. 할 일은 달력이 아니라 내 체크리스트에 들어간다.
 const before=await state();
 assert.ok(await js('[...document.querySelectorAll("#homeX .plan-tasks [data-quicktodo],#homeX .plan-tasks [data-sharework]")].filter(b=>b.offsetWidth).length===2'),'오늘 화면 챙길 일 칸에 두 단추가 보인다');
 await click('#homeX .plan-tasks [data-quicktodo]');await until('!!document.getElementById("mform")');
 assert.equal(await js('document.querySelector("[name=mfk]:checked").value'),'todo');
 assert.equal(await js('[...document.querySelectorAll("#mform .mcal,#mform .mxtra")].filter(x=>x.offsetWidth).length'),0,'할 일에는 달력 고르기가 없다');
 await type('#mft','평가 계획 내기');await shot('quick-todo');
 assert.match(await text('#mgo'),/내 할 일 넣기 · [\d.]+까지/);
 await js('document.getElementById("mform").requestSubmit();true');await wait(300);
 let now=await state();
 assert.equal(now.events.length,before.events.length,'할 일은 달력에 넣지 않는다');
 assert.deepEqual(now.checklists.filter(c=>c.mine).map(c=>[c.title,c.items.map(i=>[i.who,i.text,i.due])]),[['내 할 일',[['나','평가 계획 내기',iso(day0)]]]]);
 assert.match(await text('#todo'),/평가 계획 내기/);
 await click('#newbtn');await until('!!document.getElementById("mform")');
 assert.equal(await js('document.querySelector("[name=mfk]:checked").value'),'event');
 await type('#mft','가상 협의회');await js('document.getElementById("mform").requestSubmit();true');await wait(300);
 now=await state();assert.equal(now.events.length,before.events.length+1,'일정은 달력에 들어간다');assert.equal(now.checklists.find(c=>c.mine).items.length,1);
 // 오늘 화면에서는 ‘내 할 일’ 묶음에 따로 보인다.
 const kinds=()=>js('Object.fromEntries([...document.querySelectorAll("#homeX .plan-tasks .kindGrp")].map(g=>[g.querySelector(".kindHead").innerText.trim(),g.innerText]))');
 let k=await kinds();assert.match(k['내 할 일']||'',/평가 계획 내기/);assert.ok(!/평가 계획 내기/.test(k['업무 할 일']||''));
 log('넣기 창에서 일정과 내 할 일을 골라 넣음');
 // 2. 일 나누기: 자리 이름으로 적어도 업무분장표에서 사람을 찾아 그 선생님에게 바로 보낸다.
 await click('#homeX .plan-tasks [data-sharework]');await until('!!document.getElementById("shRows")');
 await type('#shName','졸업식');await type('#shDue',iso(day(10)));
 await type('#shRows','졸업식 사회, 교무\n의자 준비, 교무 실무사\n영상 준비, 6학년 담임\n방송 점검 나래솔');
 const prev=await text('#shPrev');
 assert.match(prev,/졸업식 사회 → 나\n/);assert.match(prev,/의자 준비 → 나래솔/);assert.match(prev,/영상 준비 → 다은결, 라온결/);assert.match(prev,/방송 점검 → 나래솔/);
 await shot('share');
 await js('document.getElementById("sheetForm").requestSubmit();true');
 await until('!document.getElementById("shRows")','나눠 주기 창 닫힘');await wait(900);
 assert.deepEqual(sent.map(x=>[x.title,x.date,x.to.join()]).sort(),[['졸업식 · 방송 점검',iso(day(10)),B],['졸업식 · 영상 준비',iso(day(10)),C],['졸업식 · 의자 준비',iso(day(10)),B]].sort());
 now=await state();const made=now.checklists.find(c=>c.title==='졸업식 업무 분담');
 assert.deepEqual(made.items.map(i=>[i.who,i.text,!!i.sent]).sort(),[['나','졸업식 사회',false],['나래솔','의자 준비',true],['나래솔','방송 점검',true],['다은결','영상 준비',true],['라온결','영상 준비',false]].sort());
 // 계정을 모르는 선생님 한 분은 고르는 칸이 남는다.
 await until('!!document.querySelector("[data-assign] [data-mate=라온결]")','계정 고르는 칸');
 assert.match(await text('#todo'),/졸업식 사회/);
 // 오늘 화면: 내가 맡은 일과 내가 나눠 준 일의 진행이 ‘업무 할 일’에, 혼자 쓰는 일은 ‘내 할 일’에 따로 보인다.
 await js("location.hash='home'");await wait(300);
 k=await kinds();assert.match(k['업무 할 일'],/졸업식 사회/);assert.match(k['업무 할 일'],/0\/5[\s\S]*졸업식[\s\S]*남은 사람: 나, 나래솔, 다은결, 라온결/);
 assert.match(k['내 할 일'],/평가 계획 내기/);assert.ok(!/졸업식/.test(k['내 할 일']));
 await shot('two-kinds');
 // 내 몫을 체크하면 진행이 바로 바뀌고, 진행 줄을 누르면 그 체크리스트가 열린다.
 await js('(()=>{const b=[...document.querySelectorAll("#homeX .plan-tasks .kindGrp label.tk")].find(x=>x.innerText.includes("졸업식 사회")).querySelector("input");b.click();return true})()');await wait(400);
 k=await kinds();assert.match(k['업무 할 일'],/1\/5[\s\S]*남은 사람: 나래솔, 다은결, 라온결/);
 // 오늘 화면은 바로 가기이고, 일정 › 할 일 메뉴에서 같은 두 가지를 모두 본다.
 assert.ok(await js('!!document.querySelector("a[href=\\"#sched-todo\\"]")'),'일정 메뉴에 할 일');
 await js("location.hash='sched-todo'");await wait(400);
 const page=await js('(()=>{const p=document.querySelector(".panel[data-p=todo]");return [p.offsetWidth>300,[...p.querySelectorAll("[data-quicktodo],[data-sharework]")].filter(b=>b.offsetWidth).length,Object.fromEntries([...p.querySelectorAll(".todoKind")].map(g=>[g.querySelector(".kindHead").innerText.trim(),g.innerText]))]})()');
 assert.equal(page[0],true,'할 일 화면이 보인다');assert.equal(page[1],2);
 assert.match(page[2]['업무 할 일'],/내가 맡은 일[\s\S]*졸업식 사회[\s\S]*내가 나눠 준 일[\s\S]*1\/5[\s\S]*남은 사람: 나래솔, 다은결, 라온결/);
 assert.match(page[2]['내 할 일'],/평가 계획 내기/);
 await shot('todo-page');
 await js("location.hash='home'");await wait(300);
 await click('#homeX .plan-tasks [data-ckopen]');await wait(400);
 assert.equal(await js('location.hash'),'#req-ck');assert.match(await text('.ckl.on'),/졸업식 업무 분담[\s\S]*1\s*\/ 5 완료/);
 log('일 나누기: 자리 이름으로 찾아 바로 보내고, 모르는 계정만 남김');
 // 맡을 사람을 못 찾으면 만들지 않고 알려 준다.
 const count=sent.length;
 await js("location.hash='home'");await wait(300);await click('#homeX .plan-tasks [data-sharework]');await until('!!document.getElementById("shRows")');
 await type('#shName','가상 행사');await type('#shDue',iso(day(5)));await type('#shRows','안내장 만들기, 없는자리');
 await js('document.getElementById("sheetForm").requestSubmit();true');await wait(400);
 assert.match(await text('#sheetError'),/맡을 사람을 찾지 못했어요/);assert.equal(sent.length,count);
 await click('#sheetCancel');
 // 3. 교직원 등록의 두 칸: 이름과 이메일을 적으면 주소 목록이 따라 바뀌고, 저장할 때 이름과 계정이 이어진다.
 await js('document.getElementById("sfStaff").value="";document.getElementById("sfStaff").dispatchEvent(new Event("input",{bubbles:true}));true');await wait(100);
 assert.equal(await js('document.querySelectorAll("#sfRows .sfRow").length'),1,'빈 줄 하나');
 await type('#sfRows .sfRow:nth-child(1) [data-sfn]','라온결');await type('#sfRows .sfRow:nth-child(1) [data-sfm]','d@school.example');
 await click('#sfRowAdd');
 await type('#sfRows .sfRow:nth-child(2) [data-sfn]','나래솔');await type('#sfRows .sfRow:nth-child(2) [data-sfm]',B);
 assert.equal(await js('document.getElementById("sfStaff").value'),'d@school.example\n'+B);
 assert.equal(await js('keepMates({domain:"school.example",members:[{email:"a@school.example"},{email:"b@school.example"},{email:"d@school.example"}]})'),true);
 now=await state();assert.equal(now.ui.mates['라온결'],'d@school.example');
 // 업무분장표에 이미 같은 주소로 적힌 이름은 따로 적어 두지 않아도 이어져 있다.
 assert.deepEqual(await js('[mailOf("라온결"),mailOf("나래솔")]'),['d@school.example',B]);
 // 업무분장표의 빈 이메일 칸도 채워, 표를 함께 보는 선생님들 PC에서도 이어진다.
 assert.equal(await js('fillDutyMails()'),1);
 assert.deepEqual((await state()).sheets.find(x=>/업무분장/.test(x.name)).rows.slice(1).map(r=>r[0]+' '+r[5]),['가온별 '+A,'나래솔 '+B,'다은결 '+C,'라온결 d@school.example']);
 await js('drawStaffRows();true');
 assert.deepEqual(await js('[...document.querySelectorAll("#sfRows .sfRow")].map(r=>r.querySelector("[data-sfn]").value+" "+r.querySelector("[data-sfm]").value)'),['라온결 d@school.example','나래솔 '+B]);
 // 화면에서도 두 칸이 보이고 옆으로 넘치지 않는다.
 await js("location.hash='set-accounts';document.getElementById('schoolSetup').hidden=false;document.getElementById('schoolSetup').open=true;true");await wait(300);
 await js('document.getElementById("sfPeople").scrollIntoView({block:"center"});true');await shot('staff-rows');
 const seen=await js('(()=>{const r=document.querySelector("#sfRows .sfRow"),b=r.getBoundingClientRect();return [r.querySelector("[data-sfn]").offsetWidth>60,r.querySelector("[data-sfm]").offsetWidth>120,b.right<=innerWidth,document.getElementById("sfStaff").offsetWidth]})()');
 assert.deepEqual(seen,[true,true,true,0],'이름·이메일 두 칸이 보이고, 예전 주소 칸은 보이지 않는다');
 // 줄을 빼면 주소 목록에서도 빠진다.
 await click('#sfRows .sfRow:nth-child(1) [data-sfdel]');await wait(100);
 assert.equal(await js('document.getElementById("sfStaff").value'),B);
 log('교직원 등록: 이름과 이메일 두 칸, 저장하면 이름과 계정이 이어짐');
 assert.deepEqual(errors,[]);
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});
