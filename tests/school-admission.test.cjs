'use strict';
// 대시보드 안에서 ‘교직원 승인함’ 만들기. 가짜 응답만 쓰고 실제 서버에는 가지 않는다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {install,installSQL,inspectSQL}=require('../app/school-admission.cjs');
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
  if(route==='profile')return ok(w.profile);
  if(route==='projects/'+cfg.server.project)return ok(w.project);
  if(route==='organizations/school-org')return ok(w.org);
  if(route==='organizations/school-org/members')return ok(w.members);
  if(route==='projects/'+cfg.server.project+'/database/query'){
   if(JSON.parse(opt.body).query===inspectSQL)return ok([w.state]);
   if(w.failInstall)return {ok:false,json:async()=>({})};
   return ok([]);
  }
  return {ok:false,json:async()=>({})};
 };
 const stop=new AbortController();
 const io={signal:stop.signal,active:()=>true,send,connect:async ref=>{assert.equal(ref,cfg.server.project);if(w.cancel)throw Error('cancel');return 'owner-token'}};
 return {calls,io,stop};
}
const writes=calls=>calls.filter(c=>c[0]==='POST'&&c[2]!==inspectSQL);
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
 assert.deepEqual(w.calls.map(c=>c[1]),['profile','projects/'+cfg.server.project,'organizations/school-org','organizations/school-org/members',
  'projects/'+cfg.server.project+'/database/query','projects/'+cfg.server.project+'/database/query']);
 assert.deepEqual(writes(w.calls).map(c=>c[2]),[installSQL(sid,uid)]);
});
test('주인이 다르거나 다른 서버면 아무것도 바꾸지 않는다',async()=>{
 const cases=[[{profile:{gotrue_id:'owner-1',primary_email:'someone@else.example'}},'owner'],
  [{project:{ref:'another',status:'ACTIVE_HEALTHY',organization_slug:'school-org',organization_id:'org1'}},'owner'],
  [{org:{plan:'pro',id:'org1'}},'owner'],[{members:[{user_id:'owner-1',role_name:'Developer',email}]},'owner'],
  [{state:{marker:'wd-33333333-3333-4333-8333-333333333333',secured:6}},'schema'],[{state:{marker:'wd-'+sid,secured:5}},'schema'],
  [{cancel:true},'cancel']];
 for(const [change,why] of cases){
  const w=world(change);
  await assert.rejects(install({cfg,email,uid,io:w.io}),new RegExp('^Error: '+why+'$'),JSON.stringify(change));
  assert.deepEqual(writes(w.calls),[]);
 }
 // 추가 도중 실패는 ‘결과를 확인하지 못함’으로 알린다.
 await assert.rejects(install({cfg,email,uid,io:world({failInstall:true}).io}),/^Error: retry$/);
 // 그만두면 멈춘다.
 const w=world();w.stop.abort();
 await assert.rejects(install({cfg,email,uid,io:w.io}),/^Error: cancel$/);assert.deepEqual(w.calls,[]);
 await assert.rejects(install({cfg:{server:{project:'bad project',schoolId:sid}},email,uid,io:world().io}),/schema/);
});
