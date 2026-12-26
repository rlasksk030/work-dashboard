'use strict';
// 교사 화면과 저장소를 각각 새로 열어 복원 실패와 입력 보존까지 검증합니다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('repair',async({width,js,c,load,wait,until,value,click,goto,shot,data,seen,today})=>{
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const seed=async obj=>{
  await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(obj))+');true');
  await load();await wait(380);
 };
 const key=async keyCode=>{
  c.sendInputEvent({type:'keyDown',keyCode});c.sendInputEvent({type:'keyUp',keyCode});await wait(160);
 };
 const focus=q=>js('document.querySelector('+JSON.stringify(q)+').focus();true');
 const block=()=>js('window.oldWrite=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException("test","QuotaExceededError")};true');
 const unblock=()=>js('Storage.prototype.setItem=window.oldWrite;true');
 const date=d=>{const x=new Date();x.setDate(x.getDate()+d);return x.toLocaleDateString('sv-SE')};
 const pc=async()=>{if(width<700){await click('[data-pcview]');await wait(160)}};
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(330);
 const base=await state()||{sheets:[],ui:{emptyStart:1,pq:1,nb1:1,bud2:1,sidelinks:1}},year=new Date().getFullYear()-(new Date().getMonth()<2?1:0);
 base.events=[0,-14,-15].map((d,i)=>({id:'event'+i,date:date(d),cal:'me',kind:'마감',title:'제출자료'+i,done:false}));
 data.events=[{id:'meeting',title:'공동협의안',event_date:today,place:'다목적실',revision:1,author_id:data.people[1].id}];
 await seed(base);
 for(const n of [0,1,2])assert.ok(await js('!!document.querySelector("[data-done=event'+n+']")'));
 if(width<700)await click('[data-mfind]');
 await value(width<700?'#mq':'#gsearch','공동협의안');
 await until('document.querySelector("'+(width<700?'#mqres':'#sres')+'").textContent.includes("공동협의안")');
 if(width>=700)await click('#sclose');
 const add=width<700?'[data-mnew]':'#newbtn',outside=width<700?'#mapp .mback2':'#qadd .mback2';
 await click(add);await value('#mft','회의 준비');await value('#mfdate',date(8));
 await click(outside);await click(add);
 assert.deepEqual(await js('[document.querySelector("#mft").value,document.querySelector("#mfdate").value]'),['회의 준비',date(8)]);
 await js('window.confirm=()=>true;true');await click('[data-discard-quick]');await click(outside);await click(add);
 assert.equal(await js('document.querySelector("#mft").value'),'');await click(outside);
 if(width===1366){
  await block();
  await js('Array.from(document.querySelectorAll("[data-done=event0]")).find(e=>e.offsetWidth).click();true');
  await wait(120);await unblock();
  assert.equal((await state()).events[0].done,false);
  assert.ok(await js('document.body.innerText.includes("저장 실패 · 다시 시도")'));
  assert.ok(await js('Array.from(document.querySelectorAll("[data-done=event0]")).every(e=>!e.checked)'));
  await load();await wait(350);
  assert.ok(await js('!document.querySelector("[data-done=event0]").checked'));
 }
 await pc();await goto('data-sheet');await until('!!document.querySelector("[data-original]")');
 await click('[data-leaf]:has([data-original]) [data-star]');await click('[data-scope=stars]');
 await focus('#bookTree [data-star]');await click('#bookTree [data-star]');
 assert.equal(await js('document.activeElement.dataset.scope'),'stars');
 await click('#bookNew');await value('#bookDest','자료정리/연수');await click('#sheetAccept');await wait(240);
 // 느린 검사용 PC(Windows)에서는 새 폴더로 초점이 옮겨 가는 데 더 걸린다. 옮겨 갈 때까지 기다린 뒤 본다.
 await until('document.activeElement.closest("[data-folder]")?.dataset.folder==="자료정리/연수"').catch(()=>{});
 assert.equal(await js('document.activeElement.closest("[data-folder]")?.dataset.folder'),'자료정리/연수',
  await js('JSON.stringify([document.activeElement.tagName,document.activeElement.id,document.activeElement.className,[...document.querySelectorAll("[data-folder]")].map(e=>e.dataset.folder).slice(0,8),innerWidth])'));
 if(width===1366)data.extraFiles=Array.from({length:12},(_,i)=>({id:'unavailableFile'+i,name:'테스트 파일 '+i,team:true}));
 await click('[data-scope=team]');await until('!!document.querySelector("[data-common-doc]")');
 await value('#bookFind','공유 양식');
 await until('document.querySelector("#bookTree").textContent.includes("공유 양식")');
 assert.ok(!await js('document.querySelector("#bookTree").textContent.includes("개인 서식")'));
 await click('[data-scope=all]');await focus('#bookFind');await value('#bookFind','워크숍');
 await js('document.querySelector("#bookFind").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",isComposing:true}));true');
 assert.deepEqual(seen,[]);await key('Enter');assert.deepEqual(seen,[7]);
 const fixture=structuredClone(base);
 fixture.events=[{id:'prior',date:(year-1)+'-12-10',cal:'me',kind:'마감',title:'이전 업무',done:false}];
 fixture.sheets.push({id:'only',name:'빈 양식',own:true,live:false,owner:'나',rows:[['업무명'],['본문']]});
 await seed(fixture);await pc();await goto('more');
 await js('(()=>{const f=document.querySelector("#fontScale");f.value="120";f.dispatchEvent(new Event("change",{bubbles:true}))})()');
 await click('#yearPanel summary');await wait(130);
 assert.match(await js('document.querySelector("#yearTasks").textContent'),/학년도 미지정/);
 await click('#yearTasks input[type=checkbox]');await value('#yearTasks input[type=date]',year+'-04-13');
 await click('#yearPanel summary');await wait(90);await click('#yearPanel summary');await wait(120);
 assert.deepEqual(await js('[document.querySelector("#yearTasks [type=checkbox]").checked,document.querySelector("#yearTasks [type=date]").value]'),[true,year+'-04-13']);
 await shot('yearDraft','#yearPanel');
 await goto('set-backup');
 assert.ok(await js('document.querySelector("#bin").labels.length>0'));
 await focus('#bcopy');await key('Tab');assert.equal(await js('document.activeElement.id'),'bchoose');
 await shot('backup','[data-p=backup]');
 const preview=async data=>{
  await value('#bin',JSON.stringify(data));await click('#brestore');
  return js('!!document.querySelector("#brok")');
 };
 assert.equal(await preview({events:{},sheets:[]}),false);
 assert.equal(await preview({...fixture,sheets:[{id:1,name:'잘못된 표',rows:[null]}]}),false);
 assert.equal((await state()).events[0].id,'prior');
 assert.equal(await preview(base),true);await block();await click('#brok');await unblock();
 assert.equal((await state()).events[0].id,'prior');
 await seed(fixture);await pc();await goto('set-backup');
 assert.equal(await preview({'work-dash-v2':JSON.stringify(base)}),true);await click('#brok');
 assert.equal((await state()).events[0].id,'event0');
 assert.equal(await preview(fixture),true);await click('#brok');
 assert.equal((await state()).events[0].id,'prior');
 // 백업에는 어느 계정·업무 공간에서 만들었는지 짧은 표시가 들어간다(주소 자체는 넣지 않는다). 다른 곳의 백업이면 바꾸기 전에 알린다.
 const mine=JSON.parse(await js('backupJSON()'));
 assert.match(mine.backupOf,/^[0-9a-z]{1,8}$/);assert.ok(!JSON.stringify(mine).includes('@'),'백업에 계정 주소를 넣지 않는다');
 const warned=()=>js('document.querySelector("#bmsg").textContent.includes("다른 계정이나 다른 업무 공간에서 만든 백업")');
 assert.equal(await preview(mine),true);assert.equal(await warned(),false,'같은 공간의 백업');
 assert.equal(await preview(fixture),true);assert.equal(await warned(),false,'표시가 없는 예전 백업은 알 수 없다');
 assert.equal(await preview({...mine,backupOf:'other1'}),true);assert.equal(await warned(),true,'다른 공간의 백업');
 // 같은 계정이라도 다른 학교에서 만든 백업이면 따로 알린다. 학교를 견주는 값은 자료에 남기지 않는다.
 const elsewhere=()=>js('document.querySelector("#bmsg").textContent.includes("다른 학교에서 만든 백업")');
 assert.equal(mine.backupAt,'aaaa1111');
 assert.equal(await preview(mine),true);assert.equal(await elsewhere(),false,'같은 학교의 백업');
 assert.equal(await preview(fixture),true);assert.equal(await elsewhere(),false,'학교 표시가 없는 예전 백업은 알 수 없다');
 assert.equal(await preview({...mine,backupAt:'bbbb2222'}),true);assert.equal(await elsewhere(),true,'다른 학교의 백업');
 // 학교 표시가 없는 예전 백업은 어느 학교 것인지 알 수 없다고 알린다.
 const unknown=()=>js('document.querySelector("#bmsg").textContent.includes("어느 학교에서 만든 백업인지 적혀 있지 않아요")');
 assert.equal(await preview(fixture),true);assert.equal(await unknown(),true,'학교 표시가 없는 백업');
 assert.equal(await preview(mine),true);assert.equal(await unknown(),false,'학교 표시가 있는 백업');
 // 공유하기로 정한 말과 설정은 그 선생님의 결정이라, 다른 계정·학교의 백업에서는 가져오지 않는다(WD-067). 같은 계정이면 그대로 온다.
 const ruled={...mine,ui:{...mine.ui,notName:['가상말'],weekAuto:1}},rules=()=>js('document.querySelector("#bmsg").textContent.includes("가져오지 않아요")');
 assert.equal(await preview(ruled),true);assert.equal(await rules(),false);await click('#brok');assert.deepEqual([(await state()).ui.notName,(await state()).ui.weekAuto],[['가상말'],1]);
 assert.equal(await preview({...ruled,backupOf:'other1'}),true);assert.equal(await rules(),true);await click('#brok');assert.deepEqual([(await state()).ui.notName?.length||0,(await state()).ui.weekAuto||0],[0,0]);
 assert.equal(await preview({...ruled,backupAt:'bbbb2222'}),true);assert.equal(await rules(),true);
 await click('#brok');
 const swapped=await state();assert.ok(!swapped.ui.notName?.length&&!swapped.ui.weekAuto);assert.equal(Object.hasOwn(swapped,'backupAt'),false,'학교 표시는 자료에 남기지 않는다');
 assert.equal(swapped.events[0].id,mine.events[0].id);assert.equal(Object.hasOwn(swapped,'backupOf'),false,'표시는 자료에 남기지 않는다');
 // 내용이 하나도 없는 백업은 바꾸기 전에 따로 알리고, 잘못 바꿨으면 바로 되돌릴 수 있다.
 assert.equal(await preview({...mine,events:[],checklists:[],sheets:[],memos:[]}),true);
 assert.ok(await js('document.querySelector("#bmsg").textContent.includes("하나도 없어요")'),await js('document.querySelector("#bmsg").textContent'));
 await click('#brok');
 assert.equal((await state()).events.length,0);
 assert.ok(await js('!!document.querySelector("#brundo")'),'되돌리기 단추');
 await click('#brundo');
 assert.equal((await state()).events[0].id,mine.events[0].id,'바꾸기 전 자료로 되돌린다');
 assert.equal(await preview(mine),true);
 assert.ok(!(await js('document.querySelector("#bmsg").textContent.includes("하나도 없어요")')),'내용이 있는 백업에는 알리지 않는다');
 await click('#brno');
 if(width===1366){
  const pending=structuredClone(fixture);
  pending.sheets.push({id:'wait',name:'저장 대기',owner:'나',gsId:'personalSheet1234',gsBase:{tab:0},pending:true,cuts:[],rows:[['제목'],['내용']]});
  await seed(pending);await goto('set-backup');assert.equal(await preview(base),false);
  await goto('more');await click('#wipeme');await click('#wipeme');
  assert.ok((await state()).sheets.some(s=>s.pending));
  await seed(fixture);await js('localStorage.setItem("work-dash-live-v1",'+JSON.stringify(JSON.stringify(pending))+');true');
  await goto('more');await click('#wipeme');await click('#wipeme');
  assert.ok(await js('JSON.parse(localStorage.getItem("work-dash-live-v1")).sheets.some(s=>s.pending)'));
  assert.equal((await state()).events[0].id,'prior');
 }
 console.log('PASS repair',width,'마감·저장 실패·검색·초안·이월·백업 보호·키보드');
});
