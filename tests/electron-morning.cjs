'use strict';
// 평일 아침의 오늘 마감 알림. 화면의 시계를 바꿔 가며 언제 울리고 언제 쉬는지 본다. 실제 윈도우 알림은 windows-notice.cjs에서 부른다.
const assert=require('node:assert/strict');
const {ipcMain}=require('electron');
const {exercise}=require('./electron-teacher.cjs');
const {morningNotifier}=require('../app/school-extras.cjs');
const calls=[],shown=[],counts=[];let neis=[],server=true,cut=false,slow=0,down=false;
ipcMain.removeAllListeners('school:state');
ipcMain.on('school:state',e=>{e.returnValue={mode:'school',role:'teacher',team:server,email:'staff@school.example',place:'aaaa1111',windows:true}});
ipcMain.removeHandler('school:neis');ipcMain.handle('school:neis',async()=>{if(slow)await new Promise(r=>setTimeout(r,slow));if(down)return {enabled:true,notice:'나이스 연결을 확인해 주세요.'};return {enabled:true,year:2027,items:neis,at:Date.now()}});
const teamStub=ipcMain._invokeHandlers.get('school:team');ipcMain.removeHandler('school:team');
ipcMain.handle('school:team',(e,...a)=>!server?{error:'disabled'}:cut?{error:'retry'}:teamStub(e,...a));
ipcMain.removeHandler('school:notify');ipcMain.handle('school:notify',(_,n)=>{counts.push(n);return true});
const main=morningNotifier({show:o=>{shown.push(o);return true}});
ipcMain.handle('school:morning',(_,x)=>{calls.push(x);return main(x)});
exercise('morning',async({js,c,load,wait,until,click,shot,width})=>{
 await load();c.debugger.attach();await c.debugger.sendCommand('Page.enable');let clock;
 // 화면의 시계를 정한 때로 맞추고 새로 연다. 시각은 거기서부터 그대로 흐른다.
 const open=async(at,ms=900)=>{
  if(clock)await c.debugger.sendCommand('Page.removeScriptToEvaluateOnNewDocument',{identifier:clock});
  const source='(()=>{const R=Date,gap=new R('+JSON.stringify(at)+').getTime()-R.now();class D extends R{constructor(...a){a.length?super(...a):super(R.now()+gap)}static now(){return R.now()+gap}}window.Date=D})()';
  clock=(await c.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source})).identifier;
  calls.length=shown.length=counts.length=0;
  await load();await until('!!document.querySelector("#npanel")');await wait(ms);
 };
 const seed=async(events,nset,checklists=[])=>{
  const s={events:events.map((e,i)=>({id:'e'+i,cal:'me',kind:'마감',time:'',ttxt:'',owner:'',done:false,...e})),checklists,ui:{emptyStart:1,nset},sheets:[{id:'duty',name:'업무분장표',rows:[['이름','직위','부서','담당 업무','장소'],['나','교사','연구','자료 검토','교무실'],['가온별','교사','교무','정보','']]}]};
  await js('localStorage.clear();localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(s))+');localStorage.setItem("work-dash-view","pc");true')
 };
 const on={morning:{on:1,at:'08:40'},quiet:{on:1,from:'18:00',to:'08:00',wk:1}},due=(date,title='환경 정비 계획 제출')=>({date,title});
 const MON='2027-03-08',TUE='2027-03-09';
 await open(MON+'T09:00:00',300);if(await js('document.querySelector("#intro").open'))await click('#introOK');
 // 처음에는 꺼져 있다. 알림 설정에서 켜면 그때부터 하루 한 번.
 await seed([due(MON),due(MON,'도서 목록표 제출'),due(MON,'예산 신청'),due(TUE,'내일 할 일'),{...due(MON,'끝낸 일'),done:true},{...due(MON,'회의'),kind:'일정'}],undefined);
 await open(MON+'T09:00:00');assert.equal(calls.length,0,'고르지 않으면 울리지 않는다');
 if(width<700&&await js('!!document.querySelector("[data-pcview]")?.offsetWidth'))await click('[data-pcview]');
 if(await js('document.querySelector("#intro").open'))await click('#introOK');
 await js('nOpen(true);true');await click('[data-ntab=set]');assert.equal(await js('document.querySelector("#mornOn").checked'),false);assert.equal(await js('document.querySelector("#mornAt").value'),'08:40');
 await click('#mornOn');await wait(200);await shot('settings','#npanel');
 assert.deepEqual(calls,[{count:3,titles:['환경 정비 계획 제출','도서 목록표 제출']}]);
 assert.deepEqual([shown[0].title,shown[0].body,shown[0].silent],['오늘 마감 3건','환경 정비 계획 제출, 도서 목록표 제출 외 1건',false]);
 await open(MON+'T13:00:00');assert.equal(calls.length,0,'같은 날 다시 켜도 한 번만');
 // 누르면 오늘 화면으로 간다.
 await js('location.hash="sched-week";true');await wait(150);c.send('school:today');await wait(200);assert.equal(await js('location.hash'),'#home');
 // 정한 시각 전에는 기다리고, 시각이 되면 울린다.
 await open(TUE+'T08:39:58',800);assert.equal(calls.length,0);await wait(1400);
 await js('(()=>{nOpen(true);document.querySelector("[data-ntab=set]").click();document.querySelector("#mornAt").dispatchEvent(new Event("change",{bubbles:true}));return true})()');await wait(200);
 assert.deepEqual(calls,[{count:1,titles:['내일 할 일']}]);
 console.log('PASS',width,'켜기, 하루 한 번, 누르면 오늘 화면, 정한 시각');
 // 끄면 울리지 않는다.
 await seed([due(MON)],{...on,morning:{on:0,at:'08:40'}});await open(MON+'T09:00:00');assert.equal(calls.length,0,'끔');
 if(width===1366){
  // 토·일요일, 설 연휴, 대체공휴일, 나이스에 올라온 임시공휴일에는 쉰다. 방해 금지의 ‘주말 내내’를 꺼도 쉰다.
  const free={...on,quiet:{on:0,from:'18:00',to:'08:00',wk:0}};
  for(const day of ['2027-03-13','2027-03-14','2027-02-08','2027-02-09','2027-07-19','2027-12-27']){await seed([due(day)],free);await open(day+'T09:00:00');assert.equal(calls.length,0,day)}
  neis=[{date:'2027-04-14',title:'임시공휴일'}];await seed([due('2027-04-14')],free);await open('2027-04-14T09:00:00');assert.equal(calls.length,0,'임시공휴일');neis=[];
  await open('2027-04-14T09:00:00');assert.equal(calls.length,1,'평일이면 울린다');
  // 방해 금지 시간에는 기다린다.
  await seed([due(MON)],{...on,quiet:{on:1,from:'18:00',to:'09:30',wk:1}});await open(MON+'T09:00:00');assert.equal(calls.length,0,'방해 금지');
  // 조심할 말과 명단에 없는 이름은 문구에 나오지 않는다. 명단에 있는 선생님 이름은 괜찮다.
  await seed([due(MON,'학생 상담 기록 제출'),due(MON,'박서연 결과 보고'),due(MON,'공용 비밀번호 바꾸기'),due(MON,'가온별 선생님께 답장')],on);
  await open(MON+'T09:00:00');assert.deepEqual(calls,[{count:4,titles:['가온별 선생님께 답장']}]);assert.equal(shown[0].body,'가온별 선생님께 답장 외 3건');
  await seed([due(MON,'학생 상담 기록 제출')],on);await open(MON+'T09:00:00');assert.deepEqual([calls[0].titles,shown[0].body],[[],'자세한 내용은 대시보드에서 확인해 주세요.']);
  // 성으로 시작하는 학교 말은 이름이 아니다.
  await seed([due(MON,'교육과정 설문지 제출'),due(MON,'신입생 예비소집')],on);await open(MON+'T09:00:00');assert.deepEqual(calls,[{count:2,titles:['교육과정 설문지 제출','신입생 예비소집']}]);
  await seed([due(MON,'박서연 서류 제출'),due(MON,'김민준 학생 상담 일지')],on);await open(MON+'T09:00:00');assert.deepEqual(calls,[{count:2,titles:[]}]);
  // 학교 서버를 쓰는 PC는 학교 자료를 받을 때까지 기다린다. 쓰지 않는 PC는 기다리지 않는다.
  cut=true;await seed([due(MON)],on);await open(MON+'T09:00:00',3000);assert.equal(await js('document.querySelector("#teamRefresh").hidden'),false);assert.equal(calls.length,0,'학교 자료를 기다린다');cut=false;
  server=false;await seed([due(MON)],on);await open(MON+'T09:00:00',2500);assert.equal(await js('document.querySelector("#teamRefresh").hidden&&!!window.dashApp.team'),true);assert.equal(calls.length,1,'혼자 쓰는 PC는 바로 울린다');
  // 그래도 임시공휴일 확인은 끝난 뒤에 울린다.
  neis=[{date:'2027-04-14',title:'임시공휴일'}];slow=2500;await seed([due('2027-04-14')],on);await open('2027-04-14T09:00:00',4000);assert.equal(calls.length,0,'임시공휴일 확인을 기다린다');
  slow=0;server=true;
  // 휴일을 확인하지 못했으면 바로 울리지 않고 다시 물어본다(WD-067). 1분이 지나도 안 되면 달력의 공휴일만 보고 울린다.
  down=true;await seed([due('2027-04-14')],on);await open('2027-04-14T09:00:00',2000);assert.equal(calls.length,0,'조회 실패를 확인한 것으로 보지 않는다');
  down=false;await wait(8000);assert.equal(calls.length,0,'다시 물어 임시공휴일을 알았다');assert.match(await js('document.querySelector("#neisHint").textContent'),/1건/);
  down=true;await open('2027-04-14T09:00:00',2000);assert.equal(calls.length,0);await js('(()=>{const n=Date.now;Date.now=()=>n()+61000;return true})()');await wait(8000);assert.equal(calls.length,1,'끝내 안 되면 울린다');
  down=false;neis=[];
  // 건수 알림도 켜 둔 사람: 아침 알림 전에는 오늘 마감을 빼고, 알린 뒤에도 다시 울리지 않는다.
  await seed([due(MON),due(TUE,'내일 할 일')],{...on,desktop:true});
  await open(MON+'T08:10:00');assert.deepEqual([calls.length,counts],[0,[1]],'내일 마감 한 건만');
  await open(MON+'T09:00:00');assert.deepEqual([calls.length,counts],[1,[]]);
  // 오늘 마감이 없으면 울리지 않는다.
  await seed([due(TUE)],on);await open(MON+'T09:00:00');assert.equal(calls.length,0);
  // 배정표의 내 몫도 센다.
  await seed([],on,[{id:'c1',title:'축제 준비',owner:'가온별',due:'',eid:'',items:[{id:'i1',who:'나',text:'안내장 만들기',due:MON,done:false},{id:'i2',who:'가온별',text:'무대',due:MON,done:false}]}]);
  await open(MON+'T09:00:00');assert.deepEqual(calls,[{count:1,titles:['안내장 만들기']}]);
 }
 c.debugger.detach();
 console.log('PASS',width,'고른 사람에게만, 평일 하루 한 번, 휴일 쉼, 문구 가리기, 겹쳐 울리지 않기');
});
