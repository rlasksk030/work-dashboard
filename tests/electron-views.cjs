'use strict';
// ./node_modules/.bin/electron tests/electron-views.cjs
// 고른 보기(주간업무 월간, 거르기, 탭)가 화면을 나갔다 오거나 다시 켜도 남는지, 작은 창의 다섯 메뉴가 제대로 보이는지 본다. 모두 가상 자료다.
const assert=require('node:assert/strict');
const {exercise}=require('./electron-teacher.cjs');
exercise('views',async({width,js,load,wait,until,click,goto,shot,today})=>{
 const date=n=>{const d=new Date(today+'T12:00');d.setDate(d.getDate()+n);return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(x=>String(x).padStart(2,'0')).join('-')};
 const get=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 const panels=()=>js('[...document.querySelectorAll("[data-grid=home]>.panel:not(.off)")].map(p=>p.dataset.p).join()');
 const pressed=q=>js('document.querySelector('+JSON.stringify(q)+').getAttribute("aria-pressed")==="true"');
 const checked=q=>js('document.querySelector('+JSON.stringify(q)+').checked');
 const pick=(q,v)=>js('(()=>{const e=document.querySelector('+JSON.stringify(q)+');e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 const pc=async()=>{if(width<700){await click('[data-pcview]');await wait(160)}};
 await load();await until('document.getElementById("intro").open');await click('#introOK');await wait(200);
 // 프로그램은 주말에 다음 주 월요일부터 보여 준다. 일정은 그때 보이는 근무일에 넣고, 오늘 것도 하나 둔다.
 const shown=new Date(today+'T12:00');while(shown.getDay()%6===0)shown.setDate(shown.getDate()+1);
 await js('('+((d,now)=>{
  const ev=[{id:'now1',cal:'me',date:now,time:'09:00',title:'오늘 당직 확인',kind:'일정',from:'나'},{id:'mine1',cal:'me',date:d,time:'14:30',title:'가정통신문 회신 확인하고 정리하기',kind:'할 일',from:'나'},
   {id:'school1',cal:'school',date:d,time:'10:00',title:'부서 협의회',kind:'일정',sec:'업무',place:'회의실',from:'주간업무계획'}];
  localStorage.setItem('work-dash-v2',JSON.stringify({events:ev,memos:[{id:'memo1',text:'강당 열쇠 받기',at:new Date().toISOString()}],
   checklists:[{id:'ck1',owner:'나',title:'연수 이수증 제출',items:[{who:'김가람',text:'제출',done:false},{who:'이나래',text:'제출',done:true}]}],
   spends:[{id:'sp1',kind:'work',biz:'독서 행사',title:'책갈피',amt:30000,date:d},{id:'sp2',kind:'cls',biz:'학급운영비',title:'색지',amt:9000,date:d}]}));
  return true}).toString()+')('+JSON.stringify(shown.toLocaleDateString('sv-SE'))+','+JSON.stringify(today)+')');
 await load();await wait(300);

 if(width>=700){
  // 작은 창: 메뉴를 바꿔 가며 제목이 한 줄로 보이고, 개발용 문구가 없고, 옆으로 넘치지 않는지 본다. 큰 글씨에서도 같다.
  for(const font of ['100','120']){
   await pick('#fontScale',font);
   await click('#pipTop');await until('!document.getElementById("pipmini").hidden');
   for(const [k,name,text] of [['todo','할 일','가정통신문'],['week','이번 주 일정','부서 협의회'],['paste','쪽지 붙여넣기','여기서 확인하고 넣기'],['ck','제출 현황','남은 사람: 김가람'],['memo','빠른 메모','강당 열쇠 받기']]){
    await pick('#pipsel',k);await wait(80);
    const v=await js('(()=>{const p=document.getElementById("pipmini"),t=document.getElementById("pipmt"),r=p.getBoundingClientRect(),line=n=>{const g=document.createRange();g.selectNodeContents(n);return new Set([...g.getClientRects()].map(x=>Math.round(x.top/8))).size};return{title:t.textContent,lines:line(t),text:p.innerText,over:p.scrollWidth>p.clientWidth+1||r.left<0||r.right>innerWidth,days:[...p.querySelectorAll(".wld")].every(n=>n.scrollWidth<=n.clientWidth+1&&getComputedStyle(n).whiteSpace==="nowrap")}})()');
    assert.equal(v.title,name);assert.equal(v.lines,1,name+' 제목이 한 줄');assert.equal(v.over,false,name+' 넘침');assert.ok(v.days);
    assert.ok(v.text.includes(text),name+' 내용');if(k==='week')assert.ok(v.text.includes('오늘 당직 확인'),'주말이어도 오늘 일정을 빼지 않는다');assert.ok(!v.text.includes('미리보기'),name+' 문구');
    if(font==='120')await shot('mini-'+k,'#pipmini');
   }
   // 다른 화면으로 옮겨도 작은 창은 그대로 있고, 적던 글도 남는다.
   await pick('#pipsel','paste');await js('document.querySelector("[data-pippaste]").value="쓰던 쪽지";true');
   for(const h of ['sched-week','sched-cal','data-budget','info-duty','req-ck','home']){
    await goto(h);
    assert.deepEqual(await js('[document.getElementById("pipmini").hidden,document.getElementById("pipmt").textContent,document.querySelector("[data-pippaste]").value]'),[false,'쪽지 붙여넣기','쓰던 쪽지'],h);
   }
   await click('#pipx');
  }
  // 작은 창에서 끝낸 일은 큰 화면에, 큰 화면에서 적은 메모는 작은 창에 바로 보인다.
  await click('#pipTop');await pick('#pipsel','todo');
  await click('#pipmb [data-done=mine1]');await until('JSON.parse(localStorage.getItem("work-dash-v2")).events.find(e=>e.id==="mine1").done===true');
  assert.equal(await checked('#pipmb [data-done=mine1]'),true);
  await pick('#pipsel','memo');await js('document.querySelector("[data-pipmemo] input").value="쓰던 메모";document.getElementById("memoin").value="복사용지 신청";document.getElementById("memof").requestSubmit();true');
  await until('document.getElementById("pipmb").innerText.includes("복사용지 신청")');
  assert.equal(await js('document.querySelector("[data-pipmemo] input").value'),'쓰던 메모');
  await click('#pipx');await pick('#fontScale','100');
 }

 await pc();
 // 주간업무를 월간으로 바꾸면 메뉴는 그대로 주간업무이고, 달력 메뉴에서 고른 보기와 섞이지 않는다.
 await goto('sched-cal');await click('[data-cv=week]');
 await goto('sched-week');assert.equal(await panels(),'wkedit');
 await click('[data-wkmonth]');await wait(120);
 const month=async why=>{
  assert.equal(await js('location.hash'),'#sched-week',why);assert.equal(await panels(),'calbar,calone,dayview',why);
  assert.equal(await pressed('.calbar [data-cv=month]'),true,why);
  assert.ok(await js('!!document.querySelector("#g-one [data-eid=school1]")&&!document.querySelector("#g-one [data-eid=mine1]")'),why+' 주간업무만')
 };
 await month('월간');await shot('week-month','.calbar');
 assert.deepEqual(await js('[document.getElementById("calScope").offsetWidth,document.querySelector("[data-cv=\\"3day\\"]").offsetWidth]'),[0,0]);
 await goto('data-budget');await goto('sched-week');await month('나갔다 옴');
 await goto('sched-cal');assert.equal(await pressed('.calbar [data-cv=week]'),true);
 assert.ok(await js('!!document.querySelector("#g-one [data-eid=mine1]")'),'달력에는 내 일정도');
 await goto('sched-week');await month('달력에 갔다 옴');
 await load();await wait(300);await pc();await goto('sched-week');await month('다시 켬');
 // 날짜를 누르면 그 주를 쓰는 화면이 열리고, 나갔다 오면 다시 월간이다.
 await click('#g-one [data-d]');await wait(150);assert.equal(await panels(),'wkedit');assert.ok(await js('!!document.getElementById("wkft")'));
 await goto('home');await goto('sched-week');await month('날짜를 눌렀다 옴');
 await click('.calbar [data-cv=week]');await wait(120);assert.equal(await panels(),'wkedit');
 await goto('home');await goto('sched-week');assert.equal(await panels(),'wkedit','주간으로 되돌림');
 assert.equal((await get()).ui.calendarMode,'week');

 // 달력·예산·제출·시트의 거르기도 남는다.
 await goto('sched-cal');await click('#shownei');await click('[data-calscope=week]');
 await goto('data-budget');await click('[data-btab=work]');await pick('#splogf','독서 행사');
 await goto('req-ck');await click('#ckmine');
 await goto('data-sheet');await click('#workMine');await click('[data-scope=stars]');
 const kept=async why=>{
  await goto('sched-cal');assert.equal(await checked('#shownei'),false,why);assert.equal(await pressed('[data-calscope=week]'),true,why);
  await goto('data-budget');assert.equal(await pressed('[data-btab=work]'),true,why);assert.equal(await js('document.getElementById("splogf").value'),'독서 행사',why);
  await goto('req-ck');assert.equal(await checked('#ckmine'),true,why);
  await goto('data-sheet');assert.equal(await checked('#workMine'),true,why);assert.equal(await pressed('[data-scope=stars]'),true,why)
 };
 await kept('나갔다 옴');await load();await wait(400);await pc();await kept('다시 켬');
 // 고른 사업의 내역이 없어지면 빈 표로 두지 않고 모두 보여 준다.
 await js('(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2"));s.spends=s.spends.filter(x=>x.id!=="sp1").concat({...s.spends[0],id:"sp3",biz:"과학 행사",title:"건전지"});localStorage.setItem("work-dash-v2",JSON.stringify(s));return true})()');
 await load();await wait(300);await pc();await goto('data-budget');
 assert.equal(await js('document.getElementById("splogf").value'),'');assert.ok(await js('document.getElementById("bview").innerText.includes("건전지")'));
 // 모든 화면을 돌며 접고 펴는 칸을 반대로 바꾸고, 고른 폴더·안내·업무·표도 바꾼 다음 나갔다 오거나 다시 켜도 그대로인지 본다.
 await js('('+((d,week,past)=>{
  const s=JSON.parse(localStorage.getItem('work-dash-v2')),row=(id,t)=>({id,own:true,owner:'나',name:t,live:false,rows:[['제목','장소'],[t,'교실']]});
  Object.assign(s,{ui:{...s.ui,views:{}},
   events:s.events.concat(Array.from({length:7},(_,i)=>({id:'late'+i,cal:'me',date:past,title:'밀린 일 '+i,kind:'마감',from:'나'})),
    Array.from({length:3},(_,i)=>({id:'next'+i,cal:'me',date:week,title:'다가올 일 '+i,kind:'마감',from:'나'}))),
   folders:[{id:'fa',name:'가 폴더',files:[],subs:[]},{id:'fb',name:'나 폴더',files:[],subs:[{id:'fb1',name:'안쪽 폴더',files:[],subs:[{id:'fb2',name:'더 안쪽',files:[],subs:[]}]}]}],
   guides:[{id:'ga',title:'첫 안내',owner:'',steps:'하나',links:'',faq:''},{id:'gb',title:'둘째 안내',owner:'',steps:'둘',links:'',faq:''}],
   works:[{id:'wa',name:'독서 업무',owner:'나',members:['나']},{id:'wb',name:'과학 업무',owner:'나',members:['나']}],
   sheets:[row('sa','첫 표'),row('sb','둘째 표'),row('ba','예산 하나'),row('bb','예산 둘')],
   trainings:[{id:'ta',name:'안전 연수',due:d,target:'전체',mgr:'나',done:{},at:d}],
   polls:[{id:'pa',title:'점심 조사',type:'행사',owner:'나',targets:['나','김가람'],answers:{},opts:[]}],
   plans:[{id:'pl',title:'독서 계획',file:'plan.hwpx',rows:[['날짜','내용']],eids:[],at:d}]});
  localStorage.setItem('work-dash-v2',JSON.stringify(s));return true}).toString()+')('+[today,date(3),date(-3)].map(x=>JSON.stringify(x)).join()+')');
 await load();await wait(300);await pc();
 const pages=['home','sched-week','sched-cal','sched-todo','data-plan','req-ck','req-poll','data-training','req-team','data-folder','data-sheet','data-budget','info-duty','info-guide','info-works','info-handover','more','set-backup','set-accounts','home-layout'];
 const folds=()=>js('Object.fromEntries([...document.querySelectorAll("details[data-fold]")].filter(d=>d.checkVisibility()&&d.querySelector("summary")).map(d=>[d.dataset.fold,d.open]))');
 // 다른 화면에서 그 항목을 여는 단추를 누른 것과 같다.
 const press=async(k,id)=>{await js('(()=>{const b=document.createElement("button");b.dataset['+JSON.stringify(k)+']='+JSON.stringify(id)+';document.body.append(b);b.click();b.remove();return true})()');await wait(120)};
 const want={},seen=new Set();
 for(const h of pages){
  await goto(h);
  for(const k of Object.keys(await folds())){
   if(seen.has(k))continue;seen.add(k);
   const q='details[data-fold='+JSON.stringify(k)+']';
   const was=await js('(()=>{const d=[...document.querySelectorAll('+JSON.stringify(q)+')].find(d=>d.checkVisibility()),o=d.open;d.querySelector("summary").click();return o})()');
   await wait(40);assert.equal((await folds())[k],!was,h+' '+k);
  }
 }
 for(const k of [...(width<700?[]:['paste']),'sheetFilters','datePrefs','yearPanel','ck:ck1','poll:pa','plan:pl','training:ta','budgetAdd','weekEntry'])assert.ok(seen.has(k),k+' 칸을 만나지 못함: '+[...seen].join());
 await goto('data-folder');
 for(const name of ['나 폴더','안쪽 폴더','더 안쪽'])await js('[...document.querySelectorAll("#folderTree .fnName")].find(b=>b.textContent==='+JSON.stringify(name)+').click();true');
 await js('[...document.querySelectorAll("#folderTree .fnLine")].find(b=>b.textContent==="나 폴더").querySelector(".fnArrow").click();true');
 await goto('info-guide');await click('[data-gopen=gb]');
 await goto('info-handover');await pick('#howork','wb');
 await goto('data-budget');await pick('#bsel','bb');
 await press('sheetopen','sb');
 const same=async why=>{
  for(const h of pages){await goto(h);const now=await folds();for(const k in now){if(!(k in want))want[k]=now[k];assert.equal(now[k],want[k],why+' '+h+' '+k)}}
  await goto('data-folder');assert.equal(await js('document.querySelector("#fcrumb b").textContent'),'더 안쪽',why);
  assert.equal(await js('[...document.querySelectorAll("#folderTree .fnLine")].find(b=>b.textContent==="나 폴더").querySelector(".fnArrow").getAttribute("aria-expanded")'),'false',why);
  await goto('info-guide');assert.ok(await js('document.getElementById("gbody").innerText.includes("둘째 안내")'),why);
  await goto('info-handover');assert.equal(await js('document.getElementById("howork").value'),'wb',why);
  await goto('data-budget');assert.equal(await js('document.getElementById("bsel").value'),'bb',why);
  await goto('data-sheet');assert.ok(await js('document.getElementById("ownbox").innerText.includes("둘째 표")||[...document.querySelectorAll("#ownbox input,#ownbox textarea,#ownbox td")].some(n=>(n.value||n.textContent)==="둘째 표")'),why)
 };
 await same('나갔다 옴');await load();await wait(400);await pc();await same('다시 켬');
 // 업무 시트의 ‘크게 보기’도 직접 되돌릴 때까지 남는다. 다른 화면에서는 메뉴를 가리지 않는다.
 const wide=()=>js('document.getElementById("sheetWide").open');
 if(await js('!!document.getElementById("sheetZoom").offsetWidth')){
  await click('#sheetZoom');assert.equal(await wide(),true);
  await goto('home');assert.equal(await wide(),false);await goto('sched-cal');assert.equal(await wide(),false);
  await goto('data-sheet');await until('document.getElementById("sheetWide").open');
  assert.equal(await js('document.getElementById("sheetZoom").textContent+"|"+!!document.querySelector("#sheetWide #ownbox")'),'원래 크기|true');
  await load();await wait(400);await pc();assert.equal(await wide(),false,'첫 화면은 그대로');
  await goto('data-sheet');await until('document.getElementById("sheetWide").open');
  await click('#sheetZoom');assert.equal(await wide(),false);
  await goto('home');await goto('data-sheet');await wait(120);assert.equal(await wide(),false,'원래 크기로 되돌림')
 }
 // 주말 날짜를 고르면 주말 칸이 펴지고, 그 뒤에 직접 접으면 접힌 채로 남는다. 다시 그 날짜를 누르면 펴진다.
 const sat=(()=>{const d=new Date(today+'T12:00');d.setDate(d.getDate()+(6-d.getDay()+7)%7+7);return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(x=>String(x).padStart(2,'0')).join('-')})();
 await js('(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2"));s.events.push({id:"sat1",cal:"me",date:'+JSON.stringify(sat)+',title:"토요일 행사 준비",kind:"일정",from:"나"});delete s.ui.views.calScope;localStorage.setItem("work-dash-v2",JSON.stringify(s));return true})()');
 await load();await wait(300);await pc();await goto('sched-cal');await click('.calbar [data-cv=week]');
 const day=()=>js('(()=>{const b=document.createElement("button");b.dataset.d='+JSON.stringify(sat)+';document.body.append(b);b.click();b.remove();return true})()');
 const fold='details[data-fold="weekend:'+sat+'"]',end=()=>js('document.querySelector('+JSON.stringify(fold)+')?.open');
 await day();await wait(120);
 if(await end()!==undefined){
  assert.equal(await end(),true,'고른 주말');
  await click(fold+' summary');await wait(60);assert.equal(await end(),false);
  await js('drawCal();true').catch(()=>{});assert.equal(await end(),false,'접은 뒤 다시 그림');
  await goto('home');await goto('sched-cal');assert.equal(await end(),false,'접고 나갔다 옴');
  await day();await wait(120);assert.equal(await end(),true,'다시 고름')
 }else assert.ok(width<700,'PC 주간 보기에는 주말 칸이 있다');
 // 한 줄 쪽지 칸의 안내 글은 좁은 화면에서도 잘리지 않는다.
 const hint=await js('(()=>{const d=document.getElementById("drop"),s=getComputedStyle(d),c=document.createElement("canvas").getContext("2d");c.font=s.font;return [c.measureText(d.placeholder).width,d.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),d.placeholder]})()');
 if(hint[1]>0)assert.ok(hint[0]<=hint[1],JSON.stringify(hint));
 // 접어 둔 체크리스트라도 다른 화면에서 콕 집어 열면 펴진다.
 const ck=()=>js('document.querySelector("details[data-fold=\\"ck:ck1\\"]").open');
 await goto('req-ck');if(await ck())await click('details[data-fold="ck:ck1"] summary');assert.equal(await ck(),false);
 await press('ckopen','ck1');
 assert.equal(await ck(),true);
},[1366,390]);
