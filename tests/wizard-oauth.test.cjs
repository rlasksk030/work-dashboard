'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {login,provisionScopes}=require('../wizard/management.cjs');
const id='fixture-client-id-1234',secret='fixture-private-key-1234';
const grant={access_token:'example-access-grant-123',scope:provisionScopes,expires_in:3600,
 project_refs:null,refresh_token:'local-only-fixture'};
async function exercise(mode,change={},ref){
 const {broker,redirect}=await import('../setup-service/broker.mjs');
 const controller=new AbortController();
 let challenge,opened=0,exchanges=0;
 async function upstream(url,options){
  exchanges++;
  assert.equal(url,'https://api.supabase.com/v1/oauth/token');
  assert.equal(options.headers.Authorization,'Basic '+btoa(id+':'+secret));
  assert.equal(options.body.get('redirect_uri'),redirect);
  assert.equal(options.body.get('code'),'fixture-code');
  assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'),challenge);
  assert.equal(options.redirect,'error');
  return Response.json({...grant,...change});
 }
 const result=await login({signal:controller.signal,open:async url=>{
  opened++;
  const u=new URL(url),q=u.searchParams;
  assert.equal(u.origin+u.pathname,'https://api.supabase.com/v1/oauth/authorize');
  assert.equal(q.get('client_id'),id);
  assert.equal(q.get('code_challenge_method'),'S256');
  assert.equal(q.get('redirect_uri'),redirect);
  assert.equal(redirect,'http://localhost:57431/wd/setup');
  challenge=q.get('code_challenge');
  if(mode==='close'){controller.abort();return}
  const path=redirect+'?state='+q.get('state');
  assert.equal((await fetch(path+'x&code=unrelated')).status,400);
  assert.equal((await fetch(path+'&state=duplicate&code=unrelated')).status,400);
  const r=await fetch(path+(mode==='cancel'?'&error=access_denied':'&code=fixture-code'));
  assert.equal(r.status,mode==='cancel'?400:200);
 },send:async(url,options)=>{
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit');
  if(options.body)options.headers['content-length']=String(Buffer.byteLength(options.body));
  const r=await broker(new Request(url,options),id,mode==='missing'?'':secret,upstream);
  const text=await r.clone().text();
  assert.ok(!text.includes(secret)&&!text.includes(grant.refresh_token));
  return r;
 }},ref);
 assert.equal(opened,1);assert.equal(exchanges,1);
 return result;
}
test('OAuth · 로컬 브라우저 회신, 상태 대조, PKCE, 서버 비밀 및 갱신 권한 제외',async()=>{
 assert.equal(await exercise('normal'),grant.access_token);
});
test('OAuth · 개발자 등록 누락과 사용자 취소, 취소 후 재연결',async()=>{
 await assert.rejects(exercise('missing'),/oauthUnavailable/);
 for(const mode of ['close','cancel'])await assert.rejects(exercise(mode),/cancel/);
 assert.equal(await exercise('normal'),grant.access_token);
});
test('OAuth · 새 서버와 기존 서버의 동의 범위 구분',async()=>{
 const ref='a'.repeat(20),specific={project_refs:[ref]};
 await assert.rejects(exercise('normal',specific),/oauthScope/);
 await assert.rejects(exercise('normal',specific,'b'.repeat(20)),/oauthScope/);
 await assert.rejects(exercise('normal',{scope:'organizations:read'}),/oauthScope/);
 assert.equal(await exercise('normal',specific,ref),grant.access_token);
});
test('OAuth · 등록 전, 형식 오류, 외부 웹 페이지 요청에는 교환 없음',async()=>{
 const {broker}=await import('../setup-service/broker.mjs');
 let count=0;
 for(const [key,other,status] of [[null,{},503],[secret,{},400],[secret,{Origin:'https://example.invalid'},400]]){
  const req=new Request('https://example.invalid/setup-oauth/exchange',{method:'POST',
   headers:{'Content-Type':'application/json','Content-Length':'2',...other},body:'{}'});
  assert.equal((await broker(req,id,key,()=>{count++})).status,status);
 }
 assert.equal(count,0);
});
