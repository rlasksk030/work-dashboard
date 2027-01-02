'use strict';
// 구글 시트를 대시보드 창 안에 겹쳐 놓는 화면을 확인합니다.
// 네트워크를 모두 막고, 구글 화면 대신 이 PC의 가상 쪽을 띄웁니다. 실제 구글 로그인은 이 검사로 확인할 수 없습니다.
const {app,BrowserWindow,WebContentsView,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','school:setup']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {embedSheets}=require('../app/sheet-workspace.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sheet-embed-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const pages=path.join(profile,'pages');fs.mkdirSync(pages);
fs.writeFileSync(path.join(pages,'sheet.html'),'<!doctype html><meta charset="utf-8"><title>가상 시트</title>'+
 '<body style="margin:0;font:14px sans-serif;background:#f8fbff"><div style="padding:8px;border-bottom:1px solid #ccd">가상 구글 시트 화면</div>'+
 '<input id="cell" style="margin:12px;width:240px" aria-label="칸"><a id="away" href="https://outside.example/away">밖으로</a></body>');
const base=pathToFileURL(pages).href+'/';
const actor='00000000-0000-4000-8000-000000000001',people=[{id:actor,email:'teacher@school.example',role:'admin'}];
const id='fixtureBookNumber0123456789',gone='fixtureMissingBook012345678';
const tabs=[{tab:61,name:'협의 일정'},{tab:62,name:'행사 준비물'},{tab:63,name:'연수 신청'}];
const bookOf=n=>({id:n,name:n===id?'학교 업무 자료':'지난해 자료',tabs:n===id?tabs:[{tab:7,name:'정리'}],externalOnly:true});
let w=null,errors=[],externals=[],views=[];
const urlFor=(n,tab)=>{
 if(typeof n!=='string'||!/^[a-zA-Z0-9_-]{10,180}$/.test(n)||!Number.isInteger(tab)||tab<0)throw Error('invalid');
 return base+(n===gone?'nowhere.html':'sheet.html')+'?doc='+n+'#gid='+tab;
};
const embed=embedSheets({View:WebContentsView,window:()=>w,partition:()=>'fixture-embed',openExternal:async url=>{externals.push(url)},
 notify:state=>{if(w&&!w.isDestroyed())w.webContents.send('sheet:embed-state',state)},trusted:url=>String(url).startsWith(base),urlFor});
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role:'admin',email:people[0].email}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:people}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:team',(_,op)=>op==='sheetLinks'?{links:[{id,tab:61},{id:gone,tab:7}]}:{data:{actor,people,role:'admin',requests:[],answers:[],events:[]},drafts:[]});
ipcMain.handle('school:sheets',(_,op,x)=>{
 if(op==='status')return {enabled:true,connected:true,staff:[],managerMode:true,schoolOnly:true,team:true,folderId:'fixtureFolder01'};
 if(op==='tabs'||op==='linkedTabs')return {book:bookOf(x.id)};
 if(op==='list')return {files:[]};
 if(op==='view'){views.push(x.tab);return {view:{tab:x.tab,name:'정리',editable:true,more:false,total:[100,26],frozen:0,widths:[120],heights:[21,21],hiddenRows:[],hiddenCols:[],styles:[],merges:[],cells:[[['지난해 정리',0,'s']],[]]}}}
 return {error:'disabled'};
});
const calls=[];
ipcMain.handle('sheet:embed',(_,op,x)=>{if(/^login/.test(op))calls.push([op,x]);return embed.handle(op,x)});
async function check(width,height){
 externals=[];views=[];
 const made=embed.snapshot().created;
 w=new BrowserWindow({show:false,useContentSize:true,width,height,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-main-'+width}});
 // 화면이 작아 창을 이 크기로 만들 수 없는 곳(검사용 Windows 등)에서는 이 크기를 건너뛴다. 자리 계산을 창 크기로 견주기 때문이다.
 const got=w.getContentSize();
 if(got[0]!==width||got[1]!==height){w.destroy();w=null;console.log('SKIP embed',width,'화면에 맞는 창 크기',got.join('x'));return false}
 w.webContents.setZoomFactor(1);
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,140))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=q=>run('document.querySelector('+JSON.stringify(q)+').click();true');
 const until=async(expr,what)=>{
   for(let i=0;i<120;i++){if(typeof expr==='function'?await expr():await run(expr))return;await wait(50)}
   const seen=await run('(()=>{const h=document.getElementById("embedHost"),r=h.getBoundingClientRect(),over=new Set();for(const fx of [.03,.25,.5,.75,.97])for(const fy of [.02,.1,.3,.5,.7,.9,.98]){const e=document.elementFromPoint(r.left+r.width*fx,r.top+r.height*fy);if(e!==h)over.add(fx+","+fy+"="+(e&&(e.id||e.className||e.tagName)))}return [document.visibilityState,document.querySelector("dialog[open]")?.id,JSON.stringify([r.left,r.top,r.width,r.height]),[...over].join(" ")].join(" / ")})()').catch(()=>'');
   throw Error('대기 실패 '+width+' '+(what||expr)+' / '+JSON.stringify(embed.snapshot())+' / '+seen);
 };
 const inside=s=>embed.view().webContents.executeJavaScript(s);
 const shown=()=>embed.snapshot().visible===true,hidden=()=>embed.snapshot().visible===false;
 // 겹쳐 놓은 화면의 자리가 본문 자리(#embedHost)와 같은지 본다.
 const placed=async()=>{
  const r=await run('(()=>{const r=document.getElementById("embedHost").getBoundingClientRect();return {x:Math.round(r.left),y:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height)}})()');
  const b=embed.view().getBounds();
  return ['x','y','width','height'].every(k=>Math.abs(r[k]-b[k])<=1)?r:null;
 };
 const shot=async tag=>{
  await wait(150);
  fs.writeFileSync(path.join(out,width+'-embed-'+tag+'.png'),(await w.webContents.capturePage()).toPNG());
 };
 await w.loadFile(path.join(__dirname,'../app/index.html'),{hash:'data-sheet'});
 const tab=n=>'[data-original="g:'+id+':'+n+'"]';
 await until('!!document.querySelector('+JSON.stringify(tab(61))+')','시트 목록');
 // 처음 여는 PC에서 뜨는 사용법 창은 닫고 시작한다(열려 있는 동안에는 구글 화면을 숨기는 것이 맞다).
 await wait(300);await run('(()=>{const d=document.getElementById("intro");if(d.open)d.close();return true})()');
 const sideBefore=await run('document.body.classList.contains("sideoff")');
 assert.equal(sideBefore,false);
 assert.equal(embed.snapshot().open,false);

 // 1. 탭을 누르면 새 창이 아니라 이 창 안에 구글 화면이 뜬다. 위 띠와 도구 줄은 그대로 보인다.
 await click(tab(61));
 await until(()=>embed.snapshot().open&&shown(),'창 안에 시트 열기');
 await until(async()=>!!(await placed()),'자리 맞추기');
 const first=await placed(),head=await run('Math.round(document.querySelector("body>header").getBoundingClientRect().bottom)');
 assert.ok(first.y>=head+30&&first.y<=head+60,'도구 줄은 한 줄: '+JSON.stringify(first)+' / '+head);
 assert.ok(first.x+first.width===width&&first.y+first.height===height,'본문 자리를 끝까지 채움 '+JSON.stringify(first));
 assert.ok(await run('document.body.classList.contains("embedOn")'));
 // 1366px에서는 왼쪽 메뉴를 접어 넓게 쓰고, 넓은 화면에서는 메뉴를 그대로 둔다.
 assert.equal(await run('document.body.classList.contains("sideoff")'),width<1500);
 if(width<1500)assert.equal(first.x,0);else assert.ok(first.x>150);
 assert.equal(await run('document.getElementById("embedName").textContent'),'학교 업무 자료 › 협의 일정');
 assert.equal(await run('document.querySelector("#bookTree [aria-current=true]")?.dataset.leaf'),'g:'+id+':61');
 await until(()=>embed.view().webContents.getURL().endsWith('#gid=61'),'가상 시트 주소');
 await until(async()=>await inside('document.readyState==="complete"'),'가상 시트 읽기');
 await inside('document.getElementById("cell").value="쓰던 내용";true');
 assert.deepEqual(views,[]);
 await shot('open');

 // 2. 넓게 보기: 메뉴를 접었다 펴면 자리도 따라 바뀐다.
 await click('#embedWide');
 await until(async()=>(await run('document.body.classList.contains("sideoff")'))===!(width<1500)&&!!(await placed()),'넓게 보기');
 assert.equal((await placed()).x===0,!(width<1500));
 await click('#embedWide');
 await until(async()=>(await run('document.body.classList.contains("sideoff")'))===(width<1500)&&!!(await placed()),'넓게 보기 되돌리기');

 // 3. 확대·축소는 구글 화면에만 적용되고, 숫자가 도구 줄에 보인다.
 await click('#embedIn');
 await until('document.getElementById("embedPct").textContent==="110%"','확대');
 assert.ok(Math.abs(embed.view().webContents.getZoomFactor()-1.1)<0.001);
 assert.equal(w.webContents.getZoomFactor(),1);
 await click('#embedOut');await click('#embedOut');
 await until('document.getElementById("embedPct").textContent==="90%"','축소');
 await click('#embedIn');await click('#embedIn');await click('#embedIn');
 await until('document.getElementById("embedPct").textContent==="125%"','확대 두 번째');

 // 4. 다른 메뉴에 다녀와도 구글 화면을 새로 만들거나 다시 읽지 않는다. 쓰던 내용·주소·확대가 그대로다.
 await run('location.hash="#home";true');
 await until(hidden,'다른 메뉴에서 숨김');
 assert.equal(await run('document.body.classList.contains("embedOn")'),false);
 assert.equal(await run('document.body.classList.contains("sideoff")'),false,'다른 메뉴에서는 왼쪽 메뉴가 돌아옴');
 await run('location.hash="#data-sheet";true');
 await until(shown,'돌아오면 다시 보임');
 await until(async()=>!!(await placed()),'돌아온 뒤 자리');
 assert.equal(embed.snapshot().created,made+1);
 assert.equal(await inside('document.getElementById("cell").value'),'쓰던 내용');
 assert.equal(new URL(embed.view().webContents.getURL()).hash,'#gid=61');
 assert.ok(Math.abs(embed.view().webContents.getZoomFactor()-1.25)<0.001);
 assert.equal(await run('document.getElementById("embedPct").textContent'),'125%');

 // 5. 대시보드의 창·알림 목록이 그 자리를 덮으면 숨기고, 닫으면 다시 보인다(겹쳐 놓은 화면이 창을 가리지 않게).
 await run('document.getElementById("intro").showModal();true');
 await until(hidden,'창이 뜨면 숨김');
 await shot('dialog');
 await run('document.getElementById("intro").close();true');
 await until(shown,'창을 닫으면 다시 보임');
 await run('nOpen(true);true');
 await until(hidden,'알림 목록이 뜨면 숨김');
 await run('nOpen(false);true');
 await until(shown,'알림 목록을 닫으면 다시 보임');
 await run('(()=>{const d=document.getElementById("evd");d.hidden=false;return true})()');
 await until(hidden,'일정 자세히가 뜨면 숨김');
 await run('(()=>{const d=document.getElementById("evd");d.hidden=true;return true})()');
 await until(shown,'일정 자세히를 닫으면 다시 보임');
 assert.equal(embed.snapshot().created,made+1);
 assert.equal(await inside('document.getElementById("cell").value'),'쓰던 내용');

 // 6. 창 크기를 바꾸면 자리도 따라간다.
 w.setContentSize(width-180,height-120);
 await until(async()=>{const r=await placed();return !!r&&r.x+r.width===width-180&&r.y+r.height===height-120},'창 크기 따라가기');
 w.setContentSize(width,height);
 await until(async()=>{const r=await placed();return !!r&&r.x+r.width===width},'창 크기 되돌리기');

 // 7. 구글 밖 주소로는 이 안에서 가지 않고 기본 브라우저에 맡긴다. 새 창도 띄우지 않는다.
 const here=embed.view().webContents.getURL();
 await inside('document.getElementById("away").click();true');
 await until(()=>externals.includes('https://outside.example/away'),'밖 주소는 브라우저로');
 await inside('window.open("https://outside.example/popup");true');
 await until(()=>externals.includes('https://outside.example/popup'),'새 창 요청은 브라우저로');
 assert.equal(embed.view().webContents.getURL(),here);
 assert.equal(BrowserWindow.getAllWindows().length,1);

 // 8. 같은 문서의 다른 탭은 화면을 새로 만들지 않고 옮겨 간다.
 await click(tab(62));
 await until(()=>embed.view().webContents.getURL().endsWith('#gid=62'),'다른 탭으로');
 await until('document.getElementById("embedName").textContent==="학교 업무 자료 › 행사 준비물"','탭 이름');
 assert.equal(embed.snapshot().created,made+1);
 assert.equal(await inside('document.getElementById("cell").value'),'쓰던 내용');
 // 구글 화면 안에서 탭을 옮겨도 이름이 따라 바뀐다.
 await inside('location.hash="#gid=63";true');
 await until('document.getElementById("embedName").textContent==="학교 업무 자료 › 연수 신청"','안에서 옮긴 탭 이름');

 // 9. 새 창으로 열기는 지금 보던 탭을 기본 브라우저로 보낸다. 창 안 화면은 그대로 둔다.
 externals=[];
 await click('#embedExternal');
 await until(()=>externals.length===1,'새 창으로 열기');
 assert.equal(externals[0],urlFor(id,63));
 assert.ok(shown());

 // 10. 못 열 때는 까닭과 다음 할 일을 알려 주고, 대시보드가 그린 화면으로 갈 수 있다.
 await click('[data-original="g:'+gone+':7"]');
 await until('!document.getElementById("embedFail").hidden','못 열 때 안내');
 assert.ok(hidden());
 assert.match(await run('document.getElementById("embedWhy").textContent'),/불러오지 못했어요/);
 assert.equal(await run('[...document.querySelectorAll("#embedFail button")].filter(b=>!b.hidden).map(b=>b.textContent).join("|")'),
  '새 창(브라우저)으로 열기|대시보드 화면으로 보기|다시 시도');
 await shot('fail');
 externals=[];await click('#embedBrowser');
 await until(()=>externals.length===1,'안내에서 브라우저로 열기');
 await click('#embedDrawn');
 await until('!document.getElementById("origBox").hidden&&document.getElementById("embedBox").hidden','대시보드 화면으로 보기');
 await until(()=>views.includes(7),'그린 화면 불러오기');
 assert.equal(embed.snapshot().open,false);
 assert.equal(await run('document.body.classList.contains("embedOn")'),false);
 // 그린 화면에서는 '구글 화면으로 보기'로 다시 갈 수 있다.
 assert.equal(await run('document.getElementById("origEmbed").hidden'),false);

 // 11. 닫으면 구글 화면을 없애고 왼쪽 메뉴를 원래대로 둔다.
 await click(tab(61));
 await until(()=>embed.snapshot().open&&shown(),'다시 열기');
 assert.equal(embed.snapshot().created,made+2);
 // 돌아가는 단추는 화면 왼쪽 위에 있어 창이 좁아도 가려지지 않는다(전에는 오른쪽 끝 ‘닫기’가 화면 밖으로 밀렸다).
 assert.ok(await run(`(()=>{const b=document.querySelector('#embedClose'),r=b.getBoundingClientRect(),n=document.querySelector('#embedName');
 return r.width>=126&&r.height>=44&&parseFloat(getComputedStyle(b).fontSize)>=17&&parseFloat(getComputedStyle(n).fontSize)>=19&&n.title===n.textContent&&n.getBoundingClientRect().left>=r.right})()`));
 assert.equal(await run('document.getElementById("embedClose").textContent'),'‹ 시트 목록');
 assert.equal(await run('(()=>{const b=document.getElementById("embedClose"),r=b.getBoundingClientRect(),bar=b.closest(".embedBar");return bar.firstElementChild===b&&r.width>0&&r.left>=0&&r.right<=document.documentElement.clientWidth})()'),true);
 // 통합 로그인 화면일 때만 ‘아이디 저장’ 줄이 보인다(상태는 본체가 보낸 것으로 꾸민다. 실제로 넣는 길은 electron-ssofill이 본다).
 {
  const state=more=>{w.webContents.send('sheet:embed-state',{...embed.snapshot(),...more})};
  const vis=q=>run('(()=>{const e=document.querySelector('+JSON.stringify(q)+');return !!e&&!e.hidden&&e.getBoundingClientRect().width>0})()');
  assert.equal(await vis('#embedLogin'),false);
  // 시트를 다 읽은 뒤에 꾸민 상태를 보낸다(읽는 중에 본체가 보내는 진짜 상태가 덮지 않게).
  await until(()=>embed.snapshot().loading===false&&!embed.view().webContents.isLoading(),'시트 다 읽음');await wait(200);
  const before=await run('document.getElementById("embedHost").getBoundingClientRect().top');
  state({signin:true,sso:'sso.school.example',login:'none'});
  await until('!document.getElementById("embedLogin").hidden','로그인 줄');
  assert.deepEqual([await vis('#embedLoginEdit'),await vis('#embedLoginGo'),await vis('#embedLoginDrop'),await vis('#embedLoginForm')],[true,false,false,false]);
  assert.equal(await run('document.getElementById("embedLoginEdit").textContent'),'이 로그인 화면의 아이디 저장');
  // 줄이 생긴 만큼 구글 화면이 아래로 내려가 가리지 않는다.
  await until(async()=>(await run('document.getElementById("embedHost").getBoundingClientRect().top'))>before&&embed.view().getBounds().y>=Math.round(before)+10,'로그인 줄만큼 내려감');
  await click('#embedLoginEdit');
  assert.equal(await vis('#embedLoginForm'),true);
  assert.match(await run('document.getElementById("embedLoginNote").textContent'),/이 PC에만 암호화해 저장.*다시 보여 주지 않아요/);
  assert.deepEqual(await run('[document.getElementById("embedLoginPass").type,document.getElementById("embedLoginStay").checked]'),['password',true]);
  await run('document.getElementById("embedLoginUser").value=" teacher01 ";document.getElementById("embedLoginPass").value="fixture-Pass!1";document.getElementById("embedLoginForm").requestSubmit();true');
  await until(()=>calls.length===1,'저장 요청');
  assert.deepEqual(calls[0],['loginSave',{user:'teacher01',secret:'fixture-Pass!1',stay:true,go:true}]);
  // 적은 값은 화면에 남기지 않고, 이 PC의 업무 자료에도 들어가지 않는다.
  assert.deepEqual(await run('[document.getElementById("embedLoginUser").value,document.getElementById("embedLoginPass").value]'),['','']);
  assert.equal(await run('Object.keys(localStorage).some(k=>String(localStorage.getItem(k)).includes("fixture-Pass!1"))||document.documentElement.innerHTML.includes("fixture-Pass!1")'),false);
  // (이 검사의 가상 시트는 통합 로그인 화면이 아니라 본체가 받지 않는다. 받지 않은 까닭을 알린다.)
  await until('/주소가 달라 넣지 않았어요/.test(document.getElementById("embedLoginNote").textContent)','받지 않은 까닭');
  state({signin:true,sso:'sso.school.example',login:'saved',loginUser:'te***'});
  await until('!document.getElementById("embedLoginGo").hidden','저장된 아이디 단추');
  assert.equal(await run('document.getElementById("embedLoginGo").textContent'),'저장된 아이디로 로그인 (te***)');
  assert.deepEqual([await vis('#embedLoginEdit'),await vis('#embedLoginDrop')],[true,true]);
  assert.equal(await run('document.getElementById("embedLoginEdit").textContent'),'아이디 고치기');
  await click('#embedLoginGo');
  await until(()=>calls.length===2,'넣기 요청');
  assert.deepEqual(calls[1],['loginFill',undefined]);
  // 두 번 안 되면 단추를 잠그고 까닭을 적는다.
  state({signin:true,sso:'sso.school.example',login:'saved',loginUser:'te***',loginStop:true});
  await until('document.getElementById("embedLoginGo").disabled','멈춤');
  assert.match(await run('document.getElementById("embedLoginNote").textContent'),/두 번 로그인하지 못했어요.*잠기지 않게 멈췄어요/);
  // 지우기는 한 번 묻는다.
  await run('window.confirm=()=>false;true');await click('#embedLoginDrop');await wait(100);assert.equal(calls.length,2);
  await run('window.confirm=()=>true;true');await click('#embedLoginDrop');
  await until(()=>calls.length===3,'지우기 요청');assert.equal(calls[2][0],'loginForget');
  assert.equal(await run('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true);
  // 로그인 화면이 아니면 줄을 감춘다.
  state({});
  await until('document.getElementById("embedLogin").hidden','로그인 줄 감춤');
  calls.length=0;
 }
 await click('#embedClose');
 await until(()=>embed.snapshot().open===false,'닫기');
 // 시트를 보는 중에 왼쪽 메뉴의 ‘업무 시트’를 눌러도 목록으로 돌아간다.
 await click(tab(61));
 await until(()=>embed.snapshot().open&&shown(),'또 열기');
 await run('(()=>{const a=document.querySelector(\'a[href="#data-sheet"],[data-go="data-sheet"],[data-mgo="data-sheet"]\');a.click();return true})()');
 await until(()=>embed.snapshot().open===false,'메뉴로 돌아가기');
 assert.equal(embed.view(),null);
 assert.equal(await run('document.body.classList.contains("embedOn")||document.body.classList.contains("sideoff")'),false);
 assert.equal(await run('document.getElementById("embedBox").hidden'),true);
 assert.equal(await run('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true);
 // 12. 업무 시트 화면의 ‘구글에서 열기’ 링크는 기본 브라우저(크롬·엣지) 대신 이 창 안의 구글 화면으로 연다.
 externals=[];
 await run('(()=>{const a=document.createElement("a");a.id="fixtureOpen";a.target="_blank";a.rel="noopener noreferrer";a.textContent="구글에서 열기 ↗";a.href="https://docs.google.com/spreadsheets/d/'+id+'/edit?gid=62#gid=62";document.getElementById("smeta").append(a);a.click();return true})()');
 await until(()=>embed.snapshot().open&&embed.snapshot().id===id&&embed.snapshot().tab===62,'구글에서 열기를 창 안에서');
 assert.deepEqual(externals,[]);
 assert.equal(await run('document.getElementById("embedBox").hidden'),false);
 await click('#embedClose');
 await until(()=>embed.snapshot().open===false,'창 안 구글 화면 닫기');
 await run('document.getElementById("fixtureOpen").remove();true');
 // 쪽지에서 담은 할 일의 구글 시트 링크도 새 창이나 바깥 브라우저가 아니라 이 창 안에서 연다.
 await run(`(()=>{const k=localStorage.getItem('work-dash-space-v1')==='live'?'work-dash-live-v1':'work-dash-v2',d=JSON.parse(localStorage.getItem(k)||'{}');
  d.memos=[{id:'fixture-ask',task:true,text:'가상 시트에 성과 입력하기',at:new Date().toISOString(),links:['https://docs.google.com/spreadsheets/d/${id}/edit?gid=63#gid=63'],linkShot:true},...(d.memos||[])];localStorage.setItem(k,JSON.stringify(d));return true})()`);
 await w.loadFile(path.join(__dirname,'../app/index.html'),{hash:'sched-todo'});await w.webContents.reload();await wait(700);
 await run('(()=>{const d=document.getElementById("intro");if(d.open)d.close();location.hash="sched-todo";return true})()');
 // 캡처에서 읽은 주소는 확인하기 전까지 정상 링크(바로 열리는 주소)로 두지 않는다. 열어 보고 맞으면 저장한다.
 const ask='[...document.querySelectorAll("a[data-note-url]")].find(a=>a.offsetWidth)',raw='[...document.querySelectorAll("[data-url-check]")].find(a=>a.offsetWidth)';
 await until('!!'+raw,'할 일의 시트 링크');
 assert.equal(await run('!!'+ask),false,'확인하지 않은 주소는 바로 열리는 링크가 아니다');
 assert.equal(await run(raw+'.textContent'),'구글 시트 열기');
 await run(raw+'.click();true');await until('document.getElementById("sheetDialog").open','링크 확인 창');
 assert.equal(embed.snapshot().open,false);
 await run('document.getElementById("urlTry").click();true');
 await until(()=>embed.snapshot().open&&shown()&&embed.view().webContents.getURL().endsWith('doc='+id+'#gid=63'),'확인 전 열어 보기');
 await click('#embedClose');await until(()=>embed.snapshot().open===false,'열어 본 시트 닫기');
 await run('location.hash="sched-todo";true');await until('!!'+raw,'열어 보기만 한 주소는 아직 확인 전이다');
 await run(raw+'.click();true');await until('document.getElementById("sheetDialog").open','링크 확인 창 다시');
 await run('document.getElementById("sheetAccept").click();true');
 await until('!!'+ask,'확인한 시트 링크');
 assert.equal(await run('!!'+raw),false);
 assert.equal(await run(ask+'.textContent'),'구글 시트 열기');
 await run(ask+'.click();true');
 await until(()=>embed.snapshot().open&&shown()&&embed.view().webContents.getURL().endsWith('doc='+id+'#gid=63'),'쪽지 링크를 창 안에서 열기');
 assert.equal(await run('location.hash'),'#data-sheet');assert.deepEqual(externals,[]);
 await click('#embedClose');await until(()=>embed.snapshot().open===false,'쪽지 시트 닫기');
 w.destroy();w=null;return true;
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 let ran=0;
 for(const [width,height] of [[1366,768],[1920,1080]])if(await check(width,height)){ran++;console.log('PASS embed',width)}
 assert.ok(ran>0,'어느 크기로도 창을 만들지 못했다');
 assert.deepEqual(errors,[]);app.exit(0);
}).catch(err=>{console.error(err,errors);app.exit(1)});
