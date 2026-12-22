'use strict';
// 일회용 Windows 검사기의 빈 사용자 환경에서 단일 실행 파일의 화면만 확인한다.
const assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
async function main(){
 assert.equal(process.platform,'win32');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.env.GITHUB_REPOSITORY,'rlasksk030/work-dashboard');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 const port=Number(process.argv[2]);
 assert.ok(Number.isInteger(port)&&port>1024&&port<65536);
 let target;
 for(let i=0;i<40&&!target;i++){
   try{const r=await fetch('http://127.0.0.1:'+port+'/json/list',{redirect:'error',signal:AbortSignal.timeout(1200)});
   target=(await r.json()).find(t=>t.type==='page'&&t.url.startsWith('file:')&&t.url.split('#')[0].endsWith('/app/index.html'))}catch{}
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
 const inspect=()=>run(`(()=>{const a=window.dashApp?.account,b=document.getElementById('sfAuto'),w=document.getElementById('sfWizard');
 return JSON.stringify({ready:document.readyState,desktop:!!window.dashApp,mode:a?.mode,standalone:a?.standalone,setup:a?.setup,
  title:document.title,open:w?.open,button:!!b&&b.offsetWidth>0&&!b.disabled&&b.checkVisibility(),welcome:!!b&&b.textContent.includes('학교 자동 설치')})})()`);
 let state;
 for(let n=0;n<8;n++){
   state=JSON.parse(await inspect());
   if(state.button&&state.open)break;
   await wait(750);
 }
 console.log('WINDOW',JSON.stringify(state));
 assert.ok(state.standalone&&state.setup&&state.open&&state.button&&state.welcome,'자동 설치 첫 화면 확인 실패');
 await run("document.querySelector('#sfAuto').click();true");
 await wait(400);
 assert.equal(await run("document.querySelector('#sfAuth').offsetWidth>0 && !document.querySelector('#sfReady').checked"),true);
 console.log('PASS portable EXE + school wizard first screen + 2FA');
 ws.close();
}
const timer=setTimeout(()=>process.exit(2),44000);
main().then(()=>{clearTimeout(timer);process.exit(0)},err=>{console.error(err.message);process.exit(1)});
