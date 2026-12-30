'use strict';
const {policy}=require('../app/school-login.cjs');
const {member}=require('./access.cjs');
const {inspectSQL,layout,upgradeSQL,probe,ready}=require('./database.cjs');
const messages={
 ...require('./management.cjs').issues,
 pending:'학교 서버에서 사용 중인 관리자 본인의 교직원 AIEP로 확인하세요.',
 account:'학교 관리자 본인의 AIEP로 다시 로그인하세요.',
 probe:'공동 업무와 주간업무 연결을 확인하지 못했어요. 인터넷과 학교 서버 상태를 확인한 뒤 다시 점검하세요.',
 owner:'해당 학교 Supabase 조직의 소유자이면서 대시보드 관리자인 본인 AIEP가 필요해요. 선택한 학교 조직과 조회 권한을 확인하세요.',
 schema:'학교 번호, 기존 표 또는 권한이 일치하지 않아요. 서버를 변경하지 않았어요. 학교 담당자에게 확인하세요.',
 partial:'주간업무의 일부 칸이나 권한이 예상과 달라요. 자동 변경을 멈췄어요. 학교 담당자에게 서버 상태를 확인해 주세요.',
 cancel:'점검을 중단했어요. 이미 적용된 내용은 유지됩니다. 다시 점검하면 남은 작업만 확인해요.',
 retry:'반영 결과를 확인하지 못했어요. 잠시 후 학교 서버 연결 점검을 다시 실행하세요. 학교를 새로 만들 필요는 없어요.'
};
function requireOK(value,reason){if(!value)throw Error(reason)}
async function diagnose(doc,client,io){
 let stage='pending',tokens=false;
 const check=()=>requireOK(io.active()&&!io.signal.aborted,'cancel');
 try{
  const cfg=policy(doc),s=cfg.server;
  check();
  const {user,session}=io.enrollment||await member(doc,client,null,'admin',{...io,diagnosis:true});
  requireOK(user.email!==cfg.sharedDriveManager&&session,'account');
  check();stage='probe';
  io.progress('공동 업무와 주간업무 연결 확인 중');
  if(!io.enrollment&&await probe(s,session.access,io)==='ready')return {ok:true,week:'ready'};
  check();
  if(!await io.confirm()){
   if(io.enrollment)throw Error('cancel');
   return {ok:true,week:'missing'};
  }
  check();stage='owner';
  if(io.connect){stage='oauth';io.progress('브라우저에서 학교 조직을 선택하고 동의하세요')}
  const token=io.connect?await io.connect(s.project):await io.secret();
  check();stage='owner';
  tokens=!io.connect;
  requireOK(token,'cancel');
  if(!io.connect)requireOK(/^sbp_fc[a-zA-Z0-9_-]{20,250}$/.test(token),'owner');
  // 2026-12-30 실제 Supabase로 확인: 브라우저 동의(OAuth)로 받은 허락은 '내 정보'를 읽지 못하고(401),
  // 동의 화면에서 프로젝트만 고른 허락은 조직·구성원도 읽지 못한다(403). soft면 그때 null을 돌려준다.
  const oauth=!!io.connect;
  async function mg(route,query,soft){
   check();
   const res=await (io.send||fetch)('https://api.supabase.com/v1/'+route,{
    method:query?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.any([io.signal,AbortSignal.timeout(45000)]),
    ...(query?{body:JSON.stringify({query})}:{})});
   check();
   if(soft&&(res.status===401||res.status===403))return null;
   requireOK(res.ok,stage);
   return res.json();
  }
  io.progress('해당 학교의 Supabase 소유자와 표 확인 중');
  const base='projects/'+s.project;
  const profile=oauth?null:await mg('profile');
  if(!oauth)requireOK(typeof profile.gotrue_id==='string'&&profile.gotrue_id&&profile.primary_email?.toLowerCase()===user.email,'owner');
  const project=await mg(base);
  const slug=project.organization_slug;
  requireOK(project.ref===s.project&&project.status==='ACTIVE_HEALTHY'&&typeof slug==='string'&&/^[\w-]{1,100}$/.test(slug),'owner');
  // 조직을 읽지 못하는 허락이어도 아래 SQL의 만들기 전 확인(이 서버의 관리자인지)은 그대로 거친다.
  const org=await mg('organizations/'+slug,null,oauth);
  if(org){
   requireOK(org.plan==='free'&&org.id&&org.id===project.organization_id,'owner');
   const owners=await mg('organizations/'+slug+'/members',null,oauth);
   if(owners)requireOK(Array.isArray(owners)&&owners.some(x=>(!profile||x.user_id===profile.gotrue_id)&&x.role_name?.toLowerCase()==='owner'&&
     (!x.email||x.email.toLowerCase()===user.email)),'owner');
  }
  stage='schema';
  const sql=q=>mg(base+'/database/query',q);
  const state=async()=>layout((await sql(inspectSQL))[0],s.schoolId,true);
  if(io.enrollment){
   await state();check();
   await require('./admission.cjs').enable(doc,session.uid,session.access,sql,io);
   check();return {ok:true,tokens};
  }
  const old=await state()==='old';
  check();
  stage='retry';
  if(old){
   io.progress('기존 일정은 유지하고 주간업무 설정 추가 중');
   await sql(upgradeSQL(s.schoolId,session.uid));
   requireOK(await state()==='ready','retry');
  }
  io.progress('학교 서버에서 주간업무 연결 다시 확인 중');
  requireOK(await ready(s,session.access,io),'retry');
  check();
  return {ok:true,week:'ready',repaired:old,tokens};
 }catch(err){
  const reason=io.signal.aborted?'cancel':stage==='retry'?'retry':Object.hasOwn(messages,err.message)?err.message:stage;
  return {error:messages[reason],reason,tokens};
 }
}
module.exports={diagnose};
