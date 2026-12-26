'use strict';
// 브라우저 복귀는 루프백, Google 응답은 고정 예시만 사용한다. 실제 인증 페이지는 열지 않는다.
const {app,BrowserWindow}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')([]);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wd-login-errors-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const version=require('../package.json').version;
app.getVersion=()=>version;
const email='example@school.example';
fs.writeFileSync(path.join(profile,'school-login.json'),JSON.stringify({
 schoolId:'demo',domain:'school.example',clientId:'sample.apps.googleusercontent.com',members:[{email,role:'admin'}]
}));
const mod=require('../app/school-login.cjs'),create=mod.createLogin;
const marker='DO_NOT_DISPLAY',loopback=global.fetch;
let sample,requests=0;
global.fetch=async(url,opts)=>{
 if(url!=='https://oauth2.googleapis.com/token'||opts.redirect!=='error')throw Error('blocked');
 requests++;
 return new Response(JSON.stringify({error:sample[1],error_description:sample[2]+' '+marker}),{status:400});
};
mod.createLogin=opts=>{
 const login=create({...opts,storage:{isEncryptionAvailable:()=>true,encryptString:v=>Buffer.from(v),decryptString:b=>b.toString()},openExternal:async url=>{
 const q=new URL(url).searchParams,back=new URL(q.get('redirect_uri'));
 if(back.hostname!=='127.0.0.1'||q.get('scope')!=='openid email')throw Error('blocked');
 back.searchParams.set('code',marker);back.searchParams.set('state',q.get('state'));
 await loopback(back);
}});
 return {...login,signIn:async(...args)=>{
  if(sample?.[0]==='S04'||sample?.[0]==='S07')throw Error(sample[1]);
  return login.signIn(...args)
 }};
};
require('../app/main.cjs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function check(){
 let w;
 for(let i=0;i<100;i++){
  await wait(100);w=BrowserWindow.getAllWindows()[0];
  if(w&&!w.webContents.isLoading()&&await w.webContents.executeJavaScript("document.querySelector('.lgnote')?.innerText.includes('v"+version+"')"))break;
 }
 const run=code=>w.webContents.executeJavaScript(code);
 w.setMinimumSize(280,400);
 for(const width of [1366,390,320]){
  w.setContentSize(width,width===1366?768:680);
  await wait(200);
  w.webContents.send('update:state',{phase:'downloading',version:'0.2.0',percent:42,total:100*1048576,transferred:42*1048576});
  await wait(200);
  assert.ok(await run("document.querySelector('#upStrip progress').value===42 && document.querySelector('#upStrip').innerText.includes('42%') && document.querySelector('#upStrip').scrollWidth<=document.querySelector('#upStrip').clientWidth"));
  fs.writeFileSync(path.join(out,width+'-updating.png'),(await w.webContents.capturePage()).toPNG());
  w.webContents.send('update:state',{phase:'current'});
  for(sample of [['G02','invalid_request','client_secret is missing.'],['G03','invalid_client',''],['S05','admin_policy_enforced',''],['S04','denied'],['S07','serverAuth']]){
   const before=requests;
   await run("document.querySelector('#lgbtn').click()");
   let message;
   for(let i=0;i<70;i++){
    await wait(60);
    message=await run("document.querySelector('#lgstatus').textContent");
    if(message.startsWith(sample[0]))break;
   }
   assert.equal(requests,before+(sample.length===2?0:1));
   assert.equal(message.slice(0,3),sample[0]);
   assert.equal(await run("document.querySelector('#lgsetup').offsetWidth>0"),sample[0]==='G02');
   assert.ok(!message.includes(marker)&&!message.includes(email));
   const result=await run(`(()=>{
    const p=document.querySelector('#loginx'),s=p.querySelector('#lgstatus'),b=p.querySelector('#lgbtn');
    const r=b.getBoundingClientRect(),d=s.getBoundingClientRect();
    return [innerWidth,p.scrollWidth-p.clientWidth,p.scrollHeight-p.clientHeight,d.top-r.bottom,r.height,
        s.scrollWidth-s.clientWidth,!b.disabled&&b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
        p.querySelector('.lgnote').textContent.includes('v'+${JSON.stringify(version)}),localStorage.length]
   })()`);
   const [actual,x,y,gap,height,clip,visible,tag,saved]=result;
   assert.ok(actual===width&&x<=1&&y<=1&&gap>=0&&height>=44&&clip<=1&&visible&&tag&&!saved,JSON.stringify(result));
   await wait(340);
   fs.writeFileSync(path.join(out,width+'-'+sample[0]+'.png'),(await w.webContents.capturePage()).toPNG());
   console.log('PASS',width,sample[0],JSON.stringify(result));
  }
 }
 sample=['G02','invalid_request','client_secret is missing.'];
 await run("document.querySelector('#lgbtn').click()");
 for(let i=0;i<80&&!(await run("document.querySelector('#lgsetup').offsetWidth>0"));i++)await wait(50);
 assert.ok(await run("document.querySelector('#lgsetup').offsetWidth>0"));
 const {dialog}=require('electron');
 const file=path.join(profile,'settings.json'),protectedFile=path.join(profile,'desktop-registration.bin');
 const choose=async()=>{
  await run("document.querySelector('#lgsetup').click()");
  for(let i=0;i<100;i++){
   if(await run("!document.querySelector('#lgsetup').disabled"))return;
   await wait(30);
  }
  throw Error('파일 선택 종료 대기');
 };
 const fixture={installed:{client_id:'sample.apps.googleusercontent.com',client_secret:marker}};
 fs.writeFileSync(file,JSON.stringify(fixture));
 dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});
 dialog.showMessageBox=async()=>({response:0});
 await choose();assert.ok(!fs.existsSync(protectedFile));
 let confirms=0;
 dialog.showMessageBox=async()=>{confirms++;return {response:1}};
 fs.writeFileSync(file,JSON.stringify({web:fixture.installed}));
 await choose();assert.ok(!fs.existsSync(protectedFile));
 assert.equal(confirms,0);
 assert.ok(await run("document.querySelector('#lgstatus').textContent.startsWith('F04')"));
 fs.writeFileSync(file,JSON.stringify({members:[]}));
 await choose();
 assert.ok(await run("document.querySelector('#lgstatus').textContent.startsWith('F03')"));
 assert.equal(confirms,0);
 fs.writeFileSync(file,JSON.stringify(fixture));
 const before=requests;
 await choose();
 assert.ok(fs.existsSync(protectedFile));assert.equal(confirms,1);
 assert.equal(requests,before);
 assert.ok(await run("document.querySelector('#lgstatus').innerText.includes('적용했어요')"));
 assert.equal(await run("document.body.innerText.includes('"+marker+"')||localStorage.length>0"),false);
 console.log('PASS desktop settings · 취소, 다른 유형 거절, 등록, 화면 비노출');
 assert.ok(!fs.existsSync(path.join(profile,'school-session.bin')));
 app.exit(0);
}
app.whenReady().then(check).catch(e=>{console.error(e);app.exit(1)});
