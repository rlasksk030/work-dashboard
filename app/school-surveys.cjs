'use strict';
// 설문 한 건은 승인 폴더의 전용 구글 시트 한 개다. 응답은 덧붙이고 사람별 마지막 선택만 센다.
const {createHash}=require('node:crypto');
const mime='application/vnd.google-apps.spreadsheet',formMime='application/vnd.google-apps.form';
const fields='id,name,parents,mimeType,trashed,driveId,appProperties';
const params={supportsAllDrives:true};
const valid=id=>typeof id==='string'&&/^[\w-]{10,180}$/.test(id);
const fail=code=>{throw Object.assign(Error(code),{code})};
const line=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[\x00-\x1f]/.test(s);
function formLink(url){
 if(typeof url!=='string'||url.length>600)return '';
 const id=url.trim().match(/^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/e\/([\w-]{16,180})\/viewform\/?(?:\?[^#\s]*)?(?:#[^\s]*)?$/)?.[1];
 return id?'https://docs.google.com/forms/d/e/'+id+'/viewform':'';
}
function definition(input){
 if(!line(input.title,120))fail('survey');
 const title=input.title.trim();
 if(input.mode==='form'){
  const url=formLink(input.url);
  if(!url)fail('link');
  return {mode:'form',title,url};
 }
 // 학교 폴더에 새로 만드는 구글폼. 질문은 만든 뒤 구글폼 화면에서 넣는다.
 if(input.mode==='gform')return {mode:'gform',title};
 const a=input.choices;
 if(input.mode!=='choice'||!Array.isArray(a)||a.length<2||a.length>10||!a.every(v=>line(v,70)))fail('survey');
 const choices=a.map(x=>x.trim());
 if(new Set(choices).size!==choices.length)fail('survey');
 return {mode:'choice',title,choices};
}
function schoolSurveys({api,check,checkDestination,teamAccess,within,base,sheets,user}){
 return async function surveys(op,x){
  const {school,sharedFolder:root}=check();
  if(!valid(root)||root!==x.folder)fail('folder');
  const guard=()=>{if(check().sharedFolder!==root)fail('folder')};
  const driveId=await checkDestination(root);
  const isSurvey=f=>valid(f?.id)&&(f.driveId||'')===driveId&&f.parents?.length===1&&f.parents[0]===root&&
    !f.trashed&&f.mimeType===(f.appProperties?.wdMode==='gform'?formMime:mime)&&f.appProperties?.wdSchool===school&&f.appProperties.wdKind==='survey';
  async function verify(id){
   if(!valid(id))fail('permission');
   const f=await api(base+'/'+id,{...params,fields});
   if(!isSurvey(f)||f.id!==id)fail('permission');
   await teamAccess(id);guard();return f;
  }
  async function list(extra=''){
   const out=[];let pageToken;
   do{
    const r=await api(base,{...params,...within(driveId),
     q:"'"+root+"' in parents and trashed = false and appProperties has { key='wdKind' and value='survey' }"+extra,
     orderBy:'createdTime desc',fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:100,...(pageToken?{pageToken}:{})});
    if(!Array.isArray(r.files)||r.incompleteSearch)fail('network');
    out.push(...r.files.filter(isSurvey));
    pageToken=r.nextPageToken;
    if(pageToken&&out.length>=1000)fail('tooMany');
   }while(pageToken);
   guard();return out;
  }
  const brief=f=>({id:f.id,name:String(f.name).replace(/^\[설문\] /,'').slice(0,120),mode:f.appProperties.wdMode});
  if(op==='surveys')return {items:(await list()).filter(f=>f.appProperties.wdReady==='1').map(brief)};
  const cells=id=>sheets+id+'/values/';
  if(op==='makeSurvey'){
   if(x.confirmed!==true||typeof x.key!=='string'||!/^[a-f0-9-]{36}$/.test(x.key))fail('confirm');
   const d=definition(x);
   const existing=await list(" and appProperties has { key='wdKey' and value='"+x.key+"' }");
   if(existing.length>1)fail('duplicate');
   if(d.mode==='gform'){
    // 이름은 응답하는 선생님에게도 보일 수 있어 ‘[설문]’을 붙이지 않는다. 넣을 내용이 없어 만들면 바로 쓸 수 있다.
    let form=existing[0];
    if(!form)try{form=await api(base,{...params,fields},'POST',{name:d.title,mimeType:formMime,parents:[root],
     appProperties:{wdSchool:school,wdKind:'survey',wdMode:'gform',wdKey:x.key,wdReady:'1'}},undefined,guard)}
    catch(e){fail(e?.code==='rejected'?'formMake':e?.code||'failed')}
    if(form.mimeType!==formMime)fail('formMake');
    const f=await verify(form.id);
    if(f.appProperties.wdKey!==x.key||f.appProperties.wdMode!=='gform')fail('confirm');
    return {item:brief(f)};
   }
   const header=[d.mode,d.title,...(d.mode==='form'?[d.url]:d.choices)];
   const appProperties={wdSchool:school,wdKind:'survey',wdMode:d.mode,wdKey:x.key,
     wdCheck:createHash('sha256').update(JSON.stringify(header)).digest('hex')};
   const file=existing[0]||await api(base,{...params,fields},'POST',{name:'[설문] '+d.title,
     mimeType:mime,parents:[root],appProperties},undefined,guard);
   const f=await verify(file.id);
   if(Object.entries(appProperties).some(([k,v])=>v!==f.appProperties[k]))fail('confirm');
   if(f.appProperties.wdReady==='1')return {item:brief(f)};
   const row=await api(cells(f.id)+'A1:L1',{valueRenderOption:'FORMULA'});
   if(row.values?.length){
    if(JSON.stringify(row.values[0])!==JSON.stringify(header))fail('duplicate');
   }else{
    const saved=await api(cells(f.id)+'A1:L1',{valueInputOption:'RAW'},'PUT',{values:[header]},undefined,guard);
    if(saved.updatedCells!==header.length)fail('unverified');
   }
   await verify(f.id);
   const ready=await api(base+'/'+f.id,{...params,fields},'PATCH',{appProperties:{...appProperties,wdReady:'1'}},undefined,guard);
   if(!isSurvey(ready)||ready.id!==f.id||ready.appProperties.wdReady!=='1')fail('unverified');
   return {item:brief(ready)};
  }
  const f=await verify(x.id);
  if(f.appProperties.wdReady!=='1')fail('unverified');
  if(f.appProperties.wdMode==='gform'){
   if(op!=='readSurvey')fail('changed');
   return {survey:{mode:'gform',title:brief(f).name,id:f.id}};
  }
  const voter=createHash('sha256').update(JSON.stringify([school,x.id,user.email])).digest('hex');
  async function read(){
   const {values=[]}=await api(cells(x.id)+'A1:L5001',{valueRenderOption:'FORMULA'});
   if(values.length>=5001)fail('tooMany');
   const [header=[],...rows]=values;
   if(createHash('sha256').update(JSON.stringify(header)).digest('hex')!==f.appProperties.wdCheck)fail('changed');
   const [mode,title,...choices]=header;
   const d=definition({mode,title,choices,url:choices[0]});
   if(mode==='form')return d;
   const answers=new Map();
   for(const [key,n] of rows)if(/^[0-9a-f]{64}$/.test(key)&&Number.isInteger(n)&&n>=0&&n<choices.length)answers.set(key,n);
   const counts=choices.map(()=>0);
   for(const n of answers.values())counts[n]++;
   guard();return {...d,counts,mine:answers.get(voter)??null};
  }
  const d=await read();
  if(op==='respondSurvey'){
   if(d.mode!=='choice'||x.confirmed!==true||!Number.isInteger(x.index)||!d.choices[x.index]||
      x.choice!==d.choices[x.index]||x.previous!==d.mine)fail('changed');
   if(d.mine!==x.index){
    await verify(x.id);
    const reply=await api(cells(x.id)+'A1:B5000:append',{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'},
     'POST',{values:[[voter,x.index]]},undefined,guard);
    if(reply.updates?.updatedCells!==2)fail('unverified');
   }
   return {survey:await read()};
  }
  return {survey:d};
 };
}
module.exports={schoolSurveys,formLink};
