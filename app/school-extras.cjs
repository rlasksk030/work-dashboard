'use strict';
const {day}=require('./school-team.cjs');
const fs=require('node:fs');
const path=require('node:path');
function codes(n){
 if(typeof n?.office!=='string'||!/^[A-Z]\d{2}$/.test(n.office)||
    typeof n?.code!=='string'||!/^\d{7}$/.test(n.code))throw Error('codes');
 return {office:n.office,code:n.code};
}
async function schedule(config,year,key,send=fetch){
 const {office,code}=codes(config);
 if(!Number.isInteger(year)||year<2000||year>2099||!key||!/^[a-zA-Z0-9]{12,100}$/.test(key))throw Error('config');
 const from=year+'0301',end=(year+1)+'0229';
 const events=new Map();
 let count=0,total;
 for(let p=1;p<=20;p++){
  const query=new URLSearchParams({Type:'json',KEY:key,pIndex:String(p),pSize:'500',
    ATPT_OFCDC_SC_CODE:office,SD_SCHUL_CODE:code,AA_FROM_YMD:from,
    AA_TO_YMD:day((year+1)+'-02-29')?end:(year+1)+'0228'});
  const response=await send('https://open.neis.go.kr/hub/SchoolSchedule?'+query,
   {redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('network');
  const body=await response.json(),page=body.SchoolSchedule;
  if(body.RESULT?.CODE==='INFO-200'&&p===1)return [];
  const head=page?.[0]?.head,rows=page?.[1]?.row;
  const size=Number(head?.find(x=>x.list_total_count!=null)?.list_total_count);
  if(!Number.isInteger(size)||!Array.isArray(rows)||!rows.length||
    !head.some(x=>x.RESULT?.CODE==='INFO-000')||(p>1&&total!==size))throw Error('partial');
  total=size;
  for(const row of rows){
   const raw=String(row.AA_YMD),date=raw.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
   const title=String(row.EVENT_NM||'').trim();
   if(!day(date)||raw<from||raw>end||row.ATPT_OFCDC_SC_CODE!==office||
     String(row.SD_SCHUL_CODE)!==code||!title||title.length>250)throw Error('wrong data');
   events.set(date+'|'+title,{title,date});
  }
  count+=rows.length;
  if(count===total)return [...events.values()];
  if(count>total)break;
 }
 throw Error('partial');
}
// 학교 이름으로 교육청 코드와 표준학교코드를 찾습니다. 나이스의 공개 학교 기본정보만 읽습니다.
// 인증키가 없으면 나이스가 5곳까지만 알려 주므로 교육청으로 좁혀 찾습니다.
async function findSchools(input,key,send=fetch){
 const name=typeof input?.name==='string'?input.name.trim().replace(/\s+/g,' '):'';
 const office=input?.office||'';
 if(name.length<2||name.length>30||/[^가-힣A-Za-z0-9 ()·.-]/.test(name))throw Error('name');
 if(office&&(typeof office!=='string'||!/^[A-Z]\d{2}$/.test(office)))throw Error('office');
 const keyed=typeof key==='string'&&/^[a-zA-Z0-9]{12,100}$/.test(key);
 const query=new URLSearchParams({Type:'json',pIndex:'1',pSize:keyed?'50':'5',SCHUL_NM:name});
 if(keyed)query.set('KEY',key);
 if(office)query.set('ATPT_OFCDC_SC_CODE',office);
 const response=await send('https://open.neis.go.kr/hub/schoolInfo?'+query,
  {redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('network');
 const body=await response.json();
 if(body?.RESULT?.CODE==='INFO-200')return {schools:[],total:0};
 const head=body?.schoolInfo?.[0]?.head,rows=body?.schoolInfo?.[1]?.row;
 const total=Number(head?.find(x=>x.list_total_count!=null)?.list_total_count);
 if(!Number.isInteger(total)||total<1||!Array.isArray(rows)||!rows.length||rows.length>50||
   !head.some(x=>x.RESULT?.CODE==='INFO-000'))throw Error('partial');
 const text=(v,max)=>typeof v==='string'?v.replace(/[\x00-\x1f]/g,' ').trim().slice(0,max):'';
 const schools=[],seen=new Set();
 for(const row of rows){
  const item={office:text(row?.ATPT_OFCDC_SC_CODE,3),code:text(String(row?.SD_SCHUL_CODE??''),7),name:text(row?.SCHUL_NM,60),
   officeName:text(row?.ATPT_OFCDC_SC_NM,40),kind:text(row?.SCHUL_KND_SC_NM,20),address:text(row?.ORG_RDNMA,120)};
  // 요청과 다른 교육청이나 형식이 틀린 코드가 섞이면 결과 전체를 쓰지 않습니다.
  if(!/^[A-Z]\d{2}$/.test(item.office)||!/^\d{7}$/.test(item.code)||!item.name||(office&&item.office!==office))throw Error('wrong data');
  if(seen.has(item.office+item.code))continue;
  seen.add(item.office+item.code);schools.push(item);
 }
 return {schools,total:Math.max(total,schools.length)};
}
function schoolFinder({dir,send}){
 let busy=false,last=0;
 return async input=>{
  if(busy)return {error:'busy'};
  busy=true;
  try{
   // 연속 검색은 1초 간격으로 보냅니다.
   const wait=last+1000-Date.now();
   if(wait>0)await new Promise(r=>setTimeout(r,wait));
   last=Date.now();
   let key='';
   try{key=fs.readFileSync(path.join(dir,'neis-key.txt'),'utf8').trim()}catch{}
   return await findSchools(input,key,send);
  }catch(e){return {error:['name','office'].includes(e?.message)?e.message:'network'}}
  finally{busy=false}
 };
}
// 인증키는 담당자가 PC에 설치합니다. 화면과 백업에는 보내지 않습니다.
function neisService({dir,cache,readConfig,send}){
 let busy=false;
 return async refresh=>{
  try{
   const cfg=readConfig();
   if(!cfg?.neis)return {enabled:false};
   const {office,code}=codes(cfg.neis);
   const date=new Date(),year=date.getFullYear()-(date.getMonth()<2?1:0);
   const id=cfg.school+'-'+office+'-'+code+'-'+year;
   const old=cache.read();
   const last=old?.id===id?old:null;
   if(busy||(!refresh&&last&&Date.now()-last.at<86400000))return {enabled:true,...last};
   busy=true;
   try{
    const key=fs.readFileSync(path.join(dir,'neis-key.txt'),'utf8').trim();
    const items=await schedule(cfg.neis,year,key,send);
    if(!items.length)return {enabled:true,...last,empty:true,notice:'등록된 학사일정이 없어요. 기존 일정은 유지해요.'};
    const next={id,year,items,at:Date.now()};cache.write(next);
    return {enabled:true,...next};
   }catch{return {enabled:true,...last,notice:'나이스 연결과 인증키를 확인해 주세요. 기존 일정은 유지해요.'}}
   finally{busy=false}
  }catch{return {enabled:false,notice:'학사일정 설정을 확인해 주세요.'}}
 };
}
function notifier({show,clock=Date.now}){
 let last=0;
 return count=>{
  const now=clock();
  if(!Number.isSafeInteger(count)||count<1||count>10000||now-last<30000)return false;
  const ok=show({title:'업무 대시보드',body:'확인할 업무 알림이 '+count+'건 있어요. 대시보드에서 확인해 주세요.',silent:true});
  if(ok)last=now;
  return ok;
 };
}
// 평일 아침의 오늘 마감 알림. 화면이 고른 제목(둘까지)과 건수만 받아 문구를 만든다. 화면에서 이미 가렸지만 한 번 더 거른다.
const PRIVATE=/학생|상담|학부모|보호자|아동|학폭|폭력|비밀번호|비번|암호|계정|아이디|주민|연락처|전화|주소|@|\d{2,4}[-. ]\d{3,4}[-. ]\d{4}|\d{6,}/;
// 한 글자씩 띄어 쓴 말도 붙여서 본다(화면의 unspread와 같은 규칙).
const hidden=t=>PRIVATE.test(t)||PRIVATE.test(t.replace(/(?<![가-힣\d])([가-힣])\s+(?=[가-힣][을를이가은는의과와도에로]?(?![가-힣]))/g,'$1'))||/비밀 번호|연락 처|학부 모|학 부모|보호 자/.test(t);
function morningNotifier({show}){
 return input=>{
  const count=input?.count,given=Array.isArray(input?.titles)?input.titles:[];
  if(!Number.isSafeInteger(count)||count<1||count>10000||given.length>2||given.length>count||given.some(t=>typeof t!=='string'))return false;
  const titles=given.map(t=>t.replace(/[\u0000-\u001f\u007f]+/g,' ').trim()).filter(t=>t&&t.length<=24&&!hidden(t)),rest=count-titles.length;
  const body=titles.length?titles.join(', ')+(rest?' 외 '+rest+'건':''):'자세한 내용은 대시보드에서 확인해 주세요.';
  return show({title:'오늘 마감 '+count+'건',body,silent:false});
 };
}
module.exports={codes,schedule,neisService,notifier,morningNotifier,findSchools,schoolFinder};
