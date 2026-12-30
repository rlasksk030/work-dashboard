'use strict';
// 내 자료 맞추기에 쓰는 본인 계정 드라이브 권한을 가상 구글 응답으로 확인한다.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createLogin,messages}=require('../app/school-login.cjs');
const emails=['lead','teacher','other'].map(n=>n+'@school.example');
const scope='https://www.googleapis.com/auth/drive.file';
// 공용 계정이 있는 학교: 관리자는 시트에서 공용 계정을 쓰지만, 내 자료는 자기 계정으로 맞춘다.
const setup={schoolId:'test',domain:'school.example',clientId:'test.apps.googleusercontent.com',
 sheets:{enabled:true,sharedDriveManager:'shared@school.example',sharedFolderId:'sharedFolder10'},
 members:[{email:emails[0],role:'admin'},{email:emails[1],role:'teacher'}]};
function world(t,doc=setup){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'own-token-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const configFile=path.join(dir,'school-login.json');
 fs.writeFileSync(configFile,JSON.stringify(doc));
 const w={who:0,asked:[],grants:[],refuse:null,granted:'openid email '+scope,issued:0,dir};
 w.login=createLogin({configFile,userData:dir,storage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},
  openExternal:async url=>{const q=new URL(url).searchParams;w.asked.push(Object.fromEntries(q));
   await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=test')},
  request:async(_,params)=>{w.grants.push(params.grant_type);if(w.refuse)throw Error(messages[w.refuse]);
   return {id_token:'test',access_token:'key'+(++w.issued),expires_in:3600,refresh_token:params.grant_type==='authorization_code'?'fixture':undefined,scope:w.granted}},
  validate:async()=>({hd:'school.example',email:emails[w.who],email_verified:true,sub:'sub'+w.who,exp:Math.floor(Date.now()/1000)+3600})});
 return w;
}
const signal=new AbortController().signal;
test('허용은 한 번만 묻고, 로그인한 본인 계정으로 바로 이어진다. 관리자도 자기 계정을 쓴다',async t=>{
 for(const who of [0,1]){
  const w=world(t);w.who=who;
  const u=await w.login.signIn(false,signal);
  assert.equal(await w.login.ownToken(u,false,signal),null,'허용하기 전에는 구글 창을 띄우지 않는다');
  assert.equal(w.login.ownKept(u),false);
  assert.equal((await w.login.ownToken(u,true,signal)).key,'key2');
  const ask=w.asked.at(-1);
  assert.equal(ask.scope,'openid email '+scope,'이 프로그램이 만든 파일만 다루는 권한');
  assert.equal(ask.login_hint,emails[who]);assert.equal(ask.prompt,'consent','계정 고르기를 건너뛴다');assert.equal(ask.hd,'school.example');
  assert.equal(w.login.ownKept(u),true);
  const before=w.asked.length;
  assert.equal((await w.login.ownToken(u,false,signal)).key,'key3');
  assert.equal(w.asked.length,before,'다음부터는 창 없이 이어 쓴다');
  // 프로그램을 다시 켜도(새로 로그인해도) 연결은 남는다.
  assert.equal((await w.login.ownToken(await w.login.signIn(true,signal),false,signal)).key,'key5');
 }
});
test('다른 계정으로 허용했거나 파일 권한을 빼고 허용하면 받지 않는다',async t=>{
 const w=world(t);w.who=1;
 const u=await w.login.signIn(false,signal);
 w.who=0;await assert.rejects(w.login.ownToken(u,true,signal),{message:messages.denied});
 assert.equal(w.login.ownKept(u),false);
 w.who=1;w.granted='openid email';await assert.rejects(w.login.ownToken(u,true,signal),{message:messages.denied});
 assert.equal(w.login.ownKept(u),false);
});
test('구글이 연결을 더 받지 않으면 보관한 연결만 지우고, 잠깐 닿지 않은 것은 그대로 둔다',async t=>{
 const w=world(t);w.who=1;
 const u=await w.login.signIn(false,signal);
 await w.login.ownToken(u,true,signal);
 w.refuse='network';await assert.rejects(w.login.ownToken(u,false,signal),{message:messages.network});
 w.refuse='exchange';await assert.rejects(w.login.ownToken(u,false,signal),{message:messages.network});
 assert.equal(w.login.ownKept(u),true);
 w.refuse='grant';await assert.rejects(w.login.ownToken(u,false,signal),{message:messages.grant});
 assert.equal(w.login.ownKept(u),false);
 w.refuse=null;assert.equal(await w.login.ownToken(u,false,signal),null);
});
test('다른 사람이 같은 PC에 로그인하면 앞 사람의 연결을 쓰지 않고, 끄면 연결을 지운다',async t=>{
 const w=world(t);w.who=1;
 const u=await w.login.signIn(false,signal);
 await w.login.ownToken(u,true,signal);
 w.who=0;const lead=await w.login.signIn(false,signal);
 assert.equal(w.login.ownKept(lead),false);assert.equal(await w.login.ownToken(lead,false,signal),null);
 await assert.rejects(w.login.ownToken(u,false,signal),'로그인한 사람이 바뀌면 앞 사람 이름으로는 받지 못한다');
 w.who=1;const again=await w.login.signIn(false,signal);
 assert.equal(w.login.ownKept(again),true);
 w.login.ownForget();assert.equal(w.login.ownKept(again),false);
 assert.equal(fs.existsSync(path.join(w.dir,'own-drive-link.bin')),false);
});
test('학교 시트 기능을 쓰지 않는 학교에서도 내 자료는 맞출 수 있다',async t=>{
 const {sheets,...plain}=setup;
 const w=world(t,plain);w.who=1;
 const u=await w.login.signIn(false,signal);
 assert.equal((await w.login.ownToken(u,true,signal)).key,'key2');
});
