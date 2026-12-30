'use strict';
// 담당자·이름·이메일이 바뀐 뒤에도 업무가 맞는 계정으로만 가는지 실제 화면에서 본다(WD-072). 합성 계정과 가상 자료만 쓴다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'assign-'));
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
 const w=new BrowserWindow({show:false,useContentSize:true,width:1366,height:860,webPreferences:{contextIsolation:true,sandbox:true,preload:path.join(__dirname,'../app/preload.cjs'),partition:'assign'}});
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
 // 업무 정보 → 업무분장 → 고치기에서 이름만 바꾼다. 묻는 글을 돌려준다.
 const rename=async(i,v,yes,mailTo)=>{await js("location.hash='info-duty'");await until('!!document.getElementById("dufix")&&!document.getElementById("dufix").hidden','표 위 고치기 단추');if(await js('document.getElementById("dufix").getAttribute("aria-pressed")')!=='true'){assert.equal(await js('document.querySelectorAll("#dlist [data-dued],#dlist [data-dudel]").length'),0,'누르기 전에는 줄마다 단추가 없다');await click('#dufix')}await js("location.hash='info-duty'");await until('!!document.querySelector("[data-dued=\\"'+i+'\\"]")','고치기 단추');await click('[data-dued="'+i+'"]');
  const said=await js('(()=>{window.__ask="";window.confirm=t=>{window.__ask=t;return '+yes+'};const f=document.querySelector("[data-duf]");f.elements.n.value='+JSON.stringify(v)+';'+(mailTo?'f.elements.mail.value='+JSON.stringify(mailTo)+';':'')+'window.__mail=f.elements.mail.defaultValue;f.querySelector("button.pri").click();return [window.__ask,window.__mail]})()');await wait(200);return said};
 const both=[['나래샘','물품 준비'],['다은결','좌석 준비']],dutyNow=async()=>(await state()).sheets.find(x=>/업무분장/.test(x.name)).rows.slice(1).map(r=>r[0]+' '+r[5]);
 await make(group,{},both);await box();assert.match(await choose('나래샘',B,true),/나래솔 선생님에게 이어져 있어요/);assert.match(await again(),/나래샘[\s\S]*받는 계정 b@school.example/);
 let said=await rename(2,'다은결',false);assert.match(said[0],/나래솔에서 다은결[\s\S]*b@school.example은 나래솔 선생님의 주소/);assert.equal(said[1],B);assert.deepEqual(await dutyNow(),['가온별 '+A,'다은결 ']);
 await seed('(()=>{})');assert.match(await box(),/b@school.example은 나래솔 선생님과 같은 분으로 확인한 계정인데/);assert.equal(await off(),true);assert.deepEqual(await go(),[]);
 // 업무분장표를 바르게 바꿔도(나래솔 c, 다은결 b) 예전 확인을 새 담당자에게 쓰지 않는다. 나래샘의 일만 있어도 같다.
 for(const items of [both,both.slice(0,1)])for(const old of [false,true]){
  await make(group,{},items);await box();await choose('나래샘',B,true);
  // 0.1.86은 누구와 같은지 적지 않았다. 그 기록도 다시 확인받는다.
  if(old)await seed('(key=>{const s=JSON.parse(localStorage[key]);s.ui.mateSame={"나래샘":"'+B+'"};localStorage[key]=JSON.stringify(s)})');
  await dutySeed([row('가온별',A),row('나래솔',C),row('다은결',B)]);assert.match(await box(),/다은결 선생님과 같은 계정/);assert.equal(await off(),true);assert.deepEqual(await go(),[])
 }
 // 새 담당자가 제 계정을 고르면 예전 확인으로 이은 별명은 풀리고, 각자 제 계정으로 간다.
 await make(group,{},both);await box();await choose('나래샘',B,true);await dutySeed([row('가온별',A),row('나래솔',C),row('다은결',B)]);await box();
 assert.equal(await choose('다은결',B,false),'');assert.match(await choose('나래샘',C,true),/나래솔 선생님에게/);assert.deepEqual(await go(),[['물품 준비',iso(day(12)),C],['좌석 준비',iso(day(12)),B]]);
 log('같은 분이라는 확인은 그때의 두 이름에만 맞음');
 // 업무분장에서 이름만 바꾸면 이메일의 주인을 확인받는다(WD-072 2번).
 const one=[['다은결','좌석 준비']];
 await make(group,{},one);assert.match((await rename(2,'다은결',false))[0],/담당자가 바뀌었으면 취소/);await seed('(()=>{})');assert.match(await box(),/학교 계정 고르기/);assert.equal(await off(),true);await choose('다은결',C,true);assert.deepEqual(await go(),[['좌석 준비',iso(day(12)),C]]);
 // 같은 분의 이름만 고쳤으면 그대로 이어지고, 이름을 그대로 두거나 이메일을 함께 고치면 묻지 않는다.
 await make(group,{'나래솔':B},one);await rename(2,'다은결',true);await seed('(()=>{})');assert.match(await box(),/받는 계정 b@school.example/);assert.deepEqual(await go(),[['좌석 준비',iso(day(12)),B]]);
 await make(group,{},one);assert.equal((await rename(2,'다은결',false,C))[0],'');assert.deepEqual(await dutyNow(),['가온별 '+A,'다은결 '+C]);assert.equal((await rename(2,'다은 결',false))[0],'');assert.match(await box(),/받는 계정 c@school.example/);
 // 표에 직접 쓰거나 파일·드라이브로 바뀌어 이름만 달라진 때에도 보내기 전에 한 번 확인받는다. 원래 이름으로 돌아오면 묻지 않는다.
 await make(group,{},[...one,['나래솔','명단 정리']]);await dutyPut([row('가온별',A),row('다은결',B)]);await seed('(()=>{})');assert.match(await box(),/b@school.example은 전에 나래솔 선생님의 주소였어요/);assert.equal(await off(),true);assert.deepEqual(await go(),[]);
 await dutyPut(group);assert.match(await box(),/나래솔[\s\S]*받는 계정 b@school.example/);await dutyPut([row('가온별',A),row('다은결',B)]);await box();await choose('다은결',B,true);await seed('(()=>{})');assert.match(await box(),/다은결[\s\S]*받는 계정 b@school.example/);
 // 확인이 남은 주소를 다른 이름으로 고르면 전에 누구의 주소였는지 함께 보여 준다. 같은 주소가 두 줄이어도 이름이 바뀌면 확인받는다.
 await make(group,{},both);await dutyPut([row('가온별',A),row('다은결',B)]);await box();assert.match(await choose('나래샘',B,false),/다은결 선생님에게 이어져 있어요. 전에는 나래솔 선생님의 주소였어요/);assert.equal(await off(),true);
 await make([...group,row('이가상',B)],{'다은결':C},one);await dutyPut([row('가온별',A),row('다은결',B),row('이가상',B)]);assert.match(await box(),/이가상 선생님과 같은 계정/);assert.equal(await off(),true);
 // 전에 계정을 골라 두었어도 업무분장표에 새 이메일을 적으면 새 주소로 간다.
 await make([row('가온별',A),row('다은결','')],{},one);await box();await choose('다은결',B,true);await rename(2,'다은결',false,C);await seed('(()=>{})');assert.match(await box(),/받는 계정 c@school.example/);assert.deepEqual(await go(),[['좌석 준비',iso(day(12)),C]]);
 // 칸을 띄워 둔 사이 받는 계정이 바뀌면 화면에 보인 것과 다른 사람에게 보내지 않는다.
 await make([row('가온별',A),row('다은결',C)],{},one);assert.match(await box(),/받는 계정 c@school.example/);await dutyPut([row('가온별',A),row('다은결',B)]);assert.deepEqual(await go(),[]);assert.match(await again(),/받는 계정 b@school.example/);assert.deepEqual(await go(),[['좌석 준비',iso(day(12)),B]]);
 log('업무분장의 담당자가 바뀌면 전임자의 이메일을 이어받지 않음');
 // 기한과 계정은 어느 쪽을 먼저 적어도 같은 날짜로 한 번 간다(WD-072 3번).
 for(const first of ['due','mail']){
  await make(group,{},one);await seed('(key=>{const s=JSON.parse(localStorage[key]);s.checklists[0].due="";localStorage[key]=JSON.stringify(s)})');await box();
  const due=()=>js('(()=>{const e=document.querySelector("[data-assigndue]");e.value='+JSON.stringify(iso(day(22)))+';for(const k of ["input","change"])e.dispatchEvent(new Event(k,{bubbles:true}));return true})()');
  if(first==='due')await due();await choose('다은결',C,true);if(first==='mail')await due();
  assert.equal(await js('document.querySelector("[data-assigndue]").value'),iso(day(22)));assert.deepEqual(await go(),[['좌석 준비',iso(day(22)),C]])
 }
 log('기한부터 적어도 날짜가 그대로');
 // 남은 사람은 마감이 지났을 때만 빨갛다(WD-072 4번).
 const red=async n=>{await make(group,{},one);await seed('(key=>{const s=JSON.parse(localStorage[key]);s.checklists[0].due='+JSON.stringify(n==null?'':iso(day(n)))+';localStorage[key]=JSON.stringify(s)})');await js("location.hash='req-ck'");await wait(200);return js('(()=>{document.getElementById("ckmine").checked=false;drawChecklists();const e=[...document.querySelectorAll("#cks span")].find(x=>x.textContent.startsWith("남은 사람"));const [r,g,b]=getComputedStyle(e).color.match(/\\d+/g).map(Number);return r>g+60&&r>b+60})()')};
 assert.deepEqual([await red(12),await red(0),await red(null),await red(-1)],[false,false,false,true]);
 log('남은 사람은 마감이 지났을 때만 빨강');
 assert.deepEqual(errors,[]);app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});
