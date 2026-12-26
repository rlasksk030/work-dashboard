'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { policy, authorize, verify, createLogin, privateFile, receiveCode } = require('../app/school-login.cjs');
const { access } = require('../app/school-locks.cjs');

const address = 'teacher@school.example';
const config = { schoolId:'demo', domain:'school.example', clientId:'demo.apps.googleusercontent.com',
  members:[{email:address, role:'teacher'}, {email:'admin@school.example',role:'admin'}] };
const cfg = policy(config);
const claims = { hd:config.domain, email_verified:true, email:address, sub:'test-1' };
const storage = {isEncryptionAvailable:()=>true, encryptString:s=>Buffer.from(s), decryptString:b=>b.toString()};
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'wd-auth-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('학교 조직, 검증된 주소, 정확한 승인 명단을 모두 요구한다', () => {
  for (const patch of [{hd:undefined},{hd:'other.example'},{email_verified:false},{sub:''},
    {email:'stranger@school.example'}, {email:'teacher@example.com'}])
    assert.throws(()=>authorize(cfg,{...claims,...patch}));
  // 가려진 주소만 있는 명단, 가려진 관리자 주소, 다른 도메인의 가려진 주소는 받지 않는다.
  for (const members of [[{email:'te***r@school.example',role:'teacher'}], [...config.members,...config.members],
    [...config.members,{email:'ad***@school.example',role:'admin'}],[...config.members,{email:'te***@other.example',role:'teacher'}],
    [...config.members,{email:'te***@sch*ol.example',role:'teacher'}],
    [{email:address,role:'other'}]]) assert.throws(()=>policy({...config,members}));
  // 가려진 교사 주소는 설정에 적어만 두고 로그인·공유 명단에는 넣지 않는다.
  const kept=policy({...config,members:[...config.members,{email:'Te***r@school.example',role:'teacher'},{email:'te***r@school.example',role:'teacher'}]});
  assert.deepEqual(kept.masked,['te***r@school.example']);
  assert.deepEqual([...kept.members.keys()],[address,'admin@school.example']);
  assert.throws(()=>authorize(kept,{...claims,email:'te***r@school.example'}));
  assert.equal(authorize(kept,claims).role,'teacher');
  assert.throws(()=>authorize(policy({...config,members:[{...config.members[0],subject:'test-2'}]}),claims));
});
test('학교, Google 사용자, 권한에 따라 저장 공간을 나눈다', () => {
  const user = authorize(cfg,claims);
  assert.equal(user.role,'teacher');
  assert.ok(!user.partition.includes(address));
  assert.equal(authorize(cfg,{...claims,email:address.toUpperCase()}).partition,user.partition);
  assert.notEqual(user.partition,authorize(cfg,{...claims,sub:'test-2'}).partition);
  assert.notEqual(user.partition,authorize(cfg,{...claims,email:config.members[1].email}).partition);
  assert.notEqual(user.partition,authorize(policy({...config,schoolId:'another'}),claims).partition);
});
test('Google 서명·발급자·수신자·만료·nonce 검증을 합성 토큰으로 점검', async () => {
  const {generateKeyPair,SignJWT}=await import('jose');
  const {publicKey,privateKey}=await generateKeyPair('RS256');
  const sign=patch=>new SignJWT({...claims,nonce:'n',iss:'https://accounts.google.com',aud:cfg.clientId,
    exp:Math.floor(Date.now()/1000)+3600,...patch}).setIssuedAt().setProtectedHeader({alg:'RS256'}).sign(privateKey);
  assert.equal((await verify(cfg,await sign({}),'n',publicKey)).email,address);
  for(const patch of [{nonce:'z'},{exp:1},{aud:'other'},{iss:'https://school.example'},{azp:'other'}])
    await assert.rejects(verify(cfg,await sign(patch),'n',publicKey));
  await assert.rejects(verify(cfg,await sign({}),'n',(await generateKeyPair('RS256')).publicKey));
});
test('기본 브라우저 요청과 1회용 응답에서 state 및 PKCE를 확인한다', async () => {
  const ac = new AbortController();
  let query, status;
  const flow=await receiveCode(cfg,async url=>{
    const u=new URL(url);
    assert.equal(u.origin,'https://accounts.google.com');
    query=u.searchParams;
    assert.equal(query.get('scope'),'openid email');
    assert.equal(query.get('code_challenge_method'),'S256');
    assert.equal(query.has('client_secret'),false);
    const cb=query.get('redirect_uri');
    assert.equal(new URL(cb).hostname,'127.0.0.1');
    status=(await fetch(cb+'?state=wrong&code=test')).status;
    await fetch(cb+'?state='+query.get('state')+'&code=test');
  },ac.signal,4000);
  assert.equal(status,400);
  assert.equal(flow.nonce,query.get('nonce'));
  assert.equal(flow.code,'test');
  assert.equal(createHash('sha256').update(flow.verifier).digest('base64url'),query.get('code_challenge'));
  await assert.rejects(fetch(flow.redirect));
});
test('사용자 취소, 승인 거절, 시간 초과 때 대기 창을 정리한다',async()=>{
  const ac=new AbortController();
  await assert.rejects(receiveCode(cfg,()=>ac.abort(),ac.signal,3000),/취소/);
  await assert.rejects(receiveCode(cfg,async url=>{
    const q=new URL(url).searchParams;
    await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&error=access_denied');
  },new AbortController().signal,3000),/취소/);
  await assert.rejects(receiveCode(cfg,()=>{},new AbortController().signal,30),/시간/);
});
test('기존 설정이 없을 때와 설정이 잘못됐을 때를 구분한다',t=>{
  const userData=scratch(t), configFile=path.join(userData,'test.json');
  const api=createLogin({configFile,userData,storage});
  assert.equal(api.readConfig(),null);
  fs.writeFileSync(configFile,'{}');
  assert.throws(api.readConfig,/설정/);
  assert.throws(()=>privateFile(path.join(userData,'x'),{isEncryptionAvailable:()=>false}).write({}),/저장/);
});
test('재시작시 갱신, 명단 철회, 로그아웃, 갱신 사용자 불일치를 확인한다',async t=>{
  const userData=scratch(t), configFile=path.join(userData,'test.json');
  fs.writeFileSync(configFile, JSON.stringify(config));
  const attempt=new AbortController();
  let record=claims, noId=false;
  const mk=()=>createLogin({userData,configFile,storage,openExternal:async url=>{
    const query=new URL(url).searchParams;
    await fetch(query.get('redirect_uri')+'?state='+query.get('state')+'&code=test');
  }, request:async(_,q)=>q.code?{refresh_token:'test',id_token:'test'}:noId?{access_token:'test'}:{id_token:'test'},
  userInfo:async()=>({...record,exp:Math.floor(Date.now()/1000)+3600}),
  validate:async()=>({...record,exp:Math.floor(Date.now()/1000)+3600})});
  const login=restore=>mk().signIn(restore,attempt.signal);
  assert.equal(await login(true),null);
  const first=await login(false);
  assert.equal((await login(true)).partition,first.partition);
  noId=true;
  assert.equal((await login(true)).partition,first.partition);
  mk().logout();
  assert.equal(await login(true),null);
  await login(false);
  record={...claims,sub:'test-2'};
  await assert.rejects(login(true));
  assert.equal(await login(true),null);
  record=claims;
  await login(false);
  fs.writeFileSync(configFile,JSON.stringify({...config,members:config.members.slice(1)}));
  await assert.rejects(login(true));
  assert.equal(await login(true),null);
});
test('잠금 정보는 관리자만 변경하고 열람 기록 저장 실패 시 반환하지 않는다',()=>{
  const teacher=authorize(cfg,claims),admin=authorize(cfg,{...claims,email:config.members[1].email});
  let data;
  const store={read:()=>structuredClone(data),write:x=>{data=x}};
  const item={name:'예시',kind:'기타',value:'가짜 값'};
  assert.throws(()=>access(store,teacher,'save',item));
  access(store,admin,'save',item);
  const {id}=data.items[0];
  assert.throws(()=>access(store,teacher,'delete',{id}));
  assert.equal('value' in access(store,teacher,'list').items[0],false);
  for(const op of ['show','copy'])assert.equal(access(store,teacher,op,{id}).value,item.value);
  assert.equal(access(store,admin,'list').log.length,2);
  assert.equal(access(store,teacher,'list').log.length,0);
  assert.throws(()=>access({...store,write(){throw Error()}},teacher,'show',{id}));
  access(store,admin,'delete',{id});
  assert.equal(data.items.length,0);
});

test('업데이트 백업은 로그인 전에는 생기지 않고 계정마다 분리되며 잠금·인증 항목을 뺀다',async t=>{
  const {EventEmitter}=require('node:events');
  const dir=scratch(t), app=new EventEmitter(), autoUpdater=new EventEmitter();
  Object.assign(app,{getPath:()=>dir,getVersion:()=>'0.1.7',isPackaged:true});
  autoUpdater.downloadUpdate=async()=>{};
  const electron={app,ipcMain:{handle(){}},dialog:{showMessageBox:async()=>({response:1})}};
  const mock={};
  require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../app/updates.cjs'),'utf8'),{
    module:mock, require:name=>name==='electron'?electron:name==='electron-updater'?{autoUpdater}:require(name),
    clearTimeout,setTimeout:()=>({unref(){}}),setInterval:()=>({unref(){}})
  });
  let scope=null;
  const w=Object.assign(new EventEmitter(),{isDestroyed:()=>false,webContents:{
    send(){},executeJavaScript:async()=>JSON.stringify({
      events:[scope],locks:['demo'],lockLog:['demo'],accounts:['demo'],signups:['demo'],
      ui:{login:'demo',domain:'demo',oneAcct:'demo',masked:'demo',theme:'paper'}
    })
  }});
  mock.exports(()=>w,()=>scope);
  const update=autoUpdater.listeners('update-available')[0];
  await update({version:'1.0.0'});
  assert.equal(fs.existsSync(path.join(dir,'update-backup')),false);
  for (const [index,id] of ['school-test1','school-test2',''].entries()) {
    scope=id;
    await update({version:'1.0.'+(index+1)});
    const root=path.join(dir,'update-backup',id);
    const names=fs.readdirSync(root).filter(x=>x.endsWith('.json'));
    assert.equal(names.length,1);
    const saved=JSON.parse(fs.readFileSync(path.join(root,names[0]),'utf8'));
    assert.deepEqual(JSON.parse(saved['work-dash-v2']),{events:[id],ui:{theme:'paper'}});
  }
});

test('자동 배정 포트가 6668이면 브라우저를 열기 전에 다시 배정한다',async t=>{
  const {Server}=require('node:http'),addressOf=Server.prototype.address;
  let unsafe=true,opens=0,bindings=0;
  t.mock.method(Server.prototype,'address',function(){
    const a=addressOf.call(this);
    if(a?.address==='127.0.0.1'){
      bindings++;
      if(unsafe){unsafe=false;return {...a,port:6668}}
    }
    return a;
  });
  const back=await receiveCode(cfg,async url=>{
    const q=new URL(url).searchParams,cb=new URL(q.get('redirect_uri'));
    opens++;
    assert.equal(cb.hostname,'127.0.0.1');
    assert.ok(+cb.port>=49152&&+cb.port<=65535);
    cb.searchParams.set('state',q.get('state'));cb.searchParams.set('code','test');
    await fetch(cb);
  },new AbortController().signal,3000);
  assert.ok(bindings>=2);assert.equal(opens,1);assert.equal(back.code,'test');
});
test('데스크톱 설정은 일치하는 앱과 학교에만 사용하고 잘못된 파일은 기존 설정을 유지한다',async t=>{
  const userData=scratch(t),configFile=path.join(userData,'school-login.json'),file=path.join(userData,'fixture.json');
  const secret='only-a-test-value',installed={client_id:config.clientId,client_secret:secret};
  const setup={...config,sheets:{enabled:true}},calls=[];
  const signal=new AbortController().signal;
  fs.writeFileSync(configFile,JSON.stringify(setup));
  function start(){return createLogin({configFile,userData,storage,openExternal:async url=>{
    const q=new URL(url).searchParams;
    assert.equal(url.includes(secret),false);
    await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=test');
  },request:async c=>{
    calls.push(c.clientSecret);
    return {id_token:'mock',access_token:'mock',refresh_token:'mock',scope:'openid email https://www.googleapis.com/auth/drive.file',expires_in:3600};
  },validate:async()=>({...claims,exp:Math.floor(Date.now()/1000)+3600})})}
  const a=start(),write=obj=>fs.writeFileSync(file,JSON.stringify(obj));
  write({installed});assert.equal(a.prepareDesktop(file)(),undefined);
  assert.throws(()=>a.prepareDesktop(path.join(userData,'missing.json')),/F01/);
  fs.writeFileSync(file,'{');
  assert.throws(()=>a.prepareDesktop(file),/F02/);
  for(const [invalid,code] of [[setup,'F03'],[{web:installed},'F04'],[{installed:{...installed,client_id:'other.apps.googleusercontent.com'}},'F05'],
    [{installed:{client_id:config.clientId}},'F06'],[{installed:{...installed,client_secret:'********1234'}},'F06']]){
    write(invalid);
    assert.throws(()=>a.prepareDesktop(file),err=>err.message.startsWith(code)&&!err.message.includes(secret)&&!err.message.includes(file));
  }
  write({installed});
  const apply=a.prepareDesktop(file);
  fs.writeFileSync(configFile,JSON.stringify({...setup,schoolId:'another'}));
  assert.throws(apply,/S01/);
  fs.writeFileSync(configFile,JSON.stringify({...setup,clientSecret:secret}));
  assert.throws(()=>a.prepareDesktop(file),/F07/);
  fs.writeFileSync(configFile,JSON.stringify(setup));
  for(const invalid of [{type:'service_account'},{},null]){
    write(invalid);assert.throws(()=>a.prepareDesktop(file)());
  }
  assert.ok(!fs.readFileSync(configFile,'utf8').includes(secret));
  assert.equal(a.readConfig().clientSecret,undefined);
  const b=start(),user=await b.signIn(false,signal);
  assert.equal('clientSecret' in user,false);
  await b.fileToken(user,true,signal);await b.signIn(true,signal);
  b.logout();await b.signIn(false,signal);
  fs.writeFileSync(configFile,JSON.stringify({...setup,schoolId:'different'}));
  await start().signIn(false,signal);
  assert.deepEqual(calls,[secret,secret,secret,secret,undefined]);
  write({clientId:config.clientId,clientSecret:secret});
  const locked=createLogin({configFile,userData,storage:{isEncryptionAvailable:()=>false}});
  assert.throws(()=>locked.prepareDesktop(file)(),/P03/);
});

test('양식은 설치된 공개 설정만 표시하고 추가 인증 설정은 복제하지 않는다',t=>{
 const dir=scratch(t),configFile=path.join(dir,'config.json');
 const api=createLogin({configFile,userData:dir,storage});
 const actor={school:cfg.school,clientId:cfg.clientId,email:'admin@school.example'};
 const original={...config,name:'연습',neis:{office:'A01',code:'1234567'},sheets:{enabled:true,sharedFolderId:'exampleFolder',sharedDriveManager:'drive@school.example'}};
 fs.writeFileSync(configFile,JSON.stringify(original));
 const form=api.setupFields(actor);
 assert.equal(form.sfName,'연습');assert.equal(form.sfId,'demo');assert.equal(form.sfFolder,'exampleFolder');
 assert.equal(form.sfCode,'1234567');assert.equal(form.sfStaff,address);
 // 가려진 주소는 서식에 다시 보여 주어 관리자가 고쳐 적을 수 있게 한다.
 fs.writeFileSync(configFile,JSON.stringify({...original,members:[...original.members,{email:'ne***w@school.example',role:'teacher'}]}));
 assert.equal(api.setupFields(actor).sfStaff,address+'\nne***w@school.example');
 assert.throws(()=>api.setupFields({...actor,school:'other'}));
 fs.writeFileSync(configFile,JSON.stringify({...original,clientSecret:'example-only'}));
 assert.deepEqual(api.setupFields(actor),{custom:true});
});

test('파일 선택은 drive.file과 단일 문서로 한정하고 다른 파일·중복·누락 응답을 거절한다',async()=>{
  const id='fixtureDocument01',account='drive@school.example';
  let q;
  const pick=ids=>receiveCode(cfg,async url=>{
    q=new URL(url).searchParams;
    const back=new URL(q.get('redirect_uri'));
    back.searchParams.set('state',q.get('state'));
    back.searchParams.set('code','fixture');
    for(const value of ids)back.searchParams.append('picked_file_ids',value);
    await fetch(back);
  },new AbortController().signal,4000,true,{id,account});
  const flow=await pick([id]);
  assert.equal(flow.code,'fixture');
  assert.equal(q.get('scope'),'https://www.googleapis.com/auth/drive.file');
  assert.equal(q.get('access_type'),'online');
  assert.equal(q.get('trigger_onepick'),'true');
  assert.equal(q.get('file_ids'),id);
  assert.equal(q.get('login_hint'),account);
  assert.equal(q.get('include_granted_scopes'),'false');
  assert.equal(q.get('mimetypes'),'application/vnd.google-apps.spreadsheet');
  assert.equal(q.get('code_challenge_method'),'S256');
  for(const ids of [[],[id,id],['wrongDocument01'],[id+',anotherFile']])await assert.rejects(pick(ids));
  // 학교 공유 폴더는 폴더 선택을 켜고 종류 제한 없이 지정한 폴더만 받는다.
  const dir='fixtureFolder01';
  const pickDir=ids=>receiveCode(cfg,async url=>{
    q=new URL(url).searchParams;
    const back=new URL(q.get('redirect_uri'));
    back.searchParams.set('state',q.get('state'));back.searchParams.set('code','fixture');
    for(const value of ids)back.searchParams.append('picked_file_ids',value);
    await fetch(back);
  },new AbortController().signal,4000,true,{id:dir,account,folder:true});
  assert.equal((await pickDir([dir])).code,'fixture');
  assert.equal(q.get('allow_folder_selection'),'true');assert.equal(q.has('mimetypes'),false);
  assert.equal(q.get('file_ids'),dir);assert.equal(q.get('scope'),'https://www.googleapis.com/auth/drive.file');
  await assert.rejects(pickDir([id]));
  // 함께 보는 파일은 여럿을 한 번에 고른다. 보여 준 것 가운데 하나 이상이면 받고, 다른 것이 섞이면 거절한다.
  const many=(ids,list=[id,dir])=>receiveCode(cfg,async url=>{
    q=new URL(url).searchParams;
    const back=new URL(q.get('redirect_uri'));
    back.searchParams.set('state',q.get('state'));back.searchParams.set('code','fixture');
    for(const value of ids)back.searchParams.append('picked_file_ids',value);
    await fetch(back);
  },new AbortController().signal,4000,true,{id:list,account});
  for(const ids of [[id+','+dir],[id],[dir,id]])assert.equal((await many(ids)).code,'fixture');
  assert.equal(q.get('allow_multiple'),'true');assert.equal(q.get('file_ids'),id+','+dir);
  assert.equal(q.has('mimetypes'),false);assert.equal(q.has('allow_folder_selection'),false);
  assert.equal(q.get('scope'),'https://www.googleapis.com/auth/drive.file');
  for(const ids of [[],[''],[id+',anotherFile01']])await assert.rejects(many(ids));
  for(const list of [[],['짧음'],[id,id,id,id,id,id]])assert.throws(()=>many([id],list));
});

test('구글 선택용 승인은 관리자 로그인 상태를 바꾸지 않고 범위가 달라지면 거절한다',async t=>{
 const userData=scratch(t),configFile=path.join(userData,'test.json');
 const id='fixtureDocument01',account='files@school.example',email='admin@school.example';
 fs.writeFileSync(configFile,JSON.stringify({...config,
  sheets:{enabled:true,sharedFolderId:'fixtureFolder01',sharedDriveManager:account}}));
 const ac=new AbortController(),scope='https://www.googleapis.com/auth/drive.file';
 let permissions=scope,opens=0;
 const api=createLogin({userData,configFile,storage,openExternal:async url=>{
  const q=new URL(url).searchParams,back=new URL(q.get('redirect_uri'));
  back.searchParams.set('state',q.get('state'));
  back.searchParams.set('code',q.has('file_ids')?'choice':'login');
  if(q.has('file_ids')){opens++;back.searchParams.set('picked_file_ids',q.get('file_ids'))}
  await fetch(back);
 },request:async(_,q)=>q.code==='choice'?{access_token:'temporary',expires_in:900,scope:permissions}:
   {id_token:'fake',refresh_token:'restore'},
 validate:async()=>({...claims,email,exp:Math.floor(Date.now()/1000)+3600})});
 const user=await api.signIn(false,ac.signal);
 user.team={role:'admin'};
 const before=fs.readdirSync(userData).map(n=>fs.readFileSync(path.join(userData,n)));
 assert.deepEqual(await api.pickFile(user,ac.signal,id),{key:'temporary',account});
 assert.deepEqual(await api.pickFile(user,ac.signal,'fixtureFolder01',true),{key:'temporary',account});
 await assert.rejects(api.pickFile(user,ac.signal,'anotherFolder01',true));
 permissions+=' extra';
 await assert.rejects(api.pickFile(user,ac.signal,id));
 user.team.role='teacher';
 await assert.rejects(api.pickFile(user,ac.signal,id));
 assert.equal(opens,3);
 // 권한을 넘긴 관리자(설정에는 관리자, 계정과 서버의 역할은 교사)는 교사 자리에서 자기 계정으로 고른다. 공용 계정으로 열지 않는다.
 permissions=scope;user.role='teacher';
 assert.deepEqual(await api.pickFile(user,ac.signal,id),{key:'temporary',account:email});
 assert.equal(opens,4);
 // 함께 보는 파일 여럿도 같은 조건으로, 본인 계정으로만 고른다.
 assert.deepEqual(await api.pickFile(user,ac.signal,[id,'fixtureDocument02']),{key:'temporary',account:email});
 user.team.role='admin';await assert.rejects(api.pickFile(user,ac.signal,[id]));
 assert.equal(opens,5);user.role='admin';user.team.role='teacher';
 assert.deepEqual(fs.readdirSync(userData).map(n=>fs.readFileSync(path.join(userData,n))),before);
});
