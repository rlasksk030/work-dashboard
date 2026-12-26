'use strict';
// 손글씨 쪽지 읽기의 그림 계산과 숫자 채우기. 가상 값만 쓴다.
const test=require('node:test'),assert=require('node:assert/strict');
const {forDetect,tightBox,findLines,forRead,decode,inRows,alike,mendLine,mendDigits}=require('../app/hand-read.cjs');

test('줄 찾기 모델에 넣을 그림은 32의 배수 크기로, 긴 변이 한도를 넘지 않게 줄인다',()=>{
  const w=2000,h=900,px=new Uint8Array(w*h).fill(255);
  const {data,nw,nh}=forDetect(px,w,h);
  assert.equal(nw%32,0);assert.equal(nh%32,0);assert.ok(nw<=1280&&nh<=1280);
  assert.equal(data.length,3*nw*nh);
  // 흰 바탕은 세 채널 모두 (1-평균)/편차
  assert.ok(Math.abs(data[0]-(1-0.485)/0.229)<1e-4);
  assert.ok(Math.abs(data[2*nw*nh]-(1-0.406)/0.225)<1e-4);
});

test('기운 점 묶음을 감싸는 네모는 기울기와 길이를 되찾는다',()=>{
  const a=5*Math.PI/180,pts=[];
  for(let s=-100;s<=100;s+=4)for(const t of [-10,10])pts.push([300+s*Math.cos(a)-t*Math.sin(a),200+s*Math.sin(a)+t*Math.cos(a)]);
  const b=tightBox(pts);
  assert.ok(Math.abs(b.cx-300)<1&&Math.abs(b.cy-200)<1);
  assert.ok(Math.abs(Math.atan2(b.uy,b.ux)-a)<0.02);
  assert.ok(Math.abs(b.w-201)<3&&Math.abs(b.h-21)<3,JSON.stringify(b));
  // 세로로 선 묶음도 가로 쪽을 줄 방향으로 본다
  const v=tightBox([[10,10],[14,10],[10,90],[14,90]]);
  assert.ok(v.ux>0.9&&v.w<v.h);
});

test('확률 그림에서 글 줄 두 개를 찾아 원래 그림 자리로 옮기고, 옅은 얼룩은 버린다',()=>{
  const nw=320,nh=160,prob=new Float32Array(nw*nh);
  const fill=(x0,y0,x1,y1,v)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)prob[y*nw+x]=v};
  fill(20,20,220,36,0.9);fill(40,80,300,98,0.8);fill(250,130,270,140,0.35);fill(5,150,7,152,0.9);
  const lines=findLines(prob,nw,nh,640,320).sort((a,b)=>a.cy-b.cy);
  assert.equal(lines.length,2);
  assert.ok(Math.abs(lines[0].cx-239)<4&&Math.abs(lines[0].cy-55)<4,JSON.stringify(lines[0]));
  // 모델이 칠한 것보다 바깥으로 넓힌다
  assert.ok(lines[0].w>400&&lines[0].h>32);
  assert.ok(lines[1].cy>lines[0].cy);
});

test('기운 줄을 펴서 높이 48로 옮기면 글자 획이 가운데에 반듯이 놓인다',()=>{
  const w=400,h=200,px=new Uint8Array(w*h).fill(255),a=6*Math.PI/180;
  // 기운 검은 띠(가운데 선)
  for(let s=-150;s<=150;s+=0.5)for(let t=-3;t<=3;t+=0.5){const x=Math.round(200+s*Math.cos(a)-t*Math.sin(a)),y=Math.round(100+s*Math.sin(a)+t*Math.cos(a));px[y*w+x]=0}
  const {data,W,tall}=forRead(px,w,h,{cx:200,cy:100,ux:Math.cos(a),uy:Math.sin(a),w:320,h:40});
  assert.equal(tall,48);assert.equal(W,384);assert.equal(data.length,3*W*48);
  const at=(i,j)=>data[j*W+i];
  for(const i of [20,190,360]){assert.ok(at(i,24)<-0.8,'가운데는 검정 '+i);assert.ok(at(i,6)>0.8&&at(i,42)>0.8,'위아래는 흰색 '+i)}
});

test('글자별 확률을 글로 바꿀 때 빈칸과 이어진 같은 글자를 하나로 친다',()=>{
  const chars=['가','나','1'],C=5,seq=[0,1,1,0,1,2,2,0,3,4,0];
  const probs=new Float32Array(seq.length*C);
  seq.forEach((c,t)=>{probs[t*C+c]=0.9});
  const got=decode(probs,seq.length,C,chars);
  // 0은 빈칸, 5번째(글자표 밖)는 띄어쓰기
  assert.equal(got.text,'가가나1');
  assert.ok(Math.abs(got.sure-0.9)<1e-6);
  assert.equal(decode(new Float32Array(2*C).fill(0),2,C,chars).text,'');
});

test('찾은 조각은 위에서 아래로, 같은 줄이면 왼쪽부터 놓는다',()=>{
  const b=(cx,cy)=>({cx,cy,ux:1,uy:0,w:100,h:30});
  const rows=inRows([b(400,104),b(100,300),b(120,100),b(300,205)]);
  assert.deepEqual(rows.map(r=>r.map(x=>x.cx)),[[120,400],[300],[100]]);
  // 5도 기운 쪽지에서 같은 줄의 오른쪽 조각은 더 아래에 있다
  const a=5*Math.PI/180,t=(cx,cy)=>({cx,cy,ux:Math.cos(a),uy:Math.sin(a),w:200,h:30});
  assert.equal(inRows([t(100,100),t(500,135),t(100,160)]).length,2);
});

test('두 글이 얼마나 같은지는 띄어쓰기를 빼고 잰다',()=>{
  assert.equal(alike('교육과정 수요조사','교육 과정수요조사'),1);
  assert.ok(alike('교육과정 수요조사 제출','교육과정 수요조사 제불')>0.85);
  assert.ok(alike('교육과정 수요조사 제출','저혼근 끼지 교요 제블')<0.5);
  assert.equal(alike('','가'),0);
});

test('빠뜨린 날짜·시각 숫자는 같은 줄을 읽은 인쇄 글자 인식기의 숫자로 채운다',()=>{
  assert.equal(mendLine('월 2일금까지 교육과정 수요조사 제출','3월 12일(금)까지 교육과정 수요조사 제출'),'3월 12일금까지 교육과정 수요조사 제출');
  assert.equal(mendLine('수요일 5시 도서실에서 협의회 있습니다','수요일 15시 도서실 에서 협의회 있습니다'),'수요일 15시 도서실에서 협의회 있습니다');
  assert.equal(mendLine('4월 리일 3시 3분 강당 과학 체험 한마당','4월 21일13시30분 강당 과학체험한마당'),'4월 21일 13시 30분 강당 과학 체험 한마당');
  assert.equal(mendLine('내일 교시 후 교무실로 와 주세요','내일 2 교시 후 교무실론 와 쥬 세요'),'내일 2교시 후 교무실로 와 주세요');
});

test('기운 쪽지: 한 줄의 오른쪽 조각이 다음 줄의 왼쪽 조각보다 아래에 있어도 같은 줄로 묶는다',()=>{
  const t=5*Math.PI/180,ux=Math.cos(t),uy=Math.sin(t);
  // 오른쪽으로 갈수록 내려가는 쪽지. 줄 간격 30, 오른쪽 조각은 400만큼 떨어져 35 아래에 있다.
  const piece=(name,x,line)=>({name,cx:x,cy:100+line*30+(x-100)*Math.tan(t),ux,uy,w:120,h:30});
  const rows=inRows([piece('1왼',100,0),piece('2왼',100,1),piece('1오',500,0),piece('2오',500,1),piece('3왼',100,2)]);
  assert.deepEqual(rows.map(r=>r.map(b=>b.name).join('+')),['1왼+1오','2왼+2오','3왼']);
});
test('아주 긴 줄은 오른쪽을 자르지 않고 가로로 눌러 담는다',()=>{
  // 가로 6000, 세로 40짜리 줄의 맨 오른쪽에만 검은 막대가 있다. 높이 48로 옮기면 가로가 7200이라 한도(2400)를 넘는다.
  const w=6100,h=60,px=new Uint8Array(w*h).fill(255);
  for(let y=10;y<50;y++)for(let x=5900;x<6040;x++)px[y*w+x]=0;
  const {data,W,tall}=forRead(px,w,h,{cx:3050,cy:30,ux:1,uy:0,w:6000,h:40});
  assert.equal(W,2400);
  const dark=x=>data[Math.floor(tall/2)*W+x]<0;
  assert.ok(dark(W-40),'줄의 오른쪽 끝이 담겨야 한다');assert.ok(!dark(100));
  // 보통 줄은 전과 같이 비율 그대로 옮긴다
  assert.equal(forRead(px,w,h,{cx:500,cy:30,ux:1,uy:0,w:800,h:40}).W,960);
});
test('숫자 채우기는 자리가 아니라 글이 닮은 줄과 짝을 짓는다(사진에서는 인쇄 쪽 줄 네모가 커져 옆줄과 겹친다)',()=>{
  const hand=[{text:'내일 교시 후 교무실로 와 주세요',x:895,y:725,w:583,h:91},{text:'체험학습 결과보고서 금요일까지',x:907,y:822,w:589,h:91}];
  const print=[
    {text:"내일 2교시 후 2 무닐으 와 주서 '행개 소.'앰",x:910,y:583,w:2110,h:236},
    {text:"니험학습 결 과보고서금요일까지 '거반반랑 하다 3",x:922,y:677,w:2052,h:240},
  ];
  // 가운데 높이만 보면 첫 줄(771)은 둘째 인쇄 줄(797)에 더 가깝다
  const out=mendDigits(hand,print);
  assert.equal(out[0].text,'내일 2교시 후 교무실로 와 주세요');assert.equal(out[0].mended,true);
  assert.equal(out[1].text,'체험학습 결과보고서 금요일까지');
  // 세로로 겹치지 않거나 글이 닮지 않은 줄의 숫자는 가져오지 않는다
  assert.equal(mendDigits([{text:'내일 교시 후 교무실로',x:0,y:0,w:500,h:80}],[{text:'내일 2교시 후 교무실로',x:0,y:400,w:500,h:80}])[0].text,'내일 교시 후 교무실로');
  assert.equal(mendDigits([{text:'월 일 회의',x:0,y:0,w:500,h:80}],[{text:'3월 12일 운동장 체육 대회 안내문 배부',x:0,y:0,w:900,h:80}])[0].text,'월 일 회의');
  assert.deepEqual(mendDigits([],[{text:'3월',x:0,y:0,w:9,h:9}]),[]);
  assert.equal(mendDigits([{text:'월 일',x:0,y:0,w:9,h:9}],[])[0].text,'월 일');
});
test('숫자를 채울 때 지키는 선: 같은 길이로 읽은 숫자, 범위를 벗어난 숫자, 어긋난 줄은 건드리지 않는다',()=>{
  // 둘 다 두 자리로 읽었으면 손글씨 쪽을 둔다
  assert.equal(mendLine('6월 30일까지 제출','6월 36일까지 제출'),'6월 30일까지 제출');
  // 36일, 131분은 없는 날짜·시각이다
  assert.equal(mendLine('6월 3일까지 제출 바랍니다','6월 36일 까지 제출 바랍니다'),'6월 3일까지 제출 바랍니다');
  assert.equal(mendLine('강당 3분 뒤','강당 131분 뒤'),'강당 3분 뒤');
  // 숫자 앞에 다른 글자가 남아 있으면 줄이 어긋난 것이다
  assert.equal(mendLine('방과후 수강 인원 월 5일까지 회신','방과후 수강 이원 얼15일까지 회신'),'방과후 수강 인원 월 5일까지 회신');
  // 날짜가 아닌 글자는 그대로
  assert.equal(mendLine('체험학습 결과보고서 금요일까지','체험학습 결과보고서 금요일까지'),'체험학습 결과보고서 금요일까지');
  assert.equal(mendLine('도서실 책 반납','7서술 책 반낭'),'도서실 책 반납');
  // ‘수요일’을 인쇄 쪽이 ‘수6일’로 잘못 읽어도 한글을 숫자로 바꾸지 않는다
  assert.equal(mendLine('수요일 5시 도서실에서 협의회','수6일 15시 도서실에서 협의회'),'수요일 15시 도서실에서 협의회');
  assert.equal(mendLine('금요일까지 제출','금12일까지 제출'),'금요일까지 제출');
  // 숫자처럼 생기지 않은 한글은 숫자로 바꾸지 않는다(인쇄 쪽이 그 글자를 빠뜨렸을 뿐이다)
  assert.equal(mendLine('수요조사 체험 일','수요조사 체  23일'),'수요조사 체험 일');
  assert.equal(mendLine('시 3일 오후 시','11시이3일오)15시'),'11시 3일 오후 시');
  assert.equal(mendLine('30일 일','730)24일'),'30일 일');
  // 앞의 숫자에 붙어 다른 수가 되면 안 된다
  assert.equal(mendLine('9시 월 5시 시','9시 17월 5| 13시'),'9시 월 5시 시');
  assert.equal(mendLine('1월 시','1|23시'),'1월 시');
  assert.equal(mendLine('4월 리일 13시','4월 21일 13시'),'4월 21일 13시');
  // 인쇄 쪽에서 띄어 쓴 숫자(목록 번호 ‘1 5일’)를 한 수로 잇지 않는다. 숫자와 단위 사이의 빈칸은 괜찮다.
  assert.equal(mendLine('5일까지 제출','1 5일까지 제출'),'5일까지 제출');
  assert.equal(mendLine('2월 3일','1 2월 3일'),'2월 3일');
  assert.equal(mendLine('3시 회의','1 3시 회의'),'3시 회의');
  assert.equal(mendLine('회의 5일','회의 1 5일'),'회의 5일');
  assert.equal(mendLine('인원 월 5일까지 회신','인원 1 월 5일까지 회신'),'인원 1월 5일까지 회신');
  // 바르게 읽은 ‘내일’, ‘매일’, ‘즉시’를 숫자로 바꾸지 않는다
  assert.equal(mendLine('내일 3시 회의','11일 3시 회의'),'내일 3시 회의');
  assert.equal(mendLine('매일 점검','12일 점검'),'매일 점검');
  assert.equal(mendLine('즉시 제출','12시 제출'),'즉시 제출');
  // 인쇄 쪽이 ‘월’만 틀리게 읽고 그 앞 숫자는 두 쪽이 같으면, 뒤의 숫자는 날의 것이다
  assert.equal(mendLine('3월 2일금까지 교육과정','3훨 12일(금)아지 교육 라정'),'3월 12일금까지 교육과정');
  assert.equal(mendLine('4월 리일 13시 30분 강당','4절 21일 13시30분 강당'),'4월 21일 13시 30분 강당');
  assert.equal(mendLine('13시 분 강당','13서 30분 강당'),'13시 30분 강당');
  // 앞 숫자가 인쇄 쪽에 없으면(‘>훨 12일’) 그 1이 달의 것일 수 있다. 달 숫자가 손글씨 쪽에도 없을 때도 같다.
  assert.equal(mendLine('3월 2일금까지','>훨 12일(금) 까지'),'3월 2일금까지');
  assert.equal(mendLine('1월 5일까지','얼15일까지'),'1월 5일까지');
  assert.equal(mendLine('인원 월 5일까지 회신','인원 1걸5일까지 회신'),'인원 월 5일까지 회신');
  assert.equal(mendLine('',''),'');
});

test('바깥 검토에서 나온 틀린 날짜: 다른 단위, 기간 표시, 붙어 읽힌 글자, 보통 낱말은 건드리지 않는다',()=>{
  // 인쇄 쪽이 다른 단위로 읽었거나(‘3년’), 틀린 글자와 숫자가 붙어 있으면(‘1얼15일’) 그 숫자가 날의 것인지 알 수 없다
  assert.equal(mendLine('3월 일까지 제출','3년 25일까지 제출'),'3월 일까지 제출');
  assert.equal(mendLine('2월 일 체험','2반 5일 체험'),'2월 일 체험');
  assert.equal(mendLine('1월 5일까지 회신','1얼15일까지 회신'),'1월 5일까지 회신');
  // 물결·줄표·빗금 뒤의 숫자는 기간의 끝이나 날짜의 일부다. 앞쪽을 모르는 채로 옮기지 않는다
  assert.equal(mendLine('3월 일 제출','3월 ~15일 제출'),'3월 일 제출');
  assert.equal(mendLine('3월 일 제출','3월 1-15일 제출'),'3월 일 제출');
  assert.equal(mendLine('일까지 제출','3/15일까지 제출'),'일까지 제출');
  // 숫자처럼 생긴 한글이라도 낱말 속이나 줄 첫머리의 글자는 숫자가 아니다. 앞 단위 바로 뒤일 때만 바꾼다
  assert.equal(mendLine('정리 일까지 제출','정21일까지 제출'),'정리 일까지 제출');
  assert.equal(mendLine('어린이 일 행사 안내','어린15일 행사 안내'),'어린이 일 행사 안내');
  assert.equal(mendLine('이 일 처리 바람','12일 처리 바람'),'이 일 처리 바람');
  assert.equal(mendLine('4월 리일 13시','4월 21일 13시'),'4월 21일 13시');
  assert.equal(mendLine('13시 리분 강당','13시 21분 강당'),'13시 21분 강당');
  // 띄어 읽힌 때의 봐주기는 그대로다
  assert.equal(mendLine('3월 2일금까지','3훨 12일(금)아지'),'3월 12일금까지');
});
test('둘째 바깥 검토의 틀린 날짜: 끝자리만 같은 다른 수, 다르게 읽은 숫자, 부스러기 옆의 1, 달력에 없는 날과 시각',()=>{
  // 앞 숫자가 통째로 같을 때만 뒤 숫자를 옮긴다
  assert.equal(mendLine('3월 일 연수','13훨 12일 연수'),'3월 일 연수');
  assert.equal(mendLine('1시 분','11서 52분'),'1시 분');
  // 손글씨 쪽이 읽은 숫자가 인쇄 쪽 숫자에 들어 있지 않으면 빠뜨린 것이 아니라 다르게 읽은 것이다
  assert.equal(mendLine('3월 5일 연수','3월 17일 연수'),'3월 5일 연수');
  assert.equal(mendLine('3월 2일','3월 12일'),'3월 12일');
  // 괄호·세로줄 옆의 숫자: 손글씨 쪽이 읽었으면 그쪽을 믿고, 붙어 있는 1은 세로줄일 수 있다
  assert.equal(mendLine('3월 5일','3월 (15일'),'3월 5일');
  assert.equal(mendLine('3월 5일','3월 |15일'),'3월 5일');
  assert.equal(mendLine('3월 일','3월 |15일'),'3월 일');
  assert.equal(mendLine('3월 일','3월 (25일'),'3월 25일');
  // 달력에 없는 날과 시각은 만들지 않는다
  assert.equal(mendLine('4월 2일 연수','4월 31일 연수'),'4월 2일 연수');
  assert.equal(mendLine('2월 일','2월 30일'),'2월 일');
  assert.equal(mendLine('2월 일','2월 29일'),'2월 29일');
  assert.equal(mendLine('시 30분','24시 30분'),'시 30분');
  assert.equal(mendLine('만기일','만21일'),'만기일');
  // 한 인쇄 줄의 날짜는 한 줄에만, 같은 단의 줄과 짝짓는다
  const b=(text,y,x=0,h=20)=>({text,y,x,w:130,h});
  assert.deepEqual(mendDigits([b('3월 2일 연수',0),b('3월 5일 연수',30)],[b('3월 12일 연수',0,0,50)]).map(l=>l.text),['3월 12일 연수','3월 5일 연수']);
  assert.deepEqual(mendDigits([b('3월 2일 연수',20,200)],[b('3월 15일 연수',20),b('3월 12일 연수',20,200)]).map(l=>l.text),['3월 12일 연수']);
});
test('두 인식기가 글은 같게 읽고 숫자만 다르게 읽었으면 확인을 받는다',()=>{
  const {settleNote}=require('../app/read-capture.cjs');
  const line=text=>[{text,x:0,y:0,w:400,h:30}];
  const print={text:'2029년 6월 18일 14:00 교육과정 운영 협의회',sure:65,lines:[]};
  assert.deepEqual(settleNote(print,line('2029년 6월 19일 14:00 교육과정 운영 협의회')),{text:print.text,hand:false,check:true});
  assert.deepEqual(settleNote(print,line('2029년6월18일14:00교육과정운영협의회')),{text:print.text,hand:false});
  // 숫자가 같아도 뜻을 뒤집는 글자(‘실시’와 ‘미실시’)나 요일이 한쪽만 다르면 확인을 받는다.
  for(const [a,b] of [['2029년 6월 19일 14시 전 교직원 교육과정 운영 협의회 실시','2029년 6월 19일 14시 전 교직원 교육과정 운영 협의회 미실시'],
    ['2029년 6월 18일 월요일 14시 전 교직원 교육과정 운영 협의회','2029년 6월 18일 화요일 14시 전 교직원 교육과정 운영 협의회'],
    ['2029년 6월 18일(월) 14시 전 교직원 교육과정 운영 협의회 참석 가능','2029년 6월 18일(월) 14시 전 교직원 교육과정 운영 협의회 참석 불가능'],
    ['2029년 6월 18일(월) 14시 전 교직원 교육과정 운영 협의회 안내','2029년 6월 18일(화) 14시 전 교직원 교육과정 운영 협의회 안내']]){
    assert.deepEqual(settleNote({text:a,sure:65,lines:[]},line(b)),{text:a,hand:false,check:true},b);
  }
  const same='2029년 6월 18일 월요일 14시 전 교직원 교육과정 운영 협의회 실시';
  assert.deepEqual(settleNote({text:same,sure:65,lines:[]},line(same.replace(/ /g,''))),{text:same,hand:false});
});
test('두 인식기가 때와 뜻을 바꾸는 말을 다르게 읽었으면 숫자가 같아도 확인을 받는다',()=>{
  const {settleNote}=require('../app/read-capture.cjs');
  const line=text=>[{text,x:0,y:0,w:400,h:30}];
  // 확인 없이 등록될 수 있는 것은 {hand:false}이고 check가 없는 결과뿐이다.
  const pair=(a,b)=>{const r=settleNote({text:a,sure:65,lines:[]},line(b));return r.check===true||r.hand===true};
  assert.ok(pair('2029년 6월 18일 오전 10시 교육과정 운영 협의회','2029년 6월 18일 오후 10시 교육과정 운영 협의회'));
  assert.ok(pair('2029년 6월 21일 2시 교육과정 운영 협의회','2029년 6월 21일 2시 반 교육과정 운영 협의회'));
  assert.ok(pair('2029년 6월 21일 2시 교육과정 운영 협의회 안내입니다','2029년 6월 21일 2시 교육과정 운영 협의회 취소입니다'));
  assert.ok(pair('2029년 6월 21일 3교시 공개 수업 참관 안내','2029년 6월 21일 3시 공개 수업 참관 안내'));
  // 띄어쓰기만 다른 것은 같은 글이다.
  assert.ok(!pair('2029년 6월 18일 오후 2시 반 교육과정 운영 협의회','2029년6월18일오후2시반교육과정운영협의회'));
});
test('숫자 채우기: 달이 서로 다르거나 달력에 없는 날이 되면 그 줄은 하나도 채우지 않는다',()=>{
  assert.equal(mendLine('4월 일 행사','5월 27일 행사'),'4월 일 행사');
  assert.equal(mendLine('월 일 행사','4월 31일 행사'),'월 일 행사');
  assert.equal(mendLine('2027년 2월 일 회의','2027년 2월 29일 회의'),'2027년 2월 일 회의');
  assert.equal(mendLine('2028년 2월 일 회의','2028년 2월 29일 회의'),'2028년 2월 29일 회의');
  // 달·시를 채울 때 뒤의 날·분이 두 쪽에서 다르면 같은 날짜·시각이 아니다. 채운 달에 없는 날이 될 때도 채우지 않는다.
  assert.equal(mendLine('월 31일 행사','4월 30일 행사'),'월 31일 행사');
  assert.equal(mendLine('월 25일 행사','4월 27일 행사'),'월 25일 행사');
  assert.equal(mendLine('시 30분 회의','3시 50분 회의'),'시 30분 회의');
  assert.equal(mendLine('월 31일 행사','4월 행사'),'월 31일 행사');
  assert.equal(mendLine('월 27일 행사','4월 27일 행사'),'4월 27일 행사');
  assert.equal(mendLine('시 30분 회의','3시 30분 회의'),'3시 30분 회의');
  // 한 줄에 연도가 여럿이면 날짜 바로 앞의 연도를 본다.
  assert.equal(mendLine('2028년 계획 2029년 2월 일','2028년 계획 2029년 2월 29일'),'2028년 계획 2029년 2월 일');
  assert.equal(mendLine('2029년 계획 2028년 2월 일','2029년 계획 2028년 2월 29일'),'2029년 계획 2028년 2월 29일');
  assert.equal(mendLine('3월 일 행사','13월 15일 행사'),'3월 일 행사');
  assert.equal(mendLine('3시 분 회의','5시 30분 회의'),'3시 분 회의');
  // 같은 달·같은 시의 숫자는 전처럼 채운다.
  assert.equal(mendLine('월 일 행사','4월 30일 행사'),'4월 30일 행사');
  assert.equal(mendLine('4월 일 행사','4월 27일 행사'),'4월 27일 행사');
  assert.equal(mendLine('13시 분 회의','13시 30분 회의'),'13시 30분 회의');
  // 똑같은 손글씨 두 줄이 인쇄 한 줄에서 같은 거리에 있으면 어느 줄의 날짜인지 알 수 없다.
  const b=(text,y,h=20)=>({text,y,x:0,w:160,h});
  assert.deepEqual(mendDigits([b('3월 일 연수',0),b('3월 일 연수',30)],[b('3월 12일 연수',0,50)]).map(l=>l.text),['3월 일 연수','3월 일 연수']);
  // 뚜렷이 더 가까운 줄이 있으면 그 줄에만 채운다.
  assert.deepEqual(mendDigits([b('3월 일 연수',0),b('3월 일 연수',60)],[b('3월 12일 연수',0,30)]).map(l=>l.text),['3월 12일 연수','3월 일 연수']);
});
test('줄 짝짓기: 같은 글이 두 줄이거나 좌우로 나눠 쓴 쪽지에서 옆줄의 날짜를 가져오지 않는다',()=>{
  const texts=(hand,print)=>mendDigits(hand,print).map(l=>l.text);
  // 인쇄 쪽 첫 줄의 네모가 두 줄을 다 덮고 있다. 둘째 줄은 더 가까운 둘째 인쇄 줄과 짝짓는다
  assert.deepEqual(texts(
    [{text:'월 일 회의',x:100,y:100,w:300,h:50},{text:'월 일 회의',x:100,y:160,w:300,h:50}],
    [{text:'3월 12일 회의',x:100,y:90,w:300,h:130},{text:'4월 20일 회의',x:100,y:155,w:300,h:60}]),['3월 12일 회의','4월 20일 회의']);
  // 같은 높이에 좌우 두 단
  assert.deepEqual(texts(
    [{text:'월 일 출장',x:50,y:100,w:200,h:50},{text:'월 일 출장',x:600,y:100,w:200,h:50}],
    [{text:'3월 10일 출장',x:50,y:100,w:200,h:50},{text:'4월 20일 출장',x:600,y:100,w:200,h:50}]),['3월 10일 출장','4월 20일 출장']);
  // 인쇄 쪽 한 줄의 날짜를 두 줄에 넣지 않는다. 두 줄이 똑같고 거리도 같으면 어느 줄의 날짜인지 알 수 없어 둘 다 비워 둔다.
  assert.deepEqual(texts(
    [{text:'월 일 회의',x:100,y:100,w:300,h:50},{text:'월 일 회의',x:100,y:160,w:300,h:50}],
    [{text:'3월 12일 회의',x:100,y:90,w:300,h:130}]),['월 일 회의','월 일 회의']);
  assert.deepEqual(texts(
    [{text:'월 일 회의',x:100,y:100,w:300,h:50},{text:'월 일 회의',x:100,y:160,w:300,h:50}],
    [{text:'3월 12일 회의',x:100,y:90,w:300,h:80}]),['3월 12일 회의','월 일 회의']);
  // 숫자가 다른 두 줄이 똑같이 닮았고 거리도 같으면 어느 쪽인지 알 수 없다
  assert.deepEqual(texts(
    [{text:'월 일 회의',x:100,y:100,w:300,h:50}],
    [{text:'3월 12일 회의',x:100,y:80,w:300,h:50},{text:'4월 20일 회의',x:100,y:120,w:300,h:50}]),['월 일 회의']);
});
test('손글씨 읽기가 실패했거나 줄을 못 찾았으면, 또렷하지 않은 글을 확인 없이 쓰게 두지 않는다',()=>{
  const {settleNote}=require('../app/read-capture.cjs');
  const print={text:'2027.04.15 회의',sure:45,lines:[]};
  assert.deepEqual(settleNote(print,null),{text:'2027.04.15 회의',hand:false,check:true});
  assert.deepEqual(settleNote(print,[]),{text:'2027.04.15 회의',hand:false,check:true});
  assert.deepEqual(settleNote(null,null),{text:'',hand:false});
  // 두 인식기가 같게 읽었으면 인쇄 글자다
  assert.deepEqual(settleNote({text:'운영 회의 안내입니다',sure:60,lines:[]},[{text:'운영 회의 안내입니다',x:0,y:0,w:9,h:9}]),{text:'운영 회의 안내입니다',hand:false});
  // 다르게 읽었으면 손글씨 읽기의 글을 쓰고, 빠진 숫자는 채운다
  assert.deepEqual(settleNote({text:'3훨 12일 겨의',sure:40,lines:[{t:'3훨 12일 겨의',x:0,y:0,w:200,h:30}]},[{text:'3월 2일 회의 안내',x:0,y:0,w:200,h:30}]),{text:'3월 12일 회의 안내',hand:true});
});
test('줄은 자리로 짝을 짓고, 멀리 떨어진 줄의 숫자는 가져오지 않는다',()=>{
  const hand=[{text:'월 2일까지 제출',x:10,y:100,w:300,h:40},{text:'수요일 5시 협의회',x:10,y:200,w:300,h:40}];
  const print=[{text:'3월 12일까지 제출',x:12,y:104,w:290,h:34},{text:'수요일 15시 협의회',x:12,y:420,w:290,h:34}];
  const out=mendDigits(hand,print);
  assert.equal(out[0].text,'3월 12일까지 제출');assert.equal(out[0].mended,true);
  assert.equal(out[1].text,'수요일 5시 협의회');assert.equal(out[1].mended,undefined);
  assert.deepEqual(mendDigits(hand,[]).map(l=>l.text),hand.map(l=>l.text));
});

test('함께 넣은 모델과 글자표가 정해 둔 파일 그대로다',()=>{
  const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
  const dir=path.join(__dirname,'..','app','ocr-models'),sha=f=>createHash('sha256').update(fs.readFileSync(path.join(dir,f))).digest('hex');
  assert.equal(sha('ko-det.onnx'),'a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d');
  assert.equal(sha('ko-rec.onnx'),'92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08');
  const chars=fs.readFileSync(path.join(dir,'ko-dict.txt'),'utf8').split(/\r?\n/).filter(c=>c.length);
  assert.equal(chars.length,11945);
  for(const c of ['가','힣','0','9','(',':'])assert.ok(chars.includes(c),c);
  assert.ok(chars.every(c=>[...c].length===1),'한 줄에 한 글자');
  assert.match(fs.readFileSync(path.join(dir,'LICENSE'),'utf8'),/Apache License\s+Version 2\.0/);
});
test('숫자를 채워 달력에 없는 날이 생기거나, 달·오전 오후가 다른 줄의 숫자는 채우지 않는다',()=>{
  // 달을 채우든 날을 채우든, 채운 뒤의 날짜가 달력에 없으면 손대지 않는다.
  assert.equal(mendLine('2025년 월 29일 회의','2025년 2월 29일 회의'),'2025년 월 29일 회의');
  assert.equal(mendLine('2027년 월 29일 행사','2027년 2월 29일 행사'),'2027년 월 29일 행사');
  assert.equal(mendLine('2027년 2월 일 회의','2027년 2월 29일 회의'),'2027년 2월 일 회의');
  assert.equal(mendLine('2028년 월 29일 회의','2028년 2월 29일 회의'),'2028년 2월 29일 회의');
  assert.equal(mendLine('2027년 월 28일 회의','2027년 2월 28일 회의'),'2027년 2월 28일 회의');
  // 괄호가 끼어 있어도 앞의 달이 다르면 다른 날짜다.
  assert.equal(mendLine('4월 ( 일) 행사','5월 (27일) 행사'),'4월 ( 일) 행사');
  assert.equal(mendLine('5월 ( 일) 행사','5월 (27일) 행사'),'5월 ( 27일) 행사');
  // 오전·오후가 다르면 다른 시각이다.
  assert.equal(mendLine('오후 2시 분 회의','오전 2시 50분 회의'),'오후 2시 분 회의');
  assert.equal(mendLine('오후 2시 분 회의','오후 2시 50분 회의'),'오후 2시 50분 회의');
  // 달과 날 사이에 어떤 괄호가 끼어 있어도 평년 2월 29일은 만들지 않는다.
  for(const [l,r] of ['〈〉','【】','<>','〔〕','[]','()'])assert.equal(mendLine(`2027년 월 ${l}29일${r}`,`2027년 2월 ${l}29일${r}`),`2027년 월 ${l}29일${r}`,l);
  assert.equal(mendLine('2028년 월 〈29일〉','2028년 2월 〈29일〉'),'2028년 2월 〈29일〉');
  for(const mid of ['중','말','중 (','말일'])assert.equal(mendLine(`2027년 월 ${mid} 29일`,`2027년 2월 ${mid} 29일`),`2027년 월 ${mid} 29일`,mid);
  assert.equal(mendLine('2028년 월 중 29일','2028년 2월 중 29일'),'2028년 2월 중 29일');
  // 달과 날 사이에 세로줄·가운뎃점·조사가 끼어 있어도 앞의 달이 다르면 다른 날짜다.
  for(const mid of ['|','·','-','중','은','은 (','【'])assert.equal(mendLine(`4월 ${mid} 일 회의`,`5월 ${mid}27일 회의`),`4월 ${mid} 일 회의`,mid);
  assert.equal(mendLine('4월 | 일 회의','4월 |27일 회의'),'4월 | 27일 회의');
  // 새벽·아침·AM·PM도 다르면 다른 시각이다.
  assert.equal(mendLine('오후 2시 분','새벽 2시 50분'),'오후 2시 분');
  assert.equal(mendLine('PM 2시 분','AM 2시 50분'),'PM 2시 분');
});
test('두 인식기가 열리는지를 다르게 읽었으면(진행과 중지) 글이 길어 거의 같아 보여도 확인을 받는다',()=>{
  const {settleNote}=require('../app/read-capture.cjs');
  const line=text=>[{text,x:0,y:0,w:400,h:30}];
  const a='2029년 6월 18일 14시 전 교직원 대상 교육과정 운영 관련 업무 협의회 진행';
  for(const end of ['중지','보류','중단'])assert.deepEqual(settleNote({text:a,sure:65,lines:[]},line(a.slice(0,-2)+end)),{text:a,hand:false,check:true},end);
  const b=a.slice(0,-2)+'실시';
  assert.deepEqual(settleNote({text:b,sure:65,lines:[]},line(b.slice(0,-2)+'중단')),{text:b,hand:false,check:true});
  for(const [x,y] of [['가능','곤란'],['참석','결석']]){const t=a.slice(0,-2)+x;assert.deepEqual(settleNote({text:t,sure:65,lines:[]},line(a.slice(0,-2)+y)),{text:t,hand:false,check:true},y)}
  assert.deepEqual(settleNote({text:a,sure:65,lines:[]},line(a.replace(/ /g,''))),{text:a,hand:false});
  // 한글로 적은 시각·날짜가 다를 때도 마찬가지다(‘오후 두 시’와 ‘오후 세 시’).
  const base='2029년 6월 10일 전 교직원 대상 교육과정 운영 관련 업무 협의회 ';
  for(const [x,y] of [['오후 두 시','오후 세 시'],['오후 한 시 반','오후 두 시 반'],['오후 두시','오후 다섯시'],['내일 오후','모레 오후'],['둘째 주 회의','셋째 주 회의'],['이십일 회의','이십이일 회의'],['시행','미시행']])
    assert.deepEqual(settleNote({text:base+x,sure:65,lines:[]},line(base+y)),{text:base+x,hand:false,check:true},x+' / '+y);
  assert.deepEqual(settleNote({text:base+'오후 두 시',sure:65,lines:[]},line((base+'오후 두 시').replace(/ /g,''))),{text:base+'오후 두 시',hand:false});
});
test('채워서 없는 날짜·시각이 생기거나 달이 서로 다르면 숫자를 채우지 않는다(긴 공백, 오전 18시, 주차·요일이 낀 다른 달)',()=>{
  // 2027년에는 2월 29일이 없다. 달과 날 사이의 공백·괄호가 길어도 한 날짜로 본다.
  assert.equal(mendLine('2027년 월  (  29일)','2027년 2월  (  29일)'),'2027년 월  (  29일)');
  assert.equal(mendLine('2027년 월 ( 29일)','2027년 2월 ( 29일)'),'2027년 월 ( 29일)');
  assert.equal(mendLine('2028년 월  (  29일)','2028년 2월  (  29일)'),'2028년 2월  (  29일)');
  // 오전·오후가 붙은 시각은 1~12시만 있다.
  assert.equal(mendLine('오전 시 회의','오전 18시 회의'),'오전 시 회의');
  assert.equal(mendLine('오후 시 회의','오후 00시 회의'),'오후 시 회의');
  assert.equal(mendLine('오후 시 회의','오후 3시 회의'),'오후 3시 회의');
  // 달과 날 사이에 ‘1주차 수요일’이 끼어 있어도 달이 다르면 날을 빌려 오지 않는다.
  assert.equal(mendLine('4월 1주차 수요일 일 회의','5월 1주차 수요일 27일 회의'),'4월 1주차 수요일 일 회의');
  assert.equal(mendLine('4월 1주차 수요일 일 회의','4월 1주차 수요일 27일 회의'),'4월 1주차 수요일 27일 회의');
});
test('또렷하지 않은 캡처: 두 인식기의 글이 한 글자라도 다르면 원본 확인을 받는다(‘한다’와 ‘안 한다’, PM과 AM)',()=>{
  const {settleNote}=require('../app/read-capture.cjs');
  const head='2029년 6월 14일 전 교직원 대상 교육과정 운영 관련 업무 협의회 ';
  const read=(a,b)=>settleNote({text:head+a,sure:65,lines:[]},[{text:head+b,sure:91,x:0,y:0,w:900,h:40}]);
  assert.deepEqual(read('14시 회의를 한다','14시 회의를 안 한다'),{text:head+'14시 회의를 한다',hand:false,check:true});
  assert.deepEqual(read('2:00 PM','2:00 AM'),{text:head+'2:00 PM',hand:false,check:true});
  assert.deepEqual(read('14시 회의를 한다','14시 회의를 한다'),{text:head+'14시 회의를 한다',hand:false});
  // 띄어쓰기와 문장부호만 다른 것은 같은 글이다.
  assert.deepEqual(read('14시, 회의를 한다.','14시 회의를한다'),{text:head+'14시, 회의를 한다.',hand:false});
  assert.deepEqual(read('14시 회의를 합니다','14시 회의를 함니다'),{text:head+'14시 회의를 합니다',hand:false,check:true});
});
