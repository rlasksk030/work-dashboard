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
  return installData(dir,settings.data,active);
}
async function installData(dir,data,active){
  const settings=schoolFile(data);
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

// Windows 관리자가 교직원 PC에서 사용자별 Google 등록까지 준비한다.
// 학교/데스크톱 파일의 경로와 등록값은 메인 프로세스 밖으로 전달하지 않는다.
async function bindTeacher(files,dir,login,confirm,active){
  if(!active()||await available(dir)!=='ready'||files?.length!==2)return 'blocked';
  const roster=files.find(f=>path.basename(f).toLowerCase()==='school-login.json');
  const desktop=files.find(f=>f!==roster);
  if(!roster||!desktop)return 'format';
  try{
    for(const f of files){
      const st=await fs.lstat(f);
      if(!st.isFile()||st.size>(f===roster?limit:32768)||!/\.json$/i.test(f))return 'format';
    }
    const settings=schoolFile(await fs.readFile(roster,'utf8'));
    const doc=JSON.parse(settings.data);
    const c=JSON.parse((await fs.readFile(desktop,'utf8')).replace(/^\uFEFF/,''));
    if(!doc.server||!doc.members.some(m=>m.role==='teacher')||
       Object.keys(c).length!==1||c.installed?.client_id!==doc.clientId||
       typeof c.installed.client_secret!=='string'||!/^[A-Za-z0-9._~-]{12,256}$/.test(c.installed.client_secret))return 'format';
    if(!active()||!await confirm(settings.review)||!active())return 'cancel';
    const undo=login.stageSchool(settings.data,{id:doc.clientId,secret:c.installed.client_secret});
    let result;
    try{result=await installData(dir,settings.data,active);return result}
    finally{if(result!=='installed')undo()}
  }catch{return 'format'}
}
// 사용자별로 마법사가 만든 학교 설정에서 명단 추가만 허용한다.
async function appendTeachers(dir,emails,checkAdmin,confirm){
  check(Array.isArray(emails)&&emails.length>0&&emails.length<=300&&emails.every(e=>typeof e==='string'&&e.length<=254));
  const file=path.join(dir,'school-login.json');
  const st=await fs.lstat(file);
  check(st.isFile()&&st.size<=limit&&await checkAdmin());
  const original=await fs.readFile(file,'utf8');
  const doc=JSON.parse(schoolFile(original).data);
  check(doc.server);
  const added=emails.map(email=>({email:email.toLowerCase(),role:'teacher'}));
  doc.members.push(...added);
  const {data}=schoolFile(JSON.stringify(doc));
  if(!await confirm(added.map(m=>m.email)))return 'cancel';
  const tmp=path.join(dir,'.wizard-'+randomUUID()+'.tmp');
  const backup=path.join(dir,'roster-'+randomUUID()+'.json');
  const h=await fs.open(tmp,'wx',0o600);
  try{
    try{await h.writeFile(data);await h.sync()}finally{await h.close()}
    check(await checkAdmin()&&await fs.readFile(file,'utf8')===original);
    await fs.link(file,backup);
    check(await fs.readFile(backup,'utf8')===original);
    await fs.rename(tmp,file);
    return 'added';
  }finally{await fs.unlink(tmp).catch(()=>{})}
}
module.exports={bindTeacher,appendTeachers,installData,installSchool,available,schoolFile};
