'use strict';
// 캡처 속 표의 선과 글 줄 찾기. 그림은 이 검사에서 점을 찍어 만든 가상 그림입니다.
// 실제 캡처에서 이름이 틀리게 들어가던 까닭(글자의 가로획이 선으로 잡힘, 한 글자만 남은 줄, 빈칸의 헛글자, 아주 옅은 선)을 지킵니다.
const test=require('node:test'),assert=require('node:assert/strict');
const {rules,derule,boxes,bands,prose,words}=require('../app/capture-table.cjs');
const W=400,H=300;
const blank=()=>new Uint8Array(W*H).fill(255);
const hline=(p,y,a,b,v=40)=>{for(let x=a;x<b;x++)p[y*W+x]=v};
const vline=(p,x,a,b,v=40)=>{for(let y=a;y<b;y++)p[y*W+x]=v};
const block=(p,x,y,w,h,v=20)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)p[j*W+i]=v};
// 네 줄 세 칸짜리 표의 선
const sheet=(v=40)=>{const p=blank();for(const y of [20,100,180,260])hline(p,y,20,381,v);for(const x of [20,200,380])vline(p,x,20,261,v);return p};

test('표의 선만 선으로 보고, 글자의 가로획이 이어진 줄과 칸 안에 떠 있는 줄은 선으로 보지 않는다',()=>{
  const p=sheet();
  // 글자의 가로획이 옆 글자와 흐릿하게 이어진 줄: 진한 획과 옅은 틈이 번갈아 나온다.
  for(let x=40;x<180;x++)p[140*W+x]=(x-40)%16<12?30:200;
  // 칸 안에 떠 있는 고른 줄(밑줄처럼): 양 끝이 세로선에 닿지 않고, 가장 긴 선의 절반보다 짧다.
  hline(p,220,60,170,30);
  const l=rules(p,W,H);
  assert.deepEqual(l.h.map(x=>x.at),[20,100,180,260]);
  assert.deepEqual(l.v.map(x=>x.at),[20,200,380]);
  // 선으로 확인된 줄만 지운다. 글자의 획은 남는다.
  const out=derule(p,W,H);
  assert.equal(out[100*W+120],255,'표의 선은 지운다');
  assert.equal(out[140*W+45],30,'글자의 가로획은 남긴다');
  assert.equal(out[220*W+100],30,'칸 안의 밑줄도 남긴다');
  const b=boxes(l);
  assert.equal(b.R,3);assert.equal(b.C,2);
});
test('엑셀 화면처럼 선이 아주 옅은 표는 기준을 넉넉히 주면 모든 선을 찾는다',()=>{
  const p=sheet(232);
  assert.equal(rules(p,W,H).h.length,0,'보통 기준으로는 보이지 않는 선');
  const l=rules(p,W,H,90,246);
  assert.deepEqual(l.h.map(x=>x.at),[20,100,180,260]);
  assert.deepEqual(l.v.map(x=>x.at),[20,200,380]);
});
test('칸 안의 글 줄을 나눠 찾는다: 빈칸은 빈 목록, 선 자국과 점은 버리고, 한 글자 안의 틈은 한 줄로 묶는다',()=>{
  const p=blank(),box={x:30,y:30,w:160,h:120};
  assert.deepEqual(bands(p,W,box,24),[],'빈칸');
  // 선을 지우고 남은 가느다란 자국과 점
  hline(p,32,30,190,100);block(p,100,140,3,2);
  assert.deepEqual(bands(p,W,box,24),[],'자국과 점만 있는 칸도 빈칸');
  // 두 줄: 첫 줄은 두 글자, 둘째 줄은 한 글자. 첫 줄 글자에는 받침 위의 좁은 틈이 있다.
  block(p,50,44,22,12);block(p,50,59,22,9);block(p,80,44,22,24);
  block(p,60,84,22,24);
  const got=bands(p,W,box,24);
  assert.equal(got.length,2);
  assert.deepEqual(got.map(b=>[b.x,b.y,b.w,b.h]),[[50,44,52,24],[60,84,22,24]]);
});
test('읽은 낱말을 줄글로 바꿀 때 글자 사이의 좁은 틈은 붙이고 낱말 사이는 띄운다',()=>{
  const row=(line,list)=>list.map(([x,w,t],i)=>['5','1','1','1',String(line),String(i+1),String(x),String(line*40),String(w),'26','90',t].join('\t'));
  const tsv=[...row(1,[[10,26,'교'],[40,26,'육'],[70,52,'과정'],[134,52,'수요'],[190,52,'조사']]),...row(2,[[10,60,'3월'],[82,60,'12일'],[146,40,'(금)']])].join('\n');
  assert.equal(words(tsv).length,2);
  assert.equal(prose(tsv),'교육과정 수요조사\n3월 12일(금)');
});
