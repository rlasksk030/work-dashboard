'use strict';
// 학교 서버에 연결하지 않는 교사용 점검. 화면 단추의 이벤트 처리와 재저장을 확인합니다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('calendar',async({width,js,load,wait,until,value,click,goto,today,shot})=>{
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const field=q=>js('document.querySelector('+JSON.stringify(q)+').value');
 const visible=q=>js('!!document.querySelector('+JSON.stringify(q)+')?.offsetWidth');
 const failures=[];
 // ONLY=33 처럼 주면 그 번호로 시작하는 항목만 돈다(고치는 동안 쓰는 것).
 async function check(name,fn){
  if(process.env.ONLY&&!process.env.ONLY.split(',').includes(name.split(' ')[0]))return;
  try{await fn();console.log('PASS',width,name)}
  catch(e){failures.push(name);console.log('FAIL',width,name,String(e.message).replace(/\s+/g,' ').slice(0,300))}
 }
 const block=()=>js('window.writer=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw new DOMException("test","QuotaExceededError")};true');
 const resume=()=>js('Storage.prototype.setItem=window.writer;true');
 const start=async()=>{
  await load();await wait(220);
  if(width<700&&await visible('[data-pcview]')){await click('[data-pcview]');await wait(160)}
  await js('window.confirm=()=>true;true');
 };
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(250);
 if(width<700){await click('[data-pcview]');await wait(160)}
 const event={cal:'school',kind:'일정',date:today,owner:'나',time:'14:30',ttxt:'14:30~16:00',sec:'업무',done:false,title:'회의',id:'case1'};
 const seed=async(events=[event])=>{
  const data={events,ui:{emptyStart:1},sheets:[{id:'duty',name:'업무분장표',rows:[['이름','직위','부서','담당 업무','장소'],['나','교사','연구','자료 검토','교무실']]}]};
  await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(data))+');true');
  await start();await goto('sched-cal');
  await js('document.querySelector("#today").click();true');
  if(!await visible('#dayview [data-eid="case1"]')){
   await js('document.querySelector("[data-d=\\"'+today+'\\"]")?.click();true');
  }
 };
 const open=async()=>{
  await click('#dayview [data-eid="case1"]');
  assert.ok(await visible('#evd'));
  assert.ok(await js('document.querySelector("#evdb details:has(#edgo)").open'));
 };
 const persist=async()=>{
  await value('#memoin','확인용 메모');
  await js('document.getElementById("memof").requestSubmit();true');
  const data=await state();assert.ok(data.memos.length);return data.events;
 };
 await check('01 상세에서 시작 시각만 바꿔도 종료 시각 유지',async()=>{
  await seed();await open();await value('#edt','15:00');await shot('edit-range','#evdb details:has(#edgo)');await click('#edgo');
  const e=(await state()).events[0];assert.equal(e.time,'15:00');assert.equal(e.ttxt,'15:00~16:00');
  assert.ok(await js('document.querySelector("#evdb .dfacts").innerText.includes("15:00~16:00")'));
 });
 await check('02 종료보다 늦은 시작 시각 차단',async()=>{
  await seed();await open();await value('#edt','17:00');await click('#edgo');
  assert.equal((await state()).events[0].time,'14:30');assert.equal(await field('#edt'),'17:00');
 });
 await check('03 날짜를 지우고 제목을 고쳐도 유효하지 않은 변경은 저장하지 않음',async()=>{
  await seed();await open();await value('#edti','미확정 협의');await value('#edd','');await click('#edgo');
  assert.equal((await persist())[0].title,event.title);
 });
 await check('04 수정 저장 실패 뒤 원본 유지와 입력 재시도',async()=>{
  await seed();await open();await value('#edti','수정 중');await block();await click('#edgo');await resume();
  assert.equal((await persist())[0].title,event.title);assert.equal(await field('#edti'),'수정 중');
  await click('#edgo');assert.equal((await state()).events[0].title,'수정 중');
 });
 await check('05 삭제 두 번 확인과 저장 실패 복구',async()=>{
  await seed();await open();await click('#evdelx');assert.equal((await state()).events.length,1);
  await block();await click('#evdelx');await resume();assert.equal((await persist()).length,1);
  assert.ok(await visible('#evd'));
 });
 await check('06 내 업무 이동 저장 실패 뒤 학교 일정 유지',async()=>{
  await seed();await block();await click('#dayview [data-move="case1"]');await resume();
  assert.equal((await persist())[0].cal,'school');
 });
 await check('07 일정 주석 저장 실패 뒤 미저장 값이 다음 저장에 섞이지 않음',async()=>{
  await seed();await block();await value('#dayview [data-note="case1"]','작성 중');
  await js('document.querySelector("#dayview [data-note]").dispatchEvent(new Event("change",{bubbles:true}));true');
  await resume();assert.ok(!(await persist())[0].note);
 });
 await check('08 시각 지우기 후 달력에서도 이전 시간 제거',async()=>{
  await seed([{...event,ttxt:'14:30'}]);await open();await value('#edt','');await click('#edgo');
  const e=(await state()).events[0];assert.ok(!e.time&&!e.ttxt);
 });
 const past=new Date(today+'T12:00:00');past.setDate(past.getDate()-7);
 const previous=past.toLocaleDateString('sv-SE');
 await check('09 지난주 복사 시 비고 보존과 개인 기록 제외',async()=>{
  await seed([{...event,date:previous,etc:'자료 지참',note:'공유하지 않을 주석',src:'쪽지 내용'}]);
  await goto('sched-week');await click('[data-wkgo="0"]');await click('#wkcopy');
  const copy=(await state()).events.find(e=>e.date===today);
  assert.ok(copy);assert.equal(copy.etc,'자료 지참');assert.ok(!copy.note&&!copy.src);
 });
 const rows='\t월\t화\t수\t목\t금\n구분\t21\t22\t23\t24\t25\n교육활동\t';
 const table=async(text,month='2026-12')=>{
  await goto('sched-week');await click('#wksnow');await value('#wiMonth',month);await value('#wiText',text);
 };
 const stop=async()=>{if(await visible('#sheetCancel'))await click('#sheetCancel')};
 await check('10 같은 시각 다른 표기의 주간업무 중복 방지',async()=>{
  await seed([{...event,date:'2026-12-21',time:'14:30',ttxt:'14:30',owner:'',place:'강당'}]);
  await table(rows+'회의 / 2시 반 / 강당');
  assert.equal(await js('document.querySelectorAll("#wiRows input").length'),0);
 });await stop();
 await check('11 종료가 앞선 시간 범위 자동 선택 차단',async()=>{
  await table(rows+'연수 / 16:00~14:00 / 도서관');
  assert.equal(await js('document.querySelector("#sheetAccept").disabled'),true);
 });await stop();
 await check('12 표 안의 요일과 선택한 달이 다르면 등록 차단',async()=>{
  await table('구분\t21(수)\n출장\t자료 협의 / 3시');
  assert.equal(await js('document.querySelector("#sheetAccept").disabled'),true);
 });await stop();
 await check('13 같은 날 같은 제목이라도 장소가 다르면 선택 가능',async()=>{
  await table(rows+'회의 / 14:30 / 교무실');
  assert.equal(await js('document.querySelectorAll("#wiRows input:not(:checked)").length'),1);
 });await stop();
 await check('14 두 달에 걸친 주에서 선택한 달만 가져오기',async()=>{
  await table('\t월\t화\t수\t목\t금\n구분\t28\t29\t30\t31\t1\n출장\t연말 협의\t\t\t\t신년 협의','2027-01');
  await click('#sheetAccept');
  const a=(await state()).events;assert.ok(a.some(x=>x.date==='2027-01-01'&&x.title==='신년 협의'));
  assert.ok(!a.some(x=>x.title==='연말 협의'));
 });await stop();
 await check('15 직접 만든 업무가 있는 상태에서 일정 열기',async()=>{
  await seed([{...event,cal:'me'}]);await goto('info-works');
  assert.ok(await visible('#wknew'));await value('#wknew [name=n]','운영 지원');await click('#wknew button');
  assert.equal((await state()).works.length,1);
  await goto('sched-cal');await open();assert.equal(await field('#edti'),event.title);
 });
 await check('16 일정 열기와 Esc 후 초점 복귀, 내 PC에만 표시',async()=>{
  await seed();await click('#dayview [data-eid="case1"]');
  assert.equal(await js('document.activeElement.id'),'evdx');
  assert.ok(await js('document.getElementById("evdb").innerText.includes("이 PC에만")'));
  assert.ok(!await visible('#wvp'));
  await click('#evdb [data-case-event]');
  assert.equal(await js('document.getElementById("caseSend").disabled'),true);
  await click('#caseBack');
  await js('window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));true');
  assert.equal(await js('document.activeElement.dataset.eid'),'case1');
 });
 await check('17 저장할 수 없을 때 미루기 취소, 성공 후 되돌리기',async()=>{
  await seed([{...event,cal:'me',kind:'마감',date:'2026-01-02'}]);await goto('home');
  await block();await click('[data-later="case1"]');await resume();
  assert.equal((await persist())[0].date,'2026-01-02');
  await click('[data-later="case1"]');assert.notEqual((await state()).events[0].date,'2026-01-02');
  await click('.undo-later');assert.equal((await state()).events[0].date,'2026-01-02');
 });
 const own=async()=>{
  await seed();
  const d=await state();d.polls=[{id:'casepoll',title:'아침 협의',type:'회의',owner:'나',date:today,targets:['나'],answers:{}}];
  d.checklists=[{id:'caseck',owner:'나',title:'준비',items:[{id:'item',who:'나',text:'제출',done:true,file:'자료.txt',driveId:'fixtureId',by:'나',at:new Date().toISOString()}],needFile:true}];
  await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(d))+');true');
  await start();await goto('req-poll');
 };
 await check('18 취합을 열고 닫아도 원래 단추로 복귀',async()=>{
  await own();await click('[data-sum="poll:casepoll"]');assert.equal(await js('document.activeElement.id'),'sumclose');
  await click('#sumclose');assert.equal(await js('document.activeElement.dataset.sum'),'poll:casepoll');
 });
 await check('19 참여 응답과 개인 일정이 함께 저장되거나 함께 복구',async()=>{
  await own();await block();await click('#polls [data-ans="가능"]');await resume();
  assert.equal((await persist()).some(x=>x.pollme),false);assert.deepEqual((await state()).polls[0].answers,{});
  await click('#polls [data-ans="가능"]');assert.equal((await state()).polls[0].answers['나'],'가능');
 });
 await check('20 체크 해제 실패 복구, 재제출 시 이전 파일 기록 유지',async()=>{
  await own();await goto('req-ck');const box='#cks [data-ci2="item"]';
  await block();await click(box);await resume();await persist();
  assert.equal((await state()).checklists[0].items[0].done,true);
  await click(box);const i=(await state()).checklists[0].items[0];assert.equal(i.done,false);assert.equal(i.previous[0].file,'자료.txt');
 });
 await check('21 응답을 남긴 채 마감일만 수정',async()=>{
  await own();await click('#polls [data-ans="가능"]');const f='#polls [data-due="poll"]';
  await value(f+' input','2027-04-05');await click(f+' button');
  const p=(await state()).polls[0];assert.equal(p.deadline,'2027-04-05');assert.equal(p.answers['나'],'가능');
 });
 await check('22 계획서 일부가 겹칠 때 기존 할 일 보존과 취소 문구 정리',async()=>{
  await seed([]);await goto('data-plan');
  const plan='교원 연수 운영 계획\n일시\t업무 내용\t담당\n2027. 3. 11.\t교재 준비\t나';
  // 자동 등록을 꺼 두면 확인을 받고, 켜 두면 붙여넣은 계획서를 바로 등록한다.
  await js('document.getElementById("auto").checked=false;true');
  await value('#plantext',plan);await click('#plantextgo');assert.equal(await js('!!document.getElementById("planreg")'),true);await click('#plancancel');
  await js('document.getElementById("auto").checked=true;true');
  await click('#plantextgo');
  let d=await state();assert.equal(d.plans.length,1);assert.equal(d.checklists.length,1);
  await value('#plantext',plan+'\n2027. 3. 12.\t강당 정리\t나');await click('#plantextgo');
  assert.equal(await js('document.querySelectorAll("[data-pe][type=checkbox]:checked").length'),1);
  await click('#planreg');d=await state();assert.equal(d.plans.length,1);assert.equal(d.checklists.length,1);assert.equal(d.checklists[0].items.length,2);
  await click('#plantextgo');await click('#plancancel');assert.equal(await js('document.getElementById("planmsg").textContent'),'');
 });
 // 낯선 표: 처음 한 번만 줄마다 무엇인지 고르고, 같은 구성의 표는 다음부터 묻지 않는다. 잘 읽히는 표에는 고르는 칸이 뜨지 않는다.
 const mapShown=()=>js('!document.querySelector("#wiMap").hidden'),pick=(name,v)=>js('(()=>{const s=[...document.querySelectorAll("#wiLines label")].find(l=>l.querySelector("b").textContent.startsWith('+JSON.stringify(name)+')).querySelector("select");s.value='+JSON.stringify(v)+';s.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 const names=()=>js('[...document.querySelectorAll("#wiRows b")].map(b=>b.textContent)'),errorText=()=>js('document.querySelector("#sheetError").textContent');
 await check('33 모르는 줄은 한 번만 묻고 기억한다',async()=>{
  await seed([]);
  await table(rows+'회의 / 2시 반 / 강당');assert.equal(await mapShown(),false,'잘 읽히는 표');await stop();
  const odd=(a,b)=>'\t월\t화\t수\t목\t금\n1주\t21\t22\t23\t24\t25\n교육활동\t'+a+'\n우리 학교 소식\t\t'+b+'\n급식\t비빔밥';
  await table(odd('가 협의','나 행사'));assert.equal(await mapShown(),true);assert.deepEqual(await names(),['가 협의'],'고르기 전에도 읽힌 것은 보인다');
  await pick('우리 학교 소식','work');await shot('wimap','#sheetDialog');
  await click('#wiUse');assert.deepEqual(await names(),['가 협의','나 행사']);assert.equal(await mapShown(),false);await stop();
  const kept=JSON.stringify((await state()).ui.weekMaps);assert.ok(kept.includes('우리학교소식')&&!/나 행사|가 협의|비빔밥/.test(kept),'줄 이름만 기억한다 '+kept);
  await table(odd('다 협의','라 행사'));assert.equal(await mapShown(),false,'두 번째에는 묻지 않는다');assert.deepEqual(await names(),['다 협의','라 행사']);
  await click('#wiRemap');assert.equal(await mapShown(),true);
  await click('#sheetAccept');assert.equal((await state()).events.length,2);
 });await stop();
 await check('34 날짜가 세로로 내려가는 표',async()=>{
  await seed([]);
  const tall=(a,b)=>'날짜\t요일\t내용\t시간\t장소\n21\t월\t'+a+'\t14:00\t회의실\n22\t화\t'+b+'\n23\t수';
  await table(tall('가 협의','나 행사'));assert.equal(await mapShown(),true);assert.equal(await js('document.querySelector("#wiShape").value'),'v');assert.deepEqual(await names(),[]);
  await pick('날짜','skip');await click('#wiUse');assert.match(await errorText(),/날짜가 적힌 칸을 골라/);assert.equal(await mapShown(),true,'고른 것은 그대로');
  await pick('날짜','date');await shot('wimap-tall','#sheetDialog');await click('#wiUse');assert.deepEqual(await names(),['가 협의','나 행사']);await stop();
  await table(tall('다 협의','라 행사'));assert.equal(await mapShown(),false);
  await click('#sheetAccept');assert.deepEqual((await state()).events.map(e=>[e.date,e.time,e.place,e.title]),[['2026-12-21','14:00','회의실','다 협의'],['2026-12-22','','','라 행사']]);
  await table(tall('마','바'),'2026-11');assert.match(await errorText()+await js('document.querySelector("#wiStatus").textContent'),/연월이 달라요|찾지 못했어요/);
 });await stop();
 await check('35 달력 화면에서 바로 일정 넣기',async()=>{
  await seed([]);
  // 달력 위쪽 줄에 ‘＋ 내 일정’과 ‘＋ 학교 일정’이 보이고, 고른 날에도 넣기 단추가 있다.
  assert.ok(await visible('.calbar [data-caladd=me]'));assert.ok(await visible('.calbar [data-caladd=school]'));
  assert.ok(await visible('#dayview [data-caladd]'));
  assert.equal(await js('document.querySelector(".calbar").scrollWidth<=document.querySelector(".calbar").clientWidth+1'),true);
  await shot('caladd','.calbar');
  await click('.calbar [data-caladd=school]');
  assert.equal(await js('document.querySelector("#qadd [name=mfc]:checked").value'),'school');
  assert.ok((await js('document.querySelector("#qadd .mcal").innerText')).includes('학교 일정'));
  await click('#qadd [data-mclose]');
  await click('.calbar [data-caladd=me]');
  assert.equal(await js('document.querySelector("#qadd [name=mfc]:checked").value'),'me');
  assert.equal(await js('document.activeElement.id'),'mft');
  await shot('caladd-open','#mform');
  await value('#mft','달력에서 넣은 내 일정');await click('#mgo');await wait(250);
  const mine=(await state()).events.find(e=>e.title==='달력에서 넣은 내 일정');
  assert.ok(mine&&mine.cal==='me'&&mine.date===today,JSON.stringify(mine));
  assert.ok(await js('document.getElementById("dayview").innerText.includes("달력에서 넣은 내 일정")'));
  // 고른 날의 단추는 그 날짜로 연다.
  await click('#dayview [data-caladd]');
  assert.ok((await js('document.getElementById("mgo").textContent')).includes(today.slice(5).replace('-','.').replace(/^0/,'')));
  await click('#qadd [data-mclose]');
 });await stop();
 assert.deepEqual(failures,[]);
});
