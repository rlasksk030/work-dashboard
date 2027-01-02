// 업무 대시보드 — 윈도우 앱 진입점
// 화면은 app/index.html 하나. 자료는 이 PC의 앱 저장소(localStorage)에 저장됩니다.
const { app, BrowserWindow, shell, ipcMain, Menu, safeStorage } = require('electron');
const path = require('node:path');
const setupUpdates = require('./updates.cjs');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

let win = null;
const getMain = () => win;

const { createLogin, privateFile, explain, temporary, messages } = require('./school-login.cjs');
const { schoolSheets } = require('./school-sheets.cjs');
const {schoolTeam}=require('./school-team.cjs');
const { roles } = require('./school-roles.cjs');
function rights(user) {
  const file = path.join(app.getPath('userData'), 'school-roles-' + user.school + '.bin');
  return roles(login.readConfig(), privateFile(file, safeStorage), user);
}
async function schoolAccount(user,signal) {
  const cfg=login.readConfig();
  const sharedAccount=!!cfg.sharedDriveManager&&cfg.sharedDriveManager===user.email?.toLowerCase();
  if(!cfg.server)return { ...user, mode:'school', sharedAccount, role:rights(user).role };
  const file=path.join(app.getPath('userData'),'outbox-'+cfg.server.project+'-'+cfg.server.schoolId+'-'+user.id+'.bin');
  const team=await schoolTeam({cfg,user,signal,store:privateFile(file,safeStorage),
    createClient:require('@supabase/supabase-js').createClient});
  delete user.proof;
  return Object.assign(user,{mode:'school',sharedAccount,team,role:team.role,serverKey:cfg.server.project+'-'+cfg.server.schoolId});
}
const sheetsFor=next=>schoolSheets({
  login, user:next, signal:sheetAbort.signal, refreshFor:10*60*1000, approved:next.team?.approved,
  // 경로는 운영체제 저장 창에서만 정한다. 기존 파일은 덮어쓰지 않는다.
  async saveDownload(name,receive){
    const fs=require('node:fs/promises');
    const safe=path.basename(name).replace(/[\x00-\x1f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/g,'_').slice(0,180).replace(/[. ]+$/,'')||'자료';
    const r=await require('electron').dialog.showSaveDialog(win,{title:'공유 파일 다운로드',defaultPath:path.join(app.getPath('downloads'),safe)});
    if(r.canceled||!r.filePath)return {cancel:true};
    if(account!==next||sheetAbort.signal.aborted)return {error:'account'};
    let file;
    try{
      file=await fs.open(r.filePath,'wx',0o600);
      await receive(chunk=>file.writeFile(chunk));
      await file.close();return {saved:true}
    }catch(err){
      if(file){
        const opened=await file.stat().catch(()=>null);
        await file.close().catch(()=>{});
        const now=await fs.lstat(r.filePath).catch(()=>null);
        if(opened&&now&&now.dev===opened.dev&&now.ino===opened.ino)await fs.unlink(r.filePath).catch(()=>{})
      }
      if(err.code==='EEXIST')return {error:'exists'};
      throw err
    }
  },
  openExternal:url=>shell.openExternal(url),
  active:()=>!!win && !win.isDestroyed() && account.id===next.id && account.expires>Date.now()
});
function forgetApproval(){
  try{login.forget()}catch{try{login.logout()}catch{}}
}
function blocked(user){
  if(account!==user||!win||win.isDestroyed())return;
  forgetApproval();
  draft=null;
  createWindow({mode:'gate',retry:false,message:'학교 사용 승인을 다시 확인해 주세요.'});
}
ipcMain.handle('school:team',async(e,op,input)=>{
  const who=account;
  if(!canUse(e)||!who.team)return {error:'disabled'};
  try{
    const out=await who.team.dispatch(op,input);
    if(!senderOK(e)||who!==account)return {error:'disabled'};
    if(out.data)who.role=out.data.role;
    return out;
  }catch(err){
    if(err.message==='denied'&&!who.locking){
      if(who.expires<=Date.now())expire(who);else blocked(who);
    }
    return {error:['storage','pending','input','limit','denied'].includes(err.message)?err.message:'retry'};
  }
});
const {neisService,notifier,morningNotifier,schoolFinder}=require('./school-extras.cjs');
let neis, findSchool, desktopAlert;
if(process.platform==='win32')app.setAppUserModelId('kr.school.workdashboard');
// 알림을 누르면 창을 앞으로 가져오고 to가 가리키는 곳(종 모양 목록 또는 오늘 화면)을 연다.
const showAlert=to=>options=>{
  const {Notification}=require('electron');
  if(process.platform!=='win32'||!Notification.isSupported())return false;
  const owner=win;
  desktopAlert=new Notification(options);
  desktopAlert.on('click',()=>{
    if(owner!==win||owner.isDestroyed())return;
    if(owner.isMinimized())owner.restore();
    owner.show();owner.focus();owner.webContents.send(to);
  });
  desktopAlert.show();return true;
};
const notify=notifier({show:showAlert('school:bell')}),morning=morningNotifier({show:showAlert('school:today')});
ipcMain.handle('school:morning',(e,input)=>canUse(e)&&morning(input));
ipcMain.handle('school:notify',(e,count)=>canUse(e)&&notify(count));
// 학교 설정을 준비하는 화면에서 학교 이름으로 나이스 코드를 찾습니다. 로그인 전 준비 단계와 관리자만 씁니다.
ipcMain.handle('school:find-school',async(e,input)=>{
  if(!canUse(e)||!findSchool||(account.mode==='school'&&account.role!=='admin'))return {error:'denied'};
  const result=await findSchool({name:input?.name,office:input?.office});
  return senderOK(e)?result:{error:'denied'};
});
ipcMain.handle('school:neis',async(e,refresh)=>{
  if(!canUse(e)||account.mode!=='school')return {enabled:false};
  const result=await neis(refresh===true);
  return senderOK(e)?result:{enabled:false};
});
const home = require('node:url').pathToFileURL(path.join(__dirname, 'index.html')).href;
// 창 안의 구글 시트. 구글 로그인은 대시보드와 따로, 계정별 저장 공간에만 남깁니다.
const sheetSpace=who=>who?.mode==='school'&&typeof who.partition==='string'&&who.partition.startsWith('persist:school-')?
  'persist:school-sheets-'+who.partition.slice('persist:school-'.length):who?.mode==='local'?'persist:local-sheets':'';
// 통합 로그인 화면에 넣을 아이디·비밀번호(나나 요청 2026-12-24). 계정별 파일에 이 PC의 OS 암호화로만 저장하고,
// 화면(대시보드 쪽)으로는 돌려주지 않습니다. 백업·AI·학교 서버에는 들어가지 않습니다.
const ssoKeep=who=>{
  const space=sheetSpace(who);
  if(!space)return null;
  const tag=require('node:crypto').createHash('sha256').update(space).digest('hex').slice(0,24);
  return privateFile(path.join(app.getPath('userData'),'sso-login-'+tag+'.bin'),safeStorage);
};
const sheetEmbed=require('./sheet-workspace.cjs').embedSheets({
  View:require('electron').WebContentsView,window:()=>win,partition:()=>sheetSpace(account),keep:()=>ssoKeep(account),
  openExternal:url=>shell.openExternal(url),
  notify:state=>{if(win&&!win.isDestroyed())win.webContents.send('sheet:embed-state',state)}
});
ipcMain.handle('sheet:embed',async(e,op,input)=>{
  if(!canUse(e)||typeof op!=='string')return {error:'account'};
  try{return await sheetEmbed.handle(op,input&&typeof input==='object'?input:{})}catch{return {error:'failed'}}
});
let login, staffEntry, account, attempt, renewal, sheetSession, sheetAbort;
function senderOK(e) {
  return win && !win.isDestroyed() && e.sender === win.webContents &&
    e.senderFrame === win.webContents.mainFrame && e.senderFrame.url.split('#')[0] === home;
}
// PC가 잠들었다 깬 직후처럼 확인 시간만 지난 것은 로그인이 풀린 것이 아니다. due와 같은 기준(hold, 마지막 확인 뒤 30일)으로 잇는다.
// 원래 앱 창에서 직접 입력을 시작할 때만 편집기로 키보드 초점을 돌린다.
let focusReset=0;
ipcMain.on('dash:input-focus',(e,stuck)=>{
  if(!senderOK(e)||!win.isFocused()||!win.isEnabled()||win.isMinimized())return;
  // stuck: 창은 앞에 있고 눌리는데 화면이 키보드를 받지 못한다고 화면이 알려 왔다(Windows에서 확인 창·외부 브라우저를 다녀온 뒤).
  // 초점만 다시 주는 것으로는 풀리지 않아, 창을 한 번 놓았다가 다시 잡는다. 잇달아 되풀이하지 않는다.
  if(stuck===true){
    // 보이는 안쪽 구글 창이 키보드를 쥐고 있을 때는 건드리지 않는다.
    let held=false;
    try{held=win.contentView.children.some(v=>v.getVisible?.()!==false&&v.webContents?.isFocused())}catch{}
    if(held||process.platform!=='win32'||Date.now()-focusReset<1500)return;
    focusReset=Date.now();
    try{win.blur();win.focus()}catch{}
  }
  try{win.webContents.focus()}catch{}
});
const canUse = e => senderOK(e) && (account.mode==='local' ||
  account.mode==='school' && !account.locking && (account.expires>Date.now() || hold(account)));
let expiresTimer, draft;
const draftScope=user=>[user.partition,user.role,user.school,user.clientId,user.id,user.serverKey].join('|');
function validDraft(user){
  return draft&&draft.until>Date.now()&&draft.owner===draftScope(user);
}
// 만료 시 작성 중이던 입력칸만 10분간 메모리에 둡니다. 명단·인증·잠금 정보는 받지 않습니다.
ipcMain.on('school:draft',(e,fields)=>{
  if(!senderOK(e)||!account.takeDraft||account.mode!=='school')return;
  const values={};
  for(const key of ['memoin','nt','ntm','nc','nk','day','drop','space','title','place','target','date','kind','cal','manual','forms','view']){
    const val=fields?.[key];
    if(typeof val==='string'&&val.length<=60000)values[key]=val;
  }
  if(values.forms||values.nt||values.memoin||values.drop||values.title||values.place||values.target){
    const saved=draft={owner:draftScope(account),values,until:Date.now()+600000};
    setTimeout(()=>{if(draft===saved)draft=null},600000).unref();
  }
  account.takeDraft();
});
ipcMain.handle('school:resume',e=>{
  if(!canUse(e)||account.mode!=='school'||!validDraft(account))return null;
  const values=draft.values;draft=null;return values;
});
ipcMain.handle('school:local-agenda',e=>{
  if(!senderOK(e)||attempt)return false;
  if(account.mode==='offline'){createWindow({mode:'gate',retry:true});return true}
  if(account.mode!=='gate'||!account.offerOffline)return false;
  try{
    const next=login.offline(graceFor());
    if(next){createWindow(next);return true}
  }catch{}
  return false;
});
// 바로가기는 Windows 캡처 도구만 연다. 경로·명령을 화면에서 받거나 클립보드를 읽지 않는다.
ipcMain.handle('dash:snip',async e=>{
  if(process.platform!=='win32'||!canUse(e)||!win?.isFocused())return false;
  try{
    const root=process.env.SystemRoot;
    if(root&&path.isAbsolute(root)){
      const tool=path.join(root,'System32','SnippingTool.exe');
      if(require('node:fs').existsSync(tool))return (await shell.openPath(tool))==='';
    }
    await shell.openExternal('ms-screenclip://capture/image?rectangle&user-agent=WorkDashboard&api-version=1.2');
    return true;
  }catch{return false}
});
ipcMain.handle('dash:read-capture',async(e,pixels,width,height,latin)=>{
  if(!canUse(e))return '';
  const owner=account;
  const text=await require('./read-capture.cjs').readCapture(pixels,width,height,latin===true);
  return canUse(e)&&account===owner?text:'';
});
// 쪽지 캡처에서 읽은 주소와 그 주소가 적힌 그림의 자리. 화면이 원본을 잘라 보여 주며 확인받는다.
const noteUrlBoxes=(urls,width,height)=>(Array.isArray(urls)?urls:[]).slice(0,8).map(u=>{
  const b=u?.box,ok=b&&[b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.w>0&&b.h>0&&b.x<width&&b.y<height;
  return {url:String(u?.url||'').slice(0,600),box:ok?{x:b.x,y:b.y,w:b.w,h:b.h}:null,missed:u?.missed===true,rows:Math.max(1,Math.min(9,Number(u?.rows)||1)),next:String(u?.next||'').slice(0,200)};
});
// 쪽지 캡처: 인쇄 글자는 지금까지처럼, 손으로 쓴 쪽지는 손글씨 인식기로 이 PC에서만 읽습니다. 밖으로 보내지 않습니다.
ipcMain.handle('dash:read-note',async(e,pixels,width,height)=>{
  if(!canUse(e))return null;
  const owner=account;
  const note=await require('./read-capture.cjs').readNote(pixels,width,height);
  return canUse(e)&&account===owner?{text:String(note.text||''),hand:note.hand===true,check:note.check===true,busy:note.busy===true,urls:noteUrlBoxes(note.urls,width,height)}:null;
});
// 품의 화면이나 예산 명세서 캡처: 이 PC에서만 읽어 건명·사업·금액·날짜를 뽑아 돌려줍니다.
// 표가 든 캡처(업무배정표, 비상연락망, 계정 안내)를 이 PC에서 읽어 줄과 칸으로 돌려줍니다. 밖으로 보내지 않습니다.
ipcMain.handle('dash:read-table',async(e,pixels,width,height)=>{
  if(!canUse(e))return null;
  const owner=account;
  const table=await require('./read-capture.cjs').readGrid(pixels,width,height);
  if(!table||!canUse(e)||account!==owner)return null;
  return table.slice(0,400).map(row=>row.slice(0,30).map(cell=>String(cell).slice(0,600)));
});
// PDF에 든 표(업무배정표, 연락망, 계정 안내, 계획서)를 이 PC에서 읽어 줄과 칸으로 돌려줍니다. 밖으로 보내지 않습니다.
// PDF는 화면에 붙이지 않는 격리된 창에서만 엽니다(app/pdf-table.cjs).
ipcMain.handle('dash:read-pdf',async(e,bytes)=>{
  if(!canUse(e)||!(bytes instanceof Uint8Array)||bytes.length>10*1024*1024)return null;
  const owner=account;
  // 일부만 읽었으면(쪽이 많거나 스캔한 쪽이 많은 PDF) 그 사실(cut)도 함께 알려, 화면이 저절로 등록하지 않고 확인을 받게 한다.
  const got=await require('./pdf-table.cjs').readPdfInfo(bytes,{View:require('electron').WebContentsView,ocr:require('./read-capture.cjs').readGrid});
  return got&&canUse(e)&&account===owner?got:null;
});
// 로그인 전이나 학교 설정을 바꾸기 전에 이 PC에 넣어 둔 자료를 읽어 온다. 읽기만 하고, 같은 사람의 공간만 연다.
let carry;
// again: 첫 번째에 시간이 모자랐으면(PC가 바쁠 때) 두 번째는 더 오래 기다린다. 못 읽으면 오류로 끝내 ‘자료 없음’과 구별한다.
function readSpace(partition,again){
  const {WebContentsView}=require('electron');
  const view=new WebContentsView({webPreferences:{...(partition?{partition}:{}),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const page=view.webContents;
  const limit=require('./carry.cjs').LIMIT;
  // 저장소를 읽다가 난 오류는 ‘자료 없음’으로 바꾸지 않고 그대로 내보내, 한 번 더 열어 보게 한다. 너무 큰 자료는 크다고 알린다.
  const read=`(()=>{const g=k=>{const v=localStorage.getItem(k);return typeof v!=='string'?null:v.length<=${limit}?v:{big:1}};`+
    `return {space:g('work-dash-space-v1'),live:g('work-dash-live-v1'),base:g('work-dash-v2')}})()`;
  page.setWindowOpenHandler(()=>({action:'deny'}));
  return Promise.race([
    page.loadFile(path.join(__dirname,'blank.html')).then(()=>page.executeJavaScript(read)),
    new Promise((_,no)=>setTimeout(no,again?20000:8000,Error('timeout')).unref())
  ]).finally(()=>{try{page.close()}catch{}})
    // 프로그램이 꺼지는 중이어도 여기서 실패한다. 그 자리에서 다음 창을 만들면 비정상으로 끝나므로 한 박자 쉬고 알린다.
    // 꺼지는 중이면 이 기다림이 끝나기 전에 프로그램이 끝나 새 창을 만들지 않는다.
    .catch(async e=>{await new Promise(r=>setTimeout(r,700));throw e});
}
ipcMain.handle('dash:carry',async e=>{
  if(!canUse(e)||account.mode!=='school'||!carry)return [];
  const owner=account;
  const found=await carry.find(owner).catch(()=>[{from:'local',sets:[],failed:true}]);
  return canUse(e)&&account===owner?found:[];
});
const oz=require('./oz-viewer.cjs');
const inBudget=e=>canUse(e)&&e.senderFrame.url===home+'#data-budget';
ipcMain.handle('dash:open-oz',async(e,p)=>{
 if(process.platform!=='win32'||!inBudget(e)||!win.isFocused())return 'cancel';
 const who=account;
 return oz.openReport(p,{
  allowed:()=>who===account&&inBudget(e),
  confirm:async file=>(await require('electron').dialog.showMessageBox(win,{
   type:'question',title:'OZ 품의서 열기',message:file,
   detail:'이 파일을 Windows에 연결된 뷰어에서 열까요? 품의일자와 예산내역이 보이게 한 뒤 대시보드로 돌아와 ‘열린 OZ 창 읽기’를 누르세요.',
   buttons:['취소','뷰어에서 열기'],defaultId:1,cancelId:0
  })).response===1,
  launch:file=>shell.openPath(file)
 })
});
function bindOZ(current){
 if(process.platform!=='win32')return;
 const wc=current.webContents;
 wc.session.setDisplayMediaRequestHandler(async(req,done)=>{
  const who=account;
  let source=null;
  try{
   if(win===current&&current.isFocused()){
    source=await oz.chooseWindow(req,{
     allowed:()=>win===current&&who===account&&inBudget({sender:wc,senderFrame:req.frame}),
     sources:()=>require('electron').desktopCapturer.getSources({types:['window'],thumbnailSize:{width:0,height:0},fetchWindowIcons:false}),
     choose:async names=>(await require('electron').dialog.showMessageBox(current,{
      type:'question',title:'열린 OZ 창 읽기',message:'어느 품의서 화면을 한 번 읽을까요?',
      detail:'선택한 창에서 현재 보이는 한 장만 이 PC에서 읽어요. 파일명과 창을 확인하세요. 구분하기 어렵거나 비공개 내용이 있으면 취소하세요.',
      buttons:['취소',...names.map((s,i)=>(i+1)+'. '+s.replace(/&/g,'&&'))],cancelId:0,defaultId:0
     })).response-1
    });
   }
  }catch{}
  try{done(source?{video:source}:{})}catch{} // 대기 중 창이 닫힌 경우
 },{useSystemPicker:false})
}

ipcMain.handle('dash:read-budget',async(e,pixels,width,height,work)=>{
  if(!canUse(e))return null;
  const owner=account;
  const out=await require('./budget-capture.cjs').readBudget(pixels,width,height,require('./read-capture.cjs'),work===true);
  return canUse(e)&&account===owner?out:null;
});
const keptSetup=()=>{try{return login.setup.current().source==='app'}catch{return false}};
ipcMain.on('school:state', e => {
  e.returnValue = senderOK(e) ? {
    mode:account.mode, role:account.role, email:account.email, sharedAccount:!!account.sharedAccount, message:account.message,
    readUntil:account.mode==='offline'?account.expires:undefined,
    // 백업이 어느 학교에서 만들어졌는지 견줄 짧은 값. 학교 이름이나 식별자 자체는 화면과 백업에 넣지 않습니다.
    place:typeof account.school==='string'&&account.school?require('node:crypto').createHash('sha256').update('backup-place|'+account.school).digest('hex').slice(0,8):undefined,
    chooseAccount:account.mode==='gate'&&account.chooseAccount===true, retry:account.retry, team:!!account.team, kept:account.mode==='gate'&&keptSetup(), resume:account.mode==='school'&&!!validDraft(account), windows:process.platform==='win32'
  } : { mode:'gate' };
});
ipcMain.handle('school:desktop-settings',async e=>{
  if(!senderOK(e)||account.mode!=='gate'||attempt)return {};
  const request=attempt=new AbortController();
  const valid=()=>!request.signal.aborted&&senderOK(e)&&account.mode==='gate'&&attempt===request;
  try{
    const {dialog}=require('electron');
    const choice=await dialog.showOpenDialog(win,{title:'Google 데스크톱 앱 설정 파일 선택',defaultPath:app.getPath('downloads'),
      properties:['openFile','dontAddToRecent'],filters:[{name:'데스크톱 앱 설정',extensions:['json']}]});
    if(!valid()||choice.canceled||choice.filePaths.length!==1)return {};
    const apply=login.prepareDesktop(choice.filePaths[0]);
    const ok=await dialog.showMessageBox(win,{type:'question',buttons:['취소','이 PC에 적용'],cancelId:0,defaultId:0,
      message:'선택한 파일로 이 PC의 앱 인증 설정을 바꿀까요?',
      detail:'담당자가 준비한 Google 데스크톱 앱 파일만 사용하세요. 현재 사용자 보호 저장소의 기존 등록값을 교체해요. 학교 로그인 명단은 유지해요.'});
    if(!valid()||ok.response!==1)return {};
    apply();
    return {ok:true};
  }catch(err){
    return {message:explain(err)};
  }finally{if(attempt===request)attempt=null}
});
ipcMain.handle('school:login', async (e, restore) => {
  if (!senderOK(e) || account.mode !== 'gate' || attempt) return {};
  account.offerOffline=false;
  const request = attempt = new AbortController();
  let fallback='internal';
  try {
    const user = await login.signIn(restore === true, request.signal);
    if (user && !request.signal.aborted && senderOK(e)) {
      if (user.proof) fallback='school';
      const next=await schoolAccount(user,request.signal);
      fallback='internal';
      if(request.signal.aborted||!senderOK(e)){next.team?.close();return {}}
      try{login.remember(next)}catch(e){next.team?.close();throw e}
      login.setup.markUsed();
      if(!validDraft(next))draft=null;
      createWindow(next);
    }
    return {};
  } catch (error) {
    if(request.signal.aborted||!senderOK(e))return {};
    const retryable=temporary(error);
    if(!retryable&&restore)forgetApproval();
    if(restore&&retryable){
      try{account.offerOffline=!!login.offline(graceFor())}catch{}
    }
    const hint=restore&&retryable&&!account.offerOffline?' 저장된 일정은 이 PC에서 로그인을 확인한 뒤 30일 안에만 볼 수 있어요. 인터넷 연결을 확인해 주세요.':'';
    return {message:explain(error,fallback)+hint,retryable:!!restore&&retryable,offline:!!account.offerOffline};
  }
  finally { if (attempt === request) attempt = null; }
});
ipcMain.on('school:cancel', e => {
  if (senderOK(e) && account.mode === 'gate') attempt?.abort();
});
ipcMain.handle('school:logout', (e, wipe, chooseAccount) => {
  if (!canUse(e) || account.mode !== 'school') return false;
  attempt?.abort();
  // 창 안 구글 화면의 로그인은 로그아웃해도 이 PC에 남깁니다(나나 결정 2026-12-24: 한 번 로그인하면 풀리지 않게).
  // 저장 공간이 계정마다 따로라, 같은 계정으로 대시보드에 다시 로그인해야만 그 로그인을 다시 씁니다.
  // ‘이 PC의 내 업무 자료 지우기’로 나갈 때만 함께 지웁니다.
  // (학교 공용 계정의 파일 연결은 따로 보관하며 로그아웃해도 남습니다.)
  const space=sheetSpace(account),kept=wipe===true?ssoKeep(account):null;
  try { login.logout();draft=null; } catch { return false; }
  sheetEmbed.close();
  // 자료를 지우며 나갈 때는 저장해 둔 통합 로그인 아이디도 지웁니다.
  try { kept?.clear(); } catch {}
  if(space){
    const kept=require('electron').session.fromPartition(space);
    if(wipe===true)kept.clearStorageData().catch(()=>{});
    else kept.cookies.flushStore().catch(()=>{});
  }
  createWindow({mode:'gate', retry:false,chooseAccount:chooseAccount===true&&wipe!==true});
  return true;
});
// 잠금 정보와 학교 기본 자료는 같은 보관함 묶음을 씁니다. 관리자가 함께 보기로 두면 학교 공유 폴더를 거쳐 다른 PC와 맞춥니다.
function schoolSafe(){
  const kept=name=>privateFile(path.join(app.getPath('userData'),name+'.bin'),safeStorage);
  const base='school-docs-'+account.school;
  return require('./school-safe.cjs').together({user:account,school:account.school,remote:sheetSession?.safe,
    stores:{locks:kept('school-locks-'+account.school),state:kept('school-safe-'+account.school),
      index:kept(base),file:(slot,gen)=>kept(base+'-'+slot+'-'+gen)}});
}
// 화면에 까닭을 알려 줄 수 있는 것만 이름으로 돌려줍니다.
const SAFE_CODES=['size','kind','name','network','connect','changed','duplicate','permission','folder','pickFolder','outsider','manager','staffRole','noAdd','disabled','account','missing','unverified','fileSize','rejected','safePick','picker','busy'];
let safeLinking=false;
ipcMain.handle('school:lock', async (e, op, input) => {
  try {
    if (!canUse(e) || account.mode !== 'school' || account.expires <= Date.now()) throw Error();
    const who=account;
    const current=who.team?await who.team.verify():rights(who).role;
    if (who!==account||!senderOK(e)||current!==who.role) throw Error();
    return await schoolSafe().use('lock', String(op), input&&typeof input==='object'?input:{});
  } catch (err) { return { ...(SAFE_CODES.includes(err?.code)?{code:err.code}:{}), error:'잠금 정보 또는 열람 기록을 안전하게 저장할 수 없어요. 다시 시도해 주세요.' }; }
});

// 학교 기본 자료: 잠금 정보와 같은 조건으로만 열고, 파일마다 따로 암호화해 둡니다.
ipcMain.handle('school:docs', async (e, op, input) => {
  try {
    if (!canUse(e) || account.mode !== 'school' || account.expires <= Date.now()) throw Error();
    const who=account;
    const current=who.team?await who.team.verify():rights(who).role;
    if (who!==account||!senderOK(e)||current!==who.role) throw Error();
    const safe=schoolSafe();
    if(op==='together')return safe.state();
    if(op==='sync')return {changed:await safe.sync(),...safe.state()};
    if(op==='share'||op==='unshare'){
      if(input?.confirmed!==true)throw Error();
      await (op==='share'?safe.share():safe.stop());
      return safe.state();
    }
    if(op==='link'){
      // 구글 선택 창은 한 번에 하나만 엽니다.
      if(input?.confirmed!==true)throw Error();
      if(safeLinking)return {error:'busy'};
      safeLinking=true;
      try{await safe.link()}finally{safeLinking=false}
      if(who!==account||!senderOK(e))throw Error();
      return {changed:await safe.sync(),...safe.state()};
    }
    if(op==='seen')return {rows:await safe.seen()};
    return await safe.use('docs', String(op), input&&typeof input==='object'?input:{});
  } catch (err) { return { error:SAFE_CODES.includes(err?.message)?err.message:'failed' }; }
});

ipcMain.handle('school:sheets', async (e,op,input) => {
  if(!canUse(e) || account.mode!=='school' || !sheetSession)
    return {error:'account'};
  const who=account;
  if(who.team){
    try{if(await who.team.verify()!==who.role)return {error:'account'};await who.team.refreshPeople()}
    catch(err){
      // 학교 명단이 거절한 것과 학교 서버에 잠깐 닿지 못한 것을 나눈다. 뒤의 것은 아무 일도 하지 않되 연결은 그대로 둔다.
      if(err?.message!=='offline'||!senderOK(e)||account!==who)return {error:'account'};
      if(op!=='status')return {error:'network'};
      const now=await sheetSession('status');
      return now.error?now:{...now,connected:false,waiting:true};
    }
    if(!senderOK(e)||account!==who)return {error:'account'};
  }else{
    try{if(rights(who).role!==who.role)return {error:'account'}}catch{return {error:'account'}}
  }
  return sheetSession(op,input);
});
// 내 자료 맞추기: 내 할 일·내 일정·메모를 로그인한 본인 계정의 드라이브에 두고 여러 PC에서 맞춘다.
// 무엇이 언제 바뀌었는지 적는 장부는 화면이 자료 옆에 보관하고, 본체는 구글 연결만 보관한다. 켜고 끄는 것은 PC마다 본인이 정한다.
let ownKey=null,ownAbort=null;
// 이 PC를 가리키는 짧은 글자. PC마다 자기 파일에만 쓰기 위한 것으로, 이 PC에만 보관한다.
// 프로그램 폴더를 통째로 다른 PC에 옮겨 와도 같은 글자를 함께 쓰지 않게 컴퓨터 이름의 짧은 값을 곁에 적어 견준다.
function ownPc(){
  const fs=require('node:fs'),file=path.join(app.getPath('userData'),'own-pc.json');
  const host=require('node:crypto').createHash('sha256').update(require('node:os').hostname()).digest('hex').slice(0,16);
  try{const v=JSON.parse(fs.readFileSync(file,'utf8'));if(v?.host===host&&/^[A-Za-z0-9]{10}$/.test(v.id))return v.id}catch{}
  const id=require('./own-merge.cjs').newPc();
  // 적어 둘 수 없으면 화면의 장부에 적힌 글자를 쓴다.
  try{const next=file+'.next';fs.writeFileSync(next,JSON.stringify({id,host}));fs.renameSync(next,file);return id}catch{return undefined}
}
ipcMain.handle('own:sync',async(e,op,input)=>{
  const who=account;
  if(!canUse(e)||who?.mode!=='school'||!login)return {error:'account'};
  const same=()=>senderOK(e)&&account===who;
  const told=err=>{
    const text=explain(err);
    return {error:[messages.cancel,messages.timeout].includes(text)?'cancel':temporary(err)?'network':
      text===messages.grant?'connect':text===messages.denied?'denied':'failed',text};
  };
  try{
    if(op==='state')return {kept:login.ownKept(who)};
    if(op==='cancel'){ownAbort?.abort();return {}}
    if(op==='off'){ownAbort?.abort();ownKey=null;login.ownForget();return {}}
    const stop=ownAbort=new AbortController(),signal=AbortSignal.any([stop.signal,sheetAbort.signal]);
    if(op==='connect'){
      let got;
      try{got=await login.ownToken(who,true,signal)}catch(err){return same()?told(err):{error:'account'}}
      if(!same())return {error:'account'};
      ownKey={...got,who};
      return {kept:true};
    }
    if(op!=='sync'||!input||typeof input!=='object'||JSON.stringify(input).length>24*1024*1024)return {error:'failed'};
    const {run}=require('./own-sync.cjs');
    for(let turn=0;turn<2;turn++){
      if(!(ownKey?.who===who&&ownKey.until>Date.now()+30000)){
        let got;
        try{got=await login.ownToken(who,false,signal)}catch(err){return same()?told(err):{error:'account'}}
        if(!same())return {error:'account'};
        if(!got)return {error:'connect'};
        ownKey={...got,who};
      }
      const out=await run({key:ownKey.key,signal,items:input.items,led:input.led,held:input.held,pc:ownPc(),
        file:typeof input.file==='string'?input.file:undefined,mode:input.mode});
      if(!same())return {error:'account'};
      // 구글이 열쇠를 받지 않으면 한 번만 새로 받아 다시 해 본다.
      if(out.error==='auth'&&turn===0){ownKey=null;continue}
      return out.error==='auth'?{error:'connect'}:out;
    }
  }catch{return {error:'failed'}}
});
ipcMain.handle('school:setup-fields',async e=>{
  try{
    const user=account;
    if(!canUse(e)||user.mode!=='school'||user.role!=='admin'||!(user.expires>Date.now()))return null;
    const role=user.team?await user.team.verify():rights(user).role;
    if(role!=='admin'||!canUse(e)||account!==user||user.role!=='admin'||!(user.expires>Date.now()))return null;
    return login.setupFields(user);
  }catch{return null}
});
// 학교 설정을 프로그램 안에 보관하고 바꿉니다. 학교 설정은 로그인한 관리자만 읽고 고칠 수 있습니다.
// 적다 만 칸도 이 Windows 사용자만 풀 수 있게 따로 보관해, 다시 켜거나 업데이트해도 남습니다.
const SETUP_IDS=['sfName','sfId','sfDomain','sfClient','sfAdmin','sfStaff','sfFolder','sfDriveManager','sfUrl','sfSchool','sfPublic','sfOffice','sfCode'];
const setupDraft=()=>privateFile(path.join(app.getPath('userData'),'school-setup-draft.bin'),safeStorage);
// 저장 뒤 등록 결과를 받기 전에 앱이 닫혀도 다음 저장에서 다시 시도한다.
// 아직 확인받지 못한 변경만 OS 보호 저장소에 보관한다. 인증 증명은 보관하지 않는다.
function rosterTeachers(doc){
  return doc.members.filter(m=>m.role==='teacher'&&!m.email.includes('*')).map(m=>m.email.toLowerCase());
}
function connectionFields(d){
  return JSON.stringify([d.name,d.members.find(m=>m.role==='admin')?.email,d.sheets?.enabled,d.sheets?.sharedFolderId,
    d.sheets?.sharedDriveManager,d.neis?.office,d.neis?.code]);
}
function rosterChange(owner,before,next,last){
  const previous=last?.stamp===rosterStamp(owner,before)?last:null;
  const edits=rosterEdits(before,rosterTeachers(next),previous).filter(x=>x.mail!==next.members.find(m=>m.role==='admin').email.toLowerCase());
  return {stamp:rosterStamp(owner,next),edits,settings:!!previous?.settings||connectionFields(before)!==connectionFields(next)};
}
function rosterEdits(before,addresses,last){
  const old=new Set(rosterTeachers(before));
  const next=new Set(addresses),changes=new Map((last?.edits||[]).map(edit=>[edit.mail,edit]));
  for(const mail of new Set([...old,...next])){
    if(old.has(mail)===next.has(mail))continue;
    changes.set(mail,{id:require('node:crypto').randomUUID(),mail,adding:next.has(mail)});
  }
  return [...changes.values()];
}
const rosterPending=()=>privateFile(path.join(app.getPath('userData'),'school-roster-pending.bin'),safeStorage);
// 이 PC에서 학교 로그인 연결을 마지막으로 확인받은 명단의 표식. 설치 마법사에서 넣은 명단처럼
// 한 번도 연결하지 않은 명단이 있으면 관리자에게 알려 주는 데만 쓴다. 주소는 담지 않는다.
// 학교 서버의 추가 설정(할 일 진행 상황 제한)을 이 PC에서 맞춘 적이 있는지. 서버에 물어볼 길이 없어 맞춘 서버를 적어 둔다.
const serverExtras=()=>privateFile(path.join(app.getPath('userData'),'school-server-extras.bin'),safeStorage);
const rosterLinked=()=>privateFile(path.join(app.getPath('userData'),'school-roster-linked.bin'),safeStorage);
function rosterStamp(owner,doc){
  return require('node:crypto').createHash('sha256').update(JSON.stringify([owner,doc.schoolId,doc.server?.project,doc.server?.schoolId,
    doc.clientId,doc.members.map(m=>m.role+':'+m.email.toLowerCase()).sort()])).digest('hex');
}
async function setupActor(e){
  const user=account;
  if(!canUse(e))return null;
  if(user.mode!=='school'||user.role!=='admin'||!(user.expires>Date.now()))return null;
  const role=user.team?await user.team.verify():rights(user).role;
  if(role!=='admin'||!canUse(e)||account!==user||user.role!=='admin'||!(user.expires>Date.now()))return null;
  return {user,owner:user.id};
}
ipcMain.handle('school:setup',async(e,op,input)=>{
  try{
    if(op==='login'){
      // 로그인 없이 쓰던 화면에서 학교 로그인 화면으로 갑니다.
      if(!canUse(e)||attempt||account.mode!=='local')return {error:'denied'};
      if(!login.readConfig()){
        const request=attempt=new AbortController();
        const active=()=>attempt===request&&account.mode==='local'&&canUse(e)&&!login.readConfig();
        try{
          await staffEntry.join({signal:request.signal,active,lookup:require('./school-lookup.cjs').find,open:url=>shell.openExternal(url),
            confirm:async(name,project,admin,changed)=>{
              const result=await require('electron').dialog.showMessageBox(win,{type:'question',buttons:[changed?'확인하고 계속':'본인 AIEP로 로그인','취소'],cancelId:1,defaultId:changed?1:0,
                message:changed?'학교 관리자가 바뀌었어요. 계속할까요?':name+'에 로그인할까요?',detail:changed?name+' · 새 관리자 '+admin+'의 소속을 확인해 주세요.':admin?'등록한 관리자 '+admin+'\n본인 학교와 관리자가 맞으면 같은 AIEP 계정으로 계속하세요. 로그인은 이 PC에 유지됩니다.':'학교 서버 '+project+'.supabase.co\n학교가 맞을 때만 진행하세요. 미등록 계정은 관리자에게 이메일과 함께 승인 요청을 보내요. 로그인은 이 PC에 유지됩니다.'});
              return result.response===0
            }});
        }catch(err){
          return {error:['cancel','pending','missing','waiting','account','blocked','changed','unlisted','multiple','directory','busy','timeout'].includes(err.message)?err.message:'failed'};
        }finally{if(attempt===request)attempt=null}
      }
      setImmediate(()=>{if(account.mode==='local'&&canUse(e))createWindow({mode:'gate',retry:true})});
      return {ok:true};
    }
    let actor;
    try{actor=await setupActor(e)}catch(err){
      if(err.message==='offline'||err.message==='denied')return {error:err.message};
      throw err;
    }
    if(!actor)return {error:'denied'};
    const {user,owner}=actor,store=login.setup;
    if(op==='fields'){
      const now=store.current();
      let draft=null;
      try{const saved=setupDraft().read();if(saved?.owner===owner)draft=saved.values}catch{}
      let pending=false,excluded=0,unlinked=0;
      try{
        const state=user.team&&now.doc&&rosterPending().read();
        if(state&&state.stamp===rosterStamp(owner,now.doc)){excluded=state.excluded||0;pending=!excluded}
      }catch{}
      try{
        if(user.team&&user.role==='admin'&&now.doc?.server&&rosterLinked().read()?.stamp!==rosterStamp(owner,now.doc))unlinked=rosterTeachers(now.doc).length;
      }catch{}
      return {pending,excluded,unlinked,fields:now.doc?login.setupFields(user):null,source:now.source,used:now.source==='file'||now.used===true||!!user,
        previous:!!store.previous(),draft};
    }
    if(op==='draft'){
      const file=setupDraft();
      if(input===null){try{if(file.read()?.owner===owner)file.clear()}catch{}return {ok:true}}
      const values={};
      for(const id of SETUP_IDS){const v=input?.[id];if(typeof v==='string'&&v.length<=60000)values[id]=v}
      for(const id of ['sfSheets','sfServer'])if(typeof input?.[id]==='boolean')values[id]=input[id];
      file.write({owner,values,at:Date.now()});
      return {ok:true};
    }
    // 학교 연결 점검: 교직원 승인함이 있는지 묻고(admission), 없으면 관리자 설정에서 바로 만든다(admissionInstall).
    // 승인함은 있는데 할 일 진행 상황 설정이 없는 앞선 서버는 그것만 따로 맞춘다(serverExtras).
    if(op==='admission'||op==='admissionInstall'||op==='serverExtras'){
      if(!user?.team||user.role!=='admin')return {error:'denied'};
      const project=()=>login.readConfig()?.server?.project;
      const extras=()=>{try{const p=project();return !!p&&serverExtras().read()?.project===p}catch{return false}};
      const state=async()=>{try{return {...await user.team.admission(),extras:extras()}}catch(err){return {error:['offline','denied'].includes(err.message)?err.message:'setup'}}};
      if(op==='admission')return state();
      const only=op==='serverExtras'?'progress':undefined;
      if(attempt)return {error:'busy'};
      const request=attempt=new AbortController();
      const current=()=>attempt===request&&!request.signal.aborted&&canUse(e)&&account===user&&user.role==='admin'&&user.expires>Date.now();
      try{
        const cfg=login.readConfig();
        if(!cfg?.server)return {error:'setup'};
        const confirm=await require('electron').dialog.showMessageBox(win,{type:'question',buttons:[only?'학교 서버 맞추기':'승인함 만들기','취소'],cancelId:1,defaultId:1,
          message:only?cfg.school+' 학교 서버에 할 일 진행 상황 설정을 넣을까요?':cfg.school+' 학교 서버에 교직원 승인함을 추가할까요?',
          detail:'브라우저가 열리면 학교 서버(Supabase)를 만든 주인 계정으로 로그인하고 이 학교 조직을 고르세요. 최초 한 번만 필요해요.\n기존 자료와 명단은 바뀌지 않습니다.'+(only?'\n선생님들 PC의 대시보드를 먼저 새 버전으로 업데이트해 주세요. 옛 버전에서는 진행 상황이 보이지 않게 돼요.':'')});
        if(confirm.response!==0||!current())return {cancel:true};
        const uid=await user.team.adminId();
        if(!current())return {cancel:true};
        // seen: 만든 승인함이 대시보드가 쓰는 길로 실제로 보이는가(서버가 새 함수를 알아채는 데 몇 초 걸릴 수 있다).
        await require('./school-admission.cjs').install({cfg,email:user.email,uid,only,io:{signal:request.signal,open:url=>shell.openExternal(url),active:current,
          seen:async()=>(await state()).state!=='missing'}});
        // 적어 두지 못해도 서버에는 들어갔다. 다음 점검에서 한 번 더 권할 뿐이다.
        try{serverExtras().write({project:cfg.server.project})}catch{}
        return {installed:true,...await state()};
      }catch(err){
        const known=['oauth','oauthUnavailable','oauthPort','oauthScope','owner','ownerMail','ownerProject','ownerPlan','ownerRole','paused','schema','tables','inspect','install','guardAdmin','guardOther','lost','cache','offline','denied'];
        return err.message==='cancel'?{cancel:true}:{error:known.includes(err.message)?err.message:'setup',detail:typeof err.detail==='string'?err.detail.slice(0,140):''};
      }finally{if(attempt===request)attempt=null}
    }
    if(op==='enroll'||op==='enrollSaved'){
      if(!user?.team)return {error:'denied'};
      if(attempt)return {error:'busy'};
      const existing=op==='enrollSaved',before=JSON.stringify(store.current().doc);
      if(existing)input=JSON.parse(before);
      if(!Array.isArray(input?.members)||input.members.length>2001)return {error:'setup'};
      const masked=input.members.filter(m=>m.email.includes('*')).length;
      if(masked&&input.members.some(m=>m.role!=='teacher'&&m.email.includes('*')))return {error:'masked'};
      const plan=store.check(input,user);
      const prev=login.readConfig();
      let client,doc;
      try{client=login.desktopForRoster(user)}catch{return {error:'desktop'}}
      try{({doc}=require('./school-entry.cjs').preparation(JSON.stringify({...input,members:input.members.filter(m=>!m.email.includes('*'))}),client))}catch{return {error:'format'}}
      if(!prev.server||doc.server.project!==prev.server.project||doc.server.key!==prev.server.key||
        doc.server.schoolId!==prev.server.schoolId||doc.domain!==prev.domain||doc.members[0].email!==user.email)return {error:'setup'};
      const addresses=rosterTeachers(input);
      const pending=rosterPending(),last=pending.read(),prior=JSON.parse(before);
      const change=rosterChange(owner,prior,input,last),{stamp,edits}=change;
      if(masked&&edits.some(x=>!x.adding))return {error:'maskedRemoval'};
      if(existing&&!addresses.length&&!edits.length&&!change.settings)return {error:'empty'};
      const request=attempt=new AbortController();
      const current=()=>attempt===request&&!request.signal.aborted&&canUse(e)&&account===user&&user.role==='admin'&&user.expires>Date.now();
      let saved=false,reload=false,registered;
      try{
        const confirm=await require('electron').dialog.showMessageBox(win,{type:'question',buttons:[existing?'등록하기':'저장하기','취소'],cancelId:1,defaultId:1,
          message:doc.name+' · 이 PC의 교직원 '+addresses.length+'명 명단을 학교 로그인에 반영할까요?',
          detail:(masked?'가려진 주소 '+masked+'개는 이 PC에만 보관합니다.\n':'')+
            (plan.reload?'학교 로그인 연결을 처리한 다음 다시 로그인합니다.\n':'')+(existing?'이 PC에 이미 저장된 교직원 명단을 학교 서버에 등록합니다. ':'이 PC의 명단을 저장하고 학교 서버에 등록합니다. ')+'학교 찾기 공통 서버는 관리자 본인과 권한 확인에 Google 본인 확인 결과와 학교 서버의 임시 로그인 증명을 사용하며 보관하지 않아요.\n등록 주소는 검색용 비밀값으로 변환하고 학교 연결 정보와 Google 데스크톱 앱 등록값은 암호화해 보관합니다. 업무 내용은 보내지 않아요.\n다른 PC에서 추가한 분은 유지합니다. 이 PC에서 뺀 '+edits.filter(x=>!x.adding).length+'명만 자동 연결에서 제외합니다. 기존 학교 사용 권한은 별도로 중지하세요.'});
        if(confirm.response!==0||!current())return {cancel:true};
        const lookup=require('./school-lookup.cjs');
        const io={signal:request.signal,open:url=>shell.openExternal(url),loginHint:user.email};
        const proof=await lookup.identify(io);
        if(proof.email!==user.email||proof.sub!==user.subject)return {error:'account',saved:false};
        if(await user.team.verify()!=='admin'||!current()||JSON.stringify(store.current().doc)!==before)return {error:'changed'};
        pending.write(change);
        if(!existing){
          let done;
          try{done=store.apply(input,user);saved=true}
          catch(err){if(last)pending.write(last);else pending.clear();throw err}
          try{if(setupDraft().read()?.owner===owner)setupDraft().clear()}catch{}
          reload=!!done.reload;
          if(done.handover)login.forgetManager();
        }
        const snapshot=JSON.stringify(store.current().doc);
        await user.team.updateRoster(login.readConfig());
        const same=()=>current()&&snapshot===JSON.stringify(store.current().doc);
        const result=await user.team.registerRoster(addresses,same,(allowed,session)=>{
          if(!same())throw Error('changed');
          const accepted=new Set(allowed);
          // 구형 공통 서버가 전체 교체로 처리할 수 없는 별도 동작을 사용한다.
          return lookup.submit(io,proof,{op:'merge',doc,client,session,addresses:allowed,keepSettings:!change.settings,
            edits:edits.filter(edit=>!edit.adding||accepted.has(edit.mail))});
        });
        if(!same())return {saved,error:'changed'};
        // 서버가 확인한 성공을 로컬 표식 정리 실패로 뒤집지 않는다.
        registered=result;
        try{rosterLinked().write({stamp})}catch{}
        try{
          if(pending.read()?.stamp===stamp){
            if(result.excluded)pending.write({...change,excluded:result.excluded,settings:false});
            else pending.clear();
          }
        }catch{}
        return {...result,masked};
      }catch(err){
        return {saved,cancel:err.message==='cancel',error:err.setup||(['directory','busy','account','timeout','offline','changed','denied','admission','enrollment','admitMail','admitDomain'].includes(err.message)?err.message:'setup')};
      }finally{
        if(reload&&current()){
          const message=registered?'학교 전체 로그인 연결 '+registered.total+'명. 변경한 설정으로 다시 로그인하세요.':
            '이 PC에는 저장했지만 학교 로그인 연결을 확인하지 못했어요. 다시 로그인한 뒤 설정에서 명단을 저장하세요.';
          const detail=[registered?.excluded?registered.excluded+'명은 승인함을 확인하세요.':'',
            registered?.withdrawn?registered.withdrawn+'명은 자동 연결에서 제외된 상태예요.':'',
            masked?'가려진 주소 '+masked+'개는 이 PC에만 저장했어요.':'',
            plan.handover?'학교 공용 계정 연결은 새 관리자가 직접 승인해 주세요.':''].filter(Boolean).join(' ');
          try{await require('electron').dialog.showMessageBox(win,{type:'info',message,detail,buttons:['로그인 화면으로']})}catch{}
          if(current())setImmediate(()=>{if(account===user)createWindow({mode:'gate',retry:true})});
        }
        if(attempt===request)attempt=null;
      }
    }
    if(op==='apply'||op==='restore'){
      if(attempt)return {error:'busy'};
      const before=store.current().doc,next=op==='apply'?input:store.previous();
      let pending,last;
      if(user.team&&next&&before?.server&&next.server?.project===before.server.project&&
         next.server?.schoolId===before.server.schoolId&&next.server?.key===before.server.key){
        store.check(next,user);
        if(rosterStamp(owner,before)!==rosterStamp(owner,next)||connectionFields(before)!==connectionFields(next)){
          pending=rosterPending();last=pending.read();
          pending.write(rosterChange(owner,before,next,last));
        }
      }
      let done;
      try{done=op==='apply'?store.apply(input,user):store.restore(user)}
      catch(err){if(pending){if(last)pending.write(last);else pending.clear()}throw err}
      // 학교 설정의 관리자가 바뀌었으면 앞 관리자가 승인해 둔 공용 계정 연결은 지웁니다. 새 관리자가 직접 승인합니다.
      if(done.handover)login.forgetManager();
      if(user.team&&!done.reload&&!done.same)await user.team.updateRoster(login.readConfig());
      try{if(setupDraft().read()?.owner===owner)setupDraft().clear()}catch{}
      // 처음 적용했거나 연결 정보가 바뀌면 로그인 화면부터 다시 엽니다. 명단만 바뀌면 그대로 둡니다.
      if(done.reload)setImmediate(()=>{if(account===user)createWindow({mode:'gate',retry:true})});
      return {ok:true,same:done.same===true,reload:done.reload};
    }
    return {error:'failed'};
  }catch(err){return {error:typeof err?.setup==='string'?err.setup:'failed'}}
});
// 프로그램 안에 넣은 학교 설정으로 아직 로그인하지 못할 때, 이 PC 자료만 쓰는 화면으로 갑니다.
// 학교 담당자가 설치한 설정 파일이 있는 PC에서는 열지 않습니다.
ipcMain.handle('school:work-local',e=>{
  try{
    if(!senderOK(e)||account.mode!=='gate'||attempt||login.setup.current().source!=='app')return false;
    createWindow({mode:'local'});
    return true;
  }catch{return false}
});
ipcMain.handle('school:roles', async (e, op, target, expected) => {
  try {
    if (!canUse(e) || account.mode !== 'school' || account.role !== 'admin') throw Error();
    const who=account;
    const result = who.team?await who.team.manage(op,target,expected):rights(who).manage(op, target, expected);
    if(who!==account||!senderOK(e))throw Error();
    if (result.transferred) {
      account.role = 'teacher';
      // 관리자로 열어 둔 시트 연결(공용 계정)은 닫고 교사 자리로 새로 엽니다. 넘겨준 사람은 자기 계정으로 계속 씁니다.
      sheetAbort?.abort();
      sheetAbort = new AbortController();
      sheetEmbed.close();
      sheetSession = sheetsFor(account);
    }
    return result;
  } catch {
    return { error:'권한을 확인하거나 저장하지 못했어요. 다시 로그인한 뒤 학교 설정과 명단을 확인해 주세요.' };
  }
});

// 학교 승인이 취소된 경우와 짧은 통신 장애를 구분합니다.
async function expire(user){
  if(user!==account||user.locking||!win||win.isDestroyed())return;
  user.locking=true;
  attempt?.abort();clearTimeout(renewal);
  const previous=win;
  previous.hide();
  if(user.mode==='school'){
    await new Promise(resolve=>{
      const timer=setTimeout(resolve,900);
      user.takeDraft=()=>{clearTimeout(timer);resolve()};
      previous.webContents.send('school:session','expired');
    });
    delete user.takeDraft;
  }
  if(account!==user||previous.isDestroyed())return;
  // PC가 잠들었다 깨거나 인터넷이 잠깐 끊겨 확인 시간을 넘긴 것만으로 로그인을 풀지 않는다.
  // 저장된 로그인으로 구글과 명단을 다시 확인하고, 확인되면 쓰던 화면으로 돌아간다.
  createWindow({mode:'gate',retry:true,message:'학교 계정을 다시 확인하고 있어요.'});
}
// 혼자 쓰는 PC에서 로그인이 저절로 풀리지 않게 한다(2026-12-23 나나 결정).
// 구글에 닿지 못해 확인만 못 한 동안에는 쓰던 화면을 그대로 두고 계속 다시 확인한다.
// 구글이나 학교 명단이 거절하면 전처럼 바로 잠근다. 마지막 확인 뒤 30일이 지나면 로그인 화면으로 간다.
const graceFor=()=>Number.isFinite(login?.grace)?login.grace:30*24*3600000;
function hold(user){
  if(user.mode!=='school'||Date.now()-(user.checked||0)>=graceFor())return false;
  user.expires=Math.max(user.expires,Date.now()+120000);
  clearTimeout(expiresTimer);
  expiresTimer=setTimeout(()=>due(user),Math.max(1,user.expires-Date.now())).unref();
  return true;
}
function due(user){
  if(user!==account||user.locking)return;
  if(!hold(user))return expire(user);
  if(!attempt&&!renewal)scheduleRenewal(user,1000,true);
}
function scheduleRenewal(user,delay,quiet){
  clearTimeout(renewal);clearTimeout(expiresTimer);renewal=null;
  if(!['school','offline'].includes(user.mode))return;
  const remaining=user.expires-Date.now();
  // 오프라인 화면은 며칠씩 열어 둘 수 있다. 타이머는 24일을 넘기면 바로 울리므로 하루씩 나누어 건다.
  if(user.mode==='offline'&&remaining>86400000){expiresTimer=setTimeout(()=>scheduleRenewal(user),86400000).unref();return}
  expiresTimer=setTimeout(()=>due(user),Math.max(1,remaining)).unref();
  if(user.mode==='offline'||remaining<1200&&!delay)return;
  renewal=setTimeout(async()=>{
    renewal=null;
    if(account!==user||user.locking||!win)return;
    // PC가 잠들었다 깨면 확인 시간이 이미 지나 있다. 풀지 않고 먼저 다시 확인해 본다.
    if(user.expires<=Date.now()+5000&&!hold(user))return expire(user);
    const request=attempt=new AbortController();
    const current=()=>user===account&&!request.signal.aborted&&!user.locking&&win&&!win.isDestroyed();
    try{
      const next=await login.signIn(true,request.signal);
      if(!current())return;
      if(!next||next.partition!==user.partition||next.email!==user.email||next.id!==user.id||
         !!user.team!==!!next.proof)throw Error('denied');
      if(user.team){
        const role=await user.team.renew(next.proof);
        if(!current())return;
        user.role=role;
      }else{
        const role=rights(next).role;
        if(role!==user.role){
          const changed={...next,role,mode:'school'};
          login.remember(changed);
          return createWindow(changed);
        }
      }
      login.remember({...user,expires:next.expires});
      user.expires=next.expires;user.checked=Date.now();
      if(delay&&!quiet)win.webContents.send('school:session','ready');
      if(user.team)win.webContents.send('school:changed');
      scheduleRenewal(user);
    }catch(error){
      if(!current())return;
      if(temporary(error)){
        if(user.expires<=Date.now()+60000&&!hold(user))return expire(user);
        if(!delay)win.webContents.send('school:session','retry');
        scheduleRenewal(user,Math.min(60000,(delay||1500)*2),quiet&&!!delay);
      }else{
        forgetApproval();draft=null;
        createWindow({mode:'gate',message:explain(error),retry:false});
      }
    }finally{if(attempt===request)attempt=null}
  },delay||Math.max(1000,remaining-(remaining>1200000?600000:60000))).unref();
}

// 로그인 창은 임시 공간, 기존 혼자 쓰기는 기본 공간, 학교 계정은 개별 공간을 씁니다.
function createWindow(next) {
  const previous = win;
  if(account?.mode!=='gate')attempt?.abort();
  attempt=null;
  sheetAbort?.abort();
  sheetAbort = new AbortController();
  account?.team?.close();
  desktopAlert?.close();
  sheetEmbed.close();
  account = next;
  if(next.mode==='school'&&!next.checked)next.checked=Date.now();
  if(next.mode==='school')try{carry?.note(next)}catch{}
  sheetSession = next.mode==='school' ? sheetsFor(next) : null;
  const partition = next.mode === 'gate' ? 'login' : next.partition;
  scheduleRenewal(account);
  if (aiWin && !aiWin.isDestroyed()) aiWin.destroy();
  win = new BrowserWindow({
    width: 1360, height: 860, ...previous?.getBounds(), minWidth: 900, minHeight: 600,
    title: '업무 대시보드',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      ...(partition ? { partition } : {}),
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  const current = win;
  bindOZ(current);
  if(next.team)next.team.watch(()=>{if(win===current&&!current.isDestroyed())current.webContents.send('school:changed')});
  if (previous) previous.destroy();
  // 맥은 복사·붙여넣기·끝내기 단축키가 메뉴에 달려 있어 기본 메뉴를 둔다. Windows는 메뉴 없이 쓴다.
  Menu.setApplicationMenu(process.platform==='darwin'?Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}]):null);
  win.loadFile(path.join(__dirname, 'index.html'));
  // 바깥 링크(구글 시트, 나이스, 에듀파인 등)는 기본 브라우저로 엽니다.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // 이 앱 화면(index.html) 안에서의 이동만 허용하고, 바깥 주소는 기본 브라우저로 엽니다.

  win.webContents.on('will-navigate', (e, url) => {
    if (url.split('#')[0] === home) return;
    e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  win.on('closed', () => {
    if (current !== win) return;
    attempt?.abort();
    clearTimeout(renewal);clearTimeout(expiresTimer);draft=null;
    sheetAbort?.abort();
    account?.team?.close();
    win = null;
    if (aiWin && !aiWin.isDestroyed()) aiWin.destroy();
  });
}

app.on('second-instance', () => { if (win&&!account.locking) { if (win.isMinimized()) win.restore(); win.focus(); } });

// 바로가기의 '내 컴퓨터 폴더'를 탐색기로 엽니다. 폴더만 열고 프로그램은 실행하지 않습니다.
ipcMain.handle('dash:open-folder', async (e, p) => {
  if (!canUse(e)) return '허용되지 않은 요청';
  if (typeof p !== 'string' || !p.trim()) return '폴더 주소가 비어 있어요';
  const fs = require('node:fs/promises');
  try { const st = await fs.stat(p); if (!st.isDirectory()) return '폴더가 아니에요'; } catch { return '폴더를 찾지 못했어요'; }
  const err = await shell.openPath(p); return err || '';
});

// 파일 저장: 표(CSV)·백업(JSON)을 '다른 이름으로 저장' 창으로 저장합니다. 글자 파일만 받습니다.
ipcMain.handle('dash:save-file', async (e, name, text) => {
  if (!canUse(e)) return 'error';
  if (typeof name !== 'string' || typeof text !== 'string' || text.length > 20 * 1024 * 1024) return 'error';
  const safe = path.basename(name).replace(/[\\/:*?"<>|]/g, '').slice(0, 120) || '업무대시보드.txt';
  if (!/\.(csv|json|txt)$/i.test(safe)) return 'error';
  const { dialog } = require('electron');
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), safe) });
  if (r.canceled || !r.filePath) return 'cancel';
  // 설정 내보내기로 기존 로그인 설정을 덮어쓰지 않는다. 다른 이름으로 재시도할 수 있게 알린다.
  const setup = safe.toLowerCase() === 'school-login.json' || path.basename(r.filePath).toLowerCase() === 'school-login.json';
  try {
    await require('node:fs/promises').writeFile(r.filePath, text, { encoding:'utf8', flag:setup?'wx':'w' });
    return 'ok';
  } catch (e) { return setup && e.code==='EEXIST' ? 'exists' : 'error'; }
});

// AI 창: 전북AI·ChatGPT 같은 AI 화면을 대시보드 옆에 따로 띄웁니다.
// 로그인은 그 AI 창에서 각자 계정으로 하고, 로그인 상태는 이 PC의 계정별 AI 저장소에만 남습니다.
// 대시보드 자료는 이 창에 넘어가지 않습니다(질문 글은 선생님이 복사해 붙여넣기).
let aiWin = null;
function placeAi() {
  if (!win || !aiWin) return;
  const { screen } = require('electron');
  const b = win.getBounds(); const wa = screen.getDisplayMatching(b).workArea;
  const w = Math.min(560, Math.max(420, Math.round(wa.width * 0.32)));
  const right = b.x + b.width + w <= wa.x + wa.width;
  aiWin.setBounds({ x: right ? b.x + b.width : Math.max(wa.x, wa.x + wa.width - w), y: b.y, width: w, height: b.height });
}
ipcMain.handle('dash:open-ai', async (e, url) => {
  if (!canUse(e)) return '허용되지 않은 요청';
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return 'https:// 주소만 열 수 있어요';
  if (!aiWin || aiWin.isDestroyed()) {
    const aiPartition = account.partition ? account.partition + '-ai' : 'persist:ai';
    aiWin = new BrowserWindow({
      width: 520, height: 820, title: 'AI', autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { partition: aiPartition, contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    // 로그인 팝업(구글 등)은 같은 저장소의 작은 창으로 엽니다.
    aiWin.webContents.setWindowOpenHandler(({ url: u }) => /^https:\/\//i.test(u)
      ? { action: 'allow', overrideBrowserWindowOptions: { parent: aiWin, autoHideMenuBar: true, webPreferences: { partition: aiPartition, contextIsolation: true, nodeIntegration: false, sandbox: true } } }
      : { action: 'deny' });
    // AI 창은 https 주소로만 이동합니다.
    aiWin.webContents.on('will-navigate', (ev, u) => { if (!/^https:\/\//i.test(u)) ev.preventDefault(); });
    aiWin.on('closed', () => { aiWin = null; });
    placeAi();
  }
  const target = aiWin;
  await target.loadURL(url).catch(() => {});
  if (target !== aiWin || target.isDestroyed()) return '';
  target.show(); target.focus();
  return '';
});

app.whenReady().then(() => {
  const userData = app.getPath('userData');
  const configDir = process.platform === 'win32' && app.isPackaged
    ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'WorkDashboard') : userData;
  login = createLogin({ configFile:path.join(configDir, 'school-login.json'), userData,
    storage:safeStorage, openExternal:url => shell.openExternal(url) });
  staffEntry=require('./school-entry.cjs').entry(userData,path.join(configDir,'school-login.json'),safeStorage);
  findSchool=schoolFinder({dir:configDir});
  neis=neisService({dir:configDir,readConfig:login.readConfig,
    cache:privateFile(path.join(userData,'school-calendar.bin'),safeStorage)});
  const spaces=path.join(app.getPath('sessionData'),'Partitions');
  carry=require('./carry.cjs').create({ledger:privateFile(path.join(userData,'spaces.bin'),safeStorage),
    exists:name=>require('node:fs').existsSync(path.join(spaces,name.slice('persist:'.length).toLowerCase())),open:readSpace});
  // PC가 잠들었다 깨거나 잠금을 풀면 기다리지 않고 바로 학교 계정을 다시 확인한다.
  const {powerMonitor}=require('electron');
  for(const woke of ['resume','unlock-screen'])powerMonitor.on(woke,()=>{
    if(account?.mode==='school'&&!account.locking&&!attempt&&win&&!win.isDestroyed())scheduleRenewal(account,1500,true);
  });
  let initial;
  try { initial = login.readConfig() ? {mode:'gate', retry:true} : {mode:'local'}; }
  catch (e) { initial = {mode:'gate', message:explain(e), retry:false}; }
  createWindow(initial);
  // 로그인 화면(gate)에는 열린 자료가 없어 사본을 만들지 않는다. 오프라인으로 연 화면은 자료가 열려 있으니 설치 전에 사본을 남긴다.
  setupUpdates(getMain, () => account.mode==='gate' ? null : account.partition?.slice('persist:'.length) || '');
});
app.on('window-all-closed', () => app.quit());
