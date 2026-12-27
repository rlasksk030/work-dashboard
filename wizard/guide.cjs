'use strict';
const fs=require('node:fs'),path=require('node:path');
const {schoolFile,desktop,read}=require('./school-setup.cjs');
const {google}=require('./access.cjs');
function check(ok,c){if(!ok)throw Error(c)}
function matchPair(files){
 check(Array.isArray(files)&&files.length===2,'pair');
 let school,client;
 try{
  for(const file of files){
   const raw=read(file);
   if(JSON.parse(raw)?.installed)client=desktop(file);
   else school=schoolFile(raw);
  }
 }catch{throw Error('pair')}
 check(school&&client,'pair');
 check(JSON.parse(school.data).clientId===client.id,'mismatch');
 return {school,client};
}
function readJoin(file){
 const stat=fs.lstatSync(file);
 check(stat.isFile()&&stat.size>0&&stat.size<65536&&path.extname(file).toLowerCase()==='.wdjoin','invite');
 return fs.readFileSync(file,'utf8');
}
function saveJoin(file,text){
 check(path.extname(file).toLowerCase()==='.wdjoin','target');
 try{fs.writeFileSync(file,text,{flag:'wx',mode:0o600,flush:true})}catch{throw Error('target')}
}
// 재시작에 필요한 입력만 Windows 사용자 보호 저장소에 짧게 보관한다. 키, 명단, 승인 정보는 제외한다.
function draft(input,now=Date.now()){
 const {name,domain,schoolId,neis}=input;
 const email=input.members?.[0]?.email;
 const doc={name,domain,schoolId,members:[{email,role:'admin'}],clientId:'draft.apps.googleusercontent.com'};
 if(neis)doc.neis={office:neis.office,code:neis.code};
 if(input.sheets)doc.sheets={enabled:true,sharedFolderId:input.sheets.sharedFolderId,sharedDriveManager:input.sheets.sharedDriveManager};
 const valid=JSON.parse(schoolFile(JSON.stringify(doc)).data);
 return {at:now,school:valid.name,id:valid.schoolId,admin:email,neis:valid.neis,
  manager:valid.sheets?.sharedDriveManager,folder:valid.sheets?.sharedFolderId};
}
function restoreDraft(record,now=Date.now()){
 if(!Number.isSafeInteger(record?.at)||record.at>now||now-record.at>=86400000)return null;
 const {school,id,admin,neis,manager,folder}=record;
 return {school,id,admin,neis,manager,folder};
}
const root='https://www.googleapis.com/drive/v3/files';
const mime='application/vnd.google-apps.';
async function drive({manager,domain,admin,folder,client,mode},io){
 check(typeof manager==='string'&&/^[\w.+-]+@[\w.-]+$/.test(manager)&&manager.split('@')[1]===domain&&
   !/^(gmail|googlemail)\.com$/i.test(domain)&&manager!==admin&&admin?.split('@')[1]===domain,'manager');
 const {claims,tokens}=await (io.google||google)({domain,clientId:client.id,clientSecret:client.secret},io,true);
 check(claims.email_verified===true&&claims.hd===domain&&claims.email?.toLowerCase()===manager&&tokens.access_token&&
  String(tokens.scope).split(' ').includes('https://www.googleapis.com/auth/drive.file'),'manager');
 async function get(url){
  const r=await (io.send||fetch)(url,{headers:{Authorization:'Bearer '+tokens.access_token},redirect:'error',
    signal:AbortSignal.any([io.signal,AbortSignal.timeout(18000)])});
  check(r.ok,'drive');
  return r.json();
 }
 const safe=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{10,180}$/.test(id);
 if(mode==='folders'){
  const folders=[];
  let token;
  for(let i=0;i<4;i++){
   const params=new URLSearchParams({q:"trashed = false and mimeType = '"+mime+"folder'",
    fields:'nextPageToken,files(id,name,capabilities(canAddChildren))',pageSize:'100',supportsAllDrives:'true',
    includeItemsFromAllDrives:'true',...(token?{pageToken:token}:{})});
   const list=await get(root+'?'+params);
   for(const f of list.files||[])if(safe(f.id)&&f.capabilities?.canAddChildren===true&&typeof f.name==='string')
     folders.push({id:f.id,name:f.name.replace(/[\p{C}]/gu,'').slice(0,120)});
   token=list.nextPageToken;if(!token)break;
  }
  return {folders};
 }
 check(safe(folder),'drive');
 const item=await get(root+'/'+folder+'?fields=id,mimeType,trashed,capabilities(canAddChildren)&supportsAllDrives=true');
 check(item.id===folder&&item.mimeType===mime+'folder'&&!item.trashed&&item.capabilities?.canAddChildren===true,'drive');
 // 사용자 지정 폴더에서 앱에 허용된 문서의 식별자만 대조한다. 내용이나 응답, 파일명은 요청하지 않는다.
 const answer={drive:'ok',sheets:'unknown',forms:'unknown'};
 for(const [key,type,base,field] of [
  ['sheets','spreadsheet','https://sheets.googleapis.com/v4/spreadsheets/','spreadsheetId'],
  ['forms','form','https://forms.googleapis.com/v1/forms/','formId']]){
  try{
   const params=new URLSearchParams({q:"trashed = false and '"+folder+"' in parents and mimeType = '"+mime+type+"'",
     fields:'files(id)',pageSize:'20',includeItemsFromAllDrives:'true',supportsAllDrives:'true'});
   const file=(await get(root+'?'+params)).files?.[0];
   if(!safe(file?.id))continue;
   const probe=await get(base+file.id+'?fields='+field);
   answer[key]=probe[field]===file.id?'ok':'failed';
  }catch{answer[key]='failed'}
 }
 io.signal.throwIfAborted();
 return {answer};
}
// 담당자가 관리하는 PC 배치용 파일이다. 교직원 명단과 등록 비밀은 내보내지 않는다.
function saveSchool(file,source){
 const doc=JSON.parse(schoolFile(source).data);
 check(doc.server&&path.extname(file).toLowerCase()==='.json','target');
 doc.members=doc.members.filter(m=>m.role==='admin');
 const text=schoolFile(JSON.stringify(doc)).data;
 try{
  fs.writeFileSync(file,text,{flag:'wx',mode:0o600,flush:true});
  check(read(file)===text,'target');
 }catch{throw Error('target')}
}
// 새 학교 담당자가 '다운로드에서 확인'을 누를 때만, 이 실행을 시작한 뒤 받은 두 파일로 한정한다.
function recentPair(dir,started,now=Date.now()){
 try{
  const cutoff=Math.max(started,now-30*60*1000);
  check(Number.isSafeInteger(cutoff)&&started>0&&cutoff<=now,'downloads');
  const candidates=[];
  for(const f of fs.readdirSync(dir,{withFileTypes:true})){
   if(!f.isFile()||!/^client_secret_[\w-]{1,200}\.apps\.googleusercontent\.com(?: \(\d{1,4}\))?\.json$/i.test(f.name))continue;
   const file=path.join(dir,f.name),s=fs.lstatSync(file);
   if(s.mtimeMs<cutoff||s.mtimeMs>now||s.birthtimeMs<cutoff)continue;
   check(s.isFile()&&s.nlink===1&&s.size>0&&s.size<=32768,'downloads');
   candidates.push(file);
   check(candidates.length<=2,'downloads');
  }
  check(candidates.length===2,'downloads');
  const pair=require('./school-cloud.cjs').registrations(candidates);
  for(const file of candidates){
   const prefix=path.basename(file).split(' (')[0].replace(/\.json$/i,'');
   const doc=JSON.parse(read(file,32768));
   check(prefix==='client_secret_'+(doc.installed||doc.web).client_id,'downloads');
  }
  return {files:candidates,pair};
 }catch{throw Error('downloads')}
}
module.exports={recentPair,saveSchool,drive,matchPair,saveJoin,readJoin,draft,restoreDraft};
