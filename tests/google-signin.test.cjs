'use strict';
// 가짜 로그인 응답만 사용한다. 로컬 콜백 외에는 연결을 허용하지 않는다.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createLogin,explain,verify,policy,receiveCode}=require('../app/school-login.cjs');
const cfg={schoolId:'lab',clientId:'test.apps.googleusercontent.com',domain:'school.example',
  members:[{email:'test@school.example',role:'admin'}]};
const marker='private-data-never-display';
const claims={email:cfg.members[0].email,email_verified:true,hd:cfg.domain,sub:'lab-account',exp:Math.floor(Date.now()/1000)+3600};
const storage={isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x),decryptString:b=>b.toString()};
function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wd-callback-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const configFile=path.join(dir,'school-login.json');
  fs.writeFileSync(configFile,JSON.stringify(cfg));
  const mock={body:null,status:400};
  const loopback=global.fetch;
  t.mock.method(global,'fetch',async(url,options)=>{
    assert.equal(url,'https://oauth2.googleapis.com/token');
    assert.equal(options.redirect,'error');
    assert.ok(!options.body.has('client_secret'));
    return new Response(JSON.stringify(mock.body),{status:mock.status});
  });
  const api=createLogin({configFile,userData:dir,storage,
    openExternal:async url=>{
      const query=new URL(url).searchParams;
      assert.equal(query.get('scope'),'openid email');
      const back=new URL(query.get('redirect_uri'));
      assert.equal(back.hostname,'127.0.0.1');
      back.searchParams.set('state',query.get('state'));back.searchParams.set('code',marker);
      const res=await loopback(back);
      const s=await res.text();
      assert.match(s,/대시보드 창으로 돌아가/);assert.ok(!s.includes(marker));
    },validate:async()=>claims});
  mock.sign=(restore=false)=>api.signIn(restore,new AbortController().signal);
  mock.session=()=>fs.existsSync(path.join(dir,'school-session.bin'));
  return mock;
}
async function fails(promise,code){
  await assert.rejects(promise,e=>{
    const msg=explain(e);
    assert.equal(msg.slice(0,3),code);
    assert.ok(!msg.includes(marker)&&!msg.includes('@')&&!msg.includes('https:'));
    return true;
  });
}
test('브라우저 복귀 뒤 Google의 거절 사유는 고정 안내로만 표시하고 로그인 상태를 만들지 않는다',async t=>{
  const mock=setup(t);
  for(const [error,description,expected] of [
    ['invalid_request','client_secret is missing.','G02'],['invalid_client','client secret required','G02'],
    ['invalid_client','unknown client','G03'],['invalid_grant','expired','G04'],['invalid_request','unknown','G05'],
    ['admin_policy_enforced','blocked','S05'],['temporarily_unavailable','retry','P02'],['unknown','unknown','G05']
  ]){
    mock.body={error,error_description:description+' '+marker};
    await fails(mock.sign(),expected);
    assert.equal(mock.session(),false);
  }
  assert.ok(!explain(Error(marker)).includes(marker));
});
test('승인 결과 형식과 로그인 유지 실패를 구분하고 재시도한다',async t=>{
  const mock=setup(t);mock.status=200;
  mock.body=null;await fails(mock.sign(),'G05');
  mock.body={id_token:'fixture'};await fails(mock.sign(),'G08');
  assert.equal(mock.session(),false);
  mock.body.refresh_token='fixture';
  assert.equal((await mock.sign()).role,'admin');
  assert.ok(mock.session());
  mock.status=503;mock.body={};await fails(mock.sign(true),'P02');
  assert.ok(mock.session());
  mock.status=400;mock.body={error:'invalid_grant'};await fails(mock.sign(true),'G04');
  assert.equal(mock.session(),false);
});
test('조직 정보 없음, 만료, 서명 확인 연결 실패도 로그인 허용 없이 구분한다',async()=>{
  const {SignJWT,generateKeyPair}=await import('jose');
  const {publicKey,privateKey}=await generateKeyPair('RS256');
  const sign=data=>new SignJWT({...claims,iss:'https://accounts.google.com',aud:cfg.clientId,...data})
    .setIssuedAt().setProtectedHeader({alg:'RS256'}).sign(privateKey);
  const check=(t,key=publicKey)=>verify(cfg,t,null,key);
  await fails(check(await sign({hd:undefined})),'S03');
  await fails(check(await sign({exp:1})),'P05');
  await fails(check(await sign({aud:'wrong'})),'G07');
  await fails(check(await sign({}),async()=>{throw Object.assign(Error(marker),{code:'ERR_JWKS_TIMEOUT'})}),'P04');
  await fails(check(undefined),'G06');
});
test('브라우저에서 권한이 거절되면 조직 정책과 기타 오류를 구분한다',async()=>{
  for(const [error,code] of [['admin_policy_enforced','S05'],['other','G01']]){
    await fails(receiveCode(policy(cfg),async src=>{
      const q=new URL(src).searchParams;
      const redirect=new URL(q.get('redirect_uri'));
      assert.equal(redirect.hostname,'127.0.0.1');
      redirect.searchParams.set('state',q.get('state'));redirect.searchParams.set('error',error);
      await fetch(redirect);
    },new AbortController().signal,3000),code);
  }
});
test('저장된 로그인을 되살릴 때 학교 망의 엉뚱한 응답과 잠깐의 거절은 끊긴 것으로 보고 로그인을 지우지 않는다',async t=>{
  const {temporary}=require('../app/school-login.cjs');
  const mock=setup(t);
  mock.status=200;mock.body={id_token:'x',refresh_token:'fixture-refresh'};
  await mock.sign();
  assert.equal(mock.session(),true);
  // 접속 안내 화면처럼 구글이 아닌 것이 답한 경우: 처음 로그인이면 G05, 되살릴 때는 다시 시도할 일이다.
  mock.body='<html>fixture portal</html>';
  await assert.rejects(mock.sign(true),e=>temporary(e));
  assert.equal(mock.session(),true);
  await fails(mock.sign(false),'G05');
  for(const status of [429,500,503]){
    mock.status=status;mock.body={error:'x'};
    await assert.rejects(mock.sign(true),e=>temporary(e));
    assert.equal(mock.session(),true);
  }
  // 구글이 승인을 거둔 것은 전처럼 바로 지운다.
  mock.status=400;mock.body={error:'invalid_grant'};
  await fails(mock.sign(true),'G04');
  assert.equal(mock.session(),false);
});
