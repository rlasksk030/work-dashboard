'use strict';
// 대시보드 안에서 ‘교직원 승인함’ 만들기. 가짜 응답만 쓰고 실제 서버에는 가지 않는다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {install,installSQL,inspectSQL,verifySQL,progressSQL,tidy}=require('../app/school-admission.cjs');
const sid='11111111-1111-4111-8111-111111111111',uid='22222222-2222-4222-8222-222222222222';
const cfg={school:'예시초등학교',server:{project:'abcdefghijklmnopqrst',schoolId:sid}};
const email='admin@school.example';
function world(change={}){
 const calls=[];
 const w={profile:{gotrue_id:'owner-1',primary_email:email},project:{ref:cfg.server.project,status:'ACTIVE_HEALTHY',organization_slug:'school-org',organization_id:'org1'},
  org:{plan:'free',id:'org1'},members:[{user_id:'owner-1',role_name:'Owner',email}],state:{marker:'wd-'+sid,secured:6},...change};
 const send=async(url,opt)=>{
  assert.equal(opt.headers.Authorization,'Bearer owner-token');assert.equal(opt.redirect,'error');
  const route=url.replace('https://api.supabase.com/v1/','');calls.push([opt.method,route,opt.body?JSON.parse(opt.body).query:undefined]);
  const ok=v=>({ok:true,json:async()=>v});
  // 실제 Supabase(2026-12-30 확인): 이 허락으로 ‘내 정보’는 읽지 못한다(401).
  if(route==='profile')return {ok:false,status:401,json:async()=>({message:'GET /v1/profile does not support oauth access yet'})};
  if(route==='projects/'+cfg.server.project)return ok(w.project);
  // 프로젝트를 골라 준 허락은 조직과 구성원을 읽지 못한다(403).
  const no={ok:false,status:403,json:async()=>({message:'Forbidden'})};
  if(route==='organizations/school-org')return w.org?ok(w.org):no;
  if(route==='organizations/school-org/members')return w.members?ok(w.members):no;
  if(route==='projects/'+cfg.server.project+'/database/query'){
   const q=JSON.parse(opt.body).query;
   if(q===inspectSQL)return ok([w.state]);
   if(q===verifySQL)return ok([w.made||{fn:true,run:true,reach:true}]);
   if(q===progressSQL)return ok([{progress:w.progress!==false}]);
   if(q.startsWith('notify '))return ok([]);
   if(w.failInstall)return {ok:false,status:400,json:async()=>({message:w.failInstall})};
   return ok([]);
  }
  return {ok:false,json:async()=>({})};
 };
 const stop=new AbortController();
 const io={signal:stop.signal,active:()=>true,send,wait:1,...(w.seen?{seen:w.seen}:{}),connect:async ref=>{assert.equal(ref,cfg.server.project);if(w.cancel)throw Error('cancel');return 'owner-token'}};
 return {calls,io,stop};
}
const writes=calls=>calls.filter(c=>c[0]==='POST'&&c[2]!==inspectSQL&&c[2]!==verifySQL&&c[2]!==progressSQL);
test('앱에 넣은 승인함 SQL은 검사에서 쓰는 것과 같다',()=>{
 const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
 assert.equal(read('../app/admission.sql'),read('fixture-admission.sql'));
 const sql=installSQL(sid,uid);
 assert.ok(sql.startsWith('begin;')&&sql.trimEnd().endsWith('commit;'));
 assert.ok(sql.includes("user_id='"+uid+"' and school_id='"+sid+"' and active and staff_role='admin'"));
 assert.ok(sql.includes('create or replace function public.wd_admit('));
 assert.throws(()=>installSQL("x'; drop table t;--",uid));
});
test('서버 주인과 학교를 확인한 다음에만 승인함을 추가한다',async()=>{
 const w=world();
 assert.deepEqual(await install({cfg,email,uid,io:w.io}),{ok:true});
 assert.deepEqual(w.calls.map(c=>c[1]),['projects/'+cfg.server.project,'organizations/school-org','organizations/school-org/members',
  ...Array(4).fill('projects/'+cfg.server.project+'/database/query')]);
 assert.deepEqual(writes(w.calls).map(c=>c[2]),[installSQL(sid,uid)]);
 // 만든 뒤에는 정말 생겼는지 주인 권한으로 다시 본다.
 assert.equal(w.calls.at(-1)[2],verifySQL);
});
test('프로젝트만 골라 준 허락(조직·구성원·내 정보를 읽지 못함)으로도 승인함을 만든다',async()=>{
 // 실제 학교 서버에서 멈추던 곳. 조직을 못 읽어도 이 서버에 닿는지와 서버 안의 관리자 확인(만들기 전 확인)은 그대로 거친다.
 for(const change of [{org:null,members:null},{members:null}]){
  const w=world(change);
  assert.deepEqual(await install({cfg,email,uid,io:w.io}),{ok:true});
  assert.ok(!w.calls.some(c=>c[1]==='profile'),'내 정보는 부르지 않는다');
  assert.deepEqual(writes(w.calls).map(c=>c[2]),[installSQL(sid,uid)]);
  assert.ok(installSQL(sid,uid).includes("raise exception 'wd_guard_admin'"));
 }
 // 다른 학교의 프로젝트이거나 허락이 닿지 않으면(프로젝트 읽기 403) 만들지 않는다.
 const w=world({org:null,members:null});
 const send=w.io.send;w.io.send=async(url,opt)=>url.endsWith('projects/'+cfg.server.project)?{ok:false,status:403,json:async()=>({message:'Forbidden'})}:send(url,opt);
 await assert.rejects(install({cfg,email,uid,io:w.io}),/^Error: ownerProject$/);assert.deepEqual(writes(w.calls),[]);
});
test('주인이 다르거나 다른 서버면 아무것도 바꾸지 않는다',async()=>{
 // 까닭마다 다른 이름으로 알려서 화면이 무엇을 고치면 되는지 말할 수 있다.
 const cases=[[{members:[{user_id:'owner-1',role_name:'Owner',email:'someone@else.example'}]},'ownerRole'],
  [{project:{ref:'another',status:'ACTIVE_HEALTHY',organization_slug:'school-org',organization_id:'org1'}},'ownerProject'],
  [{project:{ref:cfg.server.project,status:'INACTIVE',organization_slug:'school-org',organization_id:'org1'}},'paused'],
  [{org:{plan:'pro',id:'org1'}},'ownerPlan'],[{members:[{user_id:'owner-1',role_name:'Developer',email}]},'ownerRole'],
  [{state:{marker:'wd-33333333-3333-4333-8333-333333333333',secured:6}},'schema'],[{state:{marker:'wd-'+sid,secured:5}},'tables'],
  [{cancel:true},'cancel']];
 for(const [change,why] of cases){
  const w=world(change);
  await assert.rejects(install({cfg,email,uid,io:w.io}),new RegExp('^Error: '+why+'$'),JSON.stringify(change));
  assert.deepEqual(writes(w.calls),[]);
 }
 // 추가 도중 서버가 거절하면 그 답을 짧게 붙여 알린다. 주소·번호처럼 보이는 것은 지운다.
 await assert.rejects(install({cfg,email,uid,io:world({failInstall:'ERROR: 42501: permission denied for schema auth (teacher@school.example, 11111111-1111-4111-8111-111111111111)'}).io}),
  err=>err.message==='install'&&err.detail.startsWith('400 ERROR: 42501: permission denied for schema auth')&&!err.detail.includes('@')&&!err.detail.includes('1111-4111'));
 assert.equal(tidy('a\nb  '+'x'.repeat(30)+' '+'가'.repeat(300)).length,140);
 // 만들었다는 답을 받았어도 서버에 없으면 됐다고 하지 않는다.
 await assert.rejects(install({cfg,email,uid,io:world({made:{fn:true,run:false,reach:true}}).io}),err=>err.message==='lost'&&err.detail==='함수 true · 실행 false · 통로 true');
 // 그만두면 멈춘다.
 const w=world();w.stop.abort();
 await assert.rejects(install({cfg,email,uid,io:w.io}),/^Error: cancel$/);assert.deepEqual(w.calls,[]);
 await assert.rejects(install({cfg:{server:{project:'bad project',schoolId:sid}},email,uid,io:world().io}),/schema/);
});
test('만든 승인함이 대시보드에 보일 때까지 확인한다',async()=>{
 // 서버의 요청 창구가 새 함수를 늦게 알아채면, 다시 읽으라고 알리고 기다린다.
 let asked=0;
 const late=world({seen:async()=>++asked>3});
 assert.deepEqual(await install({cfg,email,uid,io:late.io}),{ok:true});
 assert.equal(late.calls.filter(c=>c[2]==="notify pgrst,'reload schema'").length,3);
 // 끝내 보이지 않으면 됐다고 하지 않는다.
 const never=world({seen:async()=>false});
 await assert.rejects(install({cfg,email,uid,io:never.io}),/^Error: cache$/);
 assert.equal(never.calls.filter(c=>c[2]==="notify pgrst,'reload schema'").length,8);
});
test('만들기 전 확인에서 걸린 까닭을 따로 알린다',async()=>{
 // 관리자가 교직원 표에 없을 때와 다른 학교 번호의 줄이 있을 때, 서버가 준 글에서 까닭을 가린다.
 const sql=installSQL(sid,uid);
 assert.ok(sql.includes("raise exception 'wd_guard_admin'")&&sql.includes("raise exception 'wd_guard_other'"));
 for(const [text,code] of [['ERROR: P0001: wd_guard_admin','guardAdmin'],['ERROR: P0001: wd_guard_other','guardOther']]){
  const w=world({failInstall:text});
  await assert.rejects(install({cfg,email,uid,io:w.io}),err=>err.message===code);
 }
});
test('할 일 진행 상황 설정은 승인함과 함께 들어가고, 먼저 만든 학교 서버에는 그것만 따로 넣는다',async()=>{
 const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8'),extra=read('../app/progress.sql'),bare=t=>t.split('\n').filter(l=>l.trim()&&!/^(--|drop |begin;|commit;)/.test(l)).join('\n').replace('create or replace function','create function');
 // 저장소의 서버 SQL과 내용이 같다. 다른 점은 다시 넣어도 되게 앞의 것을 지우는 줄뿐이다.
 assert.equal(bare(extra),bare(read('../supabase/migrations/20261229023000_school_progress.sql')));
 assert.ok(installSQL(sid,uid).includes(extra)&&!/^\s*(begin|commit);/m.test(extra));
 // 끝낸 기록을 지키는 규칙(WD-113 3번)도 같은 길로 함께 들어간다.
 const keep=read('../app/take-back.sql'),twice=t=>bare(t).replaceAll('create or replace function','create function');
 assert.equal(twice(keep),twice(read('../supabase/migrations/20270102120000_school_take_back.sql')));
 assert.ok(!/^\s*(begin|commit);/m.test(keep)&&[installSQL(sid,uid),installSQL(sid,uid,'progress')].every(q=>q.includes(keep)));
 const only=installSQL(sid,uid,'progress');
 assert.ok(only.includes(extra)&&!only.includes('wd_admit')&&only.includes('wd_guard_admin')&&only.startsWith('begin;')&&only.trimEnd().endsWith('commit;'));
 const w=world();
 assert.deepEqual(await install({cfg,email,uid,io:w.io,only:'progress'}),{ok:true});
 assert.deepEqual(writes(w.calls).map(c=>c[2]),[only]);
 // 서버에 정말 생기지 않았으면 됐다고 하지 않고, 다른 학교 서버면 넣지 않는다.
 await assert.rejects(install({cfg,email,uid,io:world({progress:false}).io,only:'progress'}),/^Error: lost$/);
 const other=world({state:{marker:'wd-33333333-3333-4333-8333-333333333333',secured:6}});
 await assert.rejects(install({cfg,email,uid,io:other.io,only:'progress'}),/^Error: schema$/);assert.deepEqual(writes(other.calls),[]);
});
