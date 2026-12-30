'use strict';
const fs = require('node:fs');
const path = require('node:path');

const {policy} = require('../app/school-login.cjs');
const limit = 256 * 1024;
function check(ok){if(!ok)throw Error('format')}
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

// 기존 학교나 기존 로그인을 바꾸지 않는 첫 설치만 담당한다.
const {privateFile}=require('../app/school-login.cjs');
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
function profile({home,globalFile,legacyHome,storage}){
 const settings=path.join(home,'school-setup.bin'),registration=path.join(home,'desktop-registration.bin');
 const oldHomes=[...new Set([home,legacyHome].filter(Boolean))];
 function previous(){
  const paths=oldHomes.map(h=>path.join(h,'school-profile','school-login.json')).filter(present);
  if(paths.length>1)throw Error('conflict');
  return paths[0];
 }
 function state(){
  if(present(globalFile)||present(settings))return 'existing';
  if(previous())return 'previous';
  if(present(registration)||present(path.join(home,'school-session.bin')))return 'partial';
  return 'empty';
 }
 function oldSchool(){
  check(state()==='previous');
  const file=previous(),school=schoolFile(read(file));
  const cfg=policy(JSON.parse(school.data));
  // 같은 Windows 사용자의 동일 학교 데스크톱 등록만 이관한다. 세션 파일은 읽지 않는다.
  const reg=path.join(path.dirname(path.dirname(file)),'desktop-registration.bin');
  let c;
  try{c=privateFile(reg,storage).read()}catch{}
  const client=c&&c.school===cfg.school&&c.clientId===cfg.clientId?
    credential({id:c.clientId,secret:c.clientSecret}):null;
  return {school,client};
 }
 function local(){
  const saved=present(globalFile)?read(globalFile):JSON.stringify(privateFile(settings,storage).read()?.doc);
  return schoolFile(saved);
 }
 function registered(){
  try{
   const c=privateFile(registration,storage).read();
   const cfg=policy(JSON.parse(local().data));
   if(c?.school===cfg.school&&c.clientId===cfg.clientId)return credential({id:c.clientId,secret:c.clientSecret});
  }catch{}
  return null;
 }
 function install(text,client,legacy=false,fresh){
  check(state()===(legacy?'previous':'empty'));
  const doc=JSON.parse(schoolFile(text).data),cfg=policy(doc);
  if(legacy)check(oldSchool().school.data===JSON.stringify(doc,null,2));
  credential(client);
  check(cfg.clientId===client.id && storage.isEncryptionAvailable());
  const reg={school:cfg.school,clientId:cfg.clientId,clientSecret:client.secret};
  const setup={doc,previous:null,used:legacy||!!fresh,at:Date.now()};
  const pack=obj=>storage.encryptString(JSON.stringify(obj));
  const bytes=pack(setup),secure=pack(reg);
  const session=path.join(home,'school-session.bin');
  if(fresh)check(!legacy&&fresh.school===cfg.school&&fresh.clientId===cfg.clientId&&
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
   if(present(registration)){
    const now=privateFile(registration,storage).read();
    check(legacy&&now.school===reg.school&&now.clientId===reg.clientId&&now.clientSecret===reg.clientSecret);
   }else{writeNew(registration,secure);added=true}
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
 // 서버에서 승인한 교직원만 더한다. 학교, 로그인, 이전 명단, 관리자 역할은 바꾸지 않는다.
 function includeStaff(source,people){
  check(Array.isArray(people)&&local().data===source);
  const doc=JSON.parse(source),cfg=policy(doc);
  check(cfg.server);
  for(const p of people){
   const email=p.mail?.toLowerCase();
   if(p.member_role==='teacher'&&email?.endsWith('@'+cfg.domain)&&!cfg.members.has(email)&&email!==cfg.sharedDriveManager){
    cfg.members.set(email,{role:'teacher'});
    doc.members.push({email,role:'teacher'});
   }
  }
  const next=schoolFile(JSON.stringify(doc)).data;
  if(next===source)return source;
  if(present(globalFile))return null;
  const store=privateFile(settings,storage),saved=store.read();
  check(saved&&schoolFile(JSON.stringify(saved.doc)).data===source);
  store.write({...saved,doc,previous:saved.doc,at:Date.now()});
  check(local().data===next);
  return next;
 }
 return {state,install,oldSchool,local,registered,includeStaff};
}
module.exports={schoolFile,profile,desktop,read,present};
