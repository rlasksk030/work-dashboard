'use strict';
// 본체(main)에서만 쓴다. 학교 서버(Supabase) 주인의 허락을 브라우저에서 받아 ‘교직원 승인함’을 추가한다.
// 설치 마법사의 ‘승인함 추가’와 같은 절차·같은 SQL이다(나나 요청 2026-12-30: 마법사를 따로 열지 않고 관리자 설정에서 끝내기).
// - 받은 허락(토큰)은 이 함수 안에서만 쓰고 저장하지 않으며 화면으로 보내지 않는다.
// - 받은 허락이 바로 이 학교의 서버에 닿는지, 그 서버 안에서 지금 로그인한 계정이 이 학교의 관리자인지 확인한 다음에만 바꾼다.
//   (2026-12-30 실제 Supabase로 확인: 이 허락으로는 ‘내 정보’(/v1/profile)를 읽을 수 없고(401, OAuth 미지원),
//    허용 화면에서 프로젝트를 골라 준 허락은 조직·구성원도 읽지 못한다(403). 그래서 그 둘에 기대지 않는다.
//    조직을 읽을 수 있는 허락이면 무료 요금제와 주인(Owner) 여부까지 본다.)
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
// 만든 뒤 확인: 함수가 있고, 로그인한 교직원이 부를 수 있고, 안쪽 함수까지 닿는가.
const verifySQL=`select to_regprocedure('public.wd_admit(uuid,text,text[],text)') is not null as fn,
 coalesce(has_function_privilege('authenticated',to_regprocedure('public.wd_admit(uuid,text,text[],text)'),'execute'),false) as run,
 coalesce(has_schema_privilege('authenticated','wd_private','usage')
  and has_function_privilege('authenticated',to_regprocedure('wd_private.admit(uuid,text,text[],text)'),'execute'),false) as reach`;
// 화면에 보일 서버 응답: 한 줄, 140자까지. 이메일·긴 번호처럼 보이는 것은 지운다.
const tidy=text=>String(text).replace(/[^\x20-\x7e가-힣]/g,' ').replace(/[\w.+-]+@[\w.-]+/g,'…').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi,'…')
 .replace(/[A-Za-z0-9_-]{24,}/g,'…').replace(/\s+/g,' ').trim().slice(0,140);
// 할 일 진행 상황 제한과 ‘답이 온 요청은 지우지 않는다’, ‘취소한 요청에는 사람을 더하지 않는다’는 규칙이 서버에 있는가.
const progressSQL=`select exists(select from pg_policy where polname='wd_progress_client' and polrelid=to_regclass('public.wd_requests'))
 and exists(select from pg_trigger where tgname='wd_progress_readonly' and tgrelid=to_regclass('public.wd_answers'))
 and exists(select from pg_trigger where tgname='wd_requests_keep' and tgrelid=to_regclass('public.wd_requests'))
 and exists(select from pg_trigger where tgname='wd_answers_open' and tgrelid=to_regclass('public.wd_answers'))
 and coalesce(has_function_privilege('authenticated',to_regprocedure('public.wd_take_back(uuid,integer)'),'execute'),false) as progress`;
// only==='progress'이면 승인함은 건드리지 않고 이 두 가지만 맞춘다.
function installSQL(sid,uid,only){
 check(uuid(sid)&&uuid(uid),'schema');
 return `begin;
 set local lock_timeout='5s';
 select pg_advisory_xact_lock(hashtext('wd_initial_setup'));
 lock table public.wd_members in share mode;
 do $guard$ begin
 if not exists(select from public.wd_members where user_id='${uid}' and school_id='${sid}' and active and staff_role='admin')
 then raise exception 'wd_guard_admin'; end if;
 if exists(select from public.wd_members where school_id<>'${sid}') then raise exception 'wd_guard_other'; end if;
 end $guard$;
 ${only==='progress'?'':fs.readFileSync(path.join(__dirname,'admission.sql'),'utf8')}
 ${fs.readFileSync(path.join(__dirname,'progress.sql'),'utf8')}
 ${fs.readFileSync(path.join(__dirname,'take-back.sql'),'utf8')}
 notify pgrst, 'reload schema';
 commit;`;
}
// cfg: 학교 설정(server.project, server.schoolId), email: 로그인한 관리자, uid: 학교 서버가 확인한 관리자 번호
async function install({cfg,email,uid,io,only}){
 const s=cfg?.server;
 check(s&&/^[a-z0-9]{12,40}$/.test(s.project||'')&&uuid(s.schoolId)&&uuid(uid)&&typeof email==='string'&&email.includes('@'),'schema');
 const alive=()=>check(io.active()&&!io.signal.aborted,'cancel');
 let stage='oauth',detail='';
 try{
  alive();
  const token=io.connect?await io.connect(s.project):await login(io,s.project);
  alive();stage='owner';
  // soft: 이 허락으로는 읽을 수 없는 곳(401·403)이면 실패로 치지 않고 null을 돌려준다.
  async function mg(route,query,soft){
   alive();
   const res=await (io.send||fetch)('https://api.supabase.com/v1/'+route,{
    method:query?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.any([io.signal,AbortSignal.timeout(45000)]),
    ...(query?{body:JSON.stringify({query})}:{})});
   alive();
   if(soft&&(res.status===401||res.status===403))return null;
   if(!res.ok){
    // 왜 안 됐는지 가려 알린다. 서버가 준 글은 짧게 줄이고 주소·번호처럼 보이는 것은 지운다.
    let text='';try{const body=await res.json();text=String(body?.message||body?.error||'')}catch{}
    detail=tidy(res.status+' '+text);
    // 만들기 전 확인에서 걸린 두 가지는 까닭을 따로 알린다.
    const guard=stage==='install'&&/wd_guard_(admin|other)/.exec(text);
    check(false,guard?(guard[1]==='admin'?'guardAdmin':'guardOther'):stage);
   }
   return res.json();
  }
  const base='projects/'+s.project;
  stage='ownerProject';
  const project=await mg(base);
  const slug=project.organization_slug;
  check(project.ref===s.project&&typeof slug==='string'&&/^[\w-]{1,100}$/.test(slug),'ownerProject');
  check(project.status==='ACTIVE_HEALTHY','paused');
  // 조직은 읽을 수 있을 때만 본다. 읽지 못해도 아래에서 이 서버 안의 관리자 확인(만들기 전 확인)을 거친다.
  stage='owner';
  const org=await mg('organizations/'+slug,null,true);
  if(org){
   check(org.id&&org.id===project.organization_id,'ownerProject');
   check(org.plan==='free','ownerPlan');
   const owners=await mg('organizations/'+slug+'/members',null,true);
   if(owners)check(Array.isArray(owners)&&owners.some(x=>x.role_name?.toLowerCase()==='owner'&&(!x.email||x.email.toLowerCase()===email.toLowerCase())),'ownerRole');
  }
  stage='schema';
  const sql=q=>mg(base+'/database/query',q);
  const state=(await sql(inspectSQL))[0];
  if(state?.secured!==6){detail='표 '+(Number.isInteger(state?.secured)?state.secured:'?')+'/6';check(false,'tables')}
  check(state.marker==='wd-'+s.schoolId||state.marker===null,'schema');
  alive();stage='install';
  await sql(installSQL(s.schoolId,uid,only));
  // 정말 만들어졌는지 주인 권한으로 한 번 더 본다(만들었다고만 믿지 않는다).
  stage='verify';
  if((await sql(progressSQL))[0]?.progress!==true){detail='할 일 진행 설정 없음';check(false,'lost')}
  if(only==='progress')return {ok:true};
  const made=(await sql(verifySQL))[0];
  if(!(made?.fn&&made.run&&made.reach)){detail='함수 '+!!made?.fn+' · 실행 '+!!made?.run+' · 통로 '+!!made?.reach;check(false,'lost')}
  // 서버의 요청 창구가 새 함수를 알아챌 때까지 기다린다. 못 알아채면 다시 읽으라고 알린다.
  if(io.seen){
   stage='cache';
   for(let i=0;i<8&&!(await io.seen());i++){alive();await sql("notify pgrst,'reload schema'");await new Promise(done=>setTimeout(done,io.wait??1500))}
   alive();check(await io.seen(),'cache');
  }
  return {ok:true};
 }catch(err){
  const known=['oauth','oauthUnavailable','oauthPort','oauthScope','cancel','owner','ownerMail','ownerProject','ownerPlan','ownerRole','paused','schema','tables','lost','cache','guardAdmin','guardOther'];
  const code=io.signal.aborted?'cancel':known.includes(err.message)?err.message:stage==='install'||stage==='verify'?'install':stage==='schema'?'inspect':stage==='oauth'?'oauth':stage;
  throw Object.assign(Error(code),{detail});
 }
}
module.exports={install,installSQL,inspectSQL,verifySQL,progressSQL,login,tidy};
