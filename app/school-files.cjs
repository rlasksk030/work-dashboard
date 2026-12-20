'use strict';
// 학교 공유 드라이브 한 곳만 사용. 제출 파일의 본문은 이 요청 동안만 메모리에 둔다.
const {randomUUID,createHash}=require('node:crypto');
const fields='id,name,driveId,parents,trashed,size,sha256Checksum,modifiedTime,appProperties';
const valid=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{10,180}$/.test(s);
const fail=code=>{throw Object.assign(new Error(code),{code})};
function schoolFiles({api,check,checkDestination,teamAccess,base}){
  const attempts=new Map();
  return async function files(op,x){
    const {school,sharedFolder:folder}=check();
    if(!valid(folder)||x?.folder!==folder)fail('folder');
    const guard=()=>{if(check().sharedFolder!==folder)fail('folder')};
    const visible=f=>valid(f?.id)&&!f.trashed&&f.parents?.length===1&&f.parents[0]===folder&&
      f.appProperties?.wdSchool===school&&f.appProperties?.wdKind==='submission'&&typeof f.name==='string';
    const entry=f=>({driveId:f.id,name:f.name,mod:String(f.modifiedTime||'').slice(0,10),
      url:'https://drive.google.com/file/d/'+f.id+'/view'});
    const params={supportsAllDrives:true};
    if(op==='folderFiles'){
      const driveId=await checkDestination(folder);
      const list=[];let pageToken,pages=0;
      do{
        guard();
        const r=await api(base,{...params,corpora:'drive',driveId,includeItemsFromAllDrives:true,
          q:"'"+folder+"' in parents and trashed = false and appProperties has { key='wdKind' and value='submission' }",
          orderBy:'modifiedTime desc',fields:'nextPageToken,incompleteSearch,files('+fields+')',
          pageSize:100,...(pageToken?{pageToken}:{})});
        if(r.incompleteSearch||!Array.isArray(r.files))fail('network');
        list.push(...r.files.filter(f=>visible(f)&&f.driveId===driveId).map(entry));
        pageToken=r.nextPageToken;
        if(pageToken&&++pages>=20)fail('tooMany');
      }while(pageToken);
      guard();return {files:list};
    }
    if(op!=='uploadFile'||x.confirmed!==true||typeof x.key!=='string'||!/^[a-f0-9-]{36}$/.test(x.key))fail('confirm');
    if(typeof x.name!=='string'||!x.name.trim()||x.name.length>200||/[\x00-\x1f/\\]/.test(x.name))fail('filename');
    if(!(x.bytes instanceof Uint8Array)||!x.bytes.length||x.bytes.length>5000000)fail('fileSize');
    const bytes=Buffer.from(x.bytes);
    const digest=createHash('sha256').update(bytes).digest('hex');
    const previous=attempts.get(x.key);
    if(previous&&(previous.name!==x.name||previous.sha!==digest||previous.folder!==folder))fail('confirm');
    // 응답을 잃은 경우에도 같은 ID로만 다시 시도한다. 기존 파일을 덮어쓰지 않는다.
    if(!previous){
      const {ids}=await api(base+'/generateIds',{count:1,space:'drive'});
      if(!valid(ids?.[0]))fail('rejected');
      attempts.set(x.key,{id:ids[0],name:x.name,sha:digest,folder});
    }
    const {id}=attempts.get(x.key);
    const driveId=await checkDestination(folder);
    const meta={id,name:x.name,parents:[folder],appProperties:{wdSchool:school,wdKind:'submission',wdKey:x.key}};
    const boundary='wd-'+randomUUID();
    const body=Buffer.concat([
      Buffer.from('--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+
        '\r\n--'+boundary+'\r\nContent-Type: application/octet-stream\r\n\r\n'),
      bytes,Buffer.from('\r\n--'+boundary+'--\r\n')
    ]);
    guard();
    try{
      const sent=await api('https://www.googleapis.com/upload/drive/v3/files',
        {...params,uploadType:'multipart',fields:'id'},'POST',body,'multipart/related; boundary='+boundary,guard);
      if(sent.id!==id)fail('unverified');
    }catch(e){if(e.code!=='duplicate')throw e}
    const saved=await api(base+'/'+id,{...params,fields});
    if(!visible(saved)||saved.id!==id||saved.driveId!==driveId||saved.name!==x.name||
      saved.appProperties.wdKey!==x.key||Number(saved.size)!==bytes.length||saved.sha256Checksum!==digest)fail('unverified');
    await teamAccess(id);
    guard();
    return {file:entry(saved)};
  };
}
module.exports={schoolFiles};
