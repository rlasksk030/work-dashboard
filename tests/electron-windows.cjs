'use strict';
// 격리한 Electron 프로필에서 화면과 preload는 그대로 쓰고 OS 알림과 업데이트 응답만 대신한다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['school:setup','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wd-desktop-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let calls,checks;
ipcMain.on('school:state',e=>{e.returnValue={mode:'preview',windows:true}});
ipcMain.handle('school:notify',(_,count)=>{calls.push(count);return true});
ipcMain.handle('update:state',()=>({phase:'error',currentVersion:'0.1.15',
 message:'새 버전을 받지 못했어요. 인터넷 연결과 저장 공간을 확인한 뒤 다시 시도해 주세요.'}));
ipcMain.handle('update:check',async()=>{
 checks++;await wait(50);
 return {phase:checks===1?'ready-on-quit':'installing',currentVersion:'0.1.15',version:'0.1.16'};
});
async function examine(width){
 calls=[];checks=0;
 const w=new BrowserWindow({width,height:850,useContentSize:true,show:false,webPreferences:{
  sandbox:true,contextIsolation:true,partition:'wd-desktop-'+width,preload:path.join(__dirname,'../app/preload.cjs')}});
 const run=src=>w.webContents.executeJavaScript(src);
 const click=async sel=>{
  const s=JSON.stringify(sel);
  assert.ok(await run('!!document.querySelector('+s+')?.getClientRects().length'),sel);
  await run('document.querySelector('+s+').click()');await wait(110);
 };
 const shot=async (name,id)=>{
  await wait(400);
  assert.ok(await run("(()=>{const p=document.querySelector('"+id+"'),r=p.getBoundingClientRect();return p.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()"),name+' 가림');
  const bounds=await run("(()=>{const p=document.querySelector('"+id+"'),r=p.getBoundingClientRect();return [r.left,r.right,r.top,r.bottom,p.scrollWidth-p.clientWidth,document.documentElement.scrollWidth-innerWidth]})()");
  const [l,r,t,b,extra,doc]=bounds;
  assert.ok(l>=-1&&r<=width+1&&t>=-1&&b<=851&&r>l&&b>t&&extra<2&&doc<2,name+': '+bounds);
  fs.writeFileSync(path.join(out,width+'-'+name+'.png'),(await w.webContents.capturePage()).toPNG());
 };
 await w.loadFile(path.join(__dirname,'../app/index.html'),{hash:'more'});await wait(450);
 const bell=width<700?'#mbell':'#bell';
 await click(bell);
 assert.equal(await run("document.querySelector('"+bell+"').getAttribute('aria-expanded')"),'true');
 await shot('alert','#npanel');
 assert.ok(await run("(()=>{const b=document.querySelector('#npx'),r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()"),'알림 닫기 가림');
 await click('#npx');
 assert.equal(await run("document.querySelector('#npanel').hidden"),true);
 await click(bell);await click('[data-ntab=set]');
 if(await run("document.querySelector('[data-nq=on]').checked"))await click('[data-nq=on]');
 assert.equal(calls.length,0);
 await click('#deskNotify');
 assert.ok(calls.length===1&&Number.isInteger(calls[0])&&calls[0]>0,JSON.stringify(calls));
 await click('#deskNotify');await click('#deskNotify');assert.equal(calls.length,1);
 await click('#npx');
 w.webContents.send('school:bell');await wait(130);
 assert.equal(await run("!document.querySelector('#npanel').hidden&&document.querySelector('[data-ntab=list]').getAttribute('aria-pressed')"),'true');
 await click('[data-nkey^="pa:"]');
 await wait(140);
 assert.ok(await run("location.hash==='#req-poll'&&document.querySelector('.poll.on')?.getClientRects().length&&document.querySelector('#mapp').hidden"),'조사로 바로 이동');
 if(width<700)await click('[data-mhome]');
 else {await run("location.hash='#more'");await wait(100)}
 if(width<700){await click('[data-mtab=all]');await click('[data-mgo=more]')}
 await run("document.querySelector('#appver').scrollIntoView({block:'center'})");
 assert.equal(await run("document.querySelector('#appchk').textContent"),'업데이트 다시 시도');
 await shot('update','#appver');
 await run("document.querySelector('#appchk').click();document.querySelector('#appchk').click()");
 await wait(180);assert.equal(checks,1);
 assert.equal(await run("document.querySelector('#appchk').textContent"),'지금 설치하고 다시 열기');
 await shot('ready','#appver');
 await click('#appchk');assert.equal(checks,2);
 assert.ok(await run("document.querySelector('#appchk').disabled"));
 w.destroy();console.log('PASS',width,'알림 열기·닫기, 건수 전송, 중복 방지, 알림에서 조사 바로 열기, 업데이트 재시도·설치');
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 for(const width of [320,390,1366])await examine(width);
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
