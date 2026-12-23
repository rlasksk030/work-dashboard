'use strict';
// 별도 스레드에서 메모리로만 읽습니다. 경로·URL·원본 파일은 받지 않습니다.
const {workerData,parentPort}=require('node:worker_threads');
const {readFileSync}=require('node:fs');
const {gunzipSync}=require('node:zlib');
const Tesseract=require('tesseract.js-core/tesseract-core-lstm.wasm.js');
async function read(){
  const {pixels,width,height,latin}=workerData;
  const T=await Tesseract({print:()=>{},printErr:()=>{}});
  const data=readFileSync(require.resolve('@tesseract.js-data/kor/4.0.0/kor.traineddata.gz'));
  T.FS.writeFile('/kor.traineddata',gunzipSync(data));
  // 이메일 주소처럼 영문이 섞인 명단을 읽을 때만 영문 자료를 함께 쓴다.
  if(latin)T.FS.writeFile('/eng.traineddata',gunzipSync(readFileSync(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'))));
  const api=new T.TessBaseAPI();
  if(api.Init('/', latin?'kor+eng':'kor', 1)!==0)throw Error('lang');
  const ptr=T._malloc(pixels.length);
  try{
    T.HEAPU8.set(pixels,ptr);
    api.SetPageSegMode(6);
    api.SetImage(ptr,width,height,1,width);
    api.SetSourceResolution(240);
    return api.GetUTF8Text().trim().slice(0,12000);
  }finally{api.End();T.destroy(api);T._free(ptr)}
}
read().then(text=>parentPort.postMessage(text)).catch(()=>parentPort.postMessage(''));
