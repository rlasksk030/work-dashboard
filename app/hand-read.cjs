'use strict';
// 손으로 쓴 쪽지를 읽을 때 쓰는 그림 계산입니다. 모델을 돌리는 일은 hand-worker.cjs가 합니다.
// 여기 함수는 모두 메모리 안의 숫자만 다룹니다. 파일도 망도 쓰지 않습니다.

// 회색 그림을 줄 찾기 모델이 받는 크기(32의 배수)와 값으로 바꾼다.
function forDetect(pixels,width,height,limit=1280){
  const r=Math.min(1,limit/Math.max(width,height));
  const nw=Math.max(32,Math.round(width*r/32)*32),nh=Math.max(32,Math.round(height*r/32)*32);
  const data=new Float32Array(3*nw*nh),sx=width/nw,sy=height/nh,n=nw*nh;
  const mean=[0.485,0.456,0.406],std=[0.229,0.224,0.225];
  for(let y=0;y<nh;y++){
    const fy=Math.min(height-1,Math.max(0,(y+0.5)*sy-0.5)),y0=Math.floor(fy),y1=Math.min(height-1,y0+1),wy=fy-y0;
    for(let x=0;x<nw;x++){
      const fx=Math.min(width-1,Math.max(0,(x+0.5)*sx-0.5)),x0=Math.floor(fx),x1=Math.min(width-1,x0+1),wx=fx-x0;
      const g=((pixels[y0*width+x0]*(1-wx)+pixels[y0*width+x1]*wx)*(1-wy)+(pixels[y1*width+x0]*(1-wx)+pixels[y1*width+x1]*wx)*wy)/255;
      const i=y*nw+x;
      data[i]=(g-mean[0])/std[0];data[n+i]=(g-mean[1])/std[1];data[2*n+i]=(g-mean[2])/std[2];
    }
  }
  return {data,nw,nh};
}

// 점 묶음을 감싸는 가장 작은 기운 네모. {cx,cy,ux,uy,w,h}: (ux,uy)는 글 줄이 뻗는 쪽, w는 그쪽 길이.
function tightBox(points){
  const pts=points.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const lower=[],upper=[];
  for(const p of pts){while(lower.length>1&&cross(lower[lower.length-2],lower[lower.length-1],p)<=0)lower.pop();lower.push(p)}
  for(let i=pts.length-1;i>=0;i--){const p=pts[i];while(upper.length>1&&cross(upper[upper.length-2],upper[upper.length-1],p)<=0)upper.pop();upper.push(p)}
  const hull=lower.slice(0,-1).concat(upper.slice(0,-1));
  if(hull.length<3){
    const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
    return {cx:(x0+x1)/2,cy:(y0+y1)/2,ux:1,uy:0,w:x1-x0+1,h:y1-y0+1};
  }
  let best=null;
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(!len)continue;
    const ux=(b[0]-a[0])/len,uy=(b[1]-a[1])/len;
    let lo=Infinity,hi=-Infinity,lo2=Infinity,hi2=-Infinity;
    for(const p of hull){const s=p[0]*ux+p[1]*uy,t=-p[0]*uy+p[1]*ux;if(s<lo)lo=s;if(s>hi)hi=s;if(t<lo2)lo2=t;if(t>hi2)hi2=t}
    const area=(hi-lo)*(hi2-lo2);
    if(!best||area<best.area)best={area,ux,uy,lo,hi,lo2,hi2};
  }
  let {ux,uy,lo,hi,lo2,hi2}=best;
  const s=(lo+hi)/2,t=(lo2+hi2)/2,cx=s*ux-t*uy,cy=s*uy+t*ux;
  let w=hi-lo+1,h=hi2-lo2+1;
  // 가로에 가까운 쪽을 글 줄 방향으로 삼고, 왼쪽에서 오른쪽으로 보게 한다.
  if(Math.abs(ux)<Math.abs(uy)){[ux,uy]=[-uy,ux];[w,h]=[h,w]}
  if(ux<0){ux=-ux;uy=-uy}
  return {cx,cy,ux,uy,w,h};
}

// 줄 찾기 모델이 낸 확률 그림에서 글 줄 네모를 찾는다. 돌려주는 값은 원래 그림의 자리다.
function findLines(prob,nw,nh,width,height,{thresh=0.3,keep=0.5,grow=1.6}={}){
  const seen=new Uint8Array(nw*nh),stack=new Int32Array(nw*nh),out=[];
  for(let start=0;start<nw*nh;start++){
    if(seen[start]||prob[start]<=thresh)continue;
    let top=0,sum=0,count=0;const edge=[];
    stack[top++]=start;seen[start]=1;
    while(top){
      const i=stack[--top],x=i%nw,y=(i-x)/nw;
      sum+=prob[i];count++;
      let inner=true;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        if(!dx&&!dy)continue;
        const X=x+dx,Y=y+dy;
        if(X<0||Y<0||X>=nw||Y>=nh){inner=false;continue}
        const j=Y*nw+X;
        if(prob[j]<=thresh){inner=false;continue}
        if(!seen[j]){seen[j]=1;stack[top++]=j}
      }
      if(!inner)edge.push([x,y]);
    }
    if(count<9||sum/count<keep)continue;
    const b=tightBox(edge);
    if(Math.min(b.w,b.h)<3)continue;
    // 모델은 글자보다 조금 안쪽만 칠한다. 넓이와 둘레에 맞춰 바깥으로 넓힌다.
    const d=b.w*b.h*grow/(2*(b.w+b.h));
    b.w+=2*d;b.h+=2*d;
    if(Math.min(b.w,b.h)<5)continue;
    const kx=width/nw,ky=height/nh;
    // 가로·세로 비율이 달라도 방향과 길이가 맞게 옮긴다.
    const ax=b.ux*kx,ay=b.uy*ky,al=Math.hypot(ax,ay),bx=-b.uy*kx,by=b.ux*ky,bl=Math.hypot(bx,by);
    out.push({cx:b.cx*kx,cy:b.cy*ky,ux:ax/al,uy:ay/al,w:b.w*al,h:b.h*bl,score:sum/count});
  }
  return out;
}

// 기운 네모 하나를 반듯하게 펴서 글자 읽기 모델이 받는 높이 48의 그림 값으로 만든다.
function forRead(pixels,width,height,box,{tall=48,max=2400}={}){
  const scale=box.h/tall,W=Math.max(tall,Math.min(max,Math.round(box.w/scale)));
  // 가로가 세로의 50배를 넘는 줄은 오른쪽을 자르지 않고 가로로 눌러 담는다.
  const wide=box.w/scale>max?box.w/W:scale;
  const data=new Float32Array(3*W*tall),n=W*tall,vx=-box.uy,vy=box.ux;
  // 줄이면서 옮길 때는 한 점 대신 네 점을 고르게 떠서 가는 획이 사라지지 않게 한다.
  const sub=scale>1.5?[0.25,0.75]:[0.5];
  const at=(fx,fy)=>{
    fx=Math.min(width-1,Math.max(0,fx));fy=Math.min(height-1,Math.max(0,fy));
    const x0=Math.floor(fx),y0=Math.floor(fy),x1=Math.min(width-1,x0+1),y1=Math.min(height-1,y0+1),wx=fx-x0,wy=fy-y0;
    return (pixels[y0*width+x0]*(1-wx)+pixels[y0*width+x1]*wx)*(1-wy)+(pixels[y1*width+x0]*(1-wx)+pixels[y1*width+x1]*wx)*wy;
  };
  for(let j=0;j<tall;j++)for(let i=0;i<W;i++){
    let g=0;
    for(const b of sub)for(const a of sub){
      const s=(i+a)*wide-box.w/2,t=(j+b)*scale-box.h/2;
      g+=at(box.cx+box.ux*s+vx*t-0.5,box.cy+box.uy*s+vy*t-0.5);
    }
    const v=(g/(sub.length*sub.length)/255-0.5)/0.5,k=j*W+i;
    data[k]=v;data[n+k]=v;data[2*n+k]=v;
  }
  return {data,W,tall};
}

// 글자 읽기 모델의 결과(칸마다 글자별 확률)를 글로 바꾼다. 0번은 빈칸, 같은 글자가 이어지면 하나로 친다.
function decode(probs,steps,classes,chars){
  let text='',last=0,sum=0,count=0;
  for(let t=0;t<steps;t++){
    let best=0,value=-Infinity;
    const base=t*classes;
    for(let c=0;c<classes;c++)if(probs[base+c]>value){value=probs[base+c];best=c}
    if(best&&best!==last){text+=best-1<chars.length?chars[best-1]:' ';sum+=value;count++}
    last=best;
  }
  return {text:text.replace(/\s+/g,' ').trim(),sure:count?sum/count:0};
}

// 찾은 네모를 위에서 아래로, 같은 줄이면 왼쪽에서 오른쪽으로 늘어놓는다.
function inRows(boxes){
  const list=boxes.slice().sort((a,b)=>a.cy-b.cy),rows=[];
  for(const b of list){
    // 기운 쪽지에서는 같은 줄의 조각도 높이가 다르고, 오른쪽 조각이 다음 줄의 왼쪽 조각보다 아래에 놓이기도 한다.
    // 그래서 마지막 줄만이 아니라 가까운 몇 줄을 보고, 줄 방향으로 본 어긋남이 가장 작은 줄에 붙인다.
    let home=null,least=Infinity;
    for(let k=rows.length-1;k>=0&&k>=rows.length-4;k--)for(const p of rows[k]){
      const off=Math.abs(-(b.cx-p.cx)*p.uy+(b.cy-p.cy)*p.ux);
      if(off<Math.min(p.h,b.h)*0.5&&off<least){least=off;home=rows[k]}
    }
    if(home)home.push(b);else rows.push([b]);
  }
  for(const row of rows)row.sort((a,b)=>a.cx-b.cx);
  return rows;
}

// 두 글이 얼마나 같은지(0~1). 띄어쓰기는 보지 않는다. 인쇄 글자인지 손글씨인지 가를 때 쓴다.
function alike(a,b){
  a=String(a||'').replace(/\s/g,'');b=String(b||'').replace(/\s/g,'');
  if(!a.length||!b.length)return 0;
  if(a.length>4000)a=a.slice(0,4000);
  if(b.length>4000)b=b.slice(0,4000);
  let prev=new Uint16Array(b.length+1),row=new Uint16Array(b.length+1);
  for(let j=0;j<=b.length;j++)prev[j]=j;
  for(let i=1;i<=a.length;i++){
    row[0]=i;
    for(let j=1;j<=b.length;j++)row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
    [prev,row]=[row,prev];
  }
  return 1-prev[b.length]/Math.max(a.length,b.length);
}


// 손글씨 인식기는 한글은 잘 읽지만 가는 획의 숫자(특히 1)를 자주 빠뜨린다. 인쇄 글자 인식기는 반대로 숫자를 더 잘 본다.
// 같은 줄을 두 인식기가 읽은 글을 글자끼리 맞춰 보고, ‘월·일·시·분·교시’ 바로 앞의 숫자만 인쇄 글자 인식기 것으로 채운다.
// 시는 23까지만 채운다(‘24시 30분’ 같은 없는 시각을 만들지 않는다).
const UNIT={월:[1,12],일:[1,31],시:[0,23],분:[0,59],교:[1,9]};
// 달마다 있을 수 있는 가장 큰 날(2월은 윤년까지 봐서 29).
const LAST=[0,31,29,31,30,31,30,31,31,30,31,30,31];
function mendLine(hand,print){
  const strip=text=>{const c=[],at=[];[...text].forEach((ch,i)=>{if(!/\s/.test(ch)){c.push(ch);at.push(i)}});return {c,at}};
  const src=[...hand],P=strip(hand),T=strip(print),n=P.c.length,m=T.c.length;
  if(!n||!m||n>200||m>200)return hand;
  const d=Array.from({length:n+1},()=>new Uint16Array(m+1));
  for(let i=0;i<=n;i++)d[i][0]=i;
  for(let j=0;j<=m;j++)d[0][j]=j;
  for(let i=1;i<=n;i++)for(let j=1;j<=m;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(P.c[i-1]===T.c[j-1]?0:1));
  // 같은 글자로 맞은 자리만 모은다.
  const same=[];
  for(let i=n,j=m;i>0&&j>0;){
    if(P.c[i-1]===T.c[j-1]&&d[i][j]===d[i-1][j-1]){same.push([i-1,j-1]);i--;j--}
    // 길이 같은 맞춤이 여럿이면, 인쇄 쪽에만 있는 숫자는 끼어든 것으로 본다(‘13시 분’과 ‘13서 30분’에서 13의 3을 30의 3과 맞추지 않게).
    else if(/\d/.test(T.c[j-1])&&d[i][j]===d[i][j-1]+1)j--;
    else if(d[i][j]===d[i-1][j-1]+1){i--;j--}
    else if(d[i][j]===d[i-1][j]+1)i--;
    else j--;
  }
  same.reverse();
  const edits=[];
  same.forEach(([i,j],k)=>{
    const range=UNIT[P.c[i]];
    if(!range||P.c[i]==='교'&&P.c[i+1]!=='시')return;
    // 단위 바로 앞의 숫자를 모은다. 원문에서 띄어 쓴 숫자(번호 ‘1 5일’)는 한 수로 잇지 않는다.
    let a=j;
    while(a>0&&/\d/.test(T.c[a-1])&&(a===j||T.at[a-1]===T.at[a]-1))a--;
    if(a===j)return;
    // 숫자가 시작하기 전에 마지막으로 맞은 자리. 그 사이가 손글씨 쪽에서 숫자가 있어야 할 자리다.
    let q=k-1;
    while(q>=0&&same[q][1]>=a)q--;
    const i0=q<0?-1:same[q][0],j0=q<0?-1:same[q][1];
    const digits=T.c.slice(a,j).join('');
    let from=i0+1,mine=P.c.slice(from,i).join('');
    // 인쇄 쪽에서 숫자 앞에 다른 글자가 남아 있으면(줄이 어긋났으면) 손대지 않는다. 괄호나 세로줄 같은 부스러기는 봐준다.
    // ‘1월 5일’을 인쇄 쪽이 ‘얼15일’로 읽은 것과 ‘3월 12일’을 ‘잘12일’로 읽은 것은 꼴이 같아 가릴 수 없다. 틀린 날짜를 만드느니 비워 둔다.
    // 하나만 봐준다: 인쇄 쪽이 앞 단위 글자만 틀리게 읽었고(‘3훨 12일’) 그 앞의 숫자는 두 쪽이 같게 읽은 때.
    // 그러면 인쇄 쪽 숫자는 앞 단위(월)의 것이 아니라 이 단위(일)의 것이다.
    const gap=T.c.slice(j0+1,a).join('');
    // 숫자 앞의 물결·줄표·빗금은 부스러기가 아니라 기간이나 날짜의 일부다(‘3월 1~15일’, ‘3/15’). 앞쪽을 모르는 채로 뒤 숫자만 옮기지 않는다.
    if(/[~∼〜\-–—\/]/.test(gap))return;
    const stray=gap.replace(/[^가-힣A-Za-z0-9]/g,'');
    if(stray){
      const before={일:'월',분:'시'}[P.c[i]];
      if(!before||!/^[가-힣A-Za-z]$/.test(stray)||mine[0]!==before||i0<0||!/\d/.test(P.c[i0]))return;
      // 앞 숫자도 통째로 같아야 한다. ‘3월’과 ‘13훨’, ‘1시’와 ‘11서’는 끝자리만 같은 다른 수다.
      const run=(c,k)=>{let b=k;while(b>0&&/\d/.test(c[b-1]))b--;return c.slice(b,k+1).join('')};
      if(run(P.c,i0)!==run(T.c,j0))return;
      // 인쇄 쪽이 다른 단위로 또렷이 읽은 글자(‘3년 25일’, ‘2반 5일’)는 ‘월’을 잘못 읽은 것으로 보지 않는다.
      if('년반층호번명개차회주'.includes(stray))return;
      // 틀리게 읽힌 글자와 숫자가 붙어 있으면(‘1얼15일’) 글자 하나가 둘로 갈라져 숫자가 생겼을 수 있다. 띄어 읽힌 때만 믿는다.
      if(T.at[a]-T.at[a-1]<2)return;
      from++;mine=mine.slice(1);
    }
    if(mine===digits||digits.length>2||+digits<range[0]||+digits>range[1])return;
    // 괄호나 세로줄 같은 부스러기가 숫자 앞에 붙어 있을 때: 손글씨 쪽이 숫자를 읽었으면 그쪽을 믿고(‘5일’과 ‘(15일’),
    // 부스러기에 붙은 ‘1’은 세로줄을 숫자로 읽은 것일 수 있어 믿지 않는다.
    if(gap&&!stray&&(/\d/.test(mine)||digits[0]==='1'&&T.at[a]-T.at[a-1]<2))return;
    // 손글씨 쪽이 읽은 숫자가 인쇄 쪽 숫자에 들어 있지 않으면 한 자리를 빠뜨린 것이 아니라 다르게 읽은 것이다(‘5일’과 ‘17일’). 어느 쪽이 맞는지 모른다.
    const kept=mine.replace(/\D/g,'');
    if(kept&&!digits.includes(kept))return;
    // 손글씨 쪽이 이미 같은 길이의 숫자를 읽었으면 그쪽을 믿는다. 숫자를 빠뜨렸거나 한 글자로 잘못 읽은 때만 채운다.
    if(/^\d+$/.test(mine)&&mine.length>=digits.length)return;
    // 한글 한 글자를 숫자로 바꾸는 것은 두 자리 숫자가 숫자처럼 생긴 한 글자로 뭉쳐 읽힌 때(‘21’→‘리’)뿐이다.
    // ‘수요일’의 ‘요’, ‘체험 일’의 ‘험’, ‘5시 시’의 앞 ‘시’ 같은 글자는 건드리지 않는다.
    const odd=mine.replace(/\d/g,'');
    if(odd.length>1||mine.length>digits.length+1||odd&&(digits.length<2||mine.length>1||!'리이기니'.includes(odd)))return;
    // 그것도 앞 단위 바로 뒤일 때만 한다(‘4월 리일’, ‘13시 리분’). ‘정리 일까지’, ‘어린이 일’, ‘이 일 처리’의 글자는 숫자가 아니다.
    if(odd&&(from<1||P.c[from-1]!=={일:'월',분:'시'}[P.c[i]]))return;
    // 바로 앞 글자가 숫자면 채운 숫자가 거기에 붙어 다른 수가 된다(‘5’+‘13’).
    if(from>0&&/\d/.test(P.c[from-1]))return;
    // 달력에 없는 날은 만들지 않는다(‘4월 31일’, ‘2월 30일’). 손글씨 쪽이 읽은 달을 본다.
    if(P.c[i]==='일'&&from>0&&P.c[from-1]==='월'){
      let b=from-1;while(b>0&&/\d/.test(P.c[b-1]))b--;
      const month=+P.c.slice(b,from-1).join('');
      if(month>=1&&month<=12&&+digits>LAST[month])return;
    }
    edits.push({from,to:i,digits,unit:P.c[i],a});
  });
  // 날짜(월·일)와 시각(시·분)은 한 묶음으로 다시 본다. 앞 단위의 수가 두 쪽에서 다르면(‘4월 일’과 ‘5월 27일’) 다른 날짜의 숫자다.
  // 채우고 난 날짜가 달력에 없으면(‘4월 31일’, 평년의 ‘2월 29일’) 인쇄 쪽을 믿을 수 없다. 그럴 때는 이 줄을 하나도 채우지 않는다.
  const numEnd=(c,e)=>{let b=e;while(b>0&&/\d/.test(c[b-1]))b--;return c.slice(b,e).join('')};
  // 달·시를 채울 때는 뒤 단위도 견준다. 뒤의 날·분을 두 쪽이 다르게 읽었으면(‘월 31일’과 ‘4월 30일’, ‘시 30분’과 ‘3시 50분’)
  // 같은 날짜·시각을 읽은 것이 아니다. 채운 달에 손글씨 쪽의 날이 없을 때도(‘4월 31일’) 채우지 않는다.
  const numNext=(c,k,unit)=>{let b=k+1;while(b<c.length&&/\d/.test(c[b]))b++;return b>k+1&&c[b]===unit?c.slice(k+1,b).join(''):''};
  for(const e of edits){
    const next={월:'일',시:'분'}[e.unit];
    if(next&&!edits.some(x=>x.to>e.to&&x.from===e.to+1)){
      const mineNext=numNext(P.c,e.to,next),theirsNext=numNext(T.c,e.a+e.digits.length,next);
      if(mineNext&&theirsNext&&+mineNext!==+theirsNext)return hand;
      if(e.unit==='월'&&mineNext&&+mineNext>LAST[+e.digits])return hand;
    }
    // 시·분을 채울 때는 바로 앞의 오전·오후도 견준다. 두 쪽이 다르게 읽었으면(‘오후 2시 분’과 ‘오전 2시 50분’) 같은 시각이 아니다.
    if(e.unit==='시'||e.unit==='분'){
      // 새벽·아침·저녁·밤과 AM·PM도 같은 말끼리만 같은 때로 본다(‘오후 2시 분’과 ‘새벽 2시 50분’).
      const half=text=>{const m=[...text.matchAll(/오전|오후|새벽|아침|저녁|낮|밤|정오|자정|[AaPp]\.?[Mm]\.?/g)].at(-1);return m?m[0].replace(/\./g,'').toUpperCase():''};
      const mineHalf=half(P.c.slice(0,e.to).join('')),theirsHalf=half(T.c.slice(0,e.a).join(''));
      if(mineHalf&&theirsHalf&&mineHalf!==theirsHalf)return hand;
    }
    if(e.unit==='일'){
      // 달과 날 사이에 ‘1주차 수요일’ 같은 말이 길게 끼어 있어도, 줄에서 가장 가까운 앞의 달이 서로 다르면(‘4월 … 일’과 ‘5월 … 27일’) 같은 날짜가 아니다.
      const month=(c,k,own)=>{for(let p=k-1;p>=0;p--)if(c[p]==='월'){const f=own&&edits.find(x=>x.to===p),n=f?f.digits:numEnd(c,p);if(n)return +n}return 0};
      const a=month(P.c,e.from,true),b=month(T.c,e.a,false);
      if(a&&b&&a!==b)return hand;
    }
    const prev={일:'월',분:'시'}[e.unit];
    // 앞 단위와 숫자 사이에 괄호가 끼어 있어도(‘4월 ( 일)’) 앞 단위를 견준다.
    // 괄호뿐 아니라 세로줄·가운뎃점·조사 같은 글자가 한두 개 끼어 있어도(‘4월 | 일’, ‘4월 중 일’, ‘4월 은 ( 일’) 앞 단위를 찾는다.
    // 숫자를 만나면 거기서 멈춘다(그 숫자는 다른 수다).
    const back=(c,k)=>{for(let p=k-1,n=0;p>=0&&n<5;p--,n++){if(c[p]===prev)return p;if(/\d/.test(c[p]))return p}return k-1};
    const pm=back(P.c,e.from);
    if(!prev||pm<0||P.c[pm]!==prev)continue;
    const filled=edits.find(x=>x.to===pm);
    const mine=filled?filled.digits:numEnd(P.c,pm);
    const pt=back(T.c,e.a);
    const theirs=pt>=0&&!/\d/.test(T.c[pt])?numEnd(T.c,pt):'';
    if(mine&&theirs&&+mine!==+theirs)return hand;
    if(e.unit!=='일')continue;
    if(theirs&&(+theirs<1||+theirs>12))return hand;
    const month=+(mine||theirs);
    if(month<1||month>12)continue;
    if(+e.digits>LAST[month])return hand;
    // 연도는 이 날짜 바로 앞에 적힌 것을 본다(한 줄에 ‘2024년 … 2025년 2월 29일’처럼 여럿일 수 있다). 앞에 없으면 줄의 첫 연도.
    const year=[...hand.slice(0,P.at[e.to]).matchAll(/(\d{4})\s*년/g)].at(-1)||hand.match(/(\d{4})\s*년/);
    if(month===2&&+e.digits===29&&year&&!(+year[1]%4===0&&(+year[1]%100!==0||+year[1]%400===0)))return hand;
  }
  // 뒤에서부터 고쳐야 앞자리가 밀리지 않는다.
  for(const e of edits.reverse()){
    if(e.from<e.to)src.splice(P.at[e.from],P.at[e.to-1]-P.at[e.from]+1,...e.digits);
    else src.splice(P.at[e.to],0,...e.digits);
  }
  // 어느 쪽을 채웠든 마지막에 완성된 날짜 전체를 다시 본다. 채워서 달력에 없는 날이 새로 생겼으면(평년의 ‘2월 29일’, ‘4월 31일’) 채우지 않는다.
  const out=src.join('');
  // 달과 날 사이에 어떤 괄호·기호나 말이 끼어 있어도(‘2월 〈29일〉’, ‘2월 중 29일’) 한 날짜로 본다. 다른 달이 끼면 그 달의 날짜다.
  const wrong=text=>[...text.replace(/\s+/g,'').matchAll(/(\d{1,2})월[^\d월]{0,12}(\d{1,2})일/g)].filter(m=>{
    const month=+m[1],day=+m[2];
    if(month<1||month>12||day<1||day>LAST[month])return true;
    if(month!==2||day!==29)return false;
    const flat=text.replace(/\s+/g,''),year=[...flat.slice(0,m.index).matchAll(/(\d{4})년/g)].at(-1)||flat.match(/(\d{4})년/);
    return !!year&&!(+year[1]%4===0&&(+year[1]%100!==0||+year[1]%400===0))}).length;
  if(wrong(out)>wrong(hand))return hand;
  // 13. 채워서 없는 시각이 새로 생겼으면(‘오전 18시’, ‘오후 00시’, ‘25시’, ‘70분’) 채우지 않는다.
  const badTime=text=>{const c=text.replace(/\s+/g,'');
    return [...c.matchAll(/(오전|오후|새벽|아침|저녁|낮|밤|[AaPp]\.?[Mm]\.?)?(\d{1,2})시/g)].filter(m=>+m[2]>24||m[1]&&(+m[2]<1||+m[2]>12)).length
      +[...c.matchAll(/(\d{1,3})분/g)].filter(m=>+m[1]>59).length};
  if(badTime(out)>badTime(hand))return hand;
  return out;
}
// 손글씨 쪽 줄마다, 겹쳐 있는 인쇄 쪽 줄 가운데 글이 가장 닮은 줄과 짝을 지어 숫자를 채운다. hand, print 모두 {text,x,y,w,h}의 목록이다.
// 사진에서는 인쇄 글자 인식기의 줄 네모가 배경까지 끌어안아 자리만으로는 옆줄과 짝지어지기 쉽다.
// 짝이 분명하지 않으면 채우지 않는다: 글이 똑같이 닮은 줄이 둘이면 더 가까운 쪽, 거리도 비슷하면 건너뛴다.
// 인쇄 쪽 한 줄의 숫자는 손글씨 쪽 한 줄에만 준다(같은 글이 두 줄 있을 때 한 줄의 날짜가 두 줄에 들어가지 않게).
function mendDigits(hand,print){
  const bare=t=>String(t).replace(/[\s\d]/g,'');
  const over=(a0,a1,b0,b1)=>Math.min(a1,b1)-Math.max(a0,b0);
  const picks=hand.map(line=>{
    const found=[];
    print.forEach((p,k)=>{
      if(!p||!/\d/.test(p.text))return;
      if(over(line.y,line.y+line.h,p.y,p.y+p.h)<Math.min(line.h,p.h)*0.3)return;
      // 좌우로 나눠 쓴 쪽지에서 옆 단의 줄과 짝짓지 않는다.
      if(line.w>0&&p.w>0&&over(line.x,line.x+line.w,p.x,p.x+p.w)<=0)return;
      const score=alike(bare(line.text),bare(p.text));
      if(score<0.3)return;
      const far=Math.hypot((p.y+p.h/2)-(line.y+line.h/2),line.w>0&&p.w>0?((p.x+p.w/2)-(line.x+line.w/2))*0.25:0);
      found.push({k,score,far});
    });
    if(!found.length)return null;
    found.sort((a,b)=>b.score-a.score||a.far-b.far);
    const top=found[0],rivals=found.filter(f=>f!==top&&top.score-f.score<0.05&&print[f.k].text.replace(/\D/g,'')!==print[top.k].text.replace(/\D/g,''));
    if(!rivals.length)return top;
    // 숫자가 다른 줄이 똑같이 닮았다. 뚜렷이 더 가까운 줄이 있을 때만 그 줄을 쓴다.
    const near=[top,...rivals].sort((a,b)=>a.far-b.far);
    return near[1].far-near[0].far>=line.h*0.25?near[0]:null;
  });
  // 한 인쇄 줄을 여러 손글씨 줄이 골랐으면 가장 닮은(같으면 가까운) 줄만 남긴다.
  // 실제로 숫자가 채워질 줄끼리만 겨룬다. 그런 줄이 둘인데 닮은 정도도 거리도 비슷하면 어느 줄의 숫자인지 알 수 없으므로 아무 줄도 채우지 않는다.
  const texts=picks.map((pick,i)=>pick?mendLine(hand[i].text,print[pick.k].text):hand[i].text);
  const wants=new Map();
  picks.forEach((pick,i)=>{
    if(!pick||texts[i]===hand[i].text)return;
    if(!wants.has(pick.k))wants.set(pick.k,[]);
    wants.get(pick.k).push(i);
  });
  const owner=new Map();
  for(const [k,list] of wants){
    list.sort((a,b)=>picks[b].score-picks[a].score||picks[a].far-picks[b].far);
    const [first,second]=list;
    if(second!==undefined&&picks[first].score-picks[second].score<0.05&&
       picks[second].far-picks[first].far<Math.min(hand[first].h,hand[second].h)*0.25)continue;
    owner.set(k,first);
  }
  return hand.map((line,i)=>{
    const pick=picks[i];
    if(!pick||owner.get(pick.k)!==i)return line;
    return {...line,text:texts[i],mended:true};
  });
}
module.exports={forDetect,tightBox,findLines,forRead,decode,inRows,alike,mendLine,mendDigits};
