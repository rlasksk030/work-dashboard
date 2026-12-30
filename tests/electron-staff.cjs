'use strict';
// 외부 통신은 차단하고 일반 교직원 화면, preload 호출 및 화면 배치를 점검한다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wd-staff-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const out=process.env.WD_SHOTS||path.join(profile,'shots');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const folderId='fixtureSchoolFolder',fid='fixtureChildFolder',errors=[];
let folders,items,files,linked,gone;
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',role:'teacher',email:'first@school.example'}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:sheets',async(e,op,x)=>{
 if(op==='status')return {enabled:true,connected:true,folderId,staff:['second@school.example'],schoolOnly:true,team:true};
 // 드라이브에서 직접 만든 폴더는 구글에서 한 번 연결하기 전까지 열리지 않는다.
 if(op==='pickFolder'){if(x.confirmed!==true||x.managerMode!==false)return {error:'confirm'};linked=true;return {verified:true}}
 if(!linked&&['folderFiles','makeFolder','uploadFile'].includes(op))return {error:'pickFolder'};
 if(op==='folderFiles')return x.folder===fid?{files,folders:[]}:{files:[],folders};
 const at=x?.folder===fid&&x.path?.join('/')===fid&&x.confirmed===true&&x.kind==='file'&&x.id==='fixtureFile';
 if(op==='renameItem'&&at&&files[0]){files[0].name=x.name;return {file:files[0]}}
 if(op==='trashItem'&&at&&files[0]){gone=files.pop();return {trashed:true}}
 if(op==='restoreItem'&&at&&gone){files.push(gone);gone=null;return {file:files[0]}}
 if(op==='makeFolder'&&x.folder===folderId&&x.confirmed){
  const folder={fid,name:x.name};folders.push(folder);return {folder};
 }
 if(op==='uploadFile'&&x.folder===fid&&x.path.join('/')===fid&&x.confirmed){
  const file={driveId:'fixtureFile',name:x.name,url:'https://drive.google.com/file/d/fixtureFile/view'};
  files.push(file);return {file};
 }
 if(op==='list')return {files:[]};
 if(op==='surveys')return {items:[]}; // 방금 만든 파일이 아직 드라이브 검색에 보이지 않는 경우
 if(op==='makeSurvey'&&x.confirmed&&x.folder===folderId){
  const item={id:'surveyFixture'+items.length,...x,name:x.title,mine:null,counts:[0,0]};
  items.unshift(item);return {item};
 }
 const survey=items.find(i=>i.id===x?.id);
 if(op==='readSurvey'&&survey)return {survey};
 if(op==='respondSurvey'&&survey&&x.confirmed&&x.previous===survey.mine&&x.choice===survey.choices[x.index]){
  survey.mine=x.index;survey.counts=[0,0];survey.counts[x.index]++;return {survey};
 }
 errors.push('unknown '+op);return {error:'failed'};
});
async function check(width){
 folders=[];items=[];files=[];linked=false;gone=null;
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:870,webPreferences:{contextIsolation:true,
  sandbox:true,spellcheck:false,preload:path.join(__dirname,'../app/preload.cjs'),partition:'staff-test-'+width}});
 const js=s=>w.webContents.executeJavaScript(s);
 const click=q=>js('document.querySelector('+JSON.stringify(q)+').click();true');
 const until=async expr=>{
  for(let i=0;i<110;i++){if(await js(expr))return;await wait(45)}
  throw Error(expr+' / '+await js('[location.hash,document.querySelector("#sheetError")?.textContent,document.querySelector("#surveyStatus")?.textContent].join("/")'));
 };
 const shot=async(name,q)=>{
  await js('document.querySelector('+JSON.stringify(q)+').scrollIntoView({block:"nearest"});true');
  await wait(180);
  const bad=await js('('+function(q){
   const root=document.querySelector(q),bad=[],width=document.documentElement.clientWidth;
   if(!root.offsetWidth||root.scrollWidth>root.clientWidth+2||document.documentElement.scrollWidth>width+2)bad.push('overflow or hidden');
   const btns=[...root.querySelectorAll('button,a,select,textarea,input,iframe')].filter(el=>el.offsetWidth);
   for(const [i,n] of btns.entries()){
    const p=n.getBoundingClientRect();
    if(p.left<0||p.right>width+2||n.tagName==='BUTTON'&&(n.scrollWidth>n.clientWidth+2||n.scrollHeight>n.clientHeight+2))bad.push(n.id||n.textContent);
    for(const b of btns.slice(i+1)){
     const r=b.getBoundingClientRect();
     if(Math.min(p.right,r.right)>Math.max(p.left,r.left)+2&&Math.min(p.bottom,r.bottom)>Math.max(p.top,r.top)+2)bad.push('overlap '+n.id+' '+b.id);
    }
   }
   return bad;
  }.toString()+')('+JSON.stringify(q)+')');
  fs.writeFileSync(path.join(out,width+'-'+name+'.png'),(await w.webContents.capturePage()).resize({width}).toPNG());
  assert.deepEqual(bad,[],name+' '+bad);
 };
 const quick=async id=>{
  if(width<701&&await js('document.body.classList.contains("mfull")'))await click('#mback');
  await click(width<701?'[data-mnew]':'#newbtn');
  await until('!!document.querySelector("#mform [data-staff-new]")?.offsetWidth');
  await click('#mform [data-staff-new='+id+']');
 };
 await w.loadFile(path.join(__dirname,'../app/index.html'));
 await click('#introOK');
 await until('!document.querySelector("#teamSheetNew").hidden');
 await js('document.getElementById("fontScale").value="110";document.getElementById("fontScale").dispatchEvent(new Event("change"));true');
 assert.ok(!await js('!!document.querySelector("#side a[href=\\"#set-accounts\\"]")'));
 await quick('teamSheetNew');
 await until('!!document.querySelector("#sheetForm input[value=all]")?.checked');
 await shot('sheet','#sheetDialog');await click('#sheetCancel');
 await quick('fnewbtn');await until('!!document.querySelector("#fnewn").offsetWidth');
 await js('document.querySelector("#fnewn").value="공동 연수 자료";true');
 await shot('folder','[data-p=fview]');
 await click('#fnewf button');await click('#sheetAccept');
 await until('!!document.querySelector("#sheetDialog [data-folderlink]")?.offsetWidth&&document.querySelector("#sheetError").textContent.includes("한 번 연결")');
 await shot('link','#sheetDialog');
 assert.equal(folders.length,0);
 await click('#sheetDialog [data-folderlink]');
 await until('!document.querySelector("#sheetDialog [data-folderlink]")&&document.querySelector("#sheetError").textContent.includes("연결했어요")');
 await click('#sheetAccept');
 await until('!document.querySelector("#sheetDialog").open&&document.querySelector("#fcrumb").innerText.includes("공동 연수 자료")');
 assert.ok(await js('document.getElementById("folderLink").hidden'));
 // 실제 업로드 전 트리로 최상위와 하위 폴더를 오가도 승인할 위치가 일치해야 한다.
 const openTree=async()=>{if(await js('!!document.querySelector("#folderNavToggle").offsetWidth'))await click('#folderNavToggle')};
 await openTree();await click('#folderTree>ul>li:first-child>.fnLine>.fnName');
 await until('!!document.querySelector("#files [data-fin]")&&!document.querySelector("#fcrumb [data-fup]")');
 await openTree();await click('#folderTree ul ul .fnName');
 await until('document.querySelector("#folderTree [aria-current]").textContent==="공동 연수 자료"&&document.querySelector("#fcrumb").innerText.includes("공동 연수 자료")');
 await js('const dt=new DataTransfer();dt.items.add(new File(["test"],"연수.hwpx"));const picker=document.getElementById("fup");picker.files=dt.files;picker.dispatchEvent(new Event("change"));true');
 await click('#sheetAccept');await until('!document.querySelector("#sheetDialog").open');
 assert.equal(files.length,1);
 await until('document.querySelector("#files").innerText.includes("연수.hwpx")');
 await click('#files [data-fup]');await until('!!document.querySelector("#files [data-fin]")');
 await click('#files [data-fin]');await click('#freload');
 await until('document.querySelector("#files").innerText.includes("연수.hwpx")&&document.querySelector("#fcrumb").innerText.includes("공동 연수 자료")');
 await shot('uploaded','[data-p=fview]');
 // 올린 파일의 이름을 바꾸고, 휴지통으로 옮긴 뒤 되돌린다.
 assert.equal(await js('document.querySelector("#files [data-download-file]").textContent'),'다운로드');
 await click('#files [data-sedit]');await until('!!document.querySelector("[data-sform] input")?.offsetWidth');
 await shot('edit','[data-p=fview]');
 await js('document.querySelector("[data-sform] input").value="연수 계획.hwpx";true');
 await click('[data-sform] button.pri');
 await until('document.querySelector("#files").innerText.includes("연수 계획.hwpx")&&!document.querySelector("[data-sform]")');
 assert.equal(files[0].name,'연수 계획.hwpx');
 await click('#files [data-strash]');await until('document.querySelector("#sheetDialog").open');
 assert.ok(await js('document.querySelector("#sheetForm").innerText.includes("30일")'));
 await shot('trash','#sheetDialog');await click('#sheetAccept');
 await until('!document.querySelector("#sheetDialog").open&&!document.querySelector("#files").innerText.includes("연수 계획")&&!document.getElementById("folderUndo").hidden');
 assert.equal(files.length,0);
 await shot('undo','[data-p=fview]');
 await click('#folderUndo');
 await until('document.querySelector("#files").innerText.includes("연수 계획.hwpx")&&document.getElementById("folderUndo").hidden');
 assert.equal(files.length,1);
 // 한 번 누르면 창도 한 번만 연다. 두 번 열면 그사이 적은 내용이 지워진다(WD-068).
 await js('window.__forms=0;new MutationObserver(m=>{for(const r of m)for(const n of r.addedNodes)if(n.id==="sheetForm"||n.querySelector?.("#sheetForm"))__forms++}).observe(document.body,{childList:true,subtree:true});true');
 await quick('surveyNew');await until('!!document.getElementById("surveyChoices")?.offsetWidth');
 const tap=async selector=>{
  const q=JSON.stringify(selector);
  await js('document.querySelector('+q+').scrollIntoView({block:"center",behavior:"instant"});true');
  await wait(100);
  const [x,y,ok]=await js('('+function(selector){
   const el=document.querySelector(selector),r=el.getBoundingClientRect();
   const x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2);
   return [x,y,el.contains(document.elementFromPoint(x,y))];
  }.toString()+')('+q+')');
  assert.ok(ok,'눌리는 위치가 가려짐 '+selector);
  for(const type of ['mouseDown','mouseUp'])w.webContents.sendInputEvent({type,x,y,button:'left',clickCount:1});
  await wait(130);
 };
 for(const [sel,text] of [['#sheetForm [name=title]','공동 연수 희망 시간'],['#surveyChoices','오전\n오후']]){
  await tap(sel);
  assert.ok(await js('document.activeElement.matches('+JSON.stringify(sel)+')'));
  await w.webContents.insertText(text);
  assert.equal(await js('document.activeElement.value'),text);
 }
 await shot('survey-new','#sheetDialog');
 await click('#sheetForm [name=safe]');
 await wait(300);assert.equal(await js('__forms'),1,'설문 창은 한 번만 열린다');
 // 실패하면 어느 칸인지 이름만 알린다(적은 내용은 남기지 않는다).
 assert.deepEqual(await js('[...document.getElementById("sheetForm").elements].filter(e=>!e.checkValidity()).map(e=>e.name||e.id)'),[]);
 await click('#sheetAccept');
 await until('!document.getElementById("sheetDialog").open');
 assert.equal(items.length,1);
 await until('!!document.querySelector("#surveyDetail button")?.offsetWidth');
 await click('#surveyDetail button');await until('!!document.querySelector("#surveyDetail button[aria-pressed=true]")');
 await shot('response','#staffSurveys');await click('#surveyNew');
 await js('document.querySelector("#sheetForm [name=title]").value="연수 의견";const mode=document.getElementById("surveyMode");mode.value="form";mode.dispatchEvent(new Event("change"));document.getElementById("surveyURL").value="https://docs.google.com/forms/d/e/fixturePublishedForm/viewform";true');
 await shot('form-new','#sheetDialog');await click('#surveyScope');await click('#sheetForm [name=safe]');await click('#sheetAccept');
 await until('!!document.querySelector("#surveyDetail iframe")?.offsetWidth');
 assert.deepEqual(await js('(()=>{const f=document.querySelector("#surveyDetail iframe");return [f.title,f.src,f.sandbox.value,f.referrerPolicy]})()'),
  ['학교 구글폼 · 연수 의견','https://docs.google.com/forms/d/e/fixturePublishedForm/viewform?embedded=true','allow-forms allow-scripts allow-same-origin','no-referrer']);
 await js('location.hash="home"');await until('!document.querySelector("#surveyDetail iframe")');
 assert.deepEqual(errors,[]);w.destroy();console.log('PASS · 교직원 시트·설문·구글폼 틀·공유 폴더와 하위 파일 · '+width);
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{for(const w of [1366,390,320])await check(w);app.exit(0)})
 .catch(e=>{console.error(e);app.exit(1)});
