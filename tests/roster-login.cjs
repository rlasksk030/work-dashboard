'use strict';
// Only synthetic identities. Two independent in-memory databases, real admission and directory functions.
// fixture-admission.sql is wizard/admission.sql at df9cf9ed15a0cd0f40d369d5453e7a4fde2c953e.
const {pathToFileURL}=require('node:url');
const {tmpdir}=require('node:os');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite'),db=new PGlite();
const {schoolTeam}=require('../app/school-team.cjs'),{entry,preparation}=require('../app/school-entry.cjs');
const {policy}=require('../app/school-login.cjs');
const query=async(sql,args=[])=>(await db.query(sql,args)).rows;
const [admin,teacher,unlisted]=['admin','teacher','unlisted'].map(x=>x+'@school.example'),sid=randomUUID(),ids=new Map([admin,teacher,unlisted].map(m=>[m,randomUUID()]));
const teachers=[teacher,...Array.from({length:6},(_,i)=>'member'+i+'@school.example')];
for(const email of teachers)ids.set(email,randomUUID());
const latest='latest@school.example';const extra='extra@school.example';ids.set(extra,randomUUID());
ids.set(latest,randomUUID());
const doc={name:'연습학교',domain:'school.example',schoolId:'practice',clientId:'example.apps.googleusercontent.com',members:[{role:'admin',email:admin},...teachers.map(email=>({email,role:'teacher'}))],server:{project:'abcd1234efgh5678ijkl',key:'sb_publishable_'+'z'.repeat(20),schoolId:sid}};
const client={id:doc.clientId,secret:'test.registration-only'}, cfg=policy(doc);
const member=email=>({id:ids.get(email),email,email_confirmed_at:'yes',app_metadata:{provider:'google'},identities:[{provider:'google',identity_data:{sub:'fake-'+email}}]});
const role=async email=>{await db.exec('reset role;set role authenticated;');await query("select set_config('test.claims',$1,false)",[JSON.stringify({...member(email),sub:ids.get(email),is_anonymous:false})]);};
const admit=async({sid,op,items,drive})=>(await query("select public.wd_admit($1,$2,$3,$4) v",[sid,op,items,drive]))[0].v;
const people=()=>query('select * from public.wd_people()');
const rows=email=>query('select school_id,staff_role,active from wd_members where user_id=$1',[ids.get(email)]);
const ok=data=>({data}),reply=data=>({ok:true,json:async()=>data});
module.exports=async function rosterLogin(){
 const scratch=fs.mkdtempSync(path.join(tmpdir(),'wd-roster-'));
 const {pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto');
 const registry=new PGlite({extensions:{pgcrypto}});
 try{
 const {directory}=await import(pathToFileURL(path.join(__dirname,'../directory-service/directory.mjs')).href);
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now());create table auth.identities(user_id uuid,provider text,identity_data jsonb);create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('test.claims',true),'')::jsonb$$;create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;grant usage on schema auth to authenticated,anon;");
 const migrations=path.join(__dirname,'../supabase/migrations');
 for(const f of fs.readdirSync(migrations).filter(x=>x.endsWith('.sql')).sort())await db.exec(fs.readFileSync(path.join(migrations,f),'utf8'));
 for(const [m,id] of ids){await query("insert into auth.users(id,email) values($1,$2)",[id,m]);await query("insert into auth.identities values($1,'google',$2)",[id,JSON.stringify({email:m,email_verified:true})]);}
 await query("insert into wd_members(user_id,school_id,staff_role) values($1,$2,'admin')",[ids.get(admin),sid]);
 await db.exec(fs.readFileSync(path.join(__dirname,'fixture-admission.sql'),'utf8'));
 await role(admin);
 assert.equal(await admit({sid,op:'seed',items:[],drive:null}),'ready');
 const connect=()=>schoolTeam({cfg,user:{email:admin,proof:{token:'test'},expires:Date.now()+90000},store:{read:()=>null},createClient:()=>({
  auth:{signInWithIdToken:async()=>ok({user:member(admin)}),getSession:async()=>ok({session:{user:member(admin),access_token:'test'}})},
  from:()=>({select:()=>({eq:async()=>ok(await rows(admin))})}),rpc:async(name,body)=>ok(name==='wd_people'?await people():await admit(body))})});
 const nonce='x'.repeat(43),identity=email=>async()=>({nonce,email,hd:doc.domain,email_verified:true,sub:'fake-'+email});
 await registry.exec("create role anon;create role authenticated;create role service_role;create schema extensions;create extension pgcrypto schema extensions;create schema vault;create table vault.decrypted_secrets(decrypted_secret text,name text primary key);create function vault.create_secret(text,text) returns void language sql as $$insert into vault.decrypted_secrets values($1,$2)$$;");
 await registry.exec(fs.readFileSync(path.join(__dirname,'../directory-service/registry.sql'),'utf8'));
 const rpc=async r=>{
  let args=[r.actor,r.proof_id],q='wd_lookup_v1($1,$2)';
  if(r.site){
   args.push(r.site,r.mailboxes,r.bundle);q='wd_lookup_v1($1,$2,$3,$4,$5)';
   if(r.edits){q='wd_lookup_v2($1,$2,$3,$4,$5,$6)';args.push(JSON.stringify(r.edits))}
  }
  return (await registry.query('select public.'+q+' as v',args)).rows[0].v;
 };
 async function request(email,input){
  const nonce=require('crypto').randomBytes(32).toString('base64url');
  return directory({...input,nonce,proof:'fixture'},async()=>({nonce,email,hd:doc.domain,email_verified:true,sub:'fake-'+email}),rpc,async url=>reply(url.endsWith('/user')?member(admin):await rows(admin)));
 }
 async function publish(list,add=[],lose=false){
  const team=await connect();
  const edits=add.map(mail=>({id:randomUUID(),adding:true,mail}));
  const send=async(addresses,session)=>request(admin,{op:'merge',edits,...preparation(JSON.stringify(doc),client),addresses,session});
  try{
   const submit=async (xs,token)=>{
    const response=await send(xs,token);
    if(lose)throw Error('offline');
    return response;
   };
   return await team.registerRoster(list,()=>true,submit);
  }finally{team.close()}
 }
 await role(unlisted);
 assert.equal(await admit({sid,op:'ask',items:[],drive:null}),'pending');
 await role(admin);
 const pending=await publish([...teachers,unlisted]);
 assert.equal(pending.excluded,1);assert.equal(pending.total,7);
 const intake=await admit({sid,op:'list',items:[],drive:null});
 await admit({sid,op:'reject',items:[intake.find(x=>x.email===unlisted).id],drive:null});
 assert.equal((await publish([...teachers,unlisted])).excluded,1);
 await assert.rejects(publish([...teachers,extra],[extra],true),/offline/);
 assert.equal((await publish([...teachers,latest],[latest])).total,9);
 assert.equal((await publish([...teachers,extra])).total,9);
 const check=await request(extra,{op:'find'});
 assert.deepEqual(check.school,preparation(JSON.stringify(doc),client));
 assert.equal((await request(unlisted,{op:'find'})).error,'unlisted');
 console.log('PASS both admin sessions closed, unrelated address not connected');
 const handover=async(op,expected)=>{
  await role(admin);
  await query('select public.wd_manage_staff($1,$2,$3)',[op,teachers[0],expected]);
 };
 for(const [index,teacher] of [...teachers,extra,latest].entries()){
  if(index===7)await handover('grant','teacher');
  if(index===8)await handover('transfer','admin');
  const packet=(await request(teacher,{op:'find'})).school;
  assert.equal(packet.doc.members.length,1);
 await role(teacher);assert.equal((await rows(teacher)).length,0);
 const home=fs.mkdtempSync(path.join(scratch,'fixture-'));
 const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
 const join=entry(home,path.join(home,'school-login.json'),storage).join;
 if(!index){
  await assert.rejects(join({signal:new AbortController().signal,active:()=>true,lookup:async()=>({...packet,email:teacher,sub:'fake-'+teacher}),confirm:async()=>true,google:async()=>({tokens:{id_token:'fixture'},nonce,claims:await identity(unlisted)()}),send:async()=>assert.fail('wrong identity')}),/account/);
  assert.deepEqual(fs.readdirSync(home),[]);
  console.log('PASS second Google account mismatch blocked without installing a school');
 }
 const outcome=await join({signal:new AbortController().signal,active:()=>true,lookup:async()=>({...packet,email:teacher,sub:'fake-'+teacher}),confirm:async(name,project,who,changed)=>who===(changed?teachers[0]:admin),google:async()=>({tokens:{id_token:'fixture',refresh_token:'only-fixture'},nonce,claims:await identity(teacher)()}),send:async(url,o)=>{
 const p=new URL(url).pathname;
 if(p==='/auth/v1/token')return reply({access_token:'test',user:member(teacher)});
 if(p.endsWith('/wd_admit'))return reply(await admit(JSON.parse(o.body)));
 if(p.endsWith('/wd_members'))return reply(await rows(teacher));
 assert.ok(p.endsWith('/wd_people'));return reply(await people());
 }});
 assert.equal(outcome,'installed');assert.equal((await rows(teacher))[0].staff_role,'teacher');assert.equal((await people()).length,index+2);
 assert.equal(await admit({sid,op:'ask',items:[],drive:null}),'active');
 const installed=JSON.parse(fs.readFileSync(path.join(home,'school-setup.bin'),'utf8')).doc;
 const local=policy(installed);
 assert.equal(local.members.get(teacher).role,'teacher');
 if(index>=7){
  assert.equal(local.members.get(teachers[0]).role,index===7?'teacher':'admin');
  assert.equal(local.members.get(admin).role,index===7?'admin':'teacher');
 }
 }
 await role(admin);const all=await people();
 assert.equal(all.length,10);assert.equal(all.filter(m=>m.member_role==='admin').length,1);
 assert.equal(all.find(x=>x.member_role==='admin').mail,teachers[0]);
 await role(teachers[0]);
 await query("select public.wd_manage_staff('suspend',$1,'teacher')",[latest]);
 await role(latest);
 assert.equal(await admit({sid,op:'ask',items:[],drive:null}),'blocked');
 console.log('PASS · 교직원 9명 첫 연결, 승인함 대기·거절·중지, 두 PC, 응답 유실, 관리자 추가와 인계');
 }finally{
  await registry.close();await db.close();
  fs.rmSync(scratch,{recursive:true,force:true});
 }
};
