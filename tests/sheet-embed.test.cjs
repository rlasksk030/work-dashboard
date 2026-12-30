'use strict';
// 창 안의 구글 시트(본체 쪽)를 가짜 화면으로 확인합니다. 실제 구글에는 연결하지 않습니다.
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {embedSheets,googleUrl,refusedUrl,sheetUrl,docUrl}=require('../app/sheet-workspace.cjs');
const id='fixtureBookNumber0123456789';
function fixture(){
 const made=[],opened=[],told=[];
 class Contents extends EventEmitter{
  constructor(){super();this.url='';this.zoom=1;this.loads=[];this.closed=false;this.session={setPermissionRequestHandler:h=>{this.permission=h}}}
  isDestroyed(){return this.closed}
  getURL(){return this.url}
  setZoomFactor(v){this.zoom=v}
  setWindowOpenHandler(h){this.popup=h}
  loadURL(url){this.loads.push(url);return Promise.resolve()}
  reload(){this.reloads=(this.reloads||0)+1}
  close(){this.closed=true}
  go(url){this.url=url;this.emit('did-navigate',{},url)}
 }
 class View{
  constructor(options){this.options=options;this.webContents=new Contents();this.visible=true;made.push(this)}
  setVisible(v){this.visible=v}
  setBounds(b){this.bounds=b}
  setBackgroundColor(){}
 }
 const win=Object.assign(new EventEmitter(),{children:[],focused:0,isDestroyed:()=>false,getContentSize:()=>[1366,768],
  webContents:{getZoomFactor:()=>1,focus(){win.focused++}},
  contentView:{addChildView:v=>win.children.push(v),removeChildView:v=>{win.children=win.children.filter(x=>x!==v)}}});
 let space='persist:school-sheets-one';
 const embed=embedSheets({View,window:()=>win,partition:()=>space,openExternal:async url=>{opened.push(url)},notify:s=>told.push(s)});
 return {embed,made,opened,told,win,as:name=>{space=name}};
}
const tick=()=>new Promise(r=>setImmediate(r));

test('창 안에는 구글 주소만 들이고, 로그인 거절 주소를 알아본다',()=>{
 for(const ok of ['https://docs.google.com/spreadsheets/d/'+id+'/edit#gid=0','https://accounts.google.com/v3/signin/identifier',
  'https://accounts.google.co.kr/accounts/SetSID','https://drive.google.com/drive/folders/x','https://accounts.youtube.com/accounts/SetSID'])assert.equal(googleUrl(ok),true,ok);
 for(const no of ['http://docs.google.com/','https://docs.google.com.evil.example/','https://evilgoogle.com/','https://google.com@evil.example/',
  'https://user:pw@docs.google.com/','https://docs.google.com:8443/','https://sso.school.example/login','file:///c:/x.html','javascript:alert(1)','','https://accounts.google.evil.example/'])
  assert.equal(googleUrl(no),false,no);
 assert.equal(refusedUrl('https://accounts.google.com/v3/signin/rejected?rrk=46'),true);
 assert.equal(refusedUrl('https://accounts.google.com/signin/oauth/error?authError=x&disallowed_useragent=1'),true);
 assert.equal(refusedUrl('https://accounts.google.com/v3/signin/identifier'),false);
 assert.equal(refusedUrl('https://docs.google.com/spreadsheets/d/x/edit?rejected'),false);
 assert.equal(sheetUrl(id,61),'https://docs.google.com/spreadsheets/d/'+id+'/edit#gid=61');
 for(const bad of [['short',0],[id+'/../x',0],[id,-1],[id,1.5],[id,'0'],[null,0]])assert.throws(()=>sheetUrl(...bad));
});

test('구글 화면은 격리해서 만들고, 같은 문서는 다시 만들지 않으며, 대시보드 화면이 덮이면 숨긴다',async()=>{
 const {embed,made,win,told}=fixture();
 assert.deepEqual(await embed.handle('bounds',{x:0,y:0,width:500,height:500,visible:true}),{error:'closed'});
 assert.deepEqual(await embed.handle('open',{id:'bad',tab:0}),{error:'invalid'});
 assert.equal(made.length,0);
 const first=await embed.handle('open',{id,tab:61});
 assert.equal(first.open,true);assert.equal(first.created,1);
 const view=made[0],wc=view.webContents;
 assert.deepEqual(view.options.webPreferences,{partition:'persist:school-sheets-one',contextIsolation:true,nodeIntegration:false,sandbox:true,
  webSecurity:true,spellcheck:false,devTools:false});
 assert.equal(view.options.webPreferences.preload,undefined);
 assert.deepEqual(wc.loads,[sheetUrl(id,61)]);
 // 화면이 자리를 알려 주기 전에는 보이지 않는다.
 assert.equal(view.visible,false);assert.deepEqual(win.children,[view]);
 const put=await embed.handle('bounds',{x:240,y:99,width:1126,height:669,visible:true});
 assert.deepEqual(put,{visible:true,bounds:{x:240,y:99,width:1126,height:669}});
 assert.equal(view.visible,true);
 // 창보다 큰 자리는 창 안쪽으로 자르고, 너무 작거나 덮였다고 하면 숨긴다.
 assert.deepEqual((await embed.handle('bounds',{x:240,y:99,width:5000,height:5000,visible:true})).bounds,{x:240,y:99,width:1126,height:669});
 assert.equal((await embed.handle('bounds',{x:240,y:99,width:60,height:669,visible:true})).visible,false);
 assert.equal(view.visible,false);assert.equal(win.focused,1);
 assert.equal((await embed.handle('bounds',{x:240,y:99,width:1126,height:669,visible:true})).visible,true);
 assert.equal((await embed.handle('bounds',{x:240,y:99,width:1126,height:669,visible:false})).visible,false);
 assert.deepEqual(await embed.handle('bounds',{x:-1,y:0,width:10,height:10,visible:true}),{error:'invalid'});
 assert.deepEqual(await embed.handle('bounds',{x:0,y:0,width:NaN,height:10,visible:true}),{error:'invalid'});
 // 같은 문서를 다시 누르면 다시 읽지 않고, 다른 탭은 같은 화면에서 옮긴다.
 wc.go(sheetUrl(id,61));
 await embed.handle('open',{id,tab:61});assert.equal(wc.loads.length,1);
 await embed.handle('open',{id,tab:62});assert.deepEqual(wc.loads.at(-1),sheetUrl(id,62));
 assert.equal(made.length,1);
 // 확대는 정해 둔 단계로만 움직이고 주소가 바뀌어도 그대로 둔다.
 assert.equal((await embed.handle('zoom',{dir:'in'})).zoom,1.1);
 assert.equal((await embed.handle('zoom',{dir:'in'})).zoom,1.25);
 wc.zoom=1;wc.go(sheetUrl(id,62));assert.equal(wc.zoom,1.25);
 for(let i=0;i<20;i++)await embed.handle('zoom',{dir:'in'});
 assert.equal(embed.snapshot().zoom,2);
 for(let i=0;i<20;i++)await embed.handle('zoom',{dir:'out'});
 assert.equal(embed.snapshot().zoom,0.5);
 assert.equal((await embed.handle('zoom',{dir:'reset'})).zoom,1);
 // 구글 화면 안에서 탭을 옮기면 그 번호를 알린다.
 wc.emit('did-navigate-in-page',{},sheetUrl(id,70),true);
 assert.equal(embed.snapshot().tab,70);assert.equal(told.at(-1).tab,70);
 // 다른 계정으로 바뀌면 화면과 저장 공간을 새로 만든다.
 assert.deepEqual(await embed.handle('nothing'),{error:'invalid'});
 await embed.handle('close');
 assert.equal(wc.closed,true);assert.deepEqual(win.children,[]);assert.equal(embed.snapshot().open,false);
});

test('구글 밖 주소와 새 창은 기본 브라우저로 보내고, 로그인이 막히면 숨기고 까닭을 알린다',async()=>{
 const {embed,made,opened,told,as,win}=fixture();
 await embed.handle('open',{id,tab:0});
 const view=made[0],wc=view.webContents;
 await embed.handle('bounds',{x:0,y:99,width:1366,height:669,visible:true});
 // 새 창 요청은 모두 막는다.
 assert.deepEqual(wc.popup({url:'https://docs.google.com/document/d/x/edit'}),{action:'deny'});
 assert.deepEqual(wc.popup({url:'javascript:alert(1)'}),{action:'deny'});
 await tick();assert.deepEqual(opened,['https://docs.google.com/document/d/x/edit']);
 // 구글 안 이동은 그대로 두고, 밖으로 가는 이동은 막는다.
 const event=()=>({prevented:false,preventDefault(){this.prevented=true}});
 let e=event();wc.emit('will-navigate',e,'https://accounts.google.com/v3/signin/identifier');assert.equal(e.prevented,false);
 wc.go(sheetUrl(id,0));
 e=event();wc.emit('will-navigate',e,'https://outside.example/page');assert.equal(e.prevented,true);
 await tick();assert.equal(opened.at(-1),'https://outside.example/page');
 e=event();wc.emit('will-navigate',e,'file:///c:/secret.txt');assert.equal(e.prevented,true);
 await tick();assert.equal(opened.length,2,'https가 아닌 주소는 브라우저로도 보내지 않음');
 assert.equal(embed.snapshot().fail,'');assert.equal(view.visible,true);
 // 권한은 붙여넣기에 쓰는 클립보드만, 구글 주소에만 준다.
 const asked=(permission,requestingUrl)=>{let got;wc.permission({getURL:()=>requestingUrl},permission,v=>{got=v},{requestingUrl});return got};
 assert.equal(asked('clipboard-read',sheetUrl(id,0)),true);
 assert.equal(asked('clipboard-sanitized-write',sheetUrl(id,0)),true);
 assert.equal(asked('clipboard-read','https://outside.example/'),false);
 for(const p of ['geolocation','notifications','media','openExternal','fullscreen'])assert.equal(asked(p,sheetUrl(id,0)),false,p);
 // 구글이 이 창의 로그인을 받지 않으면 숨기고 알린다. 꾸며서 다시 시도하지 않는다.
 wc.go('https://accounts.google.com/v3/signin/rejected?rrk=46');
 assert.equal(embed.snapshot().fail,'blocked');assert.equal(view.visible,false);assert.equal(told.at(-1).fail,'blocked');
 assert.equal((await embed.handle('bounds',{x:0,y:99,width:1366,height:669,visible:true})).visible,false);
 // 다시 시도는 같은 문서를 처음부터 다시 읽는다.
 const loads=wc.loads.length;
 assert.equal((await embed.handle('reload')).fail,'');assert.equal(wc.loads.length,loads+1);
 // 브라우저로 열기는 보던 탭의 구글 주소를 넘긴다.
 assert.deepEqual(await embed.handle('external'),{opened:true});assert.equal(opened.at(-1),sheetUrl(id,0));
 // ‘계정 바꾸기’는 구글의 계정 고르기 화면을 거쳐 같은 시트로 돌아온다.
 {const n=wc.loads.length;await embed.handle('account');assert.equal(wc.loads.length,n+1);
  assert.equal(wc.loads.at(-1),'https://accounts.google.com/AccountChooser?continue='+encodeURIComponent(sheetUrl(id,0)));}

 // 학교(교육청) 통합 로그인: 구글 로그인 화면에서 넘어가는 동안에는 그 화면을 이 창 안에서 이어 간다.
 as('persist:school-sheets-two');
 await embed.handle('open',{id,tab:3});
 assert.equal(made.length,2);assert.equal(wc.closed,true);
 assert.equal(made[1].options.webPreferences.partition,'persist:school-sheets-two');
 const next=made[1].webContents;
 next.go('https://accounts.google.com/v3/signin/identifier');
 assert.equal(embed.snapshot().signin,true);
 const before=opened.length;
 e=event();next.emit('will-redirect',e,'https://sso.school.example/login');assert.equal(e.prevented,false);
 assert.equal(embed.snapshot().fail,'');assert.equal(embed.snapshot().signin,true);assert.equal(embed.snapshot().sso,'sso.school.example');
 assert.equal(told.at(-1).sso,'sso.school.example');
 next.go('https://sso.school.example/login');
 assert.equal(embed.snapshot().sso,'sso.school.example');assert.equal(embed.snapshot().signin,true);
 // 통합 로그인 화면 안에서의 이동은 같은 기관의 주소(다른 인증 주소 포함)만 잇는다.
 e=event();next.emit('will-navigate',e,'https://auth.school.example/step2');assert.equal(e.prevented,false);
 next.go('https://auth.school.example/step2');assert.equal(embed.snapshot().sso,'auth.school.example');
 // 그 기관 밖의 주소는 통합 로그인 중이어도 이 창에서 열지 않고 기본 브라우저로 보낸다. 화면의 안내 주소도 바뀌지 않는다.
 for(const out of ['https://untrusted.example/phish','https://auth.office.example/step2','https://school.example.evil.example/login','https://evilschool.example/login']){
  e=event();next.emit('will-navigate',e,out);assert.equal(e.prevented,true,out);
  e=event();next.emit('will-redirect',e,out);assert.equal(e.prevented,true,out);
  assert.equal(embed.snapshot().sso,'auth.school.example');assert.equal(embed.snapshot().away,new URL(out).hostname);
 }
 await tick();assert.ok(opened.includes('https://untrusted.example/phish'));
 // 같은 기관 안으로 다시 움직이면 막힌 주소 알림은 지운다.
 e=event();next.emit('will-navigate',e,'https://sso.school.example/otp');assert.equal(e.prevented,false);assert.equal(embed.snapshot().away,undefined);
 next.go('https://sso.school.example/otp');
 for(const bad of ['http://auth.school.example/step3','file:///c:/secret.txt','https://user:pw@auth.school.example/']){
  e=event();next.emit('will-navigate',e,bad);assert.equal(e.prevented,true,bad);
 }
 // 그동안에도 붙여넣기 권한은 구글 주소에만 준다.
 {let got;next.permission({getURL:()=>'https://auth.school.example/step2'},'clipboard-read',v=>{got=v},{requestingUrl:'https://auth.school.example/step2'});assert.equal(got,false)}
 // 새 창은 그 기관의 https 주소와 빈 창만 따로 연다. 대시보드 기능은 붙이지 않고 구글 화면과 같은 저장 공간·격리 설정을 쓴다.
 const pane=()=>{const p=Object.assign(new EventEmitter(),{webContents:new (next.constructor)(),shut:0,gone:false,isDestroyed(){return this.gone},setMenu(){},close(){if(this.gone)return;this.gone=true;this.shut++;this.emit('closed')}});return p};
 for(const ok of ['https://auth.school.example/popup','https://cert.school.example/sign?step=1','about:blank','']){
  const r=next.popup({url:ok});assert.equal(r.action,'allow',ok);
  const o=r.overrideBrowserWindowOptions,wp=o.webPreferences;
  assert.equal(o.parent,win);assert.equal(wp.partition,'persist:school-sheets-two');assert.equal('preload' in wp,false);
  assert.deepEqual([wp.contextIsolation,wp.nodeIntegration,wp.sandbox,wp.webSecurity,wp.devTools],[true,false,true,true,false]);
 }
 await tick();const mark=opened.length;
 for(const no of ['https://untrusted.example/popup','https://auth.office.example/popup','http://auth.school.example/popup','https://user:pw@auth.school.example/','javascript:alert(1)','file:///c:/x.html'])
  assert.deepEqual(next.popup({url:no}),{action:'deny'},no);
 await tick();assert.deepEqual(opened.slice(mark),['https://untrusted.example/popup','https://auth.office.example/popup','https://user:pw@auth.school.example/']);
 assert.equal(embed.snapshot().away,'auth.school.example');
 // 따로 연 창도 그 기관 안에서만 움직이고, 또 다른 창은 열지 못한다. 화면에는 창이 열려 있다고 알린다.
 const one=pane();next.emit('did-create-window',one,{url:'https://auth.school.example/popup'});
 assert.equal(embed.snapshot().popup,1);assert.equal(told.at(-1).popup,1);
 assert.deepEqual(one.webContents.popup({url:'https://auth.school.example/more'}),{action:'deny'});
 e=event();one.webContents.emit('will-navigate',e,'https://cert.school.example/done');assert.equal(e.prevented,false);
 for(const out of ['https://untrusted.example/x','https://accounts.google.com/ServiceLogin','http://auth.school.example/x','about:blank','intent://cert']){
  e=event();one.webContents.emit('will-navigate',e,out);assert.equal(e.prevented,true,out);
  e=event();one.webContents.emit('will-redirect',e,out);assert.equal(e.prevented,true,out);
 }
 // 한 번에 세 개까지만 받는다. 넘치는 창은 열지 않고, 열렸더라도 곧바로 닫는다.
 const two=pane(),three=pane();next.emit('did-create-window',two,{});next.emit('did-create-window',three,{});
 assert.equal(embed.snapshot().popup,3);
 assert.deepEqual(next.popup({url:'https://auth.school.example/popup'}),{action:'deny'});
 const four=pane();next.emit('did-create-window',four,{});assert.equal(four.shut,1);assert.equal(embed.snapshot().popup,3);
 // 사람이 창을 닫으면 셈에서 빠진다.
 three.close();assert.equal(embed.snapshot().popup,2);
 // 구글로 돌아와 시트가 열리면 통합 로그인은 끝난다. 그 뒤에는 다시 구글 주소만 받는다.
 e=event();next.emit('will-navigate',e,'https://www.google.com/a/school.example/acs');assert.equal(e.prevented,false);
 next.go(sheetUrl(id,3));
 assert.equal(embed.snapshot().sso,undefined);assert.equal(embed.snapshot().signin,false);
 // 로그인이 끝나면 따로 연 창을 닫고, 그 뒤로는 새 창을 다시 막는다.
 assert.deepEqual([one.shut,two.shut,embed.snapshot().popup],[1,1,undefined]);
 assert.deepEqual(next.popup({url:'https://auth.school.example/popup'}),{action:'deny'});
 assert.deepEqual(next.popup({url:'about:blank'}),{action:'deny'});
 const late=pane();next.emit('did-create-window',late,{});assert.equal(late.shut,1);
 e=event();next.emit('will-navigate',e,'https://auth.school.example/again');assert.equal(e.prevented,true);
 assert.equal(embed.snapshot().fail,'');assert.equal(embed.snapshot().away,undefined);
 // 시트에서 로그인이 풀려 구글 로그인 주소를 거쳐 곧바로 통합 로그인으로 넘겨질 때(화면이 바뀌기 전의 연속 이동)도 잇는다.
 e=event();next.emit('will-redirect',e,'https://accounts.google.com/ServiceLogin');assert.equal(e.prevented,false);
 e=event();next.emit('will-redirect',e,'https://sso.school.example/login');assert.equal(e.prevented,false);
 assert.equal(embed.snapshot().sso,'sso.school.example');
 // 두 번째 로그인에서는 구글이 다른 기관으로 넘길 수도 있다. 구글 로그인 화면이 넘긴 곳이 새 기준이 된다.
 e=event();next.emit('will-redirect',e,'https://accounts.google.com/ServiceLogin');assert.equal(e.prevented,false);
 e=event();next.emit('will-redirect',e,'https://login.office.go.kr/sso');assert.equal(e.prevented,false);
 e=event();next.emit('will-redirect',e,'https://cert.office.go.kr/check');assert.equal(e.prevented,false);
 e=event();next.emit('will-redirect',e,'https://other.go.kr/x');assert.equal(e.prevented,true);
 next.go(sheetUrl(id,3));assert.equal(embed.snapshot().sso,undefined);
 await tick();assert.equal(opened.filter(u=>/sso\.school|auth\.school\.example\/(?:step2|login)|office\.go\.kr/.test(u)).length,0,'통합 로그인 화면은 브라우저로 보내지 않는다');
 assert.ok(opened.length>before);
 // ‘.kr’ 바로 아래의 세 글자 이름(abc.kr)은 그 자체가 기관이다. 같은 기관의 다른 인증 주소로 가는 이동과 인증 창을 잇는다.
 e=event();next.emit('will-redirect',e,'https://accounts.google.com/ServiceLogin');assert.equal(e.prevented,false);
 e=event();next.emit('will-redirect',e,'https://sso.abc.kr/login');assert.equal(e.prevented,false);
 next.go('https://sso.abc.kr/login');
 e=event();next.emit('will-navigate',e,'https://auth.abc.kr/step2');assert.equal(e.prevented,false,'같은 기관의 다른 인증 주소');
 assert.equal(next.popup({url:'https://cert.abc.kr/sign'}).action,'allow');
 for(const out of ['https://sso.abd.kr/x','https://abc.co.kr/x','https://sso.abc.kr.evil.example/x']){e=event();next.emit('will-navigate',e,out);assert.equal(e.prevented,true,out)}
 // 공용 둘째 자리(go.kr·ac.kr·지역.kr) 아래에서는 셋째 마디까지가 기관이다.
 for(const [a,b,ok] of [['login.office.go.kr','cert.office.go.kr',true],['login.office.go.kr','other.go.kr',false],['sso.one.ac.kr','sso.two.ac.kr',false],['sso.one.seoul.kr','auth.one.seoul.kr',true],['sso.one.seoul.kr','sso.two.seoul.kr',false]]){
  e=event();next.emit('will-redirect',e,'https://accounts.google.com/ServiceLogin');
  e=event();next.emit('will-redirect',e,'https://'+a+'/login');assert.equal(e.prevented,false,a);
  e=event();next.emit('will-redirect',e,'https://'+b+'/next');assert.equal(e.prevented,!ok,a+' → '+b);
 }
 // 밖으로 보낸 주소는 기본 브라우저가 실제로 열었을 때만 ‘보냈다’고 알린다.
 e=event();next.emit('will-redirect',e,'https://accounts.google.com/ServiceLogin');
 e=event();next.emit('will-redirect',e,'https://sso.abc.kr/login');next.go('https://sso.abc.kr/login');
 e=event();next.emit('will-navigate',e,'https://untrusted.example/out');assert.equal(e.prevented,true);
 assert.equal(embed.snapshot().away,'untrusted.example');assert.equal(embed.snapshot().awaySent,undefined,'아직 결과를 모른다');
 await tick();assert.equal(embed.snapshot().awaySent,true);assert.equal(told.at(-1).awaySent,true);
 // 인증 창이 꽉 찬 것은 ‘다른 곳’이 아니다. 브라우저로 보내지도 않는다.
 {
  const many=[pane(),pane(),pane()];for(const p of many)next.emit('did-create-window',p,{});
  const mark=opened.length;e=event();next.emit('will-navigate',e,'https://auth.abc.kr/step2');
  assert.deepEqual(next.popup({url:'https://cert.abc.kr/sign'}),{action:'deny'});
  await tick();assert.equal(opened.length,mark);assert.equal(embed.snapshot().popupFull,true);assert.equal(embed.snapshot().away,undefined);
  many[0].close();assert.equal(embed.snapshot().popupFull,undefined);
  // 시트 화면을 떠나면 인증 창도 숨기고, 돌아오면 다시 보인다.
  const seen=[];for(const p of many.slice(1)){p.hide=()=>seen.push('hide');p.showInactive=()=>seen.push('show')}
  await embed.handle('bounds',{x:0,y:0,width:900,height:600,visible:false,active:false});assert.deepEqual(seen,['hide','hide']);
  assert.equal(next.popup({url:'https://cert.abc.kr/sign'}).overrideBrowserWindowOptions.show,false);
  await embed.handle('bounds',{x:0,y:0,width:900,height:600,visible:false,active:true});assert.deepEqual(seen,['hide','hide','show','show']);
  await embed.handle('bounds',{x:0,y:0,width:900,height:600,visible:true,active:true});assert.equal(seen.length,4);
  // 로그인 도중에 ‘다시 열기’를 누르면 인증 창을 닫고 처음부터 다시 연다.
  await embed.handle('reload');
  assert.deepEqual(many.map(p=>p.shut),[1,1,1]);assert.equal(embed.snapshot().popup,undefined);assert.equal(embed.snapshot().sso,undefined);
  next.go(sheetUrl(id,3));
 }
 // 읽기 실패와 화면 멈춤도 알린다. 다른 주소로 넘어가며 끊긴 것(-3)은 실패가 아니다.
 await embed.handle('reload');
 next.emit('did-fail-load',{},-3,'',next.url,true);assert.equal(embed.snapshot().fail,'');
 next.emit('did-fail-load',{},-106,'',next.url,false);assert.equal(embed.snapshot().fail,'');
 next.emit('did-fail-load',{},-106,'',next.url,true);assert.equal(embed.snapshot().fail,'network');
 await embed.handle('reload');
 next.emit('render-process-gone',{},{reason:'crashed'});assert.equal(embed.snapshot().fail,'crashed');
 embed.close();assert.equal(next.closed,true);
});
test('로그인을 마치고 문서 화면에 처음 들어오면 로그인 정보를 바로 디스크에 적는다(PC가 갑자기 꺼져도 남게)',async()=>{
 const {embed,made}=fixture();
 await embed.handle('open',{id,tab:0});
 const wc=made[0].webContents;let flushed=0;
 wc.session.cookies={flushStore:async()=>{flushed++}};
 wc.go('https://accounts.google.com/v3/signin/identifier');
 assert.equal(flushed,0);
 wc.go(sheetUrl(id,0));
 assert.equal(flushed,1);
 // 같은 문서 안에서 주소가 바뀔 때마다 다시 적지는 않는다.
 wc.go(sheetUrl(id,0)+'&range=A1');
 assert.equal(flushed,1);
 // 저장을 지원하지 않는 화면이어도 멈추지 않는다.
 const other=fixture();
 await other.embed.handle('open',{id,tab:0});
 other.made[0].webContents.go(sheetUrl(id,0));
 assert.equal((await other.embed.handle('state')).error,undefined);
});
test('저장해 둔 통합 로그인 아이디: 보관함이 없거나 통합 로그인 화면이 아니면 저장도 넣기도 하지 않는다',async()=>{
 const {embed,made}=fixture();
 await embed.handle('open',{id,tab:0});
 const wc=made[0].webContents;
 wc.getURL=()=>wc.url;
 wc.go(sheetUrl(id,0));
 assert.equal(embed.snapshot().login,undefined);
 // 보관함(keep)을 주지 않은 화면에서는 어느 주소에서도 받지 않는다.
 wc.go('https://accounts.google.com/v3/signin/identifier');wc.go('https://sso.school.example/login');
 assert.equal(embed.snapshot().sso,'sso.school.example');
 assert.equal(embed.snapshot().login,undefined);
 assert.equal((await embed.handle('loginSave',{user:'teacher01',secret:'fixture-pass'})).error,'storage');
 assert.equal((await embed.handle('loginFill')).error,'origin');
 assert.equal((await embed.handle('loginForget')).forgot,true);
});

test('구글폼은 고치기·응답 주소만 열고, 같은 폼이라도 화면이 다르면 새로 연다',async()=>{
 const at='https://docs.google.com/forms/d/';
 assert.equal(docUrl(id,0,'formEdit'),at+id+'/edit');assert.equal(docUrl(id,0,'formView'),at+id+'/viewform');assert.equal(docUrl(id,0,'formLink'),at+'e/'+id+'/viewform');
 assert.equal(docUrl(id,61),sheetUrl(id,61));
 for(const bad of [['short',0,'formEdit'],[id+'/../x',0,'formView'],[id,0,'constructor'],[id,0,''],[id,0,null],[id,0,'edit']])assert.throws(()=>docUrl(...bad));
 const {embed,made,opened}=fixture();
 assert.deepEqual(await embed.handle('open',{id,tab:0,kind:'other'}),{error:'invalid'});assert.equal(made.length,0);
 const s=await embed.handle('open',{id,tab:0,kind:'formEdit'}),wc=made[0].webContents;
 assert.equal(s.kind,'formEdit');
 await embed.handle('open',{id,tab:0,kind:'formEdit'});assert.equal(wc.loads.length,1);
 await embed.handle('open',{id,tab:0,kind:'formView'});assert.deepEqual(wc.loads,[at+id+'/edit',at+id+'/viewform']);
 await embed.handle('external');assert.deepEqual(opened,[at+id+'/viewform']);
 wc.emit('did-navigate-in-page',{},at+id+'/viewform#gid=77',true);assert.equal(embed.snapshot().tab,0);
 const back=await embed.handle('open',{id,tab:61});assert.equal(back.kind,undefined);assert.equal(wc.loads.at(-1),sheetUrl(id,61));
});

test('학교 공유 폴더도 창 안의 구글 화면으로 열고, 폴더에서 열거나 만든 파일은 같은 창에서 잇는다',async()=>{
 const dir='https://drive.google.com/drive/folders/'+id;
 assert.equal(docUrl(id,0,'folder'),dir);
 for(const bad of [['short',0,'folder'],[id+'?x=1',0,'folder'],[id+'/../x',0,'folder'],[id,0,'folderForm']])assert.throws(()=>docUrl(...bad));
 const {embed,made,opened}=fixture();
 const s=await embed.handle('open',{id,tab:0,kind:'folder'}),wc=made[0].webContents;
 assert.equal(s.kind,'folder');assert.deepEqual(wc.loads,[dir]);
 wc.go(dir);
 // 폴더 안의 시트를 누르면 구글이 새 창을 청한다. 바깥 브라우저로 보내지 않고 이 창에서 연다.
 const file='https://docs.google.com/spreadsheets/d/'+id+'/edit';
 assert.deepEqual(wc.popup({url:file}),{action:'deny'});
 assert.deepEqual(wc.loads,[dir,file]);assert.deepEqual(opened,[]);
 // 구글 밖 주소는 지금처럼 기본 브라우저로 보낸다.
 assert.deepEqual(wc.popup({url:'https://example.com/a'}),{action:'deny'});
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(wc.loads,[dir,file]);assert.deepEqual(opened,['https://example.com/a']);
 // ‘브라우저에서 열기’는 지금 보고 있는 구글 화면을 연다.
 wc.go(file);await embed.handle('external');assert.equal(opened.at(-1),file);
 // 시트를 보는 중에는 새 창을 이 창에서 잇지 않는다(전과 같다).
 await embed.handle('open',{id,tab:0});const n=wc.loads.length;wc.go(sheetUrl(id,0));
 assert.deepEqual(wc.popup({url:'https://docs.google.com/document/d/x/edit'}),{action:'deny'});assert.equal(wc.loads.length,n);
});
