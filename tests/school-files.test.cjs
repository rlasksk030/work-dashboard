'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');
const {schoolSheets}=require('../app/school-sheets.cjs');
const folder='fixtureSchoolFolder',id='fixtureSchoolFile',driveId='fixtureSharedDrive';
const user={email:'one@school.example',clientId:'example',school:'test',expires:Date.now()+60000};
const data=()=>({folder,key:randomUUID(),bytes:new Uint8Array([0,1,255,2]),name:'협의 자료.hwpx',confirmed:true});
// shared=false면 학교 폴더가 '공유 드라이브'가 아니라 일반 드라이브(내 드라이브)에 있는 경우를 흉내 낸다.
function fixture(shared=true,extra={}){
 const drive=shared?driveId:undefined;
 const cfg={...user,sheets:true,sharedFolder:folder,members:new Map([[user.email,{}]]),...extra};
 const x={ids:0,writes:0,acl:[{type:'user',role:'writer',emailAddress:user.email}]};
 const ok=result=>({ok:true,status:200,json:async()=>result});
 async function send(url,opts){
  const route=url.pathname;
  if(route.endsWith('/generateIds')){x.ids++;return ok({ids:[id]})}
  if(route.endsWith('/permissions'))return ok({permissions:x.acl});
  if(route.endsWith('/'+folder))return ok({id:folder,...(drive?{driveId:drive}:{}),mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}});
  if(route.startsWith('/upload/')){
   x.writes++;
   if(x.saved)return {status:409,ok:false};
   x.url=url;x.opts=opts;
   const boundary=opts.headers['Content-Type'].split('boundary=')[1];
   const parts=opts.body.toString('latin1').split('--'+boundary);
   const meta=JSON.parse(Buffer.from(parts[1].split('\r\n\r\n')[1],'latin1').toString());
   x.binary=Buffer.from(parts[2].split('\r\n\r\n')[1].slice(0,-2),'latin1');
   x.saved={...meta,...(drive?{driveId:drive}:{}),size:String(x.binary.length),sha256Checksum:createHash('sha256').update(x.binary).digest('hex'),
    capabilities:{canRename:true,canTrash:true,canUntrash:true},...x.override};
   if(x.lose)throw Error('lost response');
   return ok({id});
  }
  if(route.endsWith('/'+id)&&url.searchParams.get('alt')==='media'){
   x.reads=(x.reads||0)+1;return {ok:true,status:200,body:[x.corrupt||x.binary]}
  }
  if(route.endsWith('/'+id)){if(opts.method==='PATCH')Object.assign(x.saved,JSON.parse(opts.body));return ok(x.saved)}
  if(route.endsWith('/files')&&opts.method==='POST'){
   // 폴더 만들기: 구글이 번호를 붙여 돌려준다.
   x.made={id:'fixtureMadeFolder01',...JSON.parse(opts.body),...(drive?{driveId:drive}:{})};
   return ok(x.made);
  }
  if(route.endsWith('/fixtureMadeFolder01')){if(opts.method==='PATCH')Object.assign(x.made,JSON.parse(opts.body));return ok({...x.made,capabilities:{canRename:true,canTrash:true,canUntrash:true}})}
  if(route.endsWith('/files')){
   x.lists=(x.lists||0)+1;x.query=url.searchParams;
   return ok({files:[...(x.made&&!x.made.trashed?[x.made]:[]),...(x.saved?[x.saved,{...x.saved,id:'unrelatedFile',parents:['elsewhere']},{...x.saved,appProperties:{}}]:[])]});
  }
  if(false)return ok({files:[x.saved,{...x.saved,id:'unrelatedFile',parents:['elsewhere']},{...x.saved,appProperties:{}}]});
  throw Error('unknown');
 }
 const login={readConfig:()=>cfg,fileToken:async()=>({key:'test',until:Date.now()+5000})};
 x.run=schoolSheets({login,user,active:()=>!x.inactive,signal:new AbortController().signal,send,
  saveDownload:async(name,read)=>{if(x.cancel)return {cancel:true};const chunks=[];await read(c=>chunks.push(c));x.download=Buffer.concat(chunks);return {saved:true}}});
 x.upload=d=>x.run('uploadFile',d);
 return x;
}
test('교사 본인 동의와 학교 설정, 파일 크기, 이름을 확인하고 다른 폴더나 외부 권한은 막는다',async()=>{
 const x=fixture();
 for(const [arg,code] of [[{folder:'unrelatedFolder'},'folder'],[{confirmed:false},'confirm'],[{bytes:new Uint8Array()},'fileSize'],
   [{bytes:new Uint8Array(5000001)},'fileSize'],[{name:'../file'},'filename']])
  assert.equal((await x.upload({...data(),...arg})).error,code);
 assert.equal(x.ids,0);
 x.acl.push({type:'anyone',role:'reader'});
 assert.equal((await x.upload(data())).error,'outsider');
 x.inactive=true;assert.equal((await x.upload(data())).error,'account');
 assert.equal(x.writes,0);
});
test('한글 파일명과 원본을 보존하고 승인 폴더 목록만 반환',async()=>{
 const x=fixture(),d=data();
 const {file}=await x.upload(d);
 assert.equal(file?.driveId,id);
 assert.equal(file.name,d.name);
 assert.equal(x.url.href.startsWith('https://www.googleapis.com/upload/drive/v3/files?'),true);
 assert.equal(x.url.searchParams.get('uploadType'),'multipart');
 assert.equal(x.opts.redirect,'error');
 assert.equal(x.opts.method,'POST');
 assert.deepEqual(x.binary,Buffer.from(d.bytes));
 assert.deepEqual(Object.keys(x.saved.appProperties).sort(),['wdKey','wdKind','wdSchool']);
 assert.deepEqual((await x.run('folderFiles',{folder})).files,[file]);
});
test('응답 유실과 중복 클릭에서 같은 ID로만 재확인',async()=>{
 const x=fixture(),d=data();x.lose=true;
 const first=x.upload(d);
 assert.equal((await x.upload(d)).error,'busy');
 assert.equal((await first).error,'network');
 assert.equal((await x.upload({...d,bytes:new Uint8Array([2])})).error,'confirm');
 assert.equal((await x.upload(d)).file.driveId,id);
 assert.equal(x.ids,1);
});
test('내용, 파일 크기, 저장 위치, 학교 표식이 다르면 성공으로 처리하지 않는다',async()=>{
 for(const override of [{sha256Checksum:'bad'},{size:'0'},{parents:['wrongFolder']},{appProperties:{}},{trashed:true}]){
  const x=fixture();x.override=override;
  assert.equal((await x.upload(data())).error,'unverified');
 }
});

// 가상 Drive는 파일 원본을 쌓지 않고 받은 바이트로 따로 SHA-256을 계산한다.
const part=8*1024*1024, limit=500*1024*1024;
function resumable(total){
 const cfg={...user,sheets:true,sharedFolder:folder,members:new Map([[user.email,{}]])};
 const x={ids:0,starts:0,probes:0,calls:0,received:0,max:0,acl:[{type:'user',role:'writer',emailAddress:user.email}]};
 let meta,hash;
 const key=randomUUID();
 const response=(status,body,headers={})=>({ok:status>=200&&status<300,status,headers:new Headers(headers),json:async()=>body});
 const reply=()=>x.received===total?response(200,{id}):response(308,null,x.received?{Range:'bytes=0-'+(x.received-1)}:{});
 async function send(url,opt){
  const path=url.pathname;
  if(path.endsWith('/generateIds')){x.ids++;return response(200,{ids:[id]})}
  if(path.endsWith('/permissions'))return response(200,{permissions:x.acl});
  if(path.endsWith('/'+folder))return response(200,{id:folder,driveId,mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}});
  if(path.endsWith('/'+id))return response(200,{...meta,driveId,size:String(total),sha256Checksum:x.corrupt?'bad':hash.copy().digest('hex')});
  assert.equal(opt.redirect,'manual');
  if(opt.method==='POST'){
   x.starts++;meta=JSON.parse(opt.body);hash=createHash('sha256');x.received=0;
   assert.equal(url.searchParams.get('uploadType'),'resumable');
   assert.equal(opt.headers['X-Upload-Content-Length'],String(total));
   return response(200,null,{Location:x.dest||'https://www.googleapis.com/upload/drive/v3/files?upload_id=fixture'});
  }
  assert.equal(opt.method,'PUT');
  assert.equal(url.searchParams.get('upload_id'),'fixture');
  if(x.expired){x.expired=false;return response(404)}
  const len=opt.body.length;
  if(!len){
   x.probes++;assert.equal(opt.headers['Content-Range'],'bytes */'+total);
   return reply();
  }
  assert.equal(opt.headers['Content-Range'],'bytes '+x.received+'-'+(x.received+len-1)+'/'+total);
  x.calls++;x.max=Math.max(x.max,len);
  if(x.dropBefore){x.dropBefore=false;throw Error('offline')}
  const n=x.partial?256*1024:len;x.partial=false;
  hash.update(opt.body.subarray(0,n));x.received+=n;
  if(x.dropAfter){x.dropAfter=false;throw Error('no response')}
  return reply();
 }
 const login={readConfig:()=>cfg,fileToken:async()=>({key:'test',until:Date.now()+60000})};
 const run=schoolSheets({login,user,active:()=>true,signal:new AbortController().signal,send});
 x.put=(offset,bytes=new Uint8Array(Math.min(part,total-offset)).fill(offset%251))=>run('uploadFile',{...data(),key,total,offset,bytes});
 return x;
}
test('500MB 경계 파일 전부를 조각으로 읽어 확인, 1바이트 초과 시 전송 없음',async()=>{
 const x=resumable(limit);
 let pos=0;
 for(let n=0;n<63;n++){
  const r=await x.put(pos);
  if(n===62)assert.equal(r.file?.driveId,id);
  else {assert.equal(r.next,pos+part);pos=r.next}
 }
 assert.equal(x.received,limit);assert.equal(x.calls,63);assert.equal(x.max,part);
 const over=resumable(limit+1);
 assert.equal((await over.put(0)).error,'fileSize');assert.equal(over.ids,0);
});
test('중간 응답 누락, 일부 수신, 마지막 응답 누락에 복제 없이 이어 올리기',async()=>{
 const x=resumable(part*2+1);
 x.dropAfter=true;x.partial=true;
 assert.equal((await x.put(0)).error,'network');
 assert.equal((await x.put(0,new Uint8Array(part).fill(33))).error,'confirm');
 assert.equal((await x.put(0)).next,262144);
 x.dropBefore=true;
 assert.equal((await x.put(262144)).error,'network');
 const r=await x.put(262144);
 assert.equal(r.next,262144+part);
 x.dropAfter=true;
 assert.equal((await x.put(r.next)).error,'network');
 assert.equal((await x.put(r.next)).file?.driveId,id);
 assert.equal(x.starts,1);assert.equal(x.probes,3);assert.equal(x.received,part*2+1);
});
test('만료된 세션은 처음부터 같은 ID로 재개, 주소와 위치 및 전송 뒤 원본 대조',async()=>{
 const x=resumable(part+1);
 assert.equal((await x.put(0)).next,part);
 x.expired=true;
 assert.deepEqual(await x.put(part),{restart:true,next:0});
 assert.equal((await x.put(0)).next,part);
 x.corrupt=true;
 assert.equal((await x.put(part)).error,'unverified');
 x.corrupt=false;
 assert.equal((await x.put(part)).file?.driveId,id);
 assert.equal(x.ids,1);assert.equal(x.starts,2);assert.equal(x.calls,3);
 const other=resumable(part+1);other.dest='https://other.example/upload/drive/v3/files?upload_id=fixture';
 assert.equal((await other.put(part)).error,'confirm');
 assert.equal((await other.put(0)).error,'rejected');assert.equal(other.calls,0);
});
test('권한 변경과 잘못된 조각 길이는 저장 전에 차단',async()=>{
 const x=resumable(part+1);
 assert.equal((await x.put(0,new Uint8Array(8))).error,'fileSize');
 assert.equal((await x.put(0)).next,part);
 x.acl.push({type:'anyone',role:'reader'});
 assert.equal((await x.put(part)).error,'outsider');assert.equal(x.calls,1);
});

test('올린 파일의 이름을 바꾸고 휴지통으로 옮긴 뒤 되돌린다',async()=>{
 const x=fixture(),d=data();
 await x.upload(d);
 const at={folder,id,kind:'file',confirmed:true};
 assert.equal((await x.run('renameItem',{...at,name:'새 이름/협의.hwpx'})).error,'filename');
 assert.equal((await x.run('renameItem',{...at,kind:'folder',name:'협의'})).error,'missing');
 const renamed=await x.run('renameItem',{...at,name:'협의 자료 고침.hwpx'});
 assert.equal(renamed.file.name,'협의 자료 고침.hwpx');assert.equal(renamed.file.driveId,id);
 assert.deepEqual(await x.run('trashItem',at),{trashed:true});
 assert.equal(x.saved.trashed,true);
 assert.equal((await x.run('renameItem',{...at,name:'다시.hwpx'})).error,'missing');
 assert.equal((await x.run('restoreItem',at)).file.name,'협의 자료 고침.hwpx');
 assert.equal(x.saved.trashed,false);
 assert.equal(x.writes,1);
});

test('지우기는 확인을 거친 휴지통 이동만 하고, 학교 공유 폴더 자체나 다른 곳의 파일·권한 없는 파일은 지우지 못한다',async()=>{
 const x=fixture(),d=data();
 await x.upload(d);
 const at={folder,id,kind:'file',confirmed:true};
 const run=x.run;
 // 확인 없이, 또는 종류를 틀리게 보내면 받지 않는다.
 assert.equal((await run('trashItem',{...at,confirmed:false})).error,'confirm');
 assert.equal((await run('trashItem',{...at,kind:'drive'})).error,'confirm');
 // 학교 공유 폴더 자체는 지울 대상이 될 수 없다(화면에 단추가 없고, 본체도 받지 않는다).
 assert.ok((await run('trashItem',{folder,id:folder,kind:'folder',confirmed:true})).error);
 // 화면이 다른 폴더를 건네면 받지 않는다.
 assert.equal((await run('trashItem',{...at,folder:'someOtherFolder01'})).error,'folder');
 assert.ok((await run('trashItem',{...at,path:['notInsideRoot0001'],folder:'notInsideRoot0001'})).error);
 assert.equal(x.saved.trashed,undefined);
 // 다른 폴더에 있거나 이 앱이 만들지 않은 파일, 구글이 지우기를 허락하지 않는 파일은 그대로 둔다.
 const real=x.saved.parents;x.saved.parents=['elsewhere'];
 assert.equal((await run('trashItem',at)).error,'missing');
 x.saved.parents=real;
 const props=x.saved.appProperties;x.saved.appProperties={};
 assert.equal((await run('trashItem',at)).error,'missing');
 x.saved.appProperties=props;
 x.saved.capabilities.canTrash=false;
 assert.equal((await run('trashItem',at)).error,'noTrash');
 assert.ok(!x.saved.trashed);
 x.saved.capabilities.canTrash=true;
 // 지우기는 trashed 표시만 바꾼다. 영구 삭제 요청은 보내지 않는다.
 assert.deepEqual(await run('trashItem',at),{trashed:true});
 assert.equal(x.saved.trashed,true);
 assert.equal((await run('trashItem',at)).error,'missing');
 assert.equal((await run('restoreItem',at)).file.driveId,id);
 assert.equal(x.saved.trashed,false);
});

test('평가 폴더의 주간업무 번호는 새로 불러와도 유지하고 재시도로 다른 일정에 덮어쓰지 않는다',async()=>{
 const x=fixture(false),eventId=randomUUID(),input={folder,name:'평가',key:randomUUID(),confirmed:true,eventId};
 assert.equal((await x.run('makeFolder',{...input,eventId:'평가'})).error,'confirm');
 const made=await x.run('makeFolder',input);
 assert.equal(made.folder.eventId,eventId);
 assert.equal(x.made.appProperties.wdEvent,eventId);
 assert.deepEqual((await x.run('folderFiles',{folder})).folders,[made.folder]);
 assert.equal((await x.run('makeFolder',{...input,eventId:randomUUID()})).error,'confirm')
});

test('학교 공유 폴더가 일반 드라이브(내 드라이브)의 폴더여도 폴더를 만들고, 올리고, 이름을 바꾸고, 휴지통으로 옮긴다',async()=>{
 const x=fixture(false),d=data();
 // 폴더 만들기: 드라이브에 실제로 만들고 그 번호를 돌려준다. 다시 눌러도 하나만 만든다.
 const input={folder,name:'졸업식',key:randomUUID(),confirmed:true};
 const made=await x.run('makeFolder',input);
 assert.deepEqual(made,{folder:{fid:'fixtureMadeFolder01',name:'졸업식'}});
 assert.deepEqual(x.made.parents,[folder]);assert.equal(x.made.appProperties.wdKind,'folder');
 // 일반 드라이브에서는 '공유 드라이브' 번호 없이, 연결한 계정이 볼 수 있는 곳에서 찾는다.
 assert.equal(x.query.get('corpora'),'user');assert.equal(x.query.get('driveId'),null);
 assert.deepEqual(await x.run('makeFolder',input),made);
 assert.equal((await x.run('makeFolder',{...input,key:randomUUID()})).error,'exists');
 assert.deepEqual((await x.run('folderFiles',{folder})).folders,[{fid:'fixtureMadeFolder01',name:'졸업식'}]);
 // 올리기, 이름 바꾸기, 휴지통, 되돌리기
 const {file}=await x.upload(d);
 assert.equal(file?.driveId,id);
 assert.deepEqual((await x.run('folderFiles',{folder})).files,[file]);
 const at={folder,id,kind:'file',confirmed:true};
 assert.equal((await x.run('renameItem',{...at,name:'고침.hwpx'})).file.name,'고침.hwpx');
 assert.deepEqual(await x.run('trashItem',at),{trashed:true});assert.equal(x.saved.trashed,true);
 assert.equal((await x.run('restoreItem',at)).file.name,'고침.hwpx');
 // 만든 폴더도 휴지통으로 옮긴다(영구 삭제가 아니다).
 assert.deepEqual(await x.run('trashItem',{folder,id:'fixtureMadeFolder01',kind:'folder',confirmed:true}),{trashed:true});
 assert.equal(x.made.trashed,true);
});
test('일반 드라이브의 학교 폴더도 명단 밖 사람·전체 공개가 있으면 막고, 공용 계정은 주인이거나 편집자여야 한다',async()=>{
 const x=fixture(false);
 x.acl.push({type:'anyone',role:'reader'});
 assert.equal((await x.upload(data())).error,'outsider');
 x.acl.pop();x.acl.push({type:'user',role:'writer',emailAddress:'stranger@other.example'});
 assert.equal((await x.run('makeFolder',{folder,name:'자료',key:randomUUID(),confirmed:true})).error,'outsider');
 // 공용 계정을 쓰는 학교: 공용 계정이 폴더에 없으면 막고, 뷰어이면 막고, 주인·편집자이면 된다.
 const manager='drive@school.example';
 for(const [acl,error] of [[[],'manager'],[[{type:'user',role:'reader',emailAddress:manager}],'manager'],
   [[{type:'user',role:'owner',emailAddress:manager}],undefined],[[{type:'user',role:'writer',emailAddress:manager}],undefined]]){
  const y=fixture(false,{sharedDriveManager:manager});
  y.acl.push(...acl);
  assert.equal((await y.run('folderFiles',{folder})).error,error);
 }
 // 공유 드라이브에서는 전과 같이 공용 계정이 '관리자'여야 한다.
 const z=fixture(true,{sharedDriveManager:manager});
 z.acl.push({type:'user',role:'writer',emailAddress:manager});
 assert.equal((await z.run('folderFiles',{folder})).error,'manager');
 z.acl.pop();z.acl.push({type:'user',role:'organizer',emailAddress:manager});
 assert.equal((await z.run('folderFiles',{folder})).error,undefined);
});

test('다운로드는 허용된 학교 파일만, 취소·잘린 파일·권한 변경은 저장하지 않음',async()=>{
 const x=fixture(),d=data(),req={id,folder,confirmed:true};await x.upload(d);
 x.saved.capabilities.canDownload=true;
 x.cancel=true;assert.deepEqual(await x.run('downloadFile',req),{cancel:true});assert.equal(x.reads,undefined);
 x.cancel=false;assert.deepEqual(await x.run('downloadFile',req),{saved:true});assert.deepEqual(x.download,Buffer.from(d.bytes));
 x.corrupt=Buffer.of(1,2,3,4);assert.equal((await x.run('downloadFile',req)).error,'unverified');
 x.saved.capabilities.canDownload=false;assert.equal((await x.run('downloadFile',req)).error,'permission');
 x.saved.parents=['otherFolderId'];assert.equal((await x.run('downloadFile',req)).error,'missing');
 assert.equal(x.reads,2);
});
