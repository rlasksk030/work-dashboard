'use strict';
// 학교별 설정, 로그인 사용자와 Google의 실제 파일 권한을 모두 확인합니다.
// 계정 토큰, 임의의 URL, 다른 대시보드 자료는 화면과 주고받지 않습니다.
const {launchWorkspace}=require('./sheet-workspace.cjs');
const {schoolFiles}=require('./school-files.cjs');
const {schoolSurveys}=require('./school-surveys.cjs');
const {safeFolder}=require('./school-safe.cjs');
const {sheetView,inputMode,cellText,range:viewRange,FIELDS:VIEWFIELDS}=require('./sheet-view.cjs');
const {temporary,leads}=require('./school-login.cjs');
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/';
const MIME = 'application/vnd.google-apps.spreadsheet';
const validId = s => typeof s==='string' && /^[A-Za-z0-9_-]{10,180}$/.test(s);
const fail = code => { throw Object.assign(new Error(code),{code}); };
const keys = 'id,name,parents,driveId,ownedByMe,owners(emailAddress),mimeType,trashed,version,capabilities(canEdit,canShare,canTrash),appProperties,writersCanShare';
const driveParams = {supportsAllDrives:true};
const title = s => {
  if (typeof s!=='string'|| !s.trim() || s.length>160 || /[\x00-\x1f]/.test(s)) fail('name');
  return s.trim();
};
function audience(cfg, user, choice) {
  if (!choice || !['private','all','some'].includes(choice.scope) || !Array.isArray(choice.people)) fail('people');
  const staff = [...cfg.members.keys()].filter(m=>m!==user.email);
  const targets = [...new Set(choice.people)];
  if (targets.some(m=>!staff.includes(m)) || targets.length!==choice.people.length ||
      (choice.scope==='private' && targets.length) || (choice.scope!=='private' && !targets.length && !(cfg.sharedDriveManager && choice.scope==='all')) ||
      (choice.scope==='all' && targets.length!==staff.length)) fail('people');
  return targets;
}
function grid(rows) {
  if (!Array.isArray(rows) || rows.length>2000) fail('size');
  let width=1;
  const data=rows.map(row=>{
    if (!Array.isArray(row) || row.length>100) fail('size');
    width=Math.max(width,row.length);
    return row.map(value=>{
      if (!['string','boolean','number'].includes(typeof value) || String(value).length>50000) fail('size');
      return String(value);
    });
  });
  if (width*data.length>20000 || JSON.stringify(data).length>850000) fail('size');
  if (!data.length) data.push([]);
  for (const row of data) while(row.length<width) row.push('');
  return data;
}
function compact(rows) {
  const all=rows.map(row=>{ const r=row.slice();while(r.length&&!r.at(-1)) r.pop();return r; });
  while (all.length&&!all.at(-1).length) all.pop();
  return JSON.stringify(all);
}
// 구글에서 바뀐 칸은 유지하고, 이 PC에서 바꾼 칸만 요청합니다.
// 겹치거나 삭제 대상이 달라진 경우 전체 요청을 보류합니다.
function plan(base, local, remote, deletes=[]) {
  const before=grid(base.rows), mine=grid(local.rows), other=grid(remote.rows);
  const sheetId=remote.tab, requests=[];
  let height=remote.height, width=remote.width;
  if (!Array.isArray(deletes)||deletes.length>2100||base.tab!==sheetId) fail('tab');
  if (deletes.length && (base.height!==remote.height || base.width!==remote.width || compact(before)!==compact(other))) return {conflict:true};
  const changedElsewhere=compact(before)!==compact(other);
  if (changedElsewhere && (before.length!==other.length || before[0].length!==other[0].length) &&
      compact(before)!==compact(mine) && compact(mine)!==compact(other)) return {conflict:true};
  for (const d of deletes) {
    const isRow=d.axis==='row', i=d.index;
    if ((!isRow && d.axis!=='col') || !Number.isInteger(i) || i<(isRow?1:0) || i>=(isRow?2000:100)) fail('size');
    if(i>=(isRow?height:width)) continue;
    if((isRow?height:width)<=1) fail('size');
    requests.push({deleteDimension:{range:{sheetId,dimension:isRow?'ROWS':'COLUMNS',startIndex:i,endIndex:i+1}}});
    for (const arr of [before,other]) {
      if (isRow) arr.splice(i,1); else arr.forEach(r=>r.splice(i,1));
    }
    if (isRow) height--; else width--;
  }
  if (mine.length>height) requests.push({appendDimension:{sheetId,dimension:'ROWS',length:mine.length-height}});
  if (mine[0].length>width) requests.push({appendDimension:{sheetId,dimension:'COLUMNS',length:mine[0].length-width}});
  const merged=grid(other);
  // 칸은 자리(몇째 줄, 몇째 칸)로 견준다. 그 사이 구글에서 줄이나 칸의 차례가 바뀌었으면(정렬, 끼워 넣기) 같은 자리가 다른 사람의 줄이다.
  // 내가 고친 칸이 있는 줄·칸이 옮겨졌거나 그 줄의 이름(첫 칸)·칸의 머리글(첫 줄)이 달라졌으면 쓰지 않고 보류한다.
  const line=(arr,r)=>JSON.stringify(arr[r]||[]), column=(arr,c)=>JSON.stringify(arr.map(row=>row[c]??''));
  const moved=(at,size,read)=>{
    const was=read(before,at), now=read(other,at);
    if (was===now) return false;
    for (let k=0;k<size;k++) if (k!==at && read(before,k)!==read(other,k) && (read(other,k)===was || read(before,k)===now)) return true;
    return false;
  };
  // 줄의 이름이 첫 칸이 아닐 수도 있다(응답 | 담당). 내가 고치지 않은 칸들이 지금은 다른 줄과 더 많이 맞으면 그 줄이 옮겨진 것이다.
  // 정렬하면서 다른 칸까지 고쳐 줄이 글자 그대로 남지 않았을 때도 이것으로 잡는다. 칸(세로)도 같은 방법으로 본다.
  // 줄(strict)은 더 엄하게 본다. 담당 열만 정렬했거나 담당자를 다른 사람으로 바꿨으면 그 줄이 아직 같은 사람의 줄인지 알 수 없다.
  // 누구의 줄인지 말해 주는 칸(머리글이 담당·이름·학년 같은 칸)이 달라졌거나, 내가 건드리지 않은 칸의 절반 이상이 달라졌거나,
  // 다른 줄이 그만큼 맞으면(동점) 쓰지 않는다. 비고처럼 다른 칸 하나를 누가 고친 것은 전처럼 함께 살린다.
  const IDENT=/^(?:담당|담당자|담당교사|성명|이름|교사|교사명|대상|대상자|신청자|제출자|작성자|학년|반|학년반|번호|부서|소속|업무|직위|아이디|이메일|메일)$/;
  const names=k=>{for(let r=0;r<before.length;r++)if(IDENT.test(String(before[r]?.[k]??'').replace(/\s/g,'')))return true;return false};
  const strayed=(at,size,span,cell,mineAt,strict)=>{
    const own=[];
    for (let k=0;k<span;k++) { const v=cell(before,at,k); if (v!=='' && mineAt(k)===v) own.push([k,v]); }
    if (!own.length) return false;
    const score=j=>own.reduce((n,[k,v])=>n+(cell(other,j,k)===v),0), here=score(at);
    if (here===own.length) return false;
    if (strict) {
      if (here*2<=own.length || own.some(([k,v])=>cell(other,at,k)!==v && names(k))) return true;
      for (let j=0;j<size;j++) if (j!==at && score(j)>=here) return true;
      return false;
    }
    for (let j=0;j<size;j++) if (j!==at && score(j)>here) return true;
    return false;
  };
  const rowCell=(arr,r,c)=>arr[r]?.[c]??'', colCell=(arr,c,r)=>arr[r]?.[c]??'';
  const rowsMoved=new Map(), colsMoved=new Map();
  const safe=(r,c)=>{
    if (!changedElsewhere) return true;
    const tall=Math.max(before.length,other.length), wide=Math.max(before[0].length,other[0].length);
    if (!rowsMoved.has(r)) rowsMoved.set(r,moved(r,tall,line) || strayed(r,tall,wide,rowCell,k=>mine[r]?.[k]??'',true));
    if (!colsMoved.has(c)) colsMoved.set(c,moved(c,wide,column) || strayed(c,wide,tall,colCell,k=>mine[k]?.[c]??''));
    if (rowsMoved.get(r) || colsMoved.get(c)) return false;
    // 줄의 이름(첫 칸)·칸의 머리글(첫 줄)이 달라졌어도 보류한다. 그 칸 자체를 고치는 것은 칸끼리의 견줌(아래)으로 충분하다.
    return (c===0||(before[r]?.[0]??'')===(other[r]?.[0]??'')) && (r===0||(before[0]?.[c]??'')===(other[0]?.[c]??''));
  };
  for (let r=0;r<mine.length;r++) {
    if (!merged[r]) merged[r]=[];
    let span;
    for (let c=0;c<mine[r].length;c++) {
      const a=before[r]?.[c]??'', b=mine[r][c], g=other[r]?.[c]??'';
      if (a===b || b===g) { span=null; continue; }
      if (g!==a || !safe(r,c)) return {conflict:true};
      if (!span) {
        span=[];
        requests.push({updateCells:{start:{sheetId,rowIndex:r,columnIndex:c},rows:[{values:span}],fields:'userEnteredValue'}});
      }
      // 문자열로 써서 붙여넣은 수식을 실행하지 않고 다른 칸의 서식과 수식을 유지합니다.
      span.push(b===''?{}:{userEnteredValue:{stringValue:b}});
      merged[r][c]=b;
    }
  }
  for (const r of merged) for (let c=0;c<Math.max(r.length,mine[0].length);c++) r[c]??='';
  let name=remote.name;
  if (local.name!==base.name && local.name!==name) {
    if (name!==base.name) return {conflict:true};
    name=title(local.name);
    requests.push({updateSpreadsheetProperties:{properties:{title:name},fields:'title'}});
  }
  if (requests.length>3000) fail('size');
  return {requests,rows:grid(merged),name,height:Math.max(height,mine.length),width:Math.max(width,mine[0].length)};
}
// 월별 주간업무 표의 날짜 줄과 업무 구분이 하나로 정해질 때만 그 칸에 한 줄 추가한다.
function weekSlot(rows,event){
  const clean=s=>String(s??'').replace(/\s/g,'');
  const [y,m,d]=event.event_date.split('-').map(Number),day=new Date(Date.UTC(y,m-1,d));
  const wd='일월화수목금토'[day.getUTCDay()];
  const section={업무:/^(?:교육활동|교육업무|업무|학교업무|주간업무|일정)$/,출장:/^(?:출장|복무|출장및복무|출장·복무)$/,참고:/^(?:특별사항|참고사항|주요참고사항|참고)$/}[event.section||'업무'];
  if(!section||day.toISOString().slice(0,10)!==event.event_date)fail('tab');
  const dates=s=>clean(s).match(/^(?:(20\d\d)[.년/-])?(?:(\d{1,2})[.월/-])?(\d{1,2})일?\.?(?:\(?([일월화수목금토])(?:요일)?\)?)?$/);
  let header=[],hits=[];
  for(let i=0;i<rows.length;i++){
    const r=rows[i],a=clean(r[0]);
    if(/^[일월](요일)?$/.test(clean(r[1]))&&/^[월화](요일)?$/.test(clean(r[2])))header=r.map(s=>clean(s)[0]);
    if(!/^(구분|날짜|일자|요일)$/.test(a))continue;
    const labels=r.map(dates);
    for(let c=1;c<labels.length;c++){
      const z=labels[c];if(!z||+z[3]!==d||z[1]&&+z[1]!==y||z[2]&&+z[2]!==m)continue;
      if(z[4]&&z[4]!==wd||header[c]&&header[c]!==wd)continue;
      if(!z[4]&&!header[c]&&!z[2])continue;
      for(let j=i+1;j<rows.length;j++){
        const h=clean(rows[j][0]);
        if(/^(구분|날짜|일자|요일)$/.test(h)||/입력방법/.test(h))break;
        if(section.test(h))hits.push({row:j,col:c,dayRow:i})
      }
    }
  }
  if(hits.length!==1)fail('tab');
  const {row,col,dayRow}=hits[0],before=String(rows[row]?.[col]??'');
  const line=[event.title,event.target,event.time_text||event.event_time?.slice(0,5),event.place,event.owner,event.note]
    .map(v=>String(v||'').trim()).filter(Boolean).join(' / ');
  if(!line||/[\x00-\x1f]/.test(line)||line.length>400)fail('size');
  const lines=before.split(/\r?\n/).map(t=>t.replace(/^\s*\d+[.)]\s*/,'').trim());
  if(lines.includes(line))return {already:true};
  if(lines.some(s=>s===event.title||s.startsWith(event.title+' / ')))fail('changed');
  const value=before+(before&&!before.endsWith('\n')?'\n':'')+line;
  if(value.length>2000)fail('size');
  return {row,col,dayRow,before,value}
}
const folderOps=['downloadFile','folderFiles','makeFolder','uploadFile','forgetUpload','renameItem','trashItem','restoreItem'];
function schoolSheets({login,user,signal,active,approved,openExternal,saveDownload,refreshFor=0,send=fetch}) {
  let access, pending, storagePolicy, began;
  const locks=new Set();
  function check(){
    const cfg=login.readConfig(), member=cfg?.members.get(user.email);
    if (signal.aborted || !active() || !(user.expires>Date.now()) || !member || cfg.clientId!==user.clientId ||
        cfg.school!==user.school || (member.subject && member.subject!==user.subject)) fail('account');
    // 공용 계정은 설정의 관리자이면서 지금 역할도 관리자인 사람만 씁니다. 둘이 다르면 교사로 다룹니다(자기 계정).
    const manager=!!cfg.sharedDriveManager && leads(cfg,user);
    // 이 연결을 연 뒤에 그 처지가 달라지면(권한을 넘겼거나 받았으면) 이어 쓰지 않습니다. 프로그램이 바뀐 역할로 연결을 새로 엽니다.
    began??=manager;
    if(began!==manager)fail('account');
    const policy=JSON.stringify([cfg.sharedFolder,cfg.sharedDriveManager,manager]);
    storagePolicy??=policy;
    if(storagePolicy!==policy)fail('folder');
    if(approved){
      const allowed=approved();
      if(!allowed.has(user.email))fail('account');
      return {...cfg,members:new Map([...cfg.members].filter(([email])=>allowed.has(email)))};
    }
    return cfg;
  }
  const managerMode=cfg=>!!cfg.sharedDriveManager && leads(cfg,user);
  async function token(connect=false) {
    const cfg=check(),manager=managerMode(cfg);
    if (!cfg.sheets) fail('disabled');
    if (!connect && access?.until>Date.now()) return access;
    if (!pending) {
      pending=login.fileToken(user,connect,signal,manager).then(t=>{check();access=t;return t;})
        // 인터넷이 잠깐 안 되는 것(network)과 연결이 해제된 것(connect)을 나눈다. 앞의 것은 보관한 연결이 그대로다.
        .catch(e=>fail(temporary(e)?'network':'connect')).finally(()=>{pending=null;});
    }
    return pending;
  }
  // 구글이 403으로 답해도 ‘요청이 잠깐 몰림’이나 학교 망의 차단 화면(HTML)은 권한이 없는 것이 아니다.
  async function crowded(res){
    if(/html/i.test(res.headers?.get?.('content-type')||''))return true;
    try{
      const {error}=await res.json();
      return [error?.status,...(error?.errors||[]).map(x=>x.reason)].some(x=>
        ['rateLimitExceeded','userRateLimitExceeded','sharingRateLimitExceeded','backendError','RESOURCE_EXHAUSTED'].includes(x));
    }catch{return false}
  }
  async function driveRequest(url,method,body,headers,guard,resumable=false,again=false) {
    const t=await token();
    if(!t)fail('connect');
    if(!check().sheets)fail('disabled');
    guard?.();
    let res;
    try {
      res=await send(url,{method,redirect:resumable?'manual':'error',
        headers:{Authorization:'Bearer '+t.key,...headers},body,
        signal:AbortSignal.any([signal,AbortSignal.timeout(resumable?120000:20000)])});
    } catch { fail('network'); }
    if(!check().sheets)fail('disabled');
    guard?.();
    // 401은 한 시간짜리 사용권만 만료된 것일 수 있다(처리되지 않은 요청이라 다시 보내도 겹치지 않는다).
    // 보관한 연결로 사용권을 새로 받아 한 번만 다시 보내고, 그래도 거절하면 그때 연결이 풀린 것으로 본다.
    if(res.status===401){
      if(access===t)access=null;
      // 새 사용권으로도 401인데 답이 HTML이면 구글이 아니라 학교 망의 차단 화면이다.
      if(again)fail(/html/i.test(res.headers?.get?.('content-type')||'')?'network':'connect');
      return driveRequest(url,method,body,headers,guard,resumable,true);
    }
    if(resumable&&method==='PUT'&&[308,404].includes(res.status))return res;
    if(res.status===403&&await crowded(res))fail('network');
    if(res.status===403||res.status===404)fail('permission');
    if(res.status===409)fail('duplicate');
    if(res.status===429||res.status>=500)fail('network');
    if(!res.ok)fail('rejected');
    return res;
  }
  async function api(path,params={},method='GET',body,multipart,guard) {
    const url=new URL(path);
    url.search=new URLSearchParams(params);
    const res=await driveRequest(url,method,multipart?body:JSON.stringify(body),
      {'Content-Type':multipart||'application/json'},guard);
    if(res.status===204)return {};
    return res.json();
  }
  // 공유 드라이브의 상속 권한은 파일에서 좁힐 수 없습니다. 승인 명단 밖의 사람이나
  // 그룹·도메인·전체 공개 권한이 하나라도 있으면 만들지 않습니다(outsider).
  // 명단의 선생님이 아직 드라이브에 들어오지 않은 것은 막지 않습니다. 그 선생님만 못 볼 뿐
  // 밖으로 새는 것이 아니고, 한 명이 빠졌다고 모두가 못 쓰게 되던 것을 풀었습니다(v0.1.48).
  let rootWaiting=[];
  // 학교 공유 폴더는 구글 '공유 드라이브' 안의 폴더일 수도, 일반 드라이브(내 드라이브)의 폴더일 수도 있습니다(나나 요청 2026-12-23).
  // 어느 쪽이든 그 폴더 바로 아래에 있고, 폴더와 파일의 공유 대상이 승인 명단 안일 때만 학교 자료로 봅니다.
  const teamFile=f=>!!(check().sharedFolder && f.parents?.includes(check().sharedFolder));
  // 목록을 물을 범위: 공유 드라이브면 그 드라이브, 일반 드라이브면 연결한 계정이 볼 수 있는 곳.
  const within=driveId=>driveId?{corpora:'drive',driveId,includeItemsFromAllDrives:true}:{corpora:'user'};
  async function teamAccess(id,personal=false){
    if(!validId(id))fail('folder');
    const {permissions,nextPageToken}=await api(DRIVE+'/'+id+'/permissions',{
      ...driveParams,pageSize:100,fields:'nextPageToken,permissions(type,role,emailAddress,deleted)'});
    const cfg=check(),staff=new Set();
    let managerFound=false;
    if(nextPageToken||!permissions?.length)fail('folder');
    for(const row of permissions){
      const email=row.emailAddress?.toLowerCase();
      if(row.deleted||row.type!=='user'||!email)fail('outsider');
      if(email===cfg.sharedDriveManager){
        // 공유 드라이브에서는 공용 계정이 '관리자'여야 합니다. 일반 드라이브 폴더에서는 주인이거나 편집자이면 됩니다.
        const loose=personal||id!==cfg.sharedFolder;
        if(!(['organizer','owner'].includes(row.role)||loose&&row.role==='writer')||managerFound)fail('manager');
        managerFound=true;
        continue;
      }
      if(!cfg.members.has(email))fail('outsider');
      if(!['writer','fileOrganizer','organizer','owner'].includes(row.role))fail('staffRole');
      staff.add(email);
    }
    if(cfg.sharedDriveManager&&!managerFound)fail('manager');
    // 아직 드라이브에 들어오지 않은 명단의 선생님(주소는 관리자에게만 돌려줍니다).
    const waiting=[...cfg.members.keys()].filter(email=>!staff.has(email));
    if(id===cfg.sharedFolder)rootWaiting=waiting;
    return waiting;
  }
  async function checkDestination(id) {
    // 앱은 이 앱으로 만들거나 고른 파일만 봅니다. 드라이브에서 직접 만든 학교 폴더는
    // 구글 선택 창에서 한 번 연결해야 보입니다. 그 전의 거절은 연결 안내로 바꿉니다.
    const folder=await api(DRIVE+'/'+id,{...driveParams,fields:'id,driveId,mimeType,trashed,capabilities(canAddChildren)'})
      .catch(e=>{if(e?.code==='permission'&&id===check().sharedFolder)fail('pickFolder');throw e;});
    if(folder.id!==id||folder.trashed||folder.mimeType!=='application/vnd.google-apps.folder')fail('folder');
    if(!folder.capabilities?.canAddChildren)fail('noAdd');
    await teamAccess(id,!folder.driveId);
    // 일반 드라이브의 폴더는 빈 값으로 돌려줍니다.
    return folder.driveId||'';
  }
  const files=schoolFiles({api,driveRequest,saveDownload,check,checkDestination,teamAccess,within,base:DRIVE});
  const surveys=schoolSurveys({api,check,checkDestination,teamAccess,within,base:DRIVE,sheets:SHEETS,user});
  function allowed(f) {
    const cfg=check();
    return validId(f.id) && !f.trashed && f.mimeType===MIME && !['survey','safelog'].includes(f.appProperties?.wdKind) &&
      (teamFile(f) || !f.driveId && !cfg.sharedDriveManager && (f.ownedByMe || f.owners?.some(o=>cfg.members.has(o.emailAddress?.toLowerCase()))));
  }
  function summary(f) {
    const managed=!!(!f.driveId && !teamFile(f) && f.ownedByMe && f.appProperties?.wdSchool===user.school &&
      f.writersCanShare===false && f.capabilities?.canShare);
    return {id:f.id,name:f.name,team:teamFile(f),editable:!!f.capabilities?.canEdit,managed,
      // 학교 폴더의 시트도 구글이 허락한 사람(만든 사람·폴더 관리자)은 휴지통으로 보낼 수 있다. 휴지통에서 30일 안에 되살릴 수 있다.
      trashable:(managed||teamFile(f))&&!!f.capabilities?.canTrash};
  }
  async function meta(id){
    if(!validId(id)) fail('permission');
    const f=await api(DRIVE+'/'+id,{...driveParams,fields:keys});
    if(f.id!==id||!allowed(f))fail('permission');
    if(teamFile(f))await teamAccess(id);
    return f;
  }
  async function list(q) {
    const files=[],cfg=check();
    // 공용 계정을 지정한 학교에서는 내 드라이브를 검색하지 않습니다.
    const shared=cfg.sharedDriveManager?within(await checkDestination(cfg.sharedFolder)):{};
    if(cfg.sharedDriveManager)q="'"+cfg.sharedFolder+"' in parents"+(q?' and '+q:'');
    let pageToken;
    do {
      const res=await api(DRIVE,{...driveParams,...shared,includeItemsFromAllDrives:true,pageSize:100,
        q:"trashed = false and mimeType = '"+MIME+"'"+(q?' and '+q:''),
        fields:'nextPageToken,files('+keys+')',...(pageToken?{pageToken}:{})});
      files.push(...(res.files||[]).filter(allowed));
      pageToken=res.nextPageToken;
    } while(pageToken && files.length<1000);
    return files;
  }
  async function snapshot(f,tab){
    const url=SHEETS+f.id;
    const doc=await api(url,{fields:'properties(title),sheets(properties(sheetId,title,sheetType,hidden,gridProperties(rowCount,columnCount)))'});
    const tabs=doc.sheets.map(s=>s.properties).filter(p=>p.sheetType==='GRID'&&!p.hidden);
    const p=tab==null?tabs[0]:tabs.find(t=>t.sheetId===tab);
    if(!p)fail('tab');
    const range="'"+p.title.replace(/'/g,"''")+"'";
    const vals=await api(url+'/values/'+encodeURIComponent(range),{valueRenderOption:'FORMULA'});
    return {...summary(f),name:doc.properties.title,tab:p.sheetId,tabName:p.title,
      height:p.gridProperties.rowCount,width:p.gridProperties.columnCount,
      tabs:tabs.map(t=>({tab:t.sheetId,name:t.title})),rows:grid(vals.values||[])};
  }
  async function share(f,choice,previous) {
    if(!summary(f).managed) fail('permission');
    const path=DRIVE+'/'+f.id+'/permissions';
    const permissions=await api(path,{...driveParams,pageSize:100,fields:'nextPageToken,permissions(id,type,role,emailAddress,deleted)'});
    if (permissions.nextPageToken || !Array.isArray(permissions.permissions)) fail('acl');
    const users=permissions.permissions.filter(p=>p.role!=='owner');
    if(users.some(p=>p.type!=='user'||p.role!=='writer'||!p.emailAddress||p.deleted||!/^[a-zA-Z0-9_-]+$/.test(p.id))) fail('acl');
    const current=users.map(p=>p.emailAddress.toLowerCase()).sort();
    if(!choice) return current;
    if(!Array.isArray(previous)||JSON.stringify(current)!==JSON.stringify([...previous].sort())) fail('acl');
    const next=audience(check(),user,choice);
    // 한 번에 한 권한만 바꾸고 부분 실패 시 목록을 다시 읽도록 합니다.
    for(const p of users) if(!next.includes(p.emailAddress.toLowerCase()))
      await api(path+'/'+p.id,driveParams,'DELETE');
    for(const emailAddress of next) if(!current.includes(emailAddress)) {
      audience(check(),user,choice);
      await api(path,{...driveParams,sendNotificationEmail:false},'POST',{type:'user',role:'writer',emailAddress});
    }
    return next;
  }
  // 시작 링크는 렌더러가 주장한 값이 아니라 현재 계정의 서버 명단에서 대조합니다.
  async function requireAssignment(id) {
    // 계정의 역할과 서버의 역할이 같아야 합니다. 설정의 관리자와 지금 역할이 다른 사람은 교사 자리에서 자기 시작 링크만 엽니다.
    const cfg=check();
    if(!validId(id)||!cfg.sharedDriveManager||!['admin','teacher'].includes(user.role)||!cfg.members.has(user.email)||
       user.team?.role!==user.role||typeof user.team.dispatch!=='function')fail('permission');
    let result;
    try{result=await user.team.dispatch('sheetLinks')}catch{fail('network')}
    check();
    if(!result?.links?.some(link=>link.id===id))fail('permission');
  }
  async function tabNames(f,externalOnly=false) {
    const info=await api(SHEETS+f.id,{fields:'sheets(properties(sheetId,title,sheetType,hidden))'});
    const tabs=info.sheets.map(s=>s.properties).filter(p=>p.sheetType==='GRID'&&!p.hidden)
      .map(p=>({tab:p.sheetId,name:p.title}));
    return {book:{id:f.id,name:f.name,tabs,...(externalOnly?{externalOnly:true}:{})}};
  }
  async function linkedFile(id) {
    await requireAssignment(id);
    let f;
    try{
      f=await api(DRIVE+'/'+id,{...driveParams,fields:'id,name,driveId,parents,mimeType,trashed,appProperties,capabilities(canEdit)'});
    }catch(e){
      if(e.code==='permission')fail('pickerRequired');
      throw e;
    }
    if(f.id!==id||f.trashed||f.mimeType!==MIME||['survey','safelog'].includes(f.appProperties?.wdKind))fail('permission');
    if(f.driveId||teamFile(f)){
      if(!teamFile(f))fail('folder');
      await teamAccess(id);
    }
    return f;
  }
  async function linkedTabs(id) {
    const f=await linkedFile(id);
    // 공유 드라이브 밖의 지정 문서는 탭 목록과, 화면에 보여 줄 한 탭(linkedView)만 읽습니다.
    const result=await tabNames(f,!teamFile(f));
    check();
    return result;
  }
  // 주간업무 시트는 서버에서 지정한 문서이거나, 관리자가 설정에서 주소로 연결한 구글 시트입니다.
  // 학교 공유 폴더 밖에 있던 시트(원래 쓰던 시트)는 관리자가 구글 화면에서 그 시트 한 개를 직접 골라 준 뒤에만 읽힙니다.
  async function chosenFile(id) {
    if(!validId(id))fail('permission');
    let f;
    try{f=await api(DRIVE+'/'+id,{...driveParams,fields:keys})}
    catch(e){if(e.code==='permission')fail('weeklyPick');throw e}
    if(f.id!==id||f.trashed||f.mimeType!==MIME||['survey','safelog'].includes(f.appProperties?.wdKind))fail('weeklyKind');
    if(teamFile(f))await teamAccess(id);
    return f;
  }
  async function weeklyBook(id) {
    try{return {...await linkedTabs(id),assigned:true}}
    catch(e){if(e.code!=='permission')throw e}
    const f=await chosenFile(id);
    return {...await tabNames(f,!teamFile(f)),assigned:false};
  }
  // 구글의 파일 선택 화면에서 고른 계정이 지금 연결된 학교 계정과 같은지 확인합니다.
  async function grant(target,dir) {
    const cfg=check();
    // 기존 학교 인증이 살아 있고 사용자와 선택 계정이 같을 때만 원래 세션으로 다시 조회합니다.
    const original=await token();
    if(!original)fail('connect');
    let picked;
    try{picked=await login.pickFile(user,signal,target,dir)}catch{fail('picker')}
    check();
    const account=managerMode(cfg)?cfg.sharedDriveManager:user.email;
    if(picked.account!==account||!picked.key)fail('account');
    const url=new URL('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
    let about;
    try{
      const res=await send(url,{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+picked.key},
        signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
      if(!res.ok)fail('permission');
      about=await res.json();
    }catch{fail('picker')}
    if(about?.user?.emailAddress?.toLowerCase()!==account||access!==original||original.until<=Date.now())fail('account');
    check();
  }
  // 본인에게 지정된 문서의 한 탭을 원본 모양으로 보여 줄 만큼만 읽습니다. 저장하지 않고 화면에만 보냅니다.
  async function linkedView(f,tab) {
    const sizes=await api(SHEETS+f.id,{fields:'sheets(properties(sheetId,sheetType,hidden,gridProperties(rowCount,columnCount)))'});
    const p=sizes.sheets?.find(s=>s.properties?.sheetId===tab)?.properties;
    if(!p||p.sheetType!=='GRID'||p.hidden)fail('tab');
    const doc=await api(SHEETS+f.id+':getByDataFilter',{fields:VIEWFIELDS},'POST',
      {dataFilters:[{gridRange:viewRange(tab,p.gridProperties)}],includeGridData:true});
    await requireAssignment(f.id);
    return sheetView(doc,tab,!!f.capabilities?.canEdit);
  }
  async function dispatch(op,x) {
    const cfg=check();
    if(op==='status'){
      // waiting: 인터넷이 잠깐 안 되어 확인하지 못했다. 화면은 ‘연결 안 됨’으로 굳히지 않고 다시 확인한다.
      let connected=false,waiting=false;
      if(cfg.sheets)try{connected=!!await token()}catch(e){waiting=e?.code==='network'}
      return {enabled:cfg.sheets,managerMode:managerMode(cfg),team:!!cfg.sharedFolder,schoolOnly:!!cfg.sharedDriveManager,folderId:cfg.sheets?cfg.sharedFolder:undefined,
        connected,waiting,staff:[...cfg.members.keys()].filter(m=>m!==user.email)};
    }
    if(op==='connect'){
      if(managerMode(cfg)!==(x.managerMode===true))fail('confirm');
      return {connected:!!await token(true)};
    }
    if(!cfg.sheets)fail('disabled');
    if(op==='linkedTabs')return linkedTabs(x.id);
    // 관리자가 설정에서 주간업무 시트를 연결할 때, 받을 수 있는 시트인지 확인하고 이름과 탭 목록만 돌려줍니다.
    if(op==='weeklyLink'){
      if(!managerMode(cfg)||user.role!=='admin'||user.team?.role!=='admin')fail('permission');
      if(x.confirmed!==true||x.managerMode!==true)fail('confirm');
      const {book}=await weeklyBook(x.id);
      return {book};
    }
    // 학교 공유 폴더 밖에 있던 시트: 브라우저의 구글 화면에서 그 시트 한 개를 골라 이 앱이 읽을 수 있게 합니다.
    if(op==='weeklyPick'){
      if(!managerMode(cfg)||user.role!=='admin'||user.team?.role!=='admin')fail('permission');
      if(x.confirmed!==true||x.managerMode!==true||!validId(x.id))fail('confirm');
      await grant(x.id,false);
      try{return {book:(await weeklyBook(x.id)).book}}
      catch(e){if(e.code==='weeklyPick')fail('picker');throw e}
    }
    // 관리자에게 지정됐거나 관리자가 연결한 주간업무에서 선택한 달의 표시값만 한 번 읽습니다.
    if(op==='weekly'||op==='weeklyAppend'){
      const append=op==='weeklyAppend',admin=managerMode(cfg)&&user.role==='admin'&&user.team?.role==='admin';
      if(!admin&&!append)fail('permission');
      if(x.confirmed!==true||!append&&x.managerMode!==true)fail('confirm');
      if(append){
        if(!user.team?.publishedWeek||!cfg.sharedDriveManager)fail('permission');
        if(!admin||!x.chosen)await requireAssignment(x.id);
      }
      const {year,month,tab,id}=x;
      if(!Number.isInteger(year)||year<2000||year>2100||!Number.isInteger(month)||month<1||month>12||!Number.isInteger(tab))fail('tab');
      const {book,assigned}=await weeklyBook(id);
      const years=book.name.match(/20\d{2}(?=\s*학년도)/g)||[];
      // 설정에서 직접 연결한 시트는 이름에 학년도가 없어도 받되, 적혀 있으면 그 학년도만 읽습니다.
      const chosen=x.chosen===true&&admin;
      if(chosen?(years.length>1||(years.length===1&&+years[0]!==year-Number(month<3))):
         (!/주간\s*업무/.test(book.name)||years.length!==1||+years[0]!==year-Number(month<3)))fail('permission');
      // ‘12월’ 탭이 하나 있으면 그것만 읽는다. 없으면 이름에 그 달이 들어 있는 탭(‘12월 2주’, ‘2026년 12월’) 가운데 고른 탭을 읽는다(화면의 weekTabs와 같은 규칙).
      const flatName=t=>String(t.name||'').replace(/\s+/g,'');
      const titles=[month+'월',...(month<3?['내년('+month+'월)']:[])];
      // ‘1월’과 ‘내년(1월)’이 함께 있으면 ‘내년’ 탭을 읽는다(화면의 weekTabs와 같은 규칙).
      const every=book.tabs.filter(t=>titles.includes(flatName(t))),next=every.filter(t=>flatName(t).startsWith('내년('));
      const exact=every.length>1&&next.length===1?next:every;
      if(exact.length>1)fail('tab');
      // 탭 이름에 해가 적혀 있으면 고른 달의 해와 같아야 한다(화면의 weekTabYearOk와 같은 규칙). ‘2026학년도’는 그 해 3월부터 이듬해 2월까지다.
      const yearOk=name=>{
        const full=y=>y.length===2?2000+ +y:+y;
        const school=[...name.matchAll(/(?:^|[^0-9])(20\d{2}|\d{2})학년도?/g)].map(m=>full(m[1]));
        // 고른 달 바로 앞에 붙은 해가 있으면 그 해만 본다(뒤에 학년도가 따로 적혀 있어도 달에 붙은 해가 먼저다). 해가 둘 이상인데 어느 해의 달인지 모르면 고르지 않는다(화면의 weekTabYearOk와 같은 규칙).
        const tied=[...name.matchAll(new RegExp('(?:^|[^0-9])(20\\d{2}|\\d{2})(?:년도?|[.\\-/])0?'+month+'월','g'))].map(m=>full(m[1]));
        if(tied.length)return tied.every(y=>y===year);
        if(school.length)return school.includes(year-Number(month<3));
        const years=[...new Set([...name.matchAll(/(?:^|[^0-9])(20\d{2})(?![0-9])/g)].map(m=>+m[1]).concat([...name.matchAll(/(?:^|[^0-9])(\d{2})년/g)].map(m=>2000+ +m[1])))];
        return !years.length||years.length===1&&years[0]===year};
      const loose=exact.length?exact:book.tabs.filter(t=>new RegExp('(?:^|[^0-9])0?'+month+'월').test(flatName(t))&&yearOk(flatName(t)));
      const match=loose.find(t=>t.tab===tab);
      if(!match)fail('tab');
      const title=match.name;
      // 탭 번호로 요청해 이름 변경·동명 탭 교체 중에도 다른 시트를 읽지 않습니다.
      const result=await api(SHEETS+id+'/values:batchGetByDataFilter',{},'POST',{
        dataFilters:[{gridRange:{sheetId:tab,startRowIndex:0,startColumnIndex:0,endColumnIndex:8}}],
        majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'
      });
      // 읽는 사이에 지정이 풀렸거나 공유 폴더 밖으로 옮겨졌으면 내용을 넘기지 않습니다.
      if(assigned)await requireAssignment(id);
      else await chosenFile(id);
      const range=result.valueRanges?.[0]?.valueRange;
      // 구글은 탭 이름의 작은따옴표를 둘로 적어 준다(‘'26년 5월’ → '''26년 5월'!A1). 이름에 느낌표가 있을 수 있어 마지막 느낌표 앞까지를 이름으로 본다.
      if(result.valueRanges?.length!==1||!range?.range||![title,"'"+title.replace(/'/g,"''")+"'"].includes(range.range.slice(0,range.range.lastIndexOf('!'))))fail('tab');
      const rows=range.values||[];
      if(!Array.isArray(rows)||rows.length>500)fail('weeklyLimit');
      if(rows.some(r=>!Array.isArray(r)||r.length>8)||
          JSON.stringify(rows).length>250000)fail('size');
      if(!append)return {rows};
      if(loose.length!==1||!assigned&&!chosen)fail('tab');
      // 학교 승인 명단 밖에 공유된 문서나 다른 사람의 일정은 쓰지 않는다.
      const event=await user.team.publishedWeek(x.eventId);
      if(!event||event.event_date.slice(0,7)!==year+'-'+String(month).padStart(2,'0')||event.revision!==x.revision)fail('changed');
      const slot=weekSlot(rows,event);if(slot.already)return {saved:true,already:true};
      const {row,col,dayRow,before,value}=slot;
      const file=async()=>{
        const f=assigned?await linkedFile(id):await chosenFile(id);
        if(f.name!==book.name||!f.capabilities?.canEdit)fail('readOnly');
        await teamAccess(id);
      };
      await file();
      const gridRange={sheetId:tab,startRowIndex:row,endRowIndex:row+1,startColumnIndex:col,endColumnIndex:col+1};
      const read=async()=>{
        const doc=await api(SHEETS+id+':getByDataFilter',{fields:'sheets(properties(sheetId,title,hidden),merges,data(startRow,startColumn,rowMetadata(hiddenByUser,hiddenByFilter),columnMetadata(hiddenByUser),rowData(values(formattedValue,userEnteredValue,textFormatRuns,hyperlink))))'},'POST',
          {dataFilters:[{gridRange:{sheetId:tab,startRowIndex:0,startColumnIndex:0,endRowIndex:rows.length,endColumnIndex:8}}],includeGridData:true});
        const sh=doc.sheets?.find(s=>s.properties.sheetId===tab),g=sh?.data?.[0];
        if(!g||g.startRow||g.startColumn||sh.properties.hidden||sh.properties.title!==title||
           [dayRow,row].some(k=>g.rowMetadata?.[k]?.hiddenByUser||g.rowMetadata?.[k]?.hiddenByFilter)||
           g.columnMetadata?.[col]?.hiddenByUser||sh.merges?.some(r=>row>=(r.startRowIndex||0)&&row<r.endRowIndex&&col>=(r.startColumnIndex||0)&&col<r.endColumnIndex))fail('tab');
        const live=(g.rowData||[]).map(r=>(r.values||[]).map(v=>v.formattedValue||''));
        const target=weekSlot(live,event),cell=g.rowData?.[row]?.values?.[col]||{};
        if(cell.userEnteredValue&&typeof cell.userEnteredValue.stringValue!=='string'||cell.textFormatRuns?.length||cell.hyperlink)fail('formula');
        if(target.already&&cell.userEnteredValue?.stringValue===value)return true;
        if(target.row!==row||target.col!==col||target.before!==before||(cell.userEnteredValue?.stringValue??'')!==before)fail('changed');
        return false
      };
      if(await read())return {saved:true,already:true};
      await api(SHEETS+id+'/values:batchUpdateByDataFilter',{},'POST',{
        valueInputOption:'RAW',data:[{dataFilter:{gridRange},majorDimension:'ROWS',values:[[value]]}]});
      if(!await read())fail('unverified');
      return {saved:true};
    }
    if(op==='view'){
      if(!Number.isInteger(x.tab))fail('tab');
      return {view:await linkedView(await linkedFile(x.id),x.tab)};
    }
    // 원본의 한 칸을 고칩니다. 수식·숨긴 칸·병합된 칸의 안쪽은 고치지 않고,
    // 화면에서 본 뒤 원본이 바뀐 칸은 덮어쓰지 않고 지금 모습을 돌려줍니다.
    if(op==='cell'){
      const {tab,row,col,value,before}=x;
      if(x.confirmed!==true)fail('confirm');
      if(![tab,row,col].every(n=>Number.isInteger(n)&&n>=0))fail('tab');
      if(typeof value!=='string'||value.length>2000||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)||typeof before!=='string'||before.length>2000)fail('size');
      const f=await linkedFile(x.id);
      if(!f.capabilities?.canEdit)fail('readOnly');
      const now=await linkedView(f,tab);
      const cell=now.cells[row]?.[col];
      if(row>=now.heights.length||col>=now.widths.length||now.hiddenRows.includes(row)||now.hiddenCols.includes(col)||
         now.merges.some(m=>row>=m[0]&&row<m[2]&&col>=m[1]&&col<m[3]&&(row!==m[0]||col!==m[1])))fail('tab');
      if(cell&&['f','e','x'].includes(cell[2]))fail('formula');
      if(cellText(cell)!==before)return {changed:true,view:now};
      if(value!==before){
        await api(SHEETS+f.id+'/values:batchUpdateByDataFilter',{},'POST',{
          valueInputOption:x.text===true?'RAW':inputMode(value),
          data:[{dataFilter:{gridRange:{sheetId:tab,startRowIndex:row,endRowIndex:row+1,startColumnIndex:col,endColumnIndex:col+1}},
            majorDimension:'ROWS',values:[[value]]}]});
      }
      return {view:await linkedView(f,tab)};
    }
    // 지정 문서에 빈 탭을 하나 더합니다. 같은 이름이 있으면 만들지 않습니다.
    if(op==='addTab'){
      if(x.confirmed!==true)fail('confirm');
      const name=title(x.name);
      if(name.length>100||/[\[\]*?:\/\\]/.test(name))fail('name');
      const f=await linkedFile(x.id);
      if(!f.capabilities?.canEdit)fail('readOnly');
      const all=await api(SHEETS+f.id,{fields:'sheets(properties(sheetId,title))'});
      if(all.sheets?.some(s=>s.properties?.title?.trim().toLocaleLowerCase()===name.toLocaleLowerCase()))fail('exists');
      const made=await api(SHEETS+f.id+':batchUpdate',{},'POST',{requests:[{addSheet:{properties:{title:name}}}]});
      const tab=made.replies?.[0]?.addSheet?.properties?.sheetId;
      if(!Number.isInteger(tab))fail('unverified');
      const {book}=await linkedTabs(x.id);
      if(!book.tabs.some(t=>t.tab===tab&&t.name===name))fail('unverified');
      return {book,tab};
    }
    if(op==='original'){
      if(!Number.isInteger(x.tab)||!openExternal)fail('tab');
      const {book}=await linkedTabs(x.id);
      if(!book.tabs.some(t=>t.tab===x.tab))fail('tab');
      const current=access;
      const available=()=>{
        try{return !!check().sheets&&access===current&&current?.until>Date.now()}catch{return false}
      };
      if(!available())fail('connect');
      try{
        return await launchWorkspace({book,tab:x.tab,account:managerMode(cfg)?cfg.sharedDriveManager:user.email,folders:x.folders},
          {signal,active:available,openExternal,refreshFor,revalidate:async()=>{
            const now=await linkedTabs(x.id);
            return JSON.stringify(now.book)===JSON.stringify(book);
          }});
      }catch{fail('workspace')}
    }
    if(op==='pickSheet'||op==='pickFolder'){
      const dir=op==='pickFolder',target=dir?cfg.sharedFolder:x.id;
      if(dir&&!cfg.sharedFolder)fail('folder');
      if(x.confirmed!==true||!validId(target))fail('confirm');
      if(!dir)await requireAssignment(x.id);
      if(x.managerMode!==managerMode(cfg))fail('confirm');
      await grant(target,dir);
      if(dir){
        // 골랐는데도 보이지 않으면 같은 안내를 되풀이하지 않고 계정·구성원 확인으로 안내합니다.
        try{await checkDestination(target)}catch(e){if(e?.code==='pickFolder')fail('folderAccess');throw e}
        return {verified:true};
      }
      return linkedTabs(x.id);
    }
    if(op==='tellDuty'){
      // 함께 보는 업무분장표가 어느 파일인지 학교 폴더에 적어 둡니다. 다른 선생님 계정에서 안 보일 때 한 번에 고르게 하려는 것입니다.
      if(user.role!=='admin'||!cfg.sharedFolder)fail('permission');
      const L=(await list()).filter(f=>teamFile(f)&&/업무\s*분장/.test(f.name)&&!/내 수정본/.test(f.name));
      if(L.length===1)await dispatchSafely.safe.tell('duty',L[0].id);
      // 공용 계정은 학교 폴더에 만든 표를 모두 봅니다. 그 계정에도 없으면 지운 것입니다.
      else if(!L.length&&managerMode(cfg))await dispatchSafely.safe.tell('duty',null);
      return {ok:true};
    }
    // 명단의 선생님을 학교 공유 폴더에 넣습니다. 학교 공용 계정을 연결한 관리자가 설정 화면에서 진행할 때만 하고, 명단에 없는 주소는 넣지 않습니다.
    if(op==='joinStaff'){
      if(!managerMode(cfg)||user.role!=='admin'||user.team?.role!=='admin'||!cfg.sharedFolder)fail('permission');
      if(x.confirmed!==true||x.managerMode!==true)fail('confirm');
      await checkDestination(cfg.sharedFolder);
      const folder=await api(DRIVE+'/'+cfg.sharedFolder,{...driveParams,fields:'id,driveId'});
      // 공유 드라이브에서는 휴지통으로 옮길 수 있는 ‘콘텐츠 관리자’, 일반 폴더에서는 ‘편집자’로 넣습니다. 알림 메일은 보내지 않습니다.
      const role=folder.driveId?'fileOrganizer':'writer',added=[],left=[];
      for(const emailAddress of rootWaiting.slice(0,300)){
        if(!check().members.has(emailAddress))continue;
        try{
          await api(DRIVE+'/'+cfg.sharedFolder+'/permissions',{...driveParams,sendNotificationEmail:false},'POST',{type:'user',role,emailAddress});
          added.push(emailAddress);
        }catch(e){if(e?.code==='network')throw e;left.push(emailAddress)}
      }
      rootWaiting=left;
      return {added,waiting:left};
    }
    // 학교 공유 폴더에 있지만 교직원 명단에는 없는 계정(전출 간 선생님 등). 관리자만 보고, 확인한 주소만 뺀다.
    if(op==='folderOthers'||op==='dropStaff'){
      const lead=user.role==='admin'&&user.team?.role==='admin'&&(managerMode(cfg)||!cfg.sharedDriveManager);
      if(!lead||!cfg.sharedFolder)fail('permission');
      if((x?.managerMode===true)!==managerMode(cfg))fail('confirm');
      const {permissions,nextPageToken}=await api(DRIVE+'/'+cfg.sharedFolder+'/permissions',{
        ...driveParams,pageSize:100,fields:'nextPageToken,permissions(id,type,role,emailAddress,deleted)'});
      if(nextPageToken||!permissions?.length)fail('folder');
      const gone=[];let other=0;
      for(const row of permissions){
        const email=row.emailAddress?.toLowerCase();
        // 사람이 아닌 공유(그룹·도메인·링크)와 폴더 주인은 여기서 빼지 않는다. 몇 개인지만 알린다.
        if(row.deleted||row.type!=='user'||!email){other++;continue}
        if(email===cfg.sharedDriveManager||email===user.email||cfg.members.has(email))continue;
        if(row.role==='owner'||typeof row.id!=='string'){other++;continue}
        gone.push({id:row.id,email});
      }
      if(op==='folderOthers')return {emails:gone.map(g=>g.email),other};
      // 화면에서 확인한 주소와 지금 폴더의 상태가 같을 때만 뺀다.
      const asked=Array.isArray(x.emails)?x.emails:[];
      if(x.confirmed!==true||!gone.length||asked.length!==gone.length||gone.some(g=>!asked.includes(g.email)))fail('confirm');
      const removed=[],left=[];
      for(const g of gone.slice(0,300)){
        try{await api(DRIVE+'/'+cfg.sharedFolder+'/permissions/'+encodeURIComponent(g.id),{...driveParams},'DELETE');removed.push(g.email)}
        catch(e){if(e?.code==='network')throw e;left.push(g.email)}
      }
      return {removed,left,other};
    }
    // 내 드라이브에 만든 시트를 학교 공유 폴더로 옮긴다. 이 앱으로 만든 내 파일만, 이름을 확인한 뒤에.
    if(op==='toSchool'){
      if(x?.confirmed!==true||!validId(x.id)||!cfg.sharedFolder)fail('confirm');
      const f=await api(DRIVE+'/'+x.id,{...driveParams,fields:keys});
      if(f.id!==x.id||f.trashed||f.mimeType!==MIME||f.driveId||teamFile(f)||!f.ownedByMe||
        f.appProperties?.wdSchool!==cfg.school||x.name!==f.name)fail('permission');
      await checkDestination(cfg.sharedFolder);
      const moved=await api(DRIVE+'/'+f.id,{...driveParams,addParents:cfg.sharedFolder,
        ...(f.parents?.length?{removeParents:f.parents.join(',')}:{}),fields:keys},'PATCH',{});
      if(moved.id!==f.id||!teamFile(moved))fail('rejected');
      return {file:summary(moved)};
    }
    if(op==='checkFolder'){
      if(!cfg.sharedFolder)fail('folder');
      await checkDestination(cfg.sharedFolder);
      const waiting=rootWaiting;
      return waiting.length?{verified:true,waiting:user.role==='admin'?waiting:waiting.length}:{verified:true};
    }
    if(['surveys','makeSurvey','readSurvey','respondSurvey'].includes(op))return surveys(op,x);
    if(folderOps.includes(op))return files(op,x);
    if(op==='list')return {files:(await list()).map(summary)};
    if(op==='create') {
      if(x.confirmed!==true || !/^[a-f0-9-]{36}$/.test(x.key))fail('confirm');
      const name=title(x.name);
      if(!Array.isArray(x.rows)||!x.rows.length)fail('size');
      grid(x.rows);
      audience(cfg,user,x.choice);
      if((cfg.sharedDriveManager||x.schoolOnly) && (!cfg.sharedDriveManager||x.schoolOnly!==true||
         x.folderId!==cfg.sharedFolder||x.choice.scope!=='all'||x.team!==true))fail('folder');
      const matches=await list("appProperties has { key='wdKey' and value='"+x.key+"' }");
      if(matches.length>1)fail('duplicate');
      const folder=x.choice.scope==='all'?cfg.sharedFolder:null;
      if(!!x.team!==!!folder)fail('folder');
      if(folder)await checkDestination(folder);
      const f=matches[0]||await api(DRIVE,{...driveParams,fields:keys},'POST',{name,mimeType:MIME,
        ...(folder?{parents:[folder]}:{writersCanShare:false}),
        appProperties:{wdSchool:cfg.school,wdKey:x.key}});
      if(!allowed(f)||f.appProperties?.wdKey!==x.key||f.appProperties.wdSchool!==cfg.school||
        (folder?!teamFile(f):!summary(f).managed))fail('permission');
      if(folder)await teamAccess(f.id);
      // 파일 생성과 내용 저장, 공유를 분리해 재시도 때 원본을 덮어쓰지 않습니다.
      return {file:summary(f)};
    }
    const f=await meta(x.id);
    if(op==='tabs')return tabNames(f);
    if(op==='read')return {doc:await snapshot(f,x.tab)};
    if(op==='audience')return {people:await share(f)};
    if(op==='share'&&x.confirmed===true) return {people:await share(f,x.choice,x.previous)};
    if(op==='trash'&&x.confirmed===true&&summary(f).trashable&&x.name===f.name) {
      const changed=await api(DRIVE+'/'+f.id,{...driveParams,fields:'trashed'},'PATCH',{trashed:true});
      if(!changed.trashed)fail('rejected');
      return {trashed:true};
    }
    if(op!=='sync'||!f.capabilities?.canEdit||x.base?.id!==f.id||!Number.isInteger(x.base.tab))fail('permission');
    const doc=await snapshot(f,x.base.tab);
    const changes=plan(x.base,x.local,doc,x.deletes);
    if (changes.conflict) return {conflict:doc};
    if(changes.requests.length){
      // 쓰기 직전에 Drive 버전을 다시 대조합니다. API 자체는 조건부 잠금을 제공하지 않습니다.
      if(!f.version || (await meta(f.id)).version!==f.version) return {conflict:await snapshot(f,x.base.tab)};
      await api(SHEETS+f.id+':batchUpdate',{},'POST',{requests:changes.requests});
    }
    return {doc:{...doc,name:changes.name,rows:changes.rows,height:changes.height,width:changes.width}};
  }
  const dispatchSafely=async (op,x={})=>{
    const lock=op==='pickSheet'||op==='pickFolder'?'pickSheet':['tabs','linkedTabs','view'].includes(op)?null:op==='create'||op==='makeSurvey'||op==='dropStaff'?op:folderOps.includes(op)?'school-folder':x?.id;
    if(lock && locks.has(lock)) return {error:'busy'};
    if(lock)locks.add(lock);
    try {return await dispatch(op,x);}
    catch(e){return {error:['account','disabled','connect','busy','permission','network','rejected','confirm','picker','pickerRequired','workspace',
      'exists','depth','survey','link','formMake','changed','duplicate','filename','unverified','fileSize','tooMany','weeklyLimit','weeklyPick','weeklyKind','name','size','people','tab','acl','folder',
      'pickFolder','folderAccess','outsider','manager','staffRole','noAdd','missing','noEdit','noTrash','readOnly','formula'].includes(e?.code)?e.code:'failed'};}
    finally {if(lock)locks.delete(lock);}
  };
  // 비상연락망과 학교 계정을 함께 보는 통로는 본체만 씁니다. 화면이 부르는 작업 이름(op)으로는 닿지 않습니다.
  dispatchSafely.safe=safeFolder({api,driveRequest,check,checkDestination,teamAccess,within,base:DRIVE,sheets:SHEETS,user,
    manager:()=>managerMode(check()),pick:ids=>grant(ids,false)});
  return dispatchSafely;
}
module.exports={schoolSheets,plan,audience,weekSlot};
