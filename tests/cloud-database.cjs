'use strict';
const {PGlite}=require('@electric-sql/pglite');
const {randomUUID}=require('node:crypto');
const {strict:assert}=require('node:assert');
const {schemaSQL,inspectSQL,adminSQL}=require('../wizard/school-cloud.cjs');
(async()=>{
 const db=new PGlite(),sid=randomUUID(),id=randomUUID(),email='first@school.example';
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create table auth.identities(user_id uuid, provider text,provider_id text);create function auth.uid() returns uuid language sql as $$ select null::uuid $$;create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;");
  const inspect=async()=>(await db.query(inspectSQL)).rows[0];
  assert.equal((await inspect()).empty,true);
  await db.exec(schemaSQL(sid));
  assert.deepEqual(await inspect(),{empty:false,marker:'wd-'+sid,secured:6});
  await db.query("insert into auth.users values($1,$2,now())",[id,email]);
  await db.query("insert into auth.identities values ($1,'google','verified')",[id]);
  await db.query(adminSQL,[id,sid,email,'wrong']);
  const members=async()=>(await db.query("select staff_role,school_id from public.wd_members")).rows;
  assert.deepEqual(await members(),[]);
  await db.query(adminSQL,[id,sid,email,'verified']);
  await db.query(adminSQL,[id,sid,email,'verified']);
  assert.deepEqual(await members(),[{staff_role:'admin',school_id:sid}]);
  await assert.rejects(db.exec(schemaSQL(randomUUID())));
  await db.exec("rollback;");
  assert.equal((await inspect()).marker,'wd-'+sid);
  console.log('PASS 첫 설치 SQL 4개, 6개 표 RLS, 계정 대조, 중복 생성 거절');
 }finally{await db.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
