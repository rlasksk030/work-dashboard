'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');
const {schoolSheets}=require('../app/school-sheets.cjs');
const folder='fixtureSchoolFolder',id='fixtureSchoolFile',driveId='fixtureSharedDrive';
const user={email:'one@school.example',clientId:'example',school:'test',expires:Date.now()+60000};
const data=()=>({folder,key:randomUUID(),bytes:new Uint8Array([0,1,255,2]),name:'협의 자료.hwpx',confirmed:true});
function fixture(){
 const cfg={...user,sheets:true,sharedFolder:folder,members:new Map([[user.email,{}]])};
 const x={ids:0,writes:0,acl:[{type:'user',role:'writer',emailAddress:user.email}]};
 const ok=result=>({ok:true,status:200,json:async()=>result});
 async function send(url,opts){
  const route=url.pathname;
  if(route.endsWith('/generateIds')){x.ids++;return ok({ids:[id]})}
  if(route.endsWith('/permissions'))return ok({permissions:x.acl});
  if(route.endsWith('/'+folder))return ok({id:folder,driveId,mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}});
  if(route.startsWith('/upload/')){
   x.writes++;
   if(x.saved)return {status:409,ok:false};
   x.url=url;x.opts=opts;
   const boundary=opts.headers['Content-Type'].split('boundary=')[1];
   const parts=opts.body.toString('latin1').split('--'+boundary);
   const meta=JSON.parse(Buffer.from(parts[1].split('\r\n\r\n')[1],'latin1').toString());
   x.binary=Buffer.from(parts[2].split('\r\n\r\n')[1].slice(0,-2),'latin1');
   x.saved={...meta,driveId,size:String(x.binary.length),sha256Checksum:createHash('sha256').update(x.binary).digest('hex'),...x.override};
   if(x.lose)throw Error('lost response');
   return ok({id});
  }
  if(route.endsWith('/'+id))return ok(x.saved);
  if(route.endsWith('/files'))return ok({files:[x.saved,{...x.saved,id:'unrelatedFile',parents:['elsewhere']},{...x.saved,appProperties:{}}]});
  throw Error('unknown');
 }
 const login={readConfig:()=>cfg,fileToken:async()=>({key:'test',until:Date.now()+5000})};
 x.run=schoolSheets({login,user,active:()=>!x.inactive,signal:new AbortController().signal,send});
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
 assert.equal((await x.upload(data())).error,'folder');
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
