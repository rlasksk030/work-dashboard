'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {glyphs,settle,mendUrls}=require('../app/url-read.cjs');
// 글자마다 크기가 다른 틀을 그린 그림. 숫자 0은 숫자 너비로 높고, o는 낮고, O는 높고 넓다.
const size=c=>c==='0'?[14,20]:c==='o'?[13,15]:c==='O'?[20,20]:c==='1'?[7,20]:/[2-9]/.test(c)?[14,20]:/[A-Z]/.test(c)?[17,20]:/[bdfhkl]/.test(c)?[12,21]:/[gpqy]/.test(c)?[13,21]:/[ij]/.test(c)?[4,20]:/[a-z]/.test(c)?[13,15]:c==='.'?[3,3]:c===':'?[3,13]:[10,20];
function draw(rows,{underline=false,dark=false,shift=0}={}){
  const width=1200,height=rows.length*40+20,px=new Uint8Array(width*height).fill(dark?30:250),lines=[];
  rows.forEach((text,n)=>{
    let x=20;const base=n*40+36;
    for(const c of text){
      const [w,h]=size(c),down=/[gpqy]/.test(c)?6:0;
      // 속이 빈 글자: 양옆 세로 획, 위 가로 획은 왼쪽 반, 아래 가로 획은 오른쪽 반
      for(let y=base-h+down;y<base+down;y++)for(let q=x;q<x+w;q++)
        if(q<x+2||q>=x+w-2||y===base-h+down&&q<=x+w/2||y===base+down-1&&q>=x+w/2-1)px[y*width+q]=dark?220:60;
      x+=w+2;
    }
    if(underline)for(let q=20;q<x-2;q++)for(const y of [base+2,base+3])px[y*width+q]=60;
    lines.push({x:20+shift,y:base-22,w:x-22,h:30});
  });
  return {px,width,height,lines};
}
const read=(real,seen,opt)=>{const p=draw(real,opt);return mendUrls(p.lines.map((l,i)=>({...l,text:seen[i]})),p.px,p.width,p.height).map(l=>l.text)};
const ID='1Ab0o0Ofor7Test0nly00o0OOzz9k',HEAD='https://docs.google.com/spreadsheets/d/';
const worst=t=>t.replace(/[0O]/g,'o'),zeros=t=>t.replace(/[oO]/g,'0');
test('주소의 숫자 0과 영문 o·O를 그림에서 잰 크기로 원본과 똑같이 가린다',()=>{
  for(const opt of [{},{underline:true},{dark:true},{shift:1}])for(const wrong of [worst,zeros,t=>t])
    assert.deepEqual(read([HEAD,ID,'edit?gid=1000000002#gid=1000000002'],[HEAD,wrong(ID),wrong('edit?gid=1000000002#gid=1000000002')],opt),[HEAD,ID,'edit?gid=1000000002#gid=1000000002']);
  // 한 줄에 모두 든 주소
  assert.deepEqual(read([HEAD+ID],[worst(HEAD+ID)]),[HEAD+ID]);
});
test('글자 수가 그림과 다르거나 견줄 글자가 없으면 읽은 그대로 두고 어림으로 바꾸지 않는다',()=>{
  const miss=worst(ID).slice(1);assert.deepEqual(read([HEAD,ID],[HEAD,miss]),[HEAD,miss]);
  // 견줄 낮은 글자나 높은 글자가 없다
  assert.deepEqual(settle('oo0',[{w:14,h:20},{w:13,h:15},{w:14,h:20}]),{text:'oo0',left:3});
  // 높이가 두 쪽의 가운데이거나 너비가 0과 O의 사이면 정하지 않는다
  const cells=[{w:14,h:20},{w:14,h:20},{w:13,h:15},{w:13,h:15}];
  assert.deepEqual(settle('78aco',[...cells,{w:14,h:17.6}]),{text:'78aco',left:1});
  assert.deepEqual(settle('78aco',[...cells,{w:16.5,h:20}]),{text:'78aco',left:1});
  assert.deepEqual(settle('78aco',[...cells,{w:14,h:20}]),{text:'78ac0',left:0});
  // 바탕과 글자가 거의 같은 흐린 그림
  const p=draw([HEAD,ID]);p.px.fill(200);assert.deepEqual(mendUrls(p.lines.map((l,i)=>({...l,text:[HEAD,worst(ID)][i]})),p.px,p.width,p.height).map(l=>l.text),[HEAD,worst(ID)]);
  assert.deepEqual(glyphs(p.px,p.width,p.height,p.lines[0]),[]);
});
test('주소가 아닌 줄은 건드리지 않는다',()=>{
  const rows=['1000o','abcoo'];assert.deepEqual(read(rows,['1ooo0','abc00']),['1ooo0','abc00']);
  // 주소 아래라도 빈칸이나 한글이 섞인 줄, 주소 뒤에 글이 더 있는 줄
  assert.deepEqual(read([HEAD+'a','78 o0'],[HEAD+'a','78 oo']),[HEAD+'a','78 oo']);
  const p=draw([HEAD+ID]);const t=worst(HEAD+ID)+') 확인';assert.equal(mendUrls([{...p.lines[0],text:t}],p.px,p.width,p.height)[0].text,t);
  assert.deepEqual(mendUrls([{text:HEAD+'oo'},null].filter(Boolean),p.px,p.width,p.height).map(l=>l.text),[HEAD+'oo']);
});
