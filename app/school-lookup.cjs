'use strict';
// 주소를 입력받지 않는다. 최초 학교 찾기에서만 표준 브라우저로 신원을 확인한다.
// 브라우저 URL의 fragment는 HTTP로 전송되지 않는다. 같은 PC로만 ID 토큰을 돌려준다.
const {randomBytes}=require('node:crypto');
const http=require('node:http');
const {verify}=require('./school-login.cjs');
const clientId='580946442343-7rc20kudjur3lp7oo65jq4u7k90pttnu.apps.googleusercontent.com';
const endpoint='https://mlrynknummmzeoiymvfr.supabase.co/functions/v1/school-directory';
const origin='http://127.0.0.1:41973',callback=origin+'/oauth/identity';
const random=()=>randomBytes(32).toString('base64url');
function receive({signal,open,loginHint}){
 signal.throwIfAborted();
 const state=random(),nonce=random();
 return new Promise((resolve,reject)=>{
  let done=false;
  const srv=http.createServer({maxHeaderSize:8192,requestTimeout:12000},(req,res)=>{
   const respond=(code,text='')=>{res.writeHead(code,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Connection':'close',
    'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+state+"'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"});res.end(text)};
   if(req.headers.host!==new URL(origin).host||done)return respond(403);
   if(req.method==='GET'&&req.url==='/oauth/identity'){
    return respond(200,'<!doctype html><meta charset="utf-8"><title>업무 대시보드</title><h2>학교 확인 중</h2><script nonce="'+state+'">'+
     "const p=new URLSearchParams(location.hash.slice(1));history.replaceState(null,'',location.pathname);"+
     "const say=m=>document.querySelector('h2').textContent=m;"+
     "fetch('/finish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:p.get('state'),token:p.get('id_token')})})"+
     ".then(r=>say(r.ok?'업무 대시보드로 돌아가 학교를 확인해 주세요.':'다시 로그인해 주세요.')).catch(()=>say('다시 로그인해 주세요.'));</script>");
   }
   if(req.method!=='POST'||req.url!=='/finish'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'||
      !(Number(req.headers['content-length'])<=9000))return respond(403);
   let body='';req.on('data',chunk=>{body+=chunk});
   req.on('end',()=>{
    let data;try{data=JSON.parse(body)}catch{}
    if(done||data?.state!==state)return respond(403);
    if(!data.token){respond(400);finish('cancel');return}
    respond(200);finish(null,{proof:data.token,nonce});
   });
  });
  const cancel=()=>finish('cancel'),timer=setTimeout(()=>finish('timeout'),180000);
  function finish(err,value){
   if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);
   srv.close();if(err)srv.closeAllConnections();
   err?reject(Error(err)):resolve(value);
  }
  signal.addEventListener('abort',cancel,{once:true});
  srv.on('error',()=>finish('busy'));
  srv.listen(41973,'127.0.0.1',async()=>{
   if(done)return srv.close();
   const query=new URLSearchParams({client_id:clientId,redirect_uri:callback,response_type:'id_token',scope:'openid email',
     ...(loginHint?{login_hint:loginHint}:{prompt:'select_account'}),state,nonce,hd:'*'});
   try{await open('https://accounts.google.com/o/oauth2/v2/auth?'+query)}catch{finish('browser')}
  });
 });
}
async function identify(io){
 const {proof,nonce}=await receive(io);
 const p=await verify({clientId},proof,nonce);
 if(!p.hd||!p.email_verified||!p.email?.toLowerCase().endsWith('@'+p.hd))throw Error('account');
 return {proof,nonce,email:p.email.toLowerCase(),sub:p.sub};
}
async function submit(io,identity,params){
 const {proof,nonce}=identity;
 let value;
 try{
  const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
   body:JSON.stringify({proof,nonce,...params}),signal:AbortSignal.any([io.signal,AbortSignal.timeout(35000)])});
  if(!r.ok)throw Error();
  value=await r.json();
 }catch{throw Error('directory')}
 if(value.error)throw Error(value.error);
 return value;
}
async function find(io){
 const identity=await identify(io);
 const result=await submit(io,identity,{op:'find'});
 return {...result.school,email:identity.email,sub:identity.sub};
}
module.exports={find,identify,submit,receive};
