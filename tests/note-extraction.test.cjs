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
const {noteAsks,noteQuiet,noteKeep,latestNote,nearBook,parseSpend,parseText,choose,mParse,roughTitle,dateFeatures,dateEstimate,dateFit,rosterRows}=vm.runInNewContext([
 section('const WK=','const TODAY='),
 section('const md=d=>','const esc=s=>'),
 section('const HOLS=','const wd='),
 section('//PARSER-START','//PARSER-END'),
 section('function spendWon(','function drawSpConf('),
 section('function mParse(','function previewQuick('),
 section('// DATE-MODEL-START','// DATE-MODEL-END'),
 section('function nearBook(','// 쪽지에 적혀 있던 링크'),
 section('const NOTNAME2=','// 담당 칸에 적혔지만'),
 '({noteAsks,noteQuiet,noteKeep,latestNote,nearBook,parseSpend,parseText,choose:chooseReference,mParse,roughTitle:typeof roughTitle==="function"?roughTitle:()=>null,dateFeatures,dateEstimate,dateFit,rosterRows})'
].join('\n'),{TODAY:new Date(2026,11,21),spNames:()=>[],budParts:()=>({work:{items:[]}}),budPath:(...a)=>a.filter(Boolean).join(' › '),uid:()=>'fixture',S:{events:[]},allEvents:(a,b)=>fixtures.filter(x=>x.date>=a.toLocaleDateString('sv-SE')&&x.date<=b.toLocaleDateString('sv-SE')),
 byTime:(a,b)=>a.date.localeCompare(b.date)});
const note=s=>parseText(s,'auto');
test('품의 단위와 숫자가 온전할 때만 원으로 환산한다',()=>{
 for(const [s,expected] of [['12 만 원',120000],['125,000원',125000],['12만 3천 원',123000],['12.5만원',125000],['1,2원',0],['12만 원 / 9만원',0],['12 원\n품의금액 13 원',0],['1 2만 원',0],['약 15만원',0],['12억 원',0]]){
  assert.equal(parseSpend('품 의 금 액 : '+s).amt,expected,s);
 }
});
test('예산 글: 감액·잔액으로 적힌 금액은 쓸 돈으로 넣지 않고, 소수 금액을 날짜로 읽지 않는다',()=>{
 assert.equal(parseSpend('건명: 검사용 지출\n(120,000원)').amt,0);
 for(const line of ['- 120,000원','△ 120,000원','감액 120,000원','집행잔액 120,000원','( 120,000원)','반납 120,000원','120,000원-']){
  const d=parseSpend('건명: 검사용 지출\n'+line);
  assert.equal(d.amt,0,line);assert.match(d.help,/넣지 않았어요/,line);
 }
 // 금액 뒤에 붙은 말(‘120,000원 감액’)과 그 말만 적힌 바로 윗줄도 본다.
 for(const line of ['120,000원 감액','감액\n120,000원','120,000원 반납 예정','반납 금액\n금액: 120,000원','금액: 120,000원 감액']){
  assert.equal(parseSpend('건명: 검사용 지출\n'+line).amt,0,line);
 }
 assert.equal(parseSpend('건명: 검사용 지출\n금액 120,000원\n잔액 30,000원').amt,120000);
 assert.equal(parseSpend('건명: 감액 없는 검사용 지출\n120,000원').amt,120000);
 // ‘금액’·‘합계’ 이름표가 붙어 있어도 빼는 돈·남은 돈이면 넣지 않는다.
 for(const line of ['감액 금액: 50,000원','반납 금액: 50,000원','잔액 금액: 500,000원','집행 잔액 합계: 500,000원','이월 금액 30,000원']){
  const d=parseSpend('건명: 검사용 지출\n'+line);
  assert.equal(d.amt,0,line);assert.match(d.help,/넣지 않았어요/,line);
 }
 assert.equal(parseSpend('건명: 검사용 지출\n금액: 50,000원').amt,50000);
 assert.equal(parseSpend('건명: 검사용 지출\n품의금액: 50,000원\n잔액: 450,000원').amt,50000);
 assert.equal(parseSpend('건명: 검사용 지출\n120,000원').amt,120000);
 assert.equal(parseSpend('건명: 검사용 지출\n금 120,000원').amt,120000);
 const d=parseSpend('건명: 검사용 지출\n품의금액 1.5만 원');
 assert.equal(d.amt,15000);assert.equal(d.date,'');assert.equal(d.dates.length,0);
 assert.equal(parseSpend('건명: 검사용 지출\n품의금액 12만 원\n기안일 2027. 4. 8.').date,'2027-04-08');
});
test('명단: 주소 앞 칸이 업무 말이면 그 앞의 이름을 쓰고, 이름과 주소를 가로로 늘어놓은 줄은 차례대로 짝짓는다',()=>{
 const names=t=>Array.from(rosterRows(t,'school.example').rows,x=>[x.name,x.email.split('@')[0]]);
 assert.deepEqual(names('가상가 | 업무 | first@school.example'),[['가상가','first']]);
 assert.deepEqual(names('가상가 | 정보 | first@school.example'),[['가상가','first']]);
 assert.deepEqual(names('가상가 | 연구기획 | first@school.example'),[['가상가','first']]);
 assert.deepEqual(names('교무부 가상가 first@school.example'),[['가상가','first']]);
 assert.deepEqual(names('업무 first@school.example'),[['','first']]);
 // 주소 앞 칸이 목록에 없는 업무·부서 말이어도 그 앞에 세 글자 이름이 있으면 이름을 쓴다.
 for(const duty of ['연수','복지부','늘봄','과학실','기록','홍보팀','돌봄교실'])assert.deepEqual(names('가상가 | '+duty+' | first@school.example'),[['가상가','first']],duty);
 // 부서가 앞에 오는 표와, ‘실’로 끝나는 이름은 그대로다.
 assert.deepEqual(names('복지부 | 가상가 | first@school.example'),[['가상가','first']]);
 assert.deepEqual(names('교무부 | 김영실 | first@school.example'),[['김영실','first']]);
 assert.deepEqual(names('김영실 | first@school.example'),[['김영실','first']]);
 assert.deepEqual(names('김영실 | 연수 | first@school.example'),[['김영실','first']]);
 // 글자 읽기가 한 줄의 주소만 엉뚱하게 읽으면 그 줄이 말없이 빠지지 않게 이름을 따로 돌려준다.
 const table=mid=>rosterRows(['이름 이메일 직위','가상가 first@school.example 교사',mid,'가상다 third@school.example 교사'].join('\n'),'school.example');
 assert.deepEqual([...table('가 상 나 521308.10(95다1001.6%307016 교사').lost],['가상나']);
 assert.deepEqual([...table('가 상 나 521308.10(95다1001.6%307016 교사').rows.map(r=>r.name)],['가상가','가상다']);
 // 주소가 읽힌 줄, 칸 안에서 줄이 바뀐 업무 글, 표의 맨 위·맨 아래 줄은 세지 않는다.
 assert.equal(table('가상나 second@school.example 교사').lost,undefined);
 assert.equal(table('교육과정 운영 및 평가').lost,undefined);
 assert.equal(rosterRows('가상나 521308.10(95다1001 교사\n가상가 first@school.example\n가상다 third@school.example','school.example').lost,undefined);
 // ‘교무부장’ 같은 직책은 사람 이름으로 넣지 않는다.
 assert.deepEqual(names('가상가 교무부장 first@school.example second@school.example'),[['가상가','first'],['','second']]);
 assert.deepEqual(names('가상가 | 연구부장 | first@school.example'),[['가상가','first']]);
 assert.deepEqual(names('부장 first@school.example'),[['','first']]);
 assert.deepEqual(names('가상가   가상나   first@school.example   second@school.example'),[['가상가','first'],['가상나','second']]);
 // 이름과 주소의 수가 맞지 않으면 짐작해 붙이지 않는다.
 assert.deepEqual(names('가상가 가상나 가상다 first@school.example second@school.example'),[['','first'],['','second']]);
 // 이름과 주소가 번갈아 놓인 줄은 전과 같다.
 assert.deepEqual(names('가상가 first@school.example 가상나 second@school.example'),[['가상가','first'],['가상나','second']]);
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
const {importWeekly,weekClipboard,weekShape,weekAs,weekMapFits}=vm.runInNewContext([
 section('const WK=','const TODAY='),
 section('//PARSER-START','//PARSER-END'),
 section('function okSecHead','function weekCandidates'),
 section('function wkTime(','let wkEditId='),
 '({importWeekly,weekClipboard,weekShape,weekAs,weekMapFits})'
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
// 여섯 주로 된 월별 탭(가상): 일요일부터 시작하고, 앞뒤 달의 날짜가 섞이며, 맨 아래에 다음 달 날짜만 있는 주가 한 줄 더 있다.
const sixWeeks=(y,m,fill={})=>{
 const rows=[['','','년도','월',m+'월'],['','',String(y),String(m)],[],['','일','월','화','수','목','금','토'],[]];
 const first=new Date(y,m-1,1),day=new Date(y,m-1,1-first.getDay());
 for(let w=0;w<6;w++){
  rows.push(['구분',...Array.from({length:7},()=>{const n=String(day.getDate());day.setDate(day.getDate()+1);return n})]);
  rows.push(...(fill[w]||[[],['교육\n활동\n추진\n업무'],[],['출장'],['주요\n참고사항']]));
 }
 rows.push([],['입력\n방법','한 칸에 부서별로 적어 주세요']);
 return rows
};
test('여섯 주로 된 월별 탭: 맨 아래 다음 달 주 때문에 그 달 전체를 거절하지 않는다',()=>{
 const work=['교육\n활동\n추진\n업무','','1. 부서 협의/14:00~15:00/회의실/김가람'];
 for(const [y,m,date] of [[2026,12,'2026-11-30'],[2027,1,'2027-01-04'],[2027,2,'2027-02-01'],[2026,8,'2026-08-03']]){
  const week=m===12?0:1;
  const {out,skipped}=importWeekly(sixWeeks(y,m,{1:[work],5:[[...work.slice(0,2),'1. 다음 달 일정']]}),y,m);
  assert.deepEqual(Array.from(skipped),[],y+'-'+m);
  assert.equal(out.filter(e=>e.title==='부서 협의').length,1,y+'-'+m);
  assert.ok(out.every(e=>e.date.startsWith(y+'-'+String(m).padStart(2,'0'))),y+'-'+m);
  // 다음 달 날짜만 있는 주의 일정은 이 달에 넣지 않는다.
  const lastSunday=new Date(y,m-1,1);lastSunday.setDate(1-lastSunday.getDay()+35);
  if(lastSunday.getMonth()!==m-1)assert.ok(!out.some(e=>e.title==='다음 달 일정'),y+'-'+m);
 }
 // 다른 달의 표는 전처럼 모두 거절한다.
 assert.throws(()=>importWeekly(sixWeeks(2026,12),2026,10),/연월이 달라요/);
 assert.throws(()=>importWeekly(sixWeeks(2026,12),2027,1),/연월이 달라요/);
});
test('한 주의 날짜만 요일과 안 맞으면 그 주만 빼고 알린다',()=>{
 const rows=sixWeeks(2026,12,{2:[['교육활동','','맞는 주 일정']],3:[['교육활동','','틀린 주 일정']]});
 const at=rows.map((r,i)=>r[0]==='구분'?i:-1).filter(i=>i>=0)[3];
 rows[at]=['구분','21','22','23','24','25','26','27'];
 const {out,skipped}=importWeekly(rows,2026,12);
 assert.deepEqual(Array.from(out,e=>e.title),['맞는 주 일정']);assert.deepEqual(Array.from(skipped),['21~27일']);
});
test('요일이 똑같은 앞뒤 달의 주, 요일 줄 없는 표, 최신 주가 위인 표를 제 날짜로 읽는다',()=>{
 const week=(a,b)=>['구분',...Array.from({length:b-a+1},(_,i)=>String(a+i))],W=['','일','월','화','수','목','금','토'];
 const ev=(name,col=2)=>{const r=['교육활동'];r[col]=name;return r};
 const read=(rows,y,m)=>{const {out,skipped}=importWeekly(rows,y,m);return [Array.from(out,e=>e.title+' '+e.date.slice(5)).join(),Array.from(skipped).join()]};
 const march=[W,week(22,28),ev('앞 달'),week(1,7),ev('가'),week(8,14),ev('나'),week(15,21),ev('다'),week(22,28),ev('라')];
 // 2026년 2월은 28일이라 3월과 요일이 같다.
 assert.deepEqual(read([...march,['구분','29','30','31','1','2','3','4'],ev('마')],2026,3),['가 03-02,나 03-09,다 03-16,라 03-23,마 03-30','']);
 assert.deepEqual(read([W,...march.slice(3),week(1,7),ev('다음 달')],2026,2),['가 02-02,나 02-09,다 02-16,라 02-23','']);
 // 최신 주를 위에 적은 표
 assert.deepEqual(read([W,week(22,28),ev('라'),week(15,21),ev('다'),week(8,14),ev('나'),week(1,7),ev('가')],2026,3),['가 03-02,나 03-09,다 03-16,라 03-23','']);
 // 요일 줄이 없으면 이 달에 맞지 않는 주는 빼고 알린다.
 assert.deepEqual(read([week(26,30),ev('앞 달',1),week(2,6),ev('가',1),week(9,13),ev('나',1),week(16,20),ev('다',1)],2026,3),['가 03-02,나 03-09,다 03-16','26~30일']);
 // 최신 주가 위인 두 주가 달을 걸친 표. 순서를 바꿔 적어도 같은 날짜로 읽는다.
 const D=['','월','화','수','목','금'],one=[week(4,8),ev('가',1)],two=[['구분','28','29','30','31','1'],ev('나',5)];
 assert.deepEqual(read([D,...one,...two],2027,1),['나 01-01,가 01-04','']);
 assert.deepEqual(read([D,...two,...one],2027,1),['나 01-01,가 01-04','']);
 // 3월 표를 두고 2월을 고르면, 요일이 같더라도 2월 일정으로 넣지 않는다.
 const mar=[D,week(22,26),ev('앞 달',1),week(1,5),ev('가',1),week(8,12),ev('나',1),week(15,19),ev('다',1)];
 assert.throws(()=>importWeekly(mar,2027,2),/연월이 달라요/);
 assert.deepEqual(read(mar,2027,3),['가 03-01,나 03-08,다 03-15','']);
 // 끝에 다음 달 주가 붙은 3월 표를 2월로, 앞에 1월 주가 붙은 2월 표를 3월로 골라도 마찬가지다.
 const long=[D,week(2,6),ev('가',1),week(9,13),ev('나',1),week(16,20),ev('다',1),week(23,27),ev('라',1),['구분','30','31','1','2','3'],ev('마',1)];
 assert.throws(()=>importWeekly(long,2026,2),/연월이 달라요/);
 assert.deepEqual(read(long,2026,3),['가 03-02,나 03-09,다 03-16,라 03-23,마 03-30','']);
 const feb=[D,week(25,29),ev('앞 달',1),...[1,8,15,22].flatMap((n,i)=>[week(n,n+4),ev('가나다라'[i],1)])];
 assert.throws(()=>importWeekly(feb,2027,3),/연월이 달라요/);
 assert.deepEqual(read(feb,2027,2),['가 02-01,나 02-08,다 02-15,라 02-22','']);
 // 2월 마지막 주와 3월 첫 주는 요일이 이어진다. 거꾸로 적어도 2월 것을 3월로 넣지 않고, 뺐다고 알린다.
 const last=[week(23,27),ev('졸업',1)],start=[week(2,6),ev('입학',1)];
 for(const rows of [[D,...start,...last],[D,...last,...start]]){
  assert.deepEqual(read(rows,2026,3),['입학 03-02','']);assert.deepEqual(read(rows,2026,2),['졸업 02-23','']);
  assert.deepEqual(Array.from(importWeekly(rows,2026,3).unsure),['23~27일'])
 }
});
test('붙여 쓴 빗금(업무명/대상/시간/장소/담당자)을 나누고, 줄임말·날짜·괄호 안의 빗금은 그대로 둔다',()=>{
 const one=(text,label='교육활동')=>{
  const {out}=importWeekly([['','월','화','수','목','금'],['구분','21','22','23','24','25'],[label,text]],2026,12);
  return out.map(e=>[e.title,e.target,e.ttxt,e.place,e.owner,e.etc].join('|'))
 };
 assert.deepEqual(Array.from(one('1. 도서관 개방/학생/12:20~13:00')),['도서관 개방|학생|12:20~13:00|||']);
 assert.deepEqual(Array.from(one('2. 2학기 워크숍(1차)/14:30~/회의실/김가람')),['2학기 워크숍(1차)||14:30~|회의실|김가람|']);
 assert.deepEqual(Array.from(one('1.2027교육과정연수/가상대/08:30~14:30/교감')),['2027교육과정연수||08:30~14:30||교감|가상대']);
 assert.deepEqual(Array.from(one('4. 2027.3.1.자 서류 취합(~12.4)/교감')),['2027.3.1.자 서류 취합(~12.4)||||교감|']);
 assert.deepEqual(Array.from(one('체육 수업/ 가람반/ 3교시/ 놀이터/이나래')),['체육 수업|가람반|3교시|놀이터|이나래|']);
 assert.deepEqual(Array.from(one('설명회/가상학생교육문화관/10시-12시/교장')),['설명회||10:00~12:00|가상학생교육문화관|교장|']);
 // 빗금에서 줄이 바뀐 것은 한 건이다.
 assert.deepEqual(Array.from(one('1.간담회 및 정원 회의\n/가상카페/13:00~17:00 /교감\n2. 학습공동체/10시-16:30/교장','출장')),
  ['간담회 및 정원 회의||13:00~17:00|가상카페|교감|','학습공동체||10:00~16:30||교장|']);
 // 괄호 안의 빗금은 나누지 않는다. 이름 안에 시각이 하나면 그 시각을 쓴다.
 assert.deepEqual(Array.from(one('시업식(2-6학년/1교시/강당)/김가람')),['시업식(2-6학년/1교시/강당)||||김가람|']);
 assert.deepEqual(Array.from(one('놀이시설 점검(09:00~09:30 방문 예정)')),['놀이시설 점검(09:00~09:30 방문 예정)||09:00~09:30|||']);
 for(const same of ['유/초 연계 교육 협의','월/수 방과후 안내','교사/학생 공동 연수','6/7 담당자 연수','1/2학년 현장체험학습','12. 24. 방학식 준비',
  '3. 1절 기념행사','5. 18 계기교육','6. 25 추모행사','12. 24 성탄행사','교사/학부모/학생 설문조사'])
  assert.deepEqual(Array.from(one(same)),[same+'|||||'],same);
 for(const [text,title] of [['2. 2학기 워크숍','2학기 워크숍'],['1. 6급 연수','6급 연수'],['4. 15명 견학','15명 견학']])
  assert.deepEqual(Array.from(one(text)),[title+'|||||'],text);
 assert.deepEqual(Array.from(one('유/초/중 연계 수업/10:00/교무실/김가상')),['유/초/중 연계 수업||10:00|교무실|김가상|']);
 // 맨 뒤의 이름이 ‘실’로 끝나도 담당자다. 방 이름은 장소다.
 assert.deepEqual(Array.from(one('학부모 상담/14:00/김영실')),['학부모 상담||14:00||김영실|']);
 assert.deepEqual(Array.from(one('연수/14:00/정보실')),['연수||14:00|정보실||']);
});
const parsePlan=vm.runInNewContext([
 section('const WK=','const TODAY='),section('//PARSER-START','//PARSER-END'),
 section('function gradeOwner(','const PLANEX='),'parsePlan'
].join('\n'),{TODAY:new Date(2026,11,21),staff:()=>[],roleNamed:t=>t});
test('계획서의 미정인 날짜는 고르지 않은 채 보여 주고, 장소만 미정이면 그대로 둔다',()=>{
 const plan=parsePlan([['체험학습 계획'],['일시','내용','담당'],['2027. 1. 5.(화)','사전 협의 (장소 미정)','나'],['2027. 1. 6.(수)','현장 체험 (미정)','나'],['2027. 1. 7.(목)','평가회 추후 확정','나']]);
 assert.deepEqual(Array.from(plan.events,e=>[e.on,!!e.warn].join()),['true,false','false,true','false,true']);
 assert.deepEqual(Array.from(plan.items,e=>e.on),[true,false,false]);
 // 한 ‘미정’이 날짜와 장소에 함께 걸리면 날짜도 미정이다.
 for(const [t,on] of [['일시·장소 미정',false],['날짜 및 장소 미정',false],['일시, 강사, 장소 미정',false],['장소·일시 미정',false],['강사·장소 미정',true]])
  assert.equal(parsePlan([['체험학습 계획'],['일시','내용','담당'],['2027. 1. 5.(화)','현장 체험 ('+t+')','나']]).events[0].on,on,t);
});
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
test('배율·비율·기념일·걸리는 날수는 날짜로 읽지 않는다',()=>{
 for(const s of ['1.5배 확대 복사','2/3 이상 출석 확인','3.5% 인상분 정산','1.5시간 연수','4.19 기념 계기교육','6.25 계기교육','2~3일 안에 회신','5일 이내 정산']){
  const r=mParse(s);assert.equal(r.date,'',s);assert.equal(r.title,s);
 }
 for(const [s,date] of [['12/24 배부','2026-12-24'],['12.24 점검','2026-12-24'],['12/28 이상 유무 확인','2026-12-28'],['6.25 운동장 정비','2027-06-25'],['12월 24일 전까지 제출','2026-12-24'],['30일 전 교직원 연수','2026-12-30']])
  assert.equal(mParse(s).date,date,s);
 assert.ok(note('연수 3일 전까지 신청해 주세요.').every(c=>!c.on&&!c.date));
 const rows=note('학습지는 1.5배 확대 복사해서 12월 23일까지 주세요.');
 assert.equal(rows.length,1);assert.equal(rows[0].date,'2026-12-23');assert.equal(rows[0].kind,'마감');
});
test('월을 생략한 기간은 마지막 날 하루로 줄이지 않는다',()=>{
 for(const s of ['24~26일 겨울방학 캠프','24일~26일 겨울방학 캠프']){
  assert.match(mParse(s).error,/여러 날/,s);
  const [c]=note(s+' 운영합니다.');
  assert.equal(c.date,'2026-12-24');assert.equal(c.on,false);assert.equal(c.title,'겨울방학 캠프 운영');
 }
 assert.equal(mParse('내년 3월 4일 회의').title,'회의');assert.equal(mParse('내년 3월 4일 회의').date,'2027-03-04');
 assert.equal(mParse('내년 12월 24일 회의').date,'2027-12-24');
});
test('연장과 앞당김은 새 일정이 아니라 변경 안내로 확인한다',()=>{
 for(const [s,title,date,kind] of [
  ['성적 처리 마감이 12월 30일로 연장되었습니다.','성적 처리 마감','2026-12-30','마감'],
  ['설문 응답 기한을 12월 30일(수)까지 연장합니다.','설문 응답 기한','2026-12-30','마감'],
  ['연수 신청 기간이 1월 8일까지로 연장되었으니 참고 바랍니다.','연수 신청 기간','2027-01-08','마감'],
  ['교직원 회의가 12월 23일로 앞당겨졌습니다.','교직원 회의','2026-12-23','일정'],
  ['12월 23일 협의회를 12월 30일로 미루겠습니다.','협의회','2026-12-30','일정']]){
  const [c,...more]=note(s);assert.equal(more.length,0,s);
  assert.equal(c.status,'change',s);assert.equal(c.on,false);assert.equal(c.title,title);assert.equal(c.date,date);assert.equal(c.kind,kind);
 }
 const [c]=note('연장 돌봄 신청서를 12월 24일까지 제출해 주세요.');
 assert.equal(c.status,undefined);assert.equal(c.on,true);assert.equal(c.title,'연장 돌봄 신청서 제출하기');
});
test('오늘 중·오전까지는 마감으로 읽고 제목에 남기지 않는다',()=>{
 for(const [s,title,date,slot] of [
  ['금일 중으로 급식 인원 확인 부탁드립니다.','급식 인원 확인','2026-12-21',''],
  ['12월 24일 중으로 시간표 입력 바랍니다.','시간표 입력','2026-12-24',''],
  ['내일(화) 중으로 비품 목록 보내 주세요.','비품 목록 보내기','2026-12-22',''],
  ['12월 24일 오전까지 예산 요구서 메신저로 보내 주시기 바랍니다.','예산 요구서 메신저로 보내기','2026-12-24','오전'],
  ['내일 오전 중으로 명단 보내 주세요.','명단 보내기','2026-12-22','오전']]){
  const [c]=note(s);assert.equal(c.title,title,s);assert.equal(c.date,date);assert.equal(c.ttxt,slot);assert.equal(c.kind,'마감',s);
 }
 const [e]=note('내일 오후에 소방 점검이 있습니다.');
 assert.equal(e.title,'소방 점검');assert.equal(e.ttxt,'오후');assert.equal(e.kind,'일정');
 assert.equal(note('내일 중에 전기 점검이 있습니다.')[0].kind,'일정');
 const q=mParse('금일 중으로 급식 인원 확인');assert.equal(q.title,'급식 인원 확인');assert.equal(q.kind,'마감');
});
test('교시 전후와 모이는 장소, 목록 번호를 제목에서 분리한다',()=>{
 const [a]=note('내일 1교시 후 학년 대표 선생님들 교무실로 모여 주세요.');
 assert.equal(a.ttxt,'1교시 후');assert.equal(a.place,'교무실');assert.equal(a.title,'학년 대표 선생님들 모임');
 const [b]=note('이번 주 수요일 방과후에 교무실에서 잠깐 모일게요. 안건은 졸업식 준비입니다.');
 assert.equal(b.date,'2026-12-23');assert.equal(b.place,'교무실');assert.equal(b.title,'졸업식 준비 모임');
 const [c,d]=note('1. 소방훈련: 12.29.(화) 10:30, 운동장\n2. 안전점검 결과 제출: 12.31.(목)까지, 행정실');
 assert.equal(c.title,'소방훈련');assert.equal(c.place,'운동장');assert.equal(c.time,'10:30');
 assert.equal(d.title,'안전점검 결과 제출');assert.equal(d.date,'2026-12-31');assert.equal(d.place,'행정실');assert.equal(d.on,true);
 const [e]=note('① 방학 중 근무표 작성: 12/24까지');
 assert.equal(e.title,'방학 중 근무표 작성');
 assert.equal(note('소방훈련: 12월 29일 10:30 운동장에서')[0].title,'소방훈련');
 assert.equal(note('오도담: 12월 29일까지 명단 회신')[0].from,'오도담');
 const list=note('다음 주 화요일 3시 협의회, 명단은 월요일까지');
 assert.equal(list[1].title,'명단 제출');
});
test('날짜에 붙은 조사와 여러 날짜를 확인한다',()=>{
 for(const [s,title] of [['12월 24일은 휴업일입니다.','휴업일'],['12월 24일로 예정된 연수에 참석해 주세요.','예정된 연수에 참석하기'],['1월 4일자 인사 발령 안내','인사 발령 안내'],
  ['연장 근무 신청은 12월 24일까지입니다.','연장 근무 신청'],['3. 12월 24일 14:00 협의회','협의회'],['졸업식: 1월 7일 10시, 강당','졸업식']]){
  const [c,...more]=note(s);assert.equal(more.length,0,s);assert.equal(c.title,title,s);assert.equal(c.on,true,s);
 }
 const [five]=note('24일 전까지 신청서를 제출해 주세요.');
 assert.equal(five.date,'2026-12-24');assert.equal(five.title,'신청서 제출하기');assert.match(five.warn,/하루 전/);
 assert.equal(note('5일 전까지 신청서를 제출해 주세요.')[0].on,false);
 assert.equal(note('1교시 전 학년 방송 조회가 내일 있습니다.')[0].title.includes('전 학년'),true);
 const [a]=note('12월 28일 전까지 비품을 반납해 주세요.');
 assert.equal(a.title,'비품 반납하기');assert.match(a.warn,/하루 전/);
 assert.equal(note('12.28.~12.30. 방과후 캠프 신청을 12.24.까지 받습니다.')[0].on,false);
});
test('문장 조각이 남은 제목은 바로 등록하지 않는다',()=>{
 for(const t of ['중으로 인원 확인','로 연장되었습니다','후 대표 모임','명단은','점검: ','2~ 안에 회신','자료를 보내 주세요','전 비품 반납하기','확인: 연구실'])assert.equal(roughTitle(t),true,t);
 for(const t of ['교직원 회의','급식 인원 확인','후관 점검','에너지 교육','이수증 제출','로봇 교육','은행 방문','가정통신문 발송','중간 보고서 제출','전 직원 회식','전교직원 연수','이상 징후 점검'])assert.equal(roughTitle(t),false,t);
});
test('먼저 온 취소 안내, 주 표현, 한글 시각, 금액 쉼표를 읽는다',()=>{
 const [c,...more]=note('교직원 회의가 취소되었습니다. 12월 23일 예정이던 회의입니다.');
 assert.equal(more.length,0);assert.equal(c.title,'교직원 회의');assert.equal(c.status,'cancel');assert.equal(c.on,false);
 const [moved]=note('교직원 회의 시간이 변경되었습니다. 12월 23일 4시에 뵙겠습니다.');
 assert.equal(moved.title,'교직원 회의');assert.equal(moved.status,'change');assert.equal(moved.time,'16:00');
 const [refund]=note('현장체험학습이 취소되었습니다. 12월 24일까지 환불 신청서를 제출해 주세요.');
 assert.ok(!refund.status);assert.equal(refund.kind,'마감');
 const [w]=note('1월 둘째 주 화요일 신학년 준비 워크숍 예정');
 assert.equal(w.date,'2027-01-12');assert.equal(w.on,false);assert.match(w.warn,/1월 5일/);
 const [g]=note('2월 2주차 수요일 졸업식 예정입니다.');
 assert.equal(g.date,'2027-02-10');assert.equal(g.title,'졸업식');assert.equal(g.on,true);
 const [h]=note('12월 29일 화요일 오후 두 시 강당에서 졸업식 연습합니다.');
 assert.equal(h.time,'14:00');assert.equal(h.title,'졸업식 연습');assert.equal(h.place,'강당');assert.equal(h.on,true);
 assert.match(note('12월 29일 수요일 3시 회의가 있습니다.')[0].warn,/요일과 날짜가 달라요/);
 assert.equal(note('이번 연수는 한 시간 과정입니다. 12월 23일까지 신청해 주세요.')[0].time,'');
 assert.equal(note('예산 500,000원 범위에서 12월 26일까지 품의 올려 주세요.')[0].title,'예산 500,000원 범위에서 품의 올리기');
 assert.equal(mParse('오후 두 시 졸업식 연습').time,'14:00');assert.equal(mParse('한 시간 연수').time,'');
 assert.equal(mParse('1월 둘째 주 화요일 워크숍').date,'2027-01-12');
});
test('한 줄의 여러 일정과 빗금으로 나눈 칸을 나누고 되풀이되는 일은 알린다',()=>{
 const [a,b,d,...more]=note('회의는 23일 3시, 연수는 24일 2시, 제출은 28일까지입니다.');
 assert.equal(more.length,0);
 assert.deepEqual([a.title,a.date,a.time,a.on],['회의','2026-12-23','15:00',true]);
 assert.deepEqual([b.title,b.date,b.time,b.on],['연수','2026-12-24','14:00',true]);
 assert.equal(d.title,'제출');assert.equal(d.on,false);assert.match(d.warn,/무엇을 내는지/);
 const [r]=note('12. 30.(수) 09:00 ~ 12:00 / 강당 / 졸업식 리허설');
 assert.deepEqual([r.title,r.place,r.ttxt,r.on],['졸업식 리허설','강당','09:00~12:00',true]);
 const [e]=note('매주 수요일 3시 학년 협의회를 합니다.');
 assert.equal(e.title,'매주 학년 협의회');assert.equal(e.date,'2026-12-23');assert.match(e.warn,/반복 업무/);
 assert.equal(note('12월 23일 2시 교육 마을 방문을 합니다.')[0].title,'교육 마을 방문');
});
test('일시·장소·내용으로 적은 안내는 내용을 업무명으로 쓴다',()=>{
 const [n,...more]=note('일시: 2026. 12. 29.(화) 15:00~16:30\n장소: 시청각실\n대상: 전 교직원\n내용: 학교폭력 예방 연수');
 assert.equal(more.length,0);
 assert.deepEqual([n.title,n.place,n.ttxt,n.on,n.warn],['학교폭력 예방 연수','시청각실','15:00~16:30',true,'']);
 assert.equal(note('제목: 교육과정 협의회\n일시: 12월 29일(화) 15:00\n장소: 회의실')[0].title,'교육과정 협의회');
 const [agenda]=note('일시: 12월 29일(화) 15:00\n장소: 회의실\n안건: 2027 교육과정 편성\n내용: 학년별 발표 후 토의합니다.');
 assert.equal(agenda.title,'2027 교육과정 편성');assert.match(agenda.etc,/학년별 발표/);
 const [sentence]=note('일시: 12월 29일 15시\n내용: 연수를 실시하오니 참석해 주시기 바랍니다.');
 assert.equal(sentence.on,false);assert.match(sentence.warn,/업무명을 골랐어요/);
 const [blank]=note('○ 일시: 12월 29일(화) 15시\n○ 장소: 과학실\n○ 준비물: 개인 노트북');
 assert.equal(blank.on,false);assert.match(blank.warn,/업무명을 입력/);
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
test('빼는 날짜와 실제 날짜가 함께 있으면 실제 날짜를 고르고 뺀 날짜는 제목에 남긴다',()=>{
 const [a]=note('참가비 1,200,000원 집행, 1월 17일(일) 제외하고 1월 18일 제출');
 assert.equal(a.date,'2027-01-18');assert.equal(a.kind,'마감');
 assert.equal(a.title,'참가비 1,200,000원 집행 1월 17일 제외하고 제출');assert.match(a.warn,/1월 17일.*빼는 날짜/);
 const [b]=note('1월 18일까지 제출(1월 17일 제외)');
 assert.equal(b.date,'2027-01-18');assert.equal(b.title,'제출(1월 17일 제외)');
 assert.equal(note('1월 17일 제외하고 18일까지 명단 제출')[0].date,'2027-01-18');
 assert.equal(note('1월 30일 말고 2일에 협의회를 합니다.')[0].date,'2027-02-02');
 // 날짜가 셋이면 확인을 받고, 빼는 날짜만 있으면 예전처럼 그날로 둔다.
 assert.equal(note('1월 17일 제외하고 1월 18일부터 1월 22일까지 접수')[0].on,false);
 assert.equal(note('급식은 1월 17일 제외하고 운영합니다.')[0].date,'2027-01-17');
});
test('다음 날까지는 앞 행사의 다음 날로 읽고 확인을 받는다',()=>{
 const r=note('12월 24일 오전 9:30 교무실에서 회의. 회의록은 다음 날까지 제출');
 assert.equal(r.length,2);assert.equal(r[0].on,true);
 assert.deepEqual([r[1].date,r[1].kind,r[1].title,r[1].on],['2026-12-25','마감','회의록 제출',false]);assert.match(r[1].warn,/공휴일/);
 const q=note('12월 28일 오후 2시 협의회. 결과는 이튿날까지 보고');
 assert.deepEqual([q[1].date,q[1].on],['2026-12-29',false]);assert.match(q[1].warn,/다음 날/);
 assert.equal(note('다음 날까지 제출').length,0);
});
test('교시로 적은 구간은 일정으로 두고 시간 칸에 남긴다',()=>{
 for(const s of ['12월 30일(수) 1교시부터 2교시까지 교직원 연수','12월 30일(수) 1교시~2교시 교직원 연수','12월 30일(수) 1~2교시 교직원 연수']){
  const [a]=note(s);assert.deepEqual([a.date,a.kind,a.title,a.ttxt,a.time,a.on],['2026-12-30','일정','교직원 연수','1~2교시','',true],s);
 }
 const [b]=note('12월 30일 2교시까지 자료 제출');assert.deepEqual([b.kind,b.title,b.ttxt],['마감','자료 제출','2교시']);
 const q=mParse('12월 30일 1교시부터 2교시까지 교직원 연수');assert.deepEqual([q.kind,q.title,q.ttxt,q.time,q.error],['일정','교직원 연수','1~2교시','','']);
});
test('상대 날짜로 시작하는 기간은 시작일을 고르고 확인을 받는다',()=>{
 for(const [s,day] of [['오늘부터 금요일까지 출장','2026-12-21'],['내일~금요일 출장','2026-12-22']]){
  const [a]=note(s);assert.deepEqual([a.date,a.kind,a.title,a.on],[day,'일정','출장',false],s);assert.match(a.warn,/여러 날/);
 }
 const [b]=note('오늘 안내드린 자료는 금요일까지 제출');assert.deepEqual([b.date,b.kind,b.on],['2026-12-25','마감',true]);
 assert.match(mParse('오늘부터 금요일까지 출장').error,/날짜가 두 개/);
});
test('빠른 입력은 취소 안내를 새 일정으로 넣지 않고, 남은 조사와 장소를 정리한다',()=>{
 for(const s of ['내일 교무회의는 취소되었습니다.','내일 협의회 시간이 3시로 변경됐어요','내일 운동회는 열리지 않습니다'])assert.match(mParse(s).error,/취소·변경 안내/,s);
 for(const s of ['내일 회의 취소 안내문 작성','금요일까지 기한 연장 요청'])assert.equal(mParse(s).error,'',s);
 const q=mParse('내일 3시에 도서실에서 회의');assert.deepEqual([q.title,q.place,q.time,q.kind],['회의','도서실','15:00','일정']);
 assert.equal(mParse('내일 9시에 출장').title,'출장');assert.equal(mParse('내일 3시 교무실').title,'교무실');
 assert.equal(note('내일 3시에 도서실에서 회의')[0].place,'도서실');
});
test('업무 이름에 든 시간 낱말은 떼지 않고, 끝이 열린 시각은 시간 칸에 적는다',()=>{
 const due=note('1월 8일까지 방과후 수요조사 결과 제출')[0];
 assert.equal(due.title,'방과후 수요조사 결과 제출');assert.equal(due.ttxt,'');assert.equal(due.kind,'마감');
 assert.equal(note('1월 12일 점심시간 급식 지도 계획 제출')[0].title,'점심시간 급식 지도 계획 제출');
 const lunch=note('1월 12일 점심시간에 설문 제출해 주세요')[0];
 assert.equal(lunch.ttxt,'점심시간');assert.equal(lunch.title,'설문 제출하기');
 const after=note('1월 14일(목) 방과 후 과학실에서 행사 협의')[0];
 assert.equal(after.ttxt,'방과 후');assert.equal(after.place,'과학실');assert.equal(after.title,'행사 협의');
 assert.equal(note('오늘 퇴근 전까지 복무 상신해 주세요.')[0].ttxt,'퇴근 전');
 for(const [s,time] of [['1월 15일 15:00~ 교육지원청 출장','15:00'],['1월 15일 15시~ 교육지원청 출장','15:00'],['1월 15일(금) 13시 이후 교육지원청 출장','13:00']]){
  const c=note(s)[0];
  assert.equal(note(s).length,1,s);assert.equal(c.title,'교육지원청 출장',s);assert.equal(c.time,time,s);assert.equal(c.ttxt,time+'~',s);assert.equal(c.on,true,s);
  const q=mParse(s);assert.equal(q.title,'교육지원청 출장',s);assert.equal(q.ttxt,time+'~',s);assert.equal(q.error,'',s)
 }
 assert.equal(note('1월 15일 15:00~16:00 교육지원청 출장')[0].ttxt,'15:00~16:00');
 assert.equal(mParse('1월 12일 점심시간 급식 지도 계획 제출').title,'점심시간 급식 지도 계획 제출');
});
test('줄표로 적은 일시·장소, 아래 줄의 업무명, 하나만 고르는 안내',()=>{
 const a=note('[안내] 과학의 날 행사 협의회\n- 일시: 1.20.(수) 15:00~16:00\n- 장소: 과학실\n- 주제: 학년별 계획 나누기')[0];
 assert.equal(a.title,'과학의 날 행사 협의회');assert.equal(a.place,'과학실');assert.equal(a.ttxt,'15:00~16:00');assert.equal(a.on,true);
 const b=note('· 일시: 1.20.(수) 15:00\n· 장소: 과학실\n· 주제: 과학의 날 행사 협의')[0];
 assert.equal(b.title,'과학의 날 행사 협의');assert.equal(b.place,'과학실');
 assert.equal(note('교직원 연수 안내드립니다.\n■ 일시: 1월 20일(수) 15:30\n■ 장소: 시청각실')[0].title,'교직원 연수');
 const below=note('일시: 2027. 1. 20.(수) 15:00 / 장소: 과학실 / 대상: 전 교원\n과학의 날 행사 협의회를 엽니다.')[0];
 assert.equal(below.title,'과학의 날 행사 협의회');assert.equal(below.on,false);assert.match(below.warn,/아래 줄에서 업무명/);
 const none=note('일시: 1.20.(수) 15:00\n장소: 과학실\n늦지 않게 와 주세요.')[0];
 assert.equal(none.title,'(제목 없음)');assert.equal(none.on,false);
 const pick=note('1.20(수) 15:00 과학실 / 1.21(목) 15:00 시청각실 중 택1 연수 참석');
 assert.deepEqual(Array.from(pick,c=>[c.date,c.time,c.title,c.place,c.on]),[['2027-01-20','15:00','연수 참석','과학실',false],['2027-01-21','15:00','연수 참석','시청각실',false]]);
 assert.ok(pick.every(c=>/둘 중 하나/.test(c.warn)));
 assert.equal(note('1월 20일(수) 협의회는 예정대로 진행합니다.')[0].title,'협의회');
});
test('월말·주 단위·익일로 적은 기한',()=>{
 // 기준일은 2026-12-21(월). 그 주 금요일은 성탄절, 다음 주 금요일은 1월 1일이다.
 for(const s of ['이번 달 말까지 정산서 제출','이달 말까지 정산서 제출','월말까지 정산서 제출','말일까지 정산서 제출']){
  const c=note(s)[0];assert.equal(c.date,'2026-12-31',s);assert.equal(c.title,'정산서 제출',s);assert.equal(c.kind,'마감',s);assert.equal(c.on,true,s);
  assert.equal(mParse(s).date,'2026-12-31',s)
 }
 assert.equal(note('다음 달 말까지 계획서 제출')[0].date,'2027-01-31');
 assert.equal(note('월말 평가 결과 정리').length,0);
 for(const [s,date] of [['이번 주까지 협의록 제출','2026-12-24'],['이번 주 중으로 협의록 제출','2026-12-24'],['금주 중 협의록 제출','2026-12-24'],['이번 주 안으로 협의록 보내 주세요.','2026-12-24'],['이번 주말까지 협의록 제출','2026-12-24'],['다음 주까지 협의록 제출','2026-12-31']]){
  const c=note(s)[0];assert.equal(c.date,date,s);assert.equal(c.kind,'마감',s);assert.match(c.warn,/마지막 근무일/,s);assert.match(c.title,/^협의록/,s);
  const q=mParse(s);assert.equal(q.date,date,s);assert.equal(q.kind,'마감',s)
 }
 const start=note('다음 주 초 학년 협의')[0];
 assert.equal(start.date,'2026-12-28');assert.equal(start.kind,'일정');assert.match(start.warn,/월요일로 읽었어요/);
 assert.equal(note('이번 주 금요일까지 협의록 제출')[0].date,'2026-12-25');
 assert.equal(note('이번 주 수요일 3시 협의')[0].date,'2026-12-23');
 const next=note('익일 오전까지 회신 바랍니다.')[0];
 assert.equal(next.date,'2026-12-22');assert.equal(next.ttxt,'오전');
 const linked=note('1월 13일(수) 15:30 시청각실에서 개인정보 보호 연수가 있습니다.\n익일까지 소감문을 제출해 주세요.');
 assert.equal(linked[1].date,'2027-01-14');assert.equal(linked[1].on,false);assert.match(linked[1].warn,/행사 다음 날/);
});
test('시각이 붙은 여러 날, 옛 날짜가 앞에 있는 변경 안내, 요일 한 글자',()=>{
 for(const s of ['1월 15일(금) 09:00 ~ 1월 16일(토) 12:00 교직원 워크숍','1월 15일 9시~16일 12시 교직원 워크숍']){
  const r=note(s);assert.equal(r.length,1,s);
  assert.deepEqual([r[0].date,r[0].time,r[0].title,r[0].on],['2027-01-15','09:00','교직원 워크숍',false],s);assert.match(r[0].warn,/여러 날/,s)
 }
 const apply=note('1월 15일(금) 09:00 ~ 1월 19일(화) 18:00까지 참가 신청')[0];
 assert.deepEqual([apply.date,apply.time,apply.kind,apply.title],['2027-01-19','18:00','마감','참가 신청']);
 assert.equal(note('1월 15일 9시~12시 연수')[0].ttxt,'09:00~12:00');
 const two=note('1월 22일, 23일 이틀간 현장체험학습 사전답사');
 assert.equal(two.length,1);assert.deepEqual([two[0].date,two[0].title,two[0].on],['2027-01-22','현장체험학습 사전답사',false]);assert.match(two[0].warn,/여러 날/);
 const moved=note('1월 초 예정이던 체육대회가 1월 14일(목)로 변경되었습니다.')[0];
 assert.deepEqual([moved.date,moved.title,moved.status,moved.on,moved.before.date],['2027-01-14','체육대회','change',false,'']);
 const exact=note('내일 회의가 1월 8일로 변경되었습니다.')[0];
 assert.deepEqual([exact.date,exact.title,exact.before.date],['2027-01-08','회의','2026-12-22']);
 const usual=note('1월 20일 예정이던 연수가 1월 22일로 변경되었습니다.')[0];
 assert.deepEqual([usual.date,usual.title,usual.before.date],['2027-01-22','연수','2027-01-20']);
 assert.equal(note('1/15(금) 예정된 연수는 취소되었습니다.')[0].title,'연수');
 const open=note('1/20 수 5교시 수업 공개(3-2 교실)')[0];
 assert.deepEqual([open.date,open.title,open.ttxt,open.on],['2027-01-20','수업 공개(3-2 교실)','5교시',true]);
 assert.equal(mParse('1/20 수 5교시 수업 공개(3-2 교실)').title,'수업 공개(3-2 교실)');
 assert.equal(note('1/20 수 업무 협의')[0].title,'수 업무 협의');
});
test('한 줄 넣기는 요일 한 글자와 문장 끝말을 쪽지처럼 읽는다',()=>{
 const fri=mParse('금 2시 회의');
 assert.deepEqual([fri.date,fri.time,fri.title,fri.error],['2026-12-25','14:00','회의','']);
 assert.deepEqual([mParse('수 오후 3시 학년 협의').date,mParse('수 오후 3시 학년 협의').title],['2026-12-23','학년 협의']);
 assert.equal(mParse('금 3돈 반지').date,'');assert.equal(mParse('금 3돈 반지').title,'금 3돈 반지');
 const half=mParse('내일 오전 중으로 운영 계획 수정본 부탁드립니다.');
 assert.deepEqual([half.date,half.title,half.ttxt,half.kind],['2026-12-22','운영 계획 수정본','오전','마감']);
 const meet=mParse('1/12(화) 15:30 교직원 회의가 교무실에서 있습니다.');
 assert.deepEqual([meet.title,meet.place,meet.time],['교직원 회의','교무실','15:30']);
 assert.equal(mParse('1월 29일(금)까지 평가 계획서를 업무포털에 탑재해 주시기 바랍니다.').title,'평가 계획서 업무포털에 탑재하기');
 assert.equal(mParse('내일 회의 취소 안내문 작성').title,'회의 취소 안내문 작성');
 assert.equal(mParse('내일 3시 학부모 상담').title,'학부모 상담');
 assert.match(mParse('1월 21일까지 제출하지 않아도 됩니다.').error,/취소·변경 안내/);
});

test('교직원 명단에서 이름과 주소를 뽑고, 가려진 주소는 표시해 두며 다른 도메인은 넣지 않는다',()=>{
 const text=['이름 아이디','가나다 one.teacher@school.example','라마바\t교사\tTwo_T2 @ school. example','사*아 thr***@school.example',
  '교사 자차카 four@other.example','가나다 one.teacher@school.example','5 타파하 | five5@school.example','six@school.example'].join('\n');
 const r=rosterRows(text,'School.Example');
 assert.deepEqual(Array.from(r.rows,x=>[x.name,x.email,!!x.masked]),[['가나다','one.teacher@school.example',false],['라마바','two_t2@school.example',false],
  ['','thr***@school.example',true],['타파하','five5@school.example',false],['','six@school.example',false]]);
 assert.equal(r.masked,1);assert.equal(r.other,1);
 const all=rosterRows('가나다 a1@school.example, 라마바 b2@other.example','');
 assert.deepEqual(Array.from(all.rows,x=>x.email),['a1@school.example','b2@other.example']);
 assert.deepEqual(Array.from(rosterRows('주소 없음\n@\n가*다 ***@school.example\n***@school.example').rows,x=>[x.email,x.masked]),[['***@school.example',true]]);
 // 글자 읽기가 이름 글자 사이를 띄워도 붙여서 읽는다.
 assert.deepEqual(Array.from(rosterRows("차 카타 nsh3000@school.example\n하 가 나 'nan1@school.example").rows,x=>x.name),['차카타','하가나']);
 // 주소 앞부분의 점이 쉼표나 빈칸으로 읽힌 것은 점으로 잇고, 이름 앞에 섞여 읽힌 글자(목록 화면의 동그란 머리글자)는 뺀다.
 const odd=rosterRows('B 조 태민 taemin, jo@school.example 사용 중\n쉐 정 준 서 junseo jung@school.example 사용 중\n제) 정 마 루 maru.jung@school.example 사용 중\n김가람 garam kim@school.example 교사','school.example');
 assert.deepEqual(Array.from(odd.rows,x=>[x.name,x.email]),[['조태민','taemin.jo@school.example'],['정준서','junseo.jung@school.example'],['정마루','maru.jung@school.example'],['김가람','garam.kim@school.example']]);
 // 주소 앞의 안내 낱말(ID, 이메일)은 주소에 붙이지 않는다.
 assert.deepEqual(Array.from(rosterRows('ID one@school.example\nemail two@school.example','').rows,x=>x.email),['one@school.example','two@school.example']);
});

// 바깥 검토(세 번째)에서 나온 쪽지·계획서·명단 사례. 가상 값만 쓴다.
test('‘회의 없음’, ‘회의 불참’은 취소 안내로 보고 저절로 등록하지 않는다', () => {
 for(const t of ['2029년 6월 19일 14:00 회의 없음','2029년 6월 20일 14:00 회의 불참','2029년 6월 20일 14:00 협의회 참석이 어렵습니다']){
  const [c]=note(t);assert.equal(c.status,'cancel',t);assert.equal(c.on,false,t);
 }
 // 일정이 없다는 말이 아닌 ‘없음’은 그대로 등록 후보로 둔다.
 for(const t of ['2029년 6월 19일 14:00 회의, 준비물 없음','2029년 6월 19일 14:00 연수, 변동 없음','2029년 6월 19일 14:00 회의입니다. 간식은 없습니다.']){
  const [c]=note(t);assert.notEqual(c.status,'cancel',t);assert.equal(c.on,true,t);
 }
});
test('‘회의는 안 합니다’, ‘없을 예정’은 저절로 등록하지 않고, ‘불참자 명단 제출’은 취소로 보지 않는다', () => {
 for(const t of ['2029년 6월 18일 14시 회의 참석이 어렵습니다','2029년 6월 18일 14시 연수 참석 불가','2029년 6월 18일 14시 회의 참석 못 합니다','2029년 6월 18일 14시 회의 불참']){
  const [c]=note(t);assert.equal(c.status,'cancel',t);assert.equal(c.on,false,t);
 }
 // 조사가 ‘을·를’이거나 사이에 ‘진행’이 끼어도 열리지 않는다는 말이다.
 for(const t of ['2029년 7월 3일 14시 회의를 안 합니다','2029년 7월 5일 14시 연수 진행 안 함','2029년 7월 5일 14시 회의를 하지 않습니다','2029년 7월 5일 14시 협의회 개최는 안 합니다']){
  const [c]=note(t);assert.equal(c.status,'cancel',t);assert.equal(c.on,false,t);
 }
 // ‘취소되지 않았습니다’는 취소가 아니다. 뜻이 뒤집힌 글이라 알아서 넣지는 않는다.
 for(const t of ['2029년 7월 5일 14시 회의는 취소되지 않았습니다','2029년 7월 5일 14시 연수는 취소가 아닙니다']){
  const [c]=note(t);assert.equal(c.status,'change',t);assert.equal(c.on,false,t);
 }
 for(const t of ['2029년 7월 5일 14시 수업 진행 안내','2029년 7월 5일 14시 행사 운영안 협의','2029년 7월 5일 14시 수업을 안내합니다']){
  const [c]=note(t);assert.notEqual(c.status,'cancel',t);
 }
 for(const t of ['2029년 6월 18일 14시 회의는 안 합니다','2029년 6월 19일 15시 협의회는 없을 예정입니다','2029년 6월 19일 15시 연수 안 함','2029년 6월 19일 15시 회의는 안 열립니다']){
  const [c]=note(t);assert.equal(c.status,'cancel',t);assert.equal(c.on,false,t);
 }
 for(const t of ['2029년 6월 18일 협의회 불참자 명단 제출','2029년 6월 18일 연수 불참 사유서 제출','2029년 6월 18일 14시 회의 안내','2029년 6월 18일 14시 교육 안내입니다',
   '2029년 3월 12일 15:00 교직원 회의 (불참 예정자는 미리 알려 주세요)','2029년 3월 12일 학부모 상담 참석이 불가능한 분은 담임에게 연락',
   '2029년 3월 12일 안전 연수 참석 못 하시는 분은 영상으로 대체','2029년 3월 12일 협의회 참석이 어렵다면 미리 연락','2029년 3월 12일 연수 참석 불가 시 사유서 제출',
   '2029년 3월 12일 15:00 교직원 회의 (불참자는 미리 알려 주세요)','2029년 3월 12일 안전 연수 불참 시 사유서 제출','2029년 3월 12일 체험학습 불참 학생 명단 제출']){
  const [c]=note(t);assert.notEqual(c.status,'cancel',t);assert.equal(c.on,true,t);
 }
});
test('계획서: 날짜와 시간을 다른 칸에 적은 표도 끝 시각·교시를 남기고, 이상한 시각과 조사 붙은 요일·짧은 줄은 확인을 받는다', () => {
 const row=(head,cells)=>parsePlan([['가상 계획'],head,cells]).events[0];
 const T=['날짜','시간','업무','담당'];
 const range=row(T,['2029년 6월 20일','14:00~16:00','운영 협의','가상가']);
 assert.equal(range.time,'14:00');assert.equal(range.ttxt,'14:00~16:00');assert.equal(range.on,true);
 const two=row(T,['2029년 6월 21일','09:00 및 14:00','교직원 연수','가상가']);
 assert.equal(two.on,false);assert.match(two.warn,/시각이 여럿/);
 const slot=row(T,['2029년 6월 22일','3·4교시','업무 연수','가상가']);
 assert.equal(slot.time,'');assert.equal(slot.ttxt,'3·4교시');assert.equal(slot.on,true);
 const back=row(T,['2029년 6월 28일','16:00~14:00','운영 회의','가상가']);
 assert.equal(back.on,false);assert.match(back.warn,/시각을 다시/);
 // 시간 칸의 머리글이 없어도 시각만 적힌 칸을 읽는다. 쉼표로 늘어놓은 교시도 모두 남긴다.
 assert.equal(row(['날짜','구분','업무','담당'],['2029년 6월 20일','14:00~16:00','운영 협의','가상가']).ttxt,'14:00~16:00');
 assert.equal(row(['일시','업무','담당'],['2029년 6월 25일 3,4교시','행사 준비','가상가']).ttxt,'3,4교시');
 // 2029년 6월 18일은 월요일이다. 요일 뒤에 ‘에’, ‘까지’가 붙어도 날짜와 견준다.
 for(const cell of ['2029년 6월 18일 화요일에 14:00','2029년 6월 18일 화요일까지 15:00','2029년 6월 18일 화요일부터 6월 20일']){
  const e=row(['일시','업무','담당'],[cell,'협의회','가상가']);assert.equal(e.on,false,cell);assert.match(e.warn,/요일/,cell);
 }
 assert.equal(row(['일시','업무','담당'],['2029년 6월 18일 월요일에 14:00','협의회','가상가']).on,true);
 // 머리글보다 칸이 적은 줄에서 담당 칸이 마지막 칸이면 담당을 짐작하지 않는다(빠진 칸이 담당일 수도, 그 뒤의 칸일 수도 있다).
 const short=row(['일시','업무','담당','장소'],['2029년 6월 27일 14:30','기획 협의','도서실']);
 assert.equal(short.on,false);assert.match(short.warn,/칸 수가 머리글보다/);assert.equal(short.ownerTxt,'');assert.equal(short.owner,'');
 // 담당 칸이 통째로 빠진 줄, 칸 수가 맞는 줄은 그대로다.
 assert.equal(row(['일시','업무','담당'],['2029년 6월 27일 14:30','기획 협의']).on,true);
 assert.equal(row(['일시','업무','담당','장소'],['2029년 6월 27일 14:30','기획 협의','가상가','도서실']).ownerTxt,'가상가');
});
test('계획서: 괄호 없는 요일도 날짜와 견주고, 끝 시각·교시는 남기며 시각이 여럿이면 멈춘다', () => {
 const one=cell=>parsePlan([['가상 계획'],['일시','내용','담당'],[cell,'점검 회의','가상가']]).events[0];
 // 2029년 6월 18일은 월요일이다.
 const day=one('2029년 6월 18일 화요일 3시');
 assert.equal(day.on,false);assert.match(day.warn,/요일/);
 assert.equal(one('2029년 6월 18일 월요일 14:00').on,true);
 const range=one('2029년 6월 19일 14:00~16:00');
 assert.equal(range.on,true);assert.equal(range.time,'14:00');assert.equal(range.ttxt,'14:00~16:00');
 const slot=one('2029년 6월 20일 3·4교시');
 assert.equal(slot.on,true);assert.equal(slot.time,'');assert.equal(slot.ttxt,'3·4교시');
 const two=one('2029년 6월 21일 09:00 및 14:00');
 assert.equal(two.on,false);assert.match(two.warn,/시각이 여럿/);
});
test('교시를 여럿 적은 줄의 제목에 교시 숫자가 남지 않는다', () => {
 for(const t of ['2029년 6월 21일 1,2교시 연수','2029년 6월 21일 1, 2, 3교시 연수','2029년 6월 21일 1~2교시 연수']){
  const [c]=note(t);assert.equal(c.title,'연수',t);assert.equal(c.date,'2029-06-21',t);
 }
});
test('달과 날이 줄바꿈으로 갈려도 같은 날짜로 읽고, ‘(수요일)’도 요일로 견준다', () => {
 assert.equal(note('2027년 3월\n12일 15:00 회의')[0].date,'2027-03-12');
 // 2029년 6월 18일은 월요일이다. ‘(수요일)’이라고 적혀 있으면 ‘(수)’와 똑같이 알린다.
 const long=note('2029. 6. 18. (수요일) 14:00 자료 준비')[0],short=note('2029. 6. 18. (수) 14:00 자료 준비')[0];
 assert.match(short.warn||'',/요일/);assert.equal(long.warn,short.warn);assert.equal(long.on,short.on);
});
test('계획서: 요일이 맞지 않거나 시간이 거꾸로 된 줄은 저절로 등록하지 않는다', () => {
 const day=parsePlan([['가상 계획'],['일시','내용','담당'],['2029. 6. 18.(수요일) 14:00','자료 준비','가상가']]).events[0];
 assert.equal(day.on,false);assert.ok(day.warn);
 const time=parsePlan([['가상 계획'],['일시','내용','담당'],['2029. 6. 19. 14:00~13:00','기획 회의','가상가']]).events[0];
 assert.equal(time.on,false);assert.match(time.warn,/시각/);
});
test('계획서: ‘1차 점검’과 ‘2차 점검’을 따로 두고, 날짜 칸이 빈 줄도 빠뜨리지 않는다', () => {
 const round=parsePlan([['가상 계획'],['일시','내용','담당'],['2029. 6. 20.','1차 점검','가상가'],['2029. 6. 27.','2차 점검','가상가']]);
 assert.deepEqual(Array.from(round.events,x=>x.title),['1차 점검','2차 점검']);
 const blank=parsePlan([['가상 계획'],['일시','내용','담당'],['2029. 6. 20.','체험 준비','가상가'],['','체험 안내','가상나']]);
 const left=[...blank.events,...blank.items].find(x=>/체험 안내/.test(x.title||x.text||''));
 assert.ok(left,'날짜 칸이 빈 줄이 남는다');
 assert.match(JSON.stringify(blank),/윗줄 날짜/);
});
test('교직원 명단: 업무명을 이름으로 넣지 않고, 겹친 가림 주소와 이어 만든 주소를 알린다', () => {
 assert.equal(rosterRows('가상가 | 연구기획 | first@school.example','school.example').rows[0].name,'가상가');
 const hidden=rosterRows('가상가 a***@school.example\n가상나 a***@school.example','school.example');
 assert.equal(hidden.rows.length,1);assert.equal(hidden.same,1);
 const tied=rosterRows('가상가  staff alpha@school.example','school.example').rows[0];
 assert.equal(tied.email,'staff.alpha@school.example');assert.equal(tied.joined,true);
 assert.equal(rosterRows('가상가 first@school.example','school.example').rows[0].joined,undefined);
});
test('열리지 않거나 정해지지 않았다는 쪽지(보류·중지·중단·미진행·백지화)는 알아서 넣지 않는다',()=>{
 for(const s of ['2029년 7월 2일 14시 교직원 연수 보류','2029년 7월 3일 14시 교직원 회의 중지','2029년 7월 11일 14시 시범 연수 미진행',
  '2029년 7월 12일 10시 체육 행사 중단','2029년 7월 13일 15시 교직원 협의회 백지화','2029년 7월 16일 15시 학부모 설명회 순연',
  '2029년 7월 8일 14시 교직원 연수 무산','2029년 7월 9일 14시 예정된 교직원 연수 철회']){
  const c=note(s)[0];assert.ok(c.status,s);assert.equal(c.on,false,s);
 }
 // 그 일에 관한 다른 일을 시키는 글과 ‘중단원’은 그대로 일정·할 일이다.
 for(const s of ['2029년 7월 5일까지 중단 사유서 제출','2029년 7월 6일까지 보류 건 보고','2029년 7월 9일 14시 수학 중단원 평가 협의회']){
  const c=note(s)[0];assert.ok(!c.status,s);
 }
});
test('이름표 앞에 감액·반납이 붙은 품의금액과, 이름 둘에 주소 하나인 명단 줄은 짐작하지 않는다',()=>{
 for(const s of ['감액 품의금액: 50,000원','반납 품의금액: 50,000원','감액\n품의금액: 50,000원'])assert.equal(parseSpend('건명: 검사용 지출\n'+s).amt,0,s);
 assert.equal(parseSpend('건명: 검사용 지출\n품의금액: 50,000원').amt,50000);
 const names=t=>Array.from(rosterRows(t,'school.example').rows,x=>[x.name,x.email.split('@')[0]]);
 assert.deepEqual(names('가상가 가상나 first@school.example'),[['','first']]);
 assert.deepEqual(names('가상가 가상나 first@school.example second@school.example'),[['가상가','first'],['가상나','second']]);
 assert.deepEqual(names('가상가 | 과학실 | first@school.example'),[['가상가','first']]);
});
test('주간업무 탭: 이름에 다른 해가 적힌 탭은 고르지 않고, 달 이름이 든 탭은 몇 개든 모두 고른다',()=>{
 const {weekTabs,weekTabYearOk}=vm.runInNewContext(section('function weekTabYearOk(','const weekMonthTabs=')+'\n({weekTabs,weekTabYearOk})');
 const tabs=names=>names.map((name,tab)=>({name,tab}));
 const picked=(names,m,y)=>Array.from(weekTabs(tabs(names),m,y),t=>t.name);
 const years=['2025년 12월 주간업무','2026년 12월 주간업무','2027년 12월 주간업무',"'25년 12월",'2026.12월 계획','12월 2주'];
 assert.deepEqual(picked(years,12,2026),['2026년 12월 주간업무','2026.12월 계획','12월 2주']);
 assert.deepEqual(picked(years,12,2025),['2025년 12월 주간업무',"'25년 12월",'12월 2주']);
 // 학년도는 그 해 3월부터 이듬해 2월까지다.
 assert.equal(weekTabYearOk('2026학년도 1월',2027,1),true);assert.equal(weekTabYearOk('2026학년도 1월',2026,1),false);
 for(const [name,ok] of [['2025년도 12월',false],['2026년도 12월',true],['25학년 12월',false],['26학년 12월',true],['6학년 12월',true],['2025. 12월 / 2026. 12월',false],['2026. 12월 / 2026-12월 수정',true]])assert.equal(weekTabYearOk(name,2026,12),ok,name);
 assert.equal(weekTabYearOk('2026학년도 12월',2026,12),true);assert.equal(weekTabYearOk('2026학년도 12월',2027,12),false);
 const nine=Array.from({length:9},(_,i)=>'12월 자료 '+(i+1));
 assert.equal(picked(nine,12,2026).length,9);
 assert.deepEqual(picked(['12월','12월 2주'],12,2026),['12월']);
 // ‘1월’과 ‘내년(1월)’이 함께 있으면 ‘내년’ 탭이다.
 assert.deepEqual(picked(['1월','2월','12월','내년(1월)','내년(2월)'],1,2027),['내년(1월)']);
 assert.deepEqual(picked(['1월','1월'],1,2027),[]);
});
test('열 수 없다는 쪽지(미시행·진행 불가)는 알아서 넣지 않고, 학업중단·철회서·중단 없는 같은 말은 취소로 보지 않는다',()=>{
 for(const s of ['2029년 9월 8일 14시 교직원 협의회 미시행','2029년 9월 9일 14시 학교 행사 진행 불가','2029년 9월 10일 14시 연수 개최가 어렵습니다','2029년 9월 11일 14시 방과후 미운영']){
  const c=note(s)[0];assert.ok(c.status,s);assert.equal(c.on,false,s);
 }
 for(const s of ['3월 15일 학업중단 예방 연수','3월 15일 학업중단 숙려제 협의회','3월 15일 중단 없는 교육과정 협의회','3월 15일까지 연수 철회서 제출',
  '3월 15일 연수 보류하지 않고 예정대로 진행','3월 15일 연수 중단하지 않고 진행','3월 15일까지 진행 불가 사유서 제출','3월 15일까지 잠정안 검토']){
  const c=note(s)[0];assert.ok(!c.status,s+' → '+c.status);
 }
});
test('요일을 시각 뒤에 적어도 날짜와 맞지 않으면 확인을 받는다',()=>{
 // 2029년 6월 18일은 월요일이다.
 for(const s of ['2029년 6월 18일 14시(화) 연수','2029년 6월 18일(화) 14시 협의회','2029년 6월 18일 오후 2시 30분 (화) 연수','2029년 6월 18일 오후 두 시 화요일 연수','2029년 6월 18일 14:00(화) 연수']){
  const c=note(s)[0];assert.equal(c.on,false,s);assert.match(c.warn,/요일/,s);
 }
 for(const s of ['2029년 6월 18일 14시(월) 연수','2029년 6월 18일(월) 14시 협의회']){const c=note(s)[0];assert.equal(c.on,true,s);assert.equal(c.date,'2029-06-18')}
});
test('같은 줄 앞에 빼는 돈이라고 적힌 품의금액과, 이름 뒤에 소속이 붙은 두 사람의 주소는 짐작하지 않는다',()=>{
 for(const s of ['감액: 품의금액: 50,000원','반납 | 품의금액: 50,000원','환수액 품의금액: 50,000원','차감할 품의금액: 50,000원','삭감분 품의금액: 50,000원','감액(품의금액): 50,000원'])
  assert.equal(parseSpend('건명: 검사용 지출\n'+s).amt,0,s);
 // 바뀌기 전의 금액은 마지막 금액이 아니다. 넣지 않고 그렇다고 알린다.
 for(const s of ['감액 전 품의금액: 50,000원','변경 전 금액: 50,000원','당초 품의금액: 50,000원','건명: 도서 구입 | 감액 전 품의금액: 50,000원']){const d=parseSpend('건명: 검사용 지출\n'+s);assert.equal(d.amt,0,s);assert.match(d.help,/바뀌기 전 금액/,s)}
 assert.equal(parseSpend('건명: 검사용 지출\n감액 전 품의금액: 50,000원\n품의금액: 30,000원').amt,30000);
 assert.equal(parseSpend('건명: 변경 전 도면 인쇄 | 품의금액: 50,000원').amt,50000,'건명에 든 말은 이름으로 본다');
 assert.equal(parseSpend('건명: 검사용 지출\n감액 품의금액: 50,000원\n품의금액: 120,000원').amt,120000);
 const names=t=>Array.from(rosterRows(t,'school.example').rows,x=>[x.name,x.email.split('@')[0]]);
 for(const t of ['가상가(교무) 가상나 first@school.example','가상가 가상나(교무) first@school.example','가상가(교무)/가상나(연구) first@school.example'])assert.deepEqual(names(t),[['','first']],t);
 assert.deepEqual(names('가상가(교무) first@school.example'),[['가상가','first']]);
});
test('주간업무 탭: 두 자리 학년도와, 해가 둘 적힌 이름은 그 달에 붙은 해로 가린다',()=>{
 const {weekTabYearOk}=vm.runInNewContext(section('function weekTabYearOk(','const weekMonthTabs=')+'\n({weekTabYearOk})');
 for(const [name,y,m,ok] of [['25학년도 12월',2026,12,false],['25학년도 3월',2026,3,false],['25학년도 3월',2025,3,true],['25학년도 1월',2026,1,true],['26학년도 3월',2026,3,true],
  ['2025년 12월 (2026년 계획)',2026,12,false],['2025년 12월 (2026년 계획)',2025,12,true],['2025년12월~2026년1월',2026,12,false],['2025년12월~2026년1월',2026,1,true],['2025년12월~2026년1월',2025,12,true],
  ['2025-2026 12월',2026,12,false],['2026 주간업무 12월',2026,12,true],['2026.12월',2026,12,true],['25.12월',2026,12,false],['12월',2026,12,true]])
  assert.equal(weekTabYearOk(name,y,m),ok,name+' '+y+'-'+m);
});
test('다른 메뉴에서 붙여넣은 글: 판 번호와 소수는 날짜로 보지 않는다',()=>{
 const {noteLike}=vm.runInNewContext(section('function noteLike(','// 붙여넣기를 그 칸이 직접')+'\n({noteLike})');
 for(const t of ['v0.1.61 업데이트 안내','평균 3.5점','1/2쪽 참고','판 2.10.3 안내','문서번호 1234-5 참고'])assert.equal(noteLike(t),false,t);
 for(const t of ['3.15 회의','3/15 연수','12.24. 회의','2026.3.15. 협의회','3월 5일','다음 주 수요일 오후 두 시','14:30 회의'])assert.equal(noteLike(t),true,t);
});
test('열리지 않는다는 말(휴강·폐지)과 열릴지 모른다는 말(개최 불투명)은 기본 선택을 풀고, 보류분·잠정안은 이름으로 본다',()=>{
 for(const s of ['2029년 9월 10일 14시 교직원 연수 휴강','2029년 9월 13일 14시 교육과정 연수 일정 폐지','2029년 9월 18일 14시 교직원 회의 개최 불투명','2029년 9월 19일 14시 방과후 강좌 폐강']){
  const c=note(s)[0];assert.ok(c.status,s);assert.equal(c.on,false,s);
 }
 for(const s of ['3월 15일 예산 보류분 정산 마감','3월 15일 잠정안 내용 검토 회의','3월 15일 폐지 수집 행사','3월 15일까지 보류분을 정산'])assert.ok(!note(s)[0].status,s+' → '+note(s)[0].status);
 assert.equal(note('3월 15일 연수 보류 안내')[0].status,'change');
});
test('‘밤 8시’는 20시로, ‘낮 2시’는 14시로 읽고, ‘밤 12시’처럼 갈리는 시각은 확인을 받는다',()=>{
 for(const [s,time] of [['2029년 9월 10일 밤 8시 시설 점검','20:00'],['2029년 9월 20일 밤 9시 30분 시설 점검','21:30'],['2029년 9월 10일 낮 2시 시설 점검','14:00'],['2029년 9월 10일 낮 12시 시설 점검','12:00'],['2029년 9월 10일 저녁 8시 시설 점검','20:00']]){
  const c=note(s)[0];assert.deepEqual([c.time,c.title,c.on],[time,'시설 점검',true],s);
 }
 for(const s of ['2029년 9월 10일 밤 12시 시설 점검','2029년 9월 10일 밤 1시 시설 점검','2029년 9월 10일 낮 8시 시설 점검'])assert.equal(note(s)[0].on,false,s);
});
test('시각이 범위이거나 괄호가 전각이어도 요일이 날짜와 다르면 확인을 받는다',()=>{
 // 2029년 6월 18일은 월요일이다.
 for(const s of ['2029년 6월 18일 14:00~15:00(화) 연수','2029년 6월 18일 14시（화） 교직원 연수','2029년 6월 18일 오후 2시부터 4시까지 (화) 연수','2029년 6월 18일 14:00-15:00 화요일 연수']){
  const c=note(s)[0];assert.equal(c.on,false,s);assert.match(c.warn,/요일/,s);
 }
 for(const s of ['2029년 6월 18일 14:00~15:00(월) 연수','2029년 6월 18일 14시（월） 교직원 연수']){const c=note(s)[0];assert.equal(c.on,true,s);assert.equal(c.date,'2029-06-18')}
});
test('주간업무 탭: 달에 붙은 해가 뒤에 적힌 학년도보다 먼저다',()=>{
 const {weekTabYearOk}=vm.runInNewContext(section('function weekTabYearOk(','const weekMonthTabs=')+'\n({weekTabYearOk})');
 for(const [name,y,m,ok] of [['2025년 12월(2026학년도 준비)',2026,12,false],['2025년 12월(2026학년도 준비)',2025,12,true],['2027년 1월(2026학년도)',2027,1,true],['2027년 1월(2026학년도)',2026,1,false],
  ['2026학년도 12월',2026,12,true],['2026학년도 1월',2027,1,true],['2026학년도 1월',2026,1,false]])
  assert.equal(weekTabYearOk(name,y,m),ok,name+' '+y+'-'+m);
});
test('빼는 돈: 차수·건수가 붙어도 받지 않고, 건명·사업명에 든 ‘불용·반납’은 이름으로 본다',()=>{
 for(const s of ['감액(1차) 품의금액: 50,000원','감액 1차 품의금액: 50,000원','반납 2건 | 품의금액: 50,000원','잔액: 품의금액: 50,000원','환수 3회차 / 품의금액: 50,000원'])
  assert.equal(parseSpend('건명: 검사용 지출\n'+s).amt,0,s);
 for(const [s,won] of [['세부사업: 불용품 정비 | 품의금액: 50,000원',50000],['건명: 도서 반납함 구입 | 품의금액: 120,000원',120000],['건명: 교구 반납 운송비 | 품의금액: 80,000원',80000],
  ['세부사업: 불용 도서 폐기 용역 | 합계: 200,000원',200000],['건명: 도서 반납함 구입 품의금액: 120,000원',120000],['건명: 검사용 지출 | 예산잔액: 1,200,000원 | 품의금액: 50,000원',50000],['건명: 검사용 지출 | 감액 전 품의금액: 50,000원',0]])
  assert.equal(parseSpend(s).amt,won,s);
});
test('알아서 등록하기 전의 문: 조금이라도 애매한 글은 까닭을 돌려주고, 분명한 글은 그대로 지나간다',()=>{
 const {noteUnsure}=vm.runInNewContext([section('const WK=','const TODAY='),section('const md=d=>','const esc=s=>'),section('const HOLS=','const wd='),section('//PARSER-START','//PARSER-END'),
  section('function noteUnsure(','// 해가 분명한 날짜'),'({noteUnsure})'].join('\n'),{TODAY:new Date(2026,11,21),uid:()=>'fixture',S:{events:[]},allEvents:()=>[],byTime:()=>0});
 const one=d=>[{date:d}];
 for(const [s,why] of [['2029년 9월 10일 14시 교직원 연수 휴강',/휴강/],['2029년 9월 10일 14시 회의를 안 한다',/안/],['2029년 9월 10일 14시 회의는 안합니다',/안/],['2029년 9월 10일 14시 협의회 (준비물 없음)',/없/],
  ['2029년 9월 10일 14시 연수, 늦지 않아도 됨',/않/],['2029년 9월 10일 14시 체육대회(우천 시 강당)',/우천/],['2029년 9월 10일 14시 연수 예정이나 추후 확정',/추후/],['2029년 9월 10일 14시 연수 진행할까요?',/\?/],
  ['2029년 9월 10일 8시 시설 점검',/오전인지 오후인지/],['2029년 9월 10일 7시 회식',/오전인지 오후인지/],['2029년 9월 10일 6:00 출발',/오전인지 오후인지/],
  ['2029년 6월 18일 14시（화） 교직원 연수',/요일/],['2029년 6월 18일 14:00~15:00(화) 연수',/요일/],['2029년 6월 18일 연수 안내, 화요일 14시',/요일/]])
  assert.match(noteUnsure(s,one(s.includes('6월 18일')?'2029-06-18':'2029-09-10')),why,s);
 for(const s of ['2029년 9월 10일 14시 교직원 연수','2029년 9월 10일 14시 연수, 늦지 않게 참석','2029년 9월 10일 14시 연수, 빠짐없이 참석','2029년 9월 10일 오후 2시 교직원 회의 안내','2029년 9월 10일 8:30 등교 지도','2029년 9월 10일 밤 8시 시설 점검','2029년 9월 10일 오전 8시 시설 점검','2029년 9월 10일 2시 30분 안전 교육',
  '2029년 9월 10일 10시 편안한 마음 연수','보낸 시각: 2029-09-03 (월) 09:12\n2029년 9월 10일 14시 연수','2029년 9월 10일(월) 14:00~15:00 연수'])
  assert.equal(noteUnsure(s,one('2029-09-10')),'',s);
});
test('분명한 쪽지는 묻지 않고, 두 줄로 나눠 적은 시각과 제출물을 앞 일정에 붙인다',()=>{
 const {parseText:read,clearDates}=vm.runInNewContext([section('const WK=','const TODAY='),section('const md=d=>','const esc=s=>'),section('const HOLS=','const wd='),section('//PARSER-START','//PARSER-END'),
  section('// 목록 번호(‘1. 1월 11일’)','// 넣은 글이 쓴 돈이면').split('function autoNote')[0],'({parseText,clearDates})'].join('\n'),{TODAY:new Date(2026,11,21),uid:()=>'fixture',S:{events:[]},allEvents:()=>[],byTime:()=>0});
 const see=s=>Array.from(read(s,'auto'),c=>[c.date,c.time,c.title,c.on&&!c.warn].join('|'));
 const auto=s=>clearDates(s,read(s,'auto'),true);
 // 이어 적은 시각은 새 일정이 아니다.
 assert.deepEqual(see('1월 13일에 직원 협의회가 있습니다. 시간은 15시입니다.'),['2027-01-13|15:00|직원 협의회|true']);
 assert.deepEqual(see('1월 13일 직원 협의회 안내입니다. 장소는 회의실이고 시간은 15시 30분입니다.'),['2027-01-13|15:30|직원 협의회 안내|true']);
 assert.equal(read('1월 13일 직원 협의회 안내입니다. 장소는 회의실이고 시간은 15시 30분입니다.','auto')[0].place,'회의실');
 assert.deepEqual(see('직원 협의회가 1월 11일에서 1월 13일로 변경되었습니다. 시간은 15시입니다.').length,1);
 // 무엇을 내는지 알아내고, 모르면 묻는다.
 for(const s of ['제출 기한: 2027. 1. 19.(화) 17:00 / 제출물: 교육과정 평가 설문','제출 기한: 2027. 1. 19.(화) 17:00\n제출물: 교육과정 평가 설문']){assert.deepEqual(see(s),['2027-01-19|17:00|교육과정 평가 설문 제출|true'],s);assert.equal(auto(s),true,s)}
 assert.deepEqual(see('제출 기한: 1월 19일'),['2027-01-19||제출|false']);
 // 협조 부탁은 업무명이 아니고, 뒤에 할 일이 이어지면 지우지 않는다.
 assert.deepEqual(see('1월 9일 14시부터 16시까지 소방 시설 점검이 있으니 협조 바랍니다.'),['2027-01-09|14:00|소방 시설 점검|true']);
 assert.deepEqual(see('1월 12일 단수가 예정되어 있으니 참고 바랍니다.'),['2027-01-12||단수|true']);
 assert.match(see('행사가 있으니 1월 11일까지 자료를 제출해 주세요.')[0],/자료 제출/);
 // 번호, 보낸 시각, ‘다음 주 수요일’은 알아서 넣는다. 요일만 있거나 일요일에 쓴 ‘다음 주’는 묻는다.
 for(const s of ['1. 1월 11일 부장회의 15시\n2. 1월 13일 전담교사 협의회 15시 30분','보낸 시각: 2026. 12. 21. 09:00\n1월 12일까지 실태조사 결과를 제출해 주세요.','보낸 시각: 2026. 12. 18. 09:00\n다음 주 수요일 14시 교직원 협의가 있습니다.','다음 주 수요일까지 평가 자료를 제출해 주세요.'])assert.equal(auto(s),true,s);
 assert.equal(read('보낸 시각: 2026. 12. 18. 09:00\n다음 주 수요일 14시 교직원 협의가 있습니다.','auto')[0].date,'2026-12-23');
 for(const s of ['수요일까지 자료 제출해 주세요.','보낸 시각: 2026. 12. 20. 09:00\n다음 주 수요일 14시 교직원 협의가 있습니다.','1. 1월 11일 부장회의 15시\n2. 2월 30일 전담교사 협의회'])assert.equal(auto(s),false,s);
});
test('확인에서 배우는 문장: 흔한 덧붙임만 배우고, 날짜·취소·미정·질문·열리지 않는다는 말은 배우지 않는다',()=>{
 const {okTeach,noteUnsure,dimHour}=vm.runInNewContext([section('const WK=','const TODAY='),section('const md=d=>','const esc=s=>'),section('const HOLS=','const wd='),section('//PARSER-START','//PARSER-END'),
  section('function noteUnsure(','// 해가 분명한 날짜'),'({okTeach,noteUnsure,dimHour})'].join('\n'),{TODAY:new Date(2026,11,21),uid:()=>'fixture',S:{events:[]},allEvents:()=>[],byTime:()=>0});
 const day='2029년 9월 10일 14시 연수',learn=s=>Array.from(okTeach(s));
 assert.deepEqual(learn(day+' (준비물 없음)'),['s:준비물없음']);
 assert.deepEqual(learn(day+'\n주차 공간이 없으니 걸어와 주세요.'),['s:주차공간이없으니걸어와주세요']);
 for(const s of ['(회의 없음)','(추후 확정)','(우천 시 강당)','(참석하지 않으셔도 됩니다)','(9월 11일은 없음)','(미정)','\n자리가 없나요?','\n회의는 하지 않습니다.','(취소될 수도 있음)','(회의는 따로 안 합니다)','(별도로 안 모입니다)','(강당 사용이 어렵습니다)','(강당 사용이 곤란합니다)','(이번 주는 모이지 않습니다)'])assert.deepEqual(learn(day+' '+s),[],s);
 const okay=new Set(['s:준비물없음']),list=[{date:'2029-09-10'}];
 assert.equal(noteUnsure(day+' (준비물 없음)',list,okay),'');
 assert.match(noteUnsure(day+' (준비물 없음, 회의 취소)',list,okay),/취소/);
 assert.match(noteUnsure(day+' (강사 없음)',list,okay),/없/);
 assert.match(noteUnsure('2029년 9월 10일(화) 14시 연수 (준비물 없음)',list,okay),/요일/);
 // 쌍점 뒤에 기한이 오는 목록, 시각 뒤의 장소, ‘내 주시고’
 const names=t=>parseText(t,'t').filter(x=>!x.prep).map(x=>x.title);
 assert.equal(names('1. 예방교육 실적: 1/8까지 생활부\n2. 만족도 조사: 1/12까지 방과후부').join(),['예방교육 실적 생활부','만족도 조사 방과후부'].join());
 assert.equal(names('졸업식은 2월 5일 10시 강당입니다.').join(),['졸업식'].join());
 assert.equal(names('사용 신청서는 1월 18일까지 체육부로 내 주시고, 이수증은 1월 22일까지 업로드 부탁드립니다.')[0],'사용 신청서 체육부로 내기');
 // 적힌 학년도·해와 동떨어진 날짜는 묻고, 새 학년도 준비와 해를 넘긴 겨울은 그대로 둔다.
 const on=(t,d)=>noteUnsure(t,[{date:d}]);
 for(const [t,d] of [['2020학년도 겨울 독서교실 1월 8일(금)','2027-01-08'],['2020년 겨울 독서교실 1월 8일(금)','2027-01-08']])assert.match(on(t,d),/학년도나 해가/,t);
 for(const [t,d] of [['2026학년도 졸업식 1월 8일(금)','2027-01-08'],['2027학년도 교육과정 협의 1월 8일(금)','2027-01-08'],['2026년 겨울 독서교실 1월 8일(금)','2027-01-08']])assert.equal(on(t,d),'',t);
 assert.deepEqual(['1월 9일 7시 회식','1월 9일 7:00 회식','1월 9일 저녁 7시 회식','1월 9일 7시~9시 회식','1월 9일 2시 회식'].map(dimHour),[7,0,0,0,0]);
});
test('제목에 ‘아래와 같이’와 ‘해야 해’를 남기지 않고, 준비물은 일정의 비고에도 적는다',()=>{
 const {parseText:read}=vm.runInNewContext([section('const WK=','const TODAY='),section('const md=d=>','const esc=s=>'),section('const HOLS=','const wd='),section('//PARSER-START','//PARSER-END'),'({parseText})'].join('\n'),{TODAY:new Date(2026,11,21),uid:()=>'fixture',S:{events:[]},allEvents:()=>[],byTime:()=>0});
 assert.equal(read('교육과정 평가회를 아래와 같이 실시합니다.\n일시: 2027년 1월 14일(목) 14:00~16:00\n장소: 시청각실','auto')[0].title,'교육과정 평가회');
 assert.equal(read('1월 12일까지 정산서 제출해야 해','auto')[0].title,'정산서 제출');
 const list=read('1월 12일(화) 16:00 전교직원 회의가 있습니다.\n준비물: 다이어리','auto');
 assert.match(list[0].etc,/준비물: 다이어리/);assert.deepEqual(Array.from(list.filter(c=>c.prep),c=>[c.title,c.on]),[['다이어리 챙기기',false]]);
});

test('제출물·기한 두 줄, 말끝 표시, 내 연가, 이름이 뒤에 오는 명단',()=>{
 const got=t=>[...parseText(t,'auto')].filter(x=>!x.prep).map(x=>x.title+'|'+x.cal).join(' ; ');
 assert.equal(got('○ 제출물: 특색활동 보고서\n○ 제출 기한: 2027. 1. 15.(금)\n○ 제출처: 교무실'),'특색활동 보고서 제출|me');
 assert.equal(got('1월 14일까지 도서 목록 보내주세요~^^ 고맙습니다'),'도서 목록 보내기|me');
 assert.equal(got('1월 14일 오후 4시에 티타임 있어요'),'티타임|school');
 assert.equal(got('1월 21일 연가입니다'),'연가|me');
 assert.equal(got('나래솔 선생님 1월 21일 연가입니다').split('|')[1],'school');
 const names=t=>[...rosterRows(t,'school.example').rows].map(x=>x.name).join();
 assert.equal(names('ga@school.example 김가람 (교감)\nna@school.example 이나래 (교사)'),'김가람,이나래');
 assert.equal(names('김가람\nga@school.example\n이나래\nna@school.example'),'김가람,이나래');
 assert.equal(names('ga@school.example 정보\n교무실\nna@school.example'),',');
});

test('담주·낼 같은 줄임말과 날씨에 달린 장소',()=>{
 const one=t=>[...parseText(t,'auto')].filter(x=>!x.prep)[0];
 assert.equal(one('담주 수욜 2시 도서실 협의회').date,one('다음 주 수요일 2시 도서실 협의회').date);
 assert.equal(one('낼까지 명단 제출').date,one('내일까지 명단 제출').date);
 assert.match(one('봉투에 담 주세요 1월 18일까지 설문지 제출').title,/담 주세요/);
 assert.equal(one('1월 20일 14시 체육대회 (비 오면 강당에서 진행)').place,'');
 assert.equal(one('1월 20일 14시 강당에서 체육대회, 비 오면 연기').place,'강당');
});

test('주간업무: 학교마다 다른 날짜 칸과 줄 이름을 읽고, 모르는 줄은 알린다',()=>{
 const read=(head,body=['교육활동','공개수업','소방 훈련'],m=5)=>{const r=importWeekly([head,body],2026,m);return Array.from(r.out,e=>e.sec+' '+e.title+' '+e.date.slice(5)).join()};
 const want='업무 공개수업 05-11,업무 소방 훈련 05-12';
 for(const f of [n=>n+'일('+'일월화수목금토'[n-10]+')',n=>'5/'+n+'('+'일월화수목금토'[n-10]+')',n=>'5/'+n,n=>'5. '+n+'.('+'일월화수목금토'[n-10]+')',n=>'5월 '+n+'일('+'일월화수목금토'[n-10]+')',n=>'2026-05-'+n,n=>'26.5.'+n+'.',n=>n+'\n'+'일월화수목금토'[n-10]])
  assert.equal(read(['구분',...[11,12,13,14,15].map(f)]),want,f(11));
 for(const h of ['날짜','월일','구분/요일','날짜(요일)',''])assert.equal(read([h,'11(월)','12(화)','13(수)','14(목)','15(금)']),want,h);
 // 날짜 옆의 휴일 이름은 버리지 않고 그날에 적는다.
 assert.equal(read(['구분','11(월) 재량휴업일','12(화)','13(수)','14(목)','15(금)'],['교육활동','','소방 훈련']),'참고 재량휴업일 05-11,업무 소방 훈련 05-12');
 // 줄 이름이 달라도 읽고, 모르는 이름은 넣지 않되 알린다.
 for(const [h,sec] of [['주요업무','업무'],['학사행사','업무'],['안내사항','참고'],['연수','출장']])assert.equal(read(['구분','11(월)','12(화)','13(수)'],[h,'가 행사']),sec+' 가 행사 05-11',h);
 const odd=importWeekly([['구분','11(월)','12(화)','13(수)'],['교육활동','가 행사'],['급식','비빔밥']],2026,5);
 assert.equal(odd.out.length,1);assert.deepEqual(Array.from(odd.left),['급식']);
 // 달이 적힌 표는 적힌 달만 읽는다. 해나 요일이 다르면 넣지 않는다.
 const two=['구분','4/27(월)','4/28(화)','4/29(수)','4/30(목)','5/1(금)'],ev=['교육활동','가','나','다','라','마'];
 assert.equal(read(two,ev,5),'업무 마 05-01');assert.equal(read(two,ev,4),'업무 가 04-27,업무 나 04-28,업무 다 04-29,업무 라 04-30');
 assert.equal(read(['구분','27','28','29','30','5/1'],ev,5),'업무 마 05-01');
 assert.throws(()=>read(two,ev,6),/연월이 달라요/);
 assert.throws(()=>read(['구분','2025-05-11','2025-05-12']),/연월이 달라요/);
 assert.throws(()=>read(['구분','5/11(화)','5/12(수)']),/연월이 달라요/);
});

test('빠른 입력: 정해지지 않은 일과 묻는 말은 바로 넣지 않고, 내 할 일 이름은 그대로 넣는다',()=>{
 for(const s of ['1월 14일 3시 환경정비 미정','1월 15일 학교운영위원회 보류','1월 15일 도서관 행사 없음','1월 15일 연수(장소 추후 안내)','1월 15일 협의회 (미정)','1월 15일 운동회 우천 시 강당','내일 회의 있나요?','내일 3시 회의 맞을까요','1월 15일 회의는 추후 공지합니다'])
  assert.match(mParse(s).error,/정해지지 않았거나 묻는 말/,s);
 for(const s of ['내일 3시 참석 미정자 확인','내일까지 우천 시 대체 계획 작성','금요일까지 보류 안건 정리','내일 3시 회의','내일 추후 안내 사항 정리','1월 12일 화요일 2시 상담','내일 문서 없음 확인서 제출','내일 하나 요리 수업'])
  assert.equal(mParse(s).error,'',s);
 assert.equal(mParse('1월 12일 화요일 2시 상담').title,'상담');
 assert.match(mParse('1월 12일 수요일 2시 상담').error,/날짜와 요일이 달라요/);
});

test('빠른 입력: 줄임말 날짜를 읽고, 메모가 붙은 미정·보류·없음도 막는다',()=>{
 const got=s=>{const r=mParse(s);return [r.date,r.ttxt,r.title,r.error]};
 assert.deepEqual(got('담주 수욜 2시 협의회'),['2026-12-30','14:00','협의회','']);
 assert.deepEqual(got('낼 3시 연수'),['2026-12-22','15:00','연수','']);
 assert.deepEqual(got('돈 낼 사람 1월 15일까지 신청'),['2027-01-15','','돈 낼 사람 신청','']);
 for(const s of ['1월 14일 도서관 행사 없음 - 참고','1월 14일 도서관 행사 없음, 참고하세요','1월 14일 환경정비 미정 (장소 협의)','1월 14일 환경정비 미정 추후 연락','1월 14일 협의회 장소미정 / 교무실','1월 14일 협의회 보류되었습니다','1월 14일 연수 추후 안내 (장소)'])
  assert.match(mParse(s).error,/정해지지 않았거나 묻는 말/,s);
 for(const s of ['1월 15일 미정자 확인','1월 15일 우천 시 대체 계획 작성','내일 이상 없음 확인','내일 행사 없음 안내문 작성','내일 보류 건 정리','내일 보류·미정 안건 정리','내일 3시 김미정 선생님 상담','내일 3시 상담 김미정','내일 3시 회의(준비물 없음)'])
  assert.equal(mParse(s).error,'',s);
});

test('주간업무: 교시·학년·반이 늘어선 표를 날짜 줄로 읽지 않는다',()=>{
 for(const h of [['구분','1교시','2교시','3교시','4교시','5교시'],['구분','1학년','2학년','3학년','4학년','5학년'],['','1반','2반','3반'],['구분','1 교시','2 교시','3 교시'],['구분','1차시','2차시','3차시'],['구분','1/2학년','3/4학년','5/6학년'],['요일','1부','2부','3부']])
  assert.throws(()=>importWeekly([h,['교육활동','가 행사','나 행사','다 행사']],2026,5),undefined,h.join());
 const read=(h,m=5)=>Array.from(importWeekly([h,['교육활동','','나 행사']],2026,m).out,e=>e.sec+' '+e.title+' '+e.date.slice(5)).join();
 for(const c of ['5/12(화) 재량휴업일','12일(화) 재량휴업일','12(화) 재량휴업일','12 재량휴업일','12재량휴업일'])assert.equal(read(['구분',c,'13(수)']),'참고 재량휴업일 05-12,업무 나 행사 05-13',c);
 assert.equal(read(['구분','5월 5일(화, 어린이날)','6(수)']),'참고 어린이날 05-05,업무 나 행사 05-06');
});

// 낯선 모양의 주간업무 표(가상). 고른 구분대로 고쳐 쓴 뒤 평소와 같은 길로 읽는다.
const weekRead=(rows,map,y,m)=>{const now=weekAs(rows,map,y,m),r=importWeekly(now,y,m);return {...r,loose:now.loose,lost:Array.from(now.lost||[]),list:Array.from(r.out,e=>[e.date.slice(5),e.sec,e.title,e.ttxt,e.place,e.owner].join('|'))}};
const guess=(rows,shape)=>{const s=weekShape(rows,shape);return {shape:s.shape,roles:Object.fromEntries(s.items.map(x=>[x.key,x.guess]))}};
test('주간업무: 모르는 이름의 줄은 고른 구분으로 읽고, 숫자만 다른 이름은 한 번만 고른다',()=>{
 const rows=[['','월','화','수','목','금'],['1주','21','22','23','24','25'],['우리 학교 소식','가 행사','','나 행사','',''],['','','다 행사','','',''],['급식','비빔밥','국수','','',''],['2주','28','29','30','31','1'],['우리 학교 소식','','라 행사','','','']];
 const map=guess(rows);assert.equal(map.shape,'h');assert.deepEqual(map.roles['우리학교소식'],'skip');
 assert.equal(weekMapFits(rows,{shape:'h',roles:{}}),false);
 map.roles['우리학교소식']='work';
 assert.deepEqual(weekRead(rows,map,2026,12).list,['12-21|업무|가 행사|||','12-22|업무|다 행사|||','12-23|업무|나 행사|||','12-29|업무|라 행사|||']);
 assert.equal(weekMapFits(rows,map),true);
 assert.equal(weekMapFits([...rows,['새로운 줄','마 행사']],map),false,'새 줄이 생기면 다시 묻는다');
 assert.throws(()=>weekRead(rows,map,2026,10),/연월이 달라요/);
});
test('주간업무: 이름 칸이 둘인 가로 표도 날짜가 시작하는 곳부터 읽는다',()=>{
 const rows=[['12월','구분','21(월)','22(화)','23(수)'],['','수업','가 행사','',''],['','외부','','나 연수','']];
 const map=guess(rows);map.roles['수업']='work';map.roles['외부']='trip';
 assert.deepEqual(weekRead(rows,map,2026,12).list,['12-21|업무|가 행사|||','12-22|출장|나 연수|||']);
});
test('주간업무: 날짜가 세로로 내려가는 표를 읽는다(빈 날짜 칸, 요일 칸, 시각·장소·담당자 칸)',()=>{
 const rows=[['12월 주간업무'],['날짜','요일','행사명','시간','장소','담당','출장'],['30','월','지난달 일'],['1','화','가 협의','14:00','회의실','가온별',''],['','','나 행사\n다 행사','10:00\n11:00','강당\n운동장','','라 연수'],['2','수','마 행사','','','',''],['3~4','','바 행사'],['7','월','사 행사']];
 const map=guess(rows);assert.equal(map.shape,'v');
 assert.deepEqual(Object.values(map.roles),['date','wday','work','time','place','owner','trip']);
 const r=weekRead(rows,map,2026,12);
 assert.deepEqual(r.list,['12-01|업무|가 협의|14:00|회의실|가온별','12-01|업무|나 행사|10:00|강당|','12-01|업무|다 행사|11:00|운동장|','12-01|출장|라 연수|||','12-02|업무|마 행사|||','12-07|업무|사 행사|||']);
 assert.deepEqual(r.lost,['3~4'],'못 읽은 날짜는 앞 날짜에 붙이지 않고 알린다');assert.equal(r.loose,false);
 assert.throws(()=>weekRead(rows,map,2026,11),/연월이 달라요/,'요일이 맞지 않는 달');
});
test('주간업무: 세로 표의 달은 적힌 대로, 없으면 고른 달로 읽고 알린다. 두 달이 반반이면 멈춘다',()=>{
 const make=days=>[['일자','업무'],...days.map((d,i)=>[d,'행사'+'가나다라마바'[i]])],read=(days,y,m)=>weekRead(make(days),guess(make(days)),y,m);
 assert.deepEqual(read(['12/30(수)','12/31(목)','1/4(월)'],2027,1).list,['01-04|업무|행사다|||']);
 const plain=read(['29','30','1','2','3'],2026,12);assert.equal(plain.loose,true);assert.deepEqual(plain.list.map(t=>t.slice(0,5)),['12-01','12-02','12-03']);
 assert.deepEqual(read(['3','2','1','30'],2026,12).list.map(t=>t.slice(0,5)),['12-01','12-02','12-03'],'최신 날짜가 위에 있는 표');
 assert.throws(()=>read(['29','30','1','2'],2026,12),/어느 달/);
 assert.throws(()=>read(['12/1','12/2','12/3'],2026,11),/연월이 달라요/);
});

test('공휴일: 음력 휴일과 대체공휴일을 셈하고 2027년은 정부가 발표한 날수(공휴일 24일, 일요일을 합쳐 72일)와 같다',()=>{
 const year=vm.runInNewContext([section('const HOLS=','const holOf='),'holYear'].join('\n')),of=(y,k)=>year(y).get(y+'-'+k)||'';
 const days=y=>[...year(y).keys()],sundays=y=>{let n=0;for(let t=Date.UTC(y,0,1);new Date(t).getUTCFullYear()===y;t+=864e5)n+=new Date(t).getUTCDay()===0;return n};
 assert.equal(days(2027).length,24);assert.equal(sundays(2027)+days(2027).filter(k=>new Date(k).getUTCDay()).length,72);
 assert.deepEqual(['02-06','02-07','02-08','02-09','05-03','05-13','07-19','08-16','09-15','10-04','10-11','12-27'].map(k=>of(2027,k)),['설날 연휴','설날','설날 연휴','대체공휴일','대체공휴일','부처님오신날','대체공휴일','대체공휴일','추석','대체공휴일','대체공휴일','대체공휴일']);
 assert.deepEqual(['06-07','01-04','02-10'].map(k=>of(2027,k)),['','',''],'현충일과 신정은 대체하지 않는다');
 assert.deepEqual([of(2026,'02-17'),of(2026,'09-28'),of(2026,'05-25'),of(2026,'07-17')],['설날','','대체공휴일','제헌절'],'추석 연휴가 토요일과 겹치면 대체하지 않는다');
 assert.deepEqual([of(2025,'05-01'),of(2025,'07-17'),of(2025,'05-05'),of(2025,'05-06'),of(2025,'05-07')],['','','어린이날·부처님오신날','대체공휴일',''],'겹친 두 휴일은 하루만 대체한다');
 assert.deepEqual([of(2028,'10-03'),of(2028,'10-05'),of(2028,'10-06')],['개천절·추석','대체공휴일','']);
});

// 아침 알림 제목과 주간업무 자동 공유가 함께 쓰는 기준
const shareCheck=ui=>vm.runInNewContext([
 section('const ROSTERSKIP=','function rosterRows('),
 section('const TWOSURNAME=','function planStrangers('),
 section('const nameKey=','\n'),
 section('const MORNINGHIDE=','// 오늘 쉬는 날인지'),
 section('function weekText(','let weekDiff='),
 section('const WEEKMAX=','function weekWhere('),
 '({morningTitle,oddNames,weekOdd,strangerName,weekThree,weekTake,weekLine})'
].join('\n'),{S:{ui},staffNames:()=>['가온별'],myName:()=>ui.me||'',V:'나',WSEC:[['업무'],['출장']],wkTime:t=>(String(t).match(/\d\d:\d\d/)||[''])[0]});
test('아침 알림 제목: 성으로 시작하는 학교 말은 이름으로 보지 않고, 명단에 없는 이름과 조심할 말은 가린다',()=>{
 const {morningTitle,strangerName}=shareCheck({});
 for(const t of ['교육과정 설문지 제출','신입생 예비소집','설문지를 걷어 제출','전입생은 서류 확인','장학사 방문 준비','기념품 구입','방과후 강사 계약','졸업생 명부 정리','학교운영 위원장 선출','이수증 제출','소화기 점검','가온별 설문지 제출'])assert.equal(morningTitle(t),t);
 for(const t of ['박서연 서류 제출','김민준 학생 상담 일지','김민준 일지 제출','박서연 설문지 제출','설문지 제출(박서연)','박서연에게 설문지 전달','남궁가온 서류 제출','신입생 상담','설문지 비밀번호 안내','장학사 연락처 010-0000-0000','재학생 현황','학부모회 총회','기념품 구입 1234567'])assert.equal(morningTitle(t),'',t);
 // 호칭과 조사가 겹쳐 붙거나 한 글자씩 띄어 써도 가린다(WD-067).
 for(const t of ['김가상님께 전달','김가상님이 진행','김가상선생님께 전달','김가상께 전달','김가상강사님 방문','김 가상 선생님께 전달','김 가 상 강사 방문','남궁가온님께 전달','상 담 준비','학 생 명단','비밀 번호 변경','비 밀 번 호'])assert.equal(morningTitle(t),'',t);
 for(const t of ['강의실 정리','방송실도 점검','기간제교사 근무 안내','강사님 간담회','이번 주 소방훈련','행사 전 화요일 회의','3 학년 부 협의','봄 꽃 심기','전 직원 회의','이 달 의 행사','보건교사 회의','위원장님 인사','가온별님께 전달'])assert.equal(morningTitle(t),t);
 // 실제 이름일 수 있는 세 글자는 계속 이름으로 본다.
 for(const w of ['지도안','조리원','추경안','박서연','김민준','설문정','신입현','김은실'])assert.equal(strangerName(w,new Set()),true,w);
});
test('이름이 아니라고 알려 준 말만 통과시키고, 조심할 말에는 듣지 않는다',()=>{
 const row=(title,etc)=>({title,etc,src:'원문'}),ui={};let q=shareCheck(ui);
 assert.deepEqual([...q.weekOdd(row('지도안 제출')).names],['지도안']);assert.match(q.weekOdd(row('지도안 제출')).why,/‘지도안’/);
 assert.deepEqual([...q.weekOdd(row('지도안 제출','박서연 확인')).names],['지도안','박서연']);
 // 조심할 말이 있으면 이름이 있어도 기억하는 단추를 내지 않는다.
 const care=q.weekOdd(row('박서연 상담 협의'));assert.deepEqual([...care.names],[]);assert.match(care.why,/‘상담’/);
 assert.match(q.weekOdd(row('행사 문의 010-0000-0000')).why,/연락처/);assert.doesNotMatch(q.weekOdd(row('행사 문의 010-0000-0000')).why,/0000/);
 assert.equal(q.weekOdd(row('교육과정 설문지 제출')),null);assert.equal(q.weekOdd({title:'박서연 방문'}),null,'직접 넣은 줄은 묻지 않는다');
 ui.notName=['지도안','상담','학생','김민준'];
 assert.equal(q.morningTitle('지도안 제출'),'지도안 제출');assert.equal(q.weekOdd(row('지도안을 제출')),null);
 assert.equal(q.morningTitle('지도안 제출 박서연'),'');assert.equal(q.morningTitle('김민준 학생 상담 일지'),'');assert.equal(q.morningTitle('상담 일지'),'');
 // 공유 확인 창에서 알려 주기만 하고 아직 확인을 누르지 않은 말은 그 창에서만 쓴다.
 ui.notName=[];assert.equal(q.weekOdd(row('지도안 제출'),undefined,['지도안']),null);assert.deepEqual([...q.weekOdd(row('지도안 제출')).names],['지도안']);
 // 망가진 값이 들어 있어도 가리는 쪽으로 돈다.
 for(const bad of [null,'지도안',{지도안:1}]){ui.notName=bad;assert.equal(q.morningTitle('지도안 제출'),'')}
});
test('주간업무 공유 확인: 제목뿐 아니라 모두에게 보이는 칸을 다 보고, 잘리는 글과 빈칸이 될 담당자도 알린다',()=>{
 const {weekOdd}=shareCheck({}),row=o=>({title:'교직원 연수',src:'원문',...o});
 for(const [o,where] of [[{place:'상담실'},'장소'],[{target:'상담 담당'},'대상'],[{etc:'문의 010-0000-0000'},'비고'],[{owner:'학생 도우미'},'담당자'],[{ttxt:'상담 뒤'},'시각']]){
  const x=weekOdd(row(o));assert.deepEqual([...x.names],[]);assert.match(x.why,new RegExp('^'+where+'에 '),where);assert.doesNotMatch(x.why,/0000/)
 }
 assert.deepEqual([...weekOdd(row({owner:'박서연'})).names],['박서연']);
 // 고친 줄은 바뀐 칸만 본다. 이미 확인한 칸 때문에 다시 묻지 않는다.
 assert.equal(weekOdd(row({place:'상담실'}),['title']),null);assert.ok(weekOdd(row({place:'상담실'}),['place']));
 // 긴 글은 직접 넣은 줄에서도 조용히 자르지 않는다.
 const long=weekOdd({title:'연수',etc:'가'.repeat(301)});assert.match(long.why,/비고가 300자를 넘어요\(지금 301자\)/);assert.equal(weekOdd({title:'연수',etc:'가'.repeat(300)}),null);
 // 내 이름을 모르면 담당자 ‘나’가 빈칸으로 보인다.
 assert.equal(weekOdd({title:'연수',owner:'나'}).me,true);assert.equal(shareCheck({me:'가온별'}).weekOdd({title:'연수',owner:'나'}),null);
});
test('주간업무 두 PC: 서로 다른 칸을 고쳤으면 합치고, 같은 칸을 다르게 고쳤을 때만 묻는다',()=>{
 const {weekThree,weekTake,weekLine}=shareCheck({}),base=weekLine({title:'협의회',date:'2027-03-02',time:'14:00',place:'도서실',sec:'업무'}),flat=x=>JSON.parse(JSON.stringify(x));
 assert.deepEqual(flat(weekThree(base,{...base,title:'새 제목'},{...base,place:'강당'})),{take:['place'],both:[]});
 assert.deepEqual(flat(weekThree(base,{...base,title:'가',place:'강당'},{...base,title:'나',time:'15:00'})),{take:['time'],both:['title']});
 assert.deepEqual(flat(weekThree(base,{...base,title:'가'},{...base,title:'가'})),{take:[],both:[]},'똑같이 고친 칸은 묻지 않는다');
 // 시각과 시각 글은 함께 움직인다.
 assert.deepEqual(flat(weekThree(base,{...base,time_text:'14:00~15:00'},{...base,time:'15:00'})),{take:[],both:['time']});
 const mine={id:'a',title:'새 제목',date:'2027-03-02',time:'14:00',place:'도서실',note:'내 주석',src:'원문'},put=weekTake(mine,{...base,place:'강당'},['place']);
 assert.deepEqual([put.title,put.place,put.note,put.src],['새 제목','강당','내 주석','원문']);
});

test('품의일과 쉼표로 끝난 원화 품의액을 납품기한과 잔액에서 분리한다',()=>{
 for(const comma of [',','，',';']){
  const d=parseSpend('품의일 2026-12-22, 품의금액 123,000원'+comma+' 잔액 450,000원, 납품기한 2027-01-21');
  assert.equal(d.amt,123000);assert.equal(d.date,'2026-12-22');assert.doesNotMatch(d.help,/원[,，;]원/)
 }
 assert.equal(parseSpend('품의금액 123,00원, 잔액 123,000원').amt,0)
});
test('시각 뒤 발신 표시는 쪽지 본문의 일정이 아니다',()=>{
 const list=note('2026-12-20 09:15 발신\n> 이전 쪽지: 12월 21일 제출\n12월 28일 오후 3시 협의회\n첨부: 2026_12_25_계획안.hwp');
 assert.equal(list.length,1);assert.equal(list[0].date,'2026-12-28');assert.equal(list[0].time,'15:00')
});

test('열 이름 글자가 흐린 에듀파인 품의 캡처는 마지막 합계와 산출내역을 제안한다',()=>{
 const input='세 부 사업 | 세 부 사업 잔액 | 세 부항목 | 원가통계비목 | 산축내역 | 예사허액\n가상사업 | 83.4,000 | 연수 운영 | 운영비 | 소모품비 |\n합계 | 1,160,000 | -390 | 124,000';
 const p=parseSpend(input);
 assert.deepEqual([p.title,p.bizTxt,p.amt,p.date],['소모품비','가상사업',124000,'']);
 assert.doesNotMatch(p.help,/읽은 금액 원/);
 for(const value of ['-124,000','12,40','△124,000',''])assert.equal(parseSpend(input.replace('124,000',value)).amt,0);
 assert.equal(parseSpend(input.replace('소모품비 |','소모품비 | 1,160,000 | -390 | 127,000')).amt,0);
});
// 아래 쪽지는 모두 지어낸 것이다. 전화기 화면 글자 읽기에서 나오는 줄바꿈과 붙은 글자를 그대로 흉내 낸다.
const phone=(sent,...body)=>['< 21:44 받은 쪽지','보낸 사람 가상 교사(예시초등학교)>','받는 사람 예시 교사(예시초등학교)',sent,...body].join('\n');
const brief=s=>Array.from(note(s),c=>[c.on,c.kind,c.date,c.time,c.title]);
const SHEET='https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcdE/edit?gid=15#gid=15';
test('칸을 나눠 적은 회의 안내: 일정 하나와 부탁마다 할 일, 링크는 그 할 일에만 붙는다',()=>{
 const cs=note(phone('2026.12.28 08:33','[교무회의 안내]','안녕하세요.오늘은 12월 교무회의를 합니다.','* 일시:2026년12월 30일(수)14:30~','*장소:가상실','* 안내 사항:','-회의에서 논의할 안건 주제를 구글시트에 입력해 주세요.',SHEET,'-각 담당자께서는 회의 자료를 미리 준비해 주시기 바랍니다.','* 12월 안건 내용:','1.[교무]겨울방학 안내','2.[연구]새 학년 협의'));
 assert.deepEqual(Array.from(cs,c=>[c.on,c.kind,c.date,c.time,c.title,c.cal]),[
  [true,'일정','2026-12-30','14:30','12월 교무회의','school'],
  [true,'마감','2026-12-30','','회의에서 논의할 안건 주제 구글시트에 입력하기','me'],
  [true,'마감','2026-12-30','','회의 자료 미리 준비하기','me']]);
 assert.equal(cs[0].place,'가상실');assert.match(cs[0].etc,/겨울방학 안내.*새 학년 협의/);
 assert.equal(cs[0].links.length,0);assert.deepEqual([...cs[1].links],[SHEET]);assert.equal(cs[2].links.length,0);
});
test('날짜가 바뀐 모임 안내: 바뀐 날짜와 시각과 장소를 읽고, 장소 링크와 투표 링크를 나눠 붙인다',()=>{
 const cs=note(phone('2026.12.22 13:06','[송별회 일정 안내 및 참석 여부 조사]','1.송별회 대상:가상 선생님,예시 주무관','2.송별회 날짜:2026.12.28.(월)17:30~','3.송별회 장소:가상식당(https://map.example/a1)','송별회 날짜가 계속 변경되어 죄송합니다 식당 예약문제로 28일로 변경되었습니다!','참고해주시기 바라며 아래의 링크 들어가셔서 참석여부 투표해 주시기 바랍니다.','링크:https://vote.example/b2'));
 assert.deepEqual(Array.from(cs,c=>[c.on,c.kind,c.date,c.time,c.title,[...c.links].join()]),[
  [true,'일정','2026-12-28','17:30','송별회','https://map.example/a1'],
  [true,'마감','2026-12-28','','참석여부 투표하기','https://vote.example/b2']]);
 assert.equal(cs[0].place,'가상식당');assert.match(cs[0].warn,/날짜가 바뀌었다는/);
 // 일시 칸과 바뀐 날짜가 다르면 하나로 단정하지 않는다.
 const odd=note(phone('2026.12.22 13:06','[송별회 일정 안내]','송별회 날짜:2026.12.28.(월)17:30~','29일로 변경되었습니다!'));
 assert.ok(!odd.some(c=>c.on&&c.title==='송별회'&&c.date==='2026-12-28'&&!c.warn));
});
test('학년-반 이름 명단은 날짜가 아니고, 이름은 후보에도 저장할 글에도 남지 않는다',()=>{
 const text=phone('2026.12.28 15:46','2학기 독서우수아 추천부탁드려요.','학급당 3명 추천 바랍니다.','1-1가나다,라마바,사아자','2-1 차카타,파하가,나다라','3-1마바사,아자 차카타,','6-1 하가나,다라마,바사아');
 assert.equal(note(text).length,0);
 assert.deepEqual(Array.from(noteAsks(noteQuiet(latestNote(text))),a=>a.title),['2학기 독서우수아 추천']);
 const kept=noteKeep(text);
 for(const name of ['가나다','차카타','마바사','하가나','다라마'])assert.ok(!kept.includes(name),name);
 assert.match(kept,/학생 이름 명단은 여기에 넣지 않았어요/);assert.match(kept,/독서우수아/);
 // 이름표가 아닌 ‘월-일 일정’ 줄은 그대로 날짜로 읽는다.
 assert.deepEqual([...new Set(brief('3-1 입학식, 시업식, 교직원회의\n3-2 안전훈련, 학년협의, 연수').map(x=>x[2]))],['2027-03-01','2027-03-02']);
});
test('세부 순서가 있는 행사는 일정 하나로 읽고, 해당자만 하는 부탁은 고르지 않은 채 보인다',()=>{
 const cs=note(phone('2026.12.22 11:24','<2026학년도 2학기 교육과정워크샵(3차)운영 안내>','O 일시:2026.12.23.(수)15:00~(일괄 상신 예정)','14:30~가상회관으로 이동','15:00~19:00 교육과정워크샵','(17:00~저녁식사)','O 장소:가상회관(예시도 가상시 예시로 24 1호)/담당자 이름으로 예약','202612221112240009.jpg','○ 주차: 근처 공영주차장(예시동 12-11)에 주차 가능','○ 추가 논의사항이 있는 경우 별도로 회신 부탁드립니다.'));
 assert.deepEqual(Array.from(cs,c=>[c.on,c.date,c.time,c.ttxt]),[[true,'2026-12-23','15:00','15:00~19:00'],[false,'2026-12-23','','']]);
 assert.equal(cs[0].title,'2026학년도 2학기 교육과정워크샵(3차)');assert.equal(cs[0].place,'가상회관');
 assert.match(cs[0].etc,/이동.*저녁식사.*예시동 12-11/);assert.match(cs[1].warn,/해당하는 경우/);
});
test('이름표 없는 부탁과 챙겨 올 물건은 지금까지의 읽기를 지킨다',()=>{
 const one=note('<업무 지원비 지급>\n영수증과 이수증 등 증빙자료를\n4월 9일 금요일까지 제출해 주세요.\n(일부 제출 완료)');
 assert.equal(one.length,1);assert.equal(one[0].confirmSubmit,true);
 const bring=note('[전 교직원 연수 안내]\n1.일시: 2027.4.5.(월) 14:30~16:30\n2.장소: 꿈터\n자료집을 챙겨 주세요.');
 assert.deepEqual(Array.from(bring,c=>[c.on,c.time,!!c.prep]),[[true,'14:30',false],[false,'',true]]);
});
test('예산 안내: 문서번호·기준일·파일 이름은 날짜로 읽지 않고 기한만 할 일로 담는다',()=>{
 const cs=note(phone('2026.12.23 12:00','[2026.제3회 추경예산 요구서 제출 재안내 드림]','1.관련: 예시초-11758(2026.12.10.)공람 완료','2.기한:2026.12.30.(수)업무관리시스템 활용','3.아래 파일내의 작성방법을 참고해서 예산 요구서 작성 및 제출','-12.23.기준 예산현액 및 예산잔액 현행화함','추경예산요구서(2026.12.23.기준).xlsx','[2027 본예산 요구서 최종 파일 확인 요청 드림]','요구금액 확인 부탁드립니다.(12.30.까지)','본예산 세출예산요구서(조정완료).xlsm'));
 assert.deepEqual(Array.from(cs,c=>[c.on,c.kind,c.date,c.title,c.cal]),[
  [true,'마감','2026-12-30','2026.제3회 추경예산 요구서 제출','me'],
  [true,'마감','2026-12-30','2027 본예산 요구서 최종 파일 확인','me']]);
});
test('날짜 없는 부탁은 날짜를 지어내지 않고 할 일과 링크만 뽑으며, 화면 끝에서 끊긴 주소를 잇는다',()=>{
 const text=phone('2026.10.19 11:26','안녕하세요.','이번주 교무회의 시간에 성과분석 시간을 가질 예정입니다.','-교육과정 업무분석 시트에 학년 성과분석을 입력해주시기 바랍니다.','https://docs.google.com/spreadsheets/d/','lAbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcdE/','edit?gid=15#gid=15');
 assert.equal(note(text).length,0);
 const asks=noteAsks(noteQuiet(latestNote(text)));
 assert.deepEqual(Array.from(asks,a=>[a.title,[...a.links].join()]),[['교육과정 업무분석 시트에 학년 성과분석 입력하기',SHEET]]);
});
test('부탁 앞뒤에 따로 적은 인원·제외 같은 조건은 그 할 일에 함께 남고, 부탁 하나는 할 일 하나가 된다',()=>{
 const ask=(...l)=>Array.from(noteAsks(noteQuiet(l.join('\n'))),a=>[a.title,[...a.more].join(' ')]);
 assert.deepEqual(ask('독서우수아 추천 부탁드립니다.','학급당 3명입니다.','이전 수상자는 제외합니다.'),[['독서우수아 추천','학급당 3명입니다. 이전 수상자는 제외합니다.']]);
 assert.deepEqual(ask('우수 독후감 추천을 부탁','드립니다.','학급당 3명입니다.'),[['우수 독후감 추천','학급당 3명입니다.']]);
 assert.deepEqual(ask('독서우수아 추천','부탁드립니다.','학급당 3명이고 이전 수상','자는 제외합니다.'),[['독서우수아 추천','학급당 3명이고 이전 수상 자는 제외합니다.']]);
 assert.deepEqual(ask('독서우수아를','학급에서 2명 이내로 추천해','주시기 바랍니다.'),[['독서우수아 학급에서 2명 이내로 추천하기','']]);
 assert.deepEqual(ask('독서우수아 추천 부탁드립니다.','- 학급당 3명','- 이전 수상자 제외','- 선정 사유도 함께 작성해 주세요.'),[['독서우수아 추천','학급당 3명 이전 수상자 제외 선정 사유도 함께 작성해 주세요.']]);
 assert.deepEqual(ask('이번에는 학급당 3명입니다. 이전 수상자는 제외입니다. 독서우수아 추천 부탁드립니다.'),[['독서우수아 추천','이번에는 학급당 3명입니다. 이전 수상자는 제외입니다.']]);
 assert.deepEqual(ask('학급당 3명씩 선정하시고, 명단을 제출해 주세요.')[0][1],'학급당 3명씩 선정하시고');
 assert.deepEqual(ask('동아리 물품 신청 부탁드립니다. 학급별 5만 원 이내입니다. (소모품만 가능)'),[['동아리 물품 신청','학급별 5만 원 이내입니다. (소모품만 가능)']]);
 // 조건은 바로 앞의 부탁에만 붙고, 다른 부탁은 따로 남는다.
 assert.deepEqual(ask('독서우수아 추천 부탁드립니다.','학급당 3명입니다.','동의서 제출 부탁드립니다.','희망자에 한해 받습니다.'),[['독서우수아 추천','학급당 3명입니다.'],['동의서 제출','희망자에 한해 받습니다.']]);
 // 인사말, 문의처, 다른 안내의 내용은 조건이 아니다.
 assert.deepEqual(ask('독서우수아 추천 부탁드립니다.','바쁘신데 감사합니다.','문의는 연구부로 해 주시면 됩니다.','이상입니다.'),[['독서우수아 추천','']]);
 assert.deepEqual(ask('독서우수아 추천 부탁드립니다.','[급식실 안내]','조리실 공사로 2개 층을 막습니다.'),[['독서우수아 추천','']]);
 // 날짜가 있는 부탁에도 조건이 남는다.
 for(const text of ['독서우수아를 12월 30일까지 추천해 주세요.\n학급당 3명입니다.\n이전 수상자는 제외합니다.','<독서우수아 추천 안내>\n기한: 12월 30일\n독서우수아 추천 부탁드립니다.\n학급당 3명입니다.\n이전 수상자는 제외합니다.']){
  const cs=note(text);assert.equal(cs.length,1,text);assert.equal(cs[0].date,'2026-12-30');assert.match(cs[0].etc||'',/학급당 3명입니다.*이전 수상자는 제외합니다/,text);
 }
 // 말끝 없이 줄만 나눠 적은 부탁도 조건을 업무 이름으로 삼지 않는다.
 for(const text of ['독서우수아 추천\n학급당 3명\n이전 수상자 제외\n12월 30일까지','독서우수아 추천 12월 30일까지\n학급당 3명\n이전 수상자 제외']){
  const cs=note(text);assert.equal(cs.length,1,text);assert.equal(cs[0].title,'독서우수아 추천',text);assert.equal(cs[0].etc,'학급당 3명 · 이전 수상자 제외'.replace(' · ',text.startsWith('독서우수아 추천\n')?' ':' · '),text);
 }
 assert.equal(note('추천 사유서 제출\n12월 30일까지')[0].title,'추천 사유서 제출');
});
test('일정과 함께 적힌 부탁은 빠지지 않고, 할 일이 아닌 말은 할 일로 만들지 않는다',()=>{
 const rows=t=>Array.from(note(t),c=>[c.date,c.kind,c.title,c.etc||'',c.on]);
 assert.deepEqual(rows('12월 23일(수) 15시 교직원 회의를 합니다.\n회의 자료를 준비해 주세요. 부서당 2쪽 이내입니다.'),[
  ['2026-12-23','일정','교직원 회의','',true],['2026-12-23','마감','회의 자료 준비하기','교직원 회의 전까지 · 부서당 2쪽 이내입니다.',true]]);
 assert.deepEqual(rows('12월 23일(수) 14시 학년 협의회를 합니다. 안건을 미리 작성해 주세요. 동의서를 정리해서 제출해 주세요.').map(x=>x[2]),['학년 협의회','안건 미리 작성하기','동의서 정리해서 제출하기']);
 // 챙겨 올 물건은 따로 할 일을 만들지 않고 일정에 적어 둔다.
 assert.deepEqual(rows('12월 23일(수) 15시 연수가 있습니다. 노트북을 가져와 주세요.'),[['2026-12-23','일정','연수','노트북 가져오기',true]]);
 // 참석·문의·맺음말과, 무엇인지 적지 않은 ‘확인해 주세요’는 할 일이 아니다.
 for(const t of ['12월 23일(수) 15시 연수가 있습니다. 많은 참석 바랍니다. 문의는 연구부로 해 주세요.','12월 23일(수) 15시 연수가 있습니다. 확인 부탁드립니다.','12월 23일(수) 15시 연수가 있습니다. 감사합니다.'])
  assert.deepEqual(rows(t),[['2026-12-23','일정','연수','',true]],t);
 // 취소된 일정에는 할 일을 만들지 않는다.
 assert.equal(rows('12월 23일(수) 현장학습이 취소되었습니다. 가정에 안내문을 보내 주세요.').filter(x=>x[1]==='마감').length,0);
});
test('캡처에서 읽은 시트 번호는 닮은 글자와 두 글자까지의 차이만 같은 시트로 본다',()=>{
 const id='1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcdE';
 assert.equal(nearBook(id,id.replace('1A','lA').replace('I','l').replace('O','0')),true);
 assert.equal(nearBook(id,id.replace('CdE','XyZ')),false);assert.equal(nearBook(id,id.slice(0,-3)),false);assert.equal(nearBook('',''),false);
});
// 아래 이름은 모두 지어낸 것이다.
test('한 명씩 줄을 나눈 학생 명단도 쪽지 원문에 남기지 않는다',()=>{
 const gone='(학생 이름 명단은 여기에 넣지 않았어요)',trip='5월 18일 오전 10시 체험학습 출발';
 const keep=(...l)=>noteKeep(l.join('\n')).split('\n');
 assert.deepEqual(keep('학생 명단','학년 반 번호 성명','6학년 1반 1번 가상별','6학년 1반 2번 모의별',trip),['학생 명단','학년 반 번호 성명',gone,trip]);
 assert.deepEqual(keep('6-1-3번 가상별',trip),[gone,trip]);
 assert.deepEqual(keep('1-1 3번 가상별 (여)','1-1 4번 모의별 남'),[gone]);
 assert.deepEqual(keep('번호\t성명\t성별','1\t가상별\t여','','2\t모의별\t남',trip),['번호\t성명\t성별',gone,'',trip]);
 assert.deepEqual(keep('독서우수아 명단','6-1 가상별','6-2 모의별','문의: 연구부'),['독서우수아 명단',gone,'문의: 연구부']);
 assert.deepEqual(keep('학생 명단 (담당: 연구부)','1 가상별'),['학생 명단 (담당: 연구부)',gone]);
 assert.deepEqual(keep('학년 반 번호 이름 보호자 전화','6 1 1 가상별 010-0000-0000'),['학년 반 번호 이름 보호자 전화',gone]);
 // 교직원 배정과 일정, 번호를 매긴 안내는 그대로 둔다.
 for(const l of [['6학년 담임 가온별: 안전 지도','5학년 담임 나래솔: 명단 확인'],['교직원 명단','1 가온별','2 나래솔'],['번호 성명 담당 업무','1 가온별','2 나래솔'],['학생 명단을 확인해 주세요.','1. 안전점검','2. 준비물 챙기기'],
  ['6학년 1반 교실 이동','1. 급식실','2. 도서실'],['학생 명단','1. 안전교육 실시',trip]])assert.deepEqual(keep(...l),l);
 const cs=note('학생 명단\n학년 반 번호 성명\n6학년 1반 1번 가상별\n'+trip);
 assert.deepEqual(Array.from(cs,c=>c.title),['체험학습 출발']);assert.doesNotMatch(JSON.stringify(cs),/가상별/);
});
test('줄과 열의 순서가 달라도 학생 명단의 이름은 후보와 저장할 글에 남지 않는다',()=>{
 const trip='5월 11일 오전 10시 가상체험 출발';
 const rolls={
  '번호 없이 한 줄에 한 명':['학생 명단','가상별','모의별'],
  '학년과 반을 따로 적음':['학생 명단','6학년 1반','1번 가상별','2번 모의별','','6학년 2반','1번 검가별'],
  '담임 줄이 끼어 있음':['학생 명단','6학년 1반 (담임 나래솔)','1 가상별','담임: 나래솔','2 모의별'],
  '성별이 이름 앞':['학생 명단','학년\t반\t번호\t성별\t이름\t전화번호','6\t1\t1\t남\t가상별\t000-0000-0000','6\t1\t2\t여\t모의별\t'],
  '성별이 이름 앞, 띄어쓰기':['학년 반 번호 성별 이름 전화번호','6 1 1 남 가상별 000-0000-0000','6 1 2 여 모의별 010 0000 0000'],
  '이름이 맨 앞':['학생 이름 학년 반 번호','가상별 6 1 1','모의별 6 1 2'],
  '이름만 여러 명씩':['독서우수아 명단','가상별, 모의별, 검가별','검나별 검다별 검라별'],
  '이름 뒤 괄호':['수상자 명단','가상별(6-1), 모의별(6-2)','검가별 (6학년 1반)'],
  '상 이름과 함께':['시상 명단','최우수: 6-1 가상별','금상 모의별 6학년 2반'],
  '글자마다 띄운 이름':['학생 명단','1 가 상 별','2 모 의 별'],
  '칸이 줄마다 나뉜 표':['학생 명단','번호','성명','1','가상별','2','모의별'],
  '한 줄에 이름표와 함께':['대상 학생: 6-1 가상별, 6-2 모의별'],
  '명단을 확인해 달라는 글 아래':['학생 명단을 확인해 주세요.','6-1 가상별','6-2 모의별'],
  '반 명단':['6학년 1반 명단','가상별','모의별'],
  '전학생':['전입생 명단','가상별 010-0000-0000 전입'],
  '생년월일':['학생 명단','번호 성명 생년월일','1 가상별 2014.03.02.','2 모의별 2014.11.20.'],
  '비고 칸이 있는 표':['연번 | 학년 | 반 | 학생명 | 보호자 | 비고','1 | 6 | 1 | 가상별 | 모의별 | 우유 급식 신청','2 | 6 | 2 | 검가별 | 검나별 |'],
  '머리글 없이 학년·반·번호·성별':['6 1 1 남 가상별','6 1 2 여 모의별'],
  '지도 교사도 함께 적힌 표':['학년 반 번호 학생명 담임','6 1 1 가상별 나래솔']};
 for(const [name,rows] of Object.entries(rolls)){
  const text=[...rows,trip].join('\n'),kept=noteKeep(text),cs=note(text);
  for(const who of ['가상별','모의별','검가별','검나별','검다별','검라별','가 상 별','모 의 별']){
   if(!/^(?:가상별|모의별)$/.test(who)&&!text.includes(who))continue;
   assert.ok(!kept.includes(who),name+' 원문에 '+who+'\n'+kept);assert.ok(!JSON.stringify(cs).includes(who),name+' 후보에 '+who);
  }
  assert.ok(kept.endsWith(trip),name);
  // ‘명단을 확인해 주세요’는 이름 없이 할 일로만 남는다.
  assert.deepEqual(Array.from(cs,c=>[c.date,c.title]),[['2027-05-11','가상체험 출발'],...(name==='명단을 확인해 달라는 글 아래'?[['2027-05-11','학생 명단 확인하기']]:[])],name);
 }
});
test('교직원·담임 명단과 업무분장, 보통 안내는 명단처럼 생겨도 그대로 남긴다',()=>{
 const trip='5월 15일 오전 10시 가상체험 출발';
 for(const rows of [
  ['교직원 명단','번호 성명','1 가온별','2 나래솔'],
  ['2027학년도 담임 배정','학년 반 성명','6 1 가온별','6 2 나래솔'],
  ['담임 명단','6-1 가온별','6-2 나래솔','5-1 다은결, 라온솔, 마루별'],
  ['업무분장표','번호 성명 직위 담당 업무','1 가온별 교사 정보','2 나래솔 부장 연구'],
  ['학생 인솔 교사 명단','번호 성명','1 가온별','2 나래솔'],
  ['학생 생활지도 담당 명단','가온별','나래솔'],
  ['교사 비상연락망','성명 전화번호','가온별 000-0000-0000','나래솔 000-0000-0000'],
  ['연번\t학년\t반\t담임\t학생 수','1\t6\t1\t가온별\t12','2\t6\t2\t나래솔\t13'],
  ['학생 명단을 정리해 주세요.','1. 안전점검','2. 준비물 챙기기'],
  ['학생 명단','붙임 파일 참고'],['학생 명단은 붙임과 같습니다.','준비물: 운동화, 실내화'],
  ['6학년 1반','1. 급식실 청소','2. 도서실 정리'],['6학년 담임','가온별'],['학년 반 담임 성명','6 1 가온별'],
  ['연수 신청자 명단','1 가온별','2 나래솔']]){
  const text=[...rows,trip].join('\n');assert.equal(noteKeep(text),text);
 }
 // 한 쪽지에 두 명단이 있으면 학생 쪽만 뺀다.
 const both=noteKeep(['교직원 명단','번호 성명','1 가온별','','학생 명단','번호 성명','1 가상별','','지도 교사 명단','1 나래솔',trip].join('\n'));
 assert.ok(both.includes('1 가온별')&&both.includes('1 나래솔')&&!both.includes('가상별'),both);
});
test('같은 부탁을 이어 적은 문장의 조건은 할 일과 함께 남긴다',()=>{
 const asks=noteAsks('2026 2학기 독서우수아 추천 부탁드려요.\n학급당 3명이고 1학기에 선정된 학생 말고 다른 학생 추천 바랍니다.\n학생 이름과 추천 사유 간단히 부탁드립니다.');
 assert.equal(asks.length,1);assert.match(asks[0].title,/독서우수아 추천/);
 assert.deepEqual(Array.from(asks[0].more),['학급당 3명이고 1학기에 선정된 학생 말고 다른 학생 추천 바랍니다.','학생 이름과 추천 사유 간단히 부탁드립니다.']);
 assert.equal(noteAsks('자료를 제출해 주세요. 자료를 제출해 주세요.')[0].more.length,0);
 // 좁은 쪽지 창에서 말끝이 다음 줄로 넘어간 캡처
 for(const [a,b] of [['추천 바랍','니다.'],['추천 부탁드','립니다.'],['추천 부탁드립니','다.'],['추천해 주','세요.'],['추천','바랍니다.']]){
  const [one,...rest]=noteAsks('독서우수아 추천 부탁드려요.\n학급당 3명이고 다른 학생 '+a+'\n'+b+'\n회의실은 2층입니다.');
  assert.equal(rest.length,0);assert.deepEqual(Array.from(one.more),['학급당 3명이고 다른 학생 '+a+(b==='바랍니다.'?' ':'')+b],a+b);
 }
});
test('학생 명단: 이름에 식·실·회·날이 들어가도 행사나 교실 이름으로 보지 않는다(WD-111 3번)',()=>{
 const gone=['김준식','박은실','이회진','정새날','최식영'],say='(학생 이름 명단은 여기에 넣지 않았어요)';
 for(const [why,...l] of [
  ['표','참가 학생 명단','번호\t이름\t성별',...gone.map((n,i)=>(i+1)+'\t'+n+'\t'+(i%2?'여':'남'))],
  ['번호 없이','참가 학생 명단',...gone],
  ['학년 반 번',...gone.map((n,i)=>'6학년 1반 '+(i+1)+'번 '+n)],
  ['숫자만',...gone.map((n,i)=>'6 1 '+(i+1)+' '+n+' 남')],
  ['한 줄에 여럿','6-1 김준식, 박은실','6-2 이회진, 정새날'],
  ['이름표','참가 학생: 김준식, 박은실, 이회진'],
 ]){const kept=noteKeep(l.join('\n'));assert.ok(kept.includes(say),why+': '+kept);for(const n of gone)assert.ok(!kept.includes(n),why+' '+n+': '+kept)}
 // 행사·장소 이름과 교직원 명단은 그대로 둔다.
 for(const t of ['6-1 조리실, 방송실\n6-2 전산실, 연구실','1. 방학식\n2. 송별회\n3. 설명회\n4. 한글날','교직원 명단\n번호 성명\n1 김준식\n2 박은실','6학년 1반 방송실\n6학년 2반 조리실'])assert.equal(noteKeep(t),t,t);
});
test('학생 명단: 날짜를 붙여 적은 명단은 일정으로 읽지 않고, 앞뒤의 진짜 일정은 남긴다(WD-112 3번)',()=>{
 const names=/김가별|박나별|오다별|최라별|김별|이솔|박빛/,out=c=>[c.title,c.place,c.etc,c.from,c.target,c.src].join(' ');
 const rolls={
  '날짜와 요일':['참가 학생 명단','1월 5일 (화) 김가별, 박나별','1월 6일 (수) 오다별, 최라별'],
  '날짜와 시각':['체험학습 참가 학생 명단','1월 5일 10시 김가별, 박나별','1월 6일 11:00 오다별'],
  '하루에 한 명':['상담 학생 명단','1월 5일 김가별','1월 6일 박나별','1월 7일 오다별'],
  '날짜 칸이 있는 표':['참가 학생 명단','일시\t이름\t담당','1월 5일 10:00\t김가별, 박나별\t교무','1월 6일 11:00\t오다별\t연구'],
  '이름 뒤에 날짜':['참가 학생 명단','김가별 1월 5일 10시','박나별 1월 6일 11시'],
  '가로줄 날짜':['당번 학생 명단','2027-01-05 김가별 박나별','2027-01-06 오다별 최라별'],
  '점 날짜':['돌봄 학생 명단','1.5.(화) 김가별, 박나별','1.6.(수) 오다별, 최라별'],
  '빗금으로 나눈 이름':['참가 학생 명단','1/5 김가별/박나별','1/6 오다별/최라별'],
  '날짜만 적은 줄 아래':['참가 학생 명단','1월 5일','김가별','박나별','1월 6일','오다별'],
  '교시와 반':['상담 대상 학생','1월 5일 3교시 6-1 김가별','1월 6일 4교시 6-2 박나별'],
  '장소가 함께':['참가 학생 명단','1월 5일 10시 강당 김가별, 박나별'],
  '외 몇 명':['참가 학생 명단','1월 5일 김가별 외 3명','1월 6일 박나별 외 2명'],
  '두 글자 이름':['참가 학생 명단','1월 5일 김별, 이솔','1월 6일 박빛'],
  '한 줄에 모두':['참가 학생: 김가별, 박나별 (1월 5일 10시)'],
 };
 for(const [why,l] of Object.entries(rolls)){
  const text=['1월 8일 10시 안전 회의',...l,'1월 9일까지 결과를 제출해 주세요.'].join('\n'),cs=note(text);
  assert.deepEqual(Array.from(cs,c=>[c.date,c.title]),[['2027-01-08','안전 회의'],['2027-01-09','결과 제출하기']],why);
  assert.ok(!cs.some(c=>names.test(out(c))),why);assert.ok(!names.test(noteKeep(text)),why+': '+noteKeep(text))
 }
 // 행사와 명단을 한 줄에 적었으면 행사는 남기고 이름만 뺀다.
 const one=note('1월 5일 10시 체험학습 참가 학생: 김가별, 박나별');
 assert.equal(one.length,1);assert.equal(one[0].date,'2027-01-05');assert.match(one[0].title,/체험학습/);assert.ok(!names.test(out(one[0])),out(one[0]));
 // 명단 제목 아래라도 행사는 그대로 일정이다.
 for(const [l,want] of [
  [['참가 학생 명단','김가별','1월 5일 10시 방학식'],['방학식']],[['참가 학생 명단','김가별, 박나별','1월 5일 10시 체험학습 사전 회의'],['체험학습 사전 회의']],
  [['학생 명단','1월 5일 15:00 학년 협의회','1월 6일 10:00 졸업식'],['학년 협의회','졸업식']],[['참가 학생 명단','김가별','1월 5일까지 동의서 제출'],['동의서 제출']],
  [['교직원 명단','1월 5일 가온별 연수','1월 6일 나래솔 출장'],['가온별 연수','나래솔 출장']]])assert.deepEqual(Array.from(note(l.join('\n')),c=>c.title),want,l.join(' / '));
 // 이름인지 행사인지 알 수 없는 한 줄은 학교 일정으로 잡지 않고 선생님이 고르게 한다.
 const [odd]=note('참가 학생 명단\n1월 5일 김가별');
 assert.equal(odd.on,false);assert.equal(odd.cal,'me');assert.match(odd.warn,/학생 이름/);
 // 명단에 있던 이름이 다른 줄의 일정에 적혀 있어도 마찬가지다.
 const again=note('참가 학생 명단\n김가별\n박나별\n\n1월 5일 10시 김가별 상담 협의').find(c=>c.title.includes('김가별'));
 assert.equal(again.on,false);assert.equal(again.cal,'me')
});
test('학생 명단: 조·꼬리말·장소가 섞이거나 제목이 없어도 이름이 학교 일정과 보관할 글로 나가지 않는다(WD-113 1번)',()=>{
 const day='1월 8일 10시 안전 회의',due='1월 9일까지 결과를 제출해 주세요.',who=['김가별','박나별','오다별','최라별','검빛별','검푸른빛','검사랑','표누리'];
 const say=c=>[c.title,c.place,c.etc,c.from,c.target,c.src].join(' '),has=t=>who.some(n=>t.includes(n));
 const look=l=>{const text=[day,...l,due].join('\n'),cs=note(text);return {cs,kept:noteKeep(text),on:cs.filter(c=>c.on)}};
 const head='체험학습 참가 학생 명단';
 // 이름 줄이 분명하면 후보에도 나오지 않는다.
 for(const l of [[head,'1월 5일 1조 검빛별, 검푸른빛','1월 6일 2조 검사랑, 표누리'],[head,'1월 5일 A조: 김가별','1월 6일 B조: 박나별'],[head,'1월 5일 2호차 김가별, 박나별 (버스 탑승)'],
  [head,'1월 5일 검빛별 외 1명','1월 6일 표누리 외 1명'],['상담 대상 학생 명단','1월 5일 10시 검빛별 학생','1월 6일 11시 표누리 학생'],[head,'검빛별 1월 5일 검푸른빛'],[head,'1월 5일 김가별 (버스 탑승)','1월 6일 박나별 (개별 이동)'],
  ['[당번 학생]','1월 5일 과학실 김가별, 박나별'],[head,'1조 김가별, 박나별','2조 오다별 외 1명','3조: 최라별 (우유 급식 신청)']]){
  const r=look(l);assert.deepEqual(Array.from(r.cs,c=>c.title),['안전 회의','결과 제출하기'],l.join(' / '));assert.ok(!has(r.kept),r.kept)
 }
 // 이름인지 알 수 없으면 꺼 둔 채로 묻고, 학교 일정으로 두지 않으며, 보관할 글에도 남기지 않는다.
 for(const l of [[head,'1월 5일 검빛별 (버스 탑승)','1월 6일 검푸른빛 (개별 이동)'],[head,'1월 5일 강당 검빛별'],['1월 5일 검빛별, 검푸른빛','1월 6일 검사랑, 표누리'],['1월 5일 김가별, 박나별'],['1월 5일 김가별','1월 6일 박나별'],['1월 5일 김가별'],
  ['체험학습 조 편성','1월 5일 1조 김가별, 박나별'],['1월 5일 과학실 김가별 (6학년)','1월 6일 과학실 박나별 (6학년)'],['1월 5일 10시 김가별 상담']]){
  const r=look(l),odd=r.cs.filter(c=>has(say(c)));assert.ok(odd.length,l.join(' / '));
  for(const c of odd){assert.equal(c.on,false,c.title);assert.equal(c.cal,'me',c.title);assert.match(c.warn,/학생 이름/);assert.equal(c.pv,c.title)}
  assert.ok(r.on.some(c=>c.title==='안전 회의')&&r.cs.some(c=>c.title==='결과 제출하기'),l.join(' / '));assert.ok(!has(r.kept),r.kept)
 }
 // 문장 속에 적은 이름은 일을 남기고 이름만 뺀다.
 for(const [l,want] of [['1월 5일 10시 김가별 학생 상담','학생 상담'],['1월 5일 10시 김가별, 박나별 학생 면담','학생 면담'],['1월 5일 10시 김가별 학부모 상담','학부모 상담']]){
  const r=look([l]);assert.ok(r.on.some(c=>c.title===want),JSON.stringify(Array.from(r.cs,c=>c.title)));assert.ok(!has(r.kept+r.cs.map(say).join(' ')))
 }
 assert.doesNotMatch(JSON.stringify(noteAsks(noteQuiet('김가별 학생 상담 기록을 제출해 주세요.'))),/김가별/);
 // 행사는 명단 아래에 있어도, 여러 가지를 늘어놓아도 그대로 일정이다.
 for(const e of ['방학식','현장답사','가족등반','독서골든벨','공모전','대청소, 방역','신체검사','학부모 상담주간','한마당','문화제','1조 현장답사','알뜰시장','6학년 학부모 상담','배구부 학생 훈련','참가 학생 모임'])for(const l of [[head,'김가별, 박나별'],[]]){
  const c=look([...l,'1월 5일 10시 '+e]).cs.find(c=>c.date==='2027-01-05');assert.ok(c?.on,e+' '+l.length);assert.equal(c.title,e)
 }
 // 교직원 명단 아래의 이름은 지금처럼 읽는다.
 assert.deepEqual(Array.from(note('당직 교사 명단\n1월 5일 가온별\n1월 6일 나래솔'),c=>c.on),[true,true]);
});
test('학생 이름과 행사를 한 줄에 적어도 행사만 남고 이름은 기록 밖으로 나가지 않는다(WD-114 1번)',()=>{
 const who=['김가솔','최두빛','박나별','나은결','남궁가온','김 가 솔','김○솔'],has=t=>who.some(n=>t.includes(n));
 const read=l=>{const text=['1월 8일 10시 안전 회의',...l,'1월 9일까지 결과를 제출해 주세요.'].join('\n'),cs=note(text);
  return {cs,kept:noteKeep(text),asks:JSON.stringify(noteAsks(noteQuiet(text,true))),day5:cs.filter(c=>c.date==='2027-01-05')}};
 const say=c=>[c.title,c.place,c.etc,c.from,c.target,c.src].join(' ');
 // ‘시상’, ‘수상자’, ‘이름표’는 명단의 제목에도 쓰는 말이다. 제목이 있든 없든, 어느 자리에 적었든 이름만 뺀다.
 for(const head of [['체험학습 참가 학생 명단'],['○ 수상자 명단'],[]])for(const [l,want] of [
  ['1월 5일 10시 김가솔, 최두빛 시상식','시상식'],['1월 5일 시상식: 김가솔, 최두빛','시상식'],['1월 5일 10시 시상식(김가솔, 최두빛)','시상식'],['1월 5일\t김가솔, 최두빛\t시상식','시상식'],['1월 5일 10시 김가솔 외 2명 표창 수여','표창 수여'],
  ['1월 5일 10시 김가솔(6-1), 최두빛(5-2) 수상 축하 행사','수상 축하 행사'],['1월 5일 6-1 김가솔, 6-2 최두빛 시상식','시상식'],['1월 5일 김가솔과 최두빛의 시상식','시상식'],['1월 5일 남궁가온, 나은결 시상식','시상식'],['1월 5일 김○솔, 최두빛 시상식','시상식']]){
  const r=read([...head,l]),why=[...head,l].join(' / ');
  assert.ok(r.cs.some(c=>c.title==='안전 회의'&&c.on)&&r.cs.some(c=>c.title==='결과 제출하기'),why);
  assert.ok(!has(r.cs.map(say).join(' ')+r.kept+r.asks),why+' '+JSON.stringify(r.day5.map(say)));
  assert.ok(r.day5.length===1&&r.day5[0].title.includes(want.split(' ').at(-1)),why+' '+JSON.stringify(Array.from(r.cs,c=>c.title)))
 }
 // 이름 하나뿐이라 학생인지 알 수 없으면 꺼 둔 채로 묻고, 보관할 글에서는 뺀다.
 for(const l of ['1월 5일 10시 김가솔 시상식','1월 5일 10시 나은결 표창 수여','1월 5일 김 가 솔 시상식','1월 5일 시상식 최두빛','1월 5일 결석 김가솔']){
  const r=read([l]),c=r.day5[0];assert.ok(c,l);assert.equal(c.on,false,l);assert.equal(c.cal,'me',l);assert.equal(c.pv,c.title,l);assert.match(c.warn,/학생 이름/);assert.ok(!has(r.kept+r.asks),l)
 }
 // 날짜 없이 적은 부탁도 할 일의 제목에 이름을 넣지 않는다.
 for(const l of ['김가솔, 최두빛 표창 추천서를 제출해 주세요.','김가솔 학생 시상 자료를 보내 주세요.','김가솔 군과 최두빛 양 표창 추천서를 제출해 주세요.']){
  const r=read([l]);assert.ok(!has(r.asks+r.kept+r.cs.map(say).join(' ')),l+r.asks)
 }
 // 교직원과 시상 업무는 그대로 읽는다.
 for(const [l,t] of [['1월 5일 10시 시상식(담당 김가솔)','시상식(담당 김가솔)'],['1월 5일 10시 시상식 준비: 김가솔 선생님, 최두빛 선생님','시상식 준비: 김가솔 선생님, 최두빛 선생님'],['1월 5일 10시 독서교육 강사 김가솔','독서교육 강사 김가솔'],['1월 5일 김가솔 교장 이임식','김가솔 교장 이임식'],
  ['1월 5일 10시 독서우수아 시상식','독서우수아 시상식'],['1월 5일 10시 백일장 시상식','백일장 시상식'],['1월 5일 10시 전교생 표창 수여','전교생 표창 수여'],['1월 5일 10시 이름표 배부','이름표 배부'],['1월 5일 10시 합창단, 응원단 시상식','합창단, 응원단 시상식']]){
  const r=read([l]);assert.ok(r.day5.some(c=>c.on&&c.title===t),l+' '+JSON.stringify(Array.from(r.cs,c=>[c.title,c.on])));assert.ok(r.kept.includes(l),l)
 }
 // 표의 담당 칸에 적은 이름은 맡은 선생님이다.
 const duty='일시\t내용\t담당\n1월 5일 10시\t독서 시상식\t김가솔';assert.equal(noteKeep(duty),duty);assert.ok(note(duty).every(c=>c.on))
});
test('낱말과 닮은 흔한 이름도 기록 밖으로 나가지 않는다 (WD-114 1번을 넓게 보며 찾음)',()=>{
 // 모두 지어낸 이름이다. ‘지후·상훈·유리·하늘’처럼 이름째로 낱말과 닮아 이름으로 보지 못하던 것을 본다.
 const given=['지후','시후','상훈','상민','상현','상우','유리','나리','하늘','아름','이든','수아','예원'],names=given.flatMap(g=>['홍','최','문'].map(f=>f+g)).filter(n=>n!=='문상우');
 for(const n of names)for(const t of [`○ 수상 학생 명단\n1월 5일 10시 ${n} 시상식`,`1월 5일 10시 ${n}의 상장 수여식`,`1월 5일 14:00 표창장 전달 대상: ${n}`,`수상 학생 명단\n${n} 수상자 발표 자료를 제출해 주세요.`]){
  // 제목 없이 이름 하나만 적힌 줄은 꺼 둔 채로 묻는다. 켜진 채로 나가는 것만 잘못이다.
  const out=Array.from(note(t)).filter(c=>c.on).map(c=>c.title).concat(JSON.stringify(noteAsks(noteQuiet(t,true))));
  for(const x of out)if(x.includes(n))assert.fail(`${t} → ${x}`);
  assert.ok(!noteKeep(t).includes(n),`보관할 글: ${t}`);
 }
});

test('이름과 닮은 평범한 낱말이 든 일정과 부탁은 예전처럼 그대로 등록한다 (WD-114 1번 수정의 부작용 막기)',()=>{
 for(const w of ['이미지','피아노','대나무','예술가','한여름','정상준비','한옥마을','노래자랑','연석회의','설문결과','안전지도','도서관','우리말','고전문학','전자기기','조별과제','최종결과','장기자랑','공연장','기초학력']){
  const e=Array.from(note(`1월 5일 10시 ${w} 전시회`),c=>[c.title,!!c.on]);
  assert.deepEqual(e,[[`${w} 전시회`,true]],w);
  assert.ok(noteKeep(`${w} 자료를 제출해 주세요.`).includes(w),w);
  assert.ok(Array.from(noteAsks(`${w} 자료를 제출해 주세요.`),a=>a.title).join().includes(w),w);
 }
});

test('‘한옥마을·늦가을’처럼 ‘을’로 끝나는 낱말의 글자를 떼지 않는다 (WD-114를 고치며 찾음)',()=>{
 for(const w of ['한옥마을','민속마을','영어마을','늦가을','벚꽃마을']){
  assert.deepEqual(Array.from(note(`1월 5일 10시 ${w} 체험학습`),c=>c.title),[`${w} 체험학습`]);
  assert.equal(noteAsks(`${w} 체험 신청서를 제출해 주세요.`)[0].title,`${w} 체험 신청서 제출하기`);
 }
 // 토씨는 예전처럼 뗀다.
 assert.equal(note('1월 5일 10시 안전교육을 강당에서 실시합니다.')[0].title.includes('안전교육을'),false);
 assert.equal(noteAsks('참가 신청서를 제출해 주세요.')[0].title,'참가 신청서 제출하기');
});

test('담임 배정: ‘6-1 이름’은 6월 1일 일정이 아니고, 명단은 기록에 남는다(WD-112 12번)',()=>{
 for(const l of [['담임 배정','6-1 가온별','6-2 나래솔'],['2027학년도 담임 배정 안내','1-1 가온별, 1-2 나래솔','6-1 다은결'],['6-1 담임 가온별','6-2 담임 나래솔'],['학급 담임','6 - 1 가온별','6 - 2 나래솔'],
  ['6-1 가온별 선생님','6-2 나래솔 선생님'],['담임 및 전담 배정표','6-1\t가온별','6-2\t나래솔'],['담임 배정','6-1 가온별(부장)','6-2 나래솔(신규)'],['교직원 비상연락망','6-1 담임 가온별 010-0000-0000'],['안녕하세요.','새 학년 담임입니다.','6-1 가온별','6-2 나래솔']]){
  const text=['1월 8일 10시 안전 회의',...l].join('\n');
  assert.deepEqual(Array.from(note(text),c=>[c.date,c.title]),[['2027-01-08','안전 회의']],l.join(' / '));assert.equal(noteKeep(text),text)
 }
 // 진짜 날짜는 그대로 읽는다.
 assert.deepEqual(Array.from(note('6-1 10시 개교기념 행사\n6/2 15:00 학년 협의회'),c=>c.date),['2027-06-01','2027-06-02'])
});
test('두 부탁 사이에 적힌 조건은 단위와 적은 차례를 보고 맞는 부탁에 붙인다(WD-112 11번)',()=>{
 const asks=t=>Array.from(noteAsks(noteQuiet(t)),a=>[a.title,Array.from(a.more)]),A='독서우수아 추천 부탁드립니다.',B='사진을 제출해 주세요.',a='학급당 3명입니다.',b='학급당 2장입니다.';
 const want=[['독서우수아 추천',[a]],['사진 제출하기',[b]]];
 for(const l of [[a,A,b,B],[A,a,B,b],[a,A,'',b,B],[A+' '+a,b,B]])assert.deepEqual(asks(l.join('\n')),want,l.join(' / '));
 // 단위로 가릴 수 없으면 적은 차례를 따른다.
 assert.deepEqual(asks('신청자만 가능합니다.\n도서 신청 부탁드립니다.\n담임 확인이 필수입니다.\n결과를 제출해 주세요.'),[['도서 신청',['신청자만 가능합니다.']],['결과 제출하기',['담임 확인이 필수입니다.']]]);
 assert.deepEqual(asks([A,a,'이전 수상자는 제외합니다.',B].join('\n')),[['독서우수아 추천',[a,'이전 수상자는 제외합니다.']],['사진 제출하기',[]]]);
 assert.deepEqual(asks([a,A,b,B,'1인 1회만 가능합니다.','설문에 응답해 주세요.'].join('\n')),[...want,['설문에 응답하기',['1인 1회만 가능합니다.']]]);
 // 주차나 식사처럼 부탁과 상관없는 제한은 조건이 아니다. 부탁한 일이 바로 그것이면 조건이다.
 assert.deepEqual(asks(A+'\n주차는 2시간까지 가능합니다.\n감사합니다.'),[['독서우수아 추천',[]]]);
 assert.deepEqual(asks('참가 신청서를 제출해 주세요.\n점심 식사는 12개까지 제공 가능합니다.\n학급당 1부입니다.'),[['참가 신청서 제출하기',['학급당 1부입니다.']]]);
 assert.deepEqual(asks('주차권 신청해 주세요.\n주차는 1인 1대까지 가능합니다.'),[['주차권 신청하기',['주차는 1인 1대까지 가능합니다.']]]);
 // 날짜가 있는 부탁도 같다.
 const due=Array.from(note([a,'1월 5일까지 독서우수아를 추천해 주세요.',b,'1월 6일까지 사진을 제출해 주세요.'].join('\n')),c=>[c.date,c.etc]);
 assert.deepEqual(due,[['2027-01-05',a],['2027-01-06',b]])
});
test('시키는 말이 같아도 내는 물건이 다르면 할 일을 따로 두고, 같은 일을 거듭 부탁한 문장은 하나로 둔다(WD-113 6번)',()=>{
 const asks=(...l)=>Array.from(noteAsks(noteQuiet(l.join('\n'))),a=>[a.title,Array.from(a.more)]),only=(...l)=>asks(...l).map(a=>a[0]);
 const A='독서우수아 추천 부탁드립니다.',B='사진을 제출해 주세요.',C='계획서를 제출해 주세요.',a='학급당 3명입니다.',b='학급당 2장입니다.',c='학급당 1부입니다.';
 const want=[['독서우수아 추천',[a]],['사진 제출하기',[b]],['계획서 제출하기',[c]]];
 // 조건을 앞에, 뒤에, 모두 앞에, 모두 뒤에, 빈 줄로 떼어 적어도 셋 다 제 조건을 갖는다.
 for(const l of [[a,A,b,B,c,C],[A,a,B,b,C,c],[a,b,c,A,B,C],[A,B,C,a,b,c],[A,B,C,'',a,b,c]])assert.deepEqual(asks(...l),want,l.join(' / '));
 // 단위의 차례가 부탁의 차례와 달라도 물건에 맞춘다.
 assert.deepEqual(asks(A,B,C,c,a,b),want);
 for(const [l,n] of [
  [['동의서를 제출해 주세요. 신청서를 제출해 주세요. 통장 사본을 제출해 주세요.'],['동의서 제출하기','신청서 제출하기','통장 사본 제출하기']],
  [['학부모 만족도 설문에 응답해 주세요.','교직원 만족도 설문에 응답해 주세요.'],['학부모 만족도 설문에 응답하기','교직원 만족도 설문에 응답하기']],
  [['1학기 결과표를 제출해 주세요.','2학기 결과표를 제출해 주세요.'],['1학기 결과표 제출하기','2학기 결과표 제출하기']],
  [['교육과정 운영 계획을 제출해 주세요.','교육과정 평가 계획을 제출해 주세요.'],['교육과정 운영 계획 제출하기','교육과정 평가 계획 제출하기']],
  [['동의서 교무실로 제출 부탁드립니다.','신청서 행정실로 제출 부탁드립니다.'],['동의서 교무실로 제출','신청서 행정실로 제출']],
  [['희망 도서를 신청해 주세요.','학습 준비물을 신청해 주세요.'],['희망 도서 신청하기','학습 준비물 신청하기']],
  [['회의록 작성 부탁드립니다.','결과 보고서 작성 부탁드립니다.'],['회의록 작성','결과 보고서 작성']],
  [['자료를 제출해 주세요.','사진을 제출해 주세요.'],['자료 제출하기','사진 제출하기']],
 ])assert.deepEqual(only(...l),n,l.join(' / '));
 // 앞의 것을 다시 말하거나 방법과 기한만 더한 문장은 새 할 일이 아니다.
 for(const l of [[B,'사진은 가로로 찍어 제출해 주세요.'],[B,'교무실로 제출해 주세요.'],[B,'전시회 사진 2장을 메일로 제출해 주세요.'],[B,'기한 내 제출 부탁드립니다.'],[B,'1월 5일까지 제출해 주세요.'],[B,'자료를 제출해 주세요.'],
  ['성과분석을 입력해 주세요.','교무업무 시트에 입력해 주세요.'],['설문에 응답해 주세요.','만족도 설문에 응답해 주세요.'],['물품을 신청해 주세요.','5만 원 이내로 신청해 주세요.'],['신청서와 동의서를 제출해 주세요.','동의서는 원본으로 제출해 주세요.'],
  ['이수증을 제출해 주세요.','연수 이수증은 나이스로 제출해 주세요.']]){const r=asks(...l);assert.deepEqual([r.length,r[0][1]],[1,[l[1]]],l.join(' / '))}
 // 조건이 어느 쪽 것인지 낱말이 말해 준다.
 assert.deepEqual(asks(A,'이전 수상자는 제외합니다.',B,'흑백 사진은 제외합니다.'),[['독서우수아 추천',['이전 수상자는 제외합니다.']],['사진 제출하기',['흑백 사진은 제외합니다.']]]);
 assert.deepEqual(asks('전시회 작품을 제출해 주세요.',a,A,b,B),[['전시회 작품 제출하기',[]],['독서우수아 추천',[a]],['사진 제출하기',[b]]]);
});

test('할 일 이름에서 ‘해당되는 분’의 글자를 떼지 않는다 (WD-113 6번을 고치며 찾음)',()=>{
 const name=s=>noteAsks(s).map(a=>a.title);
 for(const [s,want] of [['해당되는 분은 주차 신청서를 제출해 주세요.','해당되는 분은'],['해당하는 분은 사물함 신청서를 제출해 주세요.','해당하는 분은'],['해당되시는 선생님은 주차 신청서를 제출해 주세요.','해당되시는 선생님'],
  ['희망하는 학년은 물품 목록을 보내 주세요.','희망하는 학년은'],['자료가 남아있는 학급은 목록을 보내 주세요.','남아있는 학급은']]){const t=name(s);assert.equal(t.length,1,s);assert.ok(t[0].includes(want),t[0])}
 // 번호를 붙인 일정의 제목에 줄 번호가 남지 않는다.
 assert.deepEqual(Array.from(note('1. 2027. 4. 23. 14:00 교육과정 협의회\n2) 4월 27일 15:00 안전 협의회'),c=>[c.date,c.title]),[['2027-04-23','교육과정 협의회'],['2027-04-27','안전 협의회']]);
 // 토씨 ‘는·은’은 예전처럼 뗀다.
 assert.equal(name('주차신청서는 행정실로 제출해 주세요.')[0],'주차신청서 행정실로 제출하기');
});

test('담임 배정 아래의 ‘6-1 운동회’는 말없이 빼지도, 저절로 넣지도 않고 묻는다 (WD-113 의심 항목)',()=>{
 const room='담임 배정\n6-1 김가별\n6-2 이나별\n\n',got=s=>Array.from(note(s),c=>[c.date,c.title,!!c.on]);
 for(const [line,want] of [['6-1 운동회',['2027-06-01','운동회',false]],['5-3 전교생 체육대회',['2027-05-03','전교생 체육대회',false]],['4-9 학부모 공개 수업',['2027-04-09','학부모 공개 수업',false]]]){
  const c=note(room+line);assert.deepEqual(got(room+line),[want],line);assert.match(c[0].warn,/날짜인지 반 번호인지/);
 }
 // 날짜가 분명하거나 배정 내용이 분명하면 묻지 않는다.
 assert.deepEqual(got(room+'6월 1일 운동회').map(x=>[x[0],x[2]]),[['2027-06-01',true]]);assert.deepEqual(got(room+'6-1 10시 학년 협의회'),[['2027-06-01','학년 협의회',true]]);assert.deepEqual(got('6-1 운동회'),[['2027-06-01','운동회',true]]);
 for(const line of ['6-3 체육','6-3 정다별','6-3 본관 2층','6-3 정다별 체육대회','6-3 담임 연수','6-3 25명'])assert.deepEqual(got(room+line),[],line);
});

test('제목 없이 이름만 줄마다 적은 것도 쪽지 기록 밖으로 나가지 않고, 준비물 같은 낱말 목록은 그대로 둔다 (WD-113)',()=>{
 const wrap=a=>'안내드립니다.\n1월 5일 10시 학년 협의회\n\n'+a.join('\n')+'\n\n결과는 1월 8일까지 제출해 주세요.';
 for(const a of [['김가별','이나별','박다별'],['1. 김별','2. 박노란빛','3. 오별','4. 최노란빛'],['김가별','이나별'],['김가별','소라별','인다별','박나별','정하별']]){
  const kept=noteKeep(wrap(a));
  for(const n of a)assert.ok(!kept.includes(n.replace(/^\d\. /,'')),n);
  assert.match(kept,/학생 이름 명단은 여기에 넣지 않았어요/);assert.match(kept,/학년 협의회/);assert.match(kept,/1월 8일까지 제출/);
  assert.deepEqual(Array.from(note(wrap(a)),c=>c.date),['2027-01-05','2027-01-08']);
 }
 for(const a of [['김밥','음료수','모자','우산'],['여벌옷','주머니','장갑','손수건'],['주사위','지우개','연필'],['소방관','경찰관','변호사','기자'],['주의사항','유의사항','전달사항'],['장미반','고래반','하늘반']])
  assert.equal(noteKeep(wrap(a)),wrap(a),a.join());
});
