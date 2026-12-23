'use strict';
// 구글 시트 한 탭을 원본 모양 그대로 보여 주기 위한 자료로 줄입니다.
// 화면에는 보이는 글자와 색·굵기·정렬·테두리·병합·칸 크기만 보냅니다.
// 숨긴 줄과 칸의 내용, 메모, 링크, 수식 밖의 값은 보내지 않습니다.
const ROWS=400, COLS=40, TEXT=2000, BYTES=1200000;
const FIELDS='sheets(properties(sheetId,title,sheetType,hidden,gridProperties(rowCount,columnCount,frozenRowCount)),merges,'+
  'data(startRow,startColumn,rowMetadata(pixelSize,hiddenByUser,hiddenByFilter),columnMetadata(pixelSize,hiddenByUser),'+
  'rowData(values(formattedValue,userEnteredValue,effectiveFormat(backgroundColor,horizontalAlignment,verticalAlignment,wrapStrategy,'+
  'borders(top(style),bottom(style),left(style),right(style)),textFormat(foregroundColor,bold,italic,underline,strikethrough,fontSize))))))';
const fail=code=>{throw Object.assign(new Error(code),{code})};
const whole=n=>Number.isInteger(n)&&n>=0;
// 탭의 실제 크기를 넘는 범위를 청하면 구글이 거절할 수 있어, 읽기 전에 탭 크기에 맞춥니다.
function range(tab,grid){
  const rows=grid?.rowCount,cols=grid?.columnCount;
  if(!whole(rows)||!whole(cols)||!rows||!cols)fail('tab');
  return {sheetId:tab,startRowIndex:0,endRowIndex:Math.min(ROWS,rows),startColumnIndex:0,endColumnIndex:Math.min(COLS,cols)};
}
function hex(c){
  if(!c||typeof c!=='object')return '';
  const part=v=>{const n=Math.round((typeof v==='number'&&v>=0&&v<=1?v:0)*255);return n.toString(16).padStart(2,'0')};
  return '#'+part(c.red)+part(c.green)+part(c.blue);
}
const LINES={SOLID:1,SOLID_MEDIUM:2,SOLID_THICK:3,DOTTED:4,DASHED:5,DOUBLE:6};
function styleOf(f){
  if(!f||typeof f!=='object')return null;
  const s={},t=f.textFormat||{};
  const bg=hex(f.backgroundColor),fg=hex(t.foregroundColor);
  if(bg&&bg!=='#ffffff')s.bg=bg;
  if(fg&&fg!=='#000000')s.fg=fg;
  if(t.bold===true)s.b=1;
  if(t.italic===true)s.i=1;
  if(t.underline===true)s.u=1;
  if(t.strikethrough===true)s.s=1;
  if(Number.isFinite(t.fontSize)&&t.fontSize!==10)s.fs=Math.min(36,Math.max(6,Math.round(t.fontSize)));
  if(['LEFT','CENTER','RIGHT'].includes(f.horizontalAlignment))s.ha=f.horizontalAlignment[0];
  if(['TOP','MIDDLE'].includes(f.verticalAlignment))s.va=f.verticalAlignment[0];
  if(f.wrapStrategy==='WRAP')s.w=1;
  for(const [key,side] of [['bt','top'],['bb','bottom'],['bl','left'],['br','right']]){
    const line=LINES[f.borders?.[side]?.style];
    if(line)s[key]=line;
  }
  return Object.keys(s).length?s:null;
}
// 칸에 적혀 있는 값의 종류와 글자입니다. 화면에서 본 값과 구글의 지금 값을 견줄 때 씁니다.
function entered(v){
  if(!v||typeof v!=='object')return ['',''];
  if(typeof v.formulaValue==='string')return ['f',v.formulaValue];
  if(typeof v.numberValue==='number')return ['n',String(v.numberValue)];
  if(typeof v.boolValue==='boolean')return ['b',String(v.boolValue)];
  if(typeof v.stringValue==='string')return ['s',v.stringValue];
  if(v.errorValue)return ['e',''];
  return ['',''];
}
function sheetView(doc,tab,editable=false){
  const sheet=doc?.sheets?.find(s=>s?.properties?.sheetId===tab);
  const p=sheet?.properties;
  if(!p||p.sheetType!=='GRID'||p.hidden)fail('tab');
  const g=p.gridProperties||{},d=sheet.data?.[0]||{};
  if((d.startRow||0)!==0||(d.startColumn||0)!==0)fail('tab');
  const total=[whole(g.rowCount)?g.rowCount:0,whole(g.columnCount)?g.columnCount:0];
  const maxR=Math.min(ROWS,total[0]),maxC=Math.min(COLS,total[1]);
  const meta=(list,max)=>Array.from({length:max},(_,i)=>list?.[i]||{});
  const rowMeta=meta(d.rowMetadata,maxR),colMeta=meta(d.columnMetadata,maxC);
  const hiddenRow=rowMeta.map(m=>m.hiddenByUser===true||m.hiddenByFilter===true);
  const hiddenCol=colMeta.map(m=>m.hiddenByUser===true);
  const styles=[],styleIndex=new Map();
  const rows=[];
  let lastR=-1,lastC=-1,bytes=0,more=false;
  for(let r=0;r<maxR;r++){
    const source=d.rowData?.[r]?.values||[],row=[];
    for(let c=0;c<maxC;c++){
      const v=hiddenRow[r]||hiddenCol[c]?null:source[c];
      if(!v){row.push(null);continue}
      let [kind,raw]=entered(v.userEnteredValue);
      let text=typeof v.formattedValue==='string'?v.formattedValue:'';
      // 잘라서 보여 준 긴 글은 대시보드에서 고치지 않습니다(x). 잘린 글로 원본을 덮어쓰지 않기 위해서입니다.
      const long=text.length>TEXT||raw.length>TEXT;
      if(text.length>TEXT)text=text.slice(0,TEXT)+'…';
      const st=styleOf(v.effectiveFormat);
      let si=0;
      if(st){
        const key=JSON.stringify(st);
        if(!styleIndex.has(key)){styles.push(st);styleIndex.set(key,styles.length)}
        si=styleIndex.get(key);
      }
      if(!text&&!kind&&!si){row.push(null);continue}
      if(long&&kind!=='f')kind='x';
      const cell=[text,si,kind];
      // 수식 칸은 대시보드에서 고치지 않으므로 수식 글자는 보내지 않습니다.
      if(['s','n','b'].includes(kind)&&raw!==text)cell.push(raw);
      row.push(cell);
      if(text||kind||st?.bg||st?.bt||st?.bb||st?.bl||st?.br){lastR=Math.max(lastR,r);lastC=Math.max(lastC,c)}
    }
    bytes+=JSON.stringify(row).length;
    if(bytes>BYTES){more=true;break}
    rows.push(row);
  }
  const merges=[];
  for(const m of Array.isArray(sheet.merges)?sheet.merges.slice(0,3000):[]){
    const r1=m.startRowIndex||0,c1=m.startColumnIndex||0,r2=m.endRowIndex,c2=m.endColumnIndex;
    if(![r1,c1,r2,c2].every(whole)||r2<=r1||c2<=c1||r1>=rows.length||c1>=maxC)continue;
    merges.push([r1,c1,Math.min(r2,rows.length),Math.min(c2,maxC)]);
    if(rows[r1]?.[c1]){lastR=Math.max(lastR,Math.min(r2,rows.length)-1);lastC=Math.max(lastC,Math.min(c2,maxC)-1)}
  }
  // 내용이 있는 곳에서 조금 더 보여 줘 아래와 오른쪽 빈칸에도 적을 수 있게 합니다.
  const height=Math.min(rows.length,Math.max(lastR+1+3,10)),width=Math.min(maxC,Math.max(lastC+1+1,5));
  // 읽은 범위의 끝까지 내용이 차 있으면 그 뒤에도 더 있을 수 있다고 알립니다.
  more||=(total[0]>ROWS&&lastR>=ROWS-20)||(total[1]>COLS&&lastC>=COLS-3);
  const size=(m,low,high,normal)=>Number.isFinite(m.pixelSize)?Math.min(high,Math.max(low,Math.round(m.pixelSize))):normal;
  return {
    tab,name:String(p.title||'').slice(0,200),editable:editable===true,more,
    total,frozen:Math.min(whole(g.frozenRowCount)?g.frozenRowCount:0,5,height),
    widths:colMeta.slice(0,width).map(m=>size(m,24,600,100)),
    heights:rowMeta.slice(0,height).map(m=>size(m,18,400,21)),
    hiddenRows:hiddenRow.slice(0,height).flatMap((h,i)=>h?[i]:[]),
    hiddenCols:hiddenCol.slice(0,width).flatMap((h,i)=>h?[i]:[]),
    styles,
    merges:merges.filter(m=>m[0]<height&&m[1]<width).map(m=>[m[0],m[1],Math.min(m[2],height),Math.min(m[3],width)]),
    cells:rows.slice(0,height).map(r=>{const row=r.slice(0,width);while(row.length&&!row.at(-1))row.pop();return row}),
  };
}
// 적은 글자를 구글에 어떻게 넣을지 정합니다. 수식처럼 보이는 글자는 글자 그대로 넣습니다.
function inputMode(value){
  return /^[=+\-@]/.test(value)&&!/^[+-]?\d[\d,]*(\.\d+)?%?$/.test(value.trim())?'RAW':'USER_ENTERED';
}
// 화면에서 본 칸의 값입니다. 쓰기 전에 지금 값과 같은지 견줍니다.
const cellText=cell=>cell?(cell[3]??cell[0]):'';
module.exports={sheetView,inputMode,cellText,range,FIELDS,ROWS,COLS};
