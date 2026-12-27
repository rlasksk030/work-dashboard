'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {pickFolder,finishDrive}=require('../wizard/drive-setup.cjs');
const {policy,receiveCode}=require('../app/school-login.cjs');
const manager='common@school.example',admin='leader@school.example',teacher='staff@school.example';
const client={id:'demo.apps.googleusercontent.com',secret:'fixture'};
const id='shared-folder1',scope='https://www.googleapis.com/auth/drive.file';
const doc={clientId:client.id,schoolId:'school1',domain:'school.example',members:[{role:'admin',email:admin},{role:'teacher',email:teacher}],
 sheets:{enabled:true,sharedDriveManager:manager,sharedFolderId:id}};
function fixture(){
 const v={saved:null,posts:[],sheet:false,grant:true,create:true,manager,live:true,
  permissions:[{emailAddress:manager,role:'organizer',type:'user'},{emailAddress:admin,role:'writer',type:'user'}]};
 const io={uid:'leader',signal:new AbortController().signal,same:()=>v.live,progress(){},
  people:async()=>[{member_id:'leader',mail:admin,member_role:'admin'},{member_id:'staff',mail:teacher,member_role:'teacher'}],
  store:{read:()=>v.saved,write:r=>{v.saved=r}},
  receive:async()=>({folder:id}),ask:async title=>title.includes('편집')?v.grant:v.create,
  google:async()=>({claims:{email:manager,hd:doc.domain,sub:'fixture',email_verified:true},
   tokens:{scope,access_token:'mock',expires_in:3600,refresh_token:'mock-refresh'}}),
  send:async(url,o)=>{
   assert.equal(o.redirect,'error');
   const u=new URL(url),r=j=>({ok:true,json:async()=>j});
   if(u.host==='oauth2.googleapis.com')return r({scope,expires_in:3600,access_token:'mock'});
   assert.equal(o.headers.Authorization,'Bearer mock');
   if(u.pathname.endsWith('/about'))return r({user:{emailAddress:v.manager}});
   if(o.method==='POST'){
    const body=JSON.parse(o.body);v.posts.push(body);
    if(u.pathname.endsWith('/permissions')){v.permissions.push(body);return r({id:'added'})}
    assert.deepEqual(body.parents,[id]);v.sheet=true;
    return r({id:'demo-sheet1',parents:[id],capabilities:{canEdit:true}});
   }
   if(u.pathname.endsWith('/permissions'))return r({permissions:v.permissions,nextPageToken:v.more});
   if(u.pathname.endsWith('/'+id))return r({id,driveId:'shared-drive1',name:'연습 업무',mimeType:'application/vnd.google-apps.folder',trashed:false,capabilities:{canAddChildren:true,canShare:true}});
   if(u.searchParams.has('q'))return r({files:v.sheet&&u.searchParams.get('q').includes('spreadsheet')?[{id:'demo-sheet1',capabilities:{canEdit:true}}]:[]});
   if(u.host==='sheets.googleapis.com')return r({spreadsheetId:'demo-sheet1',sheets:[{properties:{sheetType:'GRID'}}]});
   throw Error('unhandled fixture');
  }};
 return Object.assign(v,{io,pick:()=>pickFolder({manager,admin,client},io),finish:()=>finishDrive(doc,client,admin,io)});
}
test('학교 설치용 폴더 선택에서만 사전 ID 없이 하나를 받고 일반 선택은 기존 ID를 지킨다',async()=>{
 const c=new AbortController();
 const cfg={domain:doc.domain,clientId:client.id};
 let request;
 const receive=async url=>{
  const q=request=new URL(url).searchParams;
  const cb=new URL(q.get('redirect_uri'));cb.searchParams.set('state',q.get('state'));cb.searchParams.set('code','mock');
  cb.searchParams.set('picked_file_ids',id);await fetch(cb);
 };
 const flow=await receiveCode(cfg,receive,c.signal,4500,'setup-folder',{folder:true,account:manager});
 assert.equal(flow.folder,id);assert.equal(request.get('scope'),scope);
 assert.equal(request.get('allow_folder_selection'),'true');assert.equal(request.has('file_ids'),false);
 await assert.rejects(receiveCode(cfg,receive,c.signal,4500,true,{folder:true,account:manager,id:'another-folder'}));
});
test('폴더 선택은 읽기만, 공용 계정과 선택 ID를 재검증한다',async()=>{
 const f=fixture();assert.deepEqual(await f.pick(),{id,name:'연습 업무'});assert.deepEqual(f.posts,[]);
 f.manager=admin;await assert.rejects(f.pick(),/manager/);
 await assert.rejects(pickFolder({manager,admin,client,folder:'unknown-file'},f.io),/drive/);
});
test('승인과 확인을 받은 개인에게만 편집 허용, 빈 시트 한 번, 공용 연결은 보호 저장소만',async()=>{
 const f=fixture();
 const r=await f.finish();assert.deepEqual(r,{drive:'ok',sheets:'ok',staff:'ok',waiting:0,forms:'unknown'});
 assert.deepEqual(f.posts[0],{type:'user',role:'writer',emailAddress:teacher});
 assert.equal(f.posts[1].mimeType,'application/vnd.google-apps.spreadsheet');
 assert.equal(f.saved.school,policy(doc).school);assert.equal(f.saved.by,admin);
 assert.doesNotMatch(JSON.stringify(r),/mock|@/);await f.finish();assert.equal(f.posts.length,2);
});
test('권한 추가 및 시트 생성을 거절하거나 명단이 바뀌면 임의 진행하지 않는다',async()=>{
 let f=fixture();f.grant=false;assert.equal((await f.finish()).waiting,1);assert.equal(f.posts.length,0);
 f=fixture();f.create=false;assert.equal((await f.finish()).sheets,'unknown');assert.equal(f.posts.length,1);
 f=fixture();f.io.ask=async()=>{f.live=false;return true};
 await assert.rejects(f.finish(),/changed/);assert.equal(f.posts.length,0);assert.equal(f.saved,null);
});
test('미승인, 그룹, 읽기 전용, 공용 관리자 누락, 뒤 페이지가 있으면 쓰지 않는다',async()=>{
 for(const change of [f=>f.permissions.push({type:'user',role:'writer',emailAddress:'other@school.example'}),
 f=>f.permissions.push({type:'group'}),f=>f.permissions[1].role='reader',f=>f.permissions[0].role='writer',
 f=>f.more='again',f=>f.io.people=async()=>[]]){
  const f=fixture();change(f);await assert.rejects(f.finish());assert.equal(f.posts.length,0);assert.equal(f.saved,null);
 }
});

const {stageDrive}=require('../wizard/drive-setup.cjs');
test('공용 폴더와 동의 → 담당자 → 서버 확인 후 공용 로그인 재요청 없이 한 번만 사용',async()=>{
 const f=fixture(),calls=[],login=f.io.google;
 f.io.google=async(...args)=>{calls.push(args[2]);return login()};
 await f.pick();
 const proof=await stageDrive(doc,client,f.io);
 assert.deepEqual(calls,['manager']);assert.equal(f.saved,null);assert.deepEqual(f.posts,[]);
 assert.equal(JSON.stringify(proof),'{}');
 proof.check(doc);calls.push('admin');f.io.prepared=proof;
 assert.equal((await f.finish()).drive,'ok');assert.equal(f.saved.by,admin);
 assert.deepEqual(calls,['manager','admin']);
 await assert.rejects(f.finish(),/consent/);
});
test('공용 동의는 선택한 학교·명단·폴더·앱 전용, 변경·중단·15분 만료 시 재확인',async()=>{
 const f=fixture();let now=0;f.io.now=()=>now;
 const p=await stageDrive(doc,client,f.io);
 for(const diff of [{name:'다른 학교'},{schoolId:'school2'},{members:doc.members.slice(0,1)},
  {clientId:'different'},{sheets:{...doc.sheets,sharedFolderId:'other-folder'}},{sheets:{...doc.sheets,sharedDriveManager:teacher}}]){
  assert.throws(()=>p.check({...doc,...diff}),/consent/);
 }
 p.check(doc);p.clear();assert.throws(()=>p.check(doc),/consent/);
 f.io.prepared=await stageDrive(doc,client,f.io);now=900000;
 await assert.rejects(f.finish(),/consent/);assert.equal(f.saved,null);assert.deepEqual(f.posts,[]);
});
test('공용 계정 혼동 또는 관리자 권한 없음은 드라이브 저장 전에 중단',async()=>{
 const f=fixture();f.manager=admin;
 await assert.rejects(stageDrive(doc,client,f.io),/manager/);
 f.manager=manager;f.io.prepared=await stageDrive(doc,client,f.io);f.io.people=async()=>[];
 await assert.rejects(f.finish(),/pending/);assert.equal(f.saved,null);assert.deepEqual(f.posts,[]);
});
