'use strict';
// OZ 형식은 설치된 Windows 뷰어에서 연다. 뷰어 화면은 사용자가 따로 허용할 때만 읽는다.
const path=require('node:path').win32;
const fs=require('node:fs/promises');
function localReport(p){
 return typeof p==='string'&&p.length<=1024&&/^[A-Za-z]:\\/.test(p)&&/\.ozd$/i.test(p)&&
  !/[:/"<>|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(p.slice(2))&&
  p.slice(3).split('\\').every(s=>s&&!/[. ]$/.test(s)&&!/^(?:aux|prn|nul|con|com\d|lpt\d)(?:\.|$)/i.test(s));
}
async function checkReport(p,io=fs){
 if(!localReport(p))return false;
 const stat=await io.lstat(p);
 if(!stat.isFile()||stat.size<16||stat.size>50*1024*1024||(await io.realpath(p)).toLowerCase()!==p.toLowerCase())return false;
 const f=await io.open(p,'r');
 try{
  const header=Buffer.alloc(4);
  const {bytesRead}=await f.read(header,0,4,0);
  return bytesRead===4&&header.toString('latin1',0,3)==='OZP'&&header[3]===3;
 }finally{await f.close()}
}
async function openReport(p,{allowed,confirm,launch,check=checkReport}){
 try{
  if(!allowed()||!localReport(p)||!await check(p))return 'invalid';
  if(!allowed()||!await confirm(path.basename(p))||!allowed())return 'cancel';
  if(!await check(p)||!allowed())return 'invalid';
  return await launch(p)?'viewer':'opened';
 }catch{return 'failed'}
}
function ozWindow(s){
 return /^window:\d+:\d+$/.test(s.id)&&typeof s.name==='string'&&s.name.length<=400&&
  !/[\r\n\u202a-\u202e\u2066-\u2069]/.test(s.name)&&
  !/ - (?:Google Chrome|Microsoft Edge|Mozilla Firefox|네이버 웨일)(?: .*)?$/i.test(s.name)&&
  /(?:^|[ \[(–—-])(?:OZ\s*(?:Report\s*)?Viewer|오즈\s*(?:리포트\s*)?뷰어)(?=$|[\s\])\-–—:0-9])/i.test(s.name);
}
// 창 이름만 확인한다. 화면 전체나 다른 창의 미리보기는 요청하지 않는다.
async function chooseWindow(req,{allowed,sources,choose}){
 if(!req.frame||!req.userGesture||!req.videoRequested||req.audioRequested||!allowed())return null;
 const candidates=(await sources()).filter(ozWindow);
 if(!candidates.length||candidates.length>6||!allowed())return null;
 const i=await choose(candidates.map(x=>x.name));
 const target=candidates[i];
 if(!target||!allowed())return null;
 // 열려 있던 창의 제목 또는 창 번호가 달라졌다면 다시 선택해야 한다.
 const after=await sources();
 return allowed()?after.find(s=>s.id===target.id&&s.name===target.name)||null:null;
}
module.exports={checkReport,localReport,openReport,ozWindow,chooseWindow};
