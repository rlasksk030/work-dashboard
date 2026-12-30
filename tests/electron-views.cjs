'use strict';
// ./node_modules/.bin/electron tests/electron-views.cjs
// 고른 보기(주간업무 월간, 거르기, 탭)가 화면을 나갔다 오거나 다시 켜도 남는지, 작은 창의 다섯 메뉴가 제대로 보이는지 본다. 모두 가상 자료다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('views',async({width,js,load,wait,until,click,goto,shot,today})=>{
 const get=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const panels=()=>js('[...document.querySelectorAll("[data-grid=home]>.panel:not(.off)")].map(p=>p.dataset.p).join()');
 const pressed=q=>js('document.querySelector('+JSON.stringify(q)+').getAttribute("aria-pressed")==="true"');
 const checked=q=>js('document.querySelector('+JSON.stringify(q)+').checked');
 const pick=(q,v)=>js('(()=>{const e=document.querySelector('+JSON.stringify(q)+');e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 const pc=async()=>{if(width<700){await click('[data-pcview]');await wait(160)}};
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(200);
 await js('('+((d)=>{
  const ev=[{id:'mine1',cal:'me',date:d,time:'14:30',title:'가정통신문 회신 확인하고 정리하기',kind:'할 일',from:'나'},
   {id:'school1',cal:'school',date:d,time:'10:00',title:'부서 협의회',kind:'일정',sec:'업무',place:'회의실',from:'주간업무계획'}];
  localStorage.setItem('work-dash-v2',JSON.stringify({events:ev,memos:[{id:'memo1',text:'강당 열쇠 받기',at:new Date().toISOString()}],
   checklists:[{id:'ck1',owner:'나',title:'연수 이수증 제출',items:[{who:'김가람',text:'제출',done:false},{who:'이나래',text:'제출',done:true}]}],
   spends:[{id:'sp1',kind:'work',biz:'독서 행사',title:'책갈피',amt:30000,date:d},{id:'sp2',kind:'cls',biz:'학급운영비',title:'색지',amt:9000,date:d}]}));
  return true}).toString()+')('+JSON.stringify(today)+')');
 await load();await wait(300);

 if(width>=700){
  // 작은 창: 메뉴를 바꿔 가며 제목이 한 줄로 보이고, 개발용 문구가 없고, 옆으로 넘치지 않는지 본다. 큰 글씨에서도 같다.
  for(const font of ['100','120']){
   await pick('#fontScale',font);
   await click('#pipTop');await until('!document.getElementById("pipmini").hidden');
   for(const [k,name,text] of [['todo','할 일','가정통신문'],['week','이번 주 일정','부서 협의회'],['paste','쪽지 붙여넣기','여기서 확인하고 넣기'],['ck','제출 현황','남은 사람: 김가람'],['memo','빠른 메모','강당 열쇠 받기']]){
    await pick('#pipsel',k);await wait(80);
    const v=await js('(()=>{const p=document.getElementById("pipmini"),t=document.getElementById("pipmt"),r=p.getBoundingClientRect(),line=n=>{const g=document.createRange();g.selectNodeContents(n);return new Set([...g.getClientRects()].map(x=>Math.round(x.top/8))).size};return{title:t.textContent,lines:line(t),text:p.innerText,over:p.scrollWidth>p.clientWidth+1||r.left<0||r.right>innerWidth,days:[...p.querySelectorAll(".wld")].every(n=>n.scrollWidth<=n.clientWidth+1&&getComputedStyle(n).whiteSpace==="nowrap")}})()');
    assert.equal(v.title,name);assert.equal(v.lines,1,name+' 제목이 한 줄');assert.equal(v.over,false,name+' 넘침');assert.ok(v.days);
    assert.ok(v.text.includes(text),name+' 내용');assert.ok(!v.text.includes('미리보기'),name+' 문구');
    if(font==='120')await shot('mini-'+k,'#pipmini');
   }
   // 다른 화면으로 옮겨도 작은 창은 그대로 있고, 적던 글도 남는다.
   await pick('#pipsel','paste');await js('document.querySelector("[data-pippaste]").value="쓰던 쪽지";true');
   for(const h of ['sched-week','sched-cal','data-budget','info-duty','req-ck','home']){
    await goto(h);
    assert.deepEqual(await js('[document.getElementById("pipmini").hidden,document.getElementById("pipmt").textContent,document.querySelector("[data-pippaste]").value]'),[false,'쪽지 붙여넣기','쓰던 쪽지'],h);
   }
   await click('#pipx');
  }
  // 작은 창에서 끝낸 일은 큰 화면에, 큰 화면에서 적은 메모는 작은 창에 바로 보인다.
  await click('#pipTop');await pick('#pipsel','todo');
  await click('#pipmb [data-done=mine1]');await until('JSON.parse(localStorage.getItem("work-dash-v2")).events.find(e=>e.id==="mine1").done===true');
  assert.equal(await checked('#pipmb [data-done=mine1]'),true);
  await pick('#pipsel','memo');await js('document.querySelector("[data-pipmemo] input").value="쓰던 메모";document.getElementById("memoin").value="복사용지 신청";document.getElementById("memof").requestSubmit();true');
  await until('document.getElementById("pipmb").innerText.includes("복사용지 신청")');
  assert.equal(await js('document.querySelector("[data-pipmemo] input").value'),'쓰던 메모');
  await click('#pipx');await pick('#fontScale','100');
 }

 await pc();
 // 주간업무를 월간으로 바꾸면 메뉴는 그대로 주간업무이고, 달력 메뉴에서 고른 보기와 섞이지 않는다.
 await goto('sched-cal');await click('[data-cv=week]');
 await goto('sched-week');assert.equal(await panels(),'wkedit');
 await click('[data-wkmonth]');await wait(120);
 const month=async why=>{
  assert.equal(await js('location.hash'),'#sched-week',why);assert.equal(await panels(),'calbar,calone,dayview',why);
  assert.equal(await pressed('.calbar [data-cv=month]'),true,why);
  assert.ok(await js('!!document.querySelector("#g-one [data-eid=school1]")&&!document.querySelector("#g-one [data-eid=mine1]")'),why+' 주간업무만')
 };
 await month('월간');await shot('week-month','.calbar');
 assert.deepEqual(await js('[document.getElementById("calScope").offsetWidth,document.querySelector("[data-cv=\\"3day\\"]").offsetWidth]'),[0,0]);
 await goto('data-budget');await goto('sched-week');await month('나갔다 옴');
 await goto('sched-cal');assert.equal(await pressed('.calbar [data-cv=week]'),true);
 assert.ok(await js('!!document.querySelector("#g-one [data-eid=mine1]")'),'달력에는 내 일정도');
 await goto('sched-week');await month('달력에 갔다 옴');
 await load();await wait(300);await pc();await goto('sched-week');await month('다시 켬');
 // 날짜를 누르면 그 주를 쓰는 화면이 열리고, 나갔다 오면 다시 월간이다.
 await click('#g-one [data-d]');await wait(150);assert.equal(await panels(),'wkedit');assert.ok(await js('!!document.getElementById("wkft")'));
 await goto('home');await goto('sched-week');await month('날짜를 눌렀다 옴');
 await click('.calbar [data-cv=week]');await wait(120);assert.equal(await panels(),'wkedit');
 await goto('home');await goto('sched-week');assert.equal(await panels(),'wkedit','주간으로 되돌림');
 assert.equal((await get()).ui.calendarMode,'week');

 // 달력·예산·제출·시트의 거르기도 남는다.
 await goto('sched-cal');await click('#shownei');await click('[data-calscope=week]');
 await goto('data-budget');await click('[data-btab=work]');await pick('#splogf','독서 행사');
 await goto('req-ck');await click('#ckmine');
 await goto('data-sheet');await click('#workMine');await click('[data-scope=stars]');
 const kept=async why=>{
  await goto('sched-cal');assert.equal(await checked('#shownei'),false,why);assert.equal(await pressed('[data-calscope=week]'),true,why);
  await goto('data-budget');assert.equal(await pressed('[data-btab=work]'),true,why);assert.equal(await js('document.getElementById("splogf").value'),'독서 행사',why);
  await goto('req-ck');assert.equal(await checked('#ckmine'),true,why);
  await goto('data-sheet');assert.equal(await checked('#workMine'),true,why);assert.equal(await pressed('[data-scope=stars]'),true,why)
 };
 await kept('나갔다 옴');await load();await wait(400);await pc();await kept('다시 켬');
 // 고른 사업의 내역이 없어지면 빈 표로 두지 않고 모두 보여 준다.
 await js('(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2"));s.spends=s.spends.filter(x=>x.id!=="sp1").concat({...s.spends[0],id:"sp3",biz:"과학 행사",title:"건전지"});localStorage.setItem("work-dash-v2",JSON.stringify(s));return true})()');
 await load();await wait(300);await pc();await goto('data-budget');
 assert.equal(await js('document.getElementById("splogf").value'),'');assert.ok(await js('document.getElementById("bview").innerText.includes("건전지")'));
},[1366,390]);
