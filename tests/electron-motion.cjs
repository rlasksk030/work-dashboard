'use strict';
// 얹은 움직임(app/plain-motion.js)이 자료와 화면을 바꾸지 않고, 끌 수 있는지 본다. 가상 자료만 쓴다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
// 검사하는 PC가 '동작 줄이기'를 켜 두었어도 움직임을 확인할 수 있게 한다.
require('electron').app.commandLine.appendSwitch('force-prefers-no-reduced-motion');
exercise('motion',async({width,js,c,load,wait,until,value,click,goto})=>{
 const phone=width<700;
 const start=async()=>{await load();await wait(500);await js('(()=>{const d=document.querySelector("#intro");if(d.open)d.close();return true})()')};
 await start();
 assert.equal(await js('typeof PlainKit'),'object');
 // 진짜로 누른 것처럼 보낸다. 코드로 부른 클릭에는 움직이지 않는다.
 const press=async q=>{const [x,y]=await js(`(()=>{const e=document.querySelector(${JSON.stringify(q)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [Math.round(r.left+Math.min(20,r.width/2)),Math.round(r.top+r.height/2)]})()`);
  for(const type of ['mouseDown','mouseUp'])c.sendInputEvent({type,x,y,button:'left',clickCount:1})};
 // 1. 접힌 것은 누르는 즉시 열림으로 바뀌고, 0.3초 뒤에는 움직임이 남지 않는다.
 await js(`(()=>{const d=document.createElement('details');d.id='foldTest';d.style.cssText='position:fixed;left:0;top:0;z-index:99999;background:#fff';d.innerHTML='<summary>제목</summary><div style="height:300px">속</div>';document.querySelector('${phone?'#mapp':'main'}').append(d);return true})()`);
 for(const open of [true,false]){
  await press('#foldTest>summary');await until('document.querySelector("#foldTest").open==='+open);await wait(500);
  assert.equal(await js('document.querySelector("#foldTest").folding?.playState'),'idle');
  const h=await js('document.querySelector("#foldTest").getBoundingClientRect().height');assert.ok(open?h>300:h<100,String(h));
 }
 await click('#foldTest>summary');assert.ok(await js('document.querySelector("#foldTest").getBoundingClientRect().height')>300);
 await js('document.querySelector("#foldTest").remove();true');
 // 2. 할 일을 끝내도 저장 결과는 전과 같고, 움직임이 끝나면 옮긴 흔적이 남지 않는다.
 await goto('more');await click('#resumeMenu');await click('#resumeMenu');await until('!!localStorage.getItem("work-dash-v2")');await goto('home');
 await js(`(()=>{const k='work-dash-v2',v=JSON.parse(localStorage.getItem(k)),d=new Date().toLocaleDateString('sv-SE');
  ['예산 정리','둘째 할 일','셋째 할 일'].forEach((t,i)=>v.events.push({id:'mo'+i,cal:'me',date:d,time:'',title:t,kind:'마감',from:'직접 입력',done:false}));localStorage.setItem(k,JSON.stringify(v));return true})()`);
 await start();
 const stored=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const list=phone?'#mapp':'#homeX';
 await until(`document.querySelectorAll('${list} [data-done^=mo]').length>=3`);
 await press(list+' [data-done=mo1]');
 for(let i=0;i<50&&!(await stored()).events.find(x=>x.id==='mo1').done;i++)await wait(40);
 assert.deepEqual((await stored()).events.filter(x=>/^mo/.test(x.id)).map(x=>x.done),[false,true,false]);
 await wait(900);
 assert.deepEqual(await js(`[...document.querySelectorAll('${list} [data-done^=mo],${list} [data-hk]')].map(x=>(x.closest('.moveDue')||x.closest('.tk')||x).style.transform).filter(Boolean)`),[]);
 if(!phone){
  // 3. 덜 친 글자와 첫소리로 일정과 메뉴를 찾고, 관리자 메뉴는 보여 주지 않는다.
  const found=()=>js('document.querySelector("#sres").textContent');
  for(const q of ['예사','ㅇㅅ']){
   await value('#gsearch',q);await until('!!document.querySelector("#sres [data-eid=mo0]")');
   assert.equal(await js('document.querySelector("#sres [data-menuhit]").getAttribute("href")'),'#data-budget');
  }
  await value('#gsearch','예산정');assert.match(await found(),/예산 정리/);
  await value('#gsearch','업무분장');assert.ok(!/찾은 것이 없어요/.test(await found()));
  await value('#gsearch','없는말입니다');assert.match(await found(),/찾은 것이 없어요/);
  await value('#gsearch','관리자 설정');assert.equal(await js('!!document.querySelector("#sres [data-menuhit=set-accounts]")'),false);
  await value('#gsearch','ㅇㅅ');
  await js('document.querySelector("#gsearch").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));true');
  await until('location.hash==="#data-budget"');assert.equal(await js('document.querySelector("#gsearch").value'),'');
 }
 // 4. 예산은 움직임이 끝나면 꼭 맞는 금액이 남는다.
 await goto('data-budget');
 const add=async(name,won)=>{await js(`(()=>{const f=document.querySelector('[data-bnew=cls]');f.n.value='${name}';f.b.value='${won}';return true})()`);
  if(phone)await click('[data-bnew=cls] button');else await press('[data-bnew=cls] button')};
 const left='document.querySelector("#bview .b-cls .kpi.r .big").textContent',top='document.querySelector("#balanceTop").textContent';
 await add('학급운영비',300000);await until(left+'==="300,000원"');
 await add('학습준비물',90000);await until(left+'==="390,000원"');
 await until(top+'.includes("390,000원")');
 // 5. 끄면 바로 바뀌고, 다시 켜도 기억한다.
 await js('document.querySelector("#stillMotion").click();true');
 await add('졸업 준비',200000);await until(left+'==="590,000원"');
 await load();await wait(300);assert.equal(await js('PlainKit.still()&&document.querySelector("#stillMotion").checked'),true);
});
