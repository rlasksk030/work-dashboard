'use strict';
// 비상연락망과 학교 계정을 선생님들 PC에서도 보기, 함께 보는 업무분장표를 관리자만 고치기. 가상 학교 폴더와 가상 PC 두 대만 씁니다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')(['dash:carry','school:setup','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {together}=require('../app/school-safe.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wd-safe-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms)),errors=[];
const actor='00000000-0000-4000-8000-000000000001',SECRET='가상-7788#';
const err=code=>Object.assign(Error(code),{code});
let role='admin',pcs,cloud,wrote,online,hidden=[],linkFail='';
const mail=()=>role+'@school.example';
const remote=()=>({
 // 선생님 계정에서는 구글에서 한 번 고르기 전까지 관리자가 만든 파일이 안 보인다.
 wanted:async()=>role==='admin'?[]:hidden.slice(),
 link:async()=>{wrote.link++;if(linkFail)throw err(linkFail);hidden=[];return 0},
 pull:async rev=>{if(!online)throw err('network');if(role!=='admin'&&hidden.length)return {pick:true};return !cloud?{missing:true,rev:''}:cloud.off?{off:true,rev:cloud.rev}:rev===cloud.rev?{same:true,rev}:{rev:cloud.rev,bundle:structuredClone(cloud.bundle)}},
 push:async(bundle,rev)=>{if(!online)throw err('network');assert.equal(role,'admin');assert.equal(rev,cloud?.rev||'');cloud={rev:'r'+ ++wrote.n,off:!bundle,bundle};return {rev:cloud.rev}},
 log:async rows=>{wrote.log.push(...rows)},readLog:async()=>structuredClone(wrote.log)});
const safe=()=>{
 const kept=pcs[role],cell=k=>({read:()=>kept.has(k)?structuredClone(kept.get(k)):null,write:v=>kept.set(k,structuredClone(v)),clear:()=>kept.delete(k)});
 return together({user:{role,email:mail()},school:role,remote:remote(),stores:{locks:cell('locks'),index:cell('index'),state:cell('state'),file:(s,g)=>cell(s+'-'+g)}});
};
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role,email:mail()}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:[{id:actor,email:mail(),role}]}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:team',(_,op)=>op==='sheetLinks'?{links:[]}:{data:{actor,people:[{id:actor,email:mail(),role}],role,requests:[],answers:[],events:[]},drafts:[]});
const duty={id:'fixtureDutySheet',name:'업무분장표',team:true,editable:true,managed:false,trashable:false};
ipcMain.handle('school:sheets',(_,op,x)=>{
 if(op==='status')return {enabled:true,connected:true,folderId:'fixtureSchoolFolder',staff:['second@school.example'],schoolOnly:true,team:true,managerMode:role==='admin'};
 if(op==='list')return {files:[duty]};
 if(op==='read')return {doc:{...duty,tab:0,tabName:'시트1',height:20,width:5,tabs:[{tab:0,name:'시트1'}],rows:[['이름','직위','부서','담당 업무','장소'],['가온별','교사','교무','방송','']]}};
 if(op==='sync'){wrote.sheet.push(role);return {error:'permission'}}
 if(op==='surveys')return {items:[]};if(op==='folderFiles')return {files:[],folders:[]};
 return {error:'permission'};
});
ipcMain.handle('school:lock',async(_,op,input)=>{try{return await safe().use('lock',op,input||{})}catch(e){return {code:e.code,error:'잠금 정보를 저장할 수 없어요.'}}});
ipcMain.handle('school:docs',async(_,op,input)=>{
 try{
  const s=safe();
  if(op==='together')return s.state();if(op==='sync')return {changed:await s.sync(),...s.state()};
  if(op==='share'||op==='unshare'){assert.equal(input.confirmed,true);await (op==='share'?s.share():s.stop());return s.state()}
  if(op==='link'){await s.link();return {changed:await s.sync(),...s.state()}}
  if(op==='seen')return {rows:await s.seen()};
  return await s.use('docs',op,input||{});
 }catch(e){return {error:e.code||e.message||'failed'}}
});
async function check(width){
 pcs={admin:new Map(),teacher:new Map()};cloud=null;wrote={n:0,log:[],sheet:[],link:0};hidden=['fixtureSafeFile01','fixtureLogFile01'];linkFail='picker';online=true;role='admin';
 await safe().use('lock','save',{name:'과학실 문',kind:'실 비밀번호',value:SECRET});
 await safe().use('docs','save',{slot:'contacts',name:'비상연락망.png',bytes:new Uint8Array([137,80,78,71,13,10,26,10]),text:'이름\t번호\n가온별\t000',confirmed:true});
 const open=async hash=>{
  const w=new BrowserWindow({show:false,useContentSize:true,width,height:860,webPreferences:{contextIsolation:true,sandbox:true,spellcheck:false,
   preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-safe-'+role+width}});
  w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,160))});
  await w.loadFile(path.join(__dirname,'../app/index.html'),{hash});await wait(300);
  const run=s=>w.webContents.executeJavaScript(s,true).catch(e=>{throw Error(e.message+' <- '+s.slice(0,160))});
  await run('(()=>{const d=document.getElementById("intro");if(d.open)d.close();return true})()');
  const until=async(expr,what)=>{for(let i=0;i<120;i++){if(await run(expr))return;await wait(50)}
   throw Error('대기 실패 '+width+' '+what+' / '+await run('document.getElementById("lockShare").innerText+" | "+document.getElementById("locks").innerText+" | "+(document.getElementById("sheetError")?.textContent||"")'))};
  const click=async q=>{assert.ok(await run('!!document.querySelector('+JSON.stringify(q)+')'),q);await run('document.querySelector('+JSON.stringify(q)+').click();true')};
  // 폰 너비에서는 전체 메뉴에서 눌러 들어간다.
  const go=async h=>{await run('location.hash='+JSON.stringify(h)+';true');await wait(200);if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="'+h+'"]');await wait(200)}};
  const shot=async(tag,q)=>{
   await run('document.querySelector('+JSON.stringify(q)+').scrollIntoView({block:"nearest"});true');await wait(180);
   const bad=await run('('+function(q){const root=document.querySelector(q),bad=[],W=document.documentElement.clientWidth;
    if(document.documentElement.scrollWidth>W+1)bad.push('페이지 넘침');if(!root.offsetWidth||root.scrollWidth>root.clientWidth+2)bad.push('영역 넘침');
    const b=[...root.querySelectorAll('button,input,select')].filter(e=>e.offsetWidth);
    b.forEach((e,i)=>{const r=e.getBoundingClientRect();if(r.left<-1||r.right>W+1)bad.push('밖 '+e.textContent);
     for(const o of b.slice(i+1)){const p=o.getBoundingClientRect();if(Math.min(r.right,p.right)-Math.max(r.left,p.left)>2&&Math.min(r.bottom,p.bottom)-Math.max(r.top,p.top)>2)bad.push('겹침 '+e.textContent+'/'+o.textContent)}});
    return bad}+')('+JSON.stringify(q)+')');
   assert.deepEqual(bad,[],width+' '+tag);
   fs.writeFileSync(path.join(out,width+'-safe-'+tag+'.png'),(await w.webContents.capturePage()).toPNG());
  };
  if(width<701)await go(hash);
  return {w,run,until,click,go,shot};
 };
 // 1. 관리자: 켜기 전에는 이 PC에서만 보인다고 알리고, 한 번 확인한 뒤에만 올린다.
 const a=await open('info-locks');
 await a.until('/이 PC에서만 보여요/.test(document.getElementById("lockShare").innerText)&&!!document.querySelector("#lockShare [data-safeshare]")','켜기 단추');
 assert.equal(cloud,null);await a.shot('off','[data-p="locks"]');
 await a.click('#lockShare [data-safeshare]');await a.until('document.querySelector("dialog[open] #sheetForm")!==null','확인 창');
 const text=await a.run('document.getElementById("sheetForm").innerText');
 for(const word of ['비상연락망','1개','복사','기록'])assert.ok(text.includes(word),word);assert.equal(text.includes(SECRET),false);
 await a.shot('confirm','#sheetForm');
 await a.click('#sheetAccept');await wait(150);assert.equal(cloud,null,'확인 칸을 고르기 전에는 올리지 않음');
 await a.run('document.querySelector("#sheetForm [name=safe]").checked=true;true');await a.click('#sheetAccept');
 await a.until('/선생님들 PC에서도 보고 복사할 수 있어요/.test(document.getElementById("lockShare").innerText)','켜짐');
 assert.equal(cloud.bundle.items.length,1);await a.shot('on','[data-p="locks"]');
 // 2. 다른 선생님의 PC: 알아서 들어오고, 보기와 복사가 된다. 고치는 단추는 없다.
 role='teacher';
 const t=await open('info-locks');
 // 이 계정에서 안 보이면 까닭과 단추가 나오고, 한 번 연결하면 들어온다. 업무분장 화면에도 같은 단추가 있다.
 await t.until('!!document.querySelector("#lockShare [data-safelink]")','한 번 연결 단추');
 assert.equal(await t.run('document.querySelectorAll("#locks .lock").length'),0);await t.shot('link','[data-p="locks"]');
 await t.click('#lockShare [data-safelink]');await t.until('/연결을 마치지 못했어요/.test(document.getElementById("lockShare").innerText)','창을 닫은 때');
 assert.equal(await t.run('!!document.querySelector("#lockShare [data-safelink]")'),true);await t.shot('link-fail','[data-p="locks"]');
 linkFail='';await t.click('#lockShare [data-safelink]');
 await t.until('document.querySelectorAll("#locks .lock").length===1&&/비상연락망/.test(document.getElementById("lockDocs").innerText)','선생님 PC에 들어옴');
 assert.equal(wrote.link,2);assert.equal(await t.run('!!document.querySelector("[data-safelink]")'),false);
 assert.equal(await t.run('document.getElementById("locks").innerText.includes('+JSON.stringify(SECRET)+')'),false);
 assert.equal(await t.run('!!document.querySelector("#locks [data-ledit],#locks [data-ldel2],[data-safeshare],[data-safestop]")||!document.getElementById("lockf").hidden'),false);
 await t.shot('teacher','[data-p="locks"]');
 await t.click('[data-lshow]');await t.until('document.querySelector("#locks code").textContent==='+JSON.stringify(SECRET),'보기');
 // 쓰는 사람이 복사해 둔 것을 건드리지 않게 화면의 복사 칸만 바꿔 끼운다.
 await t.run('window.copied=[];Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async v=>{window.copied.push(v)}}});true');
 await t.click('[data-lcopy]');await t.until('document.querySelector("[data-lcopy]").textContent==="복사했어요"','복사');
 assert.deepEqual(await t.run('window.copied'),[SECRET]);
 await t.click('#lockDocs [data-docview="contacts"]');await t.until('document.getElementById("docView").open&&/가온별/.test(document.getElementById("docFacts").innerText)','비상연락망 보기');
 await t.click('#docClose');
 assert.equal(await t.run('JSON.stringify(localStorage).includes('+JSON.stringify(SECRET)+')'),false);
 await wait(200);assert.deepEqual(wrote.log.map(x=>[x.who,x.name,x.act]),[['teacher@school.example','과학실 문','보기'],['teacher@school.example','과학실 문','복사'],['teacher@school.example','비상연락망','보기']]);
 // 3. 함께 보는 업무분장표: 업무 시트 화면에서도 선생님은 볼 수만 있다.
 await t.go('data-sheet');await t.run('switchFile(dutySheet().id);true');await t.until('!!document.querySelector("#ownbox .owntbl")','업무분장표');
 // 표 머리는 스크롤해도 위에 붙고 바탕이 채워져 아래 글자와 겹치지 않는다. 시트 도구 줄은 표 위에 있다.
 assert.deepEqual(await t.run('(()=>{const th=document.querySelector("#ownbox .owntbl thead th:nth-child(2)"),c=getComputedStyle(th),bar=document.querySelector("#ownbox .ownbar"),wrap=document.querySelector("#ownbox .ownwrap");return [c.position,!/rgba\\(0, 0, 0, 0\\)|transparent/.test(c.backgroundColor),!!(bar.compareDocumentPosition(wrap)&Node.DOCUMENT_POSITION_FOLLOWING)]})()'),['sticky',true,true]);
 assert.deepEqual(await t.run('({edit:[...document.querySelectorAll("#ownbox input")].filter(e=>!e.readOnly).length,tools:[...document.querySelectorAll("#ownbox [data-ownadd],#ownbox .ox")].filter(e=>e.offsetWidth).length,why:/관리자만 고칠 수 있어요/.test(document.getElementById("ownbox").innerText)})'),{edit:0,tools:0,why:true});
 await t.run('(()=>{const n=document.querySelector("#ownbox [data-ownname]"),c=document.querySelector("#ownbox td input");for(const x of [n,c]){x.readOnly=false;x.value="바꿈";x.dispatchEvent(new Event("change",{bubbles:true}))}document.querySelector("#ownbox [data-owndr]").click();document.querySelector("#ownbox [data-owndr]").click();return true})()');
 await wait(400);assert.deepEqual(wrote.sheet,[]);
 assert.equal(await t.run('JSON.stringify(localStorage).includes("바꿈")'),false);
 await t.shot('duty','#smeta');
 // 4. 관리자는 업무분장표를 고칠 수 있고, 다른 PC에서 본 기록을 본다.
 role='admin';
 await a.run('document.getElementById("lockloghd").open=true;true');await a.until('/teacher@school.example/.test(document.getElementById("locklog").innerText)','모인 기록');
 assert.equal(await a.run('/비상연락망/.test(document.getElementById("locklog").innerText)'),false);await a.shot('seen','[data-p="locks"]');
 // 연결이 끊긴 때에는 바꾸지 않고 까닭을 알린다.
 online=false;await a.run('document.getElementById("lkn").value="방송실";document.getElementById("lkv").value="x";document.querySelector("#lockf button").click();true');
 await a.until('/학교 폴더에 연결하지 못해 바꾸지 않았어요/.test(document.getElementById("mini-toast")?.innerText||"")','끊김 안내');
 online=true;await a.click('#lockf button');await a.until('document.querySelectorAll("#locks .lock").length===2','다시 넣기');assert.equal(cloud.bundle.items.length,2);
 await a.go('data-sheet');await a.run('switchFile(dutySheet().id);true');await a.until('!!document.querySelector("#ownbox .owntbl")','관리자 업무분장표');
 assert.ok(await a.run('[...document.querySelectorAll("#ownbox input")].every(e=>!e.readOnly)'));
 // 5. 멈추기는 두 번 눌러야 하고, 이 PC의 자료는 남는다.
 await a.go('info-locks');await a.click('#lockShare [data-safestop]');assert.equal(cloud.off,false);await a.shot('stop','[data-p="locks"]');
 await a.click('#lockShare [data-safestop]');await a.until('/이 PC에서만 보여요/.test(document.getElementById("lockShare").innerText)','멈춤');
 assert.equal(cloud.off,true);assert.equal(await a.run('document.querySelectorAll("#locks .lock").length'),2);
 a.w.destroy();role='teacher';
 await t.go('info-locks');{const done=new Promise(r=>t.w.webContents.once('did-finish-load',r));t.w.webContents.reload();await done}await wait(500);await t.until('!document.querySelector("#locks .lock")&&!document.querySelector("#lockDocs .lock")','선생님 PC에서 사라짐');
 t.w.destroy();
}
app.whenReady().then(async()=>{
 app.on('window-all-closed',()=>{});
 for(const width of [1366,390])await check(width);
 assert.deepEqual(errors,[]);console.log('PASS safe');app.exit(0);
}).catch(e=>{console.error('FAIL',e);app.exit(1)});
