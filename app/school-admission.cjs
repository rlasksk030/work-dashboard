'use strict';
// 본체(main)에서만 쓴다. 학교 서버(Supabase) 주인의 허락을 브라우저에서 받아 ‘교직원 승인함’을 추가한다.
// 설치 마법사의 ‘승인함 추가’와 같은 절차·같은 SQL이다(나나 요청 2026-12-30: 마법사를 따로 열지 않고 관리자 설정에서 끝내기).
// - 받은 허락(토큰)은 이 함수 안에서만 쓰고 저장하지 않으며 화면으로 보내지 않는다.
// - 서버 주인이 지금 대시보드에 로그인한 관리자 본인인지, 고른 서버가 이 학교의 서버인지 확인한 다음에만 바꾼다.
// - 바꾸는 것은 승인함(표 두 개와 함수) 추가뿐이다. 기존 자료와 명단은 건드리지 않는다.
const fs=require('node:fs'),path=require('node:path');
const http=require('node:http');
const {randomBytes,createHash}=require('node:crypto');
const endpoint='https://mlrynknummmzeoiymvfr.supabase.co/functions/v1/setup-oauth';
const redirect='http://localhost:57431/wd/setup';
const scopes='organizations:read projects:read database:read database:write';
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
    reply(400,'연결을 중단했어요. 업무 대시보드로 돌아가 주세요.');
    return finish(q.get('error')==='access_denied'?'cancel':'oauth');
   }
   reply(200,'업무 대시보드로 돌아가 결과를 확인하세요.');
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
 check(typeof ref==='string'&&scopes.split(' ').every(x=>granted.has(x)),'oauthScope');
 check(project_refs===null||Array.isArray(project_refs)&&project_refs.includes(ref),'oauthScope');
 return access_token;
}
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
// 학교 서버가 이 대시보드의 표 모양인지 확인한다(자료 행은 읽지 않는다).
const inspectSQL=`select obj_description(to_regnamespace('wd_private'),'pg_namespace') as marker,
 (select count(*)::int from pg_class
 where relnamespace='public'::regnamespace and relkind='r' and relrowsecurity
 and relname in ('wd_members','wd_events','wd_requests','wd_answers','wd_sheet_links','wd_signal')
 and not has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')) as secured`;
function installSQL(sid,uid){
 check(uuid(sid)&&uuid(uid),'schema');
 return `begin;
 set local lock_timeout='5s';
 select pg_advisory_xact_lock(hashtext('wd_initial_setup'));
 lock table public.wd_members in share mode;
 do $guard$ begin
 if not exists(select from public.wd_members where user_id='${uid}' and school_id='${sid}' and active and staff_role='admin')
 or exists(select from public.wd_members where school_id<>'${sid}') then raise exception 'school'; end if;
 end $guard$;
 ${fs.readFileSync(path.join(__dirname,'admission.sql'),'utf8')}
 commit;`;
}
// cfg: 학교 설정(server.project, server.schoolId), email: 로그인한 관리자, uid: 학교 서버가 확인한 관리자 번호
async function install({cfg,email,uid,io}){
 const s=cfg?.server;
 check(s&&/^[a-z0-9]{12,40}$/.test(s.project||'')&&uuid(s.schoolId)&&uuid(uid)&&typeof email==='string'&&email.includes('@'),'schema');
 const alive=()=>check(io.active()&&!io.signal.aborted,'cancel');
 let stage='oauth';
 try{
  alive();
  const token=io.connect?await io.connect(s.project):await login(io,s.project);
  alive();stage='owner';
  async function mg(route,query){
   alive();
   const res=await (io.send||fetch)('https://api.supabase.com/v1/'+route,{
    method:query?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.any([io.signal,AbortSignal.timeout(45000)]),
    ...(query?{body:JSON.stringify({query})}:{})});
   alive();check(res.ok,stage);
   return res.json();
  }
  const base='projects/'+s.project;
  const profile=await mg('profile');
  check(typeof profile.gotrue_id==='string'&&profile.gotrue_id&&profile.primary_email?.toLowerCase()===email.toLowerCase(),'owner');
  const project=await mg(base);
  const slug=project.organization_slug;
  check(project.ref===s.project&&project.status==='ACTIVE_HEALTHY'&&typeof slug==='string'&&/^[\w-]{1,100}$/.test(slug),'owner');
  const org=await mg('organizations/'+slug);
  check(org.plan==='free'&&org.id&&org.id===project.organization_id,'owner');
  const owners=await mg('organizations/'+slug+'/members');
  check(owners.some(x=>x.user_id===profile.gotrue_id&&x.role_name?.toLowerCase()==='owner'&&
    (!x.email||x.email.toLowerCase()===email.toLowerCase())),'owner');
  stage='schema';
  const sql=q=>mg(base+'/database/query',q);
  const state=(await sql(inspectSQL))[0];
  check(state?.secured===6&&(state.marker==='wd-'+s.schoolId||state.marker===null),'schema');
  alive();stage='retry';
  await sql(installSQL(s.schoolId,uid));
  return {ok:true};
 }catch(err){
  const known=['oauth','oauthUnavailable','oauthPort','oauthScope','cancel','owner','schema'];
  throw Error(io.signal.aborted?'cancel':stage==='retry'?'retry':known.includes(err.message)?err.message:stage);
 }
}
module.exports={install,installSQL,inspectSQL,login};
