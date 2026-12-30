'use strict';
// 데스크톱의 시스템 브라우저와 정식판의 본인 확인을 그대로 쓴다.
// 로그인 토큰은 메인 프로세스에서만 사용한다.
const {policy,authorize,receiveCode,verify}=require('../app/school-login.cjs');
const {schoolFile}=require('./school-setup.cjs');
function check(ok,reason){if(!ok)throw Error(reason)}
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
async function member(doc,client,expected,role,io){
 const cfg=policy(doc),s=cfg.server;
 const joining=role==='teacher'&&expected===null;
 const checkAdmin=role==='admin'&&expected===null;
 check(s&&cfg.clientId===client.id&&(joining||checkAdmin||cfg.members.get(expected)?.role===role),'identity');
 const {claims,tokens,nonce}=await (io.google||google)({...cfg,clientSecret:client.secret},io);
 if(joining){
  expected=claims.email?.toLowerCase();
  check(expected&&expected!==cfg.sharedDriveManager&&cfg.members.get(expected)?.role!=='admin','account');
  // 로컬 후보. 실제 사용 권한은 서버가 확정한 뒤에만 저장한다.
  cfg.members.set(expected,{role:'teacher'});
 }
 let user;
 try{user=authorize(cfg,claims)}catch{throw Error('account')}
 // 담당자 인계 후에는 설치 당시 명단의 역할 대신 로그인한 교직원의 현재 서버 권한을 대조한다.
 if(checkAdmin)expected=user.email;
 check(user.email===expected&&(checkAdmin||user.role===role)&&tokens.id_token&&nonce,'account');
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
 if(joining){
  const status=await require('./admission.cjs').admission(doc,login.access_token,'ask',[],io);
  check(status==='active',status==='pending'?'waiting':'blocked');
 }
 const rows=await request('rest/v1/wd_members?select=school_id,staff_role,active&user_id=eq.'+u.id,login.access_token);
 check(rows?.length===1&&rows[0].active===true&&rows[0].school_id===s.schoolId&&rows[0].staff_role===role,'pending');
 const people=await request('rest/v1/rpc/wd_people',login.access_token,{});
 check(Array.isArray(people)&&people.some(p=>p.mail?.toLowerCase()===expected&&p.member_id===u.id&&p.member_role===role),'pending');
 io.signal.throwIfAborted();
 // 진단용 인증은 이 작업의 메인 프로세스 안에서만 사용한다.
 if(io.diagnosis&&checkAdmin)return {user,session:{uid:u.id,access:login.access_token}};
 return {people,user,refresh:tokens.refresh_token};
}
function restricted(doc,recipient){
 const cfg=policy(doc);
 check(cfg.server&&cfg.members.get(recipient)?.role==='teacher','recipient');
 // 수신 교사와 관리자 외에는 명단을 배포하지 않는다. 로그인 후 서버가 허용하는 명단만 읽는다.
 return {...doc,members:doc.members.filter(m=>m.role==='admin'||m.email.toLowerCase()===recipient)};
}
const ttl=24*60*60*1000;
async function seal(doc,client,email,now=Date.now()){
 const {CompactEncrypt}=await import('jose');
 const {randomBytes}=require('node:crypto');
 const key=randomBytes(16);
 const minimal=restricted(doc,email);
 check(minimal.clientId===client.id,'identity');
 const data=Buffer.from(JSON.stringify({issued:now,doc:minimal,client:{id:client.id,secret:client.secret},email}));
 const text=await new CompactEncrypt(data).setProtectedHeader({alg:'dir',enc:'A128GCM',typ:'wd-join-1'}).encrypt(key);
 return {text,code:key.toString('hex').match(/.{4}/g).join('-')};
}
async function unseal(text,code,now=Date.now()){
 const {compactDecrypt}=await import('jose');
 let item;
 try{
  const hex=code.replace(/[\s-]/g,'');
  check(/^[a-f0-9]{32}$/i.test(hex)&&text.length<65536,'invite');
  const {protectedHeader,plaintext}=await compactDecrypt(text,Buffer.from(hex,'hex'),{
   keyManagementAlgorithms:['dir'],contentEncryptionAlgorithms:['A128GCM']});
  check(protectedHeader.typ==='wd-join-1','invite');
  item=JSON.parse(Buffer.from(plaintext).toString('utf8'));
  schoolFile(JSON.stringify(item.doc));
  const {email,doc,client}=item;
  check(doc.members.length===2&&restricted(doc,email)&&doc.clientId===client.id&&
   typeof client.secret==='string'&&/^[A-Za-z0-9._~-]{12,256}$/.test(client.secret),'invite');
 }catch{throw Error('invite')}
 check(Number.isSafeInteger(item.issued)&&item.issued<=now+60000&&now<item.issued+ttl,'expired');
 return item;
}
async function issue(input,client,email,io){
 const doc=JSON.parse(schoolFile(input).data);
 const {user}=await member(doc,client,null,'admin',io);
 const next=doc.members.find(m=>m.email.toLowerCase()===email);
 check(next&&next.role==='teacher'&&!email.includes('*')&&user.email!==email,'recipient');
 doc.members=[{email:user.email,role:'admin'},{email,role:'teacher'}];
 return seal(doc,client,email);
}
async function accept(item,io){
 const {doc,email,client,issued}=item;
 const {people,user,refresh}=await member(doc,client,email,'teacher',io);
 check(Date.now()<issued+ttl,'expired');
 const cfg=policy(doc);
 const admin=doc.members.find(m=>m.role==='admin').email.toLowerCase();
 check(people.some(p=>p.mail?.toLowerCase()===admin&&p.member_role==='admin'),'pending');
 const seen=new Set(cfg.members.keys());
 for(const p of people){
  const mail=p.mail?.toLowerCase();
  if(!seen.has(mail)&&mail?.endsWith('@'+cfg.domain)&&mail!==cfg.sharedDriveManager&&p.member_role==='teacher'){
   doc.members.push({email:mail,role:'teacher'});seen.add(mail);
  }
 }
 const data=schoolFile(JSON.stringify(doc)).data;
 const fresh=typeof refresh==='string'&&refresh.length>0?
   {school:cfg.school,clientId:cfg.clientId,id:user.id,refresh}:undefined;
 io.signal.throwIfAborted();
 return io.install(data,client,fresh);
}
async function enter({doc,client},io){
 const {people,user,refresh}=await member(doc,client,null,'teacher',io);
 const cfg=policy(doc);
 const admin=doc.members.find(m=>m.role==='admin').email.toLowerCase();
 check(people.some(p=>p.mail?.toLowerCase()===admin&&p.member_role==='admin'),'identity');
 const members=[{email:admin,role:'admin'}];
 for(const p of people){
  const email=p.mail?.toLowerCase();
  if(p.member_role==='teacher'&&email?.endsWith('@'+cfg.domain)&&email!==cfg.sharedDriveManager)
   members.push({email,role:'teacher'});
 }
 const data=schoolFile(JSON.stringify({...doc,members})).data;
 const fresh=typeof refresh==='string'&&refresh?{school:cfg.school,clientId:cfg.clientId,id:user.id,refresh}:undefined;
 io.signal.throwIfAborted();
 return io.install(data,client,fresh);
}
module.exports={enter,google,member,seal,unseal,issue,accept};
