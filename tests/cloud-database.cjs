'use strict';
const {PGlite}=require('@electric-sql/pglite');
const {randomUUID}=require('node:crypto');
const {strict:assert}=require('node:assert');
const {schemaSQL,inspectSQL,adminSQL}=require('../wizard/school-cloud.cjs');
const {sources,layout,upgradeSQL}=require('../wizard/database.cjs');
const newDB="create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create table auth.identities(user_id uuid, provider text,provider_id text);create function auth.uid() returns uuid language sql as $$ select null::uuid $$;create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;";
async function exercise(existing){
 const db=new PGlite(),sid=randomUUID(),id=randomUUID(),email='first@school.example';
 try{
  await db.exec(newDB);
  const inspect=async()=>(await db.query(inspectSQL)).rows[0];
  const reject=async(sql)=>{
   await assert.rejects(db.exec(sql));
   await db.exec("rollback;");
  };
  assert.equal((await inspect()).empty,true);
  if(existing)await db.exec(sources().slice(0,4).join('\n'));
  else await db.exec(schemaSQL(sid));
  assert.equal(layout(await inspect(),sid,true),existing?'old':'ready');
  // 새 학교에는 저장소의 서버 SQL이 모두 들어간다(진행 상황 제한 포함). 한 묶음 안에서 도중에 확정되지 않는다.
  assert.ok(sources().every(x=>!/^(begin|commit);/im.test(x)));
  if(!existing)assert.deepEqual((await db.query("select (select count(*)::int from pg_policy where polname='wd_progress_client') as policy,(select count(*)::int from pg_trigger where tgname='wd_progress_readonly') as rule")).rows,[{policy:1,rule:1}]);
  // 답이 온 요청을 지우지 않는 규칙도 새 학교에 처음부터 들어간다.
  if(!existing)assert.deepEqual((await db.query("select (select count(*)::int from pg_trigger where tgname='wd_requests_keep' and tgrelid='public.wd_requests'::regclass) as keep,(select count(*)::int from pg_trigger where tgname='wd_answers_open' and tgrelid='public.wd_answers'::regclass) as open,(select count(*)::int from pg_proc where proname='wd_take_back' and pronamespace='public'::regnamespace) as take,has_function_privilege('anon','public.wd_take_back(uuid,integer)','execute') as anon")).rows,[{keep:1,open:1,take:1,anon:false}]);
  await db.query("insert into auth.users values($1,$2,now())",[id,email]);
  await db.query("insert into auth.identities values ($1,'google','verified')",[id]);
  await db.query(adminSQL,[id,sid,email,'wrong']);
  const members=async()=>(await db.query("select staff_role,school_id from public.wd_members")).rows;
  assert.deepEqual(await members(),[]);
  await db.query(adminSQL,[id,sid,email,'verified']);
  await db.query(adminSQL,[id,sid,email,'verified']);
  assert.deepEqual(await members(),[{staff_role:'admin',school_id:sid}]);
  await db.query("insert into public.wd_events(school_id,author_id,title,event_date) values ($1,$2,'가상 회의','2027-03-02')",[sid,id]);
  await db.query("insert into public.wd_requests(school_id,author_id,kind,title,due) values ($1,$2,'check','가상 확인','2027-03-03')",[sid,id]);
  const saved=async()=>Promise.all(['wd_members','wd_requests','wd_signal','wd_events'].map(async table=>
    (await db.query("select "+(table==='wd_events'?'id,school_id,author_id,title,event_date,place,revision,updated_at':'*')+' from public.'+table)).rows));
  const before=await saved();
  const upgrade=upgradeSQL(sid,id);
  if(existing){
   await reject(upgradeSQL(randomUUID(),id));
   await reject(upgradeSQL(sid,randomUUID()));
   await db.exec("alter table public.wd_events add column note text");
   const incomplete=await inspect();
   assert.throws(()=>layout(incomplete,sid,true),/partial/);
   await reject(upgrade);
   await db.exec("alter table public.wd_events drop column note");
   await reject(upgrade.replace('do $verify$',"select 1/0; do $verify$"));
   assert.equal(layout(await inspect(),sid,true),'old');
   await db.exec(upgrade);
   assert.equal(layout(await inspect(),sid,true),'ready');
   assert.deepEqual((await db.query("select section,time_text,target,owner,note,deadline from public.wd_events")).rows,
    [{section:'업무',time_text:'',target:'',owner:'',note:'',deadline:false}]);
  }
  await reject(upgrade);
  await reject(schemaSQL(randomUUID()));
  assert.equal((await inspect()).marker,existing?null:'wd-'+sid);
  assert.deepEqual(await saved(),before);
  await db.exec('revoke update(owner) on public.wd_events from authenticated');
  const partial=await inspect();
  assert.throws(()=>layout(partial,sid,true),/partial/);
  console.log('PASS',existing?'기존 4개 변경 → 주간업무, 실패 복구 및 재실행':`첫 설치 SQL ${sources().length}개, 6개 표 RLS`,'일정·명단·요청·판 번호 보존, 권한 누락 감지');
 }finally{await db.close()}
}
exercise(false).then(()=>exercise(true)).catch(e=>{console.error(e.message,e.position);process.exitCode=1});
