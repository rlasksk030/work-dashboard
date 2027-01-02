'use strict';
// 초기 설치용과 기존 학교용 SQL을 분리한다. 실행 목록에 없는 변경은 빌드와 새 설치에서 모두 멈춘다.
const fs=require('node:fs'),path=require('node:path');
const folder=path.join(__dirname,'..','supabase','migrations');
const weekFile='20261226090000_school_shared_week.sql';
const migrations=['20261220153919_school_shared_work.sql','20261220155528_school_member_query_plan.sql',
 '20261220160448_school_team_roles.sql','20261221071000_school_sheet_links.sql',weekFile,'20261229023000_school_progress.sql',
 '20270102120000_school_take_back.sql'];
function sources(){
 const found=fs.readdirSync(folder).filter(f=>f.endsWith('.sql')).sort();
 if(JSON.stringify(found)!==JSON.stringify(migrations))throw Error('manifest');
 // 파일이 스스로 여닫는 트랜잭션 줄(begin; commit;)은 뺀다. 마법사가 한 묶음으로 감싸 실행하므로, 남겨 두면 도중에 확정돼 버린다.
 return migrations.map(f=>fs.readFileSync(path.join(folder,f),'utf8').replace(/^(begin|commit);[ \t]*\r?$/gim,''));
}
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const lock="select pg_advisory_xact_lock(hashtext('wd_initial_setup'));";
function schemaSQL(id){
 if(!uuid(id))throw Error('schema');
 return ['begin;',lock,
 "do $$ begin if exists(select 1 from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v','p','m','f')) or to_regnamespace('wd_private') is not null then raise exception 'not empty'; end if; end $$;",
 ...sources(),"comment on schema wd_private is 'wd-"+id+"';","notify pgrst, 'reload schema';",'commit;'].join('\n');
}
const fields=['section','time_text','target','owner','note','deadline'];
const weekly=fields.map(k=>"'"+k+"'").join(',');
const common=`select count(*)::int as secured from pg_class
 where relnamespace='public'::regnamespace and relkind='r' and relrowsecurity
 and relname in ('wd_members','wd_events','wd_requests','wd_answers','wd_sheet_links','wd_signal')
 and not has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')`;
const weekState=`select count(*)::int as present,
 count(*) filter(where attnotnull and atthasdef
   and atttypid=(case when attname='deadline' then 'bool'::regtype else 'text'::regtype end)
   and has_column_privilege('authenticated',attrelid,attnum,'SELECT')
   and has_column_privilege('authenticated',attrelid,attnum,'INSERT')
   and has_column_privilege('authenticated',attrelid,attnum,'UPDATE'))::int as usable
 from pg_attribute where attrelid=to_regclass('public.wd_events') and not attisdropped and attname in (${weekly})`;
const inspectSQL=`select obj_description(to_regnamespace('wd_private'),'pg_namespace') as marker,
 to_regnamespace('wd_private') is null and not exists(select 1 from pg_class
 where relnamespace='public'::regnamespace and relkind in ('r','v','p','m','f')) as empty,
 core.*,week.* from (${common}) core cross join (${weekState}) week`;
function layout(state,sid,manual=false){
 if(!uuid(sid)||state?.secured!==6||!(state.marker==='wd-'+sid||manual&&state.marker===null))throw Error('schema');
 if(state.present===0&&state.usable===0)return 'old';
 if(state.present===fields.length&&state.usable===fields.length)return 'ready';
 throw Error('partial');
}
// 기존 학교에는 승인한 한 가지 변경만 적용한다. 로그인한 관리자와 학교를 트랜잭션 안에서 다시 대조한다.
// 관리자가 아직 만들어지지 않은 신규 서버를 이어서 설정할 때에는 마법사 자체의 학교 표식과 빈 명단이 필요하다.
function upgradeSQL(sid,uid){
 if(!uuid(sid)||uid!==undefined&&!uuid(uid))throw Error('schema');
 const expected=uid?`exists(select 1 from public.wd_members where school_id='${sid}' and user_id='${uid}' and active and staff_role='admin')`:
 `marker='wd-${sid}' and not exists(select 1 from public.wd_members)`;
 return `begin;
 set local lock_timeout='5s';
 ${lock}
 lock table public.wd_members in share mode;
 lock table public.wd_events in access exclusive mode;
 do $guard$
 declare marker text:=obj_description(to_regnamespace('wd_private'),'pg_namespace');
 begin
 if to_regnamespace('wd_private') is null or (marker is not null and marker<>'wd-${sid}')
 or (${expected}) is not true
 or exists(select 1 from public.wd_members where school_id<>'${sid}')
 or (${common})<>6
 or not exists(select 1 from pg_policy where polrelid='public.wd_events'::regclass and polname='wd_events_remove')
 or (select present from (${weekState}) w)<>0 then raise exception 'schema'; end if;
 end $guard$;
 ${sources()[migrations.indexOf(weekFile)]}
 do $verify$ begin if (select usable from (${weekState}) w)<>6 then raise exception 'schema'; end if; end $verify$;
 commit;`;
}
// 데이터 API가 실제로 인식하는 칸 이름만 확인한다. 업무 행은 읽지 않는다.
async function probe(server,access,io){
 const get=async(table,cols)=>{
  io.signal.throwIfAborted();
  const res=await (io.send||fetch)('https://'+server.project+'.supabase.co/rest/v1/wd_'+table+'?select='+cols+'&limit=0',{
   method:'GET',redirect:'error',headers:{apikey:server.key,Authorization:'Bearer '+access},
   signal:AbortSignal.any([io.signal,AbortSignal.timeout(15000)])});
  const body=await res.json();
  if(!res.ok&&table==='events'&&cols===fields.join(',')&&res.status===400&&['42703','PGRST204'].includes(body?.code))return 'missing';
  if(!res.ok||!Array.isArray(body)||body.length!==0)throw Error('probe');
  return 'ready';
 };
 await Promise.all([['events','id,revision,updated_at'],['requests','id,due'],['answers','request_id'],
  ['signal','change_id'],['sheet_links','tab_id']].map(args=>get(...args)));
 const week=await get('events',fields.join(','));
 io.signal.throwIfAborted();
 return week;
}
async function ready(server,access,io){
 for(let i=0;i<4;i++){
  if(await probe(server,access,io)==='ready')return true;
  if(i<3)await (io.sleep||require('node:timers/promises').setTimeout)(1500,undefined,{signal:io.signal});
 }
 return false;
}
module.exports={sources,schemaSQL,inspectSQL,upgradeSQL,layout,probe,ready};
