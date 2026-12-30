'use strict';
// 줄마다 되풀이되는 고치기·지우기 단추는 표 위의 단추 하나를 눌렀을 때만 보인다. 합성 자료만 쓰는 격리된 시험이고 외부 연결은 막는다.
const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','dash:read-budget','school:docs','school:setup','sheet:embed','dash:read-capture','dash:read-note','dash:snip']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const p=fs.mkdtempSync(path.join(os.tmpdir(),'wd-rowmenu-'));
app.setPath('userData',p);app.setPath('sessionData',p);
const out=process.env.WD_SHOTS||path.join(p,'shots');fs.mkdirSync(out,{recursive:true});
const errors=[];
app.on('window-all-closed',()=>{});
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
ipcMain.handle('school:notify',()=>true);
ipcMain.on('school:state',e=>e.returnValue={mode:'school',email:'staff@school.example',role:'admin',windows:true});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:app.getVersion()}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:roles',()=>({members:[{email:'staff@school.example',role:'admin'}]}));
ipcMain.handle('school:lock',()=>({items:[{id:'k1',name:'가상 누리집',kind:'아이디'}],log:[]}));
ipcMain.handle('school:sheets',(_,op)=>{assert.equal(op,'status');return {enabled:false}});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function test(width){
 const w=new BrowserWindow({width,height:850,show:false,useContentSize:true,enableLargerThanScreen:true,
  webPreferences:{partition:'rowmenu-'+width,sandbox:true,contextIsolation:true,preload:path.resolve('app/preload.cjs')}});
 w.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message.slice(0,180))});
 const js=s=>w.webContents.executeJavaScript(s);
 const click=s=>js('document.querySelector('+JSON.stringify(s)+').click();true');
 const load=async()=>{await w.loadFile(path.resolve('app/index.html'));await wait(200)};
 const until=async s=>{for(let i=0;i<120;i++){if(await js(s))return;await wait(80)}throw Error(s+' '+errors)};
 const state=()=>js("JSON.parse(localStorage.getItem(localStorage.getItem('work-dash-space-v1')==='live'?'work-dash-live-v1':'work-dash-v2'))");
 const go=async view=>{await js('location.hash='+JSON.stringify(view));await wait(250)};
 const shown=q=>js('[...document.querySelectorAll('+JSON.stringify(q)+')].filter(x=>x.offsetWidth>0).length');
 const shot=async name=>{await wait(150);fs.writeFileSync(path.join(out,width+'-'+name+'.png'),(await w.webContents.capturePage()).toPNG())};
 await load();await click('#introOK');
 await js("document.getElementById('memoin').value='먼저 쓴 메모';document.getElementById('memof').requestSubmit();true");await wait(120);
 const base=await state();
 base.bud={...(base.bud||{}),items:[{id:'fx-b1',kind:'work',name:'독서교육',b:800000},{id:'fx-b2',kind:'work',name:'체험학습',b:500000}]};
 base.folders=[{id:'fx-f1',name:'가상 폴더',subs:[{id:'fx-f2',name:'안쪽 폴더',subs:[],files:[]}],files:[{name:'안내문.hwp',by:'나',mod:'2027-03-02'},{name:'계획.hwp',by:'나',mod:'2027-03-03'}]}];
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(base))+');true');
 await load();
 if(width<700&&await js('!!document.querySelector("[data-pcview]")')){await click('[data-pcview]');await wait(200)}
 // 1. 예산: 줄마다 있던 ‘금액 고치기·빼기’는 표 위 단추를 눌렀을 때만 보인다.
 await go('data-budget');
 await until('!!document.querySelector("#bview [data-bedit]")');
 assert.equal(await shown('#bview .btree .bact button'),0);
 assert.equal(await shown('#bview [data-fixtoggle=budget]'),1);
 await shot('budget-off');
 await click('#bview [data-fixtoggle=budget]');
 assert.equal(await shown('#bview [data-bedit]'),2);assert.equal(await shown('#bview [data-bdel]'),2);
 assert.equal(await js('document.querySelector("#bview [data-fixtoggle=budget]").textContent'),'다 고쳤어요');
 await shot('budget-on');
 // 고치는 중에 표를 다시 그려도 그대로 켜져 있다.
 await click('#bview [data-bedit]');await until('!!document.querySelector("#bview .brow form")');
 assert.equal(await js('document.querySelector("#bview [data-fixtoggle=budget]").getAttribute("aria-pressed")'),'true');
 await click('#bview [data-fixtoggle=budget]');
 assert.equal(await shown('#bview .btree .bact button'),0);
 // 2. 공유 폴더: 이름 바꾸기·옮기기·지우기도 같은 방식이다. 열기·다운로드는 늘 보인다.
 await go('data-folder');
 await until('!!document.querySelector("#files .file")');
 const rowButtons='#files :is([data-sedit],[data-strash],[data-fren],[data-fdel2],[data-fmv],[data-fxdel])';
 if(await js('!!document.querySelector('+JSON.stringify(rowButtons)+')')){
  assert.equal(await shown(rowButtons),0);
  assert.equal(await shown('[data-fixtoggle=folder]'),1);
  await shot('folder-off');
  await click('[data-fixtoggle=folder]');
  assert.ok(await shown(rowButtons)>0);await shot('folder-on');
  await click('[data-fixtoggle=folder]');assert.equal(await shown(rowButtons),0);
  console.log('FOLDER',width,'checked');
 }else{
  // 고칠 줄이 없으면 단추도 없다.
  assert.equal(await shown('[data-fixtoggle=folder]'),0);console.log('FOLDER',width,'no rows');
 }
 // 3. 잠금 정보(관리자): 보기·복사는 늘 보이고 고치기·지우기만 숨는다.
 await go('info-locks');
 await until('!!document.querySelector("#locks .lock")');
 assert.equal(await shown('#locks [data-lshow]'),1);assert.equal(await shown('#locks [data-lcopy]'),1);
 assert.equal(await shown('#locks :is([data-ledit],[data-ldel2])'),0);
 assert.equal(await shown('[data-fixtoggle=lock]'),1);
 await click('[data-fixtoggle=lock]');
 assert.equal(await shown('#locks :is([data-ledit],[data-ldel2])'),2);await shot('lock-on');
 assert.equal(await js('document.documentElement.scrollWidth<=innerWidth+1'),true);
 assert.deepEqual(errors,[]);
 console.log('PASS',width,'표 위 단추 하나로 줄 단추 보이기·숨기기(예산·공유 폴더·잠금 정보)');w.destroy();
}
app.whenReady().then(async()=>{for(const width of [1366,390])await test(width);app.exit(0)}).catch(e=>{console.error(e,errors);app.exit(1)});
