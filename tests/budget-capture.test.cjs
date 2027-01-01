'use strict';
// 품의 화면과 예산 명세서 캡처에서 내용 뽑기. 가상 자료만 씁니다(예시초등학교, (주)예시상사).
const test=require('node:test'),assert=require('node:assert/strict');
const {budgetFromTable,amountOf,hangulNumber,readBudget,budgetWords}=require('../app/budget-capture.cjs');
const {flatten,derule,rows,text}=require('../app/capture-table.cjs');
// 줄(y)과 칸(x)을 주면 읽기 엔진이 돌려주는 것과 같은 모양의 칸을 만든다.
const cell=(x,t,y)=>({x,x2:x+t.length*22,y,h:24,t});
const row=(y,...cells)=>cells.map(([x,t])=>cell(x,t,y));

test('금액 칸은 자릿수 묶음이 맞을 때만 금액으로 본다',()=>{
  assert.equal(amountOf('318,450'),318450);
  assert.equal(amountOf('1,000.000'),1000000);
  assert.equal(amountOf('7200['),7200);
  assert.equal(amountOf('1864,600'),1864600);
  // 감액·반납처럼 빼는 금액은 부호를 떼고 쓸 돈으로 넣지 않는다(읽지 못한 칸으로 둔다)
  for(const minus of ['-120,000','－120,000','△50,000','▲50,000','(30,000)','120,000△','120,000▲'])assert.equal(amountOf(minus),null,minus);
  // 칸 테두리가 글자로 읽힌 것은 전처럼 받는다
  assert.equal(amountOf('|120,000'),120000);assert.equal(amountOf('120,000)'),120000);
  assert.equal(amountOf('318 ,4590'),null);
  assert.equal(amountOf('135,40('),null);
  assert.equal(amountOf('실험 3종 세트'),null);
  assert.equal(amountOf('1 선택'),null);
});
test('한글로 적은 금액을 숫자로 바꾼다',()=>{
  assert.equal(hangulNumber('삼십일만팔천사백오십'),318450);
  assert.equal(hangulNumber('일십삼만오천사백'),135400);
  assert.equal(hangulNumber('만'),10000);
  assert.equal(hangulNumber('삼억이천만'),320000000);
  assert.equal(hangulNumber('삼십일만팔천사백오싶'),0);
});
const proposal=(change={})=>{
  const o={amount:'금135,400원(일십삼만오천사백원)',date:'2027-04-12',fiscal:'2027',need:'135,400',needEng:'135,400',...change};
  const kor=[
    row(20,[40,'*회계연도 」'+o.fiscal],[900,'품의번호_00412'],[1700,'진행상태ㅣ 원인행위']),
    row(70,[40,'*제목 _2027학년도 과학 실험 재료 구입(4학년)']),
    row(120,[200,'1. 관련: 예시초등학교-1234(2027.4.2.)']),
    row(170,[40,'*개요_ 나, 금액: '+o.amount]),
    row(300,[40,'제목.(0/30087'],[700,'개요.(0/20008']),
    row(380,[40,'* 요구일자 ㅣ'+o.date],[1100,'완료요구일자,20270512']),
    row(470,[40,'쁘'],[300,'세은반언상압'],[1500,'원가트게삐목'],[3600,'요그금영']),
    row(520,[40,'니'],[300,'과학교육운영'],[900,'1864600'],[1300,'과학실험 활성화'],[1900,'교육운영비'],[2400,'실험 재료 구입'],[3000,'2,000.000'],[3400,'1864600'],[3800,o.need]),
    row(700,[1500,'합계'],[3000,'2.000,.000'],[3400,'1.864,600'],[3800,o.need]),
    row(800,[40,'ㅁ'],[300,'1 、 비커 세트'],[2400,'1 선택'],[3400,'54000'],[3800,'54000']),
  ];
  const eng=[
    row(380,[40,'orwn|'+o.date],[1100,'xx 2027-05-12']),
    row(520,[900,'1,864,600'],[3000,'2,000,000'],[3400,'1,864,600'],[3800,o.needEng]),
    row(700,[3000,'2,000,000'],[3400,'1,864,600'],[3800,o.needEng]),
    row(800,[3400,'54,000'],[3800,'54,000']),
  ];
  return budgetFromTable({rows:kor,digits:eng});
};
test('품의 화면: 건명, 사업, 금액, 요구일자를 뽑는다',()=>{
  const {fields,text:read}=proposal();
  assert.equal(fields.kind,'품의');
  assert.equal(fields.title,'2027학년도 과학 실험 재료 구입(4학년)');
  assert.equal(fields.bizTxt,'과학교육운영');
  assert.deepEqual(fields.bizNames,['과학교육운영','과학실험 활성화','실험 재료 구입','교육운영비']);
  assert.equal(fields.amt,135400);
  assert.equal(fields.date,'2027-04-12');
  assert.match(fields.help,/예산현액 2,000,000원/);assert.match(fields.help,/예산잔액 1,864,600원/);
  assert.match(read,/과학교육운영 \| 1864600/);
});
test('품의 화면: 숫자 한 자리가 안 읽혀도 한글 금액과 맞으면 넣고, 맞지 않으면 넣지 않는다',()=>{
  assert.equal(proposal({amount:'금13?,400원(일십삼만오천사백원)'}).fields.amt,135400);
  // 숫자와 한글 금액이 두 자리 넘게 다르면 어느 쪽도 믿지 않고 후보로만 보여 준다.
  const odd=proposal({amount:'금185,900원(일십삼만오천사백원)',need:'139,40(',needEng:'139,40'}).fields;
  assert.equal(odd.amt,0);assert.deepEqual(odd.choices,[135400,185900]);
  assert.match(odd.help,/원본과 대조해 골라 주세요/);
  // 개요 문장이 없으면 표의 요구금액을 두 번 읽어 같을 때만 넣는다.
  assert.equal(proposal({amount:'도서'}).fields.amt,135400);
  const split=proposal({amount:'도서',need:'185,400',needEng:'135,400'}).fields;
  assert.equal(split.amt,0);assert.equal(split.choices.length,2);
  // 캡처가 잘려 표의 금액이 다르게 읽히면 개요 금액으로 넣고 알린다.
  const cut=proposal({need:'135,401',needEng:'135,401'}).fields;
  assert.equal(cut.amt,135400);assert.match(cut.help,/표의 요구금액은 135,401원/);
});
test('품의 화면: 회계연도와 맞지 않는 연도는 그대로 넣지 않고 알린다',()=>{
  const wrong=proposal({date:'2007-04-12'}).fields;
  assert.equal(wrong.date,'2027-04-12');assert.equal(wrong.dates[0].label,'요구일자(연도 확인)');
  assert.match(wrong.help,/2007년으로 읽혀 회계연도 2027에 맞춰/);
  // 1~2월은 회계연도의 다음 해다.
  assert.equal(proposal({date:'2001-02-03'}).fields.date,'2028-02-03');
  assert.equal(proposal({date:'읽지못함'}).fields.date,'');
});
const statement=(change={})=>{
  const o={first:'35,400',firstEng:'135,400',paid:'135 ,4000',people:1,sum:'135,400',...change};
  const kor=[
    row(40,[700,'예산세부항목 명세서']),
    row(120,[120,'정책 사업'],[500,'단위사업'],[900,'세부사업']),
    row(150,[1200,'원민행위금액'],[1450,'지출결의금액']),
    row(180,[150,'목'],[520,'세목'],[880,'원가통계비목']),
    row(240,[40,'기본적 교육활동'],[380,'교과 활동'],[720,'과학교육지원']),
    row(280,[1200,o.first],[1450,'135,400']),
    row(320,[40,'학교운영비'],[380,'교육운영비'],[720,'교육운영비']),
    row(380,[500,'합 계'],[1200,o.first],[1450,o.sum]),
    row(460,[700,'기 타명세서']),
    row(520,[90,'추령민 구분'],[330,'추령민명'],[660,'내용'],[950,'지급액'],[1200,'비고'],[1450,'확민']),
    row(580,[60,'통합거래처'],[290,'(주)예시상사'],[600,'실험 재료'],[900,o.paid]),
    ...(o.people>1?[row(620,[60,'통합거래처'],[290,'예시문구'],[600,'색도화지'],[900,'20,000'])]:[]),
    row(660,[400,'합 계'],[900,'135,400']),
  ];
  const eng=[row(280,[1200,o.firstEng],[1450,'135,400']),row(380,[1200,o.firstEng],[1450,o.sum]),row(580,[900,'135,400']),row(660,[900,'135,400'])];
  return budgetFromTable({rows:kor,digits:eng}).fields;
};
test('예산 명세서: 세부사업, 내용, 수령인, 지출결의금액을 뽑고 틀리게 읽힌 숫자는 버린다',()=>{
  const f=statement();
  assert.equal(f.kind,'명세서');assert.equal(f.title,'실험 재료');assert.equal(f.bizTxt,'과학교육지원');
  assert.equal(f.amt,135400);
  assert.deepEqual(f.bizNames.slice(0,3),['과학교육지원','교과 활동','기본적 교육활동']);
  assert.match(f.help,/수령인 \(주\)예시상사/);assert.match(f.help,/과목 학교운영비 › 교육운영비/);
  assert.equal(statement({people:2}).title,'실험 재료 외 1건');
});
test('예산 명세서: 머리칸이 틀리게 읽혀도 사업 이름으로 삼지 않는다',()=>{
  const kor=[
    row(40,[700,'예산세부항목 명세서']),
    row(120,[120,'청잭사엄'],[500,'단위사업'],[900,'세무사업']),
    row(150,[1200,'원민행위금맥'],[1450,'지촌결의급액']),
    row(180,[150,'묵'],[520,'세목'],[880,'원가통게비목']),
    row(240,[40,'기본적 교육활동'],[380,'교과 활동'],[720,'과학교육지원']),
    row(280,[1200,'135,400'],[1450,'135,400']),
    row(320,[40,'학교운영비'],[380,'교육운영비'],[720,'교육운영비']),
    row(380,[500,'합 계'],[1200,'135,400'],[1450,'135,400']),
  ];
  const f=budgetFromTable({rows:kor,digits:[]}).fields;
  assert.equal(f.bizTxt,'과학교육지원');assert.equal(f.amt,135400);
  assert.match(f.help,/과목 학교운영비/);
});
test('예산 명세서: 머리칸 글자가 숫자로 읽혀도 사업 이름을 놓치지 않는다',()=>{
  const kor=[
    row(40,[700,'예산세부항목 명세서']),
    row(120,[120,'성색사님'],[500,'닌위사 님'],[900,'세무사님']),
    row(150,[1200,'원인행위금액'],[1450,'지출결의금액']),
    row(180,[150,'목'],[520,'세목'],[880,'원가통계비목'],[1200,'2'],[1450,'바가']),
    row(240,[40,'기본적교육활동'],[380,'교과 활동'],[720,'과학교육지원']),
    row(280,[1200,'135,400'],[1450,'135,400']),
    row(320,[40,'학교운영비'],[380,'교육운영비'],[720,'교육운영비']),
    row(380,[500,'합 계'],[1200,'135,400'],[1450,'135,400']),
  ];
  // 숫자용 읽기가 왼쪽 머리칸 ‘목’을 5로 읽은 경우
  const eng=[row(180,[150,'5']),row(280,[1200,'135,400'],[1450,'135,400']),row(380,[1200,'135,400'],[1450,'135,400'])];
  const f=budgetFromTable({rows:kor,digits:eng}).fields;
  assert.equal(f.bizTxt,'과학교육지원');assert.equal(f.amt,135400);
  assert.match(f.help,/과목 학교운영비/);
});
test('표가 아닌 캡처는 칸을 채우지 않고 읽은 글만 돌려준다',()=>{
  const r=budgetFromTable({rows:[row(10,[10,'교직원 회의 안내']),row(50,[10,'금액 30,000원'])],digits:[]});
  assert.equal(r.fields,null);assert.match(r.text,/교직원 회의 안내/);
  assert.deepEqual(budgetFromTable(null),{text:'',fields:null});
});
test('바탕을 펴고 표의 선만 지운다',()=>{
  const w=200,h=64,px=new Uint8Array(w*h).fill(255);
  // 위쪽 절반은 어두운 바탕에 밝은 글자, 가운데에 긴 가로선, 아래에 짧은 획.
  for(let y=0;y<32;y++)for(let x=0;x<w;x++)px[y*w+x]=70;
  for(let y=10;y<20;y++)for(let x=40;x<48;x++)px[y*w+x]=250;
  for(let x=0;x<w;x++)px[40*w+x]=40;
  for(let x=60;x<70;x++)px[50*w+x]=30;
  const flatpx=flatten(px,w,h);
  assert.ok(flatpx[5*w+100]>230,'어두운 바탕은 흰 바탕이 된다');
  assert.ok(flatpx[15*w+44]<60,'밝은 글자는 어두운 글자가 된다');
  const clean=derule(flatpx,w,h);
  assert.equal(clean[40*w+100],255,'긴 선은 지운다');
  assert.ok(clean[50*w+65]<100,'짧은 획은 남긴다');
});
test('낱말 위치로 띄어쓰기와 칸을 정한다',()=>{
  const line=(n,...words)=>words.map(([x,w,t],i)=>['5','1','1','1',n,i+1,x,n*40,w,'24','90',t].join('\t'));
  const tsv=[...line(1,[10,24,'교'],[40,24,'과'],[84,48,'활동'],[400,60,'318'],[472,10,','],[486,60,'450']),...line(2,[10,48,'합'],[90,24,'계'])].join('\n');
  const table=rows(tsv);
  assert.equal(text(table),'교과 활동 | 318,450\n합 계');
  assert.equal(table[0][1].x,400);assert.equal(table[0][1].x2,546);
});
// ---- 선으로 그린 표(업무배정표, 계정 안내)를 줄과 칸으로 읽기 ----
const {rules,boxes,cellText,grid}=require('../app/capture-table.cjs');
// 가로 4줄·세로 4줄(3×3칸) 표를 그린다. 첫 칸 아래 가로선 하나를 지워 두 줄을 합친 칸으로 만든다.
function drawn(){
  const w=400,h=320,px=new Uint8Array(w*h).fill(255);
  const xs=[20,140,260,380],ys=[20,110,200,290];
  for(const y of ys)for(let x=xs[0];x<=xs[3];x++)px[y*w+x]=px[(y+1)*w+x]=60;
  for(const x of xs)for(let y=ys[0];y<=ys[3];y++)px[y*w+x]=px[y*w+x+1]=60;
  for(let x=xs[0]+2;x<xs[1];x++)px[ys[2]*w+x]=px[(ys[2]+1)*w+x]=255;
  return {px,w,h};
}
test('표의 선으로 칸을 나누고, 사이에 선이 없는 칸은 합쳐진 한 칸으로 본다',()=>{
  const {px,w,h}=drawn(),lines=rules(px,w,h),layout=boxes(lines);
  assert.equal(lines.h.length,4);assert.equal(lines.v.length,4);
  assert.equal(layout.R,3);assert.equal(layout.C,3);
  assert.equal(layout.list.length,8);
  const merged=layout.list.find(b=>b.top===1&&b.left===0);
  assert.equal(merged.bottom,2);assert.ok(merged.h>170);
  assert.equal(boxes({h:[],v:[]}),null);
  assert.equal(boxes(rules(new Uint8Array(100*100).fill(255),100,100)),null);
});
test('칸마다 읽은 글로 줄마다 칸 수가 같은 표를 만든다',()=>{
  const {px,w,h}=drawn(),layout=boxes(rules(px,w,h));
  const read=layout.list.map(b=>b.top===0?['부서','성명','담당 업무'][b.left]:b.left===0?'교무부':b.left===1?['','김가람','이나래'][b.top]:['','교육과정','생활기록부'][b.top]);
  const word=(n,x,y,t)=>['5','1','1','1',n,'1',x,y,t.length*20,'24','95',t].join('\t');
  // 표 위의 제목과 표 아래의 설명은 한 칸짜리 줄로 둔다.
  const kor=[word(1,120,2,'업무배정표'),word(2,150,40,'성명'),word(3,30,300,'끝')].join('\n');
  assert.deepEqual(grid(kor,layout,read),[['업무배정표'],['부서','성명','담당 업무'],['교무부','김가람','교육과정'],['교무부','이나래','생활기록부'],['끝']]);
  // 선이 없는 캡처는 낱말 간격으로 칸을 나눈다.
  const plain=[word(1,10,10,'이름'),['5','1','1','1',1,'2',300,10,60,'24','95','업무'].join('\t')].join('\n');
  assert.deepEqual(grid(plain,null,null),[['이름','업무']]);
});
test('한 칸을 읽은 글에서 선의 끄트머리와 빈 읽기는 덜어 낸다',()=>{
  const word=(line,x,y,t,c=90)=>['5','1','1','1',line,'1',x,y,t.length*20,'24',c,t].join('\t');
  assert.equal(cellText([word(1,10,10,'_'),word(1,40,10,'김가람')].join('\n')).t,'김가람');
  assert.equal(cellText([word(1,10,10,'교육과정,학사일정,'),word(2,10,50,'교직원회의')].join('\n')).t,'교육과정, 학사일정, 교직원회의');
  assert.equal(cellText(word(1,10,10,'ㅣ')).t,'');
  // 한 낱말을 글자마다 띄어 읽은 칸(‘과 학 실’)은 붙인다. 낱말 사이의 띄어쓰기는 그대로 둔다.
  assert.equal(cellText([word(1,10,10,'과'),word(1,45,10,'학'),word(1,80,10,'실')].join('\n')).t,'과학실');
  assert.equal(cellText([word(1,10,10,'교육'),word(1,65,10,'과정')].join('\n')).t,'교육 과정');
  assert.equal(cellText([word(1,10,10,'과'),word(1,45,10,'학'),word(1,80,10,'실험실')].join('\n')).t,'과 학 실험실');
  assert.equal(cellText(word(1,10,10,'books-0412',88)).c,88);
});

test('빈칸으로 갈린 숫자는 천 단위 묶음일 때만 한 금액으로 본다',()=>{
  const {amountOf}=require('../app/budget-capture.cjs');
  assert.equal(amountOf('1 2'),null);
  assert.equal(amountOf('1 2 3'),null);
  assert.equal(amountOf('12 000'),12000);
  assert.equal(amountOf('1 864,600'),1864600);
  assert.equal(amountOf('135, 400'),135400);
});
test('예산 명세서: 금액 칸이 사업 줄과 한 줄로 묶여 읽혀도 사업·과목 이름을 놓치지 않는다',()=>{
  // Windows 글꼴로 그린 명세서가 이렇게 읽혔다(가상 값). 두 줄에 걸친 금액 칸이 사업 줄에 붙고, 금액도 틀리게 읽혔다.
  const kor=[
    row(34,[582,'예산세부항목명세서']),
    row(132,[128,'정책사업'],[454,'단위사업'],[746,'세부사업']),
    row(164,[1032,'원인행위금액'],[1348,'지출결의금액']),
    row(196,[176,'목'],[484,'세목'],[715,'원가통계비목']),
    [cell(22,'기본적 교육활동',260),cell(397,'교과활동',260),cell(668,'과학교육운영',260),cell(1156,'16400',294),cell(1473,']35400',294)],
    [cell(20,'학교운영비',324),cell(397,'교육운영비',324),cell(669,'교육운영비',324),cell(1206,'!',314),cell(1523,'!',314)],
    row(388,[448,'합계'],[1156,'135,400'],[1473,'135,400']),
    row(464,[660,'기타명세서']),
    row(566,[91,'수령인구분'],[460,'수령인명'],[828,'내용'],[1088,'지급액'],[1316,'비고 __ 확인']),
    row(630,[20,'통합거래처'],[356,'(주)예시상사'],[726,'실험 재료'],[1133,'135,400']),
    row(694,[468,'합계'],[1133,'135,400']),
  ];
  const f=budgetFromTable({rows:kor,digits:[]}).fields;
  assert.equal(f.kind,'명세서');assert.equal(f.bizTxt,'과학교육운영');
  assert.deepEqual(f.bizNames.slice(0,3),['과학교육운영','교과활동','기본적 교육활동']);
  assert.match(f.help,/과목 학교운영비 › 교육운영비 › 교육운영비/);
  assert.equal(f.title,'실험 재료');assert.equal(f.amt,135400);
});
test('예산 명세서: 합계가 금액과 다르게 적혀 있으면 금액을 정하지 않고 고르게 한다',()=>{
  // 두 인식기가 모두 합계를 185,400으로 읽었다. 틀리게 읽힌 숫자가 아니라 표에 그렇게 적힌 것이다.
  const f=statement({sum:'185,400'});
  // 많이 읽힌 쪽으로 정하지 않는다. 금액을 비워 두고 두 값을 후보로 보여 준다.
  assert.equal(f.amt,0);assert.deepEqual(f.choices.slice(0,2),[135400,185400]);
  assert.match(f.help,/합계와 금액이 서로 다르게/);assert.match(f.help,/135,400원 \/ 185,400원/);
  // 한 인식기만 한 번 틀리게 읽은 숫자(35,400)는 전처럼 알리지 않는다.
  assert.doesNotMatch(statement().help,/다르게 적혀/);assert.equal(statement().amt,135400);
  // 금액과 크기가 딴판인 수가 합계 자리에서 두 번 읽혀도(수량 ‘2’) 금액을 비우지 않는다.
  // 합계가 금액과 크기가 많이 달라도(열 배 넘게) 금액 꼴이면 알린다.
  const far=statement({sum:'1,800,000'});
  assert.equal(far.amt,0);assert.match(far.help,/합계와 금액이 서로 다르게/);
  const stray=statement({sum:'2'});
  assert.equal(stray.amt,135400);assert.doesNotMatch(stray.help,/다르게 적혀/);
});
test('빼는 금액: 통화 기호가 낀 괄호와 뒤에 붙은 부호도 금액으로 받지 않는다',()=>{
  const {amountOf}=require('../app/budget-capture.cjs');
  for(const t of ['(₩120,000)','120,000-','₩-120,000','△ 120,000'])assert.equal(amountOf(t),null,t);
  for(const [t,v] of [['₩120,000',120000],['120,000',120000]])assert.equal(amountOf(t),v,t);
});

// 긴 사업 이름이 칸 안에서 두 줄로 꺾인 명세서(가상). 빠른 읽기에서는 줄이 어긋나고, 칸마다 읽으면 온전하다.
const foldedRows=[
  row(26,[582,'예산세부항목명세서']),
  row(120,[117,'정책사업'],[412,'단위사업'],[751,'세부사업']),
  row(152,[1084,'원인행위금액'],[1373,'지출결의금액']),
  row(182,[158,'목'],[438,'세목'],[724,'원가통계비목']),
  row(238,[608,'기초학력 향상지원']),
  row(262,[20,'기본적교육활동'],[360,'교과 환동'],[608,'ㅁ'],[821,'우']),
  row(295,[138,'2000'],[610,'맞춤형교육활동운영'],[1187,'135,400'],[1476,'135,400']),
  row(342,[19,'학교운영비'],[360,'교육운영비'],[608,'교육운영비']),
  row(404,[480,'합계'],[1187,'135,400'],[1476,'135,400']),
];
test('예산 명세서: 두 줄로 꺾인 사업 이름은 칸마다 다시 읽고, 못 읽으면 과목 이름을 사업으로 넣지 않는다',async()=>{
  const grid=[['예 산세 부항목명세서'],['원 인 행 위 금액','','','','',''],['기본적 교 육 활동','교과 환 동','기초학력 향상 지원 맞춤형 교 육 활동 운영','','135,400','135,400'],
    ['학교운영비','교육운영비','교육운영비','','135,400','135,400'],['합계','','','','135,400','135,400']];
  let again=0;const read=g=>readBudget(null,1,1,{readTable:async()=>({rows:foldedRows,digits:foldedRows}),readGrid:async()=>{again++;return g}});
  const f=(await read(grid)).fields;
  assert.equal(again,1);assert.equal(f.bizTxt,'기초학력 향상 지원 맞춤형 교육 활동 운영');
  assert.deepEqual(f.bizNames.slice(0,3),['기초학력 향상 지원 맞춤형 교육 활동 운영','교과 활동','기본적 교육 활동']);
  assert.match(f.help,/^예산세부항목 명세서 · 사업 기본적 교육 활동 › 교과 활동 › 기초학력/);assert.equal(f.amt,135400);assert.equal('folded' in f,false);
  const miss=(await read(null)).fields;
  assert.equal(miss.bizTxt,'');assert.deepEqual(miss.bizNames,[]);assert.match(miss.help,/과목 학교운영비/);
});
test('예산 명세서: 한 줄짜리 사업 이름은 다시 읽지 않는다',async()=>{
  const rows=foldedRows.filter((_,i)=>![4,6].includes(i)).map(r=>r.some(c=>c.t==='ㅁ')?row(262,[20,'기본적교육활동'],[360,'교과 활동'],[608,'과학교육운영']):r);
  const f=(await readBudget(null,1,1,{readTable:async()=>({rows,digits:rows}),readGrid:async()=>{throw Error('다시 읽으면 안 된다')}})).fields;
  assert.equal(f.bizTxt,'과학교육운영');
});

test('인쇄 품의서는 품의일자와 내역 합계를 쓰고 잔액과 완료일을 제외한다',()=>{
 const a=[row(10,[0,'품의일자 2027년 1월 7일']),row(40,[10,'예산내역']),
  row(70,[0,'순번'],[90,'세부사업'],[320,'산출내역'],[560,'품의금액'],[850,'예산잔액']),
  row(100,[0,'1 연구활동'],[560,'16,000'],[850,'990,000']),
  row(130,[0,'합 계'],[560,'16,000']),row(160,[0,'품목내역']),row(190,[0,'1-1 인쇄물'],[550,'2']),
  row(220,[0,'2027년 1월 28일 까지 완료'])];
 const read=()=>budgetFromTable({rows:a}).fields;
 assert.equal(read().date,'2027-01-07');assert.equal(read().title,'인쇄물');assert.equal(read().amt,16000);
 a[4][1].t='18,000';assert.equal(read().amt,0);
 a[0][0].t='품의일자 2027년 2월 29일';assert.equal(read().date,'');
});
test('집행표는 제목이 잘려도 합계와 상위 사업을 빼고 세부 내역을 대조한다',async()=>{
 const line=(y,n,b,x,left)=>[cell(0,'운영비',y),...(n?[cell(255,n,y)]:[]),...[b,x,'25',left,'0'].map((t,k)=>({x:540+k*100,x2:590+k*100,h:18,y,t}))];
 const rows=[line(0,'','44,000','6,000','38,000'),line(40,'교구','20,000','5,000','15,000'),
  line(80,'인쇄','24,000','1,000','2,000'),line(120,'감액','-3,000','0','3,000')];
 const read=()=>readBudget(null,1000,200,{readTable:async()=>({rows})});
 const out=await read();
 assert.deepEqual(out.ledger.map(r=>[r.n,r.b,r.x]),[['교구',20000,5000],['인쇄',null,null],['감액',null,null]]);
 const extra=await readBudget(null,1000,200,{readTable:async()=>({rows}),readBudgetCells:async()=>{
  const words=Array(30).fill('');
  words.splice(1,3,'2,000','500','1,500');
  words.splice(12,3,'20,000','5,000','15,000');
  return words.map(text=>({text}))
 }});
 assert.equal(extra.ledger[0].b,null,'서로 다른 두 합이 모두 맞으면 보류');
 const single=await readBudget(null,1000,200,{readTable:async()=>({rows:[rows[1]]})},true);
 assert.equal(single.ledger[0].b,20000);
 rows.splice(1,2);assert.equal((await read()).ledger,undefined);
});
test('나무 모양 집행 현황은 세부 내역마다 바로 위 묶음 이름을 붙인다',async()=>{
 const nums=(y,b,x,left)=>[b,x,'25',left,'0'].map((t,k)=>({x:540+k*100,x2:590+k*100,h:18,y,t}));
 const top=(y,x,n,b,s,left)=>[{x,x2:x+n.length*14,h:18,y,t:n},...nums(y,b,s,left)];
 const leaf=(y,n,b,s,left)=>[{x:60,x2:110,h:18,y,t:'ㅁ 운영비'},{x:255,x2:255+n.length*14,h:18,y,t:n},...nums(y,b,s,left)];
 const rows=[top(0,4,'드합계','90,000','20,000','70,000'),
  top(40,16,'드 가상복지','50,000','12,000','38,000'),top(80,28,'은 [초)돌봄 운영','50,000','12,000','38,000'),
  leaf(120,'간식비','30,000','10,000','20,000'),leaf(160,'교구비','20,000','2,000','18,000'),
  top(200,16,'7 가상체험','40,000','8,000','32,000'),top(240,28,'[초]현장학습','40,000','8,000','32,000'),
  leaf(280,'버스비','40,000','8,000','32,000'),
  // 세부 내역과 같은 깊이에 있는 줄은 묶음이 아니다.
  top(320,60,'소계 아닌 줄','40,000','8,000','32,000'),leaf(360,'입장료','10,000','0','10,000')];
 const groups=r=>r.ledger.map(x=>[x.unit,x.project,x.n]);
 const plain=await readBudget(null,1000,400,{readTable:async()=>({rows})});
 assert.deepEqual(groups(plain),[['가상복지','[초]돌봄 운영','간식비'],['가상복지','[초]돌봄 운영','교구비'],['가상체험','[초]현장학습','버스비'],['가상체험','[초]현장학습','입장료']]);
 assert.deepEqual(plain.ledger.map(r=>r.b),[30000,20000,40000,10000],'묶음 줄의 금액은 세부 내역에 섞이지 않는다');
 // 칸을 다시 읽은 이름이 있으면 그것을 쓰고, 단추가 이름에 붙어 읽힌 한 글자는 뗀다.
 const again=await readBudget(null,1000,400,{readTable:async()=>({rows}),readBudgetCells:async(p,w,h,boxes)=>
  boxes.length===5?['합계','다가상복지','모[초]돌봄 운영','가상체험','[초]현장 학습'].map(text=>({text})):boxes.map(()=>({text:''}))});
 assert.deepEqual(groups(again).map(g=>g.slice(0,2)),[['가상복지','[초]돌봄 운영'],['가상복지','[초]돌봄 운영'],['가상체험','[초]현장 학습'],['가상체험','[초]현장 학습']]);
 // 묶음이 한 단계만 보이면 바로 위 묶음만 붙인다.
 const one=await readBudget(null,1000,400,{readTable:async()=>({rows:rows.slice(2,5)})});
 assert.deepEqual(groups(one),[['','[초]돌봄 운영','간식비'],['','[초]돌봄 운영','교구비']]);
});
test('집행표의 세로 선을 1로 읽은 줄은 두 번 재판독해 대조하고 감액은 보류',async()=>{
 const rows=['100,000','-100,000'].map((b,i)=>[cell(0,'운영비',40*i),cell(255,'인쇄비',40*i),
  ...[b,'100,0001','100','0','0'].map((t,k)=>({x:540+k*100,x2:590+k*100,h:18,y:40*i,t}))]);
 const run=async(last,mixed=false)=>{
  const r=await readBudget(null,1000,200,{readTable:async()=>({rows}),readBudgetCells:async(p,w,h,boxes)=>{
   if(boxes.length===20){
    const words=Array(20).fill('');
    // 서로 다른 판독에서 10,000과 100,000이 섞이면 잔액 0과 두 가지 합이 가능하다.
    if(mixed){words[1]='10,000';words[9]='10,000';words[15]='100,000'}
    return words.map(text=>({text}))
   }
   // 두 번 더 읽어도 맞지 않으면 한 번 더 읽어 본다. 거기서도 못 읽으면 비워 둔다.
   if(boxes.length===9)return boxes.map(()=>({text:''}));
   assert.equal(boxes.length,6);
   return ['100,000','100,000','0',...last].map(text=>({text}))
  }});
  return r.ledger.map(row=>row.x)
 };
 assert.deepEqual(await run(['100,000','100,000','0']),[100000,null]);
 assert.deepEqual(await run(['100,000','100,000','0'],true),[100000,null]);
 assert.deepEqual(await run(['100,000','100,0001','0']),[null,null]);
 assert.deepEqual(await run(['100,000','','0']),[null,null]);
});

test('집행 현황에서 초과 지출은 실제 음수 잔액과 일치할 때만 제안한다',async()=>{
 const rows=['-46,000','−46,000','46,000','-4,600','△46,000'].map((left,i)=>[
  cell(0,'운영비',i*40),cell(255,'연수비',i*40),
  ...['240,000','286,000','119.17',left,'0'].map((t,k)=>({x:540+k*100,x2:590+k*100,h:18,y:i*40,t}))]);
 const out=await readBudget(null,1000,220,{readTable:async()=>({rows})});
 assert.deepEqual(out.ledger.map(r=>[r.b,r.x]),[[240000,286000],[240000,286000],[null,null],[null,null],[null,null]]);
 assert.equal(out.ledger[0].left,-46000)
});

test('제목이 잘린 요구금액 화면은 품목 합계와 사업별 합계까지 맞아야 한다',()=>{
 const rows=[['세부사업','예산현액','예산잔액','요구금액'],['가상 사업','100,000','항목','운영비','재료비','60,000','-390','12,000'],
 ['합계','60,000','-390','12,000'],['품목','수량','단가','금액'],['1','연필','2','5,000','10,000'],['2','공책','1','2,000','2,000']]
 .map((r,i)=>r.map((t,j)=>({x:j*100,x2:j*100+60,y:i*20,h:15,t})));
 const read=()=>budgetFromTable({rows}).fields;
 assert.equal(read().amt,12000);assert.equal(read().allocation,60000);assert.equal(read().date,'');assert.match(read().help,/-390원/);
 rows[5].at(-1).t='8,000';assert.equal(read().amt,0);
 rows[5].at(-1).t='2,000';rows[1].at(-1).t='-12,000';assert.equal(read().amt,0);
});
test('제목이 잘린 요구금액 화면은 첫 품목으로 건명을 제안하고, 날짜가 없다는 것과 사업 경로·잔액을 함께 넘긴다',()=>{
 const make=()=>[['세부사업','예산현액','예산잔액','요구금액'],['가상 사업','100,000','가상 항목','운영비','재료비','60,000','-390','12,000'],
 ['합계','60,000','-390','12,000'],['품목','수량','단가','금액'],['1','연필','2','5,000','10,000'],['2','공책','1','2,000','2,000']]
 .map((r,i)=>r.map((t,j)=>({x:j*100,x2:j*100+60,y:i*20,h:15,t})));
 let rows=make();const read=()=>budgetFromTable({rows}).fields;
 const f=read();
 assert.equal(f.title,'연필 외 1건');assert.match(f.help,/첫 품목을 건명으로 제안했어요/);
 assert.equal(f.undated,true);assert.equal(f.date,'');
 assert.deepEqual(f.path,{unit:'가상 사업',project:'가상 항목',leaf:'재료비'});
 assert.equal(f.balance,-390,'초과한 잔액은 음수 그대로');
 // 사업 줄과 합계 줄의 잔액이 다르게 읽히면 잔액을 숫자로 넘기지 않는다.
 rows[2][2].t='-890';assert.equal('balance' in read(),false);
 rows=make();rows.splice(5,1);assert.equal(read().title,'연필','품목이 하나면 그 이름만');
 rows=make();rows[4][1].t='1';assert.equal(read().title,'재료비','품목 이름을 못 읽으면 산출내역');assert.match(read().help,/건명은 원본을 확인해 주세요/);
});
test('낱말이 아닌 꼴로 읽힌 사업 이름만 바로잡고, 진짜 이름은 비슷해도 바꾸지 않는다',()=>{
 for(const [read,want] of [['교육복지무선지원','교육복지우선지원'],['학생맞출통합지원','학생맞춤통합지원'],['태불릿 구입','태블릿 구입'],['통학차랑 운영비','통학차량 운영비'],
  ['학교문영비','학교운영비'],['물업일범 제작','졸업앨범 제작'],['특서활동운영','독서활동운영'],['독서논을 활성화','독서논술 활성화'],['사제동병 활동','사제동행 활동'],
  ['체험버스(입차)','체험버스(임차)'],['급식(직명)','급식(직영)'],['지원금(출액)','지원금(총액)']])assert.equal(budgetWords(read),want,read);
 for(const real of ['교내 연주비','연구학교 운영','연계학교 운영','독도교육 주간','특수교육 운영','복지관 협력','창문 영상 제작','차량 임차','직영 급식','총액 배분','입차 관리 시스템','목적사업비'])assert.equal(budgetWords(real),real,real);
});
test('품의 화면과 명세서는 사업의 윗단계와 사용처를 따로 넘긴다',()=>{
 const f=proposal().fields;
 assert.deepEqual(f.path,{unit:'과학교육운영',project:'과학실험 활성화',leaf:'실험 재료 구입'});
 const s=statement();
 assert.deepEqual(s.path,{unit:'과학교육지원',above:['교과 활동','기본적 교육활동']});assert.equal(s.vendor,'(주)예시상사');
 assert.match(statement({people:2}).vendor,/^\(주\)예시상사 외 1곳$/);
});
test('흐리게 읽힌 품목 머리칸이 있어도 요구금액 화면을 품의로 본다',()=>{
 const rows=[['세부사업','예산현액','예산잔액','요구금액'],['가상 사업','100,000','가상 항목','운영비','재료비','60,000','-390','12,000'],
  ['합계','60,000','-390','12,000'],['품목','수랑','난위','예싱금액'],['1','연필','2','5,000','10,000'],['2','공책','1','2,000','2,000']]
  .map((r,i)=>r.map((t,j)=>({x:j*100,x2:j*100+60,y:i*20,h:15,t})));
 const f=budgetFromTable({rows}).fields;
 assert.equal(f?.kind,'품의');assert.equal(f.amt,12000);assert.equal(f.balance,-390);
});
test('품의 화면의 사업 이름 칸은 다른 인식기로 한 번 더 읽어 쓴다',async()=>{
 const asked=[];
 const table=()=>({rows:[row(40,[100,'세부사업'],[500,'세부항목'],[900,'원가통계비목'],[1300,'산출내역']),
  row(80,[100,'가상활둥운영'],[500,'가상 항목'],[900,'운영비'],[1300,'재료 구입']),row(120,[100,'합계'])]});
 const reads=['가상활동운영','가상항목','운영비','재료 구입'];
 let seen;
 await readBudget(new Uint8Array(4),1600,300,{readTable:async()=>seen=table(),readBudgetCells:async(p,w,h,boxes)=>{asked.push(boxes.length);return boxes.map((_,i)=>({text:reads[i]||''}))}});
 assert.equal(asked[0],4);
 assert.deepEqual(seen.rows[1].map(c=>c.again),['가상활동운영',undefined,undefined,undefined],'글자가 같으면 띄어쓰기가 나은 처음 것을 둔다');
});
test('집행표: 표 선이 글자로 붙거나 앞쪽만 잘려 읽힌 금액을 바로 읽는다',async()=>{
 const at=(y,n,...v)=>[cell(0,'운영비',y),cell(255,n,y),...v.map((t,k)=>({x:540+k*100,x2:590+k*100,h:18,y,t}))];
 const rows=[at(0,'교구','800,000|','300,000]','37','500,000','0'),at(40,'버스','1,000,000','400,000','40','600,000','0')];
 const out=await readBudget(null,1000,200,{readTable:async()=>({rows}),readBudgetCells:async(p,w,h,boxes)=>boxes.map(()=>({text:''}))},true);
 assert.deepEqual(out.ledger.map(r=>[r.n,r.b,r.x]),[['교구',800000,300000],['버스',1000000,400000]]);
});
test('집행표: 아홉 칸을 더 읽어도 맞는 합이 하나뿐일 때만 넣는다',async()=>{
 const rows=[[cell(0,'운영비',0),cell(255,'인쇄비',0),...['50,000','20,460','40','29,520','0'].map((t,k)=>({x:540+k*100,x2:590+k*100,h:18,y:0,t}))]];
 const run=async nine=>{const sizes=[];
  const r=await readBudget(null,1000,200,{readTable:async()=>({rows}),readBudgetCells:async(p,w,h,boxes)=>{sizes.push(boxes.length);
   if(boxes.length===9)return nine.map(text=>({text}));
   if(boxes.length===6)return ['50,000','20,460','29,520','50,000','20,480','29,520'].map(text=>({text}));
   return boxes.map(()=>({text:''}))}},true);
  return [r.ledger[0].b,r.ledger[0].x,sizes.slice(-2)]};
 assert.deepEqual(await run(['50,000','20,480','29,520','50,000','20,480','29,520','50,000','20,480','29,520']),[50000,20480,[6,9]]);
 assert.deepEqual(await run(['50,000','','29,520','','','','','','']),[null,null,[6,9]],'한 번만 맞으면 비워 둔다');
});
// 이름은 한 글자만 틀려도 다른 사업이 된다. 아래 이름과 잘못 읽힌 글은 모두 지어낸 것이다.
test('품의 화면의 머리칸이 깨져 읽혀도 사업 이름 칸을 다시 읽는다',async()=>{
 const rows=()=>[row(0,[20,'품의번호 00001']),row(20,[20,'제목 가상 물품 구입']),row(40,[20,'*요구일자 2026-12-08']),
  row(60,[100,'세브오어'],[500,'세브하모'],[900,'원고토게'],[1300,'산초배역'],[1700,'메사며'],[1900,'예사자'],[2100,'요구근']),
  row(80,[100,'하늘반운영'],[500,'새쌈키우기'],[900,'운영비'],[1300,'무지게 만들기'],[1700,'50,000'],[1900,'20,000'],[2100,'30,000']),
  row(100,[100,'합계'],[1700,'50,000'],[1900,'20,000'],[2100,'30,000'])];
 const seen=[];
 const names=['하늘반운영','새싹키우기','운영비','무지개 만들기'];
 const out=await readBudget(new Uint8Array(4),2300,300,{readTable:async()=>({rows:rows(),digits:rows()}),readBudgetCells:async(p,w,h,boxes)=>{seen.push(boxes.length);return boxes.map(b=>({text:names[Math.round((b.cx-100)/400)],sure:.9}))}});
 assert.equal(seen[0],4,'머리칸을 못 읽어도 이름 네 칸을 다시 읽는다');
 assert.deepEqual(out.fields.bizNames,['하늘반운영','새싹키우기','무지개 만들기','운영비']);
});
const voteTable=()=>({rows:[row(40,[100,'세부사업'],[500,'세부항목'],[900,'원가통계비목'],[1300,'산출내역']),row(80,[100,'하늘반운영'],[500,'저학낸군 놀이'],[900,'운영비'],[1300,'재료 구입']),row(120,[100,'합계'])]});
const voteRead=async reads=>{let seen;const sizes=[],at={};
 await readBudget(new Uint8Array(4),1600,300,{readTable:async()=>seen=voteTable(),readBudgetCells:async(p,w,h,boxes)=>{sizes.push(boxes.length);
  return boxes.map(b=>{const k=Math.round((b.cx-100)/400),n=at[k]=(at[k]??-1)+1;return {text:k===1?reads[n]??reads.at(-1):['하늘반운영','','운영비','재료 구입'][k],sure:.9}})}});
 return {again:seen.rows[1][1].again,low:!!seen.rows[1][1].low,sizes}};
test('이름 칸은 두 번 읽어 다르면 더 읽어 가장 많이 나온 글자를 쓴다',async()=>{
 const one=await voteRead(['저학낸군 놀이','저학년군 놀이','저학년군놀이','저학년군 놀이','저학면군 놀이']);
 assert.equal(one.again,'저학년군 놀이');assert.equal(one.low,false);
 assert.deepEqual(one.sizes,[4,4,3],'같게 읽힌 세 칸은 더 읽지 않는다');
 const same=await voteRead(['저학년군 놀이']);
 assert.equal(same.again,'저학년군 놀이');assert.deepEqual(same.sizes,[4,4]);
});
test('집행표의 이름도 대조해 읽고, 갈리면 흐림으로 남긴다',async()=>{
 const at=(y,n)=>[cell(0,'운영비',y),cell(255,n,y),...['80,000','30,000','37','50,000','0'].map((t,k)=>({x:540+k*100,x2:590+k*100,h:18,y,t}))];
 const run=async reads=>{let n=0;const r=await readBudget(null,1000,200,{readTable:async()=>({rows:[at(0,'저학낸군')]}),readBudgetCells:async(p,w,h,boxes)=>boxes.map(b=>({text:Math.abs(b.cx-299)<2?reads[n++]??'':''}))},true);return [r.ledger[0].n,!!r.ledger[0].low,r.ledger[0].b]};
 assert.deepEqual(await run(['저학낸군','저학년군','저학년군','저학년군','저학면군']),['저학년군',false,80000]);
 assert.deepEqual(await run(['저학년군','저학년군']),['저학년군',false,80000]);
 assert.deepEqual((await run(['저학낸군','저학년군','저학면군','저학년군','저학낸군'])).slice(1),[true,80000]);
});
test('여러 번 읽어도 갈리는 글자는 정하지 않고 흐리다고 알린다',async()=>{
 const r=await voteRead(['저학낸군 놀이','저학년군 놀이','저학면군 놀이','저학년군 놀이','저학낸군 놀이']);
 assert.equal(r.low,true);
});
