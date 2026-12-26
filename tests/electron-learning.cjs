'use strict';
// 개인용 날짜 보정. 학교 서버·구글은 가상 연결이며 모든 문장은 합성 자료다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('learning',async({js,load,until,width,click,value,goto,shot,wait})=>{
 const start=async()=>{
  await load();await wait(220);
  if(await js('document.querySelector("#intro").open'))await click('#introOK');
  if(width<700&&await js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await click('[data-pcview]');await wait(180)}
  await goto('sched-cal');
 };
 await start();
 const model=()=>js('JSON.parse(localStorage.getItem("work-dash-v2-date-model-v1"))');
 const count=async()=> (await model())?.count||0;
 const day='[data-ci="1"][data-k=date]';
 const chosen=()=>js('document.querySelector(\''+day+'\').value');
 const learnText=()=>js('document.querySelector("#cands").textContent.includes("이 PC에서 고친 날짜 반영")');
 const note=async text=>{
  await value('#drop',text);await click('#extract');
  await until('document.querySelectorAll("#cands .cand").length===2');
 };
 const year=new Date().getFullYear()+2;
 const first=new Date(Date.UTC(year,3,1));
 first.setUTCDate(1+(2-first.getUTCDay()+7)%7);
 const at=i=>new Date(+first+i*86400000).toISOString().slice(0,10);
 const input=i=>at(i)+' '+['독서','미술','체육','실습'][i/7]+' 연수입니다. 현장 사진은 목요일까지 제출';
 const change=async d=>{await value(day,d);await js('document.querySelector(\''+day+'\').dispatchEvent(new Event("change",{bubbles:true}));true')};
 const submit=async()=>{await click('#reg');await until('!!document.querySelector("#undoNote")')};
 await note(input(0));assert.equal(await chosen(),at(-5));
 await click('[data-alt-due="1"]');assert.equal(await chosen(),at(2));
 await js('window.write=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw new DOMException("full","QuotaExceededError")};true');
 await click('#reg');assert.equal(await count(),0);
 await js('Storage.prototype.setItem=window.write;window.confirm=()=>true;true');
 await submit();assert.equal(await count(),1);
 await click('#undoNote');assert.equal(await count(),0);
 for(let n=0;n<3;n++){
  const i=n*7;await note(input(i));assert.equal(await chosen(),at(i-5));
  assert.equal(await learnText(),false);
  await change(at(i+2));await submit();assert.equal(await count(),n+1);
 }
 const m=await model();
 assert.deepEqual(Object.keys(m).sort(),['count','enabled','samples','weights']);
 assert.ok(Object.entries(m.weights).every(([k,v])=>/^\d+$/.test(k)&&Number.isFinite(v)));
 await start();
 const fresh=at(21)+' 음악 연수입니다. 활동 기록은 목요일까지 제출';
 await note(fresh);
 assert.equal(await chosen(),at(23));assert.equal(await learnText(),true);
 await note(at(21)+' 음악 연 수 입 니다.\n활동 기 록 은 목 요 일 까 지 제 출');
 assert.equal(await chosen(),at(23));assert.equal(await learnText(),true);
 await note(at(21)+' 음악 연 수 입 니다.\n사 전 사 진 은 목 요 일 까 지 제 출');
 assert.equal(await chosen(),at(16));assert.equal(await learnText(),false);
 await note(fresh);
 await shot('learned','#cands');
 const indent=await js('Array.from(document.querySelectorAll("#cands .noteReview"),n=>n.getBoundingClientRect().left)');
 assert.equal(indent[1],indent[0]);
 await note(at(21)+' 음악 연수입니다. 사전 사진은 목요일까지 제출');assert.equal(await chosen(),at(16));
 await note(at(21)+' 음악 연수입니다. 사진은 '+at(16)+'까지 제출');assert.equal(await chosen(),at(16));
 await note(at(21)+' 기획 회의입니다. 사진은 목요일까지 제출');assert.equal(await chosen(),at(16));
 await goto('data-plan');
 await value('#plantext','미디어 연수 운영 계획\n일시: '+at(28)+'\n날짜\t내용\t담당\n목요일까지\t연수 실적 제출\t나');
 await click('#plantextgo');
 assert.equal(await js('document.querySelector("[data-pe=\\"0\\"][data-pk=date]").value'),at(30));
 assert.equal(await js('document.querySelector("[data-pi=\\"0\\"][data-pk=due]").value'),at(30));
 await click('#plancancel');
 await click('#learnDates');await goto('sched-cal');await note(fresh);
 assert.equal(await chosen(),at(16));
 await click('#learnDates');await js('window.confirm=()=>false;true');await click('#clearDatesModel');assert.equal(await count(),3);
 // 두 곳에 나누어 적힌 것 중 하나라도 지우지 못하면 모두 그대로 둔다(WD-067).
 await js('window.confirm=()=>true;(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2"));saveLists({ui:{...s.ui,notName:["가상말"]}})})();window.write=Storage.prototype.setItem;true');
 for(const key of ['work-dash-v2','work-dash-v2-date-model-v1']){
  await js('Storage.prototype.setItem=function(k,v){if(k==='+JSON.stringify(key)+')throw new DOMException("full","QuotaExceededError");return window.write.call(this,k,v)};true');
  await click('#clearDatesModel');await js('Storage.prototype.setItem=window.write;true');
  assert.equal(await count(),3,key);assert.deepEqual(await js('JSON.parse(localStorage.getItem("work-dash-v2")).ui.notName'),['가상말'],key);
  assert.match(await js('document.querySelector("#learnState").textContent'),/그대로 두었어요/,key);
 }
 await click('#clearDatesModel');assert.equal(await count(),0);assert.deepEqual(await js('JSON.parse(localStorage.getItem("work-dash-v2")).ui.notName'),[]);
 await note(fresh);assert.equal(await chosen(),at(16));
 console.log('PASS',width,'저장 실패·취소 제외, 반복 수정, 재시작 후 새 쪽지와 계획서, 직접 쓴 날짜 우선, 끄기와 초기화');
 await goto('data-plan');
 const plan=async d=>{
  await value('#plantext','교사 연수 계획 '+d+'\n일시: '+at(d)+'\n날짜\t내용\t담당\n목요일까지\t연수 사진 제출\t나');
  await click('#plantextgo');
 };
 const setPlan=async d=>{
  const q='[data-pe="0"][data-pk="date"]';
  await value(q,d);await js('document.querySelector(\''+q+'\').dispatchEvent(new Event("change",{bubbles:true}));true');
 };
 await plan(35);await setPlan(at(37));await click('#planreg');
 assert.equal(await count(),1);
 await plan(42);
 const selected=()=>js('document.querySelector(\'[data-pe="0"][data-pk=on]\').checked');
 assert.equal(await selected(),false);
 await setPlan(at(44));assert.equal(await selected(),true);
 await setPlan(at(37));assert.equal(await selected(),false);
 await setPlan(at(44));assert.equal(await selected(),true);
 await click('#planreg');assert.equal(await count(),2);
 console.log('PASS',width,'계획서에서 기존 항목의 날짜 수정 후 등록 대상과 학습 갱신');
});
