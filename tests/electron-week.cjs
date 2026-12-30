'use strict';
// 주간업무 함께 쓰기. PC 여러 대와 가상 학교 서버로, 넣은 일정이 서로의 달력에 보이고 고치기·지우기 권한이 지켜지는지 본다.
const {app,BrowserWindow,ipcMain}=require('electron');
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {createServer}=require('./fixture-server.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-week-'));
app.setPath('userData',root);app.setPath('sessionData',root);app.on('window-all-closed',()=>{});
const dir=process.env.WD_SHOTS||root;fs.mkdirSync(dir,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const pcs=new Map(),me=e=>pcs.get(e.sender.id);
ipcMain.on('school:state',e=>{const p=me(e);e.returnValue={mode:'school',role:p.role,team:true,email:p.name+'@school.example',place:'aaaa1111'}});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:'test'}));
ipcMain.handle('school:lock',()=>({items:[],log:[]}));
ipcMain.handle('school:roles',()=>({members:[]}));
ipcMain.handle('school:setup',()=>({fields:null,source:'file',used:true,previous:false,draft:null}));
ipcMain.handle('school:neis',()=>({enabled:false}));
ipcMain.handle('school:notify',()=>true);
ipcMain.handle('school:sheets',(e,op,x)=>{
 if(me(e).targets){
  if(op==='status')return {enabled:true,schoolOnly:true,connected:true,staff:[]};
  if(op==='linkedTabs'){
   const d=new Date(),year=d.getFullYear()-Number(d.getMonth()<2);
   return {book:{id:x.id,name:year+'학년도 주간업무계획',tabs:Array.from({length:12},(_,tab)=>({tab,name:(tab+1)+'월'}))}}
  }
 }
 if(op!=='weeklyAppend')return {enabled:false};
 const p=me(e);(p.original||=[]).push(x);
 return p.lost?{error:'network'}:{saved:true}
});
ipcMain.handle('school:team',async(e,op,x)=>{
 const p=me(e);p.calls.push(op);
 if(op==='sheetLinks')return {links:p.targets?[{id:'testWeekFile102',tab:0}]:[]};
 try{return await p.team.dispatch(op,x)}catch(err){p.failed.push(op+' '+err.message);return {error:['storage','pending','input','limit','denied'].includes(err.message)?err.message:'retry'}}
});
async function open(db,name,role,width,part=name){
 const w=new BrowserWindow({show:false,useContentSize:true,width,height:850,webPreferences:{preload:path.resolve('app/preload.cjs'),partition:'week-'+part+width,sandbox:true,contextIsolation:true}});
 const c=w.webContents,pc={name,role,targets:part==='targets',calls:[],failed:[],errors:[],w};pcs.set(c.id,pc);
 c.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,cb)=>cb({cancel:true}));
 c.on('console-message',e=>{if(e.level==='error'&&!/ERR_BLOCKED|Failed to load resource/.test(e.message))pc.errors.push(e.message.slice(0,200))});
 const q=JSON.stringify;
 pc.js=s=>c.executeJavaScript(s).catch(e=>{throw Error(name+' 화면에서 실패: '+s.slice(0,200)+' '+pc.errors.join(' ')+' '+e.message)});
 pc.until=async(s,why='')=>{for(let i=0;i<100;i++){if(typeof s==='string'?await pc.js(s):await s())return;await wait(40)}throw Error('대기 실패 '+why+' '+s+' '+pc.errors.join(' ')+' '+pc.failed.join(' '))};
 pc.click=s=>pc.js('document.querySelector('+q(s)+').click();true');
 pc.value=(s,v)=>pc.js('(()=>{const t=document.querySelector('+q(s)+');t.value='+q(v)+';t.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 pc.week=()=>pc.js('document.querySelector("#wkedit").innerText');
 pc.load=async()=>{
  pc.team?.close();pc.team=await db.open(name,role);pc.team.watch(()=>{if(!w.isDestroyed())c.send('school:changed')});
  await w.loadFile(path.resolve('app/index.html'));await wait(250);
  if(await pc.js('document.querySelector("#intro").open'))await pc.click('#introOK');
  if(width<700&&await pc.js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await pc.click('[data-pcview]');await wait(150)}
  await pc.js('window.asked=[];window.answer=true;window.confirm=t=>{asked.push(t);return answer};true');
  await pc.js('location.hash="sched-week"');await pc.until('!!document.querySelector("#wkform")');
  await pc.click('[data-wkgo="7"]');await wait(80)
 };
 pc.key=()=>pc.js('Object.keys(localStorage).filter(k=>{try{return Array.isArray(JSON.parse(localStorage[k]).events)}catch{return false}}).sort((a,b)=>localStorage[b].length-localStorage[a].length)[0]');
 pc.state=async()=>pc.js('JSON.parse(localStorage['+q(await pc.key())+'])');
 // 저장된 자료를 바꾸고 다시 연다. 화면이 닫히며 덮어쓰지 않게 빈 화면에서 바꾼다.
 pc.edit=async change=>{const k=await pc.key(),s=await pc.state();change(s);await pc.js('localStorage.setItem('+q(k)+','+q(JSON.stringify(s))+');Storage.prototype.setItem=()=>{};true');await pc.load()};
 pc.add=async(day,o)=>{
  await pc.js('document.querySelector(".weekEntry").open=true');
  await pc.value('#wkfd',day);await pc.value('#wkfs',o.sec||'업무');await pc.value('#wkft',o.title);
  for(const [k,v] of [['#wkfg',o.target],['#wkfm',o.time],['#wkfp',o.place],['#wkfo',o.owner]])await pc.value(k,v||'');
  await pc.js('document.querySelector("#wkform").requestSubmit();true');await wait(60)
 };
 pc.shot=async(tag,s)=>{
  await wait(150);
  const bad=await pc.js('('+function(s){
   const box=document.querySelector(s),out=[];if(!box||!box.offsetWidth)return ['안 보임'];
   if(document.documentElement.scrollWidth>innerWidth+1||box.scrollWidth>box.clientWidth+2)out.push('가로 넘침');
   for(const n of box.querySelectorAll('button,input,select')){if(!n.offsetWidth)continue;const r=n.getBoundingClientRect();if(r.left<-1||r.right>innerWidth+1)out.push('화면 밖 '+n.textContent);if(n.tagName==='BUTTON'&&n.scrollWidth>n.clientWidth+2)out.push('잘림 '+n.textContent)}
   return out
  }.toString()+')('+q(s)+')');
  fs.writeFileSync(path.join(dir,width+'-week-'+tag+'.png'),(await c.capturePage()).resize({width}).toPNG());
  assert.deepEqual(bad,[],width+' '+tag)
 };
 await pc.load();return pc
}
// 다른 PC에서 고친 것처럼 서버의 줄을 바꾼다.
const far=(db,x,o)=>{Object.assign(x,o,{revision:x.revision+1,updated_at:new Date().toISOString()});db.signal='far'+Math.random()};
// 같은 선생님의 두 PC. 이 PC에만 두기로 한 줄이 새지 않는지, 지우기와 고치기가 겹칠 때 어느 쪽도 말없이 사라지지 않는지 본다.
async function pair(width){
 const db=createServer({week:true}),ana=await open(db,'ana','teacher',width,'pair'),row=t=>db.events.find(e=>e.title===t);
 const day=(await ana.js('[...document.querySelector("#wkfd").options].map(o=>o.value)'))[2],id=()=>db.add('ana').id;
 const other=await db.open('ana','teacher');
 const put=o=>other.dispatch('week',{puts:[{id:require('node:crypto').randomUUID(),revision:0,date:day,time:'',place:'',section:'업무',time_text:'',target:'',owner:'',note:'',deadline:false,...o}],dels:[]});
 const ev=(id,title,o={})=>({id,cal:'school',date:day,time:'',title,kind:'일정',done:false,...o});
 const keep=async change=>{const list=change((await ana.state()).events);await ana.js('saveLists({events:'+JSON.stringify(list)+'});renderTop();true')};
 const pick=(from,o)=>keep(l=>{const i=l.findIndex(e=>e.title===from);assert.ok(i>=0,from);l[i]={...l[i],...o};return l});
 const fresh=async()=>{db.signal='far'+Math.random();await ana.click('#teamRefresh');await wait(300)};
 const share=t=>ana.until('new RegExp('+JSON.stringify(t)+').test(document.querySelector("#wkshare").textContent)',t);
 // 13. ‘이 PC에만’ 두기로 한 줄은 다른 PC에서 같은 날 같은 제목의 일정을 넣어도 이어지지 않고, 나중에 고쳐도 새지 않는다.
 await ana.edit(s=>{s.events.push(ev('keep','자료 점검',{place:'나만 볼 장소',etc:'나만 볼 메모'}));s.ui.weekPc={keep:2};s.ui.weekSent={who:id(),at:{}}});
 await put({title:'자료 점검',place:'공동 회의실'});await fresh();
 await ana.until(async()=>(await ana.state()).events.filter(e=>e.title==='자료 점검').length===2);
 await keep(l=>l.map(e=>e.id==='keep'?{...e,etc:'고친 비밀 메모'}:e));await fresh();await wait(500);
 let s=await ana.state();assert.equal(s.ui.weekPc.keep,2);assert.ok(!s.ui.weekSent.at.keep);
 assert.deepEqual(db.events.map(x=>[x.title,x.place,x.note,x.revision]),[['자료 점검','공동 회의실','',1]]);
 // 아직 묻지 않은 줄은 내용이 모두 같을 때만 한 줄로 잇는다.
 await ana.edit(s=>{s.events.push(ev('same','똑같은 일정',{place:'강당',ttxt:'',sec:'업무',target:'',owner:'',etc:''}),ev('near','비슷한 일정',{place:'나만 볼 장소'}));s.ui.weekPc={...s.ui.weekPc,same:1,near:1}});
 await put({title:'똑같은 일정',place:'강당'});await put({title:'비슷한 일정',place:'강당'});await fresh();await wait(400);s=await ana.state();
 assert.ok(s.ui.weekSent.at.same&&!s.ui.weekPc.same);assert.equal(s.ui.weekPc.near,1);assert.equal(s.events.filter(e=>e.title==='비슷한 일정').length,2);
 await ana.click('[data-weekleft]');assert.equal(await ana.js('document.querySelector("#wl0").checked'),false,'같은 제목이 이미 있으면 미리 고르지 않는다');
 assert.match(await ana.js('document.querySelector("#weekLeftRows").textContent'),/같은 날 같은 제목의 내 일정이 학교 달력에 있어요 \(장소 강당\)/);await ana.shot('twin','#sheetDialog');
 await ana.click('#sheetAccept');await wait(300);assert.equal((await ana.state()).ui.weekPc.near,2);assert.equal(db.events.filter(e=>e.title==='비슷한 일정').length,1);
 console.log('PASS',width,'이 PC에만 둔 줄은 새지 않음');
 // 14. 끊긴 동안 지운 줄을 다른 PC에서 고쳤으면 지우지 않고 다시 묻는다. 고치지 않은 줄은 그대로 지운다.
 await ana.add(day,{title:'지울 원안'});await ana.add(day,{title:'그냥 지울 것'});await ana.until(()=>!!row('지울 원안')&&!!row('그냥 지울 것'));await wait(400);
 db.up=false;await keep(l=>l.filter(e=>!['지울 원안','그냥 지울 것'].includes(e.title)));await wait(700);
 far(db,row('지울 원안'),{title:'확정한 새 안'});db.up=true;await fresh();
 await share('지운 뒤 바뀐 일정 1건');await ana.until(()=>!row('그냥 지울 것'));assert.ok(row('확정한 새 안'));
 assert.equal((await ana.state()).events.filter(e=>e.title==='확정한 새 안').length,1);
 await ana.click('[data-weekleft]');assert.equal(await ana.js('document.querySelector("#wa0").checked'),false);await ana.shot('again','#sheetDialog');await ana.click('#sheetAccept');
 await ana.until('document.querySelector("#wkshare").hidden');await wait(300);assert.ok(row('확정한 새 안'),'고르지 않으면 남는다');
 // 다시 같은 일이 생겼을 때 고르면 지운다.
 db.up=false;await keep(l=>l.filter(e=>e.title!=='확정한 새 안'));await wait(700);far(db,row('확정한 새 안'),{place:'강당'});db.up=true;await fresh();
 await share('지운 뒤 바뀐 일정 1건');await ana.click('[data-weekleft]');await ana.click('#wa0');await ana.click('#sheetAccept');await ana.until(()=>!row('확정한 새 안'));
 console.log('PASS',width,'끊긴 동안 지운 줄과 다른 PC의 고치기');
 // 15. 두 PC에서 서로 다른 칸을 고치면 합치고, 같은 칸을 다르게 고치면 고를 때까지 어느 쪽도 바꾸지 않는다.
 await ana.add(day,{title:'주간 회의',place:'회의실'});await ana.until(()=>!!row('주간 회의'));await wait(400);
 db.up=false;await pick('주간 회의',{title:'주간 회의 준비'});await wait(600);far(db,row('주간 회의'),{place:'도서실'});db.up=true;await fresh();
 await ana.until(()=>row('주간 회의 준비')?.place==='도서실');assert.equal((await ana.state()).events.find(e=>e.title==='주간 회의 준비').place,'도서실');
 const clash=async(a,b)=>{db.up=false;await pick('주간 회의 준비',{place:a});await wait(600);far(db,row('주간 회의 준비'),{place:b});db.up=true;await fresh();await share('두 PC에서 다르게 고친 일정 1건')};
 await clash('강당','시청각실');await fresh();await wait(400);
 assert.equal(row('주간 회의 준비').place,'시청각실');assert.equal((await ana.state()).events.find(e=>e.title==='주간 회의 준비').place,'강당');
 await ana.click('[data-weekleft]');assert.match(await ana.js('document.querySelector(".weekDiff").textContent'),/이 PC장소 강당학교 달력장소 시청각실/);await ana.shot('clash','#sheetDialog');
 // 고르는 사이 다른 PC에서 또 고쳤으면 옛 내용을 보고 고른 것이 되므로 다시 확인받는다.
 far(db,row('주간 회의 준비'),{place:'과학실'});await fresh();await ana.click('[name="wd0"][value="here"]');await ana.click('#sheetAccept');await ana.until('/그사이 내용이 바뀌었어요/.test(document.querySelector("#sheetError")?.textContent||"")');assert.equal(row('주간 회의 준비').place,'과학실');
 await ana.click('#sheetCancel');await wait(80);await ana.click('[data-weekleft]');await ana.click('[name="wd0"][value="here"]');await ana.click('#sheetAccept');await ana.until(()=>row('주간 회의 준비').place==='강당');await ana.until('document.querySelector("#wkshare").hidden');
 await wait(300);await clash('도서실','시청각실');await ana.click('[data-weekleft]');await ana.click('[name="wd0"][value="school"]');await ana.click('#sheetAccept');
 await ana.until(async()=>(await ana.state()).events.find(e=>e.title==='주간 회의 준비').place==='시청각실');await wait(300);assert.equal(row('주간 회의 준비').place,'시청각실');
 console.log('PASS',width,'두 PC에서 함께 고치기');
 // 16. 계획서에서 나온 일정도 쪽지와 똑같이 확인받는다. 처음에도, ‘고를 때만’으로 둔 뒤에도 저절로 보내지 않는다(WD-068).
 const plan=async(name,...list)=>{
  await ana.value('#plantext',name+' 운영 계획\n일시\t업무 내용\t담당\n'+list.map(t=>day.replace(/-/g,'. ')+'.\t'+t).join('\n'));await ana.click('#plantextgo');await wait(300);
  if(await ana.js('!!document.querySelector("#planreg")'))await ana.click('#planreg');
  await ana.until(async()=>{const l=(await ana.state()).events;return list.every(t=>l.some(e=>e.title===t&&e.plan))},name)
 };
 const said=()=>ana.js('document.querySelector("#plansend .weekSay")?.textContent||""');
 await plan('가상 연수','교재 준비');await wait(600);assert.ok(!row('교재 준비'));assert.match(await said(),/아직 이 PC에만 있어요/);
 await ana.click('[data-weekleft]');assert.equal(await ana.js('!!document.querySelector("#weekAutoPick")'),true,'계획서 일정에도 다음부터 묻지 않기가 보인다');
 await ana.js('document.querySelector("#weekAutoPick").checked=false;true');await ana.click('#sheetAccept');await ana.until(()=>!!row('교재 준비'));assert.equal((await ana.state()).ui.weekAuto,2);
 await plan('예시 행사','무대 준비','상담 준비');await wait(600);assert.ok(!row('무대 준비')&&!row('상담 준비'));
 await ana.js('document.querySelector("#weekAuto").checked=true;document.querySelector("#weekAuto").dispatchEvent(new Event("change"));true');
 await plan('다른 행사','명찰 준비','상담 안내');await ana.until(()=>!!row('명찰 준비'));await wait(500);assert.ok(!row('상담 안내')&&!row('무대 준비')&&!row('상담 준비'),'조심할 말이 있으면 묻고, 먼저 이 PC에 둔 줄은 저절로 올리지 않는다');
 console.log('PASS',width,'계획서에서 온 일정의 공유 확인');
 // 17. 두 PC에서 다르게 고친 칸을 골라도, 그 창에 보이지 않은 칸은 확인받은 것이 아니다(WD-068).
 await keep(l=>l.filter(e=>!e.plan));await ana.until(()=>!row('명찰 준비'));await ana.until('document.querySelector("#wkshare").hidden');
 // 쪽지에서 온 줄도, 직접 적은 줄도 같다. 함께 보내질 칸은 창에 보여 주고, 조심할 말이 있으면 따로 묻는다(WD-069).
 const both=async(id,t,here,far_)=>{db.up=false;await pick(t,here);await wait(600);far(db,row(t),far_);db.up=true;await fresh();await share('두 PC에서 다르게 고친 일정 1건');await ana.click('[data-weekleft]');return ana.js('document.querySelector(".weekDiff").textContent')};
 for(const [id,t,o] of [['mix','가상 연수',{src:'원문'}],['hand','직접 적은 연수',{}]]){
  await keep(l=>[...l,ev(id,t,o)]);await ana.until(()=>!!row(t));await wait(400);
  for(const side of ['school','here']){
   assert.match(await both(id,t,{place:'회의실 '+side,target:'상담 준비'},{place:'도서실 '+side}),/함께 고친 대상 상담 준비 내용은 바로 보내지 않고 한 번 더 물어봐요/);
   if(side==='here'&&id==='hand')await ana.shot('also','#sheetDialog');
   await ana.click('[name="wd0"][value="'+side+'"]');await ana.click('#sheetAccept');await share('고친 내용을 보내지 않은 일정 1건');await wait(500);await fresh();assert.equal(row(t).target,'');
   assert.deepEqual((await ana.state()).events.filter(e=>e.id===id).map(e=>[e.place,e.target]),[[(side==='here'?'회의실 ':'도서실 ')+side,'상담 준비']]);
   if(side==='school'){await pick(t,{target:''});await ana.until('document.querySelector("#wkshare").hidden')}
  }
  await ana.load();await share('고친 내용을 보내지 않은 일정 1건');assert.equal(row(t).target,'','다시 켜도 묻기 전에는 보내지 않는다');
  await ana.click('[data-weekleft]');assert.match(await ana.js('document.querySelector("#weekLeftList").textContent'),/대상에 ‘상담’ 같은 말/);await ana.click('#wh0');await ana.click('#sheetAccept');
  await ana.until(()=>row(t).target==='상담 준비');assert.equal(row(t).place,'회의실 here');await ana.until('document.querySelector("#wkshare").hidden');await wait(300);
  // 조심할 말이 없는 칸은 창에 보여 준 뒤 함께 보낸다. 창을 취소하면 어느 칸도 보내지 않는다.
  assert.match(await both(id,t,{place:'강당',target:'안전 연수',sec:'출장'},{place:'과학실'}),/함께 고친 (?=.*대상 안전 연수)(?=.*구분 ).*내용도 모두에게 보여요/);
  await ana.click('#sheetCancel');await wait(400);assert.deepEqual([row(t).place,row(t).target],['과학실','상담 준비']);
  await ana.click('[data-weekleft]');await ana.click('[name="wd0"][value="school"]');await ana.click('#sheetAccept');await ana.until(()=>row(t).target==='안전 연수');assert.deepEqual([row(t).place,row(t).section],['과학실','출장']);
  await ana.until('document.querySelector("#wkshare").hidden');await wait(300)
 }
 // 17-2. 창을 취소한 뒤 다른 PC가 같은 장소로 고쳐 겨루던 칸이 없어져도, 묻겠다고 한 칸은 다시 켠 뒤에도 보내지 않는다(WD-070).
 for(const [n,back] of [['회의실 b',false],['과학실',true]]){
  // back: 다른 PC가 고치기 전 장소로 되돌린 때
  const t='직접 적은 연수';await both('hand',t,{place:'회의실 b',target:'상담 준비'},{place:'도서실 b'});await ana.click('#sheetCancel');await wait(300);
  if(back)await ana.load();
  far(db,row(t),{place:n});await fresh();await share('고친 내용을 보내지 않은 일정 1건');await wait(500);assert.deepEqual([row(t).place,row(t).target],[n,'안전 연수']);
  await ana.load();await share('고친 내용을 보내지 않은 일정 1건');await wait(400);assert.equal(row(t).target,'안전 연수');
  await ana.click('[data-weekleft]');assert.match(await ana.js('document.querySelector("#weekLeftList").textContent'),/대상에 ‘상담’ 같은 말/);await ana.click('#sheetCancel');await wait(300);assert.equal(row(t).target,'안전 연수');
  if(back){await ana.click('[data-weekleft]');await ana.click('#wh0');await ana.click('#sheetAccept');await ana.until(()=>row(t).target==='상담 준비')}
  await pick(t,{target:'안전 연수',place:'과학실'});await ana.until(()=>row(t).target==='안전 연수'&&row(t).place==='과학실');await ana.until('document.querySelector("#wkshare").hidden');await wait(300)
 }
 // 확인이 끝난 줄을 다시 직접 고치면 전처럼 바로 보낸다.
 await pick('직접 적은 연수',{place:'시청각실'});await ana.until(()=>row('직접 적은 연수').place==='시청각실');
 // 18. 다른 PC(새 프로필)에서 받은 내 줄을 고칠 때도 똑같이 묻는다. 조심할 말이 없으면 묻지 않는다(WD-068).
 const two=await open(db,'ana','teacher',width,'pair-new');await two.until(async()=>(await two.state()).events.some(e=>e.title==='가상 연수'));
 const turn=async o=>{const l=(await two.state()).events.map(e=>e.title==='가상 연수'?{...e,...o}:e);await two.js('saveLists({events:'+JSON.stringify(l)+'});renderTop();true')};
 await turn({target:'6학년'});await two.until(()=>row('가상 연수').target==='6학년');await wait(400);
 await turn({target:'상담 회의'});await two.until('/고친 내용을 보내지 않은 일정 1건/.test(document.querySelector("#wkshare").textContent)');await wait(500);assert.equal(row('가상 연수').target,'6학년');
 await two.click('[data-weekleft]');await two.click('#wh0');await two.click('#sheetAccept');await two.until(()=>row('가상 연수').target==='상담 회의');two.w.destroy();
 console.log('PASS',width,'보이지 않은 칸과 다른 PC에서 받은 줄');other.close();
}
async function run(width){
 const db=createServer({week:false}),row=t=>db.events.find(e=>e.title===t);
 db.add('bo','admin');
 const ana=await open(db,'ana','teacher',width);
 // 요일에 따라 처음 보이는 주가 다르므로 화면이 고른 주를 그대로 쓴다.
 const week=await ana.js('[...document.querySelector("#wkfd").options].map(o=>o.value)'),day=n=>week[n];
 // 1. 서버에 칸이 아직 없는 학교: 지금처럼 이 PC에만 저장된다.
 await ana.add(day(0),{title:'먼저 넣은 행사'});await wait(700);
 assert.equal(db.events.length,0);assert.ok(!ana.calls.includes('week'));assert.equal(await ana.js('document.querySelector("#wkshare").hidden'),true);
 // 2. 서버에 칸을 더한 뒤: 있던 줄은 저절로 올리지 않고 한 번 확인받는다.
 db.week=true;
 await ana.edit(s=>{s.ui.mates={...s.ui.mates,'가온별':'ana@school.example'}});
 await ana.until('!document.querySelector("#wkshare").hidden');assert.equal(db.events.length,0);
 assert.match(await ana.js('document.querySelector("#wkshare").textContent'),/이 PC에만 있는 일정 1건 확인/);
 await ana.shot('banner','#wkedit');await ana.click('[data-weekleft]');await ana.until('!!document.querySelector("#wl0")');
 assert.equal(await ana.js('document.querySelector("#wl0").checked'),true);await ana.shot('left','#sheetDialog');
 await ana.click('#sheetAccept');await ana.until(()=>!!row('먼저 넣은 행사'));
 await ana.until('document.querySelector("#wkshare").hidden');
 // 3. 넣으면 다른 선생님 달력에 보인다. 보낼 칸만 간다.
 await ana.add(day(1),{title:'예시 출장',sec:'출장',time:'14:30~16:00',place:'가상 연수원',owner:'나',target:'6학년'});
 await ana.until(()=>!!row('예시 출장'));const trip=row('예시 출장');
 assert.deepEqual([trip.section,trip.event_time,trip.time_text,trip.place,trip.owner,trip.target,trip.deadline],['출장','14:30','14:30~16:00','가상 연수원','가온별','6학년',false]);
 const bo=await open(db,'bo','admin',width);
 await bo.until('document.querySelector("#wkedit").innerText.includes("예시 출장")');
 assert.match(await bo.week(),/가온별/);assert.equal(await bo.js('[...document.querySelectorAll("[data-wedit]")].length'),0,'남의 줄은 고칠 수 없다');
 assert.equal((await bo.state()).events.filter(e=>e.title==='예시 출장').length,0,'남의 줄은 이 PC 자료에 섞이지 않는다');
 assert.equal((await ana.state()).events.filter(e=>e.title==='예시 출장').length,1);
 assert.equal(await ana.js('[...document.querySelectorAll("#wkedit .wer2")].filter(b=>b.textContent.includes("예시 출장")).length'),1,'넣은 사람에게 두 번 보이지 않는다');
 // 4. 고치면 따라간다.
 const edit=async(pc,from,to)=>{await pc.js('[...document.querySelectorAll("[data-wedit]")].find(b=>b.textContent.includes('+JSON.stringify(from)+')).click();true');await pc.value('#wkft',to);await pc.js('document.querySelector("#wkform").requestSubmit();true')};
 await edit(ana,'예시 출장','바뀐 출장');await ana.until(()=>!!row('바뀐 출장'));assert.equal(row('바뀐 출장').id,trip.id);
 await bo.until('document.querySelector("#wkedit").innerText.includes("바뀐 출장")');
 // 5. 지우고 되돌리기
 const open_=async(pc,t)=>{await pc.js('[...document.querySelectorAll("#wkedit .wer2")].find(b=>b.textContent.includes('+JSON.stringify(t)+')).click();true');await wait(80)};
 const eid=(await ana.state()).events.find(e=>e.title==='바뀐 출장').id;
 await ana.js('openEv('+JSON.stringify(eid)+');true');assert.match(await ana.js('document.querySelector("#evdb").innerText'),/학교 공유/);
 await ana.click('#evdelx');await ana.click('#evdelx');await ana.until(()=>!row('바뀐 출장'));
 await bo.until('!document.querySelector("#wkedit").innerText.includes("바뀐 출장")');
 await ana.click('.undo-delete');await ana.until(()=>!!row('바뀐 출장'));
 await bo.until('document.querySelector("#wkedit").innerText.includes("바뀐 출장")');
 // 6. 관리자는 남의 일정을 지울 수 있고, 넣은 사람은 알림을 받고 다시 넣을 수 있다.
 await open_(bo,'바뀐 출장');
 assert.equal(await bo.js('!!document.querySelector("#edgo")'),false);assert.match(await bo.js('document.querySelector("#evdb").innerText'),/넣은 사람/);
 await bo.shot('admin','#evd');await bo.click('#evdelteam');assert.ok(row('바뀐 출장'));await bo.click('#evdelteam');
 await ana.until(()=>!row('바뀐 출장'));await ana.until('/학교 달력에서 지워졌어요/.test(document.querySelector("#mini-toast")?.textContent||"")');
 await ana.until('!document.querySelector("#wkedit").innerText.includes("바뀐 출장")');
 await ana.until('/지워진 일정 1건/.test(document.querySelector("#wkshare").textContent)');
 await ana.click('[data-weekleft]');await ana.click('#wg0');await ana.click('#sheetAccept');await ana.until(()=>!!row('바뀐 출장'));
 // 관리자가 아닌 선생님에게는 지우기가 없다.
 const cy=await open(db,'cy','teacher',width);await cy.until('document.querySelector("#wkedit").innerText.includes("바뀐 출장")');
 await open_(cy,'바뀐 출장');assert.equal(await cy.js('!!document.querySelector("#evdelteam")||!!document.querySelector("#evdelx")'),false);
 // 담당으로 적힌 선생님에게는 내 일로 보이고 끝냈다고 표시할 수 있다. 표시는 그 PC에만 남는다.
 await cy.edit(s=>{s.ui.mates={...s.ui.mates,'나래솔':'cy@school.example'}});
 await ana.add(day(2),{title:'목록 점검',owner:'나래솔'});await ana.until(()=>!!row('목록 점검'));
 await cy.until('[...document.querySelectorAll("#wkedit .wer2")].some(b=>b.textContent.includes("목록 점검")&&b.textContent.includes("내 업무"))');
 const shared='team-'+row('목록 점검').id;await cy.js('setDone('+JSON.stringify(shared)+',true);true');
 assert.equal((await cy.state()).ui.teamDone[shared],true);assert.equal(row('목록 점검').revision,1);
 console.log('PASS',width,'서로의 달력에 보이기, 고치기, 지우기와 되돌리기, 관리자 지우기, 담당자 표시');
 // 7. 인터넷이 끊기면 이 PC에 두었다가 이어지면 보낸다. 다시 켜도 마찬가지다.
 db.up=false;await ana.add(day(2),{title:'끊긴 동안 넣음'});await wait(900);assert.ok(!row('끊긴 동안 넣음'));
 assert.match(await ana.week(),/끊긴 동안 넣음/);
 db.up=true;await ana.load();await ana.until(()=>!!row('끊긴 동안 넣음'));assert.equal(db.events.filter(e=>e.title==='끊긴 동안 넣음').length,1);
 // 8. 같은 선생님의 다른 PC에서도 고칠 수 있고, 고친 것이 처음 PC로 돌아온다.
 const two=await open(db,'ana','teacher',width,'ana-two');
 await two.until('[...document.querySelectorAll("[data-wedit]")].some(b=>b.textContent.includes("끊긴 동안 넣음"))');
 await edit(two,'끊긴 동안 넣음','다른 PC에서 고침');await ana.until('document.querySelector("#wkedit").innerText.includes("다른 PC에서 고침")');
 assert.equal(db.events.filter(e=>/끊긴|다른 PC/.test(e.title)).length,1);two.w.destroy();
 // 9. 쪽지에서 온 줄: 분명한 것은 보내고, 학생 관련 말이 있으면 확인받는다. 원문·보낸 사람·주석은 보내지 않는다. 내 업무는 보내지 않는다.
 const ev=(id,title,o={})=>({id,cal:'school',date:day(3),time:'',title,kind:'일정',done:false,...o});
 // 9-0. 쪽지에서 온 줄은 모두에게 보여도 되는지 처음 한 번 묻는다. 고르지 않으면 묻지 않기로 받아들이지 않는다.
 await ana.edit(s=>s.events.push(ev('q1','첫 쪽지 일정',{src:'원문',place:'강당',target:'6학년',etc:'준비물 확인'})));
 await ana.until('/이 PC에만 있는 일정 1건/.test(document.querySelector("#wkshare").textContent)');await wait(500);assert.ok(!row('첫 쪽지 일정'),'묻기 전에는 보내지 않는다');
 await ana.click('[data-weekleft]');assert.match(await ana.js('document.querySelector("#weekLeftRows").textContent'),/장소 강당 · 대상 6학년 · 비고 준비물 확인/);
 assert.equal(await ana.js('document.querySelector("#weekAutoPick").checked'),true);await ana.shot('first','#sheetDialog');
 await ana.click('#sheetAccept');await ana.until(()=>!!row('첫 쪽지 일정'));assert.equal((await ana.state()).ui.weekAuto,1);
 await ana.edit(s=>s.events.push(ev('n1','도서 목록 정리',{src:'비밀 원문',from:'보낸이',note:'내 주석',with:['함께']}),ev('n2','학생 상담 협의',{src:'원문'}),ev('n3','혼자 볼 일',{cal:'me'})));
 await ana.until(()=>!!row('도서 목록 정리'));await wait(500);
 assert.ok(!row('학생 상담 협의')&&!row('혼자 볼 일'));assert.ok(!/비밀 원문|보낸이|내 주석|함께/.test(JSON.stringify(db.events)));
 await ana.until('/이 PC에만 있는 일정 1건/.test(document.querySelector("#wkshare").textContent)');
 await ana.click('[data-weekleft]');assert.equal(await ana.js('document.querySelector("#wl0").checked'),false);await ana.click('#sheetAccept');
 await ana.until('document.querySelector("#wkshare").hidden');assert.ok(!row('학생 상담 협의'));
 // 9-1. 성으로 시작하는 학교 말은 묻지 않고 보낸다. 이름으로 보인 말은 짚어 주고, 이름이 아니라고 알려 주면 다음부터 묻지 않는다.
 await ana.edit(s=>s.events.push(ev('p1','교육과정 설문지 제출',{src:'원문'}),ev('p2','지도안 제출',{src:'원문'}),ev('p3','박서연 지도안 확인',{src:'원문'}),ev('p4','김민준 상담 일지',{src:'원문'})));
 await ana.until(()=>!!row('교육과정 설문지 제출'));await ana.until('/이 PC에만 있는 일정 3건/.test(document.querySelector("#wkshare").textContent)');
 await ana.click('[data-weekleft]');
 const list=()=>ana.js('[...document.querySelectorAll("#weekLeftRows .weekLeft")].map(l=>{const n=l.nextElementSibling;return [l.querySelector("span").firstChild.textContent.split(" · ").pop(),l.querySelector("input").checked,l.querySelector("small")?.textContent||"",n?.className==="weekName"?[...n.querySelectorAll("button")].map(b=>b.textContent).join("|"):""]})');
 const at=(l,t)=>l.find(x=>x[0]===t)?.slice(1);let L=await list();
 assert.deepEqual(at(L,'지도안 제출'),[false,'‘지도안’ 때문에 보내지 않았어요. 업무분장표에 없는 사람 이름으로 보여요.','지도안: 이름이 아니에요']);
 assert.equal(at(L,'박서연 지도안 확인')[2],'박서연: 이름이 아니에요|지도안: 이름이 아니에요');
 assert.deepEqual(at(L,'김민준 상담 일지'),[false,'‘상담’ 같은 말이 있어 보내지 않았어요.',''],'조심할 말에는 단추가 없다');
 assert.equal(await ana.js('(()=>{const b=document.querySelector("#sheetAccept").getBoundingClientRect(),d=document.querySelector("#sheetDialog").getBoundingClientRect();return b.bottom<=d.bottom&&b.bottom<=innerHeight})()'),true,'확인 단추가 창 안에 보인다');
 await ana.shot('names','#sheetDialog');await ana.click('[data-notname="지도안"]');L=await list();
 assert.deepEqual(at(L,'지도안 제출'),[true,'','되돌리기']);assert.equal(at(L,'박서연 지도안 확인')[0],false,'다른 이름이 남아 있으면 고르지 않는다');
 assert.ok(!(await ana.state()).ui.notName?.length,'확인을 누르기 전에는 기억하지 않는다');await ana.shot('told','#sheetDialog');
 await ana.click('[data-isname="지도안"]');L=await list();assert.equal(at(L,'지도안 제출')[0],false);
 // 창을 닫으면 알려 준 말도 버린다. 다시 열면 또 묻고, 새 쪽지도 저절로 보내지 않는다(WD-067).
 await ana.click('[data-notname="지도안"]');await ana.click('#sheetCancel');assert.ok(!(await ana.state()).ui.notName?.length);
 await ana.edit(s=>s.events.push(ev('p7','지도안 모임',{src:'원문'})));await ana.until('/이 PC에만 있는 일정 4건/.test(document.querySelector("#wkshare").textContent)');await wait(400);assert.ok(!row('지도안 모임'));
 await ana.click('[data-weekleft]');L=await list();assert.equal(at(L,'지도안 제출')[2],'지도안: 이름이 아니에요');
 // 직접 고른 줄은 되돌려도 그대로, 직접 뺀 줄은 알려 준 뒤에도 그대로 둔다.
 const nth=t=>ana.js('[...document.querySelectorAll("#weekLeftRows .weekLeft")].findIndex(l=>l.textContent.includes('+JSON.stringify(t)+'))'),tick=async t=>ana.click('#wl'+await nth(t));
 await tick('지도안 제출');await ana.click('[data-notname="지도안"]');L=await list();assert.deepEqual([at(L,'지도안 제출')[0],at(L,'지도안 모임')[0]],[true,true]);
 await ana.click('[data-isname="지도안"]');L=await list();assert.deepEqual([at(L,'지도안 제출')[0],at(L,'지도안 모임')[0]],[true,false],'직접 고른 줄은 그대로');
 await tick('지도안 모임');await tick('지도안 모임');await tick('지도안 제출');await ana.click('[data-notname="지도안"]');L=await list();assert.deepEqual([at(L,'지도안 제출')[0],at(L,'지도안 모임')[0]],[false,false],'직접 뺀 줄은 다시 고르지 않는다');
 await ana.click('[data-isname="지도안"]');
 // 누른 줄에서 알려 주고 그 줄에 초점이 남는다.
 const far2=await nth('지도안 모임');await ana.js('[...document.querySelectorAll("[data-notname=\\"지도안\\"]")].find(b=>+b.dataset.at==='+far2+').click();true');
 assert.deepEqual(await ana.js('[document.activeElement.dataset.isname,+document.activeElement.dataset.at]'),['지도안',far2]);
 await ana.click('#sheetCancel');await ana.edit(s=>{s.events=s.events.filter(e=>e.id!=='p7')});await ana.until('/이 PC에만 있는 일정 3건/.test(document.querySelector("#wkshare").textContent)');await ana.click('[data-weekleft]');
 await ana.click('[data-notname="지도안"]');await wait(300);assert.ok(!row('지도안 제출'),'확인을 누르기 전에는 보내지 않는다');
 await ana.click('#sheetAccept');await ana.until(()=>!!row('지도안 제출'));await ana.until('document.querySelector("#wkshare").hidden');
 assert.ok(!row('박서연 지도안 확인')&&!row('김민준 상담 일지'));
 await ana.edit(s=>s.events.push(ev('p5','지도안을 다시 제출',{src:'원문'})));await ana.until(()=>!!row('지도안을 다시 제출'));
 // 이름이 든 줄을 골라 보내도 그 이름은 기억하지 않는다.
 await ana.edit(s=>s.events.push(ev('p6','박서연 강사 방문',{src:'원문'})));await ana.until('!document.querySelector("#wkshare").hidden');
 await ana.click('[data-weekleft]');await ana.click('#wl0');await ana.click('#sheetAccept');await ana.until(()=>!!row('박서연 강사 방문'));
 assert.deepEqual((await ana.state()).ui.notName,['지도안']);
 // 배운 내용 초기화를 누르면 함께 잊는다.
 await ana.js('answer=true;showDateModel();document.querySelector("#clearDatesModel").click();true');assert.deepEqual((await ana.state()).ui.notName,[]);
 // 9-2. 장소·대상에 조심할 말이 있어도 확인받고, 보낸 뒤에 그런 말로 고쳐도 확인받기 전에는 고친 내용을 보내지 않는다.
 await ana.edit(s=>s.events.push(ev('r1','교직원 연수',{src:'원문',place:'상담실'}),ev('r2','비품 정리',{src:'원문'})));
 await ana.until(()=>!!row('비품 정리'));await ana.until('/이 PC에만 있는 일정 1건/.test(document.querySelector("#wkshare").textContent)');assert.ok(!row('교직원 연수'));
 await ana.click('[data-weekleft]');assert.match(await ana.js('document.querySelector("#weekLeftRows").textContent'),/장소에 ‘상담’ 같은 말/);await ana.click('#wl0');await ana.click('#sheetAccept');await ana.until(()=>row('교직원 연수')?.place==='상담실');
 await edit(ana,'비품 정리','상담 일정');await ana.until('/고친 내용을 보내지 않은 일정 1건/.test(document.querySelector("#wkshare").textContent)');await wait(500);
 assert.ok(row('비품 정리')&&!row('상담 일정'));await ana.js('openEv("r2");true');assert.match(await ana.js('document.querySelector("#evdb").innerText'),/보내기 전 확인 필요/);await ana.js('document.querySelector("#evd").hidden=true;true');
 await ana.click('[data-weekleft]');assert.equal(await ana.js('document.querySelector("#wh0").checked'),false);await ana.shot('hold','#sheetDialog');await ana.click('#wh0');await ana.click('#sheetAccept');await ana.until(()=>!!row('상담 일정'));
 // 9-3. 담당자 ‘나’의 이름을 모르면 빈칸으로 보내지 않고 이름을 묻는다. 한 번 적으면 다음부터 묻지 않는다.
 await cy.edit(s=>{s.ui.mates={}});await cy.add(day(4),{title:'이름 없는 담당',owner:'나'});
 await cy.until('/이 PC에만 있는 일정 1건/.test(document.querySelector("#wkshare").textContent)');await wait(400);assert.ok(!row('이름 없는 담당'));
 await cy.click('[data-weekleft]');await cy.value('#weekMyName','나래솔');await cy.click('#sheetAccept');await cy.until(()=>row('이름 없는 담당')?.owner==='나래솔');
 await cy.add(day(4),{title:'두 번째 담당',owner:'나'});await cy.until(()=>row('두 번째 담당')?.owner==='나래솔');
 // 긴 제목은 조용히 자르지 않고 저장 전에 알린다.
 await ana.add(day(4),{title:'가'.repeat(151)});assert.match(await ana.week(),/제목이 150자를 넘어요/);assert.ok(!(await ana.state()).events.some(e=>e.title.length>150));
 await ana.js('document.querySelector("#wkform").reset();true');
 console.log('PASS',width,'쪽지 첫 공유 확인, 칸마다 확인, 고친 내용 확인, 담당자 이름');
 // 10. 한꺼번에 많이 지우면 묻고, 취소하면 학교 달력에는 남는다.
 await ana.edit(s=>{for(let i=0;i<12;i++)s.events.push(ev('m'+i,'묶음 '+i))});await ana.until(()=>db.events.filter(e=>/^묶음/.test(e.title)).length===12);
 const drop=async(pc,test)=>{const left=(await pc.state()).events.filter(e=>!test(e));await pc.js('saveLists({events:'+JSON.stringify(left)+'});renderTop();true')};
 await wait(500);await ana.js('answer=false;asked.length=0;true');await drop(ana,e=>/^묶음/.test(e.title));
 await ana.until('asked.length===1');assert.match(await ana.js('asked[0]'),/12건/);await wait(500);
 assert.equal(db.events.filter(e=>/^묶음/.test(e.title)).length,12);assert.equal(await ana.js('asked.length'),1,'한 번만 묻는다');
 assert.equal((await ana.state()).events.filter(e=>/^묶음/.test(e.title)).length,0);assert.match(await ana.week(),/묶음 0/);
 await ana.load();await wait(500);assert.equal((await ana.state()).events.filter(e=>/^묶음/.test(e.title)).length,0,'다시 켜도 되돌아오지 않는다');
 // 11. 되살린 백업: 서버의 지금 내용에 맞추고, 서버에 없는 줄은 이 PC에 두고 묻는다.
 const backup=await ana.state();
 await edit(ana,'도서 목록 정리','도서 목록 새로 정리');await ana.until(()=>!!row('도서 목록 새로 정리'));
 await drop(ana,e=>e.title==='먼저 넣은 행사');await ana.until(()=>!row('먼저 넣은 행사'));
 const count=db.events.length;
 await ana.edit(s=>{for(const k of Object.keys(s))delete s[k];Object.assign(s,backup);s.ui.weekSent.back=1});await wait(900);
 assert.equal(db.events.length,count);assert.ok(row('도서 목록 새로 정리')&&!row('도서 목록 정리')&&!row('먼저 넣은 행사'));
 const now=(await ana.state()).events.map(e=>e.title);assert.ok(now.includes('도서 목록 새로 정리')&&now.includes('먼저 넣은 행사'));
 assert.match(await ana.js('document.querySelector("#wkshare").textContent'),/이 PC에만 있는 일정 1건/);
 // 12. 서버의 내 줄이 한꺼번에 사라져도 이 PC의 줄은 지우지 않는다.
 const mine=(await ana.state()).events.length;db.events=db.events.filter(e=>e.author_id!==db.add('ana').id);db.signal='other';
 for(let i=0;i<3;i++){await ana.click('#teamRefresh');await wait(250)}
 const kept=await ana.state(),had=Object.keys(backup.ui.weekSent.at).length;
 assert.ok(had<=5||kept.events.length===mine,'한꺼번에 사라진 것은 지운 것으로 보지 않는다');
 console.log('PASS',width,'끊김, 다른 PC, 쪽지에서 온 줄, 한꺼번에 지우기, 백업');
}
// 내 이름이 업무분장표와 어긋날 때. 까닭을 창에 그대로 적고, 본인이라고 확인하면 그 자리에서 보낸다(WD-078 2·3·5번).
async function mine(width){
 const ME='ana@school.example',head=['이름','직위','부서','담당 업무','장소','이메일'],r=(n,m)=>[n,'교사','','','',m];
 const set=(rows,ui)=>s=>{s.sheets.find(x=>/업무분장/.test(x.name)).rows=[head,...rows,r('나래솔','b@school.example')];for(const k of ['mates','mateBase','mateSame','mailOwn'])delete s.ui[k];s.ui.sheetFolders={self:'가온별'};Object.assign(s.ui,ui)};
 const db=createServer({week:true}),ana=await open(db,'ana','teacher',width,'mine'),row=t=>db.events.find(e=>e.title===t),day=(await ana.js('[...document.querySelector("#wkfd").options].map(o=>o.value)'))[2];
 // 업무별로 두 줄이면 묻지 않고 보낸다.
 for(const [i,rows] of [[r('가온별',ME),r('가온별',ME)],[r('가온별',''),r('가온별','')]].entries()){await ana.edit(set(rows,{}));await ana.add(day,{title:'두 줄 '+i,owner:'나'});await ana.until(()=>row('두 줄 '+i)?.owner==='가온별','두 줄 '+i)}
 await ana.edit(set([r('가온별','gaon@office.example')],{}));await ana.add(day,{title:'기관 메일',owner:'나'});await ana.until('/이 PC에만 있는 일정/.test(document.querySelector("[data-weekleft]")?.innerText||"")','확인할 일정 안내');assert.ok(!row('기관 메일'));
 await ana.click('[data-weekleft]');assert.equal(await ana.js('document.querySelector("#weekMyName").value'),'가온별');
 await ana.js('window.answer=false;window.asked=[];true');await ana.click('#sheetAccept');await wait(300);
 assert.match(await ana.js('document.querySelector("#sheetError").innerText'),/내 이름을 확인하지 않아 그대로 두었어요/);assert.match((await ana.js('asked'))[0],/gaon@office\.example/);assert.ok(!row('기관 메일'));
 await ana.shot('mine','#sheetDialog');
 // 저장하지 못했을 때만 저장하지 못했다고 적는다.
 await ana.js('window.answer=true;window.__set=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error("full")};true');await ana.click('#sheetAccept');await wait(300);
 assert.match(await ana.js('document.querySelector("#sheetError").innerText'),/저장하지 못했어요/);assert.equal(await ana.js('myName()'),'');
 await ana.js('Storage.prototype.setItem=window.__set;true');await ana.click('#sheetAccept');await ana.until(()=>row('기관 메일')?.owner==='가온별','본인 확인 뒤');
 await ana.add(day,{title:'다음 일정',owner:'나'});await ana.until(()=>row('다음 일정')?.owner==='가온별','다음부터 묻지 않음');
 // 이름이 같은 선생님이 있다고 답한 뒤 한 줄만 남아도, 표가 분명히 말하거나 다시 확인받기 전에는 내 일로 담지 않는다(WD-079). 실제 줄 지우기 단추로 지운다.
 let turn=0;
 const twin=async(mails,del)=>{
  const title='이름 확인용 '+(++turn);
  await ana.edit(s=>{const x=s.sheets.find(x=>/업무분장/.test(x.name));x.rows=[head,...mails.map((m,i)=>['가온별','교사','',i?'도서':'체육','',m])];Object.assign(x,{own:true,id:'wd79'});delete x.gsId;delete x.team;for(const k of ['mates','mateBase','mateSame','mailOwn','sheetFolders'])delete s.ui[k]});
  await ana.add(day,{title,owner:'나'});await ana.until('/이 PC에만 있는 일정/.test(document.querySelector("[data-weekleft]")?.innerText||"")','확인할 일정 안내');await ana.click('[data-weekleft]');await ana.value('#weekMyName','가온별');
  await ana.js('window.answer=false;window.asked=[];true');await ana.click('#sheetAccept');await ana.until(()=>row(title)?.owner==='가온별','적은 이름은 붙인다');
  assert.match((await ana.js('asked'))[0],/여러 줄/);
  await ana.js("location.hash='data-sheet';true");await wait(300);await ana.js('switchFile("wd79");true');await wait(250);
  for(let i=0;i<2;i++)await ana.click('#ownbox [data-owndr="'+del+'"]');await wait(300);
  assert.equal((await ana.state()).sheets.find(x=>x.id==='wd79').rows.length,2);const now=await ana.js('myName()');await ana.load();assert.equal(await ana.js('myName()'),now);return now
 };
 assert.equal(await twin([ME,''],1),'');
 const note=()=>ana.js('location.hash="sched-cal";document.getElementById("drop").value="";document.activeElement?.blur();(()=>{const x=new DataTransfer();x.setData("text/plain","가온별 선생님은 내일까지 도서 목록을 보내 주세요.");document.body.dispatchEvent(new ClipboardEvent("paste",{clipboardData:x,bubbles:true,cancelable:true}))})();true'),mineNow=async()=>(await ana.state()).events.filter(e=>/도서 목록/.test(e.title)).length;
 await note();await ana.until('!!document.querySelector("#noteMe [data-iam]")','본인 확인 칸');await wait(300);assert.equal(await mineNow(),0);
 // 확인을 기다리는 동안에도 보내는 주간업무에는 적어 둔 이름이 붙는다.
 assert.equal(await ana.js('weekWho("나",true)'),'가온별');
 await ana.js('window.answer=false;window.asked=[];true');await ana.click('#noteMe [data-iam]');await wait(200);assert.match((await ana.js('asked'))[0],/가온별 선생님이 나인지 알 수 없어요/);assert.equal(await ana.js('myName()'),'');assert.equal(await mineNow(),0);
 await ana.js('window.answer=true;true');await ana.click('#noteMe [data-iam]');await ana.until(async()=>await mineNow()===1,'확인한 뒤 자동 등록');await ana.load();assert.equal(await ana.js('myName()'),'가온별');
 assert.equal(await twin(['',''],1),'');assert.equal(await twin([ME,'b2@school.example'],1),'');assert.equal(await twin([ME,''],2),'가온별','내 계정이 적힌 줄만 남으면 묻지 않는다');
 console.log('PASS',width,'내 이름 확인')
}
async function destinations(width){
 const db=createServer({week:true}),pc=await open(db,'ana','teacher',width,'targets');
 await pc.until('!!document.querySelector("#wkform")');
 await pc.click('#newbtn');
 assert.equal(await pc.js("document.querySelector('[name=mfc]:checked').value"),'school');
 assert.deepEqual(await pc.js(`[...document.querySelectorAll('#mform .mlinks button')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+1).map(x=>x.textContent)`),[]);
 await pc.value('#mft','비공개 정리');await pc.click('[name=mfc][value=me]');await pc.click('#mgo');await wait(500);
 assert.equal((await pc.state()).events.find(e=>e.title==='비공개 정리')?.cal,'me');
 await pc.click('#newbtn');await pc.value('#mft','겨울 협의회');await pc.click('#mgo');
 await pc.until(()=>pc.original?.length===1,'학교 새 일정');
 assert.equal(pc.original[0].eventId,db.events.find(e=>e.title==='겨울 협의회')?.id);
 assert.equal(pc.original[0].id,'testWeekFile102');
 assert.equal(db.events.some(e=>e.title==='비공개 정리'),false);
 assert.equal(await pc.js('originalJobs().length'),0);
 await pc.js("location.hash='sched-cal'");await wait(220);
 const note=async(text,local)=>{
  await pc.value('#drop',text);await pc.click('#extract');await wait(100);
  await pc.until('!!document.querySelector(".noteDest select")');
  if(local)await pc.js(`(()=>{const el=document.querySelector('.noteDest select');el.value='me';el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  assert.equal(await pc.js("document.querySelector('.noteDest select').value"),local?'me':'school');
  await pc.click('#reg')
 };
 await note('오늘 오후 3시 독서 협의회',true);await wait(500);
 assert.equal(pc.original.length,1);
 assert.ok((await pc.state()).events.some(e=>e.cal==='me'&&e.title.includes('독서')));
 pc.lost=true;await note('오늘 오후 4시 도서실 회의',false);
 await pc.until(()=>pc.original.length===2,'쪽지 저장');
 await pc.until('originalJobs().length===1');
 pc.lost=false;await pc.js("location.hash='sched-week'");await pc.until('!!document.querySelector("#wkOriginal button")');
 await pc.click('#wkOriginal button');await pc.until('!originalJobs().length');
 assert.equal(pc.original.length,3);assert.deepEqual(pc.original[1],pc.original[2]);
 assert.equal(db.events.filter(e=>e.title.includes('도서실')).length,1);
 const other=await db.open('bo','teacher');
 const date=await pc.js('document.querySelector("#wkfd option").value');
 const item={id:require('node:crypto').randomUUID(),title:'공개 협의회',revision:0,date,time:'',place:'',section:'업무',time_text:'',target:'',owner:'',note:'',deadline:false};
 await other.dispatch('week',{puts:[item],dels:[]});
 pc.w.webContents.send('school:changed');
 await pc.until("notifs().some(n=>n.txt.includes('새 학교 일정 · 공개 협의회'))");
 assert.equal(await pc.js("notifs().some(n=>n.txt.includes('새 학교 일정 · 겨울 협의회'))"),false);
 assert.equal(pc.original.length,3,'다른 선생님의 일정은 원본에 한 번 더 쓰지 않아요');
 other.close();
 console.log('PASS',width,'새로 만들기와 쪽지의 저장 선택·연결 원본 실패 후 재시도·새 학교 일정 알림')
}
app.whenReady().then(async()=>{
 for(const width of process.env.WD_WIDTH?[+process.env.WD_WIDTH]:[1366,390,320]){
  if(width===1366)await destinations(width);
  if(process.env.WD_PART==='targets'){for(const p of pcs.values())assert.deepEqual(p.errors,[]);continue}
  if(process.env.WD_PART!=='pair')await run(width);if(process.env.WD_PART!=='run'){await pair(width);await mine(width)}
  for(const p of pcs.values()){assert.deepEqual(p.errors,[]);assert.deepEqual(p.failed,[]);if(!p.w.isDestroyed())p.w.destroy()}
  pcs.clear()
 }
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)});
