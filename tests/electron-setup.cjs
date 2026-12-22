'use strict';
const {app, BrowserWindow, ipcMain}=require('electron');
const assert=require('node:assert/strict'), fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {schoolFile}=require('../app/school-setup.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-install-')),out=process.env.WD_SHOTS||root;
fs.mkdirSync(out,{recursive:true});app.setPath('userData',root);app.setPath('sessionData',root);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
let saved,installations,result,provisioned,reply;
ipcMain.handle('school:provision',(e,doc)=>{
 provisioned=doc;e.sender.send('school:setup-step','2 / 5　관리자 확인 중');
 return reply;
});
ipcMain.on('school:state',e=>{e.returnValue={mode:'local',windows:true,setup:true}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('dash:save-file',(_,name,t)=>{
 assert.equal(name,'school-login.json');saved=JSON.parse(schoolFile(t).data);return result;
});
ipcMain.handle('school:install',(_,action)=>{installations++;return action==='folder'?'missing':result});
const wait=n=>new Promise(r=>setTimeout(r,n));
async function run(width){
 const height=width===1366?768:844;
 const w=new BrowserWindow({show:false,width,height,useContentSize:true,frame:false,enableLargerThanScreen:true,
  webPreferences:{partition:'wizard'+width,preload:path.resolve('app/preload.cjs'),contextIsolation:true,sandbox:true}});
 const c=w.webContents,js=s=>c.executeJavaScript(s),errors=[];
 c.on('console-message',d=>{if(d.level==='error'&&!d.message.includes('ERR_BLOCKED_BY_CLIENT'))errors.push(d.message.slice(0,160))});
 const load=async()=>{
  await w.loadFile(path.resolve('app/index.html'));
  // 작은 Windows 검사기의 화면 제한이 있어도 지정한 CSS 너비와 높이를 확인한다.
  if(await js('innerWidth')!==width || await js('innerHeight')!==height){
   if(!c.debugger.isAttached())c.debugger.attach('1.3');
   await c.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
  }
  await js('window.confirm=()=>true;true');await wait(150);
 };
 const el=id=>'document.getElementById('+JSON.stringify('sf'+id)+')';
 const click=async id=>{assert.ok(await js(el(id)+'.offsetWidth>0'),id+' is not visible '+JSON.stringify(errors));await js(el(id)+'.click();true');await wait(40)};
 const value=(id,s)=>js(el(id)+'.value='+JSON.stringify(s)+';'+el(id)+'.dispatchEvent(new Event("input",{bubbles:true}));true');
 const on=stage=>js('!'+el(stage)+'.hidden');
 const shot=async name=>{
  await wait(120);
  const state=await js('('+function(){
   const dlg=document.getElementById('sfWizard');
   const r=dlg.getBoundingClientRect(),els=[...dlg.querySelectorAll('button,input,textarea,summary,a')].filter(e=>e.offsetWidth);
   const bad=[];
   for(const [i,e] of els.entries()){
    const a=e.getBoundingClientRect();
    if(a.left<0||a.right>innerWidth+1||(e.tagName==='BUTTON'&&e.scrollWidth>e.clientWidth+1))bad.push(e.id);
    for(const other of els.slice(i+1)){
     const b=other.getBoundingClientRect();
     if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2&&getComputedStyle(e).position===getComputedStyle(other).position&&e.closest('#sfBody')===other.closest('#sfBody'))bad.push(e.id+' / '+other.id);
    }
   }
   const body=document.getElementById('sfBody'),f=document.getElementById('sfNext');
   return [innerWidth,innerHeight,dlg.open,body.scrollWidth-body.clientWidth,r.bottom<=innerHeight+1,f.hidden||f.getBoundingClientRect().bottom<=innerHeight+1,bad]
  }+')()');
  assert.deepEqual(state,[width,height,true,0,true,true,[]],name+JSON.stringify(state));
  fs.writeFileSync(path.join(out,width+'-'+name+'.png'),(await c.capturePage()).resize({width}).toPNG());
 };
 saved=null;installations=0;await load();assert.deepEqual(errors,[]);
 await shot('start');
 assert.equal(await js("document.title"),'학교 자동 설치 · 업무 대시보드');
 assert.equal(await js("document.getElementById('sfAuto').checkVisibility()"),true);
 await click('New');await shot('auth');
 await js("document.querySelector('#sfContact summary').click();true");await shot('contact');
 assert.ok(await js(el('Template')+'.textContent.includes("신청서")'));
 await click('Next');assert.ok(await on('Auth'));
 assert.equal(await js('document.activeElement.id'),'sfReady');
 assert.ok(await js(el('ReadyText')+'.textContent.includes("학교 구글 관리자 계정")'));
 await click('Ready');await click('Prev');await click('Received');
 assert.ok(await js(el('Contact')+'.hidden && !'+el('Ready')+'.checked'));
 assert.ok(await js(el('Lead')+'.textContent.includes("다시 신청할 필요가 없어요")'));
 await shot('received');await click('Prev');await click('New');
 await click('Ready');await click('Next');await shot('people');
 const id=await js(el('Id')+'.value');assert.ok(id);
 await value('Name','연습 학교');await value('Admin','admin@school.example');await value('Client','test.apps.googleusercontent.com');
 await value('Staff','admin@school.example');await click('Next');assert.ok(await on('People'));
 await value('Staff','teacher@school.example');await click('Next');await shot('options');
 await click('Neis');await click('Next');assert.equal(await js('document.activeElement.id'),'sfOffice');
 await click('Neis');await click('Next');await shot('review');await click('Prev');await click('Prev');
 assert.equal(await js(el('Id')+'.value'),id);await click('Next');await click('Next');
 result='cancel';await click('Next');assert.ok(await on('Review'));
 result='ok';await click('Next');assert.ok(await on('Apply'));assert.equal(saved.domain,'school.example');
 assert.equal(saved.members.length,2);assert.ok(!saved.server&&!saved.sheets&&!saved.neis);
 assert.ok(!await js('JSON.stringify(localStorage).includes("admin@school.example")'));
 await click('OpenFolder');assert.ok(await js(el('Status')+'.textContent.includes("Windows 관리자")'));
 await click('Close');assert.equal(await js('document.title'),'업무 대시보드');await load();assert.ok(!await js(el('Wizard')+'.open'));
 await js("location.hash='more'");await wait(220);await js(el('Start')+'.click();true');
 await click('Received');await click('Next');assert.ok(await on('Auth'));
 await click('Ready');await click('Next');await shot('apply');result='format';await click('Next');assert.ok(await on('Apply'));
 result='installed';await click('Next');assert.equal(installations,3);await shot('done');await click('Next');
 await load();await js("location.hash='more'");await wait(220);await js(el('Start')+'.click();true');
 await click('Auto');await click('Ready');await click('Next');await shot('automatic');
 await value('Name','연습 학교');await value('Admin','admin@school.example');await click('Next');
 assert.equal(await js(el('Owner')+'.textContent'),'admin@school.example');
 assert.ok(await js(el('Client')+'.offsetWidth===0 && '+el('Server')+'.offsetWidth===0'));
 await shot('server');
 await value('DriveManager','admin@school.example');await value('Folder','folderExample');await click('Next');
 assert.ok(await on('Options'));await value('DriveManager','drive@school.example');await click('Next');
 await shot('auto-review');
 reply={ok:false,message:'Supabase 가입 이메일과 최초 관리자 주소가 일치해야 해요.'};
 await click('Next');await shot('retry');
 assert.equal(provisioned.members.length,1);
 assert.equal(provisioned.sheets.sharedDriveManager,'drive@school.example');
 assert.ok(await on('Review'));assert.ok(await js(el('Status')+'.textContent.includes("Supabase")'));
 reply={ok:true,drive:true};await click('Next');await shot('connected');
 assert.ok(await on('Done'));assert.ok(await js(el('Connected')+'.offsetWidth>0'));
 assert.ok(!await js('JSON.stringify(localStorage).includes("admin@school.example")'));
 assert.deepEqual(errors,[]);w.destroy();console.log('PASS',width,'인증 준비·학교 설정·입력 보존·선택 기능·파일 적용·재실행');
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{for(const w of [1366,390,320])await run(w);app.exit(0)}).catch(e=>{console.error(e);app.exit(1)});
