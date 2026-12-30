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
const id='fixtureBookNumber0123456789',baseUrl='https://docs.google.com/spreadsheets/d/'+id+'/edit';
const tabs=Array.from({length:120},(_,tab)=>({tab,name:tab===25?'[담당자: 연구] 연수 신청':tab===61?'협의 일정':tab===62?'행사 준비물':tab===80?'3월 업무 인수인계 및 학년별 공통 사항 <예시>':'업무 자료 '+(tab+1)}));
const book={id,name:'학교 업무 자료',tabs};
// 관리자가 설정에서 직접 연결하는 가상 주간업무 시트(서버 지정 목록에는 없다).
// 이번 달 탭은 ‘12월 2주’처럼 달 이름 뒤에 말이 붙은 꼴로 둔다(3·4월에는 이미 있는 탭을 쓴다).
const CM=new Date().getMonth()+1,CY=new Date().getFullYear(),nowTab=[3,4].includes(CM)?CM:40;
const wid='fixtureWeeklyBook0123456789',weeklyBook={id:wid,name:'주간 계획',tabs:[{tab:3,name:'3월'},{tab:4,name:'4월'},...(nowTab===40?[{tab:40,name:CM+'월 2주'}]:[])]};
// 학교 공유 폴더 밖에 있는, 원래 쓰던 주간업무 시트: 구글 선택 창에서 한 번 골라야 앱이 볼 수 있다.
const oldId='fixtureOldWeekly0123456789ab',oldBook={id:oldId,name:'원래 쓰던 주간업무',tabs:[{tab:11,name:'5월'}],externalOnly:true};
let oldPicked=0;
let weeklyLinks=0;
let connected=true,reads=[],errors=[],external=false,picked=0,opened=[],views=[],edits=[],grid,gridOld=false,refuse=false,added=[];
// 원본 그대로 보기에 쓰는 가상 탭. 색·병합·숨긴 칸·수식·긴 글이 섞여 있다.
function freshGrid(){
 const cells=Array.from({length:14},()=>[]);
 cells[0]=[['3월 주간 업무 계획',1,'s']];
 cells[1]=[['날짜',2,'s'],['교육활동',2,'s'],['장소',2,'s'],null,['비고 및 준비물 안내',2,'s']];
 cells[2]=[['3. 2.',0,'n','46083'],['입학식 및 시업식',0,'s'],['강당',3,'s'],null,['학년별 안내장을 미리 준비하고 방송 장비를 점검합니다',4,'s']];
 cells[3]=[['3. 3.',0,'n','46084'],['교직원 협의회',0,'s'],['회의실',3,'s']];
 cells[4]=[['합계',0,'s'],['2',0,'f']];
 cells[5]=[null,['아주 긴 안내 문장이 옆 칸으로 넘어가는 모습을 그대로 보여 주는 줄입니다',0,'s']];
 return {tab:61,name:'협의 일정',editable:true,more:false,total:[1000,26],frozen:2,
  widths:[70,180,90,100,260],heights:[34,24,24,24,24,24,21,21,21,21,21,21,21,21],hiddenRows:[],hiddenCols:[3],
  styles:[{bg:'#d9ead3',b:1,fs:14,ha:'C',va:'M'},{bg:'#f3f3f3',b:1,ha:'C',bb:2},{ha:'C'},{w:1,fg:'#990000'}],
  merges:[[0,0,1,5]],cells};
}
const cellAt=(r,c)=>grid.cells[r]?.[c]||null,shown=cell=>cell?(cell[3]??cell[0]):'';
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
 if(op==='weeklyLink'&&x.id===oldId){assert.deepEqual(x,{id:oldId,confirmed:true,managerMode:true});return oldPicked?{book:oldBook}:{error:'weeklyPick'}}
 if(op==='weeklyPick'){assert.deepEqual(x,{id:oldId,confirmed:true,managerMode:true});oldPicked++;return {book:oldBook}}
 if(op==='tabs'&&x.id===oldId)return {error:'permission'};
 if(op==='weekly'&&x.id===oldId){
  assert.deepEqual(x,{id:oldId,year:2027,month:5,tab:11,managerMode:true,confirmed:true,chosen:true});
  reads.push('old'+x.tab);return {rows:[['구분','3'],['교육활동','체육 대회 / 9시 / 운동장']]};
 }
 if(op==='weeklyLink'){assert.deepEqual(x,{id:wid,confirmed:true,managerMode:true});weeklyLinks++;return {book:weeklyBook}}
 if(op==='tabs'&&x.id===wid)return {book:weeklyBook};
 if(op==='weekly'&&x.id===wid&&x.year===CY&&x.month===CM&&!(CY===2027&&CM===3)){
  assert.deepEqual(x,{id:wid,year:CY,month:CM,tab:nowTab,managerMode:true,confirmed:true,chosen:true});
  reads.push('now'+x.tab);return {rows:[['구분','2'],['교육활동','연결 직후 협의 / 3시 / 회의실']]};
 }
 if(op==='weekly'&&x.id===wid){
  assert.deepEqual(x,{id:wid,year:2027,month:3,tab:3,managerMode:true,confirmed:true,chosen:true});
  reads.push('w'+x.tab);return {rows:[['구분','2'],['교육활동','학년 협의 / 3시 / 회의실']]};
 }
 if(op==='weekly'){
  assert.deepEqual(x,{id,year:2027,month:2,tab:8,managerMode:true,confirmed:true});
  reads.push(x.tab);return {rows:[['구분','1'],['교육활동','교내 회의 / 2시 반 / 강당']]};
 }
 if(op==='original'){opened.push(x);return {opened:true}}
 if(op==='view'){assert.equal(x.id,id);views.push(x.tab);return {view:{...structuredClone(grid),tab:x.tab,name:tabs.find(t=>t.tab===x.tab)?.name||'새 탭'}}}
 if(op==='cell'){
  assert.equal(x.id,id);assert.equal(x.confirmed,true);
  const {row,col,value,before}=x;
  if(refuse)return {error:'rejected'};
  if(gridOld){gridOld=false;grid.cells[row][col]=['다른 분이 고친 내용',0,'s'];return {changed:true,view:structuredClone(grid)}}
  assert.equal(shown(cellAt(row,col)),before);
  edits.push({row,col,value,before,text:x.text===true});
  grid.cells[row][col]=value?[value,cellAt(row,col)?.[1]||0,'s']:null;
  return {view:structuredClone(grid)};
 }
 if(op==='addTab'){
  assert.deepEqual(x,{id,name:'4월 계획',confirmed:true});added.push(x.name);
  tabs.push({tab:500,name:x.name});
  return {book:{...book,name:'2026학년도 주간업무계획',tabs:tabs.map(t=>t.tab===8?{tab:8,name:'내년(2월)'}:t),externalOnly:true},tab:500};
 }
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
 external=linksOnly;picked=0;opened=[];views=[];edits=[];added=[];grid=freshGrid();gridOld=false;
 if(tabs.at(-1).tab===500)tabs.pop();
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
  // 탭을 누르면 브라우저로 넘어가지 않고 대시보드 안에서 원본 모양 그대로 보인다.
  await click('[data-original]');await until('document.querySelector("#origGrid td[data-r]")');
  assert.deepEqual(opened,[]);assert.deepEqual(views,[61]);
  const look=await run('('+function(){
   const g=document.getElementById('origGrid'),td=(r,c)=>g.querySelector('td[data-r="'+r+'"][data-c="'+c+'"]');
   const head=td(0,0),s=getComputedStyle(head),pane=document.getElementById('bookPane');
   return {title:head.textContent,span:head.colSpan,bg:s.backgroundColor,bold:s.fontWeight,align:s.textAlign,
    hiddenCol:!td(2,3)&&![...g.querySelectorAll('thead th')].some(th=>th.textContent==='D'),
    number:getComputedStyle(td(2,0)).textAlign,wrap:td(2,4).classList.contains("wrap"),color:getComputedStyle(td(2,4)).color,
    line:getComputedStyle(td(1,1)).borderBottomWidth+' '+getComputedStyle(td(1,1)).borderBottomColor,
    width:td(2,1).offsetWidth,rows:g.querySelectorAll('tbody tr').length,
    old:[...pane.children].filter(el=>!el.matches('.sheetTopline,#origBox')).every(el=>!el.offsetWidth),
    path:document.getElementById('bookPath').textContent,current:document.querySelector('#bookTree [aria-current=true] .bookLabel')?.textContent,
    stored:JSON.stringify(localStorage).includes('입학식'),inside:g.scrollWidth>=g.clientWidth&&g.getBoundingClientRect().right<=innerWidth+1};
  }.toString()+')()');
  assert.deepEqual(look,{title:'3월 주간 업무 계획',span:4,bg:'rgb(217, 234, 211)',bold:'700',align:'center',hiddenCol:true,
   number:'right',wrap:true,color:'rgb(153, 0, 0)',line:'2px rgb(0, 0, 0)',width:180,rows:14,old:true,path:'2026학년도 주간업무계획 › 협의 일정',current:'협의 일정',stored:false,inside:true});
  await shot('original');
  // 칸을 눌러 고치면 원본에 저장되고, 되돌리기로 한 번 되돌린다.
  const pick=(r,c)=>run('(()=>{const td=document.querySelector(\'#origGrid td[data-r="'+r+'"][data-c="'+c+'"]\');td.dispatchEvent(new MouseEvent("click",{bubbles:true,detail:1}));return true})()');
  const state=()=>run('document.getElementById("origState").textContent');
  await pick(3,1);
  assert.deepEqual(await run('[document.getElementById("origCell").textContent,document.getElementById("origInput").value,document.activeElement.id]'),['B4','교직원 협의회','origInput']);
  await run('(()=>{const i=document.getElementById("origInput");i.value="교직원 연수";i.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));return true})()');
  await until('document.getElementById("origState").textContent.includes("원본에 저장했어요")');
  assert.deepEqual(edits,[{row:3,col:1,value:'교직원 연수',before:'교직원 협의회',text:false}]);
  assert.equal(await run('document.querySelector(\'#origGrid td[data-r="3"][data-c="1"]\').textContent'),'교직원 연수');
  await shot('edited');
  await click('#origUndo');await until('document.getElementById("origState").textContent.includes("되돌렸어요")');
  assert.deepEqual(edits[1],{row:3,col:1,value:'교직원 협의회',before:'교직원 연수',text:true});
  assert.ok(await run('document.getElementById("origUndo").hidden'));
  // 날짜 칸은 화면에서 본 원래 값으로 대조하고, 수식 칸은 고칠 수 없다.
  await pick(2,0);await run('(()=>{const i=document.getElementById("origInput");i.value="3. 4.";document.getElementById("origEdit").requestSubmit();return true})()');
  await until('document.getElementById("origState").textContent.includes("원본에 저장했어요")');
  assert.deepEqual(edits[2],{row:2,col:0,value:'3. 4.',before:'46083',text:false});
  await pick(4,1);
  assert.ok(await run('document.getElementById("origInput").readOnly&&document.getElementById("origSave").hidden&&document.activeElement.matches(\'td[data-r="4"][data-c="1"]\')'));
  // 구글이 저장을 거절하면 적던 글을 남기고 까닭을 알린다.
  refuse=true;await pick(5,1);
  await run('(()=>{const i=document.getElementById("origInput");i.value="고친 안내";document.getElementById("origEdit").requestSubmit();return true})()');
  await until('document.getElementById("origState").textContent.includes("저장을 받지 않았어요")');
  assert.deepEqual(await run('[document.getElementById("origInput").value,document.activeElement.id]'),['고친 안내','origInput']);
  assert.equal(edits.length,3);refuse=false;
  // 그 사이 원본이 바뀌었으면 덮어쓰지 않고 지금 내용을 보여 준다.
  gridOld=true;await pick(3,2);
  await run('(()=>{const i=document.getElementById("origInput");i.value="교무실";document.getElementById("origEdit").requestSubmit();return true})()');
  await until('document.getElementById("origState").textContent.includes("그 사이 원본에서")');
  assert.equal(edits.length,3);
  assert.equal(await run('document.querySelector(\'#origGrid td[data-r="3"][data-c="2"]\').textContent'),'다른 분이 고친 내용');
  // 화살표 키로 칸을 옮긴다. 숨긴 칸(D)은 건너뛴다.
  await run('(()=>{const td=document.querySelector(\'#origGrid td[data-r="2"][data-c="2"]\');td.focus();td.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true,cancelable:true}));return true})()');
  assert.equal(await run('document.getElementById("origCell").textContent'),'E3');
  // ‘원본으로 가기’를 눌렀을 때만 구글 원본 창을 연다.
  // 크게 보기: 창 전체로 펼쳐도 같은 시트가 보이고 거기서 고칠 수 있다.
  const small=await run('document.getElementById("origGrid").getBoundingClientRect().height');
  await click('#sheetZoom');await until('document.getElementById("sheetWide").open');
  const wide=await run('(()=>{const g=document.getElementById("origGrid").getBoundingClientRect(),z=document.getElementById("sheetZoom");return {in:!!document.querySelector("#sheetWide #origGrid td[data-r]"),zoom:+document.querySelector("#origGrid table").style.zoom||1,text:z.textContent,h:g.height,bottom:g.bottom,win:innerHeight,w:g.width,ww:innerWidth}})()');
  assert.ok(wide.in);assert.equal(wide.text,'원래 크기');
  assert.ok(wide.bottom<=wide.win+1&&wide.w>wide.ww*.85,JSON.stringify(wide));
  assert.ok(wide.h>=small-1,JSON.stringify([small,wide]));
  // 넓은 창에서는 좁은 시트를 키워 보여 주고(1.5배까지), 좁은 폰 폭에서는 원본 크기 그대로 둔다.
  // 담백 화면은 본문 안의 표도 창 높이를 거의 다 쓰므로, 크게 보기는 그보다 조금이라도 더 높으면 된다.
  if(width>=1200)assert.ok(wide.zoom>1.2&&wide.zoom<=1.5&&wide.h>small+20,JSON.stringify([small,wide]));
  if(width<=400)assert.equal(wide.zoom,1);
  const before=edits.length;await pick(5,1);
  await run('(()=>{const i=document.getElementById("origInput");i.value="크게 보며 고침";document.getElementById("origEdit").requestSubmit();return true})()');
  await until('document.getElementById("origState").textContent.includes("원본에 저장했어요")');
  assert.equal(edits.length,before+1);
  await shot('wide');
  await click('#sheetZoom');await until('!document.getElementById("sheetWide").open');
  assert.ok(await run('document.getElementById("sheetZoom").textContent==="크게 보기"&&!!document.querySelector("#bookPane #origGrid td[data-r]")&&!document.querySelector("#origGrid table").style.zoom'));
  await click('#origOpen');await until('!document.getElementById("origOpen").disabled');
  assert.equal(opened.length,1);assert.equal(opened[0].id,id);assert.equal(opened[0].tab,61);
  assert.equal(opened[0].folders.length,120);
  // 새 탭을 만들면 목록에 생기고 바로 그 탭을 보여 준다.
  await click('#origAdd');await until('document.getElementById("sheetDialog").open');
  await run('(()=>{document.querySelector("#sheetForm [name=tabName]").value="4월 계획";return true})()');
  await shot('newtab');
  await click('#sheetAccept');await until('!document.getElementById("sheetDialog").open');
  await until('document.getElementById("bookPath").textContent.endsWith("4월 계획")');
  assert.deepEqual(added,['4월 계획']);assert.equal(views.at(-1),500);
  await value('#bookFind','행사 준비물');
  await click('[data-original]');await until('document.getElementById("bookPath").textContent.endsWith("행사 준비물")');
  assert.equal(views.at(-1),62);assert.equal(opened.length,1);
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
  // 설정에서 주간업무 시트를 연결하면, 지정 목록에 없던 시트도 달력의 주간업무 가져오기에서 읽는다.
  weeklyLinks=0;
  await run('location.hash="set-accounts";true');
  await until("document.querySelector('#weeklyLink')?.offsetWidth>0");
  assert.ok(await run('document.getElementById("weeklyNow").textContent.includes("아직")'));
  await value('#weeklyAddr','주소 아님');await click('#weeklySave');
  await until('document.getElementById("weeklyResult").textContent.includes("주소를 확인")');
  assert.equal(weeklyLinks,0);assert.equal(await run('document.getElementById("weeklyAddr").value'),'주소 아님');
  await value('#weeklyAddr','https://docs.google.com/spreadsheets/d/'+wid+'/edit#gid=3');await click('#weeklySave');
  await until('document.getElementById("weeklyNow").textContent==="연결됨 · 주간 계획"');
  assert.equal(weeklyLinks,1);
  assert.ok(await run('document.getElementById("weeklyResult").textContent.includes("달 이름 탭 '+weeklyBook.tabs.length+'개")'));
  // 연결만으로는 달력에 들어가지 않는다고 알리고, 이번 달 탭이 있으면 바로 가져오는 단추를 붙인다. 누르면 그 시트의 이번 달을 읽어 보여 준다.
  assert.ok(await run('document.getElementById("weeklyResult").textContent.includes("아직 달력에는 넣지 않았어요")'));
  assert.equal(await run('document.getElementById("weeklyGo").textContent'),CM+'월 일정 가져오기');
  // 단추를 누르지 않아도 연결하자마자 가져오기 창이 열린다.
  await run('window.confirm=()=>true;true');
  await until("document.getElementById('sheetDialog').open&&document.querySelector('#wiRows input')?.checked",'연결 직후 이번 달 읽기');
  assert.equal(reads.at(-1),'now'+nowTab);
  assert.ok(await run('document.getElementById("wiDoc").selectedOptions[0].textContent.startsWith("주간 계획 › '+CM+'월")'));
  await click('#sheetAccept');await until('!document.getElementById("sheetDialog").open');
  assert.ok(await run('JSON.parse(localStorage.getItem("work-dash-v2")).events.some(e=>e.title==="연결 직후 협의"&&e.time==="15:00")'));
  assert.equal(await run('JSON.parse(localStorage.getItem("work-dash-v2")).ui.sheetFolders.weeklyBook'),wid);
  await shot('weekly-link');
  if(width>=701)await run('location.hash="sched-week";true');
  else {await click('[data-mtab="all"]');await click('[data-mgo="sched-week"]')}
  await until("document.querySelector('#wksnow')?.offsetWidth>0");
  await click('#wksnow');await value('#wiMonth','2027-03');
  await until('[...document.querySelectorAll("#wiDoc option")].some(o=>o.textContent==="주간 계획 › 3월")');
  await run('window.confirm=()=>true;true');await click('#wiRead');
  await until("document.querySelector('#wiRows input')?.checked");assert.equal(reads.at(-1),'w3');
  await click('#sheetAccept');await until('!document.getElementById("sheetDialog").open');
  // 원래 쓰던 시트(학교 공유 폴더 밖)도 하나 더 연결한다. 구글이 아직 보여 주지 않는 시트는 브라우저에서 한 번 고르면 연결된다.
  oldPicked=0;
  await run('location.hash="set-accounts";true');
  await until("document.querySelector('#weeklyLink')?.offsetWidth>0");
  assert.equal(await run('document.getElementById("weeklySave").textContent'),'하나 더 연결');
  await value('#weeklyAddr','https://docs.google.com/spreadsheets/d/'+wid+'/edit');await click('#weeklySave');
  await until('document.getElementById("weeklyResult").textContent.includes("이미 연결")');
  await value('#weeklyAddr','https://docs.google.com/spreadsheets/d/'+oldId+'/edit#gid=11');await click('#weeklySave');
  await until('document.getElementById("weeklyNow").textContent==="연결됨 · 2개"');
  assert.equal(oldPicked,1);
  // 이번 달 탭이 없는 시트에는 바로 가져오는 단추 대신 어디에서 가져오는지 알려 준다.
  assert.equal(await run('!!document.getElementById("weeklyGo")'),CM===5);
  if(CM===5){await until("document.getElementById('sheetDialog').open",'5월 탭 가져오기 창');await click('#sheetCancel')}
  if(CM!==5)assert.ok(await run('document.getElementById("weeklyResult").textContent.includes("주간업무 가져오기")'));
  assert.deepEqual(await run('JSON.parse(localStorage.getItem("work-dash-v2")).ui.sheetFolders.weeklyBooks'),[wid,oldId]);
  assert.deepEqual(await run('[...document.querySelectorAll("#weeklyList [data-weeklydrop]")].map(b=>b.dataset.weeklydrop)'),[wid,oldId]);
  assert.ok(await run('document.getElementById("weeklyList").textContent.includes("원래 쓰던 주간업무")'));
  await shot('weekly-two');
  // 달력의 주간업무 가져오기에서 두 시트의 달 탭이 모두 나오고, 원래 쓰던 시트도 읽는다.
  if(width>=701)await run('location.hash="sched-week";true');
  else {await click('[data-mtab="all"]');await click('[data-mgo="sched-week"]')}
  await until("document.querySelector('#wksnow')?.offsetWidth>0");
  await click('#wksnow');await value('#wiMonth','2027-05');
  await until('[...document.querySelectorAll("#wiDoc option")].some(o=>o.textContent==="원래 쓰던 주간업무 › 5월")');
  await run('window.confirm=()=>true;true');await click('#wiRead');
  await until("document.querySelector('#wiRows input')?.checked");assert.equal(reads.at(-1),'old11');
  await click('#sheetAccept');await until('!document.getElementById("sheetDialog").open');
  // 하나만 연결을 끊으면 나머지는 그대로 남는다.
  await run('location.hash="set-accounts";true');
  await until("document.querySelector('#weeklyList [data-weeklydrop]')?.offsetWidth>0");
  await click('#weeklyList [data-weeklydrop="'+wid+'"]');
  await until('document.getElementById("weeklyNow").textContent==="연결됨 · 원래 쓰던 주간업무"');
  assert.deepEqual(await run('JSON.parse(localStorage.getItem("work-dash-v2")).ui.sheetFolders.weeklyBooks'),[oldId]);
  // 다시 열었는데 구글 연결이 아직 안 됐어도, 한 번 본 시트와 탭의 제목은 그대로 보인다.
  connected=false;
  // 주소의 # 뒤만 다르면 새로 읽지 않으므로, 화면을 옮긴 뒤 통째로 다시 읽는다.
  await run('location.hash="data-sheet";true');
  const loaded=new Promise(r=>w.webContents.once('did-finish-load',r));
  w.webContents.reload();await loaded;
  if(width<701){await click('[data-mtab="all"]');await click('[data-mgo="data-sheet"]')}
  await until(layout+'.querySelector("a")');
  assert.equal(await run(layout+'.querySelector("a .bookLabel").textContent'),'협의 일정 ↗');
  assert.ok(await run(layout+'.textContent.includes("2026학년도 주간업무계획")'));
  assert.ok(!await run(layout+'.textContent.includes("지정 탭 열기")'));
  assert.equal(await run(layout+'.querySelector("a").href'),baseUrl+'?gid=61#gid=61');
  await shot('titles-kept');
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
