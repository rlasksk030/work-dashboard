'use strict';
const {app,ipcMain,BrowserWindow,shell,dialog,safeStorage,Menu,clipboard}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const {randomUUID}=require('node:crypto');
const {privateFile}=require('../app/school-login.cjs');
const {profile,schoolFile,desktop,read,present}=require('./school-setup.cjs');
const {ensure}=require('./release.cjs');
const {inspect}=require('./installed.cjs');
const {admission,preparation}=require('./admission.cjs');
const {enter,member,issue,unseal,accept}=require('./access.cjs');
const {pickFolder,finishDrive,stageDrive}=require('./drive-setup.cjs');
const {matchPair,saveJoin,readJoin,draft,restoreDraft}=require('./guide.cjs');
const {findSchools}=require('../app/school-extras.cjs');
const {describe,selectedPath}=require('./file-guide.cjs');
const {provision}=require('./school-cloud.cjs');
const {diagnose}=require('./diagnose.cjs');
const {login:connectOwner}=require('./management.cjs');
const product='업무 대시보드';
const dir=app.isPackaged?path.join(require('original-fs').realpathSync.native(app.getAppPath()),'wizard'):__dirname;
const entry=path.join(dir,'index.html');
const links={
 signin:'https://accounts.google.com/',
 two:'https://forms.gle/MQUYHstbzWwRo5abA',
 project:'https://console.cloud.google.com/projectcreate',
 api:'https://console.cloud.google.com/flows/enableapi?apiid=drive.googleapis.com,sheets.googleapis.com,forms.googleapis.com,picker.googleapis.com',
 console:'https://console.cloud.google.com/auth/overview',
 client:'https://console.cloud.google.com/auth/clients/create',
 signup:'https://supabase.com/dashboard/sign-up',
 org:'https://supabase.com/dashboard/organizations',

 drive:'https://drive.google.com/drive/shared-drives',
 release:'https://github.com/rlasksk030/work-dashboard/releases/latest'
};
const problems={
 waiting:'승인 요청을 보냈어요. 담당자가 마법사에서 승인한 뒤 같은 계정으로 다시 로그인하세요. 다시 눌러도 요청은 하나만 남아요.',
 blocked:'사용이 보류된 계정입니다. 학교 담당자에게 확인해 주세요.',
 roster:'승인 목록을 반영하지 못했어요. 새로고침해 결과를 확인한 뒤 다시 시도하세요.',
 relogin:'승인함이 닫혔어요. 이전으로 돌아가 다시 관리자 인증을 해 주세요.',
 upgrade:'학교 관리자가 마법사에서 교직원 승인함을 먼저 열어 주세요.',
 empty:'먼저 처리할 이메일을 선택하세요.',
 pair:'학교 설정과 Google 데스크톱 앱 JSON 두 개를 함께 선택하세요. 다른 폴더에 있다면 하나씩 선택할 수 있어요.',
 invite:'초대 파일과 연결 코드가 맞는지 확인하세요. 담당자에게 받은 두 가지가 모두 필요해요.',
 expired:'초대한 지 24시간이 지났거나 PC 시계가 맞지 않아요. 날짜를 확인하고 새 초대를 받으세요.',
 identity:'학교 설정과 같은 Google 데스크톱 앱을 선택하세요. 서버가 연결된 학교에서만 초대할 수 있어요.',
 recipient:'정식판의 학교 명단에 교직원으로 등록한 본인 이메일을 확인하세요.',
 target:'다른 파일 이름으로 저장하세요. 기존 파일은 덮어쓰지 않아요.',
 account:'해당 교직원 본인의 AIEP로 로그인하세요. Google 앱 등록과 학교 계정의 사용 승인을 확인하세요.',
 consent:'공용 계정 동의가 만료됐거나 학교 정보가 바뀌었어요. 폴더를 다시 선택하고 같은 공용 계정으로 동의하세요.',
 manager:'학교 공용 AIEP와 파일 접근 동의를 확인하세요. 본인 교직원 계정은 이 단계에 쓸 수 없어요.',
 server:'학교 서버의 Google 로그인 설정과 인터넷 연결을 확인하세요.',
 pending:'학교 서버가 이 계정의 권한을 확인하지 못했어요. 담당자에게 승인 상태를 확인한 뒤 다시 시도하세요.',
 drive:'학교 공용 계정으로 공유 드라이브 안의 업무 폴더를 선택하세요. 파일 추가 권한과 Google API 사용 설정을 확인하세요.',
 organizer:'공유 드라이브에서 학교 공용 계정에 관리자 권한이 필요합니다. 일반 폴더는 공용 계정이 소유해야 합니다.',
 audience:'폴더의 공유 대상을 확인하세요. 승인 전 계정, 그룹, 링크 공유 또는 확인할 수 없는 권한이 있어요. 학교 전용 폴더를 사용하세요.',
 editor:'보기 전용인 계정이 있어요. Google 드라이브에서 해당 교직원의 편집 권한을 확인하세요.',
 downloads:'이번에 받은 두 파일을 구분하지 못했어요. 다운로드가 끝났는지 확인하세요. 파일이 더 있거나 다른 폴더에 있다면 ‘직접 선택’을 누르세요.',
 files:'같은 Google 프로젝트에서 받은 데스크톱용과 웹용 JSON을 하나씩 선택하세요.',
 search:'나이스 학교를 찾지 못했어요. 학교명을 두 글자 이상 입력하거나 검색 없이 계속하세요.',
 cancel:'중단했어요. 이미 설치한 프로그램과 만든 서버는 유지돼요.',
 network:'서비스에 연결할 수 없어요. 인터넷 연결과 학교 정책을 확인한 뒤 다시 시도하세요.',
 integrity:'정식판 파일과 GitHub 배포 정보를 대조하지 못해 설치를 멈췄어요.',
 installer:'정식판 설치를 확인하지 못했어요. 학교 보안 설정을 유지하고 담당자에게 문의하세요.',
 changed:'설치 도중 정식판이나 학교 설정이 바뀌었어요. 다시 열어 확인하세요.',
 mismatch:'학교 설정 파일과 같은 프로젝트의 Google 데스크톱 앱 JSON을 선택하세요.',
 conflict:'이 PC에 다른 설정이나 로그인 기록이 있어요. 기존 값을 보존했어요. 정식판 설정에서 확인하세요.',
 storage:'이 Windows 사용자의 보호 저장소를 열 수 없어요. 학교 담당자에게 문의하세요.',
 schema:'설치된 버전과 마법사의 설정 형식이 달라요. 학교 설정은 변경하지 않았어요. 최신 마법사를 확인하세요.',
 format:'학교 이름과 학교 이메일, 설정 파일 내용을 확인하세요.',
 file:'학교에서 받은 설정 파일과 Google 데스크톱 앱 원본을 확인하세요.'
};
function check(ok,code){if(!ok)throw Error(code)}
function current(){
 const root=path.join(process.env.LOCALAPPDATA,'Programs');
 const candidates=[product,'work-dashboard'].flatMap(dir=>[product,'work-dashboard'].map(n=>path.join(root,dir,n+'.exe')));
 const shortcut=path.join(app.getPath('appData'),'Microsoft','Windows','Start Menu','Programs',product+'.lnk');
 if(present(shortcut)){
  try{
   const p=shell.readShortcutLink(shortcut).target;
   if(p&&path.isAbsolute(p)&&[product+'.exe','work-dashboard.exe'].includes(path.basename(p)))candidates.push(p);
  }catch{}
 }
 const found=new Map();
 for(const p of candidates){
  if(!present(p))continue;
  const file=require('original-fs').realpathSync.native(p);
  check(/^[a-z]:\\/i.test(file)&&fs.lstatSync(file).isFile(),'installer');
  found.set(file.toLowerCase(),inspect(file));
 }
 check(found.size<=1&&(!present(shortcut)||found.size===1),'installer');
 return [...found.values()][0];
}
function checkFormat(target){
 check(target.compatible,'schema');
}
function wizard(){
 const home=app.getPath('userData');
 const globalFile=path.join(process.env.ProgramData||'C:\\ProgramData','WorkDashboard','school-login.json');
 const config=profile({home,globalFile,legacyHome:path.join(app.getPath('appData'),product+' 설치 마법사'),storage:safeStorage});
 const store=privateFile(path.join(home,'setup-progress.bin'),safeStorage);
 const draftFile=privateFile(path.join(home,'wizard-input.bin'),safeStorage);
 const enrollment=privateFile(path.join(home,'wizard-enrollment.bin'),safeStorage);
 // 학교가 관리하는 PC는 Windows 사용자를 준비할 때 일괄 배치할 수도 있다.
 function readySchool(){
  const saved=enrollment.read();
  if(saved)return preparation(JSON.stringify(saved.doc),saved.client);
  const folder=path.join(path.dirname(globalFile),'Enrollment');
  const file=path.join(folder,'school.json');
  if(present(file))return preparation(read(file),desktop(path.join(folder,'desktop.json')));
  return null;
 }
 // Show the destination before sign-in. The UI never supplies the server or login configuration.
 let presented=null;
 function presentSchool(chosen){
  presented=chosen;
  return chosen?{prepared:chosen.doc.name,project:chosen.doc.server.project}: {};
 }
 function checkPresented(chosen){
  check(chosen&&presented&&JSON.stringify(chosen)===JSON.stringify(presented),'changed');
 }
 let review=null,reviewTimer;
 function closeReview(){clearTimeout(reviewTimer);review=null}
 async function syncRoster(ctx,io){
  const server=JSON.parse(ctx.source).server;
  try{
   const res=await fetch('https://'+server.project+'.supabase.co/rest/v1/rpc/wd_people',{
    method:'POST',redirect:'error',signal:AbortSignal.any([io.signal,AbortSignal.timeout(15000)]),
    headers:{apikey:server.key,Authorization:'Bearer '+ctx.access,'Content-Type':'application/json'},body:'{}'});
   if(!res.ok)return false;
   const people=await res.json();
   if(io.signal.aborted||ctx!==review||Date.now()>=ctx.until||
    !people.some(p=>p.member_id===ctx.uid&&p.member_role==='admin'))return false;
   const next=config.includeStaff(ctx.source,people);
   if(!next)return false;
   ctx.source=next;return true;
  }catch{return false}
 }
 const started=Date.now();
 let selected=null,clearTimer,preparedForPC=null;
 function renew(){clearTimeout(clearTimer);clearTimer=setTimeout(clear,900000);clearTimer.unref()}
 function clear(){clearTimeout(clearTimer);selected?.grant?.clear();selected=null}
 async function pair(recent=false){
  clear();
  const result=recent?require('./guide.cjs').recentPair(app.getPath('downloads'),started):null;
  const files=result?.files||await pick('다운로드에서 client_secret_으로 시작하는 JSON 두 개 선택 · 순서 무관',true);
  if(files.length===1)files.push(await pick('같은 Google 프로젝트에서 받은 나머지 JSON 하나 선택'));
  try{
   selected={...describe(files),at:Date.now()};
   renew();
  }catch{throw Error('files')}
 }
 const win=new BrowserWindow({width:750,height:818,minWidth:310,minHeight:460,title:'학교 설치 마법사',backgroundColor:'#ffffff',
  webPreferences:{preload:path.join(dir,'preload.cjs'),contextIsolation:true,nodeIntegration:false,
   sandbox:true,devTools:false,spellcheck:false,partition:'setup-'+randomUUID()}});
 Menu.setApplicationMenu(null);
 win.on('closed',()=>{clear();closeReview()});
 const c=win.webContents;
 c.setWindowOpenHandler(()=>({action:'deny'}));
 c.on('will-navigate',e=>e.preventDefault());
 c.session.setPermissionRequestHandler((wc,permission,callback)=>callback(false));
 c.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}));
 const valid=e=>!win.isDestroyed()&&e.sender===c&&e.senderFrame===c.mainFrame&&e.senderFrame.url===pathToFileURL(entry).href;
 let job=null,installing=false;
 win.on('close',e=>{if(installing)e.preventDefault();else job?.abort()});
 const ask=async(message,detail,action)=>(await dialog.showMessageBox(win,{type:'question',message,detail,buttons:['취소',action],
   cancelId:0,defaultId:0,noLink:true})).response===1;
 const pick=async(title,multi=false,join=false)=>{
  check(!job?.signal.aborted,'cancel');
  const r=await dialog.showOpenDialog(win,{title,properties:['openFile','dontAddToRecent',...(multi?['multiSelections']:[])],filters:[join?{name:'학교 초대',extensions:['wdjoin']}:{name:'JSON',extensions:['json']}]});
  check(!r.canceled,'cancel');return multi?r.filePaths:r.filePaths[0];
 };
 ipcMain.handle('setup:link',async(e,k)=>{
  if(!valid(e)||job||typeof k!=='string'||!Object.hasOwn(links,k))return false;
  try{await shell.openExternal(links[k]);return true}catch{return false}
 });
 ipcMain.on('setup:cancel',e=>{if(valid(e)&&!installing)job?.abort()});
 ipcMain.handle('setup:run',async(e,mode,input)=>{
  if(!valid(e)||job)return {error:'진행 중인 작업을 먼저 마쳐 주세요.'};
  const request=job=new AbortController(),signal=request.signal;
  const active=()=>valid(e)&&!signal.aborted;
  const progress=(label,pct)=>{if(active())c.send('setup:progress',{label,pct,installing})};
  try{
   const state=config.state();
   const previous=state==='previous';
   const io={signal,open:url=>shell.openExternal(url)};
   async function connectFiles(doc,client,admin,uid,access,prepared){
    const source=config.local().data;
    check(JSON.stringify(JSON.parse(source))===JSON.stringify(doc),'changed');
    const same=()=>active()&&config.state()==='existing'&&config.local().data===source;
    const s=doc.server;
    return finishDrive(doc,client,admin,{...io,uid,progress,ask,same,prepared,
     store:privateFile(path.join(home,'school-drive-link.bin'),safeStorage),
     people:async()=>{
      const res=await fetch('https://'+s.project+'.supabase.co/rest/v1/rpc/wd_people',{
       method:'POST',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
       headers:{apikey:s.key,Authorization:'Bearer '+access,'Content-Type':'application/json'},body:'{}'});
      check(res.ok,'pending');return res.json();
     }});
   }
   if(mode==='saveSchool'){
    check(state==='existing','conflict');
    const source=config.local().data,doc=JSON.parse(source);
    check(doc.server,'identity');
    if(!preparedForPC||preparedForPC.source!==source||Date.now()>=preparedForPC.until){
     const client=config.registered();check(client,'files');
     progress('담당자 본인의 AIEP로 학교 관리자 권한 확인 중');
     await member(doc,client,null,'admin',{...io,diagnosis:true});
    }
    const f=await dialog.showSaveDialog(win,{title:'담당자 보관용 학교 설정 저장 · 교직원 PC 준비에 사용',defaultPath:'school.json',
     filters:[{name:'학교 설정',extensions:['json']}],properties:['dontAddToRecent']});
    check(!f.canceled&&f.filePath,'cancel');
    check(active()&&config.local().data===source,'changed');
    require('./guide.cjs').saveSchool(f.filePath,source);
    return {ok:true};
   }
   if(mode==='repairDrive'){
    check(state==='existing','conflict');
    const source=config.local().data,doc=JSON.parse(source),client=config.registered();
    check(doc.server&&doc.sheets?.sharedDriveManager&&client,'drive');
    progress('담당자 본인의 AIEP로 관리자 권한 확인 중');
    const {user,session}=await member(doc,client,null,'admin',{...io,diagnosis:true});
    check(config.local().data===source,'changed');
    const files=await connectFiles(doc,client,user.email,session.uid,session.access);
    if(active()&&config.local().data===source)preparedForPC={source,until:Date.now()+300000};
    return {ok:true,connected:true,drive:true,verified:true,files,version:current()?.v||''};
   }
   if(mode==='status'){
    let resume=null,invite=false,canCheckDrive=false;
    if(state==='empty')try{
     const rec=draftFile.read();
     resume=restoreDraft(rec);
     if(rec&&!resume)draftFile.clear();
    }catch{}
    if(state==='existing')try{const doc=JSON.parse(config.local().data);invite=!!doc.server;canCheckDrive=!!(invite&&doc.sheets?.sharedDriveManager&&config.registered())}catch{}
    let school={};
    if(state==='empty')try{school=presentSchool(readySchool())}catch{throw Error('file')}
    return {state,version:current()?.v||'',resume,invite,canCheckDrive,...school};
   }
   if(mode==='search'){
    try{return await findSchools({name:input?.name})}catch{throw Error('search')}
   }
   if(mode==='prepare'||mode==='downloads'){
    check(state==='empty','conflict');
    await pair(mode==='downloads');
    return {ok:true,project:selected.client.project,labels:selected.labels};
   }
   if(mode==='showDownload'){
    check(state==='empty'&&selected&&Date.now()-selected.at<=900000,'files');
    shell.showItemInFolder(selectedPath(selected,input?.kind));
    return {ok:true};
   }
   if(mode==='forget'){
    check(state==='empty','conflict');
    if(await ask('입력해 둔 학교 정보를 지울까요?','이 PC의 임시 입력만 지웁니다. 이미 만든 서버와 설치 기록은 유지합니다.','입력 지우기')){
     draftFile.clear();clear();return {cleared:true};
    }
    return {cleared:false};
   }
   if(mode==='remember'){
    check(state==='empty','conflict');
    draftFile.write(draft(input));
    return {ok:true};
   }
   if(mode==='pickFolder'){
    check(state==='empty','conflict');
    check(selected,'files');
    const manager=input?.manager,admin=input?.admin;
    check(typeof manager==='string'&&typeof admin==='string'&&manager.length<=254,'manager');
    const domain=admin.split('@')[1];
    progress('학교 공용 AIEP로 업무 폴더를 한 개 선택하세요');
    const current=selected;
    current.grant?.clear();current.grant=null;
    selectedPath(current,'installed');
    const folder=await pickFolder({manager,admin,folder:input.folder,client:current.client},io);
    const doc=JSON.parse(schoolFile(JSON.stringify({...input.school,clientId:current.client.id,
     sheets:{enabled:true,sharedDriveManager:manager,sharedFolderId:folder.id}})).data);
    check(doc.members[0].email===admin&&current===selected&&active(),'consent');
    const grant=await stageDrive(doc,current.client,{...io,progress});
    check(current===selected&&active(),'consent');
    current.grant=grant;current.at=Date.now();renew();
    return folder;
   }
   if(mode==='endReview'){closeReview();return {ok:true}}
   if(mode==='review'){
    closeReview();
    check(state==='existing','conflict');
    const source=config.local(),doc=JSON.parse(source.data);
    check(doc.server,'identity');
    const same=()=>active()&&config.state()==='existing'&&source.data===config.local().data;
    const client=config.registered()||desktop(await pick('학교의 Google 데스크톱 앱 원본 선택'));
    progress('담당자 본인의 AIEP와 관리자 권한 확인 중');
    const auth=await member(doc,client,null,'admin',{...io,diagnosis:true});
    check(same(),'changed');
    let rows;
    try{rows=await admission(doc,auth.session.access,'list',[],io)}
    catch(e){
     if(e.message!=='upgrade')throw e;
     const result=await diagnose(doc,client,{...io,active:same,progress,enrollment:auth,
      confirm:()=>ask('학교 서버에 교직원 승인함을 추가할까요?',doc.name+' · '+doc.server.project+'.supabase.co\n최초 한 번만 Supabase 소유자의 로그인이 필요합니다. 기존 명단은 자동 승인에 쓰지 않습니다.','승인함 추가'),
      connect:ref=>connectOwner(io,ref)});
     if(!result.ok)return result;
     rows=await admission(doc,auth.session.access,'list',[],io);
    }
    check(same(),'changed');
    review={uid:auth.session.uid,source:source.data,access:auth.session.access,rows,until:Date.now()+300000};
    reviewTimer=setTimeout(closeReview,300000);
    return {ok:true,rows,school:doc.name,synced:await syncRoster(review,io)};
   }
   if(mode==='decide'){
    const ctx=review,op=input?.op,items=input?.items;
    const same=()=>active()&&ctx&&ctx===review&&Date.now()<ctx.until&&config.state()==='existing'&&ctx.source===config.local().data;
    check(same(),'relogin');
    const doc=JSON.parse(ctx.source);
    const label={approve:'사용 승인',reject:'요청 거절',remove:'사전 등록 해제',allow:'이메일 사전 등록',list:'새로고침'};
    check(Object.hasOwn(label,op)&&Array.isArray(items)&&items.length<=2000&&items.every(x=>typeof x==='string'&&x.length<=254),'format');
    if(op!=='list'){
     check(items.length>0,'empty');
     const names=op==='allow'?items:items.map(id=>{
      const row=ctx.rows.find(r=>r.id===id);
      check(row&&(op==='remove'?row.state==='allow':op==='reject'?row.state==='pending':['pending','denied'].includes(row.state)),'changed');
      return row.email;
     });
     check(names.every(x=>/^[a-z0-9._%+-]+@[a-z0-9.-]+$/i.test(x)),'recipient');
     check(await ask(doc.name+' · '+names.length+'명 '+label[op],names.slice(0,10).join('\n')+(names.length>10?'\n외 '+(names.length-10)+'명':'')+
      (op==='allow'?'\n이미 신청한 분은 승인 대기 목록에서 따로 확인하세요.':'')+
      (op==='approve'?'\n해당 학교 교직원이 맞는지 확인하세요. 승인하면 학교 공유 자료를 볼 수 있어요.':''),label[op]),'cancel');
     check(same(),'relogin');
    }
    const rows=await admission(doc,ctx.access,op,items,io);
    check(same(),'relogin');
    ctx.rows=rows;return {ok:true,rows,synced:['approve','list'].includes(op)?await syncRoster(ctx,io):undefined};
   }
   if(mode==='issue'||mode==='diagnose'){
    check(state==='existing','conflict');
    const source=config.local(),doc=JSON.parse(source.data);
    const email=String(input?.email||'').trim().toLowerCase();
    check(doc.server,'identity');
    const creating=mode==='issue';
    if(creating)check(/^[\w.+-]+@[\w.-]+$/.test(email)&&email.length<=254,'recipient');
    check(await ask(creating?'이 선생님을 초대할까요?':'학교 서버 권한을 확인할까요?',
     doc.name+'\n서버 '+doc.server.project+'.supabase.co\n'+(creating?
     email+' 한 명에게만 사용하세요. 학교 설정과 데스크톱 앱 등록을 암호화합니다. 파일과 코드는 승인된 별도 경로로 전달하세요.':
     '관리자 권한과 공동 업무·주간업무 연결을 확인합니다. 일정 내용은 읽지 않아요.'),'관리자 인증'),'cancel');
    const client=config.registered()||desktop(await pick('학교의 Google 데스크톱 앱 원본 선택'));
    progress('담당자 본인의 AIEP와 학교 서버 권한 확인 중');
    if(!creating){
     const result=await diagnose(doc,client,{...io,progress,
      active:()=>active()&&config.state()==='existing'&&config.local().data===source.data,
      confirm:()=>ask('주간업무 공유 설정을 확인하고 추가할까요?',
       doc.name+'\n'+doc.server.project+'.supabase.co\n기존 학교의 일정과 명단을 유지하고 빠진 주간업무 칸 6개와 관련 권한만 추가합니다. 브라우저에서 관리자 본인의 Supabase로 로그인하고 동의해 주세요. 새 프로젝트는 만들지 않아요.','확인하고 추가'),
      connect:ref=>connectOwner(io,ref)});
     if(!result.ok)return result;
     return {...result,connected:true,verified:true,version:current()?.v||'',state,drive:!!doc.sheets};
    }
    const sealed=await issue(source.data,client,email,io);
    check(active()&&source.data===config.local().data,'changed');
    const file=await dialog.showSaveDialog(win,{title:'학교 초대 파일 저장 · 기존 파일은 유지합니다',defaultPath:'학교초대-'+randomUUID().slice(0,8)+'.wdjoin',
      filters:[{name:'학교 초대',extensions:['wdjoin']}],properties:['dontAddToRecent']});
    check(active()&&!file.canceled&&file.filePath,'cancel');
    saveJoin(file.filePath,sealed.text);
    const shown=await dialog.showMessageBox(win,{type:'info',message:'연결 코드를 지금 기록해 주세요',detail:sealed.code+
     '\n\n이 창을 닫으면 다시 볼 수 없어요. 파일과 다른 안전한 경로로 해당 교사에게만 전달하세요. 24시간 안에 연결할 수 있어요. 복사하면 Windows 클립보드 기록에 남을 수 있어요.',buttons:['닫기','코드 복사'],cancelId:0,defaultId:0,noLink:true});
    if(shown.response===1)clipboard.writeText(sealed.code);
    return {ok:true,issued:true};
   }
   if(mode==='open'){
    const target=current();check(target,'installer');
    app.releaseSingleInstanceLock();
    const msg=await shell.openPath(target.file);
    if(msg){if(!app.requestSingleInstanceLock())app.quit();throw Error('installer')}
    setTimeout(()=>app.quit(),200);return {ok:true};
   }
   check(['update','auto','teacher','legacy','manual','join','enter','preparePC'].includes(mode),'format');
   const writing=mode!=='update';
   if(writing){
    check(safeStorage.isEncryptionAvailable(),'storage');
    check(mode==='legacy'?previous:state==='empty','conflict');
   }
   let ready,client,invitation,linked=false,driveEnabled=false,files,fileError;
   const stay=mode==='auto'&&input?.stay===true;
   if(mode==='auto'){input={...input};delete input.stay}
   if(mode==='join'){
    const p=await pick('담당자에게 받은 학교 초대 파일 선택',false,true);
    invitation=await unseal(readJoin(p),String(input?.code||''));
    const {doc,email}=invitation;
    check(await ask(doc.name+'에 연결할까요?',email+'\n학교 서버 '+doc.server.project+'.supabase.co\n담당자에게 확인한 학교와 주소가 맞을 때만 계속하세요. 이 PC에서 로그인이 유지됩니다.','본인 확인 후 연결'),'cancel');
   }
   if(mode==='auto'){
    check(selected?.grant,'consent');
    selected.grant.check(JSON.parse(schoolFile(JSON.stringify({...input,clientId:selected.client.id})).data));
    selectedPath(selected,'installed');
   }
   let chosen;
   if(mode==='enter'){
    chosen=readySchool();checkPresented(chosen);
   }
   if(mode==='teacher'||mode==='legacy'||mode==='preparePC'){
    if(previous)({school:ready,client}=config.oldSchool());
    else{
     const files=await pick('학교 설정과 데스크톱 앱 JSON 선택 · 순서 무관',true);
     if(files.length===1)files.push(await pick('나머지 JSON 파일 선택'));
     ({school:ready,client}=matchPair(files));
    }
    if(!client)client=desktop(await pick('같은 학교의 Google 데스크톱 앱 JSON 선택'));
    check(client.id===JSON.parse(ready.data).clientId,'mismatch');
   }else if(mode==='manual'){
    client=desktop(await pick('Google 데스크톱 앱 원본 선택'));
    ready=schoolFile(JSON.stringify({...input,clientId:client.id}));
   }
   if(mode==='preparePC'){
    chosen=preparation(ready.data,client);
    check(!readySchool(),'conflict');
    check(await ask(chosen.doc.name+' · 교직원 로그인 준비',chosen.doc.server.project+'.supabase.co\n학교 연결 정보만 이 Windows 사용자에게 암호화해 보관합니다. 교직원은 마법사에서 본인 AIEP로 로그인하세요.','준비하기'),'cancel');
    ready=null;
   }
   if(ready)check(await ask('이 Windows 사용자에게 학교 설정을 적용할까요?',ready.review+'\n로그인과 서버 사용 승인은 별도로 진행해요.','적용하고 계속'),'cancel');
   check(active(),'cancel');
   progress('GitHub에서 최신 정식판 확인 중');
   const target=await ensure({current,temp:app.getPath('temp'),signal,
    confirm:async(a,b)=>ask('업무 대시보드 v'+a.v+'을 설치할까요?',
     (b?'설치된 버전 v'+b.v+' → v'+a.v:'이 Windows 사용자에게 설치해요.')+
     '\nGitHub 공개 설치 파일 · '+Math.ceil(a.size/1048576)+' MB\n학교 자료는 보내지 않아요. 서명되지 않은 파일일 수 있으니 학교의 실행 정책을 따라 주세요.','정식판 설치'),
    progress:(label,pct,running)=>{installing=!!running;progress(label,pct)}});
   installing=false;
   check(active(),'cancel');
   if(!writing)return {ok:true,version:target.v,state};
   checkFormat(target);
   function install(data,reg,fresh){
    const now=current();
    check(active()&&now?.v===target.v&&now.file===target.file&&config.state()===state,'changed');
    checkFormat(now);
    linked=!!fresh;
    return config.install(data,reg,previous,fresh);
   }
   if(mode==='preparePC'){
    check(config.state()==='empty'&&!readySchool(),'changed');
    enrollment.write(chosen);
    return {ok:true,...presentSchool(chosen)};
   }
   if(mode==='enter'){
    checkPresented(readySchool());
    progress('본인 AIEP와 학교 승인 상태 확인 중');
    await enter(chosen,{...io,install});
    enrollment.clear();presented=null;
    return {ok:true,connected:true,verified:true,version:target.v,linked};
   }
   if(invitation){
    progress('초대받은 교직원 AIEP와 서버 승인 확인 중');
    await accept(invitation,{...io,install});
   }else if(ready)install(ready.data,client);
   else{
    const current=selected;
    check(current?.grant,'consent');
    current.grant.check({...input,clientId:current.client.id});
    const result=await provision(input,{store,signal,active,progress,stay,
     finishDrive:(...args)=>connectFiles(...args,current.grant),
     open:url=>shell.openExternal(url),connect:ref=>connectOwner(io,ref),
     pick:async()=>{
      check(current===selected&&Date.now()-selected.at<=900000,'files');
      return ['installed','web'].map(kind=>selectedPath(selected,kind));
     },
     choose:async names=>{
      if(!names.length||names.length>8)return -1;
      return (await dialog.showMessageBox(win,{message:'학교 전용 무료 조직을 고르세요.',buttons:['취소',...names.map(s=>s.replace(/[\p{C}&]/gu,' ').slice(0,60))],
       noLink:true,defaultId:0,cancelId:0})).response-1;
     },
     confirm:p=>{current.grant.check({...input,clientId:current.client.id});return ask(p.continuing?'이 학교의 설정을 이어서 할까요?':'새 무료 서버를 만들까요?',
      [p.school+' · '+p.admin+' 한 명만 최초 관리자','Google 프로젝트 '+p.google,
       'Supabase '+p.org.replace(/[\p{C}]/gu,' ')+' / '+p.project+' · 서울 Free',
       '사전 등록 '+(p.count-1)+'명은 본인 인증 후 자동 입장합니다. 명단에 없으면 관리자 승인이 필요합니다.',
       stay?'이 PC에서 관리자 로그인을 유지합니다.':'로그인은 정식판을 열 때 다시 진행합니다.',
       '추가 결제는 하지 않아요. DB 암호는 무작위 생성 후 보관하지 않아요. 중단해도 생성된 서버는 남아요.'].join('\n'),
      p.continuing?'계속 설정':'서버 만들고 연결')},install});
    if(!result.ok)return {error:result.message,reason:result.code};
    if(active())preparedForPC={source:config.local().data,until:Date.now()+300000};
    driveEnabled=result.drive;files=result.files;
    if(result.fileReason==='consent')fileError='학교 서버는 연결됐어요. 공용 계정 동의 시간이 지나서 공유 폴더와 시트 연결 점검이 필요해요.';
    else if(result.fileReason)fileError=Object.hasOwn(problems,result.fileReason)?problems[result.fileReason]:problems.drive;
   }
   clear();
   try{draftFile.clear()}catch{}
   return {ok:true,version:target.v,connected:true,drive:driveEnabled,files,fileError,week:mode==='auto'?'ready':undefined,verified:!!invitation||mode==='auto',linked};
  }catch(err){
   const reason=signal.aborted?'cancel':err.message;
   if(err.name==='TimeoutError'||err instanceof TypeError&&err.message==='fetch failed')return {error:problems.network,reason:"network"};
   return {reason:Object.hasOwn(problems,reason)?reason:"check",error:(Object.hasOwn(problems,reason)&&problems[reason])||(['teacher','manual','legacy'].includes(mode)?problems.file:problems.network)};
  }finally{job=null;installing=false}
 });
 win.loadFile(entry);
}
if(!app.isPackaged||process.platform!=='win32'){app.quit()}
else{
 // 정식판과 같은 Windows 사용자 보호 저장소를 사용한다. 마법사의 웹 콘텐츠는 별도 메모리 파티션에만 둔다.
 const home=path.join(app.getPath('appData'),product);
 fs.mkdirSync(home,{recursive:true});
 app.setPath('userData',home);
 if(!app.requestSingleInstanceLock()){
  dialog.showErrorBox('학교 설치 마법사','업무 대시보드와 설치 마법사를 모두 닫고 다시 열어 주세요.');app.quit();
 }else{
  app.whenReady().then(wizard);
  app.on('window-all-closed',()=>app.quit());
 }
}
