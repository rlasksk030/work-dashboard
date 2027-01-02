'use strict';
// ./node_modules/.bin/electron tests/electron-quit.cjs
// 켜자마자 꺼도 비정상으로 끝나지 않는지 본다. 켜지면 다른 저장 공간의 자료를 뒤에서 찾는데, 그 도중에 끄면
// 창을 열다 만 것을 ‘못 열었다’로 보고 다시 열려다 프로그램이 죽은 적이 있다.
// 일회용 프로필과 합성 로그인, 가상 자료만 사용합니다. 배포 파일에는 포함되지 않습니다.
const {app,BrowserWindow}=require('electron');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
if(process.env.WD_QUIT===undefined){
  // 끄는 때를 조금씩 달리해 여러 번 켠다. 한 번에 셋씩만 띄운다.
  const {spawn}=require('node:child_process'),times=[0,2,5,10,20,35,60,100,180];
  const once=(ms,i)=>new Promise(done=>{
    const env={...process.env,WD_QUIT:String(ms),WD_HOW:i%2?'close':'exit'},p=spawn(process.execPath,[__filename],{env,stdio:['ignore','pipe','pipe']});let out='';
    p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>out+=d);
    const late=setTimeout(()=>{out+='\n끝나지 않음';p.kill('SIGKILL')},60000);
    p.on('exit',(code,signal)=>{clearTimeout(late);done({ms,code,signal,asked:out.includes('ASKED'),out})});
  });
  app.whenReady().then(async()=>{
    const got=[];for(let i=0;i<times.length;i+=3)got.push(...await Promise.all(times.slice(i,i+3).map(once)));
    for(const r of got)if(r.code!==0||r.signal||!r.asked)console.error(r.ms+'ms 뒤에 끔: 코드 '+r.code+' 신호 '+r.signal+'\n'+r.out.slice(-600));
    assert.ok(got.every(r=>r.asked),'자료를 찾는 도중에 껐다');
    assert.deepEqual(got.map(r=>[r.ms,r.code,r.signal]),times.map(ms=>[ms,0,null]));
    console.log('PASS 자료를 찾는 도중에 꺼도 정상으로 끝남 ('+times.length+'번)');
  }).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)});
}else{
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wd-quit-'));
  app.setPath('userData',profile);app.setPath('sessionData',profile);
  app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
  fs.writeFileSync(path.join(profile,'school-login.json'),JSON.stringify({schoolId:'test',domain:'school.example',clientId:'test.apps.googleusercontent.com',members:[{email:'demo0@school.example',role:'teacher'}]}));
  const mod=require('../app/school-login.cjs'),create=mod.createLogin,fileStore=mod.privateFile;
  const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
  mod.privateFile=file=>fileStore(file,storage);
  mod.createLogin=options=>create({...options,storage,
    openExternal:async url=>{const q=new URL(url).searchParams;await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=demo')},
    request:async()=>({id_token:'demo',refresh_token:'demo'}),
    validate:async()=>({email:'demo0@school.example',hd:'school.example',email_verified:true,sub:'demo0',exp:Math.floor(Date.now()/1000)+3600})});
  // 자료를 찾으려고 숨은 창을 여는 바로 그때부터 잰다.
  const shelf=require('../app/carry.cjs'),makeShelf=shelf.create;let asked;const begun=new Promise(r=>{asked=r});
  shelf.create=o=>makeShelf({...o,open:(p,again)=>{const job=o.open(p,again);asked();return job}});
  require('../app/main.cjs');
  // 화면이 막 바뀌는 순간에 물으면 답이 끝내 오지 않는다. 2초 안에 답이 없으면 다시 묻는다.
  const run=(w,code)=>Promise.race([w.webContents.executeJavaScript(code),wait(2000).then(()=>{throw Error('답이 없음')})]);
  const view=async(mode,old)=>{for(let i=0;i<500;i++){
    const w=BrowserWindow.getAllWindows().find(x=>x!==old);
    if(w&&!w.webContents.isLoading()&&await run(w,'window.dashApp?.account?.mode').catch(()=>'')===mode)return w;
    await wait(40)
  }throw Error('창이 뜨지 않음 '+mode)};
  app.whenReady().then(async()=>{
    const gate=await view('gate'),press='(()=>{const b=document.getElementById("lgbtn");if(b.hidden||b.disabled)return false;b.click();return true})()';
    for(let i=0;i<200&&!await run(gate,press).catch(()=>false);i++)await wait(40);
    await view('school',gate);await begun;await wait(Number(process.env.WD_QUIT));
    console.log('ASKED');
    // 반은 바로 끝내고, 반은 선생님이 끄듯 창을 닫고 끝낸다.
    if(process.env.WD_HOW==='close'){app.quit();return}
    app.exit(0)
  }).catch(e=>{console.error(e);app.exit(1)});
}
