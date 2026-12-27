'use strict';
// Electron main only. Keep the callback, verifier and access grant out of IPC.
const http=require('node:http');
const {randomBytes,createHash}=require('node:crypto');
const endpoint='https://mlrynknummmzeoiymvfr.supabase.co/functions/v1/setup-oauth';
const redirect='http://localhost:57431/wd/setup';
const scopes='organizations:read projects:read database:read database:write';
const provisionScopes=scopes+' projects:write auth:read auth:write secrets:read secrets:write';
function check(value,reason='oauth'){if(!value)throw Error(reason)}
function receive(open,id,challenge,signal){
 const state=randomBytes(32).toString('base64url');
 const url=new URL('https://api.supabase.com/v1/oauth/authorize');
 url.search=new URLSearchParams({client_id:id,response_type:'code',state,redirect_uri:redirect,
  code_challenge:challenge,code_challenge_method:'S256'});
 return new Promise((resolve,reject)=>{
  let ended=false;
  const server=http.createServer({maxHeaderSize:8192},(req,res)=>{
   const reply=(status,text)=>{
    res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store',
     'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'",Connection:'close'});
    res.end(text);
   };
   if(ended||req.method!=='GET'||req.headers.host!=='localhost:57431'||!req.url.startsWith('/wd/setup?'))
    return reply(404,'');
   const q=new URLSearchParams(req.url.slice(req.url.indexOf('?')+1));
   if(q.getAll('state').length!==1||q.get('state')!==state)return reply(400,'');
   const code=q.get('code');
   if(q.has('error')||q.getAll('code').length!==1||!/^[\w.~+-]{8,1024}$/.test(code||'')){
    reply(400,'연결을 중단했어요. 학교 설치 마법사로 돌아가 주세요.');
    return finish(q.get('error')==='access_denied'?'cancel':'oauth');
   }
   reply(200,'학교 설치 마법사로 돌아가 연결 결과를 확인하세요.');
   finish(null,code);
  });
  const stop=()=>finish('cancel');
  function finish(error,code){
   if(ended)return;
   ended=true;
   signal.removeEventListener('abort',stop);
   server.close();
   if(error)server.closeAllConnections();
   if(error)reject(Error(error));else resolve(code);
  }
  server.on('error',()=>finish('oauthPort'));
  server.timeout=5000;
  if(signal.aborted)return stop();
  signal.addEventListener('abort',stop,{once:true});
  server.listen(57431,'127.0.0.1',()=>{
   if(!ended)Promise.resolve().then(()=>open(url.href)).catch(()=>finish('oauth'));
  });
 });
}
async function login({signal,open,send=fetch},ref){
 const timeout=AbortSignal.any([signal,AbortSignal.timeout(300000)]);
 async function request(path,body){
  const r=await send(endpoint+path,{redirect:'error',cache:'no-store',credentials:'omit',
   signal:AbortSignal.any([timeout,AbortSignal.timeout(25000)]),
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  check(r.ok);
  return r.json();
 }
 const cfg=await request('/status');
 check(cfg.protocol===1&&cfg.ready===true&&cfg.redirect_uri===redirect&&typeof cfg.client_id==='string'&&
  /^[a-z0-9_-]{16,100}$/i.test(cfg.client_id),'oauthUnavailable');
 const verifier=randomBytes(32).toString('base64url');
 const challenge=createHash('sha256').update(verifier).digest('base64url');
 const code=await receive(open,cfg.client_id,challenge,timeout);
 check(!timeout.aborted,'cancel');
 const result=await request('/exchange',{code,verifier});
 check(!timeout.aborted,'cancel');
 const {access_token,expires_in,scope,project_refs}=result;
 check(typeof access_token==='string'&&/^[!-~]{20,8192}$/.test(access_token)&&Number.isInteger(expires_in)&&expires_in>=300);
 const granted=new Set(String(scope).split(' '));
 check((ref?scopes:provisionScopes).split(' ').every(x=>granted.has(x)),'oauthScope');
 check(project_refs===null||!!ref&&Array.isArray(project_refs)&&project_refs.includes(ref),'oauthScope');
 return access_token;
}
const issues={
 oauth:'Supabase 연결을 확인하지 못했어요. 마법사에서 다시 로그인해 주세요.',
 oauthUnavailable:'개발자용 연결 서비스가 준비되지 않았어요. 학교 서버는 변경하지 않았습니다.',
 oauthPort:'다른 설치 창을 닫은 뒤 Supabase 연결을 다시 시도하세요.',
 oauthScope:'선택한 학교 조직의 설정 권한이 부족해요. 새 서버는 학교 전용 빈 무료 조직에서 현재와 이후 프로젝트를 허용하세요.',
 cancel:'연결을 중단했어요. 준비한 학교 정보는 그대로 유지됩니다.'
};
module.exports={login,issues,provisionScopes};
