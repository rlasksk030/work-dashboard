'use strict';
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('personal',async({load,js,data,actor,wait,goto,click,c,until,width})=>{
 // 주말에는 화면이 다음 월요일을 펼쳐 두므로, 가상 일정도 화면이 보여 주는 날에 넣는다.
 const open=new Date();while(open.getDay()%6===0)open.setDate(open.getDate()+1);const today=open.toLocaleDateString('sv-SE');
 const other=data.people.find(x=>x.id!==actor).id;
 data.week=true;
 data.events=[{id:'general',title:'공용 회의',owner:'',author_id:other,event_date:today},
  {id:'guest',title:'다른 사람 마감',owner:'예시담당',deadline:true,author_id:other,event_date:today},
  {id:'named',title:'내 이메일 담당',owner:'staff@school.example',deadline:true,author_id:other,event_date:today},
  {id:'literal',title:'다른 작성자의 나',owner:'나',author_id:other,event_date:today}];
 data.requests=['mine','others','sent'].map(id=>({id,title:'가상 요청 '+id,kind:'check',due:today,author_id:id==='sent'?actor:other}));
 data.answers=data.requests.map(r=>({request_id:r.id,respondent_id:r.id==='mine'?actor:other,answer:null,revision:1}));
 await load();await wait(350);
 const school={cal:'school',date:today,kind:'마감',done:false};
 const events=[{...school,id:'third',title:'다른 담당자 제출',owner:'예시담당'},
  {...school,id:'none',title:'학교 계획 확인',src:'제출 안내',kind:'일정'},
  {...school,id:'help',title:'공동 준비',owner:'예시담당',with:['나']},
  {...school,id:'both',title:'공동 담당',owner:'예시담당, 나'},
  {...school,id:'only',title:'개인 기록',cal:'me'}];
 await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify({events,ui:{emptyStart:1,design:'P'}}))+');true');
 await load();await wait(450);
 await js('document.getElementById("intro")?.close();true');
 await until('!!document.querySelector("#homeX [data-teamrow=mine]")');
 const ids=(root,attr)=>js('Array.from(document.querySelectorAll('+JSON.stringify(root+' ['+attr+']')+'),n=>n.getAttribute("'+attr+'")).sort()');
 const mine=['both','help','only','team-named'];
 assert.deepEqual(await ids('#homeX','data-done'),mine);
 assert.deepEqual(await ids('#homeX','data-teamrow'),['mine']);
 await goto('sched-cal');
 assert.deepEqual(await ids('#dayview','data-done'),mine);
 const listed=await ids('#dayview','data-eid');
 for(const e of [...events.map(e=>e.id),...data.events.map(e=>'team-'+e.id)])assert.ok(listed.includes(e),e);
 assert.deepEqual(listed.filter(e=>e.startsWith('deadline-')),['deadline-mine']);
 await goto('sched-week');
 await click('#wkMine');
 const shown=await js('Array.from(document.querySelectorAll("#wkedit .wer2")).filter(x=>x.offsetWidth).map(x=>x.dataset.eid||x.dataset.wedit).sort()');
 assert.deepEqual(shown,['both','help','team-named']);
 await js('window.tableCopy="";navigator.clipboard.writeText=async s=>{window.tableCopy=s};true');
 await click('#wkexport');
 const copied=await js('window.tableCopy');
 assert.ok(copied.includes('공동 준비')&&copied.includes('공동 담당')&&copied.includes('내 이메일 담당'));
 assert.doesNotMatch(copied,/다른 담당자|학교 계획|공용 회의|다른 작성자/);
 await click('#wkMine');
 await goto('req-team');
 assert.deepEqual(await ids('#teamRequests','data-teamrow'),['mine','sent']);
 assert.equal(await js('document.getElementById("teamCalendar").open'),false);
 await goto('req-ck');await click('#ckmine');
 assert.deepEqual(await ids('#linkedChecks','data-teamrow'),['mine']);
 console.log('PASS inbox/events',width);
 for(const w of [1920,2560,3440]){
  const size={width:w,height:1080};
  c.enableDeviceEmulation({screenPosition:'desktop',screenSize:size,viewSize:size,viewPosition:{x:0,y:0},deviceScaleFactor:1,scale:1});
  for(const page of ['home','sched-cal','req-team','data-folder','data-budget','data-sheet']){
   await goto(page);
   const [vw,cw,sw,left,right,hw,gap,rail]=await js('('+function(){
    const box=q=>document.querySelector(q).getBoundingClientRect();
    // 담백 화면에서는 왼쪽 메뉴 옆의 본문과 맨 위 줄이 같은 너비로 맞는다.
    const plain=!!document.getElementById('pside')?.offsetWidth,b=box(plain?'.shell>main':'.shell'),h=box(plain?'header':'header .hbar');
    const rail=plain?box('#pside').right:0;
    return [innerWidth,document.documentElement.clientWidth,document.documentElement.scrollWidth,b.x-rail,b.right,h.width+rail,h.x-b.x,rail]
   }.toString()+')()');
   assert.equal(vw,w);assert.ok(sw<=cw+1,page+' overflow '+sw);
   assert.ok(Math.abs(left+right-cw)<2&&Math.abs(gap)<2&&Math.abs(hw-(right-left))<2,page+' alignment '+[left,right,hw,gap]);
   if(page==='data-sheet')assert.ok(hw>=cw-2);
   else if(rail)assert.ok(hw>=cw-2,page+' '+hw);
   else if(page==='data-folder')assert.ok(Math.abs(hw-1840)<2,'folder width '+hw);
   else assert.ok(hw>=1800&&hw<=2161,page+' '+hw);
  }
  console.log('PASS wide',w)
 }
},[1366]);
