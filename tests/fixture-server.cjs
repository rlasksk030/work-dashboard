'use strict';
// 가상 학교 서버. 실제 권한 규칙은 school-access.cjs가 데이터베이스에서 확인하고, 여기서는 같은 규칙을 흉내만 낸다.
const {randomUUID}=require('node:crypto');
const {schoolTeam}=require('../app/school-team.cjs');
const WEEK=['section','time_text','target','owner','note','deadline'];
// keep: ‘답이 온 요청은 지우지 않고, 취소한 요청에는 사람을 더하지 않는다’는 규칙(20270102120000_school_take_back.sql)이 들어간 서버인가.
function createServer({week=true,keep=true}={}){
 const sid=randomUUID(),people=new Map(),db={events:[],requests:[],answers:[],up:true,read:0,signal:randomUUID(),clock:Date.now(),watchers:new Set(),week,keep};
 const answered=r=>!/^\[(?:취소|일정진행)\] /.test(r.title)&&db.answers.some(a=>a.request_id===r.id&&a.answer&&a.answer!=='pending');
 const mailOf=name=>name+'@school.example';
 const touch=()=>{db.signal=randomUUID();for(const f of db.watchers)setTimeout(f,5)};
 // 지금까지의 일정을 오래전에 바뀐 것으로 본다.
 db.old=()=>{for(const e of db.events)e.updated_at=new Date(Date.now()-3600000).toISOString();db.events[0].updated_at=new Date(Date.now()-180000-120001).toISOString();db.events.at(-1).updated_at=new Date(Date.now()-180000).toISOString()};
 const client=name=>()=>{
  const me=people.get(name),ok=data=>({data,status:200});
  const run=q=>{
   if(!db.up)return {error:{},status:0};
   const key=q.name.slice(3);
   if(key==='members')return ok([{school_id:sid,staff_role:me.role}]);
   if(key==='signal')return ok([{change_id:db.signal}]);
   if(!db[key])return {error:{code:'42P01'},status:404};
   const missing=o=>!db.week&&key==='events'&&WEEK.some(k=>k in o);
   if(q.insert){
    const list=[].concat(q.insert);
    if(list.some(missing))return {error:{code:'PGRST204'},status:400};
    // 앱이 확인한 뒤 서버에 닿기 직전에 다른 PC가 한 일을 흉내 낸다.
    if(key==='answers')db.beforeAdd?.(list);
    if(key==='answers'&&db.keep&&list.some(x=>db.requests.some(r=>r.id===x.request_id&&r.author_id===me.id&&r.title.startsWith('[취소] '))))return {error:{code:'WD002',message:'canceled'},status:400};
    const same=key==='answers'?(x,y)=>y.request_id===x.request_id&&y.respondent_id===x.respondent_id:(x,y)=>y.id===x.id;
    if(list.some(x=>db[key].some(y=>same(x,y))))return {error:{code:'23505'},status:409};
    if(key==='answers'&&list.some(x=>!db.requests.some(r=>r.id===x.request_id&&r.author_id===me.id&&r.kind===x.kind)))return {error:{code:'23503'},status:409};
    for(const x of list)db[key].push({event_time:null,place:'',...(db.week?{section:'업무',time_text:'',target:'',owner:'',note:'',deadline:false}:{}),...x,author_id:me.id,revision:1,updated_at:new Date().toISOString()});
    touch();if(key==='answers'&&db.dropAfterAnswers){db.dropAfterAnswers=false;db.up=false}return {data:null,status:201};
   }
   const fields=(q.fields||'id').split(',');
   if(!db.week&&key==='events'&&fields.some(f=>WEEK.includes(f)))return {error:{code:'42703'},status:400};
   let rows=db[key].filter(x=>q.tests.every(t=>t(x)));
   if(key==='answers')rows=rows.filter(x=>x.author_id===me.id||x.respondent_id===me.id);
   if(key==='requests')rows=rows.filter(x=>x.author_id===me.id||db.answers.some(a=>a.request_id===x.id&&a.respondent_id===me.id));
   if(q.patch){
    if(missing(q.patch))return {error:{code:'PGRST204'},status:400};
    rows=rows.filter(x=>(key==='answers'?x.respondent_id:x.author_id)===me.id);for(const x of rows)Object.assign(x,q.patch,{revision:x.revision+1,updated_at:new Date().toISOString()});if(rows.length)touch();
   }else if(q.gone){
    rows=rows.filter(x=>x.author_id===me.id||key==='events'&&me.role==='admin');
    if(key==='requests'&&db.keep&&rows.some(answered))return {error:{code:'WD001',message:'answered'},status:400};
    db[key]=db[key].filter(x=>!rows.includes(x));if(rows.length)touch();
    if(key==='requests')db.answers=db.answers.filter(a=>!rows.some(r=>r.id===a.request_id));
   }else if(q.head)return {data:null,count:rows.length,status:200};
   else if(key==='events')db.read+=rows.length;
   return ok(rows.map(x=>Object.fromEntries(fields.map(f=>[f,x[f]]))));
  };
  return {
   auth:{signInWithIdToken:async()=>({data:{user:{id:me.id,email:mailOf(name),app_metadata:{provider:'google'}}}})},
   rpc:async(op,x)=>{
    if(!db.up)return {error:{},status:0};
    if(op==='wd_take_back'){
     if(!db.keep)return {error:{code:'PGRST202'},status:404};
     await db.beforeTakeBack?.();
     const r=db.requests.find(r=>r.id===x.item&&(r.author_id===me.id||db.answers.some(a=>a.request_id===r.id&&a.respondent_id===me.id)));
     if(!r)return ok('none');
     if(r.author_id!==me.id||r.revision!==x.seen)return ok('changed');
     if(answered(r))return ok('answered');
     db.requests=db.requests.filter(y=>y!==r);db.answers=db.answers.filter(a=>a.request_id!==r.id);touch();return ok('gone')
    }
    if(op==='wd_new_request'){
     if(db.requests.some(r=>r.id===x.item))return {error:{code:'23505'},status:409};
     const row={school_id:sid,author_id:me.id,revision:1,kind:x.category};
     db.requests.push({...row,id:x.item,title:x.heading,due:x.deadline});
     for(const respondent_id of x.targets)db.answers.push({...row,request_id:x.item,respondent_id,answer:null});
     touch();return ok(null)
    }
    return ok([...people].map(([n,p])=>({member_id:p.id,mail:mailOf(n),member_role:p.role})))},
   from(name){
    const q={name,tests:[],eq(k,v){q.tests.push(x=>key(k)||x[k]===v);return q},gt(k,v){q.tests.push(x=>x[k]>v);return q},in(k,v){q.tests.push(x=>v.includes(x[k]));return q},
     order(){return q},range(){return q},select(f,o){q.fields=f;q.head=o?.head;return q},insert(v){q.insert=v;return q},update(v){q.patch=v;return q},delete(){q.gone=true;return q},
     then(a,b){return Promise.resolve().then(()=>run({...q,insert:typeof q.insert==='function'?null:q.insert})).then(a,b)}};
    const key=k=>k==='school_id'&&name!=='wd_events'&&name!=='wd_requests';
    return q;
   },
   realtime:{disconnect(){}},removeChannel:async()=>{},
   channel(){return {on(_,__,cb){this.cb=cb;return this},subscribe(){db.watchers.add(this.cb);return this}}}
  }
 };
 db.add=(name,role='teacher')=>{if(!people.has(name))people.set(name,{id:randomUUID(),role});return people.get(name)};
 db.open=async(name,role)=>{
  db.add(name,role);
  let saved;const members={has:()=>true,keys:()=>[...people.keys()].map(mailOf)};
  return schoolTeam({cfg:{server:{schoolId:sid,project:'a'.repeat(20),key:'sb_publishable_'+'x'.repeat(24)},members},
   user:{proof:{token:'test'},email:mailOf(name),expires:Date.now()+3600000},store:{read:()=>saved,write:v=>{saved=structuredClone(v)}},createClient:client(name)})
 };
 return db
}
module.exports={createServer};
