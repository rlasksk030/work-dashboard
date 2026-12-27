'use strict';
// 일회용 Windows 검사기의 빈 사용자 환경에서 단일 실행 파일의 화면만 확인한다.
const assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
async function main(){
 assert.equal(process.platform,'win32');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.env.GITHUB_REPOSITORY,'rlasksk030/work-dashboard');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 const mode=process.argv[3];
 const port=Number(process.argv[2]);
 assert.ok(Number.isInteger(port)&&port>1024&&port<65536);
 let target;
 for(let i=0;i<40&&!target;i++){
   try{const r=await fetch('http://127.0.0.1:'+port+'/json/list',{redirect:'error',signal:AbortSignal.timeout(1200)});
   target=(await r.json()).find(t=>t.type==='page'&&t.url.startsWith('file:')&&t.url.split('#')[0].endsWith(mode==='official'?'/app/index.html':'/wizard/index.html'))}catch{}
   if(!target)await wait(500);
 }
 assert.ok(target,'창을 찾지 못했어요.');
 const url=new URL(target.webSocketDebuggerUrl);
 assert.equal(url.origin,'ws://127.0.0.1:'+port);
 const ws=new WebSocket(url);
 await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=()=>reject(Error('창 확인 실패'))});
 let i=0;
 const run=expression=>new Promise((resolve,reject)=>{
   const id=++i;
   ws.onmessage=msg=>{const o=JSON.parse(msg.data);if(o.id===id){
     if(o.result?.exceptionDetails||o.error)reject(Error('화면 읽기 실패'));
     else resolve(o.result.result.value)
   }};
   ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));
 });
 await wait(1200);
 if(mode==='official'){
  const status=await run("JSON.stringify([window.dashApp?.account.mode, document.querySelector('#lgbtn')?.offsetWidth>0, !!window.dashApp?.account.message])");
  console.log('WINDOW official',status);
  assert.deepEqual(JSON.parse(status).slice(0,2),['gate',true]);
  console.log('PASS official EXE + school login');
 }else if(mode==='existing'){
  const status=await run("document.querySelector('#status').textContent");
  console.log('WINDOW wizard',status);
  assert.match(status,/설치된 정식판 v.*이미 학교 설정/);
  assert.equal(await run("document.querySelector('#sfAuto').offsetWidth"),0);
  console.log('PASS portable EXE existing school protected');
 }else{
  console.log('WINDOW wizard',await run("document.querySelector('#status').textContent"));
  assert.equal(await run("document.querySelector('#sfAuto').offsetWidth>0"),true);
  assert.deepEqual(await run("[...document.querySelectorAll('#choices button')].filter(b=>b.offsetWidth).map(b=>b.id)"),['sfAuto','teacher']);
  await run("document.querySelector('#teacher').click();true");
  assert.ok(await run("document.querySelector('#confirmTitle').textContent.includes('로그인 준비') && !document.querySelector('#joinCode').offsetWidth"));
  await run("document.querySelector('#back').click();document.querySelector('#more').open=true;document.querySelector('#readyPC').click();true");
  assert.ok(await run("document.querySelector('#joinCode').offsetWidth>0"));
  await run("document.querySelector('#back').click();true");
  console.log('PASS portable EXE roles and teacher invitation');
  await run("document.querySelector('#sfAuto').click();true");
  await wait(400);
  assert.equal(await run("document.querySelector('#sfAuth').offsetWidth>0 && !document.querySelector('#sfReady').checked"),true);
  assert.ok(await run("!document.querySelector('#prepared,#skipGoogle') && !document.querySelector('#people').innerText.includes('파일') && document.querySelector('#next').innerText==='다음 · Google 설정'"));
  console.log('PASS portable EXE + school wizard first screen + 2FA + no advance download prompt');
 }
 ws.close();
}
const timer=setTimeout(()=>process.exit(2),44000);
main().then(()=>{clearTimeout(timer);process.exit(0)},err=>{console.error(err.message);process.exit(1)});
