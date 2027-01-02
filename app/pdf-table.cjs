'use strict';
// PDF에 든 표를 '줄마다 칸 수가 같은 표'로 읽습니다. 모두 이 PC 안에서만 하고 밖으로 보내지 않습니다.
// 글자가 들어 있는 PDF는 그 글자를, 표의 선으로 구한 칸 자리에 놓습니다. 스캔한 PDF(글자가 없는 쪽)는 글자 인식으로 읽습니다.
// PDF는 화면에 붙이지 않는 격리된 창에서만 엽니다. 그 창은 본체와 이어진 통로가 없고, 앱 폴더 밖이나 인터넷으로 나갈 수 없습니다.
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {flatten,rules,boxes}=require('./capture-table.cjs');

// 낱말(글자 조각)을 줄로 묶고, 줄 안에서는 왼쪽부터 놓습니다.
function lines(words){
  const out=[];
  for(const w of [...words].sort((a,b)=>(a.y+a.h/2)-(b.y+b.h/2))){
    const mid=w.y+w.h/2,last=out[out.length-1];
    if(last&&Math.abs(mid-last.mid)<=Math.max(last.h,w.h)*0.55){last.list.push(w);last.mid+=(mid-last.mid)/last.list.length;last.h=Math.max(last.h,w.h)}
    else out.push({mid,h:w.h,list:[w]});
  }
  return out.map(l=>l.list.sort((a,b)=>a.x-b.x));
}
// 한 줄의 조각을 잇습니다. 글자를 하나씩 따로 놓는 PDF가 많아, 사이가 벌어진 곳에만 띄어 씁니다.
function joined(list){
  let s='',end=null;
  for(const w of list){if(end!==null&&w.x-end>w.h*0.28&&!/\s$/.test(s))s+=' ';s+=w.t;end=w.x+w.w}
  return s.replace(/\s+/g,' ').trim();
}
const cellText=words=>lines(words).map(joined).filter(Boolean).join(' ');
// 선이 없는 쪽: 줄마다, 넓게 벌어진 곳에서 칸을 나눕니다.
function loose(words){
  return lines(words).map(line=>{
    const cells=[];let part=[],end=null;
    for(const w of line){if(end!==null&&w.x-end>w.h*1.8){cells.push(joined(part));part=[]}part.push(w);end=w.x+w.w}
    cells.push(joined(part));return cells.filter(Boolean);
  }).filter(r=>r.length);
}
// 글자를 표의 칸에 놓습니다. 합쳐진 칸은 걸친 줄마다 같은 값을 넣습니다. 표 밖의 글(제목, 아래 설명)은 한 칸짜리 줄로 둡니다.
function place(words,layout){
  if(!layout)return loose(words);
  const table=Array.from({length:layout.R},()=>Array(layout.C).fill('')),used=new Set();
  for(const box of layout.list){
    const mine=words.filter(w=>{const cx=w.x+w.w/2,cy=w.y+w.h/2;return !used.has(w)&&cx>=box.x&&cx<box.x+box.w&&cy>=box.y&&cy<box.y+box.h});
    mine.forEach(w=>used.add(w));
    const t=cellText(mine);
    if(t)for(let r=box.top;r<=box.bottom;r++)table[r][box.left]=t;
  }
  const cols=[...Array(layout.C).keys()].filter(c=>table.some(row=>row[c]));
  const body=table.filter(row=>row.some(Boolean)).map(row=>cols.map(c=>row[c]));
  // 선은 있는데 글자가 거의 칸에 들지 않으면 표가 아닌 것으로 보고 줄로 읽습니다.
  if(!body.length||used.size<words.length*0.3)return loose(words);
  const rest=words.filter(w=>!used.has(w)),mid=w=>w.y+w.h/2;
  const before=loose(rest.filter(w=>mid(w)<layout.top)).map(r=>[r.join(' ')]);
  const after=loose(rest.filter(w=>mid(w)>=layout.top)).map(r=>[r.join(' ')]);
  return [...before,...body,...after];
}
// 한 쪽의 회색 그림에서 표의 칸 자리를 구합니다.
function layoutOf(gray,w,h){
  try{return boxes(rules(flatten(gray,w,h),w,h))}catch{return null}
}
const wait=(promise,ms)=>{let t;return Promise.race([promise,new Promise((_,no)=>{t=setTimeout(()=>no(Error('timeout')),ms)})]).finally(()=>clearTimeout(t))};
let busy=false;
// 읽기 창이 멈추면 기다림마다 이 시간에서 끊는다. 하나라도 끝없이 기다리면 그 뒤에 넣는 PDF까지 모두 못 읽는다.
const LIMIT={load:15000,ready:15000,open:30000,page:40000,close:3000};
// bytes: PDF 파일 내용. View: Electron의 WebContentsView. ocr(pixels,w,h): 스캔한 쪽을 읽을 함수(없어도 됩니다).
// 돌려주는 값: {rows, cut}. cut은 일부만 읽었을 때만 있습니다({total: 전체 쪽, read: 읽은 쪽, scans: 글자 인식을 못 한 스캔 쪽, lines: 줄이 넘쳐 자름, pics: 글자와 큰 그림이 함께 있어 그림 속 글을 읽지 않은 쪽}).
async function readPdfInfo(bytes,{View,ocr,pages=15,scanned=3,limit}={}){
  const max={...LIMIT,...limit};
  if(busy||!View||!(bytes instanceof Uint8Array)||bytes.length<8||bytes.length>10*1024*1024||
     !(bytes[0]===0x25&&bytes[1]===0x50&&bytes[2]===0x44&&bytes[3]===0x46))return null;
  busy=true;
  let view;
  try{
    view=new View({webPreferences:{partition:'pdf-read',sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}});
    const page=view.webContents;
    // 이 창은 앱 폴더 안의 파일만 읽습니다. 인터넷이나 다른 폴더로 나가는 요청, 새 창, 다른 곳으로 옮겨 가기, 권한 요청은 모두 막습니다.
    // 설치 폴더 이름에 한글과 빈칸이 있어도 같게 보도록, 주소를 풀어 쓴 경로로 견줍니다.
    const where=u=>{try{const x=new URL(u);return x.protocol==='file:'?decodeURIComponent(x.pathname).toLowerCase():''}catch{return ''}};
    const root=where(pathToFileURL(path.join(__dirname,'..')).href).replace(/\/?$/,'/');
    page.session.webRequest.onBeforeRequest((d,done)=>done({cancel:!(where(d.url).startsWith(root)||/^(blob|data):/.test(d.url))}));
    page.session.setPermissionRequestHandler((_,__,done)=>done(false));
    page.setWindowOpenHandler(()=>({action:'deny'}));
    page.on('will-navigate',e=>e.preventDefault());
    await wait(page.loadFile(path.join(__dirname,'pdf-read.html')),max.load);
    // 준비됐다는 표시를 못 보았어도 열어 본다. 정말 준비되지 않았으면 아래에서 바로 끝난다.
    for(const end=Date.now()+max.ready;Date.now()<end&&!(await wait(page.executeJavaScript('window.pdfReady===true'),max.ready));)await new Promise(r=>setTimeout(r,100));
    const total=await wait(page.executeJavaScript('pdfOpen('+JSON.stringify(Buffer.from(bytes).toString('base64'))+')'),max.open);
    if(!Number.isInteger(total)||total<1)return null;
    const out=[];let read=0,seen=0,scans=0,pics=0,over=false;
    for(let n=1;n<=Math.min(total,pages);n++){
      seen=n;
      const p=await wait(page.executeJavaScript('pdfPage('+n+')'),max.page);
      if(!p||!Number.isInteger(p.w)||!Number.isInteger(p.h)||!Array.isArray(p.words))continue;
      const gray=new Uint8Array(Buffer.from(String(p.gray||''),'base64'));
      const fits=gray.length===p.w*p.h;
      const words=p.words.filter(w=>w&&typeof w.t==='string'&&[w.x,w.y,w.w,w.h].every(Number.isFinite)).slice(0,20000);
      let rows=null;
      if(words.reduce((a,w)=>a+w.t.replace(/\s/g,'').length,0)>=6){rows=place(words,fits?layoutOf(gray,p.w,p.h):null);
        // 글자는 읽었지만 큰 그림이 함께 있는 쪽. 그림 속 글은 읽지 않았으므로 다 읽은 것처럼 넘기지 않는다.
        if(Number.isInteger(p.pics)&&p.pics>0)pics++}
      // 글자가 없는 쪽은 스캔한 그림입니다. 앞의 몇 쪽만 글자 인식으로 읽습니다.
      else if(ocr&&fits&&read<scanned){read++;try{rows=await ocr(gray,p.w,p.h)}catch{rows=null}
        // 읽어 보려다 실패했거나 아무 글자도 못 얻은 스캔 쪽도 못 읽은 쪽으로 센다(조용히 빠지면 일부만 읽고 다 읽은 것처럼 된다).
        if(!(Array.isArray(rows)&&rows.some(r=>Array.isArray(r)&&r.some(Boolean)))&&gray.some(v=>v<128))scans++}
      // 글자 인식을 하지 않고 넘긴 스캔 쪽을 센다(글자도 그림도 없는 빈 쪽은 세지 않는다).
      else if(ocr&&fits&&gray.some(v=>v<128))scans++;
      if(Array.isArray(rows))out.push(...rows.filter(r=>Array.isArray(r)&&r.some(Boolean)));
      if(out.length>2000){over=true;break}
    }
    const part=seen<total||scans>0||pics>0||over;
    return {rows:out.slice(0,2000).map(row=>row.slice(0,40).map(cell=>String(cell??'').slice(0,800))),
      ...(part?{cut:{total,read:seen,scans,lines:over,...(pics?{pics}:{})}}:{})};
  }catch{return null}
  finally{
    try{if(view)await wait(view.webContents.executeJavaScript('pdfClose()'),max.close)}catch{}
    try{view?.webContents.close()}catch{}
    busy=false;
  }
}
// 줄만 필요한 곳에서 쓰는 꼴.
const readPdf=async(bytes,options)=>(await readPdfInfo(bytes,options))?.rows??null;
module.exports={readPdf,readPdfInfo,place,loose,lines,joined};
