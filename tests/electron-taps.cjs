'use strict';
// 뒤에서 학교 서버와 맞추는 사이에 누른 단추가 버려지지 않고, 끝난 뒤 꼭 한 번만 처리되는지 본다. 가상 자료만 쓴다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('taps',async({width,js,load,wait,until,value,click,goto,data,actor,gate})=>{
 await load();await wait(400);await js('(()=>{const d=document.querySelector("#intro");if(d.open)d.close();window.asked=[];window.confirm=t=>{asked.push(t);return true};return true})()');
 if(width<700){await click('[data-mtab="all"]');await click('[data-mgo="req-team"]')}else await goto('req-team');
 // 서버로 가는 일이 0.7초 동안 없으면 다 끝난 것으로 본다(이어서 맞추기는 0.32초 뒤에 돈다).
 const calm=async()=>{for(let i=0;i<200;i++){if(gate.at&&Date.now()-gate.at>700)return;await wait(40)}throw Error('동기화가 끝나지 않음')};
 await calm();
 // 다음 동기화(또는 지정한 일)를 서버 답이 오기 전에 붙잡아 둔다. 돌려주는 함수를 부르면 풀린다.
 const hold=async(op='sync')=>{let free;const done=new Promise(r=>free=r);gate.entered=false;gate.hold={op,done};
  if(op==='sync')await js('dispatchEvent(new Event("focus"));true');
  return {in:async()=>{for(let i=0;i<100&&!gate.entered;i++)await wait(30);assert.ok(gate.entered,op+' 붙잡기')},free:async()=>{gate.hold=null;gate.at=Date.now();free();await calm()}}};
 const fill=async t=>{await value('#tfTitle',t);await click('#tfAll');await click('#tfSafe')};
 const count=op=>gate.ops.filter(x=>x===op).length;
 // 1. 서식은 기다리지 않고 바로 열리고, 보내기는 여러 번 눌러도 맞춘 뒤 한 번만 간다.
 let h=await hold();await h.in();
 await click('[data-teamnew=check]');assert.equal(await js('document.querySelector("#teamForm").hidden'),false);
 await fill('서식 제출');await click('#tfSend');await click('#tfSend');
 assert.match(await js('document.querySelector("#tfMessage").textContent'),/끝나면 바로 보낼게요/);assert.equal(count('newRequest'),0);
 await h.free();assert.equal(count('newRequest'),1);assert.equal(data.requests.length,1);assert.equal(await js('document.querySelector("#teamForm").hidden'),true);
 // 2. 기다리는 사이에 그만두면 보내지 않는다.
 h=await hold();await h.in();await click('[data-teamnew=check]');await fill('보내지 않을 요청');await click('#tfSend');await click('#tfCancel');await h.free();
 assert.equal(count('newRequest'),1);
 // 3. 응답도 한 번만 간다.
 await until('!!document.querySelector("#teamRequests [data-reply=done]")');
 h=await hold();await h.in();for(let i=0;i<3;i++)await click('#teamRequests [data-reply=done]');assert.equal(count('answer'),0);await h.free();
 assert.equal(count('answer'),1);assert.equal(data.answers.find(a=>a.respondent_id===actor).answer,'done');
 // 4. 기다리는 사이에 다른 PC에서 바뀐 내용을 받으면, 옛 내용이 아니라 새 내용으로 처리한다.
 h=await hold();await h.in();await click('[data-requestpause]');Object.assign(data.requests[0],{title:'다른 PC에서 고친 제목',revision:5});await js('asked.length=0;true');await h.free();
 assert.equal(count('editRequest'),1);assert.equal(data.requests[0].title,'[취소] 다른 PC에서 고친 제목');assert.equal((await js('asked.slice()')).length,1);
 // 5. 저장하는 중에 새 서식을 누르면, 저장이 끝난 뒤에 열리고 방금 연 서식이 닫히지 않는다.
 await click('[data-teamnew=check]');await fill('두 번째 요청');h=await hold('newRequest');await click('#tfSend');await h.in();
 assert.equal(await js('document.querySelector("#tfSend").disabled'),true);await click('[data-teamnew=poll]');await h.free();
 assert.equal(count('newRequest'),2);assert.equal(await js('document.querySelector("#teamForm").hidden'),false);assert.equal(await js('document.querySelector("#tfHeading").textContent'),'참여 조사');
 assert.equal(await js('document.querySelector("#tfTitle").value'),'');assert.equal(await js('document.querySelector("#tfSend").disabled'),false);await click('#tfCancel');
 // 6. 지우기는 물어본 뒤에 한 번만 간다. 물음에 아니라고 하면 지우지 않는다.
 h=await hold();await h.in();await js('window.confirm=t=>{asked.push(t);return false};true');await click('[data-requestremove]');await h.free();assert.equal(count('deleteRequest'),0);
 h=await hold();await h.in();await js('window.confirm=()=>true;true');await click('[data-requestremove]');assert.equal(count('deleteRequest'),0);await h.free();
 assert.equal(count('deleteRequest'),1);assert.deepEqual(data.requests.map(r=>r.title),['두 번째 요청']);
 console.log('PASS taps',width,'동기화 중에 누른 단추 이어서 처리');
});
