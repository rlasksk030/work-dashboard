'use strict';
// npx --no-install electron tests/electron-docshapes.cjs
// 학교에서 실제로 넣는 여러 모양의 캡처가 넣는 순간 알아서 정리되어 들어가는지 봅니다(나나 요청 2026-12-23: 캡처와 파일 자동 등록 다시 점검).
//  - 칸이 좁아 이름이 두 줄로 나뉘고 빈칸이 많은 업무분장표, 어두운 머리줄에 세로 선이 없는 표, 선이 아주 옅은 엑셀 화면
//  - 학교 계정 안내: 머리말이 ID·PW인 표, 표가 아닌 줄글, 항목과 값이 세로로 놓인 표
//  - 교직원 명단 캡처(이름과 이메일 주소), 쪽지 캡처(띄어쓰기)
// 모두 이 검사에서 그린 가상 자료(지어낸 이름, school.example, fixture 값)입니다. 프로그램의 실제 읽기 경로로 읽고, 네트워크는 모두 막습니다.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=(a=>{if(!process.env.WD_TRACE_TMP)return a;const wrap=f=>(...x)=>{try{const r=f(...x);return r&&r.catch?r.catch(e=>console.error('SOFT FAIL '+String(e.message).slice(0,900))):r}catch(e){console.error('SOFT FAIL '+String(e.message).slice(0,900))}};return new Proxy(wrap(a),{get:(_,k)=>typeof a[k]==='function'?wrap(a[k]):a[k]})})(require('node:assert/strict'));
let dumpN=0;const dump=(tag,pixels,w,h,out)=>{if(!process.env.WD_TRACE_TMP)return;try{const d=require('node:path').join(process.cwd(),'ocr-dump');require('node:fs').mkdirSync(d,{recursive:true});const n=require('node:path').basename(__filename,'.cjs')+'-'+(++dumpN)+'-'+tag+'-'+w+'x'+h;require('node:fs').writeFileSync(require('node:path').join(d,n+'.gray'),Buffer.from(pixels));console.error('READ '+n+' '+JSON.stringify(out))}catch(e){console.error('DUMP FAIL',e.message)}};
const {docs}=require('../app/school-docs.cjs'),{access}=require('../app/school-locks.cjs'),{readGrid,readCapture}=require('../app/read-capture.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'school-docshapes-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const actor='00000000-0000-4000-8000-000000000001',admin={role:'admin',email:'admin@school.example'};
let kept=new Map(),errors=[];
const cell=key=>({read:()=>kept.has(key)?structuredClone(kept.get(key)):null,write:v=>kept.set(key,structuredClone(v)),clear:()=>kept.delete(key)});
const stores={index:cell('index'),file:(slot,gen)=>cell(slot+':'+gen)};
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role:'admin',email:admin.email}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:[{id:actor,email:admin.email,role:'admin'}]}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:team',(_,op)=>op==='sheetLinks'?{links:[]}:{data:{actor,people:[{id:actor,email:admin.email,role:'admin'}],role:'admin',requests:[],answers:[],events:[]},drafts:[]});
ipcMain.handle('school:sheets',(_,op)=>op==='status'?{enabled:false,connected:false,staff:[]}:{error:'disabled'});
ipcMain.handle('school:lock',(_,op,input)=>{try{return access(cell('locks'),admin,op,input)}catch{return {error:'잠금 정보를 저장할 수 없어요.'}}});
ipcMain.handle('school:docs',(_,op,input)=>{try{return docs(stores,admin,op,input||{})}catch(err){return {error:['size','kind','name'].includes(err?.message)?err.message:'failed'}}});
// 실패했을 때 무엇을 읽었는지 알 수 있게, 마지막으로 읽은 표(가상 자료)를 적어 둔다.
let lastGrid=null;
ipcMain.handle('dash:read-table',async(_,pixels,w,h)=>{lastGrid=await readGrid(pixels,w,h);dump('grid',pixels,w,h,lastGrid);return lastGrid});
ipcMain.handle('dash:read-capture',async(_,pixels,w,h,latin)=>{const t=await readCapture(pixels,w,h,latin===true);dump(latin===true?'latin':'text',pixels,w,h,t);return t});

const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
const page=(body,font,extra='')=>`<meta charset=utf-8><style>body{margin:14px;background:#fff;font:${font}px 'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#111}table{border-collapse:collapse;width:100%}td,th{border:1px solid #333;padding:3px 6px;vertical-align:middle}th{background:#e4e4e4}h2{font-size:17px;text-align:center}${extra}</style>${body}`;
const table=rows=>'<table>'+rows.map((r,i)=>'<tr>'+r.map(c=>i?`<td>${esc(c)}</td>`:`<th>${esc(c)}</th>`).join('')+'</tr>').join('')+'</table>';
// 한글 프로그램의 업무분장표처럼 이름 칸이 좁아 세 글자 이름이 두 줄로 나뉘고, 비고 칸은 절반이 비어 있다.
const NARROW=[['1','교장','김가람','학교 운영 총괄',''],['2','교감','이나래','교무 지원, 교원 인사, 복무',''],['3','1-1','박다온','(교무부장) 교육과정 편성 및 운영, 학사 일정, 교직원 회의','교무실'],
 ['4','1-2','최라온','학적 관리, 생활기록부, 전입·전출',''],['5','2-1','정마루','(연구부장) 연수, 수업 공개, 평가 계획','연구실'],['6','2-2','강바다','독서 교육, 도서관 운영','도서실'],
 ['7','3-1','조사랑','정보 보안, 정보 기기 관리',''],['8','3-2','윤아름','학교 폭력 예방, 생활 지도',''],['9','주무관','장자람','학교회계 지출, 급여','행정실'],['10','실무사','임차오','공문 접수, 물품 관리','']];
const narrow='<h2>2027.3.1.자 예시초등학교 교직원 업무분장</h2><table style="table-layout:fixed;width:730px"><colgroup>'+[4,12.5,6.5,65.5,11.5].map(w=>'<col style="width:'+w+'%">').join('')+'</colgroup>'
 +'<tr><th>순</th><th>구분</th><th>담당자</th><th>담당 업무</th><th>비고</th></tr>'
 +NARROW.map(r=>'<tr>'+r.map((c,k)=>`<td style="text-align:${k===3?'left':'center'};word-break:break-all">${esc(c)}</td>`).join('')+'</tr>').join('')+'</table>';
const V=[['부서','직위','성명','담당 업무','장소'],['교무부','부장','김가람','교육과정 운영, 학사 일정, 교직원 회의','교무실'],['교무부','교사','이나래','생활기록부, 전입·전출','과학실'],
 ['연구부','부장','박다온','연수, 수업 공개, 평가 계획','연구실'],['연구부','교사','최라온','독서 교육, 도서관 운영','도서실'],['행정실','실장','정마루','예산, 계약, 시설 관리','행정실'],['행정실','주무관','한가온','지출, 급여','행정실']];
const A=[['학교 누리집','fixture-web','fixture-7391'],['도서관 프로그램','lib_example','books-0412'],['방송실','broadcast','onair7788']];
const STAFF=[['김가람','garam.kim'],['이나래','narae.lee'],['박다온','daon.park'],['최라온','raon.choi'],['정마루','maru.jung'],['강바다','bada.kang'],['조사랑','sarang.jo'],['윤아름','areum.yun']];
const NOTE=`<div style="width:520px;border:1px solid #bbb"><div style="background:#3b5b86;color:#fff;padding:6px 10px;font-weight:700">받은 쪽지</div>
<div style="padding:8px 12px;border-bottom:1px solid #ddd;color:#555;font-size:12px;line-height:1.7">보낸 사람: 박다온 (연구부)<br>받는 사람: 전체 교직원<br>보낸 시각: 2027-03-08 오전 9:12</div>
<div style="padding:14px 12px;line-height:1.75">[연구] 2027학년도 교육과정 수요조사 안내<br><br>선생님들 안녕하세요. 교육과정 수요조사 설문을 3월 12일(금) 16:30까지 제출해 주시기 바랍니다.<br>3월 17일 수요일 15:00 도서실에서 교육과정 협의회가 있습니다.</div></div>`;
const PAGES={
 narrow:[page(narrow,12),790],
 dark:[page(table(V),14,'th{background:#385776!important;color:#fff}tr:nth-child(even) td{background:#f1f4f8}td,th{border-left:0!important;border-right:0!important}'),900],
 light:[page(table(V),13,'td,th{border:1px solid #d4d4d4!important;background:#fff!important}'),900],
 idpw:[page(table([['구분','ID','PW'],...A]),14),700],
 lines:[page(A.map(r=>`<p><b>${r[0]}</b><br>아이디: ${r[1]}<br>비밀번호: ${r[2]}</p>`).join(''),15),500],
 down:[page(A.map(r=>table([['항목','내용'],['사이트',r[0]],['아이디',r[1]],['비밀번호',r[2]]])).join('<br>'),14),500],
 staff:[page(table([['이름','이메일','직위'],...STAFF.map(([n,id])=>[n,id+'@school.example','교사'])]),13,'table{width:640px}'),700],
 note:[page(NOTE,13),560]
};
// 화면을 100% 크기로 찍은 캡처처럼 만든다(맥에서는 두 배로 찍히므로 줄인다).
async function capture(html,width,tag){
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:300,webPreferences:{sandbox:true,partition:'docshapes-draw-'+tag}});
 try{
  const file=path.join(profile,tag+'.html');fs.writeFileSync(file,html);
  await w.loadFile(file);await wait(250);
  const height=Math.min(1700,await w.webContents.executeJavaScript('document.documentElement.scrollHeight'));
  w.setContentSize(width,height);await wait(250);
  return (await w.webContents.capturePage()).resize({width}).toPNG().toString('base64');
 }finally{w.destroy()}
}
const tight=t=>String(t).replace(/\s/g,'');
async function check(shots){
 const w=new BrowserWindow({show:false,useContentSize:true,width:1366,height:860,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-docshapes'}});
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,160))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=async q=>{assert.ok(await run('!!document.querySelector('+JSON.stringify(q)+')'),q);await run('document.querySelector('+JSON.stringify(q)+').click();true')};
 const until=async(expr,what)=>{
  for(let i=0;i<900;i++){if(await run(expr))return;await wait(100)}
  throw Error('대기 실패 '+(what||expr)+' / '+await run('document.getElementById("docNote")?.textContent')+' '+errors);
 };
 const open=async hash=>{
  await w.loadFile(path.join(__dirname,'../app/index.html'),{hash});
  await wait(300);await run('(()=>{const d=document.getElementById("intro");if(d.open)d.close();return true})()');
  await run(`window.testFile=null;(()=>{const real=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){
    if(this.type!=='file')return real.call(this);
    const dt=new DataTransfer();dt.items.add(window.testFile);this.files=dt.files;this.dispatchEvent(new Event('change',{bubbles:true}))}})();true`);
 };
 const file=(png,name)=>`new File([Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0))],${JSON.stringify(name)},{type:'image/png'})`;
 const note=()=>run('document.getElementById("docNote").textContent');
 // 넣기: 이미 넣어 둔 칸이면 ‘바꾸기’를 한 번 더 누른다.
 const put=async(slot,png)=>{
  await run('(()=>{const d=document.getElementById("docView");if(d.open)d.close();return true})()');
  await run('window.testFile='+file(png,'캡처.png')+';true');
  await click('[data-docput="'+slot+'"]');
  await wait(150);
  if(await run('!!document.querySelector("[data-docyes]")'))await click('[data-docyes]');
  await until('/넣었어요|못했어요|읽지 못해/.test(document.getElementById("docNote").textContent)&&!/넣고 있어요|읽고 있어요/.test(document.getElementById("docNote").textContent)',slot+' 넣기');
 };
 const duty=async()=>((await run('JSON.parse(localStorage.getItem("work-dash-v2"))'))?.sheets||[]).find(s=>/업무\s*분장/.test(s.name))?.rows.slice(1)||[];
 const locks=()=>access(cell('locks'),admin,'list',{}).items.map(x=>tight(x.name)).sort();
 const secret=name=>{const item=access(cell('locks'),admin,'list',{}).items.find(x=>tight(x.name)===name);return access(cell('locks'),admin,'show',{id:item.id}).value};

 await open('set-accounts');
 await until('!document.getElementById("adminDocs").hidden&&document.querySelectorAll("#adminDocRows [data-doc]").length===3','관리자 설정에 세 칸');

 // 1. 칸이 좁은 업무분장표: 두 줄로 나뉜 이름을 자음·모음으로 쪼개지 않고, 빈칸에 헛글자를 넣지 않는다.
 await put('duty',shots.narrow);
 assert.match(await note(),/10명을 업무분장표에 바로 넣었어요/);
 let rows=await duty();
 assert.deepEqual(rows.map(r=>r[0]),NARROW.map(r=>r[2]),'이름 열 명 모두');
 assert.deepEqual(rows.map(r=>tight(r[1])),NARROW.map(r=>r[1]),'구분(직위·학급)');
 assert.deepEqual(rows.map(r=>tight(r[4])),NARROW.map(r=>r[4]),'빈 비고 칸은 비워 둔다');
 assert.match(tight(rows[2][3]),/교육과정편성및운영/);
 console.log('PASS 좁은 칸 업무분장표 캡처 → 10명, 빈칸은 빈칸으로');

 // 2. 어두운 머리줄에 세로 선이 없는 표: 머리말을 못 읽어도 부서를 사람으로 넣지 않는다.
 await put('duty',shots.dark);
 assert.match(await note(),/6명을 업무분장표에 바로 넣었어요/);
 rows=await duty();
 assert.deepEqual(rows.map(r=>r[0]),V.slice(1).map(r=>r[2]));
 assert.deepEqual(rows.map(r=>tight(r[2])),V.slice(1).map(r=>r[0]),'부서는 부서 칸으로');
 assert.deepEqual(rows.map(r=>tight(r[4])),V.slice(1).map(r=>r[4]),'장소도 내용으로 알아본다');
 console.log('PASS 어두운 머리줄·세로 선 없는 표 → 6명');

 // 3. 선이 아주 옅은 표(엑셀 화면): 칸을 모두 찾는다.
 await put('duty',shots.light);
 assert.match(await note(),/6명을 업무분장표에 바로 넣었어요/);
 rows=await duty();
 assert.deepEqual(rows.map(r=>[r[0],tight(r[1]),tight(r[2]),tight(r[4])]),V.slice(1).map(r=>[r[2],r[1],r[0],r[4]]));
 console.log('PASS 옅은 선 표 → 6명, 직위·부서·장소');

 // 4. 학교 계정 안내 세 가지 꼴. 넣을 때마다 잠금 정보를 비우고, 이름·아이디·비밀번호가 바르게 들어갔는지 본다.
 for(const [key,label] of [['idpw','ID·PW 머리줄'],['lines','줄글'],['down','세로형 표']]){
  kept.delete('locks');
  await put('accounts',shots[key]);
  assert.match(await note(),/잠금 정보에 3개를 넣었어요/,label);
  assert.doesNotMatch(await note(),/fixture-7391|books-0412|onair7788/);
  assert.deepEqual(locks(),A.map(r=>tight(r[0])).sort(),label+' 이름');
  for(const [name,id,pw] of A)assert.equal(secret(tight(name)),'아이디 '+id+' / 비밀번호 '+pw,label+' '+name);
  console.log('PASS 계정 안내 캡처('+label+') → 3개');
 }
 assert.equal(await run('/fixture-7391|books-0412|onair7788/.test(JSON.stringify(localStorage))'),false,'화면 저장소에는 값이 없다');

 // 5. 교직원 명단 캡처: 표의 선이 있어도 이름과 주소를 뽑는다.
 await run('(()=>{const d=document.getElementById("schoolSetup");if(d&&!d.open)d.showModal?.();return true})()');
 await run('(()=>{const i=document.getElementById("sfRosterFile");const dt=new DataTransfer();dt.items.add('+file(shots.staff,'명단.png')+');i.files=dt.files;i.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 await until('/주소를 넣었어요|찾지 못했어요|읽지 못했어요/.test(document.getElementById("sfRosterNote").textContent)','명단 읽기');
 assert.match(await run('document.getElementById("sfRosterNote").textContent'),/8명의 주소를 넣었어요/);
 assert.deepEqual(await run('document.getElementById("sfStaff").value.split(/\\s+/).filter(Boolean)'),STAFF.map(([,id])=>id+'@school.example'));
 // 글자 읽기가 주소 앞부분의 점을 빈칸으로 읽어 이어 붙인 줄에는 ‘이어 만든 주소(확인)’ 표시가 붙는다. 이름과 주소는 그대로여야 한다.
 assert.deepEqual(await run('[...document.querySelectorAll("#sfRosterList li")].map(li=>li.textContent.replace(" · 이어 만든 주소(확인)",""))'),STAFF.map(([n,id])=>n+' · '+id+'@school.example'));
 console.log('PASS 교직원 명단 캡처 → 이름과 주소 8명');
 w.destroy();

 // 6. 쪽지 캡처: 글자 사이를 띄워 읽지 않는다(‘교 육 과정’이 아니라 ‘교육과정’).
 const n=new BrowserWindow({show:false,webPreferences:{sandbox:true,partition:'docshapes-note'}});
 await n.loadFile(path.join(profile,'note.html'));
 const px=await n.webContents.executeJavaScript(`(async()=>{const img=new Image();img.src='data:image/png;base64,${shots.note}';await img.decode();
  const f=Math.min(2,4100/Math.max(img.width,img.height)),w=Math.round(img.width*f),h=Math.round(img.height*f),c=document.createElement('canvas');c.width=w;c.height=h;
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(img,0,0,w,h);const d=x.getImageData(0,0,w,h).data,p=new Uint8Array(w*h);
  for(let i=0,j=0;i<p.length;i++,j+=4)p[i]=(77*d[j]+150*d[j+1]+29*d[j+2])>>8;return {w,h,p:Array.from(p)}})()`);
 n.destroy();
 const text=await readCapture(Uint8Array.from(px.p),px.w,px.h,false);
 dump('text',Uint8Array.from(px.p),px.w,px.h,text);
 assert.match(text,/교육과정 수요조사 안내/);
 assert.match(text,/3월 12일\( ?금\) ?16:30까지/);
 assert.match(text,/15:00 도서실에서 교육과정 협의회/);
 console.log('PASS 쪽지 캡처 → 띄어쓰기가 살아 있는 글');
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const shots={};
 for(const [tag,[html,width]] of Object.entries(PAGES))shots[tag]=await capture(html,width,tag);
 await check(shots);
 assert.deepEqual(errors,[]);app.exit(0);
}).catch(err=>{console.error(err,errors);console.error('LAST GRID '+JSON.stringify(lastGrid));app.exit(1)});
