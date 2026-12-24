'use strict';
const {app,BrowserWindow}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')([]);
const {launchWorkspace}=require('../app/sheet-workspace.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'original-test-'));
app.setPath('userData',root);app.setPath('sessionData',root);
const dir=process.env.WD_SHOTS||root;
fs.mkdirSync(dir,{recursive:true});
const id='fixtureOriginal0001',tabs=Array.from({length:15},(_,tab)=>({tab,name:tab===3?'협의 일정':tab===13?'다음 학년도 준비 회의 자료 목록 <예시>':'업무 '+tab}));
const data={account:'files@school.example',book:{id,name:'학교 업무 시트 · 예시',tabs},tab:3,
 folders:tabs.map(t=>({tab:t.tab,path:t.tab===13?'기획/공동 행사/준비':'담당 미정'}))};
async function check(width){
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:844,webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,partition:'w'+width}});
 const c=w.webContents,run=s=>c.executeJavaScript(s),requests=[];
 c.session.webRequest.onBeforeRequest({urls:['https://*/*']},(d,cb)=>{
  if(d.resourceType==='subFrame')requests.push(new URL(d.url));
  cb({cancel:true});
 });
 let loaded;
 const ac=new AbortController();
 await launchWorkspace(data,{signal:ac.signal,active:()=>true,refreshFor:120000,revalidate:async()=>true,openExternal:u=>{loaded=w.loadURL(u)}});
 await loaded;
 assert.equal(await run('innerWidth'),width);
 const sidebar='document.getElementById("nav")';
 assert.equal(await run(sidebar+'.hidden'),width<900);
 if(width<900)await run('document.getElementById("toggle").click()');
 const testLayout=async()=>{
  const problems=await run('('+function(){
   const nav=document.getElementById('nav'),frame=document.querySelector('iframe'),head=document.querySelector('header');
   const issues=[];
   if(document.documentElement.scrollWidth>innerWidth+1||head.scrollWidth>innerWidth+1)issues.push('가로 넘침');
   if(nav.scrollWidth>nav.clientWidth+1||frame.offsetHeight<640)issues.push('목록·원본 너비');
   if(innerWidth>=900&&nav.getBoundingClientRect().right>frame.getBoundingClientRect().left+1)issues.push('겹침');
   for(const el of document.querySelectorAll('nav a,button,summary,header a'))if(el.offsetWidth&&el.scrollWidth>el.clientWidth+1)issues.push('잘림');
   return issues;
  }.toString()+')()');
  assert.deepEqual(problems,[]);
 };
 await testLayout();
 assert.equal(await run('document.querySelectorAll("details details details > a").length'),1);
 await run('document.querySelector("details").open=false');
 await run("const field=document.getElementById('find');field.value='기획 회의';field.dispatchEvent(new Event('input'));true");
 assert.equal(await run('document.querySelectorAll("nav a:not([hidden])").length'),1);
 await testLayout();
 await run("field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}));true");
 assert.equal(await run('document.getElementById("direct").href.endsWith("#gid=3")'),true);
 await run('document.querySelector("nav a:not([hidden])").click();true');
 for(let i=0;i<40&&requests.length<2;i++)await new Promise(r=>setTimeout(r,25));
 assert.equal(requests[0].searchParams.get('gid'),'3');
 assert.equal(requests.at(-1).searchParams.get('gid'),'13');
 assert.ok(requests.every(u=>u.origin==='https://docs.google.com'&&u.pathname==='/spreadsheets/d/'+id+'/edit'));
 assert.equal(await run('document.getElementById("direct").href.endsWith("#gid=13")'),true);
 assert.equal(await run(sidebar+'.hidden'),width<900);
 const count=requests.length;
 await run("document.getElementById('zoom').click();true");
 assert.ok(await run("document.getElementById('nav').hidden&&document.getElementById('zoom').innerText==='축소'"));
 assert.ok(await run("document.querySelector('iframe').offsetWidth===innerWidth&&document.querySelector('iframe').offsetHeight===innerHeight"));
 assert.equal(await run("document.getElementById('find').value"),'기획 회의');
 await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));true");
 assert.equal(await run(sidebar+'.hidden'),width<900);
 assert.equal(requests.length,count);
 assert.equal(await run("document.getElementById('zoom').innerText"),'확대');
 await run("field.value='';field.dispatchEvent(new Event('input'));true");
 assert.equal(await run('document.querySelector("details").open'),false);
 assert.ok((await run('document.getElementById("picked").textContent')).includes('다음 학년도'));
 assert.equal(await run('location.hash'),'#gid=13');
 await new Promise(resolve=>{c.once('did-finish-load',resolve);c.reload()});
 assert.ok((await run('document.querySelector("[aria-current]").textContent')).includes('다음 학년도'));
 assert.ok(await run('document.querySelector("iframe").src.endsWith("#gid=13")'));
 ac.abort();w.destroy();console.log('PASS original shell',width);
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 for(const width of [1366,390,320])await check(width);
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
