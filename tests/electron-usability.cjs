'use strict';
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('usability',async({js,load,until,width,goto,wait,click,value,shot,today,c,data})=>{
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const visible=q=>js('!!document.querySelector('+JSON.stringify(q)+')?.offsetWidth');
 const log=msg=>console.log('PASS',width,msg);
 const date=n=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(220);
 // 칸 손잡이는 마우스를 올리기 전에도 눌린다. 다른 단추를 덮으면 그 단추를 누를 수 없다.
 assert.deepEqual(await js('('+function(){
  return [...document.querySelectorAll('#homeX [data-hk] .hgrip')].filter(g=>g.offsetWidth).flatMap(g=>{
   const q=g.getBoundingClientRect();
   return [...g.closest('[data-hk]').querySelectorAll('button,a,input,textarea,select,summary')].filter(o=>o!==g&&o.offsetWidth).filter(o=>{
    const z=o.getBoundingClientRect();
    return Math.min(q.right,z.right)-Math.max(q.left,z.left)>2&&Math.min(q.bottom,z.bottom)-Math.max(q.top,z.top)>2
   }).map(o=>g.dataset.hgrip+' 손잡이가 '+o.textContent.trim().slice(0,8)+' 덮음')
  })
 }.toString()+')()'),[]);
 // 알림 띠의 되돌리기 단추는 글자가 바탕과 구별되어야 한다.
 const undo=await js('actionToast("확인 문구","되돌리기","undo-later",()=>{});(()=>{const bar=document.getElementById("mini-toast"),b=bar.querySelector("button"),c=getComputedStyle(b),bg=c.backgroundColor;bar.hidden=true;return [c.color,/rgba\\(.*, 0\\)|transparent/.test(bg)?getComputedStyle(bar).backgroundColor:bg]})()');
 assert.notEqual(undo[0],undo[1]);
 // 채운 단추(새로 만들기 등)의 글자가 바탕색에 묻히지 않는다.
 const dim='('+function(){
  const lum=c=>{const m=c.match(/[\d.]+/g).map(Number),f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2])};
  return [...document.querySelectorAll('button.pri')].filter(e=>e.offsetWidth&&e.textContent.trim()&&!/rgba\(.*, 0\)|transparent/.test(getComputedStyle(e).backgroundColor)).filter(e=>{
   const c=getComputedStyle(e),a=lum(c.color),b=lum(c.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)<3
  }).map(e=>e.textContent.trim())
 }.toString()+')()';
 assert.deepEqual(await js(dim),[]);
 // 내가 올린 참여 조사의 ‘취합 보기’도 채운 단추다. 끝나는 시각 없이 ‘11:10~’로 적은 일정도 시간 칸을 따로 가진다.
 const open={events:[{cal:'school',date:today,kind:'일정',time:'11:10~',id:'open-end',title:'끝나는 시각 없는 협의',place:'회의실'},
   {cal:'school',date:today,kind:'일정',time:'',ttxt:'1~2교시',id:'slot-range',title:'교시로 적은 연수',place:'강당'}],
  polls:[{id:'own-poll',title:'합성 참여 조사',type:'회의',date:date(3),time:'14:00',place:'회의실',deadline:date(1),targets:['나'],answers:{},owner:'나'}],ui:{emptyStart:1,design:'P'}};
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(open))+');true');await load();await wait(350);
 if(width>=700){
  const row=await js('(()=>{const n=[...document.querySelectorAll("#homeX .planner .ev2 .event-name")].find(e=>e.textContent==="끝나는 시각 없는 협의");if(!n)return null;const l=n.closest(".event-lines");const at=l.querySelector(".evT");return [at?.textContent||"",!!at&&at.getBoundingClientRect().height<30&&n.getBoundingClientRect().height<40,l.querySelector(".event-info")?.textContent||""]})()');
  assert.deepEqual(row,['11:10~',true,'회의실'],'끝나는 시각 없는 일정 줄 '+JSON.stringify(row));
  // ‘1~2교시’는 시간 칸에 통째로 나오고 업무명과 겹치지 않는다.
  const slot=await js('(()=>{const n=[...document.querySelectorAll("#homeX .planner .ev2 .event-name")].find(e=>e.textContent==="교시로 적은 연수");if(!n)return null;const l=n.closest(".event-lines"),at=l.querySelector(".evT");return [at?.textContent||"",!!at&&at.getBoundingClientRect().right<=n.getBoundingClientRect().left,l.querySelector(".event-info")?.textContent||""]})()');
  assert.deepEqual(slot,['1~2교시',true,'강당'],'교시 구간 일정 줄 '+JSON.stringify(slot));
 }
 await goto('req-poll');
 assert.ok(await js('!!document.querySelector("#polls .polltools button[data-sum]")'),'내가 올린 조사의 취합 단추');
 assert.deepEqual(await js(dim),[]);
 await goto('home');
 const task={cal:'me',date:today,kind:'마감',done:false,time:'14:00',id:'target',title:'보고서 작성'};
 const seed={events:[task,...Array.from({length:17},(_,i)=>({...task,kind:'일정',date:date(i-15),id:'case'+i,title:'교육과정 협의 '+i}))],
  sheets:[{id:'ownTest',own:true,owner:'나',name:'내 표',live:false,rows:[['제목','장소'],['','']]},{id:'staff',name:'업무분장표',own:true,rows:[['이름','직위','부서','업무'],['예시담당','교사','교원','도서']]}],ui:{emptyStart:1,design:'P'}};
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(seed))+');true');await load();await wait(350);
 const mobile=width<700;
 if(mobile){
  const [ink,paper]=await js('(()=>{const s=getComputedStyle(document.querySelector("[data-mnew]"));return [s.color,s.backgroundColor]})()');
  assert.ok(paper==='rgba(0, 0, 0, 0)'||paper==='rgb(255, 255, 255)','새로 만들기 바탕 '+paper);assert.notEqual(ink,'rgb(255, 255, 255)');
 }
 await click(mobile?'[data-mnew]':'#newbtn');
 await value('#mft','2월 30일 3시 회의');
 assert.equal(await js('document.querySelector("#mgo").disabled'),true);
 await value('#mft','내일 3시 회의');
 assert.ok(await js('document.querySelector("#mgo").textContent.includes("15:00")'));
 await shot('quick','#mform');await click('#mgo');await wait(150);
 const created=(await state()).events.find(x=>x.title==='회의');
 assert.equal(created.date,date(1));assert.equal(created.time,'15:00');
 log('빠른 입력 날짜와 시각 미리 확인, 없는 날짜 차단');
 if(mobile){await click('[data-pcview]');await wait(180)}
 await goto('home');await until('!!document.querySelector("#homeX [data-done=target]")');
 await click('#homeX [data-eid=target].taskOpen');
 assert.ok(await visible('#edgo'));assert.equal((await state()).events[0].done,false);
 assert.ok(await js('Array.from(document.getElementById("edowner").list.options).some(x=>x.value==="예시담당")'));
 await value('#edend','15:30');await value('#edplace','도서실');await value('#edowner','담당');await click('#edgo');
 const changed=(await state()).events[0];
 assert.deepEqual([changed.ttxt,changed.owner,changed.place],['14:00~15:30','담당','도서실']);
 await click('#evdelx');await click('#evdelx');assert.ok(!(await state()).events.some(x=>x.id==='target'));
 await click('#mini-toast .undo-delete');
 await click('#homeX [data-done=target]');assert.equal((await state()).events[0].done,true);
 await click('#mini-toast .undo-done');assert.equal((await state()).events[0].done,false);
 log('할 일 제목, 종료 시각·담당·장소, 삭제와 완료 취소');
 await value('#gsearch','교육과정협의');
 assert.equal(await js('document.querySelector("#sres [data-eid]").dataset.eid'),'case15');
 assert.ok(await js('document.querySelector("#sres summary").textContent.includes("7건")'));
 await value('#gsearch','도서실');await click('#sres [data-eid=target]');assert.ok(await visible('#edgo'));
 await click('#evdx');await value('#gsearch','없는가상일정');assert.ok(await js('document.querySelector("#sres").textContent.includes("찾은 것이 없어요")'));
 await click('#sclose');log('오늘 우선·공백 무시·더 보기·장소 검색에서 바로 열기');
 await goto('sched-cal');
 await value('#drop','다음 주 수요일 2시 반 강당에서 협의, 자료는 화요일까지 제출');
 await js('document.querySelector("#drop").dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key:"Enter",ctrlKey:true}));true');
 await until('document.querySelectorAll("#cands .cand").length===2');
 await wait(160);assert.ok(await js('document.querySelector("#reg").getBoundingClientRect().bottom<=innerHeight+1'));
 await click('#reg');await wait(70);
 assert.ok(await visible('#mini-toast .view-note'));await click('#mini-toast .view-note');log('쪽지 단축키, 두 건 등록과 달력 이동');
 await goto('sched-week');await click('.weekEntry summary');
 assert.equal(await js('document.querySelector("#wkfd").options.length'),7);
 await shot('week','#wkedit .wkh');log('주말 포함 주간업무');
 await js('window.previousWriter=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw new DOMException("test","QuotaExceededError")};true');
 await goto('set-repeat');await value('#rt','저장 실패 반복');await js('document.querySelector("#radd").requestSubmit();true');
 await goto('data-training');await click('#trnewbtn');await value('#trn','저장 실패 연수');await js('document.querySelector("#trnewf").requestSubmit();true');
 await js('Storage.prototype.setItem=window.previousWriter;true');
 await goto('data-sheet');await until('!!document.querySelector("#ownbox [data-or]")');
 const rows=async()=>(await state()).sheets.find(x=>x.id==='ownTest').rows;
 const paste=()=>js('('+function(){
  const dt=new DataTransfer();dt.setData('text/plain','사업\t회의실\n협의\t도서실');
  const field=document.querySelector('#ownbox input[data-or="1"][data-oc="0"]');
  field.focus();field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));return true
 }.toString()+')()');
 await paste();
 assert.equal((await rows())[2][1],'도서실');
 await js('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"z",ctrlKey:true,bubbles:true,cancelable:true}));true');
 assert.deepEqual(await rows(),seed.sheets[0].rows);
 await click('#sheetZoom');await paste();await click('#sheetWide .undo-paste');
 assert.deepEqual(await rows(),seed.sheets[0].rows);
 await click('#sheetZoom');
 await click('[data-owndr="1"]');await click('[data-owndr="1"]');assert.equal((await rows()).length,1);
 await click('[data-ownundo]');assert.deepEqual(await rows(),seed.sheets[0].rows);
 assert.doesNotMatch(JSON.stringify(await state()),/저장 실패 (반복|연수)/);
 log('붙여넣기와 줄 삭제 실행 취소, 저장 실패 격리');
 if(width===1366){
  c.getOwnerBrowserWindow().setContentSize(1366,768);
  const mine={events:[
   {...task,id:'late1',title:'지난 제출',time:'',date:'2020-01-02'},
   {...task,id:'meet1',title:'내 협의',kind:'일정',time:'23:58'},
   {...task,id:'due1',title:'오늘 제출',time:''}
  ],ui:{emptyStart:1,design:'P'}};
  await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(mine))+');true');
  await load();await goto('home');
  await until('!!document.querySelector(".evRow [data-done=meet1]")');
  assert.equal(await js('document.querySelectorAll("#homeX [data-done=meet1]").length'),1);
  assert.equal(await js('document.querySelector(".taskScroll [data-done]").dataset.done'),'late1');
  await click('.evRow [data-done=meet1]');
  assert.equal((await state()).events.find(e=>e.id==='meet1').done,true);
  await click('[data-eod]');assert.ok(await visible('#eod'));
  assert.equal(await js('document.querySelectorAll("#eod [data-done]").length'),2);
  await click('#eod [data-eodx]');assert.equal(await visible('#eod'),false);
  log('밀린 마감 먼저, 내 일정은 한 번만, 퇴근 전 확인');
  const busy={events:Array.from({length:18},(_,i)=>({...task,time:'',id:'task'+i,title:'실습 준비 '+i})),ui:{emptyStart:1,design:'P'}};
  await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(busy))+');true');
  const other=data.people.find(x=>x.id!==data.actor).id;
  data.requests=[1,2].map(i=>({id:'req'+i,author_id:other,title:'연수 참석 '+i,kind:'poll',revision:1,due:today}));
  data.answers=data.requests.map(r=>({request_id:r.id,respondent_id:data.actor,revision:1,answer:null}));
  await load();await goto('home');
  await until('document.querySelectorAll(".taskScroll [data-teamrow]").length===2');
  const top=()=>js('document.querySelector(".taskScroll").scrollTop');
  await until('!!document.querySelector(".taskBelow")?.offsetWidth');
  assert.match(await js('document.querySelector(".taskBelow").textContent'),/아래 \d+건 더/);
  assert.ok(!await visible('.teamhome'));
  await shot('tasks','#homeX .taskScroll');
  const overlap=await js('document.querySelector(".taskScroll").getBoundingClientRect().bottom-document.querySelector(".taskBelow").getBoundingClientRect().top');
  assert.ok(overlap<=1);
  assert.ok(await js('!document.querySelector(".plan-events [data-eid^=deadline-]")'));
  await click('.taskBelow');assert.ok(await top()>50);
  await click('#homeX [data-done=task7]');await wait(200);assert.ok(await top()>50);
  data.requests[0].revision++;data.requests[0].title='[취소] 연수 참석 1';
  await click('#teamRefresh');await until('document.querySelectorAll(".taskScroll [data-teamrow]").length===1');
  assert.ok(await top()>50);
  await click('#bell');await until('!!document.querySelector("[data-nkey^=cancel]")');
  assert.equal(await js('document.querySelectorAll("[data-nkey^=cancel]").length'),1);
  log('할 일 18건과 공동 요청 2건, 아래 건수·완료와 동기화 뒤 위치·취소 알림');
 }
});
