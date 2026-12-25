'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {schoolSheets}=require('../app/school-sheets.cjs');
const {formLink}=require('../app/school-surveys.cjs');
const folder='fixtureRootFolder',driveId='sharedDriveFixture';
const emails=['first@school.example','second@school.example'];
const manager='manager@school.example';
const issue=()=>({folder,key:randomUUID(),confirmed:true});
const published='https://docs.google.com/forms/d/e/fixturePublishedForm/viewform';
function fixture(){
 const cfg={clientId:'demo',school:'test',sheets:true,sharedFolder:folder,sharedDriveManager:manager,
  members:new Map(emails.map(email=>[email,{role:'teacher'}]))};
 const state={files:new Map(),cells:new Map(),acl:[{type:'user',role:'organizer',emailAddress:manager},
  ...emails.map(emailAddress=>({type:'user',role:'writer',emailAddress}))]};
 const ok=o=>({ok:true,status:200,json:async()=>structuredClone(o)});
 async function send(url,{method,body,headers}){
  const route=url.pathname,query=url.searchParams,arg=body&&JSON.parse(body);
  if(route==='/drive/v3/about'){
   assert.equal(headers.Authorization,'Bearer temporary');
   return ok({user:{emailAddress:state.about||state.picker}});
  }
  if(route.endsWith('/permissions'))return ok({permissions:state.acl});
  // 실제 구글은 앱에 연결하지 않은 폴더를 없는 파일로 답한다.
  if(route.endsWith('/'+folder)&&state.hidden)return {ok:false,status:404};
  if(route.endsWith('/'+folder))return ok({id:folder,driveId,mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}});
  if(route.endsWith('/files')){
   if(method==='POST'){
    // 구글이 폼 만들기를 받지 않는 경우.
    if(state.noForms&&/form$/.test(arg.mimeType))return {ok:false,status:400,json:async()=>({})};
    const id='fixtureFile'+state.files.size;
    const f={...arg,id,driveId,capabilities:{canAddChildren:true,canRename:true,canTrash:true,canUntrash:true}};
    state.files.set(id,f);state.cells.set(id,[]);return ok(f);
   }
   const q=query.get('q')||'';
   return ok({files:[...state.files.values()].filter(f=>(!q.includes(' in parents')||q.includes("'"+f.parents[0]+"' in parents"))&&
    (!q.includes("key='wdKey'")||q.includes(f.appProperties.wdKey)))});
  }
  if(route.includes('/values/')){
   const [,id,range]=route.match(/\/spreadsheets\/([^/]+)\/values\/(.+)$/);
   const rows=state.cells.get(id);
   if(method==='GET')return ok({values:range==='A1:L1'?rows.slice(0,1):rows});
   if(query.get('valueInputOption')!=='RAW')throw Error();
   if(method==='PUT'){rows[0]=arg.values[0];return ok({updatedCells:rows[0].length})}
   if(method==='POST'&&range.endsWith(':append')){rows.push(...arg.values);return ok({updates:{updatedCells:2}})}
  }
  const f=state.files.get(route.split('/').at(-1));
  if(!f)throw Error();
  if(method==='PATCH')Object.assign(f,arg);
  return ok(f);
 }
 const login={readConfig:()=>cfg,fileToken:async()=>({key:'test',until:Date.now()+300000}),
  pickFile:async(user,signal,id,dir)=>{
   assert.equal(id,folder);assert.equal(dir,true);
   state.picker=user.email;state.picks=(state.picks||0)+1;
   if(!state.stay)state.hidden=false;
   return {account:user.email,key:'temporary'};
  }};
 state.clients=emails.map(email=>schoolSheets({login,user:{email,school:'test',clientId:'demo',role:'teacher',expires:Date.now()+60000},
  signal:new AbortController().signal,active:()=>true,send}));
 return state;
}
test('일반 교사의 학교 폴더 생성과 중복 방지, 실제 부모 폴더 및 편집 권한 확인',async()=>{
 const {clients:[one,two],files,acl}=fixture(),input={...issue(),name:'연수 자료'};
 const a=await one('makeFolder',input);
 assert.equal(a.folder?.name,input.name);
 assert.deepEqual(await one('makeFolder',input),a);
 assert.equal((await two('makeFolder',{...issue(),name:input.name})).error,'exists');
 assert.deepEqual((await two('folderFiles',{folder})).folders,[a.folder]);
 const id=a.folder.fid,nested={...issue(),name:'세부 자료',folder:id,path:[id]};
 assert.ok((await two('makeFolder',nested)).folder);
 assert.equal((await two('makeFolder',{...nested,path:[]})).error,'folder');
 acl.push({type:'anyone',role:'reader'});
 assert.equal((await one('folderFiles',{folder})).error,'outsider');acl.pop();
 files.get(id).parents=['anotherFolder'];
 assert.equal((await two('folderFiles',nested)).error,'folder');
 assert.equal(files.size,2);
});
test('선택형 설문을 승인 교직원끼리 만들고 수정해도 한 명당 마지막 응답만 집계',async()=>{
 const {clients:[one,two],cells}=fixture();
 const input={...issue(),mode:'choice',title:'연수 시간',choices:['오전','오후']};
 assert.equal((await one('makeSurvey',{...input,choices:['A',' A']})).error,'survey');
 const a=await one('makeSurvey',input);
 assert.equal(a.item?.name,input.title);
 assert.deepEqual(await one('makeSurvey',input),a);
 assert.deepEqual((await two('surveys',{folder})).items,[a.item]);
 assert.deepEqual((await one('list')).files,[]);
 const id=a.item.id,answer={folder,id,index:0,choice:'오전',previous:null,confirmed:true};
 assert.equal((await one('respondSurvey',answer)).survey.mine,0);
 assert.equal((await one('respondSurvey',answer)).error,'changed');
 assert.deepEqual((await two('respondSurvey',answer)).survey.counts,[2,0]);
 assert.deepEqual((await one('respondSurvey',{...answer,index:1,choice:'오후',previous:0})).survey.counts,[1,1]);
 assert.equal((await two('readSurvey',{folder,id})).survey.mine,0);
 assert.ok(!JSON.stringify(cells.get(id)).includes('@'));
 cells.get(id)[0][2]='수정됨';
 assert.equal((await one('readSurvey',{folder,id})).error,'changed');
});
test('구글폼 응답 주소만 허용하고 미리 채운 값과 로그인 계정 번호 제거',async()=>{
 const {clients:[one,two],acl}=fixture();
 for(const url of [published.replace('viewform','edit'),published.replace('google.com','google.com.example'),published+'/x','https://forms.gle/test','http://docs.google.com/'])
  assert.equal(formLink(url),'');
 const url=published.replace('forms/','forms/u/2/')+'?entry.1=example#form';
 const a=await one('makeSurvey',{...issue(),title:'응답 연습',mode:'form',url});
 const arg={folder,id:a.item.id};
 assert.equal((await two('readSurvey',arg)).survey.url,published);
 acl.shift();
 assert.equal((await two('readSurvey',arg)).error,'manager');
});

test('드라이브에서 직접 만든 학교 폴더는 구글에서 한 번 연결한 뒤에만 열린다',async()=>{
 const state=fixture(),[one]=state.clients,pick={confirmed:true,managerMode:false};
 state.hidden=true;
 for(const [op,input] of [['folderFiles',{folder}],['makeFolder',{...issue(),name:'졸업식'}],['checkFolder',{}]])
  assert.equal((await one(op,input)).error,'pickFolder',op);
 assert.equal(state.files.size,0);
 assert.equal((await one('pickFolder',{managerMode:false})).error,'confirm');
 assert.equal((await one('pickFolder',{...pick,managerMode:true})).error,'confirm');
 assert.equal(state.picks,undefined);
 state.stay=true;
 assert.equal((await one('pickFolder',pick)).error,'folderAccess');
 state.about='second@school.example';
 assert.equal((await one('pickFolder',pick)).error,'account');
 state.about=null;state.stay=false;
 assert.deepEqual(await one('pickFolder',pick),{verified:true});
 assert.equal((await one('makeFolder',{...issue(),name:'졸업식'})).folder.name,'졸업식');
 // 명단 밖에 열려 있는 폴더(링크 공개)는 연결한 뒤에도 만들지 않는다.
 state.acl.push({type:'anyone',role:'reader'});
 assert.equal((await one('pickFolder',pick)).error,'outsider');
 assert.equal(state.files.size,1);
});
test('공유 폴더 안의 이름 바꾸기·휴지통·되돌리기는 이 앱으로 만든 것만, 권한이 있을 때만',async()=>{
 const state=fixture(),[one,two]=state.clients;
 const a=(await one('makeFolder',{...issue(),name:'연수 자료'})).folder,b=(await one('makeFolder',{...issue(),name:'회의록'})).folder;
 const at={folder,id:a.fid,kind:'folder',confirmed:true};
 assert.equal((await two('renameItem',{...at,name:'회의록'})).error,'exists');
 assert.equal((await two('renameItem',{...at,name:'../x'})).error,'filename');
 assert.equal((await two('renameItem',{...at,confirmed:false,name:'새 이름'})).error,'confirm');
 assert.equal((await two('renameItem',{...at,kind:'file',name:'새 이름'})).error,'missing');
 assert.equal((await two('renameItem',{...at,folder:b.fid,path:[b.fid],name:'새 이름'})).error,'missing');
 state.files.get(a.fid).capabilities.canRename=false;
 assert.equal((await two('renameItem',{...at,name:'새 이름'})).error,'noEdit');
 state.files.get(a.fid).capabilities.canRename=true;
 assert.deepEqual(await two('renameItem',{...at,name:'새 이름'}),{folder:{fid:a.fid,name:'새 이름'}});
 state.files.get(a.fid).capabilities.canTrash=false;
 assert.equal((await two('trashItem',at)).error,'noTrash');
 state.files.get(a.fid).capabilities.canTrash=true;
 assert.equal((await two('restoreItem',at)).error,'missing');
 assert.deepEqual(await two('trashItem',at),{trashed:true});
 assert.equal((await two('trashItem',at)).error,'missing');
 assert.deepEqual((await one('folderFiles',{folder})).folders,[b]);
 assert.deepEqual(await one('restoreItem',at),{folder:{fid:a.fid,name:'새 이름'}});
 assert.equal((await one('folderFiles',{folder})).folders.length,2);
 state.files.get(a.fid).appProperties.wdSchool='other';
 assert.equal((await one('trashItem',at)).error,'missing');
 state.acl.push({type:'anyone',role:'reader'});
 assert.equal((await one('trashItem',{...at,id:b.fid})).error,'outsider');
 assert.equal(state.files.get(b.fid).trashed,undefined);
});

test('학교 폴더에 구글폼을 한 번만 만들고, 응답 집계 길로는 쓰지 않으며, 만들지 못하면 까닭을 알린다',async()=>{
 const state=fixture(),{clients:[one,two],files,acl}=state,input={...issue(),title:'연수 희망 조사',mode:'gform'};
 const a=await one('makeSurvey',input);
 assert.deepEqual(a.item,{id:a.item.id,name:'연수 희망 조사',mode:'gform'});
 assert.deepEqual(await one('makeSurvey',input),a);assert.equal(files.size,1);
 const f=files.get(a.item.id);assert.equal(f.mimeType,'application/vnd.google-apps.form');assert.deepEqual(f.parents,[folder]);
 assert.deepEqual((await two('surveys',{folder})).items,[a.item]);
 const arg={folder,id:a.item.id};
 assert.deepEqual((await two('readSurvey',arg)).survey,{mode:'gform',title:'연수 희망 조사',id:a.item.id});
 assert.equal((await two('respondSurvey',{...arg,index:0,choice:'x',previous:null,confirmed:true})).error,'changed');
 assert.equal((await one('makeSurvey',{...input,key:randomUUID(),confirmed:false})).error,'confirm');
 assert.equal((await one('makeSurvey',{...input,key:randomUUID(),title:' '})).error,'survey');
 acl.push({type:'anyone',role:'reader'});assert.equal((await two('readSurvey',arg)).error,'outsider');acl.pop();
 // 표시만 구글폼이고 실제 종류가 다른 파일은 설문으로 보지 않는다.
 f.mimeType='application/vnd.google-apps.spreadsheet';
 assert.equal((await two('readSurvey',arg)).error,'permission');assert.deepEqual((await two('surveys',{folder})).items,[]);
 f.mimeType='application/vnd.google-apps.form';
 state.noForms=true;assert.equal((await one('makeSurvey',{...input,key:randomUUID()})).error,'formMake');assert.equal(files.size,1);
});
test('업무분장표도 다른 계정에서 안 보이면 학교 폴더에 적힌 번호로 한 번에 고른다',async()=>{
 const admin='lead@school.example',teacher=emails[0],sees=new Set(),opened=[],notes={};
 const duty={id:'fixtureDutyTable1',name:'업무분장표',driveId,parents:[folder],trashed:false,mimeType:'application/vnd.google-apps.spreadsheet',appProperties:{wdSchool:'test'},capabilities:{canEdit:true}};
 const files=[duty],cfg={clientId:'demo',school:'test',sheets:true,sharedFolder:folder,sharedDriveManager:manager,
  members:new Map([[admin,{role:'admin'}],[teacher,{role:'teacher'}]])};
 const acl=[{type:'user',role:'organizer',emailAddress:manager},...[admin,teacher].map(emailAddress=>({type:'user',role:'writer',emailAddress}))];
 const ok=o=>({ok:true,status:200,json:async()=>structuredClone(o)});
 const client=(email,role)=>{
  // 구글의 파일별 권한: 만든 계정(공용 계정)이거나 고른 계정에만 보인다.
  const mine=f=>role==='admin'||sees.has(f.id);
  const send=async(url,{method,body})=>{
   const route=url.pathname;
   if(route==='/drive/v3/about')return ok({user:{emailAddress:role==='admin'?manager:email}});
   if(route.endsWith('/permissions'))return ok({permissions:acl});
   if(route.endsWith('/'+folder)){
    if(method==='PATCH')for(const [k,v] of Object.entries(JSON.parse(body).appProperties))if(v===null)delete notes[k];else notes[k]=v;
    return ok({id:folder,driveId,mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true},appProperties:notes});
   }
   if(route.endsWith('/files'))return ok({files:files.filter(mine)});
   const f=files.find(f=>f.id===route.split('/').at(-1));
   return f&&mine(f)?ok(f):{ok:false,status:404};
  };
  return schoolSheets({login:{readConfig:()=>cfg,fileToken:async()=>({key:'test',until:Date.now()+300000}),
   pickFile:async(user,signal,ids,dir)=>{assert.equal(dir,false);opened.push(ids);ids.forEach(id=>sees.add(id));return {account:user.email,key:'temporary'}}},
   user:{email,school:'test',clientId:'demo',role,expires:Date.now()+60000},signal:new AbortController().signal,active:()=>true,send});
 };
 const a=client(admin,'admin'),t=client(teacher,'teacher');
 assert.deepEqual((await t('list')).files,[]);assert.deepEqual(await t.safe.wanted(),[]);
 assert.equal((await t('tellDuty')).error,'permission');
 assert.deepEqual(await a('tellDuty'),{ok:true});assert.deepEqual(notes,{wdFileDuty:duty.id});
 assert.deepEqual(await t.safe.wanted(),[duty.id]);
 assert.equal(await t.safe.link(),0);assert.deepEqual(opened,[[duty.id]]);
 assert.deepEqual((await t('list')).files.map(f=>f.name),['업무분장표']);
 // 표를 지우면 적어 둔 번호도 지운다. 표가 둘이면 어느 것인지 몰라 바꾸지 않는다.
 files.push({...duty,id:'fixtureDutyTable2'});const b=client(admin,'admin');await b('tellDuty');assert.deepEqual(notes,{wdFileDuty:duty.id});
 files.length=0;await b('tellDuty');assert.deepEqual(notes,{});
});
