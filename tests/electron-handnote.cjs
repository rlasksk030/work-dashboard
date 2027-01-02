'use strict';
// 손으로 쓴 쪽지 사진을 '쪽지 캡처 넣기'로 넣는 길을 실제 화면으로 확인한다. 가상 쪽지 그림만 쓰고 바깥 연결은 막는다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {readCapture,readNote}=require('../app/read-capture.cjs');
const p=fs.mkdtempSync(path.join(os.tmpdir(),'wd-hand-'));
app.setPath('userData',p);app.setPath('sessionData',p);
const out=process.env.WD_SHOTS||path.join(p,'shots');fs.mkdirSync(out,{recursive:true});
const errors=[],traffic=[];
app.on('window-all-closed',()=>{});
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(req,cb)=>{traffic.push(req.resourceType+' '+new URL(req.url).hostname);cb({cancel:true})}));
const notes=[];
ipcMain.handle('dash:snip',()=>true);
ipcMain.handle('school:notify',()=>true);
ipcMain.on('school:state',e=>e.returnValue={mode:'school',email:'staff@school.example',role:'teacher',windows:true});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:app.getVersion()}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:roles',()=>({members:[{email:'staff@school.example',role:'teacher'}]}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:sheets',()=>({enabled:false}));
ipcMain.handle('dash:read-capture',(_,pixels,w,h,latin)=>readCapture(pixels,w,h,latin===true));
// fake에 값을 두면 다음 한 번은 읽지 않고 그 값을 돌려준다(읽기 실패·대기처럼 일부러 만들기 어려운 결과를 화면에 넣어 본다).
let fake=null;
// fake가 묶음이면 넣은 차례대로 하나씩 돌려주고, wait가 있으면 그만큼 늦게 돌려준다(읽는 사이 다음 사진이 들어오는 경우).
ipcMain.handle('dash:read-note',async(_,pixels,w,h)=>{const queued=Array.isArray(fake)?fake.shift():fake;if(!Array.isArray(fake)||!fake.length)fake=null;
 const note=queued||await readNote(pixels,w,h);if(note.wait)await new Promise(r=>setTimeout(r,note.wait));notes.push(note);return {text:note.text,hand:note.hand===true,check:note.check===true,busy:note.busy===true,urls:note.urls||[]}});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const fixture=fs.readFileSync(path.join(__dirname,'fixture-hand.png')).toString('base64');
async function test(width,view){
 const w=new BrowserWindow({width,height:900,show:false,useContentSize:true,enableLargerThanScreen:true,
  webPreferences:{partition:'hand-'+width+(view||''),sandbox:true,contextIsolation:true,preload:path.resolve('app/preload.cjs')}});
 w.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message.slice(0,180))});
 const js=s=>w.webContents.executeJavaScript(s);
 const click=s=>js('document.querySelector('+JSON.stringify(s)+').click();true');
 const until=async s=>{for(let i=0;i<400;i++){if(await js(s))return;await wait(80)}throw Error(s+' '+errors)};
 const state=async()=>(await js("JSON.parse(localStorage.getItem(localStorage.getItem('work-dash-space-v1')==='live'?'work-dash-live-v1':'work-dash-v2'))"))||{events:[]};
 const shot=async name=>{await js('document.querySelector("#drop").scrollIntoView({block:"center"});true');await wait(200);
  fs.writeFileSync(path.join(out,width+'-'+(view||'m')+'-hand-'+name+'.png'),(await w.webContents.capturePage()).resize({width}).toPNG())};
 await w.loadFile(path.resolve('app/index.html'));await wait(200);
 await click('#introOK');
 if(width<701){await js("document.querySelector('#mapp [data-mtab=all]')?.click();true");
  if(await js(`!!document.querySelector('[data-mgo="sched-cal"]')`))await click('[data-mgo="sched-cal"]');else await js('location.hash="sched-cal"')}
 else await js('location.hash='+JSON.stringify(view));
 await wait(200);
 assert.ok(await js('document.querySelector("#auto").checked'),'알아서 등록이 켜져 있어야 이 검사가 뜻이 있다');
 assert.equal(await js('document.querySelector("#handsrc").offsetWidth'),0,'읽기 전에는 원본 칸이 보이지 않는다');
 const feed=(data,name)=>js(`(()=>{const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(data)}),c=>c.charCodeAt())],${JSON.stringify(name)},{type:'image/png'}));
  const input=document.getElementById('capimg');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
 const done="!document.getElementById('cands').textContent.includes('글자를 읽는 중')&&document.getElementById('cands').getAttribute('aria-busy')!=='true'";

 // 화면을 찍은 또렷한 인쇄 글자 한 줄을 쪽지 칸에 붙여넣는다.
 const pastePrint=()=>js(`(async()=>{
  const c=document.createElement('canvas');c.width=800;c.height=112;
  const t=c.getContext('2d');t.fillStyle='#fff';t.fillRect(0,0,800,112);t.fillStyle='#171717';t.font='32px "Apple SD Gothic Neo","Malgun Gothic",sans-serif';
  t.fillText('2027. 04. 15.  14:00  운영 회의',28,64);
  const dt=new DataTransfer();dt.items.add(new File([await new Promise(r=>c.toBlob(r))],'일정.png',{type:'image/png'}));
  document.getElementById('drop').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return true;
 })()`);
 // 1. 손으로 쓴 쪽지: 손글씨 읽기로 읽고, 원본을 보여 주며, 알아서 등록하지 않는다.
 await feed(fixture,'쪽지.png');await until(done);
 const note=notes[notes.length-1];
 assert.equal(note.hand,true,'손글씨로 알아봐야 한다: '+JSON.stringify(note));
 const text=(await js("document.getElementById('drop').value")).replace(/\s/g,'');
 console.log('HAND',width,JSON.stringify(note.text));
 for(const word of ['교육과정','수요조사','도서실','협의회','과학실','체험학습','결과보고서','금요일까지'])assert.ok(text.includes(word),word+' 없음: '+text);
 assert.equal(await js('document.querySelector("#handsrc").hidden'),false);
 await until('document.querySelector("#handimg").naturalWidth>0');
 // 원본은 쪽지 칸 아래, 일정 후보 위에 놓인다. '오늘' 화면으로 옮겨 붙은 쪽지 칸에서도 같다.
 const top=id=>js('Math.round(document.getElementById('+JSON.stringify(id)+').getBoundingClientRect().top)');
 assert.ok(await js('document.querySelector("#handsrc").offsetWidth>200&&document.querySelector("#handimg").offsetHeight>60'));
 // 세 자리를 한 번에 잰다. 따로 재면 화면이 움직이는 사이에 순서가 뒤바뀌어 보일 수 있다.
 const tops=await js('["drop","handsrc","cands"].map(id=>Math.round(document.getElementById(id).getBoundingClientRect().top))');
 assert.ok(tops[0]<tops[1]&&tops[1]<tops[2],tops.join());
 assert.equal(await js('document.querySelector("#handsrc").parentElement===document.querySelector("#cands").parentElement'),true);
 assert.ok(await js('document.querySelector("#handimg").src.startsWith("blob:")'));
 assert.ok(await js('document.querySelector("#handsrc").innerText.includes("손글씨 읽기로 읽었어요")'));
 assert.equal((await state()).events.length,0,'손글씨는 확인 전에 등록하면 안 된다');
 // 원본 그림이 칸 밖으로 넘치지 않는다
 assert.deepEqual(await js(`[...document.querySelectorAll('html,#handsrc,#cands')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.id||x.tagName)`),[]);
 assert.ok(await js('document.querySelector("#handimg").getBoundingClientRect().width<=document.querySelector("#handsrc").getBoundingClientRect().width'));
 await shot('note');
 // 날짜 숫자를 다 읽지 못한 줄은 어느 줄인지 알려 준다.
 const first=(await js("document.getElementById('drop').value")).split('\n')[0];
 if(!/\d{1,2}\s*월\s*\d{1,2}\s*일/.test(first)){
  assert.ok(await js('document.querySelector("#handmiss").offsetWidth>0&&document.querySelector("#handmiss").textContent.includes("교육과정")'),first);
  // 숫자가 하나도 없으면 후보에서 빠지고, 일부만 읽히면(‘월 2일’) 틀린 날짜로 들어온다. 어느 쪽이든 알림이 떠 있고 등록은 되지 않았다.
  assert.equal((await state()).events.length,0);
 }
 // 위 칸에서 숫자를 고치고 다시 뽑으면 후보에 들어가고, 알림은 사라지고, 원본은 그대로 남는다.
 await js(`(()=>{const d=document.getElementById('drop');d.value=d.value.replace(/^.*교육과정/,'3월 12일(금)까지 교육과정');return true})()`);
 await click('#extract');await wait(120);
 assert.equal(await js('document.querySelector("#handmiss").hidden'),true);
 assert.equal(await js('document.querySelector("#handsrc").hidden'),false,'고치는 동안에는 원본이 남아 있어야 한다');
 assert.ok(await js('[...document.querySelectorAll("#cands [data-k=date]")].some(i=>i.value.endsWith("-03-12"))'),await js('[...document.querySelectorAll("#cands [data-k=date]")].map(i=>i.value).join()'));
 await shot('fixed');
 await click('#reg');await wait(150);
 const saved=await state();
 assert.ok(saved.events.some(e=>e.date.endsWith('-03-12')&&e.title.includes('수요조사')),JSON.stringify(saved.events.map(e=>[e.date,e.title])));
 assert.equal(await js('document.querySelector("#handsrc").offsetWidth'),0);
 assert.equal(await js('document.querySelectorAll("#handimgs img").length'),0);
 // 등록을 취소하면 글과 함께 원본도 돌아온다. 원본 없이 글만 돌아오면 숫자를 견줘 볼 수 없다.
 await js('window.confirm=()=>true;true');
 await click('#undoNote');await wait(200);
 assert.ok(!(await state()).events.some(e=>e.date.endsWith('-03-12')),'등록 취소');
 assert.ok((await js("document.getElementById('drop').value")).includes('수요조사'));
 assert.equal(await js('document.querySelector("#handsrc").hidden'),false,'등록을 취소하면 원본도 돌아와야 한다');
 assert.equal(await js('document.querySelectorAll("#handimgs img").length'),1);
 await until('document.querySelector("#handimg").naturalWidth>0');
 await click('#reg');await wait(150);
 assert.ok((await state()).events.some(e=>e.date.endsWith('-03-12')&&e.title.includes('수요조사')));
 assert.equal(await js('document.querySelectorAll("#handimgs img").length'),0);

 // 2. 다시 넣고 비우면 원본도 치워진다.
 await feed(fixture,'쪽지.png');await until(done);
 assert.equal(await js('document.querySelector("#handsrc").hidden'),false);
 // 손글씨 쪽지를 한 장 더 넣으면 두 원본이 넣은 차례대로 다 보인다(첫 장의 글이 칸에 남아 있으므로).
 await feed(fixture,'쪽지2.png');await wait(150);await until(done);
 assert.equal(await js('document.querySelectorAll("#handimgs img").length'),2);
 await until('[...document.querySelectorAll("#handimgs img")].every(i=>i.naturalWidth>0)');
 assert.deepEqual(await js('[...document.querySelectorAll("#handimgs img")].map(i=>i.alt)'),['넣은 쪽지 원본 1','넣은 쪽지 원본 2']);
 assert.deepEqual(await js(`[...document.querySelectorAll('html,#handsrc,#cands')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.id||x.tagName)`),[]);
 // 손글씨 글이 칸에 남아 있는 채로 인쇄 캡처를 더 넣어도, 손글씨 원본은 계속 보이고 알아서 등록하지 않는다.
 const kept=(await state()).events.length;
 await pastePrint();await wait(150);
 assert.equal(await js('document.querySelector("#handsrc").hidden'),false,'읽는 동안에도 앞 원본을 치우지 않는다');
 await until(done);
 assert.equal(notes[notes.length-1].hand,false);
 assert.equal(await js('document.querySelector("#handsrc").hidden'),false,'손글씨 글이 남아 있으면 원본도 남는다');
 assert.ok((await js("document.getElementById('drop').value")).replace(/\s/g,'').includes('운영회의'));
 assert.equal((await state()).events.length,kept,'손글씨 글이 섞인 칸은 알아서 등록하지 않는다');
 // 날짜가 빠진 줄을 알리는 규칙: 빠진 것만 알리고, 날짜가 아닌 말은 건드리지 않는다.
 // 날짜·시각이 빠진 줄을 알리는 규칙: 빠진 것은 한 줄에 여럿이어도 알리고, 날짜가 아닌 말은 건드리지 않는다.
 const missing=['월 2일(금)까지 제출','인원 월 5일까지','3월 일 회의','4월 리일 13시','월 모일금까지 제출','월요일 3월 일 협의','3월 12일 회의, 4월 일 연수','5월 1일 행사, 월 8일 제출','14시 분 도서실 협의회','내일 교시 후 교무실','4/ 회의','수요일 시 도서실에서 협의회','월 일 회의'];
 const whole=['3월 12일 회의','매월 2일 점검','12월 일정 안내','3월 말일까지','3월 당일 접수','3월 첫째 일요일','3월 일괄 제출 안내','4월 일시 변경 안내','5월 일지 작성','3월 일반 회계 정산','4월 반일 출장','월요일 15시 회의','3월 2일 월요일 1교시','학교시설 점검 3월 5일','시 낭송 대회 5월 3일','4/15 회의','1~2교시 후 4월 21일 13시 30분','2월 일일 점검'];
 assert.deepEqual(await js(`${JSON.stringify([...missing,...whole])}.filter(l=>handDoubt(l).length)`),missing);
 await click('#clear');
 assert.ok(await js('document.querySelector("#handsrc").hidden'));
 assert.equal(await js('document.querySelectorAll("#handimgs img").length'),0);

 // 손글씨 읽기가 실패해 또렷하지 않은 글만 돌아온 그림: 알아서 등록하지 않고 원본을 보여 주며 확인을 받는다.
 const before=(await state()).events.length;
 fake={text:'2027. 04. 15. 14:00 운영 회의',hand:false,check:true};
 await pastePrint();await wait(150);await until(done);
 assert.equal(await js('document.querySelector("#handsrc").hidden'),false);
 assert.ok(await js('document.querySelector("#handnote").textContent.includes("또렷하게 읽히지 않았어요")'));
 assert.equal((await state()).events.length,before,'또렷하지 않게 읽힌 글은 알아서 등록하지 않는다');
 assert.ok(await js('[...document.querySelectorAll("#cands [data-k=date]")].some(i=>i.value==="2027-04-15")'),'후보로는 보여 준다');
 await click('#clear');
 // 다른 그림을 읽느라 못 읽은 것은 ‘글자가 없다’고 하지 않고 그렇게 알린다.
 fake={text:'',hand:false,busy:true};
 await pastePrint();await wait(150);await until(done);
 assert.ok(await js('document.getElementById("cands").textContent.includes("다른 그림을 읽고 있어서")'),await js('document.getElementById("cands").textContent'));
 await click('#clear');
 // 사진을 잇달아 넣어도 앞 사진의 결과를 버리지 않고 넣은 차례대로 읽는다.
 fake=[{text:'3월 12일 운영 회의',hand:true,wait:600},{text:'3월 19일 학년 협의',hand:true}];
 await pastePrint();await wait(80);await pastePrint();
 await wait(300);await until(done);await until("document.getElementById('drop').value.includes('학년 협의')");
 assert.deepEqual(await js("document.getElementById('drop').value.split('\\n').map(l=>l.trim()).filter(Boolean)"),['3월 12일 운영 회의','3월 19일 학년 협의']);
 assert.equal(await js('document.querySelectorAll("#handimgs img").length')+await js('document.querySelector("#handimg")?1:0')>=1,true);
 // 다음 사진을 읽지 못해도 앞 사진에서 읽은 후보와 등록 단추는 그대로다.
 await click('#clear');
 fake=[{text:'2029년 6월 18일 14시 기획 회의',hand:true},{text:'',hand:false}];
 await pastePrint();await wait(150);await until(done);
 await until('[...document.querySelectorAll("#cands [data-k=date]")].some(i=>i.value==="2029-06-18")');
 await pastePrint();await wait(150);await until(done);
 assert.ok(await js('[...document.querySelectorAll("#cands [data-k=date]")].some(i=>i.value==="2029-06-18")'),'앞 후보가 남아 있어야 한다');
 assert.equal(await js('document.querySelector("#candbtns").hidden||document.querySelector("#reg").hidden'),false,'등록 단추가 남아 있어야 한다');
 assert.ok(await js('document.getElementById("cands").textContent.includes("앞서 읽은 것은 그대로예요")'));
 // 원본은 네 장까지 견줘 볼 수 있다. 다섯째 사진은 받기 전에 알리고 읽지 않는다(첫 장의 원본이 말없이 빠지지 않게).
 await click('#clear');
 fake=[10,11,12,13].map(d=>({text:'2029년 7월 '+d+'일 연습 '+d,hand:true}));
 for(let i=0;i<4;i++){await pastePrint();await wait(150);await until(done)}
 await until('document.querySelectorAll("#handimgs img").length===4');
 const read=notes.length;
 fake={text:'2029년 7월 14일 연습 14',hand:true};
 await pastePrint();await wait(400);await until(done);
 assert.equal(notes.length,read,'다섯째 사진은 읽지 않는다');fake=null;
 assert.equal(await js('document.querySelectorAll("#handimgs img").length'),4);
 assert.equal(await js("document.getElementById('drop').value.includes('연습 14')"),false);
 assert.ok(await js('document.getElementById("mini-toast")?.textContent.includes("네 장까지")'));
 assert.equal(await js('[...document.querySelectorAll("#cands [data-k=date]")].length'),4);
 await click('#clear');
 // 달과 날이 줄바꿈으로 갈린 것도 빠진 날짜로 알린다. 날이 적혀 있으면 알리지 않는다.
 assert.deepEqual(await js(`[handDoubt('3월 12일 회의\\n4월\\n일 결과'),handDoubt('3월 12일 회의\\n4월\\n15일 결과'),handDoubt('3월\\n결과 보고')]`),[['4월 일 결과'],[],[]]);
 // 그림을 펼치기 전에 파일 머리에서 크기를 읽는다(작은 파일에 아주 큰 그림을 담은 것을 펼치지 않으려는 것).
 assert.deepEqual(await js(`(()=>{const u=new Uint8Array(33);u.set([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]);const d=new DataView(u.buffer);d.setUint32(16,30000);d.setUint32(20,20000);
  const j=new Uint8Array(30);j.set([0xFF,0xD8,0xFF,0xE1,0,4,0,0,0xFF,0xC2,0,17,8]);new DataView(j.buffer).setUint16(13,6120);new DataView(j.buffer).setUint16(15,8160);
  return [imageSize(u),imageSize(j),imageSize(new Uint8Array(40))]})()`),[{w:30000,h:20000},{w:8160,h:6120},null]);
 await click('#clear');
 // 아주 큰 사진의 원본은 줄여서 보여 준다(그대로 띄우면 그림 하나에 수백 MB가 든다).
 fake={text:'3월 12일 회의',hand:true};
 await js(`(async()=>{
  const c=document.createElement('canvas');c.width=5000;c.height=3000;
  const t=c.getContext('2d');t.fillStyle='#fff';t.fillRect(0,0,5000,3000);t.fillStyle='#171717';t.fillRect(400,400,900,60);
  const dt=new DataTransfer();dt.items.add(new File([await new Promise(r=>c.toBlob(r,'image/jpeg',0.8))],'큰사진.jpg',{type:'image/jpeg'}));
  const input=document.getElementById('capimg');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true;
 })()`);
 await wait(200);await until(done);
 await until('document.querySelector("#handimg")?.naturalWidth>0');
 assert.deepEqual(await js('[document.querySelector("#handimg").naturalWidth,document.querySelector("#handimg").naturalHeight]'),[2000,1200]);
 await click('#clear');

 // 2-1. 전화기로 찍은 메신저 쪽지(가상): 일정, 할 일, 링크가 모두 들어가고, 링크는 그 할 일에서 연다.
 const phone=(...body)=>['< 21:44 받은 쪽지','보낸 사람 가상 교사(예시초등학교)>','받는 사람 예시 교사(예시초등학교)',...body].join('\n');
 const sheet='https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcdE/edit?gid=15#gid=15';
 const spill=()=>js(`[...document.querySelectorAll('html,#cands,#cands .cand')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.id||x.className||x.tagName)`);
 fake={text:phone('2029.06.11 08:33','[교무회의 안내]','* 일시:2029년6월 18일(월)14:30~','*장소:가상실','* 안내 사항:','-회의에서 논의할 안건 주제를 구글시트에 입력해 주세요.',sheet,'-각 담당자께서는 회의 자료를 미리 준비해 주시기 바랍니다.'),hand:true};
 await feed(fixture,'회의쪽지.png');await wait(150);await until(done);
 assert.deepEqual(await js('[...document.querySelectorAll("#cands .cand")].map(c=>[c.querySelector("input[type=checkbox]").checked,!!c.querySelector("button.noteUrl[data-url-check]"),!!c.querySelector("a.noteUrl")])'),[[true,false,false],[true,true,false],[true,false,false]]);
 // 접힌 카드의 제목은 왼쪽에서 시작한다.
 assert.ok(await js('[...document.querySelectorAll("#cands summary")].every(x=>x.querySelector("strong").getBoundingClientRect().left-x.getBoundingClientRect().left<40)'));
 assert.ok(await js('document.querySelector("#cands").innerText.includes("주소가 틀릴 수 있어요")'),'캡처에서 읽은 주소라고 알린다');
 assert.deepEqual(await spill(),[]);await shot('phone');
 const was=(await state()).events.length;
 await click('#reg');await wait(200);
 const got=(await state()).events.filter(e=>e.date==='2029-06-18'&&/교무회의|안건|회의 자료/.test(e.title));
 assert.equal((await state()).events.length,was+3);
 assert.deepEqual(got.map(e=>[e.kind,e.time,e.place,(e.links||[]).join()]).sort((a,b)=>b[1].localeCompare(a[1])||b[3].localeCompare(a[3])),[['일정','14:30','가상실',''],['마감','','',sheet],['마감','','','']]);
 // 확인하지 않은 주소는 저장한 뒤에도 바로 열리는 링크가 아니다. 메신저에서 복사한 주소로 고치면 그 주소로 남는다.
 const ask=got.find(e=>e.links?.length),right=sheet.replaceAll('0','O');
 assert.equal(ask.linkShot,true);
 await js('openEv('+JSON.stringify(ask.id)+');true');await until('!![...document.querySelectorAll("[data-url-check^=\'e:\']")].find(x=>x.offsetWidth)');
 assert.equal(await js('!![...document.querySelectorAll("a[data-note-url]")].find(x=>x.offsetWidth&&x.href.includes("1AbCdEfGh"))'),false);
 const openAsk=async v=>{await js('[...document.querySelectorAll("[data-url-check^=\'e:\']")].find(x=>x.offsetWidth).click();true');await until('document.getElementById("sheetDialog").open');await js(`document.getElementById('urlFix').value=${JSON.stringify(v)};document.getElementById('sheetAccept').click();true`);await wait(200)};
 await openAsk('javascript:alert(1)');
 assert.ok(await js('document.getElementById("sheetDialog").open&&document.getElementById("sheetError").textContent.includes("https://")'),'주소가 아니면 저장하지 않는다');
 await js('document.getElementById("sheetCancel").click();true');await wait(80);
 assert.deepEqual((await state()).events.find(e=>e.id===ask.id).links,[sheet]);
 await openAsk(right);
 const fixed=(await state()).events.find(e=>e.id===ask.id);
 assert.deepEqual([fixed.links,!!fixed.linkShot],[[right],false]);
 assert.equal(await js('!![...document.querySelectorAll("a[data-note-url]")].find(x=>x.href.includes("1AbCdEfGh"))'),true);
 await js('document.getElementById("evd").hidden=true;location.hash="home";true');await wait(200);
 // 2-2. 날짜 없는 부탁: 이름 명단은 할 일에 넣지 않고, 할 일은 링크와 함께 기한 없이 담긴다. 취소하면 모두 빠진다.
 await click('#clear');
 fake={text:phone('2029.06.11 15:46','2학기 독서우수아 추천부탁드려요.','아래 링크에 추천 사유를 입력해 주세요.','https://form.example/a1','1-1가나다,라마바,사아자','2-1 차카타,파하가,나다라'),hand:true};
 await feed(fixture,'추천쪽지.png');await wait(150);await until(done);
 assert.equal(await js('document.querySelectorAll("#cands [data-k=date]").length'),0,'학년-반을 날짜로 읽지 않는다');
 assert.ok(!(await js('document.querySelector("#cands").innerText')).includes('차카타'));
 assert.deepEqual(await spill(),[]);await shot('ask');
 const memos=(await state()).memos.length;
 await click('[data-undated]');await wait(200);
 const added=(await state()).memos.slice(0,2);
 assert.equal((await state()).memos.length,memos+2);
 assert.deepEqual(added.map(m=>[m.task,(m.links||[]).join()]).sort((a,b)=>a[1].localeCompare(b[1])),[[true,''],[true,'https://form.example/a1']]);
 // 이름은 쪽지 기록 말고는 남지 않는다(기록에 남기는 것은 2027-01-02 나나의 결정).
 {const s=await state();delete s.logs;assert.ok(!JSON.stringify(s).includes('차카타'),'학생 이름이 할 일이나 메모에 저장되면 안 된다')}
 const link=await js(`[...document.querySelectorAll('.noteUrl')].map(a=>[a.tagName,a.dataset.u||a.href,a.textContent]).find(a=>a[1].includes('form.example'))`);
 assert.deepEqual(link,['BUTTON','https://form.example/a1','링크 열기 · form.example']);
 // 후보에서 미리 확인한 주소는 저장할 때 바로 정상 링크가 된다.
 // 등록을 취소하고 다시 볼 때도 캡처에서 읽은 주소인 것을 잊지 않는다.
 await click('#undoNote');await wait(200);await until('!!document.querySelector("#cands [data-url-check]")');
 await js('document.querySelector("#cands [data-url-check]").click();true');await until('document.getElementById("sheetDialog").open');
 await js('document.getElementById("urlFix").value="https://form.example/aI";document.getElementById("sheetAccept").click();true');await wait(200);
 assert.ok(await js('document.getElementById("drop").value.includes("https://form.example/aI")&&!document.querySelector("#cands [data-url-check]")'));
 await click('[data-undated]');await wait(200);
 const sure=(await state()).memos.find(m=>m.links?.length);assert.deepEqual([sure.links,sure.linkShot],[['https://form.example/aI'],undefined]);
 const open=await js(`[...document.querySelectorAll('a.noteUrl')].map(a=>[a.href,a.target,a.rel,a.textContent]).find(a=>a[0].includes('form.example'))`);
 assert.deepEqual(open,['https://form.example/aI','_blank','noopener noreferrer','링크 열기 · form.example']);
 await click('#undoNote');await wait(200);
 assert.equal((await state()).memos.length,memos,'등록 취소로 두 할 일이 모두 빠진다');
 await click('#clear');

 // 2-3. 링크를 확인하는 창에는 캡처에서 그 주소가 적힌 자리를 잘라 보여 주고, 빠진 글자와 이어지는 줄을 알린다.
 fake={text:'참석 여부 투표해 주세요.\nhttps://form.example/room7\nAb12cd',hand:true,urls:[{url:'https://form.example/room7',box:{x:40,y:60,w:600,h:90},missed:true,rows:1,next:'Ab12cd'}]};
 await feed(fixture,'주소쪽지.png');await wait(150);await until(done);
 await until('!!document.querySelector("#cands [data-url-check]")');
 assert.equal(await js('!!document.querySelector("#cands a[data-note-url]")'),false,'확인 전에는 바로 열리는 링크가 없다');
 await js('document.querySelector("#cands [data-url-check]").click();true');await until('document.getElementById("sheetDialog").open&&document.querySelector(".urlPic")?.naturalWidth>0');
 const look=await js('(()=>{const d=document.getElementById("sheetDialog"),p=d.querySelector(".urlPic"),f=document.getElementById("urlFix");return {wide:d.scrollWidth>d.clientWidth+1,pic:[p.naturalWidth,p.naturalHeight],seen:p.getBoundingClientRect().width>100,text:d.innerText,value:f.value}})()');
 assert.deepEqual([look.wide,look.seen,look.value],[false,true,'https://form.example/room7']);
 assert.ok(look.pic[0]>=600&&look.pic[0]<=660&&look.pic[1]>=90&&look.pic[1]<=150,'주소가 적힌 자리만 잘라 보여 준다 '+look.pic);
 assert.match(look.text,/원본에 글자가 더 있는 것 같아요/);assert.match(look.text,/다음 줄 ‘Ab12cd’도 주소의 일부/);
 await wait(300);fs.writeFileSync(path.join(out,width+'-'+(view||'m')+'-hand-url.png'),(await w.webContents.capturePage()).resize({width}).toPNG());
 await click('#urlJoin');assert.equal(await js('document.getElementById("urlFix").value+"|"+!!document.getElementById("urlJoin")'),'https://form.example/room7Ab12cd|false');
 await click('#sheetAccept');await wait(200);
 assert.equal(await js('!document.getElementById("sheetDialog").open&&!document.querySelector("#cands [data-url-check]")&&document.querySelector("#cands a[data-note-url]").href'),'https://form.example/room7Ab12cd');
 await click('[data-undated]');await wait(200);
 {const s=await state(),m=s.memos.find(m=>m.links?.length);assert.deepEqual([m.links,m.linkShot],[['https://form.example/room7Ab12cd'],undefined]);assert.ok(!JSON.stringify(s).includes('data:image'),'원본 그림은 저장하지 않는다')}
 await click('#undoNote');await wait(200);await click('#clear');

 // 3. 화면을 찍은 또렷한 글자는 지금까지처럼 읽고 알아서 등록한다(손글씨 읽기를 거치지 않는다).
 const count=(await state()).events.length;
 await pastePrint();
 await until(done);
 assert.equal(notes[notes.length-1].hand,false,JSON.stringify(notes[notes.length-1]));
 assert.ok(await js('document.querySelector("#handsrc").hidden'));
 const after=await state();
 assert.equal(after.events.length,count+1);
 assert.ok(after.events.some(e=>e.date==='2027-04-15'&&e.time==='14:00'&&e.title.replace(/\s/g,'').includes('운영회의')));
 assert.deepEqual(errors,[]);assert.deepEqual(traffic,[]);
 console.log('PASS handnote',width,view||'');w.destroy();
}
app.whenReady().then(async()=>{
 await test(1366,'sched-cal');await test(1366,'home');await test(390);
 app.exit(0);
}).catch(e=>{console.error(e,errors);app.exit(1)});
