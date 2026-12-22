'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../app/index.html'),'utf8');
function section(a,b){
 const i=html.indexOf(a),j=html.indexOf(b,i);
 assert.ok(i>=0&&j>i);return html.slice(i,j)
}
const fixtures=[];
const {parseSpend,parseText,choose,mParse,dateFeatures,dateEstimate,dateFit}=vm.runInNewContext([
 section('const WK=','const TODAY='),
 section('const md=d=>','const esc=s=>'),
 section('const HOL=','const wd='),
 section('//PARSER-START','//PARSER-END'),
 section('function spendWon(','function drawSpConf('),
 section('function mParse(','function previewQuick('),
 section('// DATE-MODEL-START','// DATE-MODEL-END'),
 '({parseSpend,parseText,choose:chooseReference,mParse,dateFeatures,dateEstimate,dateFit})'
].join('\n'),{TODAY:new Date(2026,11,21),spNames:()=>[],uid:()=>'fixture',S:{events:[]},allEvents:(a,b)=>fixtures.filter(x=>x.date>=a.toLocaleDateString('sv-SE')&&x.date<=b.toLocaleDateString('sv-SE')),
 byTime:(a,b)=>a.date.localeCompare(b.date)});
const note=s=>parseText(s,'auto');
test('품의 단위와 숫자가 온전할 때만 원으로 환산한다',()=>{
 for(const [s,expected] of [['12 만 원',120000],['125,000원',125000],['12만 3천 원',123000],['12.5만원',125000],['1,2원',0],['12만 원 / 9만원',0],['12 원\n품의금액 13 원',0],['1 2만 원',0],['약 15만원',0],['12억 원',0]]){
  assert.equal(parseSpend('품 의 금 액 : '+s).amt,expected,s);
 }
});
test('기안일과 납품기한은 순서와 무관하게 구분한다',()=>{
 const d=parseSpend('납 품 기한 : 2027. 4. 28.\n기 안 일 : 2027. 4. 8.\n품의금액 : 12만 원\n잔액 : 34만원');
 assert.equal(d.date,'2027-04-08');assert.equal(d.amt,120000);assert.equal(d.dates.length,2);
 assert.equal(parseSpend('기안일 : 2027. 2. 30.').date,'');
 assert.equal(parseSpend('납품기한 : 2027. 2. 17.').date,'');
});
test('오전과 오후, 정오와 자정, 마침표, 종료 시각을 구분한다',()=>{
 for(const [time,expected] of [['오후 2:30','14:30'],['오후 2시 30분','14:30'],['오전 12:30','00:30'],['오후 12시','12:00']]){
  const [c]=note('2027. 04. 07. '+time+' 회의');assert.equal(c.time,expected);assert.equal(c.title,'회의')
 }
 const [c]=note('2027. 04. 07. 14:00~16:00 독서 협의회');
 assert.equal(c.ttxt,'14:00~16:00');assert.equal(c.title,'독서 협의회');
});
test('잘못된 날짜와 시간, 취소·부정·변경은 바로 넣지 않는다',()=>{
 for(const s of ['2. 30. 10:00 회의','4. 9. 25:70 협의회','4. 8. 14:30 연수 취 소','4. 9. 15:00 회의는 진행하지 않습니다.','4. 9. 14:00 회의가 15:00으로 변경됩니다.']){
  assert.equal(note('2027. '+s)[0].on,false,s)
 }
 const [a,b]=note('보낸 시각: 2027.04.05 08:51\n오늘 15:00 교직원 회의는 취소됐어요.\n다음 주 화요일 14:30에 다시 모입니다.');
 assert.equal(a.on,false);assert.equal(b.on,false);assert.equal(b.title,'교직원 회의');assert.equal(b.date,'2027-04-13');
});
test('발송일과 회신 기한, 장소와 같은 날 다른 시각을 구분한다',()=>{
 const [c]=note('보낸 시각: 2027.04.05 09:02\n금요일까지 수요 조사 회신 부탁드립니다.');
 assert.equal(c.date,'2027-04-09');assert.equal(c.title,'수요 조사 회신');
 const [a,b]=note('2027. 4. 8. 13:00 기획 회의\n14:00 본행사\n장소: 강당');
 assert.equal(a.place,'');assert.equal(b.place,'강당');assert.equal(b.date,a.date);
});
test('학교 업무의 1~6시는 오후로 읽고 오전이나 24시간 표기를 존중한다',()=>{
 for(const [time,expected] of [['2시 30분','14:30'],['2시 반','14:30'],['2:30','14:30'],['2 시 30 분','14:30'],['오전 2:30','02:30'],['오전 2시 반','02:30'],['0시','00:00'],['9시','09:00'],['12시','12:00'],['14:30','14:30'],['6시','18:00']]){
  const [c]=note('2027. 4. 7. '+time+' 준비 회의');
  assert.equal(c.time,expected,time);assert.equal(c.title,'준비 회의',time);
 }
 assert.equal(note('2027. 4. 7. 오전 2:30~3:30 회의')[0].ttxt,'02:30~03:30');
 assert.equal(note('2027. 4. 7. 2시간 연수')[0].time,'');
});
test('본문과 번호가 붙은 안내의 반복은 한 건, 수령 요청은 별도 후보',()=>{
 const list=note('보낸 시각: 2027.04.05 08:51\n[전 교직원 연수 안내]\n오늘 4월 5일(월) 2:30~4:30, 전 교직원 대상 독서\n연수를 실시합니다.\n1. 일 시: 2027. 4. 5.(월)14:30~16:30\n2.장소: 꿈터\n3.대 상: 전 교직원\n4.내용: 책 만들기\n자료집을 꼭 챙겨 주세요.');
 assert.equal(list.length,2);const [a,b]=list;
 assert.equal(a.title,'독서 연수');assert.equal(a.place,'꿈터');assert.equal(a.target,'전교직원');
 assert.equal(a.ttxt,'14:30~16:30');assert.equal(b.title,'자료집 챙기기');assert.equal(b.on,false);
});
test('제출 완료 안내가 있으면 증빙서류와 기한만 제안한다',()=>{
 const [c]=note('보낸 시각: 2027.04.05 08:51\n<업무 지원비 지급>\n영 수 증, 이수증 등 증 빙 자 료 를\n4 월 9 일 금 요 일 까지 제 출 해 주시기 바랍니다.\n(일부 제출 완료)\n20270405120422.jpg');
 assert.equal(c.date,'2027-04-09');assert.equal(c.title,'업무지원비 증빙자료 제출');
 assert.equal(c.on,false);assert.match(c.etc,/영수증.*이수증/);
});

const april=s=>note('보낸 시각: 2027.04.05 08:51\n'+s)[0];
test('회의 날짜보다 명시한 제출 기한을 우선하고 날짜 생략은 발송일과 대조한다',()=>{
 const c=april('4월 8일 회의 자료를 4월 6일까지 제출해 주세요.');
 assert.equal(c.date,'2027-04-06');assert.match(c.title,/회의 자료/);
 const d=april('6일(화) 2시까지 신청서 제출');
 assert.equal(d.date,'2027-04-06');assert.equal(d.time,'14:00');
 assert.equal(april('6일(금) 2시까지 신청서 제출').on,false);
});
test('장소와 교시를 제목에서 분리하고 정오는 낮 12시로 표시한다',()=>{
 const e=april('4월 8일 2시 반 강당에서 연수');
 assert.equal(e.place,'강당');assert.equal(e.title,'연수');assert.equal(e.time,'14:30');
 assert.equal(april('4월 7일 정오까지 신청서 제출').time,'12:00');
 assert.equal(april('4월 7일 1~2교시 교육활동').ttxt,'1~2교시');
});
test('여러 날과 서로 다른 두 시각은 자동 등록하지 않는다',()=>{
 const e=april('4월 6일~8일 교직원 연수');
 assert.equal(e.on,false);assert.equal(e.title,'교직원 연수');
 assert.equal(april('4월 7일 2시 기획 회의 3시 전체 회의').on,false);
});
const {importWeekly,weekClipboard}=vm.runInNewContext([
 section('const WK=','const TODAY='),
 section('//PARSER-START','//PARSER-END'),
 section('function okSecHead','function weekCandidates'),
 section('function wkTime(','let wkEditId='),
 '({importWeekly,weekClipboard})'
].join('\n'),{TODAY:new Date(2026,11,21),uid:()=>'fixture'});
test('12월과 새해가 만나는 주를 한 번씩 읽고 빈 열과 셀 안 줄바꿈을 유지한다',()=>{
 const rows=weekClipboard('\t월\t화\t수\t목\t금\r\n구분\t28\t29\t30\t31\t1\r\n"교육\n활동"\t\t\t\t"1.협의 / 2시 반\n연수"\t기념일');
 const a=importWeekly(rows,2026,12).out,b=importWeekly(rows,2027,1).out;
 assert.equal(a.length,2);assert.equal(a[0].date,'2026-12-31');assert.equal(a[0].time,'14:30');
 assert.equal(a[0].title,'협의');assert.equal(b.length,1);assert.equal(b[0].date,'2027-01-01');
 assert.throws(()=>importWeekly(rows,2026,11));
 assert.throws(()=>importWeekly(rows.slice(1),2026,12));
 assert.throws(()=>weekClipboard('구분\t"끊긴 표'));
});

test('협의와 자료 제출을 두 건으로 나누고 바로 앞 행사의 주를 따른다',()=>{
 for(const split of [', ','，','\n','. ']){
  const rows=note('다음 주 수요일 2시 반 강당에서 협의'+split+'자료는 화요일까지 제출');
  assert.equal(rows.length,2);const [meet,due]=rows;
  assert.equal(meet.date,'2026-12-30');assert.equal(meet.time,'14:30');assert.equal(meet.place,'강당');
  assert.equal(meet.kind,'일정');assert.equal(due.kind,'마감');assert.equal(due.date,'2026-12-29');assert.equal(due.time,'');
 }
 const [,d]=note('다음 주 수요일 2시 반 강당에서 협의, 자료는 이번 주 화요일까지 제출');
 assert.equal(d.date,'2026-12-22');
});
test('괄호 안 장소와 전날 제출을 분리한다',()=>{
 const [e,d]=note('내일 14:30~16:00 전체 회의 (장소: 강당). 자료는 전날까지 제출');
 assert.equal(e.title,'전체 회의');assert.equal(e.place,'강당');assert.equal(d.date,'2026-12-21');
});
test('주 표현 없이 사전 요청을 받으면 한 달 안의 같은 행사 후보만 보여준다',()=>{
 fixtures.push(...['2027-01-08','2027-01-23','2026-12-20','2026-12-29'].map((date,i)=>({cal:'school',id:'m'+i,date,title:i===3?'교직원 워크숍':'교육과정 워크숍'})));
 try{
  for(const text of ['교육과정 워크숍 자료 미리 제출해 주세요','다음 주 교육과정 워크숍 자료 사전 회신해 주세요']){
   const [r]=note(text);assert.equal(r.week.options.length,text.startsWith('다음 주')?2:1);assert.equal(r.week.options[0].date,'2027-01-08');assert.equal(r.on,false);
  }
 }finally{fixtures.length=0}
});
test('품의명과 품의제목, 최대 500행 주간업무를 처리한다',()=>{
 for(const name of ['품의명','품 의 제 목','건명'])assert.equal(parseSpend(name+' : 도서 구입\n품의금액 : 12만 원').title,'도서 구입');
 assert.equal(weekClipboard('구분\t업무\n'.repeat(500)).length,500);
 assert.throws(()=>weekClipboard('구분\t업무\n'.repeat(501)),/500/);
});

test('인용과 이전 답장은 제외하고 오래된 본문은 확인 전까지 선택하지 않는다',()=>{
 const raw='보낸 시간: 2026.12.21 09:00\n내일 2시 회의\n> 12월 11일 3시까지 회신 요청\n-----Original Message-----\n12월 28일 연수';
 const a=note(raw);assert.equal(a.length,1);assert.equal(a[0].date,'2026-12-22');
 assert.equal(note(' > 12월 11일 3시까지 회신 요청').length,0);
 assert.equal(note('2026.12.11 3시 회의')[0].on,false);
});
test('월요일부터 일요일까지 같은 주의 발송일이면 다음 주 회의와 제출 기한이 일치한다',()=>{
 for(let day=21;day<=27;day++){
  for(const sep of [', ','. ','\n']){
   const [a,b]=note('보낸 시각: 2026.12.'+day+' 09:11\n다음 주 수요일 오후 2시 회의입니다'+sep+'자료는 화요일까지 제출해 주세요.');
   assert.equal(a.date,'2026-12-30');assert.equal(a.time,'14:00');assert.equal(b.date,'2026-12-29');
  }
 }
});
test('워크숍 전날까지 보내 달라는 부탁은 후보마다 실제 전날을 사용한다',()=>{
 fixtures.push(...['2026-12-28','2027-01-08'].map((date,i)=>({cal:'school',id:'w'+i,date,title:'워크숍'})));
 try{
  const rows=note('워크숍 전날까지 자료 보내 주세요');
  assert.equal(rows.length,1);const a=rows[0];assert.equal(a.week?.options.length,2);assert.equal(a.on,false);
  choose(a,'w0');assert.equal(a.date,'2026-12-27');choose(a,'w1');assert.equal(a.date,'2027-01-07');
 }finally{fixtures.length=0}
});
test('학년·날짜가 들어간 제목과 구분용 빗금을 구별한다',()=>{
 const r=importWeekly([['','월','화','수','목','금'],['구분','21','22','23','24','25'],['교육활동','1/2학년 현장체험학습 / 09:00 / 박물관','6/7 담당자 연수','협의/14:30/강당']],2026,12).out;
 assert.equal(r[0].title,'1/2학년 현장체험학습');assert.equal(r[0].time,'09:00');assert.equal(r[0].place,'박물관');
 assert.equal(r[1].title,'6/7 담당자 연수');assert.equal(r[2].time,'14:30');
});
const parsePlan=vm.runInNewContext([
 section('const WK=','const TODAY='),section('//PARSER-START','//PARSER-END'),
 section('function gradeOwner(','const PLANEX='),'parsePlan'
].join('\n'),{TODAY:new Date(2026,11,21),staff:()=>[]});
test('계획서의 잘못된 날짜·취소·기간을 일정과 담당자 할 일에 똑같이 반영한다',()=>{
 const plan=parsePlan([['연수 계획'],['일시','내용','담당'],['2. 30.(화)','회의','나'],['4.12~4.13','실습','나'],['4월 15일','안전 점검 취소','나']]);
 assert.equal(plan.events.some(e=>e.date==='2027-03-02'),false);
 assert.equal(plan.events.filter(e=>e.on&&e.title==='안전 점검 취소').length,0);
 assert.equal(plan.items.some(e=>e.on&&e.text!=='실습'),false);
 assert.equal(plan.events.filter(e=>e.title==='실습').map(e=>e.date).join(),'2027-04-12,2027-04-13');
 const bad=parsePlan([['행사 계획'],['일시: 2027. 2. 29.']]);
 assert.equal(bad.events.some(x=>x.on||x.date),false);
});

test('담당 표에 적은 기한을 행사 날짜로 바꾸지 않는다',()=>{
 const plan=parsePlan([['졸업식 운영 계획'],['일시: 2027. 1. 5.(화) 10:00'],['담당자','담당 업무','기한'],
  ['나','순서지 만들기','12월 28일(월)'],['나','음향 점검','1월 4일(월)'],['나','의자 준비',''],['나','현수막 신청','추후 안내']]);
 const [a,b,c,d]=plan.items;
 assert.equal(a.due,'2026-12-28');assert.equal(b.due,'2027-01-04');
 assert.equal(c.due,'2027-01-05');
 assert.equal(d.due,'');assert.match(d.warn,/기한을 확인/);
});

test('명시한 행사 날짜와 그 전 주 금요일 마감을 놓치지 않는다',()=>{
 const [,a]=note('12월 30일(수) 협의회, 자료는 화요일까지');
 assert.equal(a.date,'2026-12-29');assert.equal(a.on,true);
 const [,b]=note('다음 주 월요일 협의회, 자료는 금요일까지');
 assert.equal(b.date,'2026-12-25');assert.equal(b.on,false);assert.match(b.warn,/공휴일/);
 const [,c]=note('다음 주 월요일 협의회, 자료는 다음 주 금요일까지 제출');
 assert.equal(c.date,'2027-01-01');assert.equal(c.on,false);
});
test('행사명과 자료 제출만 있어도 한 달 안의 일정을 제시한다',()=>{
 fixtures.push({id:'w2',title:'교육과정 워크숍',cal:'school',date:'2027-01-06'});
 try{assert.ok(note('교육과정 워크숍 자료 제출').some(c=>c.week?.options.some(o=>o.id==='w2')));assert.ok(note('교육과정 워크숍 자료를 제출해 주세요').some(c=>c.week?.options.some(o=>o.id==='w2')))}
 finally{fixtures.pop()}
});
test('학년, 기념일, 안내문 제목과 실제 날짜를 구분한다',()=>{
 for(const s of ['1/2학년 현장체험 협의','3.1절 행사 준비','설문 마감 안내문 작성','1/2학기 행사']){
  const r=mParse(s);assert.equal(r.date,'');assert.equal(r.kind,'일정');assert.equal(r.title,s);
 }
 assert.equal(mParse('1/2학년 목요일 협의').title,'1/2학년 협의');
 assert.equal(mParse('1/2학년 12월 24일 연수').date,'2026-12-24');
 const next=mParse('다음 달 5일 연수');
 assert.equal(next.date,'2027-01-05');assert.equal(next.title,'연수');
});
test('자료의 성격에 따라 행사 전후의 기한을 구분하고 애매하면 확인한다',()=>{
 const [,report]=note('12월 29일(화) 연수입니다. 연수 결과 보고서는 목요일까지');
 assert.equal(report.date,'2026-12-31');assert.equal(report.choice.flexible,false);
 const [,pre]=note('12월 29일 연수, 사전 사진은 목요일까지 제출');
 assert.equal(pre.date,'2026-12-24');assert.equal(pre.choice.flexible,false);
 const [,past]=note('오늘 3시 회의입니다. 자료는 목요일까지');
 assert.equal(past.date,'2026-12-24');assert.equal(past.on,false);
 const [,second]=note('12월 29일 연수, 수요일 교내 회의');
 assert.equal(second.date,'2026-12-30');assert.equal(second.on,false);
});
test('한두 번의 수정은 추천을 바꾸지 않으며 상충하는 수정은 확신을 낮춘다',()=>{
 const m={enabled:true,count:0,weights:{},samples:{}};
 const feature=dateFeatures('독서 연수','현장 사진 제출');
 const other=dateFeatures('협의회','명단 회신');
 for(let i=0;i<3;i++)dateFit(m,other,true);
 for(let i=0;i<2;i++)dateFit(m,feature,true);
 assert.equal(dateEstimate(m,feature),'');
 dateFit(m,feature,true);
 assert.equal(dateEstimate(m,dateFeatures('음악 연수','활동 기록 제출')),'after');
 assert.equal(dateEstimate(m,dateFeatures('음악 연수','영수증 제출')),'');
 dateFit(m,feature,false);assert.equal(dateEstimate(m,feature),'');
 m.enabled=false;assert.equal(dateEstimate(m,other),'');
});
