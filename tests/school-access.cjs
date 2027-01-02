'use strict';
// 격리된 메모리 DB에서만 실행합니다. @electric-sql/pglite 0.6.3을 별도로 준비합니다.
const {PGlite}=require('@electric-sql/pglite');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const db=new PGlite();
const [a,b,c,other,unlisted,school,second,event,request]=Array.from({length:9},()=>randomUUID());
// 거두기와 완료가 겹칠 때 서버가 처리하는 차례(WD-113 3번), 같은 사람을 두 번 더할 때(WD-113 4번).
// 이 메모리 DB는 접속이 하나라 차례만 바꿔 본다. 두 접속이 정말 겹치는 것은 tests/server-race.cjs가 진짜 Postgres에서 본다.
async function takingBack({query,login}){
 const memo=randomUUID(),respond=id=>query("update wd_answers set answer='done' where request_id=$1 returning request_id",[id]);
 const sql=f=>readFileSync(join(__dirname,'..',f),'utf8'),ask=async(title,to,kind='check')=>{
  const id=randomUUID();await login(a);await query('select wd_new_request($1,$2,$3,$4,current_date,$5::uuid[])',[id,school,kind,title,to]);return id};
 const back=async(id,rev)=>{await login(a);return (await query('select wd_take_back($1,$2) as r',[id,rev]))[0].r};
 const drop=async id=>{await login(a);return query('delete from wd_requests where id=$1 returning id',[id])};
 const left=async id=>{await login(a);return (await query('select answer from wd_answers where request_id=$1 order by answer',[id])).map(x=>x.answer)};
 // 규칙이 없는 지금까지의 서버: 완료가 함께 사라진다.
 const lost=await ask('가상 제출',[b]);await login(b);await respond(lost);
 assert.equal((await drop(lost)).length,1);assert.deepEqual(await left(lost),[]);
 await db.exec('reset role');
 // 이주 파일은 도중에 끊겨 두 번 실행해도 된다(WD-114 7번).
 for(let i=0;i<2;i++)await db.exec(sql('supabase/migrations/20270102120000_school_take_back.sql'));
 for(let i=0;i<2;i++)await db.exec('begin;'+sql('app/progress.sql')+sql('app/take-back.sql')+'commit;');
 // 완료가 먼저면 지우지 않는다. 옛 판처럼 바로 지우려 해도 막는다. 먼저 본 판 번호가 그대로여도 마찬가지다.
 const done=await ask('가상 제출',[b,c]);await login(b);await respond(done);
 assert.equal(await back(done,1),'answered');await assert.rejects(drop(done),e=>e.code==='WD001');assert.deepEqual(await left(done),['done',null]);
 // ‘[취소]’로 바꾸면 기록이 남고, 그 뒤의 영구 삭제는 할 수 있다.
 await query("update wd_requests set title='[취소] 가상 제출' where id=$1 and revision=1",[done]);assert.deepEqual(await left(done),['done',null]);
 assert.equal(await back(done,1),'changed');assert.equal((await drop(done)).length,1);assert.equal(await back(done,2),'none');
 // 거두기가 먼저면 나중에 누른 완료는 저장되지 않는다(0줄). 앱은 ‘확인 필요’로 알린다.
 const early=await ask('가상 제출',[b]);assert.equal(await back(early,1),'gone');await login(b);assert.equal((await respond(early)).length,0);
 // ‘아직’은 완료가 아니다. 참여 조사의 답은 기록이다. 남의 요청은 거둘 수 없다.
 const wait=await ask('가상 제출',[b]);await login(b);await query("update wd_answers set answer='pending' where request_id=$1",[wait]);assert.equal(await back(wait,1),'gone');
 const poll=await ask('가상 조사',[b],'poll');await login(b);await query("update wd_answers set answer='no' where request_id=$1",[poll]);assert.equal(await back(poll,1),'answered');
 await login(b);assert.equal((await query('select wd_take_back($1,1) as r',[poll]))[0].r,'changed');assert.deepEqual(await left(poll),['no']);
 // 진행 상황 공유의 중단은 그대로 된다. 서버 주인이 직접 하는 정리도 막지 않는다.
 await login(c);await query("insert into wd_requests(id,school_id,kind,title,due) values($1,$2,'check','[일정진행] 협의 준비',current_date)",[memo,school]);
 await query("insert into wd_answers(request_id,school_id,kind,respondent_id) values($1,$2,'check',$3)",[memo,school,b]);
 assert.equal((await query('delete from wd_requests where id=$1 returning id',[memo])).length,1);
 // 같은 요청에 같은 사람은 한 줄뿐이다. 둘째는 기본 키에서 막힌다.
 const add=(id,who)=>query("insert into wd_answers(request_id,school_id,kind,respondent_id) values($1,$2,'poll',$3)",[id,school,who]);
 await login(a);await add(poll,c);await assert.rejects(add(poll,c),e=>e.code==='23505');await assert.rejects(add(randomUUID(),c),e=>e.code==='23503');
 await login(c);await assert.rejects(add(poll,a),e=>['42501','23503'].includes(e.code));assert.equal((await query('select * from wd_requests where id=$1',[poll])).length,1);
 // 취소한 요청에는 서버가 새 사람을 넣지 않는다. 되살리면 다시 넣을 수 있다. 남의 요청이 취소됐는지는 알려 주지 않는다(WD-114 3번).
 const shut=await ask('가상 조사',[b],'poll'),name=async t=>{await login(a);await query('update wd_requests set title=$2 where id=$1',[shut,t])};
 await name('[취소] 가상 조사');await assert.rejects(add(shut,c),e=>e.code==='WD002');assert.equal((await left(shut)).length,1);
 await login(c);await assert.rejects(add(shut,a),e=>['42501','23503'].includes(e.code));
 await name('가상 조사');await add(shut,c);assert.equal((await left(shut)).length,2);
 await db.exec('reset role');await db.exec('reset test.claims');await query('delete from wd_requests where id=any($1::uuid[])',[[poll,shut]]);
 await db.exec('set role anon');await assert.rejects(query('select wd_take_back($1,1)',[poll]),e=>e.code==='42501');await db.exec('reset role');
 console.log('PASS · 거두기와 완료의 차례를 서버가 가려 기록을 지킴 · 같은 사람은 한 요청에 한 번만 · 취소한 요청에는 더하지 않음');
}
const run=async()=>{
 await require('./roster-sql.cjs')();
 await require('./roster-login.cjs')();
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('test.claims', true),'')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
 grant usage on schema auth to authenticated,anon;`);
 await db.exec(readFileSync(join(__dirname,'..','supabase/migrations/20261220153919_school_shared_work.sql'),'utf8'));
 await db.exec(readFileSync(join(__dirname,'..','supabase/migrations/20261220155528_school_member_query_plan.sql'),'utf8'));
 await db.exec(readFileSync(join(__dirname,'..','tools/check-school-access.sql'),'utf8'));
 const query=async(sql,args=[])=>(await db.query(sql,args)).rows;
 const login=async(sub,provider='google',anonymous=false)=>{
  await db.exec('reset role;set role authenticated;');
  await query("select set_config('test.claims',$1,false)",[JSON.stringify({sub,app_metadata:{provider},is_anonymous:anonymous,user_metadata:{provider:'google',role:'admin'}})]);
 };
 const deny=async(sql,code='42501')=>assert.rejects(query(sql),e=>e.code===code);
 const rows=async(name,n)=>assert.equal((await query('select * from public.wd_'+name)).length,n,name);
 for(const id of [a,b,c,other,unlisted])await query('insert into auth.users values ($1)',[id]);
 for(const id of [a,b,c,other])await query('insert into wd_members(user_id,school_id)values ($1,$2)',[id,id===other?second:school]);
 assert.equal((await query("select * from pg_class where relname in ('wd_members','wd_events','wd_requests','wd_answers') and relrowsecurity")).length,4);
 assert.equal((await query("select count(*)::int n from pg_policies where schemaname='public'"))[0].n,12);
 assert.equal((await query("select count(*)::int n from pg_indexes where indexname='wd_answers_request'"))[0].n,1);
 await db.exec('set role anon;');
 for (const table of ['members','events','requests','answers'])await deny('select * from wd_'+table);
 await login(unlisted);
 await deny(`insert into wd_events(school_id,title,event_date) values ('${school}','미승인 일정',current_date)`);
 await deny(`insert into wd_members(user_id,school_id) values ('${unlisted}','${school}')`);
 await login(a);
 await rows('members',1);
 await deny('update wd_members set active=false');
 await deny(`insert into wd_events(school_id,title,event_date) values ('${second}','다른 조직',current_date)`);
 await query(`insert into wd_events(id,school_id,title,event_date) values ('${event}','${school}','예시 일정',current_date)`);
 await query(`insert into wd_requests(id,school_id,title,due,kind) values ('${request}','${school}','예시 조사',current_date,'poll')`);
 await deny(`insert into wd_answers(request_id,school_id,kind,respondent_id) values ('${request}','${school}','poll','${other}')`,'23503');
 await query(`insert into wd_answers(request_id,school_id,kind,respondent_id) values ('${request}','${school}','poll','${b}')`);
 await rows('answers',1);
 assert.equal((await query("update wd_answers set answer='yes' returning *")).length,0);
 await login(b);
 await rows('events',1);await rows('answers',1);await rows('requests',1);
 assert.equal((await query("update wd_events set title='변경' returning *")).length,0);
 assert.equal((await query('delete from wd_requests returning *')).length,0);
 await deny("update wd_answers set answer='자유 입력'","23514");
 await deny("update wd_answers set revision=10");
 await deny(`update wd_answers set respondent_id='${a}'`);
 assert.equal((await query("update wd_answers set answer='yes' where revision=1 returning revision"))[0].revision,2);
 assert.equal((await query("update wd_answers set answer='no' where revision=1 returning revision")).length,0);
 await deny("update wd_answers set author_id=auth.uid()");
 await deny("delete from wd_answers");
 await login(c);
 await rows('events',1);await rows('answers',0);await rows('requests',0);
 await login(a);
 assert.equal((await query('select answer from wd_answers'))[0].answer,'yes');
 assert.equal((await query("update wd_events set title='새 일정' where revision=1 returning revision"))[0].revision,2);
 for(const identity of [[other],[unlisted],[a,'email'],[a,'google',true]]){
   await login(...identity);
   for(const table of ['events','answers','requests'])await rows(table,0);
 }
 await db.exec('reset role');
 await query('update wd_members set active=false where user_id=$1',[b]);await login(b);
 for(const table of ['members','events','answers','requests'])await rows(table,0);
 await login(a);
 await query(`insert into wd_requests(school_id,title,due,kind) values ('${school}','예시 제출',current_date,'check')`);
 const check=(await query("select id from wd_requests where kind='check'"))[0].id;
 await query(`insert into wd_answers(request_id,school_id,kind,respondent_id) values ('${check}','${school}','check','${c}')`);
 await login(c);
 await deny("update wd_answers set answer='yes'","23514");
 assert.equal((await query("update wd_answers set answer='done' where revision=1 returning revision"))[0].revision,2);
 await login(a);await query('delete from wd_requests');await rows('answers',0);
 await db.exec("reset role;reset test.claims;");
 await db.exec("alter table auth.users add column email text,add column email_confirmed_at timestamptz default now();create table auth.identities(user_id uuid,provider text); insert into auth.identities select id,'google' from auth.users;update auth.users set email=id::text||'@school.example';");
 await db.exec(readFileSync(join(__dirname,'..','supabase/migrations/20261220160448_school_team_roles.sql'),'utf8'));
 await query("update wd_members set staff_role='admin' where user_id=$1",[a]);
 await db.exec(readFileSync(join(__dirname,'..','tools/check-school-access.sql'),'utf8'));
 const act=(op,id,role)=>query('select public.wd_manage_staff($1,$2,$3)',[op,id+'@school.example',role]);
 const people=async()=>new Set((await query('select * from public.wd_people()')).map(x=>x.member_id));
 await db.exec('set role anon');
 await deny('select * from wd_signal');await deny('select * from wd_people()');
 await login(c);
 assert.deepEqual(await people(),new Set([a,c]));
 await assert.rejects(act('grant',a,'admin'));
 await login(a);
 await assert.rejects(act('transfer',a,'admin'));
 await assert.rejects(act('approve',other,'pending'));
 await act('approve',b,'pending');await act('approve',unlisted,'pending');
 await act('suspend',unlisted,'teacher');
 await login(unlisted);assert.equal((await people()).size,0);await rows('signal',0);
 await login(a);
 const post=ids=>query("select wd_new_request($1,$2,'check','모의 제출',current_date,$3::uuid[])",[request,school,ids]);
 await assert.rejects(post([other]));await rows('requests',0);
 await db.exec('reset role');
 await db.exec(readFileSync(join(__dirname,'..','supabase/migrations/20261229023000_school_progress.sql'),'utf8'));
 // 대시보드의 ‘학교 서버 맞추기’는 이미 넣은 서버에도 다시 넣을 수 있고, 아래 제한이 그대로 지켜진다.
 for(let i=0;i<2;i++)await db.exec('begin;'+readFileSync(join(__dirname,'..','app/progress.sql'),'utf8')+'commit;');
 await query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-wd-progress':'1'})]);
 // 관리자도 받는 분이 아니면 주석을 볼 수 없어야 한다.
 const memo=randomUUID(),task=randomUUID();
 await login(c);
 await query("insert into wd_requests(id,school_id,kind,title,due) values($1,$2,'check','[일정진행] 협의 준비',current_date),($3,$2,'check','[일정진행] 자료 준비',current_date)",[memo,school,task]);
 await rows('requests',2);
 await login(b);await rows('requests',0);
 await login(c);
 await query("insert into wd_answers(request_id,school_id,kind,respondent_id) values($1,$2,'check',$3),($4,$2,'check',$3)",[memo,school,b,task]);
 for(const id of [a,other,unlisted]){await login(id);await rows('requests',0);await rows('answers',0)}
 await login(b);await rows('requests',2);await rows('answers',2);
 const respond=()=>query("update wd_answers set answer='done' where request_id=$1 returning request_id",[task]);
 assert.equal((await respond()).length,0);
 await query("select set_config('request.headers','{}',false)");
 await rows('requests',0);assert.equal((await respond()).length,0);
 await query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-wd-progress':'1'})]);
 await rows('requests',2);
 console.log('PASS · 구버전 진행 요청 숨김 · 신구 버전 모두 수신자가 진행 행에 응답하지 못함');
 await login(c);await query('delete from wd_requests where id in ($1,$2)',[memo,task]);
 await login(b);await rows('requests',0);await rows('answers',0);
 await login(a);
 // 작성자와 받는 사람이 각자 제출하고, 개인별 상태가 구분되는지 본다.
 await post([a,b]);await rows('answers',2);
 await login(c);await rows('requests',0);
 await login(b);await query("update wd_answers set answer='done' where request_id=$1",[request]);
 await login(a);
 const states=await query('select respondent_id,answer from wd_answers where request_id=$1',[request]);
 assert.equal(states.find(x=>x.respondent_id===a).answer,null);
 assert.equal(states.find(x=>x.respondent_id===b).answer,'done');
 await query('delete from wd_requests where id=$1',[request]);
 await post([b,c]);await rows('requests',1);await rows('answers',2);
 await assert.rejects(post([b,c]));await rows('requests',1);
 await act('grant',b,'teacher');await act('revoke',b,'admin');
 await act('transfer',b,'teacher');await assert.rejects(act('grant',c,'teacher'));
 await login(b);await rows('answers',1);await rows('signal',1);
 await db.exec('reset role');
 await db.exec(readFileSync(join(__dirname,'..','supabase/migrations/20261221071000_school_sheet_links.sql'),'utf8'));
 await query("insert into wd_sheet_links values ($1,$2,'demoWorkbook123',0)",[school,c]);
 await login(b);await rows('sheet_links',0);
 await login(other);await rows('sheet_links',0);
 await login(c,'email');await rows('sheet_links',0);
 await login(c);await rows('sheet_links',1);
 await deny('delete from wd_sheet_links');
 await deny('update wd_sheet_links set tab_id=1');
 await deny("insert into wd_sheet_links select * from wd_sheet_links");
 await db.exec('reset role;set role anon');await deny('select * from wd_sheet_links');
 await login(b);await act('suspend',c,'teacher');
 await login(c);await rows('requests',0);await rows('signal',0);await rows('sheet_links',0);
 // 점검 SQL이 시트 링크 표도 확인한다. 권한이 느슨해지면 PASS를 내지 않는다.
 const checkSql=readFileSync(join(__dirname,'..','tools/check-school-access.sql'),'utf8');
 await db.exec('reset role;reset test.claims;');
 await db.exec(checkSql);
 for(const loose of ['grant update on public.wd_sheet_links to authenticated','grant select on public.wd_sheet_links to anon',
   'alter table public.wd_sheet_links disable row level security',
   'create policy wd_all_sheet_links on public.wd_sheet_links for select to authenticated using (true)']){
  await db.exec('reset role;begin;'+loose);
  await assert.rejects(db.exec(checkSql),/sheet link|Unapproved/,loose);
  await db.exec('rollback;reset role;');
 }
 await db.exec(checkSql);
 // 주간업무 함께 쓰기: 있던 일정은 그대로, 이전 설치판도 그대로, 고치기는 넣은 사람만, 지우기는 넣은 사람과 관리자만.
 const kept=(await query('select * from wd_events order by id'));
 assert.ok(kept.length>0);
 await db.exec(readFileSync(join(__dirname,'..','supabase/migrations/20261226090000_school_shared_week.sql'),'utf8'));
 const after=await query('select * from wd_events order by id');
 kept.forEach((x,i)=>{for(const k in x)assert.deepEqual(after[i][k],x[k],k);assert.deepEqual([after[i].section,after[i].time_text,after[i].owner,after[i].deadline],['업무','','',false])});
 await db.exec(checkSql);
 await query("update wd_members set active=true,staff_role='teacher' where user_id=$1",[c]);
 await query("insert into auth.users(id,email) values($1,'boss@school.example')",[second]);
 await query("insert into wd_members(user_id,school_id,staff_role) values($1,$2,'admin')",[second,second]);
 const row=async(title,extra='')=>(await query(`insert into wd_events(school_id,title,event_date${extra&&',section,time_text,target,owner,note,deadline'}) values('${school}','${title}',current_date${extra}) returning id`))[0].id;
 await login(c);
 const oldApp=await row('이전 설치판 일정'),week=await row('예시 출장',",'출장','14:30~16:00','6학년','가상교사','비고',false"),spare=await row('예시 행사');
 assert.equal((await query('update wd_events set title=$1 where id=$2 and revision=1 returning revision',['이전 설치판에서 고침',oldApp]))[0].revision,2);
 await deny(`update wd_events set section='기타' where id='${week}'`,'23514');
 await deny(`update wd_events set time_text='${'가'.repeat(41)}' where id='${week}'`,'23514');
 await deny(`update wd_events set author_id='${b}' where id='${week}'`);
 await deny(`insert into wd_events(school_id,title,event_date,author_id) values('${school}','남의 이름',current_date,'${b}')`);
 // 다른 학교 관리자는 보지도 지우지도 못한다.
 await login(second);await rows('events',0);assert.equal((await query('delete from wd_events returning id')).length,0);
 // 같은 학교의 다른 선생님은 보기만 한다. 관리자는 지울 수 있지만 고치지는 못한다.
 await login(a);
 assert.equal((await query('select owner from wd_events where id=$1',[week]))[0].owner,'가상교사');
 assert.equal((await query("update wd_events set owner='다른 이름' where id=$1 returning id",[week])).length,0);
 assert.equal((await query('delete from wd_events where id=$1 returning id',[week])).length,0);
 await login(b);assert.equal((await query('select member_role from wd_people() where member_id=$1',[b]))[0].member_role,'admin');
 assert.equal((await query("update wd_events set owner='다른 이름' where id=$1 returning id",[week])).length,0);
 assert.equal((await query('delete from wd_events where id=$1 returning id',[week])).length,1);
 // 사용이 해제된 선생님의 일정은 남고, 관리자가 지울 수 있다. 해제된 사람은 자기 것도 지우지 못한다.
 await act('suspend',c,'teacher');
 await login(c);assert.equal((await query('delete from wd_events returning id')).length,0);
 await login(b);assert.equal((await query('delete from wd_events where id=$1 returning id',[spare])).length,1);
 await db.exec('reset role;set role anon');await deny('select section from wd_events');
 await db.exec('reset role;reset test.claims;');await db.exec(checkSql);
 await query('update wd_members set active=true where user_id=$1',[c]);
 await query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-wd-progress':'1'})]);
 await takingBack({query,login});await db.exec(checkSql);
 console.log('PASS · 주간업무 함께 쓰기: 있던 일정과 이전 설치판 유지, 고치기는 넣은 사람만, 지우기는 넣은 사람과 같은 학교 관리자만');
 console.log('PASS · 점검 SQL이 시트 링크 표의 느슨한 권한 4가지를 잡음');
 console.log('PASS · 시트 링크는 본인만 읽고 다른 교사·관리자·다른 학교·익명·정지 계정은 읽지 못함');
 console.log('PASS · 학교 관리자 승인, 해제, 인계, 원자적 요청 등록, 변경 알림 격리');
 console.log('PASS · 임시 PostgreSQL · 4개 표 RLS · 소속 학교와 대상자 격리 · 익명, 미승인, 해제, 다른 로그인 방식 거절 · 응답·수정 충돌');
};
run().catch(e=>{console.error(e.code,e.message);process.exitCode=1}).finally(()=>db.close());
