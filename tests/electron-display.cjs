'use strict';
// 실제 파일과 계정을 사용하지 않는 글씨 확대·두 건 등록 점검
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('display',async({width,js,load,wait,until,value,click,goto,shot,today})=>{
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(250);
 const event={cal:'school',kind:'일정',date:today,owner:'나',time:'14:30',ttxt:'14:30~16:00',sec:'업무',done:false,title:'회의',id:'case1'};
 const data={events:[event],ui:{emptyStart:1,fontScale:'120'}};
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(data))+');true');
 await load();await wait(300);
 if(await js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await click('[data-pcview]');await wait(160)}
 await goto('sched-cal');await click('#today');
 if(!await js('!!document.querySelector("#dayview [data-eid=case1]")'))await js('document.querySelector("[data-d=\\"'+today+'\\"]")?.click();true');
 await click('#dayview [data-eid="case1"]');assert.ok(await js('document.querySelector("#evdb details:has(#edgo)").open'));
 await shot("editor120","#evdb details:has(#edgo)");
 const box=await js('('+function(){
  const field=document.querySelector('#edt'),end=document.querySelector('#edend');
  const a=document.querySelector('.brand h1'),b=document.querySelector('#gsearch');
  const rect=e=>e.getBoundingClientRect();
  const size=parseFloat(getComputedStyle(field).fontSize);
  return {scale:parseFloat(getComputedStyle(document.documentElement).fontSize),
   space:a.offsetWidth&&b.offsetWidth?rect(b).left-rect(a).right:100,
   inputWidth:Math.min(field.clientWidth,end.clientWidth),size,
   stacked:rect(field).top<rect(end).top}
 }.toString()+')()');
 assert.ok(box.scale>19&&box.space>=6,JSON.stringify(box));
 assert.ok(box.inputWidth>=8.2*box.size,JSON.stringify(box));
 if(width===320)assert.equal(box.stacked,true);
 await click('#evdx');
 // 오늘 또는 지난 기한은 확인이 필요하다. 두 건 모두 기본 선택되는 검사에는
 // 실행일과 관계없이 앞으로 오는 4월 첫 월요일에 보낸 쪽지를 사용한다.
 const year=Number(today.slice(0,4))+(today.slice(5)>='04-01'?1:0);
 const monday=1+(8-new Date(year,3,1).getDay())%7;
 const april=day=>year+'-04-'+String(day).padStart(2,'0');
 const msg='보낸 시각: '+april(monday).replaceAll('-', '. ')+'. 09:00\n다음 주 수요일 2시 반 강당에서 협의, 자료는 화요일까지 제출';
 await value('#drop',msg);await click('#extract');await wait(250);
 await click('#reg');await wait(180);await load();await wait(240);
 const added=(await state()).events.filter(x=>x.id!=='case1');
 assert.deepEqual(added.map(x=>[x.kind,x.date,x.time]),[['일정',april(monday+9),'14:30'],['마감',april(monday+8),'']]);
 console.log('PASS',width,JSON.stringify(box),'한 쪽지의 협의와 제출 기한 재실행 확인');
},[1920,1366,768,390,320]);
