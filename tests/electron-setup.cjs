'use strict';
const {app,BrowserWindow,ipcMain}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-install-')),out=process.env.WD_SHOTS||root;
app.setPath('userData',root);app.setPath('sessionData',root);fs.mkdirSync(out,{recursive:true});
app.on('window-all-closed',()=>{});
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
let state='empty',captured,link;
ipcMain.handle('setup:link',(_,k)=>{link=k});
ipcMain.handle('setup:run',async(e,mode,value)=>{
 if(mode==='status')return {state,version:state==='empty'?'':'0.1.48'};
 captured={mode,value};
 e.sender.send('setup:progress',{label:'정식판 받는 중',pct:63});
 return {ok:true,connected:mode!=='update',tokens:mode==='auto',state,version:'0.1.49'};
});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(width){
 const height=width===1366?768:844;
 const w=new BrowserWindow({show:false,width,height,useContentSize:true,frame:false,enableLargerThanScreen:true,
  webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,preload:path.resolve('wizard/preload.cjs')}});
 const c=w.webContents,js=s=>c.executeJavaScript(s),errors=[];
 c.on('console-message',d=>{if(d.level==='error')errors.push(d.message.slice(0,130))});
 async function load(type){
  state=type;await w.loadFile(path.resolve('wizard/index.html'));
  if(await js('innerWidth')!==width || await js('innerHeight')!==height){
   if(!c.debugger.isAttached())c.debugger.attach('1.3');
   await c.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
  }
  await js('document.fonts.ready.then(()=>true)');
  for(let i=0;i<20&&await js('document.getElementById("choices").hidden');i++)await wait(70);
  assert.deepEqual(errors,[]);
 }
 async function shot(name){
  await wait(120);
  const layout=await js('('+function(){
   const els=[...document.querySelectorAll('button,input,textarea,summary')].filter(el=>el.offsetWidth);
   const bad=[];
   for(const [i,el] of els.entries()){
    const a=el.getBoundingClientRect();
    if(a.left<0||a.right>innerWidth+1||el.tagName==='BUTTON'&&el.scrollWidth>el.clientWidth+1)bad.push(el.id);
    for(const other of els.slice(i+1)){
     if(el.closest('footer')!==other.closest('footer'))continue;
     const b=other.getBoundingClientRect();
     if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)bad.push(el.id+'/'+other.id);
    }
   }
   return [innerWidth,innerHeight,document.documentElement.scrollWidth-innerWidth,bad];
  }+')()');
  assert.deepEqual(layout,[width,height,0,[]],name+' '+JSON.stringify(layout));
  fs.writeFileSync(path.join(out,width+'-'+name+'.png'),(await c.capturePage()).resize({width}).toPNG());
 }
 async function click(key){
  assert.ok(await js("document.querySelector('#"+key+"').offsetWidth>0"),key);
  await js("document.querySelector('#"+key+"').click();true");await wait(50);
 }
 await load('empty');await shot('start');await click('sfAuto');await shot('auth');
 await js("document.querySelector('[data-link=two]').click();true");await wait(50);assert.equal(link,'two');
 await click('next');assert.equal(await js("document.querySelector('#sfAuth').hidden"),false);
 await click('sfReady');await click('next');await shot('people');
 await js("document.querySelector('#school').value='연습 학교';document.querySelector('#admin').value='first@school.example';true");
 await click('next');await shot('connect');
 await click('back');assert.equal(await js("document.querySelector('#school').value"),'연습 학교');
 await click('next');await click('next');await shot('complete');
 assert.equal(captured.mode,'auto');assert.equal(captured.value.members.length,1);
 await load('empty');await click('teacher');await shot('teacher');await click('next');assert.equal(captured.mode,'teacher');
 await load('empty');await click('manual');await click('sfReady');await click('next');await shot('manual');
 await load('previous');await shot('legacy');await click('legacy');await click('next');assert.equal(captured.mode,'legacy');
 await load('existing');await shot('existing');await click('launch');assert.equal(captured.mode,'open');
 assert.ok(await js("['sfAuto','teacher','manual','legacy'].every(id=>!document.getElementById(id).offsetWidth)"));
 await click('update');await shot('update');await click('next');assert.equal(captured.mode,'update');
 assert.equal(await js('localStorage.length'),0);
 assert.deepEqual(errors,[]);console.log('PASS',width,'학교 자동 설치·인증·이관·기존 설정 보존·정식판 업데이트');
 w.destroy();
}
app.whenReady().then(async()=>{for(const width of [1366,390,320])await run(width);app.exit(0)}).catch(e=>{console.error(e);app.exit(1)});
