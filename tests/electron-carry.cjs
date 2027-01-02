'use strict';
// ./node_modules/.bin/electron tests/electron-carry.cjs
// 로그인 전에 이 PC에 넣어 둔 자료를 학교 로그인 뒤 가져오는 흐름을 확인합니다.
// 일회용 프로필과 합성 로그인, 가상 자료만 사용합니다. 배포 파일에는 포함되지 않습니다.
const {app, BrowserWindow, WebContentsView} = require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')([]);
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'wd-carry-'));
app.setPath('userData',profile);
app.setPath('sessionData',profile);
app.on('session-created', session=>session.webRequest.onBeforeRequest(
  {urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const members=['teacher','admin'].map((role,i)=>({email:'demo'+i+'@school.example',role}));
fs.writeFileSync(path.join(profile,'school-login.json'),JSON.stringify({schoolId:'test',domain:'school.example',clientId:'test.apps.googleusercontent.com',members}));
const mod=require('../app/school-login.cjs');
const create=mod.createLogin, fileStore=mod.privateFile;
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
mod.privateFile=file=>fileStore(file,storage);
mod.createLogin=options=>create({...options,storage,
  openExternal:async url=>{const q=new URL(url).searchParams;await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=demo')},
  request:async()=>({id_token:'demo',refresh_token:'demo'}),
  validate:async()=>({email:members[0].email,hd:'school.example',email_verified:true,sub:'demo0',exp:Math.floor(Date.now()/1000)+3600})});
const errors=[];
app.on('browser-window-created',(_,w)=>w.webContents.on('console-message',d=>{
  if(d.level==='error'&&!d.message.includes('ERR_BLOCKED_BY_CLIENT'))errors.push(d.message.slice(0,160))}));
// 다른 공간을 여는 일이 느리거나(slow 밀리초) 시간 안에 끝나지 않는(stall) PC를 흉내 낸다.
const shelf=require('../app/carry.cjs'),makeShelf=shelf.create;let stall=false,slow=0;
shelf.create=o=>makeShelf({...o,open:async(p,again)=>{if(slow)await new Promise(r=>setTimeout(r,slow));if(stall)throw Error('timeout');return o.open(p,again)}});
require('../app/main.cjs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const run=(w,code)=>w.webContents.executeJavaScript(code).catch(e=>{throw Error(e.message.slice(0,60)+' ← '+code.slice(0,160))});
async function until(read,what){for(let i=0;i<500;i++){const r=await read();if(r)return r;await wait(60)}throw Error('기다리기 실패 '+what)}
async function view(mode,previous){
  return until(async()=>{
    const w=BrowserWindow.getAllWindows().find(x=>x!==previous);
    if(!w||w.webContents.isLoading())return;
    if(await run(w,'window.dashApp?.account?.mode')===mode)return w;
  },mode);
}
// 검사용: 다른 저장 공간에 자료를 넣어 두거나 읽는다. 프로그램이 쓰는 것과 같은 빈 쪽을 연다.
async function space(partition,code){
  const v=new WebContentsView({webPreferences:{...(partition?{partition}:{}),contextIsolation:true,sandbox:true}});
  try{await v.webContents.loadFile(path.join(__dirname,'..','app','blank.html'));return await v.webContents.executeJavaScript(code)}
  catch(e){throw Error('다른 공간 '+(partition||'기본')+': '+e.message.slice(0,80)+' ← '+code.slice(0,80))}
  finally{v.webContents.close()}
}
const put=(partition,values)=>space(partition,'for(const [k,v] of Object.entries('+JSON.stringify(values)+'))localStorage.setItem(k,v);true');
const bar=w=>run(w,'(()=>{const b=document.getElementById("carryBar");return b.hidden?"":b.textContent})()');
const click=(w,id)=>run(w,'document.getElementById('+JSON.stringify(id)+').click();true');
const now=new Date(),day=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
// 화면의 자료는 바깥에서 바로 볼 수 없어, 저장된 것을 읽어 확인한다.
const NOW="(JSON.parse(localStorage.getItem(localStorage.getItem('work-dash-space-v1')==='live'?'work-dash-live-v1':'work-dash-v2'))||{events:[],memos:[],spends:[]})";
const has=(w,title)=>run(w,NOW+'.events.some(e=>e.title==='+JSON.stringify(title)+')');

async function main(){
  const gate=await view('gate');
  await until(()=>run(gate,'!document.getElementById("lgbtn").hidden&&!document.getElementById("lgbtn").disabled'),'로그인 단추');
  // 로그인하기 전에 이 PC(기본 공간)에 넣어 둔 일정이 있다.
  await put('',{'work-dash-v2':JSON.stringify({events:[{id:'fx-ev0',cal:'me',date:day,time:'',title:'fixture-켜기 전 일정',kind:'일정',sec:'업무',done:false}],sheets:[]})});
  await run(gate,'document.getElementById("lgbtn").click();true');
  const w=await view('school',gate);
  if(await run(w,'document.getElementById("intro").open'))await click(w,'introOK');
  assert.equal(await run(w,'document.getElementById("carryBlock").hidden'),false);
  await until(()=>bar(w),'로그인하면 알아서 물어봄');
  assert.match(await bar(w),/로그인 없이 넣어 둔 자료.*일정 1개/s);
  assert.equal(await has(w,'fixture-켜기 전 일정'),false,'고르기 전에는 넣지 않는다');
  await click(w,'carryNo');
  assert.equal(await bar(w),'');
  assert.ok(await run(w,'localStorage.getItem("wd-carry-seen")'),'가져오지 않기로 한 것을 기억한다');
  assert.equal(await has(w,'fixture-켜기 전 일정'),false);
  await click(w,'carryFind');await until(()=>bar(w),'직접 찾으면 다시 안내');
  await click(w,'carryNo');
  console.log('PASS 로그인하면 알아서 묻고, 가져오지 않기를 기억하고, 직접 찾으면 다시 안내');

  // 로그인 없이 쓰던 기본 공간: 처음 깔린 예시에 직접 넣은 일정·메모·지출을 더해 둔다.
  const local=await run(w,`(()=>{try{const d=sample();
    d.events.push({id:'fx-ev1',cal:'me',date:'${day}',time:'',title:'fixture-로그인 전 일정',kind:'일정',sec:'업무',done:false});
    d.memos.push({...d.memos[0],id:'fx-memo1',text:'fixture-로그인 전 메모'});
    d.spends.push({...d.spends[0],id:'fx-sp1',title:'fixture-로그인 전 지출',amt:12300});
    d.locks=[{id:'fx-lock',name:'fixture-잠금',pw:'fixture-secret'}];
    return JSON.stringify(d)}catch(e){return 'ERR '+e.stack}})()`);
  assert.equal(local.startsWith('ERR'),false,local);
  await put('',{'work-dash-v2':local});
  await click(w,'carryFind');
  await until(()=>bar(w),'가져오기 안내');
  const offer=await bar(w);
  assert.match(offer,/로그인 없이 넣어 둔 자료/);
  assert.match(offer,/일정 1개 · 메모 1개 · 예산 쓴 내역 1개/,'예시는 빼고 직접 넣은 것만: '+offer);
  assert.equal(await has(w,'fixture-로그인 전 일정'),false,'고르기 전에는 넣지 않는다');
  await click(w,'carryYes');
  await until(()=>has(w,'fixture-로그인 전 일정'),'가져오기');
  assert.equal(await run(w,'(()=>{const d='+NOW+';return d.memos.some(m=>m.text==="fixture-로그인 전 메모")&&d.spends.some(s=>s.title==="fixture-로그인 전 지출"&&s.amt===12300)})()'),true);
  assert.equal(await run(w,'JSON.stringify('+NOW+').includes("fixture-secret")'),false,'잠금 정보는 옮기지 않는다');
  assert.match(await bar(w),/가져왔어요/);
  assert.equal(await space('','localStorage.getItem("work-dash-v2")'),local,'원래 자료는 그대로');
  console.log('PASS 로그인 전 자료 가져오기(예시·잠금 정보 제외, 원본 그대로)');

  await click(w,'carryBack');
  await until(async()=>!(await has(w,'fixture-로그인 전 일정')),'되돌리기');
  await click(w,'carryClose');
  await click(w,'carryFind');await until(()=>bar(w),'다시 안내');
  await click(w,'carryNo');
  assert.equal(await bar(w),'');
  await click(w,'carryFind');await until(()=>bar(w),'직접 찾으면 다시 안내');
  await click(w,'carryYes');await until(()=>has(w,'fixture-로그인 전 일정'),'다시 가져오기');
  await click(w,'carryClose');
  await click(w,'carryFind');
  await until(()=>run(w,'document.getElementById("bmsg").textContent.includes("가져올 새 자료가 없어요")'),'두 번 넣지 않음');
  assert.equal(await run(w,NOW+'.events.filter(e=>e.id==="fx-ev1").length'),1);
  console.log('PASS 되돌리기, 두 번 넣지 않기');

  // PC가 바빠 못 연 것을 ‘없어요’라고 하지 않는다. 찾는 중에 또 눌러도 빈손으로 끝나지 않는다(WD-113 carry).
  const said=()=>run(w,'document.getElementById("bmsg").textContent');
  stall=true;await click(w,'carryFind');await until(async()=>/다른 공간을 열지 못했어요/.test(await said()),'못 열었다는 안내');assert.doesNotMatch(await said(),/가져올 새 자료가 없어요/);assert.equal(await bar(w),'');
  stall=false;await put('',{'work-dash-v2':local.replace(/fx-ev1/g,'fx-ev7').replace('로그인 전 일정','바쁠 때 일정')});
  slow=500;await click(w,'carryFind');await wait(120);await click(w,'carryFind');await until(()=>bar(w),'찾는 중에 또 눌러도 안내');slow=0;await wait(600);
  assert.match(await said(),/가져올 자료를 찾았어요/);await click(w,'carryNo');await put('',{'work-dash-v2':local});
  console.log('PASS 다른 공간을 못 열면 그렇게 알리고, 찾는 중에 또 눌러도 같은 결과를 보임');
  // 들어 있는 자료가 상했으면 ‘없어요’라고 하지 않고, 원래 자료도 건드리지 않는다(WD-114 5번).
  await put('',{'work-dash-v2':'{"events":[{"id":'});await click(w,'carryFind');await until(async()=>/내용이 상해 읽지 못했어요/.test(await said()),'상한 자료 안내');
  assert.doesNotMatch(await said(),/가져올 새 자료가 없어요/);assert.equal(await bar(w),'');assert.equal(await space('','localStorage.getItem("work-dash-v2")'),'{"events":[{"id":');
  await put('',{'work-dash-v2':local});
  console.log('PASS 상한 자료는 없다고 하지 않고 그대로 둠');

  // 역할이 바뀌기 전의 공간(같은 계정)은 찾고, 남의 공간은 열지 않는다.
  const config=JSON.parse(fs.readFileSync(path.join(profile,'school-login.json'),'utf8'));
  const mine=mod.authorize(mod.policy(config),{email:members[0].email,hd:'school.example',email_verified:true,sub:'demo0'}).partition;
  assert.match(mine,/^persist:school-.+-teacher$/);
  assert.equal(path.basename(w.webContents.session.storagePath),mine.slice('persist:'.length).toLowerCase(),'폴더 이름은 소문자');
  const text=await run(w,`(()=>{const d=${NOW};
    d.events=[{id:'fx-ev2',cal:'me',date:'${day}',time:'',title:'fixture-관리자 때 일정',kind:'일정',sec:'업무',done:false}];
    d.memos=[];d.spends=[];return JSON.stringify(d)})()`);
  await put(mine.replace(/-teacher$/,'-admin'),{'work-dash-space-v1':'live','work-dash-live-v1':text});
  await put('persist:school-'+'Z'.repeat(43)+'-teacher',{'work-dash-space-v1':'live','work-dash-live-v1':text.replace('fx-ev2','fx-ev3').replace('관리자 때','남의')});
  await click(w,'carryFind');await until(()=>bar(w),'역할 바뀌기 전 자료');
  assert.match(await bar(w),/역할이 바뀌기 전에 넣어 둔 자료/);
  assert.match(await bar(w),/일정 1개/);
  await click(w,'carryYes');await until(()=>has(w,'fixture-관리자 때 일정'),'역할 바뀌기 전 자료 가져오기');
  assert.equal(await has(w,'fixture-남의 일정'),false);
  console.log('PASS 역할이 바뀌기 전 공간은 가져오고 남의 공간은 열지 않음');

  if(process.env.WD_SHOTS){
    fs.mkdirSync(process.env.WD_SHOTS,{recursive:true});
    await click(w,'carryClose');await put('',{'work-dash-v2':local.replace(/fx-ev1/g,'fx-ev9').replace('로그인 전 일정','학부모 상담 준비')});
    await run(w,'location.hash="home";true');await click(w,'carryFind');await until(()=>bar(w),'그림용 안내');await wait(300);
    fs.writeFileSync(path.join(process.env.WD_SHOTS,'carry.png'),(await w.webContents.capturePage()).toPNG());
  }
  assert.deepEqual(errors,[]);
  console.log('PASS carry');
}
app.whenReady().then(main).then(()=>app.exit(0),err=>{console.error(err);app.exit(1)});
