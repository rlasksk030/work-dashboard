'use strict';
// 캡처 속 주소의 닮은 글자(숫자 0, 영문 o, 영문 O)를 그림에서 잰 글자 높이와 너비로 가립니다.
// 글자를 어림으로 바꾸지 않습니다. 글자 수가 그림의 칸 수와 똑같고 높이 차이가 뚜렷할 때만 고치고, 그 밖에는 읽은 그대로 둡니다.
const URLCHARS=/^[\x21-\x7e]+$/;
const TALL=/[0-9A-NP-Zbdfhkl]/,LOW=/[acemnrsuvwxz]/,DIGIT=/[2-9]/;
const mid=list=>{const a=[...list].sort((p,q)=>p-q);return a.length?a[a.length>>1]:0};

// 줄 네모 안의 글자를 세로 틈으로 나누어 저마다의 자리와 크기를 잰다. 밑줄은 지우고 잰다.
function glyphs(pixels,width,height,box){
  const x0=Math.max(0,Math.floor(box.x)),x1=Math.min(width,Math.ceil(box.x+box.w)),y0=Math.max(0,Math.floor(box.y)),y1=Math.min(height,Math.ceil(box.y+box.h));
  const W=x1-x0,H=y1-y0;
  if(W<8||H<8||W*H>4000000)return [];
  const hist=new Uint32Array(256);let lo=255,hi=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const v=pixels[y*width+x];hist[v]++;if(v<lo)lo=v;if(v>hi)hi=v}
  if(hi-lo<60)return [];
  let bg=0;for(let v=1;v<256;v++)if(hist[v]>hist[bg])bg=v;
  const far=Math.max(bg-lo,hi-bg)*0.35,ink=new Uint8Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(Math.abs(pixels[(y+y0)*width+x+x0]-bg)>far)ink[y*W+x]=1;
  // 줄 거의 전체에 걸친 가로줄은 밑줄이나 칸의 테두리다.
  for(let y=0;y<H;y++){let n=0;for(let x=0;x<W;x++)n+=ink[y*W+x];if(n>W*0.8)ink.fill(0,y*W,(y+1)*W)}
  // 네모에는 윗줄의 꼬리(g, p)나 아랫줄의 머리가 조금 걸쳐 들어온다. 줄 가운데를 지나지 않고 가장자리에 닿은 조각은 지운다.
  const seen=new Uint8Array(W*H),stack=[];
  for(let s=0;s<W*H;s++){
    if(!ink[s]||seen[s])continue;
    const part=[];let top=H,low=-1;
    stack.push(s);seen[s]=1;
    while(stack.length){
      const i=stack.pop(),x=i%W,y=(i-x)/W;part.push(i);if(y<top)top=y;if(y>low)low=y;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=W||Y>=H)continue;
        const j=Y*W+X;if(ink[j]&&!seen[j]){seen[j]=1;stack.push(j)}
      }
    }
    if((top===0||low===H-1)&&(low<H*0.4||top>H*0.6))for(const i of part)ink[i]=0;
  }
  const out=[];let open=-1;
  for(let x=0;x<=W;x++){
    let dark=false;
    if(x<W)for(let y=0;y<H;y++)if(ink[y*W+x]){dark=true;break}
    if(dark){if(open<0)open=x;continue}
    if(open<0)continue;
    let top=H,low=-1,n=0;
    for(let y=0;y<H;y++)for(let q=open;q<x;q++)if(ink[y*W+q]){n++;if(y<top)top=y;low=y}
    if(n>2)out.push({x:open+x0,w:x-open,h:low-top+1,top:top+y0});
    open=-1;
  }
  return out;
}

// 글자마다 잰 크기로 0·o·O를 가린다. 돌려주는 값: 고친 글과, 가리지 못한 닮은 글자의 수.
function settle(text,cells){
  const chars=[...text],same=/[0Oo]/;
  const left=()=>chars.filter(c=>same.test(c)).length;
  if(!URLCHARS.test(text)||chars.length!==cells.length)return {text,left:left()};
  const pick=(re,key)=>cells.filter((c,i)=>re.test(chars[i])&&!same.test(chars[i])).map(c=>c[key]);
  const tall=mid(pick(TALL,'h')),low=mid(pick(LOW,'h')),digit=mid(pick(DIGIT,'w'));
  if(!tall||!low||low>tall*0.86)return {text,left:left()};
  let open=0;
  const out=chars.map((c,i)=>{
    if(!same.test(c))return c;
    const {w,h}=cells[i],cut=(tall+low)/2,room=(tall-low)*0.2;
    if(h<cut-room)return 'o';
    if(h>cut+room){
      // 숫자 0은 다른 숫자와 너비가 같고, 영문 O는 높이만큼 넓다.
      if(digit?w<=digit*1.14:w<=h*0.74)return '0';
      if(w>=h*0.86&&(!digit||w>=digit*1.25))return 'O';
    }
    open++;return c;
  });
  return {text:out.join(''),left:open};
}

// 주소가 든 줄(‘https://…’와 그 아래로 이어진 줄)을 찾아 닮은 글자를 잰다. lines: {text,x,y,w,h}의 목록.
function mendUrls(lines,pixels,width,height){
  let on=false;
  return lines.map(line=>{
    const text=String(line?.text||''),at=text.search(/https?:\/\//i);
    const tail=at>=0?text.slice(at).match(/^[\x21-\x7e]+/)[0]:on&&/^[\w\-./?=&#%~+:]+$/.test(text)?text:'';
    // 이어진 주소는 줄 끝까지 주소인 줄 아래에만 온다.
    on=!!tail&&text.endsWith(tail);
    if(!tail||!/[0Oo]/.test(tail)||!(line.w>0)||!(line.h>0))return line;
    const pad=Math.round(line.h*0.12),cells=glyphs(pixels,width,height,{x:line.x-pad,y:line.y-pad,w:line.w+2*pad,h:line.h+2*pad});
    // 앞에 한글이 함께 있는 줄(‘링크:https://…’)은 뒤에서부터 주소 글자 수만큼만 견준다.
    const after=text.slice(Math.max(0,at)+tail.length).replace(/\s/g,'');
    if(after)return line;
    const part=text===tail?cells:cells.slice(-tail.length);
    const {text:fixed}=settle(tail,part);
    return fixed===tail?line:{...line,text:text.slice(0,text.length-tail.length)+fixed};
  });
}
module.exports={glyphs,settle,mendUrls};
