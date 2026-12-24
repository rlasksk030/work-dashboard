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
async function readHand(pixels,width,height){
  if(handBusy||![width,height].every(x=>Number.isInteger(x)&&x>0&&x<=4200)||
     !(pixels instanceof Uint8Array)||pixels.length!==width*height||pixels.length>8000000)return null;
  handBusy=true;
  let worker,timer;
  try{
    const root=__dirname.replace(/([\\/])app\.asar([\\/])/,'$1app.asar.unpacked$2');
    worker=new Worker(path.join(root,'hand-worker.cjs'),{workerData:{pixels,width,height}});
    const raw=await new Promise(resolve=>{
      timer=setTimeout(()=>resolve(''),60000);
      worker.once('message',value=>resolve(typeof value==='string'?value:''));
      worker.once('error',()=>resolve(''));
      worker.once('exit',()=>resolve(''));
    });
    const lines=raw?JSON.parse(raw).lines:null;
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
  // 또렷하게 읽힌 화면 캡처는 그대로 쓴다. 손글씨 인식기를 돌리지 않으므로 느려지지도 않는다.
  if(typeof print?.text==='string'&&print.text&&print.sure>=SURE)return {text:print.text,hand:false};
  return settleNote(print,await readHand(pixels,width,height));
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
      // 글은 거의 같아도 숫자가 다르면(‘18일’과 ‘19일’) 어느 쪽이 맞는지 원본 없이는 모른다. 알아서 등록하게 두지 않는다.
      const nums=t=>(String(t).match(/\d+/g)||[]).join(' ');
      // 숫자가 같아도 때와 뜻을 바꾸는 말이 한쪽에만 있으면(‘오전’과 ‘오후’, ‘2시’와 ‘2시 반’, ‘취소’) 마찬가지다.
      // 열리는지를 말하는 말이 엇갈릴 때도 그렇다(‘진행’과 ‘중지’, ‘실시’와 ‘중단’, ‘진행’과 ‘보류’). 글이 길어 거의 같아 보여도 뜻은 반대다.
      const words=t=>(String(t).replace(/\s+/g,'').match(/오전|오후|아침|저녁|새벽|정오|자정|시반|교시|취소|연기|변경|마감|불참|제외|금지|없|않|안합|안함|안해|까지|부터|중지|중단|보류|유보|순연|잠정|미정|무산|철회|백지화|종료|재개|진행|실시|개최|참석|결석|가능|곤란|불가|시행|운영|예정|확정|미시행|미운영|폐회|휴회|휴강|휴무/g)||[]).join(' ');
      // 뜻을 뒤집는 한 글자(‘실시’와 ‘미실시’, ‘가능’과 ‘불가능’)와 요일(‘월요일’과 ‘화요일’, ‘(월)’과 ‘(화)’)도 한쪽만 다르면 확인을 받는다.
      const flips=t=>{const c=String(t).replace(/\s+/g,'');return [(c.match(/[미불비무못휴폐]/g)||[]).sort().join(''),(c.match(/[월화수목금토일](?=요일|욜|[)）])/g)||[]).join('')].join('|')};
      // 한글로 적은 수와 때(‘두 시’와 ‘세 시’, ‘이십일’과 ‘이십이일’, ‘내일’과 ‘모레’, ‘둘째 주’와 ‘셋째 주’)도 숫자처럼 견준다.
      const told=t=>(String(t).replace(/\s+/g,'').match(/(?:열한|열두|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)(?=시|교시|번째|째|주뒤|달뒤|시간)|[일이삼사오육칠팔구십]+(?=월|일|시|분|교시|주|차)|첫째|둘째|셋째|넷째|하루|이틀|사흘|나흘|닷새|오늘|내일|모레|글피|익일|당일|금일|명일|이번주|다음주|다다음주|금주|차주|이번달|다음달|내달|주말|평일|월말|월초|말일/g)||[]).join(' ');
      const other=hand.map(l=>l.text).join(' ');
      return nums(text)===nums(other)&&words(text)===words(other)&&flips(text)===flips(other)&&told(text)===told(other)?{text,hand:false}:{text,hand:false,check:true};
    }
    const lines=mendDigits(hand,(Array.isArray(print?.lines)?print.lines:[]).map(l=>({text:String(l?.t||''),x:+l?.x||0,y:+l?.y||0,w:+l?.w||0,h:+l?.h||0})));
    return {text:lines.map(l=>l.text).join('\n').slice(0,12000),hand:true};
  }catch{
    return text?{text,hand:false,check:true}:{text:'',hand:false};
  }
}
module.exports={readCapture,readTable,readGrid,readHand,readNote,settleNote};
