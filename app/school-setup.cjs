'use strict';
// 학교의 Windows 관리자가 읽기·쓰기 권한을 준비한 공용 폴더에서만 첫 설치를 한다.
// 렌더러에서 파일 경로, 계정, 설정 본문을 받지 않는다.
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {policy} = require('./school-login.cjs');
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
async function available(dir){
  try{
    const st=await fs.lstat(dir);
    if(!st.isDirectory() || st.isSymbolicLink())return 'folder';
  }catch(e){return e.code==='ENOENT'?'missing':'folder'}
  try{await fs.lstat(path.join(dir,'school-login.json'));return 'exists'}
  catch(e){return e.code==='ENOENT'?'ready':'folder'}
}
async function installSchool(dir, pick, confirm, active){
  if(!active())return 'blocked';
  const initial=await available(dir);
  if(initial!=='ready')return initial;
  const file=await pick();
  if(!file || !active())return 'cancel';
  let settings;
  try{
    const st=await fs.lstat(file);
    check(st.isFile() && !st.isSymbolicLink() && st.size<=limit && /\.json$/i.test(file));
    settings=schoolFile(await fs.readFile(file,'utf8'));
  }catch{return 'format'}
  if(!active() || !await confirm(settings.review) || !active())return 'cancel';
  const state=await available(dir);
  if(state!=='ready')return state;
  const temp=path.join(dir,'.work-dashboard-'+randomUUID()+'.tmp');
  let staged=false;
  try {
    if(!active())return 'blocked';
    const h=await fs.open(temp,'wx',0o600);
    staged=true;
    try {await h.writeFile(settings.data);await h.sync()}finally{await h.close()}
    if(!active())return 'blocked';
    // 링크는 완전히 쓴 파일만 공개하며 기존 파일이 먼저 생기면 덮어쓰지 않는다.
    await fs.link(temp,path.join(dir,'school-login.json'));
    return 'installed';
  } catch(e){return e.code==='EEXIST'?'exists':'folder'}
  finally{if(staged)await fs.unlink(temp).catch(()=>{})}
}
module.exports={installSchool,available,schoolFile};
