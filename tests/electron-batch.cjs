'use strict';
// 방금 넣은 묶음에서 일부만 빼기. 쪽지와 계획서를 가상 자료로 넣고, 고른 것만 빠지는지 저장된 자료로 본다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('batch',async({js,load,until,width,click,value,goto,shot,wait})=>{
 await load();await wait(220);
 if(await js('document.querySelector("#intro").open'))await click('#introOK');
 if(width<700&&await js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await click('[data-pcview]');await wait(180)}
 await js('window.confirm=()=>true;true');
 // 처음에는 저장된 것이 없다. 자동 등록을 껐다 켜서 한 번 저장하게 한다.
 await goto('sched-cal');await click('#auto');await click('#auto');
 const key=await js('Object.keys(localStorage).sort((a,b)=>localStorage[b].length-localStorage[a].length)[0]');
 const state=()=>js('JSON.parse(localStorage['+JSON.stringify(key)+'])');
 // 화면이 들고 있는 자료를 바로 고친다(넣은 뒤에 바뀐 상황을 만들 때만 쓴다).
 const mark=(type,id,k,v)=>js('batchFind('+JSON.stringify({type,id})+')['+JSON.stringify(k)+']='+JSON.stringify(v)+';true');
 // 쉬는 날이면 등록 전에 한 번 묻는다. 언제 돌려도 같도록 다음 해 3월 둘째 주 화요일부터의 평일만 쓴다.
 const base0=new Date(Date.UTC(new Date().getFullYear()+1,2,8));base0.setUTCDate(8+(9-base0.getUTCDay())%7);
 const day=n=>new Date(+base0+n*86400000).toISOString().slice(0,10),ko=d=>+d.slice(0,4)+'년 '+ +d.slice(5,7)+'월 '+ +d.slice(8)+'일';
 const text=q=>js('document.querySelector('+JSON.stringify(q)+')?.textContent||""');
 const rows=()=>js('[...document.querySelectorAll("#batchRows label")].map(l=>[l.querySelector("b").textContent,l.querySelector("input").checked,l.querySelector("input").disabled])');
 const untick=name=>js('(()=>{const l=[...document.querySelectorAll("#batchRows label")].find(l=>l.querySelector("b").textContent.includes('+JSON.stringify(name)+'));l.querySelector("input").click();return true})()');
 const open=async()=>{await click('[data-batch]');await until('!!document.querySelector("#batchRows")')};
 const drop=async()=>{await click('#sheetAccept');await wait(150)};
 const failing=on=>js(on?'window.write=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw new DOMException("full","QuotaExceededError")};true':'Storage.prototype.setItem=window.write;true');
 // 쪽지 하나에서 세 건
 await goto('sched-cal');
 const base=await state(),was=base.events.length;
 const note=ko(day(0))+' 14:00 별빛 독서 협의회입니다.\n'+ko(day(1))+'까지 별빛 독서 결과표 제출해 주세요.\n'+ko(day(2))+'까지 도서 목록표 제출해 주세요.\n따로 챙기실 것은 없습니다.';
 await value('#drop',note);await click('#extract');await until('document.querySelectorAll("#cands .cand").length===3');
 // 둘째는 행사 뒤의 마감이라 묻는다. 직접 고르면 그 판단을 배운다.
 await js('document.querySelectorAll("#cands .cand")[1].querySelector("input[type=checkbox]").click();true');
 await click('#reg');await until('!!document.querySelector("#undoNote")');
 let s=await state(),made=s.events.slice(was);
 assert.equal(made.length,3);assert.ok(made.some(e=>e.oks?.some(k=>k.startsWith('s:'))),'문장을 배웠다 '+JSON.stringify(made.map(e=>e.oks)));
 assert.match(await text('#mini-toast'),/달력에서 보기.*방금 넣은 3건 보기/);
 const logs=s.logs.length;
 // 고르지 않으면 뺄 수 없다. 저장하지 못하면 하나도 바뀌지 않는다.
 await open();assert.equal(await js('document.querySelector("#sheetAccept").disabled'),true);
 await untick('도서 목록표');assert.equal(await text('#sheetAccept'),'1건 빼기');await shot('note','#sheetDialog');
 const kept=await state();await failing(true);await drop();await failing(false);
 assert.match(await text('#sheetError'),/저장하지 못해 그대로/);assert.deepEqual(await state(),kept);
 await drop();s=await state();made=s.events.slice(was);
 assert.deepEqual(made.map(e=>/도서/.test(e.title)),[false,false]);
 assert.ok(made.every(e=>!e.oks?.some(k=>k.startsWith('s:'))),'하나라도 빼면 문장은 배우지 않는다');
 assert.equal(s.logs.length,logs);assert.deepEqual(s.logs[0].eids,made.map(e=>e.id));assert.equal(s.logs[0].titles.length,2);
 assert.equal(await js('!!document.querySelector("#okNote")'),false);
 assert.match(await text('#cands'),/방금 넣은 2건 보기 그중 ‘.*도서 목록표.*’은\(는\) 뺐어요/);
 // 넣은 뒤에 완료 표시처럼 바뀐 것은 빼지 못하게 잠근다.
 await mark('event',made[1].id,'done',true);
 await open();assert.deepEqual((await rows()).map(r=>r[2]),[false,true]);assert.match(await text('#batchRows'),/넣은 뒤에 바뀌어/);
 await click('#sheetCancel');
 await mark('event',made[1].id,'done',false);
 // 일부를 뺀 뒤에도 남은 것 전체의 등록 취소가 된다.
 await click('#undoNote');s=await state();assert.equal(s.events.length,was);assert.equal(s.logs.length,base.logs.length);
 await click('#clear');
 // 날짜 보정: 고친 날짜를 배운 일정을 빼면 그 배움도 되돌아온다.
 const count=async()=>(await js('JSON.parse(localStorage.getItem("work-dash-v2-date-model-v1"))'))?.count||0;
 const year=new Date().getFullYear()+2,first=new Date(Date.UTC(year,3,1));first.setUTCDate(1+(2-first.getUTCDay()+7)%7);
 const at=i=>new Date(+first+i*86400000).toISOString().slice(0,10);
 await value('#drop',at(0)+' 독서 연수입니다. 현장 사진은 목요일까지 제출');await click('#extract');await until('document.querySelectorAll("#cands .cand").length===2');
 const box='[data-ci="1"][data-k=date]';await value(box,at(2));await js('document.querySelector(\''+box+'\').dispatchEvent(new Event("change",{bubbles:true}));true');
 await click('#reg');await until('!!document.querySelector("#undoNote")');assert.equal(await count(),1);
 await open();await untick('사진');await drop();assert.equal(await count(),0);
 console.log('PASS',width,'쪽지: 고른 것만 빼기, 저장 실패, 바뀐 것 보호, 남은 것 등록 취소, 배운 것 되돌리기');
 // 계획서: 일정과 담당자 할 일. 일정을 빼면 딸린 할 일도 함께 고른다.
 await goto('data-plan');const b4=await state();
 await value('#plantext','별빛 축제 운영 계획\n일시\t추진 내용\t담당\n'+[0,1,2].map((n,i)=>day(n).replace(/-/g,'. ')+'.\t'+['안내장 만들기','음향 점검','무대 정리'][i]+'\t나').join('\n'));
 await click('#plantextgo');await wait(300);
 // 분명한 계획서는 저절로 등록된다.
 if(await js('!!document.querySelector("#planreg")'))await click('#planreg');await until('!!document.querySelector("#plansend [data-batch]")');
 s=await state();const evs=s.events.length-b4.events.length,items=s.checklists[0].items.length;
 assert.equal(s.plans.length,b4.plans.length+1);assert.ok(evs>=3&&items>=3);
 assert.match(await text('#mini-toast'),new RegExp('방금 넣은 '+(evs+items)+'건 보기'));
 await click('#mini-toast button');await until('!!document.querySelector("#batchRows")');
 await untick('음향 점검');assert.equal((await rows()).filter(r=>!r[1]).length,2,'딸린 할 일도 함께 고른다');await shot('plan','#sheetDialog');await drop();
 s=await state();assert.equal(s.events.length,b4.events.length+evs-1);assert.equal(s.checklists[0].items.length,items-1);
 assert.ok(!JSON.stringify([s.events.slice(b4.events.length),s.checklists[0].items]).includes('음향 점검'));
 assert.equal(s.plans[0].eids.length,evs-1);assert.deepEqual(s.plans[0].eids.filter(id=>!s.events.some(e=>e.id===id)),[]);
 // 이미 보낸 할 일은 빼지 않는다.
 await mark('item',s.checklists[0].items[0].id,'sent','2026-01-01T00:00:00.000Z');
 await open();assert.equal((await rows()).filter(r=>r[2]).length,1);assert.match(await text('#batchRows'),/이미 보낸 할 일/);await click('#sheetCancel');
 await js('delete batchFind('+JSON.stringify({type:'item',id:s.checklists[0].items[0].id})+').sent;true');
 // 모두 빼면 만든 배정표와 계획서도 남지 않는다. 다른 자료는 그대로다.
 await open();for(const [name] of await rows())if(await js('[...document.querySelectorAll("#batchRows label")].find(l=>l.querySelector("b").textContent==='+JSON.stringify(name)+'&&l.querySelector("input").checked)!=null'))await js('[...document.querySelectorAll("#batchRows label")].find(l=>l.querySelector("b").textContent==='+JSON.stringify(name)+'&&l.querySelector("input").checked).querySelector("input").click();true');
 await drop();s=await state();
 assert.deepEqual([s.events,s.checklists,s.plans],[b4.events,b4.checklists,b4.plans]);
 console.log('PASS',width,'계획서: 일정과 딸린 할 일 빼기, 보낸 것 보호, 모두 빼면 처음으로');
});
