'use strict';
// ./node_modules/.bin/electron tests/electron-planwho.cjs
// 계획서에 적힌 담당을 업무분장표에서 찾지 못한 일(WD-111 11번)과, 연수를 뺄 때의 확인(WD-111 10번)을 실제 화면에서 본다. 모두 가상 자료다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('planwho',async({width,js,load,wait,until,value,click,goto,shot,today,data,gate})=>{
 const d=n=>{const t=new Date(today+'T12:00');t.setDate(t.getDate()+n);return t},iso=t=>t.toLocaleDateString('sv-SE'),dot=t=>t.getFullYear()+'. '+(t.getMonth()+1)+'. '+t.getDate()+'.';
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const pick=(q,v)=>js('(()=>{const e=document.querySelector('+JSON.stringify(q)+');e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("change",{bubbles:true}));return e.value===' +JSON.stringify(v)+'})()');
 const text=q=>js('document.querySelector('+JSON.stringify(q)+')?.innerText||""');
 const pc=async()=>{if(width<700&&await js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await click('[data-pcview]');await wait(160)}};
 // 다시 켤 때마다 확인 창에 ‘예’로 답하게 한다. 진짜 확인 창이 뜨면 검사가 멈춘다.
 const reopen=async()=>{await load();await js('window.confirm=()=>true;true');await wait(300);await pc()};
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(200);
 const head=['이름','직위','부서','담당 업무','장소','이메일'];
 await js('('+((head)=>{const s=JSON.parse(localStorage.getItem('work-dash-v2')||'{"events":[]}');
  s.sheets=(s.sheets||[]).filter(x=>!/업무분장/.test(x.name)).concat({id:'duty',name:'업무분장',owner:'',url:'',range:'',live:false,org:2,rows:[head,['가온별','연구부장','교무부','연구','','staff@school.example'],['나래솔','6-1 담임','생활부','','',''],['다은결','6-2 담임','생활부','','','']]});
  localStorage.setItem('work-dash-v2',JSON.stringify(s));return true}).toString()+')('+JSON.stringify(head)+')');
 await reopen();

 const plan=(name,rows)=>js('(()=>{document.getElementById("plantext").value='+JSON.stringify([name+' 운영 계획','1. 개요','일시: '+dot(d(20))+' 10:00',...rows].join('\n'))+';document.getElementById("plantextgo").click();return true})()');
 const people=s=>s.checklists[0]?.items.map(i=>i.who+':'+i.text.replace(/^.*까지 /,'')).sort();
 await goto('data-plan');
 // 확실한 일은 그대로 등록하고, 담당을 찾지 못한 일만 무엇인지 보여 준다.
 await plan('새빛 축제',['2. 추진 일정','일시\t추진 내용\t담당',dot(d(10))+'\t안내장 만들기\t연구부장',dot(d(12))+'\t현수막 걸기\t달빛지원팀장','3. 업무 분담','역할\t담당자\t세부 내용','안전\t6학년 담임\t동선 안내','신발 확인\t별빛기획실장\t신발장 정리','정리\t전 교직원\t뒷정리']);
 await until('document.getElementById("planmsg").textContent.includes("추가했어요")','등록');
 let s=await state();
 assert.deepEqual(people(s),['나:안내장 만들기','나래솔:안전 - 동선 안내','다은결:안전 - 동선 안내'],'한 자리에 여러 사람이면 모두에게');
 const said=await text('#planmsg'),box=await text('#plansend [data-planlost]');
 assert.match(said,/담당자를 정하지 못한 업무 2개/);
 assert.match(box,/신발 확인 - 신발장 정리[\s\S]*별빛기획실장/);assert.match(box,/현수막 걸기[\s\S]*달빛지원팀장/);assert.doesNotMatch(box,/전 교직원/);
 assert.deepEqual(s.plans[0].lost.map(x=>x.role).sort(),['달빛지원팀장','별빛기획실장']);
 await shot('lost','#plansend [data-planlost]');
 // 화면을 나갔다 오거나 다시 켜도 그 계획서에서 이어서 정할 수 있다.
 await goto('home');await reopen();await goto('data-plan');
 if(!await js('document.querySelector("#planlist details").open'))await click('#planlist summary');await wait(80);
 assert.match(await text('#planlist summary'),/담당 없는 업무 2개/);
 const q=role=>js('[...document.querySelectorAll("#planlist [data-lostto]")].find(x=>x.closest(".assignRow").innerText.includes('+JSON.stringify(role)+')).dataset.lostto');
 assert.ok(await pick('#planlist [data-lostto="'+await q('별빛기획실장')+'"]','다은결'));await wait(200);
 s=await state();
 assert.ok(people(s).includes('다은결:신발 확인 - 신발장 정리'));assert.equal(s.checklists.length,1,'같은 묶음에 들어감');
 assert.equal(s.checklists[0].items.find(i=>/신발/.test(i.text)).due,iso(d(20)));
 assert.deepEqual(s.plans[0].lost.map(x=>x.role),['달빛지원팀장']);
 // 잘못 골랐으면 되돌린다.
 await click('#mini-toast button');await wait(150);s=await state();
 assert.equal(s.checklists[0].items.some(i=>/신발/.test(i.text)),false);assert.equal(s.plans[0].lost.length,2);
 await pick('#planlist [data-lostto="'+await q('별빛기획실장')+'"]','나래솔');await pick('#planlist [data-lostto="'+await q('달빛지원팀장')+'"]','나');await wait(150);
 s=await state();assert.equal(s.plans[0].lost.length,0);assert.equal(await js('!!document.querySelector("#planlist [data-planlost]")'),false);
 assert.ok(people(s).includes('나:현수막 걸기'));

 // 확인하고 등록하는 계획서에서는 등록하기 전에 담당자를 고를 수 있다.
 await plan('가을빛 나눔',['장소: 강당 (추후 확정)','2. 업무 분담','역할\t담당자\t세부 내용','접수\t연구부장\t명단 확인','짐 보관\t별빛기획실장\t보관함 준비','차량 안내\t달빛지원팀장\t주차 안내']);
 await until('!!document.querySelector("#planconf [data-lostpick]")','등록 전 확인');
 assert.match(await text('#planconf [data-planlost]'),/짐 보관 - 보관함 준비[\s\S]*별빛기획실장/);
 await shot('lost-before','#planconf [data-planlost]');
 await pick('#planconf [data-lostpick="0"]','다은결');
 assert.equal(await js('[...document.querySelectorAll("#planconf [data-pk=who]")].map(x=>x.value).includes("다은결")'),true);
 await js('document.querySelectorAll("#planconf [data-pk=on]").forEach(c=>{if(!c.checked)c.click()});true');
 await click('#planreg');await wait(300);s=await state();
 assert.ok(people(s).includes('다은결:짐 보관 - 보관함 준비'));assert.deepEqual(s.plans[0].lost.map(x=>x.role),['달빛지원팀장'],'고르지 않은 일은 남겨 둠');
 // 같은 계획서를 다시 넣어도 이미 맡긴 일을 다시 묻지 않는다.
 const n=s.plans.length;
 await plan('새빛 축제',['2. 추진 일정','일시\t추진 내용\t담당',dot(d(10))+'\t안내장 만들기\t연구부장',dot(d(12))+'\t현수막 걸기\t달빛지원팀장','3. 업무 분담','역할\t담당자\t세부 내용','안전\t6학년 담임\t동선 안내','신발 확인\t별빛기획실장\t신발장 정리','정리\t전 교직원\t뒷정리']);
 await wait(300);await click('#planreg');await wait(300);s=await state();
 assert.equal(s.plans.length,n);assert.deepEqual(s.plans.find(p=>/새빛/.test(p.title)).lost,[]);
 // 학생 명단에 적힌 이름은 담당자로 묻지 않는다.
 await plan('현장 체험',['2. 참가 학생','번호\t이름\t성별','1\t김표식\t남','2\t이표식\t여','3\t박표식\t남','4\t최표식\t여','3. 업무 분담','역할\t담당자\t세부 내용','인솔\t나래솔\t인원 확인']);
 await wait(400);assert.doesNotMatch(await js('[...document.querySelectorAll("[data-planlost]")].map(x=>x.innerText).join()+document.getElementById("planmsg").textContent'),/표식/);
 await js('document.getElementById("plancancel")?.click();true');

 // ---- 연수 ‘목록에서 빼기’
 await js('('+((due)=>{const s=JSON.parse(localStorage.getItem('work-dash-v2'));
  s.trainings=[{id:'t1',name:'가상 안전 연수',due,target:'전체',extra:[],by:'나',done:{},at:due,arm:1},{id:'t2',name:'가상 정보 연수',due,target:'전체',extra:[],by:'나',done:{},at:due}];
  s.events.push({id:'te1',cal:'school',date:due,time:'',title:'가상 안전 연수 이수 마감',kind:'마감',sec:'참고',from:'나',link:'training',trid:'t1',done:false});
  localStorage.setItem('work-dash-v2',JSON.stringify(s));return true}).toString()+')('+JSON.stringify(iso(d(9)))+')');
 const del=q=>'[data-trdel="'+q+'"]',both=async()=>{const s=await state();return [s.trainings.map(t=>t.id).join(),s.events.some(e=>e.id==='te1')]};
 await reopen();await goto('data-training');
 // 예전 판이 저장해 둔 확인 표시가 있어도 처음부터 한 번 더 묻는다.
 assert.match(await text(del('t1')),/^목록에서 빼기$/);
 await click(del('t1'));await wait(80);assert.match(await text(del('t1')),/한 번 더/);assert.deepEqual(await both(),['t1,t2',true]);
 // 다른 일을 저장해도 확인 표시는 저장 자료에 남지 않는다.
 await goto('info-guide');await click('#gadd');await wait(200);
 assert.equal(/"arm"/.test(JSON.stringify(await state())),false);
 await goto('data-training');assert.match(await text(del('t1')),/^목록에서 빼기$/,'다른 메뉴에 다녀오면 처음으로');
 await click(del('t1'));await wait(50);await reopen();await goto('data-training');
 assert.match(await text(del('t1')),/^목록에서 빼기$/,'새로 고치면 처음으로');
 // 하나를 누른 채 다른 연수를 눌러도 바로 빠지지 않는다.
 await click(del('t1'));await click(del('t2'));await wait(50);assert.deepEqual(await both(),['t1,t2',true]);assert.match(await text(del('t1')),/^목록에서 빼기$/);
 // 달력 일정도 함께 빠진다고 알리고, 되돌리면 일정까지 살아난다.
 await click(del('t1'));await wait(50);assert.match(await text(del('t1')),/달력 일정도/);
 await click(del('t1'));await wait(150);assert.deepEqual(await both(),['t2',false]);
 await click('#mini-toast button');await wait(150);assert.deepEqual(await both(),['t1,t2',true]);
 // 눌러 둔 채 다른 메뉴에 다녀온 지우기 단추도 모두 처음으로 돌아온다.
 await goto('info-guide');await click('#gadd');await wait(150);if(await js('!document.getElementById("gdel")')){await click('#gedit');await wait(80)}
 const guides=(await state()).guides.length;await click('#gdel');await wait(50);await goto('home');await goto('info-guide');
 if(await js('!!document.getElementById("gdel")'))await click('#gdel');await wait(100);assert.equal((await state()).guides.length,guides);
 console.log('PASS '+width+' 담당을 못 찾은 업무 알리고 고르기, 연수 빼기 확인');
},[1366,390]);
