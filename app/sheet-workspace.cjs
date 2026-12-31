'use strict';
// 시스템 브라우저에서 제한 시간 동안 여는 업무 시트 화면입니다.
// 구글 로그인·쿠키·셀은 브라우저에서만 처리합니다. PC 밖에 페이지를 제공하지 않습니다.
const http=require('node:http');
const {randomBytes,randomInt}=require('node:crypto');
const escapeHtml=s=>String(s).replace(/[&<>"']/g,ch=>'&#'+ch.charCodeAt(0)+';');
function workspacePage({book,tab,account,folders},nonce) {
  if(!/^[a-zA-Z0-9_-]{10,180}$/.test(book.id)||!book.tabs.some(t=>t.tab===tab)||
     !/^[^@\s]+@[^@\s]+$/.test(account))throw Error('invalid');
  const groups=new Map(),paths=new Map();
  if(Array.isArray(folders))for(const t of folders.slice(0,2000)){
    if(Number.isInteger(t?.tab)&&typeof t.path==='string'&&t.path.length<=1620)paths.set(t.tab,t.path);
  }
  const url=new URL('https://docs.google.com/spreadsheets/d/'+book.id+'/edit');
  url.searchParams.set('authuser',account);
  function href(gid){
    if(!Number.isInteger(gid)||gid<0||gid>2147483647)throw Error('invalid');
    url.searchParams.set('gid',gid);
    url.hash='gid='+gid;
    return escapeHtml(url.href);
  }
  for(const t of book.tabs){
    const parts=(paths.get(t.tab)||'').split('/').map(x=>x.trim()).filter(Boolean).slice(0,20);
    if(!parts.length)parts.push('담당 미정');
    let level=groups,node;
    for(const label of parts){
      if(!level.has(label))level.set(label,{label,children:new Map(),tabs:[],selected:false});
      node=level.get(label);
      node.selected||=t.tab===tab;
      level=node.children;
    }
    node.tabs.push({...t,path:parts.join(' › ')});
  }
  function tree(level){
    return [...level.values()].sort((a,b)=>Number(b.selected)-Number(a.selected)||a.label.localeCompare(b.label,'ko'))
     .map(g=>'<details open><summary>'+escapeHtml(g.label)+'</summary>'+tree(g.children)+
       g.tabs.map(t=>'<a target="sheet" data-path="'+escapeHtml(t.path)+'" href="'+href(t.tab)+'"'+
       (t.tab===tab?' aria-current="true"':'')+'>'+escapeHtml(t.name)+'</a>').join('')+'</details>').join('');
  }
  const links=tree(groups);
  const start=href(tab);
  return String.raw`<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>업무 대시보드 · 구글 시트</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;display:flex;flex-direction:column;height:100vh;height:100dvh;color:#263c55;font:14px/1.5 "Malgun Gothic",system-ui,sans-serif}
header{display:flex;gap:14px;align-items:center;padding:5px 14px;border-bottom:1px solid #d5dfe8}
strong{white-space:nowrap}header span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button,input{font:inherit;color:inherit;border:1px solid #bccbd9;border-radius:4px;background:white;padding:6px 10px;min-height:36px}
button,summary{cursor:pointer}a{color:#375979;text-underline-offset:3px}
:focus-visible{outline:2px solid #38658e;outline-offset:-2px}header a{padding:7px 2px;white-space:nowrap}
main{display:flex;min-height:0;flex:1;position:relative}
nav{background:#fff;display:flex;flex-direction:column;flex:0 0 clamp(216px,19vw,306px);min-width:0;padding:14px;border-right:1px solid #d5dfe8}
nav input{width:100%;margin-bottom:9px}#list{overflow:auto;min-height:0;flex:1;scrollbar-width:thin}
details details{padding-left: min(4%,10px);border-left:1px solid #dae2ec}summary{font-weight:bold;padding:7px 4px;overflow-wrap:anywhere}
details a{display:block;margin-left:7px;border-left:1px solid #dae2ec;text-decoration:none;padding:7px 10px;overflow-wrap:anywhere}
a[aria-current]{background:#eaf0f6;box-shadow:inset 2px 0 #466585;font-weight:bold;color:#213e60}
button:hover,details a:hover{background:#eef4f9}
#picked{font-size:13px;color:#48627d;padding:0 0 6px;overflow-wrap:anywhere;max-height:15vh;overflow:auto}footer{border-top:1px solid #e1e7ed;margin-top:10px;padding-top:9px;font-size:13px;color:#50637a;word-break:keep-all}
iframe{display:block;border:0;flex:1;min-width:0;height:100%;width:100%}
[hidden]{display:none!important}
#zoom{white-space:nowrap}
body.expanded header{position:fixed;top:6px;right:8px;z-index:1;padding:0;border:0}
body.expanded header>:not(#zoom){display:none}
body.expanded #zoom{box-shadow:0 1px 4px #20374930}
@media(max-width:480px){header span{display:none}header #direct{margin-left:auto}}
@media(max-width:899px){header{gap:8px;padding:4px 8px}header strong{display:none}header a,button,input,summary,details a{min-height:44px;display:flex;align-items:center}summary{display:list-item;padding:11px 4px}
nav{position:absolute;inset:0 auto 0 0;width:min(88vw,330px);box-shadow:5px 0 15px #20374920}}
</style></head><body>
<header><button id="toggle" aria-controls="nav" aria-expanded="false">탭 목록</button><strong>업무 대시보드</strong>
<span>${escapeHtml(book.name)}</span><button type="button" id="zoom" aria-pressed="false" title="창 전체로 보기">확대</button><a id="direct" href="${start}" target="_blank" rel="noopener noreferrer" title="원본이 보이지 않으면 구글에서 직접 여세요">선택한 탭 열기 ↗</a></header>
<main><nav id="nav" hidden aria-label="업무 시트"><input type="search" id="find" placeholder="담당자·폴더·탭 찾기" aria-label="담당자·폴더·탭 찾기">
<div id="picked" role="status"></div><div id="list">${links}<p hidden id="empty" role="status">일치하는 탭이 없어요.</p></div>
<footer>시트 아래에서 바꾼 탭은 목록에 반영되지 않아요. 새로고침은 10분 안에 가능해요. 편집하면 원본에 저장돼요. 공용 PC에서는 이 창을 닫고 구글에서도 로그아웃하세요.</footer></nav>
<iframe name="sheet" title="구글 시트 원본" src="${start}" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms"></iframe></main>
<script nonce="${nonce}">
const el=id=>document.getElementById(id),nav=el('nav'),toggle=el('toggle'),find=el('find'),narrow=matchMedia('(max-width:899px)');
function show(yes){
 nav.hidden=!yes;toggle.setAttribute('aria-expanded',String(yes));
 if(yes)nav.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
}
show(!narrow.matches);
toggle.onclick=()=>{show(nav.hidden);if(!nav.hidden)find.focus()};
const zoom=el('zoom');
let priorOpen=false,priorNarrow=false;
function expand(yes){
 if(yes){priorOpen=!nav.hidden;priorNarrow=narrow.matches}
 document.body.classList.toggle('expanded',yes);
 show(!yes&&(priorNarrow===narrow.matches?priorOpen:!narrow.matches));
 zoom.setAttribute('aria-pressed',String(yes));zoom.textContent=yes?'축소':'확대';
 zoom.title=yes?'원래 크기로 돌아가기':'창 전체로 보기';
 zoom.focus({preventScroll:true});
}
zoom.onclick=()=>expand(!document.body.classList.contains('expanded'));
narrow.onchange=()=>show(!narrow.matches&&!document.body.classList.contains('expanded'));
document.onkeydown=e=>{
 if(e.key!=='Escape')return;
 if(document.body.classList.contains('expanded'))expand(false);
 else if(!nav.hidden){show(false);toggle.focus()}
};
let before;
const groups=[...nav.querySelectorAll('details')],links=[...nav.querySelectorAll('a')];
function picked(a){
 el('picked').textContent='목록에서 선택 · '+a.textContent;
 el('direct').href=a.href;
 el('direct').title=a.textContent+' 탭을 구글에서 열기';
}
const first=nav.querySelector('[aria-current]');
const restored=links.find(a=>a.hash===location.hash);
if(restored&&restored!==first){
 first.removeAttribute('aria-current');restored.setAttribute('aria-current','true');
 document.querySelector('iframe').src=restored.href;
 if(!nav.hidden)restored.scrollIntoView({block:'nearest'});
}
picked(restored||first);
find.oninput=()=>{
 const q=find.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
 if(q.length&&!before)before=new Set(groups.filter(g=>g.open));
 for(const a of links)a.hidden=!q.every(word=>(a.dataset.path+' '+a.textContent).toLocaleLowerCase().includes(word));
 for(const g of groups){
  g.hidden=!g.querySelector('a:not([hidden])');
  if(q.length)g.open=!g.hidden;
  else if(before)g.open=before.has(g);
 }
 if(!q.length)before=null;
 el('empty').hidden=links.some(a=>!a.hidden);
};
find.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&find.value.trim())links.find(a=>!a.hidden)?.click()};
nav.onclick=e=>{
 const a=e.target.closest('a');if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
 nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
 a.setAttribute('aria-current','true');picked(a);history.replaceState(null,'',a.hash);
 if(narrow.matches){show(false);toggle.focus()}
};
</script></body></html>`;
}
function launchWorkspace(data,{signal,active,openExternal,timeout=45000,refreshFor=0,revalidate}){
 const path='/'+randomBytes(24).toString('hex'),nonce=randomBytes(18).toString('base64url');
 const page=workspacePage(data,nonce);
 return new Promise((resolve,reject)=>{
  let done=false,opened=false,checking=false,host,attempts=0;
  const server=http.createServer(async(req,res)=>{
   if(done||req.method!=='GET'||req.headers.host!==host||req.url!==path||
      (req.headers['sec-fetch-dest']&&req.headers['sec-fetch-dest']!=='document')){
     res.writeHead(404,{'Cache-Control':'no-store'}).end();return;
   }
   if(signal.aborted||!active()){res.writeHead(403).end();return finish(false)}
   if(opened){
    if(checking||req.headers['sec-fetch-site']==='cross-site'){
     res.writeHead(403,{'Cache-Control':'no-store'}).end();return;
    }
    checking=true;
    let ok=false;
    try{ok=await revalidate()}catch{}finally{checking=false}
    if(done||!ok||signal.aborted||!active()){
     res.writeHead(403,{'Cache-Control':'no-store'}).end();return finish(false);
    }
   }
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Connection':'close','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'none'; frame-src https://docs.google.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'"});
   res.end(page);
   if(!opened&&refreshFor>0&&typeof revalidate==='function'){
    opened=true;clearTimeout(timer);
    timer=setTimeout(cancel,Math.min(600000,refreshFor));timer.unref();server.unref();
    resolve({opened:true});
   }else if(!opened)finish(true);
  });
  const cancel=()=>finish(false);let timer=setTimeout(cancel,timeout);
  function finish(ok){
   if(done)return;
   done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);
   server.close();server.closeIdleConnections();
   if(opened)return;
   if(ok)resolve({opened:true});else reject(Error('workspace'));
  }
  function listen(){
   if(done||signal.aborted||++attempts>10)return cancel();
   server.listen(randomInt(49152,65536),'127.0.0.1');
  }
  server.on('error',err=>{if(!host&&['EADDRINUSE','EACCES'].includes(err.code))listen();else cancel()});
  server.on('listening',async()=>{
   if(done){server.close();return}
   if(signal.aborted||!active())return cancel();
   host='127.0.0.1:'+server.address().port;
   try{await openExternal('http://'+host+path)}catch{cancel()}
  });
  signal.addEventListener('abort',cancel,{once:true});listen();
 });
}

// ---------------------------------------------------------------------------
// 대시보드 창 안의 구글 시트 (나나 결정 2026-12-23)
// 구글 시트 편집 화면을 대시보드 창의 본문 자리에 WebContentsView로 겹쳐 놓습니다.
// - 로그인과 쿠키는 계정별로 나눈 저장 공간(partition)에만 남고, 대시보드 화면과 섞이지 않습니다.
// - 구글 주소 밖으로 가는 이동은 막고 기본 브라우저로 엽니다.
// - 다만 구글 로그인 화면이 학교(교육청) 통합 로그인으로 넘기는 동안에는 그 화면을 이 창 안에서 이어 갑니다(나나 요청 2026-12-24).
//   교육청이 내준 계정은 구글이 로그인을 교육청 화면에 맡기므로, 막으면 이 창에서는 로그인할 길이 없습니다.
//   구글 화면으로 돌아오면 다시 구글 주소만 받습니다. 붙여넣기 권한은 그동안에도 구글 주소에만 줍니다.
// - 브라우저 이름(User-Agent)이나 보안 헤더는 건드리지 않습니다. 구글이 이 창의 로그인을 받지 않으면
//   그대로 알리고, 화면이 브라우저로 여는 길을 보여 줍니다.
const ZOOMS=[0.5,0.67,0.75,0.8,0.9,1,1.1,1.25,1.5,1.75,2];
// 통합 로그인 화면이 따로 여는 창(인증서·간편인증)은 한 번에 이만큼만 받는다.
const POPS=3;
// 기관 주소를 가를 때 쓰는 ‘.kr’의 둘째 자리 이름(누구나 그 아래에 주소를 만들 수 있는 것). 여기 없는 ‘abc.kr’은 그 자체가 기관 주소다.
const KR2=new Set(['co','go','or','ac','re','ne','pe','hs','ms','es','sc','kg','mil','seoul','busan','daegu','incheon','gwangju','daejeon','ulsan','gyeonggi','gangwon','chungbuk','chungnam','jeonbuk','jeonnam','gyeongbuk','gyeongnam','jeju','sejong']);
function googleUrl(value){
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return false;
    // 구글 시트·드라이브·로그인이 거치는 구글 주소만 받습니다(나라별 로그인 주소 포함).
    return /^(?:[a-z0-9-]+\.)*google\.com$/.test(u.hostname)||/^accounts\.google\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(u.hostname)||
      u.hostname==='accounts.youtube.com';
  }catch{return false}
}
// 구글이 '안전하지 않은 브라우저 또는 앱'이라며 로그인을 받지 않을 때 가는 주소입니다.
const refusedUrl=value=>{
  try{const u=new URL(value);return /^accounts\./.test(u.hostname)&&/\/signin\/(?:v\d+\/)?rejected|\/v\d+\/signin\/rejected|disallowed_useragent/.test(u.pathname+u.search)}
  catch{return false}
};
function sheetUrl(id,tab){
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{10,180}$/.test(id)||!Number.isInteger(tab)||tab<0||tab>2147483647)throw Error('invalid');
  return 'https://docs.google.com/spreadsheets/d/'+id+'/edit#gid='+tab;
}
// 통합 로그인 화면에서 아이디·비밀번호 칸을 찾는 글(쪽 안에서 돈다). 비밀번호 칸이 꼭 하나 보일 때만 로그인 화면으로 본다
// (둘이면 비밀번호 바꾸기 화면일 수 있다). 아이디 칸은 그 앞의 글 칸 가운데 가장 가까운 것이다.
const LOGIN_FIND=`const vis=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>1&&r.height>1&&s.visibility!=='hidden'&&s.display!=='none'&&!e.disabled&&!e.readOnly};
const pws=[...document.querySelectorAll('input[type=password]')].filter(vis);
const p=pws.length===1?pws[0]:null,box=p?(p.form||document):null,all=box?[...box.querySelectorAll('input')].filter(vis):[];
const u=p?all.slice(0,all.indexOf(p)).reverse().find(e=>['text','email','tel',''].includes((e.getAttribute('type')||'').toLowerCase()))||null:null;
const about=p?[p.name,p.id,p.placeholder,p.getAttribute('aria-label')||'',p.getAttribute('autocomplete')||'',...[...(p.labels||[])].map(e=>e.textContent)].join(' '):'';
const other=/인증서|공동\\s*인증|간편\\s*인증|현재\\s*비밀번호|기존\\s*비밀번호|새\\s*비밀번호|비밀번호\\s*(확인|변경)|\\bpin\\b|new-password|one-time/i.test(about);
// 단추의 이름(그림 단추는 대신 적어 둔 말). ‘보기’처럼 비밀번호를 보여 주는 단추와 이름 없는 단추는 세지 않는다.
const label=e=>((e.matches('input')?e.value:e.textContent)||'').trim()||(e.getAttribute('aria-label')||e.alt||e.querySelector('img')?.alt||e.title||'').trim();
const btns=e=>[...e.querySelectorAll('button,input[type=submit],input[type=button],input[type=image],[role=button]')].filter(vis);
// 아이디 칸이 없을 때, 화면에 저장한 아이디가 적힌 로그인 화면인지 본다. 비밀번호 칸과 단추를 함께 담은 가장 가까운 자리를 찾아,
// 그 단추가 ‘로그인’이면 화면 전체에서, ‘다음’·‘확인’이면 그 자리에서만 아이디를 찾는다(‘확인’은 묶음(form) 안에서만).
// 화면 위쪽에 적힌 내 아이디만으로는 넣지 않는다(문서 비밀번호, 비밀번호 확인 화면).
const shows=name=>{const real=e=>btns(e).map(label).filter(t=>t&&!/보기|표시|숨기|지우기|show|hide|clear/i.test(t)),end=box===document?document.body:box;
  let near=p.parentElement;while(near&&near!==end&&!real(near).length)near=near.parentElement;
  if(!near||near===document.body)return false;
  const names=real(near),login=names.some(t=>/^(로그인(하기)?|login|log\\s*in|sign\\s*in)$/i.test(t));
  if(!login&&box===document&&!names.some(t=>/^(다음|next)$/i.test(t)))return false;
  const at=login?end:near,t=[at.innerText,...[...at.querySelectorAll('input:not([type=password])')].map(e=>e.value)].join(' ');
  return t.split(/[^A-Za-z0-9._@-]+/).some(x=>x===name||x.split('@')[0]===name)};`;
const loginStep={
  // 아이디 칸이 없으면 화면에 저장한 아이디가 적혀 있을 때만 로그인 화면으로 본다(인증서 비밀번호, 현재 비밀번호 확인 화면에는 넣지 않는다).
  user:name=>`(()=>{${LOGIN_FIND}if(!p||other)return 'form';if(!u)return shows(${JSON.stringify(name)})?'nouser':'form';u.focus();u.select();return document.activeElement===u?'ok':'focus'})()`,
  pass:()=>`(()=>{${LOGIN_FIND}if(!p||other)return 'form';p.focus();p.select();return document.activeElement===p?'ok':'focus'})()`,
  // 넣은 글자 수만 돌려준다(값 자체는 쪽 밖으로 꺼내지 않는다).
  size:which=>`(()=>{${LOGIN_FIND}const e=${which==='user'?'u':'p'};return e?e.value.length:-1})()`,
  // 글자 넣기가 먹지 않은 화면에서는 값을 직접 넣고, 화면이 알아채게 입력 사건을 보낸다.
  set:(which,text,at)=>`(()=>{if(location.origin!==${JSON.stringify(at)})return -1;${LOGIN_FIND}const e=${which==='user'?'u':'p'};if(!e)return -1;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(text)});
    e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return e.value.length})()`,
  // 로그인 화면에 ‘로그인 유지’ 칸이 있으면 켠다(저장할 때 그렇게 고른 경우에만).
  stay:`(()=>{${LOGIN_FIND}if(!box)return false;const word=/로그인\\s*(상태\\s*)?유지|자동\\s*로그인|keep|remember|stay/i;
    const c=[...box.querySelectorAll('input[type=checkbox]')].find(e=>!e.disabled&&word.test([e.name,e.id,e.getAttribute('aria-label')||'',e.labels?.[0]?.textContent||'',e.closest('label')?.textContent||''].join(' ')));
    if(!c)return false;if(!c.checked)c.click();return c.checked})()`,
  // 로그인 단추를 한 번만 누른다. 단추를 찾지 못하면 'enter'를 돌려주고, 본체가 비밀번호 칸에서 Enter를 누른다.
  // 본체가 누른 Enter가 닿지 않았을 때(창이 앞에 있지 않을 때)만 쪽 안에서 Enter 사건을 보낸다. 두 번 누르지 않는다.
  enter:`(()=>{${LOGIN_FIND}if(window.__wdEnter!==false||!p)return false;window.__wdEnter=true;
    for(const type of ['keydown','keypress','keyup'])p.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));return true})()`,
  go:`(()=>{${LOGIN_FIND}if(!p)return 'form';const word=/로그인|login|log\\s*in|sign\\s*in/i;
    const list=btns(box);
    const b=list.find(e=>e.type==='submit'&&p.form&&e.form===p.form)||list.find(e=>word.test(label(e))&&label(e).length<=12);
    if(!b){
      if(p.form&&typeof p.form.requestSubmit==='function'){p.form.requestSubmit();return 'form-submit'}
      // 본체가 누르는 Enter가 닿았는지 알 수 있게 한 번만 듣는다.
      p.focus();window.__wdEnter=false;p.addEventListener('keydown',e=>{if(e.key==='Enter')window.__wdEnter=true},{once:true,capture:true});
      return 'enter'}
    if(p.form&&b.form===p.form&&typeof p.form.requestSubmit==='function'&&(b.type==='submit')){p.form.requestSubmit(b);return 'form-submit'}
    b.click();return 'button'})()`
};
// 창 안에서 여는 구글폼의 세 가지 화면: 질문 고치기, 응답하기(파일 번호), 응답하기(게시한 응답자 주소의 번호).
const FORMS={formEdit:['','/edit'],formView:['','/viewform'],formLink:['e/','/viewform']};
function docUrl(id,tab,kind){
  if(kind===undefined)return sheetUrl(id,tab);
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{10,180}$/.test(id))throw Error('invalid');
  // 학교 공유 폴더를 구글 드라이브 화면 그대로 연다(나나 요청 2026-12-30: 학교 계정으로 통일).
  if(kind==='folder')return 'https://drive.google.com/drive/folders/'+id;
  if(!Object.hasOwn(FORMS,kind))throw Error('invalid');
  return 'https://docs.google.com/forms/d/'+FORMS[kind][0]+id+FORMS[kind][1];
}
function embedSheets({window,partition,openExternal,notify,View,keep,trusted=googleUrl,urlFor=docUrl}){
  // sso: 학교 통합 로그인 화면을 거치는 중이면 그 화면의 주소(호스트). last: 가장 최근에 받아들인 이동의 주소.
  // home: 구글 로그인 화면이 처음 넘긴 통합 로그인 화면의 기관 주소. 로그인 동안에는 이 기관 안의 이동만 창 안에서 잇는다. away: 그 밖으로 가려다 막힌 주소.
  // pops: 통합 로그인 화면이 따로 연 창. 로그인하는 동안, 그 기관 주소만 받고, 구글 화면으로 돌아오면 닫는다.
  // sent: 밖으로 가는 주소(away)를 기본 브라우저가 실제로 열었는지(true/false). 아직 모르면 null. full: 인증 창이 꽉 차 더 열지 못했다.
  let view=null,owner=null,space='',doc=null,zoom=1,fail='',loading=false,shown=false,created=0,sso='',last='',home='',away='',sent=null,full=false,pops=[],stowed=false;
  // 저장해 둔 통합 로그인 아이디(나나 요청 2026-12-24). meta: 저장한 화면의 주소와 가린 아이디(비밀번호는 넣을 때만 읽는다).
  // tries: 저장한 것으로 로그인을 누른 횟수. 문서 화면에 들어오면(로그인이 되면) 0으로 돌린다. 두 번 안 되면 계정이 잠기지 않게 멈춘다.
  let meta,tries=0,filling=false;
  const vault=()=>{try{return keep?.()||null}catch{return null}};
  const mask=user=>{const s=String(user||'');return s.slice(0,Math.min(2,Math.max(1,s.length-1)))+'***'};
  const saved=()=>{
    if(meta!==undefined)return meta;
    meta=null;
    try{const r=vault()?.read();
      if(r&&r.v===1&&typeof r.origin==='string'&&/^https:\/\/[^/@\s]+$/.test(r.origin)&&typeof r.user==='string'&&r.user&&typeof r.secret==='string'&&r.secret)meta={origin:r.origin,user:mask(r.user)}}catch{}
    return meta;
  };
  // 지금 창 안 화면의 주소(https, 계정·비밀번호가 든 주소 제외). 통합 로그인 화면이 아닐 때는 빈 글.
  const loginAt=()=>{
    if(!alive()||!sso)return '';
    try{const wc=view.webContents,u=new URL(wc.getURL());
      if(u.protocol!=='https:'||u.username||u.password||trusted(u.href))return '';
      const frame=wc.mainFrame?.origin;
      return frame&&frame!==u.origin?'':u.origin}catch{return ''}
  };
  const loginState=()=>{
    const at=loginAt();if(!at||!vault())return {};
    const m=saved();
    return m&&m.origin===at?{login:'saved',loginUser:m.user,...(tries>=2?{loginStop:true}:{}),...(filling?{loginBusy:true}:{})}:{login:m?'other':'none'};
  };
  const closePops=()=>{const list=pops;pops=[];for(const p of list){try{if(!p.isDestroyed())p.close()}catch{}}};
  // ‘sso.school.example’ → ‘school.example’, ‘login.office.go.kr’ → ‘office.go.kr’. 가릴 수 없으면 좁게(주소 전체로) 본다.
  // ‘.kr’은 둘째 자리가 공용 이름(go·co·ac·seoul…)일 때만 세 마디로 본다. ‘sso.abc.kr’과 ‘auth.abc.kr’은 같은 기관(abc.kr)이다.
  // 다른 두 글자 나라 주소는 목록이 없으므로 좁게 본다(둘째 자리가 세 글자 이하면 세 마디).
  const siteOf=host=>{const p=String(host||'').toLowerCase().split('.').filter(Boolean);if(p.length<=2)return p.join('.');
    const three=p.at(-1)==='kr'?KR2.has(p.at(-2)):p.at(-1).length===2&&p.at(-2).length<=3;
    return p.slice(three?-3:-2).join('.')};
  const alive=()=>!!view&&!view.webContents.isDestroyed()&&!!owner&&!owner.isDestroyed();
  const snapshot=()=>({available:true,open:alive(),id:doc?.id,tab:doc?.tab,...(doc?.kind?{kind:doc.kind}:{}),zoom,fail,loading,visible:shown,created,
    signin:alive()&&(!!sso||/^accounts\./.test(hostOf(view.webContents.getURL()))),...(alive()&&sso?{sso}:{}),...(alive()&&sso&&away?{away,...(sent===null?{}:{awaySent:sent})}:{}),
    ...(alive()&&pops.length?{popup:pops.length}:{}),...(alive()&&sso&&full?{popupFull:true}:{}),...loginState()});
  const hostOf=value=>{try{return new URL(value).hostname}catch{return ''}};
  const tell=()=>{try{notify?.(snapshot())}catch{}};
  function hide(){
    if(!alive())return;
    if(shown){shown=false;view.setVisible(false);try{owner.webContents.focus()}catch{}}
  }
  function close(){
    const v=view,w=owner;
    closePops();
    // 저장한 아이디가 밖에서 지워졌을 수 있으니(자료를 지우며 나가기) 다음에 열 때 다시 읽는다.
    meta=undefined;
    view=null;owner=null;doc=null;fail='';loading=false;shown=false;sso='';last='';home='';away='';sent=null;full=false;stowed=false;
    if(!v)return;
    try{if(w&&!w.isDestroyed())w.contentView.removeChildView(v)}catch{}
    try{if(!v.webContents.isDestroyed())v.webContents.close()}catch{}
  }
  // 밖으로 가는 주소는 이 창에서 열지 않고 기본 브라우저에 맡깁니다. 열었는지(true)·못 열었는지(false)를 돌려줍니다.
  function outside(url){
    if(!/^https:\/\//i.test(url))return Promise.resolve(false);
    return Promise.resolve().then(()=>openExternal(url)).then(()=>true,()=>false);
  }
  // 통합 로그인 중에 밖으로 보낸 주소는, 브라우저가 실제로 열었는지 결과를 받은 뒤에 화면에 알립니다.
  function leave(url,host){
    const mine=view,at=host.slice(0,80);
    away=at;sent=null;tell();
    outside(url).then(ok=>{if(view===mine&&away===at){sent=ok;tell()}});
  }
  function make(win,name){
    close();
    view=new View({webPreferences:{partition:name,contextIsolation:true,nodeIntegration:false,sandbox:true,
      webSecurity:true,spellcheck:false,devTools:false}});
    if(space!==name){meta=undefined;tries=0}
    owner=win;space=name;zoom=1;created++;
    const wc=view.webContents,mine=view;
    const current=()=>view===mine;
    // 붙여넣기에 필요한 클립보드만 구글 화면에 허용하고 위치·알림·카메라 같은 요청은 받지 않습니다.
    wc.session.setPermissionRequestHandler((source,permission,done,details)=>
      done(['clipboard-read','clipboard-sanitized-write'].includes(permission)&&trusted(details?.requestingUrl||source?.getURL()||'')));
    // 비밀번호 같은 값이 주소에 들어 있지 않은 https 주소만 통합 로그인 화면으로 받습니다.
    const plain=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}};
    // 새 창은 열지 않는 것이 기본이다. 통합 로그인 화면(home 기관)에 있는 동안, 그 기관의 https 주소나 빈 창만 따로 연다(인증서·간편인증 창).
    // 따로 연 창에는 대시보드 기능을 붙이지 않고(preload 없음), 구글 화면과 같은 저장 공간·같은 격리 설정을 쓴다.
    wc.setWindowOpenHandler(({url})=>{
      if(!current())return {action:'deny'};
      const here=wc.getURL(),host=hostOf(url);
      const login=!!home&&!trusted(here)&&siteOf(hostOf(here))===home;
      if(login&&pops.length<POPS&&(url===''||url==='about:blank'||plain(url)&&siteOf(host)===home))return {action:'allow',overrideBrowserWindowOptions:{
        parent:owner,width:520,height:700,minWidth:320,minHeight:320,show:!stowed,autoHideMenuBar:true,fullscreenable:false,minimizable:false,
        webPreferences:{partition:space,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,spellcheck:false,devTools:false}}};
      // 같은 기관의 창인데 이미 꽉 찼으면 밖으로 보내지 않는다(브라우저에서 열린 인증 창은 이 로그인과 이어지지 않는다).
      if(login&&(url===''||url==='about:blank'||plain(url)&&siteOf(host)===home)){full=true;tell();return {action:'deny'}}
      // 드라이브 폴더 화면에서 파일을 열면 구글이 새 창을 띄운다. 구글 주소면 바깥 브라우저가 아니라 이 창에서 이어 연다.
      if(doc?.kind==='folder'&&trusted(here)&&trusted(url)){wc.loadURL(url).catch(()=>{});return {action:'deny'}}
      if(login&&host)leave(url,host);else outside(url);
      return {action:'deny'};
    });
    wc.on('did-create-window',pop=>{
      const site=home;
      if(!current()||!site||pops.length>=POPS){try{pop.close()}catch{}return}
      pops.push(pop);
      try{pop.setMenu(null)}catch{}
      const pw=pop.webContents;
      // 따로 연 창이 또 여는 창은 받지 않고, 그 기관 밖으로 가는 이동도 받지 않는다.
      pw.setWindowOpenHandler(({url:next})=>{outside(next);return {action:'deny'}});
      const stay=(event,next)=>{
        if(plain(next)&&siteOf(hostOf(next))===site)return;
        event.preventDefault();
        if(current()&&home===site&&hostOf(next))leave(next,hostOf(next));else outside(next);
      };
      pw.on('will-navigate',stay);
      pw.on('will-redirect',stay);
      pop.once('closed',()=>{pops=pops.filter(p=>p!==pop);full=false;if(current())tell()});
      tell();
    });
    const guard=(event,url)=>{
      if(!current())return;
      if(trusted(url)){last=url;if(/^accounts\./.test(hostOf(url)))home='';return}
      // 구글 로그인 화면(accounts.google…)이 넘긴 이동과, 그렇게 들어간 통합 로그인 기관(home) 안의 이동만 이 창에서 이어 갑니다.
      // 통합 로그인 화면에 있더라도 그 기관 밖의 주소는 이 창에서 열지 않고 기본 브라우저로 보냅니다.
      const from=last||wc.getURL(),host=hostOf(url);
      const start=!home&&trusted(from)&&/^accounts\./.test(hostOf(from));
      if(plain(url)&&(start||!!home&&siteOf(host)===home)){if(start)home=siteOf(host);sso=host;away='';sent=null;last=url;tell();return}
      event.preventDefault();
      if((home||sso)&&host)leave(url,host);else outside(url);
    };
    wc.on('will-navigate',guard);
    wc.on('will-redirect',guard);
    wc.on('did-start-loading',()=>{if(current()){loading=true;tell()}});
    wc.on('did-stop-loading',()=>{if(current()){loading=false;tell()}});
    wc.on('did-navigate',(_,url)=>{
      if(!current())return;
      // 주소가 바뀌어도 보던 확대 비율을 그대로 둡니다.
      try{wc.setZoomFactor(zoom)}catch{}
      // 구글 화면으로 돌아오면 통합 로그인은 끝난 것이다. 그 뒤로는 다시 구글 주소만 받는다.
      last=url;
      if(trusted(url)){sso='';home='';away='';sent=null;full=false;closePops()}
      else{sso=hostOf(url);home=home||siteOf(sso)}
      if(refusedUrl(url)){fail='blocked';hide()}
      else if(doc&&/^docs\./.test(hostOf(url))){
        // 로그인을 마치고 문서 화면에 처음 들어오면 로그인 정보를 바로 디스크에 적습니다(PC가 갑자기 꺼져도 남게).
        if(!doc.entered)try{Promise.resolve(wc.session.cookies?.flushStore?.()).catch(()=>{})}catch{}
        doc.entered=true;
        // 문서 화면까지 들어왔을 때만 로그인이 된 것이다. 구글 로그인 화면을 거쳐 온 것만으로는 횟수를 되돌리지 않는다(계정 잠김 방지).
        tries=0;
      }
      tell();
    });
    wc.on('did-navigate-in-page',(_,url,main)=>{
      if(!current()||!main||!doc||doc.kind)return;
      // 구글 화면 안에서 다른 탭으로 옮기면 그 탭 번호를 기억합니다.
      const gid=/[#&?]gid=(\d{1,10})/.exec(url)?.[1];
      if(gid!==undefined&&+gid<=2147483647&&+gid!==doc.tab){doc.tab=+gid;tell()}
    });
    wc.on('did-fail-load',(_,code,__,___,main)=>{
      // -3은 다른 주소로 넘어가며 앞의 읽기를 그만둔 것이라 실패가 아닙니다.
      if(!current()||!main||code===-3||fail)return;
      fail='network';loading=false;hide();tell();
    });
    wc.on('render-process-gone',()=>{if(current()){fail='crashed';loading=false;hide();tell()}});
    try{view.setBackgroundColor('#ffffff')}catch{}
    view.setVisible(false);
    win.contentView.addChildView(view);
    win.once('closed',()=>{if(owner===win)close()});
  }
  async function handle(op,x={}){
    const win=window();
    if(!win||win.isDestroyed())return {error:'window'};
    if(owner&&owner!==win)close();
    if(op==='state')return snapshot();
    if(op==='open'){
      let url;
      try{url=urlFor(x.id,x.tab,x.kind)}catch{return {error:'invalid'}}
      const name=partition();
      if(typeof name!=='string'||!name)return {error:'account'};
      if(!alive()||space!==name){make(win,name);if(ZOOMS.includes(x.zoom))zoom=x.zoom}
      const same=doc?.id===x.id&&doc.kind===x.kind&&!fail;
      if(!same||doc.tab!==x.tab){
        // 같은 문서의 다른 탭은 주소의 # 뒤만 바뀌므로 화면을 새로 읽지 않습니다.
        if(!same){doc={id:x.id,tab:x.tab,kind:x.kind,entered:false};fail='';sso='';last='';home='';away='';sent=null;full=false;closePops()}
        else doc.tab=x.tab;
        view.webContents.loadURL(url).catch(()=>{});
      }
      return snapshot();
    }
    // 저장해 둔 통합 로그인 아이디 지우기는 화면이 닫혀 있어도 된다.
    if(op==='loginForget'){
      try{vault()?.clear()}catch{return {error:'storage'}}
      meta=null;tries=0;tell();
      return {...snapshot(),forgot:true};
    }
    if(!alive())return {error:'closed'};
    const wc=view.webContents;
    if(op==='loginSave'){
      // 지금 보이는 통합 로그인 화면의 주소에 묶어 저장한다. 구글 화면이나 따로 연 창에서는 저장하지 않는다.
      const at=loginAt(),store=vault();
      if(!at)return {error:'origin'};
      if(!store)return {error:'storage'};
      const clean=v=>typeof v==='string'&&v.length>=1&&v.length<=200&&!/[\u0000-\u001f\u007f]/.test(v);
      if(!x||typeof x!=='object'||!clean(x.user)||!clean(x.secret)||x.user!==x.user.trim())return {error:'invalid'};
      try{store.write({v:1,origin:at,user:x.user,secret:x.secret,stay:x.stay===true})}catch{return {error:'storage'}}
      meta={origin:at,user:mask(x.user)};tries=0;
      if(x.go!==true){tell();return snapshot()}
      op='loginFill';
    }
    if(op==='loginFill'){
      const at=loginAt(),m=saved();
      if(!at||!m||m.origin!==at)return {error:'origin'};
      if(filling)return {error:'busy'};
      if(tries>=2)return {error:'stopped'};
      let rec;
      try{rec=vault()?.read()}catch{return {error:'storage'}}
      if(!rec||rec.origin!==at||typeof rec.user!=='string'||typeof rec.secret!=='string')return {error:'origin'};
      const mine=view,still=()=>view===mine&&alive()&&loginAt()===at;
      const run=code=>wc.executeJavaScript(code,true);
      // 한 칸을 채운다: 칸을 고르고, 글자를 넣고, 글자 수가 맞는지 본다. 안 맞으면 값을 직접 넣는다.
      const put=async(which,text)=>{
        const ready=await run(which==='user'?loginStep.user(text):loginStep.pass());
        if(ready!=='ok')return ready;
        // 글자를 넣기 바로 앞에서 주소를 한 번 더 본다.
        if(!still())return 'moved';
        try{wc.focus()}catch{}
        try{await wc.insertText(text)}catch{}
        if(!still())return 'moved';
        if(await run(loginStep.size(which))!==text.length&&(!still()||await run(loginStep.set(which,text,at))!==text.length))return 'typing';
        return 'ok';
      };
      filling=true;tell();
      let why='';
      try{
        const user=await put('user',rec.user);
        // 아이디 칸이 없는 화면(아이디가 이미 정해진 화면)은 비밀번호만 넣는다.
        if(user!=='ok'&&user!=='nouser')why=user;
        if(!why&&!still())why='moved';
        if(!why){const pass=await put('pass',rec.secret);if(pass!=='ok')why=pass}
        if(!why&&rec.stay===true)await run(loginStep.stay).catch(()=>{});
        if(!why&&!still())why='moved';
        if(!why){
          tries++;
          const how=await run(loginStep.go);
          if(how==='form')why='form';
          else if(how==='enter'){
            try{for(const type of ['keyDown','char','keyUp'])wc.sendInputEvent({type,keyCode:type==='char'?'\r':'Enter'})}catch{}
            await new Promise(r=>setTimeout(r,200));
            if(still())await run(loginStep.enter).catch(()=>{});
          }
        }
      }catch{why=why||'form'}
      finally{filling=false}
      tell();
      if(why)return {error:why==='moved'?'origin':why==='typing'?'typing':'form'};
      return {...snapshot(),filled:true};
    }
    if(op==='bounds'){
      const n=['x','y','width','height'].map(k=>x[k]);
      if(!n.every(v=>Number.isFinite(v)&&v>=0&&v<=20000))return {error:'invalid'};
      // 화면이 보낸 자리를 창 안쪽 크기를 넘지 않게 맞춥니다.
      const scale=win.webContents.getZoomFactor(),[cw,ch]=win.getContentSize();
      const left=Math.min(cw,Math.round(n[0]*scale)),top=Math.min(ch,Math.round(n[1]*scale));
      const box={x:left,y:top,width:Math.max(0,Math.min(cw-left,Math.round(n[2]*scale))),height:Math.max(0,Math.min(ch-top,Math.round(n[3]*scale)))};
      const want=x.visible===true&&!fail&&box.width>=80&&box.height>=80;
      if(want){view.setBounds(box);if(!shown){shown=true;view.setVisible(true)}}
      else hide();
      // 시트 화면을 떠나 다른 메뉴로 가면 따로 연 인증 창도 함께 숨기고, 돌아오면 다시 보인다. 창을 내리거나 알림 창이 덮은 동안에는 그대로 둔다.
      const off=x.active===false;
      if(off!==stowed){stowed=off;for(const p of pops){try{if(!p.isDestroyed()){if(off)p.hide();else p.showInactive()}}catch{}}}
      return {visible:shown,bounds:box};
    }
    if(op==='zoom'){
      const at=ZOOMS.reduce((best,v,i)=>Math.abs(v-zoom)<Math.abs(ZOOMS[best]-zoom)?i:best,0);
      zoom=x.dir==='in'?ZOOMS[Math.min(ZOOMS.length-1,at+1)]:x.dir==='out'?ZOOMS[Math.max(0,at-1)]:1;
      wc.setZoomFactor(zoom);
      return snapshot();
    }
    if(op==='reload'){
      if(!doc)return {error:'closed'};
      if(fail||!trusted(wc.getURL())){fail='';sso='';last='';home='';away='';sent=null;full=false;closePops();doc.entered=false;wc.loadURL(urlFor(doc.id,doc.tab,doc.kind)).catch(()=>{})}
      else wc.reload();
      return snapshot();
    }
    // 지금 로그인한 구글 계정으로 이 문서를 열 수 없을 때(‘액세스 권한 필요’) 구글의 계정 고르기 화면을 거쳐 다시 연다.
    if(op==='account'){
      if(!doc)return {error:'closed'};
      fail='';sso='';last='';home='';away='';sent=null;full=false;closePops();doc.entered=false;
      wc.loadURL('https://accounts.google.com/AccountChooser?continue='+encodeURIComponent(urlFor(doc.id,doc.tab,doc.kind))).catch(()=>{});
      return snapshot();
    }
    if(op==='external'){
      if(!doc)return {error:'closed'};
      // 지금 보던 탭을 기본 브라우저에서 엽니다.
      // 폴더 화면에서는 안에서 연 파일로 옮겨 가 있을 수 있으므로 지금 보고 있는 구글 화면을 연다.
      const roam=doc.kind==='folder',now=roam&&view&&!view.webContents.isDestroyed()?view.webContents.getURL():'';
      const url=roam&&/^https:\/\/(drive|docs)\.google\.com\//.test(now)?now:urlFor(doc.id,doc.tab,doc.kind);
      try{await openExternal(url)}catch{return {error:'browser'}}
      return {opened:true};
    }
    if(op==='close'){close();return snapshot()}
    return {error:'invalid'};
  }
  return {handle,close,snapshot,view:()=>view};
}
module.exports={workspacePage,launchWorkspace,embedSheets,googleUrl,refusedUrl,sheetUrl,docUrl};
