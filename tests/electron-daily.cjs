'use strict';
// 가상 교사의 첫 로그인부터 로그아웃까지. 학교 서버와 구글에 요청하지 않습니다.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-daily-'));
app.setPath('userData',root);app.setPath('sessionData',root);
app.on('window-all-closed',()=>{});
const dir=process.env.WD_SHOTS||root;
fs.mkdirSync(dir,{recursive:true});
const actor=randomUUID(),other=randomUUID(),role='teacher',email='staff@school.example';
const people=[{id:actor,email,role},{id:other,email:'lead@school.example',role:'admin'}];
const id='fixtureOriginal01',common='fixtureTeamBook01';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let data,seen,logout;
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',role,team:true,email}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:roles',()=>({members:people}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:logout',()=>{logout++;return true});
ipcMain.handle('school:team',(_,op,x)=>{
 if(op==='sheetLinks')return {links:[{id,tab:3}]};
 if(op==='newRequest'){
  const key=randomUUID();
  data.requests.push({id:key,author_id:actor,revision:1,title:x.title,kind:x.kind,due:x.date});
  for(const respondent_id of x.targets)data.answers.push({request_id:key,respondent_id,answer:null,revision:1});
 }
 if(op==='answer'){
  const a=data.answers.find(r=>r.request_id===x.id&&r.respondent_id===actor);
  assert.equal(x.revision,a.revision);a.revision++;a.answer=x.answer;
 }
 return {data,drafts:[]};
});
ipcMain.handle('school:sheets',(_,op,x)=>{
 if(op==='status')return {enabled:true,connected:true,managerMode:false,schoolOnly:true,team:true,staff:[],folderId:'fixtureFolder01'};
 if(op==='list')return {files:[{id:common,name:'공통 서식',team:true},{id:'otherNotTeam00',name:'개인 서식',team:false}]};
 if(op==='tabs'&&x.id===common)return {book:{id:common,name:'공통 서식',tabs:[{tab:0,name:'공유 양식'}]}};
 if(op==='linkedTabs'&&x.id===id)return {book:{id,name:'담당 업무',externalOnly:true,tabs:[{tab:3,name:'자료 확인표'},{tab:7,name:'교내 워크숍'}]}};
 if(op==='original'){assert.equal(x.id,id);seen.push(x.tab);return {opened:true}}
 return {error:'permission'};
});
async function run(width){
 const today=new Date().toLocaleDateString('sv-SE');
 logout=0;seen=[];
 data={actor,people,role,requests:[],answers:[],events:[]};
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:850,webPreferences:{preload:path.resolve('app/preload.cjs'),partition:'daily'+width,sandbox:true,contextIsolation:true}});
 const c=w.webContents,errors=[];
 c.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,cb)=>cb({cancel:true}));
 c.on('console-message',e=>{if(e.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(e.message))errors.push(e.message.slice(0,140))});
 const js=s=>c.executeJavaScript(s),load=()=>w.loadFile(path.resolve('app/index.html'));
 const until=async s=>{for(let i=0;i<80;i++){if(await js(s))return;await wait(40)}throw Error(s+' '+errors.join(' '))};
 const click=q=>js('document.querySelector('+JSON.stringify(q)+').click();true');
 const value=(q,v)=>js('(()=>{const t=document.querySelector('+JSON.stringify(q)+');t.value='+JSON.stringify(v)+';t.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 const goto=async h=>{await js('location.hash='+JSON.stringify(h));await wait(180)};
 const shot=async(tag,selector)=>{
  await js('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"})');
  await wait(200);
  assert.ok(await js('document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect().width>0&&!document.querySelector("#pcwrap")'));
  const issues=await js('('+function(q){
   const nodes=[...document.querySelector(q).querySelectorAll('button,summary,input,select,a')].filter(n=>n.offsetWidth);
   const bad=[];
   if(document.documentElement.scrollWidth>innerWidth+1)bad.push('가로 넘침');
   for(const [i,n] of nodes.entries()){
    const r=n.getBoundingClientRect();
    if(n.scrollWidth>n.clientWidth+2&&n.tagName==='BUTTON')bad.push(n.textContent+' 잘림');
    if(r.left< -1||r.right>innerWidth+1)bad.push(n.textContent+' 화면 밖');
    for(const o of nodes.slice(i+1)){
     const b=o.getBoundingClientRect();
     if(Math.min(r.right,b.right)>Math.max(r.left,b.left)+1&&Math.min(r.bottom,b.bottom)>Math.max(r.top,b.top)+1)bad.push('겹침 '+n.textContent+' '+o.textContent);
    }
   }
   return bad;
  }.toString()+')('+JSON.stringify(selector)+')');
  fs.writeFileSync(path.join(dir,width+'-'+tag+'.png'),(await c.capturePage()).resize({width}).toPNG());
  assert.deepEqual(issues,[]);
 };
 await load();await until('document.getElementById("intro").open');
 await click('#introOK');await until('!!document.querySelector("[data-original]")');
 assert.equal(await js('document.querySelector("#schoolSetup").hidden'),true);
 if(width<700)await click('[data-mfind]');
 await value(width<700?'#mq':'#gsearch','워크숍');
 await until('!!document.querySelector("[data-jump-sheet]")');
 await click('[data-jump-sheet]');await wait(250);assert.deepEqual(seen,[7]);
 await click('[data-leaf]:has([data-original]) [data-star]');
 await click('[data-scope=stars]');await shot('stars','#bookNav');
 assert.equal(await js('document.querySelectorAll("#bookTree [data-leaf]").length'),1);
 await click('[data-scope=recent]');assert.ok(await js('document.querySelector("#bookTree").textContent.includes("워크숍")'));
 await click('[data-scope=team]');await until('!!document.querySelector("[data-common-doc]")');
 assert.ok(!await js('document.querySelector("#bookTree").textContent.includes("개인 서식")'));
 await click('[data-common-doc]');await until('document.querySelector("#bookTree").textContent.includes("공유 양식")');
 await shot('common','#bookNav');
 await js("Object.defineProperty(navigator,'onLine',{value:false,configurable:true});dispatchEvent(new Event('offline'));true");
 assert.match(await js('document.querySelector(".localbadge").textContent'),/오프라인/);
 await js("delete navigator.onLine;dispatchEvent(new Event('online'));true");await wait(240);
 if(width<700){
  await click('#mback');await click('[data-mnew]');await value('#mft','서식 제출');
  await click('#mform [data-quickteam=check]');
 }else{
  await goto('req-team');await click('[data-teamnew=check]');await value('#tfTitle','서식 제출');
 }
 assert.equal(await js('document.querySelector("#tfTitle").value'),'서식 제출');
 assert.equal(await js('document.querySelector("#tfDate").value'),today);
 await click('#tfAll');await click('#tfSafe');await click('#tfSend');
 await until('!!document.querySelector("#teamRequests [data-reply=done]")');
 assert.equal(data.requests.length,1);assert.equal(data.events.length,0);
 await click('#teamRequests [data-reply=done]');await wait(250);
 assert.equal(data.answers.find(a=>a.respondent_id===actor).answer,'done');
 await goto('more');await click('#resumeMenu');await goto('data-sheet');
 await js('(()=>{const k="work-dash-v2",v=JSON.parse(localStorage.getItem(k)),y=new Date().getFullYear()-(new Date().getMonth()<2?1:0);v.events.push({cal:"me",title:"이월 예시",date:(y-1)+"-12-31",id:"testcarry",src:"복사 금지"});v.sheets.push({id:"fixture",name:"빈 양식",own:true,rows:[["제목"],["본문 복사 금지"]]});localStorage.setItem(k,JSON.stringify(v))})()');
 await load();await wait(270);
 if(width>=700)assert.equal(await js('location.hash'),'#data-sheet');
 assert.equal(await js('document.querySelector("#intro").open'),false);
 if(width<700){
  await click('[data-pcview]');
  assert.ok(await js('!document.getElementById("pcwrap")&&document.body.classList.contains("mfull")'));
 }
 await goto('data-sheet');await click('[data-scope=stars]');
 assert.equal(await js('document.querySelectorAll("#bookTree [data-leaf]").length'),1);
 await goto('more');await click('#yearPanel summary');await until('document.querySelectorAll("#yearTasks input[type=checkbox]").length===2');
 await shot('terms','#yearPanel');
 await js('window.confirm=()=>false;document.querySelectorAll("#yearTasks input[type=checkbox]").forEach(e=>e.click());true');
 await click('#yearCopy');assert.equal(await js('JSON.parse(localStorage.getItem("work-dash-v2")).events.length'),1);
 await js('window.confirm=()=>true;true');await click('#yearCopy');
 const copied=await js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 assert.equal(copied.events.length,2);assert.equal(copied.events[0].src,'복사 금지');assert.equal(copied.events[1].src,undefined);
 assert.deepEqual(copied.sheets.at(-1).rows,[['제목'],['']]);
 assert.equal(await js('document.querySelectorAll("#yearTasks input:checked").length'),0);
 await js('window.realDate=Date;true');
 for(const [day,selected,last] of [['2027-02-14',2026,2026],['2027-02-15',2026,2027],['2027-03-01',2027,2027],['2028-02-29',2027,2028]]){
  await click('#yearPanel summary');await wait(65);
  await js('window.Date=class extends realDate{constructor(...args){super(...(args.length?args:['+JSON.stringify(day+'T12:00:00')+']))}};true');
  await click('#yearPanel summary');await wait(80);
  assert.deepEqual(await js('Array.from([+document.querySelector("#workYear").value,+document.querySelector("#workYear option").value])'),[selected,last]);
 }
 await js('window.Date=realDate;window.confirm=()=>false;true');await goto('data-sheet');await click('[data-scope=all]');await click('[data-original]');await wait(200);
 await click('#logout');assert.equal(logout,0);
 await js('window.confirm=()=>true;true');await click('#logout');await wait(130);assert.equal(logout,1);
 assert.deepEqual(errors,[]);w.destroy();
 console.log('PASS daily',width,'교사 첫 로그인·검색·즐겨찾기·공통 폴더·오프라인·제출·이월·로그아웃');
}
app.whenReady().then(async()=>{
 for(const w of [1366,390,320])await run(w);
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
