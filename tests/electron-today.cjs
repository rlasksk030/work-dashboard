const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['school:setup','sheet:embed']);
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
 // PC에서는 ‘화면 구성’을 눌러야 칸 옮기기 손잡이와 너비 조절선이 보이고 움직인다.
 const editOn=()=>js('(()=>{const b=document.getElementById("pedit");if(b&&b.offsetWidth&&b.getAttribute("aria-pressed")!=="true")b.click();return true})()');
 const setFont=n=>js('document.getElementById("fontScale").value="'+n+'";document.getElementById("fontScale").dispatchEvent(new Event("change"));true');
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2")).ui');
 const date=()=>js('document.querySelector("'+root+'[data-planday][aria-pressed=true]").dataset.planday');
 // 이 검사는 로그인 없이 쓰는 화면을 본다. 처음 나오는 로그인 카드에서 ‘로그인 없이 쓰기’를 고른 것으로 둔다.
 const load=async()=>{await w.loadFile(path.resolve('app/index.html'));await wait(150);if(await js('!document.getElementById("loginx").hidden')){await js('document.getElementById("lglocal").click();true');await wait(80)}};
 const shot=async tag=>{
  await wait(160);
  const img=await w.webContents.capturePage();
  fs.writeFileSync(path.join(out,width+'-'+tag+'.png'),img.resize({width}).toPNG());
  const issues=await js('('+function(){
   const b=e=>e.getBoundingClientRect(),bad=[],vw=document.documentElement.clientWidth;
   const nodes=[...document.querySelectorAll('.hgrip,#drop,#memoin,.block-menu button,.plan-head button,.plan-grid button,.planner .ev2,.hbar button,.hbar input,.hbar time,#deskSummary,#deskCount,#deskNext,.hbar .brand,.plan-head h2,.plan-range strong,.plan-head .tog button,.mtop button,.mvsel button')].filter(e=>e.offsetWidth);
   for(const [i,a] of nodes.entries()){
    if(a.matches('[data-planday][aria-pressed=true]')){
     const css=getComputedStyle(a);
     // 고른 날은 바탕으로만 알린다. 줄마다 있는 구분선은 고르지 않은 날과 같아야 한다.
     const plain=document.querySelector('[data-planday][aria-pressed=false]'),line=plain?getComputedStyle(plain).borderBottomWidth:'0px';
     if(css.boxShadow!=='none'||css.borderBottomWidth!==line)bad.push('선택 날짜 하단선 '+css.boxShadow+' / '+css.borderBottomWidth);
     if(css.backgroundColor==='rgba(0, 0, 0, 0)')bad.push('선택 날짜 바탕 없음');
    }
    const r=b(a);
    // 담백 화면에서는 '화면 구성'을 눌렀을 때 손잡이가 보인다. 그 단추가 없는 화면에서는 늘 보여야 한다.
    if(a.matches('#homeX .planner .hgrip')&&Number(getComputedStyle(a).opacity)===0&&!document.getElementById('pedit')?.offsetWidth)bad.push('숨은 이동 손잡이');
    if(a.matches('.plan-range .hgrip')&&r.left<b(document.getElementById('pedit')?.offsetWidth?a.closest('main'):a.closest('.plan-head')).left-1)bad.push('달력 이동 손잡이 왼쪽 넘침');
    // 알림 수는 단추의 오른쪽 위에 걸쳐 있다. 단추와 숫자 모두 화면 안에 있어야 한다.
    const badge=a.id==='bell'&&b(document.getElementById('belln'));
    if(r.x< -1||r.right>vw+1||(badge?badge.top<0||badge.right>vw:a.scrollWidth>a.clientWidth+2||a.scrollHeight>a.clientHeight+2))bad.push('넘침 '+(a.id||a.className)+' '+a.textContent.slice(0,8));
    for(const other of nodes.slice(i+1)){
     if(a.contains(other)||other.contains(a)||!!a.closest('dialog')!==!!other.closest('dialog'))continue;
     const z=b(other);
     if(Math.min(r.right,z.right)-Math.max(r.x,z.x)>2&&Math.min(r.bottom,z.bottom)-Math.max(r.y,z.y)>2)bad.push('겹침 '+a.textContent.slice(0,8));
    }
   }
   if(document.documentElement.scrollWidth>vw+1)bad.push('문서 너비');
   if(vw>=900){
    const box=q=>b(document.querySelector(q));
    if(Math.abs(box('#bell').right-box('#homeX').right)>1)bad.push('오른쪽 기준선');
    // 맨 위 줄의 첫 글자와 본문의 왼쪽이 맞아야 한다. 담백 화면에서는 시계 대신 바로가기가 맨 앞이다.
    const lead=document.getElementById('deskClock').offsetWidth?'#deskClock':'#links>:first-child';
    if(!document.body.classList.contains('sideoff')&&Math.abs(box(lead).x-box('#homeX').x)>1)bad.push('왼쪽 기준선');
   }
   return bad;
  }.toString()+')()');
  assert.deepEqual(issues,[],width+' '+tag+': '+issues.join(','));
 };
 await load();
 // 검사용 PC의 화면(1920)보다 넓은 창은 운영체제가 줄인다. 그때는 창 대신 보이는 크기만 그 너비로 맞춰 같은 배치를 본다.
 if(await js('window.innerWidth')!==width||process.env.WD_EMULATE){
  const size={width,height:await js('window.innerHeight')};
  w.webContents.enableDeviceEmulation({screenPosition:'desktop',screenSize:size,viewSize:size,viewPosition:{x:0,y:0},deviceScaleFactor:0,scale:1});await wait(200)
 }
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
 const added=await js('(()=>{const e=[...document.querySelectorAll("'+root+'.event-lines[data-personal] .event-name")].find(n=>n.textContent==="합성 일정 확인"&&n.offsetWidth);if(!e)return null;const at=e.parentElement.querySelector(".evT"),tag=e.closest("[data-ink]")?.querySelector(".preview-tag");const p=document.createElement("i");p.style.color="var(--pl-mine)";document.body.append(p);const mine=getComputedStyle(p).color;p.remove();return [getComputedStyle(tag||at||e).color,mine]})()');
 // 내 일정은 색으로 구별된다. 담백 화면에서는 '내 업무' 꼬리표가 초록이다.
 assert.ok(added&&['rgb(52, 86, 121)',added[1]].includes(added[0]),String(added));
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
  // 누르기 전: 손잡이가 없고, 조절선은 눌리지도 초점을 받지도 않으며 방향키로도 안 바뀐다.
  assert.deepEqual(await js('[document.body.classList.contains("pl-edit"),[...document.querySelectorAll("#homeX .hgrip")].filter(n=>n.offsetWidth).length,document.querySelector("'+q+'").tabIndex,getComputedStyle(document.querySelector("'+q+'")).pointerEvents]'),[false,0,-1,'none']);
  // 평소에는 손잡이 자리로 비워 두던 왼쪽 여백이 없어, 쪽지 칸·메모 칸이 위아래 칸과 같은 줄에서 시작한다.
  assert.ok(await js('[...document.querySelectorAll("#homeX .grip-edge")].filter(e=>e.offsetWidth).every(e=>e.closest(".planner")&&e.dataset.hk==="paste"||parseFloat(getComputedStyle(e).paddingLeft)<1)'),'칸 왼쪽 여백');
  const idle=await js('document.querySelector("'+q+'").getAttribute("aria-valuenow")');
  await js('document.querySelector("'+q+'").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));true');
  assert.equal(await js('document.querySelector("'+q+'").getAttribute("aria-valuenow")'),idle,'화면 구성 전에는 너비가 바뀌지 않는다');
  // 접힌 칸은 제목 앞에 ▸가 늘 보인다.
  assert.ok(await js('(()=>{const d=document.querySelector("#homeX details.plan-later");if(!d)return true;const c=()=>getComputedStyle(d.querySelector("summary"),"::before").content;const shut=c();d.open=true;const open=c();d.open=false;return shut===\'"▸"\'&&open===\'"▾"\'})()'),'접힌 칸 표시');
  await editOn();
  assert.deepEqual(await js('[document.getElementById("pedit").textContent,[...document.querySelectorAll("#homeX .hgrip")].filter(n=>n.offsetWidth).length>0,document.querySelector("'+q+'").tabIndex,!document.getElementById("peditNote").hidden]'),['구성 마치기',true,0,true]);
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
  assert.equal(await js('document.body.classList.contains("pl-edit")'),false,'다시 켜면 화면 구성은 꺼져 있다');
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
 // 홈 모양에 따라 달력을 바꾸고 칸 배치가 서로 섞이지 않는지 실제 UI에서 확인합니다.
 const modeSet=async mode=>js('(()=>{const sel=document.getElementById("homesel");sel.value="'+mode+'";sel.dispatchEvent(new Event("change"));return true})()');
 const order=()=>js('Array.from(document.querySelectorAll("'+root+'[data-hgrip]"),b=>b.dataset.hgrip)');
 const swap=async (from,to,tag)=>{
  await editOn();
  await plan('[data-hgrip="'+from+'"]');
  if(tag)await shot(tag);
  assert.equal(await js('document.querySelectorAll(".block-menu").length'),1,'이동창은 하나만 연다');
  await click('.block-menu[open] button[data-target="'+to+'"]');
  assert.equal(await js('document.querySelectorAll(".block-menu").length'),0,'고르면 바로 치운다');
  await wait(100);
 };
 await setFont(100);
 for(const mode of phone?['M']:['B','C','P']){
  if(!phone)await modeSet(mode);
  await js('window.scrollTo(0,0);true');
  const small=['P','M'].includes(mode);
  const from=small?'cal':'week',to=small?'tasks':'todo';
  const orig=await order();
  if(!phone){
   assert.equal(await js('document.querySelectorAll("#homeX .hdate,#homeX .hsub").length'),0);
   const count=await js('document.getElementById("deskCount").textContent');
   if(mode==='P')assert.equal(count,'');else assert.match(count,/오늘 챙길 일/);
  }
  assert.ok(orig.includes(from)&&orig.includes(to));
  assert.equal(new Set(orig).size,orig.length);
  await plan('[data-planview=week]');await shot(mode+'-week');
  await plan('[data-planview=month]');
  assert.ok(await js('document.querySelectorAll("'+root+'.months [data-planday]").length>=28'));
  await shot(mode+'-month');
  if(!phone)await js('document.getElementById("drop").value="입력 중";document.getElementById("memoin").value="초안";true');
  await swap(from,to,mode+'-move');
  const changed=orig.map(k=>k===from?to:k===to?from:k);
  assert.deepEqual(await order(),changed);
  if(!phone)assert.equal(await js('document.getElementById("drop").value+document.getElementById("memoin").value'),'입력 중초안');
  await load();
  assert.deepEqual(await order(),changed);
  // 메뉴를 연 사이 홈이 다시 그려져도 고른 대로 옮긴다.
  await editOn();
  for(let i=0;i<2;i++){await plan('[data-hgrip="'+from+'"]');await js('renderHome();true');await click('.block-menu button[data-target="'+to+'"]');await wait(100);assert.deepEqual(await order(),i?changed:orig)}
  assert.equal((await state()).planMode,'month');
  await shot(mode+'-changed');
  await swap(from,to);
  assert.deepEqual(await order(),orig);
  await plan('[data-planview=week]');
  if(small&&[1920,1366,390,320].includes(width)){
   await editOn();await js('window.scrollTo(0,0);true');await wait(120);
   const point=async key=>js('(()=>{const r=document.querySelector('+JSON.stringify(root+'[data-hgrip="'+key+'"]')+').getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()');
   const [x,y]=await point('cal'),[u,v]=await point('day');
   for(const [type,dx,dy] of [['mouseMove',x,y],['mouseDown',x,y],['mouseMove',x+8,y],['mouseMove',u,v],['mouseUp',u,v]]){
    w.webContents.sendInputEvent({type,button:'left',x:dx,y:dy,clickCount:1,modifiers:type==='mouseMove'&&dx!==x?['leftButtonDown']:[]});await wait(60);
   }
   const dragged=orig.map(k=>k==='cal'?'day':k==='day'?'cal':k);
   assert.deepEqual(await order(),dragged,JSON.stringify({width,x,y,u,v,order:await order()}));
   await swap('day','cal');
   await js('window.scrollTo(0,0);true');
   await js('document.querySelector("'+root+'[data-hgrip=cal]").dispatchEvent(new KeyboardEvent("keydown",{key:"'+(width===1920?'ArrowRight':'ArrowDown')+'",bubbles:true}));true');
   const moved=await order();assert.notDeepEqual(moved,orig);
   // 폰은 달력 다음이 챙길 일이다(v0.1.38). 자리를 바꾼 칸과 되돌린다.
   await swap(orig[moved.indexOf('cal')],'cal');
   assert.deepEqual(await order(),orig);
  }
 }
 console.log('BLOCKS',width,'주간·월간 전환, 위치, 초안과 재시작 복원');
 if(width===1366){
  // 예시 자료 전체를 내보낸 뒤 직접 복원 화면에서 확인합니다. 운영 클립보드는 건드리지 않습니다.
  await js('Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.testBackup=text}}});true');
  await click('#bcopy');
  const excluded=await js('["locks","lockLog","accounts","signups"].every(k=>!(k in JSON.parse(window.testBackup)))');
  assert.ok(excluded);
  await js('document.querySelector("#bin").value=window.testBackup;true');await click('#brestore');
  assert.ok(await js('!!document.querySelector("#brok")'),await js('document.querySelector("#bmsg").textContent'));
  await click('#brno');
 }
 // 실제 화면에서 제목, 요약, 개인 표식과 범례를 대조합니다.
 if([1920,1366,390,320].includes(width)){
  await js('('+function(){
   const dates=Array.from(document.querySelectorAll((innerWidth<=700?'#mapp ':'#homeX ')+'[data-planday]'),d=>d.dataset.planday);
   const s=JSON.parse(localStorage.getItem('work-dash-v2'));
   const rows=[
    ['학교 공동 교육과정 협의','업무','나래','school'],
    ['교육지원청 업무 협의','출장','나래','school'],
    ['계획서 검토','업무','나','school'],
    ['현장 연수','출장','나','school'],
    ['교육지원청 출장: 담당자 연수',null,'','me'],
    ['출장 신청서 정리',null,'','me']
   ];
   // 오늘 일정이 ‘지난 일정’(회색)으로 바뀌면 구분색을 볼 수 없으므로, 하루 중 언제 돌려도 지나지 않은 시각을 쓴다.
   s.events=rows.map(([title,sec,owner,cal],i)=>({id:'example-'+i,date:dates[i],time:'23:59',kind:'일정',title,sec,owner,cal}));
   s.repeats=[];s.ui.fontScale='100';s.ui.design='P';s.ui.planMode='week';
   localStorage.setItem('work-dash-v2',JSON.stringify(s));
  }.toString()+')()');
  await load();
  // 담백 화면은 구분색을 둘만 쓴다: 내 업무 초록, 내 출장 보라. 나머지는 회색 글씨이고 색 띠나 색 상자는 없다.
  const plain=await js('getComputedStyle(document.documentElement).getPropertyValue("--pl-mine")?["--pl-sub","--pl-sub","--pl-mine","--pl-trip"].map(v=>{const p=document.createElement("i");p.style.color="var("+v+")";document.body.append(p);const c=getComputedStyle(p).color;p.remove();return c}):null');
  const inks=plain||['rgb(86, 109, 132)','rgb(101, 90, 115)','rgb(52, 86, 121)','rgb(81, 67, 100)'];
  const labels=['교육활동','출장','내 업무','내 출장'];
  const days=await js('Array.from(document.querySelectorAll("'+root+'[data-planday]"),d=>d.dataset.planday)');
  for(const [i,index] of [0,1,2,3,3,2].entries()){
   await plan('[data-planday="'+days[i]+'"]');
   const row=await js('('+function(){
    const host=document.querySelector(innerWidth<=700?'#mapp':'#homeX');
    const preview=host.querySelector('[data-planday][aria-pressed=true] .plan-preview');
    const line=host.querySelector('.plan-agenda .event-lines,.mev .event-lines');
    const tag=preview.querySelector('.preview-tag'),own=line.querySelector('.personal-note');
    const css=n=>getComputedStyle(n);
    // PC 오늘 화면은 구분색을 시간 글자에 두고 이름은 먹색이다(v0.1.38).
    return {c:css(line.querySelector('.evT')||line.querySelector('.event-name')).color,name:own?.textContent||'',marked:!!own&&css(own).backgroundImage.includes('gradient'),
     pc:css(preview).color,tagc:css(tag).color,tag:tag.textContent,mark:css(tag).backgroundImage.includes('gradient'),
     row:css(preview).backgroundImage,filter:host.querySelector('[data-htog=hm]')&&css(host.querySelector('[data-htog=hm]')).color};
   }.toString()+')()');
   assert.equal(row.c,inks[index],'시각 글자 색 '+index);assert.equal(row.name,index>=2?labels[index]:'');assert.equal(row.marked,!plain&&index>=2);
   if(!phone)assert.equal(row.filter,inks[2]);
   if(width===1920){
    assert.equal(plain?row.tagc:row.pc,inks[index],'꼬리표 색 '+index);assert.equal(row.tag,labels[index]);assert.equal(row.mark,!plain&&index>=2);assert.equal(row.row,'none');
   }
   if(i===3)await shot('inks');
  }
  if(phone){
   await click('#mapp [data-mtab=sched]');await click('#mapp [data-mv=month]');
   assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'));
   const legend=await js('Array.from(document.querySelectorAll("#mapp .mleg span"),e=>[e.innerText.trim(),getComputedStyle(e.querySelector("i")).backgroundColor])');
   for(const [name,ink] of legend)assert.equal(ink,inks[labels.indexOf(name)]);
   assert.ok(legend.length>0);
   await shot('legend');
  }
  console.log('INK',width,'교육활동, 출장, 내 업무, 내 출장, 구분 없는 옛 출장, 출장 신청서');
 }
 // 남은 시간이 있는 일정도 일반 일정과 같은 열에 놓이고 목록 안에서 끝나야 한다.
 if(!phone){
  await js('('+function(day){
   const key='work-dash-v2',s=JSON.parse(localStorage.getItem(key));
   s.events=['23:59',''].map((time,i)=>({id:'align-'+i,date:day,time,kind:'일정',title:'일정 정렬 확인',place:'회의실',sec:'업무',owner:'나래',cal:'school'}));
   s.repeats=[];s.ui.design='P';s.ui.planMode='week';
   localStorage.setItem(key,JSON.stringify(s));
  }.toString()+')('+JSON.stringify(today)+')');
  await load();
  await plan('[data-planstep="0"]');
  for(const scale of [100,120]){
   await setFont(scale);await wait(160);
   const layout=await js('('+function(){
    const list=document.querySelector('#homeX .plan-events');
    const box=e=>e.getBoundingClientRect();
    const frame=box(list);
    const next=list.querySelector('.nextEvent'),normal=list.querySelector('[data-eid="align-1"]');
    const gap=sel=>box(next.querySelector(sel)).left-box(normal.querySelector(sel)).left;
    const timer=box(next.querySelector('.nextIn'));
    return {left:box(next).left-frame.left,right:frame.right-box(next).right,
     time:gap('.evT'),title:gap('.event-name'),info:gap('.event-info'),timer:frame.right-timer.right};
   }.toString()+')()');
   console.log('AGENDA',width,scale,JSON.stringify(layout));
   assert.ok(layout.left>=-1&&layout.right>=-1&&layout.timer>=-1,'다음 일정이 칸 밖으로 나감');
   for(const col of ['time','title','info'])assert.ok(Math.abs(layout[col])<=1,'다음 일정의 열 어긋남 '+col);
  }
 }
 w.destroy();console.log('PASS',width,'주간·월간, 날짜 이동, 글씨와 설정 복원',phone?'폰':'시계, 검색, 메뉴, 칸 조절, 입력 보존');
}
app.whenReady().then(async()=>{for(const width of (process.env.WD_WIDTHS||'1366,900,390,320,1920,2560').split(',').map(Number))await exercise(width);app.exit(0)}).catch(e=>{console.error(e);app.exit(1)});
