'use strict';
// 내 자료를 두 PC에서 맞추는 규칙을 가상 자료로 확인한다. 통신은 하지 않는다.
const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../app/own-merge.cjs');
// 가상 PC 한 대: 화면의 항목(items)과 장부(led)를 들고, 드라이브 문서(drive.doc)와 맞춘다.
const pc=()=>({items:{},led:{}});
function sync(p,drive,now,opt={}){
 const s=M.stamp(p.led,p.items,now,opt.fresh);
 if(M.risky(s.gone,s.alive)&&!opt.allow&&!opt.fresh)return {hold:s.gone};
 const there=drive.doc?M.remote(drive.doc):Object.create(null);
 assert.notEqual(there,null);assert.notEqual(there,'newer');
 const r=M.merge(s.led,s.data,there,now,opt.held);
 for(const k of r.drop)delete p.items[k];
 for(const k of Object.keys(r.put))p.items[k]=r.put[k];
 p.led=JSON.parse(JSON.stringify(r.led));
 if(r.write||!drive.doc){drive.doc=JSON.parse(JSON.stringify(r.doc));drive.writes=(drive.writes||0)+1}
 return {...r,skipped:s.skipped};
}
const todo=(id,title,more={})=>({id,cal:'me',date:'2031-03-04',time:'',title,kind:'마감',done:false,...more});
const memo=(id,text)=>({id,text,at:'2031-03-04T00:00:00.000Z'});

test('한 PC에서 넣은 할 일과 메모가 다른 PC에 그대로 생기고, 다시 맞춰도 바뀌는 것이 없다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['e:a1']=todo('a1','가정통신문 확인');a.items['m:n1']=memo('n1','회의 3시');
 sync(a,drive,1000);
 const r=sync(b,drive,2000);
 assert.deepEqual(Object.keys(r.put).sort(),['e:a1','m:n1']);
 assert.deepEqual(b.items,a.items);
 const writes=drive.writes;
 assert.equal(sync(a,drive,3000).write,false);assert.equal(sync(b,drive,4000).write,false);
 assert.equal(drive.writes,writes,'바뀐 것이 없으면 드라이브를 다시 쓰지 않는다');
});
test('두 PC에 따로 있던 자료는 지우지 않고 합친다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['e:a1']=todo('a1','학교 PC에서 적은 일');b.items['e:b1']=todo('b1','노트북에서 적은 일');
 sync(a,drive,1000);sync(b,drive,2000);sync(a,drive,3000);
 assert.deepEqual(Object.keys(a.items).sort(),['e:a1','e:b1']);assert.deepEqual(a.items,b.items);
});
test('같은 항목을 양쪽에서 고치면 나중에 고친 쪽이 남는다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['e:x']=todo('x','처음');sync(a,drive,1000);sync(b,drive,1100);
 a.items['e:x']=todo('x','학교 PC에서 고침');b.items['e:x']=todo('x','노트북에서 나중에 고침');
 // 인터넷이 끊긴 채 각자 고친 뒤(a 2000, b 3000) 차례로 맞춘다. 맞추는 순서와 상관없이 나중 것이 남는다.
 const sa=M.stamp(a.led,a.items,2000),sb=M.stamp(b.led,b.items,3000);a.led=sa.led;b.led=sb.led;
 sync(b,drive,4000);sync(a,drive,5000);sync(b,drive,6000);
 assert.equal(a.items['e:x'].title,'노트북에서 나중에 고침');assert.deepEqual(a.items,b.items);
});
test('한쪽에서 지운 항목은 다른 PC에서도 지워지고 되살아나지 않는다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['e:x']=todo('x','지울 일');a.items['e:y']=todo('y','남길 일');sync(a,drive,1000);sync(b,drive,1100);
 delete a.items['e:x'];
 sync(a,drive,2000);
 const r=sync(b,drive,3000);
 assert.deepEqual(r.drop,['e:x']);assert.deepEqual(Object.keys(b.items),['e:y']);
 assert.equal(drive.doc.items['e:x'].d,null,'드라이브에는 지웠다는 표시만 남는다');
 sync(a,drive,4000);sync(b,drive,5000);
 assert.deepEqual(Object.keys(a.items),['e:y']);assert.deepEqual(Object.keys(b.items),['e:y']);
});
test('지운 것보다 나중에 고친 내용이 있으면 고친 내용을 남긴다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['e:x']=todo('x','처음');sync(a,drive,1000);sync(b,drive,1100);
 delete a.items['e:x'];a.led=M.stamp(a.led,a.items,2000).led;
 b.items['e:x']=todo('x','나중에 고침');b.led=M.stamp(b.led,b.items,3000).led;
 sync(a,drive,4000);sync(b,drive,5000);sync(a,drive,6000);
 assert.equal(a.items['e:x'].title,'나중에 고침');assert.deepEqual(a.items,b.items);
});
test('시계가 느린 PC에서 고쳐도 방금 받아 본 내용보다 뒤로 적힌다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['e:x']=todo('x','처음');sync(a,drive,900000);
 sync(b,drive,1000);                       // b의 시계는 한참 느리다
 b.items['e:x']=todo('x','느린 PC에서 고침');
 sync(b,drive,2000);sync(a,drive,900500);
 assert.equal(a.items['e:x'].title,'느린 PC에서 고침');
});
test('두 PC에 똑같이 적어 둔 항목은 처음 맞출 때 하나로 본다. 다른 자료가 가리키는 항목은 번호를 바꾸지 않는다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['m:a']=memo('a','같은 메모');a.items['e:a']=todo('a','같은 일');sync(a,drive,1000);
 b.items['m:b']=memo('b','같은 메모');b.items['e:b']=todo('b','같은 일');b.items['e:c']=todo('c','다른 일');
 const r=sync(b,drive,2000,{held:['e:b']});
 assert.deepEqual(Object.keys(b.items).sort(),['e:a','e:b','e:c','m:a'],'메모는 하나로, 가리키는 곳이 있는 일정은 둘 다 남는다');
 assert.ok(r.drop.includes('m:b'));
 assert.equal(drive.doc.items['m:b'],undefined,'올린 적 없는 쌍둥이는 지웠다는 표시도 남기지 않는다');
 // 이미 올라간 항목은 내용이 같아져도 하나로 합치지 않는다(따로 만든 두 항목일 수 있다).
 b.items['e:c']=todo('c','같은 일');sync(b,drive,3000);
 assert.ok(b.items['e:c']&&b.items['e:a']);
});
test('한꺼번에 많이 사라지면 다른 PC에서 지우기 전에 멈추고, 고른 대로 지우거나 다시 받는다',()=>{
 const a=pc(),b=pc(),drive={};
 for(let i=0;i<8;i++)a.items['e:'+i]=todo(String(i),'일 '+i);
 sync(a,drive,1000);sync(b,drive,1100);
 const kept=JSON.stringify(drive.doc);
 for(let i=0;i<6;i++)delete a.items['e:'+i];
 assert.deepEqual(sync(a,drive,2000),{hold:6});
 assert.equal(JSON.stringify(drive.doc),kept,'묻는 동안 드라이브는 그대로');
 const back=pc();back.items={...a.items};back.led=a.led;
 sync(back,drive,3000,{fresh:true});
 assert.equal(Object.keys(back.items).length,8,'다시 받아 오기');
 sync(a,drive,3000,{allow:true});sync(b,drive,4000);
 assert.equal(Object.keys(b.items).length,2,'다른 PC에서도 지우기');
 // 몇 개만 지운 것은 묻지 않는다.
 const c=pc(),d2={};for(let i=0;i<8;i++)c.items['e:'+i]=todo(String(i),'일');sync(c,d2,1000);
 delete c.items['e:0'];delete c.items['e:1'];assert.ok(!sync(c,d2,2000).hold);
});
test('이 PC의 자료가 통째로 비었을 때(새로 깔았을 때)는 드라이브 것을 지우지 않고 받아 온다',()=>{
 const a=pc(),drive={};
 for(let i=0;i<3;i++)a.items['m:'+i]=memo(String(i),'메모 '+i);
 sync(a,drive,1000);
 const again=pc();                          // 장부까지 사라진 같은 PC
 sync(again,drive,2000);
 assert.equal(Object.keys(again.items).length,3);
 assert.ok(Object.values(drive.doc.items).every(x=>x.d));
});
test('지웠다는 표시는 180일 뒤에 치우고, 너무 큰 항목은 이 PC에만 둔다',()=>{
 const a=pc(),drive={};
 a.items['e:x']=todo('x','지울 일');a.items['e:y']=todo('y','남길 일');sync(a,drive,1000);
 delete a.items['e:x'];sync(a,drive,2000);
 assert.ok(drive.doc.items['e:x']);
 sync(a,drive,2000+M.KEEP_GONE+1);
 assert.equal(drive.doc.items['e:x'],undefined);assert.equal(a.led['e:x'],undefined);
 a.items['m:big']=memo('big','가'.repeat(M.MAX_ITEM));
 const r=sync(a,drive,2000+M.KEEP_GONE+2);
 assert.equal(r.skipped,1);assert.equal(drive.doc.items['m:big'],undefined);assert.ok(a.items['m:big']);
 // 큰 항목이 계속 있어도 다른 PC에서 지우라고 하지 않는다.
 assert.equal(sync(a,drive,2000+M.KEEP_GONE+3).skipped,1);
});
test('드라이브 파일의 형식이 다르거나 더 새 판이 쓴 것이면 섞지 않는다',()=>{
 assert.equal(M.remote({items:{}}),null);assert.equal(M.remote('x'),null);
 assert.equal(M.remote({app:'work-dashboard',kind:'own',v:M.VERSION+1,items:{}}),'newer');
 const got=M.remote({app:'work-dashboard',kind:'own',v:1,items:{'e:ok':{t:5,d:{id:'ok'}},'__proto__':{t:5,d:{}},'x:bad':{t:5,d:{}},
  'e:neg':{t:-1,d:{}},'e:arr':{t:5,d:[]},'e:gone':{t:7,d:null}}});
 assert.deepEqual(Object.keys(got).sort(),['e:gone','e:ok']);assert.equal(got['e:gone'].g,1);
 assert.equal(Object.getPrototypeOf(got),null);
});
test('같은 이름의 파일이 둘이면 내용을 모아 하나로 본다',()=>{
 const one=M.remote({app:'work-dashboard',kind:'own',v:1,items:{'e:a':{t:5,d:{id:'a',title:'옛'}},'e:b':{t:5,d:{id:'b'}}}});
 const two=M.remote({app:'work-dashboard',kind:'own',v:1,items:{'e:a':{t:9,d:{id:'a',title:'새'}},'e:c':{t:5,d:null}}});
 const all=M.fold([one,two]);
 assert.equal(all['e:a'].d.title,'새');assert.deepEqual(Object.keys(all).sort(),['e:a','e:b','e:c']);
 assert.deepEqual(M.fold([two,one]),all);
});

test('쓴 돈과 직접 넣은 예산도 다른 PC에 그대로 생기고, 지우면 함께 지워진다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['s:p1']={id:'p1',kind:'work',biz:'가상 사업',title:'색연필',amt:12000,date:'2031-03-04'};
 a.items['b:g1']={id:'g1',kind:'work',name:'가상 사업',b:60000,x0:0};
 sync(a,drive,1000);const r=sync(b,drive,1100);
 assert.deepEqual(Object.keys(r.put).sort(),['b:g1','s:p1']);assert.deepEqual(a.items,b.items);
 delete b.items['s:p1'];sync(b,drive,1200);const back=sync(a,drive,1300);
 assert.deepEqual(back.drop,['s:p1']);assert.deepEqual(Object.keys(a.items),['b:g1']);
});

test('바로가기 같은 하나뿐인 묶음은 나중에 켠 PC가 드라이브의 것을 덮지 않고 받는다',()=>{
 const a=pc(),b=pc(),drive={};
 a.items['u:links']={id:'links',list:[{name:'가상 누리집',url:'https://example.test/'}]};
 sync(a,drive,1000);
 // 노트북에는 처음 깔 때의 바로가기만 있다. 더 나중에 켰어도 학교 PC의 바로가기를 지우지 않는다.
 b.items['u:links']={id:'links',list:[{name:'처음 바로가기',url:'https://start.example.test/'}]};
 const r=sync(b,drive,5000);
 assert.deepEqual(r.put['u:links'].list.map(l=>l.name),['가상 누리집']);
 assert.equal(drive.doc.items['u:links'].d.list[0].name,'가상 누리집');
 // 받은 뒤 이 PC에서 고치면 그때부터는 나중에 고친 쪽이 남는다.
 b.items['u:links']={id:'links',list:[...b.items['u:links'].list,{name:'처음 바로가기',url:'https://start.example.test/'}]};
 sync(b,drive,6000);sync(a,drive,7000);
 assert.deepEqual(a.items['u:links'].list.map(l=>l.name),['가상 누리집','처음 바로가기']);assert.deepEqual(a.items,b.items);
});
// 두 PC가 같은 내용을 본 뒤 따로 고친 상황을 만든다.
function parted(one){
 const a=pc(),b=pc(),drive={};
 a.items['e:1']=one;sync(a,drive,1000);sync(b,drive,1100);
 return {a,b,drive,both(){sync(a,drive,5000);sync(b,drive,5100);assert.deepEqual(a.items,b.items);return a.items['e:1']}};
}
test('같은 할 일의 다른 칸을 두 PC에서 고치면 두 내용을 모두 남긴다',()=>{
 const {a,b,drive,both}=parted(todo('1','강당 점검',{place:'강당',etc:'열쇠 받기'}));
 a.items['e:1']={...a.items['e:1'],title:'강당 음향 점검',etc:undefined};
 b.items['e:1']={...b.items['e:1'],done:true,time:'14:00'};
 sync(a,drive,2000);const r=sync(b,drive,2100);
 assert.deepEqual(r.clash,[]);
 const got=both();
 assert.deepEqual([got.title,got.done,got.time,got.place,'etc' in got],['강당 음향 점검',true,'14:00','강당',false]);
 const writes=drive.writes;sync(a,drive,6000);sync(b,drive,6100);assert.equal(drive.writes,writes,'다시 맞춰도 더 쓰지 않는다');
});
test('같은 칸을 두 PC에서 다르게 고치면 나중 것을 남기고 알린다',()=>{
 for(const order of ['ab','ba']){
  const {a,b,drive,both}=parted(todo('1','점검'));
  a.items['e:1']={...a.items['e:1'],title:'먼저 고친 제목',place:'도서실'};b.items['e:1']={...b.items['e:1'],title:'나중 고친 제목'};
  // 고친 시각은 그 PC에서 맞추기를 한 때로 적힌다. 인터넷이 늦게 이어져도 나중에 고친 쪽이 이긴다.
  const s=p=>M.stamp(p.led,p.items,p===a?2000:2100).led;a.led=s(a);b.led=s(b);
  const [p,q]=order==='ab'?[a,b]:[b,a];
  sync(p,drive,3000);const r=sync(q,drive,3100);
  assert.deepEqual(r.clash,[{k:'e:1',name:'나중 고친 제목'}],order);
  assert.deepEqual([both().title,a.items['e:1'].place],['나중 고친 제목','도서실'],order);
 }
});
test('한 PC에서 지우고 다른 PC에서 고쳤으면 고친 내용을 남기고 알린다',()=>{
 for(const late of ['edit','delete']){
  const {a,b,drive,both}=parted(todo('1','점검'));
  delete a.items['e:1'];b.items['e:1']={...b.items['e:1'],title:'점검 시각 바뀜'};
  let r;if(late==='edit'){sync(a,drive,2000);r=sync(b,drive,2100)}else{sync(b,drive,2000);r=sync(a,drive,2100)}
  assert.deepEqual(r.clash,[{k:'e:1',kept:1,name:'점검 시각 바뀜'}],late);assert.equal(both().title,'점검 시각 바뀜',late);
 }
 // 상대가 고친 것을 받아 본 뒤에 지웠으면 지운 것이 맞다. 고치지 않은 PC의 사본 때문에 되살아나지도 않는다.
 const {a,b,drive}=parted(todo('1','점검'));
 a.items['e:1']={...a.items['e:1'],title:'고침'};sync(a,drive,2000);sync(b,drive,2100);
 delete b.items['e:1'];sync(b,drive,2200);assert.deepEqual(sync(a,drive,2300).clash,[]);
 assert.deepEqual([a.items,b.items],[{},{}]);
});
test('칸별 기록이 없는 예전 장부는 지금처럼 나중 것을 남기고, 다음부터 칸별로 합친다',()=>{
 const {a,b,drive,both}=parted(todo('1','점검'));
 for(const p of [a,b])for(const k in p.led)delete p.led[k].b;
 a.items['e:1']={...a.items['e:1'],title:'먼저'};b.items['e:1']={...b.items['e:1'],done:true};
 sync(a,drive,2000);assert.deepEqual(sync(b,drive,2100).clash,[]);
 assert.deepEqual([both().title,a.items['e:1'].done],['점검',true]);
 assert.ok(a.led['e:1'].b&&b.led['e:1'].b);
});
