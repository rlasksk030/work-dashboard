'use strict';
// 설정 › 백업의 ‘메뉴별 비우기 · 새 학년도 준비’. 합성 자료만 쓰는 격리된 시험이고 외부 연결은 막는다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','dash:read-budget','school:docs','school:setup','sheet:embed','dash:read-capture','dash:read-note','dash:snip']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const p=fs.mkdtempSync(path.join(os.tmpdir(),'wd-reset-'));
app.setPath('userData',p);app.setPath('sessionData',p);
const out=process.env.WD_SHOTS||path.join(p,'shots');fs.mkdirSync(out,{recursive:true});
const errors=[];
app.on('window-all-closed',()=>{});
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
ipcMain.handle('school:notify',()=>true);
ipcMain.on('school:state',e=>e.returnValue={mode:'school',email:'staff@school.example',role:'teacher',windows:true});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:app.getVersion()}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:roles',()=>({members:[{email:'staff@school.example',role:'teacher'}]}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:sheets',(_,op)=>{assert.equal(op,'status');return {enabled:false}});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const LISTS=['spends','events','repeats','checklists','polls','trainings','plans','works','memos','logs'];
async function test(width){
 const w=new BrowserWindow({width,height:850,show:false,useContentSize:true,enableLargerThanScreen:true,
  webPreferences:{partition:'reset-'+width,sandbox:true,contextIsolation:true,preload:path.resolve('app/preload.cjs')}});
 w.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message.slice(0,180))});
 const js=s=>w.webContents.executeJavaScript(s);
 const click=s=>js('document.querySelector('+JSON.stringify(s)+').click();true');
 const load=async()=>{await w.loadFile(path.resolve('app/index.html'));await wait(200)};
 const until=async s=>{for(let i=0;i<120;i++){if(await js(s))return;await wait(80)}throw Error(s+' '+errors)};
 const state=()=>js("JSON.parse(localStorage.getItem(localStorage.getItem('work-dash-space-v1')==='live'?'work-dash-live-v1':'work-dash-v2'))");
 const go=async view=>{await js('location.hash='+JSON.stringify(view));await wait(220)};
 const count=k=>js('document.querySelector("#resetList [value='+k+']").parentElement.querySelector("small").textContent');
 const tick=k=>js('(()=>{const i=document.querySelector("#resetList [value='+k+']");i.checked=true;i.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 await load();await click('#introOK');
 // 빈 공간에 예시 모양의 가상 자료를 채운다. 일정과 반복 업무는 내 것과 학교 달력 것을 섞는다.
 // 한 번 저장해야 저장소에 온전한 모양이 생긴다.
 await js("document.getElementById('memoin').value='먼저 쓴 메모';document.getElementById('memof').requestSubmit();true");await wait(120);
 const base=await state();assert.ok(Array.isArray(base.sheets));
 const demo=await js('(()=>{const d=sample();return JSON.parse(JSON.stringify({spends:d.spends,events:d.events,repeats:d.repeats,checklists:d.checklists,polls:d.polls,trainings:d.trainings,plans:d.plans||[],works:d.works,memos:d.memos,logs:d.logs,bud:d.bud||{items:[]}}))})()');
 demo.events=demo.events.map((e,i)=>({...e,cal:i%2?'school':'me'}));
 demo.repeats=demo.repeats.map((r,i)=>({...r,cal:i%2?'school':'me'}));
 if(!demo.bud.items.length)demo.bud.items=[{id:'fx-b1',kind:'work',name:'독서교육',b:800000}];
 if(!demo.plans.length)demo.plans=[{id:'fx-p1',title:'가상 계획서',rows:[],eids:[demo.events[0].id]}];
 demo.repDone={[demo.repeats[0].id+'|2027-03-02']:true};
 // 학교 모드는 처음 깔려 있던 예시 조사를 걸러 내므로, 직접 만든 조사처럼 이름과 번호를 바꾼다.
 demo.polls=demo.polls.map((x,i)=>({...x,id:'fx-poll'+i,title:'가상 조사 '+i,place:'가상 장소 '+i}));
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify({...base,...demo}))+');true');
 await load();
 const before=await state(),mine=x=>x.cal==='me';
 for(const k of LISTS)assert.ok(before[k].length>0,k);
 await go('set-backup');
 assert.equal(await js('document.getElementById("resetGo").disabled'),true);
 assert.equal(await js('document.getElementById("resetUndo").hidden'),true);
 assert.equal(await count('spends'),before.spends.length+'건');
 // 일정과 반복 업무는 내 것만 센다. 학교 달력의 일정은 대상이 아니다.
 assert.equal(await count('events'),before.events.filter(mine).length+'건');
 assert.equal(await count('repeats'),before.repeats.filter(mine).length+'건');
 // 1. 예산만 비우기: 확인 창에서 무엇이 몇 건인지 보고, 취소하면 그대로다.
 await tick('spends');await tick('budItems');
 assert.equal(await js('document.getElementById("resetGo").disabled'),false);
 await click('#resetGo');await until('!!document.getElementById("sheetAccept")');
 const asked=await js('document.getElementById("sheetForm").innerText');
 assert.ok(asked.includes('예산 · 쓴 내역 '+before.spends.length+'건')&&asked.includes('예산 · 직접 넣은 사업 '+before.bud.items.length+'건')&&asked.includes('되돌리기'),asked);
 assert.ok(!asked.includes('메모'));
 await click('#sheetCancel');await wait(120);
 assert.equal((await state()).spends.length,before.spends.length);
 await click('#resetGo');await until('!!document.getElementById("sheetAccept")');
 if(width===1366)fs.writeFileSync(path.join(out,width+'-ask.png'),(await w.webContents.capturePage()).toPNG());
 await click('#sheetAccept');await until('document.getElementById("resetNote").textContent.includes("비웠어요")');
 let now=await state();
 assert.equal(now.spends.length,0);assert.equal(now.bud.items.length,0);
 for(const k of LISTS.filter(k=>k!=='spends'))assert.equal(now[k].length,before[k].length,k);
 assert.equal(await count('spends'),'없음');
 assert.ok(await js('document.querySelector("#resetList [value=spends]").disabled&&!document.getElementById("resetUndo").hidden'));
 assert.ok((await js('document.getElementById("resetUndo").textContent')).includes('비운 '+(before.spends.length+before.bud.items.length)+'건 되돌리기'));
 await go('data-budget');await go('set-backup');
 // 2. 되돌리기: 비운 것이 모두 돌아오고 되돌리기 단추는 사라진다.
 await click('#resetUndo');await until('document.getElementById("resetNote").textContent.includes("되돌렸어요")');
 now=await state();
 assert.deepEqual(now.spends.map(x=>x.id).sort(),before.spends.map(x=>x.id).sort());
 assert.deepEqual(now.bud.items.map(x=>x.id),before.bud.items.map(x=>x.id));
 assert.equal(await js('document.getElementById("resetUndo").hidden'),true);
 // 3. 모두 고르고 비우기: 학교 달력의 일정·반복 업무는 남고, 모든 메뉴를 열어도 오류가 없다.
 for(const k of [...LISTS,'budItems'])await tick(k);
 await click('#resetGo');await until('!!document.getElementById("sheetAccept")');
 await click('#sheetAccept');await until('document.getElementById("resetNote").textContent.includes("비웠어요")');
 now=await state();
 for(const k of LISTS.filter(k=>k!=='events'&&k!=='repeats'))assert.equal(now[k].length,0,k);
 assert.deepEqual(now.events.map(x=>x.id),before.events.filter(x=>!mine(x)).map(x=>x.id));
 assert.deepEqual(now.repeats.map(x=>x.id),before.repeats.filter(x=>!mine(x)).map(x=>x.id));
 assert.deepEqual(now.repDone,{});
 // 건드리지 않는 것: 표·폴더·바로가기·안내·학교 정보.
 // 연수 이수 표는 연수 목록을 따라 칸이 바뀌는 표라서 따로 본다(되돌리면 함께 돌아온다).
 const others=list=>list.filter(x=>x.id!=='training');
 assert.deepEqual(others(now.sheets),others(before.sheets));
 for(const k of ['folders','links','guides','contacts'])assert.deepEqual(now[k],before[k],k);
 const views=await js('[...new Set([...document.querySelectorAll("[data-v]")].flatMap(x=>x.dataset.v.split(" ")))].filter(v=>v&&v!=="none")');
 for(const v of views)await go(v);
 await load();for(const v of ['home','sched-cal','data-budget','info-works','data-training','data-plan','req-ck','req-poll'])await go(v);
 assert.deepEqual(errors,[]);
 // 4. 다시 켠 뒤에도 되돌릴 수 있다.
 await go('set-backup');
 await js('document.getElementById("resetBlock").scrollIntoView({block:"center"});true');await wait(150);
 fs.writeFileSync(path.join(out,width+'-reset.png'),(await w.webContents.capturePage()).toPNG());
 assert.equal(await js('document.getElementById("resetBlock").scrollWidth<=document.getElementById("resetBlock").clientWidth+1'),true);
 await click('#resetUndo');await until('document.getElementById("resetNote").textContent.includes("되돌렸어요")');
 now=await state();
 for(const k of LISTS)assert.deepEqual(now[k].map(x=>x.id).sort(),before[k].map(x=>x.id).sort(),k);
 assert.deepEqual(now.repDone,before.repDone);
 assert.deepEqual(now.sheets,before.sheets);
 assert.deepEqual(errors,[]);
 console.log('PASS',width,'메뉴별 비우기·취소·되돌리기·학교 달력 보존·모든 메뉴 열기');w.destroy();
}
app.whenReady().then(async()=>{for(const width of [1366,390])await test(width);app.exit(0)}).catch(e=>{console.error(e,errors);app.exit(1)});
