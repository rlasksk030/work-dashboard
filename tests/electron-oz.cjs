'use strict';
// 실제 바탕화면, OZ 창, 학교 서버를 사용하지 않는다. 영상은 가상 캔버스로 만든다.
const {exercise}=require('./electron-teacher.cjs');
const assert=require('node:assert/strict');
const {ipcMain}=require('electron');
let reads=0,mode,release;
ipcMain.handle('dash:read-budget',async(_,pixels,w,h)=>{
 reads++;
 assert.equal(w,800);assert.equal(h,600);assert.equal(pixels.length,w*h);
 assert.equal(pixels[0],255);
 if(mode==='wait')await new Promise(r=>release=r);
 return mode==='blank'?null:{fields:{kind:'품의',date:'2026-03-04',amt:45600,title:'가상 품의',bizNames:[]}}
});
exercise('oz',async({js,c,load,wait,until,click,goto,gate,shot})=>{
 gate.windows=true;
 await load();await wait(400);
 await js('document.getElementById("intro")?.close();window.confirm=()=>true;true');
 await goto('data-budget');
 assert.equal(await js('document.getElementById("ozRead").offsetWidth>0'),true);
 assert.equal(await js("window.dashApp.openOZ(new File(['x'],'fake.ozd'))"),'invalid');
 // 브라우저가 실제로 전달하는 파일과 창 선택 요청을 검사한다. 뷰어 실행과 영상 허용은 하지 않는다.
 const fs=require('node:fs'),path=require('node:path');
 const file=path.join(require('electron').app.getPath('userData'),'synthetic.ozd');
 fs.writeFileSync(file,'OZP\x03'+'0'.repeat(64));
 let received;
 ipcMain.handle('dash:open-oz',(_,p)=>{received=p;return 'cancel'});
 c.debugger.attach();
 try{
  const {root}=await c.debugger.sendCommand('DOM.getDocument');
  const {nodeId}=await c.debugger.sendCommand('DOM.querySelector',{nodeId:root.nodeId,selector:'#spfile'});
  await c.debugger.sendCommand('DOM.setFileInputFiles',{nodeId,files:[file]});
  await until('document.getElementById("spmsg").textContent.includes("취소했어요")');
  assert.equal(received,file)
 }finally{c.debugger.detach()}
 let request;
 c.session.setDisplayMediaRequestHandler((req,done)=>{
  request={main:req.frame===c.mainFrame,hash:new URL(req.frame.url).hash,gesture:req.userGesture,video:req.videoRequested,audio:req.audioRequested};
  // Electron은 거절 응답에 영상이 없다는 예외를 던질 수 있다. 앱과 같은 방식으로 거절한다.
  try{done({})}catch(e){assert.match(e.message,/no video stream was provided/i)}
 });
 await c.executeJavaScript('document.getElementById("ozRead").click();true',true);
 await until('!document.getElementById("ozRead").disabled');
 assert.deepEqual(request,{main:true,hash:'#data-budget',gesture:true,video:true,audio:false});
 c.setBackgroundThrottling(false);
 await js('('+function(){
  window.streams=[];window.failCapture=false;
  navigator.mediaDevices.getDisplayMedia=async opts=>{
   if(window.failCapture||opts.audio!==false)throw Error();
   const can=document.createElement('canvas');can.width=600;can.height=440;
   const ctx=can.getContext('2d'),ready=performance.now()+350;
   function paint(){
    const loaded=performance.now()>=ready;ctx.fillStyle=loaded?'#ccc':'#000';ctx.fillRect(0,0,600,440);
    if(loaded){ctx.fillStyle='white';ctx.fillRect(100,50,400,300)}
   }
   paint();
   const stream=can.captureStream(15);
   const timer=setInterval(()=>{if(!stream.active)clearInterval(timer);else paint()},25);
   window.streams.push(stream);return stream
  }
 }.toString()+')();true');
 const draft=()=>js('document.querySelector("[data-sp=title]")?.value');
 const done=()=>until('!document.getElementById("ozRead").disabled');
 await click('#ozRead');await done();
 assert.equal(reads,1);assert.equal(await draft(),'가상 품의');
 assert.equal(await js('document.querySelector("[data-sp=date]").value'),'2026-03-04');
 assert.equal(await js('document.querySelector("[data-sp=amt]").value'),'45,600');
 assert.ok(await js('!streams[0].active && !!document.querySelector("#spimg canvas")'));
 await shot('oz','.row:has(>#ozRead)');
 mode='blank';await click('#ozRead');await done();
 assert.equal(reads,2);assert.equal(await draft(),'가상 품의');
 await js('window.failCapture=true');await click('#ozRead');await done();
 assert.equal(reads,2);assert.equal(await draft(),'가상 품의');
 await js('window.failCapture=false');mode='wait';await click('#ozRead');
 for(let i=0;i<70&&!release;i++)await wait(50);
 assert.ok(release);
 await js('(()=>{const t=document.querySelector("[data-sp=title]");t.value="직접 수정";t.dispatchEvent(new Event("input",{bubbles:true}))})();true');
 release();await done();release=null;assert.equal(await draft(),'직접 수정');
 await click('#spno');assert.equal(await js('!!document.querySelector("#spimg canvas")'),false);
 mode='wait';await js('window.failCapture=false');await click('#ozRead');
 for(let i=0;i<70&&!release;i++)await wait(50);
 assert.ok(release);assert.equal(await js('streams.every(s=>!s.active)'),true);
 await goto('home');release();await done();await goto('data-budget');
 assert.ok(!await draft());assert.equal(await js('!!document.querySelector("#spimg canvas")'),false);
 console.log('OZ preview, failure, cancel, stale result, tracks PASS');
},[1366]);
