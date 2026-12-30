'use strict';
// 가상 학교의 작성자, 교장, 교감, 다른 관리자 네 화면에서 일정별 공유 범위를 확인한다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')();
for(const name of ['dash:carry','school:docs','sheet:embed'])ipcMain.handle(name,()=>({enabled:false}));
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {createServer}=require('./fixture-server.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-progress-'));
app.setPath('userData',root);app.setPath('sessionData',root);app.on('window-all-closed',()=>{});
const dir=process.env.WD_SHOTS||root;fs.mkdirSync(dir,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const pcs=new Map(),me=e=>pcs.get(e.sender.id);
ipcMain.on('school:state',e=>{const p=me(e);e.returnValue={mode:'school',role:p.role,team:true,email:p.name+'@school.example',place:'aaaa1111'}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:roles',()=>({members:[]}));
ipcMain.handle('school:setup',()=>({fields:null,source:'file',used:true,previous:false,draft:null}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
const rootId='fixtureSchoolFolder',folderId='fixtureChildFolder',uploads=[];
let ready=false,child,dropUpload=false;
ipcMain.handle('school:sheets',(e,op,x)=>{
 if(!ready)return {enabled:false};
 if(op==='status')return {enabled:true,connected:true,folderId:rootId,staff:[]};
 if(op==='folderFiles')return x.folder===rootId?{files:[],folders:child?[child]:[]}:{files:uploads,folders:[]};
 if(op==='makeFolder'&&x.confirmed){child={fid:folderId,name:x.name,eventId:x.eventId};return {folder:child}}
 if(op==='uploadFile'&&x.folder===folderId&&x.confirmed){
  if(dropUpload)return {error:'network'};
  const file={driveId:x.key,name:x.name,url:'https://drive.google.com/file/d/'+x.key+'/view'};
  uploads.push(file);return {file}
 }
 return {error:'disabled'}
});
ipcMain.handle('school:team',async(e,op,x)=>{
 const p=me(e);p.calls.push(op);
 if(op==='sheetLinks')return {links:[]};
 try{return await p.team.dispatch(op,x)}catch(err){p.failed.push(op+' '+err.message);return {error:['storage','pending','input','limit','denied'].includes(err.message)?err.message:'retry'}}
});
async function open(db,name,role,width,part=name){
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:850,webPreferences:{preload:path.resolve('app/preload.cjs'),partition:'progress-'+part+width,sandbox:true,contextIsolation:true}});
 const c=w.webContents,pc={name,role,calls:[],failed:[],errors:[],w};pcs.set(c.id,pc);
 c.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,cb)=>cb({cancel:true}));
 c.on('console-message',e=>{if(e.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(e.message))pc.errors.push(e.message.slice(0,200))});
 const q=JSON.stringify;
 pc.js=s=>c.executeJavaScript(s).catch(e=>{throw Error(name+' 화면에서 실패: '+s.slice(0,200)+' '+pc.errors.join(' ')+' '+e.message)});
 pc.until=async(s,why='')=>{for(let i=0;i<240;i++){if(typeof s==='string'?await pc.js(s):await s())return;await wait(40)}throw Error('대기 실패 '+why+' '+s+' '+pc.errors.join(' ')+' '+pc.failed.join(' '))};
 pc.click=s=>pc.js('document.querySelector('+q(s)+').click();true');
 pc.value=(s,v)=>pc.js('(()=>{const t=document.querySelector('+q(s)+');t.value='+q(v)+';t.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 pc.week=()=>pc.js('document.querySelector("#wkedit").innerText');
 pc.load=async()=>{
  pc.team?.close();pc.team=await db.open(name,role);pc.team.watch(()=>{if(!w.isDestroyed())c.send('school:changed')});
  await w.loadFile(path.resolve('app/index.html'));await wait(250);
  if(await pc.js('document.querySelector("#intro").open'))await pc.click('#introOK');
  if(width<700&&await pc.js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await pc.click('[data-pcview]');await wait(150)}
  await pc.js('window.asked=[];window.answer=true;window.confirm=t=>{asked.push(t);return answer};true');
  await pc.js('location.hash="sched-week"');await pc.until('!!document.querySelector("#wkform")');
  await pc.click('[data-wkgo="7"]');await wait(80)
 };
 pc.key=()=>pc.js('Object.keys(localStorage).filter(k=>{try{return Array.isArray(JSON.parse(localStorage[k]).events)}catch{return false}}).sort((a,b)=>localStorage[b].length-localStorage[a].length)[0]');
 pc.state=async()=>pc.js('JSON.parse(localStorage['+q(await pc.key())+'])');
 // 저장된 자료를 바꾸고 다시 연다. 화면이 닫히며 덮어쓰지 않게 빈 화면에서 바꾼다.
 pc.edit=async change=>{const k=await pc.key(),s=await pc.state();change(s);await pc.js('localStorage.setItem('+q(k)+','+q(JSON.stringify(s))+');Storage.prototype.setItem=()=>{};true');await pc.load()};
 pc.shot=async(tag,s)=>{
  await wait(150);
  const bad=await pc.js('('+function(s){
   const box=document.querySelector(s),out=[];if(!box||!box.offsetWidth)return ['안 보임'];
   if(document.documentElement.scrollWidth>innerWidth+1||box.scrollWidth>box.clientWidth+2)out.push('가로 넘침');
   for(const n of box.querySelectorAll('button,input,select')){if(!n.offsetWidth)continue;const r=n.getBoundingClientRect();if(r.left<-1||r.right>innerWidth+1)out.push('화면 밖 '+n.textContent);if(n.tagName==='BUTTON'&&n.scrollWidth>n.clientWidth+2)out.push('잘림 '+n.textContent)}
   return out
  }.toString()+')('+q(s)+')');
  fs.writeFileSync(path.join(dir,width+'-week-'+tag+'.png'),(await c.capturePage()).resize({width}).toPNG());
  if(['share','private','detail','done'].includes(tag)){
   const rect=await pc.js('(()=>{const b=document.querySelector('+q(s==='#caseList'?'#caseList .teamitem':s)+').getBoundingClientRect();return {x:Math.floor(b.x),y:Math.floor(b.y),width:Math.ceil(b.width),height:Math.ceil(b.height)}})()');
   fs.writeFileSync(path.join(dir,tag+'.png'),(await c.capturePage(rect)).toPNG())
  }
  assert.deepEqual(bad,[],width+' '+tag)
 };
 await pc.load();return pc
}

app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const db=createServer(),names=['author','principal','vice','admin'],date=new Date().toLocaleDateString('sv-SE');
 for(const name of names)db.add(name,name==='admin'?'admin':'teacher');
 const [a,p,v,x]=await Promise.all(names.map(n=>open(db,n,n==='admin'?'admin':'teacher',1366)));
 await a.edit(s=>{
  s.works=[{id:'test',name:'교육복지',owner:'나',members:['나'],keys:['교육복지'],shared:true}];
  s.events=['교육복지 협의회','교육복지 연수'].map((title,i)=>({kind:'일정',cal:'me',title,owner:'나',src:'원문',note:'내 기록',date,id:'local'+i,vp:true,pr:true}));
  s.checklists=[{id:'demo',title:'협의회 준비',owner:'나',rel:['local0'],items:['회의실 예약','회의 자료 정리','개인 준비 메모'].map((text,i)=>({id:'i'+i,who:['가온','다온','나'][i],text,done:!i}))}];
  s.sheets=[{id:'duty',name:'업무분장표',rows:[['이름','직위','이메일'],['가람','교장','principal@school.example'],['나래','교감','vice@school.example']]}]
 });
 for(const pc of [p,v,x]){await pc.js('location.hash="home"');await wait(250)}
 const inbox=pc=>pc.js('document.querySelector("#homeX [data-case-inbox]")?.textContent||""');
 const posted=pc=>pc.js('document.getElementById("caseList").textContent');
 const pick=async n=>{
  await a.js('document.querySelector("#casePick").value="local'+n+'";document.querySelector("#casePick").dispatchEvent(new Event("change"));true');
  await a.until('!!document.querySelector("#caseTasks [data-case-row]")');
 };
 await a.js('location.hash="info-works"');await wait(350);
 await a.js('document.querySelector("#works [data-case-work]").focus();true');
 await a.click('#works [data-case-work]');
 assert.equal(await a.js('document.querySelectorAll("#caseForm [data-recipient]").length'),2);
 await a.click('#caseForm [data-step="1"]');await a.click('#caseForm [data-step="-1"]');
 await pick(0);await a.click('[data-recipient="0"]');await a.click('[data-case-row="0"]');
 await a.value('#caseText','이전 초안');await pick(1);
 assert.equal(await a.js('document.querySelectorAll("#caseForm :checked:not(option)").length'),0);
 assert.equal(await a.js('document.querySelector("#caseText").value'),'');
 await a.click('#caseBack');
 await a.until('document.activeElement.matches("[data-case-work]")','초점 복귀');
 assert.equal(db.requests.length,0);
 await a.js('location.hash="home"');await wait(400);
 await a.js('openEv("local0");true');
 await a.until('!!document.querySelector("#evdb [data-case-event]")');
 await a.click('#evdb [data-case-event]');
 await a.until('!!document.querySelector("#caseTasks [data-case-row]")');
 await a.shot('private','#caseDialog');
 assert.equal(await a.js('document.querySelectorAll("#caseDialog input:checked").length'),0);
 await a.click('[data-recipient="1"]');await a.click('[data-case-row="0"]');await a.click('[data-case-row="1"]');
 await a.value('#caseText','자료 정리 후 회의 안내를 보낼 예정입니다.');
 await a.click('#caseSafe');await a.shot('share','#caseDialog');
 await a.click('#caseSend');
 await a.until('!document.querySelector("#caseDialog").open');
 await v.until('!!document.querySelector("#homeX [data-case-inbox]")');
 assert.match(await inbox(v),/1건/);assert.equal(await inbox(p),'');assert.equal(await inbox(x),'');
 assert.doesNotMatch(JSON.stringify(db.requests),/원문|내 기록|교육복지 연수|개인 준비 메모/);
 assert.equal(db.events.length,0);
 await v.shot('incoming','#homeX');await v.click('#homeX [data-case-inbox]');await wait(350);
 assert.match(await posted(v),/1 \/ 2 완료/);assert.match(await posted(v),/회의 안내/);
 await v.shot('receive','#caseList');
 const sizes=await v.js(`['.caseTitle','.caseMeta','.caseLine','#caseList h4'].map(k=>parseFloat(getComputedStyle(document.querySelector(k)).fontSize))`);
 console.log('행사명, 날짜, 준비 항목, 구역명 글씨 크기',sizes);
 assert.ok(sizes[0]>=Math.max(...sizes.slice(1))*1.22);
 assert.ok(await v.js(`(()=>{const n=document.querySelector('#caseList .caseNote');return n.textContent.startsWith('한마디')&&getComputedStyle(n).backgroundColor==='rgba(0, 0, 0, 0)'})()`));
 const colors=await v.js(`['.caseTitle','[data-progress=done]','[data-progress=todo]','.caseNote span:last-child'].map(k=>getComputedStyle(document.querySelector('#caseList '+k)).color)`);
 assert.deepEqual(colors,['rgb(30, 66, 101)','rgb(21, 119, 55)','rgb(112, 91, 135)','rgb(112, 91, 135)']);
 console.log('일정 제목, 완료, 미완료, 한마디',colors);
 await v.shot('detail','#caseList');
 console.log('PASS default private, reset on change, vice only, no unchecked text, no calendar entry');
 await a.js('ckToggle("demo","i1",true,"나");true');
 await v.until('document.getElementById("caseList").textContent.includes("2 / 2 완료")');
 await v.shot('done','#caseList');
 await a.js('ckToggle("demo","i1",false,"나");true');
 await v.until('document.getElementById("caseList").textContent.includes("1 / 2 완료")');
 console.log('PASS selected status and reversal');
 await a.js('document.querySelector("#evdx").click();location.hash="req-ck"');await wait(400);
 await a.click('[data-case-ck]');await pick(1);
 await a.click('[data-recipient="0"]');await a.click('[data-recipient="1"]');
 await a.click('[data-case-row="0"]');await a.click('#caseSafe');await a.click('#caseSend');
 await a.until('!document.querySelector("#caseDialog").open');
 await p.until('document.getElementById("caseList").textContent.includes("교육복지 연수")');
 await v.until('document.getElementById("caseList").textContent.includes("교육복지 연수")');assert.doesNotMatch(await posted(p),/협의회|회의 안내/);assert.equal(await posted(x),'');
 for(const pc of [a,p,v,x])assert.doesNotMatch(await pc.js('document.getElementById("teamRequests").textContent'),/교육복지|회의 안내/);
 console.log('PASS two recipients on second event, unrelated admin excluded');
 // 미완료인 사본을 복원해도 방금 확인한 완료 상태를 덮어쓰면 안 된다.
 const backup=await a.js('backupJSON()');
 await a.js('ckToggle("demo","i1",true,"나");true');
 await v.until('document.getElementById("caseList").textContent.includes("2 / 2 완료")');
 await a.js('restore('+JSON.stringify(backup)+');true');await a.until('!!document.querySelector("#brok")');
 await a.click('#brok');await a.until('!!document.querySelector("#brundo")');
 assert.equal((await a.state()).checklists[0].items[1].done,false);
 await a.click('#teamRefresh');await wait(1100);
 assert.equal(db.requests.filter(r=>r.title.includes(" 1 ")).length,3);
 assert.match(await posted(v),/2 \/ 2 완료/);
 console.log('PASS restored older backup does not overwrite progress; focus returned');
 await a.js('openEv("local0");true');await a.click('#evdb [data-case-event]');
 await a.until('!!document.querySelector("#caseStop")');await a.click('#caseStop');
 await v.until('!document.getElementById("caseList").textContent.includes("협의회")');
 assert.match(await posted(v),/교육복지 연수/);
 console.log('PASS stop one event, preserve second');
 ready=true;
 for(let i=0;i<40;i++)db.add('teacher'+i);
 await a.load();
 const form='#wkform',vice=db.add('vice').id,actor=db.add('author').id;
 await a.until('!!document.querySelector("#wkform [data-colleague]")');
 await a.js('document.querySelector(".weekEntry").open=true;document.querySelector("#wkform .eventPicks").open=true;true');
 await a.value('#wkft','학년 평가');
 const visible=()=>a.js('document.querySelectorAll("#wkform .eventChoices label:not([hidden])").length');
 assert.equal(await visible(),6);
 await a.click('#wkform [data-turn="1"]');await a.value('#wkform [data-find-colleague]','나 래');
 assert.equal(await visible(),1);
 await a.click(form+' [data-colleague="'+vice+'"]');
 await a.value('#wkform [data-find-colleague]','teacher37@');
 assert.equal(await visible(),1);
 await a.click('#wkform .eventChoices label:not([hidden]) input');
 assert.equal(await a.js('document.querySelectorAll("#wkform .eventChosen button").length'),2);
 await a.click('#wkform .eventChosen button[aria-label*="teacher37"]');
 await a.value('#wkform [data-find-colleague]','나래');
 assert.equal(await a.js('document.querySelector("#wkform .eventChoices label:not([hidden]) input").checked'),true);
 await a.shot('task',form);
 await a.js('document.querySelector("#wkform").requestSubmit();true');
 await a.until(()=>db.requests.some(r=>r.title==='학년 평가'),'새 할 일');
 const ev=db.events.find(e=>e.title==='학년 평가');
 const rows=()=>db.answers.filter(r=>r.request_id===ev.id);
 assert.deepEqual(rows().map(r=>r.respondent_id).sort(),[actor,vice].sort());
 const has='document.getElementById("linkedChecks").textContent.includes("학년 평가")';
 await v.until(has);await a.until(has);assert.equal(await x.js(has),false);
 await a.js('location.hash="data-folder"');await a.until('document.querySelector("#fnewbtn").offsetWidth>0');
 await a.click('#fnewbtn');await a.value('#fnewn','평가');await a.js('document.querySelector("#fnewf").requestSubmit();true');
 await a.until('!!document.querySelector("#folderWeek select")');
 if(!await a.js('!!document.querySelector("#folderWeek select").options[1]'))await a.click('#folderWeek [data-rel-next]');
 await a.js('(()=>{const n=document.querySelector("#folderWeek select");n.selectedIndex=1;n.dispatchEvent(new Event("change"))})()');
 await a.shot('folder','#sheetDialog');await a.click('#sheetAccept');await a.until(()=>child);
 assert.equal(child.eventId,ev.id);
 await v.load();await v.js('location.hash="data-folder"');await v.until('!!document.querySelector("#files [data-fin]")');
 await v.click('#files [data-fin]');await v.until('document.getElementById("folderNote").textContent.includes("학년 평가")');
 const upload=async name=>{
  await v.js('(()=>{const d=new DataTransfer();d.items.add(new File(["test"],"'+name+'.hwpx"));const n=document.getElementById("fup");n.files=d.files;n.dispatchEvent(new Event("change"))})();true');
  await v.until('!!document.querySelector("#attachCheck")');
  assert.equal(await v.js('document.querySelector("#attachCheck").value'),'team0')
 };
 await upload('참고');await v.js('document.querySelector("#attachCheck").value="";true');await v.click('#sheetAccept');
 await v.until('!document.querySelector("#sheetDialog").open');assert.equal(rows().some(r=>r.answer),false);
 await upload('학년 평가');await v.shot('submit','#sheetDialog');
 dropUpload=true;await v.click('#sheetAccept');await v.until('!!document.querySelector("#sheetError").textContent');
 assert.equal(rows().some(r=>r.answer),false);
 dropUpload=false;await v.click('#sheetAccept');await v.until('!document.querySelector("#sheetDialog").open');
 await v.until(()=>rows().some(r=>r.respondent_id===vice&&r.answer==='done'));
 assert.equal(rows().find(r=>r.respondent_id===actor).answer,null);
 await a.until('document.getElementById("linkedChecks").textContent.includes("진행 상황 1 / 2")');
 await a.js('location.hash="req-ck"');await a.until('document.getElementById("linkedChecks").offsetWidth>0');
 await a.js('document.querySelector("#linkedChecks details").open=true;true');
 await a.shot('results','#linkedChecks');
 await v.js('location.hash="sched-week"');
 await v.until('document.getElementById("wkedit").innerText.includes("✓ 제출 완료")');
 assert.equal((await a.state()).events.find(x=>x.title==='학년 평가').done,false);
 const add={reviewed:true,id:ev.id,date:ev.event_date,revision:ev.revision,title:ev.title,targets:[vice]};
 await a.team.dispatch('eventTask',add);assert.equal(rows().length,2);
 await assert.rejects(x.team.dispatch('eventTask',add));
 await assert.rejects(a.team.dispatch('eventTask',{...add,targets:[actor]}));
 await assert.rejects(a.team.dispatch('eventTask',{...add,revision:ev.revision+1}));
 console.log('PASS separate teacher tasks, folder across profiles, file only, failure, retry, exactly one submission');
 for(const pc of [a,p,v,x]){assert.deepEqual(pc.failed,[]);pc.team.close();pc.w.destroy()}
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});
