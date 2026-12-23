'use strict';
// 별도 스레드에서 메모리로만 읽습니다. 경로·URL·원본 파일은 받지 않습니다.
const {workerData,parentPort}=require('node:worker_threads');
const {readFileSync}=require('node:fs');
const {gunzipSync}=require('node:zlib');
const Tesseract=require('tesseract.js-core/tesseract-core-lstm.wasm.js');
async function read(){
  const {pixels,width,height,latin,table}=workerData;
  const T=await Tesseract({print:()=>{},printErr:()=>{}});
  const data=readFileSync(require.resolve('@tesseract.js-data/kor/4.0.0/kor.traineddata.gz'));
  T.FS.writeFile('/kor.traineddata',gunzipSync(data));
  // 이메일 주소처럼 영문이 섞인 명단을 읽을 때와 표의 숫자를 한 번 더 읽을 때만 영문 자료를 함께 쓴다.
  if(latin||table)T.FS.writeFile('/eng.traineddata',gunzipSync(readFileSync(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'))));
  // 표가 든 캡처는 바탕을 펴고 선을 지운 뒤 읽는다.
  const {flatten,derule,rules,boxes,cellText}=table?require('./capture-table.cjs'):{};
  const flat=table?flatten(pixels,width,height):null;
  const image=table?derule(flat,width,height):pixels;
  // 칸마다 읽을 때는 머리칸 가장자리에 남는 옅은 회색 띠가 글자로 읽히지 않게 흰색으로 민다.
  if(table==='grid')for(let i=0;i<image.length;i++)if(image[i]>=190)image[i]=255;
  const ptr=T._malloc(image.length);
  const pass=(lang,read)=>{
    const api=new T.TessBaseAPI();
    try{
      if(api.Init('/',lang,1)!==0)throw Error('lang');
      api.SetPageSegMode(6);
      api.SetImage(ptr,width,height,1,width);
      api.SetSourceResolution(240);
      return read(api);
    }finally{api.End();T.destroy(api)}
  };
  try{
    T.HEAPU8.set(image,ptr);
    // 글자는 한글 자료로, 숫자는 영문 자료로 한 번 더 읽어 서로 맞춰 본다. 낱말 위치표를 그대로 돌려준다.
    if(table==='grid'){
      // 선으로 그린 표는 칸마다 따로 읽는다. 여러 줄이 든 칸과 옆 칸의 글자가 섞이지 않는다.
      const layout=boxes(rules(flat,width,height));
      const kor=pass('kor',api=>api.GetTSVText(0));
      if(!layout)return JSON.stringify({kor,layout:null,read:null});
      // 한 줄짜리 칸은 '한 줄' 방식이, 여러 줄이 든 칸은 '글 덩어리' 방식이 잘 읽는다. 둘 다 읽어 더 확실한 쪽을 쓴다.
      const each=(lang,only)=>pass(lang,api=>layout.list.map((b,i)=>{
        if(only&&!only(i))return null;
        const pad=Math.min(8,Math.floor(Math.min(b.w,b.h)/5)),high=b.h-2*pad;
        // 읽는 방식을 바꾼 뒤 자리를 다시 정해야 앞서 읽은 결과가 지워진다.
        const look=mode=>{api.SetPageSegMode(mode);api.SetRectangle(b.x+pad,b.y+pad,Math.max(1,b.w-2*pad),Math.max(1,high));return cellText(api.GetTSVText(0))};
        const line=look(7);
        if(line.c>=85&&high<line.h*2.4)return line;
        const block=look(6);
        return block.c>line.c+2||block.c>=line.c-2&&high>=(block.h||line.h)*2.4?block:line;
      }));
      const k=each('kor');
      // 한글만 또렷하게 읽힌 칸은 그대로 쓴다. 영문·숫자가 섞였거나 흐릿한 칸(아이디, 전화번호)은
      // 영문 자료로 한 번 더 읽어 더 확실한 쪽을 쓴다.
      const plain=c=>c.c>=85&&/^[가-힣\s,.·()\-~]*$/.test(c.t);
      const e=each('eng',i=>!plain(k[i]));
      const read=k.map((c,i)=>{
        const o=e[i];
        return o&&/^[\x20-\x7e]+$/.test(o.t)&&/[A-Za-z0-9]{3}|^\d+$/.test(o.t)&&(!/[가-힣]/.test(c.t)||o.c>c.c+5)?o.t:c.t;
      });
      return JSON.stringify({kor,layout,read});
    }
    if(table)return JSON.stringify({kor:pass('kor',api=>api.GetTSVText(0)),eng:pass('eng',api=>api.GetTSVText(0))});
    return pass(latin?'kor+eng':'kor',api=>api.GetUTF8Text().trim().slice(0,12000));
  }finally{T._free(ptr)}
}
read().then(text=>parentPort.postMessage(text)).catch(()=>parentPort.postMessage(''));
