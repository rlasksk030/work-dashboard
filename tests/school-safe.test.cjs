'use strict';
// 비상연락망과 학교 계정을 여러 PC에서 함께 보기. 가상 드라이브와 가상 보관함만 씁니다.
const test=require('node:test'),assert=require('node:assert/strict');
const {safeFolder,together,seal,unseal,clean}=require('../app/school-safe.cjs');
const {schoolSheets}=require('../app/school-sheets.cjs');
const err=code=>Object.assign(Error(code),{code});
const png=(...n)=>new Uint8Array([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,...n]);
const ROOT='fixtureSchoolFolder';
// 가상 드라이브: 파일, 올리는 중인 요청, 열람 기록 표.
function cloud(){
 const d={files:new Map(),rows:[],online:true,outsider:false,n:0,downloads:0,before:null,strict:false,seen:new Set(),opened:[]};
 d.files.set(ROOT,{id:ROOT,trashed:false,parents:[],appProperties:{}});
 // strict: 구글의 파일별 권한처럼 그 계정이 만들었거나 선택 창에서 고른 파일만 보인다. 학교 폴더는 모두 이미 골랐다고 본다.
 d.folder=(role,who=role,manager=false)=>{
  const sees=f=>!d.strict||f.id===ROOT||d.seen.has(who+' '+f.id);
  const live=()=>{if(!d.online)throw err('network')};
  const strip=f=>{const {content,...m}=f;return structuredClone({...m,size:String(content?.length||0)})};
  const api=async(url,params,method='GET',body)=>{
   live();
   if(url==='sheets/'+d.logId+'/values/A1:append'){d.rows.push(...body.values);return {}}
   if(url.startsWith('sheets/'))return {values:structuredClone(d.rows)};
   if(method==='POST'){const f={id:'fixtureLogFile'+ ++d.n,trashed:false,...body};d.files.set(f.id,f);d.logId=f.id;d.seen.add(who+' '+f.id);return strip(f)}
   if(url==='drive'){const kind=/value='(\w+)' }$/.exec(params.q)[1];
    return {files:[...d.files.values()].filter(f=>!f.trashed&&f.appProperties.wdKind===kind&&sees(f)).map(strip)}}
   const f=d.files.get(url.split('/')[1]);if(!f||!sees(f))throw err('permission');
   if(method==='PATCH'){for(const [k,v] of Object.entries(body.appProperties))if(v===null)delete f.appProperties[k];else{assert.ok(Buffer.byteLength(k+v)<=124);f.appProperties[k]=v}}
   return strip(f);
  };
  const driveRequest=async(url,method,body)=>{
   live();
   if(method==='GET'){d.downloads++;const f=d.files.get(url.pathname.split('/').pop());return {status:200,arrayBuffer:async()=>f.content}}
   if(method==='PUT'){
    const up=d.pending;if(d.before){const f=d.before;d.before=null;f()}
    const f=d.files.get(up.id)||{id:up.id,trashed:false,parents:up.meta.parents};
    d.files.set(up.id,{...f,...up.meta,parents:f.parents,content:Buffer.from(body)});d.seen.add(who+' '+up.id);return {status:200,json:async()=>({id:up.id})}
   }
   const base=url.origin+url.pathname,old=method==='PATCH'&&base.split('/').pop();
   if(d.mid){const f=d.mid;d.mid=null;await f()}
   d.pending={id:old||'fixtureSafeFile'+ ++d.n,meta:JSON.parse(body)};
   return {status:200,headers:new Headers({location:base+'?upload_id=fixture'})};
  };
  return safeFolder({api,driveRequest,check:()=>({school:'school-a',sharedFolder:ROOT,sheets:true}),
   checkDestination:async()=>{live();if(d.outsider)throw err('outsider');return ''},teamAccess:async()=>[],within:()=>({}),base:'drive',sheets:'sheets/',user:{role},manager:()=>manager,
   pick:async ids=>{d.opened.push(ids);if(d.refuse)throw err('picker');for(const id of d.only||ids)d.seen.add(who+' '+id)}});
 };
 // base가 가상 주소라 내려받기 주소만 진짜 모양으로 바꿔 준다.
 return d;
}
const memory=()=>{
 const kept=new Map(),cell=k=>({read:()=>kept.has(k)?structuredClone(kept.get(k)):null,write:v=>{if(cell.fail===k)throw Error('storage');kept.set(k,structuredClone(v))},clear:()=>kept.delete(k)});
 return {kept,cell,stores:{locks:cell('locks'),index:cell('index'),state:cell('state'),file:(s,g)=>cell(s+'-'+g)}};
};
let schools=0;
function pc(d,role,email=role+'@school.example',manager=false){
 const m=memory(),school='pc'+ ++schools;
 return {...m,as:(r=role,mail=email)=>together({stores:m.stores,school,user:{role:r,email:mail},remote:d.folder(r,mail,manager)})};
}
// safeFolder는 base를 URL로 만들어 내려받는다. 검사용 짧은 이름을 URL로 읽을 수 있게 한다.
const RealURL=globalThis.URL;
globalThis.URL=class extends RealURL{constructor(u,b){super(/^drive\//.test(u)?'https://fixture.example/'+u:u,b)}};
async function ready(){
 const d=cloud(),a=pc(d,'admin'),t=pc(d,'teacher');
 await a.as().use('lock','save',{name:'과학실 문',kind:'실 비밀번호',value:'가상-7788#'});
 await a.as().use('docs','save',{slot:'contacts',name:'비상연락망.png',bytes:png(1,2,3),text:'이름\t번호\n가온별\t000',confirmed:true});
 await a.as().use('docs','save',{slot:'duty',name:'업무배정표.png',bytes:png(9),confirmed:true});
 return {d,a,t};
}
test('암호화한 내용은 열쇠와 학교가 맞을 때만 열린다',()=>{
 const x=seal({a:'비밀'},'s1');
 assert.equal(x.bytes.includes(Buffer.from('비밀')),false);
 assert.deepEqual(unseal(x.bytes,x.key,'s1'),{a:'비밀'});
 assert.throws(()=>unseal(x.bytes,x.key,'s2'));assert.throws(()=>unseal(x.bytes,seal({},'s1').key,'s1'));
 const bent=Buffer.from(x.bytes);bent[bent.length-1]^=1;assert.throws(()=>unseal(bent,x.key,'s1'));
 assert.ok(Buffer.byteLength('wdSeal'+x.key)<=124);
 assert.throws(()=>clean({items:[{id:'1',name:'a',kind:'기타'}],docs:{}}));
 assert.throws(()=>clean({items:[],docs:{contacts:{name:'a.png',data:Buffer.from('MZ').toString('base64'),text:'',at:'',by:''}}}));
});
test('관리자가 한 번 켜면 다른 PC에서 보고 복사하고, 파일에는 값이 드러나지 않는다',async()=>{
 const {d,a,t}=await ready();
 // 켜기 전에는 아무것도 올리지 않는다.
 assert.equal(d.files.size,1);assert.equal(await t.as().sync(),false);
 assert.deepEqual(a.as().state(),{on:false,pick:0,items:1,docs:['비상연락망'],alone:2});
 await assert.rejects(t.as().share(),/permission/);
 await a.as().share();
 const file=[...d.files.values()].find(f=>f.appProperties.wdKind==='safe'),raw=JSON.stringify(file)+file.content.toString('latin1');
 for(const word of ['가상-7788#','과학실','가온별','비상연락망.png'])assert.equal(raw.includes(word)||file.content.includes(Buffer.from(word)),false,word);
 assert.equal(a.as().state().alone,0);
 assert.equal(await t.as().sync(),true);
 const list=await t.as().use('lock','list');
 assert.equal(JSON.stringify(list).includes('7788'),false);assert.deepEqual(list.log,[]);
 assert.equal((await t.as().use('lock','show',{id:list.items[0].id})).value,'가상-7788#');
 assert.equal((await t.as().use('lock','copy',{id:list.items[0].id})).value,'가상-7788#');
 const doc=await t.as().use('docs','open',{slot:'contacts'});
 assert.deepEqual([...doc.bytes],[...png(1,2,3)]);assert.match(doc.text,/가온별/);
 // 업무배정표 파일은 보내지 않는다. 표로 따로 함께 본다.
 await assert.rejects(t.as().use('docs','open',{slot:'duty'}));
 // 본 기록은 관리자에게 모인다. 값은 적지 않는다.
 await t.as().sync();
 assert.deepEqual((await a.as().seen()).map(x=>[x.who,x.name,x.act]),[['teacher@school.example','과학실 문','보기'],['teacher@school.example','과학실 문','복사'],['teacher@school.example','비상연락망','보기']]);
 assert.equal(JSON.stringify(d.rows).includes('7788'),false);await assert.rejects(t.as().seen(),/permission/);
 // 선생님은 고치지 못한다.
 for(const [k,op,x] of [['lock','save',{name:'x',kind:'기타',value:'y'}],['lock','delete',{id:list.items[0].id}],['docs','remove',{slot:'contacts',confirmed:true}]])await assert.rejects(t.as().use(k,op,x));
 // 바뀐 것이 없으면 다시 내려받지 않는다.
 const n=d.downloads;assert.equal(await t.as().sync(),false);assert.equal(d.downloads,n);
});
test('켠 뒤에는 고치고 지우고 새로 넣은 것이 알아서 바뀌고, 열쇠도 새로 만든다',async()=>{
 const {d,a,t}=await ready();await a.as().share();await t.as().sync();
 const safe=()=>[...d.files.values()].find(f=>f.appProperties.wdKind==='safe'),key=safe().appProperties.wdSeal;
 const id=(await a.as().use('lock','list')).items[0].id;
 await a.as().use('lock','save',{id,name:'과학실 문',value:'바뀐값'});
 assert.notEqual(safe().appProperties.wdSeal,key);
 assert.deepEqual(await a.as().use('lock','saveAll',{items:[{name:'과학실 문',kind:'기타',value:'1'},{name:'방송실',kind:'공용 아이디',value:'2'}]}),{ok:true,put:1,skip:1});
 await a.as().use('docs','save',{slot:'accounts',name:'계정.png',bytes:png(5),text:'',confirmed:true});
 await a.as().use('docs','remove',{slot:'contacts',confirmed:true});
 assert.equal(await t.as().sync(),true);
 const now=await t.as().use('lock','list');
 assert.deepEqual(now.items.map(i=>i.name),['과학실 문','방송실']);assert.equal((await t.as().use('lock','show',{id})).value,'바뀐값');
 assert.deepEqual((await t.as().use('docs','list')).slots.map(s=>!!s.file),[false,false,true]);
 // 지운 파일은 관리자 PC에서 되돌릴 수 있고, 되돌리면 다시 함께 보인다.
 await a.as().use('docs','restore',{slot:'contacts',confirmed:true});await t.as().sync();
 assert.match((await t.as().use('docs','open',{slot:'contacts'})).text,/가온별/);
 await a.as().use('lock','delete',{id});await t.as().sync();
 assert.deepEqual((await t.as().use('lock','list')).items.map(i=>i.name),['방송실']);
});
test('폴더에 저장하지 못하면 이 PC에서도 바꾸지 않고, 보기는 그대로 된다',async()=>{
 const {d,a,t}=await ready();await a.as().share();await t.as().sync();
 const before=structuredClone(a.kept),id=(await a.as().use('lock','list')).items[0].id;
 d.online=false;
 await assert.rejects(a.as().use('lock','save',{id,name:'과학실 문',value:'x'}),/network/);
 await assert.rejects(a.as().use('docs','remove',{slot:'contacts',confirmed:true}),/network/);
 assert.deepEqual(a.kept,before);
 assert.equal((await t.as().use('lock','show',{id})).value,'가상-7788#');await assert.rejects(t.as().sync(),/network/);
 // 못 보낸 기록은 남아 있다가 이어지면 보낸다.
 d.online=true;await t.as().sync();assert.equal(d.rows.length,1);await t.as().sync();assert.equal(d.rows.length,1);
 // 명단 밖의 사람에게 열린 폴더에는 읽지도 쓰지도 않는다.
 d.outsider=true;await assert.rejects(a.as().use('lock','save',{id,name:'과학실 문',value:'x'}),/outsider/);
 // 열람 기록을 저장하지 못하면 값을 돌려주지 않는다.
 t.cell.fail='state';await assert.rejects(t.as().use('lock','show',{id}));t.cell.fail='locks';await assert.rejects(t.as().use('lock','show',{id}));
});
test('두 관리자가 함께 고쳐도 서로 지우지 않고, 저장하는 동안 본 기록도 남는다',async()=>{
 const {d,a}=await ready(),b=pc(d,'admin','second@school.example');
 await b.as().use('lock','save',{name:'이 PC에만',kind:'기타',value:'혼자'});
 await a.as().share();await b.as().sync();
 assert.equal(b.as().state().alone,1);
 await b.as().use('lock','save',{name:'체육관',kind:'기타',value:'b'});
 await a.as().use('lock','save',{name:'도서관',kind:'기타',value:'a'});await b.as().sync();
 const names=async x=>(await x.as().use('lock','list')).items.map(i=>i.name).sort();
 assert.deepEqual(await names(a),['과학실 문','도서관','체육관']);assert.deepEqual(await names(b),['과학실 문','도서관','이 PC에만','체육관'].sort());
 const id=(await a.as().use('lock','list')).items[0].id,data=()=>a.stores.locks.read();
 d.before=()=>{const x=data();x.log.unshift({at:'2027-01-06T00:00:00.000Z',who:'t',name:'그사이',act:'보기'});a.stores.locks.write(x)};
 await a.as().use('lock','save',{id,name:'과학실 문',value:'새값'});
 assert.ok(data().log.some(x=>x.name==='그사이'));assert.equal(data().items.find(i=>i.id===id).value,'새값');
 // 그사이 다른 판이 올라왔으면 쓰지 않는다.
 await assert.rejects(d.folder('admin').push({items:[],docs:{}},'오래된 판'),/changed/);await assert.rejects(d.folder('teacher').push({items:[],docs:{}},''),/permission/);
});
test('멈추면 다른 PC에서 사라지고 넣은 PC에는 남으며, 파일이 없어져도 받아 둔 것은 남는다',async()=>{
 const {d,a,t}=await ready();await a.as().share();await t.as().sync();
 // 관리자 PC에 다른 선생님이 로그인해 맞춰도 관리자가 넣은 자료는 남는다.
 await a.as('teacher','other@school.example').sync();
 const safe=[...d.files.values()].find(f=>f.appProperties.wdKind==='safe');
 safe.trashed=true;await t.as().sync();await a.as().sync();
 assert.equal((await t.as().use('lock','list')).items.length,1);assert.equal(a.as().state().alone,2);
 await a.as().share();assert.equal(await t.as().sync(),true);assert.equal((await t.as().use('lock','list')).items.length,1);
 await assert.rejects(t.as().stop(),/permission/);
 await a.as().stop();assert.equal(await t.as().sync(),true);
 assert.deepEqual((await t.as().use('lock','list')).items,[]);assert.equal((await t.as().use('docs','list')).slots.some(s=>s.file),false);
 assert.equal([...t.kept.keys()].some(k=>/^contacts/.test(k)),false);
 assert.equal((await a.as().use('lock','list')).items.length,1);assert.match((await a.as().use('docs','open',{slot:'contacts'})).text,/가온별/);
 await a.as('teacher','other@school.example').sync();assert.equal((await a.as().use('lock','list')).items.length,1);
 // 다시 켤 수 있다.
 await a.as().share();await t.as().sync();assert.equal((await t.as().use('lock','list')).items.length,1);
});
test('화면이 부르는 작업 이름으로는 함께 보는 자료에 닿지 않는다',async()=>{
 const run=schoolSheets({login:{readConfig:()=>null},user:{email:'a@school.example'},signal:new AbortController().signal,active:()=>true});
 assert.equal(typeof run.safe.pull,'function');
 for(const op of ['safe','pull','push','readLog'])assert.ok((await run(op,{})).error,op);
});
test('저장하는 몇 초 사이에 다른 관리자가 먼저 저장하면 덮지 않는다',async()=>{
 const {d,a}=await ready(),b=pc(d,'admin','second@school.example');
 // 처음 켤 때 겹쳐도 파일이 둘로 갈리지 않는다.
 await b.as().use('lock','save',{name:'도서관',kind:'기타',value:'y'});
 d.mid=()=>a.as().share();await assert.rejects(b.as().share(),/changed/);
 assert.equal([...d.files.values()].filter(f=>f.appProperties.wdKind==='safe').length,1);
 await b.as().share();await a.as().sync();assert.equal(a.as().state().items,2);
 d.mid=()=>a.as().use('lock','save',{name:'급식실',kind:'기타',value:'a'});
 await assert.rejects(b.as().use('lock','save',{name:'방송실',kind:'기타',value:'b'}),/changed/);
 await b.as().sync();await b.as().use('lock','save',{name:'방송실',kind:'기타',value:'b'});await a.as().sync();
 for(const p of [a,b])assert.deepEqual((await p.as().use('lock','list')).items.map(i=>i.name).sort(),['과학실 문','급식실','도서관','방송실']);
});
test('다른 계정이 만든 파일이 안 보이면 한 번 골라 연결하고, 다음부터는 알아서 들어온다',async()=>{
 const {d,a,t}=await ready();d.strict=true;
 await a.as().share();
 // 학교 폴더에는 파일 번호만 적는다. 값이나 이름은 적지 않는다.
 const root=d.files.get(ROOT).appProperties;assert.deepEqual(Object.keys(root).sort(),['wdFileLog','wdFileSafe']);
 await a.as().sync();
 // 선생님: 자료는 아직 없고, 골라야 할 파일이 둘 있다고 알린다.
 assert.equal(await t.as().sync(),false);assert.equal(t.as().state().pick,2);assert.equal(t.as().state().items,0);assert.deepEqual(d.opened,[]);
 // 선택 창을 닫으면 그대로다. 하나만 고르면 나머지를 다시 알린다.
 d.refuse=true;await assert.rejects(t.as().link(),/picker/);d.refuse=false;assert.equal(t.as().state().pick,2);
 d.only=[root.wdFileSafe];assert.equal(await t.as().link(),1);d.only=null;
 assert.equal(await t.as().sync(),true);assert.equal(t.as().state().items,1);
 const id=(await t.as().use('lock','list')).items[0].id;
 assert.equal((await t.as().use('lock','show',{id})).value,'가상-7788#');
 // 기록표를 아직 못 쓰는 동안 본 기록은 남아 있다가, 연결하면 보낸다.
 await t.as().sync();assert.equal(d.rows.length,0);
 assert.equal(await t.as().link(),0);await t.as().sync();assert.equal(d.rows.length,1);assert.equal(t.as().state().pick,0);
 // 그 뒤로 관리자가 고친 것은 다시 고르지 않아도 들어온다.
 const n=d.opened.length;await a.as().use('lock','save',{name:'방송실',kind:'실 비밀번호',value:'x'});
 assert.equal(await t.as().sync(),true);assert.equal(t.as().state().items,2);assert.equal(d.opened.length,n);
 // 멈추면 새로 온 선생님에게 고르라고 하지 않는다.
 await a.as().stop();const late=pc(d,'teacher','late@school.example');await late.as().sync();assert.equal(late.as().state().pick,1);
 assert.equal(root.wdFileSafe,undefined);
});
test('다른 관리자의 파일이 안 보여도 하나 더 만들지 않고, 공용 계정에서는 지운 파일을 고르라고 하지 않는다',async()=>{
 const {d,a}=await ready(),b=pc(d,'admin','second@school.example');d.strict=true;
 await a.as().share();const files=d.files.size;
 await b.as().use('lock','save',{name:'도서관',kind:'기타',value:'y'});
 await assert.rejects(b.as().share(),/safePick/);assert.equal(d.files.size,files);assert.equal(b.as().state().items,1);
 await b.as().link();await b.as().sync();await b.as().share();assert.equal(d.files.size,files);assert.equal(b.as().state().items,2);
 // 공용 계정
 const m=pc(d,'admin','shared@school.example',true),root=d.files.get(ROOT).appProperties;
 for(const id of [root.wdFileSafe,root.wdFileLog]){d.files.delete(id)}
 await m.as().sync();assert.equal(m.as().state().pick,0);assert.equal(root.wdFileSafe,undefined);
 await m.as().use('lock','save',{name:'급식실',kind:'기타',value:'z'});await m.as().share();assert.equal(m.as().state().on,true);
});
