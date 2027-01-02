'use strict';
// 내 자료 맞추기를 실제 본체(main.cjs)와 화면으로 확인한다. 다른 PC는 가상 드라이브의 파일을 고쳐서 흉내 낸다.
// 임시 프로필, 가상 계정과 응답만 쓰고 외부 통신은 막는다.
const {app,BrowserWindow}=require('electron');
require('./ipc-guard.cjs')([]);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-own-'));
app.setPath('userData',root);app.setPath('sessionData',root);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
const email='first@school.example',fileScope='https://www.googleapis.com/auth/drive.file';
const configFile=path.join(root,'school-login.json');
fs.writeFileSync(configFile,JSON.stringify({schoolId:'demo',clientId:'test.apps.googleusercontent.com',domain:'school.example',
 members:[{email,role:'teacher'},{email:'lead@school.example',role:'admin'}]}));
// 가상 드라이브: 이 프로그램이 만든 파일만 보인다.
const real=global.fetch,files=new Map(),calls=[];
let net='up',refuse=0,made=0;
const reply=(body,status=200)=>new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
global.fetch=async(url,opts={})=>{
 const u=new URL(url),method=opts.method||'GET';
 if(u.hostname==='127.0.0.1')return real(url,opts);
 if(u.hostname!=='www.googleapis.com')throw Error('blocked');
 calls.push(method+' '+u.pathname);
 if(net!=='up')throw Error('offline');
 if(refuse){refuse--;return reply({},401)}
 const id=u.pathname.split('/').pop();
 if(u.pathname==='/drive/v3/files'&&method==='GET')return reply({files:[...files].filter(([,f])=>!f.trashed).map(([id])=>({id}))});
 if(u.pathname==='/drive/v3/files'&&method==='POST'){const id='ownfile'+String(++made).padStart(6,'0');files.set(id,{text:'',name:JSON.parse(opts.body).name});return reply({id})}
 const f=files.get(id);
 if(!f)return reply({},404);
 if(method==='GET'&&u.searchParams.get('fields'))return reply({id,trashed:!!f.trashed});
 if(u.pathname.startsWith('/upload/')){f.text=opts.body;return reply({id})}
 if(method==='PATCH'){Object.assign(f,JSON.parse(opts.body));return reply({id})}
 return reply(f.text);
};
const lib=require('../app/school-login.cjs'),create=lib.createLogin,store=lib.privateFile;
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
lib.privateFile=f=>store(f,storage);
const asked=[];let dead=false,ownNext=false;
lib.createLogin=options=>create({...options,storage,openExternal:async url=>{
 const q=new URL(url).searchParams;asked.push(Object.fromEntries(q));ownNext=q.get('scope').includes(fileScope);
 await real(q.get('redirect_uri')+'?state='+q.get('state')+'&code=fixture');
},request:async(_,params)=>{
 if(dead&&params.refresh_token==='own-refresh')throw Error(lib.messages.grant);
 const own=params.grant_type==='authorization_code'?ownNext:params.refresh_token==='own-refresh';
 return {id_token:'fixture',access_token:'key',refresh_token:params.grant_type==='authorization_code'?(own?'own-refresh':'login-refresh'):undefined,
  expires_in:3600,scope:own?'openid email '+fileScope:'openid email'};
},validate:async()=>({email,sub:'first',hd:'school.example',email_verified:true,exp:Math.floor(Date.now()/1000)+3600})});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const auth=lib.createLogin({configFile,userData:root}),signal=new AbortController().signal;
 await auth.signIn(false,signal);
 require('../app/main.cjs');
 let w;
 const js=s=>w.webContents.executeJavaScript('try{'+s+'\n}catch(e){({__err:String(e&&e.stack||e)})}').then(v=>{if(v&&v.__err)throw Error(v.__err);return v});
 const open=async()=>{
  for(let i=0;i<150;i++){
   await wait(80);w=BrowserWindow.getAllWindows().at(-1);
   if(w&&!w.webContents.isLoading()&&await js('window.dashApp?.account.mode==="school"&&typeof ownDraw==="function"').catch(()=>false))return;
  }
  throw Error('화면이 열리지 않았어요');
 };
 await open();
 const until=async(what,test,ms=9000)=>{for(const end=Date.now()+ms;Date.now()<end;){if(await test())return;await wait(120)}assert.fail(what)};
 const doc=()=>{const live=[...files.values()].filter(f=>!f.trashed);assert.equal(live.length,1,'드라이브의 파일은 하나');return JSON.parse(live[0].text)};
 const put=change=>{const live=[...files.values()].find(f=>!f.trashed),d=JSON.parse(live.text);change(d.items);live.text=JSON.stringify(d)};
 const note=()=>js('document.getElementById("ownNote").textContent');
 const msg=()=>js('document.getElementById("ownMsg").textContent');
 const press=act=>js('document.querySelector("#ownActs [data-own='+act+']").click()');
 const idle=()=>until('맞추기가 끝남',async()=>await js('document.getElementById("ownBlock").getAttribute("aria-busy")==="false"'));
 // 화면의 자료는 저장된 것을 읽어 확인하고, 이 PC에서 고친 것은 저장된 자료를 고친 뒤 화면을 새로 열어 흉내 낸다.
 const space=await js('localStorage.getItem("work-dash-space-v1")==="live"?"work-dash-live-v1":"work-dash-v2"');
 const state=async()=>JSON.parse(await js('localStorage.getItem('+JSON.stringify(space)+')'));
 const ledger=async()=>JSON.parse(await js('localStorage.getItem("work-dash-own-v1")'));
 const edit=async change=>{
  await idle();const s=await state();change(s);
  await js('localStorage.setItem('+JSON.stringify(space)+','+JSON.stringify(JSON.stringify(s))+');location.reload();true');
  await wait(300);await open();
 };
 const memo=text=>js('document.getElementById("memoin").value='+JSON.stringify(text)+';document.getElementById("memof").requestSubmit();true');
 const titles=async()=>(await state()).events.filter(e=>e.cal==='me').map(e=>e.title).sort();
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const mine=(id,title,kind='마감')=>({id,cal:'me',date:day,time:'',title,kind,from:'직접',done:false});

 // 1. 켜기 전: 아무것도 드라이브로 가지 않는다. (새 프로필은 처음 저장할 때 자료가 생긴다.)
 await js('location.hash="set-backup";true');
 await memo('켜기 전에 적은 메모');
 await until('처음 저장',async()=>await js('localStorage.getItem('+JSON.stringify(space)+')!==null'));
 await edit(s=>{
  s.events.push(mine('t1','가정통신문 확인'),{...mine('s1','학교 달력 일정','일정'),cal:'school'});
  s.memos.unshift({id:'m1',text:'회의 3시',at:new Date().toISOString()});
 });
 assert.equal(await js('!document.getElementById("ownBlock").hidden&&document.querySelector("#ownActs [data-own=on]").textContent'),'켜기');
 assert.match(await note(),/학생 개인정보는 메모에 적지 마세요/);
 await memo('켜기 전에 적은 두 번째 메모');
 await wait(3200);
 assert.equal(calls.length,0);assert.equal(await ledger(),null);
 console.log('PASS 켜기 전에는 구글에 아무것도 보내지 않음');

 // 2. 켜기: 허용 한 번, 내 자료만 올라간다.
 await press('on');await idle();
 const ask=asked.at(-1);
 assert.equal(ask.scope,'openid email '+fileScope);assert.equal(ask.login_hint,email);assert.equal(ask.prompt,'consent');
 const firstKeys=Object.keys(doc().items);
 assert.equal(firstKeys.filter(k=>k[0]!=='u').length,4);assert.ok(firstKeys.includes('u:links')&&firstKeys.includes('u:layout'),'바로가기와 화면 배치도 올린다');assert.ok(firstKeys.includes('e:t1')&&firstKeys.includes('m:m1'));
 assert.ok(!JSON.stringify(doc()).includes('학교 달력 일정'),'학교 달력 일정은 올리지 않는다');
 assert.match(await note(),/켜져 있어요.*마지막으로 맞춘 때 · 오늘/);
 console.log('PASS 켜면 허용 한 번으로 내 할 일·메모만 드라이브에 올라감');

 // 3. 다른 PC에서 넣고·고치고·지운 것이 이 PC에 반영된다.
 const later=Date.now()+60000;
 put(items=>{
  items['e:o1']={t:later,d:mine('o1','노트북에서 적은 일')};
  items['m:m1']={t:later,d:{...items['m:m1'].d,text:'회의 4시로 바뀜'}};
  items['e:t1']={t:later,d:null};
  items['e:bad']={t:later,d:{id:'bad',cal:'me',title:42}};
 });
 await press('now');await idle();
 assert.deepEqual(await titles(),['노트북에서 적은 일']);
 let now=await state();
 assert.equal(now.memos.find(m=>m.id==='m1').text,'회의 4시로 바뀜');
 assert.ok(now.events.some(e=>e.id==='s1'),'학교 달력 일정은 그대로');
 assert.ok(!now.events.some(e=>e.id==='bad'),'모양이 맞지 않는 항목은 넣지 않는다');
 assert.ok(await js('document.body.textContent.includes("노트북에서 적은 일")&&document.body.textContent.includes("회의 4시로 바뀜")'),'화면에도 바로 보인다');
 console.log('PASS 다른 PC에서 넣고 고치고 지운 것이 이 PC에 반영됨');

 // 같은 할 일을 두 PC에서 고쳤을 때: 서로 다른 칸은 둘 다 남고, 같은 칸은 나중 것을 남기고 알린다.
 put(items=>{items['e:o1']={t:later+60000,d:{...items['e:o1'].d,title:'노트북에서 고친 일',place:'도서실'}}});
 await edit(s=>{const e=s.events.find(x=>x.id==='o1');e.time='14:00';e.title='이 PC에서 고친 일'});
 await press('now').catch(()=>{});await idle();
 await until('두 PC의 고침을 합침',async()=>(await state()).events.find(e=>e.id==='o1').place==='도서실');await idle();
 {const e=(await state()).events.find(x=>x.id==='o1');assert.deepEqual([e.title,e.time],['노트북에서 고친 일','14:00']);
  assert.deepEqual([doc().items['e:o1'].d.title,doc().items['e:o1'].d.time,doc().items['e:o1'].d.place],['노트북에서 고친 일','14:00','도서실'])}
 assert.match(await msg(),/나중 것으로 남겼어요 · ‘노트북에서 고친 일’/);
 put(items=>{items['e:o1']={t:later+120000,d:{...items['e:o1'].d,title:'노트북에서 적은 일',time:'',place:undefined}}});await press('now');await idle();
 assert.deepEqual(await titles(),['노트북에서 적은 일']);assert.equal(await msg(),'');
 console.log('PASS 같은 할 일을 두 PC에서 고치면 칸마다 합치고, 겹친 칸은 나중 것을 남겨 알림');

 // 4. 이 PC에서 적으면 저절로 올라가고, 고치고 지운 것도 올라간다.
 await memo('이 PC에서 방금 적은 메모');
 await until('적은 메모가 저절로 올라감',async()=>Object.values(doc().items).some(x=>x.d?.text==='이 PC에서 방금 적은 메모'));
 await edit(s=>{
  s.events.find(e=>e.id==='o1').done=true;s.memos.splice(s.memos.findIndex(m=>m.id==='m1'),1);
  s.repeats.push({id:'r1',title:'주간 점검',rule:'weekly',day:1,time:'',cal:'me',kind:'마감'},{id:'r2',title:'학교 반복',rule:'weekly',day:1,time:'',cal:'school',kind:'일정'});
  s.repDone['r1|2031-03-03']=true;s.repDone['r2|2031-03-03']=true;
 });
 await until('고친 것이 올라감',async()=>doc().items['e:o1']?.d?.done===true);
 assert.equal(doc().items['m:m1'].d,null,'지운 메모는 지웠다는 표시만 남는다');
 assert.ok(doc().items['r:r1'].d&&doc().items['d:r1|2031-03-03'].d.done);
 assert.ok(!doc().items['r:r2']&&!doc().items['d:r2|2031-03-03'],'학교 달력에 넣은 반복 업무는 올리지 않는다');
 assert.equal(doc().items['e:bad'].d.id,'bad','이 PC가 읽지 못한 항목을 다른 PC에서 지우지 않는다');
 console.log('PASS 이 PC에서 적고 고치고 지운 것이 저절로 올라감');

 // 5. 한꺼번에 많이 사라지면 묻는다.
 await edit(s=>{for(let i=0;i<8;i++)s.events.push(mine('b'+i,'묶음 '+i,'일정'))});
 await until('묶음이 올라감',async()=>!!doc().items['e:b7']?.d);
 await idle();
 const before=JSON.stringify(doc());
 await edit(s=>{s.events=s.events.filter(e=>e.cal!=='me')});
 await until('묻는 화면',async()=>/한꺼번에 사라졌어요/.test(await note()));
 assert.match(await note(),/내 자료 9개/);assert.equal(JSON.stringify(doc()),before,'정하기 전에는 드라이브를 그대로 둔다');
 await press('fresh');await idle();
 assert.equal((await titles()).length,9,'드라이브에서 다시 받기');
 assert.match(await note(),/켜져 있어요/);
 console.log('PASS 한꺼번에 많이 사라지면 지우기 전에 묻고, 다시 받을 수 있음');

 // 6. 인터넷이 끊겨도 이 PC의 자료는 그대로, 이어지면 올라간다.
 net='down';
 await memo('끊긴 동안 적은 메모');
 await until('끊김 안내',async()=>/인터넷에 닿지 않아/.test(await msg()));
 assert.ok((await state()).memos.some(m=>m.text==='끊긴 동안 적은 메모'));
 assert.ok(!JSON.stringify(doc()).includes('끊긴 동안 적은 메모'));
 net='up';await press('now');await idle();
 assert.ok(JSON.stringify(doc()).includes('끊긴 동안 적은 메모'));assert.equal(await msg(),'');
 console.log('PASS 인터넷이 끊겨도 자료는 그대로, 이어지면 올라감');

 // 7. 다시 켜도(화면을 새로 열어도) 켜진 채로 이어지고, 다시 묻지 않는다.
 const asks=asked.length;
 put(items=>{items['m:m3']={t:Date.now()+90000,d:{id:'m3',text:'껐다 켠 사이 다른 PC에서 적은 메모',at:new Date().toISOString()}}});
 await js('location.reload();true');await wait(300);await open();
 await until('다시 켠 뒤 받아 옴',async()=>(await state()).memos.some(m=>m.id==='m3'));
 assert.equal(asked.length,asks);assert.equal((await titles()).length,9);
 console.log('PASS 다시 켜도 켜진 채로 이어지고 구글 창을 다시 띄우지 않음');

 // 8. 구글 연결이 풀리면 자료는 그대로 두고 다시 연결을 안내한다.
 await idle();dead=true;refuse=1;
 await memo('연결이 풀린 뒤 적은 메모');
 await until('다시 연결 안내',async()=>/구글 연결이 풀렸어요/.test(await note()));
 assert.ok((await state()).memos.some(m=>m.text==='연결이 풀린 뒤 적은 메모'));
 dead=false;await press('on');await idle();
 assert.equal(asked.length,asks+1,'다시 연결할 때만 구글 창을 띄운다');
 assert.ok(JSON.stringify(doc()).includes('연결이 풀린 뒤 적은 메모'));assert.match(await note(),/켜져 있어요/);
 console.log('PASS 구글 연결이 풀리면 자료는 그대로 두고 다시 연결로 이어짐');

 // 백업을 되살려도, 백업 뒤에 적은 내 자료를 다른 PC에서 지우지 않는다. 드라이브에 있는 것이 다시 더해진다.
 await idle();
 const backup=await js('backupJSON()');
 await memo('백업 뒤에 적은 메모');
 await until('백업 뒤 메모가 올라감',async()=>JSON.stringify(doc()).includes('백업 뒤에 적은 메모'));
 await idle();
 await js('restore('+JSON.stringify(backup)+');true');
 await until('되살리기 확인 창',async()=>await js('!!document.getElementById("brok")'));
 assert.ok(await js('document.body.textContent.includes("드라이브에 있는 것이 다시 더해져요")'),'되살리기 전에 알려 준다');
 await js('document.getElementById("brok").click();true');
 await until('드라이브에 있는 것이 다시 더해짐',async()=>(await state()).memos.some(m=>m.text==='백업 뒤에 적은 메모'),12000);
 assert.ok(Object.values(doc().items).some(x=>x.d?.text==='백업 뒤에 적은 메모'),'드라이브에서는 지워지지 않는다');
 assert.equal((await titles()).length,9);
 console.log('PASS 백업을 되살려도 다른 PC의 내 자료를 지우지 않고 다시 더해짐');

 // 8-1. 다른 PC에서 넣은 쓴 돈·예산·바로가기·화면 배치가 이 PC에 생기고, 이 PC의 폴더 바로가기는 남는다.
 await js(`(()=>{document.getElementById('laddb').click();
  const set=(k,v)=>{const el=[...document.querySelectorAll('#ledit [data-k='+k+']')].at(-1);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))};
  set('name','이 PC 폴더');set('url','C:\\\\work\\\\folder');set('kind','local');return true})()`);
 assert.equal((await state()).links.at(-1).kind,'local');
 await until('바로가기가 올라감',async()=>doc().items['u:links']?.d?.list?.length>=0);await idle();
 assert.ok(!JSON.stringify(doc().items['u:links']).includes('이 PC 폴더'),'이 PC의 폴더 바로가기는 올리지 않는다');
 const far=Date.now()+180000;
 put(items=>{
  items['s:sp1']={t:far,d:{id:'sp1',kind:'work',biz:'가상 사업',title:'노트북에서 적은 지출',amt:12000,date:day,file:'',how:'직접'}};
  items['b:bg1']={t:far,d:{id:'bg1',kind:'work',name:'가상 사업',b:60000,x0:0}};
  items['u:links']={t:far,d:{id:'links',list:[{name:'노트북에서 더한 누리집',url:'https://example.test/'}]}};
  items['u:layout']={t:far,d:{id:'layout',hcards:['todo','week']}};
  items['s:bad']={t:far,d:{id:'bad',biz:'가상 사업',title:'금액이 글자',amt:'많이',date:day}};
 });
 await press('now');await idle();
 now=await state();
 assert.deepEqual([now.spends.filter(x=>x.id==='sp1').map(x=>x.amt),now.bud.items.filter(x=>x.id==='bg1').map(x=>x.b)],[[12000],[60000]]);
 assert.ok(!now.spends.some(x=>x.id==='bad'),'모양이 맞지 않는 지출은 넣지 않는다');
 assert.deepEqual(now.links.map(l=>l.name),['노트북에서 더한 누리집','이 PC 폴더']);
 assert.deepEqual(now.ui.hcards,['todo','week']);
 assert.ok(await js('document.getElementById("links").textContent.includes("노트북에서 더한 누리집")'),'바로가기 줄에 바로 보인다');
 console.log('PASS 다른 PC의 예산 기록·바로가기·화면 배치가 이 PC에 반영되고 이 PC의 폴더 바로가기는 남음');

 // 9. 끄면 이 PC의 자료와 드라이브의 파일은 그대로 두고 더 보내지 않는다.
 now=await state();
 const kept=JSON.stringify(doc()),count=now.events.length+now.memos.length;
 await press('off');await until('끔',async()=>/껐어요/.test(await msg()));
 assert.equal(await ledger(),null);
 assert.equal(fs.existsSync(path.join(root,'own-drive-link.bin')),false);
 const sent=calls.length;
 await memo('끈 뒤 적은 메모');
 await wait(3200);
 now=await state();
 assert.equal(calls.length,sent);assert.equal(JSON.stringify(doc()),kept);assert.equal(now.events.length+now.memos.length,count+1);
 console.log('PASS 끄면 자료와 드라이브 파일은 그대로 두고 더 보내지 않음');

 // 10. 진짜 두 PC: 집 노트북은 자기 파일에 따로 쓴다. 꺼 둔 사이 집에서 고친 것을 다시 켠 학교 PC의 옛 내용으로 덮지 않는다.
 const {run}=require('../app/own-sync.cjs'),home={items:{},led:{}},quiet=new AbortController().signal;
 const homeSync=async(fetch=global.fetch)=>{
  const r=await run({key:'key',signal:quiet,fetch,items:home.items,led:home.led,file:home.file,pc:'homelaptop'});
  if(!r.error){for(const k of r.drop)delete home.items[k];Object.assign(home.items,r.put);home.led=r.led;home.file=r.file}return r;
 };
 const liveFiles=()=>[...files].filter(([,f])=>!f.trashed),seenAt=async()=>(await state()).events.find(e=>e.id==='o1');
 await homeSync();assert.equal(liveFiles().length,1,'받기만 한 PC는 파일을 만들지 않는다');
 home.items['e:o1']={...home.items['e:o1'],title:'집에서 고친 제목',done:false};await homeSync();
 assert.equal(liveFiles().length,2);
 await press('on');await idle();
 assert.deepEqual([(await seenAt()).title,(await seenAt()).done],['집에서 고친 제목',false],'꺼 둔 사이 집에서 고친 것이 남는다');
 assert.ok((await state()).memos.some(m=>m.text==='끈 뒤 적은 메모'));
 await homeSync();assert.ok(Object.values(home.items).some(x=>x.text==='끈 뒤 적은 메모'),'끈 동안 적은 것도 다른 PC로 간다');
 console.log('PASS 껐다 다시 켜도 다른 PC에서 고친 것을 옛 내용으로 덮지 않음');

 // 11. 집에서 보낸 저장이 늦게 도착해도 학교 PC가 고친 제목이 남고, 같은 칸을 고쳤으면 두 쪽 모두에 알린다.
 const late=async change=>{
  home.items['e:o1']=change(home.items['e:o1']);
  let release,started;const held=new Promise(r=>release=r),sent=new Promise(r=>started=r);
  const slow=homeSync(async(u,x)=>{if(u.includes('uploadType=media')){started();await held}return global.fetch(u,x)});
  await sent;return async()=>{release();return slow};
 };
 let arrive=await late(d=>({...d,done:true}));
 await edit(s=>{s.events.find(e=>e.id==='o1').title='학교에서 고친 제목'});
 const inFiles=text=>liveFiles().some(([,f])=>f.text.includes(text));
 await until('학교 PC의 고침이 올라감',async()=>inFiles('학교에서 고친 제목'));await idle();
 assert.equal((await arrive()).error,undefined);assert.ok(inFiles('학교에서 고친 제목'),'늦게 도착한 저장이 다른 PC의 파일을 덮지 않는다');
 const fresh=await run({key:'key',signal:quiet,items:{},led:{},pc:'newlaptop1'});
 assert.deepEqual([fresh.put['e:o1'].title,fresh.put['e:o1'].done],['학교에서 고친 제목',true]);
 await press('now');await idle();assert.deepEqual([(await seenAt()).title,(await seenAt()).done],['학교에서 고친 제목',true]);assert.equal(await msg(),'');
 await homeSync();assert.deepEqual([home.items['e:o1'].title,home.items['e:o1'].done],['학교에서 고친 제목',true]);
 arrive=await late(d=>({...d,title:'집에서 나중에 고친 제목'}));
 await edit(s=>{s.events.find(e=>e.id==='o1').title='학교에서 또 고친 제목'});
 await until('학교 PC의 고침이 올라감',async()=>inFiles('학교에서 또 고친 제목'));await idle();await arrive();
 await press('now');await idle();
 assert.match(await msg(),/두 PC에서 같은 곳을 다르게 고쳐 나중 것으로 남겼어요/);
 const told=await homeSync();assert.equal(told.clash.length,1);assert.equal(home.items['e:o1'].title,(await seenAt()).title);
 const pcFile=JSON.parse(fs.readFileSync(path.join(root,'own-pc.json'),'utf8'));
 assert.ok(liveFiles().some(([,f])=>JSON.parse(f.text).pc===pcFile.id));
 console.log('PASS 저장이 늦게 도착해도 두 PC의 고침이 모두 남고, 같은 칸이면 두 PC에 알림');

 // 12. 다른 PC의 파일이 상해 지운 것인지 알 수 없는 항목은 올리지 않고 물어본다. 지우면 되돌릴 수 있고, 올리면 다시 생긴다(WD-114 4번).
 const has=async text=>(await state()).memos.some(m=>m.text===text),damage=async(id,text)=>{const k='m:'+id;
  home.items[k]={id,text,at:new Date().toISOString()};await homeSync();await press('now');await idle();assert.ok(await has(text));
  for(const [,f] of liveFiles()){const d=JSON.parse(f.text);delete d.items[k];if(d.pc!==pcFile.id)d.gone='bad';f.text=JSON.stringify(d)}
  delete home.items[k];delete home.led[k];
  await press('now');await idle();
 };
 await damage('x1','오래전에 지운 메모');
 assert.match(await note(),/다른 PC의 자료 파일이 상해서, 이 PC에만 있는 ‘오래전에 지운 메모’ 1개가/);assert.ok(await has('오래전에 지운 메모'));assert.ok(!inFiles('오래전에 지운 메모'),'정하기 전에는 올리지 않는다');
 assert.match(await js('document.getElementById("mini-toast").textContent'),/올리지 않고 두었어요/);
 if(process.env.WD_SHOTS){await js('location.hash="set-accounts";document.getElementById("ownBlock").scrollIntoView({block:"center"});true');await wait(500);fs.mkdirSync(process.env.WD_SHOTS,{recursive:true});fs.writeFileSync(path.join(process.env.WD_SHOTS,'own-doubt.png'),(await w.webContents.capturePage()).toPNG())}
 await press('cut');await until('지우기 확인 창',async()=>await js('!!document.getElementById("sheetAccept")'));
 assert.match(await js('document.getElementById("sheetForm").textContent'),/오래전에 지운 메모/);await js('document.getElementById("sheetAccept").click();true');
 await until('이 PC에서도 지움',async()=>!await has('오래전에 지운 메모'));await idle();assert.match(await note(),/켜져 있어요/);
 await js('document.getElementById("resetUndo").click();true');await until('되돌리기',async()=>await has('오래전에 지운 메모'));await idle();
 await press('now');await idle();assert.ok(inFiles('오래전에 지운 메모'),'되돌린 것은 다시 올라간다');
 await damage('x2','다시 올릴 메모');await press('push');await idle();
 assert.match(await note(),/켜져 있어요/);assert.ok(inFiles('다시 올릴 메모')&&await has('다시 올릴 메모'));
 console.log('PASS 상한 파일 때문에 지운 것인지 모르는 항목은 올리지 않고 물어보며, 지우면 되돌릴 수 있음');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
