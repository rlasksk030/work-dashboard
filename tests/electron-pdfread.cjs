// PDF로 넣은 표를 이 PC 안에서 읽는지 확인합니다. 모두 가상 자료입니다.
const {app,BrowserWindow,WebContentsView}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')([]);
const assert=require('node:assert/strict'),path=require('node:path');
const {readPdf,readPdfInfo}=require('../app/pdf-table.cjs');
app.disableHardwareAcceleration();
const {plainPdf,plainRows}=require('./fixture-pdf.cjs');
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{sandbox:true}});
  const print=async html=>{await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<meta charset=utf-8><style>body{font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:11pt}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:4px 6px}th{background:#ddd}</style>'+html));
    return new Uint8Array(await w.webContents.printToPDF({pageSize:'A4'}))};
  const use={View:WebContentsView};
  // 1) 글자가 든 PDF: 부서 칸이 여러 줄에 걸치고, 한 칸에 업무가 여러 줄인 업무분장표
  const duty=await print(`<h2 style="text-align:center">2027학년도 예시초등학교 업무분장표</h2>
   <table><tr><th>부서</th><th>직위</th><th>성 명</th><th>담당 업무</th><th>비고</th></tr>
   <tr><td rowspan=2>교무부</td><td>부장</td><td>김가람</td><td>- 교육과정 편성·운영<br>- 학사 일정 관리</td><td>1-1</td></tr>
   <tr><td>교사</td><td>이나래</td><td>- 학적 관리<br>- 전입·전출</td><td>2-1</td></tr>
   <tr><td>행정실</td><td>주무관</td><td>정마루</td><td>예산, 지출, 계약</td><td></td></tr></table><p>※ 바뀌면 교무부로 알려 주세요.</p>`);
  const rows=await readPdf(duty,use);
  assert.ok(Array.isArray(rows),'PDF를 읽지 못함');
  const flat=r=>r.map(c=>c.replace(/\s/g,''));
  const table=rows.filter(r=>r.length===5).map(flat);
  assert.deepEqual(table[0],['부서','직위','성명','담당업무','비고']);
  assert.deepEqual(table.slice(1).map(r=>[r[0],r[1],r[2]]),[['교무부','부장','김가람'],['교무부','교사','이나래'],['행정실','주무관','정마루']]);
  assert.match(table[1][3],/교육과정편성·운영.*학사일정관리/);
  assert.equal(table[1][4],'1-1');assert.equal(table[3][4],'');
  assert.ok(rows.some(r=>r.length===1&&/업무분장표/.test(r[0])),'표 위의 제목이 빠짐');
  assert.ok(rows.some(r=>r.length===1&&/교무부로/.test(r[0])),'표 아래의 글이 빠짐');
  // 2) 글꼴 없이 한국어 표준 글자표만 가리키는 PDF도 글자가 나온다
  const plain=await readPdf(plainPdf(),use);
  assert.ok(plain,'표준 글자표 PDF를 읽지 못함');
  assert.deepEqual(plain.filter(r=>r.length===3).map(flat),plainRows);
  // 3) 선이 없는 PDF는 줄로 읽는다
  const text=await readPdf(await print('<p>예시초등학교 운영 계획</p><p>목적: 가상 자료로 읽기를 확인한다.</p>'),use);
  assert.ok(text.some(r=>/운영 계획/.test(r.join(' ')))&&text.some(r=>/가상 자료로/.test(r.join(' '))));
  // 4) 글자가 없는 쪽(스캔)은 글자 인식에 그림을 넘긴다. 쪽 수는 정해 둔 만큼만.
  const seen=[];
  const scan=await readPdf(await print('<div style="width:300px;height:200px;border:2px solid #000"></div><div style="page-break-before:always;height:50px;border:1px solid #000"></div>'),
    {...use,scanned:1,ocr:async(px,pw,ph)=>{seen.push([px.length,pw,ph]);return [['읽은','표']]}});
  assert.deepEqual(scan,[['읽은','표']]);
  assert.equal(seen.length,1);assert.equal(seen[0][0],seen[0][1]*seen[0][2]);assert.ok(seen[0][1]<=4200&&seen[0][2]<=4200&&seen[0][0]<=8000000);
  // 4-1) 일부만 읽었으면 그 사실을 함께 돌려준다: 쪽 수 한도에 걸린 것, 글자 인식을 하지 않고 넘긴 스캔 쪽. 다 읽었으면 표시가 없다.
  const two=await print('<p>첫 쪽의 가상 글자입니다</p><p style="page-break-before:always">둘째 쪽의 가상 글자입니다</p>');
  const part=await readPdfInfo(two,{...use,pages:1});
  assert.deepEqual(part.cut,{total:2,read:1,scans:0,lines:false});assert.ok(part.rows.some(r=>/첫 쪽/.test(r.join(' ')))&&!part.rows.some(r=>/둘째 쪽/.test(r.join(' '))));
  const whole=await readPdfInfo(two,use);
  assert.equal(whole.cut,undefined);assert.ok(whole.rows.some(r=>/둘째 쪽/.test(r.join(' '))));
  const skipped=await readPdfInfo(await print('<div style="width:300px;height:200px;border:2px solid #000"></div><div style="page-break-before:always;width:300px;height:200px;border:2px solid #000"></div>'),
    {...use,scanned:1,ocr:async()=>[['읽은','표']]});
  assert.deepEqual(skipped.cut,{total:2,read:2,scans:1,lines:false});
  // 4-2) 스캔 쪽을 읽어 보려다 실패했거나(null·오류) 글자를 하나도 못 얻었으면 그 쪽도 못 읽은 쪽으로 센다.
  const mixed=await print('<p>첫 쪽의 가상 글자입니다</p><div style="page-break-before:always;width:300px;height:200px;border:2px solid #000"></div>');
  for(const ocr of [async()=>null,async()=>{throw Error('fail')},async()=>[],async()=>[['','']]]){
    const lost=await readPdfInfo(mixed,{...use,ocr});
    assert.deepEqual(lost.cut,{total:2,read:2,scans:1,lines:false});assert.ok(lost.rows.some(r=>/첫 쪽/.test(r.join(' '))));
  }
  assert.equal((await readPdfInfo(mixed,{...use,ocr:async()=>[['읽은','표']]})).cut,undefined);
  // 4-3) 글자가 있는 쪽에 큰 그림이 함께 있으면(표를 찍어 붙인 문서) 그림 속 글은 읽지 않았다고 알린다. 작은 그림(로고)은 알리지 않는다.
  const bmp=(bw,bh)=>{const line=(bw*3+3)&~3,head=Buffer.alloc(54),body=Buffer.alloc(line*bh,255);
    head.write('BM');head.writeUInt32LE(54+body.length,2);head.writeUInt32LE(54,10);head.writeUInt32LE(40,14);head.writeInt32LE(bw,18);head.writeInt32LE(bh,22);
    head.writeUInt16LE(1,26);head.writeUInt16LE(24,28);head.writeUInt32LE(body.length,34);
    for(let y=10;y<bh-10;y+=12)body.fill(0,y*line+30,y*line+(bw-10)*3);
    return 'data:image/bmp;base64,'+Buffer.concat([head,body]).toString('base64')};
  let asked=0;
  const withPic=await readPdfInfo(await print('<p>교직원 운영 계획 가상 문서입니다</p><img src="'+bmp(480,160)+'" style="width:480px;height:160px">'),{...use,ocr:async()=>{asked++;return [['읽은','표']]}});
  assert.ok(withPic.rows.some(r=>/운영 계획/.test(r.join(' '))));
  assert.deepEqual(withPic.cut,{total:1,read:1,scans:0,lines:false,pics:1});assert.equal(asked,0);
  const withLogo=await readPdfInfo(await print('<p>교직원 운영 계획 가상 문서입니다</p><img src="'+bmp(80,80)+'" style="width:80px;height:80px">'),use);
  assert.equal(withLogo.cut,undefined);
  // 5) PDF가 아니거나 깨진 파일, 너무 큰 파일은 읽지 않는다
  assert.equal(await readPdf(new Uint8Array(Buffer.from('PK\x03\x04 not a pdf')),use),null);
  assert.equal(await readPdf(new Uint8Array(Buffer.from('%PDF-1.4\nbroken')),use),null);
  assert.equal(await readPdf(new Uint8Array(10*1024*1024+1).fill(37),use),null);
  // 6) 읽는 창은 앱 폴더 밖으로 나가지 못한다: 인터넷 주소와 다른 폴더의 파일을 막는지
  const {session}=require('electron');
  const probe=new WebContentsView({webPreferences:{partition:'pdf-read',sandbox:true}});
  await probe.webContents.loadFile(path.join(__dirname,'../app/pdf-read.html'));
  const tried=await probe.webContents.executeJavaScript(`Promise.all(['https://school.example/x.js',${JSON.stringify(require('node:url').pathToFileURL(require('node:os').tmpdir()).href+'/x.js')}].map(u=>import(u).then(()=>'loaded',()=>'blocked')))`);
  assert.deepEqual(tried,['blocked','blocked']);
  probe.webContents.close();assert.ok(session);
  console.log('PASS pdf table / merged cells / standard cmap / plain lines / scanned to ocr / text with picture / bad files / isolation');
  w.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
