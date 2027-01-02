'use strict';
// 드라이브에 올리고 받는 흐름을 가상 드라이브로 확인한다. 실제 구글에는 접속하지 않는다.
const test=require('node:test'),assert=require('node:assert/strict');
const {run,FILE}=require('../app/own-sync.cjs');
// 가상 드라이브: 이 프로그램이 만든 파일만 보인다.
function fake({revs=true}={}){
 const files=new Map(),calls=[];let n=0,down=null,made=0,clock=Date.UTC(2031,0,1);
 // 드라이브는 내용을 쓸 때마다 새 판 번호를 붙인다. revs가 false면 번호를 알려 주지 않는 때를 흉내 낸다.
 const rev=f=>({...(revs&&f.rev?{headRevisionId:f.rev}:{}),...(f.at?{modifiedTime:new Date(f.at).toISOString()}:{})});
 const reply=(body,status=200)=>new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
 const fetch=async(url,init={})=>{
  const u=new URL(url),method=init.method||'GET';calls.push(method+' '+u.pathname+(u.searchParams.get('alt')?'?media':''));
  assert.equal(init.headers.Authorization,'Bearer key');assert.equal(u.hostname,'www.googleapis.com');
  if(down==='off')throw Error('offline');
  if(down)return reply({error:{errors:[{reason:down.reason||''}]}},down.status);
  const id=u.pathname.split('/').pop();
  if(u.pathname==='/drive/v3/files'&&method==='GET'){
   assert.ok(u.searchParams.get('q').includes("name='"+FILE+"'"));
   return reply({files:[...files].filter(([,f])=>!f.trashed).map(([id,f])=>({id,...rev(f)}))});
  }
  if(u.pathname==='/drive/v3/files'&&method==='POST'){const id='file'+String(++n).padStart(8,'0');files.set(id,{text:'',name:JSON.parse(init.body).name});return reply({id})}
  const f=files.get(id);
  if(!f)return reply({error:{errors:[{reason:'notFound'}]}},404);
  // 실제 드라이브처럼 휴지통의 파일도 번호로는 읽힌다.
  if(method==='GET'&&u.searchParams.get('fields'))return reply({id,trashed:!!f.trashed,...rev(f)});
  if(u.pathname.startsWith('/upload/')){f.text=init.body;f.writes=(f.writes||0)+1;f.rev='rev'+(++made);f.at=clock;return reply({id,...rev(f)})}
  if(method==='PATCH'){Object.assign(f,JSON.parse(init.body));return reply({id})}
  return reply(f.text);
 };
 return {fetch,files,calls,set down(v){down=v},set clock(v){clock=v},get clock(){return clock}};
}
const signal=new AbortController().signal;
const todo=(id,title)=>({id,cal:'me',date:'2031-03-04',title,kind:'마감',done:false});
function pc(g){
 const p={items:{},led:{},file:undefined};
 p.sync=async(now,mode)=>{
  const r=await run({key:'key',signal,fetch:g.fetch,items:p.items,led:p.led,file:p.file,mode,now});
  if(r.error||r.hold)return r;
  for(const k of r.drop)delete p.items[k];Object.assign(p.items,r.put);p.led=r.led;p.file=r.file;return r;
 };
 return p;
}
test('처음 켜면 파일을 하나 만들고, 다른 PC는 그 파일을 스스로 찾아 받는다',async()=>{
 const g=fake(),a=pc(g),b=pc(g);
 a.items['e:1']=todo('1','결재 올리기');
 const first=await a.sync(1000);
 assert.equal(g.files.size,1);assert.equal([...g.files.values()][0].name,FILE);assert.equal(first.file,'file00000001');
 const got=await b.sync(2000);
 assert.equal(got.file,first.file);assert.deepEqual(b.items,a.items);assert.equal(g.files.size,1);
 // 바뀐 것이 없으면 찾아서 읽기만 한다.
 g.calls.length=0;await a.sync(3000);
 assert.deepEqual(g.calls,['GET /drive/v3/files','GET /drive/v3/files/file00000001?media']);
 // 목록에 아직 안 보이는 방금 만든 파일도 지난번 번호로 이어 쓴다(파일을 또 만들지 않는다).
 const hide=g.fetch;let hidden=true;
 const late=pc({fetch:async(url,init)=>{const u=new URL(url);
  return hidden&&u.pathname==='/drive/v3/files'&&(init.method||'GET')==='GET'?new Response('{"files":[]}',{headers:{'content-type':'application/json'}}):hide(url,init)}});
 late.items=a.items;late.led=a.led;late.file=a.file;await late.sync(4000);
 assert.equal(g.files.size,1);assert.equal(late.file,'file00000001');
});
test('인터넷이 끊기거나 구글이 거절하면 이 PC의 자료와 드라이브를 그대로 둔다',async()=>{
 const g=fake(),a=pc(g);
 a.items['e:1']=todo('1','일');await a.sync(1000);
 const kept=[...g.files.values()][0].text;
 a.items['e:2']=todo('2','끊긴 동안 적은 일');
 for(const [down,code] of [['off','network'],[{status:401},'auth'],[{status:403,reason:'storageQuotaExceeded'},'full'],
   [{status:403,reason:'insufficientPermissions'},'denied'],[{status:503},'busy'],[{status:429},'busy']]){
  g.down=down;assert.deepEqual(await a.sync(2000),{error:code});
 }
 assert.equal([...g.files.values()][0].text,kept);assert.ok(a.items['e:2']);
 g.down=null;await a.sync(3000);
 assert.ok(JSON.parse([...g.files.values()][0].text).items['e:2'],'다시 이어지면 올라간다');
});
test('파일을 드라이브에서 지워도 이 PC의 자료는 남고 새 파일을 만든다',async()=>{
 const g=fake(),a=pc(g);
 a.items['e:1']=todo('1','일');await a.sync(1000);
 g.files.get(a.file).trashed=true;
 const r=await a.sync(2000);
 assert.equal(r.file,'file00000002');assert.ok(a.items['e:1']);
 assert.ok(JSON.parse(g.files.get(r.file).text).items['e:1'].d);
});
const live=g=>[...g.files].filter(([,f])=>!f.trashed);
test('PC마다 자기 파일에만 쓰고, 예전 판이 함께 쓰던 파일은 읽기만 한다',async()=>{
 const g=fake(),a=pc(g),b=pc(g);
 const old=JSON.stringify({app:'work-dashboard',kind:'own',v:1,items:{'e:b':{t:900,d:todo('b','예전 판에서 적은 일')}}});
 g.files.set('file00000009',{text:old,name:FILE});
 a.items['e:a']=todo('a','학교 PC');await a.sync(1000);
 b.items['e:c']=todo('c','노트북');await b.sync(1100);
 const mine=g.files.get(a.led['#'].f),text=mine.text;
 b.items['e:a']={...b.items['e:a'],done:true};await b.sync(1200);
 assert.equal(mine.text,text,'다른 PC가 고쳐도 내 파일은 그대로다');assert.notEqual(b.led['#'].f,a.led['#'].f);
 assert.equal(g.files.get('file00000009').text,old);assert.ok(!g.files.get('file00000009').trashed);
 await a.sync(1300);const c=pc(g);await c.sync(1400);
 for(const p of [a,b,c]){assert.deepEqual(Object.keys(p.items).sort(),['e:a','e:b','e:c']);assert.equal(p.items['e:a'].done,true)}
 assert.equal(live(g).length,3,'받기만 한 PC는 파일을 만들지 않는다');
});
test('만든 직후 목록에 안 보여 내 파일이 둘이 되면 하나로 모은다',async()=>{
 const g=fake(),a=pc(g);a.items['e:1']=todo('1','일');await a.sync(1000);
 const first=a.led['#'].f,doc=JSON.parse(g.files.get(first).text);
 g.files.set('file00000007',{text:JSON.stringify({...doc,items:{'e:2':{t:900,d:todo('2','다른 일'),n:[900,doc.pc],v:{[doc.pc]:900}}}}),name:FILE});
 await a.sync(2000);
 assert.deepEqual(Object.keys(a.items).sort(),['e:1','e:2']);assert.deepEqual(live(g).map(([id])=>id),[first]);
});
test('오래 쓰지 않은 PC의 파일도 다른 PC가 치우지 않는다',async()=>{
 const day=86400000;
 for(const lag of [0,91,183,800]){
  const g=fake(),a=pc(g),b=pc(g);
  a.items['e:1']=todo('1','처음');await a.sync(1000);await b.sync(1100);
  g.clock+=lag*day;const now=1000+lag*day;
  // 오랜만에 켠 b가 목록을 읽고 저장하기 직전에, a가 제목을 고쳐 저장한다.
  b.items['e:1']={...b.items['e:1'],done:true};a.items['e:1']={...a.items['e:1'],title:'방금 고침'};
  const raw=g.fetch;let go,at;const held=new Promise(r=>go=r),sent=new Promise(r=>at=r);let once=false;
  g.fetch=async(u,x)=>{if(u.includes('uploadType=media')&&!once){once=true;at();await held}return raw(u,x)};
  const slow=b.sync(now+4000);await sent;await a.sync(now+2000);go();await slow;g.fetch=raw;
  assert.ok(!g.files.get(a.led['#'].f).trashed,lag+'일');
  const c=pc(g);await c.sync(now+5000);assert.deepEqual([c.items['e:1'].title,c.items['e:1'].done],['방금 고침',true],lag+'일');
  await b.sync(now+6000);await a.sync(now+7000);assert.deepEqual(a.items,b.items);assert.deepEqual(a.items,c.items);
  // 그 뒤에 보통으로 고쳐 맞출 때도 상대의 파일은 그대로 둔다.
  g.clock+=lag*day;a.items['e:1']={...a.items['e:1'],place:'회의실'};await a.sync(now+lag*day+8000);
  assert.equal(live(g).length,2,lag+'일');
 }
});
test('지운 할 일은 아무리 오래 꺼 둔 PC를 켜도 되살아나지 않는다',async()=>{
 const day=86400000;
 for(const lag of [1,181,900])for(const wrote of [true,false])for(const daily of [true,false]){
  const g=fake(),a=pc(g),b=pc(g),name=[lag,wrote,daily].join();
  a.items['e:1']=todo('1','지울 일');a.items['e:2']=todo('2','남길 일');await a.sync(1000);await b.sync(1100);
  if(wrote){b.items['e:3']=todo('3','노트북에서 적은 일');await b.sync(1200)}
  await a.sync(1300);delete a.items['e:1'];await a.sync(2000);
  // 그동안 다른 PC는 계속 쓰기도 하고, 아무도 안 쓰기도 한다.
  if(daily)for(let i=1;i<=6;i++){a.items['e:2']={...a.items['e:2'],title:'남길 일 '+i};await a.sync(3000+Math.round(lag*day*i/6))}
  const now=4000+lag*day,want=wrote?['e:2','e:3']:['e:2'];
  for(let i=0;i<4;i++){
   await b.sync(now+i*100);assert.deepEqual(Object.keys(b.items).sort(),want,name+' b'+i);
   await a.sync(now+i*100+50);assert.deepEqual(Object.keys(a.items).sort(),want,name+' a'+i);
   const c=pc(g);await c.sync(now+i*100+60);assert.deepEqual(Object.keys(c.items).sort(),want,name+' c'+i);
  }
 }
});
// WD-113 5번: 도장까지 적은 지움 표시는 2,000개만 남긴다. 그보다 오래된 표시를 그냥 버리면, 그 사이 꺼 둔 PC의 사본이 새로 적은 일처럼 되살아났다.
test('지운 것이 아주 많아도 오래 꺼 둔 PC가 되살리지 않고, 그 PC에서 고친 것만 남기고 알린다',async()=>{
 const day=86400000,{MAX_GONE,tagsIn}=require('../app/own-merge.cjs');
 for(const extra of [0,1,10])for(const kind of ['e','m','r','s','b']){
  if(kind!=='e'&&extra!==10)continue;
  const g=fake(),a=pc(g),b=pc(g),c=pc(g),id=i=>kind+':'+i,make=i=>({...todo(String(i),'일 '+i),...(kind==='m'?{text:'메모 '+i}:{})});
  a.items['e:keep']=todo('keep','남길 일');for(let i=0;i<MAX_GONE+extra;i++)a.items[id(i)]=make(i);
  await a.sync(1000);await b.sync(1100);await c.sync(1200);
  // 먼저 지운 다섯 개가 가장 오래된 표시가 된다. 나머지는 나중에 한꺼번에 지운다.
  for(let i=0;i<5;i++)delete a.items[id(i)];await a.sync(2000);
  for(let i=5;i<MAX_GONE+extra;i++)delete a.items[id(i)];await a.sync(3000,'drop');
  // c는 꺼 둔 채로 지운 항목 하나와 남은 항목 하나를 고쳐 둔다.
  c.items[id(0)]={...c.items[id(0)],title:'꺼 둔 노트북에서 고친 일'};c.items['e:keep']={...c.items['e:keep'],place:'회의실'};
  const late=3000+450*day,name=kind+' '+extra;g.clock=late;await a.sync(late);
  const file=JSON.parse(g.files.get(a.led['#'].f).text);
  assert.equal(Object.values(file.items).filter(x=>x.d===null).length,MAX_GONE,name);assert.equal(tagsIn(file).length,extra,name);
  const back=await b.sync(late+100);assert.equal(back.clash,undefined,name);
  assert.deepEqual(Object.keys(b.items),['e:keep'],name+' 되살아남');
  await a.sync(late+200);assert.deepEqual(Object.keys(a.items),['e:keep'],name);
  // 지운 뒤에 고친 것은 남기고 알린다. 다른 PC에도 그대로 생기고, 다시 지우면 지워진다.
  const r=await c.sync(late+300,'drop');
  assert.deepEqual(r.clash.map(x=>[x.k,x.kept]),[[id(0),1]],name);
  for(const p of [a,b]){await p.sync(late+400);assert.deepEqual(Object.keys(p.items).sort(),['e:keep',id(0)].sort(),name);assert.equal(p.items[id(0)].title,'꺼 둔 노트북에서 고친 일');assert.equal(p.items['e:keep'].place,'회의실')}
  delete b.items[id(0)];await b.sync(late+500);for(const p of [a,c]){await p.sync(late+600);assert.deepEqual(Object.keys(p.items),['e:keep'],name)}
  const fresh=pc(g);await fresh.sync(late+700);assert.deepEqual(Object.keys(fresh.items),['e:keep'],name);
 }
});
test('지운 번호가 적힌 드라이브라도, 파일이 사라졌거나 번호가 깨졌으면 이 PC의 자료를 지우지 않는다',async()=>{
 const day=86400000,{MAX_GONE}=require('../app/own-merge.cjs'),g=fake(),a=pc(g),b=pc(g);
 a.items['e:keep']=todo('keep','남길 일');for(let i=0;i<MAX_GONE+3;i++)a.items['e:'+i]=todo(String(i),'일 '+i);
 await a.sync(1000);await b.sync(1100);
 for(let i=0;i<MAX_GONE+3;i++)delete a.items['e:'+i];await a.sync(2000,'drop');await a.sync(2000+200*day);
 const f=g.files.get(a.led['#'].f),whole=f.text,doc=JSON.parse(whole);assert.equal(doc.gone.length,24);
 // 지우지 않은 항목이 파일에서만 빠졌다(파일이 상했거나 다른 프로그램이 고쳤다). 지운 번호에 없으므로 남긴다.
 delete doc.items['e:keep'];f.text=JSON.stringify(doc);
 const one=pc(g);Object.assign(one,structuredClone({items:b.items,led:b.led,file:b.file}));
 await one.sync(3000+200*day);assert.deepEqual(Object.keys(one.items),['e:keep']);
 // 번호 모양이 깨졌으면 없는 것으로 본다.
 for(const gone of ['abc',5,null,'가나다라마바사아']){
  f.text=JSON.stringify({...JSON.parse(whole),gone});
  const two=pc(g);Object.assign(two,structuredClone({items:b.items,led:b.led,file:b.file}));
  assert.ok(!(await two.sync(3000+200*day)).error);assert.ok(two.items['e:keep']);
 }
});
// 예전에는 한 파일에서 12,000줄까지만 읽어, 그 뒤에 적힌 지움 표시를 못 보고 꺼 둔 PC에서 3,000건이 되살아났다.
test('쓰는 항목과 최근에 지운 표시가 아주 많아도 파일의 뒤쪽 줄을 빠뜨리지 않는다',async()=>{
 const g=fake(),a=pc(g),b=pc(g),c=pc(g);
 for(let round=0;round<4;round++){
  for(let i=0;i<5000;i++)a.items['m:'+round+'-'+i]={id:round+'-'+i,text:'메모 '+round+' '+i};
  await a.sync(1000+round*100);if(round===1)await b.sync(1150);
  if(round<3){for(const k of Object.keys(a.items))delete a.items[k];await a.sync(1060+round*100,'drop')}
 }
 assert.equal(Object.keys(JSON.parse(g.files.get(a.led['#'].f).text).items).length,20000);
 await c.sync(5000);assert.equal(Object.keys(c.items).length,5000);
 await b.sync(5100);assert.deepEqual(Object.keys(b.items).sort(),Object.keys(a.items).sort());
});
// WD-113 5절: 다시 켠 노트북에서 고친 것이 다른 PC까지 가는지 끝까지 본다(파일을 치우던 때의 검사에서 이 부분만 빠져 있었다).
test('오래 꺼 둔 노트북을 다시 켜 고치면 다른 PC에서 그대로 읽힌다',async()=>{
 const day=86400000;
 for(const lag of [80,100,400]){
  const g=fake(),a=pc(g),b=pc(g);
  b.items['e:b']=todo('b','예전 노트북에서 적은 일');await b.sync(1000);const left=b.led['#'].f;
  g.clock+=lag*day;a.items['e:a']=todo('a','일');await a.sync(1000+lag*day);
  a.items['e:a']={...a.items['e:a'],done:true};await a.sync(2000+lag*day);
  assert.ok(!g.files.get(left).trashed);assert.ok(JSON.parse(g.files.get(a.led['#'].f).text).items['e:b'].d);
  await b.sync(3000+lag*day);assert.equal(b.items['e:a'].done,true);
  b.items['e:b']={...b.items['e:b'],title:'다시 켠 노트북'};await b.sync(4000+lag*day);
  assert.equal(b.led['#'].f,left,'쓰던 파일에 이어 쓴다');
  await a.sync(5000+lag*day);assert.equal(a.items['e:b'].title,'다시 켠 노트북');assert.equal(a.items['e:a'].done,true);
  const c=pc(g);await c.sync(6000+lag*day);assert.deepEqual(c.items,a.items);assert.equal(live(g).length,2);
 }
});
test('읽을 수 없는 파일은 빈 것으로 보고, 더 새 판이 쓴 파일은 건드리지 않는다',async()=>{
 const g=fake(),a=pc(g);
 a.items['e:1']=todo('1','일');await a.sync(1000);
 g.files.get(a.file).text='{깨진 글';
 await a.sync(2000);
 assert.ok(JSON.parse(g.files.get(a.file).text).items['e:1'].d,'이 PC의 자료로 다시 채운다');
 const newer=JSON.stringify({app:'work-dashboard',kind:'own',v:99,items:{}});
 g.files.get(a.file).text=newer;a.items['e:2']=todo('2','새 일');
 assert.deepEqual(await a.sync(3000),{error:'newer'});
 assert.equal(g.files.get(a.file).text,newer);
});
test('한꺼번에 많이 사라지면 드라이브에 닿기 전에 멈춘다',async()=>{
 const g=fake(),a=pc(g);
 for(let i=0;i<6;i++)a.items['e:'+i]=todo(String(i),'일');
 await a.sync(1000);
 a.items={};g.calls.length=0;
 assert.deepEqual(await a.sync(2000),{hold:6});assert.equal(g.calls.length,0);
 await a.sync(3000,'fresh');assert.equal(Object.keys(a.items).length,6);
 a.items={};await a.sync(4000,'drop');
 assert.ok(Object.values(JSON.parse(g.files.get(a.file).text).items).every(x=>x.d===null));
});
// 두 PC가 같은 판을 읽은 뒤에야 쓰게 해서, 한쪽 내용이 다른 쪽 내용을 덮는 순간을 만든다.
async function together(g,a,b,when=['alt=media']){
 const raw=g.fetch;let n=0,open;const ready=new Promise(r=>open=r);
 const gate=p=>async(url,init)=>{const r=await raw(url,init);if(n<2&&when.some(w=>url.includes(w))){if(++n===2)open();await ready}return r};
 const go=(p,now)=>run({key:'key',signal,fetch:gate(p),items:p.items,led:p.led,file:p.file,now}).then(r=>{
  if(r.error)return r;for(const k of r.drop)delete p.items[k];Object.assign(p.items,r.put);p.led=r.led;return r});
 return Promise.all([go(a,2000),go(b,2100)]);
}
test('두 PC가 같은 순간에 올려도 한쪽이 고치거나 지운 것이 사라지지 않는다',async()=>{
 const start=async()=>{const g=fake(),a=pc(g),b=pc(g);a.items={'e:1':todo('1','가'),'e:2':todo('2','나')};await a.sync(1000);await b.sync(1100);return {g,a,b}};
 const seen=async g=>{const c=pc(g);await c.sync(9000);return c.items};
 // 읽은 직후와, 쓰기 바로 앞에서 판 번호를 본 직후에 겹친 경우
 for(const when of [['alt=media'],['fields=id,headRevisionId']]){
  let {g,a,b}=await start();
  a.items['e:1']={...a.items['e:1'],title:'가 고침'};b.items['e:2']={...b.items['e:2'],done:true};
  assert.deepEqual((await together(g,a,b,when)).map(r=>r.error),[undefined,undefined]);
  let now=await seen(g);assert.deepEqual([now['e:1'].title,now['e:2'].done],['가 고침',true],'다른 항목 '+when);
  ({g,a,b}=await start());
  delete a.items['e:1'];b.items['e:2']={...b.items['e:2'],title:'나 고침'};
  await together(g,a,b,when);now=await seen(g);
  assert.deepEqual(Object.values(now).map(x=>x.title),['나 고침'],'지운 것 '+when);
  ({g,a,b}=await start());
  a.items['e:1']={...a.items['e:1'],title:'가 고침'};b.items['e:1']={...b.items['e:1'],done:true};
  await together(g,a,b,when);now=await seen(g);
  assert.deepEqual([now['e:1'].title,now['e:1'].done],['가 고침',true],'같은 항목 '+when);
  await a.sync(9100);await b.sync(9200);assert.deepEqual(a.items,b.items);
 }
});
// 저장 요청이 드라이브에 늦게 도착한 경우. 먼저 보낸 b의 저장을 붙잡아 두고, a가 저장까지 마친 뒤에 도착시킨다.
async function late(g,a,b){
 const raw=g.fetch;let release,started;const held=new Promise(r=>release=r),sent=new Promise(r=>started=r);let once=false;
 g.fetch=async(u,x)=>{if(u.includes('uploadType=media')&&!once){once=true;started();await held}return raw(u,x)};
 const slow=b.sync(2100);await sent;const ra=await a.sync(2000);release();const rb=await slow;g.fetch=raw;return [ra,rb];
}
test('저장 요청이 늦게 도착해도 다른 PC가 먼저 저장한 내용이 바로 남아 있다',async()=>{
 const change={
  '다른 칸':[x=>({...x,title:'가 고침'}),x=>({...x,done:true}),e=>assert.deepEqual([e.title,e.done],['가 고침',true]),0],
  '같은 칸':[x=>({...x,title:'가 고침'}),x=>({...x,title:'나 고침'}),e=>assert.equal(e.title,'나 고침'),1],
  '지움과 고침':[()=>undefined,x=>({...x,done:true}),e=>assert.equal(e.done,true),1],
  '고침과 지움':[x=>({...x,done:true}),()=>undefined,e=>assert.equal(e.done,true),1],
  '지움과 지움':[()=>undefined,()=>undefined,e=>assert.equal(e,undefined),0]};
 for(const [name,[one,two,check,told]] of Object.entries(change)){
  const g=fake(),a=pc(g),b=pc(g);a.items={'e:1':todo('1','처음'),'e:2':todo('2','둘')};await a.sync(1000);await b.sync(1100);
  const put=(p,f)=>{const v=f(p.items['e:1']);if(v)p.items['e:1']=v;else delete p.items['e:1']};
  put(a,one);put(b,two);
  const both=await late(g,a,b);assert.deepEqual(both.map(r=>r.error),[undefined,undefined],name);
  // 두 PC가 다시 맞추기 전에 새 PC에서 읽어도 이미 합쳐져 있다.
  const c=pc(g);await c.sync(2300);check(c.items['e:1']);assert.ok(c.items['e:2']);
  const again=[await a.sync(2500),await b.sync(2700)];
  assert.deepEqual(again.map(r=>(r.clash||[]).length),[told,told],name+': 못 본 채 부딪힌 것은 두 PC 모두에 알린다');
  check(a.items['e:1']);assert.deepEqual(a.items,b.items);
  assert.deepEqual([await a.sync(2900),await b.sync(3000)].map(r=>r.clash),[undefined,undefined],name+': 한 번만 알린다');
 }
});
test('다른 PC가 계속 쓰고 있어도 내 자료를 바로 올리고, 어느 쪽도 잃지 않는다',async()=>{
 const g=fake(),a=pc(g),b=pc(g);a.items['e:1']=todo('1','일');await a.sync(1000);await b.sync(1100);
 const raw=g.fetch;let n=0,busy=false;
 // a가 드라이브에 무엇을 할 때마다 b가 새 일을 적어 저장한다.
 const noisy=async(u,x)=>{if(!busy){busy=true;n++;b.items['e:b'+n]=todo('b'+n,'노트북 '+n);await b.sync(1500+n);busy=false}return raw(u,x)};
 a.items['e:2']=todo('2','새 일');
 const r=await run({key:'key',signal,items:a.items,led:a.led,file:a.file,now:2000,fetch:noisy});
 assert.equal(r.error,undefined);assert.ok(n>2);
 for(const k of r.drop)delete a.items[k];Object.assign(a.items,r.put);a.led=r.led;
 await a.sync(3000);const c=pc(g);await c.sync(3100);
 assert.equal(Object.keys(c.items).length,2+n);assert.deepEqual(c.items,a.items);
});
test('저장은 됐는데 답만 끊기면 성공으로 알리지 않고, 다시 맞추면 그대로 이어진다',async()=>{
 const g=fake(),a=pc(g),b=pc(g);a.items['e:1']=todo('1','처음');
 const raw=g.fetch,cut=()=>{g.fetch=async(u,x)=>{const res=await raw(u,x);if(u.includes('uploadType=media'))throw Error('offline');return res}};
 // 맨 처음 만들 때 끊긴 경우: 본체가 준 PC 글자로 자기 파일을 알아본다.
 const go=(p,now,id)=>run({key:'key',signal,fetch:g.fetch,items:p.items,led:p.led,file:p.file,pc:id,now}).then(r=>{if(!r.error){for(const k of r.drop)delete p.items[k];Object.assign(p.items,r.put);p.led=r.led;p.file=r.file}return r});
 cut();assert.deepEqual(await go(a,1000,'pcaaaaaaaa'),{error:'network'});g.fetch=raw;
 a.items['e:1']={...a.items['e:1'],title:'끊긴 뒤 고침'};
 const r=await go(a,2000,'pcaaaaaaaa');assert.equal(r.clash,undefined);assert.equal(a.items['e:1'].title,'끊긴 뒤 고침');assert.equal(live(g).length,1);
 await go(b,2100,'pcbbbbbbbb');b.items['e:1']={...b.items['e:1'],done:true};
 cut();assert.deepEqual(await go(b,2200,'pcbbbbbbbb'),{error:'network'});g.fetch=raw;
 a.items['e:1']={...a.items['e:1'],title:'한 번 더'};await go(a,2300,'pcaaaaaaaa');
 assert.equal((await go(b,2400,'pcbbbbbbbb')).clash,undefined);await go(a,2500,'pcaaaaaaaa');
 assert.deepEqual([a.items['e:1'].title,a.items['e:1'].done],['한 번 더',true]);assert.deepEqual(a.items,b.items);
});
test('부딪힌 것을 정리해 저장한 뒤 답만 끊기면, 다음에 맞출 때 알린다',async()=>{
 const g=fake(),a=pc(g),b=pc(g);a.items['e:1']=todo('1','처음');await a.sync(1000);await b.sync(1100);
 a.items['e:1']={...a.items['e:1'],title:'가 고침'};await a.sync(2000);b.items['e:1']={...b.items['e:1'],title:'나 고침'};
 const raw=g.fetch;g.fetch=async(u,x)=>{const res=await raw(u,x);if(u.includes('uploadType=media'))throw Error('offline');return res};
 assert.deepEqual(await b.sync(2100),{error:'network'});g.fetch=raw;
 assert.deepEqual((await b.sync(2200)).clash,[{k:'e:1',name:'나 고침'}]);
 assert.equal((await b.sync(2300)).clash,undefined);assert.equal((await a.sync(2400)).clash,undefined);
 b.items['e:1']={...b.items['e:1'],done:true};assert.equal((await b.sync(2500)).clash,undefined);assert.equal((await b.sync(2600)).clash,undefined);
});
// 0.1.112까지의 판이 드라이브를 쓰던 순서 그대로: 목록 → 모두 읽기 → (새 형식이 있으면 멈춤) → 첫 파일에 쓰기 → 나머지 치우기
async function oldRun(g,change){
 const get=async(u,x={})=>(await g.fetch('https://www.googleapis.com'+u,{...x,headers:{Authorization:'Bearer key'}}));
 const ids=(await (await get('/drive/v3/files?q='+encodeURIComponent("name='"+FILE+"'"))).json()).files.map(f=>f.id),docs=[];
 for(const id of ids){let d=null;try{d=JSON.parse(await (await get('/drive/v3/files/'+id+'?alt=media')).text())}catch{}if(d?.v>1)return 'newer';docs.push(d?.items||{})}
 const items=change(Object.assign({},...docs)),id=ids[0]||(await (await get('/drive/v3/files',{method:'POST',body:JSON.stringify({name:FILE})})).json()).id;
 return {send:()=>get('/upload/drive/v3/files/'+id,{method:'PATCH',body:JSON.stringify({app:'work-dashboard',kind:'own',v:1,items})}),rest:()=>Promise.all(ids.slice(1).map(x=>get('/drive/v3/files/'+x,{method:'PATCH',body:'{"trashed":true}'})))};
}
test('예전 판과 함께 쓰면 예전 판은 멈추고 알리며, 먼저 보내 둔 저장이 늦게 도착해도 새 판의 내용이 남는다',async()=>{
 const g=fake(),a=pc(g);
 await (await oldRun(g,()=>({'e:1':{t:1000,d:todo('1','처음')}}))).send();
 await a.sync(1500);assert.equal(live(g).length,1,'받기만 했을 때는 예전 판도 그대로 쓴다');
 a.items['e:1']={...a.items['e:1'],title:'새 판에서 고침'};
 const waiting=await oldRun(g,items=>({...items,'e:1':{t:1900,d:{...items['e:1'].d,done:true}}}));
 await a.sync(2000);await waiting.send();await waiting.rest();
 const c=pc(g);await c.sync(2100);assert.deepEqual([c.items['e:1'].title,c.items['e:1'].done],['새 판에서 고침',true]);
 await a.sync(2200);assert.deepEqual(a.items,c.items);
 const before=JSON.stringify([...g.files]);
 assert.equal(await oldRun(g,x=>x),'newer','이제 예전 판은 업데이트하라고 알리고 아무것도 쓰지 않는다');
 assert.equal(JSON.stringify([...g.files]),before);
});
// 0.1.112까지의 판이 남긴 장부 한 줄. 칸 이름 없이 칸마다의 짧은 값만 이어져 있다.
const {createHash}=require('node:crypto'),M=require('../app/own-merge.cjs');
const oldRow=(d,t,b=true)=>({t,h:M.digest(d),u:1,...(b?{b:Object.keys(d).filter(n=>n!=='id').sort().map(n=>createHash('sha256').update(n+':'+M.stable(d[n])).digest('base64').slice(0,4)).join('')}:{})});
test('예전 판의 저장이 늦게 도착하고 그 PC까지 업데이트해도, 새 판에서 고친 칸이 말없이 되돌아가지 않는다',async()=>{
 const T=Date.UTC(2031,0,1),day=86400000,base=todo('1','처음');
 for(const at of [T+1400,T+4000,T+day])for(const first of [0,1])for(const b112 of [true,false])for(const more of [false,true]){
  const g=fake(),a=pc(g),b=pc(g),name=[at-T,first,b112,more].join(),done={...base,done:true};
  await (await oldRun(g,()=>({'e:1':{t:T,d:base}}))).send();
  // a는 업데이트한 뒤 제목을 고치고, b는 예전 판에서 완료를 눌러 보낸 저장이 늦게 도착한다.
  a.items={'e:1':{...base,title:'새 판에서 고침'}};a.led={'e:1':oldRow(base,T,b112)};
  const waiting=await oldRun(g,()=>({'e:1':{t:at,d:done}}));
  await a.sync(T+2500);await waiting.send();
  const c=pc(g);await c.sync(T+6000);assert.deepEqual([c.items['e:1'].title,c.items['e:1'].done],['새 판에서 고침',true],name);
  // 이제 b도 업데이트한다. 맞추기 전에 다른 칸을 고쳤을 수도 있다.
  b.items={'e:1':{...done,...(more?{place:'도서관'}:{})}};b.led={'e:1':oldRow(done,at,b112)};
  for(let i=0;i<6;i++){
   const p=i%2===first?a:b,r=await p.sync(T+day*(i+2));
   assert.equal(r.clash,undefined,name);assert.deepEqual([p.items['e:1'].title,p.items['e:1'].done],['새 판에서 고침',true],name+' '+i);
  }
  const d=pc(g);await d.sync(T+day*9);assert.deepEqual(a.items,b.items);assert.deepEqual(d.items,a.items);assert.equal(d.items['e:1'].place,more?'도서관':undefined,name);
 }
});
test('새 판과 예전 판에서 같은 칸을 다르게 고쳤으면 나중 것을 남기고 알린다',async()=>{
 const T=Date.UTC(2031,0,1),base=todo('1','처음');
 for(const first of [0,1]){
  const g=fake(),a=pc(g),b=pc(g),late={...base,title:'예전 판에서 고침'};
  await (await oldRun(g,()=>({'e:1':{t:T,d:base}}))).send();
  a.items={'e:1':{...base,title:'새 판에서 고침'}};a.led={'e:1':oldRow(base,T)};
  const waiting=await oldRun(g,()=>({'e:1':{t:T+4000,d:late}}));await a.sync(T+2500);await waiting.send();
  b.items={'e:1':late};b.led={'e:1':oldRow(late,T+4000)};const told=[];
  for(let i=0;i<4;i++)told.push(...((await (i%2===first?a:b).sync(T+9000+i*1000)).clash||[]));
  assert.ok(told.length>=1,'밀려난 고침은 알린다');assert.equal(a.items['e:1'].title,'예전 판에서 고침');assert.deepEqual(a.items,b.items);
 }
});
test('막 만든 빈 파일을 예전 판이 치웠으면 되돌려 놓는다',async()=>{
 const g=fake(),a=pc(g),raw=g.fetch;a.items['e:1']=todo('1','일');
 g.fetch=async(u,x)=>{const res=await raw(u,x);if(x.method==='POST')for(const f of g.files.values())f.trashed=true;return res};
 await a.sync(1000);g.fetch=raw;
 const b=pc(g);await b.sync(1100);assert.ok(b.items['e:1']);
});
test('드라이브가 판 번호를 알려 주지 않아도 예전처럼 맞춘다',async()=>{
 const g=fake({revs:false}),a=pc(g),b=pc(g);
 a.items['e:1']=todo('1','일');await a.sync(1000);await b.sync(1100);b.items['e:1']={...b.items['e:1'],done:true};
 assert.equal((await b.sync(1200)).error,undefined);await a.sync(1300);assert.equal(a.items['e:1'].done,true);
});
// 지운 번호가 ‘없는 것’과 ‘깨져서 못 읽은 것’은 다르다. 깨진 채로 오래 꺼 둔 PC를 켜면 지운 것이 말없이 되살아났다.
test('다른 PC의 파일이 상해 지운 것을 다 알 수 없으면, 이 PC에만 남은 것을 올리지도 지우지도 않고 물어본다 (WD-114 4번)',async()=>{
 const day=86400000,{MAX_GONE,tagsIn}=require('../app/own-merge.cjs'),late=450*day;
 const ruin={
  '짧은 글자':d=>{d.gone='bad'},'첫 글자':d=>{d.gone=d.gone.replace(/^./,'!')},'가운데 글자':d=>{d.gone=d.gone.slice(0,11)+'가'+d.gone.slice(12)},'숫자':d=>{d.gone=5},'빈 값':d=>{d.gone=null},'목록':d=>{d.gone=[d.gone]},
  '빠진 칸':d=>{delete d.gone},'앞이 잘림':d=>{d.gone=d.gone.slice(3)},'여덟 글자가 빠짐':d=>{d.gone=d.gone.slice(8)},'다른 번호로 바뀜':d=>{d.gone='AAAAAAAA'+d.gone.slice(8)},
  '지움 표시의 줄':d=>{d.items['e:'+(MAX_GONE-1)]={t:'?',d:null}},'파일 전체':null};
 for(const [name,change] of Object.entries(ruin)){
  const g=fake(),a=pc(g),b=pc(g),old=['m:1','s:2','b:3'];
  Object.assign(a.items,{'m:1':{id:'1',text:'지운 메모'},'s:2':{id:'2',title:'지운 지출',kind:'work',amt:4000,biz:'업무'},'b:3':{id:'3',kind:'work',name:'업무',b:98000},'m:keep':{id:'keep',text:'남길 메모'}});
  for(let i=0;i<MAX_GONE;i++)a.items['e:'+i]=todo(String(i),'일 '+i);
  await a.sync(1000);await b.sync(1100);
  for(const k of old)delete a.items[k];await a.sync(2000);for(let i=0;i<MAX_GONE;i++)delete a.items['e:'+i];await a.sync(3000,'drop');
  g.clock=late;await a.sync(late);const f=g.files.get(a.file),whole=f.text,tags=tagsIn(JSON.parse(whole)),all=()=>{const now=tagsIn(JSON.parse(f.text));return tags.every(t=>now.includes(t))};assert.equal(tags.length,3);
  if(change){const d=JSON.parse(whole);change(d);f.text=JSON.stringify(d)}else f.text=whole.slice(0,whole.length>>1);
  const had=Object.keys(b.items).length,writes=f.writes,r=await b.sync(late+100);
  // 모르는 것은 말한다. 이 PC의 자료는 그대로 두고, 드라이브에는 되살리지 않는다.
  assert.ok(r.doubt?.length,name+': 물어본다');for(const k of r.doubt)assert.ok(b.items[k],name);
  const sees=async()=>{const c=pc(g);await c.sync(late+200);return Object.keys(c.items)},back=()=>[...g.files.values()].some(x=>{try{return Object.entries(JSON.parse(x.text).items).some(([k,v])=>k!=='m:keep'&&v.d)}catch{return false}});
  assert.ok(!back(),name+': 드라이브에 되살아남');assert.equal(f.writes,writes,'남의 파일은 고치지 않는다');assert.ok((await sees()).every(k=>k==='m:keep'),name);
  // 다시 맞춰도 그대로 물어보고, 그 사이 새로 적은 것은 지금처럼 올라간다.
  b.items['m:new']={id:'new',text:'새로 적은 메모'};const again=await b.sync(late+300);
  assert.deepEqual([...again.doubt].sort(),[...r.doubt].sort(),name);assert.ok((await sees()).includes('m:new'),name);assert.ok(!back()||Object.keys(b.items).length<=had+1);
  // 파일의 주인 PC가 켜지면 적어 둔 번호로 되살려 다시 쓰고, 꺼 두었던 PC도 묻지 않고 맞춰진다.
  const healed=await a.sync(late+400);assert.equal(healed.doubt,undefined,name);assert.ok(all(),name+': 지운 번호를 모두 되살린다');assert.equal(JSON.parse(f.text).lost,undefined);
  const fine=await b.sync(late+500);assert.equal(fine.doubt,undefined,name);assert.deepEqual(Object.keys(b.items).sort(),['m:keep','m:new'],name);assert.deepEqual((await sees()).sort(),['m:keep','m:new'],name);
  g.calls.length=0;await a.sync(late+600);assert.ok(!g.calls.some(c=>c.startsWith('PATCH')),name+': 고친 뒤에는 다시 쓰지 않는다')
 }
});
test('상한 파일을 되살릴 수 없으면 선생님이 정한 대로 한다 (WD-114 4번)',async()=>{
 const day=86400000,{MAX_GONE}=require('../app/own-merge.cjs'),late=450*day;
 const make=async()=>{
  const g=fake(),a=pc(g),b=pc(g);a.items['m:1']={id:'1',text:'첫 메모'};a.items['m:2']={id:'2',text:'둘째 메모'};a.items['m:keep']={id:'keep',text:'남길 메모'};
  for(let i=0;i<MAX_GONE;i++)a.items['e:'+i]=todo(String(i),'일 '+i);
  await a.sync(1000);await b.sync(1100);delete a.items['m:1'];delete a.items['m:2'];await a.sync(2000);for(let i=0;i<MAX_GONE;i++)delete a.items['e:'+i];await a.sync(3000,'drop');g.clock=late;await a.sync(late);
  const f=g.files.get(a.file),d=JSON.parse(f.text);d.gone='bad';f.text=JSON.stringify(d);
  // 주인 PC도 번호를 적어 둔 것이 없다. 파일을 다시 쓰되, 잃은 번호가 있다고 적어 둔다.
  delete a.led['#'].g;await a.sync(late+10);const now=JSON.parse(f.text);assert.equal(now.lost,1);assert.equal(now.gone,undefined);
  const r=await b.sync(late+100);assert.deepEqual([...r.doubt].sort(),['m:1','m:2']);return {g,a,b}
 };
 // 올리기로 하면 다른 PC에도 다시 생긴다.
 const up=await make();assert.equal((await up.b.sync(late+200,'push')).doubt,undefined);await up.a.sync(late+300);assert.equal(up.a.items['m:1'].text,'첫 메모');assert.equal((await up.b.sync(late+400)).doubt,undefined);
 // 지우기로 하면 지움 표시가 남아 다른 PC에서도 되살아나지 않는다. 고친 것은 남긴다.
 const cut=await make();delete cut.b.items['m:1'];cut.b.items['m:2']={id:'2',text:'고친 메모'};assert.equal((await cut.b.sync(late+200,'drop')).doubt,undefined);
 await cut.a.sync(late+300);assert.deepEqual(Object.keys(cut.a.items).sort(),['m:2','m:keep']);assert.equal(cut.a.items['m:2'].text,'고친 메모');
 // 장부까지 잃은 PC의 옛 항목도 말없이 올리지 않는다. 백업을 되살린 뒤라면 그 내용을 남긴다.
 const blank=await make();blank.b.led={};const r=await blank.b.sync(late+200);assert.deepEqual([...r.doubt].filter(k=>k[0]==='m').sort(),['m:1','m:2']);assert.ok((await blank.b.sync(late+250)).doubt.includes('m:1'));
 const mine=await make();mine.b.led={};assert.equal((await mine.b.sync(late+200,'mine')).doubt,undefined);
 // 이 PC의 파일만 상했을 때는 물어볼 것이 없다. 이 PC의 자료로 다시 채운다.
 const g=fake(),solo=pc(g);solo.items['m:1']={id:'1',text:'메모'};await solo.sync(1000);g.files.get(solo.file).text='{깨진 글';const s=await solo.sync(2000);assert.equal(s.doubt,undefined);assert.ok(JSON.parse(g.files.get(solo.file).text).items['m:1'].d)
});
