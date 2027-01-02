'use strict';
// 한 번 넣으면 이어지기: 쓴 돈을 말로 적은 글과, 사람마다 맡은 일이 적힌 쪽지를 읽는 규칙. 모두 가상 자료입니다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../app/index.html'),'utf8');
const section=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)};
const NAMES=['work|문화·체험 지원','work|학습 지원','work|독서교육','cls|학급운영비'];
function load({names=NAMES,ui={},spends=[],rows=[],email='',today=new Date(2027,0,6)}={}){
 return vm.runInNewContext([section('function spendWon(','function parseSpend('),section('function nameHits(','function whoIn('),section('// ONEINPUT-START','// ONEINPUT-END'),
  '({spendSay,spendLike,noteRoles,myName,mailOf,mateHold})'].join('\n'),
  {TODAY:today,S:{ui,spends},spNames:()=>names,spKey:t=>String(t||'').replace(/\s/g,''),loginContext:{email},
   pd:t=>new Date(t+'T00:00'),md:d=>(d.getMonth()+1)+'월 '+d.getDate()+'일',addD:(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x},
   ymd:d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),
   findSheet:()=>rows.length?{rows}:undefined});
}
const flat=L=>Array.from(L,x=>[x.title,x.amt,x.date,x.biz.split('|')[1]||'',x.doubt.length?'확인':''].join('/'));
test('쓴 돈을 말로 적으면 건명·금액·날짜·사업으로 나눈다',()=>{
 const say=load().spendSay;
 for(const [text,want] of [
  ['학습 지원에서 색종이 12,000원 샀어','색종이/12000/2027-01-06/학습 지원/'],
  ['어제 독서교육 예산으로 그림책 3만 5천원 썼어요','그림책/35000/2027-01-05/독서교육/'],
  ['학급운영비로 간식 2만원 결제했어','간식/20000/2027-01-06/학급운영비/'],
  ['학급비로 풍선 5천원 샀음','풍선/5000/2027-01-06/학급운영비/'],
  ['1월 4일 체험 버스비 250,000원 지출했습니다','체험 버스비/250000/2027-01-04/문화·체험 지원/'],
  ['35,000원으로 독서교육 책갈피 샀어','책갈피/35000/2027-01-06/독서교육/'],
  ['12/28 학습 지원 풀 4,500원 샀어','풀/4500/2026-12-28/학습 지원/'],
  ['월요일에 학습 지원 가위 8000원 샀어','가위/8000/2027-01-04/학습 지원/'],
  // 사업을 알 수 없으면 비워 두고 묻는다.
  ['문구점에서 색연필 9,900원 샀어','문구점 색연필/9900/2027-01-06//'],
 ])assert.deepEqual(flat(say(text)),[want],text);
 assert.deepEqual(flat(say('학습 지원 색종이 12,000원, 독서교육 책갈피 3만원 샀어')),['색종이/12000/2027-01-06/학습 지원/','책갈피/30000/2027-01-06/독서교육/']);
});
test('쓴 돈이 분명하지 않으면 알아서 넣지 않는다',()=>{
 const say=load().spendSay;
 for(const text of ['학습 지원 색종이 3,000원짜리 5개 샀어','학습 지원 색종이 12,000원 환불했어','학습 지원 색종이 12,000원 사야 해','지난주에 학습 지원 색종이 12,000원 샀어','1월 20일 학습 지원 색종이 12,000원 샀어','12,000원 썼어','2월 30일 학습 지원 색종이 12,000원 샀어'])
  assert.ok(say(text).every(x=>x.doubt.length)&&say(text).length,text+' '+flat(say(text)));
 const [x]=say('학습 지원 색종이 3,000원짜리 5개 샀어');assert.equal(x.amt,0);assert.deepEqual(Array.from(x.choices),[15000,3000]);
 assert.equal(say('색종이 샀어').length,0);
});
test('한 번 고른 사업과 전에 넣은 내역으로 분류한다',()=>{
 assert.equal(load({ui:{spWords:{'색연필':'work|학습 지원'}}}).spendSay('색연필 9,900원 샀어')[0].biz,'work|학습 지원');
 assert.equal(load({spends:[{kind:'cls',biz:'학급운영비',title:'간식'}]}).spendSay('간식 9,900원 샀어')[0].biz,'cls|학급운영비');
 assert.equal(load({ui:{spWords:{'색연필':'work|없앤 사업'}}}).spendSay('색연필 9,900원 샀어')[0].biz,'');
 assert.equal(load({names:['work|교구']}).spendSay('색연필 9,900원 샀어')[0].biz,'work|교구');
});
test('쪽지 칸에서는 내가 쓴 돈만 예산으로 보낸다',()=>{
 const {spendLike}=load();
 for(const t of ['색종이 12,000원 샀어','어제 버스비 3만원 결제했어요'])assert.ok(spendLike(t),t);
 for(const t of ['연수비 30,000원 1월 8일까지 제출해 주세요','체험비 12,000원 냈는지 확인 부탁드려요','색종이 샀어','참가비 5,000원 안내를 보냈습니다','얼마 썼어? 3만원?'])assert.ok(!spendLike(t),t);
});
test('사람마다 맡은 일이 적힌 쪽지를 나눈다',()=>{
 const {noteRoles}=load(),N=['가온별','나래솔','다은결','나'];
 const read=t=>Array.from(noteRoles(t,N),x=>x.who+':'+x.text);
 assert.deepEqual(read('1월 8일까지 준비해 주세요. 가온별 선생님은 명단 정리, 나래솔 선생님은 음향 점검 부탁드립니다.'),['가온별:명단 정리','나래솔:음향 점검']);
 assert.deepEqual(read('- 사회: 가온별\n- 음향·영상: 나래솔, 다은결 선생님'),['가온별:사회','나래솔:음향·영상','다은결:음향·영상']);
 assert.deepEqual(read('가온별: 안내장 만들기\n나래솔: 좌석 배치'),['가온별:안내장 만들기','나래솔:좌석 배치']);
 // 맡은 일이 아닌 말은 일로 만들지 않는다.
 for(const t of ['가온별 선생님은 출장입니다.','보낸 사람: 가온별','가온별 선생님이 요청하신 자료입니다.','받는 사람: 가온별, 나래솔'])assert.deepEqual(read(t),[],t);
});
test('확인 대기와 같은 사람의 다른 이름도 받는 계정과 내 이름에서 함께 보류한다',()=>{
 const b='b@school.example',c='c@school.example';
 const rows=[['이름','이메일'],['다은결',c]];
 const ui={mates:{다은결:b,다은샘:b},mateBase:{다은결:null,다은샘:''},mateSame:{다은샘:{m:b,with:['다은결']}}};
 const q=load({rows,ui,email:b});
 for(const m of [c,'']){
  rows[1][1]=m;
  assert.match(q.mateHold('다은샘'),/다은결/);assert.equal(q.myName(),'');
  ui.sheetFolders={self:'다은결'};assert.equal(q.myName(),'');delete ui.sheetFolders;
 }
 ui.mateBase.다은결='';
 assert.equal(q.mateHold('다은샘'),'');assert.equal(q.myName(),'다은결');
 ui.sheetFolders={self:'다은결'};
 assert.equal(load({rows,ui,email:c}).myName(),'');
});
test('내 이름은 계정으로 찾고, 같은 이름이 둘이면 정하지 않는다',()=>{
 const rows=[['이름','담당 업무','이메일'],['가온별','정보','a@school.example'],['나래솔','방송','b@school.example'],['다은결','교무',''],['다은결','연구','']];
 assert.equal(load({rows,email:'A@school.example'}).myName(),'가온별');
 assert.equal(load({rows,ui:{sheetFolders:{self:'다은결'}},email:'c@school.example'}).myName(),'');
 assert.equal(load({rows,ui:{mates:{'라온빛':'d@school.example'}},email:'d@school.example'}).myName(),'라온빛');
 assert.equal(load({rows,ui:{mates:{'다은결':'x@school.example'}}}).mailOf('다은결'),'');
 assert.equal(load({rows}).mailOf('나 래솔'),'b@school.example');
});
test('사지 않은 것, 한 개 값, 걷는 돈은 알아서 예산에 넣지 않는다',()=>{
 const {spendSay,spendLike}=load(),one=load({names:['work|현장학습']}).spendSay;
 for(const t of ['학습 지원에서 색종이 12,000원 안 샀어','학습 지원에서 색종이 12,000원 못 샀어','학습 지원 색종이 12,000원 사지 않았어','학습 지원 색종이 12,000원 결제 안 했어']){
  assert.ok(!spendLike(t),t);assert.ok(spendSay(t)[0].doubt.length,t)
 }
 for(const t of ['학습 지원 색종이 3,000원 5개 샀어','학습 지원 색종이 3,000원 x 5 샀어','학습 지원 3,000원 공책 5권 샀어']){
  const [x]=spendSay(t);assert.equal(x.amt,0,t);assert.deepEqual(Array.from(x.choices),[15000,3000],t)
 }
 assert.equal(spendSay('학습 지원 색종이 3,000원에 5개 샀어')[0].amt,3000);
 assert.equal(spendSay('학습 지원 3,000원짜리 공책 5권 샀어')[0].title,'공책 5권');
 // 사업이 하나뿐이면 사업이 저절로 정해지므로, 걷거나 내 달라는 글은 여기서 막아야 한다.
 for(const t of ['체험학습비 10,000원을 금요일까지 걷어 주세요','버스비 10,000원 수합','버스비 10,000원 28일까지'])assert.ok(one(t)[0].doubt.length,t);
 for(const t of ['안내장 인쇄 12,000원 썼어','버스비 12,000원'])assert.equal(one(t)[0].doubt.length,0,t);
});
test('사업 이름의 한 낱말이 물건 이름 속에 든 것은 그 사업으로 보지 않는다',()=>{
 const {spendSay}=load();
 for(const t of ['학습지 15,000원 샀어','문화상품권 10,000원 샀어'])assert.equal(spendSay(t)[0].biz,'',t);
 for(const t of ['체험 버스비 250,000원 썼어','문화비로 포스터 9,000원 샀어'])assert.equal(spendSay(t)[0].biz,'work|문화·체험 지원',t);
 const two=load({names:['work|독서','work|교구']}).spendSay;
 assert.deepEqual(flat(two('독서대 9,000원 샀어')),['독서대/9000/2027-01-06//']);
 assert.deepEqual(flat(two('독서 예산으로 책갈피 9,000원 샀어')),['책갈피/9000/2027-01-06/독서/']);
});
test('며칠 전, 이번 달 며칠, 지난달 며칠에 쓴 돈을 오늘로 넣지 않는다',()=>{
 const {spendSay,spendLike}=load();
 for(const [t,want] of [['3일에 학습 지원 책 30,000원 샀어','책/30000/2027-01-03/학습 지원/'],['3일 전에 학습 지원 책 30,000원 샀어','책/30000/2027-01-03/학습 지원/'],
  ['지난달 28일에 학습 지원 책 30,000원 결제','책/30000/2026-12-28/학습 지원/'],['28일에 학습 지원 책 30,000원 샀어','책/30000//학습 지원/확인'],['지난달 32일에 학습 지원 책 30,000원 샀어','책/30000//학습 지원/확인']])
  assert.deepEqual(flat(spendSay(t)),[want],t);
 assert.ok(spendLike('지난달 28일에 책 30,000원 결제'));
});
test('두 글자 이름은 다른 사람 이름의 한 부분에서 찾지 않는다',()=>{
 const {noteRoles}=load(),N=['김별','김별빛'],read=t=>Array.from(noteRoles(t,N),x=>x.who+':'+x.text);
 assert.deepEqual(read('- 사회: 김별빛'),['김별빛:사회']);
 assert.deepEqual(read('- 사회: 김별, 김별빛 선생님'),['김별빛:사회','김별:사회']);
 assert.deepEqual(read('- 사회: 김별하'),[]);
 const whoIn=vm.runInNewContext(section('function gradeOwner(','// 없는 날짜는')+';whoIn',{staff:()=>[...N,'가온별'].map(n=>({n,role:''}))});
 for(const [t,want] of [['김별빛',['김별빛']],['김별',['김별']],['김별 선생님, 김별빛',['김별','김별빛']],['김별교사',['김별']],['김별하',[]],['가온별교사',['가온별']]])assert.deepEqual(Array.from(whoIn(t)),want,t);
});
test('업무분장표에 없는 두 글자·네 글자 이름도 알리고, 이름이 아닌 말은 알리지 않는다',()=>{
 const f=vm.runInNewContext([section('const ROSTERSKIP=','function rosterRows('),"const nameKey=s=>String(s||'').replace(/\\s+/g,'');const staffNames=()=>['가온별'];",section('const NOTNAME2=','function planAuto('),'planStrangers'].join('\n'),{});
 const rows=who=>[['역할','담당자','세부 내용'],...who.map(w=>['가',w,'나'])];
 assert.deepEqual(Array.from(f(rows(['김철','남궁별빛','박가상','가온별']))),['김철','남궁별빛','박가상']);
 assert.deepEqual(Array.from(f(rows(['독고별빛','사공나래','안전교육','현장체험','기초학력','서류제출','유관부서','인원','배부','전달','문서','오전','정리']))),['독고별빛','사공나래']);
 assert.deepEqual(Array.from(f(rows(['전원','강사','공동, 위원','연구부장','전담교사','교무부','안내','정보','전 교직원','조장']))),[]);
});
test('‘안 쓰레기통’은 산 물건이고, 미결제·보류·살 계획은 쓴 돈이 아니다',()=>{
 const {spendSay,spendLike}=load();
 for(const t of ['학습 지원에서 교실 안 쓰레기통 9,000원 샀어','학습 지원에서 교실 안 사물함 12,000원 샀어','학습 지원에서 교실 안 사용 매트 15,000원 샀어','학습 지원 안내장 인쇄 12,000원 썼어']){
  assert.ok(spendLike(t),t);assert.deepEqual(Array.from(spendSay(t)[0].doubt),[],t)
 }
 for(const t of ['미결제','미지출','구매 보류','결제 대기','살 계획','사려고 해','안 사 왔어','못 쓰고 남겼어','결제 못 함','안 사용했어']){
  const x='학습 지원에서 색종이 12,000원 '+t;assert.ok(!spendLike(x),x);assert.ok(spendSay(x)[0].doubt.length,x)
 }
});
test('이틀 전·사흘 전은 그 날짜로, 어림한 때는 묻고, 사업 이름을 떼다 건명을 자르지 않는다',()=>{
 const {spendSay}=load();
 for(const [t,want] of [['이틀 전에 학습 지원 책 30,000원 샀어','책/30000/2027-01-04/학습 지원/'],['열흘 전 학습 지원 책 30,000원 샀어','책/30000/2026-12-27/학습 지원/'],
  ['일주일 전에 학습 지원 책 30,000원 샀어','책/30000//학습 지원/확인'],['2주 전에 학습 지원 책 30,000원 샀어','책/30000//학습 지원/확인'],
  ['학습 지원비로 책 12,000원 샀어','책/12000/2027-01-06/학습 지원/'],['학습 지원 에어컨 필터 12,000원 샀어','에어컨 필터/12000/2027-01-06/학습 지원/']])
  assert.deepEqual(flat(spendSay(t)),[want],t);
 assert.deepEqual(Array.from(spendSay('학습 지원 3,000원 5봉지 샀어')[0].choices),[15000,3000]);
 // 산 개수를 먼저 적은 값은 합친 값이다.
 assert.equal(spendSay('학습 지원 공책 5권 3,000원 샀어')[0].amt,3000);
 const two=load({names:['work|독서','work|교구']}).spendSay;
 assert.deepEqual(flat(two('독서비로 책 12,000원 샀어')),['책/12000/2027-01-06/독서/']);
 assert.deepEqual(flat(two('독서용 스탠드 12,000원 샀어')),['독서용 스탠드/12000/2027-01-06//']);
});
test('두 글자 이름 뒤의 조사를 알아보되, 세 글자 이름일 수 있으면 정하지 않는다',()=>{
 const {noteRoles}=load(),N=['김별','김별빛','가온별','박나'];
 assert.deepEqual(Array.from(noteRoles('- 배부: 김별과 가온별',N),x=>x.who).sort(),['가온별','김별']);
 assert.deepEqual(Array.from(noteRoles('- 배부: 김별하와 가온별',N)),[]);
 const whoIn=vm.runInNewContext(section('function gradeOwner(','// 없는 날짜는')+';whoIn',{staff:()=>N.map(n=>({n,role:''}))});
 for(const [t,want] of [['김별과 가온별',['김별','가온별']],['김별은 자료 정리',['김별']],['김별이 담당',['김별']],['김별에게 전달',['김별']],['박나와 김별',['김별','박나']],['박나가 담당',['박나']],
  // 조사 뒤에 숫자나 영문이 이어져도 그 사람의 일이다. 학년·반만 적힌 명단은 세 글자 이름일 수 있어 정하지 않는다.
  ['박나는 1학년 인솔',['박나']],['김별은 A4 인쇄',['김별']],['김별은 10시까지 인쇄',['김별']],['박나는 1학년 2반',[]],['박나는 3-1 담임',[]],['박나는 1반',[]],
  ['김별은',[]],['김별이',[]],['김별은 선생님',[]],['김별은 가온별',['가온별']],['김별가 담당',[]],['김별이나',[]]])assert.deepEqual(Array.from(whoIn(t)),want,t);
});
test('금액 뒤에 적은 날도 쓴 날로 읽고, 쓸 날이거나 어느 것의 날인지 모르면 묻는다',()=>{
 const {spendSay}=load(),a='학습 지원 ';
 for(const [t,...want] of [
  ['색종이 12,000원 어제 샀어','색종이/12000/2027-01-05/학습 지원/'],['색종이 12,000원 1/4 결제했어','색종이/12000/2027-01-04/학습 지원/'],['색종이 12,000원 3일 전에 샀어','색종이/12000/2027-01-03/학습 지원/'],
  ['색종이 12,000원(12/28)','색종이/12000/2026-12-28/학습 지원/'],['색종이 12,000원 월요일에 샀어','색종이/12000/2027-01-04/학습 지원/'],['색종이 12,000원 어제 법인카드로 결제했어','색종이/12000/2027-01-05/학습 지원/'],
  ['색종이 12,000원 지난주에 샀어','색종이/12000//학습 지원/확인'],['꽃 35,000원 12월 30일 행사 때 쓸 것 샀어','꽃/35000//학습 지원/확인'],['색종이 12,000원 내일 쓸 거 샀어','색종이/12000/2027-01-06/학습 지원/'],
  ['버스 350,000원 1일 대여료 결제했어','버스/350000/2027-01-06/학습 지원/'],
  ['풀 3,000원 어제, 학습 지원 가위 5,000원 오늘 샀어','풀/3000/2027-01-05/학습 지원/','가위/5000/2027-01-06/학습 지원/'],
  ['풀 3,000원, 학습 지원 가위 5,000원 어제 샀어','풀/3000/2027-01-05/학습 지원/','가위/5000/2027-01-05/학습 지원/'],
  ['풀 3,000원, 어제 학습 지원 가위 5,000원 샀어','풀/3000//학습 지원/확인','가위/5000/2027-01-05/학습 지원/'],
 ])assert.deepEqual(flat(spendSay(a+t)),want,t);
 assert.deepEqual(flat(spendSay('1월 4일\n학습 지원 풀 3,000원 샀어\n학습 지원 자 2,000원 샀어')),['풀/3000/2027-01-04/학습 지원/','자/2000/2027-01-04/학습 지원/']);
});
test('견적·품의·주문만 적힌 돈은 묻고, 띄어 쓴 ‘결제 완료’와 이체·납부는 쓴 돈으로 본다',()=>{
 const {spendSay,spendLike}=load();
 for(const w of ['견적 받음','견적 냈어','품의함','주문함','발주함','결제 전','결제가 안 됐어','결제했는지 확인','결제 완료 예정']){
  const x='학습 지원 교구 50,000원 '+w;assert.ok(!spendLike(x),x);assert.ok(spendSay(x)[0].doubt.length,x)
 }
 for(const w of ['결제 완료','구매 완료','결제 했어','결제하였습니다','계좌이체했어','송금함','납부 완료','지불했어','카드로 긁었어','사용함','삼','씀','주문해서 샀어']){
  const x='학습 지원 교구 50,000원 '+w;assert.ok(spendLike(x),x);assert.deepEqual(flat(spendSay(x)),['교구/50000/2027-01-06/학습 지원/'],x)
 }
 for(const x of ['학습 지원 견적서 인쇄 5,000원','학습 지원 견적서 인쇄 5,000원 샀어'])assert.deepEqual(flat(spendSay(x)),['견적서 인쇄/5000/2027-01-06/학습 지원/'],x);
 assert.deepEqual(flat(spendSay('12,000원 학습 지원 색종이 계좌이체했어')),['색종이/12000/2027-01-06/학습 지원/']);
});
test('한 줄에 적은 여러 물건과 금액 뒤에 적은 사업이 다른 사업으로 들어가지 않는다',()=>{
 const {spendSay}=load({spends:[{kind:'work',biz:'독서교육',title:'가위'}]});
 assert.deepEqual(flat(spendSay('학습 지원에서 풀 1만 5천원, 가위 8천원 샀어')),['풀/15000/2027-01-06/학습 지원/','가위/8000/2027-01-06/학습 지원/']);
 // ‘에서’가 없으면 둘째 물건의 사업은 짐작하지 않는다.
 assert.deepEqual(flat(spendSay('학습 지원 풀 3,000원, 가위 5,000원 샀어')),['풀/3000/2027-01-06/학습 지원/','가위/5000/2027-01-06//']);
 assert.deepEqual(flat(spendSay('가위 5,000원 어제 학습 지원에서 샀어')),['가위/5000/2027-01-05/학습 지원/']);
 assert.deepEqual(flat(spendSay('가위 5,000원 샀어')),['가위/5000/2027-01-06/독서교육/']);
});
test('‘결제 완료’ 뒤에 메모나 날짜가 붙어도 쓴 돈으로 읽고, 건명에 그 말을 남기지 않는다',()=>{
 const {spendSay,spendLike}=load();
 for(const [w,day] of [['결제 완료 (법인카드)','06'],['결제 완료, 어제','05'],['결제 완료함 (영수증 보관)','06'],['송금 완료 · 카드','06'],['결제함(법인카드)','06']]){
  const x='학습 지원 색종이 12,000원 '+w;assert.ok(spendLike(x),x);assert.deepEqual(flat(spendSay(x)),['색종이/12000/2027-01-'+day+'/학습 지원/'],x)
 }
 for(const w of ['결제 완료(예정)','결제 완료 (확인 필요)','결제 완료, 아직 아님','결제 완료 여부','납부 완료 (안 됨)'])assert.ok(!spendLike('학습 지원 색종이 12,000원 '+w),w);
 assert.deepEqual(flat(spendSay('학습 지원에서 풀 3,000원 결제 완료, 가위 5,000원 결제 완료')),['풀/3000/2027-01-06/학습 지원/','가위/5000/2027-01-06/학습 지원/']);
 assert.deepEqual(flat(spendSay('학습 지원에서 풀 3,000원 결제함 (법인카드), 가위 5,000원 결제함')),['풀/3000/2027-01-06/학습 지원/','가위/5000/2027-01-06/학습 지원/']);
 // 물건 이름이 비슷한 말로 시작해도 지우지 않는다.
 assert.deepEqual(flat(spendSay('학습 지원에서 풀 3,000원, 사용함지 5,000원 샀어'))[1].split('/')[0],'사용함지');
});
test('두 글자 이름은 ‘1-2반 담임’ 앞에서 정하지 않는다',()=>{
 const nameHits=vm.runInNewContext(section('function nameHits(','function whoIn(')+';nameHits');
 const read=t=>Array.from(nameHits(t,['박나']));
 for(const t of ['박나는 1-2반 담임','박나는 1 - 2 반 담임','박나는 1-2반','박나는 3-1 담임'])assert.deepEqual(read(t),[],t);
 for(const t of ['박나는 1-2반 인솔','박나는 1학년 인솔'])assert.deepEqual(read(t),['박나'],t);
});
test('고친 제목은 처음 제목의 연도·월을 덜어 낸 것까지 배우고, 새로 적은 숫자는 배우지 않는다',()=>{
 const learn=(first,title)=>{const S={events:[]},x=vm.runInNewContext([section('const wasKey=','function useFix('),'({pastFix,wasKey})'].join('\n'),{S,dateModel:()=>({enabled:true}),roughTitle:()=>false});
  S.events.push({id:'1',title,kind:'일정',was:{t:x.wasKey(first),k:'일정'}});return x.pastFix(first,'일정')?.title};
 assert.equal(learn('2026학년도 학교폭력 설문 제출','학폭 실태조사'),'학폭 실태조사');
 assert.equal(learn('3월 교직원 회의 참석','교직원 회의'),'교직원 회의');
 assert.equal(learn('2026학년도 1차 학교폭력 설문','1차 학폭 조사'),'1차 학폭 조사');
 for(const [a,b] of [['학교폭력 설문 제출','2차 학폭 조사'],['1차 학교폭력 설문','2차 학폭 조사'],['1차 학교폭력 설문','1차 1반 학폭 조사']])assert.equal(learn(a,b),undefined,b);
});
test('해를 적지 않아 반년 넘게 지난 날로 읽힌 지출은 한 번 묻고, 두 번째 물건은 앞 사업을 먼저 보여 준다',()=>{
 const {spendSay}=load({today:new Date(2026,11,25)});
 const [old]=spendSay('1/5 학습 지원 보드마카 8,800원 샀어');assert.equal(old.date,'2026-01-05');assert.match(old.doubt.join(),/2026년 1월 5일에 쓴 돈이 맞는지/);
 for(const t of ['12/20 학습 지원 보드마카 8,800원 샀어','2026년 1월 5일 학습 지원 보드마카 8,800원 샀어'])assert.deepEqual(Array.from(spendSay(t)[0].doubt),[],t);
 const two=spendSay('학습 지원 풀 3,000원, 가위 5,000원 샀어')[1];assert.equal(two.biz,'');assert.equal(two.near,'work|학습 지원');
});
test('쓴 돈을 말로 적을 때 학년이나 차수가 다른 사업에서는 바로 빼지 않는다',()=>{
 const first=load({names:['work|1학년 체험','work|독서교육']}).spendSay,biz=t=>first(t)[0].biz;
 for(const t of ['1학년 체험에서 물감 33,000원 샀어','1학년 체험으로 33,000원 결제했어','물감 33,000원 1학년 체험에서 샀어'])assert.equal(biz(t),'work|1학년 체험',t);
 // 이름의 앞부분이 같거나 낱말 하나가 같아도 다른 사업이다. 고르게 묻는다.
 for(const t of ['1학년 체험 2차에서 물감 33,000원 샀어','11학년 체험에서 물감 33,000원 샀어','2학년 체험에서 물감 33,000원 샀어','2학년 체험 물감 33,000원 샀어','1학년 체험 2기 물감 33,000원 샀어','물감 33,000원 1학년 체험 2차에서 샀어'])assert.equal(biz(t),'',t);
 const two=load({names:['work|1학년 체험','work|1학년 체험 2차']}).spendSay;
 assert.equal(two('1학년 체험 2차에서 물감 33,000원 샀어')[0].biz,'work|1학년 체험 2차');
 assert.equal(two('1학년 체험에서 물감 33,000원 샀어')[0].biz,'work|1학년 체험');
 // 전에 산 물건으로 기억한 사업도 차수가 다르면 묻는다.
 const kept=load({names:['work|1학년 체험','work|독서교육'],ui:{spWords:{'물감':'work|1학년 체험'}}}).spendSay;
 assert.equal(kept('물감 9,000원 샀어')[0].biz,'work|1학년 체험');
 assert.equal(kept('2학년 체험 물감 9,000원 샀어')[0].biz,'');
});

test('적힌 사업 이름이 예산에 없으면 예산이 하나뿐이어도 빼지 않고 묻는다 (WD-112 4번)',()=>{
 const biz=(names,t,o={})=>Array.from(load({names,...o}).spendSay(t),x=>x.biz||'묻기').join(' '),one=['work|1학년 체험'],ok=one[0];
 for(const t of ['2차 독서교실 책 90,000원 샀어','독서 교실 책 90,000원 샀어','책 90,000원 독서교실에서 샀어','운동회 현수막 50,000원 결제','진로 체험 버스비 200,000원 결제','교무실 예산으로 복사용지 30,000원 샀어','학급비로 색종이 5,000원 샀어','체험 2차 간식 24,000원 샀어','2학년 체험 간식 24,000원 샀어'])assert.equal(biz(one,t),'묻기',t);
 // 줄의 앞이나 윗줄에 적은 이름은 나머지 물건에도 이어진다.
 assert.equal(biz(one,'독서교실에서 책 90,000원, 풀 3,000원 샀어'),'묻기 묻기');
 assert.equal(biz(one,'독서교실\n책 90,000원 샀어\n풀 3,000원 샀어'),'묻기 묻기');
 // 다른 사업을 말하지 않은 글은 지금처럼 하나뿐인 예산에 바로 넣는다.
 for(const t of ['색종이 12,000원 샀어','어제 문구점에서 색연필 9,900원 샀어','1학년 체험 간식 24,000원 샀어','체험 간식 24,000원 샀어','행사 간식 30,000원 샀어','수업 자료 20,000원 샀어','우리 교실 화분 15,000원 샀어','간식비 30,000원 썼어'])assert.equal(biz(one,t),ok,t);
 // 전에 같은 물건을 넣었어도 다른 사업 이름이 적혀 있으면 묻고, 선생님이 한 번 고른 이름은 다음부터 묻지 않는다.
 assert.equal(biz(one,'독서교실 색종이 5,000원 샀어',{ui:{spWords:{'색종이':ok}}}),'묻기');
 assert.equal(biz(one,'독서교실 색종이 5,000원 샀어',{ui:{spWords:{'색종이':ok,'독서교실':ok}}}),ok);
 assert.equal(biz(['work|독서','work|교구'],'독서 교실 책 30,000원 샀어'),'묻기');
 assert.equal(biz(['work|독서','work|교구'],'독서 책 30,000원 샀어'),'work|독서');
 const d=load({names:one}).spendSay('독서교실 책 90,000원 샀어')[0];
 assert.deepEqual([d.near,d.odd],[ok,'독서교실'],'무엇을 못 찾았는지 알려 주고 하나뿐인 예산을 권한다');
});

test('어느 사업인지 모르는 이름이 물건 앞에 붙어 있으면 예산이 하나뿐이거나 전에 산 물건이어도 빼지 않고 묻는다 (WD-113 2번)',()=>{
 const biz=(names,t,o={})=>Array.from(load({names,...o}).spendSay(t),x=>x.biz||'묻기').join(' '),one=['work|1학년 체험'],ok=one[0];
 for(const t of ['수학여행 버스비 90,000원 결제했어','학교폭력예방주간 간식비 90,000원 결제했어','교육복지우선 도서비 90,000원 결제했어','수학여행 90,000원 썼어','수학여행비 90,000원 결제했어','졸업식 꽃다발 50,000원 샀어','입학식 현수막 80,000원 결제',
  '학부모총회 다과 30,000원 샀어','별마루 재료비 20,000원 썼어','기초학력 교재 50,000원 샀어','영재 물감 50,000원 샀어','다문화 간식 10,000원 샀어','야영비 100,000원 결제했어','알뜰시장 간식 20,000원 샀어',
  '버스비 90,000원 수학여행 결제했어','간식비 90,000원 수학여행에서 썼어','수학여행으로 90,000원 지출했어','90,000원 수학여행 버스비로 썼어','수학여행에서 간식비 90,000원 썼어'])assert.equal(biz(one,t),'묻기',t);
 // 물건이나 비용의 이름, 꾸미는 말, 산 곳, 낸 방법만 적힌 글은 지금처럼 바로 넣는다.
 for(const t of ['색종이 12,000원 샀어','A4 용지 30,000원 샀어','빨간 색종이 3,000원 샀어','복사 용지 30,000원 결제했어','어제 다이소에서 풀 3,000원 샀어','온라인으로 물티슈 9,000원 샀어','간식비 30,000원 썼어','버스비 200,000원 결제했어','강사료 100,000원 지출했어',
  '색종이 풀 가위 12,000원 샀어','색종이와 풀 8,000원 샀어','책갈피 9,000원 샀어','1학년 색종이 5,000원 샀어','보드마카 18,000원 결제함','동화책 12권 148,000원 결제했어','풀 외 3건 3,900원 법인카드','도서구입비 90,000원 지출','색종이 12,000원 카드로 결제했어'])assert.equal(biz(one,t),ok,t);
 // 기억한 물건이나 이름의 한 부분으로 짐작할 때도 같다. 선생님이 고른 이름은 다음부터 묻지 않는다.
 assert.equal(biz(['work|1학년 체험','work|교구'],'수학여행 버스비 90,000원 결제했어',{ui:{spWords:{'버스비':ok}}}),'묻기');
 assert.equal(biz(['work|1학년 체험','work|교구'],'수학여행 버스비 90,000원 결제했어',{spends:[{kind:'work',biz:'1학년 체험',title:'버스비'}]}),'묻기');
 assert.equal(biz(one,'수학여행 버스비 90,000원 결제했어',{ui:{spWords:{'버스비':ok,'수학여행':ok}}}),ok);
 const leaf=['work|창의활동 › 동아리 › 강사비','work|창의활동 › 체험 › 재료비'];
 assert.equal(biz(leaf,'수학여행 강사비 90,000원 지출했어'),'묻기');assert.equal(biz(leaf,'강사비 90,000원 지출했어'),leaf[0]);
 // 앞에서 사업을 적었어도 다음 물건에 다른 행사 이름이 붙어 있으면 그것은 묻는다.
 const two=['work|학습 지원','work|독서교육'];
 assert.equal(biz(two,'학습 지원에서 풀 3,000원, 가위 5,000원 샀어'),'work|학습 지원 work|학습 지원');
 assert.equal(biz(two,'학습 지원에서 풀 3,000원, 독서교실 책 5,000원 샀어'),'work|학습 지원 묻기');
 const d=load({names:one}).spendSay('수학여행 버스비 90,000원 결제했어')[0];assert.deepEqual([d.near,d.odd],[ok,'수학여행']);
});

test('금액 뒤에 덧붙인 평범한 말에는 묻지 않고, 낯선 이름이 적힌 자리에는 묻는다 (WD-114 2번을 고치며 찾음)',()=>{
 const names=['work|독서교육','work|1학년 체험','cls|학급운영비'],ui={spWords:{복사지:names[0]}};
 const biz=(t,o={names,ui})=>Array.from(load(o).spendSay(t),x=>x.biz.split('|')[1]||'묻기').join();
 const put=[t=>`복사지 3만원 샀어 ${t}`,t=>`복사지 3만원 샀어. ${t}`,t=>`복사지 3만원 샀어 (${t})`,t=>`복사지 3만원 결제했어, ${t}`,t=>`복사지 3만원 샀어\n${t}`];
 for(const t of ['아이들 줄 거야','내일 쓸 거야','학부모님 선물','교감 선생님 결재 받음','품의 올림','파란색','색깔별로','생각보다 쌈','게시판 꾸미기','환경 정리','3반이랑 나눠 쓸 거','국어 시간에 쓸 거','벽에 걸 거야','학교 앞에서','비가 와서 늦게 도착','쓰고 남은 건 보관','사진은 단톡방에 올림','발표한 친구들 선물','교실 뒤 게시판에 붙일 거','다음엔 더 큰 걸로'])
  for(const p of put)for(const o of [{names,ui},{names:[names[0]]}])assert.equal(biz(p(t),o),'독서교육',p(t));
 // 흔한 물건은 ‘샀어’가 아니라 ‘결제했어’라고 적어도 바로 넣는다.
 for(const g of ['복사지','종이컵','이어폰','수납함','색종이','체온계'])assert.equal(biz(g+' 3만원 결제했어',{names:[names[0]]}),'독서교육',g);
 for(const x of ['별마루','학맞통','두드림','어울림','꿈나래','한빛마을'])for(const t of [`(${x})`,`- ${x}`,`. ${x}`,`. ${x}에 쓸 거야`,`. ${x} 때 쓸 거야`,`. ${x} 다녀왔어`,`. ${x}에서 쓸 거`,`. 내일 ${x} 가는 날`,`. 이건 ${x} 거야`,`. ${x} 아이들 줄 거야`,`. ${x} 때문에`,` ${x}용`,`\n${x}`])
  for(const o of [{names,ui},{names:[names[0]]}])assert.equal(biz(`복사지 3만원 샀어${t}`,o),'묻기',x+t);
});

test('사업 이름에 학습·수업만 덧붙인 말은 같은 사업으로 바로 넣고, 앞말이 다르면 묻는다 (WD-114 2번을 고치며 찾음)',()=>{
 const biz=(names,t)=>Array.from(load({names}).spendSay(t),x=>x.biz.split('|')[1]||'묻기').join();
 for(const names of [['work|1학년 체험'],['work|1학년 체험','work|독서교육']])for(const t of ['1학년 체험학습비 15,000원 결제했어','1학년 체험 학습비 15,000원 결제했어','1학년 체험학습 버스비 15,000원 결제했어','버스비 15,000원 결제했어 (1학년 체험학습)','색연필 3만원 샀어. 1학년 체험 수업에 쓸 거야'])assert.equal(biz(names,t),'1학년 체험',t);
 assert.equal(biz(['work|독서교육','work|학습 지원'],'색연필 3만원 샀어. 독서교육 수업에 쓸 거야'),'독서교육');
 // 더 꼭 맞는 사업이 있으면 그 사업이다.
 assert.equal(biz(['work|1학년 체험','work|1학년 체험학습'],'1학년 체험학습비 15,000원 결제했어'),'1학년 체험학습');
 for(const t of ['2학년 체험학습비 15,000원 결제했어','1학년 진로체험학습비 15,000원 결제했어','체험학습비 15,000원 결제했어','버스비 15,000원 결제했어 (역사 체험학습)','색연필 3만원 샀어. 과학 수업에 쓸 거야','버스비 15,000원 결제했어 (2학년 체험 수업)'])assert.equal(biz(['work|1학년 체험'],t),'묻기',t);
});

test('한 줄에 여러 건을 적으면 물건마다 자기 사업에서 빼고, 누구의 사업인지 모르면 묻는다 (WD-114 2번을 고치며 찾음)',()=>{
 const names=['work|독서교육','work|학습 지원','cls|학급운영비'],ui={spWords:{책갈피:names[0],색종이:names[1],사탕:names[2]}};
 const say=(t,o={})=>Array.from(load({names,ui,...o}).spendSay(t),x=>x.title+':'+(x.biz.split('|')[1]||'묻기'));
 // 쉼표 뒤의 사업은 뒤 물건의 것이다. 전에 사업을 고른 앞 물건까지 묻지 않는다.
 for(const sep of [', ','; ',' 그리고 ']){
  assert.deepEqual(say(`책갈피 3천원${sep}학급운영비 사탕 2만원 썼어`),['책갈피:독서교육','사탕:학급운영비'],sep);
  assert.deepEqual(say(`책갈피 3천원${sep}사탕 (학급운영비) 2만원 썼어`)[0],'책갈피:독서교육',sep);
  // 금액 바로 뒤 괄호의 사업은 앞 물건의 것이다. 다음 물건에서 빼지 않는다.
  assert.deepEqual(say(`책갈피 3천원 (독서교육)${sep}색종이 2만원 썼어`),['책갈피:독서교육','색종이:학습 지원'],sep);
  assert.deepEqual(say(`풀 3천원 (독서교육)${sep}가위 2만원 (학습 지원)`),['풀:독서교육','가위:학습 지원'],sep);
  // 줄 끝의 괄호가 앞 물건까지 가리키는지는 모른다. 전에 다른 사업으로 고른 물건이면 묻는다.
  assert.deepEqual(say(`책갈피 3천원${sep}색종이 2만원 (학습 지원)`),['책갈피:묻기','색종이:학습 지원'],sep);
 }
 // 쉼표가 없으면 가운데 적은 사업이 어느 쪽 것인지 모른다.
 assert.deepEqual(say('책갈피 3천원 학습 지원에서 색종이 2만원 썼어')[0],'책갈피:묻기');
 // 풀이말까지 적었으면 앞 물건의 것이고, ‘에서’로 시작하면 모두 그 사업이다.
 assert.deepEqual(say('책갈피 3천원 학습 지원에서 샀고 사탕 2만원은 학급운영비로 결제했어'),['책갈피:학습 지원','사탕:학급운영비']);
 assert.deepEqual(say('학습 지원에서 책갈피 3천원, 색종이 2만원 샀어'),['책갈피:학습 지원','색종이:학습 지원']);
 // 등록하지 않은 사업이나 행사를 괄호에 적었으면 뒤의 물건도 그 일에 쓴 것일 수 있어 함께 묻는다.
 assert.deepEqual(say('책갈피 3천원 (2학년 체험), 색종이 2만원 썼어'),['책갈피:묻기','색종이:묻기']);
 assert.deepEqual(say('풀 3천원 (2학년 체험), 가위 2만원 썼어',{names:['work|1학년 체험'],ui:{}}),['풀:묻기','가위:묻기']);
 // 물건 뒤 괄호에 적은 ‘학급운영비’를 다른 사업 이름으로 읽지 않는다.
 for(const t of ['사탕(학급운영비) 2만원 썼어','사탕 2만원 (학급운영비)'])assert.deepEqual(say(t),['사탕:학급운영비'],t);
 // 끝말만 같은 다른 사업은 여전히 묻는다.
 for(const t of ['상품권 3만원 샀어 (과학 교내대회)','상품권(과학 교내대회) 3만원 샀어','과학 교내대회 상품권 3만원 샀어'])assert.match(say(t,{names:['work|영어 교내대회'],ui:{spWords:{상품권:'work|영어 교내대회'}}})[0],/묻기$/,t);
});

test('금액 뒤·괄호·이웃 줄 어디에 적었든 다른 학년·차수·사업·행사가 있으면 빼지 않고 묻는다 (WD-114 2번)',()=>{
 const A='work|1학년 체험',B='work|독서교육',C='work|2학년 체험',one=[A],two=[A,B],three=[A,C,B],kept={ui:{spWords:{'버스비':A,'간식비':A}}};
 const biz=(names,t,o={})=>Array.from(load({names,...o}).spendSay(t),x=>x.biz||'묻기').join(' ');
 // 적는 자리 열여섯 곳과, 학년·행사·모르는 이름을 섞어 본다. 예산이 하나뿐일 때와 전에 같은 물건을 넣었을 때 모두 같다.
 const at=[x=>`버스비 90,000원 결제했어 (${x})`,x=>`버스비 90,000원 결제했어 [${x}]`,x=>`버스비 90,000원 결제했어 - ${x}`,x=>`버스비 90,000원 결제했어, ${x}`,x=>`버스비 90,000원 결제했어. ${x}이야`,x=>`버스비 90,000원(${x}) 결제`,x=>`버스비 90,000원 ${x} 때문에 썼어`,x=>`버스비 90,000원 결제했어 #${x}`,
  x=>`버스비 90,000원 결제 완료 (법인카드, ${x})`,x=>`90,000원(${x}) 버스비 결제했어`,x=>`버스비(${x}) 90,000원 결제했어`,x=>`${x}\n버스비 90,000원 결제했어`,x=>`버스비 90,000원 결제했어\n${x}`,x=>`버스비 90,000원 결제했어\n\n(${x})`,x=>`${x} 다녀왔어. 버스비 90,000원 결제했어`,x=>`버스비 90,000원 (어제 ${x}) 결제했어`];
 for(const x of ['2학년 체험','이학년 체험','고학년 체험','2학년','체험 2차','수학여행','졸업식','학교폭력예방주간','독서교실','알뜰시장','운동회','별마루','학맞통'])for(const p of at){assert.equal(biz(one,p(x)),'묻기',p(x));assert.equal(biz(two,p(x),kept),'묻기',p(x))}
 // 한 줄에 여러 금액을 적었으면 사업을 알 수 없는 것은 모두 묻는다.
 for(const t of ['버스비 90,000원(2학년 체험), 간식비 30,000원 결제했어','버스비 90,000원, 간식비 30,000원 결제했어 (수학여행)','색종이 12,000원, 2학년 체험 버스비 90,000원 결제했어'])assert.equal(biz(one,t),'묻기 묻기',t);
 // 사업을 적어 골랐어도 뒤에 다른 사업이 적혀 있으면 묻는다.
 assert.equal(biz(one,'1학년 체험 버스비 90,000원 결제했어 (2학년 체험)'),'묻기');assert.equal(biz(two,'독서교육 책 90,000원 샀어 (1학년 체험)'),'묻기');
 assert.equal(biz(three,'버스비 90,000원 결제했어 (2학년 체험)'),C);assert.equal(biz(three,'1학년 체험 물감 3,000원, 2학년 체험 풀 5,000원 샀어'),A+' '+C);assert.equal(biz(two,'색종이 3,000원 샀어 (독서교육)'),B);
 const d=load({names:one}).spendSay('버스비 90,000원 결제했어 (2학년 체험)')[0];assert.deepEqual([d.near,d.odd],[A,'2학년 체험']);
 // 결제 방법·산 곳·물건·인사말은 사업이 아니다. 지금처럼 바로 넣는다.
 for(const t of ['버스비 90,000원 결제했어 (법인카드)','버스비 90,000원 결제했어 (1학년 체험)','색종이 9,000원 샀어 (다이소)','풀 3,000원 샀어 (영수증 첨부)','간식 30,000원 샀어 (1학년)','동화책 30,000원 샀어 (한빛서점)','풀 9,000원 결제함 (배송비 포함)','버스비 90,000원 결제했어\n고마워','오늘 연수 잘 다녀왔어요\n색종이 12,000원 샀어','버스비 90,000원 결제했어.\n영수증은 책상에 뒀어'])assert.equal(biz(one,t),A,t);
 assert.equal(biz(two,'독서교육에서 책 3,000원, 공책 2,000원 샀어 (법인카드)'),B+' '+B);assert.equal(biz([B],'책 90,000원 샀어 (3학년)'),B)
});
