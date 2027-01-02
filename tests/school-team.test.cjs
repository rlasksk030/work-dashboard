'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {schoolTeam,command,weekCommand,serverPolicy}=require('../app/school-team.cjs');
const {notifier,schedule,findSchools}=require('../app/school-extras.cjs');
const {receiveCode}=require('../app/school-login.cjs');
const a=randomUUID(),b=randomUUID(),sid=randomUUID();
const mail='teacher@school.example',other='other@school.example';
const cfg={server:{schoolId:sid,project:'a'.repeat(20),key:'sb_publishable_'+'x'.repeat(24)},
 members:new Map([[mail,{}],[other,{}]]),domain:'school.example',clientId:'example.apps.googleusercontent.com'};
const input={op:'newEvent',reviewed:true,title:'가상 행사',date:'2027-03-01',time:'10:15',place:'회의실',
 memo:'제외',locks:{},password:'제외',src:'원문'};
test('허용한 업무 필드만 전달하며 잘못된 날짜, 비밀 키, 외부 주소, 미확인을 차단',()=>{
 const c=command(input);
 assert.deepEqual(Object.keys(c).sort(),['op','key','id','revision','title','date','time','place'].sort());
 for(const v of [{date:'2026-02-29'},{time:'25:12'},{reviewed:false},{title:'  '},{op:'editEvent'},{op:'newRequest',kind:'check',targets:[a]}])
  assert.throws(()=>command({...input,...v},new Map()));
 for(const v of [{key:'sb_secret_test'},{project:'user.example'},{schoolId:'x'}])assert.throws(()=>serverPolicy({...cfg.server,...v}));
});
test('서버용 Google 로그인은 한 번 쓸 난수를 검증한 다음 두 서비스의 형식에 맞춰 전달',async()=>{
 let nonce;
 const flow=await receiveCode(cfg,async url=>{
  const q=new URL(url).searchParams;nonce=q.get('nonce');
  await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=demo');
 },new AbortController().signal);
 assert.equal(nonce,flow.nonce);
 assert.equal(nonce,require('node:crypto').createHash('sha256').update(flow.rawNonce).digest('hex'));
});
function fixture(){
 const state={role:'admin',up:true,events:[],requests:[],answers:[],lost:false,enabled:true,commands:[],current:a};
 let saved;
 const store={read:()=>saved,write:v=>{if(!state.disk)throw Error('disk');saved=structuredClone(v)}};
 state.disk=true;
 const createClient=(url,key,options)=>{
  assert.equal(url,'https://'+cfg.server.project+'.supabase.co');
  assert.equal(options.auth.persistSession,false);
  const ok=data=>({data,status:200}),missing=()=>({error:{},status:0});
  return {auth:{getSession:async()=>({data:{session:{user:{id:state.current},access_token:'test-only'}}}),signInWithIdToken:async args=>{
   assert.equal(args.provider,'google');if(state.authFailed)return {error:{message:'not for display'}};return {data:{user:{id:state.current,email:mail,app_metadata:{provider:'google'}}}};
  }},rpc:(name,body)=>{
   if(name==='wd_admit'){state.commands.push(body);if(state.admitReply)return state.admitReply(body);return ok(state.admit)}
   if(name==='wd_people')return ok([{member_id:a,mail,member_role:state.role},{member_id:b,mail:other,member_role:'teacher'},...(state.extra||[])]);
   if(name==='wd_new_request'){state.requests.push(body);return ok(null)}
   if(name==='wd_manage_staff'){
    state.commands.push(body);
    // 아직 한 번도 로그인하지 않은 선생님은 서버에 계정이 없다.
    if(state.absent?.includes(body.target_mail))return {error:{code:'P0002',message:'query returned no rows'},status:400};
    if(state.stale)return {error:{code:'P0001',message:'stale'},status:400};
    return ok(null);
   }
   throw Error(name);
  },from(name){
   let fields,patch,remove=false,filters={};
   const q={
    eq(k,v){filters[k]=v;return q},order(){return q},range(){return q},
    insert(v){
     if(!state.up)return missing();
     if(state.events.some(x=>x.id===v.id))return {error:{code:'23505'},status:409};
     state.events.push({...v,revision:1,author_id:a});
     if(state.lost){state.lost=false;return missing()}
     return ok(null);
    },
    select(v){fields=v;return q},update(v){patch=v;return q},delete(){remove=true;return q},
    then(cb,reject){try{
     if(!state.up)return cb(missing());
     if(name==='wd_members')return cb(ok(state.enabled?[{school_id:sid,staff_role:state.role}]:[]));
     const rows=state[name.slice(3)].filter(x=>Object.keys(filters).every(k=>x[k]===filters[k]));
     if(remove)state[name.slice(3)]=state[name.slice(3)].filter(x=>!rows.includes(x));
     if(patch)for(const x of rows)Object.assign(x,patch,{revision:x.revision+1});
     return cb(ok(rows.map(x=>Object.fromEntries(fields.split(',').map(k=>[k,x[k]])))));
    }catch(e){return reject(e)}}
   };return q;
  },realtime:{disconnect(){}},channel(){return {on(type,opts,cb){assert.equal(opts.table,'wd_signal');state.ping=cb;return this},subscribe(){return this}}},removeChannel:async()=>{}};
 };
 const open=()=>schoolTeam({cfg,user:{proof:{token:'test'},email:mail,expires:Date.now()+360000},store,createClient,retryDelay:0});
 return {state,store,open};
}
test('학교 서버 Google 인증 실패와 명단 승인 대기는 서로 다르게 안내한다',async()=>{
 const {explain}=require('../app/school-login.cjs'),{state,open}=fixture();
 state.authFailed=true;await assert.rejects(open(),err=>explain(err).startsWith('S07'));
 state.authFailed=false;state.enabled=false;await assert.rejects(open(),err=>explain(err).startsWith('S04'));
});
test('오프라인 작성, 재시작, 실제 저장 후 응답 유실 재전송과 중복 방지',async()=>{
 const {state,store,open}=fixture();
 let t=await open();state.up=false;
 const o=await t.dispatch('newEvent',input);assert.equal(o.offline,true);assert.equal(o.drafts.length,1);
 assert.ok(!JSON.stringify(store.read()).includes('제외'));t.close();
 state.up=true;t=await open();state.lost=true;
 assert.equal((await t.dispatch('sync')).offline,true);
 assert.equal((await t.dispatch('sync')).drafts.length,0);assert.equal(state.events.length,1);
 const id=state.events[0].id;state.events[0].revision++;
 const clash=await t.dispatch('editEvent',{...input,title:'다른 초안',id,revision:1});
 assert.equal(clash.drafts[0].conflict,true);assert.equal(state.events[0].title,input.title);
 await assert.rejects(t.dispatch('discard',{key:clash.drafts[0].key}));
 assert.equal((await t.dispatch('discard',{key:clash.drafts[0].key,confirm:true})).drafts.length,0);
 t.close();
});
test('수신 알림 분리, 요청 범위, 권한 해제, 명단 불일치와 저장 실패 시 차단',async()=>{
 const {state,open}=fixture();let n=0;
 const t=await open();t.watch(()=>n++);state.ping();assert.equal(n,1);
 state.disk=false;await assert.rejects(t.dispatch('newEvent',input),/storage/);assert.equal(state.events.length,0);state.disk=true;
 await t.dispatch('newRequest',{...input,targets:[b],kind:'poll'});
 assert.deepEqual(state.requests[0].targets,[b]);assert.equal(state.requests[0].src,undefined);
 await assert.rejects(t.manage('grant','unknown@school.example','teacher'));
 state.role='teacher';await assert.rejects(t.manage('transfer',other,'teacher'));
 state.enabled=false;await assert.rejects(t.dispatch('sync'),/denied/);t.close();state.ping();assert.equal(n,1);
 state.enabled=true;state.current=b;await assert.rejects(open(),/denied/);
});
test('나이스는 지정 학교·해당 학년도만, 중복 제거, 불완전한 응답 거부',async()=>{
 const codes={code:'0000000',office:'Z00'},row={ATPT_OFCDC_SC_CODE:'Z00',SD_SCHUL_CODE:'0000000',AA_YMD:'20270228',EVENT_NM:'예시 행사',EVENT_CNTNT:'불필요'};
 const send=rows=>async(url,opts)=>{
  const u=new URL(url);assert.equal(u.origin,'https://open.neis.go.kr');assert.equal(u.searchParams.get('AA_TO_YMD'),'20270228');
  assert.equal(opts.redirect,'error');return {ok:true,json:async()=>({SchoolSchedule:[{head:[{list_total_count:rows.length},{RESULT:{CODE:'INFO-000'}}]},{row:rows}]})};
 };
 const fixture='x'.repeat(20);
 assert.deepEqual(await schedule(codes,2026,fixture,send([row,row])),[{title:'예시 행사',date:'2027-02-28'}]);
 for(const bad of [{SD_SCHUL_CODE:'1111111'},{AA_YMD:'20270229'},{EVENT_NM:''}])await assert.rejects(schedule(codes,2026,fixture,send([row,{...row,...bad}])));
 await assert.rejects(schedule(codes,2026,fixture,send([])));
});
test('학교 이름으로 나이스 코드를 찾되 공개 기본정보만 읽고 어긋난 응답은 거절',async()=>{
 const row={ATPT_OFCDC_SC_CODE:'Z00',ATPT_OFCDC_SC_NM:'예시교육청',SD_SCHUL_CODE:'0000001',SCHUL_NM:'예시초등학교',SCHUL_KND_SC_NM:'초등학교',ORG_RDNMA:'예시시 예시로 1',ORG_TELNO:'000'};
 let seen;
 const send=(rows,total=rows?.length)=>async(url,opts)=>{
  seen=new URL(url);assert.equal(seen.origin+seen.pathname,'https://open.neis.go.kr/hub/schoolInfo');assert.equal(opts.redirect,'error');
  return {ok:true,json:async()=>rows?{schoolInfo:[{head:[{list_total_count:total},{RESULT:{CODE:'INFO-000'}}]},{row:rows}]}:{RESULT:{CODE:'INFO-200'}}};
 };
 const found=await findSchools({name:' 예시  초 '},'',send([row,row,{...row,SD_SCHUL_CODE:'0000002',SCHUL_NM:'예시중앙초등학교'}],7));
 assert.deepEqual(found.schools[0],{office:'Z00',code:'0000001',name:'예시초등학교',officeName:'예시교육청',kind:'초등학교',address:'예시시 예시로 1'});
 assert.equal(found.schools.length,2);assert.equal(found.total,7);
 assert.equal(seen.searchParams.get('SCHUL_NM'),'예시 초');assert.equal(seen.searchParams.get('pSize'),'5');
 assert.equal(seen.searchParams.has('KEY'),false);assert.equal(seen.searchParams.has('ATPT_OFCDC_SC_CODE'),false);
 await findSchools({name:'예시',office:'Z00'},'x'.repeat(20),send([row]));
 assert.equal(seen.searchParams.get('KEY'),'x'.repeat(20));assert.equal(seen.searchParams.get('pSize'),'50');
 assert.equal(seen.searchParams.get('ATPT_OFCDC_SC_CODE'),'Z00');
 assert.deepEqual(await findSchools({name:'없는학교'},'',send(null)),{schools:[],total:0});
 for(const bad of [{name:'예'},{name:'예시<b>'},{name:'예시',office:'z0'},{name:'가'.repeat(31)},{}])await assert.rejects(findSchools(bad,'',send([row])));
 for(const bad of [{SD_SCHUL_CODE:'12'},{ATPT_OFCDC_SC_CODE:'zz'},{SCHUL_NM:''}])await assert.rejects(findSchools({name:'예시'},'',send([{...row,...bad}])));
 await assert.rejects(findSchools({name:'예시',office:'Y00'},'',send([row])));
 await assert.rejects(findSchools({name:'예시'},'',async()=>({ok:false})));
});
test('윈도우 알림에는 숫자만 포함하며 연속 알림은 제한',()=>{
 let now=60000;const seen=[];const notify=notifier({show:v=>!!seen.push(v),clock:()=>now});
 assert.equal(notify('내용'),false);assert.equal(notify(3),true);assert.equal(notify(3),false);now+=30001;assert.equal(notify(2),true);
 assert.equal(seen.length,2);assert.ok(seen.every(x=>x.silent&&!x.body.includes('내용')));
});

test('개인별 시작 탭은 현재 학교와 본인만, 잘못된 번호 제외',async()=>{
 const {open,state}=fixture(),team=await open();
 const row={school_id:sid,user_id:a,document_id:'fictional_sheet_01',tab_id:0};
 state.sheet_links=[row,{...row,user_id:b},{...row,school_id:b},{...row,tab_id:-1},{...row,document_id:'https://other.example'}];
 assert.deepEqual(await team.dispatch('sheetLinks'),{links:[{id:row.document_id,tab:0}]});
 state.enabled=false;
 await assert.rejects(team.dispatch('sheetLinks'),/denied/);
 team.close();
});

test('작성자만 공동 요청을 고치고 확인한 최신 일정과 요청만 지운다',async()=>{
 const {state,open}=fixture(),t=await open(),id=randomUUID(),event=randomUUID();
 state.requests.push({id,author_id:a,school_id:sid,due:'2027-03-01',title:'본인 요청',kind:'poll',revision:1});
 state.events.push({id:event,school_id:sid,author_id:b,revision:1,title:'동료 일정'});
 const edit={id,revision:1,date:'2027-03-05',title:'마감 수정',reviewed:true};
 await t.dispatch('editRequest',edit);
 assert.equal(state.requests[0].due,edit.date);assert.equal(state.requests[0].revision,2);
 await assert.rejects(t.dispatch('deleteRequest',{id,revision:2}),/input/);
 await assert.rejects(t.dispatch('deleteRequest',{id,revision:1,confirm:true}),/conflict/);
 // 다른 선생님이 넣은 일정은 관리자만 지울 수 있다.
 state.role='teacher';await assert.rejects(t.dispatch('deleteEvent',{id:event,revision:1,confirm:true}),/conflict/);state.role='admin';
 state.up=false;await assert.rejects(t.dispatch('deleteRequest',{id,revision:2,confirm:true}),/offline/);
 state.up=true;assert.equal((await t.dispatch('sync')).drafts.length,0);assert.equal(state.requests.length,1);
 await t.dispatch('deleteRequest',{id,revision:2,confirm:true});assert.equal(state.requests.length,0);
 state.events[0].author_id=a;await t.dispatch('deleteEvent',{id:event,revision:1,confirm:true});
 assert.equal(state.events.length,0);t.close();
});

test('아직 로그인하지 않은 선생님의 사용 승인은 거절로 끝내지 않고 ‘아직’이라고 알린다',async()=>{
 const {state,open}=fixture();
 const t=await open();
 state.absent=[other];
 const waiting=await t.manage('approve',other,'pending');
 assert.equal(waiting.notYet,other);assert.ok(Array.isArray(waiting.members));
 // 다른 작업(권한 주기)은 같은 까닭으로 넘어가지 않는다.
 await assert.rejects(t.manage('grant',other,'teacher'));
 // 로그인한 뒤에는 그대로 승인된다.
 state.absent=[];
 const done=await t.manage('approve',other,'pending');
 assert.equal(done.notYet,undefined);assert.ok(done.members.some(m=>m.email===other));
 // 그사이 다른 관리자가 이미 바꾼 경우에는 지금 명단을 다시 읽어 돌려준다.
 state.stale=true;
 assert.ok(Array.isArray((await t.manage('approve',other,'pending')).members));
 t.close();
});
test('서버 로그인을 새로 받지 못한 채 물어 돌아온 빈 명단은 거절이 아니라 잠깐 끊긴 것으로 본다',async t=>{
 // 실제 서버 도구(supabase-js)를 그대로 쓰고 통신만 꾸민다.
 const {createClient}=require('@supabase/supabase-js');
 const actor=randomUUID(),before=global.fetch;t.after(()=>{global.fetch=before});
 let refresh=true,listed=true,life=3600;
 const J=(b,status=200)=>new Response(JSON.stringify(b),{status,headers:{'content-type':'application/json'}});
 const session=()=>({access_token:'signed',refresh_token:'again',token_type:'bearer',expires_in:life,expires_at:Math.floor(Date.now()/1000)+life,
  user:{id:actor,aud:'authenticated',email:mail,is_anonymous:false,app_metadata:{provider:'google'},user_metadata:{}}});
 global.fetch=async(url,opts)=>{
  const u=new URL(url);
  if(u.pathname==='/auth/v1/token'){
   if(u.searchParams.get('grant_type')==='refresh_token'&&!refresh)return J({code:'refresh_token_not_found',message:'x'},400);
   return J(session());
  }
  // 이름 없이(공개 키로) 물으면 서버는 빈 명단을 준다.
  const signed=new Headers(opts.headers).get('authorization')==='Bearer signed';
  if(u.pathname.endsWith('/wd_members'))return J(signed&&listed?[{school_id:sid,staff_role:'teacher'}]:[]);
  if(u.pathname.endsWith('/wd_people'))return J([{member_id:actor,mail,member_role:'teacher'}]);
  throw Error('blocked');
 };
 const open=()=>schoolTeam({cfg,user:{proof:{token:'test'},email:mail,expires:Date.now()+360000},store:{read:()=>null,write(){}},createClient});
 const team=await open();t.after(()=>team.close());
 assert.equal(await team.verify(),'teacher');
 listed=false;await assert.rejects(team.verify(),{message:'denied'});listed=true;
 life=-10;await team.renew({token:'test'}).catch(()=>{});
 refresh=false;await assert.rejects(team.verify(),{message:'offline'});
 // 구글 확인으로 다시 로그인하면 이어진다.
 life=3600;assert.equal(await team.renew({token:'test'}),'teacher');
});

test('아침 알림: 건수와 고른 제목만 받고, 조심할 말이 든 제목은 본체에서도 뺀다',()=>{
 const {morningNotifier}=require('../app/school-extras.cjs'),shown=[],send=morningNotifier({show:o=>{shown.push(o.title+' | '+o.body);return true}});
 assert.equal(send({count:3,titles:['계획서 제출','목록표 확인']}),true);
 send({count:2,titles:['학생 상담 기록','010-1234-5678']});send({count:1,titles:['줄\n바꿈']});
 assert.deepEqual(shown,['오늘 마감 3건 | 계획서 제출, 목록표 확인 외 1건','오늘 마감 2건 | 자세한 내용은 대시보드에서 확인해 주세요.','오늘 마감 1건 | 줄 바꿈']);
 send({count:2,titles:['상 담 준비','비밀 번호 변경']});assert.equal(shown.at(-1),'오늘 마감 2건 | 자세한 내용은 대시보드에서 확인해 주세요.','띄어 쓴 말도 뺀다');
 for(const bad of [undefined,{count:0},{count:1.5},{count:1,titles:['가','나']},{count:5,titles:['가','나','다']},{count:1,titles:[{}]}])assert.equal(send(bad),false);
});

const {createServer}=require('./fixture-server.cjs');
const weekRow=(o={})=>({id:randomUUID(),revision:0,title:'예시 출장',date:'2027-03-02',time:'14:30',place:'회의실',section:'출장',time_text:'14:30~16:00',target:'6학년',owner:'가상교사',note:'',deadline:false,...o});
test('주간업무: 정한 칸만 보내고 틀린 구분·날짜·시각·겹친 번호는 거절한다',()=>{
 const out=weekCommand({puts:[{...weekRow(),src:'쪽지 원문',from:'보낸 사람',with:['함께']}],dels:[]});
 assert.deepEqual(Object.keys(out.puts[0].fields).sort(),['deadline','event_date','event_time','note','owner','place','section','target','time_text','title']);
 const id=randomUUID();
 for(const bad of [{section:'기타'},{date:'2027-02-30'},{time:'24:00'},{title:' '},{title:'가'.repeat(151)},{note:'가'.repeat(301)},{owner:'줄\n바꿈'},{deadline:'yes'},{id:'x'},{revision:-1}])
  assert.throws(()=>weekCommand({puts:[weekRow(bad)],dels:[]}),JSON.stringify(bad));
 assert.throws(()=>weekCommand({puts:[weekRow({id})],dels:[{id,revision:1}]}));
 for(const bad of [id,{id},{id,revision:0},{id:'x',revision:1}])assert.throws(()=>weekCommand({puts:[],dels:[bad]}),JSON.stringify(bad));
 assert.throws(()=>weekCommand({puts:Array.from({length:101},()=>weekRow()),dels:[]}));
});
test('주간업무: 두 선생님이 함께 보고, 고치기는 넣은 사람만, 지우기는 넣은 사람과 관리자만',async()=>{
 const db=createServer({week:true}),ana=await db.open('ana'),bo=await db.open('bo','admin'),cy=await db.open('cy');
 const x=weekRow(),y=weekRow({title:'예시 행사',section:'업무'});
 const first=await ana.dispatch('week',{puts:[x,y],dels:[]});
 assert.equal((await ana.publishedWeek(x.id)).title,x.title);
 assert.equal(await cy.publishedWeek(x.id),null);
 assert.equal(await bo.publishedWeek(x.id),null);
 assert.equal(first.data.week,true);assert.equal(first.data.events.length,2);assert.equal(first.data.events[0].updated_at,undefined);
 // 보냈는데 답을 못 받아 다시 보내도 겹치지 않고, 함께 보낸 새 줄은 들어간다.
 const z=weekRow({title:'새 줄'});
 assert.equal((await ana.dispatch('week',{puts:[x,z],dels:[]})).data.events.length,3);
 const seen=(await cy.dispatch('sync')).data.events.find(e=>e.id===x.id);
 assert.deepEqual([seen.section,seen.time_text,seen.owner,seen.target],['출장','14:30~16:00','가상교사','6학년']);
 await cy.dispatch('week',{puts:[{...x,revision:1,title:'남이 고침'}],dels:[{id:y.id,revision:1}]});
 assert.equal(db.events.find(e=>e.id===x.id).title,'예시 출장');assert.equal(db.events.length,3);
 await assert.rejects(cy.dispatch('deleteEvent',{id:y.id,revision:1,confirm:true}),/conflict/);
 await bo.dispatch('sync');await bo.dispatch('week',{puts:[{...x,revision:1,title:'관리자가 고침'}],dels:[]});
 assert.equal(db.events.find(e=>e.id===x.id).title,'예시 출장');
 assert.equal((await bo.dispatch('deleteEvent',{id:y.id,revision:1,confirm:true})).data.events.length,2);
 const now=await ana.dispatch('week',{puts:[{...x,revision:1,title:'넣은 사람이 고침'}],dels:[{id:z.id,revision:1}]});
 assert.deepEqual(now.data.events.map(e=>[e.title,e.revision]),[['넣은 사람이 고침',2]]);
 // 마지막으로 본 판과 다르면(다른 PC에서 그사이 고쳤으면) 지우지 않는다.
 const kept=await ana.dispatch('week',{puts:[],dels:[{id:x.id,revision:1}]});
 assert.deepEqual(kept.data.events.map(e=>[e.title,e.revision]),[['넣은 사람이 고침',2]]);
 assert.equal((await ana.dispatch('week',{puts:[],dels:[{id:x.id,revision:2}]})).data.events.length,0);
 for(const t of [ana,bo,cy])t.close();
});
test('주간업무: 바뀐 것이 없으면 다시 받지 않고, 바뀌면 바뀐 것만 받으며, 지운 것도 알아챈다',async()=>{
 const db=createServer({week:true}),ana=await db.open('ana'),cy=await db.open('cy');
 const list=Array.from({length:40},(_,i)=>weekRow({title:'일정 '+i}));
 await ana.dispatch('week',{puts:list,dels:[]});await cy.dispatch('sync');
 db.old();db.read=0;
 for(let i=0;i<5;i++)assert.equal((await cy.dispatch('sync')).data.events.length,40);
 assert.equal(db.read,0);
 await ana.dispatch('week',{puts:[weekRow({title:'하나 더'})],dels:[]});db.read=0;
 assert.equal((await cy.dispatch('sync')).data.events.length,41);assert.equal(db.read,1);
 await ana.dispatch('week',{puts:[],dels:[{id:list[0].id,revision:1}]});
 const after=(await cy.dispatch('sync')).data.events;assert.equal(after.length,40);assert.ok(!after.some(e=>e.id===list[0].id));
 ana.close();cy.close();
});
test('주간업무 칸이 아직 없는 학교 서버에서는 예전처럼 공동 일정만 쓰고 아무것도 보내지 않는다',async()=>{
 const db=createServer({week:false}),ana=await db.open('ana');
 const o=await ana.dispatch('newEvent',{reviewed:true,title:'예전 방식',date:'2027-03-01'});
 assert.equal(o.data.week,false);assert.equal(o.data.events.length,1);
 const w=await ana.dispatch('week',{puts:[weekRow()],dels:[{id:db.events[0].id,revision:1}]});
 assert.equal(w.data.week,false);assert.equal(db.events.length,1);
 db.up=false;assert.equal((await ana.dispatch('week',{puts:[],dels:[]})).offline,true);ana.close();
});

test('일정 공유는 명시한 사람만 받고, 공개 범위를 바꾸거나 멈출 때 다른 일정은 유지된다',async()=>{
 const db=createServer(),me=db.add('writer'),vice=db.add('vice'),boss=db.add('boss'),other=db.add('other','admin');
 const [a,b,c,d]=await Promise.all(['writer','vice','boss','other'].map(n=>db.open(n)));
 const v={id:vice.id,email:'vice@school.example'},p={id:boss.id,email:'boss@school.example'};
 const input={tag:'d'.repeat(24),date:'2027-03-09',title:'준비 회의',reviewed:true,targets:[v],items:[{done:false,label:'안내문 작성',file:'첨부 제외'}],note:'',src:'원문 제외'};
 for(const patch of [{reviewed:false},{targets:[]},{targets:[p,p]},{targets:[{id:me.id,email:'writer@school.example'}]},
  {targets:[{...p,email:v.email}]},{date:'2027-02-30'},{note:'a\nb'},{items:[]},{items:[{label:'a'.repeat(101),done:true}]}])
  await assert.rejects(a.dispatch('shareProgress',{...input,...patch}),{message:'input'});
 db.up=false;assert.equal((await a.dispatch('shareProgress',input)).offline,true);db.up=true;
 assert.equal((await a.dispatch('sync')).drafts.length,0);assert.equal(db.requests.length,0);
 const {published,data}=await a.dispatch('shareProgress',input);
 assert.equal(data.progress.length,1);assert.equal(data.requests.length,0);assert.equal(data.answers.length,0);
 assert.doesNotMatch(JSON.stringify(db.requests),/제외/);
 await assert.rejects(a.dispatch('shareProgress',input),{message:'conflict'});
 const get=async pc=>(await pc.dispatch('sync')).data.progress;
 assert.equal((await get(b)).length,1);for(const pc of [c,d])assert.deepEqual(await get(pc),[]);
 const status={id:published.id,targets:[v],changes:[{id:published.itemIds[0],revision:1,done:true,label:'변경 금지'}]};
 await assert.rejects(a.dispatch('progressStatus',{...status,targets:[p]}));
 await assert.rejects(b.dispatch('progressStatus',status));
 await a.dispatch('progressStatus',status);
 const item=(await get(b))[0].items[0];assert.ok(item.done);assert.equal(item.label,'안내문 작성');
 await assert.rejects(a.dispatch('progressStatus',status));
 await a.dispatch('shareProgress',{...input,tag:'a'.repeat(24),title:'두 번째',targets:[v,p],items:[],note:'한 줄'});
 assert.equal((await get(c))[0].note,'한 줄');assert.equal((await get(b)).length,2);
 const stop={confirm:true,id:published.id};
 await assert.rejects(d.dispatch('stopProgress',stop));await assert.rejects(b.dispatch('stopProgress',stop));
 await a.dispatch('stopProgress',stop);assert.deepEqual((await get(b)).map(x=>x.title),['두 번째']);
 for(const pc of [a,b,c,d])pc.close()
});

test('진행 공개 뒤 조회가 끊겨도 바인딩 정보를 보관하고 다시 연결하면 같은 항목을 갱신한다',async()=>{
 const db=createServer(),v={id:db.add('vice').id,email:'vice@school.example'},a=await db.open('writer');
 try{
  db.dropAfterAnswers=true;
  const out=await a.dispatch('shareProgress',{reviewed:true,date:'2027-01-05',title:'협의',tag:'b'.repeat(24),targets:[v],items:[{label:'자료',done:false}],note:''});
  assert.equal(out.offline,true);assert.equal(out.published.itemIds.length,1);
  db.up=true;
  const ready=await a.dispatch('progressStatus',{id:out.published.id,targets:[v],changes:[{id:out.published.itemIds[0],revision:1,done:true}]});
  assert.equal(ready.data.progress[0].items[0].done,true);assert.equal(db.requests.length,2)
 }finally{a.close()}
});

test('제출을 철회하면 자동 완료만 되돌리고 직접 확인한 항목은 남긴다',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../app/index.html'),'utf8');
 const start=src.indexOf('function linkAssign(){');
 const rows=[1,2].map(id=>({sent:true,who:'가상',to:'colleague',req:id,done:false}));
 const teamData={actor:'author',requests:rows.map(i=>({author_id:'author',id:i.req})),answers:rows.map(i=>({request_id:i.req,respondent_id:i.to,answer:'done'}))};
 const check=require('node:vm').runInNewContext(src.slice(start,src.indexOf('document.addEventListener',start))+';linkAssign',{S:{checklists:[{items:rows}]},teamData,V:'나',save:()=>true,drawChecklists:()=>{}});
 check();assert.ok(rows.every(i=>i.done));rows[1].by='나';
 teamData.answers.forEach(a=>a.answer='pending');check();
 assert.equal(rows[0].done,false);assert.equal(rows[1].done,true);
 teamData.answers=[];check();assert.equal(rows[0].done,false)
});

test('학교 로그인 등록은 기존 교사와 사전 등록 주소만 허용한다',async t=>{
 const {state,open}=fixture(),team=await open();t.after(()=>team.close());
 const add='new@school.example',deny='blocked@school.example',wait='waiting@school.example';
 state.admit=[{state:'allow',email:add},{state:'denied',email:deny},{state:'pending',email:wait}];
 const addresses=[other,add,deny,wait];
 const out=await team.registerRoster(addresses,()=>true,async (xs,token)=>{
  assert.deepEqual(xs,[other,add]);assert.equal(token,'test-only');return {registered:2,total:3,withdrawn:0}
 });
 assert.deepEqual(out,{registered:2,total:3,withdrawn:0,excluded:2});
 await assert.rejects(team.registerRoster(addresses,()=>true,async()=>({registered:2})),/directory/);
 const merged=await team.registerRoster(addresses,()=>true,async()=>({registered:1,withdrawn:1,total:2}));
 assert.deepEqual(merged,{registered:1,withdrawn:1,total:2,excluded:2});
 assert.equal(state.commands[0].op,'allow');
 // 승인함은 있는데 이 학교 준비만 빠졌으면 관리자 권한으로 준비(seed)한 뒤 다시 올린다. 마법사를 다시 열라고 하지 않는다.
 state.commands.length=0;let ready=false;
 state.admitReply=body=>{
  if(body.op==='seed'){ready=true;return {data:'ready',status:200}}
  return ready?{data:state.admit,status:200}:{error:{code:'P0001',message:'school'},status:400};
 };
 const healed=await team.registerRoster(addresses,()=>true,async()=>({registered:2,withdrawn:0,total:3}));
 assert.deepEqual(healed,{registered:2,withdrawn:0,total:3,excluded:2});
 assert.deepEqual(state.commands.map(c=>c.op),['allow','seed','allow']);
 assert.deepEqual(state.commands[1].items,addresses);
 // 승인함 자체가 없을 때만 마법사 안내를 낸다.
 state.admitReply=()=>({error:{code:'PGRST202',message:'not found'},status:404});
 await assert.rejects(team.registerRoster(addresses,()=>true,()=>assert.fail()),/^Error: admission$/);
 // 방금 추가한 승인함을 서버가 아직 못 본 것이면 한 번 더 물어 이어 간다.
 let asked=0;
 state.admitReply=()=>asked++?{data:state.admit,status:200}:{error:{code:'PGRST202',message:'not found'},status:404};
 assert.equal((await team.registerRoster(addresses,()=>true,async()=>({registered:2,withdrawn:0,total:3}))).registered,2);
 // 공용 계정 주소를 서버가 받지 않으면 공용 계정 없이 준비한다.
 state.commands.length=0;ready=false;
 state.admitReply=body=>{
  if(body.op==='seed'){if(body.drive)return {error:{code:'P0001',message:'drive'},status:400};ready=true;return {data:'ready',status:200}}
  return ready?{data:state.admit,status:200}:{error:{code:'P0001',message:'school'},status:400};
 };
 cfg.sharedDriveManager='shared@school.example';t.after(()=>{delete cfg.sharedDriveManager});
 await team.registerRoster(addresses,()=>true,async()=>({registered:2,withdrawn:0,total:3}));
 delete cfg.sharedDriveManager;
 assert.deepEqual(state.commands.map(c=>[c.op,!!c.drive]),[['allow',false],['seed',true],['seed',false],['allow',false]]);
 // 준비를 해도 그대로면 따로 알리고, 서버가 주소를 거절하면 그 까닭을 알린다.
 state.admitReply=()=>({error:{code:'P0001',message:'school'},status:400});
 await assert.rejects(team.registerRoster(addresses,()=>true,()=>assert.fail()),/^Error: enrollment$/);
 state.admitReply=()=>({error:{code:'P0001',message:'mail'},status:400});
 await assert.rejects(team.registerRoster(addresses,()=>true,()=>assert.fail()),/admitMail/);
 state.admitReply=()=>({error:{code:'P0001',message:'domain'},status:400});
 await assert.rejects(team.registerRoster(addresses,()=>true,()=>assert.fail()),/admitDomain/);
 // 승인함 상태: 없음 → 학교 등록 전 → 있음(몇 명인지만).
 state.admitReply=()=>({error:{code:'PGRST202',message:'not found'},status:404});
 assert.deepEqual(await team.admission(),{state:'missing',code:'PGRST202'});
 state.admitReply=body=>{assert.deepEqual([body.op,body.items],['list',[]]);return {data:'setup',status:200}};
 assert.deepEqual(await team.admission(),{state:'unseeded'});
 state.admitReply=()=>({data:[{state:'allow',email:add},{state:'pending',email:wait},{state:'denied',email:deny}],status:200});
 assert.deepEqual(await team.admission(),{state:'ready',allow:1,pending:1});
 assert.equal(await team.adminId(),a);
 delete state.admitReply;
 state.role='teacher';
 await assert.rejects(team.admission(),/denied/);await assert.rejects(team.adminId(),/denied/);
 await assert.rejects(team.registerRoster(addresses,()=>true,()=>assert.fail()),/denied/);
});

test('명단 저장 직후 관리자 목록 갱신, 서버 승인 전에는 수신자 제외, 복원하면 제외',async t=>{
 const {state,open}=fixture(),team=await open();t.after(()=>team.close());
 const extra='new@school.example',next={...cfg,members:new Map(cfg.members).set(extra,{role:'teacher'})};
 const status=async()=>(await team.manage('list')).members.find(m=>m.email===extra)?.role;
 await assert.rejects(team.updateRoster({...next,server:{...cfg.server,schoolId:randomUUID()}}),/changed/);
 assert.equal(await status(),undefined);
 await team.updateRoster(next);assert.equal(await status(),'pending');
 assert.ok(!team.approved().has(extra));
 state.extra=[{member_id:randomUUID(),mail:extra,member_role:'teacher'}];
 assert.equal(await status(),'teacher');assert.ok(team.approved().has(extra));
 await team.updateRoster(cfg);assert.ok(!team.approved().has(extra));
 assert.equal(await status(),undefined);
});
// 한 선생님의 두 PC와 받는 분들이 같은 가상 서버를 쓴다.
async function twoPCs(t,opts){
 const db=require('./fixture-server.cjs').createServer(opts),join=async(n,r)=>{const x=await db.open(n,r);t.after(()=>x.close());return x};
 for(const n of ['boss','one','two','three'])db.add(n,n==='boss'?'admin':'teacher');
 const id=n=>db.add(n).id,desk=await join('boss','admin'),lap=await join('boss','admin'),one=await join('one'),two=await join('two');
 const ask=async(to,more={})=>{const r=await desk.dispatch('newRequest',{kind:'check',title:'가상 자료 제출',date:'2027-01-20',reviewed:true,targets:to.map(id),...more});return r.data.requests.at(-1)};
 const who=r=>db.answers.filter(a=>a.request_id===r).map(a=>[...['boss','one','two','three']].find(n=>id(n)===a.respondent_id));
 const done=async(pc,r)=>{const d=(await pc.dispatch('sync')).data,a=d.answers.find(a=>a.request_id===r&&a.respondent_id===d.actor);return pc.dispatch('answer',{id:r,answer:'done',revision:a.revision})};
 return {db,id,desk,lap,one,two,ask,who,done}
}
test('받는 사람 더하기: 두 PC에서 같은 순간에 더해도 같은 요청에 한 번만 들어간다 (WD-113 4번)',async t=>{
 const {db,id,desk,lap,one,two,ask,who,done}=await twoPCs(t),r=await ask(['one']),add=(...to)=>({id:r.id,title:r.title,date:r.due,reviewed:true,targets:to.map(id)});
 await done(one,r.id);await lap.dispatch('sync');
 // 두 PC 모두 아직 ‘한 사람만 받았다’고 알고 있다. 겹치는 사람과 겹치지 않는 사람을 섞어 동시에 보낸다.
 const both=await Promise.all([desk.dispatch('addTargets',add('two')),lap.dispatch('addTargets',add('two','three'))]);
 assert.deepEqual(both.map(x=>x.drafts),[[],[]]);assert.equal(db.requests.length,1,'새 요청을 만들지 않는다');
 assert.deepEqual(who(r.id).sort(),['one','three','two']);assert.equal(db.answers.find(a=>a.respondent_id===id('one')).answer,'done','먼저 받은 답은 그대로');
 assert.equal((await two.dispatch('sync')).data.requests.length,1,'받는 분에게 한 번만 보인다');
 // 답만 잃어버려 다시 보내도, 끊긴 동안 적어 두었다가 보내도 한 번이다.
 const late=await ask(['one']);db.up=false;const off=await desk.dispatch('addTargets',{...add('two'),id:late.id});
 assert.equal(off.offline,true);assert.deepEqual(off.drafts.map(d=>[d.op,d.id,d.to]),[['addTargets',late.id,[id('two')]]]);
 db.up=true;await lap.dispatch('addTargets',{...add('two'),id:late.id});assert.deepEqual((await desk.dispatch('sync')).drafts,[]);assert.deepEqual(who(late.id).sort(),['one','two']);
 // 그사이 취소하거나 지운 요청, 남의 요청에는 넣지 않고 ‘확인 필요’로 남긴다.
 const off2=await ask(['one']),edit=await lap.dispatch('sync');assert.ok(edit.data);
 await lap.dispatch('editRequest',{id:off2.id,revision:1,title:'[취소] '+off2.title,date:off2.due,reviewed:true});
 const no=await desk.dispatch('addTargets',{...add('two'),id:off2.id});assert.deepEqual(no.drafts.map(d=>d.conflict),[true]);assert.deepEqual(who(off2.id),['one']);
 await desk.dispatch('discard',{key:no.drafts[0].key,confirm:true});
 const not=await one.dispatch('addTargets',add('three'));assert.equal(not.drafts[0].conflict,true);
 for(const bad of [{targets:[]},{targets:[id('two'),id('two')]},{targets:[randomUUID()]},{reviewed:false},{id:'처음 요청'}])await assert.rejects(desk.dispatch('addTargets',{...add('two'),...bad}),/input/);
});
test('받는 사람을 더하는 바로 그 순간 취소한 요청에는 새 사람이 붙거나 알림이 가지 않는다 (WD-114 3번)',async t=>{
 for(const keep of [true,false]){
  const {db,id,desk,lap,one,two,ask,who}=await twoPCs(t,{keep}),r=await ask(['one']),add=(...to)=>({id:r.id,title:r.title,date:r.due,reviewed:true,targets:to.map(id)}),row=()=>db.requests.find(x=>x.id===r.id);
  const stamp=n=>new Date(Date.now()+n).toISOString(),sees=async pc=>{const d=(await pc.dispatch('sync')).data;return [d.requests.some(x=>x.id===r.id),d.answers.some(x=>x.request_id===r.id)]};
  await one.dispatch('sync');await two.dispatch('sync');
  // 더하는 PC가 제목을 확인한 뒤, 사람이 들어가기 직전에 다른 PC가 취소한다.
  db.beforeAdd=()=>{db.beforeAdd=null;Object.assign(row(),{title:'[취소] '+r.title,revision:row().revision+1,updated_at:stamp(-5)})};
  const out=await desk.dispatch('addTargets',add('two'));
  assert.deepEqual(out.drafts.map(d=>d.conflict),[true],'더하지 못했다고 알린다');
  if(keep)assert.deepEqual(who(r.id),['one'],'서버가 넣는 순간 막는다');
  // 규칙이 없는 서버에서는 줄이 들어갈 수 있지만, 그분에게는 요청도 알림도 보이지 않는다.
  assert.deepEqual(await sees(two),[false,false]);
  // 취소하기 전에 받은 사람에게는 지금처럼 ‘취소됨’으로 남고, 화면에는 서버 시각이 넘어가지 않는다.
  assert.deepEqual(await sees(one),[true,true]);assert.ok((await one.dispatch('sync')).data.requests.every(x=>!('updated_at' in x)));
  // 되살리면 그때부터 더할 수 있고 보인다.
  await desk.dispatch('discard',{key:out.drafts[0].key,confirm:true});await lap.dispatch('sync');
  await lap.dispatch('editRequest',{id:r.id,revision:row().revision,title:r.title,date:r.due,reviewed:true});row().updated_at=stamp(50);
  assert.deepEqual((await desk.dispatch('addTargets',add('two'))).drafts,[]);assert.deepEqual(who(r.id).sort(),['one','two']);assert.deepEqual(await sees(two),[true,true])
 }
});
test('거두기: 그 순간 끝낸 사람이 있으면 지우지 않는다. 규칙이 없는 서버에서도 지우지 않는다 (WD-113 3번)',async t=>{
 const {db,desk,lap,one,ask,who,done}=await twoPCs(t),back=(pc,r,revision=1)=>pc.dispatch('deleteRequest',{id:r.id,revision,confirm:true,keep:true}),has=(o,r)=>o.data.requests.some(x=>x.id===r.id);
 // 작성자는 아직 완료를 받지 못했다. 서버에 먼저 닿은 것은 완료다.
 const r=await ask(['one','two']);let first=true;
 db.beforeTakeBack=async()=>{if(first){first=false;await done(one,r.id)}};
 const kept=await back(desk,r);db.beforeTakeBack=null;
 assert.ok(has(kept,r));assert.equal(kept.data.answers.filter(a=>a.request_id===r.id&&a.answer==='done').length,1,'완료를 함께 돌려받는다');
 assert.equal((await one.dispatch('sync')).data.answers.find(a=>a.request_id===r.id).answer,'done');
 // 아무도 끝내지 않았으면 지운다. 이미 지운 것을 다시 거둬도 된다. 그사이 고친 요청은 지우지 않고 다시 보게 한다.
 const free=await ask(['one']);await lap.dispatch('sync');assert.ok(!has(await back(desk,free),free));assert.ok(!has(await back(lap,free),free));
 const moved=await ask(['one']);await lap.dispatch('sync');await lap.dispatch('editRequest',{id:moved.id,revision:1,title:moved.title,date:'2027-01-25',reviewed:true});
 await assert.rejects(back(desk,moved),/conflict/);assert.deepEqual(who(moved.id),['one']);
 // 거두기가 먼저 닿았으면 나중에 누른 완료는 저장됐다고 하지 않고 ‘확인 필요’로 남는다.
 const gone=await ask(['one']),seen=(await one.dispatch('sync')).data.answers.find(a=>a.request_id===gone.id);await back(desk,gone);
 assert.equal((await one.dispatch('answer',{id:gone.id,answer:'done',revision:seen.revision})).drafts[0].conflict,true);
 // 규칙을 아직 넣지 않은 학교 서버: 끝냈든 아니든 지우지 않고 돌려준다. 화면이 취소로 바꾼다.
 db.keep=false;const old=await ask(['two']);assert.ok(has(await back(desk,old),old));
 db.up=false;await assert.rejects(back(desk,old),/offline/);db.up=true;
});
