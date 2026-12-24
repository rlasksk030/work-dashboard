'use strict';
const {randomUUID}=require('node:crypto');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
function check(ok,code='input'){if(!ok)throw Error(code)}
function serverPolicy(s){
 if(s==null)return null;
 check(typeof s.project==='string'&&/^[a-z0-9]{20}$/.test(s.project)&&uuid(s.schoolId));
 check(typeof s.key==='string'&&/^sb_publishable_[\w-]{12,150}$/.test(s.key));
 return {schoolId:s.schoolId,project:s.project,key:s.key};
}
function day(s){
 return typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&
   Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
function text(value,max){
 check(typeof value==='string'&&value.length<=max&&!/[\x00-\x1f]/.test(value));
 return value.trim();
}
// 전송 허용 목록입니다. 화면 상태나 로컬 일정 객체 전체를 받지 않습니다.
function command(input,people){
 const {op,id,revision}=input;
 const key=randomUUID();
 if(op==='deleteRequest'||op==='deleteEvent'){
  check(input.confirm===true&&uuid(id)&&Number.isSafeInteger(revision)&&revision>0);
  return {op,key,id,revision};
 }
 if(op==='answer'){
  check(uuid(id)&&Number.isSafeInteger(revision)&&revision>0&&['yes','no','maybe','done','pending'].includes(input.answer));
  return {key,op,id,revision,answer:input.answer};
 }
 check(input.reviewed===true&&day(input.date));
 const title=text(input.title,150);
 check(title);
 if(op==='editRequest'){
  check(uuid(id)&&Number.isSafeInteger(revision)&&revision>0);
  return {op,key,id,title,date:input.date,revision};
 }
 if(op==='newRequest'){
  const {targets,kind}=input;
  check(['poll','check'].includes(kind)&&Array.isArray(targets)&&targets.length>0&&targets.length<=200&&
   new Set(targets).size===targets.length&&targets.every(id=>uuid(id)&&people.has(id)));
  return {op,key,id:key,kind,title,date:input.date,targets:[...targets]};
 }
 check(op==='newEvent'||(op==='editEvent'&&uuid(id)&&Number.isSafeInteger(revision)&&revision>0));
 const time=text(input.time||'',5);
 check(!time||/^([01]\d|2[0-3]):[0-5]\d$/.test(time));
 return {op,key,id:op==='newEvent'?key:id,revision:op==='editEvent'?revision:0,
   title,date:input.date,time,place:text(input.place||'',100)};
}
async function result(query){
 const {data,error,status}=await query;
 if(error){
  if(!status||status>=500||status===429)throw Error('offline');
  if(status===401||status===403)throw Error('denied');
  throw Error(error.code==='23505'?'duplicate':'conflict');
 }
 return data;
}
async function schoolTeam({cfg,user,store,createClient,signal}){
 const server=serverPolicy(cfg.server);
 check(server&&user.proof?.token,'denied');
 const {project,schoolId:sid,key}=server;
 const stop=new AbortController();
 const api=createClient('https://'+project+'.supabase.co',key,{
   auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
   global:{fetch:(url,opts={})=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.any(
     [stop.signal,AbortSignal.timeout(12000),opts.signal].filter(Boolean))})}
 });
 let closed=false, channel, actor, role, members=new Map(), pending=[], tail=Promise.resolve();
 const active=()=>check(!closed&&user.expires>Date.now(),'denied');
 function close(){
  if(closed)return;
  closed=true;stop.abort();
  if(channel)api.removeChannel(channel).catch(()=>{});
  api.realtime?.disconnect();
 }
 signal?.addEventListener('abort',close,{once:true});
 async function authenticate(proof){
  const {data,error}=await api.auth.signInWithIdToken({provider:'google',token:proof.token,...(proof.nonce?{nonce:proof.nonce}:{})});
  if(error){
   if(error.name==='AuthRetryableFetchError'||error.status===429||error.status>=500)throw Error('offline');
   throw Error('serverAuth');
  }
  const u=data?.user;
  check(uuid(u?.id)&&u.email?.toLowerCase()===user.email&&!u.is_anonymous&&
    u.app_metadata?.provider==='google'&&(!actor||actor===u.id),'denied');
  actor=u.id;
 }
 async function verify(){
  active();
  // 서버 로그인을 새로 받지 못한 채 물으면 이름 없는 사람으로 물은 것이 되어 ‘명단에 없음’이 돌아온다. 그것은 거절이 아니다.
  const now=await api.auth.getSession?.();
  if(now&&(now.error||!now.data?.session))throw Error('offline');
  active();
  const rows=await result(api.from('wd_members').select('school_id,staff_role').eq('user_id',actor));
  check(rows.length===1&&rows[0].school_id===sid&&['admin','teacher'].includes(rows[0].staff_role),'denied');
  role=rows[0].staff_role;
  active();return role;
 }
 async function directory(){
  const rows=await result(api.rpc('wd_people'));
  members=new Map(rows.filter(r=>uuid(r.member_id)&&cfg.members.has(r.mail.toLowerCase()))
    .map(r=>[r.member_id,{id:r.member_id,email:r.mail.toLowerCase(),role:r.member_role}]));
  check(members.get(actor)?.email===user.email,'denied');
 }
 function watch(onChange){
  try{channel=api.channel('wd-signal:'+sid).on('postgres_changes',
   {event:'*',schema:'public',table:'wd_signal',filter:'school_id=eq.'+sid},
   ()=>{if(!closed)onChange()}).subscribe()}catch{
   // 변경 신호를 받지 못해도 앱의 주기적인 동기화는 계속됩니다.
   channel=null;
  }
 }
 async function manage(op,email,expected){
  check(await verify()==='admin','denied');
  let notYet='';
  if(op!=='list'){
   check(cfg.members.has(email)&&email!==user.email&&['approve','suspend','grant','revoke','transfer'].includes(op));
   const sent=await api.rpc('wd_manage_staff',{operation:op,target_mail:email,expected});
   // 사용 승인: 그 선생님이 학교 구글 계정으로 아직 한 번도 로그인하지 않았으면 서버에 계정이 없어 넣을 수 없습니다(P0002).
   // 거절로 끝내지 않고 '아직'이라고 알려, 화면이 승인을 예약해 두었다가 첫 로그인 뒤에 다시 보내게 합니다.
   if(op==='approve'&&sent?.error?.code==='P0002')notYet=email;
   // 그사이 다른 관리자가 이미 바꾼 경우(stale)는 지금 명단을 다시 읽어 보여 줍니다.
   else if(!(sent?.error?.code==='P0001'&&/stale/.test(sent.error.message||'')))await result(sent);
   if(op==='transfer'&&!sent?.error){role='teacher';return {transferred:true}}
  }
  await directory();
  const roles=new Map([...members.values()].map(x=>[x.email,x.role]));
  return {members:[...cfg.members.keys()].map(email=>({email,role:roles.get(email)||'pending'})),...(notYet?{notYet}:{})};
 }
 const table=k=>api.from('wd_'+k);
 async function list(k,columns,order){
  const all=[];
  for(let start=0;;start+=500){
   const q=table(k).select(columns).eq('school_id',sid).order(order);
   if(k==='answers')q.order('respondent_id');
   const part=await result(q.range(start,start+499));all.push(...part);
   if(part.length<500)return all;
   check(start<49500,'limit');
  }
 }
 async function load(){
  const [events,requests,answers]=await Promise.all([
   list('events','id,author_id,title,event_date,event_time,place,revision','id'),
   list('requests','id,author_id,kind,title,due,revision','id'),
   list('answers','request_id,respondent_id,answer,revision','request_id')]);
  active();
  return {actor,role,people:[...members.values()],events,requests,answers};
 }
 // 재전송 때는 같은 요청 번호와 마지막으로 본 버전을 사용합니다.
 async function write(c){
  const fields={title:c.title,event_date:c.date,event_time:c.time||null,place:c.place};
  const rows=async q=>{const r=await result(q.select('revision'));check(r?.length===1,'conflict')};
  if(c.op==='newEvent')return result(table('events').insert({...fields,id:c.id,school_id:sid}));
  if(c.op==='newRequest')return result(api.rpc('wd_new_request',{item:c.id,group_id:sid,category:c.kind,
   heading:c.title,deadline:c.date,targets:c.targets}));
  if(c.op==='editRequest')return rows(table('requests').update({title:c.title,due:c.date})
   .eq('school_id',sid).eq('id',c.id).eq('author_id',actor).eq('revision',c.revision));
  if(c.op==='editEvent')return rows(table('events').update(fields).eq('id',c.id).eq('author_id',actor).eq('revision',c.revision));
  if(c.op==='answer')return rows(table('answers').update({answer:c.answer}).eq('request_id',c.id)
   .eq('respondent_id',actor).eq('revision',c.revision));
  throw Error('input');
 }
 async function alreadySaved(c){
  if(c.op==='answer'){
   const [r]=await result(table('answers').select('answer,revision').eq('request_id',c.id).eq('respondent_id',actor));
   return r?.answer===c.answer&&r?.revision===c.revision+1;
  }
  const request=c.op==='newRequest'||c.op==='editRequest';
  const [r]=await result(table(request?'requests':'events').select(request?'title,kind,due,revision':'title,event_date,event_time,place,revision')
    .eq('id',c.id).eq('author_id',actor));
  if(!r||r.title!==c.title)return false;
  if(c.op==='editRequest')return r.due===c.date&&r.revision===c.revision+1;
  if(request)return r.kind===c.kind&&r.due===c.date;
  return r.revision===c.revision+1&&r.event_date===c.date&&(r.event_time||'').slice(0,5)===c.time&&r.place===c.place;
 }
 function persist(next){
  active();
  try{store.write({actor,sid,project,items:next})}catch{throw Error('storage')}
  pending=next;
 }
 const drafts=()=>pending.map(c=>({key:c.key,op:c.op,id:c.id,title:c.title,date:c.date,time:c.time,place:c.place,
  answer:c.answer,conflict:!!c.conflict}));
 async function run(op,input={}){
  active();
  // 양식과 셀은 구글에 남고, 본인에게 지정된 문서와 시작 탭만 반환합니다.
  if(op==='sheetLinks'){
   await verify();
   const rows=await result(api.from('wd_sheet_links').select('document_id,tab_id')
    .eq('school_id',sid).eq('user_id',actor));
   active();
   return {links:rows.filter(r=>typeof r.document_id==='string'&&/^[a-zA-Z0-9_-]{10,180}$/.test(r.document_id)&&
    Number.isInteger(r.tab_id)&&r.tab_id>=0&&r.tab_id<=2147483647).map(r=>({id:r.document_id,tab:r.tab_id}))};
  }
  // 삭제는 대기열에 넣지 않는다. 재연결 뒤 의도하지 않은 삭제를 막는다.
  if(op==='deleteRequest'||op==='deleteEvent'){
   const c=command({...input,op},members);
   check(!pending.some(x=>x.id===c.id),'pending');
   await verify();active();
   const gone=await result(table(op==='deleteRequest'?'requests':'events').delete()
    .eq('school_id',sid).eq('author_id',actor).eq('id',c.id).eq('revision',c.revision).select('id'));
   check(gone?.length===1,'conflict');
   return {data:await load(),drafts:drafts(),queued:false};
  }
  let queued=false;
  if(op==='discard'){
   check(input.confirm===true&&pending.some(c=>c.key===input.key));
   persist(pending.filter(c=>c.key!==input.key));
  }else if(op!=='sync'){
   const c=command({...input,op},members);
   check(pending.length<200&&!pending.some(x=>x.id===c.id),'pending');
   persist([...pending,c]);queued=true;
  }
  try{
   await verify();
   for(const c of [...pending]){
    if(c.conflict)continue;
    active();
    try{await write(c)}
    catch(e){
     if(!['conflict','duplicate'].includes(e.message))throw e;
     if(!await alreadySaved(c)){
      persist(pending.map(x=>x===c?{...x,conflict:true}:x));continue;
     }
    }
    persist(pending.filter(x=>x!==c));
   }
   await directory();
   const data=await load();
   return {data,drafts:drafts(),queued};
  }catch(e){
   if(e.message==='offline'||e.name==='TypeError'||e.name==='TimeoutError')return {offline:true,drafts:drafts(),queued};
   throw e;
  }
 }
 function serial(fn){
  const job=tail.then(fn);tail=job.catch(()=>{});return job;
 }
 try{
  await authenticate(user.proof);
  await verify();await directory();
  const old=store.read();
  if(old){check(old.actor===actor&&old.sid===sid&&old.project===project&&Array.isArray(old.items),'storage');pending=old.items}
  return {get role(){return role},watch,close,refreshPeople:()=>serial(directory),verify:()=>serial(verify),
   approved:()=>new Set([...members.values()].map(m=>m.email)),
   renew:proof=>serial(async()=>{await authenticate(proof);return verify()}),
   manage:(...args)=>serial(()=>manage(...args)),dispatch:(...args)=>serial(()=>run(...args))};
 }catch(e){close();throw e}
}
module.exports={schoolTeam,command,day,serverPolicy};
