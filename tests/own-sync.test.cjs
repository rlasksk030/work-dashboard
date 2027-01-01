'use strict';
// 드라이브에 올리고 받는 흐름을 가상 드라이브로 확인한다. 실제 구글에는 접속하지 않는다.
const test=require('node:test'),assert=require('node:assert/strict');
const {run,FILE}=require('../app/own-sync.cjs');
// 가상 드라이브: 이 프로그램이 만든 파일만 보인다.
function fake({revs=true}={}){
 const files=new Map(),calls=[];let n=0,down=null,made=0;
 // 드라이브는 내용을 쓸 때마다 새 판 번호를 붙인다. revs가 false면 번호를 알려 주지 않는 때를 흉내 낸다.
 const rev=f=>revs&&f.rev?{headRevisionId:f.rev}:{};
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
  if(u.pathname.startsWith('/upload/')){f.text=init.body;f.writes=(f.writes||0)+1;f.rev='rev'+(++made);return reply({id,...rev(f)})}
  if(method==='PATCH'){Object.assign(f,JSON.parse(init.body));return reply({id})}
  return reply(f.text);
 };
 return {fetch,files,calls,set down(v){down=v}};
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
test('두 PC가 동시에 파일을 만들었으면 하나로 모으고 나머지는 휴지통으로 옮긴다',async()=>{
 const g=fake(),a=pc(g),b=pc(g);
 a.items['e:a']=todo('a','학교 PC');await a.sync(1000);
 // b는 a의 파일이 보이기 전에 따로 만들었다.
 g.files.set('file00000009',{text:JSON.stringify({app:'work-dashboard',kind:'own',v:1,items:{'e:b':{t:900,d:todo('b','노트북')}}}),name:FILE});
 const c=pc(g);await c.sync(2000);
 assert.deepEqual(Object.keys(c.items).sort(),['e:a','e:b']);
 assert.equal(g.files.get('file00000009').trashed,true);assert.ok(!g.files.get('file00000001').trashed);
 assert.deepEqual(Object.keys(JSON.parse(g.files.get('file00000001').text).items).sort(),['e:a','e:b']);
 await b.sync(3000);assert.deepEqual(Object.keys(b.items).sort(),['e:a','e:b']);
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
test('다른 PC가 계속 쓰고 있으면 이 PC의 자료와 장부를 그대로 두고 다음에 맞춘다',async()=>{
 const g=fake(),a=pc(g);a.items['e:1']=todo('1','일');await a.sync(1000);
 a.items['e:2']=todo('2','새 일');const f=g.files.get(a.file),raw=g.fetch,led=a.led;let n=0;
 const r=await run({key:'key',signal,items:a.items,led,file:a.file,now:2000,fetch:async(u,i)=>{const got=await raw(u,i);if(u.includes('alt=media'))f.rev='other'+(++n);return got}});
 assert.deepEqual(r,{error:'busy'});assert.equal(n,4);assert.equal(f.writes,1);
 await a.sync(3000);assert.ok(JSON.parse(f.text).items['e:2'].d);
});
test('드라이브가 판 번호를 알려 주지 않아도 예전처럼 맞춘다',async()=>{
 const g=fake({revs:false}),a=pc(g),b=pc(g);
 a.items['e:1']=todo('1','일');await a.sync(1000);await b.sync(1100);b.items['e:1']={...b.items['e:1'],done:true};
 assert.equal((await b.sync(1200)).error,undefined);await a.sync(1300);assert.equal(a.items['e:1'].done,true);
});
