'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {provision,adminSQL,inspectSQL}=require('../wizard/school-cloud.cjs');

function lesson(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wd-cloud-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const files=['web','installed'].map(type=>{
   const p=path.join(dir,type+'.json');
   fs.writeFileSync(p,JSON.stringify({[type]:{project_id:'demo-school',client_id:type+'.apps.googleusercontent.com',client_secret:'unit-registration-'+type}}));
   return p;
 });
 const doc={name:'연습 학교',schoolId:'example',domain:'school.example',
  members:[{email:'admin@school.example',role:'admin'}],
  sheets:{enabled:true,sharedFolderId:'folderExample',sharedDriveManager:'drive@school.example'}};
 const org={slug:'test-org',name:'연습 조직',id:'org1'};
 const profile={gotrue_id:randomUUID(),primary_email:doc.members[0].email};
 const user={id:randomUUID(),email:profile.primary_email,app_metadata:{provider:'google'},identities:[{provider:'google',identity_data:{sub:'person1'}}]};
 const signal=new AbortController();
 const mg='https://api.supabase.com/v1/',ref='a'.repeat(20),base='projects/'+ref;
 const host='https://'+ref+'.supabase.co';
 const pat='sbp_fc'+'x'.repeat(30);
 const db={org,user,profile,files,doc,dir,plan:'free',owner:'Owner',signal,create:0,admin:0,patch:0,roles:true,history:[],steps:[]};
 const io={active:()=>true,signal:signal.signal,pick:async()=>files,secret:async()=>pat,
  identify:async()=>({token:'fake-proof',nonce:'test',subject:'person1',refresh:'test-only'}),
  progress:s=>db.steps.push(s),sleep:async()=>{},confirm:async()=>true,
  store:{read:()=>structuredClone(db.record),write:r=>db.record=structuredClone(r)},
  install:async(data,client)=>{db.config=JSON.parse(data);db.client=client;return 'installed'},
  send:async(url,init)=>{
   const body=init.body&&JSON.parse(init.body);
   const reply=val=>({status:200,ok:true,json:async()=>structuredClone(val)});
   assert.equal(init.redirect,'error');
   if(!url.startsWith(mg)){
    assert.ok(url.startsWith(host+'/'));
    assert.ok(!JSON.stringify(init).includes(pat));
    if(url.includes('/auth/v1/token')){
      assert.equal(body.nonce,'test');return reply({user,access_token:'test-session'});
    }
    assert.equal(init.headers.Authorization,'Bearer test-session');
    if(url.endsWith('/rpc/wd_admit')){assert.equal(body.op,'seed');db.seed=body;return reply('ready')}
    if(url.includes('&limit=0')){
      assert.equal(init.method,'GET');
      if(db.cacheMiss&&url.includes('time_text'))return {ok:false,status:400,json:async()=>({code:'42703'})};
      return reply([]);
    }
    return reply(db.roles?[{staff_role:'admin',school_id:db.record.sid,active:true}]:[]);
   }
   assert.equal(init.headers.Authorization,'Bearer '+(db.grant||pat));
   const route=url.slice(mg.length);
   db.history.push(route);
   // 실제 Supabase(2026-12-30 확인): 브라우저 동의로 받은 허락은 '내 정보'를 읽지 못한다.
   if(route==='profile')return db.grant?{ok:false,status:401,json:async()=>({message:'GET /v1/profile does not support oauth access yet'})}:reply(profile);
   if(route==='organizations')return reply([org]);
   if(route==='organizations/'+org.slug+'/members')return reply([{user_id:profile.gotrue_id,role_name:db.owner,...(db.grant?{email:profile.primary_email}:{})}]);
   if(route==='organizations/'+org.slug)return reply({...org,plan:db.plan});
   if(route==='projects'&&!body)return reply(db.project?[db.project]:[]);
   if(route==='projects'){
    db.create++;assert.equal(body.region_selection.code,'ap-northeast-2');
    assert.equal(body.data_api_revoke_default_privileges,true);
    db.project={ref,name:body.name,region:'ap-northeast-2',organization_id:org.id,organization_slug:org.slug,status:'ACTIVE_HEALTHY'};
    if(db.lost)throw Error(pat);
    return reply(db.project);
   }
   if(route===base)return reply(db.project);
   if(route===base+'/database/query'){
    if(body.query.includes('function public.wd_admit(')){db.admit=true;return reply([])}
    if(body.query===inspectSQL)return reply([db.schema||{empty:true}]);
    if(body.query===adminSQL){
     assert.deepEqual(body.parameters,[user.id,db.record.sid,user.email,'person1']);db.admin++;return reply([]);
    }
    assert.match(body.query,/create table public.wd_sheet_links/);
    assert.match(body.query,/alter table public.wd_members enable row level security/i);
    assert.match(body.query,/add column deadline boolean/);
    db.schema={marker:'wd-'+db.record.sid,secured:6,present:6,usable:6};return reply([]);
   }
   if(route===base+'/api-keys?reveal=false')return reply([{type:'secret',api_key:'not-allowed'},{type:'publishable',api_key:'sb_publishable_'+'k'.repeat(21)}]);
   if(route===base+'/config/auth'){
    if(body){db.patch++;db.auth=body}
    return reply(db.auth);
   }
   throw Error('unexpected');
  }};
 return Object.assign(db,{io,run:()=>provision(doc,io)});
}
test('본인 AIEP와 무료 조직 소유자를 대조하고 한 명만 등록한 뒤 실제 읽기 응답으로 검증',async t=>{
 const x=lesson(t);
 assert.deepEqual(await x.run(),{ok:true,drive:true});
 assert.equal(x.create,1);assert.equal(x.admin,1);assert.equal(x.patch,1);
 assert.equal(x.auth.external_google_skip_nonce_check,false);
 assert.equal(x.admit,true);assert.equal(x.seed.op,'seed');assert.deepEqual(x.seed.items,[]);
 assert.equal(x.auth.external_google_additional_client_ids,x.config.clientId);
 assert.equal(x.config.server.project,x.project.ref);
 assert.doesNotMatch(JSON.stringify([x.config,x.steps,x.record]),/sbp_|test-session|unit-registration|not-allowed|fake-proof/);
 assert.doesNotMatch(JSON.stringify(x.record),/@|publishable/);
});
test('OAuth 동의 후 관리자 대조, 취소와 다른 소유자는 생성 중단 · 발급 페이지로 전환하지 않음',async t=>{
 for(const mode of ['ok','wrong','cancel']){
  const x=lesson(t);
  x.grant='sample-oauth-access-grant';
  x.io.connect=async()=>{if(mode==='cancel')throw Error('cancel');return x.grant};
  x.io.secret=()=>assert.fail('관리 토큰을 직접 받으면 안 됨');
  if(mode==='wrong')x.profile.primary_email='someone@school.example';
  const result=await x.run();
  assert.equal(result.ok,mode==='ok');assert.equal(x.create,mode==='ok'?1:0);
  if(mode==='cancel')assert.equal(result.code,'cancel');
  if(mode!=='cancel')assert.ok(!x.history.includes('profile'),'브라우저 동의로 받은 허락으로는 내 정보를 부르지 않는다');
  assert.ok(!JSON.stringify([result,x.record,x.config,x.steps]).includes(x.grant));
 }
});
test('공용 계정 동의를 취소해도 검증을 마친 학교 서버는 유지하고 연결 완료로 표시하지 않는다',async t=>{
 const x=lesson(t);
 x.io.finishDrive=async doc=>{assert.deepEqual(x.config,doc);throw Error('cancel')};
 assert.deepEqual(await x.run(),{ok:true,drive:true,fileReason:'cancel'});
 assert.equal(x.create,1);assert.equal(x.admin,1);
});
test('신규 학교에서 명단 중 교직원만 첫 로그인 사전 등록에 포함한다',async t=>{
 const x=lesson(t);
 x.doc.members.push({role:'teacher',email:'first@school.example'});
 assert.equal((await x.run()).ok,true);
 assert.deepEqual(x.seed.items,['first@school.example']);
 assert.equal(x.seed.drive,x.doc.sheets.sharedDriveManager);
});
test('공용·다른 가입자, 이메일 없음, 소유권 없음, 유료 조직, 기존 프로젝트에는 생성 요청을 보내지 않음',async t=>{
 for(const setup of [
  x=>x.profile.primary_email=x.doc.sheets.sharedDriveManager,x=>x.profile.primary_email='other@school.example',
  x=>x.profile.primary_email=null,x=>x.owner='Developer',x=>x.plan='pro',
  x=>x.project={organization_id:x.org.id},x=>x.io.confirm=async()=>false,
  x=>x.io.confirm=async()=>{x.plan='pro';return true},x=>x.io.secret=async()=>'sbp_'+'a'.repeat(35),
  x=>x.doc.sheets.sharedDriveManager=x.doc.members[0].email,x=>x.io.identify=async()=>{throw Error('private-value')}
 ]){
  const x=lesson(t);setup(x);
  const r=await x.run();assert.equal(r.ok,false);assert.equal(x.create,0);
  assert.equal(x.config,undefined);assert.ok(!r.message.includes('private-value'));
 }
});
test('서버 생성 후 통신이 끊겨도 같은 학교만 이어서 설치하고 두 번째 서버를 만들지 않음',async t=>{
 const x=lesson(t);x.lost=true;
 const r=await x.run();assert.equal(r.code,'create');assert.doesNotMatch(r.message,/sbp_/);
 x.doc.schoolId='retry';
 x.doc.name='다른 학교';assert.equal((await x.run()).code,'identity');
 x.doc.name='연습 학교';assert.equal((await x.run()).ok,true);
 assert.equal(x.create,1);assert.equal(x.config.schoolId,'example');
});
test('Google 앱이 서로 다르거나 표·역할·신원 대조 실패, 중단 때 완료 처리 금지',async t=>{
 for(const [code,setup] of [
  ['files',x=>{const p=x.files[0];fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('demo-school','other-school'))}],
  ['schema',x=>x.schema={empty:false,marker:'other',secured:6}],
  ['member',x=>x.roles=false],['member',x=>x.user.identities=[]],['cancel',x=>x.signal.abort()]
 ]){
  const x=lesson(t);setup(x);assert.equal((await x.run()).code,code);
  assert.equal(x.config,undefined);
 }
});

test('주간업무가 API에 보이지 않으면 설치를 마치지 않고, 재시도에 기존 서버만 확인한다',async t=>{
 const x=lesson(t);x.cacheMiss=true;
 assert.equal((await x.run()).code,'probe');
 assert.equal(x.config,undefined);
 x.cacheMiss=false;
 assert.equal((await x.run()).ok,true);
 assert.equal(x.create,1);assert.equal(x.admin,1);assert.equal(x.patch,1);
});

test('관리자 로그인 유지는 선택한 전용 PC에서만 적용하고 재개 자료에는 남기지 않음',async t=>{
 for(const stay of [false,true]){
  const x=lesson(t);
  let session;
  x.io.stay=stay;
  const proof=x.io.identify;
  x.io.identify=async()=>({...await proof(),id:'local-identity'});
  x.io.install=async(_data,_client,fresh)=>{session=fresh;return 'installed'};
  const r=await x.run();
  assert.equal(r.ok,true);assert.equal(!!session,stay);
  if(stay){assert.equal(session.id,'local-identity');assert.equal(session.refresh,'test-only')}
  assert.doesNotMatch(JSON.stringify([r,x.record,x.steps]),/test-only|local-identity/);
 }
});
