'use strict';
// npx --no-install electron tests/electron-docfile.cjs
// 학교 기본 자료에 파일(한글 hwp·hwpx, 엑셀, PDF)을 넣는 순간, 읽은 내용이 업무분장표에 알아서 들어가는지 봅니다.
// 파일은 모두 이 검사에서 지어 만든 가상 자료(예시초등학교, 지어낸 이름)입니다. 네트워크는 모두 막습니다.
const {app,BrowserWindow,WebContentsView,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['school:setup']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {crc32,deflateRawSync}=require('node:zlib');
const {docs}=require('../app/school-docs.cjs'),{access}=require('../app/school-locks.cjs'),{readPdfInfo}=require('../app/pdf-table.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'school-docfile-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>{if(s!==require('electron').session.fromPartition('pdf-read'))s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}))});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const actor='00000000-0000-4000-8000-000000000001';
let role='admin',kept=new Map(),errors=[];
const who=()=>({role,email:role==='admin'?'admin@school.example':'teacher@school.example'});
const cell=key=>({read:()=>kept.has(key)?structuredClone(kept.get(key)):null,write:v=>kept.set(key,structuredClone(v)),clear:()=>kept.delete(key)});
const stores={index:cell('index'),file:(slot,gen)=>cell(slot+':'+gen)};
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role,email:who().email}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:[{id:actor,email:who().email,role}]}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('dash:carry',()=>[]);
ipcMain.handle('sheet:embed',()=>({}));
ipcMain.handle('school:team',(_,op)=>op==='sheetLinks'?{links:[]}:{data:{actor,people:[{id:actor,email:who().email,role}],role,requests:[],answers:[],events:[]},drafts:[]});
ipcMain.handle('school:sheets',(_,op)=>op==='status'?{enabled:false,connected:false,staff:[]}:{error:'disabled'});
ipcMain.handle('school:lock',(_,op,input)=>{try{return access(cell('locks'),who(),op,input)}catch{return {error:'잠금 정보를 저장할 수 없어요.'}}});
ipcMain.handle('school:docs',(_,op,input)=>{try{return docs(stores,who(),op,input||{})}catch(err){return {error:['size','kind','name'].includes(err?.message)?err.message:'failed'}}});
ipcMain.handle('dash:read-table',()=>null);
// 설치판과 같은 꼴({rows, cut})로 돌려준다. cutNext에 값을 두면 다음 한 번은 일부만 읽은 것으로 돌려준다.
let cutNext=null;
ipcMain.handle('dash:read-pdf',async(_,bytes)=>{const got=await readPdfInfo(bytes,{View:WebContentsView});if(got&&cutNext){got.cut=cutNext;cutNext=null}return got});

// ── 가상 파일 만들기 ──
function zip(files){
 const parts=[],dir=[];let at=0;
 for(const [name,text] of Object.entries(files)){
  const n=Buffer.from(name),body=Buffer.from(text),data=deflateRawSync(body),a=Buffer.alloc(30),b=Buffer.alloc(46);
  a.writeUInt32LE(0x04034b50);a.writeUInt16LE(20,4);a.writeUInt16LE(8,8);a.writeUInt32LE(crc32(body),14);a.writeUInt32LE(data.length,18);a.writeUInt32LE(body.length,22);a.writeUInt16LE(n.length,26);
  b.writeUInt32LE(0x02014b50);a.copy(b,6,4,30);b.writeUInt32LE(at,42);
  parts.push(a,n,data);dir.push(b,n);at+=30+n.length+data.length;
 }
 const d=Buffer.concat(dir),end=Buffer.alloc(22),count=Object.keys(files).length;
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(count,8);end.writeUInt16LE(count,10);end.writeUInt32LE(d.length,12);end.writeUInt32LE(at,16);
 return Buffer.concat([...parts,d,end]);
}
// 한글(hwpx): 칸마다 자리(cellAddr)와 합친 크기(cellSpan)를 적는다. cells: [줄, 칸, 글, 세로로 합친 줄 수]
function hwpx(title,cells){
 const para=x=>'<hp:p><hp:run><hp:t>'+x+'</hp:t></hp:run></hp:p>',byRow=new Map();
 for(const c of cells){if(!byRow.has(c[0]))byRow.set(c[0],[]);byRow.get(c[0]).push(c)}
 const tr=[...byRow.values()].map(list=>'<hp:tr>'+list.map(([r,c,t,rs=1])=>'<hp:tc><hp:subList>'+String(t).split('\n').map(para).join('')+'</hp:subList><hp:cellAddr colAddr="'+c+'" rowAddr="'+r+'"/><hp:cellSpan colSpan="1" rowSpan="'+rs+'"/></hp:tc>').join('')+'</hp:tr>').join('');
 return zip({'Contents/section0.xml':'<sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">'+para(title)+(cells.length?'<hp:tbl>'+tr+'</hp:tbl>':'')+'</sec>'});
}
// 한글(hwp): 압축하지 않은 본문 하나만 든 가장 작은 꼴. 표(77) → 칸 머리(72: 칸·줄·합친 크기) → 글(67)
// packed: 한글 프로그램이 저장한 파일처럼 본문을 압축하고, 압축 끝에 덤 8바이트(검사 값과 크기)를 붙인다.
// 프로그램의 브라우저 엔진은 덤 바이트가 있으면 압축 풀기를 통째로 실패로 돌려주므로(Node는 그냥 푼다), 화면에서만 드러나는 사례다.
function hwp(title,cells,packed=false){
 const rec=(tag,lv,body)=>{const h=Buffer.alloc(4);h.writeUInt32LE((tag|(lv<<10)|(body.length<<20))>>>0);return Buffer.concat([h,body])};
 const text=t=>Buffer.from(t,'utf16le');
 const list=[rec(67,1,text(title)),rec(77,2,Buffer.alloc(8))];
 for(const [r,c,t,rs=1] of cells){
  const head=Buffer.alloc(24);head.writeUInt16LE(c,8);head.writeUInt16LE(r,10);head.writeUInt16LE(1,12);head.writeUInt16LE(rs,14);
  list.push(rec(72,2,head),...String(t).split('\n').map(x=>rec(67,3,text(x))));
 }
 const plain=Buffer.concat(list),SS=512,pad=b=>Buffer.concat([b,Buffer.alloc((SS-b.length%SS)%SS)]);
 const tail=Buffer.alloc(8);tail.writeUInt32LE(crc32(plain),0);tail.writeUInt32LE(plain.length,4);
 const body=packed?Buffer.concat([deflateRawSync(plain),tail]):plain;
 const fh=Buffer.alloc(256);fh.write('HWP Document File');fh.writeUInt32LE(0x05000300,32);fh.writeUInt32LE(packed?1:0,36);
 const bodySecs=Math.ceil(body.length/SS),END=0xFFFFFFFE,NONE=0xFFFFFFFF;
 const head=Buffer.alloc(SS,0);Buffer.from('D0CF11E0A1B11AE1','hex').copy(head);
 head.writeUInt16LE(0x3E,24);head.writeUInt16LE(3,26);head.writeUInt16LE(0xFFFE,28);head.writeUInt16LE(9,30);head.writeUInt16LE(6,32);
 head.writeUInt32LE(1,44);head.writeUInt32LE(1,48);head.writeUInt32LE(0,56);head.writeUInt32LE(END,60);head.writeUInt32LE(END,68);head.writeUInt32LE(0,72);
 for(let i=0;i<109;i++)head.writeUInt32LE(i?NONE:0,76+i*4);
 const fat=Buffer.alloc(SS);for(let i=0;i<SS/4;i++)fat.writeUInt32LE(NONE,i*4);
 fat.writeUInt32LE(0xFFFFFFFD,0);fat.writeUInt32LE(END,4);fat.writeUInt32LE(END,8);
 for(let i=0;i<bodySecs;i++)fat.writeUInt32LE(i===bodySecs-1?END:4+i,(3+i)*4);
 const ent=(name,type,child,right,start,size)=>{const e=Buffer.alloc(128),n=Buffer.from(name,'utf16le');n.copy(e);e.writeUInt16LE(n.length+2,64);e[66]=type;e[67]=1;
  e.writeUInt32LE(NONE,68);e.writeUInt32LE(right,72);e.writeUInt32LE(child,76);e.writeUInt32LE(start,116);e.writeUInt32LE(size,120);return e};
 const dir=Buffer.concat([ent('Root Entry',5,1,NONE,END,0),ent('FileHeader',2,NONE,2,2,256),ent('BodyText',1,3,NONE,0,0),ent('Section0',2,NONE,NONE,3,body.length)]);
 return Buffer.concat([head,fat,dir,pad(fh),pad(body)]);
}
// 엑셀(xlsx): 글은 공유 문자열로, 합친 칸은 mergeCell로 적는다. grid: 줄마다 칸의 글(빈 칸은 '')
function xlsx(grid,merges=[]){
 const strings=[],ref=(r,c)=>String.fromCharCode(65+c)+(r+1);
 const rows=grid.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((t,c)=>{if(t==='')return '';let i=strings.indexOf(t);if(i<0)i=strings.push(t)-1;return '<c r="'+ref(r,c)+'" t="s"><v>'+i+'</v></c>'}).join('')+'</row>').join('');
 return zip({'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  'xl/sharedStrings.xml':'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+strings.map(t=>'<si><t>'+t+'</t></si>').join('')+'</sst>',
  'xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows+'</sheetData>'+
   (merges.length?'<mergeCells>'+merges.map(m=>'<mergeCell ref="'+m+'"/>').join('')+'</mergeCells>':'')+'</worksheet>'});
}

async function check(width,pdf){
 role='admin';kept=new Map();
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:860,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-docfile-'+width}});
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,160))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=async q=>{assert.ok(await run('!!document.querySelector('+JSON.stringify(q)+')'),q);await run('document.querySelector('+JSON.stringify(q)+').click();true')};
 const until=async(expr,what,turns=300)=>{
  for(let i=0;i<turns;i++){if(await run(expr))return;await wait(100)}
  throw Error('대기 실패 '+width+' '+(what||expr)+' / '+await run('document.getElementById("docNote")?.textContent')+' '+errors);
 };
 let loaded=false;
 const open=async hash=>{
  await w.loadFile(path.join(__dirname,'../app/index.html'),{hash});
  if(loaded){const done=new Promise(r=>w.webContents.once('did-finish-load',r));w.webContents.reload();await done}
  loaded=true;
  await wait(300);await run('(()=>{const d=document.getElementById("intro");if(d.open)d.close();return true})()');
  await run(`window.testFile=null;(()=>{const real=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){
    if(this.type!=='file')return real.call(this);
    const dt=new DataTransfer();dt.items.add(window.testFile);this.files=dt.files;this.dispatchEvent(new Event('change',{bubbles:true}))}})();true`);
 };
 // 파일을 넣는다. 이미 있으면 ‘바꾸기’를 한 번 더 누른다.
 const put=async(slot,name,bytes)=>{
  const had=!!docs(stores,{role:'admin',email:'check@school.example'},'list').slots.find(s=>s.slot===slot).file;
  await run(`window.testFile=new File([Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'),c=>c.charCodeAt(0))],${JSON.stringify(name)});document.getElementById('docNote').textContent='';true`);
  await click('[data-docput="'+slot+'"]');
  if(had){await until('!!document.querySelector(\'[data-docyes="'+slot+'"]\')','바꿀지 묻기');
   if(slot==='duty')assert.match(await run('document.querySelector(".docAsk").textContent'),/업무분장표도 새 파일에서 읽은 내용으로 바뀌어요/);
   await click('[data-docyes="'+slot+'"]')}
  await until('/넣었어요/.test(document.getElementById("docNote").textContent)&&!document.querySelector("#adminDocRows button[disabled]")',name+' 넣기',/\.pdf$/i.test(name)?1050:300); // PDF는 앱이 스스로 끊는 시간(읽기 창 15+15초, 열기 30초, 쪽 40초)까지 기다린다. 바라는 결과는 그대로다.
  await wait(150);
 };
 const note=()=>run('document.getElementById("docNote").textContent');
 const state=()=>run('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const duty=async()=>((await state())?.sheets||[]).find(s=>/업무\s*분장/.test(s.name))?.rows||[];
 const closeView=()=>run('(()=>{const d=document.getElementById("docView");if(d.open)d.close();return true})()');

 await open('set-accounts');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="set-accounts"]')}
 await until('!document.getElementById("adminDocs").hidden&&document.querySelectorAll("#adminDocRows [data-doc]").length===3','관리자 설정에 세 칸');
 assert.equal(await run('document.querySelector("#docPick").accept'),'.png,.jpg,.jpeg,.pdf,.hwp,.hwpx,.xlsx');

 // 1. 한글(hwp): 순·구분·담당자·담당 업무·비고 꼴. 넣는 순간 업무분장표에 들어가고, 직위와 부서 묶음도 채워진다.
 await put('duty','업무분장.hwp',hwp('2027.3.1.자 예시초등학교 교직원 업무분장계획',[
  [0,0,'순'],[0,1,'구분'],[0,2,'담당자'],[0,3,'담당 업무'],[0,4,'비고'],
  [1,0,'1'],[1,1,'교장'],[1,2,'김가람'],[1,3,'총괄'],[1,4,''],
  [2,0,'2'],[2,1,'1-1'],[2,2,'이나래'],[2,3,'(연구부장) 연구기획\n교육과정 운영'],[2,4,'상담실'],
  [3,0,'3'],[3,1,'주무관'],[3,2,'박다온'],[3,3,'학교회계 지출'],[3,4,'행정실'],
  [4,0,'4'],[4,1,'조리실무사'],[4,2,'최라온'],[4,3,'조리, 배식'],[4,4,'식생활관'],
  [5,0,'5'],[5,1,'돌봄전담사'],[5,2,'정마루'],[5,3,'돌봄교실 운영'],[5,4,'돌봄실']],true));
 assert.match(await note(),/5명을 업무분장표에 바로 넣었어요/);
 assert.doesNotMatch(await note(),/캡처에서 읽은 글자/);
 let rows=await duty();
 assert.deepEqual(rows[0],['이름','직위','부서','담당 업무','장소']);
 assert.deepEqual(rows.slice(1),[['김가람','교장','교원','총괄',''],['이나래','1-1','교원','(연구부장) 연구기획 교육과정 운영','상담실'],
  ['박다온','주무관','행정실','학교회계 지출','행정실'],['최라온','조리실무사','급식실','조리, 배식','식생활관'],['정마루','돌봄전담사','돌봄·늘봄','돌봄교실 운영','돌봄실']]);
 // 넣은 뒤에는 읽은 표를 바로 보여 주고, 그 안에서 되돌릴 수 있다.
 await until('document.getElementById("docView").open&&!!document.querySelector("#docFacts .docTable")','읽은 표 보기');
 assert.match(await run('document.getElementById("docFactNote").textContent'),/5명을 업무분장표에 바로 넣었어요/);
 await closeView();
 // 업무분장 화면에 바로 나온다.
 await run('location.hash="#info-duty";true');await wait(250);
 assert.equal(await run('document.querySelectorAll("#dlist .dp").length'),5);
 assert.match(await run('document.getElementById("dgrp").textContent'),/교원 2.*행정실 1.*급식실 1.*돌봄·늘봄 1/);
 await run('location.hash="#set-accounts";true');await wait(250);

 // 2. 한글(hwpx): 부서 칸이 두 줄에 걸쳐 합쳐진 표. 새 파일로 바꾸면 업무분장표도 새 내용으로 통째로 바뀐다.
 await put('duty','업무분장.hwpx',hwpx('2027학년도 업무분장표',[
  [0,0,'부서'],[0,1,'직위'],[0,2,'성 명'],[0,3,'담당 업무'],
  [1,0,'교무부',2],[1,1,'부장'],[1,2,'한 가 온'],[1,3,'학사 일정'],
  [2,1,'교사'],[2,2,'서나루(겸임)'],[2,3,'생활기록부'],
  [3,0,'행정실'],[3,1,'실장'],[3,2,'문다래'],[3,3,'예산, 계약']]));
 assert.match(await note(),/3명을 업무분장표에 바로 넣었어요/);
 rows=await duty();
 assert.deepEqual(rows.slice(1),[['한가온','부장','교무부','학사 일정',''],['서나루','교사','교무부','생활기록부',''],['문다래','실장','행정실','예산, 계약','']]);
 await closeView();
 // 되돌리면 앞 파일에서 넣은 다섯 명으로 돌아간다. 넣은 파일은 그대로다.
 await click('#docDutyUndo');
 assert.match(await note(),/넣기 전으로 되돌렸어요/);
 assert.deepEqual((await duty()).slice(1).map(r=>r[0]),['김가람','이나래','박다온','최라온','정마루']);

 // 3. 엑셀(xlsx): 한 줄에 두 사람이 나란히 있는 표(성명·담당 업무가 두 묶음), 업무가 아래 줄로 이어지는 사람
 await put('duty','업무분장.xlsx',xlsx([
  ['2027학년도 업무분장','','',''],
  ['성명','담당업무','성명','담당업무'],
  ['강하늘','교육과정','윤보라','방과후학교'],
  ['','학사 일정','','돌봄 연계'],
  ['임새벽','정보 보안','','']],['A1:D1']));
 assert.match(await note(),/3명을 업무분장표에 바로 넣었어요/);
 rows=await duty();
 assert.deepEqual(rows.slice(1).map(r=>[r[0],r[3]]),[['강하늘','교육과정, 학사 일정'],['임새벽','정보 보안'],['윤보라','방과후학교, 돌봄 연계']]);
 await closeView();

 // 3-1. 이메일을 적어 둔 뒤 바뀐 파일을 다시 넣어도, 그대로 있는 분의 이메일과 손으로 더한 칸은 남는다(v0.1.90). 파일에 있는 칸은 새 내용을 따른다.
 await run(`(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2")),sh=s.sheets.find(x=>/업무\\s*분장/.test(x.name));sh.rows[0].push("이메일","연수 번호");
  for(const [n,m,k] of [["강하늘","sky@school.example","A-1"],["임새벽","dawn@school.example",""],["윤보라","bora@school.example","C-3"]])sh.rows.find(r=>r[0]===n).push(m,k);
  localStorage.setItem("work-dash-v2",JSON.stringify(s));return true})()`);
 await open('set-accounts');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="set-accounts"]')}
 await until('document.querySelectorAll("#adminDocRows [data-doc]").length===3','다시 연 관리자 설정');
 const mailed=await duty();
 await put('duty','새업무분장.xlsx',xlsx([['성명','담당업무','장소'],['윤보라','도서관 운영','도서관'],['강하늘','평가 계획',''],['새가온','방송 장비','방송실']]));
 assert.match(await note(),/3명을 업무분장표에 바로 넣었어요/);assert.match(await note(),/적어 둔 이메일 2명은 그대로 두었어요/);
 rows=await duty();
 assert.deepEqual(rows[0],['이름','직위','부서','담당 업무','장소','이메일','연수 번호']);
 assert.deepEqual(rows.slice(1).map(r=>[r[0],r[3],r[4],r[5],r[6]]),[['윤보라','도서관 운영','도서관','bora@school.example','C-3'],['강하늘','평가 계획','','sky@school.example','A-1'],['새가온','방송 장비','방송실','','']]);
 await closeView();await click('#docDutyUndo');assert.deepEqual(await duty(),mailed,'되돌리면 빠졌던 분의 이메일까지 돌아온다');
 // 뒤의 사례를 위해 처음 표 모양으로 돌려 둔다.
 await run(`(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2")),sh=s.sheets.find(x=>/업무\\s*분장/.test(x.name));sh.rows=sh.rows.map(r=>r.slice(0,5));localStorage.setItem("work-dash-v2",JSON.stringify(s));return true})()`);
 await open('set-accounts');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="set-accounts"]')}
 await until('document.querySelectorAll("#adminDocRows [data-doc]").length===3','처음 모양으로 다시 열기');

 // 4. PDF: 이 PC의 읽기 창에서 글자와 표의 선으로 읽는다.
 await put('duty','업무분장.pdf',pdf);
 assert.match(await note(),/3명을 업무분장표에 바로 넣었어요/);
 rows=await duty();
 assert.deepEqual(rows.slice(1).map(r=>[r[0],r[1],r[2]]),[['김가람','부장','교무부'],['이나래','교사','교무부'],['정마루','주무관','행정실']]);
 assert.match(rows[1][3].replace(/\s/g,''),/교육과정편성·운영.*학사일정관리/);
 await closeView();

 // 4-1. 일부만 읽은 PDF(쪽이 많거나 스캔한 쪽이 많은 것): 무엇이 빠졌는지 알리고, 업무분장표에 저절로 넣지 않는다.
 cutNext={total:40,read:15,scans:0,lines:false};
 await put('duty','긴업무분장.pdf',pdf);
 assert.match(await note(),/40쪽 가운데 앞의 15쪽만 읽었어요/);assert.match(await note(),/저절로 옮기지 않았어요/);
 assert.doesNotMatch(await note(),/업무분장표에 바로 넣었어요/);
 await closeView();

 // 4-2. 머리줄이 없는 표: 이름이 든 칸과 글이 가장 긴 칸을 내용으로 알아본다. 부서나 직위를 사람으로 넣지 않는다.
 await put('duty','업무분장.xlsx',xlsx([
  ['1','교무부','부장','김가람','교육과정 편성 및 운영, 학사 일정'],
  ['2','교무부','교사','이나래','생활기록부, 전입·전출'],
  ['3','연구부','부장','박다온','연수, 수업 공개, 평가 계획'],
  ['4','행정실','주무관','정마루','예산, 계약, 시설 관리']]));
 assert.match(await note(),/4명을 업무분장표에 바로 넣었어요/);
 rows=await duty();
 assert.deepEqual(rows.slice(1).map(r=>r.slice(0,3)),[['김가람','부장','교무부'],['이나래','교사','교무부'],['박다온','부장','연구부'],['정마루','주무관','행정실']]);
 assert.match(rows[1][3],/교육과정 편성/);
 await closeView();
 // 뒤의 사례가 앞과 같은 흐름이 되도록 세 사람짜리 표로 돌려 둔다.
 await put('duty','업무분장.pdf',pdf);
 assert.match(await note(),/3명을 업무분장표에 바로 넣었어요/);
 await closeView();

 // 5. 표에서 사람을 찾지 못한 파일: 파일은 넣되 업무분장표는 건드리지 않고, 까닭을 알려 준다.
 await put('duty','안내문.hwpx',hwpx('업무분장은 다음 주에 안내합니다.',[]));
 assert.match(await note(),/이름과 담당 업무 칸을 찾지 못해 업무분장표에는 넣지 못했어요/);
 assert.equal((await duty()).length,4);
 await closeView();

 // 6. 학교 계정 안내(엑셀): 넣는 순간 잠금 정보에 들어간다. 안내 문구와 화면 저장소에는 값이 없다.
 await put('accounts','학교 계정.xlsx',xlsx([['사이트','아이디','비밀번호'],['학교 누리집','fixture-web','fixture-7391'],['도서관 프로그램','lib_example','books-0412']]));
 assert.match(await note(),/잠금 정보에 2개를 넣었어요/);
 assert.doesNotMatch(await note(),/fixture-7391|books-0412/);
 const locks=access(cell('locks'),{role:'admin',email:'check@school.example'},'list',{}).items;
 assert.deepEqual(locks.map(x=>x.name).sort(),['도서관 프로그램','학교 누리집']);
 assert.equal(JSON.stringify(locks).includes('fixture-7391'),false);
 assert.equal(await run('JSON.stringify(localStorage).includes("fixture-7391")'),false);
 assert.equal(await run('document.getElementById("docView").open'),false,'열면 기록이 남는 자료는 저절로 열지 않는다');
 // 6-2. 머리말이 영문(ID·PW)인 표와, 항목과 값이 세로로 놓인 표도 읽는다. 머리줄을 계정으로 넣지 않는다.
 const names=()=>access(cell('locks'),{role:'admin',email:'check@school.example'},'list',{}).items.map(x=>x.name).sort();
 await put('accounts','학교 계정.xlsx',xlsx([['구분','ID','PW'],['방송실','broadcast','onair7788']]));
 assert.match(await note(),/잠금 정보에 1개를 넣었어요/);
 assert.ok(names().includes('방송실')&&!names().includes('구분'));
 await put('accounts','학교 계정.xlsx',xlsx([['사이트','급식 프로그램'],['아이디','meal_ex'],['비밀번호','lunch-0090'],['사이트','과학실 장비'],['아이디','sci_ex'],['비밀번호','lab-4410']]));
 assert.match(await note(),/잠금 정보에 2개를 넣었어요/);
 assert.ok(names().includes('급식 프로그램')&&names().includes('과학실 장비'));
 assert.equal(names().some(n=>/아이디|비밀번호|사이트|meal_ex|lunch/.test(n)),false);
 assert.doesNotMatch(await note(),/lunch-0090|lab-4410/);
 // 비상연락망은 읽은 표를 파일과 함께 보관만 한다.
 await put('contacts','비상연락망.xlsx',xlsx([['이름','연락처'],['교무실','063-000-0000']]));
 assert.match(await note(),/‘보기’를 누르면 정리된 표가 보여요/);
 assert.match(stores.file('contacts','current').read().text,/교무실\t063-000-0000/);

 // 7. 이 기능이 생기기 전에 넣어 둔 업무배정표: 업무분장표가 비어 있으면 한 번만 알아서 읽어 넣는다.
 await run('localStorage.clear();true');
 await open('set-accounts');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="set-accounts"]')}
 stores.file('duty','current').write({data:hwpx('업무분장',[[0,0,'성명'],[0,1,'담당 업무'],[1,0,'오누리'],[1,1,'과학실 관리']]).toString('base64'),text:''});
 const idx=stores.index.read();idx.slots.duty.current={...idx.slots.duty.current,name:'예전 업무분장.hwpx',type:'application/hwp+zip',at:'2027-03-02T00:00:00.000Z'};stores.index.write(idx);
 // 학교 계정 안내는 전에 읽은 내용에서 이미 계정을 찾았으므로 다시 넣지 않는다(한 번 확인한 것만 기록에 남는다).
 const rereads=()=>docs(stores,{role:'admin',email:'check@school.example'},'list').log.filter(l=>l.act==='알아서 다시 읽기').length;
 for(let i=0;i<60&&!rereads();i++)await wait(100);
 assert.equal(rereads(),1,'방금 넣은 파일은 다시 읽지 않고, 새 PC에서 한 번만 확인한다');await wait(300);
 const kept6=names();
 const before=docs(stores,{role:'admin',email:'check@school.example'},'list').log.length;
 await open('set-accounts');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="set-accounts"]')}
 await until('(JSON.parse(localStorage.getItem("work-dash-v2"))?.sheets||[]).some(s=>/업무\\s*분장/.test(s.name)&&s.rows.length===2)','전에 넣어 둔 파일 읽어 넣기');
 assert.deepEqual((await duty())[1].slice(0,4),['오누리','','','과학실 관리']);
 assert.equal(docs(stores,{role:'admin',email:'check@school.example'},'list').log.length,before,'읽어 넣는 일로 기록을 더 남기지 않는다');
 assert.deepEqual(names(),kept6,'이미 들어간 계정은 다시 넣지 않는다');
 // 사람을 지워 표를 비워도, 같은 파일을 또 넣지는 않는다.
 await run('(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2"));const sh=s.sheets.find(x=>/업무\\s*분장/.test(x.name));sh.rows=[sh.rows[0]];localStorage.setItem("work-dash-v2",JSON.stringify(s));return true})()');
 await open('set-accounts');await wait(900);
 assert.equal((await duty()).length,1);
 // 8. 전에 넣어 두었지만 읽지 못한 학교 계정 안내: 한 번 알아서 다시 읽어 잠금 정보에 넣고, 사람이 본 것과 구분해 기록한다.
 stores.file('accounts','current').write({data:xlsx([['구분','ID','PW'],['도서 대출기','loan_ex','shelf-3302']]).toString('base64'),text:''});
 const idx2=stores.index.read();idx2.slots.accounts.current={...idx2.slots.accounts.current,name:'예전 계정.xlsx',at:'2027-03-03T00:00:00.000Z'};stores.index.write(idx2);
 await open('set-accounts');
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="set-accounts"]')}
 for(let i=0;i<60&&!names().includes('도서 대출기');i++)await wait(100);
 assert.ok(names().includes('도서 대출기'),'전에 못 읽은 계정 안내를 다시 읽어 넣는다');
 assert.ok(docs(stores,{role:'admin',email:'check@school.example'},'list').log.some(l=>l.act==='알아서 다시 읽기'&&l.name==='학교 계정 안내'));
 assert.equal(await run('JSON.stringify(localStorage).includes("shelf-3302")'),false);
 // 선생님 화면에서는 알아서 넣지 않는다(넣는 일은 관리자만).
 role='teacher';await run('localStorage.clear();true');await open('info-duty');await wait(900);
 assert.equal((await duty()).length,0);
 w.destroy();
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const p=new BrowserWindow({show:false,webPreferences:{sandbox:true,partition:'docfile-print'}});
 await p.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(`<meta charset=utf-8><style>body{font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:11pt}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:4px 6px}</style>
  <h2>2027학년도 예시초등학교 업무분장표</h2><table><tr><th>부서</th><th>직위</th><th>성 명</th><th>담당 업무</th><th>비고</th></tr>
  <tr><td rowspan=2>교무부</td><td>부장</td><td>김가람</td><td>- 교육과정 편성·운영<br>- 학사 일정 관리</td><td>1-1</td></tr>
  <tr><td>교사</td><td>이나래</td><td>- 학적 관리</td><td>2-1</td></tr>
  <tr><td>행정실</td><td>주무관</td><td>정마루</td><td>예산, 지출</td><td></td></tr></table>`));
 const pdf=await p.webContents.printToPDF({pageSize:'A4'});p.destroy();
 for(const n of [1366,390]){await check(n,pdf);console.log('PASS docfile',n)}
 assert.deepEqual(errors,[]);app.exit(0);
}).catch(err=>{console.error(err,errors);app.exit(1)});
