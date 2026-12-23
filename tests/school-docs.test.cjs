'use strict';
// 학교 기본 자료 보관을 가상 파일로 확인합니다.
const test=require('node:test'),assert=require('node:assert/strict');
const {docs,fileKind}=require('../app/school-docs.cjs');
const png=(...more)=>new Uint8Array([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,...more]);
const pdf=new Uint8Array([0x25,0x50,0x44,0x46,0x2D,0x31,0x2E,0x37]);
const admin={role:'admin',email:'admin@school.example'},teacher={role:'teacher',email:'teacher@school.example'};
function fixture(){
  const kept=new Map(),writes=[];
  const cell=key=>({read:()=>kept.has(key)?structuredClone(kept.get(key)):null,
    write:v=>{if(cell.fail===key)throw Error('storage');writes.push(key);kept.set(key,structuredClone(v))},clear:()=>kept.delete(key)});
  const stores={index:cell('index'),file:(slot,gen)=>cell(slot+':'+gen)};
  return {stores,kept,writes,run:(user,op,input)=>docs(stores,user,op,input),block:key=>{cell.fail=key}};
}

test('파일 종류는 앞머리로 확인하고 사진·PDF·한글만 받는다',()=>{
  assert.equal(fileKind(png(),'표.png'),'image/png');
  assert.equal(fileKind(new Uint8Array([0xFF,0xD8,0xFF,0xE0]),'표.jpg'),'image/jpeg');
  assert.equal(fileKind(pdf,'표.pdf'),'application/pdf');
  assert.equal(fileKind(new Uint8Array([0xD0,0xCF,0x11,0xE0]),'표.hwp'),'application/x-hwp');
  assert.equal(fileKind(new Uint8Array([0x50,0x4B,0x03,0x04]),'표.hwpx'),'application/hwp+zip');
  assert.equal(fileKind(new Uint8Array([0x50,0x4B,0x03,0x04]),'표.xlsx'),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(fileKind(new Uint8Array([0x50,0x4B,0x03,0x04]),'표.zip'),'');
  // 이름만 바꾼 실행 파일, 다른 묶음 파일, 옛 문서 형식은 받지 않는다.
  assert.equal(fileKind(new Uint8Array([0x4D,0x5A,0x90,0x00]),'표.png'),'');
  assert.equal(fileKind(new Uint8Array([0x50,0x4B,0x03,0x04]),'묶음.zip'),'');
  assert.equal(fileKind(new Uint8Array([0xD0,0xCF,0x11,0xE0]),'문서.doc'),'');
  assert.equal(fileKind(new Uint8Array([0x3C,0x68,0x74,0x6D]),'쪽.html'),'');
});

test('관리자만 넣고, 목록에는 내용이 없으며, 교직원은 보기만 한다',()=>{
  const x=fixture();
  assert.deepEqual(x.run(teacher,'list').slots.map(s=>[s.slot,s.title,s.file]),[['duty','업무배정표',null],['contacts','비상연락망',null],['accounts','학교 계정 안내',null]]);
  const put={slot:'duty',name:'업무배정표.png',bytes:png(1,2,3),confirmed:true};
  assert.throws(()=>x.run(teacher,'save',put));
  assert.throws(()=>x.run({role:'guest'},'list'));
  assert.throws(()=>x.run(admin,'save',{...put,confirmed:false}));
  assert.throws(()=>x.run(admin,'save',{...put,slot:'other'}));
  assert.throws(()=>x.run(admin,'save',{...put,slot:'__proto__'}));
  assert.throws(()=>x.run(admin,'save',{...put,name:'../밖.png'}));
  assert.throws(()=>x.run(admin,'save',{...put,bytes:new Uint8Array(0)}));
  assert.throws(()=>x.run(admin,'save',{...put,bytes:[0x89,0x50,0x4E,0x47]}));
  assert.throws(()=>x.run(admin,'save',{...put,bytes:new Uint8Array(10*1024*1024+1)}),/size/);
  assert.throws(()=>x.run(admin,'save',{...put,bytes:new Uint8Array([0x4D,0x5A,0x90,0x00])}),/kind/);
  assert.equal(x.kept.size,0);
  assert.deepEqual(x.run(admin,'save',{...put,text:'가'.repeat(300000)}),{ok:true});
  const listed=x.run(teacher,'list');
  assert.deepEqual(Object.keys(listed.slots[0].file),['name','type','size','at','by']);
  assert.equal(listed.slots[0].file.name,'업무배정표.png');assert.equal(listed.slots[0].file.size,11);
  assert.equal(JSON.stringify(listed).includes('iVBOR'),false);assert.deepEqual(listed.log,[]);
  assert.equal(listed.slots[0].previous,null);
  const opened=x.run(teacher,'open',{slot:'duty'});
  assert.deepEqual([...opened.bytes],[...png(1,2,3)]);assert.equal(opened.type,'image/png');assert.equal(opened.text.length,200000);
  // 업무배정표는 열람 기록을 남기지 않는다.
  assert.deepEqual(x.run(admin,'list').log.map(l=>l.act),['넣기']);
  assert.throws(()=>x.run(teacher,'remove',{slot:'duty',confirmed:true}));
  assert.throws(()=>x.run(teacher,'restore',{slot:'duty',confirmed:true}));
  assert.throws(()=>x.run(teacher,'open',{slot:'contacts'}));
});

test('비상연락망과 계정 안내는 기록을 저장한 다음에만 내용을 돌려준다',()=>{
  const x=fixture();
  x.run(admin,'save',{slot:'accounts',name:'계정 안내.pdf',bytes:pdf,text:'가상 안내',confirmed:true});
  x.run(admin,'save',{slot:'contacts',name:'연락망.png',bytes:png(),confirmed:true});
  assert.equal(x.run(teacher,'open',{slot:'accounts'}).text,'가상 안내');
  x.run(teacher,'open',{slot:'contacts',save:true});
  const log=x.run(admin,'list').log;
  assert.deepEqual(log.map(l=>[l.who,l.name,l.act]),[['teacher@school.example','비상연락망','파일로 저장'],['teacher@school.example','학교 계정 안내','보기'],
    ['admin@school.example','비상연락망','넣기'],['admin@school.example','학교 계정 안내','넣기']]);
  assert.ok(log.every(l=>!Number.isNaN(Date.parse(l.at))));
  assert.equal(JSON.stringify(log).includes('가상 안내'),false);
  // 기록을 저장하지 못하면 내용을 돌려주지 않는다.
  x.block('index');
  assert.throws(()=>x.run(teacher,'open',{slot:'accounts'}));
  assert.equal(x.run(admin,'list').log.length,4);
});

test('바꾸거나 지워도 바로 앞의 파일은 남아 되돌릴 수 있다',()=>{
  const x=fixture(),at={slot:'contacts',confirmed:true};
  x.run(admin,'save',{...at,name:'첫째.png',bytes:png(1)});
  x.run(admin,'save',{...at,name:'둘째.png',bytes:png(2)});
  let row=x.run(admin,'list').slots[1];
  assert.equal(row.file.name,'둘째.png');assert.equal(row.previous.name,'첫째.png');
  assert.equal(x.run(teacher,'list').slots[1].previous,null);
  x.run(admin,'restore',at);
  row=x.run(admin,'list').slots[1];
  assert.equal(row.file.name,'첫째.png');assert.equal(row.previous.name,'둘째.png');
  assert.deepEqual([...x.run(admin,'open',{slot:'contacts'}).bytes].at(-1),1);
  x.run(admin,'remove',at);
  row=x.run(admin,'list').slots[1];
  assert.equal(row.file,null);assert.equal(row.previous.name,'첫째.png');
  assert.throws(()=>x.run(teacher,'open',{slot:'contacts'}));
  assert.throws(()=>x.run(admin,'remove',at));
  x.run(admin,'restore',at);
  row=x.run(admin,'list').slots[1];
  assert.equal(row.file.name,'첫째.png');assert.equal(row.previous,null);
  assert.deepEqual([...x.run(teacher,'open',{slot:'contacts'}).bytes].at(-1),1);
  assert.throws(()=>x.run(admin,'restore',at));
  assert.throws(()=>x.run(admin,'restore',{slot:'duty',confirmed:true}));
  assert.deepEqual(x.run(admin,'list').log.map(l=>l.act).filter(a=>a!=='보기'),['되돌리기','지우기','되돌리기','넣기','넣기']);
});
test('캡처에서 읽은 내용은 관리자만 고쳐 둘 수 있고, 파일은 그대로다',()=>{
  const kept=new Map(),cell=k=>({read:()=>kept.has(k)?structuredClone(kept.get(k)):null,write:v=>kept.set(k,structuredClone(v)),clear:()=>kept.delete(k)});
  const stores={index:cell('index'),file:(slot,gen)=>cell(slot+':'+gen)};
  const admin={role:'admin',email:'admin@school.example'},teacher={role:'teacher',email:'teacher@school.example'};
  const png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
  docs(stores,admin,'save',{slot:'accounts',name:'학교 계정 안내.png',bytes:png,text:'사이트\t아이디\n누리집\tfixture-web',confirmed:true});
  assert.throws(()=>docs(stores,teacher,'text',{slot:'accounts',text:'x',confirmed:true}));
  assert.throws(()=>docs(stores,admin,'text',{slot:'accounts',text:'x'}),'확인 없이 고치지 않는다');
  assert.throws(()=>docs(stores,admin,'text',{slot:'duty',text:'x',confirmed:true}),'넣은 파일이 없으면 고치지 않는다');
  docs(stores,admin,'text',{slot:'accounts',text:'사이트\t아이디\n누리집\tfixture-web2',confirmed:true});
  const got=docs(stores,teacher,'open',{slot:'accounts'});
  assert.equal(got.text,'사이트\t아이디\n누리집\tfixture-web2');
  assert.deepEqual([...got.bytes],[...png]);
  const list=docs(stores,admin,'list');
  assert.deepEqual(list.log.map(x=>x.act),['보기','읽은 내용 고침','넣기']);
  // 목록에는 읽은 내용이 담기지 않는다.
  assert.equal(JSON.stringify(list).includes('fixture-web'),false);
});
