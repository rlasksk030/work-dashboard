'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { schoolFile } = require('../wizard/school-setup.cjs');

const basic = {
  name:'연습 학교', domain:'school.example', schoolId:'example',
  clientId:'example.apps.googleusercontent.com',
  members:[{email:'first@school.example',role:'admin'},{email:'other@school.example',role:'teacher'}]
};
const full = {...basic,
  sheets:{enabled:true,sharedDriveManager:'drive@school.example',sharedFolderId:'exampleFolder'},
  server:{project:'a'.repeat(20),schoolId:'11111111-1111-4111-8111-111111111111',key:'sb_publishable_'+'x'.repeat(20)},
  neis:{office:'A11',code:'1111111'}
};


test('학교 설정은 기본 파일과 선택 기능을 읽고 확인창에 명단과 키를 노출하지 않음',()=>{
  for(const cfg of [basic,full]){
    const {review,data}=schoolFile('\uFEFF'+JSON.stringify(cfg));
    assert.deepEqual(JSON.parse(data),cfg);
    assert.match(review,/연습 학교/);assert.match(review,/first@school.example/);
    assert.doesNotMatch(review,/other@|publishable/);
  }
});
test('등록 파일·비밀값·학교 밖 계정·잘못된 역할·학교 공용 계정을 구분',()=>{
  const members=basic.members;
  for(const cfg of [
    {installed:{}},{...basic,clientSecret:'example'},{...basic,name:'학교\n교사'},
    {...full,server:{...full.server,key:'not-public'}},{...full,neis:{...full.neis,key:'example'}},
    {...basic,members:[members[1]]},{...basic,members:[members[0],members[0]]},
    {...basic,members:[members[0],{...members[1],role:'admin'}]},
    {...basic,members:[{...members[0],password:'example'}]},
    {...basic,members:[{...members[0],email:'first@other.example'}]},
    {...basic,domain:'gmail.com',members:[{...members[0],email:'first@gmail.com'}]},
    {...full,sheets:{...full.sheets,sharedDriveManager:members[0].email}}
  ])assert.throws(()=>schoolFile(JSON.stringify(cfg)));
  assert.throws(()=>schoolFile(' '.repeat(256*1024)+JSON.stringify(basic)));
});

const {profile,desktop}=require('../wizard/school-setup.cjs');
const {createLogin}=require('../app/school-login.cjs');
const {release,compare,ensure}=require('../wizard/release.cjs');
const {createHash}=require('node:crypto');
const f=require('node:fs');
function fixture(t){
 const home=f.mkdtempSync(path.join(os.tmpdir(),'wd-school-'));
 t.after(()=>f.rmSync(home,{recursive:true,force:true}));
 const globalFile=path.join(home,'ProgramData','school-login.json'),legacyHome=path.join(home,'old');
 const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>Buffer.from(b).reverse().toString()};
 const io={home,globalFile,legacyHome,storage};
 const login=createLogin({configFile:globalFile,userData:home,storage});
 const config=profile(io);
 const client={id:basic.clientId,secret:'test-registration-value'};
 return {home,io,config,client,login,legacyHome};
}
test('정식판이 처음 설치된 학교를 다시 읽고 새 버전에서도 재등록 없이 사용',t=>{
 const {home,io,config,client,login}=fixture(t);
 assert.equal(config.state(),'empty');
 assert.equal(config.install(JSON.stringify(full),client),'installed');
 assert.equal(config.state(),'existing');
 assert.deepEqual(login.setup.current().doc,full);
 assert.equal(createLogin({configFile:io.globalFile,userData:home,storage:io.storage}).readConfig().server.project,full.server.project);
 assert.equal(f.existsSync(io.globalFile),false);
 assert.deepEqual(f.readdirSync(home).sort(),['desktop-registration.bin','school-setup.bin']);
 assert.throws(()=>config.install(JSON.stringify(basic),client));
 assert.deepEqual(login.setup.current().doc,full);
});
test('전체 PC 설정, 손상된 설정, 로그인 기록, 보호 실패, 다른 등록 파일은 덮어쓰지 않음',t=>{
 for(const key of ['file','settings','other','login','storage','client']){
  const {home,io,config,client}=fixture(t);
  if(key==='file'){f.mkdirSync(path.dirname(io.globalFile));f.writeFileSync(io.globalFile,'broken')}
  if(key==='settings')f.writeFileSync(path.join(home,'school-setup.bin'),'old');
  if(key==='other')f.writeFileSync(path.join(home,'desktop-registration.bin'),'old');
  if(key==='login')f.writeFileSync(path.join(home,'school-session.bin'),'old');
  if(key==='storage')io.storage.isEncryptionAvailable=()=>false;
  if(key==='client')client.id='different.apps.googleusercontent.com';
  const before=f.readdirSync(home);
  assert.throws(()=>config.install(JSON.stringify(basic),client));
  assert.deepEqual(f.readdirSync(home),before);
 }
});
test('설정 검증 중 실패하면 새로 만든 두 파일만 회수하고 다시 시도 가능',t=>{
 const {home,io,config,client}=fixture(t);
 const read=io.storage.decryptString;io.storage.decryptString=()=>{throw Error('failed')};
 assert.throws(()=>config.install(JSON.stringify(basic),client));
 assert.deepEqual(f.readdirSync(home),[]);
 io.storage.decryptString=read;
 assert.equal(config.install(JSON.stringify(basic),client),'installed');
});
test('옛 마법사에서 학교 설정과 데스크톱 등록만 가져오며 이전 세션과 본문은 유지',t=>{
 const {home,io,config,client,login,legacyHome}=fixture(t);
 const folder=path.join(legacyHome,'school-profile'),p=path.join(folder,'school-login.json');
 f.mkdirSync(folder,{recursive:true});f.writeFileSync(p,JSON.stringify(full));
 const reg={school:require('../app/school-login.cjs').policy(full).school,clientId:client.id,clientSecret:client.secret};
 f.writeFileSync(path.join(legacyHome,'desktop-registration.bin'),io.storage.encryptString(JSON.stringify(reg)));
 f.writeFileSync(path.join(legacyHome,'school-session.bin'),'test-only');
 assert.equal(config.state(),'previous');
 const old=config.oldSchool();
 assert.deepEqual(old.client,client);
 assert.throws(()=>config.install(JSON.stringify(basic),client,true));
 assert.equal(config.install(old.school.data,old.client,true),'installed');
 assert.deepEqual(login.setup.current().doc,full);
 assert.equal(login.setup.current().used,true);
 assert.equal(f.readFileSync(p,'utf8'),JSON.stringify(full));
 assert.equal(f.existsSync(path.join(home,'school-session.bin')),false);
});
test('교직원 PC 준비는 등록 원본 두 종류를 구분하고 다른 학교와 불일치하면 멈춤',t=>{
 const {home,client}=fixture(t),file=path.join(home,'google.json');
 const credential={client_id:client.id,client_secret:client.secret};
 for(const doc of [basic,{web:credential},{installed:credential,web:credential},{installed:{...credential,client_secret:'***'}}]){
  f.writeFileSync(file,JSON.stringify(doc));assert.throws(()=>desktop(file));
 }
 f.writeFileSync(file,JSON.stringify({installed:credential}));assert.deepEqual(desktop(file),client);
});
function batch(v='0.1.49'){
 const data=Buffer.from('fake NSIS for test');
 const name='work-dashboard-setup-'+v+'.exe';
 return {data,meta:{draft:false,prerelease:false,tag_name:'v'+v,assets:[{name,state:'uploaded',size:data.length,
  browser_download_url:'https://github.com/rlasksk030/work-dashboard/releases/download/v'+v+'/'+name,
  digest:'sha256:'+createHash('sha256').update(data).digest('hex')}]}};
}
test('최신 정식판의 파일명·태그·출처·용량·해시가 정확히 맞아야 사용',()=>{
 assert.equal(compare('0.1.100','0.1.99'),1);
 assert.equal(release(batch('0.2.1').meta).v,'0.2.1');
 assert.throws(()=>release(batch('0.1.46').meta));
 for(const mutate of [r=>r.draft=true,r=>r.prerelease=true,r=>r.tag_name='v0.1.49-beta',
   r=>r.assets.push(r.assets[0]),r=>r.assets[0].digest=null,r=>r.assets[0].size=1e10,
   r=>r.assets[0].browser_download_url='https://example.com/update.exe',r=>r.assets[0].name='another.exe']){
  const {meta}=batch();mutate(meta);assert.throws(()=>release(meta));
 }
});
function trial(t,mode){
 const {data,meta}=batch(),{home}=fixture(t);
 let before=mode==='new'?undefined:{file:'installed',v:mode==='newer'?'0.2.0':mode==='same'?'0.1.49':'0.1.47'};
 const control=new AbortController(),events=[];
 const send=async url=>{
  if(url.startsWith('https://api.github.com/'))return Response.json(meta);
  if(mode==='redirect')return Response.redirect('https://example.com/test');
  if(mode==='partial')return new Response(data.subarray(0,4));
  if(mode==='wrong')return new Response(Buffer.alloc(data.length));
  if(mode==='abort')control.abort();
  if(mode==='changed')before={file:'another',v:'0.1.50'};
  return new Response(data);
 };
 return {events,home,go:()=>ensure({current:()=>before,signal:control.signal,send,temp:home,progress:(_,p)=>events.push(p),
   confirm:async()=>mode!=='cancel',execute:async file=>{
    assert.deepEqual(f.readFileSync(file),data);events.push('install');before={file:'installed',v:'0.1.49'};
   }})};
}
test('최초 설치와 업데이트는 검증된 파일만 실행하며 진행률을 표시하고 임시 파일을 정리',async t=>{
 for(const mode of ['new','old']){
  const x=trial(t,mode);assert.equal((await x.go()).v,'0.1.49');
  assert.ok(x.events.includes(100));assert.equal(x.events.filter(s=>s==='install').length,1);
  assert.deepEqual(f.readdirSync(x.home),[]);
 }
});
test('같은 버전과 더 높은 버전은 유지하고 재설치하지 않음',async t=>{
 for(const mode of ['newer','same']){
  const x=trial(t,mode);await x.go();assert.deepEqual(x.events,[]);
 }
});
test('승인 취소·중단·다른 주소·잘림·해시 불일치·설치 중 기존판 변경은 실행 금지',async t=>{
 for(const mode of ['cancel','abort','redirect','partial','wrong','changed']){
  const x=trial(t,mode);await assert.rejects(x.go());
  assert.equal(x.events.includes('install'),false);assert.deepEqual(f.readdirSync(x.home),[]);
 }
});
test('Windows 임시 파일 정리 실패가 검증된 설치 결과나 원래 오류를 덮지 않음',async t=>{
 const ok=trial(t,'new'),bad=trial(t,'wrong');
 const clean=t.mock.method(f.promises,'rm',async()=>{throw Object.assign(Error('locked'),{code:'EPERM'})});
 const warn=t.mock.method(console,'warn',()=>{});
 try{
  assert.equal((await ok.go()).v,'0.1.49');
  assert.equal(ok.events.filter(x=>x==='install').length,1);
  await assert.rejects(bad.go(),/^Error: integrity$/);
  assert.ok(!bad.events.includes('install'));
  assert.equal(clean.mock.callCount(),2);
  assert.equal(warn.mock.callCount(),2);
  for(const {arguments:[,opts]} of clean.mock.calls)assert.ok(opts.maxRetries*opts.retryDelay>=1000);
 }finally{clean.mock.restore();warn.mock.restore()}
});
