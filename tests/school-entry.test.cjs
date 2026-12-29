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
  return reply([{mail:email,member_id:id,member_role:role},{mail:admin,member_role:'admin'},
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
