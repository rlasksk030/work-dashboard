'use strict';
// 같은 사람이 이 PC의 다른 저장 공간에 넣어 둔 자료를 찾아 읽어 옵니다.
// 읽기만 합니다. 원래 공간의 자료는 지우거나 고치지 않습니다.
//  - local: 로그인 없이 넣어 둔 자료(기본 공간)
//  - role : 같은 계정인데 역할(선생님·관리자)이 바뀌기 전의 공간
//  - old  : 같은 구글 계정으로 예전에 쓰던 공간(학교 식별자를 바꾼 경우). 로그인할 때 적어 둔 것만 찾습니다.
// 다른 사람의 공간은 열지 않습니다.
const crypto=require('node:crypto');
const LIMIT=12*1024*1024;
const SECRET=['locks','lockLog','accounts','signups'];
const UI_SECRET=['login','masked','domain','oneAcct','sheetFolders'];
const SHEET_LINK=['gsBase','publish','pendingShare','audience','draftChoice','clash'];
const named=p=>typeof p==='string'&&/^persist:school-[A-Za-z0-9_-]{16,64}-(admin|teacher)$/.test(p);
const person=subject=>crypto.createHash('sha256').update('wd-space|'+subject).digest('base64url');

// 잠금 정보·가입 정보·로그인 흔적은 옮기지 않습니다. 백업 파일과 같은 기준입니다.
function strip(text){
  if(typeof text!=='string'||!text||text.length>LIMIT)return null;
  let v;try{v=JSON.parse(text)}catch{return null}
  if(!v||typeof v!=='object'||Array.isArray(v)||!Array.isArray(v.events))return null;
  for(const k of SECRET)delete v[k];
  if(v.ui&&typeof v.ui==='object'&&!Array.isArray(v.ui))for(const k of UI_SECRET)delete v.ui[k];
  if(Array.isArray(v.sheets))v.sheets=v.sheets.filter(s=>s&&typeof s==='object'&&!Array.isArray(s))
    .map(s=>{for(const k of SHEET_LINK)delete s[k];return s});
  return JSON.stringify(v);
}
// 쓰고 있던 쪽을 먼저, 다른 쪽을 그다음에 돌려줍니다.
function sets(raw){
  if(!raw||typeof raw!=='object')return [];
  const order=raw.space==='live'?[raw.live,raw.base]:[raw.base,raw.live];
  return order.map(strip).filter(Boolean);
}
// 자료가 들어 있는데 읽을 수 없는 까닭. big: 너무 크다, broken: 글이 깨졌거나 대시보드 자료의 모양이 아니다. 비어 있으면 ''이다.
function spoiled(raw){
  const why=v=>{
    if(typeof v!=='string')return v?.big?'big':'';
    if(v.length>LIMIT)return 'big';
    if(!v.trim())return '';
    let x;try{x=JSON.parse(v)}catch{return 'broken'}
    return x===null||x&&typeof x==='object'&&(Array.isArray(x.events)||!Object.keys(x).length)?'':'broken';
  };
  return raw&&typeof raw==='object'?why(raw.live)||why(raw.base):'';
}
function create({ledger,exists,open}){
  const book=()=>{try{const b=ledger.read();return b&&typeof b==='object'&&!Array.isArray(b)?b:{}}catch{return {}}};
  // 로그인할 때마다 이 계정이 쓴 저장 공간을 적어 둡니다. 나중에 공간이 바뀌어도 예전 것을 찾을 수 있습니다.
  function note(user){
    if(user?.mode!=='school'||typeof user.subject!=='string'||!user.subject||!named(user.partition))return false;
    const all=book(),key=person(user.subject),list=Array.isArray(all[key])?all[key].filter(named):[];
    if(list.includes(user.partition))return false;
    all[key]=[...list,user.partition].slice(-12);
    try{ledger.write(all);return true}catch{return false}
  }
  function places(user){
    if(user?.mode!=='school'||!named(user.partition))return [];
    const out=[{from:'local',partition:''}],seen=new Set([user.partition]);
    const add=(from,p)=>{if(!named(p)||seen.has(p)||!exists(p))return;seen.add(p);out.push({from,partition:p})};
    const m=user.partition.match(/^(.*-)(admin|teacher)$/);
    add('role',m[1]+(m[2]==='admin'?'teacher':'admin'));
    const mine=typeof user.subject==='string'&&user.subject?book()[person(user.subject)]:null;
    for(const p of Array.isArray(mine)?mine:[])add('old',p);
    return out;
  }
  // 읽지 못한 공간은 ‘자료 없음’과 다르다. 한 번 더 열어 보고, 그래도 안 되면 failed로 돌려줘 화면이 그렇게 알리게 한다.
  // 열리기는 했는데 자료가 상했거나 너무 크면 다시 열어도 같으므로 까닭(why)을 함께 돌려준다.
  async function look(user){
    const out=[];
    for(const place of places(user)){
      let raw;
      for(let n=0;n<2&&raw===undefined;n++)try{raw=await open(place.partition,n)}catch{}
      const found=sets(raw),why=spoiled(raw);
      if(raw===undefined)out.push({from:place.from,sets:[],failed:true});
      else if(found.length||why)out.push({from:place.from,sets:found,...(why?{failed:true,why}:{})});
    }
    return out;
  }
  // 찾고 있는 사이에 또 누르면 새로 열지 않고 같은 결과를 함께 기다린다. 사람이 바뀌었으면 새로 찾는다.
  let now=null;
  function find(user){
    if(now?.user===user)return now.job;
    const mine=now={user,job:look(user).finally(()=>{if(now===mine)now=null})};
    return mine.job;
  }
  return {note,places,find};
}
module.exports={create,strip,sets,named,person,LIMIT};
