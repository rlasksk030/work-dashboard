'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {app,ipcMain,BrowserWindow}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['school:docs','school:setup','sheet:embed']);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-clean-'));
app.setPath('userData',root);app.setPath('sessionData',root);
let mode='local';
ipcMain.on('school:state',e=>e.returnValue={mode,email:'staff@school.example',role:'teacher'});
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:roles',()=>({members:[{email:'staff@school.example',role:'teacher'}]}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:sheets',()=>({enabled:false}));
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,webPreferences:{preload:path.resolve('app/preload.cjs'),partition:'empty',contextIsolation:true,sandbox:true}});
 const c=w.webContents,run=s=>c.executeJavaScript(s),load=()=>w.loadFile(path.resolve('app/index.html'));
 c.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,cb)=>cb({cancel:true}));
 const read=()=>run('JSON.parse(localStorage.getItem("work-dash-v2"))');
 await load();
 assert.ok(await run('document.getElementById("reset").hidden'));
 const blank=await read();if(blank)assert.equal(blank.events.length,0);
 await run('localStorage.clear();true');mode='preview';await load();
 await run('document.getElementById("reset").click();document.getElementById("reset").click();true');
 const before=await read();assert.ok(before.events.length>20);
 before.events.push({id:'other',title:'직접 등록',date:'2027-04-01',cal:'me',kind:'일정',time:'',done:false});
 before.memos.push({id:'mine',text:'내가 적은 메모'});
 before.spends[3].amt+=1;
 before.ui.fontScale=1.1;
 const live=()=>run('JSON.parse(localStorage.getItem("work-dash-live-v1"))');
 const set=async(state,extra='')=>{
  await run('localStorage.clear();localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(state))+');'+extra+';true');
  mode='local';await load();
 };
 const swap=async()=>{
  const reloaded=new Promise(ok=>c.once('did-finish-load',ok));
  await run('window.confirm=()=>true;setTimeout(()=>document.getElementById("spaceSwitch").click(),20);true');
  await Promise.race([reloaded,new Promise((_,reject)=>setTimeout(()=>reject(Error("reload timeout")),5000))]);
 };
 await set(before);
 assert.equal(await run('localStorage.getItem("work-dash-space-v1")'),'live');
 const cleaned=await live();assert.ok(cleaned);
 assert.deepEqual(cleaned.events.map(x=>x.title),['직접 등록']);
 assert.equal(cleaned.memos.length,1);assert.equal(cleaned.memos[0].text,'내가 적은 메모');
 assert.equal(cleaned.spends.length,1);assert.equal(cleaned.spends[0].amt,before.spends[3].amt);
 assert.equal(cleaned.ui.fontScale,1.1);
 for(const k of ['contacts','polls','checklists','folders','works','trainings','guides','logs','repeats','locks','lockLog'])assert.equal(cleaned[k].length,0,k);
 assert.ok(cleaned.sheets.every(s=>s.rows.length===1));
 assert.equal(await run('document.querySelector("#chips").innerText.includes("오도담")'),false);
 assert.deepEqual(await read(),before);
 await load();assert.deepEqual((await live()).events,cleaned.events);
 await swap();assert.equal(await run('localStorage.getItem("work-dash-space-v1")'),'base');
 await load();assert.equal(await run('localStorage.getItem("work-dash-space-v1")'),'base');
 await swap();assert.deepEqual((await live()).events,cleaned.events);
 // 학교 자료가 들어간 기존 기본표, 직접 만든 표, 연결한 구글 표를 각각 확인합니다.
 const mixed=structuredClone(before);mixed.spends=[];
 const duty=mixed.sheets.find(s=>s.id==='duty'),tr=mixed.sheets.find(s=>s.id==='training');
 duty.rows.push(['담당 가','교사','업무','자료 확인','1층']);
 tr.rows[2][1]='고친 업무';
 mixed.sheets.find(s=>s.id==='budget').rows.push(['새 사업','55,000','0','']);
 const linked=mixed.sheets.find(s=>s.id==='reflect');linked.gsId='fakeDocument123';linked.live=true;
 const own={id:'added',name:'직접 만든 표',own:true,rows:[['항목'],['추가한 행']]};mixed.sheets.push(own);
 mixed.folders[0].files.push({name:'직접 추가.txt',id:'added'});
 mixed.events.push({...mixed.events[0],id:'manual',owner:'직접 추가'});
 await set(mixed);
 const a=await live();
 assert.deepEqual(a.events.map(e=>e.id),['other','manual']);
 assert.deepEqual(a.sheets.find(s=>s.id==='duty').rows,[duty.rows[0],duty.rows.at(-1)]);
 assert.deepEqual(a.sheets.find(s=>s.id==='training').rows,[tr.rows[0],tr.rows[2]]);
 assert.equal(a.sheets.find(s=>s.id==='budget').rows[1][0],'새 사업');
 assert.deepEqual(a.sheets.find(s=>s.id===linked.id),linked);
 assert.deepEqual(a.sheets.find(s=>s.id===own.id),own);
 assert.deepEqual(a.folders[0].files,[{name:'직접 추가.txt',id:'added'}]);
 assert.deepEqual(await read(),mixed);
 const occupied=structuredClone(cleaned);occupied.sheets=[duty,...occupied.sheets.filter(s=>s.id!=='duty')];
 await set(before,'localStorage.setItem("work-dash-live-v1",'+JSON.stringify(JSON.stringify(occupied))+');localStorage.setItem("work-dash-space-v1","live")');
 assert.equal((await live()).sheets[0].rows.length,duty.rows.length);
 await run('window.confirm=()=>false;document.getElementById("cleanRows").click();true');
 assert.equal((await live()).sheets[0].rows.length,duty.rows.length);
 await run('window.confirm=()=>true;document.getElementById("cleanRows").click();true');
 assert.deepEqual((await live()).sheets[0].rows,[duty.rows[0],duty.rows.at(-1)]);
 // 기존 백업을 복원한 뒤에도 예시가 되살아나지 않습니다.
 await run('const b=document.getElementById("bin");b.value=localStorage.getItem("work-dash-v2");document.getElementById("brestore").click();true');
 await run('document.getElementById("brok").click();true');
 assert.deepEqual((await live()).events,cleaned.events);
 const pending=structuredClone(before);pending.sheets[0].pending=true;
 await set(pending);assert.equal(await live(),null);
 const unknown=structuredClone(before);unknown.spends=[];unknown.folders=[];unknown.trainings=[];unknown.events=unknown.events.filter(e=>e.from!=='작년 기록');
 // 예시인지 가릴 수 없어 그대로 여는 자료에서도, 가상 이름이 든 예시 참여 조사와 딸린 일정만은 지우고 따로 적어 둔다.
 await set(unknown);assert.equal(await live(),null);
 const opened=await read(),tied=unknown.events.filter(e=>e.poll).length;
 assert.ok(unknown.polls.length>0&&tied>0);assert.equal(opened.polls.length,0);
 assert.equal(opened.events.length,unknown.events.length-tied);
 const kept=await run('JSON.parse(localStorage.getItem("work-dash-removed-examples"))');
 assert.equal(kept[0].polls.length,unknown.polls.length);assert.equal(kept[0].events.length,tied);
 // 저장소가 가득 차도 기존 공간을 그대로 엽니다. 이 창은 메모리 전용 파티션입니다.
 await set(before,`let pad='';for(let n=1024*1024;n>=32;n=Math.floor(n/2)){
  try{while(true){const s=pad+'a'.repeat(n);localStorage.setItem('quota',s);pad=s}}catch{}
 }`);
 assert.equal(await live(),null);assert.equal(await run('localStorage.getItem("work-dash-space-v1")'),null);
 assert.deepEqual((await read()).events,before.events);
 await run('localStorage.removeItem("quota");true');
 mode='school';await load();
 assert.deepEqual((await live()).events,cleaned.events);
 assert.equal(await run('document.getElementById("reset").hidden'),true);
 assert.equal(await run('document.querySelector("#exsel").options.length'),1);
 assert.ok((await live()).sheets.every(s=>s.rows.length===1));
 console.log('PASS installed / auto separation / mixed rows / existing spaces / restore / pending / ambiguous / quota / school');w.destroy();app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});
