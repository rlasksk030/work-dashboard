'use strict';
// 비상연락망, 학교 계정 안내, 아이디·비밀번호를 승인된 선생님들 PC에서도 봅니다(나나 결정 2026-12-25).
// 학교 공유 폴더에는 암호화한 파일 하나만 올립니다. 여는 열쇠는 그 파일의 appProperties(이 앱만 읽는 칸)에 두어,
// 구글 드라이브에서 파일을 직접 열거나 내려받아도 내용이 보이지 않습니다. 저장할 때마다 열쇠를 새로 만들어 지난 판도 열리지 않습니다.
// 각 PC는 받은 내용을 전과 같은 자리(school-locks, school-docs)에 그 Windows 사용자만 풀 수 있게 보관합니다.
// 값을 가려 두는 것, 볼 때마다 기록한 다음에만 돌려주는 것, 관리자만 고치는 것은 그대로입니다.
const {randomBytes,randomUUID,createCipheriv,createDecipheriv,createHash}=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const {access}=require('./school-locks.cjs');
const {docs,fileKind,SLOTS}=require('./school-docs.cjs');
const fail=code=>{throw Object.assign(Error(code),{code})};
const UPLOAD='https://www.googleapis.com/upload/drive/v3/files',SHEET='application/vnd.google-apps.spreadsheet';
const valid=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{10,180}$/.test(s);
const MAX=40*1024*1024,SHARED=['contacts','accounts'],SEEN=['보기','복사','파일로 저장'];
const aad=school=>Buffer.from('wd-safe|'+school);

function seal(value,school){
  const key=randomBytes(32),iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(aad(school));
  const body=Buffer.concat([c.update(gzipSync(Buffer.from(JSON.stringify(value)))),c.final()]);
  return {key:key.toString('base64url'),bytes:Buffer.concat([iv,c.getAuthTag(),body])};
}
function unseal(bytes,key,school){
  const d=createDecipheriv('aes-256-gcm',Buffer.from(key,'base64url'),bytes.subarray(0,12));
  d.setAAD(aad(school));d.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(gunzipSync(Buffer.concat([d.update(bytes.subarray(28)),d.final()]),{maxOutputLength:MAX}).toString());
}
// 다른 PC에서 온 내용이라 모양을 모두 확인하고, 쓰는 칸만 옮겨 담습니다.
function clean(x){
  const str=(v,n)=>typeof v==='string'&&v.length<=n;
  if(!x||!Array.isArray(x.items)||x.items.length>1000||typeof x.docs!=='object'||!x.docs)fail('unverified');
  const items=x.items.map(i=>{
    if(!str(i?.id,60)||!i.id||!str(i.name,160)||!str(i.kind,20)||!str(i.value,2048))fail('unverified');
    return {id:i.id,name:i.name,kind:i.kind,value:i.value};
  });
  if(new Set(items.map(i=>i.id)).size!==items.length)fail('unverified');
  const kept={};
  for(const slot of SHARED){
    const d=x.docs[slot];if(!d)continue;
    if(!str(d.name,200)||/[\x00-\x1f/\\]/.test(d.name)||!str(d.data,14*1024*1024)||!str(d.text,200000)||!str(d.at,40)||!str(d.by,254))fail('unverified');
    const bytes=Buffer.from(d.data,'base64'),type=fileKind(bytes,d.name);
    if(!type)fail('unverified');
    kept[slot]={name:d.name,type,size:bytes.byteLength,at:d.at,by:d.by,data:d.data,text:d.text};
  }
  return {items,docs:kept};
}

/* 학교 공유 폴더 쪽: 파일 하나를 찾고, 읽고, 통째로 바꿉니다. */
function safeFolder({api,driveRequest,check,checkDestination,teamAccess,within,base,sheets,user,manager=()=>false,pick}){
  const fields='id,name,driveId,parents,mimeType,trashed,size,appProperties',params={supportsAllDrives:true};
  const admin=()=>{if(user.role!=='admin')fail('permission')};
  // 쓰는 도중에 학교 설정의 공유 폴더가 바뀌면 멈춥니다.
  const place=()=>{
    const {school,sharedFolder:root,sheets:on}=check();
    if(!on)fail('disabled');
    if(!valid(root))fail('folder');
    return {school,root,guard:()=>{if(check().sharedFolder!==root)fail('folder')}};
  };
  const ours=(f,kind,at)=>valid(f?.id)&&!f.trashed&&!!f.parents?.includes(at.root)&&f.appProperties?.wdKind===kind&&f.appProperties.wdSchool===at.school;
  // 구글은 이 앱에 ‘그 계정으로 만들었거나 고른 파일’만 보여 줍니다(drive.file). 관리자가 만든 파일이 다른 선생님 계정에서는
  // 안 보일 수 있어, 학교 폴더의 appProperties(앱 전용 칸)에 파일 번호를 적어 둡니다. 안 보이면 선생님이 구글에서 한 번 고릅니다.
  const HINT={safe:'wdFileSafe',safelog:'wdFileLog',duty:'wdFileDuty'},told={},open=new Set();
  const board=async at=>(await api(base+'/'+at.root,{...params,fields:'id,appProperties'}))?.appProperties||{};
  // 적어 두지 못해도 하던 일(저장)은 막지 않습니다. 다음에 맞출 때 다시 적습니다.
  async function tell(kind,id){
    if(user.role!=='admin'||told[kind]===id)return;
    try{
      const at=place();
      if(((await board(at))[HINT[kind]]||null)!==id)
        await api(base+'/'+at.root,{...params,fields:'id'},'PATCH',{appProperties:{[HINT[kind]]:id}},undefined,at.guard);
      told[kind]=id;
    }catch{}
  }
  // 적혀 있는데 이 계정에서는 안 보이는 파일들. 공용 계정에서 안 보이면 지운 것이므로 고르라고 하지 않습니다.
  async function wanted(){
    const at=place();
    await checkDestination(at.root);
    if(manager())return [];
    const notes=await board(at),list=[];
    for(const key of Object.values(HINT)){
      const id=notes[key];
      if(!valid(id)||open.has(id))continue;
      try{await api(base+'/'+id,{...params,fields:'id'});open.add(id)}
      catch(e){if(e?.code!=='permission')throw e;list.push(id)}
    }
    at.guard();
    return list;
  }
  async function link(){
    const ids=await wanted();
    if(ids.length)await pick(ids);
    return (await wanted()).length;
  }
  // 한 번 찾은 파일은 번호로 바로 읽습니다. 드라이브 검색은 방금 바뀐 것을 늦게 보여 줄 때가 있습니다.
  const known={};
  async function find(kind,at){
    const driveId=await checkDestination(at.root);
    if(known[kind]){
      const f=await api(base+'/'+known[kind],{...params,fields}).catch(e=>{if(e?.code==='permission')return null;throw e});
      if(ours(f,kind,at)&&f.id===known[kind]){await teamAccess(f.id);at.guard();return f}
      delete known[kind];
    }
    const r=await api(base,{...params,...within(driveId),pageSize:10,orderBy:'createdTime',
      q:"'"+at.root+"' in parents and trashed = false and appProperties has { key='wdKind' and value='"+kind+"' }",
      fields:'nextPageToken,incompleteSearch,files('+fields+')'});
    if(r.incompleteSearch||!Array.isArray(r.files))fail('network');
    const list=r.files.filter(f=>ours(f,kind,at));
    // 둘이면 어느 것이 맞는지 알 수 없으므로 읽지도 쓰지도 않습니다.
    if(list.length>1||r.nextPageToken)fail('duplicate');
    if(!list[0]){
      const id=(await board(at))[HINT[kind]];
      if(valid(id)&&!manager()){
        // 다른 관리자가 만든 파일이 있는데 이 계정에서만 안 보이는 것이면, 없는 줄 알고 하나 더 만들지 않습니다.
        const f=await api(base+'/'+id,{...params,fields}).catch(e=>{if(e?.code==='permission')fail('safePick');throw e});
        if(ours(f,kind,at))list.push(f);
      }
    }
    if(list[0]){await teamAccess(list[0].id);known[kind]=list[0].id}
    at.guard();
    return list[0]||null;
  }
  const revOf=f=>f?.appProperties?.wdRev||'';
  // rev가 전에 받은 것과 같으면 내용은 내려받지 않습니다.
  async function pull(rev,again=false){
    let at,f;
    try{at=place();f=await find('safe',at)}catch(e){if(e?.code==='safePick')return {pick:true};throw e}
    if(!f){if(manager())await tell('safe',null);return {missing:true,rev:''}}
    const off=f.appProperties.wdOff==='1';
    // 멈춘 파일은 고르라고 하지 않게 적어 둔 번호를 지웁니다.
    await tell('safe',off?null:f.id);
    if(off)return {off:true,rev:revOf(f)};
    if(rev&&rev===revOf(f))return {same:true,rev};
    if(!(Number(f.size)>28)||Number(f.size)>MAX)fail('unverified');
    const url=new URL(base+'/'+f.id);url.search=new URLSearchParams({...params,alt:'media'});
    const res=await driveRequest(url,'GET',undefined,{},at.guard,true);
    let bundle;
    try{bundle=clean(unseal(Buffer.from(await res.arrayBuffer()),f.appProperties.wdSeal||'',at.school))}
    catch{
      // 읽는 사이에 관리자가 바꿨으면 열쇠와 내용이 어긋납니다. 한 번만 다시 읽습니다.
      if(!again)return pull(rev,true);
      fail('unverified');
    }
    at.guard();
    return {rev:revOf(f),bundle};
  }
  // 내용과 열쇠를 한 요청으로 함께 바꿉니다. 전에 본 판(rev)과 다르면 쓰지 않습니다.
  async function push(bundle,rev){
    admin();
    const at=place(),f=await find('safe',at);
    if(revOf(f)!==(rev||''))fail('changed');
    const off=!bundle,{key,bytes}=seal(off?{items:[],docs:{}}:clean(bundle),at.school),next=randomUUID();
    if(bytes.byteLength>MAX)fail('fileSize');
    const meta={name:'업무 대시보드 학교 자료 (암호화됨 · 지우지 마세요)',
      appProperties:{wdSchool:at.school,wdKind:'safe',wdRev:next,wdSeal:key,wdOff:off?'1':'0'},...(f?{}:{parents:[at.root]})};
    const url=UPLOAD+(f?'/'+f.id:''),start=await driveRequest(new URL(url+'?uploadType=resumable&supportsAllDrives=true&fields=id'),f?'PATCH':'POST',
      JSON.stringify(meta),{'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':'application/octet-stream',
        'X-Upload-Content-Length':String(bytes.byteLength)},at.guard,true);
    const raw=start.headers.get('location');
    if(!raw||!URL.canParse(raw))fail('rejected');
    const to=new URL(raw);
    if(to.origin+to.pathname!==url||to.username||to.password||to.hash||!to.searchParams.get('upload_id'))fail('rejected');
    // 올리기 바로 앞에서 한 번 더 봅니다. 그사이 다른 관리자가 저장했으면 덮지 않고 멈춥니다.
    const now=await find('safe',at);
    if(now?.id!==f?.id||revOf(now)!==(rev||''))fail('changed');
    const done=await driveRequest(to,'PUT',bytes,{'Content-Type':'application/octet-stream'},at.guard,true);
    if([308,404].includes(done.status))fail('network');
    const {id}=await done.json();
    if(!valid(id)||f&&id!==f.id)fail('unverified');
    known.safe=id;
    const saved=await find('safe',at);
    if(!saved||saved.id!==id||revOf(saved)!==next||Number(saved.size)!==bytes.byteLength)fail('unverified');
    await tell('safe',off?null:id);
    return {rev:next};
  }
  // 누가 언제 무엇을 봤는지만 적는 표. 값은 적지 않습니다. 줄을 더하기만 하므로 여러 PC가 함께 적어도 겹쳐 쓰지 않습니다.
  async function log(rows){
    const at=place();let f=await find('safelog',at);
    if(!f){
      if(user.role!=='admin')fail('missing');
      f=await api(base,{...params,fields},'POST',{name:'업무 대시보드 열어 본 기록 (지우지 마세요)',mimeType:SHEET,parents:[at.root],
        appProperties:{wdSchool:at.school,wdKind:'safelog'}},undefined,at.guard);
      if(!valid(f?.id))fail('unverified');
      known.safelog=f.id;await teamAccess(f.id);
    }
    await tell('safelog',f.id);
    if(rows.length)await api(sheets+f.id+'/values/A1:append',{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'},'POST',
      {majorDimension:'ROWS',values:rows.map(x=>[x.at,x.who,x.name,x.act])},undefined,at.guard);
  }
  async function readLog(){
    admin();
    const f=await find('safelog',place());if(!f)return [];
    const {values}=await api(sheets+f.id+'/values/'+encodeURIComponent('A:D'),{valueRenderOption:'FORMATTED_VALUE'});
    return (values||[]).filter(r=>Array.isArray(r)&&Number.isFinite(Date.parse(r[0]))).slice(-100)
      .map(r=>({at:String(r[0]),who:String(r[1]||''),name:String(r[2]||''),act:String(r[3]||'')}));
  }
  return {pull,push,log,readLog,tell,wanted,link};
}

/* 이 PC 쪽: 전부터 있던 잠금 정보와 학교 기본 자료를 폴더의 것과 맞춥니다.
   stores: {locks, index, file(slot,gen), state} 모두 이 Windows 사용자만 풀 수 있는 보관함.
   state: on 함께 보는 중, rev 마지막으로 맞춘 판, ids {자료 번호: 'own'|'got'}, docs {칸: {mark, mine}}, unsent 아직 못 보낸 열람 기록. */
const mark=d=>createHash('sha256').update(JSON.stringify([d.name,d.at,d.data,d.text])).digest('hex');
const blank=()=>({on:false,rev:'',ids:{},docs:{},unsent:[]});
// 여러 창구가 한꺼번에 폴더를 바꾸지 않게 학교마다 한 줄로 세웁니다. 보기와 복사는 줄을 서지 않습니다.
const queues=new Map();
function together({stores,user,remote,school}){
  const line=job=>{
    const now=(queues.get(school)||Promise.resolve()).catch(()=>{}).then(job);
    queues.set(school,now);return now;
  };
  const admin=user?.role==='admin';
  const state=()=>({...blank(),...(stores.state.read()||{})});
  const put=change=>{const s={...state(),...change};stores.state.write(s);return s};
  const lockData=()=>stores.locks.read()||{items:[],log:[]};
  const docData=()=>stores.index.read()||{slots:{},log:[]};
  const docBody=(view,slot)=>{
    const now=(view.index.read()||{slots:{}}).slots[slot]?.current,body=now&&view.file(slot,'current').read();
    return body?{name:now.name,type:now.type,size:now.size,at:now.at,by:now.by,data:body.data,text:body.text||''}:null;
  };
  // 폴더에서 받은 것을 이 PC에 담습니다. 이 PC에만 있던 것은 그대로 둡니다.
  function adopt({items,docs:files},rev){
    const s=state(),data=lockData(),got=new Set(items.map(i=>i.id));
    const mine=data.items.filter(i=>!got.has(i.id)&&!s.ids[i.id]);
    const ids=Object.fromEntries(items.map(i=>[i.id,s.ids[i.id]||(data.items.some(x=>x.id===i.id)?'own':'got')]));
    stores.locks.write({...data,items:[...items,...mine]});
    const index=docData(),marks={};
    for(const slot of SHARED){
      const next=files[slot],kept=index.slots[slot]||(index.slots[slot]={current:null,previous:null}),was=s.docs[slot];
      const now=docBody(stores,slot);
      if(next){
        marks[slot]={mark:mark(next),mine:was?was.mine:!!now&&mark(now)===mark(next)};
        if(now&&mark(now)===mark(next))continue;
        // 이 PC에서 넣은 파일은 ‘되돌리기’ 자리에 남깁니다.
        if(now&&(!was||was.mine)){stores.file(slot,'previous').write(stores.file(slot,'current').read());kept.previous=kept.current}
        stores.file(slot,'current').write({data:next.data,text:next.text});
        kept.current={name:next.name,type:next.type,size:next.size,at:next.at,by:next.by};
      }else if(was&&now){
        if(was.mine){stores.file(slot,'previous').write(stores.file(slot,'current').read());kept.previous=kept.current}
        stores.file(slot,'current').clear();kept.current=null;
      }
    }
    stores.index.write(index);
    put({on:true,rev,ids,docs:marks});
  }
  // 함께 보기를 멈췄을 때: 다른 PC에서 받은 것만 지우고, 이 PC에서 넣은 것은 남깁니다.
  function release(rev){
    const s=state(),data=lockData();
    if(Object.values(s.ids).includes('got'))stores.locks.write({...data,items:data.items.filter(i=>s.ids[i.id]!=='got')});
    const index=docData();let touched=false;
    for(const slot of SHARED)if(s.docs[slot]&&!s.docs[slot].mine&&index.slots[slot]?.current){
      stores.file(slot,'current').clear();index.slots[slot].current=null;touched=true;
    }
    if(touched)stores.index.write(index);
    put({on:false,rev,ids:{},docs:{}});
  }
  async function pull(){
    const s=state(),r=await remote.pull(s.on?s.rev:'');
    // 관리자가 올린 파일이 있는데 이 계정에서는 안 보인다. 한 번 골라야 한다. 받아 둔 것은 그대로 둔다.
    if(r.pick||r.same)return false;
    if(r.bundle){adopt(r.bundle,r.rev);return true}
    if(r.off){const was=s.on||Object.keys(s.ids).length>0;if(was||s.rev!==r.rev)release(r.rev);return was}
    // 파일이 보이지 않는다(드라이브에서 지웠거나 옮겼다). 받아 둔 것은 지우지 않는다. 관리자가 다시 보이게 할 수 있다.
    if(s.on||s.rev)put({on:false,rev:''});
    return s.on;
  }
  async function flush(){
    const {unsent,on}=state();
    if(!on||!unsent.length)return;
    const sending=unsent.slice(0,100);
    await remote.log(sending);
    const gone=new Set(sending.map(x=>JSON.stringify(x)));
    put({unsent:state().unsent.filter(x=>!gone.has(JSON.stringify(x)))});
  }
  // 실제 보관함을 건드리지 않고 먼저 해 보는 사본. 폴더에 저장된 다음에만 실제 보관함에 옮깁니다.
  function trial(){
    const made=new Map();
    const layer=(key,real)=>({
      read:()=>{const v=made.has(key)?made.get(key).value:real.read();return v===null||v===undefined?null:structuredClone(v)},
      write:value=>made.set(key,{real,value:structuredClone(value)}),clear:()=>made.set(key,{real,value:null})});
    const view={locks:layer('locks',stores.locks),index:layer('index',stores.index),file:(slot,gen)=>layer(slot+'-'+gen,stores.file(slot,gen))};
    const before={locks:lockData(),index:docData()};
    return {view,commit(){
      // 폴더에 저장하는 동안 이 PC에서 본 기록이 늘었을 수 있습니다. 새로 생긴 기록만 앞에 더합니다.
      for(const [key,{real,value}] of made){
        if(value===null){real.clear();continue}
        if(before[key]){
          const old=new Set(before[key].log.map(x=>JSON.stringify(x)));
          value.log=[...value.log.filter(x=>!old.has(JSON.stringify(x))),...(real.read()?.log||[])];
        }
        real.write(value);
      }
    }};
  }
  const run=(kind,view,op,input)=>kind==='lock'?access(view.locks,user,op,input):docs({index:view.index,file:view.file},user,op,input);
  const gather=(view,ids,slots)=>{
    const files={};
    for(const slot of slots){const d=docBody(view,slot);if(d)files[slot]=d}
    return {items:(view.locks.read()?.items||[]).filter(i=>ids.has(i.id)).map(({id,name,kind,value})=>({id,name,kind,value})),docs:files};
  };
  // 관리자가 고친 것을 폴더에 먼저 저장하고, 된 다음에 이 PC에 담습니다. 못 하면 아무것도 바꾸지 않습니다.
  async function change(kind,op,input){
    await pull();
    if(!state().on)return run(kind,stores,op,input);
    const t=trial(),s=state(),had=new Set(lockData().items.map(i=>i.id)),was=SHARED.map(slot=>docBody(stores,slot));
    const result=run(kind,t.view,op,input);
    const ids=new Set([...Object.keys(s.ids),...(t.view.locks.read()?.items||[]).filter(i=>!had.has(i.id)).map(i=>i.id)]);
    // 함께 보던 자료이거나 이번에 새로 넣은 자료만 보냅니다.
    const slots=SHARED.filter((slot,n)=>{const d=docBody(t.view,slot);return s.docs[slot]||d&&(!was[n]||mark(d)!==mark(was[n]))});
    const next=gather(t.view,ids,slots),same=JSON.stringify(next)===JSON.stringify(gather(stores,new Set(Object.keys(s.ids)),SHARED.filter(slot=>s.docs[slot])));
    if(!same){
      const {rev}=await remote.push(next,s.rev);
      t.commit();
      put({rev,ids:Object.fromEntries(next.items.map(i=>[i.id,s.ids[i.id]||'own'])),
        docs:Object.fromEntries(Object.entries(next.docs).map(([slot,d])=>[slot,{mark:mark(d),mine:s.docs[slot]?.mark===mark(d)?s.docs[slot].mine:true}]))});
    }else t.commit();
    return result;
  }
  const reads={lock:['list','show','copy'],docs:['list','open']};
  return {
    // 전부터 있던 창구. 보기와 복사는 이 PC의 것을 바로 읽고, 관리자가 바꾸는 일만 폴더를 거칩니다.
    async use(kind,op,input={}){
      const s=state();
      if(reads[kind].includes(op)){
        const result=run(kind,stores,op,input);
        if(op==='list'||!s.on)return result;
        const shared=kind==='lock'?s.ids[input.id]:s.docs[input.slot];
        const entry=(kind==='lock'?lockData():docData()).log[0];
        // 다른 PC에도 남길 기록을 적어 둔 다음에만 값을 돌려줍니다. 보내는 일은 뒤에서 합니다.
        if(shared&&SEEN.includes(entry?.act)){put({unsent:[...state().unsent,entry].slice(-1000)});if(remote)line(flush).catch(()=>{})}
        return result;
      }
      if(!s.on)return run(kind,stores,op,input);
      // 업무배정표는 업무분장표로 따로 함께 봅니다. 다른 저장과 겹치지 않게 줄만 섭니다.
      if(kind==='docs'&&input.slot==='duty')return line(()=>run(kind,stores,op,input));
      if(!admin)fail('permission');
      if(!remote)fail('connect');
      return line(()=>change(kind,op,input));
    },
    state(){
      const s=state(),items=lockData().items,index=docData();
      const files=SHARED.filter(slot=>index.slots[slot]?.current);
      return {on:s.on,pick:s.pick||0,items:items.length,docs:files.map(slot=>SLOTS[slot].name),
        // 이 PC에만 있고 아직 함께 보지 않는 것의 수
        alone:admin?items.filter(i=>!s.on||!s.ids[i.id]).length+files.filter(slot=>!s.on||!s.docs[slot]).length:0};
    },
    sync:()=>line(async()=>{
      if(!remote)fail('connect');
      const changed=await pull();
      await flush().catch(()=>{});
      // 고를 것이 있는지는 덤으로 봅니다. 확인하지 못했으면 전에 알던 대로 둡니다.
      const pick=await remote.wanted().then(x=>x.length,()=>null);
      if(pick!==null&&pick!==(state().pick||0))put({pick});
      return changed;
    }),
    // 구글 선택 창을 여는 동안에는 줄을 세우지 않습니다. 그 사이에도 보기와 저장이 됩니다.
    link:async()=>{
      if(!remote)fail('connect');
      const pick=await remote.link();
      put({pick});
      return pick;
    },
    share:()=>line(async()=>{
      if(!admin)fail('permission');
      if(!remote)fail('connect');
      await pull();
      const s=state(),all=new Set(lockData().items.map(i=>i.id)),next=gather(stores,all,SHARED);
      if(!next.items.length&&!Object.keys(next.docs).length)fail('missing');
      // 멈춰 둔 파일이 있으면 그 파일을 다시 씁니다.
      const {rev}=await remote.push(next,s.rev);
      put({on:true,rev,ids:Object.fromEntries(next.items.map(i=>[i.id,s.ids[i.id]||'own'])),
        docs:Object.fromEntries(Object.entries(next.docs).map(([slot,d])=>[slot,{mark:mark(d),mine:s.docs[slot]?s.docs[slot].mine:true}]))});
      // 기록할 표를 미리 만듭니다. 못 만들어도 각 PC의 기록은 남고, 다음에 다시 만듭니다.
      await remote.log([]).catch(()=>{});
    }),
    stop:()=>line(async()=>{
      if(!admin)fail('permission');
      if(!remote)fail('connect');
      await pull();
      const s=state();if(!s.on)return;
      const {rev}=await remote.push(null,s.rev);
      // 멈춘 관리자의 PC에는 모두 남깁니다. 다른 관리자가 넣은 것도 여기서 사라지지 않습니다.
      put({on:false,rev,ids:{},docs:{}});
    }),
    seen:()=>line(async()=>{
      if(!admin)fail('permission');
      if(!remote||!state().on)return [];
      await flush().catch(()=>{});
      return remote.readLog();
    })
  };
}
module.exports={safeFolder,together,seal,unseal,clean};
