'use strict';
const {receiveCode,policy}=require('../app/school-login.cjs');
const {google}=require('./access.cjs');
const scope='https://www.googleapis.com/auth/drive.file';
const root='https://www.googleapis.com/drive/v3/files';
const mime='application/vnd.google-apps.';
const valid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{10,180}$/.test(x);
function check(ok,why='drive'){if(!ok)throw Error(why)}
function request(io,key){
 return async(url,body)=>{
  io.signal.throwIfAborted();
  const res=await (io.send||fetch)(url,{redirect:'error',method:body?'POST':'GET',
   headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.any([io.signal,AbortSignal.timeout(20000)])});
  check(res.ok);return res.json();
 };
}
async function identity(api,account){
 const r=await api('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
 check(r.user?.emailAddress?.toLowerCase()===account,'manager');
}
async function folderInfo(api,id){
 check(valid(id));
 const f=await api(root+'/'+id+'?supportsAllDrives=true&fields=id,name,driveId,mimeType,trashed,capabilities(canAddChildren,canShare)');
 check(f.id===id&&f.driveId!==id&&f.mimeType===mime+'folder'&&f.trashed===false&&f.capabilities?.canAddChildren===true&&typeof f.name==='string');
 return {name:f.name.replace(/[\p{C}]/gu,' ').slice(0,120),drive:f.driveId||'',share:f.capabilities.canShare===true};
}
async function pickFolder({client,manager,admin,folder},io){
 const domain=admin.split('@')[1];
 check(/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]+$/.test(manager)&&manager.split('@')[1]===domain&&
   !/^(gmail|googlemail)\.com$/.test(domain)&&manager!==admin,'manager');
 check(!folder||valid(folder));
 const flow=await (io.receive||receiveCode)({domain,clientId:client.id},io.open,io.signal,300000,'setup-folder',
  {account:manager,folder:true,id:folder||undefined});
 check(valid(flow.folder)&&(!folder||flow.folder===folder));
 const r=await (io.send||fetch)('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',
  body:new URLSearchParams({client_id:client.id,client_secret:client.secret,grant_type:'authorization_code',
    code:flow.code,code_verifier:flow.verifier,redirect_uri:flow.redirect}),
  signal:AbortSignal.any([io.signal,AbortSignal.timeout(18000)])});
 check(r.ok,'manager');
 const t=await r.json();
 check(t.scope===scope&&t.access_token&&t.expires_in>=90,'manager');
 const api=request(io,t.access_token);
 await identity(api,manager);
 const info=await folderInfo(api,flow.folder);
 await access(api,flow.folder,manager,info.drive,undefined);
 return {id:flow.folder,name:info.name};
}
// 정식판 teamAccess가 열 수 있는 범위에서만 작업한다. 기존 권한은 수정하지 않는다.
async function access(api,id,manager,drive,allowed,child=false){
 const r=await api(root+'/'+id+'/permissions?supportsAllDrives=true&pageSize=100&fields=nextPageToken,permissions(type,role,emailAddress,deleted)');
 check(!r.nextPageToken&&Array.isArray(r.permissions)&&r.permissions.length,'audience');
 const staff=new Set();let found=false;
 for(const row of r.permissions){
  const email=row.emailAddress?.toLowerCase();
  check(row.type==='user'&&email&&!row.deleted,'audience');
  if(email===manager){
   check(!found&&(row.role==='organizer'||(!drive&&row.role==='owner')||(child&&row.role==='writer')),'organizer');
   found=true;
  }else{
   check(!allowed||allowed.has(email),'audience');
   check(['writer','fileOrganizer','organizer','owner'].includes(row.role),'editor');
   staff.add(email);
  }
 }
 check(found,'organizer');
 return allowed?[...allowed].filter(e=>!staff.has(e)):[];
}
async function sheets(api,id,info,manager,allowed,io){
 const query=type=>root+'?'+new URLSearchParams({q:"trashed = false and '"+id+"' in parents and mimeType = '"+mime+type+"'",
  supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(info.drive?{corpora:'drive',driveId:info.drive}:{}),
  pageSize:'20',fields:'incompleteSearch,files(id,appProperties,capabilities(canEdit))'});
 const out={sheets:'unknown',forms:'unknown'};
 try{
  const result=await api(query('spreadsheet'));
  check(!result.incompleteSearch&&Array.isArray(result.files));
  let f=result.files.find(x=>valid(x.id)&&x.capabilities?.canEdit&&!['survey','safelog'].includes(x.appProperties?.wdKind));
  if(!f&&result.files.length===0&&await io.ask('첫 업무 시트를 만들까요?',
    info.name+' · …'+id.slice(-6)+'\n앱에서 확인되는 시트가 없어요. 이 폴더에 빈 ‘학교 업무’ 시트 한 개를 만듭니다. 폴더의 공유 범위가 적용됩니다.','빈 시트 만들기')){
   await io.guard();
   check((await access(api,id,manager,info.drive,allowed)).length===0);
   const again=await api(query('spreadsheet'));
   check(!again.incompleteSearch&&again.files?.length===0);
   f=await api(root+'?supportsAllDrives=true&fields=id,parents,capabilities(canEdit)',
     {name:'학교 업무',mimeType:mime+'spreadsheet',parents:[id]});
   check(f.parents?.length===1&&f.parents[0]===id&&valid(f.id)&&f.capabilities?.canEdit===true);
  }
  if(f){
   check(!(await access(api,f.id,manager,info.drive,allowed,true)).length);
   const sheet=await api('https://sheets.googleapis.com/v4/spreadsheets/'+f.id+'?fields=spreadsheetId,sheets(properties(sheetType,hidden))');
   check(sheet.spreadsheetId===f.id&&sheet.sheets?.some(s=>s.properties?.sheetType==='GRID'&&!s.properties.hidden));
   out.sheets='ok';
  }
 }catch{out.sheets='failed'}
 io.signal.throwIfAborted();
 try{
  const f=(await api(query('form'))).files?.[0];
  if(valid(f?.id)){
   const form=await api('https://forms.googleapis.com/v1/forms/'+f.id+'?fields=formId');
   out.forms=form.formId===f.id?'ok':'failed';
  }
 }catch{out.forms='failed'}
 return out;
}
function validateGrant({claims,tokens},cfg){
 check(claims.email_verified===true&&claims.hd===cfg.domain&&claims.email?.toLowerCase()===cfg.sharedDriveManager&&
   typeof claims.sub==='string'&&claims.sub&&tokens.access_token&&tokens.refresh_token&&tokens.expires_in>=90&&
   String(tokens.scope).split(' ').includes(scope),'manager');
}
// 첫 설치에서 공용 계정 동의를 먼저 마친다. 원본 응답은 화면과 재개 파일로 보내지 않는다.
async function stageDrive(doc,client,io){
 const cfg=policy(doc),admin=doc.members[0].email;
 check(!doc.server&&cfg.sheets&&cfg.sharedDriveManager&&client.id===cfg.clientId&&cfg.members.get(admin)?.role==='admin','manager');
 io.progress('아직 학교 공용 계정입니다 · 같은 계정으로 드라이브 사용에 동의하세요');
 const {claims,tokens}=await (io.google||google)({...cfg,clientSecret:client.secret},io,'manager');
 validateGrant({claims,tokens},cfg);
 const now=io.now||Date.now,until=now()+Math.min(900000,(tokens.expires_in-60)*1000);
 check(Number.isFinite(until),'manager');
 const api=request(io,tokens.access_token);
 await identity(api,cfg.sharedDriveManager);
 await folderInfo(api,cfg.sharedFolder);
 io.signal.throwIfAborted();
 const bound=d=>JSON.stringify([d.name,d.schoolId,d.domain,d.clientId,d.members,d.neis?.office,d.neis?.code,
  d.sheets?.enabled,d.sheets?.sharedFolderId,d.sheets?.sharedDriveManager]);
 const key=bound(doc);
 let grant={claims:{sub:claims.sub,hd:claims.hd,email:claims.email,email_verified:true},
  tokens:{access_token:tokens.access_token,refresh_token:tokens.refresh_token,expires_in:tokens.expires_in,scope:tokens.scope}};
 const live=()=>check(grant&&now()<until,'consent');
 return {
  check(d){live();check(!d.server&&key===bound(d),'consent')},
  take(c){
   live();
   check(c.clientId===client.id&&c.domain===cfg.domain&&c.sharedFolder===cfg.sharedFolder&&
    c.sharedDriveManager===cfg.sharedDriveManager&&c.members.get(admin)?.role==='admin','consent');
   const once=grant;grant=null;return once;
  },
  clear(){grant=null}
 };
}
async function finishDrive(doc,client,admin,io){
 const cfg=policy(doc),manager=cfg.sharedDriveManager,id=cfg.sharedFolder;
 check(cfg.sheets&&manager&&valid(id)&&cfg.members.get(admin)?.role==='admin'&&client.id===cfg.clientId,'manager');
 const active=async()=>{
  io.signal.throwIfAborted();check(io.same(),'changed');
  const people=await io.people();
  check(Array.isArray(people)&&people.some(p=>p.member_id===io.uid&&p.mail?.toLowerCase()===admin&&p.member_role==='admin'),'pending');
  const allowed=new Set(people.filter(p=>['admin','teacher'].includes(p.member_role)).map(p=>p.mail?.toLowerCase())
   .filter(e=>cfg.members.has(e)&&/^[a-z0-9._%+-]+@[a-z0-9.-]+$/.test(e)));
  check(allowed.has(admin)&&io.same(),'changed');
  return allowed;
 };
 const allowed=await active();
 const guard=async()=>{
  const now=await active();check(now.size===allowed.size&&[...allowed].every(e=>now.has(e)),'changed');
 };
 io.progress(io.prepared?'앞서 동의한 공유 폴더와 시트를 확인하고 있어요':'학교 공용 AIEP로 로그인해 드라이브·시트 사용을 허용하세요');
 const proof=io.prepared?io.prepared.take(cfg):await (io.google||google)({...cfg,clientSecret:client.secret},io,'manager');
 validateGrant(proof,cfg);
 const {claims,tokens}=proof;
 const api=request(io,tokens.access_token);
 await identity(api,manager);
 const info=await folderInfo(api,id);
 const missing=()=>access(api,id,manager,info.drive,allowed);
 let waiting=await missing();
 while(waiting.length&&info.share){
  const batch=waiting.slice(0,8);
  if(!await io.ask('이 폴더에 편집 권한을 줄까요?',
    info.name+' · …'+id.slice(-6)+'\n'+batch.join('\n')+'\n이 폴더와 안의 자료를 열고 편집할 수 있어요. Google이 이메일로 알립니다. 취소하면 권한을 추가하지 않아요.','위 '+batch.length+'명에게 허용'))break;
  for(const email of batch){
   await guard();
   check(JSON.stringify(await folderInfo(api,id))===JSON.stringify(info),'changed');
   if(!(await missing()).includes(email))continue;
   await api(root+'/'+id+'/permissions?supportsAllDrives=true&sendNotificationEmail=true&fields=id',
    {type:'user',role:'writer',emailAddress:email});
  }
  waiting=await missing();
  if(batch.some(e=>waiting.includes(e)))break;
 }
 const result=waiting.length?{sheets:'unknown',forms:'unknown'}:await sheets(api,id,info,manager,allowed,{...io,guard});
 await guard();
 waiting=await missing();
 const link={school:cfg.school,clientId:client.id,account:manager,folder:id,sub:claims.sub,refresh:tokens.refresh_token,by:admin};
 const previous=io.store.read();
 const others=previous?[previous,...(previous.others||[])].filter(r=>r.by!==admin&&r.school===cfg.school&&r.clientId===client.id&&r.account===manager&&r.folder===id)
  .map(({others,...r})=>r):[];
 io.store.write({...link,...(others.length?{others:others.slice(0,5)}:{})});
 const saved=io.store.read();
 check(Object.keys(link).every(k=>link[k]===saved?.[k]),'drive');
 return {drive:'ok',staff:waiting.length?'waiting':'ok',waiting:waiting.length,...result};
}
module.exports={pickFolder,finishDrive,stageDrive};
