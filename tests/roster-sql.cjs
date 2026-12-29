'use strict';
const {PGlite}=require('@electric-sql/pglite');
const {pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');

module.exports=async function rosterSQL(){
 const db=new PGlite({extensions:{pgcrypto}});
 try{
  // Synthetic Vault in a separate memory DB. Use the real registry and pgcrypto for all writes/lookups.
  await db.exec(`create role anon; create role authenticated; create role service_role;
   create schema extensions; create extension pgcrypto schema extensions;
   create schema vault; create table vault.decrypted_secrets(decrypted_secret text,name text primary key);
   create function vault.create_secret(text,text) returns void language sql as
    $$insert into vault.decrypted_secrets values($1,$2)$$;`);
  const sql=readFileSync(join(__dirname,'..','directory-service/registry.sql'),'utf8');
  await db.exec(sql);
  const call=async (name,args)=> (await db.query('select public.wd_lookup_'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as r',args)).rows[0].r;
  const find=async m=>call('v1',[m,randomUUID()]);
  const edit=(mail,adding)=>({id:randomUUID(),mail,adding});
  for(const order of ['ab','ba']){
   const domain='@'+order+'.example',admin='admin'+domain;
   const seven=Array.from({length:7},(_,i)=>'t'+i+domain);
   const x='eight'+domain,y='nine'+domain,packet={doc:{name:order},client:{id:'fixture'}};
   const save=(list,edits)=>call(edits?'v2':'v1',[admin,randomUUID(),order,list,packet,...(edits?[edits]:[])]);
   assert.equal((await save(seven)).registered,7);
   await db.exec(sql); // An upgrade must preserve both the site's key and its links.
   assert.deepEqual(await find(seven[0]),{school:packet});
   const changed={...packet,doc:{name:order+' new'}};
   await call('v2',[admin,randomUUID(),order,seven,changed,[]]);
   await call('v2',[admin,randomUUID(),order,seven,{...packet,keepSettings:true},[]]);
   await save(seven);
   assert.deepEqual(await find(seven[0]),{school:changed});
   const addX=edit(x,true),addY=edit(y,true);
   const A=()=>save([...seven,x],[addX]), B=()=>save([...seven,y],[addY]);
   const first=order==='ab'?A:B,second=order==='ab'?B:A;
   assert.equal((await first()).total,8);
   assert.deepEqual(await second(),{registered:8,total:9,withdrawn:0});
   for(const m of [...seven,x,y])assert.deepEqual(await find(m),{school:packet});
   assert.deepEqual(await save(seven),{error:'changed'});
   assert.equal((await B()).total,9);
   const removeX=edit(x,false);
   assert.equal((await save(seven,[removeX])).total,8);
   assert.deepEqual(await A(),{registered:7,total:8,withdrawn:1}); // Lost acknowledgement, delayed retry.
   assert.deepEqual(await save([...seven,x],[]),{registered:7,total:8,withdrawn:1});
   assert.deepEqual(await save([...seven,x,y]),{error:'changed'});
   assert.deepEqual(await find(x),{error:'unlisted'});
   assert.deepEqual(await find(y),{school:packet});
   assert.equal((await save([...seven,x],[edit(x,true)])).total,9);
   assert.equal((await save(seven,[removeX])).total,9);
   assert.deepEqual(await find(x),{school:packet});
   await assert.rejects(save([],[edit(x,false),edit(y,true)]),/edit/);
   assert.deepEqual(await find(x),{school:packet});
   const renamed='replacement'+domain;
   assert.equal((await save([...seven.slice(1),renamed],[edit(seven[0],false),edit(renamed,true)])).total,9);
   const stale=await save([...seven,y],[]);
   assert.deepEqual(stale,{registered:7,total:9,withdrawn:1});
   assert.deepEqual(await find(seven[0]),{error:'unlisted'});
   assert.deepEqual(await find(renamed),{school:packet});
   assert.equal((await save([],[...seven.slice(1),renamed].map(m=>edit(m,false)))).total,2);
   assert.equal((await save([],[edit(x,false),edit(y,false)])).total,0);
   assert.equal((await save(seven,[])).total,0);
   assert.deepEqual(await find(seven[0]),{error:'unlisted'});
  }
  await db.exec('set role authenticated');
  await assert.rejects(find('t1@ab.example'),e=>e.code==='42501');
  console.log('PASS · 두 관리자 PC 7→8→9 양방향, 구판, 철회·재등록, 응답 유실, 빈 명단, 오류 시 원복');
 }finally{await db.close()}
};
