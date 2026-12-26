// PDF 한 개를 이 창 안에서만 읽습니다. 이 창은 화면에 붙이지 않고, 본체와 이어진 통로(preload)도 없습니다.
// 쪽마다 글자의 자리와, 표의 선을 찾을 회색 그림을 돌려줍니다. 밖으로 보내는 것은 없습니다.
import * as pdfjs from '../node_modules/pdfjs-dist/legacy/build/pdf.min.mjs';
const lib=new URL('../node_modules/pdfjs-dist/',import.meta.url).href;
// 읽는 부품을 이 창에서 바로 불러 둡니다(별도 작업 스레드를 띄우지 않습니다). 이 창은 화면에 보이지 않아 멈칫해도 괜찮습니다.
import '../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=lib+'legacy/build/pdf.worker.min.mjs';
let doc=null;
const bytesOf=b64=>{const s=atob(b64),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u};
const b64Of=u=>{let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s)};
window.pdfOpen=async b64=>{
  if(doc){try{await doc.destroy()}catch{}doc=null}
  const task=pdfjs.getDocument({data:bytesOf(b64),cMapUrl:lib+'cmaps/',cMapPacked:true,standardFontDataUrl:lib+'standard_fonts/',
    wasmUrl:lib+'wasm/',isEvalSupported:false,enableXfa:false,stopAtErrors:false,verbosity:0});
  // 암호가 걸린 PDF는 읽지 않습니다.
  task.onPassword=()=>{task.destroy()};
  doc=await task.promise;
  return doc.numPages;
};
window.pdfPage=async n=>{
  const page=await doc.getPage(n),base=page.getViewport({scale:1});
  const scale=Math.min(3,4100/Math.max(base.width,base.height),Math.sqrt(7800000/(base.width*base.height)));
  const view=page.getViewport({scale}),w=Math.floor(view.width),h=Math.floor(view.height);
  const content=await page.getTextContent(),words=[];
  for(const item of content.items){
    const t=typeof item.str==='string'?item.str.replace(/\s+/g,' ').trim():'';
    if(!t)continue;
    const m=pdfjs.Util.transform(view.transform,item.transform),high=Math.hypot(m[2],m[3]);
    // 눕혀 쓴 글자는 줄을 맞출 수 없어 뺍니다.
    if(Math.abs(m[1])>Math.abs(m[0])*0.3||high<2)continue;
    words.push({x:Math.round(m[4]),y:Math.round(m[5]-high),w:Math.max(1,Math.round(item.width*scale)),h:Math.round(high),t});
  }
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
  // 이 창은 화면에 보이지 않아 화면 갱신 신호(requestAnimationFrame)가 오지 않습니다. 인쇄용 그리기는 그 신호를 기다리지 않습니다.
  await page.render({canvas,canvasContext:ctx,viewport:view,background:'#fff',intent:'print'}).promise;
  const rgba=ctx.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
  for(let i=0,j=0;i<gray.length;i++,j+=4)gray[i]=(77*rgba[j]+150*rgba[j+1]+29*rgba[j+2])>>8;
  // 글자가 있는 쪽에도 글이 그림으로 들어가 있을 수 있다(표를 찍어 붙인 문서). 큰 그림이 몇 개인지 세어 알린다. 작은 그림(로고·도장)은 세지 않는다.
  let pics=0;
  try{
    const ops=await page.getOperatorList(),O=pdfjs.OPS;
    ops.fnArray.forEach((fn,i)=>{
      if(fn!==O.paintImageXObject&&fn!==O.paintInlineImageXObject&&fn!==O.paintImageXObjectRepeat)return;
      const a=ops.argsArray[i]||[],iw=+(a[1]??a[0]?.width),ih=+(a[2]??a[0]?.height);
      if(iw>=300&&ih>=40&&iw*ih>=60000)pics++;
    });
  }catch{}
  page.cleanup();
  return {w,h,words,gray:b64Of(gray),pics};
};
window.pdfClose=async()=>{if(doc){try{await doc.destroy()}catch{}doc=null}return true};
window.pdfReady=true;
