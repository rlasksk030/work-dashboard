'use strict';
const {Worker}=require('node:worker_threads');
const path=require('node:path');
let busy=false;
async function readCapture(pixels,width,height,latin=false){
  if(busy||![width,height].every(x=>Number.isInteger(x)&&x>0&&x<=4200)||
     !(pixels instanceof Uint8Array)||pixels.length!==width*height||pixels.length>8000000)return '';
  busy=true;
  let worker,timer;
  try{
    const root=__dirname.replace(/([\\/])app\.asar([\\/])/,'$1app.asar.unpacked$2');
    worker=new Worker(path.join(root,'ocr-worker.cjs'),{workerData:{pixels,width,height,latin:latin===true}});
    return await new Promise(resolve=>{
      timer=setTimeout(()=>resolve(''),30000);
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
module.exports={readCapture};
