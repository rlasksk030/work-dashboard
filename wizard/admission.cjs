'use strict';
const fs=require('node:fs'),path=require('node:path');
const {policy}=require('../app/school-login.cjs');
const {schoolFile}=require('./school-setup.cjs');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
function check(ok,why='roster'){if(!ok)throw Error(why)}
function installSQL(sid,uid){
 check(uuid(sid)&&uuid(uid));
 return `begin;
 set local lock_timeout='5s';
 select pg_advisory_xact_lock(hashtext('wd_initial_setup'));
 lock table public.wd_members in share mode;
 do $guard$ begin
 if not exists(select from public.wd_members where user_id='${uid}' and school_id='${sid}' and active and staff_role='admin')
 or exists(select from public.wd_members where school_id<>'${sid}') then raise exception 'school'; end if;
 end $guard$;
 ${fs.readFileSync(path.join(__dirname,'admission.sql'),'utf8')}
 commit;`;
}
async function admission(doc,access,op,items,io){
 const cfg=policy(doc),s=cfg.server;
 check(access&&s&&Array.isArray(items)&&items.length<=2000);
 const clean=items.map(x=>{
  check(typeof x==='string'&&x.length<=254);
  if(['allow','seed'].includes(op)){
   const addr=x.trim().toLowerCase();
   check(/^[a-z0-9._%+-]+@[^@]+$/.test(addr)&&addr.endsWith('@'+cfg.domain)&&addr!==cfg.sharedDriveManager&&cfg.members.get(addr)?.role!=='admin','recipient');
   return addr;
  }
  check(uuid(x));return x;
 });
 for(let i=0;;i++){
  io.signal.throwIfAborted();
  const r=await (io.send||fetch)('https://'+s.project+'.supabase.co/rest/v1/rpc/wd_admit',{
   method:'POST',redirect:'error',signal:AbortSignal.any([io.signal,AbortSignal.timeout(20000)]),
   headers:{apikey:s.key,Authorization:'Bearer '+access,'Content-Type':'application/json'},
   body:JSON.stringify({sid:s.schoolId,op,items:[...new Set(clean)],drive:op==='seed'?cfg.sharedDriveManager||null:null})});
  if(r.status===404&&op==='seed'&&i<4){await require('node:timers/promises').setTimeout(1200,undefined,{signal:io.signal});continue}
  check(r.status!==404,'upgrade');
  check(r.ok);
  const rows=await r.json();
  io.signal.throwIfAborted();
  if(op==='list'&&rows==='setup')throw Error('upgrade');
  if(op==='ask'){check(['active','pending','blocked'].includes(rows));return rows}
  if(op==='seed'){check(rows==='ready');return rows}
  check(Array.isArray(rows)&&rows.every(x=>uuid(x.id)&&['pending','allow','denied'].includes(x.state)&&
   typeof x.email==='string'&&x.email.endsWith('@'+cfg.domain)&&x.email.length<=254));
  return rows.map(({id,email,state})=>({id,email,state}));
 }
}
async function enable(doc,uid,access,sql,io,initial=false){
 await sql(installSQL(doc.server.schoolId,uid));
 const list=initial?doc.members.filter(m=>m.role==='teacher'&&!m.email.includes('*')).map(m=>m.email):[];
 await admission(doc,access,'seed',list,io);
}
// 담당자가 PC에 처음 준비할 때 교직원 전체 명단과 웹 앱 정보는 보관하지 않는다.
function preparation(data,client){
 const doc=JSON.parse(schoolFile(data).data);
 check(doc.server&&client.id===doc.clientId&&typeof client.secret==='string'&&/^[A-Za-z0-9._~-]{12,256}$/.test(client.secret));
 doc.members=doc.members.filter(m=>m.role==='admin');
 return {doc,client:{id:client.id,secret:client.secret}};
}
module.exports={installSQL,admission,enable,preparation};
