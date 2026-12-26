'use strict';
const $=id=>document.getElementById(id),bridge=window.schoolWizard,foot=document.querySelector('footer');
const str=id=>$(id).value.trim(),show=(id,on)=>$(id).hidden=!on;
let mode,page,busy=false,base,id=crypto.randomUUID(),data,neis,project='',filesResult,diagnostic='';
const steps={sfAuth:[1,'학교 계정 준비'],people:[2,'학교 정보'],google:[3,'Google 연결'],connect:[4,'학교 서버'],complete:[5,'마무리']};
function controls(){
 for(const el of document.querySelectorAll('input,textarea,button,select'))el.disabled=!!el.closest('[hidden]')||(busy&&el.id!=='stop');
}
function screen(name){
 page=name;
 for(const s of document.querySelectorAll('section'))s.hidden=s.id!==name;
 show('share',name==='google'||(name==='connect'&&mode==='manual'));
 foot.hidden=name==='welcome';
 show('retryOpen',false);show('notice',false);show('copy',name==='complete');
 show('back',name!=='complete');
 const seq=steps[name],auto=mode==='auto',manual=mode==='manual';
 show('path',!!seq&&(auto||manual)&&name!=='complete');
 if(seq){
  const n=seq[0]-(manual&&name==='connect'?1:0);
  $('at').max=manual?4:5;$('at').value=n;
  $('stepText').textContent=n+' / '+$('at').max+'　'+seq[1];
 }
 $('next').textContent=name==='complete'?(mode==='issue'?'처음으로':'정식판 열기'):
  name==='connect'?(auto?'설치하고 연결':'설치와 연결'):name==='confirm'?
   ({update:'최신판 확인',join:'초대 파일 선택',teacher:'파일 선택',issue:'관리자 확인',diagnose:'서버 점검'}[mode]||'계속'):
   name==='google'&&!project?'앱 파일 선택':'다음';
 controls();
 document.querySelector('#'+name+' h1').focus();window.scrollTo(0,0);
}
function warn(message,key){
 $('notice').textContent=message;show('notice',true);
 if(key){
  const el=$(key);
  if(el.closest('details'))el.closest('details').open=true;
  el.focus();el.setCustomValidity(message);el.reportValidity();el.setCustomValidity('');
 }else $('notice').scrollIntoView({block:'center'});
}
function start(type){
 mode=type;
 if(['auto','manual'].includes(type)){
  show('schoolCode',mode==='manual');$('code').required=mode==='manual';
  show('existing',mode==='manual');show('create',mode==='auto');show('keep',mode==='auto');
  show('haveServer',mode==='auto');show('folders',mode==='auto');show('driveCheck',mode==='auto');
  for(const key of ['sid','url','public'])$(key).required=mode==='manual';
  $('connectTitle').textContent=mode==='manual'?'기존 학교 서버에 연결하세요':'담당자 본인의 AIEP로 서버를 준비하세요';
  screen('sfAuth');return;
 }
 const [title,description]={
  teacher:['담당자가 교직원 PC 준비','학교 설정과 같은 Google 프로젝트의 데스크톱 앱 JSON을 함께 선택하세요. 파일이 다른 폴더에 있다면 하나씩 선택해도 됩니다.'],
  legacy:['이전 마법사 설정 이어받기','기존 학교와 서버를 유지합니다. 등록 정보가 필요하면 담당자가 같은 앱의 데스크톱 JSON을 한 번 선택하세요.'],
  update:['정식판 설치와 업데이트','공개된 Windows 정식판의 버전과 파일 지문을 확인합니다. 학교 설정과 로그인 정보는 유지합니다.'],
  join:['우리 학교에 연결하기','학교 담당자가 보내 준 초대 파일과 연결 코드를 준비하세요. 계정 비밀번호는 입력하지 마세요.'],
  issue:['교직원 초대하기','학교의 승인된 전달 방법을 사용하세요. 초대장은 24시간 동안 해당 교사 계정으로만 연결할 수 있습니다.'],
  diagnose:['학교 서버 연결 점검','담당자 본인의 AIEP로 로그인하세요. 미등록 PC에서는 Google 데스크톱 앱 원본이 필요합니다. 공동 업무와 주간업무를 점검합니다. 주간업무 설정이 빠진 경우에만 추가 여부를 물어봅니다.']
 }[mode];
 show('joining',mode==='join');show('issuing',mode==='issue');
 $('to').required=mode==='issue';$('joinCode').required=mode==='join';
 $('confirmTitle').textContent=title;$('confirmText').textContent=description;screen('confirm');
}
function people(){
 const email=str('admin').toLowerCase(),domain=email.split('@')[1];
 if(!str('school'))return warn('학교 이름을 입력하세요.','school');
 if(!domain?.includes('.')||/^(gmail|googlemail)\.com$/i.test(domain))return warn('담당자 본인의 교직원 AIEP 이메일을 입력하세요.','admin');
 const members=[{email,role:'admin'}];
 for(const address of str('staff').toLowerCase().split(/[\s,;]+/).filter(Boolean)){
  if(!/^[a-z0-9._%+-]+@[^@]+$/.test(address)||!address.endsWith('@'+domain)||members.some(m=>m.email===address))
   return warn('중복되거나 학교 도메인이 다른 이메일을 확인하세요.','staff');
  members.push({email:address,role:'teacher'});
 }
 return {name:str('school'),schoolId:mode==='manual'?str('code'):id,domain,members,...(neis?{neis}:{})};
}
function folderID(){
 const f=str('folder');
 if(/^[\w-]{10,180}$/.test(f))return f;
 return f.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,180})\/?(?:[?#].*)?$/)?.[1];
}
function options(){
 const cfg=people();if(!cfg)return;
 if(mode==='manual'){
  const m=/^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(str('url'));
  if(!m)return warn('학교의 Supabase 프로젝트 주소를 확인하세요.','url');
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(str('sid')))return warn('서버 학교 번호를 확인하세요.','sid');
  if(!/^sb_publishable_[\w-]{12,150}$/.test(str('public')))return warn('공개 키만 입력하세요.','public');
  cfg.server={project:m[1],schoolId:str('sid').toLowerCase(),key:str('public')};
 }
 if(str('manager')||str('folder')){
  const mgr=str('manager').toLowerCase(),folder=folderID();
  if(!mgr.endsWith('@'+cfg.domain)||cfg.members.some(m=>m.email===mgr))return warn('교직원 명단과 다른 학교 공용 계정을 입력하세요.','manager');
  if(!folder)return warn('학교 폴더 주소를 확인하세요.','folder');
  cfg.sheets={enabled:true,sharedFolderId:folder,sharedDriveManager:mgr};
 }
 return cfg;
}
function report({label,pct,installing}){
 $('label').textContent=label+(pct!=null?' · '+pct+'%':'');
 if(pct==null)$('bar').removeAttribute('value');else $('bar').value=pct;
 show('stop',!installing);$('stop').disabled=!!installing;$('progress').scrollIntoView({block:'nearest'});
}
function lock(on){
 busy=on;show('progress',on);foot.hidden=page==='welcome'&&!on;
 show('back',!on&&page!=='complete');show('next',!on);show('stop',on);controls();
}
function safeResult(result){
 const headings={ok:'확인 완료',failed:'접근 확인 필요',unknown:'미확인'};
 const checks=[['업무 대시보드',result.version?'v'+result.version:'설치 확인 필요'],
 ['학교 설정',result.connected||result.state==='existing'?'이 PC에 있음':'설정 필요'],
 ['학교 서버와 계정 권한',result.verified?'확인 완료':'로그인 후 확인'],
 ['주간업무 공유',result.week==='ready'?(result.repaired?'설정 추가 · 확인 완료':'확인 완료'):result.week==='missing'?'설정 필요':'미확인']];
 for(const [k,t]of [['drive','드라이브 폴더'],['sheets','시트'],['forms','설문']])checks.push([t,headings[filesResult?.[k]]||'미확인']);
 $('report').replaceChildren();
 for(const [label,value]of checks){
  const a=document.createElement('dt'),b=document.createElement('dd');
  a.textContent=label;b.textContent=value;$('report').append(a,b);
 }
 diagnostic='학교 설치 마법사 0.4.0\n'+checks.map(a=>a.join(' · ')).join('\n');
}
async function action(kind,value){
 if(busy)return;
 $('copy').textContent='개인정보 없는 점검 결과 복사';
 lock(true);show('notice',false);show('copy',false);show('retryOpen',false);
 report({label:'확인 중'});
 let r;
 try{r=await bridge.run(kind,value)}
 catch{r={error:'설치 상태를 확인하지 못했어요. 학교 설정과 연결을 다시 확인하세요.'}}
 finally{lock(false)}
 if(r.tokens)show('revoke',true);
 if(r.error){
  if(kind==='prepare'||r.reason==='files'){project='';$('fileState').textContent='파일을 다시 선택하세요.'}
  if(r.reason==='files'&&mode==='auto'&&page==='connect')screen('google');
  diagnostic='학교 설치 마법사 0.4.0 · '+kind+' · '+(/^[a-z]{1,20}$/.test(r.reason)?r.reason:'check');
  show('copy',true);show('retryOpen',!!base.version&&kind==='update');controls();
  if(['join','manual','teacher','auto','legacy','diagnose','issue','update'].includes(kind))$('next').textContent='다시 시도';
  warn(r.error);return;
 }
 return r;
}
async function go(kind,value){
 const r=await action(kind,value);
 if(!r?.ok||kind==='open')return;
 $('joinCode').value='';$('to').value='';
 $('completedLabel').textContent=kind==='auto'?'5 / 5　설치 확인':kind==='manual'?'4 / 4　설치 확인':'확인 결과';
 const needsFiles=kind==='auto'&&r.drive&&(!filesResult||Object.values(filesResult).some(x=>x!=='ok'));
 $('finished').textContent=r.week==='missing'?'주간업무 설정이 남았어요':
  needsFiles?'학교 서버 연결 완료 · 파일 확인 필요':
  ['manual','legacy','teacher'].includes(kind)?'이 PC에 학교 설정을 저장했어요':
  r.issued?'초대 파일을 저장했어요':kind==='diagnose'?'학교 서버에 연결됐어요':'업무 대시보드 v'+r.version+' 준비 완료';
 $('after').textContent=r.week==='missing'?'공동 업무는 사용할 수 있어요. 주간업무는 이 PC에만 남습니다. 나중에 학교 서버 연결 점검에서 이어서 하세요.':
  r.repaired?'기존 자료를 유지하고 주간업무 공유 설정을 추가했어요. 대시보드를 다시 열어 주세요.':
  needsFiles?'드라이브·시트·설문 중 미확인 항목이 있어요. 허용한 파일이 없을 수도 있습니다. 관리자 설정에서 확인하세요.':
  r.issued?'초대 파일과 연결 코드를 별도로 전달하세요. 정식판에서 이 선생님의 사용 승인도 확인하세요.':
  r.linked?'서버에서 본인 계정을 확인했어요. 정식판을 열어 시작하세요.':
  kind==='diagnose'?'관리자 권한과 공동 업무·주간업무 연결을 확인했어요.':
  r.connected?'본인의 AIEP로 로그인하세요. 드라이브 사용 동의는 정식판에서 완료하세요.':
  r.state==='empty'?'학교 설정은 아직 없어요. 학교 담당자와 함께 연결하세요.':
  r.state==='previous'?'이전 학교 설정은 마법사에서 이어받을 수 있어요.':'기존 설정을 유지했어요.';
 safeResult(r);show('report',!r.issued);screen('complete');if(r.issued)show('copy',false);
}
function list(id,items,describe,choose){
 $(id).replaceChildren();
 for(const item of items){
  const b=document.createElement('button');b.className='option';b.type='button';
  b.textContent=describe(item);b.onclick=()=>{if(!busy){$(id).replaceChildren();choose(item)}};
  $(id).appendChild(b);
 }
}
$('search').onclick=async()=>{
 const name=str('school');
 const r=await action('search',{name});if(!r)return;
 $('schoolStatus').textContent=!r.schools.length?'일치하는 학교가 없습니다. 직접 입력해도 됩니다.':r.total>r.schools.length?'일부만 보입니다. 학교 이름을 더 길게 입력하세요.':'학교와 지역을 확인하고 선택하세요.';
 list('schoolList',r.schools,x=>x.name+' · '+(x.address||x.officeName),x=>{
  $('school').value=x.name;neis={office:x.office,code:x.code};
  $('schoolStatus').textContent=x.officeName+' · 학교코드 '+x.code;$('admin').focus();
 });
};
$('school').oninput=()=>{neis=null;$('schoolStatus').textContent='';$('schoolList').replaceChildren()};
$('school').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('search').click()}};
async function prepare(){
 const r=await action('prepare');
 if(!r)return false;
 project=r.project;$('fileState').textContent='같은 프로젝트 확인 · '+project;$('next').textContent='다음';return true;
}
$('files').onclick=async()=>{clearFiles();await prepare()};
function clearFiles(){filesResult=null;$('driveState').textContent='';$('folderList').replaceChildren()}
for(const id of ['manager','folder','admin'])$(id).oninput=clearFiles;
const fileLabel=x=>({ok:'확인 완료',failed:'접근 확인 필요',unknown:'미확인'}[x]||'미확인');
for(const [button,kind]of [['folders','folders'],['driveCheck','drive']])$(button).onclick=async()=>{
 const manager=str('manager').toLowerCase(),admin=str('admin').toLowerCase();
 if(!manager.endsWith('@'+data.domain)||data.members.some(m=>m.email===manager))return warn('본인 계정과 다른 학교 공용 계정을 입력하세요.','manager');
 if(kind==='drive'&&!folderID())return warn('학교 업무 폴더를 먼저 지정하세요.','folder');
 clearFiles();
 if(!project&&!await prepare())return;
 const r=await action(kind,{manager,admin,folder:folderID()});if(!r)return;
 if(r.folders){
  $('driveState').textContent=r.folders.length?'같은 폴더 이름은 주소 끝부분으로 구분하세요.':'허용된 폴더를 찾지 못했어요. 주소를 직접 붙여 넣으세요.';
  list('folderList',r.folders,x=>x.name+' · …'+x.id.slice(-6),x=>{$('folder').value=x.id;$('driveState').textContent=x.name+' 선택';$('driveCheck').focus()});
 }else{
  filesResult=r.answer;
  $('driveState').textContent='드라이브 '+fileLabel(filesResult.drive)+' · 시트 '+fileLabel(filesResult.sheets)+' · 설문 '+fileLabel(filesResult.forms)+'. 허용된 파일이 없으면 미확인으로 표시합니다.';
 }
};
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText(diagnostic);$('copy').textContent='점검 결과를 복사했어요'}
 catch{warn(diagnostic)}
};
for(const btn of document.querySelectorAll('[data-link]'))btn.onclick=()=>bridge.link(btn.dataset.link);
for(const [key,type]of Object.entries({sfAuto:'auto',teacher:'join',pair:'teacher',manual:'manual',legacy:'legacy',issue:'issue',diagnose:'diagnose',update:'update',haveServer:'manual',noInvite:'teacher'}))$(key).onclick=()=>{if(!busy){clearFiles();start(type)}};
$('steps').onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 if(page==='sfAuth')screen('people');
 else if(page==='people'||page==='google'){
  data=page==='google'?options():people();if(!data)return;
  if(page==='google'&&data.sheets&&!filesResult){
   if(!project&&!await prepare())return;
   const checked=await action('drive',{admin:data.members[0].email,manager:data.sheets.sharedDriveManager,folder:data.sheets.sharedFolderId});
   if(!checked)return;
   filesResult=checked.answer;
  }
  if(mode==='auto'){
   if(page==='google'&&!project&&!await prepare())return;
   if(!await action('remember',data))return;
   if(page==='people')return screen('google');
  }
  $('review').textContent=data.name+' · 담당자 '+data.members[0].email+' · 추가 교직원 '+(data.members.length-1)+'명';
  screen('connect');
 }else if(page==='connect'){
  if(mode==='manual')data=options();
  if(data)go(mode,data);
 }else if(page==='confirm'){
  const value=mode==='join'?{code:str('joinCode')}:mode==='issue'?{email:str('to')}:undefined;
  go(mode,value);
 }else if(page==='complete'){
  if(mode==='issue')screen('welcome');else go('open');
 }
};
$('back').onclick=()=>{
 if(busy)return;
 if(page==='confirm')$('joinCode').value='';
 screen(page==='connect'?(mode==='auto'?'google':'people'):page==='google'?'people':page==='people'?'sfAuth':'welcome');
};
$('stop').onclick=()=>bridge.cancel();
$('launch').onclick=$('retryOpen').onclick=()=>go('open');
$('forget').onclick=async()=>{
 const r=await action('forget');if(!r?.cleared)return;
 base.resume=null;$('steps').reset();neis=null;id=crypto.randomUUID();project='';clearFiles();
 show('resume',false);show('forget',false);screen('welcome');
};
$('resume').onclick=()=>{
 const r=base.resume;
 id=r.id;neis=r.neis;
 for(const k of ['school','admin','manager','folder'])$(k).value=r[k]||'';
 $('schoolStatus').textContent=neis?'학교코드 '+neis.code:'';
 $('share').open=!!r.folder;
 $('staff').value='';clearFiles();start('auto');screen('people');
 $('keep').textContent='이 PC의 정보를 불러왔어요. 명단과 인증 파일은 다시 확인하세요. 앞서 만든 서버는 유지됩니다.';
};
async function begin(){
 if(!bridge){$('status').textContent='Windows에서 설치 마법사 EXE를 열어 주세요.';return}
 bridge.onProgress(report);base=await bridge.run('status');
 if(base.error){$('status').textContent='설치된 프로그램을 확인할 수 없어요.';return warn(base.error)}
 const empty=base.state==='empty';
 const intro={empty:'이 PC의 학교 설정을 처음 준비합니다.',existing:'이미 학교 설정이 있어요. 기존 설정을 유지합니다.',previous:'이전 마법사의 학교 설정을 찾았어요.',partial:'기존 로그인 기록을 보호하기 위해 정식판에서 학교 설정을 확인하세요.'};
 $('status').textContent=(base.version?'설치된 정식판 v'+base.version+' · ':'')+intro[base.state];
 if(!empty){
  document.querySelector('#welcome h1').textContent=base.state==='existing'?'학교 설정을 찾았어요':'학교 설정을 확인하세요';
  $('tip').textContent='평소에는 시작 메뉴에서 업무 대시보드를 여세요. 학교 설정은 다시 할 필요가 없어요.';
 }
 for(const k of ['sfAuto','teacher','manual','pair'])show(k,empty);
 show('resume',empty&&!!base.resume);show('forget',empty&&!!base.resume);show('handoff',!!base.invite);
 show('legacy',base.state==='previous');show('choices',true);
 show('issue',!!base.invite);show('diagnose',!!base.invite);
 show('launch',!!base.version&&base.state==='existing');
 if(!empty){$('more').open=true;document.querySelector('#more summary').hidden=true}
 if(base.version)$('updateLabel').textContent='정식판 업데이트 확인';
 screen('welcome');
}
begin().catch(()=>warn('설치 상태를 확인할 수 없어요. 정식판을 닫고 다시 열어 주세요.'));
