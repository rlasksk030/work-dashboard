'use strict';
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('daily',async({width,js,load,wait,until,value,click,goto,shot,data,seen,today,actor,getLogout})=>{
 await load();await until('document.getElementById("intro").open');
 await click('#introOK');await until('!!document.querySelector("[data-original]")');
 assert.equal(await js('document.querySelector("#schoolSetup").hidden'),true);
 if(width<700)await click('[data-mfind]');
 await value(width<700?'#mq':'#gsearch','워크숍');
 await until('!!document.querySelector("[data-jump-sheet]")');
 await click('[data-jump-sheet]');await wait(250);assert.deepEqual(seen,[7]);
 await click('[data-leaf]:has([data-original]) [data-star]');
 await click('[data-scope=stars]');await shot('stars','#bookNav');
 assert.equal(await js('document.querySelectorAll("#bookTree [data-leaf]").length'),1);
 await click('[data-scope=recent]');assert.ok(await js('document.querySelector("#bookTree").textContent.includes("워크숍")'));
 await click('[data-scope=team]');await until('!!document.querySelector("[data-common-doc]")');
 assert.ok(!await js('document.querySelector("#bookTree").textContent.includes("개인 서식")'));
 await click('[data-common-doc]');await until('document.querySelector("#bookTree").textContent.includes("공유 양식")');
 await shot('common','#bookNav');
 await js("Object.defineProperty(navigator,'onLine',{value:false,configurable:true});dispatchEvent(new Event('offline'));true");
 assert.match(await js('document.querySelector(".localbadge").textContent'),/오프라인/);
 await js("delete navigator.onLine;dispatchEvent(new Event('online'));true");await wait(240);
 // 뒤에서 동기화하는 동안에 누르면 ‘다시 눌러 주세요’라며 받지 않는다. 서식이 열릴 때까지 다시 누른다.
 const open=q=>until('(()=>{if(!document.querySelector("#teamForm").hidden)return true;document.querySelector('+JSON.stringify(q)+').click();return !document.querySelector("#teamForm").hidden})()');
 if(width<700){
  await click('#mback');await click('[data-mnew]');await value('#mft','서식 제출');
  await open('#mform [data-quickteam=check]');
 }else{
  await goto('req-team');await open('[data-teamnew=check]');await value('#tfTitle','서식 제출');
 }
 assert.equal(await js('document.querySelector("#tfTitle").value'),'서식 제출');
 assert.equal(await js('document.querySelector("#tfDate").value'),today);
 await click('#tfAll');await click('#tfSafe');
 // 뒤에서 동기화하는 동안에는 ‘보내기’가 잠깐 잠겨 눌리지 않는다. 풀리면 한 번 누른다.
 await until('(()=>{const b=document.querySelector("#tfSend");if(b.disabled)return false;b.click();return true})()');
 await until('!!document.querySelector("#teamRequests [data-reply=done]")');
 assert.equal(data.requests.length,1);assert.equal(data.events.length,0);
 // 동기화가 도는 순간에 누르면 화면이 ‘잠시 후 응답해 주세요’라며 받지 않는다. 받을 때까지 0.5초마다 다시 누른다.
 for(let i=0;i<40&&!data.answers.some(a=>a.respondent_id===actor&&a.answer);i++){
  if(i%5===0)await click('#teamRequests [data-reply=done]');
  await wait(100);
 }
 assert.equal(data.answers.find(a=>a.respondent_id===actor)?.answer,'done');
 await goto('more');await click('#resumeMenu');await goto('data-sheet');
 await js('(()=>{const k="work-dash-v2",v=JSON.parse(localStorage.getItem(k)),y=new Date().getFullYear()-(new Date().getMonth()<2?1:0);v.events.push({cal:"me",title:"이월 예시",date:(y-1)+"-12-31",id:"testcarry",src:"복사 금지"});v.sheets.push({id:"fixture",name:"빈 양식",own:true,rows:[["제목"],["본문 복사 금지"]]});localStorage.setItem(k,JSON.stringify(v))})()');
 await load();await wait(270);
 if(width>=700)assert.equal(await js('location.hash'),'#data-sheet');
 assert.equal(await js('document.querySelector("#intro").open'),false);
 if(width<700){
  await click('[data-pcview]');
  assert.ok(await js('!document.getElementById("pcwrap")&&document.body.classList.contains("mfull")'));
 }
 await goto('data-sheet');await click('[data-scope=stars]');
 assert.equal(await js('document.querySelectorAll("#bookTree [data-leaf]").length'),1);
 await goto('more');await click('#yearPanel summary');await until('document.querySelectorAll("#yearTasks input[type=checkbox]").length===2');
 await shot('terms','#yearPanel');
 await js('window.confirm=()=>false;document.querySelectorAll("#yearTasks input[type=checkbox]").forEach(e=>e.click());true');
 await click('#yearCopy');assert.equal(await js('JSON.parse(localStorage.getItem("work-dash-v2")).events.length'),1);
 await js('window.confirm=()=>true;true');await click('#yearCopy');
 const copied=await js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 assert.equal(copied.events.length,2);assert.equal(copied.events[0].src,'복사 금지');assert.equal(copied.events[1].src,undefined);
 assert.deepEqual(copied.sheets.at(-1).rows,[['제목'],['']]);
 assert.equal(await js('document.querySelectorAll("#yearTasks input:checked").length'),0);
 await js('window.realDate=Date;true');
 for(const [day,selected,last] of [['2027-02-14',2026,2026],['2027-02-15',2026,2027],['2027-03-01',2027,2027],['2028-02-29',2027,2028]]){
  await click('#yearPanel summary');await wait(65);
  await js('window.Date=class extends realDate{constructor(...args){super(...(args.length?args:['+JSON.stringify(day+'T12:00:00')+']))}};true');
  await click('#yearPanel summary');await wait(80);
  assert.deepEqual(await js('Array.from([+document.querySelector("#workYear").value,+document.querySelector("#workYear option").value])'),[selected,last]);
 }
 await js('window.Date=realDate;window.confirm=()=>false;true');await goto('data-sheet');await click('[data-scope=all]');await click('[data-original]');
 // 대시보드 안에서 볼 때는 구글 창이 열리지 않는다. ‘원본으로 가기’로 연 뒤에는 로그아웃 전에 한 번 더 묻는다.
 await until('!!document.querySelector("#origGrid td[data-r]")');assert.equal(data.opened,undefined);
 await click('#origOpen');await wait(200);assert.equal(data.opened.length,1);
 await click('#logout');assert.equal(getLogout(),0);
 await js('window.confirm=()=>true;true');await click('#logout');await wait(130);assert.equal(getLogout(),1);
 console.log('PASS daily',width,'교사 첫 로그인·검색·즐겨찾기·공통 폴더·오프라인·제출·이월·로그아웃');
});
