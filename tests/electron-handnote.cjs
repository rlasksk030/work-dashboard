'use strict';
// 손으로 쓴 쪽지 사진을 '쪽지 캡처 넣기'로 넣는 길을 실제 화면으로 확인한다. 가상 쪽지 그림만 쓰고 바깥 연결은 막는다.
const {app,BrowserWindow,ipcMain}=require('electron');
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
ipcMain.handle('dash:read-note',async(_,pixels,w,h)=>{const note=await readNote(pixels,w,h);notes.push(note);return {text:note.text,hand:note.hand===true}});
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
 assert.ok(await top('drop')<await top('handsrc')&&await top('handsrc')<await top('cands'),[await top('drop'),await top('handsrc'),await top('cands')].join());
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
 assert.equal(await js('document.querySelector("#handimg").getAttribute("src")'),null);

 // 2. 다시 넣고 비우면 원본도 치워진다.
 await feed(fixture,'쪽지.png');await until(done);
 assert.equal(await js('document.querySelector("#handsrc").hidden'),false);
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
 assert.deepEqual(await js(`['월 2일(금)까지 제출','인원 월 5일까지','3월 일 회의','4월 리일 13시','월 모일금까지 제출','3월 12일 회의','매월 2일 점검','12월 일정 안내','3월 말일까지','3월 당일 접수','3월 첫째 일요일','월요일 3월 일 협의'].filter(l=>handDoubt(l).length)`),
  ['월 2일(금)까지 제출','인원 월 5일까지','3월 일 회의','4월 리일 13시','월 모일금까지 제출','월요일 3월 일 협의']);
 await click('#clear');
 assert.ok(await js('document.querySelector("#handsrc").hidden'));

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
