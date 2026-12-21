'use strict';
// 학교 계정과 개인정보를 사용하지 않는 쪽지·저장 실패 회귀 시험
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('notes',async({width,js,load,wait,until,value,click,goto,shot,today})=>{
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
 await click('#auto');await drop('2027. 4. 13. 14:00 검토 회의');
 await value('#drop','2027. 4. 15. 15:00 검토 회의');await wait(350);await click('#reg');
 assert.equal((await state()).events.at(-1).date,'2027-04-15');
 assert.ok((await state()).logs[0].text.includes('15:00 검토 회의'));
 assert.deepEqual((await state()).trainings[0].done,{});
 console.log('PASS',width,'복구·초안·초점·시각·마감·취소·장소·변경·원문 재분석');
});
