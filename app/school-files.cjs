'use strict';
// 학교 공유 드라이브 한 곳만 사용. 제출 파일의 본문은 이 요청 동안만 메모리에 둔다.
const {randomUUID,createHash}=require('node:crypto');
const DIR='application/vnd.google-apps.folder';
const fields='id,name,driveId,parents,mimeType,trashed,size,sha256Checksum,modifiedTime,appProperties';
const valid=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{10,180}$/.test(s);
const fail=code=>{throw Object.assign(new Error(code),{code})};
const MAX_FILE=500*1024*1024, PART=8*1024*1024;
const uploadURL='https://www.googleapis.com/upload/drive/v3/files';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

// 업로드 주소는 메인 프로세스에서만 보관한다. 화면에서 주소나 인증 정보를 받지 않는다.
async function sendPart(request,state,meta,x,guard){
  const size=state.size, start=x.offset, end=start+x.bytes.byteLength;
  const fingerprint=sha256(x.bytes);
  if(start!==state.offset||state.pending&&state.pending!==fingerprint)fail('confirm');
  if(state.digest)return;
  if(!state.location){
    const response=await request(new URL(uploadURL+'?uploadType=resumable&supportsAllDrives=true&fields=id'),
      'POST',JSON.stringify(meta),{'Content-Type':'application/json; charset=UTF-8',
        'X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(size)},guard,true);
    const raw=response.headers.get('location');
    if(!raw||!URL.canParse(raw))fail('rejected');
    const dest=new URL(raw);
    if(dest.origin+dest.pathname!==uploadURL||dest.username||dest.password||dest.hash||!dest.searchParams.get('upload_id'))fail('rejected');
    state.location=dest;
  }

  // 응답을 잃은 조각은 서버가 받은 위치부터 잇는다. 해시에 같은 바이트를 두 번 더하지 않는다.
  async function put(probe){
    const headers={'Content-Range':probe?'bytes */'+size:'bytes '+start+'-'+(end-1)+'/'+size,
      'Content-Type':'application/octet-stream'};
    const res=await request(state.location,'PUT',probe?Buffer.alloc(0):x.bytes,headers,guard,true);
    if(res.status===404)return -1;
    if(res.status===308){
      const range=res.headers.get('range');
      if(!range)return 0;
      const m=/^bytes=0-(\d+)$/.exec(range);
      if(!m)fail('unverified');
      const next=Number(m[1])+1;
      if(next>=size)fail('unverified');
      return next;
    }
    if(end!==size||(await res.json()).id!==state.id)fail('unverified');
    return size;
  }
  const retry=!!state.pending;
  state.pending=fingerprint;
  let next=retry?await put(true):start;
  if(next===start)next=await put(false);
  if(next===-1){
    state.offset=0;state.hash=createHash('sha256');state.pending=null;state.location=null;
    return {restart:true,next:0};
  }
  if(next===start)fail('network');
  if(next<start||next>end)fail('unverified');
  state.hash.update(x.bytes.subarray(0,next-start));
  if(next===size){
    state.digest=state.hash.digest('hex');state.hash=null;state.location=null;
    return;
  }
  state.offset=next;state.pending=null;
  return {next};
}
function schoolFiles({api,driveRequest,saveDownload,check,checkDestination,teamAccess,within,base}){
  const attempts=new Map();
  return async function files(op,x){
    const {school,sharedFolder:root}=check();
    const path=x?.path??[];
    if(!valid(root)||!Array.isArray(path)||path.length>20||path.some(id=>!valid(id))||
       new Set([root,...path]).size!==path.length+1)fail('folder');
    const folder=path.at(-1)||root;
    if(x?.folder!==folder)fail('folder');
    const guard=()=>{if(check().sharedFolder!==root)fail('folder')};
    const child=(f,parent,driveId)=>valid(f?.id)&&!f.trashed&&(f.driveId||'')===driveId&&
      f.parents?.length===1&&f.parents[0]===parent&&f.mimeType===DIR&&typeof f.name==='string'&&
      f.appProperties?.wdSchool===school&&f.appProperties.wdKind==='folder';
    // 화면에서 건넨 경로를 신뢰하지 않고 매번 승인된 루트와 실제 상속 관계를 대조한다.
    async function destination(){
      guard();
      const driveId=await checkDestination(root);
      let parent=root;
      for(const id of path){
        const next=await api(base+'/'+id,{supportsAllDrives:true,fields:fields+',capabilities(canAddChildren)'});
        if(!child(next,parent,driveId)||next.id!==id||!next.capabilities?.canAddChildren)fail('folder');
        await teamAccess(id);parent=id;
      }
      guard();return driveId;
    }
    const visible=f=>valid(f?.id)&&!f.trashed&&f.parents?.length===1&&f.parents[0]===folder&&
      f.appProperties?.wdSchool===school&&f.appProperties?.wdKind==='submission'&&typeof f.name==='string';
    const entry=f=>({driveId:f.id,name:f.name,mod:String(f.modifiedTime||'').slice(0,10),
      url:'https://drive.google.com/file/d/'+f.id+'/view'});
    const params={supportsAllDrives:true};
    if(op==='downloadFile'){
      if(x.confirmed!==true||!valid(x.id)||typeof saveDownload!=='function')fail('confirm');
      async function inspect(){
        const driveId=await destination();
        const f=await api(base+'/'+x.id,{...params,fields:fields+',capabilities(canDownload)'});
        if(!visible(f)||f.id!==x.id||(f.driveId||'')!==driveId)fail('missing');
        if(f.capabilities?.canDownload!==true||f.mimeType?.startsWith('application/vnd.google-apps.'))fail('permission');
        if(!Number.isSafeInteger(+f.size)||+f.size<1||+f.size>MAX_FILE)fail('fileSize');
        await teamAccess(x.id);guard();return f
      }
      const f=await inspect();
      return saveDownload(f.name,async write=>{
        const current=await inspect();
        if(current.name!==f.name||current.modifiedTime!==f.modifiedTime||current.size!==f.size||current.sha256Checksum!==f.sha256Checksum)fail('changed');
        const url=new URL(base+'/'+x.id);url.search='alt=media&supportsAllDrives=true';
        const res=await driveRequest(url,'GET',undefined,{},guard,true);
        if(!res.ok||!res.body)fail('network');
        let size=0;const hash=createHash('sha256');
        for await(const chunk of res.body){
          guard();size+=chunk.byteLength;if(size>+f.size)fail('fileSize');
          hash.update(chunk);await write(chunk)
        }
        if(size!==+f.size||f.sha256Checksum&&hash.digest('hex')!==f.sha256Checksum)fail('unverified');
        const end=await inspect();
        if(end.modifiedTime!==f.modifiedTime||end.sha256Checksum!==f.sha256Checksum)fail('changed')
      })
    }
    if(op==='folderFiles'||op==='makeFolder'){
      const creating=op==='makeFolder';
      const validEvent=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
      if(creating&&x.eventId!=null&&!validEvent(x.eventId))fail('confirm');
      const name=typeof x.name==='string'?x.name.trim():'';
      if(creating){
        if(x.confirmed!==true||typeof x.key!=='string'||!/^[a-f0-9-]{36}$/.test(x.key))fail('confirm');
        if(!name||name.length>100||/[\x00-\x1f/\\]/.test(name)||/^\.{1,2}$/.test(name))fail('filename');
        if(path.length===20)fail('depth');
      }
      const driveId=await destination();
      const list=[],folders=[];let pageToken,pages=0;
      do{
        guard();
        const r=await api(base,{...params,...within(driveId),
          q:"'"+folder+"' in parents and trashed = false and (appProperties has { key='wdKind' and value='submission' } or appProperties has { key='wdKind' and value='folder' })",
          orderBy:'modifiedTime desc',fields:'nextPageToken,incompleteSearch,files('+fields+')',
          pageSize:100,...(pageToken?{pageToken}:{})});
        if(r.incompleteSearch||!Array.isArray(r.files))fail('network');
        list.push(...r.files.filter(f=>visible(f)&&(f.driveId||'')===driveId).map(entry));
        folders.push(...r.files.filter(f=>child(f,folder,driveId)));
        pageToken=r.nextPageToken;
        if(pageToken&&++pages>=20)fail('tooMany');
      }while(pageToken);
      guard();
      const describe=f=>({fid:f.id,name:f.name,...(validEvent(f.appProperties?.wdEvent)?{eventId:f.appProperties.wdEvent}:{})});
      if(!creating)return {files:list,folders:folders.map(describe)};
      const match=folders.find(f=>f.appProperties.wdKey===x.key);
      if(match&&(match.name!==name||match.appProperties.wdEvent!==x.eventId))fail('confirm');
      if(!match&&folders.some(f=>f.name.trim()===name))fail('exists');
      const created=match||await api(base,{...params,fields},'POST',{name,mimeType:DIR,parents:[folder],
        appProperties:{wdSchool:school,wdKind:'folder',wdKey:x.key,...(x.eventId?{wdEvent:x.eventId}:{})}},undefined,guard);
      if(!child(created,folder,driveId)||created.name!==name||created.appProperties.wdKey!==x.key||created.appProperties.wdEvent!==x.eventId)fail('unverified');
      await teamAccess(created.id);guard();
      return {folder:describe(created)};
    }
    if(op==='renameItem'||op==='trashItem'||op==='restoreItem'){
      // 이 앱으로 만든 파일과 폴더만, 지금 열어 둔 폴더 안에서만 바꾼다. 지우기는 드라이브 휴지통으로 옮긴다.
      const dir=x.kind==='folder',back=op==='restoreItem';
      if(x.confirmed!==true||!valid(x.id)||!['file','folder'].includes(x.kind))fail('confirm');
      const name=typeof x.name==='string'?x.name.trim():'';
      if(op==='renameItem'&&(!name||name.length>(dir?100:200)||/[\x00-\x1f/\\]/.test(name)||/^\.{1,2}$/.test(name)))fail('filename');
      const driveId=await destination();
      const item=await api(base+'/'+x.id,{...params,fields:fields+',capabilities(canRename,canTrash,canUntrash)'})
        .catch(e=>{if(e?.code==='permission')fail('missing');throw e});
      const ours=f=>f?.id===x.id&&(f.driveId||'')===driveId&&f.parents?.length===1&&f.parents[0]===folder&&
        typeof f.name==='string'&&f.appProperties?.wdSchool===school&&
        f.appProperties.wdKind===(dir?'folder':'submission')&&(f.mimeType===DIR)===dir;
      if(!ours(item)||!!item.trashed!==back)fail('missing');
      const describe=f=>dir?{folder:{fid:f.id,name:f.name}}:{file:entry(f)};
      if(op==='renameItem'){
        if(item.name===name)return describe(item);
        if(!item.capabilities?.canRename)fail('noEdit');
        if(dir){
          const same=await api(base,{...params,...within(driveId),pageSize:10,
            q:"'"+folder+"' in parents and trashed = false and name = '"+name.replace(/[\\']/g,'\\$&')+"' and appProperties has { key='wdKind' and value='folder' }",
            fields:'incompleteSearch,files('+fields+')'});
          if(same.incompleteSearch||!Array.isArray(same.files))fail('network');
          if(same.files.some(f=>f.id!==x.id&&child(f,folder,driveId)&&f.name.trim()===name))fail('exists');
        }
      }else if(!item.capabilities?.[back?'canUntrash':'canTrash'])fail('noTrash');
      guard();
      const saved=await api(base+'/'+x.id,{...params,fields},'PATCH',
        op==='renameItem'?{name}:{trashed:!back},undefined,guard);
      if(!ours(saved)||(op==='renameItem'?saved.name!==name||saved.trashed:!!saved.trashed===back))fail('unverified');
      if(op==='trashItem')return {trashed:true};
      await teamAccess(x.id);guard();
      return describe(saved);
    }
    if(op==='forgetUpload'){attempts.delete(x.key);return {}}
    if(op!=='uploadFile'||x.confirmed!==true||typeof x.key!=='string'||!/^[a-f0-9-]{36}$/.test(x.key))fail('confirm');
    if(typeof x.name!=='string'||!x.name.trim()||x.name.length>200||/[\x00-\x1f/\\]/.test(x.name))fail('filename');
    if(!(x.bytes instanceof Uint8Array)||!x.bytes.byteLength)fail('fileSize');
    const big=x.total!==undefined, size=big?x.total:x.bytes.byteLength;
    if(big){
      if(!Number.isSafeInteger(size)||size<=5000000||size>MAX_FILE||!Number.isSafeInteger(x.offset)||
        x.offset<0||x.offset>=size||x.bytes.byteLength!==Math.min(PART,size-x.offset))fail('fileSize');
    }else if(size>5000000)fail('fileSize');
    const digest=big?null:sha256(x.bytes);
    let state=attempts.get(x.key);
    if(state&&(state.path!==path.join('/')||state.name!==x.name||state.size!==size||state.folder!==folder||(!big&&state.digest!==digest)))fail('confirm');
    if(!state){
      if(big&&x.offset!==0)fail('confirm');
      const {ids}=await api(base+'/generateIds',{count:1,space:'drive'});
      if(!valid(ids?.[0]))fail('rejected');
      state={id:ids[0],name:x.name,digest,folder,path:path.join('/'),size,offset:0,hash:big?createHash('sha256'):null};
      attempts.set(x.key,state);
    }
    const {id}=state;
    const meta={id,name:x.name,parents:[folder],appProperties:{wdSchool:school,wdKind:'submission',wdKey:x.key}};
    // 처음, 재시도, 마지막 조각 및 장시간 전송 중에 공유 권한을 다시 확인한다.
    if(!state.checked||state.pending||!state.location||x.offset+x.bytes.length===size||Date.now()-state.checked>30000){
      state.driveId=await destination();
      state.checked=Date.now();
    }
    const {driveId}=state;
    if(big){
      const pending=await sendPart(driveRequest,state,meta,x,guard);
      if(pending)return pending;
    }else{
      const bytes=x.bytes;
      const boundary='wd-'+randomUUID();
      const body=Buffer.concat([
        Buffer.from('--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+
          '\r\n--'+boundary+'\r\nContent-Type: application/octet-stream\r\n\r\n'),
        bytes,Buffer.from('\r\n--'+boundary+'--\r\n')
      ]);
      guard();
      try{
        const sent=await api(uploadURL,
          {...params,uploadType:'multipart',fields:'id'},'POST',body,'multipart/related; boundary='+boundary,guard);
        if(sent.id!==id)fail('unverified');
      }catch(e){if(e.code!=='duplicate')throw e}
    }
    const saved=await api(base+'/'+id,{...params,fields});
    if(!visible(saved)||saved.id!==id||(saved.driveId||'')!==driveId||saved.name!==x.name||
      saved.appProperties.wdKey!==x.key||Number(saved.size)!==size||saved.sha256Checksum!==state.digest)fail('unverified');
    await teamAccess(id);
    guard();
    return {file:entry(saved)};
  };
}
module.exports={schoolFiles};
