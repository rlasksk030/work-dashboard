'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {issue,unseal,seal,accept,member}=require('../wizard/access.cjs');
const {drive,matchPair,draft,restoreDraft,readJoin,saveJoin}=require('../wizard/guide.cjs');
const {profile}=require('../wizard/school-setup.cjs');
const {createLogin,privateFile,policy}=require('../app/school-login.cjs');
const admin='lead@school.example',teacher='one@school.example',manager='files@school.example';
const doc={name:'연습학교',domain:'school.example',schoolId:'practice',clientId:'example.apps.googleusercontent.com',
 members:[{role:'admin',email:admin},{role:'teacher',email:teacher},{role:'teacher',email:'notinvited@school.example'}],
 sheets:{enabled:true,sharedDriveManager:manager,sharedFolderId:'exampleFolder'},
 neis:{office:'A10',code:'1234567'},
 server:{project:'b'.repeat(20),key:'sb_publishable_'+'z'.repeat(20),schoolId:'12345678-1234-1234-1234-123456789012'}};
const client={id:doc.clientId,secret:'test.registration-only'};
const id='12345678-0000-0000-0000-123456789012',signal=new AbortController().signal;
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
const {enter}=require('../wizard/access.cjs');
const {preparation}=require('../wizard/admission.cjs');
test('개인 초대 없이 준비된 PC에서 본인 인증과 서버 승인을 모두 확인한 뒤에만 로그인 정보 저장',async t=>{
 const r=preparation(JSON.stringify(doc),client);
 assert.deepEqual(r.doc.members,[doc.members[0]]);
 const home=temp(t);
 const config=profile({home,globalFile:path.join(home,'global.json'),storage});
 const install=(data,reg,fresh)=>config.install(data,reg,false,fresh);
 for(const [state,reason] of [['pending','waiting'],['blocked','blocked'],['unexpected','roster']]){
  const io=cloud('teacher',{state});
  await assert.rejects(enter(r,{...io,install}),new RegExp(reason));
  assert.equal(config.state(),'empty');assert.equal(io.seen.length,2);
 }
 for(const override of [{claims:{email_verified:false}},{claims:{email:manager}},{claims:{email:admin}},{claims:{hd:'else.example'}},{user:{email:admin}},{row:{active:false}},{row:{staff_role:'admin'}}]){
  await assert.rejects(enter(r,{...cloud('teacher',override),install}));
  assert.equal(config.state(),'empty');
 }
 assert.equal(await enter(r,{...cloud(),install}),'installed');
 assert.equal(config.state(),'existing');
 const before=config.local().data;
 const next=config.includeStaff(before,[{mail:'new@school.example',member_role:'teacher'},{mail:'ignore@school.example',member_role:'admin'}]);
 assert.notEqual(next,before);assert.equal(JSON.parse(next).members.at(-1).email,'new@school.example');
 assert.throws(()=>config.includeStaff(before,[]));
 assert.equal(policy(JSON.parse(config.local().data)).members.get(teacher).role,'teacher');
 assert.equal(privateFile(path.join(home,'school-session.bin'),storage).read().refresh,'test-refresh');
});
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
test('초대는 학교 관리자 본인과 서버 권한을 확인하고 해당 교사만 담아 별도 코드로 잠근다',async t=>{
 const home=temp(t),file=path.join(home,'invite.wdjoin');
 const v=await issue(JSON.stringify(doc),client,teacher,cloud('admin'));
 assert.ok(![client.secret,doc.server.key,teacher,admin,v.code].some(s=>v.text.includes(s)));
 saveJoin(file,v.text);assert.throws(()=>saveJoin(file,v.text),/target/);
 const open=await unseal(readJoin(file),v.code);
 assert.deepEqual(open.doc.members,doc.members.slice(0,2));assert.equal(open.email,teacher);
 assert.doesNotMatch(JSON.stringify(open),/test-refresh|google-test|notinvited/);
 await assert.rejects(unseal(v.text,'wrong'),/invite/);
 await assert.rejects(unseal(v.text.replace(/^./,'!'),v.code),/invite/);
 await assert.rejects(unseal(v.text,v.code,open.issued+86400000),/expired/);
 await assert.rejects(issue(JSON.stringify(doc),client,teacher,cloud()),/pending/);
 await assert.rejects(issue(JSON.stringify(doc),client,admin,cloud('admin')),/recipient/);
 await assert.rejects(issue(JSON.stringify(doc),client,manager,cloud('admin')),/recipient/);
 await assert.rejects(issue(JSON.stringify(doc),client,teacher,cloud('admin',{row:{staff_role:'teacher'}})),/pending/);
});
test('다른 학교, 중지된 교사, 공용 계정, 잘못된 승인 결과에서는 PC에 쓰지 않는다',async()=>{
 const item={doc,email:teacher,client,issued:Date.now()};
 let writes=0;
 for(const error of [{row:{school_id:id}},{row:{active:false}},{row:{staff_role:'admin'}},{claims:{email:manager}},
   {claims:{email_verified:false}},{claims:{hd:'else.example'}},{user:{is_anonymous:true}},{user:{identities:[]}}]){
  const io=cloud('teacher',error);
  await assert.rejects(accept(item,{...io,install:()=>writes++}));
  if(error.claims)assert.equal(io.seen.length,0);
 }
 assert.equal(writes,0);
});
test('초대 교사 본인의 새 로그인만 정식판에서 복원하고 승인된 같은 학교 명단만 적용',async t=>{
 const home=temp(t),globalFile=path.join(home,'settings.json'),pc=profile({home,globalFile,storage});
 const v=await seal(doc,client,teacher),invite=await unseal(v.text,v.code);
 await accept(invite,{...cloud(),install:(data,reg,session)=>pc.install(data,reg,false,session)});
 const applied=JSON.parse(pc.local().data);
 assert.deepEqual(applied.members.map(m=>m.email),[admin,teacher,'two@school.example']);
 const api=createLogin({userData:home,configFile:globalFile,storage,
  request:async(c,p)=>{assert.equal(c.clientSecret,client.secret);assert.equal(p.refresh_token,'test-refresh');return {id_token:'fixture'}},
  validate:async()=>({email:teacher,email_verified:true,sub:'fixture',hd:doc.domain,exp:Date.now()/1000+3600})});
 assert.equal((await api.signIn(true,signal)).role,'teacher');
 assert.throws(()=>pc.install(JSON.stringify(doc),client));
});
test('등록 파일 두 개는 순서와 관계없이 구분하고 다른 프로젝트를 거절',t=>{
 const home=temp(t),a=path.join(home,'one.json'),b=path.join(home,'two.json');
 fs.writeFileSync(a,JSON.stringify(doc));
 fs.writeFileSync(b,JSON.stringify({installed:{client_id:client.id,client_secret:client.secret}}));
 assert.deepEqual(matchPair([a,b]),matchPair([b,a]));
 assert.throws(()=>matchPair([a,a]),/pair/);
 fs.writeFileSync(a,JSON.stringify({...doc,clientId:'other.apps.googleusercontent.com'}));
 assert.throws(()=>matchPair([a,b]),/mismatch/);
});
test('교직원 PC 준비 파일은 관리자와 학교 설정만 갖고 중복 저장과 비밀 입력을 거절한다',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wizard-save-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'school.json');
 const {saveSchool}=require('../wizard/guide.cjs');
 saveSchool(file,JSON.stringify(doc));
 assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),{...doc,members:[doc.members[0]]});
 assert.throws(()=>saveSchool(file,JSON.stringify(doc)),/target/);
 assert.throws(()=>saveSchool(file+'.json',JSON.stringify({...doc,clientSecret:'test'})),/format/);
});
test('설치 재개에는 인증 파일, 공개 키, 연결 코드, 추가 교직원 명단이 들어가지 않는다',()=>{
 const r=draft({...doc,secret:'omit',token:'omit',password:'omit'});
 assert.doesNotMatch(JSON.stringify(r),/omit|sb_publishable|one@|notinvited|googleusercontent/);
 assert.deepEqual(restoreDraft(r).neis,doc.neis);
 assert.equal(restoreDraft(r,r.at+86400000),null);
});
test('파일 목록은 공용 계정과 drive.file로 제한하고 학교 문서의 내용은 조회하지 않는다',async()=>{
 const params={client,admin,manager,domain:doc.domain,folder:doc.sheets.sharedFolderId};
 const google=async()=>({claims:{email:manager,hd:doc.domain,email_verified:true},
  tokens:{scope:'https://www.googleapis.com/auth/drive.file',access_token:'fixture'}});
 const seen=[];
 const send=async(url,o)=>{
  const u=new URL(url);seen.push(u.host);
  assert.equal(o.redirect,'error');assert.ok(!o.method||o.method==='GET');
  assert.equal(o.headers.Authorization,'Bearer fixture');
  const fields=u.searchParams.get('fields'),q=u.searchParams.get('q');
  const r=json=>({ok:true,json:async()=>json});
  if(q?.includes('folder'))return r({files:[{name:'두루',id:'folderAllowed',capabilities:{canAddChildren:true}},
    {name:'보기 전용',id:'folderReadonly',capabilities:{canAddChildren:false}}]});
  if(q){assert.equal(fields,'files(id)');return r({files:q.includes('spreadsheet')?[{id:'practiceSheet'}]:[]})}
  if(fields==='spreadsheetId')return r({spreadsheetId:'practiceSheet'});
  return r({id:params.folder,mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}});
 };
 const io={google,send,signal};
 assert.deepEqual((await drive({...params,mode:'folders'},io)).folders,[{name:'두루',id:'folderAllowed'}]);
 assert.deepEqual((await drive(params,io)).answer,{drive:'ok',sheets:'ok',forms:'unknown'});
 const n=seen.length;await assert.rejects(drive({...params,manager:admin},io),/manager/);
 assert.equal(seen.length,n);
});

test('인계 뒤 권한을 받은 담당자만 초대를 만들며 이전 관리자는 거절된다',async()=>{
 const input=JSON.stringify({...doc,members:[...doc.members,{email:'new@school.example',role:'teacher'}]});
 const io=cloud('admin');
 const login=io.google,send=io.send;
 io.google=async()=>{const a=await login();a.claims.email='new@school.example';return a};
 io.send=async(...args)=>{
  const response=await send(...args),doc=await response.json();
  if(doc.user)doc.user.email='new@school.example';
  if(Array.isArray(doc)&&doc[0].member_id)doc[0].mail='new@school.example';
  return {ok:true,json:async()=>doc};
 };
 const v=await issue(input,client,teacher,io);
 const result=await unseal(v.text,v.code);
 assert.equal(result.doc.members[0].email,'new@school.example');
 await assert.rejects(issue(input,client,teacher,cloud('admin',{row:{staff_role:'teacher'}})),/pending/);
});

const {diagnose}=require('../wizard/diagnose.cjs');
const {inspectSQL,upgradeSQL}=require('../wizard/database.cjs');
function managed(opts={}){
 const base=cloud('admin',opts),ref=doc.server.project;
 const sid=doc.server.schoolId;
 const track={writes:0,secret:0,reads:0,questions:0};
 let ready=!!opts.ready,active=true;
 const io={...base,active:()=>active,progress:()=>{},sleep:async()=>{},
  confirm:async()=>{track.questions++;return !opts.stop},
  secret:async()=>{track.secret++;return 'sbp_fc'+'z'.repeat(30)},
  // 브라우저 동의(OAuth)로 받은 허락. 실제 Supabase(2026-12-30 확인)처럼 '내 정보'는 401, 프로젝트만 고르면 조직·구성원은 403.
  ...(opts.grant?{connect:async r=>{assert.equal(r,ref);return opts.grant}}:{}),
  send:async(url,o)=>{
   const u=new URL(url),reply=body=>({ok:true,json:async()=>body}),no=status=>({ok:false,status,json:async()=>({message:'Forbidden'})});
   if(u.hostname==='api.supabase.com'){
    assert.equal(o.headers.Authorization,'Bearer '+(opts.grant||'sbp_fc'+'z'.repeat(30)));
    track.routes?.push(u.pathname);
    if(u.pathname==='/v1/profile')return opts.grant?no(401):reply({gotrue_id:id,primary_email:opts.email||admin});
    if(u.pathname==='/v1/projects/'+ref)return opts.far?no(403):reply({ref,organization_slug:'org',organization_id:'oid',status:'ACTIVE_HEALTHY'});
    if(u.pathname==='/v1/organizations/org')return opts.scoped?no(403):reply({id:'oid',plan:opts.plan||'free'});
    if(u.pathname==='/v1/organizations/org/members')return opts.scoped?no(403):reply([{user_id:id,email:opts.email||admin,role_name:opts.role||'Owner'}]);
    assert.equal(u.pathname,'/v1/projects/'+ref+'/database/query');
    const {query}=JSON.parse(o.body);
    if(query===inspectSQL){
     if(opts.changed)active=false;
     const n=opts.partial?3:ready||opts.cached?6:0;
     return reply([{marker:opts.marker??null,secured:6,present:n,usable:n}]);
    }
    track.writes++;
    assert.equal(query,upgradeSQL(sid,id));assert.doesNotMatch(query,/create table|insert into |delete from |drop table/i);
    ready=true;
    if(opts.lost)throw Error('test transport');
    return reply([]);
   }
   if(u.searchParams.has('limit')){
    assert.equal(u.origin,'https://'+ref+'.supabase.co');
    assert.equal(o.method,'GET');assert.equal(o.headers.Authorization,'Bearer session');
    assert.equal(u.searchParams.get('limit'),'0');
    track.reads++;
    if(opts.down)return {ok:false,status:503,json:async()=>({code:'unavailable'})};
    if(u.searchParams.get('select').includes('time_text')&&(!ready||opts.stale))
     return {ok:false,status:400,json:async()=>({code:'42703'})};
    return reply([]);
   }
   return base.send(url,o);
  }};
 return {track,run:()=>diagnose(doc,client,io)};
}
test('학교 점검 · 이미 연결된 학교는 관리 토큰 없이 0행 조회만 수행',async()=>{
 const x=managed({ready:true});
 assert.deepEqual(await x.run(),{ok:true,week:'ready'});
 assert.deepEqual(x.track,{writes:0,secret:0,reads:6,questions:0});
});
test('누락 확인과 승인 후 한 번만 보완하고, 재실행 때는 관리 권한을 요청하지 않는다',async()=>{
 const x=managed();
 assert.deepEqual(await x.run(),{ok:true,week:'ready',repaired:true,tokens:true});
 assert.deepEqual(await x.run(),{ok:true,week:'ready'});
 assert.deepEqual(x.track,{writes:1,secret:1,reads:18,questions:1});
 const y=managed({stop:true});
 assert.deepEqual(await y.run(),{ok:true,week:'missing'});
 assert.equal(y.track.secret,0);assert.equal(y.track.writes,0);
});
test('학교 불일치, 취소, 권한·소유자 불일치, 일부 적용, 연결 실패 시 서버에 쓰지 않는다',async()=>{
 for(const opts of [{row:{school_id:id}},{row:{active:false}},{row:{staff_role:'teacher'}},
  {claims:{email:manager}},{email:manager},{plan:'pro'},{role:'Member'},{partial:true},
  {changed:true},{marker:'wd-'+id},{down:true},{cached:true}]){
  const x=managed(opts),r=await x.run();
  assert.ok(r.error,JSON.stringify(opts));assert.equal(x.track.writes,0);
  assert.doesNotMatch(JSON.stringify(r),/session|sbp_|@school|google-test/);
 }
});
test('브라우저 동의로 받은 허락 · 내 정보와 조직을 읽지 못해도 이 학교 서버면 보완하고, 닿지 않는 서버·유료 조직·다른 주인은 쓰지 않는다',async()=>{
 for(const opts of [{grant:'sample-oauth-grant',scoped:true},{grant:'sample-oauth-grant'}]){
  const x=managed(opts);x.track.routes=[];
  const r=await x.run();
  assert.deepEqual(r,{ok:true,week:'ready',repaired:true,tokens:false},JSON.stringify(opts));
  assert.ok(!x.track.routes.includes('/v1/profile'));assert.equal(x.track.secret,0);assert.equal(x.track.writes,1);
 }
 for(const opts of [{grant:'sample-oauth-grant',far:true},{grant:'sample-oauth-grant',plan:'pro'},{grant:'sample-oauth-grant',role:'Developer'},
  {grant:'sample-oauth-grant',email:'other@school.example'}]){
  const x=managed(opts),r=await x.run();
  assert.ok(r.error,JSON.stringify(opts));assert.equal(x.track.writes,0);
  assert.doesNotMatch(JSON.stringify(r),/sample-oauth-grant|@school/);
 }
});
test('변경 후 응답이 끊기거나 서버가 새 칸을 아직 읽지 못하면 성공 표시를 하지 않는다',async()=>{
 const x=managed({lost:true});
 assert.equal((await x.run()).reason,'retry');
 assert.equal((await x.run()).week,'ready');assert.equal(x.track.writes,1);
 const y=managed({stale:true});
 assert.equal((await y.run()).reason,'retry');assert.equal(y.track.writes,1);
});

test('이번 실행에서 받은 한 쌍만 확인하고, 누락·복수·다른 프로젝트·이전 파일은 거부한다',t=>{
 const {recentPair}=require('../wizard/guide.cjs'),root=temp(t),now=Date.now(),start=now-2000;
 const file=(kind,name,project='demo-school')=>{
  const id=name+'.apps.googleusercontent.com';
  const p=path.join(root,'client_secret_'+id+'.json');
  fs.writeFileSync(p,JSON.stringify({[kind]:{client_id:id,client_secret:'demo-only-placeholder',project_id:project}}));
  return p;
 };
 const desktop=file('installed','fixture-one');
 const read=()=>recentPair(root,start,Date.now()+500);
 assert.throws(read,/downloads/);
 file('web','fixture-two','other-school');
 assert.throws(read,/downloads/);
 file('web','fixture-two');
 fs.writeFileSync(path.join(root,'other.json'),'bad');
 assert.equal(read().pair.installed.project,'demo-school');
 const extra=file('web','fixture-three');
 assert.throws(read,/downloads/);
 const before=new Date(start-9000);
 fs.utimesSync(extra,before,before);
 assert.equal(read().pair.web.id,'fixture-two.apps.googleusercontent.com');
 assert.throws(()=>recentPair(root,start,Date.now()+1900000),/downloads/);
 fs.writeFileSync(desktop,'invalid');
 assert.throws(read,/downloads/);
});

test('등록 파일 안내 · 순서와 관계없이 PC용과 서버용을 구별하고 확인한 파일만 다시 찾는다',t=>{
 const {describe,selectedPath}=require('../wizard/file-guide.cjs'),dir=temp(t);
 function file(type,name,chosen){
  const id=name+'.apps.googleusercontent.com';
  const f=path.join(dir,chosen||'client_secret_'+id+' (1).json');
  fs.writeFileSync(f,JSON.stringify({[type]:{client_id:id,client_secret:'demo-only-placeholder',project_id:'demo-school'}}));
  return f;
 }
 const web=file('web','fiction-web'),desktop=file('installed','fiction-pc');
 for(const files of [[web,desktop],[desktop,web]]){
  const r=describe(files);
  assert.equal(r.labels.installed,path.basename(desktop));
  assert.equal(r.labels.web,path.basename(web));
  assert.equal(selectedPath(r,'installed'),desktop);
  assert.equal(selectedPath(r,'web'),web);
  assert.throws(()=>selectedPath(r,'other'),/files/);
  assert.ok(!JSON.stringify(r.labels).includes(dir));
  assert.ok(!JSON.stringify(r.labels).includes('demo-only-placeholder'));
 }
 const renamed=file('web','fiction-web','changed-name.json');
 const r=describe([renamed,desktop]);
 assert.equal(r.labels.web,'직접 선택한 파일');
 assert.equal(selectedPath(r,'web'),renamed);
 file('web','different','changed-name.json');
 assert.throws(()=>selectedPath(r,'web'),/files/);
 assert.throws(()=>describe([desktop,desktop]),/files/);
});
