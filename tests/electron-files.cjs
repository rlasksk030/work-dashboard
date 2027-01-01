'use strict';
// 외부 통신 없이 실제 preload 경계를 통과하는 시험 파일만 사용한다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','school:setup','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wd-files-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const folderId='fixtureSchoolFolder',errors=[];
let history,stored,offline,mode,received,parts,stopAtSecond,forgot,trashed,down=false;
ipcMain.on('school:state',e=>{e.returnValue={mode,role:'teacher',email:'first@school.example'}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:sheets',async(e,op,x)=>{
 // down: 인터넷이 잠깐 안 되어 연결을 확인하지 못했다(보관한 연결은 그대로).
 if(op==='status')return down?{enabled:true,connected:false,waiting:true,folderId,staff:[]}:{enabled:true,connected:true,folderId,staff:[]};
 if(op==='folderFiles')return {files:[...stored.values()]};
 if(op==='forgetUpload'){forgot.push(x.key);return {}}
 if(op==='trashItem'){
  // 지우기는 확인을 거친 휴지통 이동만 받는다.
  if(x.confirmed!==true||x.kind!=='file'||x.folder!==folderId||!stored.has(x.id)){errors.push('잘못된 휴지통 요청');return {error:'confirm'}}
  trashed.push(x.id);stored.delete(x.id);return {trashed:true};
 }
 if(op!=='uploadFile'){errors.push('unknown '+op);throw Error('unknown')}
 history.push(x.key);
 if(x.name==='둘째.hwpx'&&stopAtSecond){stopAtSecond=false;return {error:'network'}}
 if(x.total){
  if(!x.confirmed||x.offset!==received||x.bytes.byteLength!==Math.min(8*1024*1024,x.total-x.offset)||x.folder!==folderId)
    return {error:'unverified'};
  if(!parts)await wait(450);
  received+=x.bytes.byteLength;parts++;
  if(received<x.total)return {next:received};
  stored.set(x.key,{driveId:x.key,name:x.name,url:'https://drive.google.com/file/d/'+x.key+'/view'});
  return {file:stored.get(x.key)};
 }
 if(!(x.bytes instanceof Uint8Array)||Buffer.from(x.bytes).toString()!=='fixture-contents'||!x.confirmed||x.folder!==folderId){
   errors.push('잘못된 제출 요청');return {error:'confirm'};
 }
 if(offline)return {error:'network'};
 if(!stored.has(x.key))stored.set(x.key,{driveId:x.key,name:x.name,url:'https://drive.google.com/file/d/'+x.key+'/view'});
 return {file:stored.get(x.key)};
});
async function check(width,local=false){
 mode=local?'local':'school';received=parts=0;stopAtSecond=true;forgot=[];trashed=[];offline=true;history=[];stored=new Map();
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:850,enableLargerThanScreen:true,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'file-test-'+width+mode}});
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,140))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=async q=>{assert.ok(await run('!!document.querySelector('+JSON.stringify(q)+')'),q);await run('document.querySelector('+JSON.stringify(q)+').click();true')};
 const until=async expr=>{
  for(let i=0;i<600;i++){if(await run(expr))return;await wait(50)}
  throw Error(expr+' / '+await run('document.querySelector("#sheetError")?.textContent'));
 };
 const shot=async name=>{
  await wait(150);
  const issues=await run('('+function(){
   const root=document.querySelector('dialog[open]')||document.querySelector('[data-p=fview]');
   const bad=[],width=document.documentElement.clientWidth;
   if(root.scrollWidth>root.clientWidth+1||document.documentElement.scrollWidth>width+1)bad.push('overflow');
   const btns=[...root.querySelectorAll('button,a,select')].filter(n=>n.offsetWidth);
   btns.forEach((n,i)=>{
    const p=n.getBoundingClientRect();
    if(p.left<0||p.right>width+1||(n.tagName==='BUTTON'&&(n.scrollWidth>n.clientWidth+2||n.scrollHeight>n.clientHeight+2)))bad.push(n.textContent);
    for(const b of btns.slice(i+1)){
     const r=b.getBoundingClientRect();
     if(Math.min(p.right,r.right)>Math.max(p.left,r.left)+2&&Math.min(p.bottom,r.bottom)>Math.max(p.top,r.top)+2)bad.push('overlap');
    }
   });
   return bad;
  }.toString()+')()');
  fs.writeFileSync(path.join(out,width+'-'+name+'.png'),(await w.webContents.capturePage()).resize({width}).toPNG());
  assert.deepEqual(issues,[],name+': '+issues);
 };
 await w.loadFile(path.join(__dirname,'../app/index.html'),{hash:'req-ck'});
 await run("document.getElementById('introOK').click();true");
 { // 빈 설치판과 학교 계정 모두에 똑같은 가상 요청을 준비합니다.
  await run(`(()=>{
   const key='work-dash-v2',s=JSON.parse(localStorage.getItem(key))||{events:[]};
   const now=new Date(),month=k=>new Date(now.getFullYear(),now.getMonth()+k,5,12).toISOString().slice(0,10);
   s.events=[-1,0,1].map(k=>({id:'pick'+k,title:'가상 행사 '+k,date:month(k),cal:'school',kind:'일정',time:'',done:false}));
   s.checklists=[{id:'ck1',title:'공동 업무 자료 제출',owner:'담당',due:'2031-04-07',needFile:true,
    items:[{id:'item1',who:'나',text:'계획서 제출',done:false,by:'',at:'',file:''}]}];
   localStorage.setItem(key,JSON.stringify(s));return true;
  })()`);
  await new Promise(resolve=>{w.webContents.once('did-finish-load',resolve);w.reload()});
 }
 if(!local&&width===1366){
  // 켤 때 인터넷이 잠깐 안 되어도 ‘연결 안 됨’으로 굳지 않는다. 다시 켜지 않아도 저절로 이어진다(전에는 다시 켜야 했다).
  const reload=()=>new Promise(resolve=>{w.webContents.once('did-finish-load',resolve);w.reload()});
  const note="document.querySelector('#sheetNote').textContent.includes('인터넷 연결을 확인하고 있어요')";
  down=true;await reload();
  await until(note);
  assert.ok(await run("document.querySelector('#sheetConnect').hidden&&document.querySelector('#teamSheetNew').hidden"),'다시 연결하라고 하지 않는다');
  await click('#pickFolderFiles');
  assert.ok(await run("!document.querySelector('#sheetDialog').open&&document.querySelector('#mini-toast')?.textContent.includes('인터넷 연결을 확인하고 있어요')"),'연결 창을 띄우지 않고 기다린다고 알린다');
  down=false;                       // 조금 지나 스스로 다시 확인한다
  await until('!'+note+"&&!document.querySelector('#teamSheetNew').hidden");
  down=true;await reload();await until(note);
  down=false;await run("window.dispatchEvent(new Event('online'));true");   // 인터넷이 돌아온 순간에도 다시 확인한다
  await until('!'+note+"&&!document.querySelector('#teamSheetNew').hidden");
  console.log('PASS files 1366 인터넷이 잠깐 끊겨도 연결이 저절로 이어짐');
 }
 if(width<701){
  await until(`document.querySelector('[data-mtab="all"]')?.offsetWidth>0`);
  await click('[data-mtab="all"]');await click('[data-mgo="req-ck"]');
 }
 await click('#ckmine');
 await until('document.querySelector("#cks [data-pickfile]")?.offsetWidth>0');
 if(!local)await until('!document.querySelector("#pickFolderFiles").hidden');
 await run(`window.chooseTestFile=(input,n)=>{
  const dt=new DataTransfer();
  dt.items.add(new File(['fixture-contents'],n+'.hwpx'));
  input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
 };
 const originalInputClick=HTMLInputElement.prototype.click;
 HTMLInputElement.prototype.click=function(){if(this.type!=='file')return originalInputClick.call(this);chooseTestFile(this,'교직원_공동업무_계획서_확인용_긴_이름_줄바꿈_시험')};true`);
 const open='#cks [data-pickfile]';
 await click(open);
 if(local){assert.equal(await run('document.querySelector("#sheetDialog").open'),false);assert.equal(history.length,0);w.destroy();return}
 const item=await run('document.querySelector("#cks [data-pickfile]").dataset.item');
 await shot('confirm');await click('#sheetCancel');assert.equal(history.length,0);
 await click(open);await click('#sheetAccept');
 await until('document.querySelector("#sheetError").textContent.includes("연결")');
 assert.equal(history.length,1);assert.equal(stored.size,0);
 await shot('retry');offline=false;await click('#sheetAccept');
 await until('!document.querySelector("#sheetDialog").open');
 assert.equal(history.length,2);assert.equal(history[0],history[1]);assert.equal(stored.size,1);
 assert.equal(await run('document.querySelector("#cks").innerText.includes("저장 확인")'),true);
 const marks=await run('Array.from(document.querySelectorAll("[data-ck]")).filter(a=>a.dataset.ci2==='+JSON.stringify(item)+').map(a=>a.checked)');
 assert.ok(marks.length>=2&&marks.every(Boolean),JSON.stringify(marks));
 assert.equal(await run('localStorage.getItem("work-dash-v2").includes("fixture-contents")'),false);
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="data-folder"]')}else await run('location.hash="data-folder"');
 await until('document.querySelector("#pickFolderFiles").offsetWidth>0');
 await click('#freload');
 await until('document.querySelectorAll("#files a").length===1');
 await shot('saved');
 const centers=await run(`(()=>{
  const n=document.getElementById('mini-toast'),b=n.getBoundingClientRect(),t=document.createRange();
  t.selectNodeContents(n);
  return {align:getComputedStyle(n).textAlign,box:Math.abs(b.x+b.width/2-document.documentElement.clientWidth/2),
    lines:[...t.getClientRects()].map(r=>Math.abs(r.x+r.width/2-(b.x+b.width/2))),over:n.scrollWidth-n.clientWidth};
 })()`);
 // 알림은 세로 이동 막대를 뺀 자리의 가운데에 온다(Windows는 이동 막대가 자리를 차지한다).
 assert.equal(centers.align,'center');assert.ok(centers.box<=1&&centers.over<=1,JSON.stringify(centers));
 assert.ok(centers.lines.length&&centers.lines.every(d=>d<=1),JSON.stringify(centers));
 console.log('CENTER',width,JSON.stringify(centers));
 await run("chooseTestFile(document.querySelector('#fup'),'추가 업무 자료');true");
 // 담백 화면은 바깥 틀을 모니터 너비로 두고 본문(.wrap)에서 너비를 멈춘다. 예전 화면은 틀이 1840에서 멈춘다.
 // Windows 검사 서버는 모니터가 작아 창이 2560까지 커지지 않는다. 실제 너비를 함께 적어 둔다.
 if(width===2560)console.log('창 너비',await run('innerWidth'));
 if(width===2560)assert.deepEqual(await run(`(()=>{const plain=!!document.getElementById('pside')?.offsetWidth,b=document.querySelector(plain?'.shell .wrap':'.shell').getBoundingClientRect();
  return [b.width<=(plain?2400:1840),document.documentElement.scrollWidth<=innerWidth+1]})()`),[true,true]);
 await shot('folder');
 const available=()=>run('Array.from(document.querySelectorAll("#fuprel option"),o=>o.value).filter(Boolean)');
 assert.deepEqual(await available(),['pick0']);
 await click('[data-rel-prev]');assert.deepEqual(await available(),['pick-1']);
 await click('[data-rel-next]');await click('[data-rel-next]');assert.deepEqual(await available(),['pick1']);
 await run('(()=>{const a=document.querySelector("#fuprel select");a.value="pick1";a.dispatchEvent(new Event("change"))})()');
 await click('[data-rel-prev]');assert.deepEqual(await available(),['pick0']);
 assert.equal(await run('document.querySelector("#fuprel input:checked").value'),'pick1');
 await run("window.realSave=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw Error('test')};true");
 await click('#sheetAccept');
 await until('document.querySelector("#sheetError").textContent.includes("기록할 공간")');
 const sent=history.length;
 await run('Storage.prototype.setItem=window.realSave;true');
 await click('#sheetAccept');await until('document.querySelectorAll("#files a").length===2');
 assert.equal(sent,history.length);assert.equal(stored.size,2);
 assert.ok(await run('JSON.parse(localStorage.getItem("work-dash-v2")).folders.some(f=>f.files?.some(v=>v.rel?.includes("pick1")))'));
 // 계획서 일정을 등록해도 파일 공유를 따로 선택하지 않으면 전송하지 않는다.
 await run("window.planFixture=()=>{const dt=new DataTransfer(),i=document.getElementById('planfile');dt.items.add(new File(['fixture-contents'],'계획서.txt'));i.files=dt.files;i.dispatchEvent(new Event('change',{bubbles:true}))};planFixture();true");
 await until('!!document.getElementById("pfold")');
 assert.equal(await run('document.getElementById("pfold").checked'),false);
 await click('#planreg');assert.equal(stored.size,2);
 await run('planFixture();true');await until('!!document.getElementById("pfold")');
 await click('#pfold');await click('#planreg');
 assert.equal(await run('document.getElementById("sheetDialog").open'),false);
 await click('#ppii');await click('#planreg');
 await until('document.getElementById("sheetDialog").open');await click('#sheetAccept');
 await until('!document.getElementById("sheetDialog").open');
 assert.equal(stored.size,3);
 await run(`(()=>{const dt=new DataTransfer(),i=document.querySelector('#fup');
  for(const n of ['첫째','둘째'])dt.items.add(new File(['fixture-contents'],n+'.hwpx'));
  i.files=dt.files;i.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
 const sentBefore=history.length;
 await click('#sheetAccept');await until('document.querySelector("#sheetError").textContent.includes("연결")');
 assert.equal(stored.size,4);await click('#sheetAccept');await until('!document.getElementById("sheetDialog").open');
 assert.equal(stored.size,5);assert.equal(history.length,sentBefore+3);assert.equal(history.at(-1),history.at(-2));
 const size=width===1366?500:20;
 await run(`window.chooseLarge=(m,over)=>{
  const dt=new DataTransfer(),i=document.querySelector('#fup'),mb=new Blob([new Uint8Array(1024*1024)]);
  const chunks=Array(m).fill(mb);if(over)chunks.push('1');
  dt.items.add(new File(chunks,'공동 업무 자료.zip'));
  i.files=dt.files;i.dispatchEvent(new Event('change',{bubbles:true}));
 };chooseLarge(500,true);true`);
 assert.equal(await run('document.querySelector("#sheetDialog").open'),false);
 assert.ok(await run('document.getElementById("mini-toast").textContent.includes("500MB")'));
 assert.equal(parts,0);
 await run('chooseLarge('+size+',false);true');
 await click('#sheetAccept');
 await until('document.querySelector("#sheetCancel").textContent==="일시정지"');
 await wait(100);await click('#sheetCancel');
 await until('document.querySelector("#sheetAccept").textContent==="이어 올리기"');
 assert.ok(received<size*1024*1024);
 await shot('paused');await click('#sheetAccept');
 await until('!document.getElementById("sheetDialog").open');
 assert.equal(stored.size,6);assert.equal(received,size*1024*1024);
 assert.deepEqual(forgot,[]);assert.equal(parts,Math.ceil(size/8));console.log('CHUNKS',width,received,parts,'EXCESS BLOCKED');
 received=parts=0;
 await run('chooseLarge(20,false);true');
 await click('#sheetAccept');await until('document.querySelector("#sheetCancel").textContent==="일시정지"');
 await wait(100);await click('#sheetCancel');
 await until('document.querySelector("#sheetAccept").textContent==="이어 올리기"');
 await click('#sheetCancel');await wait(150);
 assert.deepEqual(forgot,[history.at(-1)]);assert.equal(stored.size,6);
 // 같은 이름의 파일을 또 올리면 조용히 두 개로 만들지 않고 고르게 한다. 기본은 새 이름이다.
 const names=()=>[...stored.values()].map(f=>f.name);
 const first=names().find(n=>n.startsWith('추가 업무 자료')),firstId=[...stored.values()].find(f=>f.name===first).driveId;
 const second=first.replace(/(\.[^.]+)?$/,' (2)$1');
 await run("chooseTestFile(document.querySelector('#fup'),'추가 업무 자료');true");
 await until('!!document.querySelector("#sameName")');
 assert.equal(await run('document.querySelector("#sameName input:checked").value'),'new');
 assert.ok(await run('document.querySelector("#sameName").textContent.includes('+JSON.stringify(second)+')'));
 assert.ok(await run('document.querySelector("#sheetForm").textContent.includes("학생 개인정보나 비공개 자료")'));
 await shot('same-name');
 await click('#sheetAccept');await until('!document.getElementById("sheetDialog").open');
 assert.equal(stored.size,7);assert.ok(names().includes(first)&&names().includes(second),names().join());
 assert.deepEqual(trashed,[]);
 // 기존 파일 바꾸기를 고르면 새 파일을 올린 뒤에만 예전 파일을 휴지통으로 옮기고, 되돌리기를 보여 준다.
 await run("chooseTestFile(document.querySelector('#fup'),'추가 업무 자료');true");
 await until('!!document.querySelector("#sameName")');
 await click('#sameName input[value=replace]');
 assert.ok(await run('document.querySelector("#sameName").textContent.includes("30일 동안 되돌릴 수 있어요")'));
 const before=history.length;
 await click('#sheetAccept');await until('!document.getElementById("sheetDialog").open');
 assert.equal(history.length,before+1);assert.deepEqual(trashed,[firstId]);
 assert.equal(stored.size,7);assert.equal(names().filter(n=>n===first).length,1);
 await until('!document.getElementById("folderUndo").hidden');
 assert.ok(await run('document.getElementById("folderNote").textContent.includes("휴지통으로 옮겼어요")'));
 assert.equal(await run('[...document.querySelectorAll("#files .file .tt")].filter(n=>n.textContent.startsWith('+JSON.stringify(first)+')).length'),1);
 // 폴더 이름을 비운 채 만들려 하면 까닭을 알려 준다.
 await click('#fnewbtn');await run('document.getElementById("fnewf").requestSubmit();true');
 await until('document.getElementById("mini-toast").textContent.includes("폴더 이름을 적어")');
 w.destroy();
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 for(const n of [1366,390,320,2560]){await check(n);console.log('PASS files',n)}
 await check(320,true);assert.deepEqual(errors,[]);console.log('PASS local 320 and console');app.exit(0);
}).catch(e=>{console.error(e,errors);app.exit(1)});
