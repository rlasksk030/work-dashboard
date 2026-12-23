'use strict';
const {Worker}=require('node:worker_threads');
const path=require('node:path');
let busy=false;
async function readCapture(pixels,width,height,latin=false,table=false){
  if(busy||![width,height].every(x=>Number.isInteger(x)&&x>0&&x<=4200)||
     !(pixels instanceof Uint8Array)||pixels.length!==width*height||pixels.length>8000000)return '';
  busy=true;
  let worker,timer;
  try{
    const root=__dirname.replace(/([\\/])app\.asar([\\/])/,'$1app.asar.unpacked$2');
    worker=new Worker(path.join(root,'ocr-worker.cjs'),{workerData:{pixels,width,height,latin:latin===true,table:table==='grid'?'grid':table===true}});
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
module.exports={readCapture,readTable,readGrid};
