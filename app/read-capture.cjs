'use strict';
const {Worker}=require('node:worker_threads');
const path=require('node:path');
let busy=false;
async function readCapture(pixels,width,height,latin=false,table=false,detail=false){
  if(busy||![width,height].every(x=>Number.isInteger(x)&&x>0&&x<=4200)||
     !(pixels instanceof Uint8Array)||pixels.length!==width*height||pixels.length>8000000)return '';
  busy=true;
  let worker,timer;
  try{
    const root=__dirname.replace(/([\\/])app\.asar([\\/])/,'$1app.asar.unpacked$2');
    worker=new Worker(path.join(root,'ocr-worker.cjs'),{workerData:{pixels,width,height,latin:latin===true,table:table==='grid'?'grid':table===true,detail:detail===true}});
    return await new Promise(resolve=>{
      timer=setTimeout(()=>resolve(''),table?90000:30000);
      worker.once('message',value=>resolve(typeof value==='string'?value:''));
      worker.once('error',()=>resolve(''));
      worker.once('exit',()=>resolve(''));
    });
  }catch{return ''}
  finally{
    clearTimeout(timer);
    try{await worker?.terminate()}finally{busy=false}
  }
}
// 표가 든 캡처를 줄과 칸으로 돌려줍니다. rows는 한글 자료로, digits는 영문 자료로 읽은 것입니다.
async function readTable(pixels,width,height){
  const raw=await readCapture(pixels,width,height,false,true);
  if(!raw)return null;
  try{
    const {kor,eng}=JSON.parse(raw),{rows}=require('./capture-table.cjs');
    return {rows:rows(kor),digits:rows(eng)};
  }catch{return null}
}
// 선으로 그린 표(업무배정표, 연락망, 계정 안내)를 줄마다 칸 수가 같은 표로 읽습니다.
async function readGrid(pixels,width,height){
  const raw=await readCapture(pixels,width,height,false,'grid');
  if(!raw)return null;
  try{
    const {kor,layout,read}=JSON.parse(raw);
    return require('./capture-table.cjs').grid(kor,layout,read);
  }catch{return null}
}
// 손으로 쓴 쪽지를 읽습니다. 설치 파일에 함께 든 모델로 이 PC에서만 읽고, 줄마다 글·자리·또렷함을 돌려줍니다.
let handBusy=false;
async function readHand(pixels,width,height,cells=null){
  if(handBusy||![width,height].every(x=>Number.isInteger(x)&&x>0&&x<=4200)||
     !(pixels instanceof Uint8Array)||pixels.length!==width*height||pixels.length>8000000)return null;
  handBusy=true;
  let worker,timer;
  try{
    const root=__dirname.replace(/([\\/])app\.asar([\\/])/,'$1app.asar.unpacked$2');
    worker=new Worker(path.join(root,'hand-worker.cjs'),{workerData:{pixels,width,height,cells}});
    const raw=await new Promise(resolve=>{
      timer=setTimeout(()=>resolve(''),60000);
      worker.once('message',value=>resolve(typeof value==='string'?value:''));
      worker.once('error',()=>resolve(''));
      worker.once('exit',()=>resolve(''));
    });
    const lines=raw?JSON.parse(raw).lines:null;
    if(cells)return lines?.length===cells.length?lines:null;
    // 종이 결이나 그림자가 글자로 읽힌 흐릿한 줄은 버린다.
    return Array.isArray(lines)?lines.filter(l=>l&&typeof l.text==='string'&&l.text&&l.sure>=50).slice(0,400):null;
  }catch{return null}
  finally{
    clearTimeout(timer);
    try{await worker?.terminate()}finally{handBusy=false}
  }
}
// 쪽지 캡처를 읽습니다. 화면을 찍은 인쇄 글자는 지금까지처럼 읽고, 손글씨나 흐린 사진처럼 또렷하지 않게 읽힌 것만
// 손글씨 인식기로 다시 읽습니다. hand가 true면 손글씨 인식기의 글이므로 날짜와 시각을 사람이 확인해야 합니다.
const SURE=88,ALIKE=0.93;
// 쪽지는 한 번에 하나씩 읽는다. 두 장이 겹치면 한쪽 인식기만 돌아, 인쇄 글자가 손글씨로(또는 그 반대로) 잘못 갈린다.
let noteTail=Promise.resolve(),noteWaiting=0;
// busy: 읽을 차례가 오지 않아 읽지 못했다는 뜻이다. ‘글자가 없다’와 다르므로 화면이 따로 알린다.
const BUSY={text:'',hand:false,busy:true};
function readNote(pixels,width,height){
  if(noteWaiting>=3)return Promise.resolve({...BUSY});
  noteWaiting++;
  const run=noteTail.then(()=>readNoteNow(pixels,width,height)).catch(()=>({text:'',hand:false})).finally(()=>{noteWaiting--});
  noteTail=run;
  return run;
}
async function readNoteNow(pixels,width,height){
  // 다른 캡처(표·명단)를 읽는 중이면 끝나기를 기다린다. ‘바빠서 못 읽음’을 ‘글자가 없음’으로 알면 손글씨로 잘못 가른다.
  for(let i=0;(busy||handBusy)&&i<400;i++)await new Promise(r=>setTimeout(r,100));
  if(busy||handBusy)return {...BUSY};
  const raw=await readCapture(pixels,width,height,false,false,true);
  let print=null;
  try{print=raw?JSON.parse(raw):null}catch{}
  const {readUrls}=require('./url-read.cjs');
  // 주소 속 닮은 글자는 크기와 모양을 재서 가리고, 두 줄로 나뉜 주소는 잇는다. 재지 못한 글자는 읽은 그대로 둔다.
  // 주소마다 그림의 자리도 돌려주어, 화면이 원본을 보여 주며 확인받게 한다.
  const mend=list=>{try{return readUrls(list,pixels,width,height)}catch{return {lines:list,urls:[]}}};
  let urls=[];
  if(typeof print?.text==='string'&&Array.isArray(print.lines)&&/https?[:\/]/i.test(print.text)){
    const was=print.lines.map(l=>({text:String(l?.t||''),x:+l?.x||0,y:+l?.y||0,w:+l?.w||0,h:+l?.h||0})),{lines:now,urls:seen}=mend(was);
    // 줄 글을 그대로 이어 붙인 글일 때만 함께 고친다.
    if(was.map(l=>l.text).join('\n')===print.text){print={...print,text:now.map(l=>l.text).join('\n'),lines:now.map(l=>({t:l.text,x:l.x,y:l.y,w:l.w,h:l.h}))};urls=seen}
  }
  // 또렷하게 읽힌 화면 캡처는 그대로 쓴다. 손글씨 인식기를 돌리지 않으므로 느려지지도 않는다.
  if(typeof print?.text==='string'&&print.text&&print.sure>=SURE)return {text:print.text,hand:false,urls};
  const hand=await readHand(pixels,width,height);
  const own=Array.isArray(hand)?mend(hand):null,note=settleNote(print,own?own.lines:hand);
  return {...note,urls:note.hand&&own?own.urls:urls};
}
// 또렷하지 않게 읽힌 그림에서, 인쇄 글자 인식기의 결과(print)와 손글씨 인식기의 줄(hand) 가운데 무엇을 쓸지 정한다.
// check가 true면 또렷하지 않은 글을 그대로 돌려준 것이다. 화면은 알아서 등록하지 않고 원본을 보여 주며 확인을 받는다.
function settleNote(print,hand){
  const text=typeof print?.text==='string'?print.text:'';
  // 손글씨 인식기가 실패했거나 아무 줄도 못 찾았다. 또렷하지 않은 글을 믿고 등록하게 두지 않는다.
  if(!Array.isArray(hand)||!hand.length)return text?{text,hand:false,check:true}:{text:'',hand:false};
  try{
    const {alike,mendDigits}=require('./hand-read.cjs');
    // 두 인식기가 거의 같게 읽었으면 인쇄 글자다. 띄어쓰기를 더 잘 지키는 지금 인식기 것을 쓴다.
    if(text&&alike(text,hand.map(l=>l.text).join(''))>=ALIKE){
      // 거의 같아도 한 글자가 뜻을 바꾼다(‘18일’과 ‘19일’, ‘오전’과 ‘오후’, ‘한다’와 ‘안 한다’, ‘2:00 PM’과 ‘2:00 AM’).
      // 바뀌면 안 되는 말을 목록으로 다 적을 수는 없으므로, 띄어쓰기와 문장부호를 뺀 글자가 모두 같을 때만 그대로 믿는다.
      // 한 글자라도 다르면 또렷하지 않은 글이다. 알아서 등록하게 두지 않고 원본을 보여 주며 확인을 받는다.
      const plain=t=>String(t).normalize('NFKC').replace(/[^0-9A-Za-z가-힣]/g,'').toUpperCase();
      return plain(text)===plain(hand.map(l=>l.text).join(''))?{text,hand:false}:{text,hand:false,check:true};
    }
    const lines=mendDigits(hand,(Array.isArray(print?.lines)?print.lines:[]).map(l=>({text:String(l?.t||''),x:+l?.x||0,y:+l?.y||0,w:+l?.w||0,h:+l?.h||0})));
    return {text:lines.map(l=>l.text).join('\n').slice(0,12000),hand:true};
  }catch{
    return text?{text,hand:false,check:true}:{text:'',hand:false};
  }
}
module.exports={readBudgetCells:(p,w,h,boxes)=>readHand(p,w,h,boxes),readCapture,readTable,readGrid,readHand,readNote,settleNote};
