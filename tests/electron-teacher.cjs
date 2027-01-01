'use strict';
// 가상 교사의 첫 로그인부터 로그아웃까지. 학교 서버와 구글에 요청하지 않습니다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 도우미를 쓰는 검사들이 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-teacher-'));
app.setPath('userData',root);app.setPath('sessionData',root);
app.on('window-all-closed',()=>{});
const dir=process.env.WD_SHOTS||root;
fs.mkdirSync(dir,{recursive:true});
const actor=randomUUID(),other=randomUUID(),role='teacher',email='staff@school.example';
const people=[{id:actor,email,role},{id:other,email:'lead@school.example',role:'admin'}];
const id='fixtureOriginal01',common='fixtureTeamBook01';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let data,seen,logout;
// 뒤에서 도는 동기화를 붙잡아 두고 그 사이에 단추를 누르는 검사용(electron-taps). ops에는 서버로 간 일만 적는다.
const gate={hold:null,entered:false,ops:[],at:0};
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',role,team:true,email,place:'aaaa1111',windows:!!gate.windows}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:roles',()=>({members:people}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:logout',()=>{logout++;return true});
ipcMain.handle('school:team',async(_,op,x)=>{
 if(gate.hold&&gate.hold.op===op){gate.entered=true;await gate.hold.done}
 gate.at=Date.now();
 if(op!=='sync'&&op!=='sheetLinks')gate.ops.push(op);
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
 if(op==='editRequest'){const r=data.requests.find(r=>r.id===x.id);assert.equal(x.revision,r.revision);Object.assign(r,{title:x.title,due:x.date,revision:r.revision+1})}
 if(op==='deleteRequest'){const r=data.requests.find(r=>r.id===x.id);assert.equal(x.revision,r.revision);data.requests=data.requests.filter(q=>q!==r);data.answers=data.answers.filter(a=>a.request_id!==x.id)}
 return {data,drafts:[]};
});
ipcMain.handle('school:sheets',(_,op,x)=>{
 if(op==='status')return {enabled:true,connected:true,managerMode:false,schoolOnly:true,team:true,staff:[],folderId:'fixtureFolder01'};
 if(op==='list')return {files:[...(data.extraFiles||[]),{id:common,name:'공통 서식',team:true},{id:'otherNotTeam00',name:'개인 서식',team:false}]};
 if(op==='tabs'&&x.id===common)return {book:{id:common,name:'공통 서식',tabs:[{tab:0,name:'공유 양식'}]}};
 if(op==='linkedTabs'&&x.id===id)return {book:{id,name:'담당 업무',externalOnly:true,tabs:[{tab:3,name:'자료 확인표'},{tab:7,name:'교내 워크숍'}]}};
 // 탭을 누르면 대시보드 안에서 원본 모양으로 보고, 구글 창은 ‘원본으로 가기’에서만 연다.
 if(op==='view'){assert.equal(x.id,id);seen.push(x.tab);return {view:{tab:x.tab,name:x.tab===7?'교내 워크숍':'자료 확인표',editable:false,more:false,total:[100,10],frozen:0,
  widths:[120,160],heights:[21,21],hiddenRows:[],hiddenCols:[],styles:[],merges:[],cells:[[['항목',0,'s'],['확인',0,'s']],[['자료',0,'s']]]}}}
 if(op==='original'){assert.equal(x.id,id);(data.opened??=[]).push(x.tab);return {opened:true}}
 return {error:'permission'};
});
async function run(width,tag,scenario){
 const today=new Date().toLocaleDateString('sv-SE');
 logout=0;seen=[];Object.assign(gate,{hold:null,entered:false,ops:[]});
 data={actor,people,role,requests:[],answers:[],events:[]};
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:850,webPreferences:{preload:path.resolve('app/preload.cjs'),partition:tag+width,sandbox:true,contextIsolation:true}});
 const c=w.webContents,errors=[];
 c.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,cb)=>cb({cancel:true}));
 c.on('console-message',e=>{if(e.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(e.message))errors.push(e.message.slice(0,140))});
 const js=s=>c.executeJavaScript(s).catch(e=>{throw Error(e.message+' | '+String(s).slice(0,200))}),load=()=>w.loadFile(path.resolve('app/index.html'));
 const until=async s=>{for(let i=0;i<80;i++){if(await js(s))return;await wait(40)}throw Error(s+' '+errors.join(' '))};
 const click=q=>js('document.querySelector('+JSON.stringify(q)+').click();true');
 const value=(q,v)=>js('(()=>{const t=document.querySelector('+JSON.stringify(q)+');t.value='+JSON.stringify(v)+';t.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 const goto=async h=>{await js('location.hash='+JSON.stringify(h));await wait(180)};
 const shot=async(tag,selector)=>{
  await js('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"})');
  await wait(200);
  assert.ok(await js('document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect().width>0&&!document.querySelector("#pcwrap")'));
  const issues=await js('('+function(q){
   // 접어 둔 칸(details) 안의 단추는 크기는 있어도 보이지 않으므로 견주지 않는다.
   const nodes=[...document.querySelector(q).querySelectorAll('button,summary,input,select,a')].filter(n=>n.offsetWidth&&(!n.checkVisibility||n.checkVisibility()));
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
 await scenario({width,js,c,load,wait,until,value,click,goto,shot,data,seen,today,actor,gate,getLogout:()=>logout});
 assert.deepEqual(errors,[]);w.destroy();
}
exports.exercise=(tag,scenario,widths=[1366,390,320])=>app.whenReady().then(async()=>{
 // WD_ONLY=390처럼 적으면 그 너비만 본다. 너비마다 따로 돌려 빨리 끝내기 위한 것이다.
 const only=(process.env.WD_ONLY||'').split(',').filter(Boolean).map(Number);
 for(const width of widths)if(!only.length||only.includes(width))await run(width,tag,scenario);
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
