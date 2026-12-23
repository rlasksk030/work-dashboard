'use strict';
const $=id=>document.getElementById(id),bridge=window.schoolWizard,foot=document.querySelector('footer');
const str=id=>$(id).value.trim(),show=(id,on)=>$(id).hidden=!on;
let mode,page,busy=false,base,id=crypto.randomUUID(),data;
function screen(name){
 page=name;
 for(const s of document.querySelectorAll('section')){
  s.hidden=s.id!==page;
  for(const ctrl of s.querySelectorAll('input,textarea'))ctrl.disabled=s.hidden||!!ctrl.closest('[hidden]');
 }
 foot.hidden=name==='welcome';show('retryOpen',false);
 show('back',name!=='complete');show('notice',false);
 $('next').textContent=name==='complete'?'정식판 열기':name==='connect'?mode==='auto'?'정식판 설치와 서버 연결':'설치와 연결':name==='confirm'?mode==='update'?'최신판 확인':'계속':'다음';
 document.querySelector('#'+page+' h1').focus();
 window.scrollTo(0,0);
}
function warn(message,id){
 $('notice').textContent=message;show('notice',true);
 if(id){const el=$(id);if(el.closest('details'))el.closest('details').open=true;el.focus();el.setCustomValidity(message);el.reportValidity();el.setCustomValidity('')}
 else $('notice').scrollIntoView({block:'center'});
}
function start(type){
 mode=type;
 if(['auto','manual'].includes(type)){
  show('schoolCode',mode==='manual');$('code').required=mode==='manual';
  show('existing',mode==='manual');show('create',mode==='auto');
  for(const key of ['sid','url','public'])$(key).required=mode==='manual';
  screen('sfAuth');return;
 }
 const [title,description]={
  teacher:['교직원 PC 준비','담당자가 학교 설정 파일과 일치하는 Google 데스크톱 앱 JSON을 차례로 선택해요. 파일 내용과 공용 계정 암호는 교직원에게 전달하지 마세요.'],
  legacy:['이전 마법사 설정 이어받기','이 PC에서 쓰던 학교와 서버를 확인해 정식판에 연결해요. 등록 정보가 필요하면 담당자가 Google 데스크톱 앱 원본을 한 번 선택해 주세요.'],
  update:['정식판 설치와 업데이트','공개된 Windows 정식판의 버전과 파일 지문을 확인해요. 설치가 필요하면 버전과 크기를 먼저 알려 드려요.']
 }[mode];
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
 return {name:str('school'),schoolId:mode==='manual'?str('code'):id,domain,members};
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
  const mgr=str('manager').toLowerCase();
  const folder=str('folder').replace(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\//,'').split(/[?#]/)[0];
  if(!mgr.endsWith('@'+cfg.domain)||cfg.members.some(m=>m.email===mgr))return warn('교직원 명단에 없는 학교 공용 계정을 입력하세요.','manager');
  if(!/^[\w-]{10,180}$/.test(folder))return warn('학교 공유 드라이브의 폴더 주소를 확인하세요.','folder');
  cfg.sheets={enabled:true,sharedFolderId:folder,sharedDriveManager:mgr};
 }
 return cfg;
}
function report({label,pct,installing}){
 $('label').textContent=label+(pct!=null?' · '+pct+'%':'');
 if(pct==null)$('bar').removeAttribute('value');else $('bar').value=pct;
 show('stop',!installing);$('progress').scrollIntoView({block:'center'});
}
function lock(on){
 busy=on;show('progress',on);show('back',!on&&page!=='complete');show('next',!on);show('stop',on);
 for(const e of document.querySelectorAll('section:not([hidden]) input,section:not([hidden]) textarea,section:not([hidden]) button'))e.disabled=on||!!e.closest('[hidden]');
}
async function go(action,cfg){
 if(busy)return;
 foot.hidden=false;show('retryOpen',false);lock(true);show('notice',false);report({label:'준비 중'});
 try{
  const r=await bridge.run(action,cfg);
  if(r.tokens)show('revoke',true);
  if(!r.ok){show('retryOpen',!!base.version&&action==='update');return warn(r.error||'설치 정보를 확인하지 못했어요.')}
  if(action==='open')return;
  $('finished').textContent='업무 대시보드 v'+r.version+' 준비 완료';
  $('after').textContent=r.connected?'본인의 AIEP로 로그인하세요. 첫 서버 사용은 관리자 승인이 필요할 수 있어요. 드라이브는 정식판에서 사용에 동의하세요.':
   r.state==='empty'?'학교 설정은 아직 없어요. 정식판에서 설정하거나 마법사를 다시 열어 학교를 연결하세요.':r.state==='previous'?'프로그램만 확인했어요. 이전 설정은 마법사에서 이어받을 수 있어요.':'이 PC에 있는 설정을 그대로 두었어요.';
  screen('complete');
 }catch{warn('설치를 확인하지 못했어요. 연결 상태를 확인하고 다시 시도하세요.')}
 finally{lock(false);if(page==='welcome')foot.hidden=true}
}
for(const btn of document.querySelectorAll('[data-link]'))btn.onclick=()=>bridge.link(btn.dataset.link);
for(const n of ['sfAuto','teacher','manual','update','legacy'])$(n).onclick=()=>start(n==='sfAuto'?'auto':n);
$('steps').onsubmit=e=>{
 e.preventDefault();if(busy)return;
 if(page==='sfAuth')screen('people');
 else if(page==='people'){
  data=people();if(!data)return;
  $('review').textContent=data.name+' · 최초 관리자 '+data.members[0].email+' · 추가 교직원 '+(data.members.length-1)+'명';
  screen('connect');
 }else if(page==='connect'){data=options();if(data)go(mode,data)}
 else if(page==='confirm')go(mode);
 else if(page==='complete')go('open');
};
$('back').onclick=()=>{if(!busy)screen(page==='connect'?'people':page==='people'?'sfAuth':'welcome')};
$('stop').onclick=()=>bridge.cancel();
$('launch').onclick=$('retryOpen').onclick=()=>go('open');
async function begin(){
 if(!bridge){$('status').textContent='Windows에서 설치 마법사 EXE를 열어 주세요.';return}
 bridge.onProgress(report);
 base=await bridge.run('status');
 if(base.error){$('status').textContent='설치된 프로그램을 확인할 수 없어요.';return warn(base.error)}
 const empty=base.state==='empty';
 const intro={empty:'학교 설정을 처음 준비하는 PC예요.',existing:'이미 학교 설정이 있어요. 정식판만 확인할게요.',previous:'이전 마법사의 학교 설정을 찾았어요.',partial:'기존 로그인 기록을 보호하기 위해 정식판에서 학교 설정을 확인해 주세요.'};
 $('status').textContent=(base.version?'설치된 정식판 v'+base.version+' · ':'')+intro[base.state];
 for(const k of ['sfAuto','teacher','manual'])show(k,empty);
 show('legacy',base.state==='previous');show('choices',true);
 show('launch',!!base.version&&base.state==='existing');
 if(base.version)$('updateLabel').textContent='정식판 업데이트 확인';
 screen('welcome');
}
begin().catch(()=>warn('설치 상태를 확인할 수 없어요. 정식판을 닫고 다시 열어 주세요.'));
