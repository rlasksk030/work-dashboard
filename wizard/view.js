'use strict';
const $=id=>document.getElementById(id),bridge=window.schoolWizard,foot=document.querySelector('footer');
const str=id=>$(id).value.trim(),show=(id,on)=>$(id).hidden=!on;
let mode,page,busy=false,base,id=crypto.randomUUID(),data,neis,project='',filesResult,diagnostic='';
const steps={sfAuth:[1,'학교 계정 준비'],people:[2,'학교 정보'],google:[3,'Google 연결'],connect:[4,'학교 서버'],complete:[5,'마무리']};
function controls(){
 for(const el of document.querySelectorAll('input,textarea,button,select'))el.disabled=!!el.closest('[hidden]')||(busy&&el.id!=='stop');
}
function screen(name){
 page=name;$('back').textContent='이전';show('next',true);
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
   name==='google'?(project?'다음 · Supabase 열기':'다음 · 앱 파일 선택'):
   name==='people'&&auto&&!project?'다음 · Google 열기':'다음';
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
 mode=type;step=-1;
 if(['auto','manual'].includes(type)){
  show('rosterTip',mode==='auto');
  show('prepared',mode==='auto');show('nextHint',mode==='auto');$('stay').checked=false;
  show('schoolCode',mode==='manual');$('code').required=mode==='manual';
  show('existing',mode==='manual');show('create',mode==='auto');show('keep',mode==='auto');
  show('haveServer',mode==='auto');show('folders',mode==='auto');show('driveCheck',mode==='auto');
  for(const key of ['sid','url','public'])$(key).required=mode==='manual';
  $('connectTitle').textContent=mode==='manual'?'기존 학교 서버에 연결하세요':'담당자 본인의 AIEP로 서버를 준비하세요';
  screen('sfAuth');return;
 }
 const [title,description]={
  preparePC:['교직원 로그인 준비','담당자가 학교 설정과 Google 데스크톱 앱 JSON을 함께 선택하세요. 최신 정식판을 준비합니다. 이후 교직원은 이 Windows 사용자로 마법사를 열고 본인 AIEP를 선택하세요.'],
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
 diagnostic='학교 설치 마법사 0.6.0\n'+checks.map(a=>a.join(' · ')).join('\n');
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
  if(kind==='prepare'||r.reason==='files'){clearFiles();project='';$('fileState').textContent='파일을 다시 선택하세요.'}
  if(r.reason==='files'&&mode==='auto'&&page==='connect')screen('google');
  diagnostic='학교 설치 마법사 0.6.0 · '+kind+' · '+(/^[a-z]{1,20}$/.test(r.reason)?r.reason:'check');
  show('copy',true);show('retryOpen',!!base.version&&kind==='update');controls();
  if(['join','manual','teacher','auto','legacy','diagnose','issue','update'].includes(kind))$('next').textContent='다시 시도';
  warn(r.error);return;
 }
 return r;
}
async function go(kind,value){
 const r=await action(kind,value);
 if(!r?.ok||kind==='open')return;
 if(kind==='preparePC'){screen('welcome');prepared(r.prepared);return}
 if(kind==='auto')$('stay').checked=false;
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
 show('remaining',kind==='auto');
 if(kind==='auto')$('remaining').textContent='새 신청은 마법사를 다시 열어 교직원 승인함에서 확인하세요. '+(r.drive?'학교 공유 범위와 편집 권한은 정식판에서 확인하세요.':'학교 공용 드라이브·시트·설문은 아직 연결하지 않았어요. 관리자 설정에서 나중에 연결할 수 있어요.');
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
 project=r.project;$('fileState').textContent='같은 프로젝트 확인 · '+project;$('next').textContent='다음 · Supabase 열기';return true;
}
$('files').onclick=async()=>{clearFiles();project='';await prepare()};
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
for(const btn of document.querySelectorAll('[data-link]'))btn.onclick=()=>external(btn.dataset.link);
let reviewTimeout;
function endInbox(){
 clearTimeout(reviewTimeout);
 for(const k of ['pending','allow','denied'])$(k+'Rows').replaceChildren();
 $('newStaff').value='';$('decision').textContent='';
 bridge.run('endReview').catch(()=>{});
 screen('welcome');
}
function fillInbox(rows){
 for(const [k,title] of [['pending','승인 대기'],['allow','첫 로그인 전'],['denied','거절한 요청']]){
  const list=rows.filter(r=>r.state===k);
  $(k+'Count').textContent=title+' '+list.length+'명';
  const box=$(k+'Rows');box.replaceChildren();
  for(const row of list){
   const label=document.createElement('label'),input=document.createElement('input');
   input.type='checkbox';input.value=row.id;label.className='check';
   label.append(input,document.createTextNode(row.email));box.append(label);
  }
  show(({pending:'pendingActions',allow:'removeStaff',denied:'deniedList'})[k],list.length>0);
 }
 controls();
}
$('reviewStaff').onclick=async()=>{
 const result=await action('review');
 if(!result?.ok)return;
 mode='review';screen('inbox');show('next',false);$('back').textContent='닫기';
 $('inboxSchool').textContent=result.school;
 fillInbox(result.rows);if(result.synced!==undefined)show('syncWarning',!result.synced);
 reviewTimeout=setTimeout(()=>{if(page==='inbox'){endInbox();warn('승인함을 닫았어요. 다시 열려면 관리자 인증을 해 주세요.')}},300000);
};
for(const [button,op,group]of [['acceptStaff','approve','pending'],['rejectStaff','reject','pending'],['reconsider','approve','denied'],['removeStaff','remove','allow'],['addStaff','allow'],['refresh','list']]){
 $(button).onclick=async()=>{
  if(busy)return;
  const items=group?[...$(group+'Rows').querySelectorAll(':checked')].map(el=>el.value):
   op==='allow'?[...new Set(str('newStaff').toLowerCase().split(/[\s,;]+/).filter(Boolean))]:[];
  if(!items.length&&op!=='list')return warn(op==='allow'?'등록할 이메일을 입력하세요.':'처리할 선생님을 선택하세요.');
  $('decision').textContent='';
  const result=await action('decide',{op,items});
  if(page!=='inbox')return;
  show('next',false);
  if(!result?.ok)return;
  fillInbox(result.rows);if(result.synced!==undefined)show('syncWarning',!result.synced);
  if(op==='allow')$('newStaff').value='';
  $('decision').textContent=op==='allow'?'첫 로그인 전 목록을 확인하세요.':op==='list'?'목록을 업데이트했어요.':items.length+'명 처리 완료';
 };
}
function prepared(name){
 show('enterSchool',true);
 $('enterSchool').textContent=name+' · 본인 AIEP로 로그인';
 $('status').textContent='명단에 있으면 바로 입장합니다. 처음 신청하는 분은 관리자 승인 후 다시 로그인하세요.';
 for(const key of ['sfAuto','teacher','pair','readyPC','manual','resume'])show(key,false);
 document.querySelector('#welcome h1').textContent='교직원 로그인';
 controls();
}
$('enterSchool').onclick=()=>go('enter');
for(const [key,type]of Object.entries({readyPC:'join',sfAuto:'auto',teacher:'preparePC',pair:'teacher',manual:'manual',legacy:'legacy',issue:'issue',diagnose:'diagnose',update:'update',haveServer:'manual',noInvite:'preparePC'}))$(key).onclick=()=>{if(!busy){clearFiles();start(type)}};
// 브라우저에서 마친 작업과 프로그램이 직접 확인한 결과를 구분한다.
const guide=[
 ['api','학교용 Google 프로젝트를 선택하세요',[
 '브라우저 오른쪽 위에서 학교 공용 AIEP 계정인지 확인하세요.',
 '학교 프로젝트를 선택하세요. 처음이라면 새 프로젝트를 만든 뒤 이 화면에서 다시 여세요.',
 'Drive, Sheets, Forms, Picker API 네 가지를 확인하고 사용 설정을 누르세요. 권한이 없다면 학교의 Google 관리자에게 요청하세요.'
 ],'다음 · 동의 화면 열기'],
 ['console','Google 로그인 안내를 설정하세요',[
 '앞에서 선택한 학교 프로젝트인지 확인하세요. 처음이면 시작하기를 누릅니다.',
 '앱 이름에 업무 대시보드를 적고 학교에서 관리하는 지원 이메일과 연락처를 지정하세요.',
 '학교 정책에 맞는 사용자 범위를 선택하고 저장하세요. 테스트 상태라면 담당자와 사용할 계정이 허용돼 있는지 확인하세요.'
 ],'다음 · 데스크톱 앱 등록'],
 ['client','데스크톱 앱 파일을 받으세요',[
 '유형에서 데스크톱 앱을 고르고 이름을 업무 대시보드 PC로 정하세요.',
 '만들기를 누른 뒤 JSON 다운로드를 선택하세요. 이 파일은 담당자가 보관합니다.',
 '같은 프로젝트에서 웹 앱 파일을 한 개 더 받을 거예요.'
 ],'다음 · 웹 앱 등록'],
 ['client','웹 앱 파일을 받으세요',[
 '같은 프로젝트에서 이번에는 웹 애플리케이션을 고르세요.',
 '이름은 업무 대시보드 서버로 정하고 만든 뒤 JSON 파일을 내려받으세요.',
 '데스크톱과 웹 파일을 모두 보관하세요. 웹 앱 파일은 교직원과 공유하지 마세요.'
 ],'다음 · 두 파일 선택'],
 ['org','담당자 계정으로 Supabase를 열어 주세요',[
 '대시보드 관리자와 같은 본인 교직원 AIEP 이메일로 로그인하거나 가입하세요. 학교 공용 계정을 사용하지 마세요.',
 '처음이라면 학교 전용 조직을 Free로 준비하세요. 기존 회원은 새로 가입할 필요가 없습니다.',
 '새로 시작하는 학교는 조직만 준비하세요. 프로젝트는 마법사가 만듭니다. 중간에 멈췄다면 원래 조직을 그대로 사용하세요.'
 ],'다음 · 설치 내용 확인']
];
let step=-1;
async function external(key){
 if(busy)return;
 try{if(await bridge.link(key)!==false)return true}catch{}
 warn('브라우저에서 페이지를 열 수 없어요. 기본 브라우저와 인터넷 연결을 확인한 뒤 다시 열어 주세요.');
 return false;
}
async function guideAt(i,open=true){
 step=i;
 const [link,title,lines,next]=guide[i];
 screen('guide');
 $('guideTitle').textContent=title;
 $('guideAccount').textContent=i===4?'서버 관리 · '+data.members[0].email:'학교 공용 AIEP · Google 설정';
 $('instructions').replaceChildren(...lines.map(text=>{const item=document.createElement('li');item.textContent=text;return item}));
 $('returnHint').textContent='브라우저에서 마치고 이 창으로 돌아와 다음을 누르세요. '+(i===4?'이미 사용 중인 다른 서버가 있다면 처음 화면의 기존 학교 연결을 이용하세요.':'이미 마친 단계는 그대로 다음으로 넘어가세요.');
 show('skipGoogle',i<4);
 $('next').textContent=next;
 $('stepText').textContent=i===4?'4 / 5　학교 서버':'3 / 5　Google 준비 '+(i+1)+'/4';
 $('at').value=i===4?4:3;show('path',true);controls();
 $('guideTitle').focus();
 if(open)await external(link);
}
$('reopen').onclick=()=>external(guide[step][0]);
$('skipGoogle').onclick=()=>screen('google');
$('howGoogle').onclick=()=>guideAt(0);
$('prepared').onclick=()=>advancePeople(true);
async function advancePeople(skip){
 if(busy||page!=='people'||!$('steps').reportValidity())return;
 data=people();if(!data)return;
 if(mode==='manual')return review();
 if(!await action('remember',data))return;
 step=-1;
 if(skip||project)return screen('google');
 return guideAt(0);
}
function review(){
 $('review').textContent=data.name+' · 담당자 '+data.members[0].email+' · 추가 교직원 '+(data.members.length-1)+'명'+(mode==='auto'?' · Google '+project:'');
 screen('connect');
}
async function advanceGoogle(){
 data=options();if(!data)return;
 if(!await action('remember',data))return;
 if(!project&&!await prepare())return;
 if(data.sheets&&!filesResult){
  const checked=await action('drive',{admin:data.members[0].email,manager:data.sheets.sharedDriveManager,folder:data.sheets.sharedFolderId});
  if(!checked)return;
  filesResult=checked.answer;
 }
 return guideAt(4);
}
$('steps').onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 if(page==='sfAuth')screen('people');
 else if(page==='people')return advancePeople(false);
 else if(page==='guide'){
  if(step===4)return review();
  if(step===3){
   screen('google');
   if(!project)await prepare();
   return;
  }
  return guideAt(step+1);
 }else if(page==='google')return advanceGoogle();
 else if(page==='connect'){
  if(mode==='manual')data=options();
  if(data)go(mode,mode==='auto'?{...data,stay:$('stay').checked}:data);
 }else if(page==='confirm'){
  const value=mode==='join'?{code:str('joinCode')}:mode==='issue'?{email:str('to')}:undefined;
  go(mode,value);
 }else if(page==='complete'){
  if(mode==='issue')screen('welcome');else go('open');
 }
};
$('back').onclick=()=>{
 if(busy)return;
 if(page==='inbox')return endInbox();
 if(page==='confirm')$('joinCode').value='';
 if(page==='guide'){
  if(step===4)return screen('google');
  if(step>0)return guideAt(step-1,false);
  return screen('people');
 }
 if(page==='connect'&&mode==='auto')return guideAt(4,false);
 if(page==='google'&&step===3)return guideAt(3,false);
 screen(page==='connect'?'people':page==='google'?'people':page==='people'?'sfAuth':'welcome');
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
 show('readyPC',empty);show('reviewStaff',!!base.invite);
 show('issue',!!base.invite);show('diagnose',!!base.invite);
 show('launch',!!base.version&&base.state==='existing');
 if(!empty){$('more').open=true;document.querySelector('#more summary').hidden=true}
 if(base.version)$('updateLabel').textContent='정식판 업데이트 확인';
 screen('welcome');
 if(empty&&base.prepared)prepared(base.prepared);
}
begin().catch(()=>warn('설치 상태를 확인할 수 없어요. 정식판을 닫고 다시 열어 주세요.'));
