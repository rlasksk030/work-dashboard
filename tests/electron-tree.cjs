'use strict';
// 네트워크를 차단하고 합성 교사와 가상 구글 응답으로 실제 렌더러를 확인합니다.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sheet-tree-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const actor='00000000-0000-4000-8000-000000000001',people=[{id:actor,email:'teacher@school.example',role:'admin'}];
const id='fixtureBookNumber0123456789',baseUrl='https://docs.google.com/spreadsheets/d/'+id+'/edit';
const tabs=Array.from({length:120},(_,tab)=>({tab,name:tab===25?'[담당자: 연구] 연수 신청':tab===61?'협의 일정':tab===62?'행사 준비물':tab===80?'3월 업무 인수인계 및 학년별 공통 사항 <예시>':'업무 자료 '+(tab+1)}));
const book={id,name:'학교 업무 자료',tabs};
let connected=true,reads=[],errors=[],external=false,picked=0,opened=[];
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',team:true,role:'admin',email:people[0].email}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:roles',()=>({members:people}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:team',(_,op)=>op==='sheetLinks'?{links:[{id,tab:61}]}:{data:{actor,people,role:'admin',requests:[],answers:[],events:[]},drafts:[]});
ipcMain.handle('school:sheets',(_,op,x)=>{
 if(op==='status')return {enabled:true,connected,staff:[],managerMode:true,schoolOnly:true,team:true,folderId:'fixtureFolder01'};
 if(!connected)return {error:'disabled'};
 if(op==='linkedTabs'&&external&&!picked)return {error:'pickerRequired'};
 if(op==='pickSheet'){
  assert.ok(external);assert.deepEqual(x,{id,confirmed:true,managerMode:true});picked++;
  return {book:{...book,name:'2026학년도 주간업무계획',tabs:tabs.map(t=>t.tab===8?{tab:8,name:'내년(2월)'}:t),externalOnly:true}};
 }
 if(op==='weekly'){
  assert.deepEqual(x,{id,year:2027,month:2,tab:8,managerMode:true,confirmed:true});
  reads.push(x.tab);return {rows:[['구분','1'],['교육활동','교내 회의 / 2시 반 / 강당']]};
 }
 if(op==='original'){opened.push(x);return {opened:true}}
 if(op==='tabs'||op==='linkedTabs')return {book};
 if(op==='list')return {files:[{id,name:book.name}]};
 if(op==='read'){
  reads.push(x.tab);
  return {doc:{...book,tab:x.tab,tabName:tabs[x.tab].name,editable:true,managed:false,team:true,
   height:100,width:4,rows:[['순서','준비 사항','담당','기한'],['1','자료 검토','기획','3월 2일'],['2','장소 확인','지원','3월 3일']]}};
 }
 return {error:'disabled'};
});
async function check(width,online=true,linksOnly=false){
 external=linksOnly;picked=0;opened=[];
 connected=online;reads=[];
 const height=width===1366?860:844;
 const w=new BrowserWindow({show:false,useContentSize:true,width,height,webPreferences:{contextIsolation:true,
   sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'fixture-'+width+online+linksOnly}});
 w.webContents.setZoomFactor(1);
 w.webContents.on('console-message',d=>{if(d.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(d.message))errors.push(d.message.slice(0,140))});
 const run=s=>w.webContents.executeJavaScript(s);
 const click=q=>run('document.querySelector('+JSON.stringify(q)+').click();true');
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
    const root=d||document.querySelector(location.hash==='#set-accounts'?'#adminDrive':'[data-p="sheet"]');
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
    if(nav.scrollWidth>nav.clientWidth+1)problems.push('폴더 가로 넘침');
    const filter=document.querySelector('#bookFilter');
    if(filter&&filter.offsetWidth>0&&filter.clientWidth<150)problems.push('필터 너비');
    for(const [i,e] of b.entries()){
      const r=rects[i];
      if(r.left<0||r.right>width+1)problems.push('화면 밖 '+e.outerHTML.slice(0,55));
      if(e.tagName==='BUTTON'&&(e.scrollWidth>e.clientWidth+2||e.scrollHeight>e.clientHeight+2))problems.push('잘림 '+e.innerText);
      for(let j=i+1;j<b.length;j++){
        const s=rects[j],o=b[j];
        if(Math.min(s.right,r.right)-Math.max(s.left,r.left)>2&&Math.min(s.bottom,r.bottom)-Math.max(s.top,r.top)>2)
         problems.push('겹침 '+e.innerText+' '+o.innerText);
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
 if(!online){
  await until(layout+'.querySelector("a")');
  assert.equal(await run(layout+'.querySelector("a").href'),baseUrl+'?gid=61#gid=61');
  assert.deepEqual(reads,[]);await shot('link');w.destroy();return;
 }
 if(external){
  await until(layout+'.querySelector("[data-pick]")?.offsetWidth');
  assert.equal(picked,0);await shot('choose');
  assert.equal(await run('(()=>{const b=document.querySelector("[data-pick]").getBoundingClientRect(),r=document.querySelector("#bookTree").getBoundingClientRect();return b.top>=r.top&&b.bottom<=Math.min(innerHeight,r.bottom)+1})()'),true);
  await click('[data-pick]');
  await until(layout+'.querySelectorAll("[data-original]").length===120');
  assert.equal(picked,1);assert.deepEqual(reads,[]);
  assert.equal(await run(layout+'.querySelectorAll("[data-pick],[data-open^=g]").length'),0);
  await shot('external');
  await click('[data-original]');await until('!document.querySelector("[aria-busy=true][data-original]")');
  assert.equal(opened[0].id,id);assert.equal(opened[0].tab,61);
  assert.equal(opened[0].folders.length,120);
  await value('#bookFind','행사 준비물');
  await click('[data-original]');await until('!document.querySelector("[aria-busy=true][data-original]")');
  assert.equal(opened[1].tab,62);
  assert.deepEqual(reads,[]);
  if(width>=701)await run('location.hash="sched-week";true');
  else {await click('[data-mtab="all"]');await click('[data-mgo="sched-week"]')}
  await until("document.querySelector('#wksnow')?.offsetWidth>0");
  await click('#wksnow');await value('#wiMonth','2027-02');
  assert.ok(await run('document.querySelector("#wiRead").offsetWidth>0'));
  await run('window.confirm=()=>false;true');await click('#wiRead');assert.deepEqual(reads,[]);
  await run('window.confirm=()=>true;true');await click('#wiRead');
  await until("document.querySelector('#wiRows input')?.checked");assert.deepEqual(reads,[8]);
  await click('#sheetAccept');await until('!document.getElementById("sheetDialog").open');
  assert.ok(await run('JSON.parse(localStorage.getItem("work-dash-v2")).events.some(e=>e.date==="2027-02-01"&&e.time==="14:30")'));
  w.destroy();return;
 }
 await until(layout+'.querySelectorAll("[data-open^=g]").length===120');
 assert.deepEqual(reads,[]);
 await value('#bookFind','연구');
 assert.equal(await run(layout+'.querySelectorAll("[data-open]").length'),1);
 assert.ok(await run(layout+'.textContent.includes("연수 신청")'));
 const leaf=t=>'[data-leaf="g:'+id+':'+t+'"]';
 await value('#bookFind','협의');await until(layout+'.querySelectorAll("[data-open]").length===1');
 await click(leaf(61)+' [data-open]');await click('#sheetAccept');
 assert.deepEqual(reads,[]);
 await click('#sheetForm input[type=checkbox]');await click('#sheetAccept');
 await until('!!document.querySelector("#ownbox")');
 assert.deepEqual(reads,[61]);
 assert.equal(await run('document.querySelector("#smeta a").href'),baseUrl+'?gid=61#gid=61');
 await click(leaf(61)+' .bookMore');
 const dest='기획 / 행사 / 새 학년 / 준비';
 await value('#bookDest',dest);await click('#sheetForm summary');
 await value('#bookFilter','준비물');await click('#bookEvery');
 assert.equal(await run('document.querySelectorAll("[name=moveTab]:checked").length'),2);
 await shot('multi');
 await click('#sheetAccept');await until('document.querySelector("#bookPath").textContent.includes("새 학년")');
 const targetPath='기획/행사/새 학년/준비';
 assert.equal(await run('document.querySelector('+JSON.stringify('[data-folder="'+targetPath+'"]')+').nextElementSibling.querySelectorAll("[data-leaf]").length'),2);
 await click('[data-mod="f:기획/행사"]');await value('#bookAction','rename');
 await run("document.getElementById('bookAction').dispatchEvent(new Event('change'))");
 await value('#bookDest','기획/행사/준비');await click('#sheetAccept');await until('document.querySelector("#sheetError")?.textContent.includes("자기")');
 await value('#bookDest','기획/공동 행사');await click('#sheetAccept');await until('document.querySelector("#bookPath").textContent.includes("공동 행사")');
 await shot('nested');
 await value('#bookFind','기획 준비물');assert.equal(await run(layout+'.querySelectorAll("[data-open]").length'),1);
 await value('#bookFind','공통 사항');await shot('search');
 assert.equal(await run(layout+'.querySelectorAll("[data-open]").length'),1);
 await value('#bookFind','');await click('#bookNew');await value('#bookDest','연구 / 연수');await click('#sheetAccept');
 await until('!!document.querySelector("[data-folder=연구]")');
 await click('#sheetOpen');await value('#fileUrl',baseUrl+'?gid=1#gid=2');await click('#sheetForm input[type=checkbox]');await click('#sheetAccept');
 await until('document.getElementById("sheetError")?.textContent.includes("탭 번호")');
 await value('#fileUrl',baseUrl+'#gid=0');await click('#sheetAccept');
 await until('document.querySelector("#smeta a")?.href.endsWith("#gid=0")');
 assert.deepEqual([...new Set(reads)],[61,0]);
 await w.loadFile(path.join(__dirname,'../app/index.html'),{hash:'data-sheet'});
 if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="data-sheet"]')}
 await until(layout+'.querySelectorAll("[data-open^=g]").length===120');
 await value('#bookFind','기획 준비물');
 await until(layout+'.querySelectorAll("[data-open]").length===1');
 assert.ok(await run(layout+'.textContent.includes("공동 행사")'));
 w.destroy();
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 for(const n of [1366,390,320]){await check(n);await check(n,false);await check(n,true,true);console.log('PASS tree',n)}
 assert.deepEqual(errors,[]);app.exit(0);
}).catch(err=>{console.error(err,errors);app.exit(1)});
