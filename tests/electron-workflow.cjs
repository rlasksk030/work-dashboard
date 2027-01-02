'use strict';
// 네트워크를 차단하고 합성 교사와 가상 구글 응답으로 실제 렌더러를 확인합니다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','school:setup','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sheet-tree-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const actor='00000000-0000-4000-8000-000000000001',people=[{id:actor,email:'teacher@school.example',role:'admin'}];
const id='fixtureBookNumber0123456789';
const docs=[15,15,19].map((n,i)=>({id:id+'abc'[i],name:['업무 예시 공통','2026. 교육과정 분석','2027. 교육과정 분석'][i],externalOnly:true,
 tabs:Array.from({length:n},(_,tab)=>({tab,name:tab===6?'6학년':tab===5?'5학년':'공통 자료 '+String(tab+1).padStart(2,'0')}))}));
const links=docs.map((d,i)=>({id:d.id,tab:i*3+1}));
let reads=[],errors=[],opened=[],viewed=[];
const extra={id:id+'d',name:'공유 예시',tabs:[{tab:0,name:'기본 탭'}]};
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role:'admin',email:people[0].email}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:people}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:team',(_,op)=>op==='sheetLinks'?{links}:{data:{actor,people,role:'admin',requests:[],answers:[],events:[]},drafts:[]});
ipcMain.handle('school:sheets',(_,op,x)=>{
 if(op==='status')return {enabled:true,connected:true,staff:[],managerMode:true,schoolOnly:true,team:true,folderId:'fixtureFolder01'};
 if(op==='linkedTabs')return {book:docs.find(d=>d.id===x.id)};
 if(op==='list')return {files:[{id:extra.id,name:extra.name,team:true}]};
 if(op==='tabs'&&x.id===extra.id)return {book:extra};
 if(op==='view'){viewed.push(x);return {view:{tab:x.tab,name:docs.find(d=>d.id===x.id).tabs.find(t=>t.tab===x.tab).name,editable:true,more:false,total:[100,10],frozen:0,
  widths:[120,160],heights:[21,21],hiddenRows:[],hiddenCols:[],styles:[],merges:[],cells:[[['항목',0,'s'],['확인',0,'s']],[['자료',0,'s']]]}}}
 if(op==='original'){opened.push(x);return {opened:true}}
 if(op==='read')reads.push(x);
 return {error:'disabled'};
});
async function check(width){
 opened=[];reads=[];viewed=[];
 const height=width===1366?860:844;
 const w=new BrowserWindow({show:false,useContentSize:true,width,height,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-'+width}});
 w.webContents.setZoomFactor(1);
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,140))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=async q=>{assert.ok(await run('!!document.querySelector('+JSON.stringify(q)+')'),q+' 찾을 수 없음');await run('document.querySelector('+JSON.stringify(q)+').click();true')};
 const value=(q,v)=>run('(()=>{const i=document.querySelector('+JSON.stringify(q)+');i.value='+JSON.stringify(v)+';i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 const until=async(expr)=>{
   for(let i=0;i<100;i++){if(await run(expr))return;await wait(50)}
   throw Error('대기 실패 '+expr+' / '+await run('document.querySelector("#sheetError")?.textContent+" "+document.getElementById("smeta").innerText'));
 };
 async function shot(tag){
  await wait(180);
  const issues=await run('('+function(){
    const problems=[],d=document.querySelector('dialog[open]'),width=document.documentElement.clientWidth;
    if(document.documentElement.scrollWidth>width+1)problems.push('페이지 넘침');
    const root=d||(location.hash==='#sched-cal'?document.getElementById('cands'):location.hash==='#home'?document.getElementById('homeX'):null)||document.querySelector(location.hash==='#set-accounts'?'#adminDrive':'[data-p="sheet"]');
    if(root.scrollWidth>root.clientWidth+2)problems.push('영역 넘침');
    const b=[...root.querySelectorAll('button,a,select,input')].filter(e=>e.offsetWidth&&!e.closest('.ownwrap,#stable'));
    // 스크롤 경계 뒤의 행은 바깥 단추와 겹쳐 보이지 않습니다. 실제 노출 영역끼리 비교합니다.
    function visibleRect(el){
      let {top,bottom,left,right}=el.getBoundingClientRect();
      for(let ancestor=el.parentElement;ancestor;ancestor=ancestor.parentElement){
       if(!/auto|scroll|hidden/.test(getComputedStyle(ancestor).overflowY))continue;
       const r=ancestor.getBoundingClientRect();
       top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom);
      }
      return {top,bottom,left,right};
    }
    const rects=b.map(visibleRect);
    const nav=document.querySelector('#bookTree');
    if(nav.offsetWidth&&nav.scrollWidth>nav.clientWidth+1)problems.push('폴더 가로 넘침');
    const filter=document.querySelector('#bookFilter');
    if(filter&&filter.offsetWidth>0&&filter.clientWidth<150)problems.push('필터 너비');
    for(const [i,e] of b.entries()){
      const r=rects[i];
      if(r.left<0||r.right>width+1)problems.push('화면 밖 '+e.outerHTML.slice(0,55));
      if(e.tagName==='BUTTON'&&(e.scrollWidth>e.clientWidth+2||e.scrollHeight>e.clientHeight+2))problems.push('잘림 '+e.innerText);
      for(let j=i+1;j<b.length;j++){
        const s=rects[j],o=b[j];
        if(Math.min(s.right,r.right)-Math.max(s.left,r.left)>2&&Math.min(s.bottom,r.bottom)-Math.max(s.top,r.top)>2)
         problems.push('겹침 '+e.outerHTML.slice(0,95)+' '+o.outerHTML.slice(0,95)+' '+JSON.stringify([r,s]));
      }
    }
    return problems;
  }.toString()+')()');
  const img=await w.webContents.capturePage();
  fs.writeFileSync(path.join(out,width+'-'+tag+'.png'),img.resize({width}).toPNG());
  assert.deepEqual(issues,[],tag+' '+JSON.stringify(issues));
 }
 await w.loadFile(path.join(__dirname,'../app/index.html'),{hash:'data-sheet'});
 await run("document.getElementById('introOK').click();true");
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="data-sheet"]')}
 await until("document.querySelector('#ownnew')?.offsetWidth>0");
 assert.equal(await run('innerWidth'),width);
 const layout='document.getElementById("bookTree")';
 await until(layout+'.querySelectorAll("[data-original]").length===49');
 assert.equal(await run('new Set(Array.from(document.querySelectorAll("[data-original]"),e=>e.dataset.original)).size'),49);
 await shot('three');
 await click('.sheetFilters summary');
 await click('#workPrefs');await value('#sheetForm [name=grade]','6');
 await click('#sheetAccept');await wait(130);
 await click('#workMine');
 await until(layout+'.querySelectorAll("[data-original]").length===3');
 await run('document.getElementById("tabYear").value="2027";document.getElementById("tabYear").dispatchEvent(new Event("change"));true');
 await until(layout+'.querySelectorAll("[data-original]").length===1');
 await run('document.getElementById("tabYear").value="";document.getElementById("tabYear").dispatchEvent(new Event("change"));true');
 await click('#workMine');await click('.sheetFilters summary');
 for(const [i,d] of docs.entries()){
  await value('#bookFind',d.name);
  await until(layout+'.querySelectorAll("[data-original]").length==='+d.tabs.length);
  // 탭을 누르면 대시보드 안에서 보이고, ‘원본으로 가기’를 눌러야 구글 창이 열린다.
  await click('[data-original]');
  await until('!!document.querySelector("#origGrid td[data-r]")&&!document.getElementById("origReload").disabled');
  assert.equal(viewed.at(-1).id,d.id);
  assert.equal(viewed.at(-1).tab,links[i].tab);
  assert.equal(opened.length,i);
  await click('#origOpen');
  await until('!document.getElementById("origOpen").disabled');
  assert.equal(opened.at(-1).id,d.id);
  assert.equal(opened.at(-1).tab,links[i].tab);
  assert.equal(opened.at(-1).folders.length,d.tabs.length);
 }
 await value('#bookFind','공통 자료 11');
 await until(layout+'.querySelectorAll("[data-original]").length===3');
 await until('!document.getElementById("mini-toast")||document.getElementById("mini-toast").hidden');
 await shot('matching');
 await value('#bookFind','2027 공통 자료 19');
 await until(layout+'.querySelectorAll("[data-original]").length===1');
 await click('[data-original]');
 await until('document.getElementById("bookPath").textContent.endsWith("공통 자료 19")&&!document.getElementById("origReload").disabled');
 assert.equal(viewed.at(-1).id,docs[2].id);assert.equal(viewed.at(-1).tab,18);assert.equal(opened.length,docs.length);
 const state=()=>run('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const today=new Date().toLocaleDateString('sv-SE');
 const go=async hash=>{await run('location.hash='+JSON.stringify(hash));await wait(250)};
 if(width<700){await click('[data-pcview]');await wait(160)}
 await go('sched-cal');
 await run('window.confirm=()=>true;true');
 const drop=async text=>{
  await click('#clear');
  await run('('+function(s){
   const dt=new DataTransfer();dt.setData('text/plain',s);
   document.querySelector('#drop').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));return true
  }.toString()+')('+JSON.stringify(text)+')');
 };

 const selected=()=>run('document.querySelector("[data-choose-tab]")?.value');
 const key='g:'+docs[2].id+':6';
 const msg=today+'까지 2027학년도 교육과정 분석 시트에 6학년 반성을 작성해 주세요.';
 const url='https://docs.google.com/spreadsheets/d/'+docs[2].id+'/edit?gid=6#gid=6';
 await drop(today+'까지 2027학년도 교육과정 분석 시트 5, 6학년 작성');
 assert.equal(await selected(),'');
 // 제목 아래 한 문장으로 적은 부탁, 일정에 딸린 부탁도 링크가 없으면 적힌 시트 이름으로 찾는다.
 const soon=new Date();soon.setDate(soon.getDate()+14);const dot=(soon.getMonth()+1)+'. '+soon.getDate()+'.';
 await drop('<교육과정 반성>\n2027학년도 교육과정 분석 시트에 6학년 반성을 작성해 주세요. ('+dot+'까지)');
 assert.equal(await selected(),key);
 await drop('가상 협의회 안내\n일시: '+dot+' 14:30\n장소: 새빛관\n협의회 전까지 2027학년도 교육과정 분석 시트에 6학년 반성을 작성해 주세요.');
 assert.equal(await selected(),key);
 await drop(msg);
 assert.equal(await selected(),key);
 await shot('candidate');
 await click('#reg');
 assert.equal((await state()).events.at(-1).date,today);
 const task=(await state()).events.at(-1);
 assert.equal(task.kind,'마감');
 assert.equal((await state()).ui.sheetFolders.bindings['e:'+task.id],key);
 await click('#undoNote');
 assert.equal(await run('document.getElementById("drop").value'),msg);
 assert.ok(!(await state()).events.some(x=>x.id===task.id));
 await drop(today+'까지 교육과정 분석 시트에 6학년 반성 작성');
 assert.equal(await selected(),'');
 await click('[data-find-tab]');
 await value('#taskTabFind','2027 6학년');
 await click('.taskOptions label:not([hidden]) input');await click('#sheetAccept');await wait(120);
 assert.equal(await selected(),key);
 await drop(today+'까지 시트 작성\n'+url.replace('gid=6#gid=6','gid=1234'));
 assert.equal(await selected(),'');
 assert.equal(await run('document.querySelector("[data-choose-tab]").options.length'),1);
 await drop(today+'까지 시트 작성\n'+url);
 assert.equal(await selected(),key);
 await click('#reg');
 const saved=(await state()).events.at(-1);
 assert.equal((await state()).ui.sheetFolders.bindings['e:'+saved.id],key);
 await go('home');
 const write='[data-write-tab="e:'+saved.id+'"]';
 const visible='[...document.querySelectorAll('+JSON.stringify(write)+')].find(x=>x.offsetWidth)';
 await until('!!'+visible);
 // ‘작성하러 가기’는 구글 창을 열지 않고 업무 시트 화면에서 그 탭을 보여 준다.
 const shown=async()=>{for(let i=0;i<60&&viewed.at(-1)?.tab!==6;i++)await wait(40);return viewed.at(-1)};
 const before=opened.length;
 await shot('today');
 await run(visible+'.click();true');
 assert.equal((await shown()).id,docs[2].id);
 await until('location.hash==="#data-sheet"&&!!document.querySelector("#origGrid td[data-r]")');
 assert.equal(opened.length,before);
 assert.equal((await state()).events.at(-1).done,false);
 await w.reload();await wait(700);
 await go('home');viewed=[];
 await until('!!'+visible);
 await run(visible+'.click();true');
 assert.equal((await shown()).tab,6);assert.equal(opened.length,before);
 await go('sched-cal');
 await drop('기한 없이 시트에 작성 부탁합니다.\n'+url);
 await click('[data-undated]');
 const taskMemo=(await state()).memos[0];
 assert.ok(!taskMemo.text.includes('docs.google.com'));
 assert.equal((await state()).ui.sheetFolders.bindings['m:'+taskMemo.id],key);
 await run('window.confirm=()=>true;true');
 await click('#undoNote');assert.ok(!(await state()).memos.some(m=>m.id===taskMemo.id));
 await run('document.getElementById("auto").checked=false');
 await drop(today+' 오후 2시 30분 운영 연수');
 await click('.nextSteps summary');await click('[data-follow]');await click('#reg');
 assert.ok((await state()).memos.some(m=>m.text.includes('준비물 확인')));
 const original=await state();
 original.checklists=[{id:'group-case',title:'준비물 취합',due:today,owner:'담당 예시',
  items:['필기구','학습지'].map((text,i)=>({id:'test-item-'+i,text,who:'나',done:false}))}];
 original.spends=[{id:'test-expense',biz:'교구',title:'연수용 펜',amt:44000,kind:'work',date:today}];
 original.sheets.unshift({id:'test-duty',name:'업무분장',rows:[['이름','직위','담당업무'],['예시교사','교사','교구관리']]});
 await run('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(original))+');true');
 await w.reload();await wait(650);
 await click('#bell');
 const notices=await run('Array.from(document.querySelectorAll("#npanel [data-nkey]")).filter(b=>b.innerText.includes("준비물 취합")).map(b=>b.innerText)');
 assert.equal(notices.length,1);assert.match(notices[0],/필기구/);assert.match(notices[0],/학습지/);
 await click('#nallread');await click('#npx');
 assert.ok((await state()).ui.nread['나']['a:test-item-1']);
 await value('#gsearch','교구');
 await click('[data-work-hit^="b:"]');await wait(200);
 assert.ok(await run('!!document.querySelector("[data-sp-hit=test-expense]")'));
 await value('#gsearch','교구');
 await click('[data-work-hit^="d:"]');await wait(200);
 assert.ok(await run('document.querySelector("#dlist").innerText.includes("교구관리")'));
 await go('set-accounts');
 await click('#batchSheets');
 await value('#batchLinks',[url,url,url.replace(docs[2].id,extra.id).replaceAll('gid=6','gid=0'),url.replace(docs[2].id,'notOnList1234567'),url.replace('docs.google.com','unapproved.example')].join('\n'));
 await click('#sheetAccept');await wait(180);
 const result=await run('document.getElementById("batchResult").textContent');
 assert.match(result,/이미 담음/);assert.match(result,/파일 승인 확인 필요/);assert.match(result,/주소를 확인/);
 assert.equal((await state()).ui.sheetFolders.stars.length,2);
 await w.reload();await wait(650);
 await go('data-sheet');await click('[data-scope=stars]');
 await until(layout+'.textContent.includes("기본 탭")');
 assert.deepEqual(reads,[]);w.destroy();
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 for(const width of [1366,390,320]){await check(width);console.log('PASS workflow',width,'49 tabs · grade/year · undo · reopen · admin batch · duty/budget · zero cell reads')}
 assert.deepEqual(errors,[]);app.exit(0);
}).catch(err=>{console.error(err,errors);app.exit(1)});
