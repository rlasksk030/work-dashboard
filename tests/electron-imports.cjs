'use strict';
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('imports',async({js,load,until,width,goto,wait,click,value,shot,today})=>{
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const visible=sel=>js('!!document.querySelector('+JSON.stringify(sel)+')?.offsetWidth');
 const pc=async()=>{if(await visible('[data-pcview]')){await click('[data-pcview]');await wait(160)}};
 const log=label=>console.log('PASS',width,label);
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(200);
 const e={cal:'school',kind:'일정',date:today,owner:'나',time:'14:30',sec:'업무',done:false,title:'자료 확인',id:'case1'};
 const sat=new Date(today+'T00:00:00Z');sat.setUTCDate(sat.getUTCDate()+6-(sat.getUTCDay()||7));
 const saturday=sat.toISOString().slice(0,10);
 const prev=new Date(today+'T00:00:00Z');prev.setUTCDate(prev.getUTCDate()-1);
 // 예전 판의 예시 참여 조사가 답을 고친 채 남아 있던 자료: 예시와 같은 조사와 딸린 일정만 지우고, 직접 만든 조사는 둔다.
 const fake={id:'oldsample01',title:'교육복지 협의회',type:'회의',date:today,time:'15:30',place:'교무실',deadline:today,targets:['나','문윤슬','윤가온','한도윤','배마루'],answers:{'윤가온':'가능','한도윤':'불가','나':'가능'},owner:'나'};
 const mine={...fake,id:'myownpoll01',title:'교육복지 협의회',place:'회의실',targets:['나']};
 const put=(state,extra='')=>js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(state))+');'+extra+';true');
 const ids=async()=>(await state()).events.map(x=>String(x.id));
 const keptLog=()=>js('JSON.parse(localStorage.getItem("work-dash-removed-examples")||"[]")');
 // 딸린 일정은 제목·날짜·시각을 고치지 않은 것만 함께 지운다. 고쳐 쓴 일정은 조사와의 연결만 풀고 남긴다. 조사와 무관한 일정은 그대로다.
 const old={events:[e,{...e,id:'pollev',title:'교육복지 협의회',time:'15:30',poll:'oldsample01'},{...e,id:'edited',title:'가을 연수',date:'2029-08-22',place:'새 장소',poll:'oldsample01'},
  {...e,id:'myev',title:'내 협의회',poll:'myownpoll01'}],polls:[fake,mine],ui:{emptyStart:1}};
 await put(old,'localStorage.removeItem("work-dash-removed-examples")');
 await load();await wait(300);
 assert.deepEqual((await state()).polls.map(p=>p.id),['myownpoll01']);
 assert.deepEqual(await ids(),['case1','edited','myev']);
 const edited=(await state()).events.find(x=>x.id==='edited');
 assert.equal(edited.poll,undefined);assert.equal(edited.title,'가을 연수');assert.equal(edited.date,'2029-08-22');assert.equal(edited.place,'새 장소');
 assert.deepEqual((await keptLog()).at(-1).events.map(x=>x.id),['pollev']);
 // 다시 열어도 더 지우지 않는다.
 await load();await wait(200);assert.deepEqual(await ids(),['case1','edited','myev']);log('남아 있던 예시 조사 지움, 고쳐 쓴 일정은 남김');
 // 조사 번호가 없으면 일정과의 연결을 알 수 없다. 조사만 지우고 번호 없는 일정은 건드리지 않는다.
 const {id:_,...noId}=fake;
 await put({events:[e,{...e,id:'one',title:'개인 일정 하나'},{...e,id:'two',title:'개인 일정 둘'}],polls:[noId],ui:{emptyStart:1}});
 await load();await wait(300);
 assert.equal((await state()).polls.length,0);assert.deepEqual(await ids(),['case1','one','two']);
 // 번호가 겹치면 예시와 같은 조사만 지우고, 같은 번호의 다른 조사와 그 번호의 일정은 둔다.
 await put({events:[{...e,id:'dupev',title:'교육복지 협의회',time:'15:30',poll:'oldsample01'}],polls:[fake,{...mine,id:'oldsample01'}],ui:{emptyStart:1}});
 await load();await wait(300);
 assert.deepEqual((await state()).polls.map(p=>p.place),['회의실']);assert.deepEqual(await ids(),['dupev']);log('번호 없는 조사·겹친 번호에서도 다른 일정은 남김');
 // 지난 판(v0.1.59)이 잘못 치운 것은 따로 적어 둔 기록에서 한 번만 되살린다: 번호 없는 일정, 고쳐 쓴 일정, 번호가 겹친 다른 조사.
 const wrong=[{at:'2026-12-24T04:30:00.000Z',polls:[noId],events:[{...e,id:'one',title:'개인 일정 하나'},{...e,id:'two',title:'개인 일정 둘'}]},
  {at:'2026-12-24T04:31:00.000Z',polls:[fake],events:[{...e,id:'pollev',title:'교육복지 협의회',time:'15:30',poll:'oldsample01'},{...e,id:'edited',title:'가을 연수',date:'2029-08-22',poll:'oldsample01'}]},
  {at:'2026-12-24T04:32:00.000Z',polls:[fake,{...mine,id:'oldsample01'}],events:[]}];
 await put({events:[e],polls:[],ui:{emptyStart:1}},'localStorage.setItem("work-dash-removed-examples",'+JSON.stringify(JSON.stringify(wrong))+')');
 await load();await wait(300);
 assert.deepEqual(await ids(),['case1','one','two','edited']);
 assert.equal((await state()).events.find(x=>x.id==='edited').poll,undefined);
 assert.deepEqual((await state()).polls.map(p=>p.place),['회의실']);
 assert.ok((await keptLog()).every(r=>r.mended===1));
 await load();await wait(200);assert.deepEqual(await ids(),['case1','one','two','edited']);log('지난 판이 잘못 치운 일정 되살림');
 // v0.1.60·61은 제목·날짜·시각만 같으면 장소·담당·끝 시각을 고친 일정도 예시로 보고 치웠다. 이제는 연결만 풀고 남긴다.
 const movedEv={...e,id:'moved',title:'교육복지 협의회',time:'15:30',poll:'oldsample01',place:'새 회의실',owner:'가상가',ttxt:'15:30~17:00'};
 const sameEv={...e,id:'pollev',title:'교육복지 협의회',time:'15:30',poll:'oldsample01'};
 await put({events:[e,movedEv,sameEv],polls:[fake],ui:{emptyStart:1}},'localStorage.removeItem("work-dash-live-v1");localStorage.removeItem("work-dash-removed-examples")');
 await load();await wait(300);
 assert.deepEqual(await ids(),['case1','moved']);
 {const m=(await state()).events.find(x=>x.id==='moved');assert.deepEqual([m.poll===undefined,m.place,m.owner,m.ttxt],[true,'새 회의실','가상가','15:30~17:00'])}
 {const r=(await keptLog()).at(-1);assert.deepEqual([r.v,r.space,r.events.map(x=>x.id).join()],[3,'work-dash-v2','pollev'])}
 log('장소·담당·끝 시각만 고친 일정은 남김');
 // 그때 치운 것은 기록에서 한 번 되살린다(이미 한 번 본 기록과 v0.1.60·61이 적은 기록 모두). 그대로인 예시 일정은 되살리지 않는다.
 const lost=[{v:2,at:'2026-12-24T07:00:00.000Z',polls:[fake],events:[movedEv,sameEv]},{at:'2026-12-24T04:31:00.000Z',mended:1,polls:[fake],events:[{...movedEv,id:'moved2',place:'강당'},{...e,id:'gone',title:'이미 되살린 일정'}]}];
 const lostJs='localStorage.setItem("work-dash-removed-examples",'+JSON.stringify(JSON.stringify(lost))+')';
 await put({events:[e],polls:[],ui:{emptyStart:1}},lostJs);
 await load();await wait(300);
 assert.deepEqual(await ids(),['case1','moved','moved2']);
 assert.ok((await state()).events.every(x=>x.poll===undefined));
 assert.ok((await keptLog()).every(r=>r.mended3===1));
 await load();await wait(200);assert.deepEqual(await ids(),['case1','moved','moved2']);
 assert.equal(await js('document.getElementById("mendBlock").hidden'),true);log('고쳤는데도 치워진 일정 되살림');
 // 이 PC에 공간이 둘이고 기록에 어느 공간의 것인지 적혀 있지 않으면 알아서 넣지 않는다. 설정 › 백업에서 고른다.
 const two='localStorage.setItem("work-dash-live-v1",JSON.stringify({events:[],ui:{}}));'+lostJs;
 await put({events:[e],polls:[],ui:{emptyStart:1}},two);
 await load();await wait(300);
 assert.deepEqual(await ids(),['case1']);
 assert.equal(await js('document.getElementById("mendBlock").hidden'),false);
 assert.match(await js('document.getElementById("mendNote").textContent'),/2건/);
 // ‘이 공간의 것이 아니에요’를 누르면 넣지 않고, 이 공간에서는 다시 묻지 않는다. 기록은 남는다.
 await js('document.getElementById("mendSkip").click();true');await wait(150);
 assert.deepEqual(await ids(),['case1']);assert.equal(await js('document.getElementById("mendBlock").hidden'),true);
 await load();await wait(300);assert.deepEqual(await ids(),['case1']);assert.equal(await js('document.getElementById("mendBlock").hidden'),true);
 assert.equal((await keptLog()).length,2);assert.ok((await keptLog()).every(r=>!r.mended3));
 // ‘이 공간에 되살리기’를 누르면 그때 넣는다.
 await put({events:[e],polls:[],ui:{emptyStart:1}},two);
 await load();await wait(300);
 await js('document.getElementById("mendHere").click();true');await wait(200);
 assert.deepEqual(await ids(),['case1','moved','moved2']);assert.equal(await js('document.getElementById("mendBlock").hidden'),true);
 await load();await wait(200);assert.deepEqual(await ids(),['case1','moved','moved2']);
 await js('localStorage.removeItem("work-dash-live-v1");true');log('공간이 둘이면 되살릴 곳을 고르게 함');
 {
  const setLog=list=>'localStorage.setItem("work-dash-removed-examples",'+JSON.stringify(JSON.stringify(list))+')';
  const live='localStorage.setItem("work-dash-live-v1",JSON.stringify({events:[],ui:{}}));';
  // 같은 일정이 두 기록에 적혀 있어도 한 번만 되살린다.
  await put({events:[e],polls:[],ui:{emptyStart:1}},setLog([{v:2,at:'2026-12-24T07:00:00.000Z',polls:[fake],events:[movedEv]},{v:2,at:'2026-12-24T07:05:00.000Z',polls:[fake],events:[movedEv]}]));
  await load();await wait(300);
  assert.deepEqual(await ids(),['case1','moved']);
  await load();await wait(200);assert.deepEqual(await ids(),['case1','moved']);log('두 번 적힌 일정은 한 번만 되살림');
  // 공간이 둘일 때, 이 공간에 번호와 내용이 같은 일정이 이미 있으면 넣을 것이 없다. 그래도 기록은 끝내지 않는다(다른 공간의 것일 수 있다).
  const one=[{v:2,at:'2026-12-24T07:00:00.000Z',polls:[fake],events:[movedEv]}];
  const {poll:_p,...movedPlain}=movedEv;
  await put({events:[e,movedPlain],polls:[],ui:{emptyStart:1}},live+setLog(one));
  await load();await wait(300);
  assert.equal(await js('document.getElementById("mendBlock").hidden'),true);
  assert.ok((await keptLog()).every(r=>!r.mended3));
  // 번호만 같고 제목이 다른 일정은 다른 일정이다. 되살릴 것으로 보여 주고, 넣을 때는 새 번호로 넣어 둘 다 남긴다.
  await put({events:[e,{...e,id:'moved',title:'번호만 같은 다른 일정'}],polls:[],ui:{emptyStart:1}},live+setLog(one));
  await load();await wait(300);
  assert.equal(await js('document.getElementById("mendBlock").hidden'),false);
  assert.equal(await js('document.querySelectorAll("#mendList input").length'),1);
  await js('document.getElementById("mendHere").click();true');await wait(200);
  {const got=(await state()).events;
   assert.deepEqual(got.map(x=>x.title).sort(),[e.title,'번호만 같은 다른 일정',movedEv.title].sort());
   assert.equal(new Set(got.map(x=>String(x.id))).size,3)}
  log('번호만 같은 다른 일정은 덮지 않음');
  // 한 건씩 골라 되살린다. 제목이 같아도 장소로 구별해 보여 주고, 고르지 않은 것은 그대로 남는다.
  await put({events:[e],polls:[],ui:{emptyStart:1}},live+setLog([{v:2,at:'2026-12-24T07:00:00.000Z',polls:[fake],events:[movedEv]},{v:2,at:'2026-12-24T07:05:00.000Z',polls:[fake],events:[{...movedEv,id:'moved2',place:'강당'}]}]));
  await load();await wait(300);
  assert.equal(await js('document.querySelectorAll("#mendList input").length'),2);
  assert.match(await js('document.getElementById("mendList").textContent'),/새 회의실[\s\S]*강당/);
  await js('document.querySelectorAll("#mendList input")[1].click();true');
  await js('document.getElementById("mendHere").click();true');await wait(200);
  assert.deepEqual(await ids(),['case1','moved']);
  assert.equal(await js('document.querySelectorAll("#mendList input").length'),1);
  // 남은 것을 ‘아니에요’로 뺀 뒤 옛 기록이 하나 더 보여도, 뺀 것은 따라 들어가지 않는다(보이는 건수와 넣는 건수가 같다).
  await js('document.getElementById("mendSkip").click();true');await wait(150);
  assert.equal(await js('document.getElementById("mendBlock").hidden'),true);
  await js('(()=>{const k=JSON.parse(localStorage.getItem("work-dash-removed-examples"));k.push('+JSON.stringify({v:2,at:'2026-12-24T07:09:00.000Z',polls:[fake],events:[{...movedEv,id:'moved3',place:'과학실'}]})+');localStorage.setItem("work-dash-removed-examples",JSON.stringify(k));return true})()');
  await load();await wait(300);
  assert.match(await js('document.getElementById("mendNote").textContent'),/1건/);
  await js('document.getElementById("mendHere").click();true');await wait(200);
  assert.deepEqual(await ids(),['case1','moved','moved3']);
  // 두 공간에서 모두 ‘아니에요’를 고른 기록은 숨기기만 하지 않고 ‘다시 보기’로 꺼낼 수 있게 한다.
  await js('(()=>{const k=JSON.parse(localStorage.getItem("work-dash-removed-examples"));for(const r of k)if(r.skip)r.skip=[...new Set([...r.skip,"work-dash-live-v1"])];localStorage.setItem("work-dash-removed-examples",JSON.stringify(k));return true})()');
  await load();await wait(300);
  assert.deepEqual(await js('[document.getElementById("mendBlock").hidden,document.getElementById("mendAgain").hidden,document.getElementById("mendHere").hidden]'),[false,false,true]);
  await js('document.getElementById("mendAgain").click();true');await wait(150);
  assert.equal(await js('document.querySelectorAll("#mendList input").length'),1);
  assert.deepEqual(await js('[document.getElementById("mendAgain").hidden,document.getElementById("mendHere").hidden]'),[true,false]);
  await js('localStorage.removeItem("work-dash-live-v1");true');log('한 건씩 골라 되살리고, 뺀 것은 따라 들어가지 않음');
 }
 // 백업의 조사 번호가 없거나 겹치면 번호를 새로 매기고 몇 개인지 알린다.
 assert.deepEqual(await js(`(()=>{const v=parseBackup(JSON.stringify({events:[],sheets:[],polls:[{targets:[],answers:{}},{id:'a',targets:[],answers:{}},{id:'a',targets:[],answers:{}}]}));return [parseBackup.pollFixed,new Set(v.polls.map(p=>p.id)).size,v.polls[1].id]})()`),[2,3,'a']);
 await js('localStorage.removeItem("work-dash-removed-examples");true');
 const data={events:[e,{...e,id:'sat',date:saturday,title:'주말 회의'},{...e,cal:'me',kind:'마감',id:'due',title:'자료 제출',date:prev.toISOString().slice(0,10)}],ui:{emptyStart:1}};
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(data))+');true');
 await load();await wait(400);
 const due=width<700?'#mapp .moveDue button[data-later]':'#homeX .moveDue button[data-later]';
 // 마우스를 쓰고 오늘 화면이 넓으면(42rem부터) 그 줄에 마우스를 올리거나 키보드로 들어갔을 때만 ‘내일로’가 보인다(담백 디자인 2번).
 // 좁으면 늘 보인다. Windows 검사 서버는 모니터가 작아 1366으로 띄운 창도 좁아지므로, 적어 둔 너비가 아니라 실제 너비로 가린다.
 const [real,tuck]=await js(`(()=>{const h=document.getElementById('homeX'),c=getComputedStyle(h),rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
  return [innerWidth,matchMedia('(hover:hover)').matches&&h.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight)>=42*rem]})()`);
 if(width>=700){assert.equal(await visible(due),!tuck,'줄에 들어가기 전 · 창 '+real);log('미루기 단추는 '+(tuck?'줄에 들어가면 보임':'늘 보임')+' · 창 '+real)}
 await js('document.querySelector('+JSON.stringify(due)+').focus();true');
 assert.ok(await visible(due),due);
 await shot('postpone',due);
 await click(due);await wait(200);
 assert.notEqual((await state()).events.at(-1).date,data.events[2].date);
 await click('.undo-later');assert.equal((await state()).events.at(-1).date,data.events[2].date);
 log('오늘에서 바로 미루고 복구');
 await pc();await goto('info-works');await value('#wknew [name=n]','운영 지원');await click('#wknew button');
 assert.deepEqual((await state()).works[0].keys,[]);
 await js('(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2"));delete s.works[0].keys;localStorage.setItem("work-dash-v2",JSON.stringify(s))})()');
 await load();await wait(360);await pc();
 await until('!!document.querySelector("#deskTime").textContent');
 await until('document.querySelector(".localbadge").dataset.connected==="true"');
 await goto('sched-cal');await click('#today');await wait(120);await click('#dayview [data-eid="case1"]');
 assert.equal(await js('document.activeElement.id'),'evdx');await goto('sched-week');
 assert.equal(await visible('#evd'),false);log('예전 업무로 다시 열어 시계·공동 업무·상세·메뉴 전환 확인');
 await click('[data-wkgo="0"]');await wait(100);
 assert.ok(await visible('#wkedit .weekend [data-eid=sat]'));
 await shot('saturday','#wkedit .weekend');
 await click('[data-wkmonth]');await until('document.querySelector(".calbar").offsetWidth>0');await wait(100);
 assert.equal(await js('location.hash'),'#sched-week');
 assert.equal(await js('document.querySelector(".calbar [data-cv=month]").getAttribute("aria-pressed")'),'true');
 assert.ok(await js('!!document.querySelector("#g-one .owe [data-eid=sat]")'));
 assert.ok(await js('document.querySelector("#g-one .omd").offsetHeight>=32'));
 await click('#g-one .omd');await until('document.querySelector("#wkedit").offsetWidth>0');
 assert.ok(await js('!!document.querySelector("#wkedit .wktab")'));
 log('주간업무 주말과 월간 날짜 터치 영역 확인');
 await goto('data-plan');
 await value('#plantext','교원 연수 계획\n일시\t업무 내용\t담당\n2028. 2. 30.\t점검\t나\n2028. 4. 12.~4. 13.\t실습\t나\n2028. 4. 15.\t운영 취소\t나');
 await click('#plantextgo');await wait(150);
 const a=await js('Array.from(document.querySelectorAll("#planconf [data-pe][type=date]"),e=>e.value)');
 assert.deepEqual(a,['','2028-04-12','2028-04-13','2028-04-15']);
 assert.equal(await js('document.querySelectorAll("#planconf input:checked").length'),0);
 await click('[data-pe="1"][data-pk="on"]');await click('[data-pe="2"][data-pk="on"]');await click('#planreg');
 assert.deepEqual((await state()).events.filter(x=>x.plan).map(x=>x.date),a.slice(1,3));log('기간을 나눠 고른 날만 등록');
 // 확인표에서 시작 시각을 고치면 그 아래의 시간 글도 같이 바뀐다. 끝보다 늦게 고치면 끝 시각을 빼고 그렇게 알린다.
 // 자동 등록을 꺼 두면 붙여넣은 계획서도 확인표에서 고친 뒤 등록한다.
 await js('document.getElementById("auto").checked=false;true');
 await value('#plantext','시간 수정 계획\n일시\t업무 내용\t담당\n2029년 6월 18일 14:00~16:00\t운영회의\t나');
 await click('#plantextgo');await wait(150);
 const hint=()=>js('(()=>{const e=document.querySelector("#planconf [data-plan-ttxt=\\"0\\"]");return e.hidden?"":e.textContent})()');
 const setTime=v=>js('(()=>{const t=document.querySelector("#planconf [data-pe=\\"0\\"][data-pk=time]");t.value='+JSON.stringify(v)+';t.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 assert.equal(await hint(),'14:00~16:00');
 await setTime('14:30');assert.equal(await hint(),'14:30~16:00');
 await js('(()=>{const c=document.querySelector("#planconf [data-pe=\\"0\\"][data-pk=on]");if(!c.checked)c.click();return true})()');
 await click('#planreg');
 const moved=(await state()).events.find(x=>x.title==='운영회의');
 assert.equal(moved.time,'14:30');assert.equal(moved.ttxt,'14:30~16:00');
 await value('#plantext','시간 수정 계획 둘\n일시\t업무 내용\t담당\n2029년 6월 19일 14:00~16:00\t평가회의\t나');
 await click('#plantextgo');await wait(150);
 await setTime('16:30');assert.equal(await hint(),'끝 시각 16:00은 뺐어요.');
 await click('#plancancel');await js('document.getElementById("auto").checked=true;true');log('계획서 확인표의 시작 시각 수정');
 await value('#plantext','가상 연수 운영 계획\n별도 안내');await click('#plantextgo');await wait(100);
 await js(`(()=>{for(const [sel,v] of [['.planEv [data-pk=date]','2029-06-21'],['.planEv [data-pk=title]','직접 만든 협의회'],['.planIt [data-pk=text]','가상 회의실 준비']]){
  const f=document.querySelector(sel);f.value=v;f.dispatchEvent(new Event('change',{bubbles:true}))
 }return true})()`);
 await click('[data-plan-add=events]');
 assert.equal(await js('document.querySelectorAll("#planconf [data-pk=on]:checked").length'),2);
 await click('#planreg');await wait(100);
 const manual=await state();
 assert.equal(manual.events.filter(x=>x.date==='2029-06-21'&&x.title==='직접 만든 협의회').length,1);
 assert.ok(manual.checklists.some(r=>r.items.some(x=>x.text==='가상 회의실 준비')));
 log('빈 계획서 직접 기입과 빈 줄 제외');
},[1366,390,320]);
