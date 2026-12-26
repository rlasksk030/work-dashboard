'use strict';
// 실제 설치된 한글 인식기와 사전을 고정된 가상 품의 이미지로 확인한다.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-ocr-'));
app.setPath('userData',root);app.setPath('sessionData',root);
app.whenReady().then(async()=>{
 const source=process.argv[2]?path.resolve(process.argv[2]):process.cwd();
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
 // 손글씨 쪽지 읽기: 모델과 실행 부품이 설치판에 함께 들어 있고, 이 PC에서 가상 손글씨 쪽지를 읽는지 본다.
 const {readHand,readNote}=require(path.join(source,'app','read-capture.cjs'));
 const note=fs.readFileSync(path.join(__dirname,'fixture-hand.png')).toString('base64');
 const shot=await w.webContents.executeJavaScript('('+asyncPixels.toString()+')('+JSON.stringify(note)+')');
 const lines=await readHand(new Uint8Array(shot.pixels),shot.width,shot.height);
 assert.ok(lines&&lines.length>=4,'설치판에서 손글씨 쪽지를 읽지 못함');
 const hand=lines.map(l=>l.text).join('').replace(/\s/g,'');
 for(const word of ['교육과정','수요조사','도서실','협의회','체험학습'])assert.ok(hand.includes(word),word+' 없음: '+hand);
 const read=await readNote(new Uint8Array(shot.pixels),shot.width,shot.height);
 assert.equal(read.hand,true);assert.ok(read.text.replace(/\s/g,'').includes('결과보고서'));
 // 또렷한 인쇄 글자는 지금까지의 읽기를 그대로 쓴다.
 assert.equal((await readNote(new Uint8Array(result.pixels),result.width,result.height)).hand,false);
 // 쪽지 두 장을 겹쳐 넣어도 한 번에 하나씩 읽는다. 겹치면 한쪽 인식기만 돌아 인쇄 글자가 손글씨로(또는 그 반대로) 갈리던 것을 막는다.
 const both=await Promise.all([readNote(new Uint8Array(shot.pixels),shot.width,shot.height),readNote(new Uint8Array(result.pixels),result.width,result.height)]);
 assert.equal(both[0].hand,true);assert.equal(both[0].text,read.text);
 assert.equal(both[1].hand,false);assert.match(both[1].text.replace(/\s/g,''),/125,000/);
 // 한꺼번에 네 장이 들어오면 넷째는 기다리지 않고 ‘바빠서 못 읽음’으로 돌려준다(‘글자 없음’과 다르다).
 const four=await Promise.all([0,1,2,3].map(()=>readNote(new Uint8Array(result.pixels),result.width,result.height)));
 assert.deepEqual(four.map(n=>n.busy===true),[false,false,false,true]);
 for(const n of four.slice(0,3))assert.match(n.text.replace(/\s/g,''),/125,000/);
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
