'use strict';
// 내 자료를 본인 구글 드라이브의 파일 하나에 올리고 받는다. 권한은 '이 프로그램이 만든 파일만'(drive.file)이라
// 드라이브의 다른 파일은 보지 못한다. 합치는 규칙은 own-merge.cjs에 있다.
const M=require('./own-merge.cjs');
const FILE='업무 대시보드 내 자료.json',MAX_FILE=8*1024*1024;
const API='https://www.googleapis.com/drive/v3/files',UP='https://www.googleapis.com/upload/drive/v3/files';
const fail=code=>{throw Error(code)};
const CODES=['network','auth','full','denied','busy','newer','large','failed'];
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
    const q=new URLSearchParams({q:"name='"+FILE+"' and trashed=false and mimeType='application/json' and 'me' in owners",
      orderBy:'createdTime',pageSize:'10',spaces:'drive',fields:'files(id,size)'});
    const got=await json(await call(API+'?'+q));
    return (Array.isArray(got.files)?got.files:[]).map(f=>f?.id).filter(good);
  }
  // 빈 파일과 읽을 수 없는 내용은 빈 문서로 본다(드라이브가 예전 판을 보관하므로 덮어써도 되찾을 수 있다).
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
    return rows||Object.create(null);
  }
  async function create(){
    const made=await json(await call(API+'?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name:FILE,mimeType:'application/json',description:'업무 대시보드가 여러 PC의 내 할 일과 메모를 맞추는 데 쓰는 파일입니다.'})}));
    if(!good(made.id))fail('failed');
    return made.id;
  }
  const write=(id,doc)=>call(UP+'/'+id+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(doc)});
  const trash=id=>call(API+'/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});
  // 휴지통에 있는 파일도 번호로는 읽히므로, 지난번에 쓴 파일이 아직 살아 있는지 따로 본다.
  async function alive(id){
    try{return (await json(await call(API+'/'+id+'?fields=id,trashed'))).trashed===false}
    catch(e){if(e?.message==='missing')return false;throw e}
  }
  return {find,read,create,write,trash,alive,good};
}
// 한 번 맞추기. items: 지금 이 PC의 항목, led: 화면이 보관한 장부, file: 지난번에 쓴 파일 번호(없어도 된다).
// mode: 'drop'(많이 사라진 것을 다른 PC에서도 지운다) · 'fresh'(사라진 것을 지운 것으로 보지 않고 다시 받는다).
async function run({key,signal,fetch,items,led,held,file,mode,now=Date.now()}){
  try{
    const mine=M.stamp(led,items,now,mode==='fresh');
    if(mode!=='drop'&&mode!=='fresh'&&M.risky(mine.gone,mine.alive))return {hold:mine.gone};
    const d=drive({key,signal,fetch});
    // 목록에는 방금 만든 파일이 몇 초 늦게 나타날 수 있어, 지난번에 쓴 파일이 살아 있으면 함께 본다.
    let ids=await d.find();
    if(d.good(file)&&!ids.includes(file)&&await d.alive(file))ids=[file,...ids];
    const docs=[];
    for(const id of ids)docs.push(await d.read(id));
    const out=M.merge(mine.led,mine.data,M.fold(docs),now,held);
    let id=ids[0];
    if(!id){id=await d.create();await d.write(id,out.doc)}
    else if(out.write||ids.length>1)await d.write(id,out.doc);
    // 같은 이름의 파일이 더 있으면 내용을 첫 파일에 모은 뒤 나머지를 휴지통으로 옮긴다.
    for(const extra of ids.slice(1))try{await d.trash(extra)}catch{}
    return {led:out.led,put:out.put,drop:out.drop,file:id,at:now,skipped:mine.skipped};
  }catch(e){
    const code=e?.message==='missing'?'busy':e?.message;
    return {error:CODES.includes(code)?code:'failed'};
  }
}
module.exports={FILE,run,drive};
