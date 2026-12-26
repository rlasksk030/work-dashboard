'use strict';
// 대시보드 안의 통합 로그인 화면에 저장해 둔 아이디·비밀번호를 넣고 로그인을 누르는 길을 실제 Electron 창으로 확인합니다.
// https 요청은 모두 이 검사가 가로채 가상 쪽을 돌려줍니다. 인터넷에는 나가지 않고, 실제 구글·교육청 로그인은 이 검사로 확인할 수 없습니다.
// 아이디와 비밀번호는 모두 꾸민 값입니다.
const {app,BrowserWindow,WebContentsView,session}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')([]);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {embedSheets}=require('../app/sheet-workspace.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sso-fill-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,what)=>{for(let i=0;i<200;i++){if(await f())return;await wait(50)}throw Error('대기 실패: '+what)};
const PART='fixture-sso-fill',id='fixtureBookNumber0123456789';
const GOOGLE=new Set(['docs.fixture.test','accounts.fixture.test']);
const hostOf=u=>{try{return new URL(u).hostname}catch{return ''}};
const trusted=u=>/^https:/.test(String(u))&&GOOGLE.has(hostOf(u));
const urlFor=(n,tab)=>'https://docs.fixture.test/sheet?doc='+n+'#gid='+tab;
const USER='teacher01',GOOD='Right-pass!9',BAD='wrong-pass';
let w=null,kept=null;const told=[],posts=[];
// 가짜 보관함. 실제 프로그램은 OS 암호화 파일에 둔다(main.cjs의 ssoKeep).
const keep=()=>({read:()=>kept&&JSON.parse(kept),write:d=>{kept=JSON.stringify(d)},clear:()=>{kept=null}});
const embed=embedSheets({View:WebContentsView,window:()=>w,partition:()=>PART,openExternal:async()=>{},notify:s=>told.push(JSON.stringify(s)),keep,trusted,urlFor});
// 가상 로그인 쪽. 누른 값을 /record로 보내고, 비밀번호가 맞으면 구글 화면으로, 틀리면 로그인 화면으로 돌아간다.
const SEND=`const send=how=>{const u=document.getElementById('u'),p=document.getElementById('p'),s=document.getElementById('s');
 fetch('/record',{method:'POST',body:JSON.stringify({how,u:u?u.value:null,p:p.value,stay:s?s.checked:null,typed:window.__typed||0})}).then(r=>r.text()).then(next=>{location.href=next})};
 document.addEventListener('input',e=>{if(e.isTrusted)window.__typed=(window.__typed||0)+1},true);`;
const FIELDS='<label>아이디 <input id="u" name="userId" type="text"></label><label>비밀번호 <input id="p" name="pw" type="password"></label>';
const PAGES={
 '/login':'<form id="f">'+FIELDS+'<label><input id="s" type="checkbox" name="keepLogin"> 로그인 유지</label><button type="submit">로그인</button><button type="button" id="other">아이디 찾기</button></form>'+
  '<script>'+SEND+'document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();send("form")});document.getElementById("other").onclick=()=>send("wrong-button")</script>',
 '/login-div':'<div>'+FIELDS+'<a href="/help">비밀번호 찾기</a><div role="button" id="go" style="width:80px;height:30px">로그인</div></div><script>'+SEND+'document.getElementById("go").onclick=()=>send("button")</script>',
 '/login-enter':'<div>'+FIELDS+'</div><script>'+SEND+'document.getElementById("p").addEventListener("keydown",e=>{if(e.key==="Enter")send("enter")})</script>',
 '/login-nouser':'<form id="f"><b>teacher01</b><label>비밀번호 <input id="p" type="password"></label><button>로그인</button></form><script>'+SEND+'document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();send("form")})</script>',
 // 로그인 화면이 아닌데 비밀번호 칸이 하나뿐인 화면들과, 위에 검색 칸이 있는 로그인 화면
 '/pin':'<form id="f"><label>인증서 비밀번호 <input id="p" type="password"></label><button>확인</button></form><script>'+SEND+'document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();send("pin")})</script>',
 '/check':'<form id="f"><b>teacher01</b><label>현재 비밀번호 <input id="p" type="password"></label><button>확인</button></form><script>'+SEND+'document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();send("check")})</script>',
 '/plain':'<form id="f"><label>비밀번호 <input id="p" type="password"></label><button>확인</button></form><script>'+SEND+'document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();send("plain")})</script>',
 // 묶음(form) 없이 비밀번호 칸만 있고, 화면 위쪽에 내 아이디가 적힌 문서 비밀번호 화면
 '/doc-pass':'<header><b>teacher01</b> <button>로그아웃</button></header><div><label>비밀번호 <input id="p" type="password"></label><button id="go">확인</button></div><script>'+SEND+'document.getElementById("go").onclick=()=>send("doc")</script>',
 '/doc-bare':'<b>teacher01</b><label>비밀번호 <input id="p" type="password"></label><script>'+SEND+'document.getElementById("p").addEventListener("keydown",e=>{if(e.key==="Enter")send("bare")})</script>',
 // 화면 전체가 한 묶음(form)이고 위쪽에 내 아이디가 적힌 비밀번호 확인 화면
 '/form-page':'<form id="f"><header>teacher01 <a href="#">로그아웃</a></header><div><label>비밀번호 <input id="p" type="password"></label><button>확인</button></div></form><script>'+SEND+'document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();send("page")})</script>',
 // 아이디를 먼저 넣고 넘어온 로그인 화면: ‘보기’ 단추가 곁에 있거나, 로그인 단추가 그림이거나, 아이디가 다른 칸에 적혀 있다.
 '/two-show':'<div>teacher01<div><input id="p" type="password"><button type="button">보기</button></div><button type="button" id="go">로그인</button></div><script>'+SEND+'document.getElementById("go").onclick=()=>send("show")</script>',
 '/two-icon':'<div>teacher01<input id="p" type="password"><button type="button" id="go" aria-label="로그인" style="width:40px;height:30px"></button></div><script>'+SEND+'document.getElementById("go").onclick=()=>send("icon")</script>',
 '/two-image':'<div>teacher01<input id="p" type="password"><input type="image" id="go" alt="로그인" style="width:40px;height:30px"></div><script>'+SEND+'document.getElementById("go").onclick=()=>send("image")</script>',
 '/two-apart':'<div><div>teacher01</div><div><input id="p" type="password"><button type="button" id="go">로그인</button></div></div><script>'+SEND+'document.getElementById("go").onclick=()=>send("apart")</script>',
 '/login-search':'<div><b>teacher01</b><input id="q" type="search"><label>비밀번호 <input id="p" type="password"></label><button id="go">로그인</button></div><script>'+SEND+'document.getElementById("go").onclick=()=>send("search:"+document.getElementById("q").value)</script>',
 '/change':'<form id="f">'+FIELDS+'<input id="p2" type="password"><button>바꾸기</button></form><script>'+SEND+'document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();send("change")})</script>'
};
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const ses=session.fromPartition(PART);
 ses.protocol.handle('https',async req=>{
  const u=new URL(req.url);
  if(u.pathname==='/record'){
   const body=JSON.parse(await req.text());posts.push({...body,host:u.hostname});
   return new Response(body.p===GOOD?'https://accounts.fixture.test/back':u.origin+'/login',{headers:{'content-type':'text/plain'}});
  }
  const body=u.hostname.endsWith('school.test')&&PAGES[u.pathname]||'<p>'+u.hostname+'</p>';
  return new Response('<!doctype html><meta charset="utf-8"><title>가상 쪽</title><body>'+body+'</body>',{headers:{'content-type':'text/html; charset=utf-8'}});
 });
 ses.protocol.handle('http',()=>new Response('',{status:404}));
 w=new BrowserWindow({show:false,width:1100,height:760,webPreferences:{contextIsolation:true,sandbox:true}});
 await w.loadURL('data:text/html,<title>fixture</title>');
 assert.equal((await embed.handle('open',{id,tab:0})).open,true);
 const wc=embed.view().webContents;
 await embed.handle('bounds',{x:0,y:40,width:1000,height:700,visible:true});
 const at=(host,p)=>()=>hostOf(wc.getURL())===host&&(!p||new URL(wc.getURL()).pathname===p)&&!wc.isLoading();
 const go=url=>{wc.executeJavaScript('location.href='+JSON.stringify(url)+';true',true).catch(()=>{})};
 const toLogin=async(p='/login',host='sso.school.test')=>{
  if(trusted(wc.getURL())){go('https://accounts.fixture.test/login');await until(at('accounts.fixture.test'),'구글 로그인 화면')}
  go('https://'+host+p);await until(at(host,p),'통합 로그인 화면 '+p);
 };
 const snap=()=>embed.snapshot();
 await until(at('docs.fixture.test'),'시트 화면');
 // 구글 화면에서는 저장도, 넣기도 하지 않는다.
 assert.equal(snap().login,undefined);
 assert.equal((await embed.handle('loginSave',{user:USER,secret:GOOD,go:true})).error,'origin');
 assert.equal((await embed.handle('loginFill')).error,'origin');
 go('https://accounts.fixture.test/login');await until(at('accounts.fixture.test'),'구글 로그인 화면');
 assert.equal((await embed.handle('loginSave',{user:USER,secret:GOOD})).error,'origin');
 assert.equal(kept,null);
 await toLogin();
 assert.equal(snap().login,'none');
 // 빈 값, 너무 긴 값, 줄바꿈이 든 값은 저장하지 않는다.
 for(const bad of [{user:'',secret:GOOD},{user:USER,secret:''},{user:USER,secret:'x'.repeat(201)},{user:USER+'\n',secret:GOOD},{user:' '+USER,secret:GOOD},{user:USER},{user:1,secret:2},null,'x'])
  assert.equal((await embed.handle('loginSave',bad)).error,'invalid',JSON.stringify(bad));
 assert.equal(kept,null);assert.equal((await embed.handle('loginFill')).error,'origin');
 // 저장하고 바로 로그인: 아이디·비밀번호를 넣고, ‘로그인 유지’를 켜고, 로그인 단추(다른 단추가 아니라)를 한 번 누른다.
 let res=await embed.handle('loginSave',{user:USER,secret:BAD,stay:true,go:true});
 assert.equal(res.filled,true,JSON.stringify(res));
 await until(()=>posts.length===1,'로그인 누름');
 assert.deepEqual([posts[0].how,posts[0].u,posts[0].p,posts[0].stay,posts[0].host],['form',USER,BAD,true,'sso.school.test']);
 console.log('typed events',posts[0].typed);
 assert.deepEqual(JSON.parse(kept),{v:1,origin:'https://sso.school.test',user:USER,secret:BAD,stay:true});
 // 화면으로 가는 상태에는 가린 아이디만 있고 비밀번호는 없다.
 await until(at('sso.school.test','/login'),'틀린 비밀번호: 로그인 화면으로 돌아옴');
 assert.deepEqual([snap().login,snap().loginUser,snap().loginStop],['saved','te***',undefined]);
 assert.ok(!told.join('').includes(BAD)&&!JSON.stringify(res).includes(BAD)&&!told.join('').includes(USER));
 // 두 번 안 되면 멈춘다(계정이 잠기지 않게). 세 번째는 누르지 않는다.
 res=await embed.handle('loginFill');assert.equal(res.filled,true);
 await until(()=>posts.length===2,'두 번째 누름');await until(at('sso.school.test','/login'),'다시 로그인 화면');
 assert.equal(snap().loginStop,true);
 assert.equal((await embed.handle('loginFill')).error,'stopped');
 await wait(300);assert.equal(posts.length,2);
 // 새로고침하거나 닫았다 다시 열어 구글 로그인 화면을 거쳐 돌아와도 횟수는 그대로다(로그인이 된 것이 아니다).
 go('https://accounts.fixture.test/login');await until(at('accounts.fixture.test'),'구글 로그인 화면을 거침');await toLogin();
 assert.equal(snap().loginStop,true);assert.equal((await embed.handle('loginFill')).error,'stopped');
 await wait(200);assert.equal(posts.length,2);
 // 고쳐서 다시 저장하면 다시 넣는다. 로그인이 되어 구글 화면으로 돌아오면 횟수를 0으로 돌린다.
 res=await embed.handle('loginSave',{user:USER,secret:GOOD,stay:false,go:true});assert.equal(res.filled,true);
 await until(()=>posts.length===3,'고친 비밀번호로 누름');
 assert.deepEqual([posts[2].u,posts[2].p,posts[2].stay],[USER,GOOD,false]);
 await until(at('accounts.fixture.test'),'로그인 됨');
 assert.equal(snap().login,undefined);
 go(urlFor(id,0));await until(at('docs.fixture.test'),'시트 화면으로');
 // 틀 없이 만든 화면: ‘로그인’이라고 적힌 단추를 누른다(‘비밀번호 찾기’는 누르지 않는다).
 await toLogin('/login-div');
 assert.deepEqual([snap().login,snap().loginStop],['saved',undefined]);
 assert.equal((await embed.handle('loginFill')).filled,true);
 await until(()=>posts.length===4,'단추 누름');
 assert.deepEqual([posts[3].how,posts[3].u,posts[3].p],['button',USER,GOOD]);
 await until(at('accounts.fixture.test'),'로그인 됨');go(urlFor(id,0));await until(at('docs.fixture.test'),'시트 화면으로');
 // 단추가 없는 화면: 비밀번호 칸에서 Enter를 누른다.
 await toLogin('/login-enter');
 assert.equal((await embed.handle('loginFill')).filled,true);
 await until(()=>posts.length===5,'Enter 누름');
 assert.deepEqual([posts[4].how,posts[4].u,posts[4].p],['enter',USER,GOOD]);
 await until(at('accounts.fixture.test'),'로그인 됨');go(urlFor(id,0));await until(at('docs.fixture.test'),'시트 화면으로');
 // 아이디 칸이 없는 화면은 비밀번호만 넣는다.
 await toLogin('/login-nouser');
 assert.equal((await embed.handle('loginFill')).filled,true);
 await until(()=>posts.length===6,'비밀번호만 넣고 누름');
 assert.deepEqual([posts[5].how,posts[5].u,posts[5].p],['form',null,GOOD]);
 await until(at('accounts.fixture.test'),'로그인 됨');go(urlFor(id,0));await until(at('docs.fixture.test'),'시트 화면으로');
 // 비밀번호 칸이 둘인 화면(비밀번호 바꾸기)에는 아무것도 넣지 않는다.
 await toLogin('/change');
 assert.equal((await embed.handle('loginFill')).error,'form');
 assert.deepEqual(await wc.executeJavaScript('[...document.querySelectorAll("input")].map(e=>e.value)'),['','','']);
 // 비밀번호 칸이 하나라도 인증서 비밀번호, 현재 비밀번호 확인, 아이디가 보이지 않는 화면에는 넣지 않는다.
 for(const p of ['/pin','/check','/plain','/doc-pass','/doc-bare','/form-page']){
  await toLogin(p);assert.equal((await embed.handle('loginFill')).error,'form',p);
  assert.equal(await wc.executeJavaScript('document.getElementById("p").value'),'',p);
 }
 await wait(200);assert.equal(posts.length,6);
 // 검색 칸은 아이디 칸이 아니다.
 await toLogin('/login-search');
 assert.equal((await embed.handle('loginFill')).filled,true);
 await until(()=>posts.length===7,'검색 칸은 비워 두고 누름');
 assert.deepEqual([posts[6].how,posts[6].p],['search:',GOOD]);
 await until(at('accounts.fixture.test'),'로그인 됨');go(urlFor(id,0));await until(at('docs.fixture.test'),'시트 화면으로');
 for(const how of ['show','icon','image','apart']){
  const n=posts.length;await toLogin('/two-'+how);
  assert.equal((await embed.handle('loginFill')).filled,true,how);
  await until(()=>posts.length===n+1,'두 단계 로그인 '+how);
  assert.deepEqual([posts[n].how,posts[n].p],[how,GOOD]);
  await until(at('accounts.fixture.test'),'로그인 됨');go(urlFor(id,0));await until(at('docs.fixture.test'),'시트 화면으로');
 }
 const before=posts.length;
 await toLogin();
 // 같은 기관이라도 주소가 다른 화면에는 넣지 않는다. 저장한 것은 다른 화면의 것이라고 알린다.
 go('https://auth.school.test/login');await until(at('auth.school.test','/login'),'다른 주소의 로그인 화면');
 assert.equal(snap().login,'other');
 assert.equal((await embed.handle('loginFill')).error,'origin');
 assert.deepEqual(await wc.executeJavaScript('[document.getElementById("u").value,document.getElementById("p").value]'),['','']);
 await wait(200);assert.equal(posts.length,before);
 // 지우면 보관함이 비고, 다시 ‘저장 없음’이 된다. 화면이 닫혀 있어도 지울 수 있다.
 assert.equal((await embed.handle('loginForget')).forgot,true);
 assert.equal(kept,null);assert.equal(snap().login,'none');
 kept=JSON.stringify({v:1,origin:'https://sso.school.test',user:USER,secret:GOOD,stay:true});
 await embed.handle('close');
 assert.equal((await embed.handle('loginForget')).forgot,true);assert.equal(kept,null);
 // 자료를 지우며 나가면(보관함이 밖에서 비면) 껐다 켜지 않고 다시 열어도 저장한 아이디가 남아 보이지 않는다.
 kept=JSON.stringify({v:1,origin:'https://sso.school.test',user:USER,secret:GOOD,stay:true});
 assert.equal((await embed.handle('open',{id,tab:0})).open,true);
 let wc2=embed.view().webContents;const at2=host=>()=>hostOf(wc2.getURL())===host&&!wc2.isLoading();
 const visit=async()=>{for(const url of ['https://accounts.fixture.test/login','https://sso.school.test/login']){wc2.executeJavaScript('location.href='+JSON.stringify(url)+';true',true).catch(()=>{});await until(at2(hostOf(url)),'다시 연 화면 '+url)}};
 await until(at2('docs.fixture.test'),'다시 연 시트');await visit();assert.equal(snap().login,'saved');
 embed.close();kept=null;
 assert.equal((await embed.handle('open',{id,tab:0})).open,true);wc2=embed.view().webContents;
 await until(at2('docs.fixture.test'),'지운 뒤 다시 연 시트');await visit();assert.equal(snap().login,'none');
 // 화면으로 간 상태 어디에도 비밀번호와 아이디 전체는 없다.
 assert.ok(![GOOD,BAD,USER].some(x=>told.join('').includes(x)));
 console.log('PASS 통합 로그인 화면에 저장한 아이디 넣기 · 주소가 같을 때만 · 두 번 안 되면 멈춤 · 비밀번호는 화면으로 돌려주지 않음');
 app.exit(0);
}).catch(e=>{console.error(e);console.error('POSTS',JSON.stringify(posts.map(p=>({...p,p:p.p&&p.p.length}))));app.exit(1)});
