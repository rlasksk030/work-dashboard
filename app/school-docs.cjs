'use strict';
// 학교 기본 자료(업무배정표·비상연락망·학교 계정 안내)를 파일째로 이 PC에 암호화해 둡니다(나나 요청 2026-12-23).
// 관리자만 넣고 바꾸고 지웁니다. 비상연락망과 계정 안내는 열 때마다 기록을 저장한 다음에만 내용을 돌려줍니다.
// 목록에는 파일 내용을 담지 않습니다. 바꾸거나 지워도 바로 앞의 파일 하나는 남겨 되돌릴 수 있습니다.
const SLOTS={duty:{name:'업무배정표',logged:false},contacts:{name:'비상연락망',logged:true},accounts:{name:'학교 계정 안내',logged:true}};
const LIMIT=10*1024*1024,TEXT=200000;
// 확장자가 아니라 파일 앞머리로 종류를 확인합니다. 사진(PNG·JPG), PDF, 한글(hwp·hwpx), 엑셀(xlsx)만 받습니다.
function fileKind(bytes,name){
  const b=bytes,low=String(name).toLowerCase();
  if(b[0]===0x89&&b[1]===0x50&&b[2]===0x4E&&b[3]===0x47)return 'image/png';
  if(b[0]===0xFF&&b[1]===0xD8&&b[2]===0xFF)return 'image/jpeg';
  if(b[0]===0x25&&b[1]===0x50&&b[2]===0x44&&b[3]===0x46)return 'application/pdf';
  if(b[0]===0xD0&&b[1]===0xCF&&b[2]===0x11&&b[3]===0xE0&&low.endsWith('.hwp'))return 'application/x-hwp';
  if(b[0]===0x50&&b[1]===0x4B&&b[2]===0x03&&b[3]===0x04&&low.endsWith('.hwpx'))return 'application/hwp+zip';
  if(b[0]===0x50&&b[1]===0x4B&&b[2]===0x03&&b[3]===0x04&&low.endsWith('.xlsx'))return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return '';
}
function docs(stores,user,op,input={}){
  const admin=user?.role==='admin';
  if(!admin&&user?.role!=='teacher')throw Error();
  const data=stores.index.read()||{slots:{},log:[]};
  const brief=m=>m?{name:m.name,type:m.type,size:m.size,at:m.at,by:m.by}:null;
  if(op==='list')return {
    slots:Object.keys(SLOTS).map(slot=>({slot,title:SLOTS[slot].name,logged:SLOTS[slot].logged,file:brief(data.slots[slot]?.current),
      previous:admin?brief(data.slots[slot]?.previous):null})),
    log:admin?data.log.slice(0,30):[]
  };
  const slot=input.slot;
  if(!Object.hasOwn(SLOTS,slot))throw Error();
  const kept=data.slots[slot]||(data.slots[slot]={current:null,previous:null});
  const file=gen=>stores.file(slot,gen);
  const note=act=>{
    data.log.unshift({at:new Date().toISOString(),who:user.email,name:SLOTS[slot].name,act});
    data.log.length=Math.min(data.log.length,200);
  };
  if(op==='open'){
    if(!kept.current)throw Error();
    const body=file('current').read();
    if(!body||typeof body.data!=='string')throw Error();
    // 열람 기록을 먼저 저장합니다. 저장하지 못하면 내용을 돌려주지 않습니다.
    // 프로그램이 전에 못 읽은 자료를 알아서 다시 읽을 때(관리자 화면에서만)는 사람이 본 것과 구분해 적습니다.
    if(SLOTS[slot].logged){note(input.save===true?'파일로 저장':input.reread===true&&admin?'알아서 다시 읽기':'보기');stores.index.write(data)}
    return {name:kept.current.name,type:kept.current.type,bytes:new Uint8Array(Buffer.from(body.data,'base64')),text:body.text||''};
  }
  if(!admin||input.confirmed!==true)throw Error();
  // 지금 파일을 '바로 앞의 파일' 자리로 옮깁니다.
  const shelve=()=>{
    if(!kept.current)return;
    const body=file('current').read();
    if(body)file('previous').write(body);
    kept.previous=kept.current;kept.current=null;
  };
  if(op==='save'){
    const bytes=input.bytes,name=typeof input.name==='string'?input.name.trim():'';
    if(!(bytes instanceof Uint8Array)||!bytes.byteLength||bytes.byteLength>LIMIT)throw Error('size');
    if(!name||name.length>200||/[\x00-\x1f/\\]/.test(name))throw Error('name');
    const type=fileKind(bytes,name);
    if(!type)throw Error('kind');
    const text=typeof input.text==='string'?input.text.slice(0,TEXT):'';
    shelve();
    file('current').write({data:Buffer.from(bytes).toString('base64'),text});
    kept.current={name,type,size:bytes.byteLength,at:new Date().toISOString(),by:user.email};
    note('넣기');
  }else if(op==='text'){
    // 캡처에서 읽은 내용을 관리자가 고쳐 둡니다. 파일은 그대로 두고 글자만 바꿉니다.
    if(!kept.current||typeof input.text!=='string')throw Error();
    const body=file('current').read();
    if(!body||typeof body.data!=='string')throw Error();
    file('current').write({data:body.data,text:input.text.slice(0,TEXT)});
    note('읽은 내용 고침');
  }else if(op==='remove'){
    if(!kept.current)throw Error();
    shelve();file('current').clear();note('지우기');
  }else if(op==='restore'){
    if(!kept.previous)throw Error();
    // 지금 파일과 바로 앞의 파일을 서로 바꿉니다.
    const back=file('previous').read(),now=kept.current?file('current').read():null;
    if(!back)throw Error();
    file('current').write(back);
    if(now)file('previous').write(now);else file('previous').clear();
    [kept.current,kept.previous]=[kept.previous,kept.current];
    note('되돌리기');
  }else throw Error();
  stores.index.write(data);
  return {ok:true};
}
module.exports={docs,fileKind,SLOTS};
