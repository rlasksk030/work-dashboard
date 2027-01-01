'use strict';
// 합성 자료만 사용하는 격리된 학교 계정 시험. 외부 연결 차단.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','dash:read-budget','school:docs','school:setup','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {crc32,deflateRawSync}=require('node:zlib');
const {readCapture,readNote}=require('../app/read-capture.cjs');
const p=fs.mkdtempSync(path.join(os.tmpdir(),'wd-start-'));
app.setPath('userData',p);app.setPath('sessionData',p);
const out=process.env.WD_SHOTS||path.join(p,'shots');fs.mkdirSync(out,{recursive:true});
const errors=[],traffic=[];
app.on('window-all-closed',()=>{});
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(req,cb)=>{
 const u=new URL(req.url);
 // 글꼴은 앱에 든 것만 쓴다. 화면을 여는 동안 바깥으로 나가는 요청은 하나도 없어야 한다.
 traffic.push(req.resourceType+' '+u.hostname);
 cb({cancel:true});
}));
let role,snips=0;
ipcMain.handle('dash:snip',()=>++snips%3!==0);
ipcMain.handle('school:notify',()=>true);
ipcMain.on('school:state',e=>e.returnValue={mode:'school',email:'staff@school.example',role,windows:true});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:app.getVersion()}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:roles',()=>({members:[{email:'staff@school.example',role}]}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:sheets',(_,op)=>{assert.equal(op,'status');return {enabled:false}});
ipcMain.handle('dash:read-capture',(_,pixels,w,h)=>readCapture(pixels,w,h));
ipcMain.handle('dash:read-note',async(_,pixels,w,h)=>{const note=await readNote(pixels,w,h);return {text:note.text,hand:note.hand===true}});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// HWPX 압축과 표 구조를 통과시키기 위한 합성 본문
function documentBytes(){
 const lines=['2027학년도 도서 전시회 운영 계획','일시: 2027. 4. 12. 14:00','장소: 강당'];
 const rows=[['일시','추진 내용','담당'],['2027. 4. 9. 10:30','전시대 설치','시설팀']];
 const para=x=>'<hp:p><hp:run><hp:t>'+x+'</hp:t></hp:run></hp:p>';
 const body=Buffer.from('<sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">'+lines.map(para).join('')+
  '<hp:tbl>'+rows.map(r=>'<hp:tr>'+r.map(c=>'<hp:tc><hp:subList>'+para(c)+'</hp:subList></hp:tc>').join('')+'</hp:tr>').join('')+'</hp:tbl></sec>');
 const name=Buffer.from('Contents/section0.xml'),data=deflateRawSync(body),a=Buffer.alloc(30),b=Buffer.alloc(46),c=Buffer.alloc(22);
 a.writeUInt32LE(0x04034b50);a.writeUInt16LE(20,4);a.writeUInt16LE(8,8);a.writeUInt32LE(crc32(body),14);
 a.writeUInt32LE(data.length,18);a.writeUInt32LE(body.length,22);a.writeUInt16LE(name.length,26);
 b.writeUInt32LE(0x02014b50);a.copy(b,6,4,30);c.writeUInt32LE(0x06054b50);
 c.writeUInt16LE(1,8);c.writeUInt16LE(1,10);c.writeUInt32LE(b.length+name.length,12);c.writeUInt32LE(a.length+name.length+data.length,16);
 return Buffer.concat([a,name,data,b,name,c]).toString('base64');
}
async function test(width){
 role=width===390?'teacher':'admin';
 const w=new BrowserWindow({width,height:850,show:false,useContentSize:true,enableLargerThanScreen:true,
  webPreferences:{partition:'blank-'+width,sandbox:true,contextIsolation:true,preload:path.resolve('app/preload.cjs')}});
 w.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message.slice(0,180))});
 const js=s=>w.webContents.executeJavaScript(s);
 const click=s=>js('document.querySelector('+JSON.stringify(s)+').click();true');
 const load=async()=>{await w.loadFile(path.resolve('app/index.html'));await wait(180)};
 const until=async s=>{for(let i=0;i<220;i++){if(await js(s))return;await wait(80)}throw Error(s+' '+errors)};
 const state=()=>js("JSON.parse(localStorage.getItem(localStorage.getItem('work-dash-space-v1')==='live'?'work-dash-live-v1':'work-dash-v2'))");
 const shot=async(name,selector)=>{
  if(selector)await js('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"});true');
  await wait(160);
  fs.writeFileSync(path.join(out,width+'-'+name+'.png'),(await w.webContents.capturePage()).resize({width}).toPNG());
  assert.deepEqual(await js(`[...document.querySelectorAll('html, #intro[open], #intro section, #intro button, #adminGuide, #spconf, #planconf, #spaceTools, #spaceTools button, #cands')].filter(x=>x.offsetWidth && x.scrollWidth>x.clientWidth+2).map(x=>x.id||x.tagName)`),[],name);
 };
 const go=async view=>{
  if(width<701){
   await js("document.querySelector('#mapp [data-mtab=all]')?.click();true");
   const sel='[data-mgo="'+view+'"]';
   if(await js('!!document.querySelector('+JSON.stringify(sel)+')'))await click(sel);else await js('location.hash="'+view+'"');
  }else await js('location.hash="'+view+'"');
  await wait(200);
 };
 await load();
 assert.ok(await js('document.querySelector("#intro").open'),errors.join());
 assert.equal(await js('document.querySelectorAll("#intro dt").length'),7);
 assert.equal(await js('document.querySelector("#adminGuide").hidden'),role!=='admin');
 await shot('intro');await click('#introOK');
 const update=async state=>{w.webContents.send('update:state',state);await wait(120)};
 await update({phase:'downloading',version:'0.2.0',percent:42,total:100*1048576,transferred:42*1048576});
 await shot('progress');assert.ok(await js("document.querySelector('#upStrip progress').value===42&&document.querySelector('#upStrip').offsetWidth>0"));
 await update({phase:'backing-up'});assert.ok(await js("document.querySelector('#upStrip').innerText.includes('백업')"));
 await update({phase:'installing'});assert.ok(await js("document.querySelector('#upStrip').innerText.includes('설치')"));
 await update({phase:'current'});assert.ok(await js("document.querySelector('#upStrip').hidden"));
 await js("document.getElementById('memoin').value='먼저 쓴 메모';document.getElementById('memof').requestSubmit();true");
 const before=await state();
 for(const k of ['plans','works','spends','events','trainings','polls','checklists','logs','contacts','folders','locks','lockLog'])assert.equal(before[k].length,0,k);
 assert.ok(before.sheets.every(x=>x.rows.length===1&&!x.owner));
 await load();assert.equal(await js('document.querySelector("#intro").open'),false);
 await go('more');await click('#showGuide');await click('#introOK');
 if(role==='admin'){await go('set-accounts');await click('#adminGuide summary');await shot('admin','#adminGuide summary')}
 delete before.ui.emptyStart;
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(before))+');true');
 await load();await go('set-backup');await shot('switch','#spaceSwitch');
 await js('window.confirm=()=>false;true');await click('#spaceSwitch');
 assert.equal(await js("localStorage.getItem('work-dash-live-v1')"),null);
 const swap=async()=>{
  await js("window.confirm=()=>true;setTimeout(()=>document.getElementById('spaceSwitch').click(),40);true");
  await new Promise(ok=>w.webContents.once('did-finish-load',ok));await wait(220);
 };
 await swap();assert.equal((await state()).memos.length,0);
 assert.equal(await js('document.querySelector("#intro").open'),false);
 const snip=async()=>{
  // 담백 화면에서는 왼쪽 메뉴 대신 맨 위 바로가기 줄의 첫 번째에 있다.
  const selector=await js("document.getElementById('side').offsetWidth>0")?'#side .sidelinks [data-snip]':'#links [data-snip]';
  if(width===1366)assert.ok(await js('document.querySelector('+JSON.stringify(selector)+').offsetWidth>0'));
  const hash=await js('location.hash'),n=snips;
  await click(selector);await wait(100);
  assert.equal(snips,n+1);assert.equal(await js('location.hash'),hash);
 };
 await go('sched-cal');await snip();await shot('snip');
 const drop=txt=>js(`(()=>{const dt=new DataTransfer();dt.setData('text/plain',${JSON.stringify(txt)});document.querySelector('#drop').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));return true})()`);
 const note='보낸 사람: 준비팀\n2027. 4. 7. 15:30 독서 협의회\n장소: 회의실';
 assert.ok(await js('document.querySelector("#auto").checked'));
 await drop('내일 16:00 연수 자료 제출');
 assert.equal((await state()).events[0].kind,'마감');
 assert.ok(await js('document.getElementById("todo").textContent.includes("연수 자료 제출")'));
 await drop('2027. 4. 7. 날짜 미정');assert.equal((await state()).events.length,1);await click('#clear');
 await click('#auto');
 await drop(note);await shot('note','#cands');assert.equal((await state()).events.length,1);
 await click('#reg');
 const ev=(await state()).events[1];console.log('note',ev?.date,ev?.time,ev?.title);
 assert.ok(ev&&ev.date==='2027-04-07'&&ev.time==='15:30'&&ev.place==='회의실'&&ev.title==='독서 협의회');
 await drop(note);await click('#reg');assert.equal((await state()).events.length,2);await click('#auto');
 await js(`(async()=>{
  const c=document.createElement('canvas');c.width=800;c.height=112;
  const t=c.getContext('2d');t.fillStyle='#fff';t.fillRect(0,0,800,112);t.fillStyle='#171717';t.font='32px "Apple SD Gothic Neo","Malgun Gothic",sans-serif';
  t.fillText('2027. 04. 15.  ${width===1366?'2시 30분':'14:00'}  운영 회의',28,64);
  const dt=new DataTransfer();dt.items.add(new File([await new Promise(r=>c.toBlob(r))],'일정.png',{type:'image/png'}));
  document.getElementById('drop').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return true;
 })()`);
 await until("!document.getElementById('cands').textContent.includes('글자를 읽는 중')");
 console.log('CAP',await js("document.getElementById('cands').innerText.slice(0,140)"));
 assert.ok((await state()).events.some(x=>x.date==='2027-04-15'&&x.time===(width===1366?'14:30':'14:00')&&x.title.replace(/\s/g,'').includes('운영회의')));
 await go('data-plan');
 await js(`(()=>{const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob('${documentBytes()}'),c=>c.charCodeAt())],'전시회.hwpx'));const input=document.getElementById('planfile');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
 await until("!!document.querySelector('#planlist [data-eid]')");
 await shot('plan','#planlist');
 const saved=await state();assert.deepEqual(saved.plans[0].rows,[]);assert.equal(saved.plans[0].eids.length,2);
 assert.ok(saved.events.some(x=>x.title==='도서 전시회'&&x.date==='2027-04-12'&&x.time==='14:00'&&x.place==='강당'));
 assert.ok(saved.events.some(x=>x.title==='전시대 설치'&&x.date==='2027-04-09'&&x.time==='10:30'&&x.owner==='시설팀'));
 await go('data-budget');await snip();
 await js(`(()=>{const f=document.querySelector('[data-bnew=work]');f.elements.n.value='독서교육';f.elements.b.value='800000';f.requestSubmit();return true})()`);
 const image=await js(`(async()=>{
   const c=document.createElement('canvas');c.width=760;c.height=300;
   const t=c.getContext('2d');t.fillStyle='#fff';t.fillRect(0,0,760,300);t.fillStyle='#111';t.font='30px "Apple SD Gothic Neo","Malgun Gothic",sans-serif';
   ['건명 : 도서 구입','사업명 : 독서교육','품의금액 : 125,000원','날짜 : 2027. 04. 08.'].forEach((s,i)=>t.fillText(s,32,56+i*60));
   const dt=new DataTransfer();dt.items.add(new File([await new Promise(r=>c.toBlob(r))],'품의.png',{type:'image/png'}));
   // 방금 예산 시트를 고른 뒤처럼 목록(select)에 초점이 있어도 붙여넣은 캡처를 받는다.
   const f=document.getElementById('bsel');f.focus();f.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
   return c.toDataURL().split(',')[1];
 })()`);
 fs.writeFileSync(path.join(out,width+'-fixture.png'),Buffer.from(image,'base64'));
 await until('!!document.getElementById("spgo")');
 const result=await js(`[document.querySelector('#spRaw details')?.open,...[...document.querySelectorAll('[data-sp]')].map(i=>i.value)]`);
 assert.equal(result[0],false);console.log('OCR',JSON.stringify(result));await shot('budget','#spconf');
 assert.equal((await state()).spends.length,0);
 assert.equal(result[1].replace(/\s/g,''),'도서구입');assert.equal(result[2],'work|독서교육');assert.equal(result[3],'125,000');assert.equal(result[4],'2027-04-08');
 await snip();assert.ok(await js("document.querySelector('#mini-toast').textContent.includes('Shift + S')"));
 await click('#spgo');assert.equal((await state()).spends[0].amt,125000);
 // 쪽지 칸이 없는 화면에서 붙여넣은 쪽지 글은 쪽지 칸이 있는 화면으로 가져가 읽는다. 날짜가 없는 글이라 저절로 등록되지는 않는다.
 const had=(await state()).events.length;
 await js(`(()=>{document.activeElement?.blur?.();const dt=new DataTransfer();dt.setData('text/plain','다음 주 2차 워크숍 자료를 미리 준비해 주세요.');document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return true})()`);
 await until("location.hash==='#sched-cal'&&document.getElementById('drop').value.includes('2차 워크숍')");
 assert.equal((await state()).events.length,had);
 await js("document.getElementById('clear').click();true");
 // 숫자 없이 한글로 적은 날짜도 쪽지로 본다. 번호만 든 글은 쪽지가 아니라서 화면을 옮기지 않는다.
 const pasteText=t=>js(`(()=>{document.activeElement?.blur?.();const dt=new DataTransfer();dt.setData('text/plain',${JSON.stringify(t)});document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return true})()`);
 const pasted="JSON.parse(localStorage.getItem(localStorage.getItem('work-dash-space-v1')==='live'?'work-dash-live-v1':'work-dash-v2')).events.some(e=>/붙여넣기 확인/.test(e.title))";
 // 등록된 것은 화면의 ‘등록 취소’로 되돌린다.
 const tidy=async()=>{if(await js("!!document.getElementById('undoNote')")){await js('window.confirm=()=>true;true');await click('#undoNote');await wait(250)}await js("document.getElementById('clear')?.click();true");await wait(100);assert.equal(await js(pasted),false,'붙여넣기 확인용 일정이 남음')};
 await go('data-budget');await pasteText('작업 번호 12345678 확인');await wait(400);
 assert.notEqual(await js('location.hash'),'#sched-cal');
 await pasteText('다음 주 수요일 오후 두 시 붙여넣기 확인 회의');
 await until("location.hash==='#sched-cal'&&(document.getElementById('drop').value.includes('붙여넣기 확인')||document.getElementById('cands').textContent.includes('붙여넣기 확인')||"+pasted+")");
 await wait(300);
 // 읽기 시작 알림이 등록 결과 알림을 덮지 않는다.
 // 일요일에는 ‘다음 주’가 어느 주인지 갈려 묻는다.
 assert.equal(await js(pasted),new Date().getDay()!==0,'날짜가 하나로 정해지는 ‘다음 주 수요일’은 알아서 넣음');
 if(await js(pasted))assert.ok(!(await js("document.getElementById('mini-toast')?.textContent||''")).includes('쪽지 칸에서 읽어요'));
 await tidy();
 // 폰 보기의 오늘 화면에서 글 칸 밖에 붙여넣어도 ‘쪽지·캡처 붙여넣기’를 누른 것처럼 쪽지 칸이 열리고 읽힌다.
 if(width<701&&await js("!!document.querySelector('#mapp [data-mtab=today]')")){
  await js("(document.querySelector('[data-mhome]')||document.getElementById('mback'))?.click();true");await wait(250);
  await js("document.querySelector('#mapp [data-mtab=today]')?.click();true");await wait(300);
  if(await js("[...document.querySelectorAll('#mapp [data-mpaste]')].some(n=>n.offsetWidth>0)&&!document.getElementById('drop').offsetWidth")){
   // ‘보류’ 안내라 알아서 등록되지 않고 확인 칸에 멈춘다.
   await pasteText('2029년 6월 18일 14시 붙여넣기 확인 기획 회의 보류');
   await until("document.getElementById('drop').offsetWidth>0&&(document.getElementById('drop').value.includes('붙여넣기 확인')||document.getElementById('cands').textContent.includes('붙여넣기 확인')||"+pasted+")");
   console.log('PHONE PASTE',width);
   assert.equal(await js(pasted),false);assert.ok(await js("document.getElementById('cands').textContent.includes('붙여넣기 확인')"));
   await tidy();
  }else console.log('PHONE PASTE SKIP',width);
 }
 await load();assert.equal((await state()).events.length,5);
 await go('sched-cal');
 assert.ok(await js("document.getElementById('drop').offsetWidth>0"));
 // 회신·차수·보낸 시각이 섞인 가상 쪽지. 수신한 날짜와 첨부명은 일정이 아니다.
 const header='받은 쪽지\n보낸 사람 준비팀\n받는 사람 담당자\n2027.04.05 08:51\n';
 await drop(header+'이번 주 도서 대금 8만원 품의 부탁해요. 목\n요일 전까지만요.\n2시부터 사전 회의\n--- 원본 메시지 ---\n발신자: 안내팀\n발신일시: 2027-04-02 11:01\n2027.04.16 16:00 이전 안내');
 const value=k=>js("document.querySelector('[data-ci=\"0\"][data-k=\""+k+"\"]').value");
 assert.equal(await value('title'),'8만 원 품의');assert.equal(await value('date'),'2027-04-07');assert.equal(await value('time'),'');
 assert.equal(await js("document.querySelectorAll('#cands .cand').length"),2);
 assert.equal(await js("document.querySelectorAll('#cands [data-k=on]')[1].checked"),false);
 assert.equal(await js("document.querySelectorAll('#cands [data-k=date]')[1].value"),'');
 await shot('approval','#cands');assert.equal((await state()).events.length,5);await click('#clear');
 const request=header+'공모사업을 희망하는 경우 미리 알려 주세요. 다음 주 2차 워크숍에서 논의합니다.\n붙임1. 사업목록.xlsx';
 await drop(request);await click('[data-undated]');assert.equal((await state()).memos[0].task,true);
 await click('#todo [data-note-check]');assert.equal((await state()).memos[0].done,true);
 // 기한 없는 부탁에 이어 적은 조건은 할 일 아래와 빠른 메모에 함께 보이고, 달력으로 옮겨도 남는다.
 await drop(header+'독서우수아 추천 부탁드려요.\n학급당 3명이고 1학기에 선정된 학생 말고 다른 학생 추천 바랍니다.');await click('[data-undated]');
 {const m=(await state()).memos[0];assert.match(m.text,/독서우수아 추천/);assert.equal(m.more,'학급당 3명이고 1학기에 선정된 학생 말고 다른 학생 추천 바랍니다.');
  for(const q of ['#todo','#memos'])assert.ok(await js('[...document.querySelectorAll("'+q+' .memoMore")].some(n=>n.textContent.includes("학급당 3명"))'),q);
  await js('document.querySelector(\'[data-mto="'+m.id+'"]\').click();true');
  const s=await state();assert.ok(!s.memos.some(x=>x.id===m.id));assert.equal(s.events.at(-1).etc,m.more);
  }
 const school=async(d,title)=>{
  await js("document.getElementById('drop').value='"+d+" 14:30 "+title+"';document.getElementById('defcal').value='school';document.getElementById('extract').click();document.getElementById('reg').click();document.getElementById('defcal').value='auto';true");
 };
 await school('2027. 4. 12.','12차 워크숍');
 await school('2027. 5. 12.','2차 워크숍');
 await drop(request);assert.equal(await value('date'),'');await click('#clear');
 await school('2027. 5. 10.','2차 운영 워크숍');
 await drop(request);assert.equal(await value('date'),'2027-05-07');
 assert.ok(await js("document.querySelector('#cands').innerText.includes('뒤에')"));
 await shot('workshop','#cands');
 assert.ok(await js("document.querySelector('[data-note-ref]').offsetWidth>0"));
 await click('#reg');
 const s=await state();assert.ok(s.events.at(-1).noteFor===s.events.at(-2).id&&s.events.at(-1).cal==='me');
 await school('2027. 4. 27.','2차 워크숍');
 await drop(request);assert.equal(await value('date'),'');
 assert.equal(await js("document.querySelectorAll('[data-note-ref] option').length"),3);
 await js("let r=document.querySelector('[data-note-ref]');r.selectedIndex=1;r.dispatchEvent(new Event('change',{bubbles:true}));true");
 assert.equal(await value('date'),'2027-04-26');await click('#clear');
 await school('2027. 4. 14.','제2차 워크샵');
 await drop(request);assert.equal(await value('date'),'2027-04-13');await click('#clear');
 console.log('PASS',width,'발송일·인용 제외·품의 확인·기한 없음·다른 차수 제외·한 달 경계·후보 선택·해당 주 우선');
 await swap();assert.equal((await state()).memos[0].text,'먼저 쓴 메모');
 await swap();assert.equal((await state()).spends[0].amt,125000);
 assert.deepEqual(errors,[]);assert.deepEqual(traffic,[]);
 console.log('PASS',width,role,'빈 공간·안내·보존·쪽지·HWPX·한글 캡처·저장·외부 요청 0');w.destroy();
}
app.whenReady().then(async()=>{for(const width of [1366,390,320])await test(width);app.exit(0)}).catch(e=>{console.error(e,errors);app.exit(1)});
