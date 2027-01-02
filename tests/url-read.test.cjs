'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {glyphs,settle,readUrls,mendUrls}=require('../app/url-read.cjs');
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
test('글자 수가 그림과 다르거나 견줄 글자가 없으면 분명히 맞는 곳만 고치고 어림으로 바꾸지 않는다',()=>{
  // 맨 앞 글자를 빠뜨렸으면 앞쪽은 읽은 그대로 두고, 뒤에서부터 분명히 들어맞는 글자만 원본대로 고친다.
  const miss=worst(ID).slice(1),got=read([HEAD,ID],[HEAD,miss])[1];
  assert.equal(got,'Aboooofor7Test0nly00o0OOzz9k');
  for(let i=0;i<miss.length;i++)if(got[i]!==miss[i])assert.equal(got[i],ID[i+1],'고친 글자는 모두 원본과 같다');
  // 가운데 글자를 빠뜨려도 한 칸 밀린 자리를 믿고 바꾸지 않는다.
  for(let k=1;k<ID.length-1;k++){
    const real=ID,seen=ID.slice(0,k)+ID.slice(k+1),out=read([HEAD,real],[HEAD,seen])[1];
    assert.equal(out,seen,k+'째 글자를 빠뜨린 주소의 맞던 글자를 바꾸면 안 된다');
  }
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
// 글꼴마다 다른 1·l·I의 모양: 획 하나(bar), 왼쪽 위의 깃(one), 위아래 받침(beam), 아래 오른쪽으로 굽은 끝(hook)
const sticks={bar:(x,h,p)=>p(x,0,3,h),one:(x,h,p)=>{p(x+4,0,3,h);p(x,3,4,3)},beam:(x,h,p)=>{p(x+3,0,3,h);p(x,0,9,2);p(x,h-2,9,2)},hook:(x,h,p)=>{p(x,0,3,h);p(x+3,h-3,3,3)}};
function paint(text,forms){
  // forms: 1·l·I 자리마다 [모양, 높이]. 나머지 글자는 크기만 같은 네모로 그린다.
  const width=900,height=60,px=new Uint8Array(width*height).fill(250);let x=20,k=0;const base=44;
  const fill=(l,t,w,h)=>{for(let y=t;y<t+h;y++)for(let q=l;q<l+w;q++)px[y*width+q]=50};
  for(const c of text){
    if(/[1lI]/.test(c)){const [form,h]=forms[k++];sticks[form](x,h,(l,t,w,q)=>fill(l,base-h+t,w,q));x+=14;continue}
    const [w,h]=size(c),down=/[gpqy]/.test(c)?6:0;fill(x,base-h+down,w,h);x+=w+3;
  }
  return {px,width,height,line:{x:20,y:18,w:x-23,h:34}};
}
test('숫자 1과 영문 l·I를 글자의 모양과 높이로 가리고, 모양이 같으면 바꾸지 않는다',()=>{
  const see=(real,forms,seen)=>{const p=paint(real,forms);return mendUrls([{...p.line,text:seen}],p.px,p.width,p.height)[0].text};
  // 깃이 있는 1, 받침이 있는 I, 끝이 굽은 l (http 뒤의 첫 l은 누리집 이름 속 글자)
  const real='https://ab.example/1IlxTd',forms=[['hook',20],['one',20],['beam',20],['hook',20]];
  for(const wrong of ['https://ab.examp1e/lllxTd','https://ab.exampIe/III'+'xTd',real])assert.equal(see(real,forms,wrong),real);
  // 모두 획 하나이지만 b·d의 높이(24)와 대문자의 높이(20)가 다른 글꼴
  const tall=size;assert.deepEqual(tall('T'),[17,20]);
  // l과 I가 똑같이 생긴 글꼴에서는 1만 가려내고, l과 I는 읽은 그대로 둔다.
  const same=[['bar',20],['one',20],['bar',20],['bar',20]];
  assert.equal(see(real,same,'https://ab.example/llIxTd'),'https://ab.example/1lIxTd'.replace('1lI','1lI'));
  assert.equal(see(real,same,'https://ab.example/1IlxTd'),real);
});
test('두 줄로 나뉜 주소는 잇고, 따로 적은 줄은 잇지 않으며, 주소마다 그림의 자리와 의심스러운 점을 알린다',()=>{
  const at=(text,y,w=300)=>({text,x:20,y,w,h:30}),run=(...rows)=>readUrls(rows,new Uint8Array(1000*400).fill(250),1000,400);
  const wide=at('내일 오후 세 시까지 아래 주소에서 참석 여부를 알려 주세요',0,900);
  // 끝나지 않은 글자(빗금·물음표·같음표)로 멈춘 주소와, 글의 오른쪽 끝까지 찬 주소
  for(const [a,b] of [['https://link.example/Team/','Ab12cd'],['https://link.example/view?id=','Zx90'],['참석: https://link.example/a-','b_c?x=1']]){
    const r=run(wide,at(a,40),at(b,80),at('감사합니다.',120));
    assert.deepEqual(r.lines.map(l=>l.text),[wide.text,a+b,'감사합니다.']);
    assert.deepEqual(r.urls.map(u=>[u.url,u.box,u.rows,u.next]),[[a.replace('참석: ','')+b,{x:20,y:40,w:300,h:70},2,'']]);
  }
  const full=run(wide,at('https://link.example/abcdefghijklmnopqrstuvwxyz0123456789',40,890),at('ABCDEF',80),at('ghij/edit',120));
  assert.equal(full.urls[0].url,'https://link.example/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFghij/edit'.replace('ghij/edit',''));
  assert.equal(full.urls[0].next,'ghij/edit','줄 중간에서 멈춘 다음 줄은 붙이지 않고 물어본다');
  // 줄 중간에서 끝난 주소 아래의 짧은 영문 줄은 붙이지 않고, 원본에 함께 보여 주며 묻는다.
  const maybe=run(wide,at('https://link.example/room7',40),at('Ab12cd',80));
  assert.deepEqual([maybe.lines.length,maybe.urls[0].url,maybe.urls[0].next,maybe.urls[0].box.h],[3,'https://link.example/room7','Ab12cd',70]);
  // 날짜·시각·전화번호·메일·파일·다른 주소는 빗금으로 끝난 주소 아래에 있어도 나머지가 아니다.
  for(const b of ['3-2','2027.3.19.','14:30','063-123-4567','01012345678','t@school.example','plan.hwpx','2.','https://form.example/b','문의: 가온별']){
    const r=run(wide,at('https://link.example/Team/',40),at(b,80));
    assert.deepEqual([r.lines.length,r.urls[0].url,r.urls[0].next],[3,'https://link.example/Team/',''],b);
  }
  // WD-113 7번: 숫자만 적은 줄과 이름표를 붙인 줄은 날짜나 참여 번호일 수 있다. 저절로 붙이지 않고, 확인할 때 보여 주며 묻는다.
  for(const head of ['https://link.example/Team/','https://link.example/view?id=','https://link.example/a-'])
    for(const b of ['20270302','270302','2027030209','123456','4821','09:00~10:00','3.2-3.5','2027-03-02~03-05','ID:guest','PW:ab12']){
      const r=run(wide,at(head,40),at(b,80),at('까지 입력',120));
      assert.deepEqual([r.lines.length,r.urls[0].url,r.urls[0].next,r.urls[0].rows,r.urls[0].box.h],[4,head,b,1,70],head+b);
      // 글자를 읽기만 하고 자리를 모르는 때에도 같다.
      const t=readUrls([head,b].map(text=>({text})),new Uint8Array(0),0,0);
      assert.deepEqual([t.lines.length,t.urls[0].url,t.urls[0].next],[2,head,b],head+b);
    }
  // WD-114 6번: 한두 자리 숫자도 주소의 끝일 수 있다. 글의 오른쪽 끝에서 잘렸어도 저절로 붙이지 않고 물어본다.
  for(const head of [at('https://link.example/Team/',40),at('https://link.example/view?id=',40),at('https://link.example/room',40),at('https://link.example/abcdefghijklmnopqrstuvwxyz0123456789',40,890)])
    for(const b of ['31','7','05'])for(const more of [[],[at('까지 입력',120)]]){
      const r=run(wide,head,at(b,80),...more);assert.deepEqual([r.lines.length,r.urls[0].url,r.urls[0].next,r.urls[0].rows,r.urls[0].box.h],[3+more.length,head.text,b,1,70],head.text+b);
    }
  assert.equal(run(wide,at('https://link.example/Team/',40),at('31',80),at('/edit?tab=2',120)).urls[0].url,'https://link.example/Team/31/edit?tab=2');
  for(const b of ['2.','3)','3.2','9:30','3/2'])assert.equal(run(wide,at('https://link.example/Team/',40),at(b,80)).urls[0].next,'',b);
  // 주소가 글의 오른쪽 끝에서 낱말 가운데를 잘렸거나 그 아래로 주소가 분명히 이어지면 숫자 줄도 주소다. 날짜로 읽히면 그래도 묻는다.
  assert.equal(run(wide,at('https://link.example/abcdefghijklmnopqrstuvwxyz0123456789',40,890),at('48213',80)).urls[0].url,'https://link.example/abcdefghijklmnopqrstuvwxyz012345678948213');
  assert.equal(run(wide,at('https://link.example/abcdefghijklmnopqrstuvwxyz0123456789',40,890),at('20270302',80)).urls[0].next,'20270302');
  assert.equal(run(wide,at('https://link.example/Team/',40),at('48213',80),at('/edit?tab=2',120)).urls[0].url,'https://link.example/Team/48213/edit?tab=2');
  // 숫자가 든 낱말은 지금처럼 잇는다.
  assert.equal(run(wide,at('https://link.example/Team/',40),at('2027spring/',80),at('Ab12',120)).urls[0].url,'https://link.example/Team/2027spring/Ab12');
  // 빗금 하나를 놓친 머리는 바로 세우고, 주소가 아닌 글은 건드리지 않는다.
  assert.deepEqual(run(at('https:/link.example/a',0),at('http//form.example/b',40),at('비율 3:/4 https 안내',80)).lines.map(l=>l.text),['https://link.example/a','http://form.example/b','비율 3:/4 https 안내']);
});
test('읽다가 빠뜨린 글자가 있으면 그 주소에 알림을 단다',()=>{
  const p=draw([HEAD+ID]),line=t=>readUrls([{...p.lines[0],text:t}],p.px,p.width,p.height).urls[0];
  assert.equal(line(HEAD+ID).missed,false);
  assert.equal(line(worst(HEAD+ID)).missed,false);
  assert.equal(line(HEAD+ID.slice(1)).missed,true);
  assert.equal(line(HEAD+ID.slice(0,8)+ID.slice(9)).missed,true);
});
