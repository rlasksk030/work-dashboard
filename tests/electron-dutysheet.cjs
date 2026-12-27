'use strict';
// 업무분장표를 어떤 순서로 고쳐도, 같은 표라면 업무가 같은 계정으로 가거나 확인받기 전에는 가지 않는지 실제 화면에서 본다(WD-073). 합성 계정과 가상 자료만 쓴다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'dutysheet-'));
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
 const w=new BrowserWindow({show:false,useContentSize:true,width:1366,height:860,webPreferences:{contextIsolation:true,sandbox:true,preload:path.join(__dirname,'../app/preload.cjs'),partition:'dutysheet'}});
 const js=c=>w.webContents.executeJavaScript(c),errors=[];
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,200))});
 const until=async(q,why)=>{for(let i=0;i<80;i++){if(await js(q))return;await wait(50)}throw Error('대기 실패 '+(why||q)+' '+errors)};
 const text=q=>js('document.querySelector('+JSON.stringify(q)+')?.innerText||""'),click=q=>js('document.querySelector('+JSON.stringify(q)+').click();true');
 await w.loadFile(path.join(__dirname,'../app/index.html'));
 // 숨긴 창에는 초점이 없어 칸을 떠나도 focusout이 오지 않는다. 실제 사용처럼 초점이 있는 창으로 본다.
 w.webContents.debugger.attach();await w.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 await until('!!document.getElementById("introOK")');await js("document.getElementById('introOK').click();window.confirm=()=>true;true");
 await click('#auto');await click('#auto');
 const key=await js('Object.keys(localStorage).sort((a,b)=>localStorage[b].length-localStorage[a].length)[0]');
 const state=()=>js('JSON.parse(localStorage['+JSON.stringify(key)+'])');
 const seed=async fn=>{await js('('+fn+')('+JSON.stringify(key)+')');await w.reload();await wait(150);await until('!!document.getElementById("spsay")');await js('window.confirm=()=>true;true')};
 await seed(function(key){
  const s=JSON.parse(localStorage[key]);
  s.sheets.find(x=>/업무분장/.test(x.name)).rows=[['이름','직위','부서','담당 업무','장소','이메일'],['가온별','교사','교무부','정보','','a@school.example'],['나래솔','교사','연구부','방송','','b@school.example'],['다은결','교사','생활부','안전','','']];
  s.bud={items:[{id:'b1',kind:'work',name:'학습 지원',b:500000},{id:'b2',kind:'work',name:'독서교육',b:300000},{id:'b3',kind:'cls',name:'학급운영비',b:200000}]};
  localStorage[key]=JSON.stringify(s)
 }.toString());
 const row=(n,m)=>[n,'교사','','','',m],head=['이름','직위','부서','담당 업무','장소','이메일'];
 const make=(duty,mates,items)=>seed('(key=>{const s=JSON.parse(localStorage[key]);s.sheets.find(x=>/업무분장/.test(x.name)).rows='+JSON.stringify([head,...duty])+';s.ui.mates='+JSON.stringify(mates)+';delete s.ui.mateSame;delete s.ui.mailOwn;delete s.ui.mateBase;s.checklists=[{id:"clash",title:"가상 연수 업무 분담",owner:"나",due:'+JSON.stringify(iso(day(12)))+',needFile:false,items:'+JSON.stringify(items.map(([who,text],i)=>({id:'c'+i,who,text,done:false,by:'',at:'',file:'',due:''})))+'}];localStorage[key]=JSON.stringify(s)})');
 const box=async()=>{await js("location.hash='home'");await wait(200);await js("location.hash='req-ck'");await wait(200);await js("document.getElementById('ckmine').checked=false;drawChecklists();true");await until('!!document.querySelector("[data-ckassign=clash]")','보낼 칸 단추');await click('[data-ckassign=clash]');return again()},again=()=>js('document.querySelector("[data-assign]").innerText');
 const choose=(n,v,yes)=>js('window.confirm=t=>{window.__ask=t;return '+yes+'};window.__ask="";(()=>{const s=document.querySelector("[data-mate='+n+']");s.value='+JSON.stringify(v)+';s.dispatchEvent(new Event("change",{bubbles:true}));return window.__ask})()');
 // 같은 분이라는 확인은 확인받은 두 이름과 계정에만 맞다. 상대가 바뀌면 다시 묻는다(WD-072 1번).
 const A='a@school.example',B='b@school.example',C='c@school.example',group=[row('가온별',A),row('나래솔',B)];
 const dutyPut=rows=>js('saveLists({sheets:JSON.parse(localStorage['+JSON.stringify(key)+']).sheets.map(x=>/업무분장/.test(x.name)?{...x,rows:'+JSON.stringify([head,...rows])+'}:x)})'),dutySeed=rows=>seed('(key=>{const s=JSON.parse(localStorage[key]);s.sheets.find(x=>/업무분장/.test(x.name)).rows='+JSON.stringify([head,...rows])+';localStorage[key]=JSON.stringify(s)})');
 const go=async()=>{const n=sent.length;await js('(()=>{const b=document.querySelector("[data-assign] [data-assigngo]");if(b)b.click();return true})()');await wait(900);return sent.slice(n).map(x=>[x.title.split(' · ')[1],x.date,...x.to])},off=()=>js('document.querySelector("[data-assigngo]")?.disabled??true');
 const one=[['다은결','좌석 준비']],due=iso(day(12)),reopen=()=>seed('(()=>{})');
 // PC에만 있는 업무분장표를 업무 시트 화면에서 실제 칸으로 고친다.
 const start=async(rows,mates,items)=>{await make(rows,mates,items||one);await seed('(key=>{const s=JSON.parse(localStorage[key]);const x=s.sheets.find(x=>/업무분장/.test(x.name));x.own=true;x.id="wd73";delete x.gsId;delete x.team;localStorage[key]=JSON.stringify(s)})')};
 const open=async()=>{await js("location.hash='data-sheet'");await wait(250);await js('switchFile("wd73");true');await until('!!document.querySelector("#ownbox [data-or=\\"2\\"][data-oc=\\"0\\"]")','업무 시트')};
 const cells=async()=>(await state()).sheets.find(x=>x.id==='wd73').rows.slice(1).map(r=>r[0]+' '+r[5]),blur=()=>js('document.activeElement.blur();true');
 // 한 글자씩 적는다. 글자마다 저장된다.
 const type=async(r,c,v)=>{const got=await js('(()=>{const x=document.querySelector("#ownbox [data-or=\\"'+r+'\\"][data-oc=\\"'+c+'\\"]");x.focus();x.select();if(x.value)document.execCommand("delete");for(const t of '+JSON.stringify(v)+')document.execCommand("insertText",false,t);return [x.value,document.activeElement===x]})()');assert.deepEqual(got,[v,true]);await blur()};
 const paste=async(r,rows)=>{assert.equal(await js('(()=>{const x=document.querySelector("#ownbox [data-or=\\"'+r+'\\"][data-oc=\\"0\\"]");x.focus();const d=new DataTransfer();d.setData("text/plain",'+JSON.stringify(rows.map(x=>x.join('\t')).join('\n'))+');const e=new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true});x.dispatchEvent(e);return e.defaultPrevented})()'),true);await wait(100)};
 const undo=async()=>{await js('document.querySelector("#ownbox [data-ownundo]").scrollIntoView({block:"center"});true');const at=await js('(()=>{const b=document.querySelector("#ownbox [data-ownundo]"),r=b.getBoundingClientRect();return b.disabled?null:{x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2)}})()');assert.ok(at,'되돌리기');for(const t of ['mouseDown','mouseUp'])w.webContents.sendInputEvent({type:t,...at,button:'left',clickCount:1});await wait(300);return text('#mini-toast')};
 // 전임자 줄의 이름이 새 담당자로 바뀐 표. 가는 길이 달라도 확인받기 전에는 보내지 않는다(WD-073 1번).
 const paths={
  '바로 바꾸기':()=>type(2,0,'다은결'),
  '비우고 적기':async()=>{await type(2,0,'');await type(2,0,'다은결')},
  '비우고 다시 열어 적기':async()=>{await type(2,0,'');await reopen();await open();await type(2,0,'다은결')},
  '두 칸 덮어 붙이기':()=>paste(2,[['다은결','교사']]),
  '비우고 붙이기':async()=>{await type(2,0,'');await paste(2,[['다은결','교사']])},
  '이메일도 비웠다가 다시 적기':async()=>{await type(2,0,'');await type(2,5,'');await type(2,0,'다은결');await type(2,5,B)}
 };
 for(const [name,run] of Object.entries(paths)){
  await start(group,{});await open();await run();assert.deepEqual(await cells(),['가온별 '+A,'다은결 '+B],name);
  assert.match(await box(),/b@school.example은 전에 나래솔 선생님의 주소였어요/,name);await reopen();
  assert.match(await box(),/b@school.example은 전에 나래솔 선생님의 주소였어요/,name);assert.equal(await off(),true,name);assert.deepEqual(await go(),[],name)
 }
 // 확인하면 그 계정으로 가고 다시 묻지 않는다. 원래 이름으로 되돌리면 확인 없이 원래대로 간다.
 await choose('다은결',B,true);await reopen();assert.match(await box(),/받는 계정 b@school.example/);assert.deepEqual(await go(),[['좌석 준비',due,B]]);
 await start(group,{},[['나래솔','명단 정리']]);await open();await type(2,0,'');await type(2,0,'나래솔');assert.match(await box(),/받는 계정 b@school.example/);assert.deepEqual(await go(),[['명단 정리',due,B]]);
 // 이름보다 이메일을 먼저 적은 새 줄은 전 주인이 없으므로 묻지 않는다. 이름을 적는 중간 글자를 전 주인으로 보지 않는다.
 await start([row('가온별',A),row('','')],{});await open();await type(2,5,C);await type(2,0,'다은결');assert.match(await box(),/받는 계정 c@school.example/);
 // 이름 없이 이메일만 있던 줄은 누구의 주소였는지 몰라 확인받는다.
 await start([row('가온별',A),row('',B)],{});await open();await type(2,0,'다은결');assert.match(await box(),/이름 없이 적혀 있던 주소/);assert.deepEqual(await go(),[]);
 log('업무 시트에서 이름을 비웠다가 적어도 전임자에게 보내지 않음');
 // 계정을 고른 뒤 표에 새 이메일을 적으면, 첫 등록이든 나눠 넣든 표의 주소로 간다(WD-073 2번).
 const two=[row('가온별',A),row('다은결',C)];
 for(const [name,rows,run] of [['한꺼번에',[row('',''),row('','')],()=>paste(1,two)],['한 줄씩',[row('',''),row('','')],async()=>{await paste(1,two.slice(0,1));await paste(2,two.slice(1))}],['거꾸로',[row('',''),row('','')],async()=>{await paste(2,two.slice(1));await paste(1,two.slice(0,1))}],['칸마다',[row('',''),row('','')],async()=>{await type(2,5,C);await type(2,0,'다은결');await type(1,0,'가온별');await type(1,5,A)}],['한 명만',[row('',''),row('','')],()=>paste(1,two.slice(1))]]){
  await start(rows,{});await box();await choose('다은결',B,true);await open();await run();await reopen();
  assert.match(await box(),/받는 계정 c@school.example/,name);assert.deepEqual(await go(),[['좌석 준비',due,C]],name)
 }
 // 0.1.86에서 고른 계정이 지금 표와 다르면 어느 쪽이 새것인지 모르므로 한 번 확인받는다.
 await start(two,{'다은결':B});assert.match(await box(),/업무분장표에는 c@school.example로 적혀 있고, 전에는 b@school.example을 골랐어요/);assert.deepEqual(await go(),[]);
 await choose('다은결',C,true);await reopen();assert.match(await box(),/받는 계정 c@school.example/);
 log('첫 업무분장표를 어떻게 넣어도 새 이메일로 보냄');
 // 0.1.86에서 고른 계정과 표가 달랐다면, 표의 이메일을 지워도 직접 고르기 전에는 보내지 않는다(WD-075).
 const clash=/맞는 계정을 다시 골라 주세요/,wait4=async name=>{for(const again of [false,true]){if(again)await reopen();const t=await box();assert.match(t,clash,name);assert.doesNotMatch(t,/받는 계정/,name);assert.equal(await off(),true,name);assert.deepEqual(await go(),[],name)}};
 const wipes={
  '이메일만 지우기':()=>type(2,5,''),
  '다시 열고 지우기':async()=>{await reopen();await open();await type(2,5,'')},
  '이름과 이메일을 지우고 이름만 다시 적기':async()=>{await type(2,0,'');await type(2,5,'');await type(2,0,'다은결')},
  '줄을 빈칸으로 덮어 붙이고 이름만 다시 적기':async()=>{await paste(2,[['','','','','','']]);await type(2,0,'다은결')},
  '다른 주소를 적었다가 지우기':async()=>{await type(2,5,'d@school.example');await type(2,5,'')}
 };
 for(const [name,run] of Object.entries(wipes)){await start(two,{'다은결':B});assert.match(await box(),clash,name);await open();await run();assert.equal((await cells())[1],'다은결 ',name);await wait4(name)}
 // 직접 고르면 어느 쪽이든 그 계정으로 가고, 다시 켜도 묻지 않는다.
 for(const pick of [B,C]){await start(two,{'다은결':B});await open();await type(2,5,'');await box();await choose('다은결',pick,true);await reopen();assert.match(await box(),new RegExp('받는 계정 '+pick));assert.deepEqual(await go(),[['좌석 준비',due,pick]])}
 // 고른 뒤에 표의 이메일을 지우는 것과, 처음부터 표에 이메일이 없던 평범한 선택.
 await start(two,{'다은결':B});await box();await choose('다은결',C,true);await open();await type(2,5,'');assert.match(await box(),/학교 계정 고르기/);assert.deepEqual(await go(),[]);
 await start([row('가온별',A),row('다은결','')],{'다은결':B});assert.match(await box(),/받는 계정 b@school.example/);assert.deepEqual(await go(),[['좌석 준비',due,B]]);
 // 표의 주소 대신 다른 계정을 고른 뒤 그 주소를 지우면 고른 계정으로 가고, 지웠던 주소를 다시 적으면 어느 쪽인지 확인한다.
 await start(two,{'다은결':B});await box();await choose('다은결',B,true);await open();await type(2,5,'');assert.match(await box(),/받는 계정 b@school.example/);await open();await type(2,5,C);await wait4('지운 주소 다시 적기');
 // 되돌리면 다툼도 그대로 돌아온다. 같은 이름이 두 줄이었어도 같다.
 await start(two,{'다은결':B});await open();await type(2,5,'');await undo();assert.deepEqual(await cells(),['가온별 '+A,'다은결 '+C]);assert.match(await box(),/업무분장표에는 c@school.example로 적혀 있고/);
 await start([row('가온별',A),row('다은결',C),row('다은결','')],{'다은결':B});await open();await type(3,0,'');await type(2,5,'');await wait4('같은 이름 두 줄');
 // 전임자의 주소가 딸려 와 멈춘 뒤 그 주소를 지워도, 전에 고른 계정으로 말없이 보내지 않는다.
 await start(group,{});await box();await choose('다은결',C,true);await open();await type(2,0,'다은결');assert.match(await box(),clash);await open();await type(2,5,'');await wait4('딸려 온 주소 지우기');
 // 0.1.86에서 만든 백업을 되살린 바로 뒤에도 같다.
 await start(two,{'다은결':B});const back=await state();for(const k of ['mateBase','mailOwn','mateSame'])delete back.ui[k];
 await start([row('가온별',A),row('다은결','')],{});await js('document.getElementById("bin").value='+JSON.stringify(JSON.stringify(back))+';document.getElementById("brestore").click();true');await until('!!document.getElementById("brok")','복원 확인');await click('#brok');await until('!!document.getElementById("brundo")','복원');
 await open();await type(2,5,'');await wait4('백업을 되살린 뒤');
 log('표와 고른 계정이 달랐으면 이메일을 지워도 직접 고르기 전에는 보내지 않음');
 // 같은 분이라고 확인한 뒤 원래 이름에 주소 충돌이 생기면 다른 이름만 있는 부탁도 보내지 않는다(WD-076).
 await start(two,{'다은결':B});await box();await choose('다은결',B,true);
 await seed(function(key){
  const s=JSON.parse(localStorage[key]);s.checklists[0].items[0].who='다은샘';localStorage[key]=JSON.stringify(s)
 }.toString());
 await box();assert.match(await choose('다은샘',B,true),/다은결 선생님/);
 assert.match(await again(),/받는 계정 b@school.example/);
 await open();await type(2,5,'');await reopen();await open();await type(2,5,C);await reopen();
 assert.match(await box(),/다은결 선생님과 같은 분으로 확인한 이름이에요\. 업무분장표에는 c@school\.example로/);assert.equal(await off(),true);assert.deepEqual(await go(),[]);
 await seed(function(key){
  const s=JSON.parse(localStorage[key]);s.checklists[0].items.push({id:'c1',who:'다은결',text:'방송 준비',done:false});localStorage[key]=JSON.stringify(s)
 }.toString());
 await box();assert.equal(await off(),true);assert.deepEqual(await go(),[]);
 await choose('다은결',C,true);await reopen();assert.match(await box(),/받는 계정 c@school.example/);
 assert.deepEqual(await go(),[['방송 준비',due,C]]);
 log('받는 계정을 확인할 때까지 같은 분의 다른 이름도 보류');
 // 다른 이름만 있는 부탁에서도 그 자리에서 확인을 끝낸다. 취소하면 그대로 막혀 있다(WD-078 4번).
 await start(two,{'다은결':B});await box();await choose('다은결',B,true);
 const only=who=>seed('(key=>{const s=JSON.parse(localStorage[key]);s.checklists[0].items='+JSON.stringify(who.map((n,i)=>({id:'n'+i,who:n,text:n==='다은샘'?'좌석 준비':'방송 준비',done:false})))+';localStorage[key]=JSON.stringify(s)})');
 await only(['다은샘']);await box();await choose('다은샘',B,true);await open();await type(2,5,'');await type(2,5,C);await reopen();
 await box();assert.equal(await off(),true);
 const asked=await choose('다은샘',B,false);assert.match(asked,/다은결 선생님: 업무분장표에는 c@school\.example로 적혀 있고, 전에는 b@school\.example을 골랐어요/);assert.match(asked,/두 이름의 일을 모두 b@school\.example로/);
 assert.equal(await off(),true);assert.deepEqual(await go(),[]);
 await choose('다은샘',B,true);await reopen();await box();assert.deepEqual(await go(),[['좌석 준비',due,B]]);
 await only(['다은결']);await box();assert.deepEqual(await go(),[['방송 준비',due,B]]);
 log('다른 이름만 있는 부탁에서 한 번에 확인 끝내기');
 // 어느 이름을 먼저 이었든, 한쪽의 계정이 바뀌면 다른 쪽도 다시 확인받는다(WD-078 1번).
 for(const first of ['다은샘','다은결']){
  const second=first==='다은샘'?'다은결':'다은샘',both=['다은결','다은샘'],blank=[row('가온별',A),row('다은결','')];
  const link=async()=>{await start(blank,{});await only(both);await box();await choose(first,B,true);await only([second]);await box();assert.match(await choose(second,B,true),new RegExp(first+' 선생님에게 이어져'));await only(both)};
  await link();assert.deepEqual((await box(),await go()).map(x=>x[2]),[B,B]);
  await link();await open();await type(2,5,C);await reopen();
  assert.match(await box(),/다은샘.*b@school\.example은 다은결 선생님과 같은 분으로 확인한 계정인데, 그 선생님의 계정이 바뀌었어요/s,first);
  assert.deepEqual(await go(),[['방송 준비',due,C]],first);
  // 표에서 지우거나, 지웠다 다시 적어도 같다. 바뀐 계정을 그 자리에서 함께 고를 수 있다.
  await open();await type(2,5,'');await reopen();await only(['다은샘']);await box();assert.equal(await off(),true,first);assert.deepEqual(await go(),[],first);
  await open();await type(2,5,C);await reopen();await only(both);await box();assert.match(await choose('다은샘',C,true),/다은결 선생님에게 이어져/);
  await reopen();await box();assert.deepEqual((await go()).flatMap(x=>x.slice(2)),[C,C],first);
  // 한 이름만 딴 계정으로 옮기면, 표에 없는 상대는 다시 확인받고 한 번 고르면 더 막지 않는다.
  await start([row('가온별',A)],{});await only(both);await box();await choose(first,B,true);await only([second]);await box();await choose(second,B,true);
  await seed('(key=>{const s=JSON.parse(localStorage[key]);s.ui.mates["'+second+'"]="'+C+'";localStorage[key]=JSON.stringify(s)})');
  await only([first]);await box();assert.equal(await off(),true,first);await choose(first,B,true);await reopen();await box();assert.equal(await off(),false,first);
 }
 // 표가 분명히 말하는 이름은, 표에 없는 다른 이름을 옮겨도 막지 않는다.
 await start([row('가온별',A),row('다은결',B)],{},[['다은샘','좌석 준비']]);await box();await choose('다은샘',B,true);await open();await type(2,5,C);await type(2,5,B);await reopen();
 await only(['다은결']);await box();assert.deepEqual(await go(),[['방송 준비',due,B]]);
 // 고른 계정도 이름이 같은 줄이 둘이었다가 하나만 남으면 누구의 것인지 다시 확인받는다(WD-079).
 await start([row('가온별',A),row('다은결','')],{});await box();await choose('다은결',B,true);await dutyPut([row('가온별',A),row('다은결',''),row('다은결','')]);await dutyPut([row('가온별',A),row('다은결','')]);await reopen();
 assert.match(await box(),/전에 고른 b@school\.example이 지금 담당자의 계정인지 알 수 없어요/);assert.deepEqual(await go(),[]);await choose('다은결',B,true);await reopen();await box();assert.deepEqual((await go()).map(x=>x[2]),[B]);
 log('먼저 이은 이름과 상관없이 같은 분의 계정이 갈리면 다시 확인받기');
 // 이름이 표에서 빠졌다가 다시 들어오면 새 담당자일 수 있어 한 번 확인받는다. 지금 표에 두 줄이 함께 있던 적이 없어도 같다(WD-080).
 const drop=async i=>{for(let n=0;n<2;n++)await click('#ownbox [data-owndr="'+i+'"]');await wait(200)},grow=async(r,n)=>{await click('#ownbox [data-ownadd="row"]');await wait(200);await type(r,0,n)};
 const pair=[['다은결','좌석 준비'],['나래솔','방송 준비']],trio=[row('가온별',A),row('다은결',''),row('나래솔','')];
 const picked=async()=>{await start(trio,{},pair);await box();await choose('다은결',B,true);await choose('나래솔',C,true);await open()};
 const heldOne=async why=>{assert.match(await box(),/다은결[^]*전에 고른 b@school\.example이 지금 담당자의 계정인지 알 수 없어요/,why);assert.match(await again(),/받는 계정 c@school\.example/,why);assert.deepEqual(await go(),[['방송 준비',due,C]],why)};
 const ways={
  '지우고 새 줄':async()=>{await drop(2);await grow(3,'다은결')},
  '지우고 다시 열어 새 줄':async()=>{await drop(2);await reopen();await open();await grow(3,'다은결')},
  // 지운 바로 다음 저장이 글자를 적는 중이어도 놓치지 않는다.
  '지우고 다른 줄의 이름으로 적기':async()=>{await picked();await grow(4,'예비행');await drop(2);await type(3,0,'다은결')},
  '이름을 비웠다가 적기':async()=>{await type(2,0,'');await type(2,0,'다은결')}
 };
 for(const [why,run] of Object.entries(ways)){await picked();await run();await heldOne(why);await reopen();assert.match(await box(),/지금 담당자의 계정인지 알 수 없어요/,why)}
 // 그대로 맞으면 한 번만 누른다. 다시 켜도 또 묻지 않는다.
 await click('[data-mateok="'+B+'"]');await wait(200);assert.match(await again(),/받는 계정 b@school\.example/);await reopen();assert.match(await box(),/받는 계정 b@school\.example/);assert.deepEqual(await go(),[['좌석 준비',due,B]]);
 // 지운 줄을 되돌린 것은 같은 분이다. 표를 한꺼번에 바꿔도 이름이 그대로 있으면 묻지 않는다.
 await picked();await drop(2);await undo();await reopen();assert.match(await box(),/받는 계정 b@school\.example/);
 await dutyPut([row('나래솔',''),row('다은결',''),row('가온별',A)]);await reopen();assert.match(await box(),/받는 계정 b@school\.example/);assert.equal((await go()).length,2);
 // 모두 내 업무라고 확인한 줄을 지웠다가 되돌리면 그 확인도 돌아온다.
 await start([row('가온별',''),row('가온별',C),row('나래솔','')],{});await js('window.confirm=()=>true;setMyName("가온별")');assert.equal(await js('myName()'),'가온별');await open();await drop(2);await js('saveLists({})');await undo();assert.equal((await cells()).length,3);await reopen();assert.equal(await js('myName()'),'가온별');
 // 표에 없는 이름으로 고른 계정은 나중에 표에 넣어도 그대로 쓴다.
 await start([row('가온별',A),row('나래솔','')],{});await box();await choose('다은결',B,true);await open();await grow(3,'다은결');await reopen();assert.match(await box(),/받는 계정 b@school\.example/);
 // 표에 다른 주소가 적혀 있으면 직접 고르게 한다.
 await start(two,{'다은결':B});assert.equal(await box().then(()=>js('!!document.querySelector("[data-mateok]")')),false);
 // 0.1.88까지의 자료에는 이름이 빠졌거나 둘이었던 기록이 없다. 표에 이메일이 없는 연결만 처음 한 번 확인받는다.
 await picked();await seed('(key=>{const s=JSON.parse(localStorage[key]);delete s.ui.mateIn;s.sheets.find(x=>/업무분장/.test(x.name)).rows[3][5]="'+C+'";s.ui.mateBase={"다은결":"","나래솔":""};localStorage[key]=JSON.stringify(s)})');
 await heldOne('0.1.88 자료');await reopen();await box();assert.equal(await js('document.querySelectorAll("[data-mateok]").length'),1);await click('[data-mateok]');await wait(200);await reopen();await box();assert.equal(await js('document.querySelectorAll("[data-mateok]").length'),0);assert.deepEqual(await go(),[['좌석 준비',due,B]]);
 log('이름이 표에서 빠졌다가 다시 들어오거나 옛 자료를 열면 한 번 확인');
 // 표를 되돌리면 그 고치기로 풀린 연결도 돌아온다(WD-073 3번).
 await start([row('가온별',A),row('다은결','')],{});await box();await choose('다은결',B,true);await open();await type(2,5,C);
 // 사이에 다른 저장이 있어도 같다.
 await js('saveLists({})');assert.equal(await js('mailOf("다은결")'),C);assert.match(await undo(),/되돌렸어요\.\s*$/);assert.deepEqual(await cells(),['가온별 '+A,'다은결 ']);
 assert.match(await box(),/받는 계정 b@school.example/);await reopen();assert.match(await box(),/받는 계정 b@school.example/);assert.deepEqual(await go(),[['좌석 준비',due,B]]);
 await start(group,{});await open();await type(2,0,'다은결');await undo();assert.deepEqual(await cells(),['가온별 '+A,'나래솔 '+B]);await type(2,0,'');await undo();await type(2,0,'다은결');assert.match(await box(),/전에 나래솔 선생님의 주소/);assert.deepEqual(await go(),[]);
 // 그사이 계정을 새로 골랐으면 그 선택을 지우지 않고, 확인하라고 알린다. 업무 시트를 떠나면 되돌리기 기록이 없어지므로 같은 화면에서 고른 것으로 본다.
 await start([row('가온별',A),row('다은결','')],{},[['다은결','좌석 준비'],['나래샘','물품 준비']]);await box();await choose('다은결',B,true);await open();await type(2,5,C);
 await js('document.body.insertAdjacentHTML("beforeend","<div data-assign=clash id=pickhere><select data-mate=나래샘><option value='+B+'></option></select></div>");document.querySelector("#pickhere select").dispatchEvent(new Event("change",{bubbles:true}));document.getElementById("pickhere")?.remove();true');assert.equal(await js('mailOf("나래샘")'),B);
 assert.match(await undo(),/그사이 고른 계정은 그대로예요/);await box();assert.equal(await js('mailOf("나래샘")'),B);assert.doesNotMatch(await box(),/다은결[^\n]*\n[^\n]*\n받는 계정 b@/);
 log('표를 되돌리면 이어 둔 계정도 돌아옴');
 // 표에서 이메일을 지우면 전에 고른 같은 계정을 말없이 쓰지 않는다(WD-073 4번).
 await start([row('가온별',A),row('다은결','')],{});await box();await choose('다은결',B,true);await open();await type(2,5,B);await type(2,5,'');await reopen();assert.match(await box(),/학교 계정 고르기/);assert.equal(await off(),true);assert.deepEqual(await go(),[]);
 await choose('다은결',B,true);await reopen();assert.deepEqual((await box(),await go()),[['좌석 준비',due,B]]);
 log('표에서 이메일을 지우면 계정을 다시 확인');
 assert.deepEqual(errors,[]);app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});
