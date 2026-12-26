'use strict';
// 한글·엑셀 파일의 압축을 푸는 부분. 작게 눌러 놓고 풀면 아주 커지는 파일과 깨진 파일이 화면을 멈추지 않는지 본다. 가상 값만 쓴다.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const html=fs.readFileSync(path.join(__dirname,'..','app','index.html'),'utf8');
const from=html.indexOf('//PLANREAD-START'),to=html.indexOf('function xmlRows',from);
assert.ok(from>0&&to>from);
const {inflateRaw,inflateZ,unzipList,zipText}=new Function(html.slice(from,to)+';return {inflateRaw,inflateZ,unzipList,zipText}')();
// 가장 단순한 zip: 항목마다 머리말과 눌린 내용, 끝에 목록.
function zip(entries){
  const parts=[],central=[];let at=0;
  for(const [name,data] of entries){
    const n=Buffer.from(name),packed=zlib.deflateRawSync(data),head=Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(8,8);head.writeUInt32LE(packed.length,18);head.writeUInt32LE(data.length,22);head.writeUInt16LE(n.length,26);
    const dir=Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(8,10);dir.writeUInt32LE(packed.length,20);dir.writeUInt32LE(data.length,24);dir.writeUInt16LE(n.length,28);dir.writeUInt32LE(at,42);
    parts.push(head,n,packed);central.push(dir,n);at+=30+n.length+packed.length;
  }
  const list=Buffer.concat(central),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(list.length,12);end.writeUInt32LE(at,16);
  const all=Buffer.concat([...parts,list,end]);
  return all.buffer.slice(all.byteOffset,all.byteOffset+all.length);
}
test('보통 파일은 전과 같이 풀린다',async()=>{
  const z=unzipList(zip([['Contents/section0.xml',Buffer.from('<p>가상 업무분장</p>')],['big.xml',Buffer.alloc(3*1024*1024,65)]]));
  assert.equal(await zipText(z,'Contents/section0.xml'),'<p>가상 업무분장</p>');
  assert.equal((await zipText(z,'big.xml')).length,3*1024*1024);
  assert.equal(await zipText(z,'없는 것'),null);
  // 한글(hwp) 조각처럼 끝에 덤 바이트가 붙어도 풀린다
  const piece=Buffer.concat([zlib.deflateRawSync(Buffer.from('가상 본문')),Buffer.alloc(8,1)]);
  assert.equal(new TextDecoder().decode(await inflateRaw(new Uint8Array(piece))),'가상 본문');
  assert.equal(new TextDecoder().decode(await inflateZ(new Uint8Array(zlib.deflateSync(Buffer.from('가상 PDF 글'))))),'가상 PDF 글');
});
test('PDF는 조각마다가 아니라 파일 하나를 통틀어 푼 크기를 센다',async()=>{
  const {pdfRows}=new Function(html.slice(from,html.indexOf('const fileBuf=',from))+';return {pdfRows}')();
  const piece=zlib.deflateSync(Buffer.alloc(50*1024*1024)),parts=[Buffer.from('%PDF-1.4\n')];
  for(let i=0;i<4;i++)parts.push(Buffer.from('<< /Filter /FlateDecode /Length '+piece.length+' >>\nstream\n'),piece,Buffer.from('\nendstream\n'));
  const pdf=Buffer.concat(parts);
  assert.ok(pdf.length<1024*1024,'눌린 크기는 1MB도 안 된다');
  // 조각 하나는 50MB라 조각 한도(64MB) 안이지만 넷을 합치면 200MB로 파일 한도(160MB)를 넘는다.
  await assert.rejects(pdfRows(pdf.buffer.slice(pdf.byteOffset,pdf.byteOffset+pdf.length)),e=>e.tooBig===true);
});
test('풀면 아주 커지는 조각은 한도에서 그만둔다(끝을 잘라 다시 풀어 보지도 않는다)',async()=>{
  const bomb=new Uint8Array(zlib.deflateRawSync(Buffer.alloc(200*1024*1024)));
  assert.ok(bomb.length<1024*1024,'눌린 크기는 1MB도 안 된다');
  const began=Date.now();
  await assert.rejects(inflateRaw(bomb),e=>e.tooBig===true);
  await assert.rejects(inflateZ(new Uint8Array(zlib.deflateSync(Buffer.alloc(200*1024*1024)))),e=>e.tooBig===true);
  assert.ok(Date.now()-began<20000,'한 번에 그만둬야 한다');
});
test('조각 하나는 한도 안이어도 파일 하나에서 푼 크기가 모두 합쳐 한도를 넘으면 그만둔다',async()=>{
  const z=unzipList(zip([0,1,2].map(i=>['Contents/section'+i+'.xml',Buffer.alloc(60*1024*1024,65)])));
  assert.equal((await zipText(z,'Contents/section0.xml')).length,60*1024*1024);
  assert.equal((await zipText(z,'Contents/section1.xml')).length,60*1024*1024);
  await assert.rejects(zipText(z,'Contents/section2.xml'),e=>e.tooBig===true);
  // 다른 파일을 읽기 시작하면 다시 처음부터 센다
  const next=unzipList(zip([['a.xml',Buffer.from('새 파일')]]));
  assert.equal(await zipText(next,'a.xml'),'새 파일');
});
test('목록이 파일 밖을 가리키는 깨진 zip은 읽지 않고 오류로 끝난다',()=>{
  const good=Buffer.from(zip([['a.xml',Buffer.from('가상')]]));
  const end=good.length-22,dir=good.readUInt32LE(end+16);
  const far=Buffer.from(good);far.writeUInt32LE(0x7fffffff,dir+42);          // 내용 자리가 파일 밖
  const long=Buffer.from(good);long.writeUInt32LE(0x00ffffff,dir+20);        // 눌린 크기가 파일보다 큼
  const lost=Buffer.from(good);lost.writeUInt32LE(0x7ffffff0,end+16);        // 목록 자리가 파일 밖
  for(const bad of [far,long,lost])assert.throws(()=>unzipList(bad.buffer.slice(bad.byteOffset,bad.byteOffset+bad.length)));
  assert.throws(()=>unzipList(new ArrayBuffer(10)));
});

// 쉼표로 나눈 글(CSV)
const csvRows=new Function(html.slice(html.indexOf('function csvRows'),html.indexOf('function pdfCutNote'))+';return csvRows')();
const pdfCutNote=new Function(html.slice(html.indexOf('function pdfCutNote'),html.indexOf('async function readPlanFile'))+';return pdfCutNote')();
test('CSV: 따옴표 안의 쉼표·줄바꿈·겹따옴표를 한 칸으로 읽는다',()=>{
  assert.deepEqual(csvRows('일시,업무,담당\n2029년 6월 22일,"기획, 준비",가상가\r\n2029년 6월 23일,"그는 ""좋다""고 함", 가상나 \n6월 24일,"두 줄\n업무",가상다\n,,\n'),
    [['일시','업무','담당'],['2029년 6월 22일','기획, 준비','가상가'],['2029년 6월 23일','그는 "좋다"고 함','가상나'],['6월 24일','두 줄 업무','가상다']]);
  // 칸 가운데의 따옴표는 글자로 두고, 닫지 않은 따옴표가 뒤의 줄을 삼키지 않는다.
  assert.deepEqual(csvRows('6월 25일,5" 화면 점검,가상라\n'),[['6월 25일','5" 화면 점검','가상라']]);
  assert.equal(csvRows('a,"닫지 않음,b\nc,d\n').length,2);
  // 칸이 밀렸을 수 있는 파일은 표시해 둔다. 화면은 읽은 것을 보여 주되 알아서 등록하지 않는다.
  assert.equal(csvRows('연습 계획\n일시,업무,담당\n2029년 6월 25일,"기획, 준비,가상가\n').broken,true);
  assert.equal(csvRows('연습 계획\n일시,업무,담당\n2029년 6월 25일,기획, 준비,가상가\n').broken,true);
  assert.equal(csvRows('연습 계획\n일시,업무,담당\n2029년 6월 25일,"기획, 준비",가상가\n').broken,undefined);
  assert.equal(csvRows('연습 계획\n일시,업무,담당\n2029년 6월 25일,기획\n').broken,undefined);
});
test('일부만 읽은 PDF는 무엇이 빠졌는지 말한다',()=>{
  assert.equal(pdfCutNote(null),'');
  assert.match(pdfCutNote({total:40,read:15,scans:0,lines:false}),/40쪽 가운데 앞의 15쪽만/);
  assert.match(pdfCutNote({total:5,read:5,scans:2,lines:false}),/스캔한 쪽 2개/);
  assert.match(pdfCutNote({total:5,read:5,scans:0,lines:true}),/2,000줄/);
  assert.match(pdfCutNote({total:1,read:1,scans:0,lines:false,pics:1}),/큰 그림이 함께 있는 쪽 1개/);
});
