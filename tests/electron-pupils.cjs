'use strict';
// ./node_modules/.bin/electron tests/electron-pupils.cjs
// 학생 명단이 든 쪽지와 계획서를 실제로 등록한 뒤, 학생 이름이 쪽지 기록에만 원문 그대로 남고 일정·할 일·메모·계획서·AI에 보낼 글·(가상) 학교 서버에는 없는지 본다.
// 쪽지 기록에 이름을 남기는 것은 2027-01-02 나나의 결정이다. 그 전(WD-111 3번)에는 기록에서도 뺐다.
// 같은 화면에서 교직원 명단·담임 배정은 그대로 남는지도 본다(WD-111 6번). 이름은 모두 지어낸 것이다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
const pupils=['김표식','이표날','박은회','최모실','정가상','오모의'],staff=['가온별','나래솔','다은결'];
const rolls={
 '번호 없이':['체험학습 참가 학생 명단',...pupils],
 '학년과 반을 따로':['참가 학생 명단','학년\t반\t번호\t이름',...pupils.map((n,i)=>'6\t'+(i%2+1)+'\t'+(i+1)+'\t'+n)],
 '성별이 이름 앞에':['참가 학생 명단','번호\t성별\t이름',...pupils.map((n,i)=>(i+1)+'\t'+(i%2?'여':'남')+'\t'+n)],
 '전화번호가 붙은':['참가 학생 명단','이름\t보호자 연락처',...pupils.map(n=>n+'\t010-0000-0000')],
 '날짜와 시각이 붙은':['체험학습 참가 학생 명단','12월 29일 10시 '+pupils.slice(0,2).join(', '),'12월 30일 (수) 11:00 '+pupils.slice(2,4).join(', '),'12월 31일 '+pupils.slice(4).join(', ')],
 '날짜 칸이 있는 표':['참가 학생 명단','일시\t이름\t담당',...pupils.map((n,i)=>'12월 '+(26+i%3)+'일 10:00\t'+n+'\t교무')],
 '한 줄에 여럿':['참가 학생 명단','6-1 '+pupils.slice(0,3).join(', '),'6-2 '+pupils.slice(3).join(', ')],
};
exercise('pupils',async({width,js,load,wait,until,value,click,goto,shot,today,data})=>{
 const d=n=>{const t=new Date(today+'T12:00');t.setDate(t.getDate()+n);return t},say=t=>(t.getMonth()+1)+'월 '+t.getDate()+'일',dot=t=>t.getFullYear()+'. '+(t.getMonth()+1)+'. '+t.getDate()+'.';
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const pc=async()=>{if(width<700&&await js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await click('[data-pcview]');await wait(160)}};
 const reopen=async()=>{await load();await js('window.confirm=()=>true;true');await wait(300);await pc()};
 // 쪽지 기록만 빼고 저장 칸(localStorage·sessionStorage), 보낸 자료, AI에 보낼 글, 알림 전체에서 이름을 찾는다.
 const left=async()=>{
  const all=await js('(()=>{const keep={...localStorage},s=JSON.parse(keep["work-dash-v2"]);delete s.logs;keep["work-dash-v2"]=JSON.stringify(s);return JSON.stringify([keep,{...sessionStorage},extPrompt("일정"),notifs()])})()')+JSON.stringify(data);
  return pupils.filter(n=>all.includes(n))
 };
 const paste=async text=>{
  await goto('sched-cal');await click('#clear');
  await js('('+function(text){document.activeElement.blur();const t=new DataTransfer();t.setData('text/plain',text);
   return !document.body.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:t}))}.toString()+')('+JSON.stringify(text)+')');
  await until('document.querySelectorAll("#cands .cand").length>0')
 };
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(200);
 await js('('+(names=>{const s=JSON.parse(localStorage.getItem('work-dash-v2')||'{"events":[]}');
  s.sheets=(s.sheets||[]).filter(x=>!/업무분장/.test(x.name)).concat({id:'duty',name:'업무분장',owner:'',url:'',range:'',live:false,org:2,rows:[['이름','직위','부서','담당 업무','장소','이메일'],
   [names[0],'연구부장','교무부','연구','','staff@school.example'],[names[1],'6-1 담임','','안전','','b@school.example'],[names[2],'6-2 담임','','정보','','c@school.example']]});
  localStorage.setItem('work-dash-v2',JSON.stringify(s));return true}).toString()+')('+JSON.stringify(staff)+')');
 await reopen();
 if(await js('document.getElementById("auto").checked'))await click('#auto');

 // 1) 쪽지: 명단 모양이 달라도 일정·할 일만 남고 이름은 남지 않는다.
 let n=0;
 for(const [name,lines] of Object.entries(rolls)){
  const day=d(20+n++),title='모의 체험학습 '+n+'차';
  await paste([say(day)+' 오전 10시 '+title+' 출발합니다.',...lines,'','안전 교육 결과를 '+say(d(18))+'까지 제출해 주세요.'].join('\n'));
  const dated=lines.slice(1).filter(l=>/\d월/.test(l)).length;
  assert.equal(await js('document.querySelector("#cands [data-rollsay]")?.textContent.match(/\\d+/)?.[0]||""'),dated?String(dated):'',name+': 명단을 뺐다고 알린다');
  assert.ok(!(await js('document.getElementById("cands").innerText')).match(new RegExp(pupils.join('|'))),name+': 후보에도 이름이 없다');
  await js('document.querySelectorAll("#cands input[data-k=on]:not(:checked)").forEach(b=>b.click());true');
  // AI로 뽑을 때 보낼 글에도 이름은 없다.
  assert.ok(!(await js('exPrompt(document.getElementById("drop").value)')).match(new RegExp(pupils.join('|'))),name+': AI에 보낼 글');
  await click('#reg');await wait(350);
  const s=await state();
  assert.equal(s.events.filter(e=>e.date.slice(5)>='12-26'&&e.date.slice(5)<='12-31'&&/참가|교무/.test(e.title)).length,0,name+': 명단의 날짜가 일정이 되지 않는다');
  assert.ok(s.events.some(e=>e.title.includes('체험학습 '+n+'차')&&e.date===day.toLocaleDateString('sv-SE')),name+': 일정 등록 '+JSON.stringify(s.events.slice(-3)));
  for(const p of pupils)assert.ok(s.logs[0].text.includes(p),name+': 쪽지 기록에는 이름이 남는다 '+s.logs[0].text);
  assert.ok(s.logs[0].text.includes('제출해 주세요'),name+': 명단 아래 글은 남긴다');
  assert.deepEqual(await left(),[],name);
 }
 // 2) 메모로 남길 때
 await paste(['가정통신문 회신은 '+say(d(15))+'까지 모아 주세요.',...rolls['성별이 이름 앞에']].join('\n'));
 if(await js('!!document.querySelector("[data-memo-all]")')){await click('[data-memo-all]');await wait(150);assert.ok((await state()).memos.length)}
 assert.deepEqual(await left(),[],'메모');
 // 3) 계획서: 원문을 함께 남겨도 명단은 뺀다.
 await goto('data-plan');
 const before=(await state()).plans?.length||0;
 await js('(()=>{document.getElementById("plantext").value='+JSON.stringify(['모의 캠프 운영 계획','1. 개요','일시: '+dot(d(30))+' 10:00','2. 추진 일정','일시\t추진 내용\t담당',dot(d(25))+'\t준비물 확인\t연구부장','붙임. 참가 학생 명단',dot(d(45))+' 10:00\t'+pupils.slice(0,2).join(', ')+'\t교무',dot(d(46))+' 11:00\t'+pupils.slice(2,4).join(', ')+'\t교무',
  '3. 업무 분담','역할\t담당자\t세부 내용','안전\t6학년 담임\t동선 안내','4. 참가 학생','학년\t반\t번호\t성별\t이름',...pupils.map((p,i)=>'6\t'+(i%2+1)+'\t'+(i+1)+'\t'+(i%2?'여':'남')+'\t'+p)].join('\n'))+';document.getElementById("plantextgo").click();return true})()');
 await wait(500);
 const told=await js('document.getElementById("planmsg").innerText');
 if(await js('!!document.getElementById("planreg")?.offsetWidth')){await js('document.getElementById("ppii").checked=true;true');await click('#planreg');await wait(400)}
 let s=await state();
 assert.equal(s.plans.length,before+1,await js('document.getElementById("planmsg").innerText'));assert.deepEqual(await left(),[],'계획서');
 assert.ok(!(await js('document.getElementById("planmsg").innerText')).match(new RegExp(pupils.join('|'))),'안내에도 학생 이름을 적지 않는다');
 assert.ok(told.includes('학생 명단 2줄')&&!told.match(new RegExp(pupils.join('|'))),'계획서에서도 명단을 뺐다고 알린다: '+told);
 assert.deepEqual(s.events.filter(e=>[d(45),d(46)].some(x=>x.toLocaleDateString('sv-SE')===e.date)).map(e=>e.title),[],'명단의 날짜가 일정이 되지 않는다');
 assert.ok(s.checklists.some(c=>['나래솔','다은결'].every(n=>c.items.some(i=>i.who===n))),'담임 배정은 그대로');
 // 4) 교직원 명단과 업무분장은 지우지 않는다.
 await paste(['교직원 연락망','번호\t이름\t담당 업무',...staff.map((n,i)=>(i+1)+'\t'+n+'\t'+['연구','안전','정보'][i]),'',say(d(40))+' 오후 3시 교직원 협의회를 합니다.'].join('\n'));
 await js('document.querySelectorAll("#cands input[data-k=on]:not(:checked)").forEach(b=>b.click());true');await click('#reg');await wait(300);
 s=await state();
 for(const n of staff)assert.ok(s.logs[0].text.includes(n),'교직원 이름 '+n+': '+s.logs[0].text);
 assert.equal(s.sheets.find(x=>/업무분장/.test(x.name)).rows.length,4);
 // 5) 껐다 켜고 할 일로 보낸 뒤에도 그대로다.
 await reopen();assert.deepEqual(await left(),[],'다시 켠 뒤');s=await state();assert.ok(s.logs[0].text.includes(staff[1]));
 assert.ok(pupils.every(p=>s.logs.some(l=>l.text.includes(p))),'쪽지 기록은 껐다 켜도 그대로다');
 // 6) 일정에서 ‘원래 쪽지 보기’를 누르면 이름까지 적힌 원문이 한 번만 보인다.
 const first=s.events.find(e=>e.title.includes('체험학습 1차'));await js('openEv('+JSON.stringify(first.id)+');true');await wait(200);
 assert.deepEqual(await js('[...document.querySelectorAll("#evd pre.raw")].map(x=>x.textContent)'),[s.logs.find(l=>l.eids.includes(first.id)).text]);
 console.log('PASS',width,'학생 이름은 쪽지 기록에만 남기고 밖으로는 보내지 않기, 교직원 명단은 그대로');
},[1366,390]);
