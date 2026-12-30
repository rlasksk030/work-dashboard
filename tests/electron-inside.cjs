'use strict';
// 구글폼을 대시보드 안에서 만들고 고치고 응답하기, 업무분장표를 다른 선생님 PC에도 보이기, 고친 제목 배우기.
// 합성 계정과 가상 자료만 쓰고 외부 통신은 막는다. 실제 구글 화면은 이 검사로 확인할 수 없다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')(['dash:carry','school:docs','school:setup']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wd-inside-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
app.on('window-all-closed',()=>{});
const out=process.env.WD_SHOTS||path.join(profile,'shots');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms)),log=t=>console.log('PASS '+t);
const folderId='fixtureSchoolFolder',mail={admin:'lead@school.example',teacher:'staff@school.example'};
const who=new Map(),people=Object.entries(mail).map(([role,email],i)=>({id:'00000000-0000-4000-8000-00000000000'+i,email,role}));
const role=e=>who.get(e.sender.id);
let files=[],surveys=[],calls=[],embed={},failForm=false;
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role:role(e),email:mail[role(e)],windows:true}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:roles',()=>({members:people}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:team',(e,op)=>op==='sheetLinks'?{links:[]}:{data:{actor:people.find(p=>p.role===role(e)).id,people,role:role(e),requests:[],answers:[],events:[]},drafts:[]});
const docOf=f=>({id:f.id,name:f.name,team:true,managed:false,trashable:false,editable:true,tab:0,tabName:'시트1',height:100,width:26,tabs:[{tab:0,name:'시트1'}],rows:structuredClone(f.rows)});
ipcMain.handle('school:sheets',(e,op,x)=>{
 calls.push([role(e),op,x]);
 if(op==='status')return {enabled:true,connected:true,managerMode:false,schoolOnly:true,team:true,staff:['other@school.example'],folderId};
 if(op==='list')return {files:files.map(f=>({id:f.id,name:f.name,team:true}))};
 if(op==='create'){const f={id:'fixtureMadeSheet'+files.length,name:x.name,rows:[['']]};files.push(f);return {file:{id:f.id,name:f.name,team:true}}}
 const f=files.find(f=>f.id===x?.id);
 if(op==='tabs'&&f)return {book:docOf(f)};
 if(op==='read'&&f)return {doc:docOf(f)};
 if(op==='sync'&&f){f.rows=structuredClone(x.local.rows);f.name=x.local.name;return {doc:docOf(f)}}
 if(op==='surveys')return {items:surveys};
 if(op==='makeSurvey'){if(failForm)return {error:'formMake'};const item={id:'fixtureNewForm000'+surveys.length,name:x.title,mode:x.mode,url:x.url};surveys.unshift(item);return {item}}
 const s=surveys.find(s=>s.id===x?.id);
 if(op==='readSurvey'&&s)return {survey:s.mode==='gform'?{mode:'gform',title:s.name,id:s.id}:{mode:'form',title:s.name,url:s.url}};
 return {error:'permission'};
});
ipcMain.handle('sheet:embed',(e,op,x)=>{
 const mine=embed[role(e)]??={open:null,log:[],bounds:null,available:true};
 if(op!=='bounds')mine.log.push([op,x]);
 if(op==='open')mine.open=x;
 if(op==='close')mine.open=null;
 if(op==='bounds'){mine.bounds=x;return {visible:x.visible}}
 return {available:mine.available,open:!!mine.open,...(mine.open||{}),zoom:1,fail:'',loading:false,visible:!!mine.bounds?.visible};
});
async function open(name,width=1366){
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:860,webPreferences:{contextIsolation:true,sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'inside-'+name}});
 who.set(w.webContents.id,name);
 const errors=[],js=c=>w.webContents.executeJavaScript(c).catch(e=>{throw Error(c.slice(0,160)+' → '+errors.slice(-2).join(' / ')+' '+e.message)});
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,200))});
 const until=async(q,why)=>{for(let i=0;i<100;i++){if(await js(q))return;await wait(50)}throw Error('대기 실패 '+(why||q)+' '+errors)};
 const click=q=>js('document.querySelector('+JSON.stringify(q)+').click();true'),text=q=>js('document.querySelector('+JSON.stringify(q)+')?.innerText||""');
 const load=async()=>{await w.loadFile(path.join(__dirname,'../app/index.html'));await until('!!document.getElementById("introOK")');
  await js('if(document.querySelector("#intro").open)document.getElementById("introOK").click();window.confirm=()=>true;window.opened=[];window.open=u=>{opened.push(u);return null};true')};
 const go=async h=>{await js('location.hash='+JSON.stringify(h));await wait(250)};
 const state=()=>js('JSON.parse(localStorage[Object.keys(localStorage).filter(k=>/^work-dash-v2/.test(k)).sort((a,b)=>localStorage[b].length-localStorage[a].length)[0]])');
 const shot=async n=>fs.writeFileSync(path.join(out,n+'.png'),(await w.webContents.capturePage()).toPNG());
 await load();
 return {w,js,until,click,text,load,go,state,shot,errors};
}
app.whenReady().then(async()=>{
 const a=await open('admin'),t=await open('teacher');

 // 1. 구글폼
 await a.go('req-poll');await a.until('!document.getElementById("surveyNew").hidden');
 const make=async(p,title,mode)=>{await p.click('#surveyNew');await p.js('document.querySelector("#sheetForm [name=title]").value='+JSON.stringify(title)+';const m=document.getElementById("surveyMode");m.value='+JSON.stringify(mode)+';m.dispatchEvent(new Event("change"));true')};
 await make(a,'연수 희망 조사','gform');
 assert.deepEqual(await a.js('["surveyLines","surveyGoogle","surveyMade"].map(i=>document.getElementById(i).hidden)'),[true,true,false]);
 assert.equal(await a.text('#sheetAccept'),'만들고 열기');
 assert.match(await a.text('#sheetForm'),/구글폼의 응답은 승인 교직원/);await wait(300);await a.shot('form-new');
 failForm=true;await a.click('#sheetForm [name=safe]');await a.click('#sheetAccept');
 await a.until('document.querySelector("#sheetError").textContent.includes("만들어 둔 구글폼 연결")','만들지 못하면 다른 길을 알려 줌');
 failForm=false;await a.click('#sheetAccept');
 await a.until('!document.getElementById("embedBox").hidden&&!document.getElementById("sheetDialog").open');
 const id=surveys[0].id;
 assert.deepEqual(embed.admin.open,{id,tab:0,kind:'formEdit'});
 for(let i=0;i<40&&!embed.admin.bounds?.visible;i++)await wait(50);
 assert.equal(embed.admin.bounds.visible,true);
 assert.ok(embed.admin.bounds.width>900&&embed.admin.bounds.height>500,JSON.stringify(embed.admin.bounds));
 assert.match(await a.text('#embedBox'),/설문 목록[\s\S]*질문 고치기 › 연수 희망 조사[\s\S]*게시/);
 assert.equal(await a.js('[...document.querySelectorAll("#staffSurveys button")].filter(b=>b.offsetWidth&&!b.closest("#embedBox")).length'),0,'뒤에 가려진 단추는 누를 수 없음');
 await wait(400);assert.ok((await a.js('getComputedStyle(document.getElementById("embedWide")).color')).match(/\d+/g).slice(0,3).every(v=>v<140),'단추 글자가 보임');await a.shot('form-edit');
 // 다른 메뉴로 가면 숨기고, 돌아오면 다시 보인다. 업무 시트 화면에는 나타나지 않는다.
 await a.go('data-sheet');for(let i=0;i<40&&embed.admin.bounds.visible;i++)await wait(50);
 assert.equal(embed.admin.bounds.visible,false);assert.equal(await a.js('!!document.getElementById("bookNav").offsetWidth&&!document.querySelector("#bookPane.embed")'),true);
 await a.go('req-poll');for(let i=0;i<40&&!embed.admin.bounds.visible;i++)await wait(50);
 assert.equal(embed.admin.bounds.visible,true);
 await a.click('#embedClose');await a.until('document.getElementById("embedBox").hidden&&!!document.getElementById("surveyNew").offsetWidth');
 assert.equal(embed.admin.open,null);
 // 학교 공유 폴더의 ‘드라이브에서 열기’도 바깥 브라우저가 아니라 이 창 안의 구글 화면으로 연다.
 await a.go('data-folder');await a.until('!!document.querySelector("#fmeta a[href^=\\"https://drive.google.com/drive/folders/\\"]")','드라이브에서 열기 링크');
 const outBefore=(await a.js('window.opened')).length;
 await a.click('#fmeta a');
 await a.until('!document.getElementById("embedBox").hidden&&document.getElementById("embedClose").textContent.includes("폴더 목록")');
 assert.deepEqual(embed.admin.open,{id:folderId,tab:0,kind:'folder'});
 assert.equal((await a.js('window.opened')).length,outBefore,'바깥 브라우저로 열지 않음');
 assert.equal(await a.js('document.getElementById("embedBox").parentElement.dataset.v'),'data-folder');
 assert.ok((await a.text('#embedName')).includes('학교 공유 폴더'));
 assert.ok((await a.text('#embedState')).includes('구글 드라이브 화면 그대로')&&!(await a.text('#embedState')).includes('구글 시트에'));
 for(let i=0;i<40&&!embed.admin.bounds.visible;i++)await wait(50);
 assert.equal(embed.admin.bounds.visible,true);
 assert.equal(await a.js('[...document.querySelectorAll("[data-v=data-folder] button")].filter(b=>b.offsetWidth&&!b.closest("#embedBox")).length'),0,'뒤에 가려진 단추는 누를 수 없음');
 await a.shot('folder-inside');
 await a.click('#embedClose');await a.until('document.getElementById("embedBox").hidden&&!!document.getElementById("fmeta").offsetWidth');
 assert.equal(embed.admin.open,null);
 // 다른 선생님은 목록에서 골라 창 안에서 바로 응답한다.
 await t.go('req-poll');await t.until('!!document.querySelector("#surveyList button")');
 assert.match(await t.text('#surveyList'),/구글폼 · 연수 희망 조사/);
 await t.click('#surveyList button');await t.until('document.querySelectorAll("#surveyDetail button").length===2');await wait(300);await t.shot('form-list');
 await t.click('#surveyDetail button');await t.until('!document.getElementById("embedBox").hidden');
 assert.deepEqual(embed.teacher.open,{id,tab:0,kind:'formView'});
 // 응답하다 고치기로 바꾸면 같은 폼이라도 다른 화면을 연다.
 await t.click('#embedClose');await t.click('#surveyDetail button:last-of-type');await t.until('document.getElementById("embedName").textContent.includes("질문 고치기")');
 assert.equal(embed.teacher.open.kind,'formEdit');await t.click('#embedClose');
 // 게시된 주소를 연결한 폼도 창 안에서 응답할 수 있고, 전에 있던 화면과 브라우저 길은 그대로다.
 await make(t,'연수 의견','form');
 await t.js('document.getElementById("surveyURL").value="https://docs.google.com/forms/d/e/fixturePublishedForm/viewform";document.getElementById("surveyScope").click();document.querySelector("#sheetForm [name=safe]").click();document.getElementById("sheetAccept").click();true');
 await t.until('!!document.querySelector("#surveyDetail iframe")&&!!document.querySelector("#surveyDetail a")&&!!document.querySelector("#surveyDetail button")');
 await t.click('#surveyDetail button');await t.until('!document.getElementById("embedBox").hidden');
 assert.deepEqual(embed.teacher.open,{id:'fixturePublishedForm',tab:0,kind:'formLink'});await t.click('#embedClose');
 // 구글이 창 안 로그인을 받지 않는 PC에서는 브라우저로 연다.
 await t.js('localStorage.setItem("wd-embed-off2",String(Date.now()));true');
 await t.js('[...document.querySelectorAll("#surveyList button")].find(b=>b.textContent.includes("희망 조사")).click();true');
 await t.until('document.querySelectorAll("#surveyDetail button").length===2');await t.click('#surveyDetail button');await wait(200);
 assert.deepEqual(await t.js('opened'),['https://docs.google.com/forms/d/'+id+'/viewform']);
 await t.js('localStorage.removeItem("wd-embed-off2");true');
 log('구글폼을 안에서 만들고 고치고 응답 · 못 만들면 연결 길 안내 · 창 안에 못 열면 브라우저');

 // 2. 업무분장표
 const put=(p,rows)=>p.js('(()=>{const s=dutySheet();const ok=commitRows(s,'+JSON.stringify(rows)+');drawDuty();return ok})()');
 const head=['이름','직위','부서','담당 업무','장소'],row=(n,w)=>[n,'교사','교무부',w,''];
 await t.go('info-duty');assert.equal(await t.js('document.getElementById("dutyShare").hidden'),true);
 assert.equal(await t.js('dutyRows().length'),0);
 const doc=(p,list)=>p.js('dutyApply('+JSON.stringify(list.map(([n,work])=>({n,pos:'교사',g:'교무부',work,room:''})))+',true);drawDuty();true');
 await a.go('info-duty');await doc(a,[['가온별','정보'],['나래솔','방송'],['다은결','안전']]);
 assert.match(await a.text('#dutyShare'),/이 PC에서만 보여요[\s\S]*선생님들 PC에도 보이기/);await wait(400);await a.shot('duty-before');
 assert.equal(files.length,0,'누르기 전에는 올리지 않음');
 await a.click('[data-dutyshare]');await a.until('document.getElementById("sheetDialog").open');
 assert.match(await a.text('#sheetForm'),/3명/);await a.shot('duty-ask');
 await a.click('#sheetForm [name=safe]');await a.click('#sheetAccept');
 await a.until('!document.getElementById("sheetDialog").open&&document.getElementById("dutyShare").innerText.includes("함께 보는 표")','함께 보기');
 assert.deepEqual(files.map(f=>[f.name,f.rows.length]),[['업무분장표',4]]);
 // 선생님 PC는 다시 열면 알아서 받는다. 누를 것이 없고, 함께 보는 표는 고칠 수 없다.
 await t.load();await t.go('info-duty');await t.until('dutyRows().length===3','다른 PC에 들어옴');
 assert.match(await t.text('#dlist'),/가온별[\s\S]*나래솔[\s\S]*다은결/);
 assert.equal(await t.js('document.querySelectorAll("#dlist [data-dued],#dlist [data-dudel]").length'),0);
 assert.equal(await t.js('document.getElementById("duadd").hidden'),true);
 assert.equal((await t.state()).sheets.filter(s=>/업무분장/.test(s.name)).length,1);await t.shot('duty-teacher');
 // 관리자가 더 짧은 새 표로 바꾸면 예전 사람이 남지 않는다.
 await doc(a,[['가온별','학사'],['라온빛','독서']]);
 for(let i=0;i<60&&files[0].rows[1][3]!=='학사';i++)await wait(50);
 assert.deepEqual(files[0].rows.filter(r=>r[0]).map(r=>r[0]),['이름','가온별','라온빛']);
 await t.load();await t.go('info-duty');await t.until('dutyRows().map(r=>r.n).join()==="가온별,라온빛"','바뀐 표를 받음');
 // 목록에서 뺀 표는 다시 넣지 않는다.
 await t.js('removeFile(dutySheet());true');await t.click('#sheetAccept');await wait(150);
 await t.load();await wait(700);assert.equal(await t.js('dutyRows().length'),0);
 assert.equal((await t.state()).ui.dutySkip,files[0].id);
 await t.js('(()=>{const k=Object.keys(localStorage).filter(k=>/^work-dash-v2/.test(k)).sort((a,b)=>localStorage[b].length-localStorage[a].length)[0],s=JSON.parse(localStorage[k]);delete s.ui.dutySkip;localStorage[k]=JSON.stringify(s)})()');await t.load();await t.go('info-duty');await t.until('dutyRows().length===2','빼기를 취소하면 다시 받음');
 await t.js('removeFile(dutySheet());true');await t.click('#sheetAccept');await wait(150);
 // 직접 적어 둔 표가 있으면 덮지 않고, 같은 이름의 표가 둘이면 넣지 않는다.
 await put(t,[head,row('마루찬','체육')]);await t.load();await wait(700);
 assert.equal(await t.js('dutyRows().map(r=>r.n).join()'),'마루찬');
 await put(t,[head]);files.push({id:'fixtureOtherDuty01',name:'업무분장표',rows:[head,row('바다린','음악')]});
 await t.load();await wait(700);assert.equal(await t.js('dutyRows().length'),0);
 files.pop();
 log('업무분장표를 한 번 눌러 함께 보기 · 다른 PC에 저절로 · 줄어든 표 · 뺀 표와 직접 적은 표 지키기');

 // 3. 고친 제목 배우기
 const day0=new Date(),day=n=>{const d=new Date(day0);d.setDate(d.getDate()+n);return d},dot=d=>d.getFullYear()+'. '+(d.getMonth()+1)+'. '+d.getDate()+'.';
 const note=async s=>{await t.js('document.getElementById("drop").value='+JSON.stringify(s)+';extract();true');return t.js('[...document.querySelectorAll("#cands .ttl")].map(i=>({title:i.value,kind:document.querySelector("#cands [data-k=kind][data-ci=\\""+i.dataset.ci+"\\"]").value,fix:/전에 고친 대로 넣었어요/.test(document.getElementById("cands").textContent)}))')};
 const events=async()=>(await t.state()).events;
 const auto=async s=>{await t.js('document.getElementById("auto").checked=true;document.getElementById("drop").value='+JSON.stringify(s)+';afterInput();true');await wait(150);return (await events()).length};
 const text=(n,s='별빛 독서 운영 보고서 제출')=>dot(day(n))+'까지 '+s;
 await t.go('sched-cal');
 const first=(await note(text(10)))[0].title;assert.match(first,/별빛 독서 운영 보고서/);
 const fixTitle=v=>t.js('(()=>{const i=document.querySelector("#cands [data-ci=\\"0\\"][data-k=title]");i.value='+JSON.stringify(v)+';i.dispatchEvent(new Event("input",{bubbles:true}));i.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 await fixTitle('독서 보고서 내기');await t.js('register(true);true');
 let ev=(await t.state()).events;assert.deepEqual(ev.map(e=>[e.title,!!e.was]),[['독서 보고서 내기',true]]);
 // 한 번 고친 것은 바꿔 두되 확인을 받는다.
 assert.deepEqual((await note(text(17)))[0],{title:'독서 보고서 내기',kind:'마감',fix:true});
 assert.equal(await auto(text(17)),1,'한 번 배운 것은 알아서 등록하지 않음');
 assert.match(await t.text('#cands'),/전에 고치신 대로 바꿔 두었어요[\s\S]*처음 읽은 것은 ‘별빛 독서 운영 보고서/);await t.shot('learned');
 await t.js('register(true);true');
 // 같은 수정이 두 번 쌓이면 바로 등록한다.
 assert.equal(await auto(text(24)),3);assert.equal((await events()).at(-1).title,'독서 보고서 내기');
 // 다른 제목, 흔한 말뿐인 제목에는 쓰지 않는다.
 assert.equal((await note(text(18,'한빛 과학 운영 보고서 제출')))[0].fix,false);
 await note(text(11,'연수 신청서 제출'));await fixTitle('신청서 내기');await t.js('register(true);true');assert.equal((await note(text(18,'연수 신청서 제출')))[0].fix,false);
 // 달력에서 나중에 고친 제목도 배운다. 다르게 고친 적이 있으면 쓰지 않는다.
 assert.equal(await auto(text(12,'한빛 과학 운영 보고서 제출')),5);
 await t.js('openEv('+JSON.stringify((await events()).at(-1).id)+');document.getElementById("edti").value="과학 보고서";document.getElementById("edgo").click();true');
 assert.equal((await note(text(19,'한빛 과학 운영 보고서 제출')))[0].title,'과학 보고서');
 await fixTitle('과학실 보고서');await t.js('register(true);true');
 assert.equal((await note(text(26,'한빛 과학 운영 보고서 제출')))[0].fix,false,'두 가지로 고친 제목은 그대로');
 // 숫자가 달라진 수정은 그때만 맞는 말일 수 있다.
 await note(text(13,'푸른 숲 체험 계획서 제출'));await fixTitle('3차 숲 체험 계획서');await t.js('register(true);true');
 assert.equal((await note(text(20,'푸른 숲 체험 계획서 제출')))[0].fix,false);
 // 끄면 쓰지 않고, 초기화하면 처음 제목을 모두 지운다. 일정은 그대로다.
 await t.js('{const c=document.getElementById("learnDates");c.checked=false;c.onchange({target:c})}true');assert.equal((await note(text(27)))[0].fix,false);
 await t.js('{const c=document.getElementById("learnDates");c.checked=true;c.onchange({target:c})}true');assert.equal((await note(text(27)))[0].fix,true);
 const n=(await events()).length;await t.click('#clearDatesModel');
 assert.equal((await note(text(27)))[0].fix,false);assert.deepEqual([(await events()).length,(await events()).filter(e=>e.was).length],[n,0]);
 log('고친 제목 배우기 · 한 번은 확인, 두 번부터 바로 · 엇갈린 수정과 흔한 제목 제외 · 끄기와 초기화');
 // 4. 확인 창에서 고른 것 배우기
 const reg=async()=>{await t.js('window.confirm=()=>true;register(true);true');await wait(60)};
 const asks=async(x,why)=>{const n=(await events()).length;assert.equal(await auto(x),n,'묻지 않고 등록함: '+x);assert.match(await t.text('#cands'),why,x)};
 const goes=async x=>{const n=(await events()).length;assert.equal(await auto(x),n+1,'아직 물음: '+x);return (await events()).at(-1)};
 const set=(k,v)=>t.js('(()=>{const i=document.querySelector("#cands [data-ci=\\"0\\"][data-k='+k+']");i.value='+JSON.stringify(v)+';i.dispatchEvent(new Event("input",{bubbles:true}));i.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 const bare=(n,x)=>dot(day(n))+' 14시 '+x+' (준비물 없음)';
 // 같은 문장을 두 번 그대로 등록하면 세 번째부터 묻지 않는다. 다른 행사에 적힌 같은 문장도 마찬가지다.
 await asks(bare(30,'은하 독서 모임'),/없/);await reg();assert.match(await t.text('#cands'),/한 번 더 똑같이/);
 await asks(bare(31,'은하 과학 모임'),/없/);await reg();assert.match(await t.text('#cands'),/고르신 것을 배웠어요/);
 assert.equal((await goes(bare(32,'은하 미술 모임'))).time,'14:00');assert.match(await t.text('#cands'),/전에 확인해 주신 대로 묻지 않고/);await t.shot('confirmed');
 // 배운 대로 넣은 것을 취소하면 배운 것도 잊고 다시 묻는다.
 await t.click('#undoNote');await wait(80);await asks(bare(33,'은하 음악 모임'),/없/);
 // 열리지 않거나 정해지지 않았다는 말은 몇 번을 등록해도 늘 묻는다.
 for(const [i,x] of ['(회의 없음)','(추후 확정)','(우천 시 강당)'].entries())for(let k=0;k<4;k++){await asks(dot(day(40+i*5+k))+' 14시 은하 체육 모임 '+x,/알아서 넣지 않았어요/);if(k<3)await reg()}
 // 오전·오후: 같은 일을 두 번 저녁으로 고르면 다음부터 저녁으로 넣고, 다른 일은 묻는다.
 for(const n of [60,61]){await asks(dot(day(n))+' 7시 은하 합창 모임',/오전인지 오후인지/);await set('time','19:00');await reg()}
 assert.equal((await goes(dot(day(62))+' 7시 은하 합창 모임')).time,'19:00');
 await asks(dot(day(63))+' 7시 은하 축구 모임',/오전인지 오후인지/);await asks(dot(day(63))+' 8시 은하 합창 모임',/오전인지 오후인지/);
 // 한 번이라도 다르게 고르면 다시 묻는다.
 await note(dot(day(64))+' 7시 은하 합창 모임');await set('time','07:00');await reg();await asks(dot(day(65))+' 7시 은하 합창 모임',/오전인지 오후인지/);
 // 전에 등록한 것과 똑같은 쪽지를 다르게 골라도 다시 묻는다.
 for(const n of [80,81]){await asks(dot(day(n))+' 7시 은하 연극 모임',/오전인지 오후인지/);await set('time','19:00');await reg()}
 await note(dot(day(80))+' 7시 은하 연극 모임');await set('time','07:00');await reg();await asks(dot(day(82))+' 7시 은하 연극 모임',/오전인지 오후인지/);
 // 끄면 배운 것을 쓰지 않고, 초기화하면 지운다.
 for(const n of [70,71]){await asks(bare(n,'은하 토론 모임'),/없/);await reg()}
 await t.js('{const c=document.getElementById("learnDates");c.checked=false;c.onchange({target:c})}true');await asks(bare(72,'은하 토론 모임'),/없/);
 await t.js('{const c=document.getElementById("learnDates");c.checked=true;c.onchange({target:c})}true');await goes(bare(72,'은하 토론 모임'));
 await t.click('#clearDatesModel');assert.equal((await events()).filter(e=>e.oks||e.oku).length,0);await asks(bare(73,'은하 토론 모임'),/없/);
 log('확인에서 고른 답 배우기 · 두 번이면 묻지 않음 · 취소하면 잊음 · 취소·미정은 늘 물음 · 오전·오후 · 끄기와 초기화');
 assert.deepEqual([...a.errors,...t.errors],[]);
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
