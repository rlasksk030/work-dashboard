'use strict';
// 임시 프로필, 가상 Google 응답, 외부 통신을 막은 실제 Electron 창만 사용합니다.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-recover-'));
app.setPath('userData',root);app.setPath('sessionData',root);
const errors=[];
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
app.on('browser-window-created',(_,w)=>w.webContents.on('console-message',d=>{
 if(d.level==='error'&&!d.message.includes('ERR_BLOCKED_BY_CLIENT'))errors.push(d.message.slice(0,120));
}));
const configFile=path.join(root,'school-login.json');
const config={schoolId:'demo',clientId:'test.apps.googleusercontent.com',domain:'school.example',
 members:['first','other','lead'].map(n=>({email:n+'@school.example',role:n==='lead'?'admin':'teacher'}))};
fs.writeFileSync(configFile,JSON.stringify(config));
const lib=require('../app/school-login.cjs'),create=lib.createLogin,store=lib.privateFile;
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
lib.privateFile=f=>store(f,storage);
let who=0,offline=false,attempts=0,period=3600000,denied=false;
function make(options){
 const auth=create({...options,storage,openExternal:async url=>{
  const q=new URL(url).searchParams;
  await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=fixture');
 },request:async()=>{
  attempts++;
  if(denied)throw Error('denied');
  if(offline)throw Error('offline');
  return {id_token:'fixture',refresh_token:'fixture'};
 },validate:async()=>({email:config.members[who].email,sub:'who'+who,hd:config.domain,email_verified:true,exp:Math.floor(Date.now()/1000)+3600})});
 return {...auth,async signIn(...args){
  const u=await auth.signIn(...args);
  if(u)u.expires=Date.now()+period;
  return u;
 }};
}
lib.createLogin=make;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const js=(w,s)=>w.webContents.executeJavaScript(s);
const click=(w,id)=>js(w,'document.getElementById('+JSON.stringify(id)+').click();true');
async function until(fn,label){
 for(let i=0;i<180;i++){const ok=await fn();if(ok)return ok;await wait(60)}
 throw Error(label+' '+errors.join(' '));
}
function windowFor(mode,prev){
 return until(async()=>{
  const w=BrowserWindow.getAllWindows().find(x=>x!==prev);
  if(w&&!w.webContents.isLoading()&&await js(w,'window.dashApp?.account.mode')===mode)return w;
 },mode);
}
async function run(){
 const auth=make({configFile,userData:root});
 const person=await auth.signIn(false,new AbortController().signal);
 assert.equal(auth.offline(),null);
 auth.remember(person);assert.equal(auth.offline().partition,person.partition);
 fs.writeFileSync(configFile,JSON.stringify({...config,schoolId:'another'}));
 assert.equal(auth.offline(),null);fs.writeFileSync(configFile,JSON.stringify(config));
 offline=true;
 require('../app/main.cjs');
 const gate=await windowFor('gate');
 await until(()=>js(gate,'!document.getElementById("lgread").hidden'),'offline choice');
 await click(gate,'lgread');const reader=await windowFor('offline',gate);
 const seed={ui:{emptyStart:1},events:[{id:'e1',cal:'me',kind:'일정',title:'자료 준비',date:'2099-01-07',time:'14:00'},{id:'e2',cal:'school',kind:'일정',title:'서버 전용',date:'2099-01-07',external:true}],memos:['메모 비공개']};
 await js(reader,'localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(seed))+');true');
 await reader.loadFile(path.resolve('app/index.html'));
 const page=await js(reader,'document.body.innerText');assert.match(page,/자료 준비/);
 assert.match(page,/오프라인 · 읽기 전용 · \d+분 남음/);
 assert.doesNotMatch(page,/서버 전용|메모 비공개/);
 assert.equal(await js(reader,'window.dashApp.team("sync").then(x=>x.error)'),'disabled');
 assert.equal(await js(reader,'window.dashApp.sheets("status").then(x=>x.error)'),'account');
 assert.equal(await js(reader,'window.dashApp.lock("list").then(x=>!!x.error)'),true);
 assert.equal(await js(reader,'JSON.parse(localStorage.getItem("work-dash-v2")).events.length'),2);
 if(process.env.WD_SHOTS){fs.mkdirSync(process.env.WD_SHOTS,{recursive:true});fs.writeFileSync(path.join(process.env.WD_SHOTS,'offline.png'),(await reader.webContents.capturePage()).toPNG())}
 console.log('PASS 명단 확인 전·설정 변경 차단, 오프라인 일정만 읽기, 공동 업무·시트·잠금 차단');
 offline=false;period=62100;
 await js(reader,'document.querySelector(".lgcard button").click();true');
 const live=await windowFor('school',reader);
 if(await js(live,'document.getElementById("intro").open'))await click(live,'introOK');
 await js(live,'location.hash="sched-cal";true');await wait(280);
 const fill='document.getElementById("memoin").value="작성 메모";document.getElementById("nt").value="작성 일정";document.getElementById("drop").value="작성 쪽지";document.getElementById("ckt").value="준비물";document.getElementById("cki").value="자료 준비";document.getElementById("pt").value="참여 여부";document.getElementById("trnewbtn").click();document.getElementById("trn").value="가상 연수";true';
 const forms='["ckt","cki","pt","trn"].map(id=>document.getElementById(id).value)';
 const check='["memoin","nt","drop"].map(id=>document.getElementById(id).value)';
 await js(live,fill);await click(live,'newbtn');
 await js(live,'document.getElementById("mft").value="준비 회의";document.getElementById("mfp").value="도서관";true');
 const before=attempts;
 offline=true;
 await until(()=>attempts>before,'first attempt');
 await wait(120);assert.equal(live.isDestroyed(),false);
 offline=false;period=4600;
 await until(()=>attempts>before+1,'retry');await wait(120);
 assert.deepEqual(await js(live,check),['작성 메모','작성 일정','작성 쪽지']);
 console.log('PASS 갱신 한 번 실패 후 같은 창과 입력 유지');
 offline=true;
 const locked=await windowFor('gate',live);
 await until(()=>js(locked,'!document.getElementById("lgbtn").hidden'),'expiry');
 assert.equal(auth.offline(),null);
 assert.equal(await js(locked,'window.dashApp.localAgenda()'),false);
 assert.equal(await js(locked,'window.dashApp.resumeInputs()'),null);
 offline=false;period=7800;await click(locked,'lgbtn');
 const back=await windowFor('school',locked);
 await until(()=>js(back,'document.getElementById("ckt")?.value==="준비물"'),'체크리스트 복구');
 assert.deepEqual(await js(back,forms),['준비물','자료 준비','참여 여부','가상 연수']);
 assert.deepEqual(await js(back,check),['작성 메모','작성 일정','작성 쪽지']);
 assert.deepEqual(await js(back,'["mft","mfp"].map(id=>document.getElementById(id)?.value)'),['준비 회의','도서관']);
 assert.equal(await js(back,'window.dashApp.resumeInputs()'),null);
 console.log('PASS 만료 때 일정 잠금, 같은 계정만 초안 한 번 복구');
 offline=true;
 const again=await windowFor('gate',back);who=1;period=62000;offline=false;
 await click(again,'lgbtn');
 const other=await windowFor('school',again);await until(()=>js(other,'!!document.getElementById("ckt")'),'다른 계정');
 assert.deepEqual(await js(other,forms),['','','','']);
 assert.deepEqual(await js(other,check),['','','']);
 assert.equal(await js(other,'!!document.querySelector("#mft")'),false);
 denied=true;
 const closed=await windowFor('gate',other);
 assert.equal(auth.offline(),null);assert.equal(await js(closed,'window.dashApp.localAgenda()'),false);
 assert.deepEqual(errors,[]);
 console.log('PASS 다른 계정에는 초안 없음, 승인 거절 즉시 잠금');
}
run().then(()=>app.exit(0),err=>{console.error(err);app.exit(1)});
