'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {entry}=require('../app/school-entry.cjs');
const {privateFile,policy}=require('../app/school-login.cjs');
const admin='lead@school.example',teacher='one@school.example',manager='files@school.example';
const doc={name:'연습학교',domain:'school.example',schoolId:'practice',clientId:'example.apps.googleusercontent.com',
 members:[{role:'admin',email:admin},{role:'teacher',email:teacher},{role:'teacher',email:'notinvited@school.example'}],
 sheets:{enabled:true,sharedDriveManager:manager,sharedFolderId:'exampleFolder'},
 neis:{office:'A10',code:'1234567'},
 server:{project:'b'.repeat(20),key:'sb_publishable_'+'z'.repeat(20),schoolId:'12345678-1234-1234-1234-123456789012'}};
const client={id:doc.clientId,secret:'test.registration-only'};
const id='12345678-0000-0000-0000-123456789012',signal=new AbortController().signal;
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
function temp(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'wd-join-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));return home;
}
function cloud(role='teacher',override={}){
 const email=role==='admin'?admin:teacher;
 const seen=[];
 const google=async()=>({tokens:{id_token:'google-test',refresh_token:'test-refresh'},nonce:'nonce',
  claims:{hd:doc.domain,sub:'fixture',email,email_verified:true,...override.claims}});
 const send=async(url,o)=>{
  const u=new URL(url);
  assert.equal(u.origin,'https://'+doc.server.project+'.supabase.co');
  assert.equal(o.redirect,'error');seen.push(u.pathname);
  const reply=a=>({ok:true,json:async()=>a});
  if(u.pathname==='/auth/v1/token'){
   assert.equal(o.method,'POST');
   return reply({access_token:'session',user:{email,id,app_metadata:{provider:'google'},
    identities:[{provider:'google',identity_data:{sub:'fixture'}}],...override.user}});
  }
  assert.equal(o.headers.Authorization,'Bearer session');
  if(u.pathname==='/rest/v1/rpc/wd_admit'){
   assert.deepEqual(JSON.parse(o.body),{sid:doc.server.schoolId,op:'ask',items:[],drive:null});
   return reply(override.state||'active');
  }
  if(u.pathname==='/rest/v1/wd_members')return reply([{staff_role:role,school_id:doc.server.schoolId,active:true,...override.row}]);
  assert.equal(u.pathname,'/rest/v1/rpc/wd_people');
  return reply([{mail:email,member_id:id,member_role:role},...(override.roles||[{mail:admin,member_role:'admin'}]),
   {mail:'two@school.example',member_role:'teacher'},{mail:'other@else.example',member_role:'teacher'}]);
 };
 return {signal,google,send,seen};
}

function env(t){
 const home=temp(t),config=path.join(home,'school-login.json');
 const file=name=>privateFile(path.join(home,name+'.bin'),storage);
 const data={doc,client},app=entry(home,config,storage);
 const join=(io={})=>app.join({...cloud(),active:()=>true,confirm:async(name,p)=>name===doc.name&&p===doc.server.project,...io});
 return {join,home,config,file,prepare:()=>file('wizard-enrollment').write(data)}
}
test('교직원 첫 로그인은 준비된 학교에서 서버가 교사로 승인한 경우에만 저장한다',async t=>{
 const {join,file,prepare}=env(t);
 await assert.rejects(join(),/missing/);prepare();
 await assert.rejects(join({confirm:async()=>false}),/cancel/);
 for(const [state,reason] of [['pending','waiting'],['blocked','blocked'],['unknown','blocked']]){
  const io=cloud('teacher',{state});await assert.rejects(join(io),new RegExp(reason));assert.equal(io.seen.length,2)
 }
 for(const o of [{claims:{email_verified:false}},{claims:{email:manager}},{claims:{email:admin}},{claims:{hd:'else.example'}},{user:{email:admin}},{row:{active:false}},{row:{staff_role:'admin'}},{row:{school_id:'other'}}]){
  await assert.rejects(join(cloud('teacher',o)))
 }
 for(const name of ['school-setup','school-session','desktop-registration'])assert.equal(file(name).read(),null);
 assert.equal(await join(),'installed');
 const cfg=policy(file('school-setup').read().doc);
 assert.equal(cfg.members.get(teacher).role,'teacher');assert.equal(cfg.members.has('notinvited@school.example'),false);
 assert.equal(file('school-session').read().refresh,'test-refresh');
 assert.equal(file('desktop-registration').read().clientSecret,client.secret);
 await assert.rejects(join(),/changed/)
});
test('학교 일괄 준비, 취소, 학교 변경 및 기존 설정 덮어쓰기 방지',async t=>{
 const {join,home,config}=env(t);
 const dir=path.join(home,'Enrollment');fs.mkdirSync(dir);
 const f=path.join(dir,'school.json');fs.writeFileSync(f,JSON.stringify(doc));
 fs.writeFileSync(path.join(dir,'desktop.json'),JSON.stringify({installed:{client_id:client.id,client_secret:client.secret}}));
 await assert.rejects(join({active:()=>false}),/changed/);
 await assert.rejects(join({confirm:async()=>{fs.writeFileSync(f,JSON.stringify({...doc,name:'다른학교'}));return true}}),/changed/);
 fs.writeFileSync(f,JSON.stringify(doc));fs.writeFileSync(config,'existing');
 await assert.rejects(join(),/changed/);assert.equal(fs.readFileSync(config,'utf8'),'existing');
});

test('빈 PC에서 학교를 찾고 Google 두 단계가 같은 교원일 때만 설정을 받는다',async t=>{
 const {join,file}=env(t);
 const lookup=async()=>({doc,client,email:teacher,sub:'fixture'});
 for(const mismatch of [{email:'alias@school.example'},{sub:'other'}]){
  const io=cloud('teacher',{claims:mismatch});
  await assert.rejects(join({lookup,...io}),/account/);assert.deepEqual(io.seen,[]);
 }
 await assert.rejects(join({lookup,...cloud('teacher',{row:{active:false}})}),/pending/);
 await assert.rejects(join({lookup,confirm:async()=>false}),/cancel/);
 assert.equal(file('school-setup').read(),null);
 assert.equal(await join({lookup,confirm:async(name,p,who)=>who===admin&&name===doc.name}),'installed');
 assert.equal(file('school-session').read().refresh,'test-refresh');
 assert.equal(file('school-setup').read().doc.server.schoolId,doc.server.schoolId);
});
test('최초 학교 찾기 · 기존 마법사 우선, 미등록·복수 학교는 아무 설정도 쓰지 않는다',async t=>{
 const {join,file,prepare}=env(t);
 for(const error of ['multiple','unlisted','directory']){
  await assert.rejects(join({lookup:async()=>{throw Error(error)}}),new RegExp(error));
  assert.equal(file('desktop-registration').read(),null);
 }
 prepare();assert.equal(await join({lookup:()=>assert.fail()}),'installed');
});
test('인증된 주소만 조회한다. 교사·다른 학교·다른 사람은 명단 갱신 불가',async()=>{
 const {directory}=await import('../directory-service/directory.mjs');
 const nonce='n'.repeat(43),proof='test-id',who={nonce,sub:'sample',hd:doc.domain,email_verified:true,email:teacher};
 const read={op:'find',nonce,proof,actor:admin};
 const echo=async x=>x;
 assert.deepEqual(await directory(read,async()=>who,echo),{actor:teacher,proof_id:nonce});
 for(const bad of [{hd:''},{nonce:'no'},{email_verified:false}]){
  await assert.rejects(directory(read,async()=>({...who,...bad}),echo));
 }
 const input={op:'register',nonce,proof,doc:{...doc,members:doc.members.slice(0,1)},client,session:'fixture',addresses:[teacher]};
 const leader=async()=>({...who,email:admin});
 const api=(role,school=doc.server.schoolId,sub='sample')=>async(url,options)=>{
  assert.equal(new URL(url).hostname,doc.server.project+'.supabase.co');
  assert.equal(options.redirect,'error');
  return {ok:true,json:async()=>url.endsWith('/user')?
   {email:admin,id,email_confirmed_at:'yes',app_metadata:{provider:'google'},identities:[{provider:'google',identity_data:{sub}}]}:
   [{active:true,staff_role:role,school_id:school}]};
 };
 for(const bad of [api('teacher'),api('admin','else'),api('admin',undefined,'else')])await assert.rejects(directory(input,leader,echo,bad));
 const change={id,mail:teacher,adding:true};
 const merge={...input,op:'merge',edits:[change]};
 const merged=await directory(merge,leader,echo,api('admin'));
 assert.deepEqual(merged.edits,[change]);assert.equal(merged.bundle.edits,undefined);
 for(const bad of [[{...change,id:'bad'}],[change,change],[{...change,adding:false}],
   [{...change,adding:false,mail:'other@other.example'}]]){
  await assert.rejects(directory({...merge,edits:bad},leader,echo,api('admin')));
 }
 await assert.rejects(directory(merge,leader,echo,api('teacher')));
 const numeric={...merge,doc:{...merge.doc,server:{...merge.doc.server,project:'abcd1234efgh5678ijkl'}}};
 const payload=await directory(numeric,leader,echo,(url,opts)=>api('admin')(url.replace(numeric.doc.server.project,doc.server.project),opts));
 assert.equal(payload.site,numeric.doc.server.project);
 const sent=await directory(input,leader,echo,api('admin'));
 assert.deepEqual(sent.mailboxes,[teacher]);assert.equal(sent.session,undefined);assert.deepEqual(sent.bundle.doc.members,doc.members.slice(0,1));
 await assert.rejects(directory({...input,addresses:[manager]},leader,echo,api('admin')));
});
test('로그인 창은 로컬 주소에서만 회신받고 잘못된 요청 뒤에도 올바른 응답을 받는다',async()=>{
 const {receive}=require('../app/school-lookup.cjs');
 let finish;
 const opened=new Promise(r=>{finish=r});
 const controller=new AbortController();
 const p=receive({signal:controller.signal,open:async url=>finish(new URL(url))});
 try{
  const url=await Promise.race([opened,p]);
  assert.equal(url.hostname,'accounts.google.com');assert.equal(url.searchParams.get('scope'),'openid email');
  const callback=url.searchParams.get('redirect_uri'),origin=new URL(callback).origin;
  const send=(state,site=origin)=>fetch(origin+'/finish',{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify({state,token:'fixture'})});
  assert.equal((await fetch(callback)).status,200);
  const state=url.searchParams.get('state');
  assert.equal((await send('bad')).status,403);
  assert.equal((await send(state,'https://example.invalid')).status,403);
  assert.equal((await send(state)).status,200);
  assert.deepEqual(await p,{proof:'fixture',nonce:url.searchParams.get('nonce')});
 }finally{controller.abort()}
});

for(const transferred of [false,true])test('새 교원 명단의 추가 관리자와 이전 관리자 · 인계 '+transferred,async t=>{
 const {join,file,prepare}=env(t);prepare();
 const next='second@school.example';
 const roles=[{mail:admin,member_role:transferred?'teacher':'admin'},{mail:next,member_role:'admin'}];
 assert.equal(await join(cloud('teacher',{roles})),'installed');
 const members=policy(file('school-setup').read().doc).members;
 assert.equal(members.get(next)?.role,transferred?'admin':'teacher');
 assert.equal(members.get(admin)?.role,transferred?'teacher':'admin');
 assert.equal(members.get(teacher)?.role,'teacher');
});

test('관리자 인계 확인 취소와 활성 관리자 부재 시 교원 설정을 설치하지 않는다',async t=>{
 const {join,file,prepare}=env(t);prepare();
 const roles=[{mail:admin,member_role:'teacher'}];
 await assert.rejects(join(cloud('teacher',{roles})),/identity/);
 roles.push({mail:'new@school.example',member_role:'admin'});
 let calls=0;
 await assert.rejects(join({...cloud('teacher',{roles}),confirm:async(_,p,lead,changed)=>{calls++;return !changed}}),/cancel/);
 assert.equal(calls,2);assert.equal(file('school-setup').read(),null);
});
