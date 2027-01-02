'use strict';
// 학교 계정과 개인정보를 사용하지 않는 쪽지·저장 실패 회귀 시험
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('notes',async({width,js,load,wait,until,value,click,goto,shot,today,data,actor})=>{
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const date=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toLocaleDateString('sv-SE')};
 const block=()=>js('window.write=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw new DOMException("test","QuotaExceededError")};true');
 const unblock=()=>js('Storage.prototype.setItem=window.write;true');
 const vis=q=>js('Array.from(document.querySelectorAll('+JSON.stringify(q)+')).find(e=>e.offsetWidth&&e.offsetHeight).click();true');
 const pc=async()=>{if(width<700){await click('[data-pcview]');await wait(160)}};
 const base={sheets:[],ui:{emptyStart:1,pq:1,nb1:1,bud2:1,sidelinks:1,autoCollect:true},
  checklists:[{id:'list',owner:'나',title:'준비',items:[{id:'item',text:'안내판',who:'나',done:false}],due:today}],
  trainings:[{id:'t1',name:'모의 연수',target:['나'],done:{},by:'나',how:'연수',due:today}],
  events:[0,-13,-14,-15,-16,-17,-18,-19].map((n,i)=>({id:'e'+i,date:date(n),cal:'me',kind:'마감',title:'점검 '+i,done:false}))};
 base.events.push({id:'workshop',date:'2027-04-26',kind:'일정',cal:'school',title:'3차 운영 워크숍',time:'15:00'});
 data.events.push({id:require('node:crypto').randomUUID(),author_id:actor,revision:1,title:'공동 협의회',event_date:'2027-04-06',event_time:'14:30:00',place:'서관'});
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(250);
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(base))+');true');
 await load();await wait(420);
 await vis('.olderDue summary');
 await js('const box=Array.from(document.querySelectorAll("[data-done=e7]")).find(e=>e.offsetWidth);box.focus();box.click();true');
 assert.equal(await js('document.activeElement.dataset.done'),'e6');
 await block();await vis('[data-ci2=item]');
 assert.ok(await js('Array.from(document.querySelectorAll("[data-ci2=item]")).every(n=>!n.checked)'));
 await unblock();await vis('[data-done=e0]');
 assert.equal((await state()).checklists[0].items[0].done,false);
 const open=width<700?'[data-mnew]':'#newbtn';
 await click(open);await value('#mfdate',date(9));await click('[name=mfc][value=school]');
 await click(width<700?'#mapp .mback2':'#qadd .mback2');await click(open);
 assert.deepEqual(await js('[document.querySelector("#mfdate").value,document.querySelector("[name=mfc]:checked").value]'),[date(9),'school']);
 await value('#mft','점검 회의 2시 30분');await value('#mfs','출장');await click('[name=mfc][value=me]');await click('#mgo');
 assert.equal((await state()).events.at(-1).sec,undefined);
 assert.equal((await state()).events.at(-1).time,'14:30');
 await pc();await goto('data-training');await block();await vis('[data-trreg]');
 assert.equal(await js('document.querySelector("[data-trreg]").checked'),false);
 await unblock();await goto('sched-week');
 await click('.weekEntry summary');
 await value('#wkft','점검 협의회');await value('#wkfm','2:30');await click('#wkform button[type=submit]');
 assert.equal((await state()).events.find(e=>e.title==='점검 협의회').time,'14:30');
 await goto('sched-cal');
 await js('window.confirms=[];window.confirm=q=>{confirms.push(q);return true};true');
 const drop=async text=>{
  await click('#clear');
  await js('('+function(s){
   const dt=new DataTransfer();dt.setData('text/plain',s);
   document.querySelector('#drop').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));return true
  }.toString()+')('+JSON.stringify(text)+')');
 };
 const fields=()=>js('('+function(){
  return Array.from(document.querySelectorAll('#cands .cand'),el=>Object.fromEntries([...el.querySelectorAll('[data-k]')].map(n=>[n.dataset.k,n.type==='checkbox'?n.checked:n.value])))
 }.toString()+')()');
 const paste=async(text,into='body')=>js('('+function(text,into){
  document.activeElement.blur();const target=document.querySelector(into);
  if(into!=='body')target.focus();
  const dt=new DataTransfer();dt.setData('text/plain',text);
  return !target.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))
 }.toString()+')('+JSON.stringify(text)+','+JSON.stringify(into)+')');
 await click('#auto');
 assert.equal(await paste('2027. 04. 06. 2시 반 점검 회의'),true);
 assert.equal((await fields())[0].time,'14:30');
 assert.equal(await paste('2027. 04. 09. 3시 추가 안내'),true);
 assert.equal((await fields())[0].date,'2027-04-06');
 await click('details[data-edit-note] summary');
 assert.equal(await paste('보안 점검','[data-k=title]'),false);
 await click('#clear');await click('#auto');
 const submitText='보낸 시각: 2027.04.05 09:02\n<업무 지원비 지급>\n영수증과 이수증 등 증빙자료를\n4월 9일 금요일까지 제출해 주세요.\n(일부 제출 완료)';
 const beforeSubmit=await state();
 await drop(submitText);
 assert.deepEqual(await js('[document.querySelector("#reg").textContent,document.querySelector("#clear").textContent]'),['내 할 일에 담기','이미 제출했어요']);
 await shot('reply-choice','#cands');await shot('reply-actions','#candbtns');
 await click('#clear');
 assert.equal((await state()).events.length,beforeSubmit.events.length);assert.equal((await state()).logs.length,beforeSubmit.logs.length);
 await drop(submitText);await click('#reg');
 const after=(await state()).events;
 assert.equal(after.length,beforeSubmit.events.length+1);
 assert.equal(after.at(-1).date,'2027-04-09');assert.match(after.at(-1).etc,/영수증.*이수증/);
 await drop('2027. 04. 06. 2시 30분 공동 협의회\n장소: 서관');
 assert.equal((await state()).events.length,after.length);
 assert.match(await js('document.querySelector("#cands").textContent'),/공동 업무/);
 await drop('2027. 04. 06. 15:00 공동 협의회\n장소: 동관');
 assert.equal((await fields())[0].on,false);
 assert.equal((await state()).events.length,after.length);
 await shot('shared-match','#cands');
 await click('#auto');await drop('2027. 4. 6. 2:30~4:30 행사 준비\n장소: 강당');
 await click('details[data-edit-note] summary');
 assert.ok(await js("document.querySelector('[data-k=place]').offsetWidth>0"));
 await value('[data-k=place]','도서실');await value('[data-k=end]','13:00');await click('#reg');
 assert.equal((await state()).events.length,after.length);
 await value('[data-k=end]','16:00');await shot('edit-place','#cands');await click('details[data-edit-note] summary');await shot('edit-result','#cands');await click('#reg');
 const corrected=(await state()).events.at(-1);
 assert.deepEqual([corrected.place,corrected.time,corrected.ttxt],['도서실','14:30','14:30~16:00']);
 await click('#auto');
 const header='보낸 시각: 2027.04.05 08:51\n';
 await drop(header+'이번 주 수요일 전까지 8만원 품의 부탁해요.\n금요일 14:00 기획 회의, 16:00 운영 회의');
 assert.deepEqual((await fields()).map(x=>[x.date,x.time]),[['2027-04-06',''],['2027-04-09','14:00'],['2027-04-09','16:00']]);
 await shot('notes-split','#cands');
 await drop(header+'다음 주 3차 워크숍 전에 미리 알려 주세요. 4월 8일 오후 4:00까지 회신해 주세요.');
 const due=(await fields())[0];assert.equal(due.date,'2027-04-08');assert.equal(due.time,'16:00');
 await shot('notes-due','#cands');await click('#reg');
 assert.equal((await state()).events.at(-1).noteFor,'workshop');
 await drop('받은 쪽지\n보낸 사람 준비팀\n받는 사람 담당자\n금요일까지 자료 제출');
 assert.deepEqual((await fields()).map(c=>[c.on,c.date]),[[false,'']]);
 await js('const stamp=document.querySelector("#noteSentDay");stamp.value="2027-04-05";stamp.dispatchEvent(new Event("change",{bubbles:true}));true');
 assert.equal((await fields())[0].date,'2027-04-09');
 await drop(header+'[전 교직원 연수 안내]\n오늘 4월 5일(월) 2시 30분~4시 30분, 전 교직원 대상 도서관 연수를 실시합니다.\n1.일시: 2027.4.5.(월) 14:30~16:30\n2.장소: 꿈터\n3.대상: 전 교직원\n자료집을 챙겨 주세요.');
 const list=await fields();assert.deepEqual(list.map(c=>[c.on,c.time]),[[true,'14:30'],[false,'']]);
 await shot('notes-event','#cands');
 const n=(await state()).events.length;
 for(const s of ['행사는 취 소 됐어요.','연수가 열리지 않습니다.','협의회는 진행하지 않습니다.']){
  await drop('2027. 4. 6. 14:00 '+s);assert.equal((await fields())[0].on,false);await click('#reg');
 }
 assert.equal((await state()).events.length,n);
 await drop('2027. 4. 7. 14:00~16:00 교육 연수\n장소: 강당\n대상: 담당자만\n2027. 4. 8. 오후 2:30 협의회\n장소: 회의실');
 const [first,second]=(await state()).events.slice(n);
 assert.deepEqual([first.place,first.ttxt,second.place,second.time],['강당','14:00~16:00','회의실','14:30']);
 assert.equal((await state()).trainings.length,1);
 await drop('2027. 4. 8. 14:30 협의회가 2027. 4. 9. 15:00로 변경되었습니다.');
 const changed=(await fields())[0];assert.deepEqual([changed.on,changed.date,changed.time],[false,'2027-04-09','15:00']);
 await click('#cands [data-k=on]');await click('#reg');
 const moved=(await state()).events.at(-1);assert.deepEqual([moved.id,moved.date,moved.place],[second.id,'2027-04-09','회의실']);
 await drop('2027. 4. 12. 11:00 사업 설명회');
 const id=(await state()).events.at(-1).id;
 await drop('2027. 4. 12. 11:00 사업 설명회\n장소: 강당');await click('#reg');
 const updated=(await state()).events.at(-1);
 assert.deepEqual([updated.id,updated.place],[id,'강당']);
 assert.equal(await js('confirms.length'),2);
 // 같은 일정의 끝 시각만 달라져 오면 같은 것으로 넘기지 않고, 바꿀지 물은 뒤 바꾼다.
 await drop('2027. 4. 14. 14:00~15:00 업무 점검');
 const ended=(await state()).events.at(-1);assert.equal(ended.ttxt,'14:00~15:00');
 await drop('2027. 4. 14. 14:00~16:00 업무 점검');
 if((await state()).events.find(e=>e.id===ended.id).ttxt!=='14:00~16:00')await click('#reg');
 assert.equal((await state()).events.find(e=>e.id===ended.id).ttxt,'14:00~16:00');
 assert.match(await js('confirms.at(-1)'),/끝 시각을 바꿀까요\? 15:00 → 16:00/);
 assert.equal(await js('confirms.length'),3);
 // 똑같이 다시 오면 묻지 않고 같은 일정으로 넘긴다.
 const same=(await state()).events.length;
 await drop('2027. 4. 14. 14:00~16:00 업무 점검');
 assert.deepEqual([await js('confirms.length'),(await state()).events.length],[3,same]);
 // 새 날짜만 적힌 변경 안내는 기존 일정을 옮기고, 조각이 남은 제목은 자동 등록하지 않는다.
 await drop('2027. 4. 13. 10:00 시설 점검');
 const check=(await state()).events.at(-1),before=(await state()).events.length;
 await drop('시설 점검이 2027. 4. 16.로 미뤄졌습니다.');
 assert.equal((await state()).events.length,before);assert.equal((await fields())[0].on,false);
 await click('#cands [data-k=on]');await click('#reg');
 const later=(await state()).events.find(e=>e.id===check.id);
 assert.deepEqual([(await state()).events.length,later.date,later.time],[before,'2027-04-16','10:00']);
 await drop('금일 중으로 급식 인원 확인 부탁드립니다.');
 const within=(await state()).events.at(-1);
 assert.deepEqual([within.title,within.date,within.kind],['급식 인원 확인',today,'마감']);
 await drop('내일 학습지 확대 복사해서 주세요.');
 assert.equal((await state()).events.length,before+1);assert.equal(await js('document.querySelectorAll("#cands .cand").length'),1);
 // 일시·장소·내용으로 적은 안내는 내용이 업무명이 되고, 먼저 온 취소 안내는 새 일정으로 넣지 않는다.
 await drop('일시: 2027. 4. 20.(화) 15:00~16:30\n장소: 시청각실\n대상: 전 교직원\n내용: 모의 안전 연수');
 const notice=(await state()).events.at(-1),noticeCount=(await state()).events.length;
 assert.deepEqual([notice.title,notice.date,notice.time,notice.place],['모의 안전 연수','2027-04-20','15:00','시청각실']);
 await drop('모의 안전 연수가 취소되었습니다. 2027. 4. 20. 예정이던 연수입니다.');
 assert.equal((await state()).events.length,noticeCount);
 assert.deepEqual([(await fields())[0].on,(await fields())[0].title],[false,'모의 안전 연수']);
 // 조금이라도 애매하면 알아서 넣지 않고 까닭을 적어 확인을 받는다. 분명한 것은 지금처럼 바로 넣는다.
 {
  const before=(await state()).events.length;
  for(const [text,why] of [['2029. 9. 10. 14:00 교직원 연수 휴강',/휴강/],['2029. 9. 13. 14:00 교육과정 연수 일정 폐지',/폐지/],['2029. 9. 18. 14:00 교직원 회의 개최 불투명',/불투명/],
   ['2029. 9. 11. 8시 시설 점검',/오전인지 오후인지/],['2029. 6. 18. 14:00~15:00(화) 연수',/요일/],['2029. 6. 18. 14시（화） 교직원 연수',/요일/],
   ['2029. 9. 12. 14:00 회의는 안 한다',/안/],['2029. 9. 14. 14:00 협의회 (준비물 없음)',/없/]]){
   await drop(text);
   assert.equal((await state()).events.length,before,text);
   assert.match(await js('document.getElementById("unsureNote")?.textContent||""'),why,text);
   assert.match(await js('document.getElementById("unsureNote")?.textContent||""'),/알아서 넣지 않았어요/,text);
  }
  await drop('2029. 9. 10. 밤 8시 시설 점검');
  const night=(await state()).events.at(-1);
  assert.deepEqual([(await state()).events.length,night.date,night.time,night.title],[before+1,'2029-09-10','20:00','시설 점검']);
  await drop('2029. 9. 17. 14:00~15:00(월) 교직원 연수');
  assert.equal((await state()).events.length,before+2);
  assert.equal((await state()).events.at(-1).date,'2029-09-17');
 }
 await click('#auto');await drop('2027. 4. 13. 14:00 검토 회의');
 await value('#drop','2027. 4. 15. 15:00 검토 회의');await wait(350);await click('#reg');
 assert.equal((await state()).events.at(-1).date,'2027-04-15');
 assert.ok((await state()).logs[0].text.includes('15:00 검토 회의'));
 assert.deepEqual((await state()).trainings[0].done,{});
 // 날짜가 있는 일과 부탁 여러 개가 한 쪽지에 있으면, 부탁마다 따로 보이고 고른 것만 따로 담긴다(WD-113 6번).
 {
  const was=await state(),words=['물품 목록','점검표','배치도','주차 신청서'],loose=()=>js('Array.from(document.querySelectorAll("#cands [data-loose]"),n=>[n.getAttribute("aria-label").replace(" 담을지 선택",""),n.checked])');
  // 일정이 두 개면 부탁이 어느 날짜에 딸린 것인지 알 수 없어, 날짜 없는 부탁으로 따로 보여 준다.
  await drop('1. 2027. 4. 23. 14:00 교육과정 협의회\n2. 2027. 4. 27. 15:00 안전 협의회\n\n학급별 물품 목록을 제출해 주세요.\n방송 장비 점검표를 작성해 주세요.\n도서관 좌석 배치도를 보내 주세요.\n해당되는 분은 주차 신청서를 제출해 주세요.');
  assert.deepEqual((await fields()).filter(c=>c.date).map(c=>[c.date,c.title]),[['2027-04-23','교육과정 협의회'],['2027-04-27','안전 협의회']]);
  const seen=await loose();assert.deepEqual(seen.map(x=>x[1]),[true,true,true,false],JSON.stringify(seen));
  for(const [i,w] of words.entries())assert.ok(seen[i][0].includes(w)&&!words.some((o,j)=>j!==i&&seen[i][0].includes(o)),seen[i][0]);
  assert.match(await js('document.getElementById("looseHead").textContent'),/날짜가 없는 부탁 4건/);
  await shot('loose-asks','#cands');
  // 체크 표시와 부탁 첫 줄의 높이가 맞는다.
  const off=await js('Array.from(document.querySelectorAll("#cands [data-loose]"),n=>{const a=n.getBoundingClientRect(),b=n.nextElementSibling.querySelector("b").getBoundingClientRect();return Math.round(Math.abs((a.top+a.bottom-b.top-b.bottom)/2))})');
  assert.ok(off.every(x=>x<=2),'체크와 글자의 높이 차이 '+off);
  await click('#cands [data-loose="1"]');await click('#reg');
  const now=await state(),made=now.memos.filter(m=>!(was.memos||[]).some(o=>o.id===m.id)),texts=()=>state().then(s=>s.memos.filter(m=>made.some(o=>o.id===m.id)).map(m=>[m.text,!!m.done]));
  assert.equal(now.events.length,was.events.length+2);
  assert.deepEqual(made.map(m=>[m.text,m.task]).sort(),[['도서관 좌석 배치도 보내기',true],['학급별 물품 목록 제출하기',true]]);
  // 화면을 다시 열어도 따로 남고, 하나를 끝내도 다른 하나는 그대로다.
  const before=await texts();await load();await wait(300);assert.deepEqual(await texts(),before);
  await goto('home');await vis('[data-note-check="'+made[0].id+'"]');
  assert.deepEqual((await state()).memos.filter(m=>made.some(o=>o.id===m.id)).map(m=>[m.id===made[0].id,!!m.done]).sort(),[[false,false],[true,true]]);
 }
 await goto('home');
 if(width===1366){
  await js('document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"k",ctrlKey:true,bubbles:true}));true');
  assert.equal(await js('document.activeElement.id'),'gsearch');
  await value('#gsearch','회의');await js('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));true');
  assert.equal(await js('document.querySelector("#sres").textContent'),'');
 }
 await value('#memoin','2시 반 연수 준비');
 await js('document.querySelector("#memof").requestSubmit();true');
 const count=(await state()).events.length;
 await js('document.querySelector("#memos .memo .tt").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));true');
 assert.equal(await js('document.querySelector("#memos .memo .tt").getAttribute("aria-expanded")'),'true');
 await block();await click('[data-mto]');await unblock();
 await value('#memoin','다음 업무 확인');await js('document.querySelector("#memof").requestSubmit();true');
 assert.equal((await state()).events.length,count);
 assert.equal((await state()).memos[1].text,'2시 반 연수 준비');
 console.log('PASS',width,'메모 복원·제출 판단·공동 중복·직접 수정·복구·초안·초점·시각·마감·취소·장소·변경·원문 재분석');
});
