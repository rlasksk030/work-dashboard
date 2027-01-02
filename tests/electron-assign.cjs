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
let offline=false,away=false,stuck=false,cutoff=false,refuse=null,clashes=[];
// keepRule: ‘답이 온 요청은 지우지 않는다’는 규칙이 있는 서버. meanwhile: 이 PC의 부탁이 서버에서 처리되기 바로 전에 일어난 일.
let keepRule=true,meanwhile=null;
const sent=[],later=[],changed=[];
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
 if(!['sync','week'].includes(op)&&meanwhile){const go=meanwhile;meanwhile=null;go(op,x)}
 // 받는 사람 더하기: 한 요청에 한 사람은 한 줄뿐이다. 이미 있는 사람은 서버가 막고, 취소하거나 지운 요청에는 넣지 않는다.
 if(op==='addTargets'){
  const r=data.requests.find(r=>r.id===x.id&&!r.title.startsWith('[취소] '));
  if(!r){clashes.push({key:randomUUID(),op,id:x.id,title:x.title,date:x.date,to:x.targets,conflict:true});return {data:structuredClone(data),drafts:[...clashes],queued:true}}
  assert.equal(x.reviewed,true);const fresh=x.targets.filter(t=>!data.answers.some(a=>a.request_id===r.id&&a.respondent_id===t));
  sent.push({title:r.title,date:r.due,to:fresh.map(t=>mail[ids.indexOf(t)])});
  for(const respondent_id of fresh)data.answers.push({request_id:r.id,respondent_id,revision:1,answer:null})
 }
 // 거두기: 규칙이 있는 서버는 끝낸 답이 있으면 지우지 않고, 없는 서버에서는 앱이 아예 지우지 않는다(school-team.cjs).
 if(op==='deleteRequest'&&x.keep&&!stuck&&!cutoff&&!refuse&&(!keepRule||data.answers.some(a=>a.request_id===x.id&&a.answer==='done'))){changed.push(['남김']);return {data:structuredClone(data),drafts:[...clashes]}}
 if(op==='editRequest'||op==='deleteRequest'){
  const r=data.requests.find(r=>r.id===x.id&&r.revision===x.revision);if(stuck||!r)return {error:'conflict'};
  // 실제 서버 연결은 거절된 고치기를 오류로 돌려주지 않고 ‘확인 필요’ 대기본으로 남긴다. 지우기는 대기본 없이 끊긴 것만 알린다.
  if(cutoff)return {offline:true,drafts:[...clashes],queued:false};
  if(refuse?.(r)){if(op==='deleteRequest')return {error:'retry'};if(clashes.some(d=>d.id===x.id))return {error:'pending'};clashes.push({key:randomUUID(),op,id:x.id,title:x.title,date:x.date,conflict:true});return {data:structuredClone(data),drafts:[...clashes],queued:true}}
  changed.push([op,r.title,x.title||'']);
  if(op==='editRequest')Object.assign(r,{title:x.title,due:x.date,revision:r.revision+1});
  else{assert.equal(x.confirm,true);data.requests=data.requests.filter(y=>y!==r);data.answers=data.answers.filter(a=>a.request_id!==r.id)}
 }
 if(op==='discard')clashes=clashes.filter(d=>d.key!==x.key);
 return {data:structuredClone(data),drafts:[...clashes]}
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
 // 등록한 뒤에도 빠진 사람을 더하고, 담당자·할 일·기한을 고칠 수 있다.
 const all=[row('가온별',A),row('나래솔',B),row('다은결',C)],D12=iso(day(12)),D15=iso(day(15));
 // 서버에 있는 할 일: 제목, 기한, 받은 사람
 const live=()=>data.requests.map(q=>[q.title.split(' · ')[1],q.due,data.answers.filter(a=>a.request_id===q.id).map(a=>mail[ids.indexOf(a.respondent_id)]).sort().join()].join(' ')).sort();
 const open=async()=>{await js("location.hash='req-ck'");await until('!!document.querySelector("[data-ckedit=clash]")','고치기 단추');await click('[data-ckedit=clash]');await until('!!document.getElementById("assignEdit")')};
 const put=(n,f,v)=>js('(()=>{const e=[...document.querySelectorAll("[data-asrow]")].at('+n+').querySelector("[data-as='+f+']");e.value='+JSON.stringify(v)+';return e.value})()');
 const cut=n=>js('[...document.querySelectorAll("[data-asrow]")].at('+n+').querySelector("[data-ascut]").click();true');
 const keep=async yes=>{await js('window.__ask="";window.confirm=t=>{window.__ask=t;return '+(yes!==false)+'};document.getElementById("sheetAccept").click();true');await wait(60);await until('!document.getElementById("sheetForm")||document.getElementById("sheetForm").ariaBusy!=="true"');if(yes!==false)for(let n=0;n<40&&await js('!!document.getElementById("sheetForm")&&!document.getElementById("sheetError").textContent');n++)await wait(50);await wait(500);return js('[window.__ask,document.getElementById("sheetError")?.textContent||"",!!document.getElementById("sheetForm")]')};
 const items=async()=>(await state()).checklists[0].items.map(i=>i.who+' '+i.text+(i.sent?' 보냄':''));
 const start=async list=>{data.requests=[];data.answers=[];sent.length=changed.length=0;await make(all,{},list);await box();await go()};
 await start([['나래솔','물품 준비'],['나','사회']]);assert.deepEqual(live(),['물품 준비 '+D12+' '+B]);
 for(const width of [1366,390,320]){
  w.setContentSize(width,860);await wait(150);await open();
  assert.deepEqual(await js('(()=>{const d=document.getElementById("sheetDialog"),f=[...d.querySelectorAll(".asRow :is(select,input,button)")].map(e=>e.getBoundingClientRect()),b=d.getBoundingClientRect();return [d.scrollWidth<=d.clientWidth+1,document.documentElement.scrollWidth<=innerWidth+1,f.every(r=>r.left>=b.left&&r.right<=b.right+1&&r.width>=44)]})()'),[true,true,true],width+'px');
  await js('document.getElementById("sheetCancel").click();true')
 }
 w.setContentSize(1366,860);await wait(150);
 await open();await click('#asAdd');assert.deepEqual(await js('[...[...document.querySelectorAll("[data-asrow]")].at(-1).querySelectorAll("[data-as]")].map(e=>e.value)'),['','사회',D12]);
 assert.match((await keep())[1],/누가 맡을지/);await put(-1,'who','다은결');await put(-1,'text','물품 준비');assert.deepEqual(await keep(),['','',false]);
 assert.deepEqual(live(),['물품 준비 '+D12+' '+B,'물품 준비 '+D12+' '+C]);assert.deepEqual(await items(),['나래솔 물품 준비 보냄','나 사회','다은결 물품 준비 보냄']);assert.equal(changed.length,0);
 log('등록한 뒤 빠진 사람을 더하면 그 사람에게만 보냄');
 // 한 사람의 할 일과 기한을 고치면 보낸 할 일도 바뀐다.
 await open();await put(0,'text','물품 정리');await put(0,'due',D15);await keep();
 assert.deepEqual(live(),['물품 정리 '+D15+' '+B,'물품 준비 '+D12+' '+C]);assert.deepEqual(changed.map(x=>x[0]),['editRequest']);
 // 상대가 끝내면 내 목록에도 완료로 이어지고, 끝낸 줄은 고치지 않는다.
 data.answers.find(a=>a.respondent_id===ids[1]).answer='done';await js('document.getElementById("teamRefresh").click();true');await wait(300);await open();
 assert.match(await text('.asLock'),/나래솔[\s\S]*물품 정리[\s\S]*끝낸 일/);assert.equal(await js('document.querySelectorAll("[data-asrow]").length'),2);
 // 담당자를 바꾸면 앞사람 목록에서 거두고 새 사람에게 보낸다. 취소하면 아무것도 바뀌지 않는다.
 await put(-1,'who','나래솔');let asked=await keep(false);assert.match(asked[0],/다은결 선생님에게 이미 보낸 할 일을 거둘까요/);assert.equal(asked[2],true);assert.equal(live().length,2);
 await keep();assert.deepEqual(live(),['물품 정리 '+D15+' '+B,'물품 준비 '+D12+' '+B]);
 log('보낸 할 일의 내용·기한·담당자를 고치면 상대 목록도 바뀌고, 끝낸 일은 그대로');
 // 요청 하나를 둘이 함께 받았을 때 한 사람만 빼면, 남는 사람에게 새로 보낸 뒤 예전 요청을 지운다.
 const pair=[['나래솔','좌석 준비'],['다은결','좌석 준비']];
 await start(pair);assert.deepEqual(live(),['좌석 준비 '+D12+' '+B+','+C]);
 await open();await cut(0);await cut(0);await cut(0);asked=await keep();assert.match(asked[0],/나래솔 선생님에게[\s\S]*다은결 선생님에게는 새로/);
 assert.deepEqual(live(),['좌석 준비 '+D12+' '+C]);assert.deepEqual(await items(),['다은결 좌석 준비 보냄']);assert.equal((await state()).checklists[0].drop,undefined);
 // 둘 다 똑같이 고치면 요청 하나만 고친다.
 await start(pair);await open();await put(0,'text','의자 준비');await put(1,'text','의자 준비');await keep();assert.deepEqual(live(),['의자 준비 '+D12+' '+B+','+C]);assert.equal(sent.length,1);
 // 예전 요청을 바로 지우지 못해도 잊지 않고, 다음에 맞출 때 지운다. 자료는 두 번 생기지 않는다.
 await open();await cut(1);stuck=true;await keep();assert.equal(live().length,2);assert.equal((await state()).checklists[0].drop.length,1);
 stuck=false;data.events.push({id:randomUUID(),revision:1,author_id:ids[1],title:'가상 일정',date:D12,body:''});await js('document.getElementById("teamRefresh").click();true');await wait(900);
 assert.deepEqual(live(),['의자 준비 '+D12+' '+B]);assert.equal((await state()).checklists[0].drop,undefined);data.events=[];
 // 서버가 고치기를 받지 않으면 이 PC의 내용도 그대로 둔다.
 await open();await put(0,'text','탁자 준비');stuck=true;asked=await keep();stuck=false;assert.match(asked[1],/보내지 못했어요/);assert.deepEqual(await items(),['나래솔 의자 준비 보냄']);await js('document.getElementById("sheetCancel").click();true');
 // 모두 빼거나 같은 사람에게 같은 일을 두 번 적으면 저장하지 않는다.
 await open();await cut(0);assert.match((await keep())[1],/지우기/);await cut(0);await click('#asAdd');await put(-1,'who','나래솔');assert.match((await keep())[1],/두 번/);await js('document.getElementById("sheetCancel").click();true');
 log('함께 받은 할 일에서 한 사람만 빼도 남는 사람에게 이어지고, 실패하면 되돌릴 것 없이 그대로');
 // 묶음의 ‘마감일 수정’과 ‘지우기’도 이미 보낸 선생님의 목록까지 이어진다.
 const bundle=()=>state().then(s=>s.checklists[0]),note=()=>js('document.getElementById("mini-toast")?.textContent||""');
 const tap=async(code,yes=true)=>{await js('window.__ask="";window.confirm=t=>{window.__ask+=t;return '+yes+'};'+code+';true');await wait(700);return js('window.__ask')};
 const due=(v,yes)=>tap('(()=>{const f=document.querySelector("form[data-due=ck][data-rowid=clash]");f.querySelector("input").value='+JSON.stringify(v)+';f.requestSubmit()})()',yes);
 const wipe=yes=>tap('document.querySelector("[data-ckdel=clash]").click();document.querySelector("[data-ckdel=clash]").click()',yes);
 const show=async()=>{await js("location.hash='home'");await wait(100);await js("location.hash='req-ck'");await until('!!document.querySelector("[data-ckdel=clash]")')};
 await start([['나래솔','물품 준비'],['다은결','안내문'],['나','사회']]);await show();
 asked=await due(D15,false);assert.match(asked,/나래솔, 다은결 선생님의 할 일 목록에도/);assert.equal((await bundle()).due,D12);assert.equal(changed.length,0);
 await due(D15);assert.deepEqual(live().sort(),['물품 준비 '+D15+' '+B,'안내문 '+D15+' '+C].sort());assert.equal((await bundle()).due,D15);
 stuck=true;await due(D12);stuck=false;assert.equal((await bundle()).due,D15,'서버가 받지 않으면 이 PC의 마감도 그대로');assert.deepEqual(live().map(t=>t.includes(D15)),[true,true]);
 // 끝낸 사람의 요청은 기록이므로 바꾸지 않는다.
 data.answers.find(a=>a.respondent_id===ids[1]).answer='done';await js('document.getElementById("teamRefresh").click();true');await wait(300);await show();
 asked=await due(D12);assert.doesNotMatch(asked,/나래솔/);assert.deepEqual(live().sort(),['물품 준비 '+D15+' '+B,'안내문 '+D12+' '+C].sort());
 log('묶음의 마감일을 고치면 보낸 선생님 목록의 기한도 바뀌고, 실패하면 그대로');
 await show();asked=await wipe(false);assert.match(asked,/다은결 선생님에게 이미 보낸 할 일도 함께 거둘까요/);assert.doesNotMatch(asked,/나래솔/);assert.equal(live().length,2);assert.equal((await state()).checklists.length,1);
 stuck=true;await wipe();stuck=false;assert.equal(live().length,2);assert.equal((await state()).checklists.length,1,'거두지 못하면 묶음도 남긴다');assert.match(await note(),/거두지 못했어요/);
 await show();await wipe();assert.deepEqual(live(),['물품 준비 '+D15+' '+B],'끝낸 일의 기록은 남는다');assert.equal((await state()).checklists.length,0);
 // 한 요청을 함께 받은 두 사람 가운데 한 사람이 끝냈으면 요청을 취소로 바꿔 끝낸 기록을 남긴다.
 await start(pair);data.answers.find(a=>a.respondent_id===ids[1]).answer='done';await js('document.getElementById("teamRefresh").click();true');await wait(300);await show();await wipe();
 assert.deepEqual(live(),['좌석 준비 '+D12+' '+B+','+C]);assert.match(data.requests[0].title,/^\[취소\] /);assert.equal(data.answers.find(a=>a.respondent_id===ids[1]).answer,'done');assert.equal((await state()).checklists.length,0);
 // 아직 보내지 않은 묶음은 예전처럼 두 번 눌러 지운다.
 data.requests=[];data.answers=[];await make(all,{},[['나','사회']]);await show();assert.equal(await wipe(),'');assert.equal((await state()).checklists.length,0);
 log('묶음을 지우면 보낸 할 일도 거두고, 끝낸 기록은 남기고, 못 거두면 지우지 않음');
 // 제목이 길어 ‘[취소]’를 붙일 자리가 없어도 끝낸 사람의 기록은 지우지 않는다(WD-112 6번).
 for(const n of [60,118,200]){
  const line='학년별 행사 준비 물품과 자리 확인 '.repeat(20).slice(0,n).trim();
  await start([['나래솔',line],['다은결',line]]);data.answers.find(a=>a.respondent_id===ids[1]).answer='done';await js('document.getElementById("teamRefresh").click();true');await wait(300);await show();await wipe();
  assert.equal(data.requests.length,1,n+'자');assert.match(data.requests[0].title,/^\[취소\] 가상 연수 · 학년별/);assert.ok(data.requests[0].title.length<=150);assert.equal(data.answers.find(a=>a.respondent_id===ids[1]).answer,'done');assert.equal((await state()).checklists.length,0)
 }
 // 거두기 바로 전에 끝낸 사람도 기록이 남는다. 이 PC는 아직 그 답을 받지 못했다.
 await start(pair);await show();data.answers.find(a=>a.respondent_id===ids[1]).answer='done';await wipe();
 assert.deepEqual([data.requests.length,data.requests[0]?.title.startsWith('[취소] ')],[1,true]);
 // 거두라는 부탁이 서버에서 처리되기 바로 전에 끝낸 사람도 기록이 남고, 그렇게 알려 준다(WD-113 3번).
 await start(pair);await show();meanwhile=op=>{assert.equal(op,'deleteRequest');data.answers.find(a=>a.respondent_id===ids[1]).answer='done'};await wipe();
 assert.deepEqual(data.requests.map(r=>r.title.startsWith('[취소] ')),[true]);assert.equal(data.answers.find(a=>a.respondent_id===ids[1]).answer,'done');assert.equal((await state()).checklists.length,0);
 assert.match(await note(),/그사이 끝낸 나래솔 선생님의 기록은 요청·제출에 ‘취소됨’으로 남겨 뒀어요/);
 // 이 규칙이 아직 없는 학교 서버에서는 끝낸 사람이 없어도 지우지 않고 취소로만 바꾼다. 받는 분의 할 일에서는 똑같이 사라진다.
 keepRule=false;await start(pair);await show();await wipe();keepRule=true;
 assert.deepEqual(changed.map(x=>x[0]),['남김','editRequest']);assert.deepEqual(data.requests.map(r=>r.title.startsWith('[취소] ')),[true]);assert.equal((await state()).checklists.length,0);assert.doesNotMatch(await note(),/끝낸/);
 // 함께 받은 일에서 한 사람을 뺄 때도 먼저 끝낸 사람의 기록은 지우지 않는다.
 await make([...all,row('표봄별','')],{},[['나래솔','좌석 준비'],['다은결','좌석 준비']]);data.requests=[];data.answers=[];await box();await go();
 data.answers.find(a=>a.respondent_id===ids[1]).answer='done';await js('document.getElementById("teamRefresh").click();true');await wait(300);
 await open();await click('#asAdd');await put(-1,'who','나');await put(-1,'text','자리 확인');await cut(0);await keep();await wait(600);
 assert.deepEqual(data.requests.map(r=>r.title.startsWith('[취소] ')),[true]);assert.equal(data.answers.find(a=>a.respondent_id===ids[1]).answer,'done');
 log('제목이 길거나 방금 끝냈어도, 거둘 때 끝낸 사람의 기록은 남음');
 // 둘째 선생님에게서 막히면 누구까지 바뀌었는지 보여 주고, 이어서 하거나 되돌릴 수 있다(WD-112 8번).
 const duo=[['나래솔','물품 준비'],['다은결','안내문']],part=()=>text('[data-ckpart]'),go2=n=>tap('document.querySelectorAll("[data-partgo]")['+n+'].click()'),no2=r=>/안내문/.test(r.title),dues=()=>data.requests.map(r=>r.due);
 for(const how of ['이어서','되돌리기']){
  await start(duo);await show();refuse=no2;await due(D15);assert.deepEqual(dues(),[D15,D12]);assert.match(await note(),/나래솔 선생님의 마감일만 .*다은결 선생님에게는 아직/);
  await show();if(process.env.WD_SHOTS)fs.writeFileSync(path.join(out,'묶음-일부.png'),(await w.webContents.capturePage()).toPNG());
  assert.match(await part(),new RegExp('일부만 바뀌었어요[\\s\\S]*'+ko(day(15))+'[\\s\\S]*나래솔[\\s\\S]*아직 '+ko(day(12))+'[\\s\\S]*다은결'));assert.equal((await bundle()).due,D12);
  assert.equal(clashes.length,0,'막힌 대기본이 남아 다시 하기를 막지 않는다');
  refuse=null;
  if(how==='이어서'){await go2(0);assert.deepEqual(dues(),[D15,D15]);assert.deepEqual([(await bundle()).due,(await bundle()).part],[D15,undefined])}
  else{asked=await go2(1);assert.match(asked,/나래솔/);assert.doesNotMatch(asked,/다은결/);assert.deepEqual(dues(),[D12,D12]);assert.deepEqual([(await bundle()).due,(await bundle()).part,(await bundle()).items.map(i=>i.due||D12)],[D12,undefined,[D12,D12]])}
  await show();assert.equal(await part(),'')
 }
 // 서버가 모두 거절하면 바뀌었다고 말하지 않는다.
 await start(duo);await show();refuse=()=>true;await due(D15);refuse=null;assert.match(await note(),/보내지 못했어요/);assert.deepEqual([dues(),(await bundle()).due,(await bundle()).part],[[D12,D12],D12,undefined]);
 // 지우기도 같다. 거둔 일만 목록에서 빠지고 남은 일을 다시 거둘 수 있다.
 refuse=no2;await show();await wipe();assert.match(await note(),/나래솔 선생님의 할 일은 거뒀어요\. 다은결 선생님의 할 일은 거두지 못해/);assert.equal(data.requests.length,1);
 await show();assert.match(await part(),/거둔 분: 나래솔 · 아직 남은 분: 다은결/);assert.deepEqual(await items(),['다은결 안내문 보냄']);
 for(const width of [1366,390,320]){w.setContentSize(width,860);await wait(150);assert.equal(await js('document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll("[data-partgo]")].every(b=>b.getBoundingClientRect().right<=innerWidth)'),true,width+'px')}
 w.setContentSize(1366,860);await wait(150);
 refuse=null;await go2(0);assert.equal(data.requests.length,0);assert.equal((await state()).checklists.length,0);
 // 지우는 동안 연결이 끊기면 거뒀다고 하지 않는다.
 await start(duo);await show();cutoff=true;await wipe();cutoff=false;assert.match(await note(),/거두지 못했어요/);assert.equal(data.requests.length,2);assert.equal((await state()).checklists.length,1);
 await js('document.getElementById("teamRefresh").click();true');await wait(300);await show();await wipe();assert.equal(data.requests.length,0);assert.equal((await state()).checklists.length,0);
 log('묶음의 둘째 변경이 막히면 누구까지 반영됐는지 보여 주고 이어서 하거나 되돌림');
 // 참여 조사·제출 요청: 빠진 사람을 더하면 그 사람에게만 같은 요청이 간다.
 data.requests=[];data.answers=[];sent.length=0;
 const ask0=randomUUID();data.requests.push({id:ask0,revision:1,author_id:ids[0],due:D12,title:'간식 조사'+String.fromCharCode(8232)+'한 가지만 골라 주세요',kind:'poll'});data.answers.push({request_id:ask0,respondent_id:ids[1],revision:1,answer:'yes'});
 await js('document.getElementById("teamRefresh").click();true');await wait(400);await js("location.hash='req-team'");await until('!!document.querySelector("[data-requestmore]")','받는 사람 더하기 단추');
 await click('[data-requestmore]');await until('!document.getElementById("teamForm").hidden');
 assert.deepEqual(await js('[...document.querySelectorAll("#tfPeople input")].map(i=>i.value)'),[ids[0],ids[2]],'이미 받은 사람은 빠진다');
 assert.deepEqual(await js('["tfTitle","tfBody","tfDate"].map(k=>document.getElementById(k).value)'),['간식 조사','한 가지만 골라 주세요',D12]);
 await js('document.querySelector("#tfPeople input[value=\''+ids[2]+'\']").click();document.getElementById("tfSafe").checked=true;document.getElementById("teamForm").requestSubmit();true');await wait(600);
 assert.deepEqual(sent.map(x=>[x.title.split(String.fromCharCode(8232))[0],x.date,x.to]),[['간식 조사',D12,['c@school.example']]]);
 assert.equal(data.answers.find(a=>a.request_id===ask0).answer,'yes');
 log('참여 조사에 빠진 사람을 더하면 그 사람에게만 보내고 먼저 받은 답은 그대로');
 assert.deepEqual(data.answers.map(a=>[a.request_id===ask0,ids.indexOf(a.respondent_id)]),[[true,1],[true,2]],'새 요청을 만들지 않고 같은 요청에 함께 넣는다');
 // 이미 더한 사람은 다시 고를 수 없다. 제목만 같은 다른 요청은 따로 본다(WD-112 7번).
 const picks=async id=>{await js('document.getElementById("teamForm").hidden||document.getElementById("tfCancel").click();document.getElementById("mini-toast")?.remove();document.querySelector("[data-requestmore=\''+id+'\']").click();true');await wait(200);return js('document.getElementById("teamForm").hidden?null:[...document.querySelectorAll("#tfPeople input")].map(i=>i.value)')};
 const refresh=async()=>{await js('document.getElementById("teamRefresh").click();true');await wait(400)},locked=()=>js('["tfTitle","tfBody","tfDate"].map(k=>document.getElementById(k).readOnly)');
 assert.deepEqual(await picks(ask0),[ids[0]]);assert.deepEqual(await locked(),[true,true,true],'같은 요청이라 제목·내용·마감은 여기서 바꾸지 않는다');
 for(const kind of ['check','poll']){
  const other=randomUUID();data.requests.push({id:other,revision:1,author_id:ids[0],due:D12,title:'간식 조사',kind});data.answers.push({request_id:other,respondent_id:ids[1],revision:1,answer:null});
  await refresh();assert.deepEqual(await picks(other),[ids[0],ids[2]],'제목만 같은 다른 요청')
 }
 // 창을 열어 둔 사이 다른 PC에서 이미 더해 보냈으면, 그 사람을 빼고 알려 준다.
 const other=n=>()=>data.answers.push({request_id:ask0,respondent_id:ids[n],revision:1,answer:null}),send=async()=>{await js('document.querySelector("#tfPeople input").click();document.getElementById("tfSafe").checked=true;document.getElementById("teamForm").requestSubmit();true');await wait(600)},got=()=>data.answers.filter(a=>a.request_id===ask0).map(a=>ids.indexOf(a.respondent_id)).sort();
 await picks(ask0);other(0)();const before=sent.length;await send();
 assert.equal(sent.length,before);assert.match(await text('#tfMessage'),/이미 받았어요/);assert.equal(await js('document.querySelectorAll("#tfPeople input").length'),0);
 // 보내기 직전의 확인까지 지난 뒤 다른 PC가 먼저 더했어도 그 사람에게 두 번 가지 않는다(WD-113 4번).
 data.answers=data.answers.filter(a=>a.respondent_id!==ids[0]);await refresh();assert.deepEqual(await picks(ask0),[ids[0]]);
 meanwhile=op=>{assert.equal(op,'addTargets');other(0)()};await send();assert.deepEqual(got(),[0,1,2]);assert.equal(data.requests.filter(r=>r.id===ask0||r.id.slice(24)===ask0.slice(24)).length,1);assert.equal(await js('document.getElementById("teamForm").hidden'),true);
 // 그사이 취소한 요청에는 더하지 않고 그렇게 알린다. 취소한 요청에는 더하기 단추가 없다.
 data.answers=data.answers.filter(a=>a.respondent_id!==ids[0]);await refresh();await picks(ask0);meanwhile=()=>{data.requests.find(r=>r.id===ask0).title='[취소] 간식 조사'};await send();
 assert.deepEqual(got(),[1,2]);assert.match(await text('#tfMessage'),/그사이 취소하거나 지운 요청이라/);assert.deepEqual(clashes,[]);
 await refresh();assert.equal(await js('!!document.querySelector("[data-requestmore=\''+ask0+'\']")'),false);
 // 새로 쓰는 요청의 칸은 잠겨 있지 않다.
 await js('document.getElementById("tfCancel").click();document.querySelector("[data-teamnew=check]").click();true');assert.deepEqual(await locked(),[false,false,false]);
 log('빠진 사람을 두 번 더해도 같은 사람에게 두 번 가지 않음');
 assert.deepEqual(errors,[]);app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});
