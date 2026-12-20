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
  for (const members of [[{email:'te***r@school.example',role:'teacher'}], [...config.members,...config.members],
    [{email:address,role:'other'}]]) assert.throws(()=>policy({...config,members}));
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
