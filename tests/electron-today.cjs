const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const p=fs.mkdtempSync(path.join(os.tmpdir(),'wd-today-'));
app.setPath('userData',p);app.setPath('sessionData',p);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
ipcMain.on('school:state',e=>e.returnValue={mode:'local'});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:app.getVersion()}));
const out=process.env.WD_SHOTS||path.join(p,'shots');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const assert=require('node:assert/strict');
app.on('window-all-closed',()=>{});
async function exercise(width){
 const phone=width<=700,root=phone?'#mapp ':'#homeX ';
 const w=new BrowserWindow({width,height:width>1700?980:855,enableLargerThanScreen:true,show:false,useContentSize:true,
  webPreferences:{partition:'planner-'+width,sandbox:true,contextIsolation:true,preload:path.resolve('app/preload.cjs')}});
 const js=code=>w.webContents.executeJavaScript(code);
 const click=selector=>js('document.querySelector('+JSON.stringify(selector)+').click();true');
 const plan=selector=>click(root+selector);
 const setFont=n=>js('document.getElementById("fontScale").value="'+n+'";document.getElementById("fontScale").dispatchEvent(new Event("change"));true');
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2")).ui');
 const date=()=>js('document.querySelector("'+root+'[data-planday][aria-pressed=true]").dataset.planday');
 const load=async()=>{await w.loadFile(path.resolve('app/index.html'));await wait(150)};
 const shot=async tag=>{
  await wait(160);
  const img=await w.webContents.capturePage();
  fs.writeFileSync(path.join(out,width+'-'+tag+'.png'),img.resize({width}).toPNG());
  const issues=await js('('+function(){
   const b=e=>e.getBoundingClientRect(),bad=[],vw=document.documentElement.clientWidth;
   const nodes=[...document.querySelectorAll('.plan-head button,.plan-grid button,.planner .ev2,.hbar button,.hbar input,.hbar time,.hbar .brand,.plan-head h2,.plan-range strong,.plan-head .tog button,.mtop button,.mvsel button')].filter(e=>e.offsetWidth);
   for(const [i,a] of nodes.entries()){
    const r=b(a);
    // 알림 수는 단추의 오른쪽 위에 걸쳐 있다. 단추와 숫자 모두 화면 안에 있어야 한다.
    const badge=a.id==='bell'&&b(document.getElementById('belln'));
    if(r.x< -1||r.right>vw+1||(badge?badge.top<0||badge.right>vw:a.scrollWidth>a.clientWidth+2||a.scrollHeight>a.clientHeight+2))bad.push('넘침 '+(a.id||a.className)+' '+a.textContent.slice(0,8));
    for(const other of nodes.slice(i+1)){
     const z=b(other);
     if(Math.min(r.right,z.right)-Math.max(r.x,z.x)>2&&Math.min(r.bottom,z.bottom)-Math.max(r.y,z.y)>2)bad.push('겹침 '+a.textContent.slice(0,8));
    }
   }
   if(document.documentElement.scrollWidth>vw+1)bad.push('문서 너비');
   if(vw>=900){
    const box=q=>b(document.querySelector(q));
    if(Math.abs(box('#bell').right-box('#homeX').right)>1)bad.push('오른쪽 기준선');
    if(!document.body.classList.contains('sideoff')&&Math.abs(box('#deskClock').x-box('#homeX').x)>1)bad.push('왼쪽 기준선');
   }
   return bad;
  }.toString()+')()');
  assert.deepEqual(issues,[],width+' '+tag+': '+issues.join(','));
 };
 await load();
 assert.equal(await js('window.innerWidth'),width);
 assert.equal(await js('document.querySelectorAll("'+root+'[data-planday]").length'),7);
 const today=await date();
 await shot('week');
 await plan('[data-planview=month]');
 await shot('month');
 await plan('[data-planstep="1"]');
 assert.notEqual(await date(),today);
 await plan('[data-planday]:not(.outside)');
 const selected=await date();
 await plan('[data-planview=week]');
 assert.equal(await date(),selected);
 await click(phone?'[data-mnew]':'#newbtn');
 assert.equal(await js('document.getElementById("mfdate").value||document.querySelector("[name=mfd]:checked").value'),selected);
 await js('document.getElementById("mft").value="합성 일정 확인";document.getElementById("mform").requestSubmit();true');
 await wait(150);
 assert.equal(await date(),selected);
 const added=await js('(()=>{const e=[...document.querySelectorAll("'+root+'.event-lines[data-personal] .event-name")].find(n=>n.textContent==="합성 일정 확인"&&n.offsetWidth);return e&&getComputedStyle(e).color})()');
 assert.equal(added,'rgb(52, 86, 121)');
 await plan('[data-planstep="0"]');
 assert.equal(await date(),today);
 if(!phone){
  assert.match(await js('document.getElementById("deskTime").textContent'),/^\d\d:\d\d$/);
  await js('document.getElementById("drop").value="임시 입력";document.getElementById("memoin").value="메모 초안";true');
  await plan('[data-planview=month]');
  await plan('[data-htog=hs]');
  assert.equal(await js('document.getElementById("drop").value+document.getElementById("memoin").value'),'임시 입력메모 초안');
  await plan('[data-htog=hs]');
  await js('document.getElementById("drop").value="";document.getElementById("memoin").value="";true');
  await click('#sideSwitch');
  assert.equal(await js('document.getElementById("side").offsetWidth'),0);
  await shot('folded');
  const handle=await js('[...document.querySelectorAll("[data-split]")].find(n=>n.offsetWidth)?.dataset.split');
  assert.ok(handle);
  const q='[data-split='+handle+']';
  const old=await js('document.querySelector("'+q+'").getAttribute("aria-valuenow")');
  await js('document.querySelector("'+q+'").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));true');
  const afterKey=(await state()).planWidths[handle];
  assert.notEqual(afterKey,Number(old));
  const [x,y]=await js('(()=>{const r=document.querySelector("'+q+'").getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+70)]})()');
  for(const [type,dx] of [['mouseMove',0],['mouseDown',0],['mouseMove',-24],['mouseMove',-48],['mouseUp',-48]]){
   w.webContents.sendInputEvent({type,button:'left',x:x+dx,y,clickCount:1,modifiers:type==='mouseMove'&&dx?['leftButtonDown']:[]});await wait(80);
  }
  const changed=(await state()).planWidths[handle];
  assert.ok(Math.abs(changed-afterKey)>=1,JSON.stringify({width,handle,old,afterKey,changed,x,y,at:await js('document.elementFromPoint('+x+','+y+').outerHTML.slice(0,80)')}));
  await load();
  assert.equal(await js('document.querySelector("'+q+'").getAttribute("aria-valuenow")'),String(changed));
  assert.equal(await js('document.getElementById("side").offsetWidth'),0);
  await click('#sideSwitch');
  await js('const field=document.getElementById("gsearch");field.value="업무";field.dispatchEvent(new Event("input"));true');
  assert.ok(await js('document.getElementById("sres").getBoundingClientRect().top<document.getElementById("homeX").getBoundingClientRect().top'));
  await click('#sclose');
 }else await plan('[data-planview=month]');
 for(const size of [90,110,120]){
  await setFont(size);assert.equal(await js('parseFloat(getComputedStyle(document.documentElement).fontSize).toFixed(1)'),(16*size/100).toFixed(1));
 }
 await load();
 assert.equal((await state()).fontScale,'120');
 assert.equal((await state()).planMode,'month');
 await shot('large');
 await plan('[data-planview=week]');
 await shot('large-week');
 if(!phone){
  await setFont(100);
  for(const mode of ['B','C','P']){
   await js('var constPref=document.getElementById("homesel");constPref.value="'+mode+'";constPref.dispatchEvent(new Event("change"));true');
   assert.ok(await js('!!document.querySelector("#homeX .'+(mode==='P'?'planner':'h'+mode)+' #drop")'));
  }
 }
 w.destroy();console.log('PASS',width,'주간·월간, 날짜 이동, 글씨와 설정 복원',phone?'폰':'시계, 검색, 메뉴, 칸 조절, 입력 보존');
}
app.whenReady().then(async()=>{for(const width of [1920,2560,1366,900,390,320])await exercise(width);app.exit(0)}).catch(e=>{console.error(e);app.exit(1)});
