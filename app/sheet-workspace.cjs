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
module.exports={workspacePage,launchWorkspace};
