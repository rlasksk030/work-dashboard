'use strict';
// 주간업무 한 장 인쇄. 인쇄 창 대신 같은 화면을 PDF로 받아 종이 크기, 장수, 빠진 글자를 본다. 가상 자료만 쓴다.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {WebContentsView}=require('electron');
const {exercise}=require('./electron-teacher.cjs');
const {readPdfInfo}=require('../app/pdf-table.cjs');
const tight=t=>String(t).replace(/\s+/g,'');
exercise('print',async({js,c,load,wait,until,click,goto,shot,width})=>{
 await load();if(await js('document.querySelector("#intro").open'))await click('#introOK');
 // 다음 해 3월 둘째 주(월~일). 쉬는 날이 없는 주다.
 const first=new Date(Date.UTC(new Date().getFullYear()+1,2,8));first.setUTCDate(8+(8-first.getUTCDay())%7);
 const day=n=>new Date(+first+n*864e5).toISOString().slice(0,10);
 const ev=(n,title,more={})=>({id:'e'+Math.random().toString(36).slice(2),cal:'school',kind:'일정',sec:'업무',date:day(n),title,time:'',ttxt:'',place:'',owner:'',target:'',etc:'',done:false,...more});
 const show=async(events,ui={})=>{
  const s={events,ui:{emptyStart:1,...ui},sheets:[{id:'duty',name:'업무분장표',rows:[['이름','직위','부서','담당 업무','장소'],['나','교사','연구','자료 검토','교무실'],['가온별','교사','교무','정보','']]}]};
  await js('localStorage.setItem("work-dash-v2",'+JSON.stringify(JSON.stringify(s))+');localStorage.setItem("work-dash-view","pc");true');
  await load();await wait(250);if(width<700&&await js('!!document.querySelector("[data-pcview]")?.offsetWidth'))await click('[data-pcview]');
  await goto('sched-cal');await js('goDate('+JSON.stringify(day(0))+');true');await wait(80);
  await goto('sched-week');await js('document.querySelector("[data-wkday]")?.click();true');
  // 주간업무는 고른 날의 주를 연다. 다르면 다음 주 단추로 옮긴다.
  for(let i=0;i<70&&!await js('document.querySelector("#wkfd option")?.value==='+JSON.stringify(day(0)));i++)await js('document.querySelector("[data-wkgo=\\"7\\"]").click();true');
  assert.equal(await js('document.querySelector("#wkfd option").value'),day(0));
 };
 const print=async name=>{
  await js('window.print=()=>{window.printed=(window.printed||0)+1};true');await click('#wkprint');
  assert.equal(await js('document.body.classList.contains("weekPrinting")'),true);
  const size=await js('document.querySelector("#weekPrint").style.fontSize');
  const pdf=new Uint8Array(await c.printToPDF({preferCSSPageSize:true}));
  if(process.env.WD_SHOTS)fs.writeFileSync(path.join(process.env.WD_SHOTS,width+'-'+name+'.pdf'),pdf);
  const raw=Buffer.from(pdf).toString('latin1'),box=raw.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/),pages=(raw.match(/\/Type\s*\/Page\b/g)||[]).length;
  const info=await readPdfInfo(pdf,{View:WebContentsView});
  await wait(100);assert.equal(await js('!document.querySelector("#weekPrint")&&!document.body.classList.contains("weekPrinting")'),true,'인쇄 뒤 원래 화면');
  return {pages,box:[Math.round(+box[1]),Math.round(+box[2])],size,text:tight(info.rows.flat().join(' '))}
 };
 const long='별빛 독서 축제 운영을 위한 학년별 준비 사항 안내와 공간 배치 확인 및 물품 정리 협의';
 await show([ev(0,'기획 협의',{ttxt:'14:00~15:00',time:'14:00',place:'회의실',owner:'가온별',target:'대상표시말',etc:'비고표시말',note:'메모표시말'}),ev(0,'학년 연수',{sec:'출장',time:'09:00'}),ev(2,long,{place:'본관 2층 시청각 자료실',owner:'가온별, 나래솔, 다은결'}),ev(5,'토요 행사'),
  ev(7,'다음 주 일정'),ev(3,'목록표 제출',{cal:'me',kind:'마감'}),ev(3,'끝낸 마감',{cal:'me',kind:'마감',done:true}),ev(3,'개인 약속',{cal:'me'}),ev(1,'다른 분 마감',{kind:'마감',owner:'가온별'})]);
 if(width<700)await shot('week','#wkedit .wktools');
 let p=await print('one');
 assert.equal(p.pages,1);assert.deepEqual(p.box,[595,842],'A4 세로');assert.equal(p.size,'10.5pt');
 for(const t of ['주간업무3월','14:00~15:00','기획협의','회의실','가온별','학년연수',...long.split(' '),'본관','2층','시청각','자료실','토요행사','일정없음','이번주내마감','목록표제출','다른분마감'])assert.ok(p.text.includes(t),t+' 빠짐 '+p.text.slice(0,600));
 assert.ok(p.text.indexOf('학년연수')<p.text.indexOf('기획협의'),'이른 시각부터');
 for(const t of ['다음주일정','끝낸마감','개인약속','표시말','표복사','한줄넣기','이번주내마감이','업무대시보드','설정','비밀번호'])assert.ok(!p.text.includes(t),t+' 들어감');
 if(width===1366){
  // ‘내 것만’으로 보고 있으면 보이는 것만 인쇄한다.
  await click('#wkMine');p=await print('mine');assert.ok(p.text.includes('내업무')&&!p.text.includes('기획협의')&&p.text.includes('목록표제출'));await click('#wkMine');
  // 일정이 많으면 글자를 줄여 한 장에, 그래도 넘치면 빠뜨리지 않고 두 장에.
  const many=n=>Array.from({length:n},(_,i)=>ev(i%5,'행사'+String(i).padStart(3,'0')+' 준비 협의',{time:'10:00',place:'강당',owner:'가온별'}));
  await show(many(40));p=await print('many');assert.equal(p.pages,1);assert.ok(parseFloat(p.size)<10.5&&parseFloat(p.size)>=8.5,p.size);
  for(let i=0;i<40;i++)assert.ok(p.text.includes('행사'+String(i).padStart(3,'0')),i+'번 빠짐');
  await show(many(90));p=await print('two');assert.ok(p.pages>=2);
  for(let i=0;i<90;i++)assert.ok(p.text.includes('행사'+String(i).padStart(3,'0')),i+'번 빠짐');
 }
 console.log('PASS',width,'A4 세로 한 장, 줄바꿈, 많으면 줄이고 넘치면 다음 장, 다른 내용은 빠짐');
});
