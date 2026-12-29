'use strict';
// 월별 개인 표시. 같은 시험 프로필에서 학교·계정·역할을 바꿔 보며 공유 통로는 모두 가상으로 둔다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')(['dash:carry']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-early-'));
app.setPath('userData',root);app.setPath('sessionData',root);app.on('window-all-closed',()=>{});
const dir=process.env.WD_SHOTS||root;fs.mkdirSync(dir,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const base={mode:'school',role:'teacher',email:'teacher@school.example',place:'aaaa1111',team:true};
let account=base;
const ops=[];
ipcMain.on('school:state',e=>{e.returnValue=account});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:roles',()=>({members:[]}));
ipcMain.handle('school:setup',()=>({fields:null,source:'file',used:true,previous:false,draft:null}));
ipcMain.handle('sheet:embed',()=>({enabled:false}));
ipcMain.handle('school:docs',()=>({slots:[],log:[]}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:sheets',()=>({enabled:false}));
ipcMain.handle('school:team',(_,op)=>{
 if(op==='sheetLinks')return {links:[]};
 if(op!=='sync')ops.push(op);
 return {data:{actor:'me',role:account.role,people:[{id:'me',email:account.email,role:account.role}],week:true,requests:[],answers:[],events:[]},drafts:[]}
});
async function run(width){
 const w=new BrowserWindow({show:false,width,height:800,useContentSize:true,enableLargerThanScreen:true,
  webPreferences:{partition:'early-'+width,preload:path.resolve('app/preload.cjs'),sandbox:true,contextIsolation:true}});
 const c=w.webContents,js=s=>c.executeJavaScript(s),errors=[];
 c.on('console-message',e=>{if(e.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(e.message))errors.push(e.lineNumber+' '+e.message.slice(0,180))});
 c.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,cb)=>cb({cancel:true}));
 const q=JSON.stringify,view=width<700?'#mapp ':'#homeX ',line=view+'.earlyBar',button=view+'[data-early-now]';
 const click=s=>js('document.querySelector('+q(s)+').click();true');
 const date=s=>js('window.todayTest='+q(s)+';deskTick();true');
 const load=async(change={},pos='교사')=>{
  account={...base,...change};await w.loadFile(path.resolve('app/index.html'));await wait(160);
  const state={events:[],ui:{emptyStart:1,design:'P'},sheets:[{id:'sample',name:'업무분장',rows:[['이름','직위','이메일'],['가온별',pos,base.email],['다온빛','교사','other@school.example']]}]};
  await js('localStorage.setItem("work-dash-v2",'+q(q(state))+');true');
  await w.loadFile(path.resolve('app/index.html'));await wait(300);
  await js('document.querySelector("#intro")?.close();window.realDate=Date;window.Date=class extends realDate{constructor(...args){if(args.length||!window.todayTest)super(...args);else super(window.todayTest+"T10:00:00")}};true');
  await date('2026-12-29');
 };
 const summary=()=>js('document.querySelector('+q(line)+')?.textContent');
 const check=async left=>{
  assert.match(await summary(),new RegExp('조퇴 여유 *'+left+'일'));
  assert.ok(await js('(()=>{const el=document.querySelector('+q(line)+'),b=el.getBoundingClientRect();return b.width>0&&b.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1})()'));
 };
 const shot=async name=>{
  await wait(160);
  if(width===1366&&name!=='dates'){
   const r=await js("(()=>{const b=document.querySelector('#homeX .earlyBar').getBoundingClientRect();return {x:Math.floor(b.left)-8,y:Math.floor(b.top)-8,width:Math.ceil(b.width)+16,height:Math.ceil(b.height)+16}})()");
   const strip=await c.capturePage(r);
   fs.writeFileSync(path.join(dir,name+'-bar.png'),strip.resize({width:r.width}).toPNG())
  }
  const img=await c.capturePage();
  fs.writeFileSync(path.join(dir,width+'-'+name+'.png'),img.resize({width}).toPNG());
 };
 await load();await check(7);await shot('before');
 const before=await js('localStorage.getItem("work-dash-v2")');
 await click(button);await check(6);
 assert.match(await summary(),/오늘 조퇴 취소/);
 assert.equal(await js('localStorage.getItem("work-dash-v2")'),before);
 assert.ok(await js('document.querySelector('+q(line)+').getBoundingClientRect().height<75'));
 await shot('early');
 await load();await check(6);
 await click(button);await check(7);
 await click(button);await click(view+'[data-early-open]');
 const day=d=>'#earlyDialog [data-early-day="2026-12-'+d+'"]';
 await click(day(25));await click(day(26));await check(6);
 await click(day(23));await check(5);
 await click('[data-early-type=other]');await click(day(22));await check(4);
 await click(day(23));await check(4);
 await shot('dates');
 await click('[data-early-type=early]');
 for(const d of [21,18,17,16,15])await click(day(d));
 await check(0);assert.match(await summary(),/1일 부족/);
 await click('[data-early-close]');await date('2027-01-01');
 assert.ok(await js('document.querySelector('+q(button)+').disabled'));
 await date('2027-01-04');assert.match(await summary(),/1월 조퇴 여유 5일/);
 await click(button);await check(4);
 await date('2026-12-29');await check(0);
 if(width===1366){
  await load({email:'unknown@school.example'});assert.equal(await summary(),undefined);
  await load({email:'other@school.example'});await check(7);
  await load({place:'bbbb2222'});await check(7);
  for(const change of [{role:'admin'},{sharedAccount:true},{mode:'local',team:false}]){
   await load(change);assert.equal(await summary(),undefined)
  }
  for(const pos of ['교감','주무관','교육복지사','','돌봄전담사']){await load({},pos);assert.equal(await summary(),undefined)}
  await load({},'영양교사');await check(0);
  await load({},'3-1 담임');await check(0);
  await js("Storage.prototype.setItem=function(){throw new Error('full')};true");
  await click(button);assert.match(await summary(),/저장하지 못했어요/);await check(0)
 }
 assert.deepEqual(ops,[]);assert.deepEqual(errors,[]);
 console.log('PASS',width,'당일 차감·취소, 중복, 제외, 월 전환, 비공유');w.destroy()
}
app.whenReady().then(async()=>{for(const width of [1366,390,320])await run(width);app.exit(0)}).catch(e=>{console.error(e);app.exit(1)});
