'use strict';
// 손으로 쓴 쪽지를 별도 스레드에서 메모리로만 읽습니다. 경로·URL·원본 파일은 받지 않고, 밖으로 보내는 것도 없습니다.
// 모델은 설치 파일에 함께 든 PaddleOCR PP-OCRv5(Apache-2.0)의 줄 찾기와 한국어 글자 읽기 두 개입니다.
const {workerData,parentPort}=require('node:worker_threads');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {forDetect,findLines,forRead,decode,inRows}=require('./hand-read.cjs');
async function read(){
  const {pixels,width,height}=workerData;
  const ort=require('onnxruntime-web');
  // 스레드를 더 만들지 않고, 실행 파일(wasm)은 설치 폴더의 것만 쓴다. 내려받지 않는다.
  ort.env.logLevel='error';
  ort.env.wasm.numThreads=1;
  ort.env.wasm.proxy=false;
  // Windows의 'C:\\…' 경로는 그대로 주면 주소로 잘못 읽힌다. file: 주소로 바꿔 주고, 실행 파일은 직접 읽어 건넨다.
  const dist=path.dirname(require.resolve('onnxruntime-web'));
  ort.env.wasm.wasmPaths=pathToFileURL(dist+path.sep).href;
  ort.env.wasm.wasmBinary=readFileSync(path.join(dist,'ort-wasm-simd-threaded.wasm'));
  const model=name=>new Uint8Array(readFileSync(path.join(__dirname,'ocr-models',name)));
  const open=name=>ort.InferenceSession.create(model(name),{executionProviders:['wasm'],graphOptimizationLevel:'all',logSeverityLevel:3});
  const chars=readFileSync(path.join(__dirname,'ocr-models','ko-dict.txt'),'utf8').split(/\r?\n/).filter(c=>c.length);
  const cells=workerData.cells;
  let boxes=cells;
  if(!cells){
    const det=await open('ko-det.onnx');
    const {data,nw,nh}=forDetect(pixels,width,height);
    const found=await det.run({[det.inputNames[0]]:new ort.Tensor('float32',data,[1,3,nh,nw])});
    boxes=findLines(found[det.outputNames[0]].data,nw,nh,width,height).slice(0,400);
    await det.release();
  }
  if(!boxes.length)return JSON.stringify({lines:[]});
  const rec=await open('ko-rec.onnx');
  const lines=[];
  for(const row of cells?boxes.map(box=>[box]):inRows(boxes)){
    const parts=[];
    for(const box of row){
      const {data,W,tall}=forRead(pixels,width,height,box);
      const out=(await rec.run({[rec.inputNames[0]]:new ort.Tensor('float32',data,[1,3,tall,W])}))[rec.outputNames[0]];
      const got=decode(out.data,out.dims[1],out.dims[2],chars);
      if(cells||got.text)parts.push({...got,box});
    }
    if(!parts.length)continue;
    const x0=Math.min(...parts.map(p=>p.box.cx-p.box.w/2)),x1=Math.max(...parts.map(p=>p.box.cx+p.box.w/2));
    lines.push({
      text:parts.map(p=>p.text).join(' '),
      sure:Math.round(100*parts.reduce((n,p)=>n+p.sure,0)/parts.length),
      x:Math.round(x0),y:Math.round(Math.min(...parts.map(p=>p.box.cy-p.box.h/2))),
      w:Math.round(x1-x0),h:Math.round(Math.max(...parts.map(p=>p.box.h))),
    });
  }
  await rec.release();
  return JSON.stringify({lines});
}
read().then(text=>parentPort.postMessage(text),()=>parentPort.postMessage(''));
