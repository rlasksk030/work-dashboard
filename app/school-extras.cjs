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
    if(!items.length)return {enabled:true,...last,notice:'등록된 학사일정이 없어요. 기존 일정은 유지해요.'};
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
module.exports={codes,schedule,neisService,notifier};
