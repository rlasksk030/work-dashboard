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
test('지웠다는 표시는 오래돼도 남기되 너무 많아지면 오래된 것부터 치우고, 너무 큰 항목은 이 PC에만 둔다',()=>{
 const a=pc(),drive={};
 a.items['e:x']=todo('x','지울 일');a.items['e:y']=todo('y','남길 일');sync(a,drive,1000);
 delete a.items['e:x'];sync(a,drive,2000);
 assert.ok(drive.doc.items['e:x']);
 sync(a,drive,2000+M.KEEP_GONE+1);
 assert.equal(drive.doc.items['e:x'].d,null,'오래 꺼 둔 PC가 돌아올 수 있어 남긴다');
 // 남길 수 있는 수를 넘으면 반년이 지난 것 가운데 오래된 것부터 치운다.
 for(let i=0;i<M.MAX_GONE;i++)a.items['m:'+i]=memo(String(i),'메모 '+i);
 sync(a,drive,3000);for(let i=0;i<M.MAX_GONE;i++)delete a.items['m:'+i];
 sync(a,drive,4000,{allow:1});assert.ok(drive.doc.items['e:x'],'반년이 안 됐으면 몇 개든 남긴다');
 sync(a,drive,9000+M.KEEP_GONE);
 assert.equal(drive.doc.items['e:x'],undefined);assert.equal(a.led['e:x'],undefined);
 assert.equal(Object.values(drive.doc.items).filter(x=>x.d===null).length,M.MAX_GONE);
 assert.deepEqual(M.tagsIn(drive.doc),[M.tagOf('e:x')],'치운 표시는 짧은 번호로 남긴다');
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
test('칸별 기록이 없는 장부로 두 PC가 따로 고쳐도 두 내용을 모두 남긴다',()=>{
 const {a,b,drive,both}=parted(todo('1','점검'));
 for(const p of [a,b])for(const k in p.led)delete p.led[k].b;
 a.items['e:1']={...a.items['e:1'],title:'먼저'};b.items['e:1']={...b.items['e:1'],done:true};
 sync(a,drive,2000);assert.deepEqual(sync(b,drive,2100).clash,[]);
 assert.deepEqual([both().title,a.items['e:1'].done],['먼저',true]);
 assert.ok(a.led['e:1'].b&&b.led['e:1'].b);
});
// 0.1.111과 0.1.112가 남긴 장부와 파일. 0.1.112의 장부에는 칸 값(b)이 이름 없이 이어져 있었다.
const {createHash}=require('node:crypto');
const cell=(n,v)=>createHash('sha256').update(n+':'+M.stable(v)).digest('base64').slice(0,4);
const oldRow=(d,t,b)=>({t,h:M.digest(d),u:1,...(b?{b:Object.keys(d).filter(n=>n!=='id'&&d[n]!==undefined).sort().map(n=>cell(n,d[n])).join('')}:{})});
function oldPair(items,withB=false,t=1000){
 const drive={doc:{app:'work-dashboard',kind:'own',v:1,items:Object.fromEntries(Object.entries(items).map(([k,d])=>[k,{t,d}]))}};
 const one=()=>({items:structuredClone(items),led:Object.fromEntries(Object.entries(items).map(([k,d])=>[k,oldRow(d,t,withB)]))});
 return {a:one(),b:one(),drive};
}
// 새 판은 PC마다 자기 문서를 쓰고, 예전 판이 함께 쓰던 문서(docs[0])는 읽기만 한다.
function syncAll(p,docs,at,now,opt={}){
 const s=M.stamp(p.led,p.items,now,opt.fresh),note=[],rows=docs.map(M.remote);
 const r=M.merge(s.led,s.data,M.fold(rows,note,s.led),now,[],{docs:rows,note,own:docs[at]?rows[at]:Object.create(null),mine:opt.mine});
 for(const k of r.drop)delete p.items[k];Object.assign(p.items,r.put);p.led=JSON.parse(JSON.stringify(r.led));
 if(r.write)docs[at]=JSON.parse(JSON.stringify(r.doc));
 return r;
}
test('예전 판에서 업데이트한 두 PC가 처음 맞추기 전에 각각 고쳐도 사라지거나 조용히 덮이지 않는다',()=>{
 for(const withB of [false,true])for(const kind of ['칸','같은 칸','지움','칸을 비움']){
  const {a,b,drive}=oldPair({'e:1':todo('1','처음',{place:'강당'}),'e:2':todo('2','그대로')},withB),docs=[drive.doc],was=JSON.stringify(drive.doc),tag=kind+withB;
  if(kind==='지움')delete a.items['e:1'];
  else if(kind==='칸을 비움')delete a.items['e:1'].place;
  else a.items['e:1'].title='학교에서 고침';
  if(kind==='같은 칸')b.items['e:1'].title='집에서 고침';else b.items['e:1'].done=true;
  const ra=syncAll(a,docs,1,2000),rb=syncAll(b,docs,2,2100);syncAll(a,docs,1,2200);
  const c=pc();syncAll(c,docs,3,2300);
  assert.deepEqual(a.items,b.items,tag);assert.deepEqual(a.items,c.items,tag);assert.deepEqual(ra.clash,[],tag);
  const e=c.items['e:1'];
  if(kind==='칸')assert.deepEqual([e.title,e.done,e.place,rb.clash.length],['학교에서 고침',true,'강당',0],tag);
  if(kind==='칸을 비움')assert.deepEqual([e.title,e.done,'place' in e,rb.clash.length],['처음',true,false,0],tag);
  if(kind==='같은 칸')assert.deepEqual([e.title,rb.clash],['집에서 고침',[{k:'e:1',name:'집에서 고침'}]],tag);
  if(kind==='지움')assert.deepEqual([e.done,rb.clash],[true,[{k:'e:1',kept:1,name:'처음'}]],tag);
  assert.equal(JSON.stringify(docs[0]),was,'예전 판이 쓰던 파일은 고치지 않는다');
  assert.equal(c.items['e:2'].title,'그대로');
 }
});
test('예전 판이 쓰던 파일에 뒤늦게 저장이 도착해도 새 판에서 고친 칸을 지키고 함께 합친다',()=>{
 const {a,b,drive}=oldPair({'e:1':todo('1','처음')}),docs=[drive.doc];
 a.items['e:1'].title='새 판에서 고침';syncAll(a,docs,1,2000);
 // 예전 판은 새 판의 고침을 보지 못한 채 완료만 표시해 저장했다.
 docs[0]={...docs[0],items:{'e:1':{t:2500,d:{...todo('1','처음'),done:true}}}};
 assert.deepEqual(syncAll(a,docs,1,3000).clash,[]);
 assert.deepEqual([a.items['e:1'].title,a.items['e:1'].done],['새 판에서 고침',true]);
 // 같은 칸까지 고쳐 저장했으면 나중 것을 남기고 알린다.
 docs[0]={...docs[0],items:{'e:1':{t:3500,d:{...todo('1','예전 판에서 고침'),done:true}}}};
 assert.deepEqual(syncAll(a,docs,1,4000).clash,[{k:'e:1',name:'예전 판에서 고침'}]);
 assert.deepEqual(syncAll(a,docs,1,5000).clash,[],'한 번 알린 것은 다시 알리지 않는다');
 // 그 뒤에 업데이트한 PC도 같은 내용이 된다.
 b.items['e:1']={...todo('1','예전 판에서 고침'),done:true};b.led={'e:1':oldRow(b.items['e:1'],3500)};
 syncAll(b,docs,2,6000);assert.deepEqual(b.items,a.items);
});
test('세 PC가 서로 못 본 채 고친 내용은 어떤 순서로 읽어도 같은 결과가 된다',()=>{
 const start=todo('1','처음'),first=pc(),docs=[];first.items['e:1']=start;syncAll(first,docs,0,1000);
 const pcs=[first,pc(),pc()];syncAll(pcs[1],docs,1,1100);syncAll(pcs[2],docs,2,1200);
 const base=docs.slice();
 const change=[d=>({...d,title:'가'}),d=>({...d,done:true,place:'강당'}),d=>({...d,title:'나',time:'09:00'})];
 // 세 PC 모두 base만 보고 썼다.
 const wrote=pcs.map((p,i)=>{p.items['e:1']=change[i](p.items['e:1']);const own=base.slice();syncAll(p,own,i,2000+i);return own[i]});
 const results=new Set();
 for(const order of [[0,1,2],[2,1,0],[1,2,0],[2,0,1]]){
  const note=[],all=M.fold(order.map(i=>M.remote(wrote[i])),note);
  results.add(M.stable(all['e:1'].d));assert.ok(note.some(x=>x.k==='e:1'&&x.f.includes('title')));
 }
 assert.deepEqual([...results],[M.stable({...start,title:'나',done:true,place:'강당',time:'09:00'})]);
 const told=pcs.map((p,i)=>syncAll(p,wrote,i,3000+i).clash.length);
 assert.deepEqual(told,[1,1,1],'못 본 고침이 있는 PC마다 한 번씩 알린다');
 assert.deepEqual(pcs.map((p,i)=>syncAll(p,wrote,i,4000+i).clash.length),[0,0,0]);
 assert.deepEqual(pcs[0].items,pcs[1].items);assert.deepEqual(pcs[0].items,pcs[2].items);
});
test('두 PC에서 바로가기를 각각 더하면 둘 다 남는다',()=>{
 const link=name=>({name,url:'https://example.test/'+encodeURIComponent(name)}),docs=[],a=pc(),b=pc();
 a.items['u:links']={id:'links',list:[link('처음')]};syncAll(a,docs,0,1000);syncAll(b,docs,1,1100);
 a.items['u:links']={id:'links',list:[link('처음'),link('학교')]};b.items['u:links']={id:'links',list:[link('처음'),link('집')]};
 syncAll(a,docs,0,2000);assert.deepEqual(syncAll(b,docs,1,2100).clash,[]);syncAll(a,docs,0,2200);
 assert.deepEqual(a.items['u:links'].list.map(x=>x.name).sort(),['집','처음','학교']);assert.deepEqual(a.items,b.items);
 // 부딪히지 않았으면 지운 바로가기는 지워진다.
 a.items['u:links']={id:'links',list:[link('학교')]};syncAll(a,docs,0,3000);syncAll(b,docs,1,3100);
 assert.deepEqual(b.items['u:links'].list.map(x=>x.name),['학교']);
});
test('장부 없이 같은 항목을 만나면 드라이브 것을 남기고 알리며, 백업을 되살린 뒤에는 되살린 것을 남긴다',()=>{
 for(const mine of [false,true]){
  const docs=[],a=pc(),b=pc();a.items['e:1']=todo('1','처음');syncAll(a,docs,0,1000);syncAll(b,docs,1,1100);
  a.items['e:1']={...a.items['e:1'],title:'학교에서 고침'};syncAll(a,docs,0,2000);
  b.led={};const r=syncAll(b,docs,1,3000,{mine});
  assert.deepEqual(r.clash,mine?[]:[{k:'e:1',name:'학교에서 고침'}]);
  syncAll(a,docs,0,4000);assert.deepEqual([a.items['e:1'].title,b.items['e:1'].title],mine?['처음','처음']:['학교에서 고침','학교에서 고침']);
 }
});
test('지우기 전에 고친 칸은 되살아난 항목에서도 어떤 순서로 모아도 같다',()=>{
 const docs=[],a=pc(),b=pc(),c=pc(),sets=new Set();
 a.items['e:1']=todo('1','처음',{time:'09:00',place:'교실'});syncAll(a,docs,0,1000);syncAll(b,docs,1,1100);syncAll(c,docs,2,1200);
 const before=docs.slice();
 // a는 시각을 고쳐 올린 뒤 지우고, b는 그 시각을 받았다. c는 아무것도 못 본 채 제목을 고쳤다.
 a.items['e:1']={...a.items['e:1'],time:'14:00'};syncAll(a,docs,0,2000);syncAll(b,docs,1,2100);
 b.items['e:1']={...b.items['e:1'],place:'강당'};syncAll(b,docs,1,2200);syncAll(a,docs,0,2300);
 delete a.items['e:1'];const own=[docs[0],docs[1]];syncAll(a,own,0,2400);
 const far=before.slice();c.items['e:1']={...c.items['e:1'],title:'못 본 채 고침'};syncAll(c,far,2,2500);
 const all=[own[0],docs[1],far[2]];
 for(const order of [[0,1,2],[2,1,0],[1,2,0],[2,0,1],[0,2,1],[1,0,2]]){
  const now=order.map(i=>all[i]),pcs=[a,b,c].map(p=>structuredClone(p));
  for(let i=0;i<3;i++)for(const at of order)syncAll(pcs[at],all.slice(),at,3000+i);
  const files=all.slice();for(let i=0;i<3;i++)for(const at of order)syncAll(pcs[at],files,at,4000+i);
  assert.deepEqual(pcs[0].items,pcs[1].items);assert.deepEqual(pcs[0].items,pcs[2].items);sets.add(M.stable(pcs[0].items));assert.ok(now.length);
 }
 assert.equal(sets.size,1);assert.equal(a.items['e:1'],undefined);assert.match([...sets][0],/못 본 채 고침/);
});
test('내가 고쳐 올린 것을 지운 사이 다른 PC가 더 먼저 고쳤어도, 못 본 고침은 남기고 알린다',()=>{
 const docs=[],a=pc(),b=pc();a.items['e:1']=todo('1','처음',{time:'09:00'});syncAll(a,docs,0,1000);syncAll(b,docs,1,1100);
 const old=docs.slice();a.items['e:1']={...a.items['e:1'],time:'10:00'};syncAll(a,docs,0,2000);
 // b는 a의 고침을 못 본 채 같은 칸을 더 나중에 고쳐 올리고, 곧바로 지웠다.
 b.items['e:1']={...b.items['e:1'],time:'11:00'};syncAll(b,old,1,2100);docs[1]=old[1];delete b.items['e:1'];
 assert.deepEqual(syncAll(b,docs,1,2200).clash,[{k:'e:1',kept:1,name:'처음'}]);assert.equal(b.items['e:1'].time,'10:00');
 syncAll(a,docs,0,2300);assert.deepEqual(a.items,b.items);
});
test('두 PC에서 같은 지출의 사업을 각각 바꾸면, 구분과 이름이 섞이지 않고 한쪽이 고른 사업 그대로 남는다',()=>{
 const base={id:'s',kind:'work',biz:'가 사업',sheet:'sh',title:'색종이',amt:3000,date:'2031-03-04'};
 const to=(kind,biz)=>{const x={...base,kind,biz};if(kind==='cls')delete x.sheet;return x};
 const picks=[['cls','학급운영비'],['work','나 사업'],['work','다 사업'],['cls','학급 행사비']];
 for(const A of picks)for(const B of picks)for(const later of ['a','b']){
  const a=pc(),b=pc(),drive={};a.items['s:s']=base;sync(a,drive,1000);sync(b,drive,1100);
  a.items['s:s']=to(...A);b.items['s:s']={...to(...B),title:'색종이 묶음'};
  a.led=M.stamp(a.led,a.items,later==='a'?3000:2000).led;b.led=M.stamp(b.led,b.items,later==='a'?2000:3000).led;
  sync(b,drive,4000);sync(a,drive,5000);sync(b,drive,6000);
  const why=[A,B,later].join(' ');
  assert.deepEqual(a.items,b.items,why);
  assert.deepEqual(a.items['s:s'],{...to(...(later==='a'?A:B)),title:'색종이 묶음'},why);
  const writes=drive.writes;sync(a,drive,7000);sync(b,drive,8000);assert.equal(drive.writes,writes,why+' 다시 쓰지 않는다');
 }
});
test('세 PC가 같은 지출의 사업을 따로 바꿔도 어떤 순서로 모으든 같은 사업이 된다',()=>{
 const base={id:'s',kind:'work',biz:'가 사업',sheet:'sh',title:'색종이',amt:3000,date:'2031-03-04'};
 const picks=[{kind:'cls',biz:'학급운영비',sheet:undefined},{biz:'나 사업'},{biz:'다 사업',sheet:'sh2'}];
 const drive={},start=pc();start.items['s:s']=base;sync(start,drive,1000);
 const docs=picks.map((x,i)=>{const p=pc(),mine=JSON.parse(JSON.stringify(drive));sync(p,mine,1100);p.items['s:s']=JSON.parse(JSON.stringify({...base,...x}));sync(p,mine,2000+i*100);return M.remote(mine.doc)});
 for(const o of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]])assert.deepEqual(M.fold(o.map(i=>docs[i]))['s:s'].d,{...base,biz:'다 사업',sheet:'sh2'},o.join(''));
});
