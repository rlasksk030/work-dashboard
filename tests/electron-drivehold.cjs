'use strict';
// 학교 서버나 구글에 잠깐 닿지 못한 것을 ‘연결이 풀린 것’으로 다루지 않는지 실제 본체(main.cjs)로 확인한다.
// 임시 프로필, 가상 계정과 응답만 쓰고 외부 통신은 막는다.
const {app,BrowserWindow}=require('electron');
require('./ipc-guard.cjs')([]);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-drivehold-'));
app.setPath('userData',root);app.setPath('sessionData',root);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const email='first@school.example',scope='openid email https://www.googleapis.com/auth/drive.file';
const configFile=path.join(root,'school-login.json');
fs.writeFileSync(configFile,JSON.stringify({schoolId:'demo',clientId:'test.apps.googleusercontent.com',domain:'school.example',
 sheets:{enabled:true},members:[{email,role:'teacher'},{email:'lead@school.example',role:'admin'}],
 server:{project:'a'.repeat(20),schoolId:'11111111-1111-4111-8111-111111111111',key:'sb_publishable_'+'x'.repeat(24)}}));
// 가상 학교 서버: up(정상) · offline(닿지 않음) · denied(명단에 없음)
let server='up';
const ask=async()=>{if(server!=='up')throw Error(server);return 'teacher'};
require('../app/school-team.cjs').schoolTeam=async()=>({role:'teacher',close(){},watch(){},approved:()=>new Set([email]),
 verify:ask,refreshPeople:ask,renew:ask,manage:ask,
 dispatch:async()=>server==='up'?{data:{role:'teacher',people:[],requests:[],events:[],answers:[]},drafts:[]}:{offline:true,drafts:[]}});
const real=global.fetch;
let refuse=0;const keys=[];
global.fetch=async(url,opts)=>{
 const u=new URL(url);
 if(u.hostname==='127.0.0.1')return real(url,opts);
 if(u.hostname!=='www.googleapis.com')throw Error('blocked');
 keys.push(opts.headers.Authorization);
 if(refuse){refuse--;return new Response('{}',{status:401,headers:{'content-type':'application/json'}})}
 return new Response(JSON.stringify({files:[]}),{headers:{'content-type':'application/json'}});
};
const lib=require('../app/school-login.cjs'),create=lib.createLogin,store=lib.privateFile;
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
lib.privateFile=f=>store(f,storage);
let issued=0;
lib.createLogin=options=>create({...options,storage,openExternal:async url=>{
 const q=new URL(url).searchParams;await real(q.get('redirect_uri')+'?state='+q.get('state')+'&code=fixture');
},request:async()=>({id_token:'fixture',access_token:'key'+(++issued),refresh_token:'fixture',expires_in:3600,scope}),
 validate:async()=>({email,sub:'first',hd:'school.example',email_verified:true,exp:Math.floor(Date.now()/1000)+3600})});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const auth=lib.createLogin({configFile,userData:root}),signal=new AbortController().signal;
 await auth.fileToken(await auth.signIn(false,signal),true,signal);
 require('../app/main.cjs');
 let w;
 const js=s=>w.webContents.executeJavaScript(s);
 for(let i=0;i<150;i++){
  await wait(80);w=BrowserWindow.getAllWindows().at(-1);
  if(w&&!w.webContents.isLoading()&&await js('window.dashApp?.account.mode==="school"').catch(()=>false))break;
 }
 const call=(op,x)=>js('window.dashApp.sheets('+JSON.stringify(op)+','+JSON.stringify(x||{})+')');
 const status=async()=>{const s=await call('status');return s.error||[s.connected,!!s.waiting]};
 // 화면은 connect와 account를 받을 때만 ‘연결이 풀렸다’며 열어 둔 시트를 닫는다. network는 연결을 그대로 둔다.
 const used=async()=>(await call('list')).error||'ok';
 assert.deepEqual(await status(),[true,false],'저장된 로그인과 드라이브 연결로 시작');
 assert.equal(await used(),'ok');
 server='offline';
 assert.equal(await used(),'network','학교 서버에 잠깐 닿지 않아도 연결은 그대로');
 assert.deepEqual(await status(),[false,true],'다시 연결하라고 하지 않고 기다린다');
 server='up';
 assert.deepEqual(await status(),[true,false],'다시 닿으면 저절로 이어짐');
 console.log('PASS 학교 서버가 잠깐 안 될 때 드라이브 연결 유지, 다시 닿으면 이어짐');
 // 한 시간짜리 사용권이 먼저 끝났으면 새로 받아 이어 간다.
 refuse=1;const from=keys.length;
 assert.equal(await used(),'ok');
 assert.notEqual(keys[from],keys[from+1],'새 사용권으로 다시 보냄');
 console.log('PASS 사용권이 먼저 끝나도 새로 받아 이어 감');
 // PC가 두 시간 잠들었다 깬 직후
 const now=Date.now;Date.now=()=>now()+2*3600000;
 assert.equal(await used(),'ok','깨자마자 써도 연결이 풀리지 않음');
 console.log('PASS 잠들었다 깬 직후에도 드라이브 연결 유지');
 // 학교 명단이 거절하면 전과 같이 막는다.
 server='denied';
 assert.equal(await used(),'account');assert.equal(await status(),'account');
 console.log('PASS 명단이 거절하면 그대로 막음');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
