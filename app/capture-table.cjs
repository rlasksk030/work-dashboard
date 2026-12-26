'use strict';
// 표가 든 캡처(품의서, 예산 명세서)를 읽기 좋게 다듬고, 읽은 낱말을 줄과 칸으로 묶습니다.
// 그림과 글자는 메모리에서만 다룹니다. 파일이나 주소는 받지 않습니다.

// 회색 머리칸처럼 바탕이 어두운 곳을 흰 바탕으로 폅니다. 어두운 바탕에 흰 글자인 곳은 뒤집습니다.
function flatten(pixels,w,h){
  const B=16,gw=Math.ceil(w/B),gh=Math.ceil(h/B),mid=new Uint8Array(gw*gh),hist=new Uint32Array(256);
  const level=(n,share)=>{let acc=0;for(let k=0;k<256;k++){acc+=hist[k];if(acc>=n*share)return k}return 255};
  const count=(gx,gy,flip)=>{
    hist.fill(0);let n=0;
    for(let y=gy*B;y<Math.min(h,gy*B+B);y++)for(let x=gx*B;x<Math.min(w,gx*B+B);x++){const p=pixels[y*w+x];hist[flip?255-p:p]++;n++}
    return n;
  };
  for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++)mid[gy*gw+gx]=level(count(gx,gy,false),0.5);
  const out=new Uint8Array(pixels.length),near=[];
  for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){
    // 둘레 칸까지 보아 어두운 바탕인지 정합니다. 굵은 글자 한 칸만 어두운 것은 뒤집지 않습니다.
    near.length=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const x=gx+dx,y=gy+dy;
      if(x>=0&&y>=0&&x<gw&&y<gh)near.push(mid[y*gw+x]);
    }
    near.sort((a,b)=>a-b);
    const flip=near[near.length>>1]<120;
    const bg=Math.max(level(count(gx,gy,flip),0.75),60);
    for(let y=gy*B;y<Math.min(h,gy*B+B);y++)for(let x=gx*B;x<Math.min(w,gx*B+B);x++){
      const p=flip?255-pixels[y*w+x]:pixels[y*w+x];
      out[y*w+x]=Math.min(255,Math.round(p*255/bg));
    }
  }
  return out;
}
// 길게 이어진 어두운 줄이 표의 선인지 봅니다. 선은 처음부터 끝까지 진하기가 고릅니다.
// 글자의 가로획이 옆 글자와 흐릿하게 이어진 것(‘스포츠클’처럼)은 진한 획과 옅은 틈이 번갈아 나오므로 선이 아닙니다.
const tones=new Uint32Array(256);
function solid(pixels,start,end,step){
  // 세로선과 만나는 곳은 더 진하므로, 가장 진한 값이 아니라 가운데 값을 기준으로 삼습니다.
  tones.fill(0);
  let n=0;
  for(let i=start;i<end;i+=step){tones[pixels[i]]++;n++}
  let mid=0;
  for(let acc=0;mid<256;mid++){acc+=tones[mid];if(acc*2>=n)break}
  let pale=0;
  for(let k=Math.min(255,mid+70);k<256;k++)pale+=tones[k];
  return pale<=n*0.08;
}
// 표의 가로줄과 세로줄을 지웁니다. 선으로 확인된 줄(rules)만 지우므로 글자의 긴 가로획은 남습니다.
function derule(pixels,w,h,long=90,dark=228,lines=rules(pixels,w,h,long,dark)){
  const out=Uint8Array.from(pixels);
  for(const l of lines.h)for(let y=Math.max(0,l.first-1);y<=Math.min(h-1,l.last+1);y++)for(const [a,b] of l.spans)
    for(let i=y*w+a;i<y*w+b;i++)if(out[i]<dark)out[i]=255;
  for(const l of lines.v)for(let x=Math.max(0,l.first-1);x<=Math.min(w-1,l.last+1);x++)for(const [a,b] of l.spans)
    for(let y=a;y<b;y++)if(out[y*w+x]<dark)out[y*w+x]=255;
  return out;
}
// 표의 선이 어디에 있는지 찾습니다(바탕을 편 그림에서). 가로선은 at이 y, 세로선은 at이 x이고 spans는 선이 그어진 구간입니다.
function rules(pixels,w,h,long=90,dark=228){
  const H=[],V=[];
  for(let y=0;y<h;y++){
    let start=-1;
    for(let x=0;x<=w;x++){
      const on=x<w&&pixels[y*w+x]<dark;
      if(on&&start<0)start=x;
      if(!on&&start>=0){if(x-start>=long&&solid(pixels,y*w+start,y*w+x,1))H.push({at:y,a:start,b:x});start=-1}
    }
  }
  for(let x=0;x<w;x++){
    let start=-1;
    for(let y=0;y<=h;y++){
      const on=y<h&&pixels[y*w+x]<dark;
      if(on&&start<0)start=y;
      if(!on&&start>=0){if(y-start>=long&&solid(pixels,start*w+x,y*w+x,w))V.push({at:x,a:start,b:y});start=-1}
    }
  }
  // 굵은 선은 여러 줄로 잡히므로 가까운 것끼리 한 선으로 묶고, 끊긴 구간은 이어 줍니다.
  const merge=list=>{
    const out=[];
    for(const seg of list.sort((p,q)=>p.at-q.at)){
      let line=out[out.length-1];
      if(!line||seg.at-line.last>3){line={first:seg.at,last:seg.at,spans:[]};out.push(line)}
      line.last=seg.at;line.spans.push([seg.a,seg.b]);
    }
    return out.map(line=>{
      const spans=[];
      for(const [a,b] of line.spans.sort((p,q)=>p[0]-q[0])){
        const prev=spans[spans.length-1];
        if(prev&&a<=prev[1]+12)prev[1]=Math.max(prev[1],b);else spans.push([a,b]);
      }
      return {at:Math.round((line.first+line.last)/2),first:line.first,last:line.last,spans};
    });
  };
  // 글자의 가로획이 옆 글자와 이어져 길게 잡힌 것을 덜어 냅니다. 표의 선은 아주 길거나(가장 긴 선의 절반 이상),
  // 양 끝이 반대 방향 선에 닿아 있습니다. 칸 안에 떠 있는 짧은 줄은 선이 아닙니다.
  const hs=merge(H),vs=merge(V);
  const longest=list=>Math.max(0,...list.flatMap(l=>l.spans.map(([a,b])=>b-a)));
  const touch=(others,pos,at)=>others.some(o=>Math.abs(o.at-pos)<=8&&o.spans.some(([a,b])=>at>=a-8&&at<=b+8));
  const keep=(own,others)=>{const top=longest(own);
    return own.map(l=>({...l,spans:l.spans.filter(([a,b])=>b-a>=top*0.5||touch(others,a,l.at)&&touch(others,b,l.at))})).filter(l=>l.spans.length)};
  const kh=keep(hs,vs),kv=keep(vs,kh);
  return {h:kh,v:kv};
}
// 읽기 엔진이 돌려준 낱말 위치표(TSV)를 줄별 낱말로 바꿉니다.
function words(tsv){
  const lines=new Map();
  for(const row of String(tsv).split('\n')){
    const c=row.split('\t');
    if(c[0]!=='5'||!c[11]?.trim())continue;
    const key=c.slice(1,5).join('.'),word={x:+c[6],y:+c[7],w:+c[8],h:+c[9],c:+c[10]||0,t:c[11].trim()};
    if(!lines.has(key))lines.set(key,[]);
    lines.get(key).push(word);
  }
  return [...lines.values()].map(line=>line.sort((a,b)=>a.x-b.x));
}
const median=list=>{const s=[...list].sort((a,b)=>a-b);return s.length?s[s.length>>1]:0};
// 한 줄의 낱말을 칸으로 묶습니다. 붙어 있는 글자는 한 낱말로, 조금 떨어진 것은 띄어쓰기로,
// 많이 떨어진 것은 다른 칸으로 봅니다.
function cells(line){
  const size=median(line.filter(w=>/[가-힣0-9]/.test(w.t)).map(w=>w.h))||median(line.map(w=>w.h))||20;
  const out=[];
  let cur=null,end=0;
  for(const word of line){
    const gap=word.x-end;
    // 실제 캡처에서 잰 값: 한 낱말 안의 글자 사이는 글자 높이의 0.55배 이하, 띄어쓰기는 0.6~1.4배, 칸 사이는 2.7배 이상.
    if(!cur||gap>size*2){cur={x:word.x,x2:word.x+word.w,y:word.y,h:word.h,t:word.t};out.push(cur)}
    else{cur.t+=(gap>size*0.56?' ':'')+word.t;cur.x2=word.x+word.w;cur.y=Math.min(cur.y,word.y);cur.h=Math.max(cur.h,word.h)}
    end=word.x+word.w;
  }
  return out;
}
const rows=tsv=>words(tsv).map(cells).filter(row=>row.length);
const text=table=>table.map(row=>row.map(c=>c.t).join(' | ')).join('\n');
// 한 줄의 낱말을 띄어쓰기 기준에 맞춰 잇습니다.
function joined(line,k=0.4){
  const size=median(line.filter(w=>/[가-힣0-9]/.test(w.t)).map(w=>w.h))||median(line.map(w=>w.h))||20;
  let out='',end=0;
  // 가상 표 세 가지 크기에서 잰 값: 0.4배로 나눌 때 띄어쓰기가 가장 덜 틀렸다(0.56배는 띄어 쓴 곳을 자주 붙였다).
  for(const word of line){out+=(out&&word.x-end>size*k?' ':'')+word.t;end=word.x+word.w}
  return out;
}
// 선으로 그린 표에서 칸의 자리를 구합니다. 사이에 선이 그어지지 않은 칸은 합쳐진 한 칸으로 봅니다.
// 돌려주는 값: 줄 수 R, 칸 수 C, 칸 목록(top~bottom 줄, left~right 칸, 그림에서의 자리 x·y·w·h). 표가 아니면 null.
function boxes(lines){
  if(!lines||lines.h.length<2||lines.v.length<1)return null;
  const edges=(own,other)=>{
    // 바깥 테두리가 없는 표는 반대쪽 선의 양 끝을 가장자리로 삼습니다.
    const ends=other.flatMap(l=>l.spans.length?[l.spans[0][0],l.spans[l.spans.length-1][1]]:[]);
    const list=own.map(l=>({at:l.at,spans:l.spans}));
    if(ends.length)for(const at of [Math.min(...ends),Math.max(...ends)])if(!list.some(l=>Math.abs(l.at-at)<=10))list.push({at,spans:null});
    return list.sort((a,b)=>a.at-b.at);
  };
  const ys=edges(lines.h,lines.v),xs=edges(lines.v,lines.h);
  const R=ys.length-1,C=xs.length-1;
  if(R<1||C<1||R*C>3000)return null;
  // 이 선이 a~b 구간에 실제로 그어져 있는지. 가장자리로 삼은 선은 그어진 것으로 봅니다.
  const drawn=(line,a,b)=>!line.spans||line.spans.reduce((n,[p,q])=>n+Math.max(0,Math.min(q,b)-Math.max(p,a)),0)>=(b-a)*0.6;
  const root=Array.from({length:R*C},(_,i)=>i);
  const find=i=>{while(root[i]!==i)i=root[i]=root[root[i]];return i};
  for(let r=0;r<R;r++)for(let c=0;c<C;c++){
    if(r+1<R&&!drawn(ys[r+1],xs[c].at,xs[c+1].at))root[find((r+1)*C+c)]=find(r*C+c);
    if(c+1<C&&!drawn(xs[c+1],ys[r].at,ys[r+1].at))root[find(r*C+c+1)]=find(r*C+c);
  }
  const group=new Map();
  for(let r=0;r<R;r++)for(let c=0;c<C;c++){
    const key=find(r*C+c),g=group.get(key);
    if(!g)group.set(key,{top:r,left:c,bottom:r,right:c});
    else{g.top=Math.min(g.top,r);g.left=Math.min(g.left,c);g.bottom=Math.max(g.bottom,r);g.right=Math.max(g.right,c)}
  }
  const list=[...group.values()].map(g=>({...g,x:xs[g.left].at,y:ys[g.top].at,w:xs[g.right+1].at-xs[g.left].at,h:ys[g.bottom+1].at-ys[g.top].at}))
    .filter(g=>g.w>=12&&g.h>=12);
  return {R,C,list,top:ys[0].at,bottom:ys[R].at,left:xs[0].at,right:xs[C].at};
}
// 한 칸 안에서 글이 놓인 줄을 찾습니다(자리는 그림 기준). 읽기 엔진은 좁은 칸에서 한 글자만 남은 줄을 자음·모음으로
// 쪼개 읽고 빈칸을 헛글자로 읽으므로, 줄을 여기서 나눠 한 줄씩 넘깁니다. 한 글자 안의 틈(받침 위, 모음 아래)은
// 줄 사이보다 훨씬 좁아서 글자 크기의 0.3배보다 가까운 띠는 한 줄로 묶습니다. 글이 없으면 빈 목록입니다.
function bands(image,width,box,size,ink=160){
  const rows=[];
  for(let y=box.y;y<box.y+box.h;y++){
    let a=-1,b=-1,n=0;
    for(let x=box.x;x<box.x+box.w;x++)if(image[y*width+x]<ink){if(a<0)a=x;b=x;n++}
    rows.push(n?{a,b,n}:null);
  }
  const raw=[];
  for(let i=0,cur=null;i<=rows.length;i++){
    const r=rows[i];
    if(r){if(!cur){cur={y:box.y+i,h:0,a:r.a,b:r.b,n:0};raw.push(cur)}cur.h=box.y+i-cur.y+1;cur.a=Math.min(cur.a,r.a);cur.b=Math.max(cur.b,r.b);cur.n+=r.n}
    else cur=null;
  }
  // 선을 지우고 남은 가느다란 자국과 점은 글자가 아닙니다.
  const unit=size||Math.max(0,...raw.map(r=>r.h))||12;
  const real=raw.filter(r=>r.h>=Math.max(3,unit*0.2)||r.n>=unit*2&&r.b-r.a<unit*3);
  const out=[];
  for(const r of real){
    const prev=out[out.length-1];
    if(prev&&r.y-(prev.y+prev.h)<unit*0.3){prev.h=r.y+r.h-prev.y;prev.a=Math.min(prev.a,r.a);prev.b=Math.max(prev.b,r.b);prev.n+=r.n}
    else out.push({...r});
  }
  return out.filter(r=>r.h>=unit*0.45&&r.n>=unit).map(r=>({x:r.a,y:r.y,w:r.b-r.a+1,h:r.h}));
}
// 온 그림을 읽은 낱말 위치표에서 글자 크기(낱말 높이의 가운데 값)를 구합니다.
function textSize(tsv){
  const all=words(tsv).flat().filter(w=>w.c>=50&&/[가-힣]/.test(w.t));
  return median(all.map(w=>w.h));
}
// 한 칸의 글이 한글 낱글자만 띄엄띄엄 놓인 꼴이면(‘과 학 실’) 한 낱말을 글자마다 띄어 읽은 것이다. 붙인다.
// 글꼴에 따라(특히 Windows의 맑은 고딕) 글자 사이가 띄어쓰기만큼 벌어져 읽힌다.
const tight=t=>/^[가-힣](?: [가-힣]){1,5}$/.test(t)?t.replace(/ /g,''):t;
// 한 칸을 읽은 낱말 위치표를 글로 바꿉니다. 줄은 띄어쓰기로 잇고, 선의 끄트머리가 글자로 읽힌 것은 덜어 냅니다.
function cellText(tsv){
  const lines=words(tsv).sort((a,b)=>a[0].y-b[0].y);
  const all=lines.flat();
  const t=tight(lines.map(joined).join(' ').replace(/^[\s_|「」ㅣ\-=~.,'`:;]+(?=\S)|(?<=\S)[\s_|「」ㅣ=~'`]+$/g,'').replace(/\s{2,}/g,' '));
  return {t:/[가-힣A-Za-z0-9]/.test(t)?t.replace(/([가-힣]),(?=[가-힣])/g,'$1, '):'',c:all.length?all.reduce((n,w)=>n+w.c,0)/all.length:0,h:median(all.map(w=>w.h))};
}
// 칸마다 읽은 글로 '줄마다 칸 수가 같은 표'를 만듭니다. 합쳐진 칸은 걸친 줄마다 같은 값을 넣습니다.
// 표 밖의 글(제목, 아래 설명)은 한 칸짜리 줄로 둡니다. 선이 없는 캡처는 낱말 간격으로 칸을 나눕니다.
function grid(kor,layout,read){
  const loose=()=>rows(kor).map(row=>row.map(c=>tight(c.t)));
  if(!layout||!read||read.length!==layout.list.length)return loose();
  const table=Array.from({length:layout.R},()=>Array(layout.C).fill(''));
  layout.list.forEach((box,i)=>{for(let r=box.top;r<=box.bottom;r++)table[r][box.left]=read[i]||''});
  const usedCols=[...Array(layout.C).keys()].filter(c=>table.some(row=>row[c]));
  const body=table.filter(row=>row.some(Boolean)).map(row=>usedCols.map(c=>row[c]));
  if(!body.length)return loose();
  const before=[],after=[];
  for(const line of words(kor)){
    const out=line.filter(w=>w.y+w.h/2<layout.top||w.y+w.h/2>layout.bottom||w.x+w.w/2<layout.left||w.x+w.w/2>layout.right);
    if(out.length&&/[가-힣A-Za-z0-9]/.test(joined(out)))(out[0].y<layout.top?before:after).push([joined(out)]);
  }
  return [...before,...body,...after];
}
// 온 그림을 읽은 낱말 위치표를 줄글로 바꿉니다. 읽기 엔진은 한글 글자 사이를 자주 띄우므로(‘교 육 과정’) 낱말 사이 틈으로 띄어쓰기를 다시 정합니다.
// 온 그림을 한 번에 읽을 때는 낱말 틀이 칸을 따로 읽을 때보다 넉넉하게 잡혀 틈이 좁게 나온다. 가상 쪽지에서 잰 값은 0.3배.
const PROSE=0.3;
const prose=tsv=>words(tsv).map(l=>joined(l,PROSE)).filter(Boolean).join('\n');
prose.line=l=>joined(l,PROSE);
module.exports={flatten,derule,rules,rows,text,boxes,cellText,grid,bands,textSize,words,prose};
