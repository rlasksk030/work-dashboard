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
// 제목·설명·선택한 준비 항목만 별도 행으로 둔다. 각 행은 같은 대상자 정책을 쓴다.
// 헤더에는 일정 구분값, 나머지 행에는 이 공유의 고유 번호만 넣는다.
const casePrefix='[일정진행] ';
function parseProgress(requests,answers,actor){
 const ids=new Set(),groups=new Map(),targets=new Map();
 for(const a of answers){
  if(!targets.has(a.request_id))targets.set(a.request_id,[]);
  targets.get(a.request_id).push(a.respondent_id)
 }
 const parts=[];
 for(const r of requests){
  if(r.kind!=='check'||!r.title.startsWith(casePrefix))continue;
  ids.add(r.id);
  const to=targets.get(r.id)||[];
  if(r.author_id!==actor&&!to.includes(actor))continue;
  const m=/^([a-f0-9-]+) ([HN01]) (.+)$/.exec(r.title.slice(casePrefix.length));
  if(!m)continue;
  const [,key,type,label]=m;
  if(type==='H')groups.set(r.id,{id:r.id,author_id:r.author_id,date:r.due,title:label,tag:key,to,items:[],note:'',ids:[r.id]});
  else parts.push({key,type,label,r,to})
 }
 for(const {key,type,label,r,to} of parts){
  const g=groups.get(key);
  if(!g||r.author_id!==g.author_id||g.date!==r.due)continue;
  g.ids.push(r.id);
  if(type==='N')g.note=label;
  else g.items.push({id:r.id,label,done:type==='1',revision:r.revision,to})
 }
 return {progress:[...groups.values()],requests:requests.filter(r=>!ids.has(r.id)),answers:answers.filter(a=>!ids.has(a.request_id))};
}
function checkAudience(targets,people,actor){
 check(Array.isArray(targets)&&targets.length>=1&&targets.length<=2);
 const ids=targets.map(t=>{
  check(uuid(t?.id)&&t.id!==actor&&people.has(t.id)&&people.get(t.id).email===t.email);
  return t.id
 });
 check(new Set(ids).size===ids.length);return ids
}
function progressRows(x,people,actor,sid){
 const {date,tag,items}=x,targets=checkAudience(x.targets,people,actor);
 check(x.reviewed===true&&day(date)&&typeof tag==='string'&&/^[a-f0-9]{24}$/.test(tag));
 const title=text(x.title,110),note=text(x.note,100);
 check(title&&Array.isArray(items)&&items.length<=40&&(items.length||note));
 const requests=[],answers=[],itemIds=[];
 function row(content){
  const id=randomUUID(),kind='check',school_id=sid;
  requests.push({id,school_id,kind,title:casePrefix+content,due:date});
  for(const respondent_id of targets)answers.push({request_id:id,school_id,kind,respondent_id});
  return id
 }
 const id=row(tag+' H '+title);
 if(note)row(id+' N '+note);
 for(const item of items){
  const label=text(item?.label,100);check(label&&typeof item.done==='boolean');
  itemIds.push(row(id+' '+Number(item.done)+' '+label))
 }
 return {id,requests,answers,itemIds};
}
// 전송 허용 목록입니다. 화면 상태나 로컬 일정 객체 전체를 받지 않습니다.
function command(input,people){
 const {op,id,revision}=input;
 const key=randomUUID();
 if(op==='deleteRequest'||op==='deleteEvent'){
  check(input.confirm===true&&uuid(id)&&Number.isSafeInteger(revision)&&revision>0);
  return {op,key,id,revision};
 }
 const targets=()=>{
  const ids=input.targets;
  check(Array.isArray(ids)&&ids.length>0&&ids.length<=200&&new Set(ids).size===ids.length&&ids.every(id=>uuid(id)&&people.has(id)));
  return [...ids];
 };
 // 이미 보낸 요청에 받는 사람을 더한다. 제목·날짜는 대기 목록에 보일 때만 쓰고 서버의 요청은 바꾸지 않는다.
 if(op==='addTargets'){
  check(input.reviewed===true&&uuid(id)&&day(input.date));
  return {op,key,id,title:text(input.title,150),date:input.date,targets:targets()};
 }
 if(op==='answer'){
  check(uuid(id)&&Number.isSafeInteger(revision)&&revision>0&&['yes','no','maybe','done','pending'].includes(input.answer));
  return {key,op,id,revision,answer:input.answer};
 }
 check(input.reviewed===true&&day(input.date));
 const title=text(input.title,150);
 check(title);
 if(op==='newRequest'||op==='editRequest')check(!title.replace(/^\[취소\] /,'').startsWith(casePrefix));
 if(op==='editRequest'){
  check(uuid(id)&&Number.isSafeInteger(revision)&&revision>0);
  return {op,key,id,title,date:input.date,revision};
 }
 if(op==='newRequest'){
  const {kind}=input;
  check(['poll','check'].includes(kind));
  return {op,key,id:key,kind,title,date:input.date,targets:targets()};
 }
 check(op==='newEvent'||(op==='editEvent'&&uuid(id)&&Number.isSafeInteger(revision)&&revision>0));
 const time=text(input.time||'',5);
 check(!time||/^([01]\d|2[0-3]):[0-5]\d$/.test(time));
 return {op,key,id:op==='newEvent'?key:id,revision:op==='editEvent'?revision:0,
   title,date:input.date,time,place:text(input.place||'',100)};
}
// 주간업무 줄도 보낼 칸만 받습니다. 쪽지 원문, 보낸 사람, 주석, 함께할 사람은 보내지 않습니다.
function weekCommand(input){
 const {puts,dels}=input||{};
 check(Array.isArray(puts)&&puts.length<=100&&Array.isArray(dels)&&dels.length<=100&&
  dels.every(x=>uuid(x?.id)&&Number.isSafeInteger(x.revision)&&x.revision>0)&&
  new Set([...puts,...dels].map(x=>x?.id)).size===puts.length+dels.length);
 return {dels:dels.map(({id,revision})=>({id,revision})),puts:puts.map(x=>{
  check(uuid(x.id)&&Number.isSafeInteger(x.revision)&&x.revision>=0&&day(x.date)&&['업무','출장','참고'].includes(x.section)&&typeof x.deadline==='boolean');
  const title=text(x.title,150),time=text(x.time,5);
  check(title&&(!time||/^([01]\d|2[0-3]):[0-5]\d$/.test(time)));
  return {id:x.id,revision:x.revision,fields:{title,event_date:x.date,event_time:time||null,place:text(x.place,100),section:x.section,
   time_text:text(x.time_text,40),target:text(x.target,100),owner:text(x.owner,100),note:text(x.note,300),deadline:x.deadline}};
 })};
}
async function result(query){
 const {data,error,status}=await query;
 if(error){
  if(!status||status>=500||status===429)throw Error('offline');
  if(status===401||status===403)throw Error('denied');
  // 학교 서버에 주간업무 칸이 아직 없는 경우입니다.
  if(error.code==='42703'||error.code==='PGRST204')throw Error('column');
  throw Error(error.code==='23505'?'duplicate':'conflict');
 }
 return data;
}
async function schoolTeam({cfg,user,store,createClient,signal,retryDelay=1500}){
 const server=serverPolicy(cfg.server);
 check(server&&user.proof?.token,'denied');
 const {project,schoolId:sid,key}=server;
 const stop=new AbortController();
 const api=createClient('https://'+project+'.supabase.co',key,{
   auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
   global:{headers:{'x-wd-progress':'1'},fetch:(url,opts={})=>fetch(url,{...opts,redirect:'error',signal:AbortSignal.any(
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
 // 학교 서버 승인 대상과 공통 찾기 명단을 구별한다. 거절·중지·대기 상태는 자동 승인하지 않는다.
 async function registerRoster(addresses,stillCurrent,publish){
  check(await verify()==='admin'&&stillCurrent(),'denied');
  const call=(op,drive=null)=>api.rpc('wd_admit',{sid,op,items:addresses,drive});
  const gone=r=>r.status===404||r.error?.code==='PGRST202';
  let response=await call('allow');
  // 마법사가 승인함을 막 추가한 직후에는 서버가 새 함수를 아직 못 볼 수 있어 한 번 더 묻는다.
  if(gone(response)){await new Promise(done=>setTimeout(done,retryDelay));response=await call('allow')}
  if(gone(response))throw Error('admission');
  // 승인함은 있는데 이 학교의 준비만 빠진 경우(마법사가 중간에 멈춘 경우)에는 관리자 권한으로 여기서 준비하고 다시 올린다.
  if(response.error?.message==='school'){
   let seeded=await call('seed',cfg.sharedDriveManager||null);
   // 공용 계정 주소를 서버가 받지 않으면 공용 계정 없이 준비한다.
   if(seeded.error?.message==='drive')seeded=await call('seed');
   if(gone(seeded))throw Error('admission');
   response=seeded.error?seeded:await call('allow');
   if(response.error?.message==='school')throw Error('enrollment');
  }
  // 서버가 거절한 까닭을 나눠 알린다(명단의 주소, 관리자 주소의 도메인).
  const why={mail:'admitMail',domain:'admitDomain',drive:'admitDomain'}[response.error?.message];
  if(why)throw Error(why);
  const list=await result(response);
  check(Array.isArray(list),'setup');
  const people=await result(api.rpc('wd_people'));
  const eligible=new Set([...list.filter(x=>x.state==='allow').map(x=>x.email),
    ...people.filter(x=>x.member_role==='teacher').map(x=>x.mail.toLowerCase())]);
  check(await verify()==='admin'&&stillCurrent(),'denied');
  const session=(await api.auth.getSession()).data?.session;
  check(session?.access_token&&session.user?.id===actor&&stillCurrent(),'denied');
  const accepted=addresses.filter(x=>eligible.has(x));
  const r=await publish(accepted,session.access_token);
  check(Number.isInteger(r?.registered)&&r.registered>=0&&Number.isInteger(r.withdrawn)&&r.withdrawn>=0&&
    r.registered+r.withdrawn===accepted.length&&Number.isInteger(r.total)&&r.total>=r.registered&&r.total<=2000,'directory');
  return {registered:r.registered,total:r.total,withdrawn:r.withdrawn,excluded:addresses.length-accepted.length};
 }
 // 교직원 승인함 상태(관리자만). 주소는 돌려주지 않고 몇 명인지만 돌려준다.
 async function admission(){
  check(await verify()==='admin','denied');
  const r=await api.rpc('wd_admit',{sid,op:'list',items:[],drive:null});
  // code: 서버가 ‘없다’고 한 까닭(PGRST202=함수가 안 보임, 42883·42P01=함수 안에서 쓰는 것이 없음). 원인을 가리는 데만 쓴다.
  if(r.status===404||r.error?.code==='PGRST202')return {state:'missing',code:/^[A-Z0-9]{5,8}$/.test(r.error?.code||'')?r.error.code:'404'};
  const rows=await result(r);
  if(rows==='setup')return {state:'unseeded'};
  check(Array.isArray(rows),'setup');
  const keep=await takesBack();
  return {state:'ready',...(keep===false?{keep}:{}),allow:rows.filter(x=>x.state==='allow').length,pending:rows.filter(x=>x.state==='pending').length};
 }
 // ‘끝낸 기록은 지우지 않는다’는 규칙이 이 서버에 있는가. 없는 번호로 물으므로 아무것도 지우지 않는다. 모르면 null.
 async function takesBack(){
  try{
   const r=await api.rpc('wd_take_back',{item:'00000000-0000-0000-0000-000000000000',seen:0});
   return r.status===404||r.error?.code==='PGRST202'?false:r.error?null:true
  }catch{return null}
 }
 // 승인함을 만들 때 서버가 다시 대조할 관리자 번호. 로그인 값(토큰)은 내보내지 않는다.
 async function adminId(){check(await verify()==='admin','denied');return actor}
 // 실행 중 저장한 명단을 반영한다. 서버가 승인하기 전에는 공동 업무 수신자로 올리지 않는다.
 function updateRoster(next){
  active();
  check(next.school===cfg.school&&next.domain===cfg.domain&&next.clientId===cfg.clientId&&
    next.server?.project===project&&next.server.schoolId===sid&&next.server.key===key&&next.members.has(user.email),'changed');
  cfg={...cfg,members:new Map(next.members)};
  kept=null;
  for(const [id,m] of members)if(!cfg.members.has(m.email))members.delete(id);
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
 const OLD='id,author_id,title,event_date,event_time,place,revision',WEEK=OLD+',section,time_text,target,owner,note,deadline,updated_at';
 let week=null,weekAsked=0,rows=new Map(),since=0,whole=0;
 // 일정은 처음과 6시간마다 전부 받고, 그 사이에는 바뀐 것만 받는다. 건수가 어긋나면(지운 것이 있으면) 다시 전부 받는다.
 async function events(){
  if(week===false&&Date.now()-weekAsked<600000)return list('events',OLD,'id');
  if(since&&Date.now()-whole<6*3600000){
   const fresh=await result(table('events').select(WEEK).eq('school_id',sid).gt('updated_at',new Date(since-120000).toISOString()).order('id').range(0,499));
   const {count,error}=fresh.length<500?await table('events').select('id',{count:'exact',head:true}).eq('school_id',sid):{};
   if(fresh.length<500&&!error){
    const next=new Map(rows);for(const x of fresh)next.set(x.id,x);
    if(next.size===count){keep([...next.values()]);return shown()}
   }
  }
  try{
   const all=await list('events',WEEK,'id');
   week=true;whole=Date.now();keep(all);return shown();
  }catch(e){
   if(e.message!=='column')throw e;
   week=false;weekAsked=Date.now();since=0;return list('events',OLD,'id');
  }
 }
 function keep(all){rows=new Map(all.map(x=>[x.id,x]));since=all.reduce((n,x)=>Math.max(n,Date.parse(x.updated_at)||0),0)}
 const shown=()=>[...rows.values()].map(({updated_at,...x})=>x).sort((a,b)=>a.id<b.id?-1:1);
 // 변경 신호가 지난번과 같으면 다시 받지 않는다. 신호를 읽지 못하면 늘 하던 대로 받는다. 10분에 한 번은 그냥 받는다.
 let mark=null,kept=null,keptAt=0;
 async function signalled(){
  try{const [x]=await result(table('signal').select('change_id').eq('school_id',sid));return x?.change_id||null}
  catch(e){if(e.message==='offline')throw e;return null}
 }
 async function refresh(){
  const now=await signalled();
  if(now&&kept&&now===mark&&kept.role===role&&Date.now()-keptAt<600000){active();return kept}
  await directory();
  const data=await load();
  mark=now;kept=data;keptAt=Date.now();return data;
 }
 async function load(){
  const [events_,requests,answers]=await Promise.all([
   events(),
   list('requests','id,author_id,kind,title,due,revision,updated_at','id'),
   list('answers','request_id,respondent_id,answer,revision,updated_at','request_id')]);
  active();
  unasked(requests,answers);
  return {actor,role,people:[...members.values()],events:events_,...parseProgress(requests,answers,actor),week:week===true};
 }
 // 취소한 뒤에 나에게 붙은 요청은 받은 적이 없는 것과 같다. 서버에 막는 규칙이 아직 없는 학교에서도 요청과 알림이 보이지 않게 뺀다.
 // 취소하기 전에 받은 요청은 지금처럼 ‘취소됨’으로 남고, 보낸 사람이 되살리면 그때부터 보인다.
 function unasked(requests,answers){
  const at=x=>Date.parse(x?.updated_at),late=new Set(requests.filter(r=>r.author_id!==actor&&r.title.startsWith('[취소] ')&&
   answers.some(a=>a.request_id===r.id&&a.respondent_id===actor&&!a.answer&&at(a)>at(r))).map(r=>r.id));
  for(const [L,k] of [[requests,'id'],[answers,'request_id']]){
   if(late.size)L.splice(0,L.length,...L.filter(x=>!late.has(x[k])));
   for(const x of L)delete x.updated_at
  }
 }
 // 같은 요청에 받는 사람을 더한다. 한 요청에 한 사람은 한 줄뿐이라(기본 키), 두 PC에서 같은 순간에 더해도 서버가 둘째를 막는다.
 // 먼저 들어간 사람은 그대로 두고 빠진 사람만 넣는다. 그사이 취소하거나 지운 요청에는 넣지 않는다.
 // 마지막 확인은 서버가 넣는 순간에 한다(take-back.sql의 wd_answers_open). 그 규칙이 없는 서버에서는 넣은 뒤 다시 보고 취소됐으면 알린다.
 async function addTargets(c){
  const open=async()=>{
   const [r]=await result(table('requests').select('title,kind').eq('school_id',sid).eq('id',c.id).eq('author_id',actor));
   check(r&&!r.title.startsWith('[취소] ')&&!r.title.startsWith(casePrefix),'conflict');return r
  };
  const r=await open();
  const row=respondent_id=>({request_id:c.id,school_id:sid,kind:r.kind,respondent_id});
  try{await result(table('answers').insert(c.targets.map(row)));return void await open()}
  catch(e){if(e.message!=='duplicate')throw e}
  for(const id of c.targets){
   active();
   try{await result(table('answers').insert(row(id)))}catch(e){if(e.message!=='duplicate')throw e}
  }
  await open()
 }
 // 재전송 때는 같은 요청 번호와 마지막으로 본 버전을 사용합니다.
 async function write(c){
  const fields={title:c.title,event_date:c.date,event_time:c.time||null,place:c.place};
  const rows=async q=>{const r=await result(q.select('revision'));check(r?.length===1,'conflict')};
  if(c.op==='newEvent')return result(table('events').insert({...fields,id:c.id,school_id:sid}));
  if(c.op==='newRequest')return result(api.rpc('wd_new_request',{item:c.id,group_id:sid,category:c.kind,
   heading:c.title,deadline:c.date,targets:c.targets}));
  if(c.op==='addTargets')return addTargets(c);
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
  // 더한 사람은 모두 들어갔는지 사람마다 확인하며 넣으므로, 거절되었다면 들어가지 않은 것이다.
  if(c.op==='addTargets')return false;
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
  answer:c.answer,conflict:!!c.conflict,...(c.targets?{to:c.targets}:{})}));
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
  // 주간업무는 화면이 이 PC의 줄과 서버의 줄을 견주어 다른 것만 보낸다. 대기열을 거치지 않고, 닿지 않으면 다음에 다시 견준다.
  if(op==='week'){
   const w=weekCommand(input);
   try{
    await verify();active();
    if(week===null)await refresh();
    if(week){
     const row=x=>({...x.fields,id:x.id,school_id:sid}),adds=w.puts.filter(x=>!x.revision);
     // 이미 들어가 있거나 그사이 바뀐 줄은 넘어간다. 화면이 돌려받은 자료로 다시 견준다.
     const pass=async q=>{try{await result(q);return true}catch(e){if(!['conflict','duplicate'].includes(e.message))throw e;return false}};
     if(adds.length&&!await pass(table('events').insert(adds.map(row))))for(const x of adds)await pass(table('events').insert(row(x)));
     for(const x of w.puts)if(x.revision){active();await pass(table('events').update(x.fields).eq('school_id',sid).eq('id',x.id).eq('author_id',actor).eq('revision',x.revision).select('revision'))}
     // 마지막으로 본 판만 지운다. 그사이 다른 PC에서 고친 줄은 남고, 화면이 돌려받은 자료로 다시 묻는다.
     for(const n of new Set(w.dels.map(x=>x.revision))){
      active();await pass(table('events').delete().eq('school_id',sid).eq('author_id',actor).eq('revision',n).in('id',w.dels.filter(x=>x.revision===n).map(x=>x.id)).select('id'))
     }
    }
    return {data:await refresh(),drafts:drafts(),queued:false};
   }catch(e){
    if(e.message==='offline'||e.name==='TypeError'||e.name==='TimeoutError')return {offline:true,drafts:drafts(),queued:false};
    throw e;
   }
  }
  // 학교 일정과 같은 UUID로 제출 요청을 한 번만 만든다. 제목이 같은 다른 일정과 섞지 않는다.
  if(op==='eventTask'||op==='fileDone'){
   check(input.reviewed===true&&uuid(input.id)&&day(input.date));
   await verify();kept=null;
   const d=await refresh(),id=input.id;
   const r=d.requests.find(x=>x.id===id);
   check(!pending.some(x=>x.id===id),'pending');
   active();kept=null;
   if(op==='eventTask'){
    const e=d.events.find(x=>x.id===id&&x.author_id===actor);
    check(e&&e.title===input.title&&e.event_date===input.date&&e.revision===input.revision&&
     !e.title.startsWith('[취소] ')&&Array.isArray(input.targets)&&input.targets.length>0);
    const targets=[actor,...input.targets];
    const c=command({op:'newRequest',reviewed:true,kind:'check',title:e.title,date:e.event_date,targets},members);
    // 다른 PC에서 같은 순간에 먼저 만들었으면, 새로 만들지 않고 빠진 사람만 더한다.
    if(!r)await write({...c,id}).catch(e=>{if(e.message!=='duplicate')throw e;return addTargets({...c,id})});
    else{
     check(r.author_id===actor&&r.kind==='check'&&r.title===e.title&&r.due===e.event_date,'conflict');
     const old=d.answers.filter(a=>a.request_id===id).map(a=>a.respondent_id);
     const more=targets.filter(k=>!old.includes(k));
     check(old.includes(actor)&&old.length+more.length<=200);
     if(more.length)await addTargets({id,targets:more});
    }
   }else{
    const a=d.answers.find(x=>x.request_id===id&&x.respondent_id===actor);
    check(r&&a&&r.kind==='check'&&r.author_id===input.author&&r.title===input.title&&r.due===input.date&&
     r.revision===input.revision&&!r.title.startsWith('[취소] '),'conflict');
    if(a.answer!=='done'){
     check(a.revision===input.answerRevision,'conflict');
     await write({op:'answer',id,answer:'done',revision:a.revision});
    }
   }
   const data=await refresh();
   const rows=data.answers.filter(a=>a.request_id===id);
   check(op==='eventTask'?[actor,...input.targets].every(k=>rows.some(a=>a.respondent_id===k)):
    rows.some(a=>a.respondent_id===actor&&a.answer==='done'),'retry');
   return {data,drafts:drafts(),queued:false};
  }
  if(['shareProgress','stopProgress','progressStatus'].includes(op)){
   let published=null;
   try{
   // 대상 변경이나 중단을 오프라인 대기열에 넣지 않는다. 직전 명단과 공유 번호를 다시 확인한다.
   await verify();kept=null;
   const {progress}=await refresh(),mine=progress.filter(p=>p.author_id===actor);
   active();kept=null;
   if(op==='shareProgress'){
    const pack=progressRows(input,members,actor,sid);
    check(!mine.some(g=>g.tag===input.tag),'conflict');
    // 첫 INSERT로는 본인만 볼 수 있다. 두 번째 INSERT 한 번으로 모든 행의 열람권을 부여한다.
    await result(table('requests').insert(pack.requests));
    try{active();await result(table('answers').insert(pack.answers))}
    catch(e){
     // 응답만 잃은 경우를 포함해 불확실한 공개를 원복한다. 미완료 묶음도 작성자가 중단할 수 있다.
     try{active();await result(table('requests').delete().eq('school_id',sid).eq('author_id',actor).in('id',pack.requests.map(r=>r.id)))}catch{}
     throw e
    }
    published={id:pack.id,itemIds:pack.itemIds};
   }else{
    const g=mine.find(p=>p.id===input.id);check(g,'conflict');
    if(op==='stopProgress'){
     check(input.confirm===true);
     const removed=await result(table('requests').delete().eq('school_id',sid).eq('author_id',actor).in('id',g.ids).select('id'));
     check(removed.length===g.ids.length,'conflict')
    }else{
     const ids=checkAudience(input.targets,members,actor);
     const same=to=>to.length===ids.length&&ids.every(id=>to.includes(id));
     check(same(g.to)&&Array.isArray(input.changes)&&input.changes.length<=40);
     for(const change of input.changes){
      active();
      const item=g.items.find(i=>i.id===change.id);
      check(item&&same(item.to)&&item.revision===change.revision&&typeof change.done==='boolean','conflict');
      const title=casePrefix+g.id+' '+Number(change.done)+' '+item.label;
      const rows=await result(table('requests').update({title}).eq('school_id',sid).eq('author_id',actor).eq('id',item.id).eq('revision',item.revision).select('id'));
      check(rows.length===1,'conflict')
     }
    }
   }
   const data=await refresh();
   if(published)check(data.progress.some(g=>g.id===published.id&&g.to.length===input.targets.length),'retry');
   if(op==='stopProgress')check(!data.progress.some(g=>g.id===input.id),'retry');
   return {data,published,drafts:drafts(),queued:false}
   }catch(e){
    if(published||e.message==='offline'||e.name==='TypeError'||e.name==='TimeoutError'){
     kept=null;
     return {offline:true,published,drafts:drafts(),queued:false}
    }
    throw e
   }
  }
  // 삭제는 대기열에 넣지 않는다. 재연결 뒤 의도하지 않은 삭제를 막는다.
  if(op==='deleteRequest'||op==='deleteEvent'){
   const c=command({...input,op},members);
   check(!pending.some(x=>x.id===c.id),'pending');
   await verify();active();
   // 거두기(keep): 그 순간 받은 사람이 끝냈으면 지우지 않는다. 지울지 말지는 서버가 답을 잠그고 정한다.
   // 이 규칙이 없는 서버에서는 지우지 않고 그대로 돌려준다. 화면은 요청이 남아 있으면 ‘[취소]’로 바꿔 기록을 남긴다.
   if(op==='deleteRequest'&&input.keep===true){
    const r=await api.rpc('wd_take_back',{item:c.id,seen:c.revision});
    kept=null;
    if(!(r.status===404||r.error?.code==='PGRST202'))check(['gone','answered','none'].includes(await result(r)),'conflict');
    return {data:await refresh(),drafts:drafts(),queued:false};
   }
   // 학교 일정은 관리자도 지울 수 있다. 서버가 같은 규칙으로 다시 확인한다.
   const q=table(op==='deleteRequest'?'requests':'events').delete().eq('school_id',sid);
   if(op==='deleteRequest'||role!=='admin')q.eq('author_id',actor);
   const gone=await result(q.eq('id',c.id).eq('revision',c.revision).select('id'));
   check(gone?.length===1,'conflict');
   return {data:await refresh(),drafts:drafts(),queued:false};
  }
  let queued=false;const newSchoolIds=[];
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
    if(c.op==='newEvent')newSchoolIds.push(c.id);
    persist(pending.filter(x=>x!==c));
   }
   return {data:await refresh(),drafts:drafts(),queued,...(newSchoolIds.length?{newSchoolIds}:{})};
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
  return {get role(){return role},watch,close,refreshPeople:()=>serial(directory),verify:()=>serial(verify),admission:()=>serial(admission),adminId:()=>serial(adminId),
   // 원본에 옮길 내용은 화면에서 받지 않고 이 계정이 등록한 학교 일정에서 다시 읽는다.
   publishedWeek:id=>serial(async()=>{
    check(uuid(id));await verify();active();
    const [event]=await result(table('events').select(WEEK).eq('school_id',sid).eq('author_id',actor).eq('id',id).range(0,0));
    active();return event?.author_id===actor&&event.id===id?event:null
   }),
   updateRoster:next=>serial(()=>updateRoster(next)),
   registerRoster:(...args)=>serial(()=>registerRoster(...args)),
   approved:()=>new Set([...members.values()].map(m=>m.email)),
   renew:proof=>serial(async()=>{await authenticate(proof);return verify()}),
   manage:(...args)=>serial(()=>manage(...args)),dispatch:(...args)=>serial(()=>run(...args))};
 }catch(e){close();throw e}
}
module.exports={schoolTeam,command,weekCommand,day,serverPolicy};
