'use strict';
// 캡처 속 주소의 닮은 글자(숫자 0·영문 o·영문 O, 숫자 1·영문 l·영문 I)를 그림에서 잰 크기와 모양으로 가립니다.
// 글자를 어림으로 바꾸지 않습니다. 글자와 그림의 칸이 차례대로 들어맞고 차이가 뚜렷한 곳만 고치고, 그 밖에는 읽은 그대로 둡니다.
// 두 줄로 나뉜 주소는 이어 붙이고, 주소마다 그림의 자리와 의심스러운 점을 함께 돌려줍니다. 화면은 원본을 보여 주며 확인을 받습니다.
const URLCHARS=/^[\x21-\x7e]+$/,URLROW=/^[\w\-./?=&#%~+:]+$/;
const TALL=/[2-9A-HJ-NPR-Zbdfhk]/,LOW=/[acemnrsuvwxz]/,DIGIT=/[2-9]/,ROUND=/[0Oo]/,STICK=/[1lI]/;
const mid=list=>{const a=[...list].sort((p,q)=>p-q);return a.length?a[a.length>>1]:0};

// 줄 네모 안의 글자를 세로 틈으로 나누어 저마다의 자리와 크기를 잰다. 밑줄은 지우고 잰다.
// split: 끝만 겹친 조각(‘//’처럼 기댄 글자)을 나눈다. 나누지 않으면 세로 틈으로만 가른다.
function glyphs(pixels,width,height,box,split=false){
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
  const seen=new Uint8Array(W*H),stack=[],parts=[];
  for(let s=0;s<W*H;s++){
    if(!ink[s]||seen[s])continue;
    const part=[];let top=H,low=-1,l=W,r=-1;
    stack.push(s);seen[s]=1;
    while(stack.length){
      const i=stack.pop(),x=i%W,y=(i-x)/W;part.push(i);if(y<top)top=y;if(y>low)low=y;if(x<l)l=x;if(x>r)r=x;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=W||Y>=H)continue;
        const j=Y*W+X;if(ink[j]&&!seen[j]){seen[j]=1;stack.push(j)}
      }
    }
    if((top===0||low===H-1)&&(low<H*0.4||top>H*0.6)||part.length<3)continue;
    parts.push({l,r,top,low,dots:part});
  }
  // 위아래로 겹친 조각(i의 점, ‘:’)은 한 글자이고, 비스듬히 기대어 끝만 겹친 조각(‘//’)은 다른 글자다.
  parts.sort((a,b)=>a.l-b.l||a.r-b.r);
  const out=[];
  for(const p of parts){
    const was=out[out.length-1],over=was?Math.min(was.r,p.r)-Math.max(was.l,p.l)+1:0;
    if(was&&(split?over>=Math.min(was.r-was.l,p.r-p.l)*0.5+0.5:over>=0)){was.l=Math.min(was.l,p.l);was.r=Math.max(was.r,p.r);was.top=Math.min(was.top,p.top);was.low=Math.max(was.low,p.low);was.dots=was.dots.concat(p.dots)}
    else out.push({...p});
  }
  return out.map(p=>({x:p.l+x0,w:p.r-p.l+1,h:p.low-p.top+1,top:p.top+y0,form:form(p,W)}));
}
// 세로로 긴 글자의 모양. 획 하나면 bar(l이나 I), 왼쪽 위에만 깃이 있으면 1, 위아래 양쪽에 받침이 있으면 I, 아래 오른쪽으로만 굽으면 l.
function form(p,W){
  const w=p.r-p.l+1,h=p.low-p.top+1;if(h<10||w>h*0.72)return '';
  const left=new Array(h).fill(W),right=new Array(h).fill(-1),count=new Array(h).fill(0);
  for(const i of p.dots){const x=i%W,y=(i-x)/W-p.top;if(x<left[y])left[y]=x;if(x>right[y])right[y]=x;count[y]++}
  const rows=[];for(let y=Math.round(h*0.42);y<h*0.78;y++)rows.push(y);
  // 가운데가 끊기거나 획이 둘이면 막대 글자가 아니다.
  if(rows.some(y=>!count[y]||count[y]<right[y]-left[y]+1))return '';
  const L=mid(rows.map(y=>left[y])),R=mid(rows.map(y=>right[y])),pen=R-L+1,far=Math.max(1.5,pen*0.45);
  if(rows.some(y=>Math.abs(left[y]-L)>1||Math.abs(right[y]-R)>1)||pen>h*0.28)return '';
  const ends=(a,b)=>{let l=0,r=0;for(let y=a;y<b;y++)if(count[y]){l=Math.max(l,L-left[y]);r=Math.max(r,right[y]-R)}return [l>far,r>far]};
  const [tl,tr]=ends(0,Math.round(h*0.36)),[bl,br]=ends(Math.round(h*0.82),h),key=[tl,tr,bl,br].map(Number).join('');
  return key==='0000'?'bar':key==='1000'?'1':key==='1111'?'I':key==='0001'?'l':'';
}

// 한 줄의 칸 크기로 높은 글자와 낮은 글자의 높이를 어림한다. 이 줄만으로 알 수 없으면 바로 앞 주소 줄의 것을 쓴다.
function scale(cells,prior){
  const top=Math.max(0,...cells.map(c=>c.h)),list=cells.map(c=>c.h).filter(h=>h>top*0.5);
  // 두 무리로 갈랐을 때 저마다의 가운데 값에서 가장 덜 벗어나는 자리를 고른다. 꼬리가 긴 글자(j, Q) 몇 개에는 끌려가지 않는다.
  const sorted=list.sort((a,b)=>a-b);let tall=0,low=0,best=Infinity;
  for(let k=1;k<sorted.length;k++){
    if(sorted[k]===sorted[k-1])continue;
    const a=sorted.slice(0,k),b=sorted.slice(k),p=mid(a),q=mid(b),cost=a.reduce((n,h)=>n+Math.abs(h-p),0)+b.reduce((n,h)=>n+Math.abs(h-q),0);
    if(cost<best){best=cost;low=p;tall=q}
  }
  return tall&&low&&low<=tall*0.86&&low>=tall*0.6?{tall,low}:prior&&top>prior.low*0.9&&top<prior.tall*1.35?{...prior}:null;
}
// 이 글자가 이 칸일 수 있는지. 닮은 글자는 어느 쪽이든 받아 준다.
function fits(c,{w,h},{tall,low}){
  const cut=(tall+low)/2;
  if(ROUND.test(c))return h>low*0.88&&h<tall*1.12&&w>tall*0.3;
  if(STICK.test(c))return h>cut&&w<tall*0.68;
  if(TALL.test(c))return h>cut&&h<tall*1.16&&w>tall*0.26;
  if(LOW.test(c))return h<cut&&h>low*0.85&&w>low*(c==='r'?0.28:0.5)&&(!/[mw]/.test(c)||w>low*0.85);
  if(/[.,]/.test(c))return h<low*0.5&&w<low*0.5;
  if(/[-~]/.test(c))return h<low*0.5&&w>low*0.2;
  if(c==='_')return h<low*0.35&&w>low*0.5;
  if(/[:;=+]/.test(c))return h<=tall*1.05&&h>low*0.3;
  if(/[ij]/.test(c))return h>cut&&w<tall*0.68;
  if(c==='/')return h>cut&&w<tall*0.75;
  if(c==='Q')return h>cut&&w>tall*0.3;
  // g·p·q·y의 꼬리는 밑줄에 묻혀 짧게 보일 수 있다.
  if(/[gpqy]/.test(c))return h>low*0.9&&w>tall*0.3;
  if(c==='t')return h>low*0.9&&w<tall*0.68;
  return h>cut;
}
// 글자마다 잰 크기와 모양으로 닮은 글자를 가린다. 돌려주는 값: 고친 글, 가리지 못한 닮은 글자의 수, 자리를 맞춘 글자의 수.
// 앞과 뒤에서 한 글자씩 맞춰 가다가 어긋나면 멈춘다. 닮은 글자 뒤로 분명한 글자 셋이 더 맞고 그 사이에 높은 글자와 낮은 글자가 바뀌는 곳이
// 있어야 그 자리를 믿는다. 한 글자가 빠져 한 칸씩 밀렸으면 높낮이가 바뀌는 곳에서 반드시 어긋난다.
function study(text,cells,prior){
  const chars=[...text],n=chars.length,size=URLCHARS.test(text)&&cells.length?scale(cells,prior):null;
  const left=()=>chars.filter(c=>ROUND.test(c)||STICK.test(c)).length;
  const none={text,left:left(),size:null,sure:0};
  if(!size)return none;
  const at=new Map(),clash=new Set();
  // 앞에서 맞춘 칸과 뒤에서 맞춘 칸이 다르면 그 사이에서 밀린 것이다. 그 자리는 믿지 않는다.
  const keep=list=>{for(const [i,cell] of list){if(at.has(i)&&at.get(i)!==cell)clash.add(i);at.set(i,cell)}};
  const walk=dir=>{
    let held=[],run=0,turn=false,prev='';
    for(let k=0;k<Math.min(n,cells.length);k++){
      const i=dir>0?k:n-1-k,cell=cells[dir>0?k:cells.length-1-k];
      if(!fits(chars[i],cell,size))return;
      held.push([i,cell]);
      if(ROUND.test(chars[i])||STICK.test(chars[i])){run=0;turn=false;prev='';continue}
      const kind=LOW.test(chars[i])?'low':/[A-Za-z0-9]/.test(chars[i])?'tall':chars[i];
      turn=turn||!!prev&&prev!==kind;prev=kind;run++;
      if(run>=3&&turn){keep(held);held=[]}
    }
    if(n===cells.length)keep(held);
  };
  walk(1);walk(-1);for(const i of clash)at.delete(i);
  const pick=(re,key)=>[...at].filter(([i])=>re.test(chars[i])).map(([,c])=>c[key]);
  // 이 줄에서 높은 글자와 낮은 글자를 하나씩은 확인했거나 앞 주소 줄의 크기를 아는 때만 가린다.
  if(!prior&&!(pick(TALL,'h').length&&pick(LOW,'h').length))return none;
  const {tall,low}=size,digit=mid(pick(DIGIT,'w'))||prior?.digit||0,up=mid(pick(/[bdfhk]/,'h'))||prior?.up||0,cap=mid(pick(/[A-HJ-NPR-Z]/,'h'))||prior?.cap||0;
  // 글자마다 너비가 같은 글꼴에서는 0과 O의 너비가 같아 가릴 수 없다.
  const thin=mid(pick(/[ij]/,'w')),even=thin?thin>tall*0.5:!!prior?.even;Object.assign(size,{even,digit,up,cap});
  let open=0;
  const out=chars.map((c,i)=>{
    const round=ROUND.test(c);if(!round&&!STICK.test(c))return c;
    const cell=at.get(i);if(!cell){open++;return c}
    const {w,h}=cell;
    if(round){
      const cut=(tall+low)/2,room=(tall-low)*0.2;
      if(h<cut-room)return 'o';
      if(h>cut+room&&!even){
        // 숫자 0은 다른 숫자와 너비가 같고, 영문 O는 높이만큼 넓다.
        if(digit?w<=digit*1.14:w<=h*0.74)return '0';
        if(digit?w>=digit*1.2&&w>=h*0.78:w>=h*0.82)return 'O';
      }
      open++;return c;
    }
    if(/[1lI]/.test(cell.form))return cell.form;
    // 획 하나로 된 글자는 1이 아니다. l과 I는 b·d·h와 대문자의 높이가 뚜렷이 다른 글꼴에서만 가린다.
    if(cell.form==='bar'&&up&&cap&&up-cap>=2&&up-cap>=cap*0.04&&Math.abs(Math.abs(h-up)-Math.abs(h-cap))>=1)return Math.abs(h-up)<Math.abs(h-cap)?'l':'I';
    open++;return cell.form==='bar'&&c==='1'?'l':c;
  });
  return {text:out.join(''),left:open,size,sure:at.size};
}
const settle=(text,cells)=>{const {text:t,left}=study(text,cells);return {text:t,left}};

// 읽다가 빗금이나 쌍점 하나를 놓친 머리(‘https:/’, ‘https//’). 뒤에 누리집 이름이 올 때만 바로 세운다.
const SLASH=/\b(https?)(?::\/(?!\/)|\/\/)(?=[\w-]+(?:\.[\w-]+)+)/gi;
// 주소 아래 줄이 주소의 나머지인지. 날짜·시각·전화번호·메일·파일 이름은 따로 적은 글이다.
const APART=/^(?:https?:|www\.)|@|^\d{1,4}(?:[.\-/]\d{1,2}){1,2}\.?$|^\d{1,2}:\d{2}$|^0\d{1,2}-?\d{3,4}-?\d{4}$|^\d{1,2}[.)]$|^-+$|\.(?:jpe?g|png|gif|heic|hwpx?|xls[xm]?|pptx?|docx?|pdf|zip|cell|show)$/i;
// 한두 자리 숫자(‘31’). 쪽 번호일 수도 주소의 끝일 수도 있어 저절로 붙이지 않고, 확인할 때 보여 준다. ‘2.’ ‘3)’은 차례 번호다.
const SHORT=/^\d{1,2}$/;
// 숫자만 적은 줄(‘20270302’, ‘123456’, ‘09:00~10:00’, ‘3.2-3.5’)과 이름표를 붙인 줄(‘ID:guest’). 날짜나 참여 번호를 따로 적은 것인지
// 주소의 나머지인지 글자만으로는 알 수 없다.
const LONE=/^\d[\d.\-\/:~+]*$|^(?!https?:)[A-Za-z]{2,12}:/;
// 구분 기호 없이 적은 날짜(20270302, 270302)
const DAY=/^(?:(?:19|20)\d{2}|\d{2})(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?!\d)/;
// 주소 가운데에서만 나오는 시작(‘/edit?tab=2’, ‘&id=3’)
const MORE=/^[\/?&][\w%]/;
// wide: 모든 줄의 오른쪽 끝, edge: 주소가 아닌 줄의 오른쪽 끝(없으면 0), after: 그 아래 줄
function goesOn(was,next,wide,edge=0,after=''){
  if(!was||!URLROW.test(next.text)||APART.test(next.text))return false;
  if(SHORT.test(next.text))return MORE.test(after);
  // 확실한 때만 잇는다: 주소가 낱말 가운데에서 글의 오른쪽 끝에 닿아 잘렸거나, 그 아래로 주소가 분명히 이어진다. 나머지는 붙이지 않고 확인할 때 물어본다.
  if(LONE.test(next.text))return !DAY.test(next.text)&&(/[A-Za-z0-9]$/.test(was.text)&&edge>0&&was.w>0&&was.x+was.w>=edge*0.95||MORE.test(after));
  if(MORE.test(next.text))return true;
  // 빗금이나 물음표처럼 아직 끝나지 않은 글자로 멈췄거나, 그 줄이 글의 오른쪽 끝까지 찼으면 다음 줄로 넘어간 것이다.
  return /[\/?=&\-_%#+]$/.test(was.text)||was.x+was.w>=wide*0.86||!(was.w>0);
}
// 주소가 든 줄(‘https://…’와 그 아래로 이어진 줄)을 찾아 닮은 글자를 재고 이어 붙인다. lines: {text,x,y,w,h}의 목록.
// urls: 주소마다 {url, box(그림의 자리), missed(그림에 글자가 더 있음), rows(이어 붙인 줄 수), next(아래에 남겨 둔 줄)}
function readUrls(lines,pixels,width,height,whole=true){
  const list=lines.map(l=>({...l,text:String(l?.text||'').replace(SLASH,'$1://')})),wide=Math.max(0,...list.map(l=>(l.x||0)+(l.w||0))),out=[],urls=[];
  const edge=Math.max(0,...list.filter(l=>/[가-힣]/.test(l.text)&&!/https?:/i.test(l.text)).map(l=>(l.x||0)+(l.w||0)));
  let on=null,size=null;
  const measure=(line,tail,at)=>{
    if(!(line.w>0)||!(line.h>0))return {text:tail,missed:false};
    const pad=Math.round(line.h*0.12),box={x:line.x-pad,y:line.y-pad,w:line.w+2*pad,h:line.h+2*pad};
    // 주소 뒤에 글이 더 있는 줄은 재지 않는다. 앞에 한글이 함께 있는 줄(‘링크:https://…’)은 뒤에서부터 견준다.
    if(line.text.slice(Math.max(0,at)+tail.length).replace(/\s/g,''))return {text:tail,missed:false};
    const only=line.text===tail,look=split=>{const cells=glyphs(pixels,width,height,box,split);return {count:cells.length,...study(tail,only?cells:cells.slice(-tail.length),size)}};
    let got=look(false),missed=false;
    // 모두 맞지 않으면 기댄 글자를 나누어 다시 맞춰 본다. 그래도 그림의 글자가 더 많으면 읽다가 빠뜨린 글자가 있는 것이다.
    const full=x=>x.count===tail.length&&x.sure===tail.length;
    if(!full(got)){const other=look(true);missed=only&&!full(other)&&other.count>tail.length;if(full(other)||other.sure>got.sure)got=other}
    size=got.size||size;
    return {text:got.text,missed};
  };
  const join=(a,b)=>{const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);return {x,y,w:Math.max(a.x+a.w,b.x+b.w)-x,h:Math.max(a.y+a.h,b.y+b.h)-y}};
  for(const [i,line] of list.entries()){
    const at=line.text.search(/https?:\/\//i);
    if(at<0){
      const bare=line.text.trim();
      if(on&&!whole&&URLROW.test(line.text)){out.push({...line,text:measure(line,line.text,0).text});continue}
      if(on&&whole&&goesOn(on.last,{...line,text:bare},wide,edge,list[i+1]?.text.trim())){
        const got=measure({...line,text:bare},bare,0),last=out[out.length-1];
        last.text+=got.text;on.url.url+=got.text;on.url.missed=on.url.missed||got.missed;on.url.rows++;
        if(line.w>0&&on.url.box)on.url.box=join(on.url.box,line);
        on.last={...line,text:bare};continue;
      }
      // 이어진 줄인지 확실하지 않으면 붙이지 않고, 원본을 볼 때 함께 보여 준다.
      if(on&&URLROW.test(bare)&&!APART.test(bare)){on.url.next=bare;if(line.w>0&&on.url.box)on.url.box=join(on.url.box,line)}
      on=null;out.push(line);continue;
    }
    const tail=line.text.slice(at).match(/^[\x21-\x7e]+/)[0],got=measure(line,tail,at);
    const now={...line,text:line.text.slice(0,at)+got.text+line.text.slice(at+tail.length)};
    out.push(now);
    const url={url:got.text.replace(/[.,;!?)]+$/,''),box:line.w>0?{x:line.x,y:line.y,w:line.w,h:line.h}:null,missed:got.missed,rows:1,next:''};
    urls.push(url);
    // 이어진 주소는 줄 끝까지 주소인 줄 아래에만 온다.
    on=line.text.endsWith(tail)&&!/[.,;!?)]$/.test(got.text)?{url,last:{...now,text:now.text}}:null;
  }
  return {lines:out,urls};
}
// 줄은 그대로 두고 닮은 글자만 가린다.
const mendUrls=(lines,pixels,width,height)=>readUrls(lines,pixels,width,height,false).lines;
module.exports={glyphs,settle,readUrls,mendUrls};
