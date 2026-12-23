'use strict';
// PDF에서 얻은 글자 조각을 표의 칸에 놓는 부분과, 업무배정표에서 사람을 뽑는 부분을 가상 자료로 확인합니다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {place,loose,joined}=require('../app/pdf-table.cjs');
const word=(x,y,t,w=t.length*10,h=10)=>({x,y,w,h,t});
// 줄 2 × 칸 3, 왼쪽 칸은 두 줄에 걸쳐 합쳐져 있다.
const layout={R:2,C:3,top:100,bottom:160,left:0,right:300,list:[
  {top:0,bottom:1,left:0,right:0,x:0,y:100,w:100,h:60},
  {top:0,bottom:0,left:1,right:1,x:100,y:100,w:100,h:30},{top:0,bottom:0,left:2,right:2,x:200,y:100,w:100,h:30},
  {top:1,bottom:1,left:1,right:1,x:100,y:130,w:100,h:30},{top:1,bottom:1,left:2,right:2,x:200,y:130,w:100,h:30}]};
test('글자를 하나씩 따로 놓는 PDF도 붙여 읽고, 벌어진 곳에서만 띄어 쓴다',()=>{
  assert.equal(joined([word(0,0,'교'),word(10,0,'무'),word(20,0,'부'),word(40,0,'부'),word(50,0,'장')]),'교무부 부장');
  assert.deepEqual(loose([word(0,0,'성명'),word(120,0,'담당 업무'),word(0,20,'김가람'),word(120,20,'교육과정')]),[['성명','담당 업무'],['김가람','교육과정']]);
});
test('표의 칸에 글자를 놓고, 합쳐진 칸은 걸친 줄마다 같은 값을 넣는다',()=>{
  const rows=place([word(20,60,'예시초등학교 업무분장표'),word(30,125,'교무부'),word(110,110,'김가람'),word(210,105,'교육과정'),word(210,117,'학사 일정'),
    word(110,140,'이나래'),word(210,140,'학적'),word(10,180,'※ 가상 자료')],layout);
  assert.deepEqual(rows,[['예시초등학교 업무분장표'],['교무부','김가람','교육과정 학사 일정'],['교무부','이나래','학적'],['※ 가상 자료']]);
});
test('선은 있어도 글자가 칸에 들지 않으면 줄로 읽는다',()=>{
  assert.deepEqual(place([word(0,300,'표 밖의 글'),word(0,320,'둘째 줄')],layout),[['표 밖의 글'],['둘째 줄']]);
  assert.deepEqual(place([],null),[]);
});
// 화면 코드에서 사람을 뽑는 부분만 꺼내 확인한다.
const html=fs.readFileSync(path.join(__dirname,'../app/index.html'),'utf8');
const ctx={};vm.createContext(ctx);
vm.runInContext(html.slice(html.indexOf('//DUTYREAD-START'),html.indexOf('//DUTYREAD-END'))+';this.dutyFromRows=dutyFromRows;this.dutyGroup=dutyGroup',ctx);
const plain=v=>JSON.parse(JSON.stringify(v));
test('업무배정표: 순·구분·담당자 꼴의 머리줄, 띄어 쓴 이름, 괄호가 붙은 이름을 읽고 부서 묶음을 채운다',()=>{
  const people=plain(ctx.dutyFromRows([['2027.3.1.자 예시초등학교 업무분장계획'],['순','구분','담당자','담당 업무','비고'],
    ['1','교감','김 가 람','교무 관리',''],['2','3-1','이나래(부장)','생활 교육','상담실'],['3','주무관','박다온','지출','행정실'],['4','영양사','최라온','급식','식생활관'],['5','미화원','공석','청소','']]));
  assert.deepEqual(people,[{n:'김가람',pos:'교감',g:'교원',work:'교무 관리',room:''},{n:'이나래',pos:'3-1',g:'교원',work:'생활 교육',room:'상담실'},
    {n:'박다온',pos:'주무관',g:'행정실',work:'지출',room:'행정실'},{n:'최라온',pos:'영양사',g:'급식실',work:'급식',room:'식생활관'}]);
});
test('업무배정표: 부서 칸이 있으면 그 값을 쓰고, 이어지는 줄의 업무는 위 사람에게 잇는다. 같은 이름의 다른 사람은 합치지 않는다',()=>{
  const people=plain(ctx.dutyFromRows([['부서','직위','성명','담당업무'],['교무부','부장','한가온','학사 일정'],['교무부','','','교직원 회의'],['교무부','부장','한가온','학사 일정'],
    ['연구부','교사','서나루','연수'],['행정실','주무관','한가온','계약']]));
  assert.deepEqual(people.map(x=>[x.n,x.g,x.work]),[['한가온','교무부','학사 일정, 교직원 회의'],['서나루','연구부','연수'],['한가온','행정실','계약']]);
});
test('업무배정표: 머리줄이 없으면 이름처럼 생긴 칸이 많은 열을 이름으로 보고, 사람이 없으면 빈 목록',()=>{
  assert.deepEqual(plain(ctx.dutyFromRows([['김가람','교육과정 운영과 학사 일정'],['이나래','생활기록부 관리']])).map(x=>[x.n,x.work]),[['김가람','교육과정 운영과 학사 일정'],['이나래','생활기록부 관리']]);
  assert.deepEqual(plain(ctx.dutyFromRows([['안내','다음 주에 알려 드립니다']])),[]);
  assert.deepEqual(plain(ctx.dutyFromRows([['한 줄짜리 글']])),[]);
  assert.equal(ctx.dutyGroup('돌봄전담사',''),'돌봄·늘봄');assert.equal(ctx.dutyGroup('','행정실'),'행정실');assert.equal(ctx.dutyGroup('기타',''),'');
});
