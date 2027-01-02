'use strict';
// 내 자료를 본인 구글 드라이브에 올리고 받는다. 권한은 '이 프로그램이 만든 파일만'(drive.file)이라
// 드라이브의 다른 파일은 보지 못한다. 합치는 규칙은 own-merge.cjs에 있다.
// 구글 드라이브에는 ‘내가 읽은 뒤로 바뀌지 않았을 때만 쓰기’가 없다. 파일 하나를 여러 PC가 함께 쓰면 늦게 도착한 저장이 앞의 저장을 통째로 덮는다.
// 그래서 PC마다 자기 파일에만 쓰고, 읽을 때 모든 PC의 파일을 합친다. 저장이 언제 도착해도 다른 PC의 파일은 바뀌지 않는다.
// 다른 PC의 파일은 오래 쓰지 않은 것이라도 치우지 않는다. 목록을 읽은 뒤 치우기까지의 사이에 그 PC가 방금 저장했는지 알 방법이 없다.
// 0.1.112까지의 판이 함께 쓰던 파일(v1)은 읽기만 한다. 이름이 같은 새 형식 파일이 보이면 예전 판은 ‘업데이트해 주세요’라고 알리고 아무것도 쓰지 않는다.
const M=require('./own-merge.cjs');
const FILE='업무 대시보드 내 자료.json',MAX_FILE=8*1024*1024;
const API='https://www.googleapis.com/drive/v3/files',UP='https://www.googleapis.com/upload/drive/v3/files';
const fail=code=>{throw Error(code)};
const CODES=['network','auth','full','denied','busy','newer','large','failed'];
// 부딪혀서 알릴 것. 저장은 됐는데 답만 끊기면 화면에 알리지 못하므로, 파일에 함께 적어 두고 알린 것이 확인될 때까지 다음에 다시 알린다.
function told(x){
  if(!Number.isSafeInteger(x?.at)||!Array.isArray(x.list))return null;
  return {at:x.at,list:x.list.slice(0,20).filter(c=>typeof c?.k==='string'&&typeof c.name==='string').map(c=>({k:c.k.slice(0,170),...(c.kept?{kept:1}:{}),name:c.name.slice(0,60)}))};
}
function drive({key,signal,fetch=global.fetch}){
  async function call(url,init={}){
    let res;
    try{
      res=await fetch(url,{...init,redirect:'error',headers:{Authorization:'Bearer '+key,...init.headers},
        signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
    }catch{fail('network')}
    if(res.ok)return res;
    if(res.status===404)fail('missing');
    if(res.status===401)fail('auth');
    if(res.status===429||res.status>=500)fail('busy');
    let reason='';
    try{reason=(await res.json())?.error?.errors?.[0]?.reason||''}catch{}
    if(res.status===403&&/storageQuotaExceeded|teamDriveFileLimitExceeded/.test(reason))fail('full');
    if(res.status===403&&/rateLimitExceeded|userRateLimitExceeded/.test(reason))fail('busy');
    fail(res.status===403?'denied':'failed');
  }
  const json=async res=>{try{return await res.json()}catch{fail('failed')}};
  const good=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{10,180}$/.test(id);
  // 이 프로그램이 만든 같은 이름의 파일. 먼저 만든 것이 앞에 온다.
  async function find(){
    const out=[];let page='';
    for(let i=0;i<5;i++){
      const q=new URLSearchParams({q:"name='"+FILE+"' and trashed=false and mimeType='application/json' and 'me' in owners",
        orderBy:'createdTime',pageSize:'100',spaces:'drive',fields:'nextPageToken,files(id)',...(page?{pageToken:page}:{})});
      const got=await json(await call(API+'?'+q));
      for(const f of Array.isArray(got.files)?got.files:[])if(good(f?.id))out.push({id:f.id});
      page=typeof got.nextPageToken==='string'?got.nextPageToken:'';
      if(!page)break;
    }
    return out;
  }
  // 빈 파일과 읽을 수 없는 내용은 빈 문서로 본다(드라이브가 예전 판을 보관하므로 덮어써도 되찾을 수 있다).
  // 다만 글이 있는데 다 읽지 못했으면 ‘없다’와 구별해 torn·lost로 알린다. 지운 기록을 못 읽고 지나치면 지운 것이 되살아난다.
  async function read(id){
    const res=await call(API+'/'+id+'?alt=media');
    if(Number(res.headers.get('content-length'))>MAX_FILE)fail('large');
    let text;
    try{text=await res.text()}catch{fail('network')}
    if(text.length>MAX_FILE)fail('large');
    let doc=null;
    try{doc=JSON.parse(text)}catch{}
    const rows=M.remote(doc);
    if(rows==='newer')fail('newer');
    return {rows:rows||Object.create(null),gone:rows?M.tagsIn(doc):[],...M.damage(text,doc,rows),pc:rows&&doc.v>1&&typeof doc.pc==='string'?doc.pc:'',told:rows&&told(doc.told)};
  }
  async function create(){
    const made=await json(await call(API+'?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name:FILE,mimeType:'application/json',description:'업무 대시보드가 여러 PC의 내 할 일과 메모를 맞추는 데 쓰는 파일입니다.'})}));
    if(!good(made.id))fail('failed');
    return made.id;
  }
  const write=async(id,doc)=>{await json(await call(UP+'/'+id+'?uploadType=media&fields=id',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(doc)}))};
  const trash=(id,on=true)=>call(API+'/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:on})});
  // 휴지통에 있는 파일도 번호로는 읽히므로, 지난번에 쓴 파일이 아직 살아 있는지 따로 본다.
  async function alive(id){
    try{return (await json(await call(API+'/'+id+'?fields=id,trashed'))).trashed===false}
    catch(e){if(e?.message==='missing')return false;throw e}
  }
  return {find,read,create,write,trash,alive,good};
}
// 한 번 맞추기. items: 지금 이 PC의 항목, led: 화면이 보관한 장부, file: 지난번에 쓰거나 본 파일 번호(없어도 된다), pc: 이 PC를 가리키는 글자.
// mode: 'drop'(많이 사라진 것을 다른 PC에서도 지운다) · 'fresh'(사라진 것을 지운 것으로 보지 않고 다시 받는다) · 'mine'(백업을 되살린 뒤: 이 PC의 내용을 남긴다) · 'push'(다른 PC의 파일이 상해 물어본 항목을 올린다).
async function run({key,signal,fetch,items,led,held,file,mode,pc,now=Date.now()}){
  try{
    const mine=M.stamp(led,items,now,mode==='fresh',pc);
    if(mode!=='drop'&&mode!=='fresh'&&M.risky(mine.gone,mine.alive))return {hold:mine.gone};
    const d=drive({key,signal,fetch}),files=[];
    // 목록에는 방금 만든 파일이 몇 초 늦게 나타날 수 있어, 지난번에 쓴 파일이 살아 있으면 함께 본다.
    const found=await d.find();
    if(d.good(file)&&!found.some(f=>f.id===file)&&await d.alive(file))found.unshift({id:file});
    for(const f of found)files.push({...f,...await d.read(f.id)});
    // 이 PC가 쓰던 파일. 이 PC만 쓰므로 둘이 생겼어도(만든 직후 목록에 안 보였을 때) 하나로 모아도 안전하다.
    // 지난번에 쓴 파일의 내용을 읽을 수 없게 됐으면 그 파일에 다시 채운다.
    const own=files.filter(f=>f.pc===mine.pc),mark=led?.['#']?.f,broken=own.length?undefined:files.find(f=>f.id===mark&&!f.pc&&!Object.keys(f.rows).length);
    const note=[],docs=files.map(f=>f.rows);
    // 이 PC의 파일이 상했으면 이 PC에 적어 둔 지운 번호로 되살려 다시 쓴다. 적어 둔 것이 없으면 잃었다고 적어, 다른 PC가 모르고 되살리지 않게 한다.
    const ours=own.length?own:broken?[broken]:[],torn=ours.some(f=>f.torn),kept=torn?M.tagsIn({gone:led?.['#']?.g}):[];
    const out=M.merge(mine.led,mine.data,M.fold(docs,note,mine.led),now,held,{docs,note,gone:[...files.flatMap(f=>kept.length&&f.torn&&ours.includes(f)?[]:f.gone),...kept],own:M.fold(own.map(f=>f.rows)),mine:mode==='mine',
      push:mode==='push',torn:files.some(f=>!ours.includes(f)&&(f.torn||f.lost)),mend:torn,lost:!kept.length&&ours.some(f=>f.lost)});
    let id=(own[0]||broken)?.id,last=own[0]?.told;
    const clash=out.clash.slice(0,20);
    if(last&&last.at!==led?.['#']?.n)for(const c of last.list)if(!clash.some(x=>x.k===c.k))clash.push(c);
    if(out.write||own.length>1){
      const made=!id;
      if(made)id=await d.create();
      last=clash.length?{at:now,list:clash}:null;
      await d.write(id,last?{...out.doc,told:last}:out.doc);
      // 막 만든 빈 파일을 예전 판이 쓸모없는 파일로 보고 치웠으면 되돌린다.
      if(made&&!await d.alive(id))await d.trash(id,false);
      for(const f of own)if(f.id!==id)try{await d.trash(f.id)}catch{}
    }
    if(id)out.led['#'].f=id;
    if(last)out.led['#'].n=last.at;
    return {led:out.led,put:out.put,drop:out.drop,file:id||files[0]?.id,at:now,skipped:mine.skipped,...(out.doubt.length?{doubt:out.doubt}:{}),...(clash.length?{clash:clash.slice(0,20)}:{})};
  }catch(e){
    const code=e?.message==='missing'?'busy':e?.message;
    return {error:CODES.includes(code)?code:'failed'};
  }
}
module.exports={FILE,run,drive};
