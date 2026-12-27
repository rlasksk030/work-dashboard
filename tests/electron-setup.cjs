'use strict';
const {app,BrowserWindow,ipcMain}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-install-')),out=process.env.WD_SHOTS||root;
app.setPath('userData',root);app.setPath('sessionData',root);fs.mkdirSync(out,{recursive:true});
app.on('window-all-closed',()=>{});
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const labels={installed:'client_secret_example-for-school-pc.apps.googleusercontent.com.json',web:'client_secret_example-for-school-server.apps.googleusercontent.com.json'};
let waitOnce=true;
let state='empty',captured,link,week='ready';
ipcMain.handle('setup:link',(_,k)=>{link=k});
ipcMain.handle('setup:run',async(e,mode,value)=>{
 if(mode==='status'&&state==='ready'){waitOnce=true;return {state:'empty',prepared:'연습 학교',project:'a'.repeat(20),version:'0.1.90'}}
 if(mode==='enter'&&waitOnce){waitOnce=false;return {error:'승인 대기',reason:'waiting'}}
 if(mode==='review')return {ok:true,school:'연습 학교',rows:['t1','t2'].map(id=>({id,email:id+'@school.example',state:'pending'}))};
 if(mode==='decide'){captured={mode,value};return {ok:true,rows:[]}}
 if(mode==='status')return state==='draft'?{state:'empty',resume:{school:'이어서',admin:'first@school.example',id:'demo'}}:
   {state,version:state==='empty'?'':'0.1.90',canCheckDrive:state==='existing',invite:state==='existing'};
 if(mode==='search')return {schools:[{name:'연습 학교',address:'연습 시',code:'1234567',office:'A11',officeName:'연습 교육청'}],total:1};
 if(mode==='downloads'){link='local-check';if(state==='draft')return {error:'자동 확인에 실패했어요.',reason:'downloads'};return {ok:true,project:'school-fixture',labels}}
 if(mode==='prepare')return {ok:true,project:'school-fixture',labels};
 if(mode==='pickFolder'){assert.equal(value.school.members[0].email,value.admin);assert.equal(value.manager,'common@school.example');return {id:'demoFolder1',name:'연습 업무'}}
 if(mode==='join'&&value.code==='wrong')return {error:'연결 코드를 확인하세요.',reason:'invite'};
 captured={mode,value};
 e.sender.send('setup:progress',{label:'정식판 받는 중',pct:63});
 return {ok:true,issued:mode==='issue',week:['auto','diagnose'].includes(mode)?week:undefined,drive:mode==='auto'||mode==='repairDrive',files:['auto','repairDrive'].includes(mode)?{drive:'ok',staff:'ok',sheets:'ok',forms:'unknown'}:undefined,verified:mode==='auto'||mode==='join'||mode==='diagnose'||mode==='repairDrive'||mode==='enter',connected:mode!=='update',tokens:mode==='auto',state,version:'0.1.90'};
});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(width){
 const height=width===750?1130:width===1366?768:844;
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
  for(let i=0;i<20&&await js('document.getElementById("choices").hidden&&document.getElementById("enterSchool").offsetWidth===0');i++)await wait(70);
  assert.deepEqual(errors,[]);
 }
 async function shot(name){
  if(width===750)await js('window.scrollTo(0,0);true');
  await wait(140);
  const layout=await js('('+function(){
   const els=[...document.querySelectorAll('button,input,textarea,summary')].filter(el=>el.offsetWidth);
   // Windows의 세로 스크롤 막대 너비는 빼고 실제 내용 영역의 양쪽 경계를 잰다.
   const bad=[],available=document.documentElement.clientWidth;
   for(const [i,el] of els.entries()){
    const a=el.getBoundingClientRect();
    if(a.left<0||a.right>available+1||el.tagName==='BUTTON'&&el.scrollWidth>el.clientWidth+1)bad.push(el.id);
    for(const other of els.slice(i+1)){
     if(el.closest('footer')!==other.closest('footer'))continue;
     const b=other.getBoundingClientRect();
     if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)bad.push(el.id+'/'+other.id);
    }
   }
   return [innerWidth,innerHeight,document.documentElement.scrollWidth-available,bad];
  }+')()');
  assert.deepEqual(layout,[width,height,0,[]],name+' '+JSON.stringify(layout));
  fs.writeFileSync(path.join(out,width+'-'+name+'.png'),(await c.capturePage()).resize({width}).toPNG());
 }
 async function click(key){
  for(let i=0;i<100&&await js("!document.querySelector('#progress').hidden");i++)await wait(20);
  assert.ok(await js("document.querySelector('#"+key+"').offsetWidth>0"),key);
  await js("document.querySelector('#"+key+"').click();true");await wait(50);
 }
 await load('empty');await shot('start');await click('sfAuto');await shot('auth');
 await js("document.querySelector('#sfAuth details').open=true;document.querySelector('[data-link=two]').click();true");await wait(50);assert.equal(link,'two');
 await click('next');assert.equal(await js("document.querySelector('#sfAuth').hidden"),false);
 await js("document.querySelector('#sfAuth details').open=false;true");
 assert.ok(await js("document.querySelector('#school').offsetWidth>0 && document.querySelector('#admin').offsetWidth>0"));
 await click('sfReady');await shot('people');
 assert.ok(await js("!document.querySelector('#prepared,#skipGoogle') && !document.querySelector('#people').innerText.includes('파일') && document.querySelector('#next').innerText==='다음 · Google 설정'"));
 await js("const a=document.querySelector('#admin');a.value='first';a.dispatchEvent(new Event('input'));true");
 await click('domainHint');assert.equal(await js("document.querySelector('#admin').value"),'first@ai.jbedu.kr');
 await js("document.querySelector('#school').value='연습 학교';document.querySelector('#admin').value='first@school.example';true");
 assert.ok(!await js("document.querySelector('#manual').offsetWidth"));
 await click('search');await js("document.querySelector('#schoolList button').click();true");await shot('filled');
 for(const [title,key] of [['project','project'],['api','api'],['consent','console'],['desktop','client'],['web','client']]){
  await click('next');assert.equal(link,key);
  assert.ok(await js("document.querySelector('#guide').offsetWidth>0"));
  assert.ok(await js("!document.querySelector('#files').offsetWidth && !document.querySelector('#guide').innerText.includes('이미 받은')"));
  if(title==='desktop')assert.match(await js("document.querySelector('#instructions').innerText"),/PC용.*학교 서버용/);
  await shot('google-'+title);
 }
 await click('next');assert.equal(link,'local-check');await shot('google');assert.ok(await js("document.querySelector('#fileHelp').hidden"));
 assert.match(await js("document.querySelector('#fileState').innerText"),/school-fixture/);
 assert.equal(await js("document.querySelector('#pcName').textContent"),labels.installed);
 assert.equal(await js("document.querySelector('#webName').textContent"),labels.web);
 for(const [button,kind] of [['pcReveal','installed'],['webReveal','web']]){
  await click(button);assert.deepEqual(captured,{mode:'showDownload',value:{kind}});
 }
 await js("document.querySelector('#share').open=true;document.querySelector('#manager').value='common';true");
 assert.equal(await js("document.querySelector('#pickFolder').hidden"),true);
 await click('next');await click('back');assert.match(await js("document.querySelector('#driveState').textContent"),/연습 업무/);
 assert.match(await js("document.querySelector('#driveState').textContent"),/공용 계정 동의 완료/);
 assert.match(await js("document.querySelector('#next').textContent"),/담당자/);
 await shot('drive');
 await click('next');assert.notEqual(link,'org');assert.notEqual(link,'signup');
 assert.match(await js("document.querySelector('#create').innerText"),/본인의 AIEP 이메일로도 Supabase에 가입/);
 assert.match(await js("document.querySelector('#create').innerText"),/이미 가입했다면 같은 이메일로 로그인만/);
 assert.equal(await js("document.querySelector('#adminNow').innerText"),'first@school.example');
 assert.ok(await js("!document.querySelector('#connect').innerText.includes('common@')"));
 await click('signup');assert.equal(link,'signup');await shot('connect');
 assert.ok(await js("document.querySelector('#connect').offsetWidth>0&&!document.querySelector('[data-link=tokens]')"));
 assert.equal(await js("document.querySelector('#stay').checked"),false);
 await click('back');assert.equal(await js("document.querySelector('#school').value"),'연습 학교');
 await click('next');await click('next');await shot('complete');
 assert.equal(captured.mode,'auto');assert.equal(captured.value.stay,false);assert.equal(captured.value.members.length,1);
 assert.equal(captured.value.neis.code,'1234567');assert.equal(captured.value.sheets.sharedFolderId,'demoFolder1');
 assert.match(await js("document.querySelector('#report').innerText"),/미확인/);
 await click('saveSchool');assert.equal(captured.mode,'saveSchool');await shot('saved');
 await load('empty');assert.deepEqual(await js("[...document.querySelectorAll('#choices button')].filter(b=>b.offsetWidth).map(b=>b.id)"),['sfAuto','teacher']);
 await click('teacher');await shot('teacher');
 assert.match(await js("document.querySelector('#confirmTitle').textContent"),/로그인 준비/);
 await click('back');await js("document.querySelector('#more').open=true;true");await click('readyPC');
 await js("document.querySelector('#joinCode').value='wrong';true");await click('next');await shot('wrong-code');
 assert.ok(await js("!document.querySelector('#notice').hidden&&!document.querySelector('#copy').disabled"));
 await js("document.querySelector('#joinCode').value='test';true");await click('next');assert.equal(captured.mode,'join');
 assert.equal(await js("document.querySelector('#joinCode').value"),'');
 await load('empty');await js("document.querySelector('#more').open=true;true");await shot('more');
 await click('pair');await click('next');assert.equal(captured.mode,'teacher');
 await load('empty');await js("document.querySelector('#more').open=true;true");await click('manual');await click('sfReady');await shot('manual');
 await js("document.querySelector('#school').value='연습 학교';document.querySelector('#admin').value='first@school.example';document.querySelector('#code').value='demo';true");
 await click('next');await shot('manual-server');
 await load('draft');await click('resume');assert.equal(await js("document.querySelector('#school').value"),'이어서');await shot('resume');
 await click('sfReady');await click('next');assert.equal(link,'project');
 await click('hasProject');assert.equal(link,'api');
 for(const key of ['console','client','client','local-check']){await click('next');assert.equal(link,key)}
 await shot('prepared');await click('files');
 assert.ok(await js("document.querySelector('#fileHelp').hidden && document.querySelector('#fileState').innerText.includes('확인 완료')"));
 await click('next');assert.ok(await js("!document.querySelector('#notice').hidden"));
 await js("document.querySelector('#manager').value='common';true");
 await click('next');assert.notEqual(link,'org');await click('back');
 await click('next');await click('stay');await click('next');
 assert.equal(captured.mode,'auto');assert.equal(captured.value.stay,true);
 await load('existing');await click('repairDrive');assert.match(await js("document.querySelector('#finished').textContent"),/시트를 연결/);
 await load('existing');await click('issue');await shot('issue');
 await js("document.querySelector('#to').value='teacher@school.example';true");await click('next');assert.equal(captured.mode,'issue');
 await click('next');await click('diagnose');await click('next');assert.equal(captured.mode,'diagnose');
 assert.match(await js("document.querySelector('#report').innerText"),/주간업무 공유\s+확인 완료/);
 await shot('diagnosis');
 week='missing';await load('existing');await click('diagnose');await click('next');
 assert.match(await js("document.querySelector('#finished').innerText"),/설정이 남았어요/);
 await shot('missing');week='ready';
 await load('ready');
 assert.ok(await js("document.querySelector('#welcome h1').innerText.includes('연습 학교') && document.querySelector('#tip').innerText.includes('aaaaaaaaaaaaaaaaaaaa.supabase.co') && document.querySelector('#status').innerText.includes('승인 요청') && document.querySelector('#choices').hidden"));
 await shot('prepared-teacher');await click('enterSchool');
 assert.match(await js("document.querySelector('#notice').innerText"),/승인/);
 await shot('waiting');await click('enterSchool');assert.equal(captured.mode,'enter');await shot('signed-in');
 await load('existing');await click('reviewStaff');await shot('pending');
 assert.equal(await js("document.querySelector('#pendingCount').textContent"),'승인 대기 2명');
 assert.equal(await js("document.querySelectorAll('#pendingRows input:checked').length"),0);
 await js("document.querySelectorAll('#pendingRows input').forEach(c=>c.click());true");
 await click('acceptStaff');assert.deepEqual(captured.value,{op:'approve',items:['t1','t2']});
 assert.equal(await js("document.querySelector('#pendingCount').textContent"),'승인 대기 0명');
 await shot('approved');await click('back');
 assert.equal(await js("document.querySelector('#inbox').hidden"),true);
 await load('previous');await shot('legacy');await click('legacy');await click('next');assert.equal(captured.mode,'legacy');
 await load('existing');await shot('existing');await click('launch');assert.equal(captured.mode,'open');
 assert.ok(await js("['sfAuto','teacher','manual','legacy'].every(id=>!document.getElementById(id).offsetWidth)"));
 await click('update');await shot('update');await click('next');assert.equal(captured.mode,'update');
 assert.equal(await js('localStorage.length'),0);
 assert.deepEqual(errors,[]);console.log('PASS',width,'학교 자동 설치·인증·이관·기존 설정 보존·정식판 업데이트');
 w.destroy();
}
app.whenReady().then(async()=>{for(const width of [1366,390,320,750])await run(width);app.exit(0)}).catch(e=>{console.error(e);app.exit(1)});
