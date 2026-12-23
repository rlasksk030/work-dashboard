'use strict';
// 실제 설치된 한글 인식기와 사전을 고정된 가상 품의 이미지로 확인한다.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-ocr-'));
app.setPath('userData',root);app.setPath('sessionData',root);
app.whenReady().then(async()=>{
 const source=process.argv[2]||process.cwd();
 const {readCapture}=require(path.join(source,'app','read-capture.cjs'));
 const w=new BrowserWindow({show:false,webPreferences:{partition:'test-ocr',sandbox:true}});
 w.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,cb)=>cb({cancel:true}));
 await w.loadURL('about:blank');
 const image=fs.readFileSync(path.join(__dirname,'fixture-budget.png')).toString('base64');
 const result=await w.webContents.executeJavaScript('('+asyncPixels.toString()+')('+JSON.stringify(image)+')');
 const text=await readCapture(new Uint8Array(result.pixels),result.width,result.height);
 assert.match(text.replace(/\s/g,''),/도서구입[\s\S]*125,000/);
 // 교직원 명단처럼 영문이 섞인 화면을 읽을 때 쓰는 영문 자료도 함께 들어 있는지 본다.
 const mixed=await readCapture(new Uint8Array(result.pixels),result.width,result.height,true);
 assert.match(mixed.replace(/\s/g,''),/125,000/);
 // PDF 읽기 부품과 한국어 글자표가 설치판에 함께 들어 있는지 가상 PDF로 본다.
 const {plainPdf,plainRows}=require('./fixture-pdf.cjs');
 const rows=await require(path.join(source,'app','pdf-table.cjs')).readPdf(plainPdf(),{View:require('electron').WebContentsView});
 assert.ok(rows,'설치판에서 PDF를 읽지 못함');
 assert.deepEqual(rows.filter(r=>r.length===3).map(r=>r.map(c=>c.replace(/\s/g,''))),plainRows);
 console.log('OCR PASS',process.argv[2]?'installed':'source');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
async function asyncPixels(data){
 const image=new Image();
 image.src='data:image/png;base64,'+data;await image.decode();
 const canvas=document.createElement('canvas');
 const width=canvas.width=image.width*2,height=canvas.height=image.height*2;
 const ctx=canvas.getContext('2d');
 ctx.drawImage(image,0,0,width,height);
 const rgba=ctx.getImageData(0,0,width,height).data;
 const pixels=new Uint8Array(width*height);
 for(let i=0,j=0;i<pixels.length;i++,j+=4)pixels[i]=(77*rgba[j]+150*rgba[j+1]+29*rgba[j+2])>>8;
 return {pixels,width,height}
}
