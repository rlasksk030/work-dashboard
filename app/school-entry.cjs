'use strict';
// 설치 마법사 0.7.3에서 준비한 교직원 PC 전용. 브라우저나 IPC 입력으로 학교 서버와 앱 등록 정보를 받지 않는다.
const fs=require('node:fs'),path=require('node:path');
const {policy,privateFile,authorize,receiveCode,verify}=require('./school-login.cjs');
const check=(ok,why='format')=>{if(!ok)throw Error(why)};
const limit=256*1024;
function fields(o, allowed){
  check(o && typeof o==='object' && !Array.isArray(o) &&
    Object.keys(o).every(k=>allowed.includes(k)));
}
function schoolFile(text){
  check(Buffer.byteLength(text)<=limit);
  const doc=JSON.parse(text.replace(/^\uFEFF/,''));
  fields(doc,['name','schoolId','domain','clientId','members','sheets','neis','server']);
  check(typeof doc.name==='string' && doc.name.trim() && doc.name.length<=60 &&
    !/[\p{C}<>]/u.test(doc.name));
  if(doc.sheets!==undefined){
    fields(doc.sheets,['enabled','sharedFolderId','sharedDriveManager']);
    check(doc.sheets.enabled===true);
  }
  if(doc.server!==undefined)fields(doc.server,['project','schoolId','key']);
  if(doc.neis!==undefined)fields(doc.neis,['office','code']);
  const cfg=policy(doc);
  check(typeof doc.domain==='string' && doc.domain.length<=253 &&
    doc.domain.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s)));
  check(doc.clientId.length<=255 && !/^(?:gmail|googlemail)\.com$/.test(cfg.domain));
  for(const m of doc.members)fields(m,['email','role']);
  const addr=[...cfg.members.keys(),...(cfg.sharedDriveManager?[cfg.sharedDriveManager]:[])];
  check(addr.every(s=>s.length<=254 && /^[a-z0-9._%+\-]+@/i.test(s)));
  const admins=doc.members.filter(m=>m.role==='admin');
  check(admins.length===1);
  const review=[
    doc.name+' · '+cfg.domain,'최초 관리자 '+admins[0].email,
    '로그인 명단 '+cfg.members.size+'명','Google 앱 '+cfg.clientId,
    '학교 드라이브 '+(cfg.sheets?'사용':'사용 안 함'),
    '공동 업무 서버 '+(cfg.server?cfg.server.project+'.supabase.co':'사용 안 함'),
    '나이스 학사일정 '+(cfg.neis?'사용':'사용 안 함')
  ].join('\n');
  return {review, data:JSON.stringify(doc,null,2)};
}

function read(file,bytes=limit){
 const s=fs.lstatSync(file);
 check(s.isFile()&&s.size>0&&s.size<=bytes&&path.extname(file).toLowerCase()==='.json');
 return fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
}
function desktop(file){
 const raw=JSON.parse(read(file,32768));
 check(raw&&Object.keys(raw).length===1&&raw.installed);
 return credential({id:raw.installed.client_id,secret:raw.installed.client_secret});
}
function credential(c){
 check(typeof c?.id==='string'&&/^[\w-]{1,200}\.apps\.googleusercontent\.com$/.test(c.id));
 check(typeof c.secret==='string'&&/^[A-Za-z0-9._~-]{12,256}$/.test(c.secret));
 return {id:c.id,secret:c.secret};
}
function present(p){
 try{fs.lstatSync(p);return true}catch(e){if(e.code==='ENOENT')return false;throw e}
}

function installFirst(home,globalFile,storage,text,client,fresh){
 const settings=path.join(home,'school-setup.bin'),registration=path.join(home,'desktop-registration.bin');
 check(!present(globalFile)&&!present(settings)&&!present(registration)&&!present(path.join(home,'school-session.bin')),'changed');
  const doc=JSON.parse(schoolFile(text).data),cfg=policy(doc);
  credential(client);
  check(cfg.clientId===client.id && storage.isEncryptionAvailable());
  const reg={school:cfg.school,clientId:cfg.clientId,clientSecret:client.secret};
  const setup={doc,previous:null,used:!!fresh,at:Date.now()};
  const pack=obj=>storage.encryptString(JSON.stringify(obj));
  const bytes=pack(setup),secure=pack(reg);
  const session=path.join(home,'school-session.bin');
  if(fresh)check(fresh.school===cfg.school&&fresh.clientId===cfg.clientId&&
   typeof fresh.id==='string'&&fresh.id&&typeof fresh.refresh==='string'&&fresh.refresh);
  const key=fresh?pack({school:cfg.school,clientId:cfg.clientId,id:fresh.id,refresh:fresh.refresh}):null;
  let added=false,applied=false,signed=false;
  function writeNew(p,b){
   const fd=fs.openSync(p,'wx',0o600);
   try{fs.writeFileSync(fd,b);fs.fsyncSync(fd)}
   catch(e){fs.closeSync(fd);fs.unlinkSync(p);throw e}
   fs.closeSync(fd);
  }
  try{
   writeNew(registration,secure);added=true;
   check(!present(globalFile));
   writeNew(settings,bytes);applied=true;
   const current=privateFile(settings,storage).read();
   check(!present(globalFile)&&JSON.stringify(current)===JSON.stringify(setup)&&
    privateFile(registration,storage).read().clientSecret===reg.clientSecret);
   if(key){
    writeNew(session,key);signed=true;
    check(privateFile(session,storage).read().id===fresh.id&&!present(globalFile));
   }
   return 'installed';
  }catch(e){
   if(signed&&fs.readFileSync(session).equals(key))fs.unlinkSync(session);
   if(applied&&fs.readFileSync(settings).equals(bytes))fs.unlinkSync(settings);
   if(added&&fs.readFileSync(registration).equals(secure))fs.unlinkSync(registration);
   throw e;
  }
 }
function preparation(data,client){
 const doc=JSON.parse(schoolFile(data).data);
 check(doc.server&&client.id===doc.clientId&&typeof client.secret==='string'&&/^[A-Za-z0-9._~-]{12,256}$/.test(client.secret));
 doc.members=doc.members.filter(m=>m.role==='admin');
 return {doc,client:{id:client.id,secret:client.secret}};
}
async function google(cfg,io,files=false){
 const flow=await receiveCode(cfg,io.open,io.signal,180000,files);
 const body=new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.clientSecret,
   grant_type:'authorization_code',code:flow.code,code_verifier:flow.verifier,redirect_uri:flow.redirect});
 const r=await (io.send||fetch)('https://oauth2.googleapis.com/token',{method:'POST',body,redirect:'error',
   signal:AbortSignal.any([io.signal,AbortSignal.timeout(18000)])});
 check(r.ok,'account');
 const tokens=await r.json();
 const claims=await verify(cfg,tokens.id_token,flow.nonce);
 check(claims.exp*1000>Date.now()+60000,'account');
 return {tokens,claims,nonce:flow.rawNonce};
}

async function enter({doc,client},io){
 const cfg=policy(doc),s=cfg.server;
 check(s&&client.id===cfg.clientId);
 const {claims,tokens,nonce}=await (io.google||google)({...cfg,clientSecret:client.secret,loginHint:io.verified?.email},io);
 const expected=claims.email?.toLowerCase();
 if(io.verified)check(expected===io.verified.email&&claims.sub===io.verified.sub,'account');
 check(expected&&expected!==cfg.sharedDriveManager&&!cfg.members.has(expected),'account');
 cfg.members.set(expected,{role:'teacher'});
 const user=authorize(cfg,claims);
 check(user.role==='teacher'&&tokens.id_token&&nonce,'account');
 async function request(p,access,body){
  const r=await (io.send||fetch)('https://'+s.project+'.supabase.co/'+p,{
   method:body?'POST':'GET',redirect:'error',signal:AbortSignal.any([io.signal,AbortSignal.timeout(18000)]),
   headers:{apikey:s.key,...(access?{Authorization:'Bearer '+access}:{}),'Content-Type':'application/json'},
   ...(body?{body:JSON.stringify(body)}:{})});
  check(r.ok,'server');
  return r.json();
 }
 const login=await request('auth/v1/token?grant_type=id_token',null,{provider:'google',id_token:tokens.id_token,nonce});
 const u=login?.user;
 check(/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(u?.id)&&!u.is_anonymous&&u.email?.toLowerCase()===expected&&
   u.app_metadata?.provider==='google'&&u.identities?.some(x=>x.provider==='google'&&x.identity_data?.sub===claims.sub)&&
   login.access_token,'server');

 const status=await request('rest/v1/rpc/wd_admit',login.access_token,{sid:s.schoolId,op:'ask',items:[],drive:null});
 check(status==='active',status==='pending'?'waiting':'blocked');
 const role='teacher';
 const rows=await request('rest/v1/wd_members?select=school_id,staff_role,active&user_id=eq.'+u.id,login.access_token);
 check(rows?.length===1&&rows[0].active===true&&rows[0].school_id===s.schoolId&&rows[0].staff_role===role,'pending');
 const people=await request('rest/v1/rpc/wd_people',login.access_token,{});
 check(Array.isArray(people)&&people.some(p=>p.mail?.toLowerCase()===expected&&p.member_id===u.id&&p.member_role===role),'pending');
 io.signal.throwIfAborted();

 const refresh=tokens.refresh_token;
 const previous=doc.members.find(m=>m.role==='admin').email.toLowerCase();
 // wd_people은 같은 학교에서 현재 활성 상태인 계정만 준다. 관리자가 바뀌어도 본인은 교사여야 한다.
 const active=people.filter(p=>['admin','teacher'].includes(p.member_role)&&typeof p.mail==='string'&&
  p.mail.toLowerCase().endsWith('@'+cfg.domain)&&p.mail.toLowerCase()!==cfg.sharedDriveManager);
 const admins=active.filter(p=>p.member_role==='admin').map(p=>p.mail.toLowerCase()).sort();
 const admin=admins.includes(previous)?previous:admins[0];
 check(admin&&admin!==expected,'identity');
 if(admin!==previous)check(await io.confirm(doc.name,s.project,admin,true),'cancel');
 // 설정에는 최초 관리자 한 명만 기록한다. 추가 관리자의 실제 권한은 학교 서버가 결정한다.
 const members=[{email:admin,role:'admin'}];
 for(const p of active){
  const email=p.mail.toLowerCase();
  if(email!==admin)members.push({email,role:'teacher'});
 }
 const data=schoolFile(JSON.stringify({...doc,members})).data;
 const fresh=typeof refresh==='string'&&refresh?{school:cfg.school,clientId:cfg.clientId,id:user.id,refresh}:undefined;
 io.signal.throwIfAborted();
 return io.install(data,client,fresh);
}

function entry(home,globalFile,storage){
 const file=path.join(home,'wizard-enrollment.bin');
 function prepared(){
  const saved=privateFile(file,storage).read();
  if(saved)return preparation(JSON.stringify(saved.doc),credential(saved.client));
  const folder=path.join(path.dirname(globalFile),'Enrollment');
  if(!present(path.join(folder,'school.json')))return null;
  return preparation(read(path.join(folder,'school.json')),desktop(path.join(folder,'desktop.json')));
 }
 async function join(io){
  const original=prepared();
  let chosen=original;
  if(!original){
   check(io.lookup,'missing');
   const remote=await io.lookup(io);
   chosen=preparation(JSON.stringify(remote.doc),credential(remote.client));
   check(remote.email&&remote.sub&&remote.email.endsWith('@'+chosen.doc.domain),'account');
   io={...io,verified:{email:remote.email,sub:remote.sub}};
  }
  const {doc}=chosen;
  check(await io.confirm(doc.name,doc.server.project,io.verified&&doc.members[0].email),'cancel');
  const unchanged=()=>{io.signal.throwIfAborted();check(io.active()&&JSON.stringify(prepared())===JSON.stringify(original),'changed')};
  unchanged();
  return enter(chosen,{...io,install:(text,client,fresh)=>{
   unchanged();
   return installFirst(home,globalFile,storage,text,client,fresh);
  }});
 }
 return {join};
}
module.exports={entry,preparation};
