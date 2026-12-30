'use strict';
// 첫 설치 전용. 인증값·승인 코드는 호출한 쪽에 돌려주거나 재개 기록에 넣지 않는다.
const {randomBytes,randomUUID,createHash}=require('node:crypto');
const {readFileSync,lstatSync}=require('node:fs');
const path=require('node:path');
const {setTimeout:wait}=require('node:timers/promises');
const {schoolFile}=require('./school-setup.cjs');
const {policy,authorize,verify,receiveCode}=require('../app/school-login.cjs');
const {serverPolicy}=require('../app/school-team.cjs');

const stages={
  ...require('./management.cjs').issues,
  files:'같은 Google 프로젝트의 데스크톱 앱과 웹 앱 JSON 원본 두 개를 함께 선택하세요.',
  account:'최초 관리자의 본인 AIEP로 다시 인증하세요. 학교 공용 계정은 파일 연결에만 써요.',
  token:'Supabase 로그인과 학교 조직 선택을 확인하세요.',
  owner:'Supabase 소유자와 최초 관리자 본인 AIEP가 일치해야 해요. 공용 계정은 사용할 수 없어요. 프로필·조직 멤버 읽기 권한도 확인하세요.',
  org:'학교 전용 무료 조직과 남은 무료 프로젝트 수를 확인하세요. 유료 조직에는 만들지 않아요.',
  create:'프로젝트 생성 결과가 불확실해요. Supabase에서 상태를 확인한 뒤 같은 PC에서 이어서 하세요. 중복 생성하지 않아요.',
  wait:'서울 서버가 준비 중이에요. 잠시 후 같은 설정으로 다시 누르면 이어서 확인해요.',
  identity:'처음 선택한 학교·관리자·Google 앱·서버와 일치하지 않아요. 기존 서버는 바꾸지 않았어요.',
  schema:'새 서버의 표와 접근 권한을 확인하지 못했어요. 기존 자료가 있는 서버는 변경하지 않아요.',
  probe:'학교 서버의 공동 업무와 주간업무 연결을 확인하지 못했어요. 새 서버를 만들지 말고 잠시 후 같은 PC에서 이어서 확인하세요.',
  manifest:'설치 마법사의 서버 설정 파일이 맞지 않아요. 새 마법사를 받아 주세요.',
  provider:'Google 로그인 연결을 확인하지 못했어요. 같은 프로젝트의 웹 앱과 데스크톱 앱 설정을 확인하세요.',
  member:'서버에서 관리자 계정과 사용 권한을 확인하지 못했어요. 같은 PC에서 이어서 하세요.',
  local:'이 PC의 보호 저장소나 설치 폴더를 확인하세요. 기존 설정은 덮어쓰지 않아요.',
  cancel:'작업을 중단했어요. 이미 생성한 서버는 유지되며 같은 PC에서 이어서 할 수 있어요.'
};
class Stop extends Error{}
function must(ok,stage){if(!ok)throw new Stop(stage)}
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const refOK=r=>typeof r==='string'&&/^[a-z0-9]{20}$/.test(r);
const uuid=r=>typeof r==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r);
function registrations(files){
  must(files?.length===2,'files');
  const both={};
  for(const f of files){
    const st=lstatSync(f);
    must(st.isFile()&&st.size<=32768&&/\.json$/i.test(f),'files');
    const o=JSON.parse(readFileSync(f,'utf8').replace(/^\uFEFF/,''));
    const type=Object.keys(o)[0];
    must(Object.keys(o).length===1&&['installed','web'].includes(type)&&!both[type],'files');
    const c=o[type];
    must(typeof c?.client_id==='string'&&/^[\w-]{1,200}\.apps\.googleusercontent\.com$/.test(c.client_id)&&
      typeof c.client_secret==='string'&&/^[A-Za-z0-9._~-]{12,256}$/.test(c.client_secret)&&
      typeof c.project_id==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(c.project_id),'files');
    both[type]={id:c.client_id,secret:c.client_secret,project:c.project_id};
  }
  must(both.installed.project===both.web.project&&both.installed.id!==both.web.id,'files');
  return both;
}
async function identify(cfg,open,signal){
  const flow=await receiveCode({...cfg,server:true},open,signal);
  const body=new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.clientSecret,
    grant_type:'authorization_code',code:flow.code,code_verifier:flow.verifier,redirect_uri:flow.redirect});
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body,redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  must(r.ok,'account');
  const tokens=await r.json();
  const claims=await verify(cfg,tokens.id_token,flow.nonce);
  const user=authorize(cfg,claims);
  must(user.role==='admin'&&claims.exp*1000>Date.now()+120000,'account');
  return {token:tokens.id_token,nonce:flow.rawNonce,subject:claims.sub,id:user.id,refresh:tokens.refresh_token};
}
const {schemaSQL,inspectSQL,upgradeSQL,layout,ready,sources}=require('./database.cjs');
const adminSQL="insert into public.wd_members(user_id,school_id,active,staff_role) "+
 "select u.id,$2::uuid,true,'admin' from auth.users u join auth.identities i on i.user_id=u.id "+
 "where u.id=$1::uuid and u.email_confirmed_at is not null and lower(u.email)=$3 and i.provider='google' and i.provider_id=$4 "+
 "and not exists(select 1 from public.wd_members) on conflict do nothing";
const region='ap-northeast-2';
async function provision(input,io){
  let stage='files';
  const {store,signal,active,confirm,send=fetch,sleep=wait}=io;
  const check=()=>must(active()&&!signal.aborted,'cancel');
  const step=(s,label)=>{check();stage=s;io.progress(label)};
  try{
    check();
    try{sources()}catch{throw new Stop('manifest')}
    const files=await io.pick();
    must(files,'cancel');
    const {installed,web}=registrations(files);
    const doc=JSON.parse(schoolFile(JSON.stringify({...input,clientId:installed.id})).data);
    must(!doc.server&&doc.members[0].role==='admin'&&(!doc.sheets||doc.sheets.sharedDriveManager),'identity');
    const cfg=policy(doc),admin=doc.members[0].email.toLowerCase();
    const owner=hash([doc.name,cfg.domain,admin,installed.id,web.id]);
    const saved=store.read();
    if(saved){
      must(saved.owner===owner&&uuid(saved.sid)&&/^wd-[0-9a-f]{16}$/.test(saved.name),'identity');
      doc.schoolId=saved.local;
      schoolFile(JSON.stringify(doc));
    }
    step('account','1 / 5　담당자 본인의 AIEP로 로그인하세요');
    const proof=await (io.identify||identify)({...policy(doc),clientSecret:installed.secret},io.open,signal);
    step('token','2 / 5　학교 전용 무료 조직 확인 중');
    let token;
    if(io.connect){
      step('oauth','2 / 5　브라우저에서 Supabase에 로그인하고 학교 전용 조직을 선택하세요');
      try{token=await io.connect()}catch(e){throw new Stop(Object.hasOwn(require('./management.cjs').issues,e.message)?e.message:'oauth')}
      check();
    }else token=await io.secret();
    must(token,'cancel');
    if(!io.connect)must(/^sbp_fc[a-zA-Z0-9_-]{20,250}$/.test(token),'token');
    async function api(url,method='GET',body,headers={Authorization:'Bearer '+token}){
      check();
      const r=await send(url,{method,headers:{...headers,'Content-Type':'application/json'},redirect:'error',
        body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
      check();
      must(r.ok,stage);
      return r.status===204?null:r.json();
    }
    const mg=(p,...args)=>api('https://api.supabase.com/v1/'+p,...args);
    step('owner','2 / 5　Supabase 가입 이메일과 본인 AIEP 대조 중');
    // 2026-12-30 실제 Supabase로 확인: 브라우저 동의(OAuth)로 받은 허락은 '내 정보'(/v1/profile)를 읽지 못한다(401).
    // 그때는 조직 구성원 목록의 가입 이메일로 본인 AIEP와 대조한다. 관리 토큰을 직접 넣는 길은 그대로 '내 정보'로 대조한다.
    const profile=io.connect?null:await mg('profile');
    must(admin!==cfg.sharedDriveManager&&(!profile||uuid(profile.gotrue_id)&&profile.primary_email?.toLowerCase()===admin),'owner');
    const orgs=(await mg('organizations')).filter(o=>/^[a-zA-Z0-9_-]{1,100}$/.test(o.slug));
    step('org','2 / 5　무료 요금제와 기존 서버 확인 중');
    const org=saved?orgs.find(o=>o.slug===saved.org):orgs.length===1?orgs[0]:orgs[await io.choose(orgs.map(o=>o.name))];
    must(org,'org');
    const free=async()=>{
      stage='owner';
      const members=await mg('organizations/'+org.slug+'/members');
      const self=profile?members.find(m=>m.user_id===profile.gotrue_id):members.find(m=>m.email?.toLowerCase()===admin);
      must(self?.role_name?.toLowerCase()==='owner'&&(!self.email||self.email.toLowerCase()===admin),'owner');
      stage='org';
      const o=await mg('organizations/'+org.slug);
      must(o.id===org.id&&o.plan==='free','org');
    };
    await free();
    const list=await mg('projects');
    const matches=p=>p.organization_id===org.id&&p.organization_slug===org.slug;
    const here=list.filter(matches);
    const rec=saved||{owner,local:doc.schoolId,org:org.slug,name:'wd-'+randomBytes(8).toString('hex'),sid:randomUUID()};
    must(Array.isArray(list),'org');
    must(saved||!list.some(p=>p.organization_id===org.id||p.organization_slug===org.slug),'org');
    const same=p=>matches(p)&&p.region===region&&p.name===rec.name&&refOK(p.ref);
    const details={school:doc.name,admin,org:org.name,project:rec.name,google:installed.project,continuing:!!saved,
      count:doc.members.length,manager:cfg.sharedDriveManager};
    must(await confirm(details),'cancel');
    check();
    await free();
    if(!saved){
      must(!(await mg('projects')).some(p=>p.organization_id===org.id||p.organization_slug===org.slug),'org');
      step('create','3 / 5　서울에 학교 서버 생성 중');
      // POST 응답이 끊겨도 재시도에서 두 번째 프로젝트를 만들지 않는다.
      store.write(rec);
      const created=await mg('projects','POST',{organization_slug:org.slug,name:rec.name,
        db_pass:randomBytes(36).toString('base64url')+'9aA!',region_selection:{type:'specific',code:region},
        data_api_use_api_schema:false,data_api_exposed_schemas:['public'],data_api_revoke_default_privileges:true});
      must(same(created),'create');
      rec.ref=created.ref;
      store.write(rec);
    }else{
      const existing=here.filter(same);
      must(existing.length===1&&(!rec.ref||rec.ref===existing[0].ref),'create');
      rec.ref=existing[0].ref;store.write(rec);
    }
    const base='projects/'+rec.ref;
    step('wait','3 / 5　서울 서버 준비 중 · 몇 분 걸릴 수 있어요');
    for(let i=0;;i++){
      const p=await mg(base);
      must(same(p)&&p.ref===rec.ref,'identity');
      if(p.status==='ACTIVE_HEALTHY')break;
      must(i<35,'wait');
      await sleep(5000,undefined,{signal});
    }
    step('schema','4 / 5　학교 업무 표와 접근 권한 확인 중');
    const sql=(query,parameters)=>mg(base+'/database/query','POST',{query,...(parameters?{parameters}:{})});
    let [state]=await sql(inspectSQL);
    if(state.empty===true){
      must(!saved?.configured&&rec.ref,'schema');
      await sql(schemaSQL(rec.sid));
      [state]=await sql(inspectSQL);
    }
    const needsWeek=layout(state,rec.sid)==='old';
    must(!needsWeek||saved,'schema');
    step('provider','4 / 5　학교 Google 로그인 설정 중');
    const keys=await mg(base+'/api-keys?reveal=false');
    const pub=keys.find(k=>k.type==='publishable'&&/^sb_publishable_[\w-]{12,150}$/.test(k.api_key)&&!k.api_key.includes('...'));
    const key=pub||(!keys.some(k=>k.type==='publishable'&&k.name==='Work Dashboard')&&await mg(base+'/api-keys','POST',{name:'Work Dashboard',type:'publishable'}));
    const server=serverPolicy({project:rec.ref,schoolId:rec.sid,key:key?.api_key});
    const auth={external_google_enabled:true,external_google_client_id:web.id,
      external_google_additional_client_ids:installed.id,external_google_secret:web.secret,
      external_google_skip_nonce_check:false,external_email_enabled:false,external_anonymous_users_enabled:false};
    if(!rec.configured){
      await mg(base+'/config/auth','PATCH',auth);
      rec.configured=true;store.write(rec);
    }
    const settings=await mg(base+'/config/auth');
    must(settings.external_google_enabled&&settings.external_google_client_id===web.id&&
      settings.external_google_additional_client_ids===installed.id&&!settings.external_google_skip_nonce_check,'provider');
    const url='https://'+rec.ref+'.supabase.co';
    let login;
    for(let i=0;i<4;i++){
      try{login=await api(url+'/auth/v1/token?grant_type=id_token','POST',
        {provider:'google',id_token:proof.token,nonce:proof.nonce},{apikey:server.key});break}
      catch(err){if(i===3)throw err;await sleep(2500,undefined,{signal})}
    }
    step('member','5 / 5　최초 관리자와 공동 업무 연결 확인 중');
    const u=login?.user;
    must(uuid(u?.id)&&!u.is_anonymous&&u.email?.toLowerCase()===admin&&u.app_metadata?.provider==='google'&&
      u.identities?.some(i=>i.provider==='google'&&i.identity_data?.sub===proof.subject)&&login.access_token,'member');
    if(!rec.verified)await sql(adminSQL,[u.id,rec.sid,admin,proof.subject]);
    const rows=await api(url+'/rest/v1/wd_members?select=school_id,staff_role,active&user_id=eq.'+u.id,'GET',undefined,
      {apikey:server.key,Authorization:'Bearer '+login.access_token});
    must(rows.length===1&&rows[0].school_id===rec.sid&&rows[0].staff_role==='admin'&&rows[0].active===true,'member');
    rec.verified=true;store.write(rec);
    step('probe','5 / 5　공동 업무와 주간업무 연결 확인 중');
    if(needsWeek){
      await sql(upgradeSQL(rec.sid,u.id));
      must(layout((await sql(inspectSQL))[0],rec.sid)==='ready','probe');
    }
    must(await ready(server,login.access_token,io),'probe');
    step('local','5 / 5　이 PC에 학교 설정 적용 중');
    doc.server=server;
    step('member','5 / 5　명단 자동 등록과 관리자 승인함 준비 중');
    await require('./admission.cjs').enable(doc,u.id,login.access_token,sql,io,true);
    const data=schoolFile(JSON.stringify(doc)).data;
    check();
    // 서버가 동일한 계정과 관리자 역할을 확인한 뒤에만 이 Windows 사용자의 보호 저장소로 넘긴다.
    const fresh=io.stay===true&&typeof proof.refresh==='string'&&proof.refresh&&proof.id?
      {school:cfg.school,clientId:cfg.clientId,id:proof.id,refresh:proof.refresh}:undefined;
    const result=await io.install(data,installed,fresh);
    must(result==='installed','local');
    if(doc.sheets&&io.finishDrive){
     try{return {ok:true,drive:true,files:await io.finishDrive(doc,installed,admin,u.id,login.access_token)}}
     catch(e){return {ok:true,drive:true,fileReason:signal.aborted?'cancel':e.message}}
    }
    return {ok:true,drive:!!doc.sheets};
  }catch(err){
    if(!signal.aborted&&err.message==='consent')return {ok:false,code:'consent',message:'공용 계정 동의 시간이 지났어요. 폴더를 다시 선택해 주세요.'};
    const code=signal.aborted?'cancel':err instanceof Stop?err.message:stage;
    return {ok:false,code,message:stages[code]};
  }
}
module.exports={provision,registrations,schemaSQL,inspectSQL,adminSQL};
