'use strict';
// 별도 스레드에서 메모리로만 읽습니다. 경로·URL·원본 파일은 받지 않습니다.
const {workerData,parentPort}=require('node:worker_threads');
const {readFileSync}=require('node:fs');
const {gunzipSync}=require('node:zlib');
const Tesseract=require('tesseract.js-core/tesseract-core-lstm.wasm.js');
async function read(){
  const {pixels,width,height,latin,table,detail}=workerData;
  const T=await Tesseract({print:()=>{},printErr:()=>{}});
  const data=readFileSync(require.resolve('@tesseract.js-data/kor/4.0.0/kor.traineddata.gz'));
  T.FS.writeFile('/kor.traineddata',gunzipSync(data));
  // 이메일 주소처럼 영문이 섞인 명단을 읽을 때와 표의 숫자를 한 번 더 읽을 때만 영문 자료를 함께 쓴다.
  if(latin||table)T.FS.writeFile('/eng.traineddata',gunzipSync(readFileSync(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'))));
  // 표가 든 캡처는 바탕을 펴고 선을 지운 뒤 읽는다.
  // 영문이 섞인 명단·계정 안내도 표로 된 캡처가 많다. 표의 선이 남아 있으면 줄 전체가 깨져 읽히므로 같이 다듬는다.
  const clean=!!table||latin;
  const {flatten,derule,rules,boxes,cellText,bands,textSize}=clean?require('./capture-table.cjs'):{};
  const flat=clean?flatten(pixels,width,height):null;
  const image=clean?derule(flat,width,height,90,table?228:246):pixels;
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
      // 엑셀 화면처럼 선이 아주 옅은 표도 있어 선은 넉넉하게(246보다 어두우면) 찾는다. 글자 획이 잘못 잡힌 것은 rules가 덜어 낸다.
      const layout=boxes(rules(flat,width,height,90,246));
      const kor=pass('kor',api=>api.GetTSVText(0));
      if(!layout)return JSON.stringify({kor,layout:null,read:null});
      // 여러 줄의 글자 띠를 옆으로 이어 붙인 한 줄짜리 그림을 만들어 읽는다. 읽은 뒤에는 온 그림으로 되돌린다.
      const strip=(api,list,unit,room)=>{
        const gap=Math.max(2,Math.round(unit*0.15)),H=Math.max(...list.map(l=>l.h))+2*room,W=list.reduce((n,l)=>n+l.w,0)+gap*(list.length-1)+2*room;
        const buf=new Uint8Array(W*H).fill(255);
        let x=room;
        for(const l of list){
          const top=Math.floor((H-l.h)/2);
          for(let y=0;y<l.h;y++)buf.set(image.subarray((l.y+y)*width+l.x,(l.y+y)*width+l.x+l.w),(top+y)*W+x);
          x+=l.w+gap;
        }
        const own=T._malloc(buf.length);
        try{
          T.HEAPU8.set(buf,own);
          api.SetImage(own,W,H,1,W);api.SetSourceResolution(240);api.SetPageSegMode(7);
          return cellText(api.GetTSVText(0));
        }finally{api.SetImage(ptr,width,height,1,width);api.SetSourceResolution(240);T._free(own)}
      };
      // 칸 안의 줄을 먼저 나눈 뒤 한 줄씩 읽는다. 좁은 칸에서 한두 글자만 남은 줄과 빈칸도 바르게 읽힌다.
      const size=textSize(kor);
      const each=(lang,only)=>pass(lang,api=>layout.list.map((b,i)=>{
        if(only&&!only(i))return null;
        const pad=Math.min(8,Math.floor(Math.min(b.w,b.h)/5));
        const inner={x:b.x+pad,y:b.y+pad,w:Math.max(1,b.w-2*pad),h:Math.max(1,b.h-2*pad)};
        const lines=bands(image,width,inner,size);
        if(!lines.length)return {t:'',c:0,h:0};
        const unit=size||lines[0].h,room=Math.max(2,Math.round(unit*0.25));
        // 한두 글자만 남은 줄은 따로 읽으면 틀리기 쉽다. 앞줄(첫 줄이면 뒷줄) 옆에 이어 붙여 한 줄로 읽는다.
        const groups=[];
        lines.forEach((l,n)=>{const short=l.w<unit*2.2,g=groups[groups.length-1];
          if(g&&(short||g.length===1&&g[0].w<unit*2.2&&g[0]===lines[0]))g.push(l);else groups.push([l])});
        const parts=groups.map(g=>{
          if(g.length>1)return strip(api,g,unit,room);
          const l=g[0],n=lines.indexOf(l);
          // 위아래 줄의 글자가 끼어들지 않게, 여백은 이웃 줄과의 틈 절반까지만 둔다.
          const up=n?Math.min(room,Math.floor((l.y-lines[n-1].y-lines[n-1].h)/2)):Math.min(room,l.y-inner.y);
          const down=n+1<lines.length?Math.min(room,Math.floor((lines[n+1].y-l.y-l.h)/2)):Math.min(room,inner.y+inner.h-l.y-l.h);
          const x0=Math.max(inner.x,l.x-room),x1=Math.min(inner.x+inner.w,l.x+l.w+room);
          // 읽는 방식을 바꾼 뒤 자리를 다시 정해야 앞서 읽은 결과가 지워진다.
          const one=(more,mode)=>{
            api.SetPageSegMode(mode);
            const X=Math.max(0,x0-more),Y=Math.max(0,l.y-up-more);
            api.SetRectangle(X,Y,Math.max(1,Math.min(width,x1+more)-X),Math.max(1,Math.min(height,l.y+l.h+down+more)-Y));
            return cellText(api.GetTSVText(0));
          };
          if(lang!=='eng')return one(0,7);
          // 영문·숫자 값은 둘레 여백에 따라 한 글자가 달리 읽히는 일이 있다(Windows 글꼴의 ‘7’과 ‘/’). 여백을 달리해 두 번 읽고,
          // 다르면 낱말 하나로 한 번 더 읽어 둘이 같은 쪽을 쓴다. 셋이 다 다르면 가장 또렷한 쪽을 쓴다.
          const a=one(0,7),b=one(3,7);
          if(a.t===b.t)return a;
          const c=one(0,8);
          return c.t===b.t?b:c.t===a.t?a:[a,b,c].sort((p,q)=>q.c-p.c)[0];
        }).filter(p=>p.t);
        if(!parts.length)return {t:'',c:0,h:0};
        return {t:parts.map(p=>p.t).join(' '),c:parts.reduce((n,p)=>n+p.c,0)/parts.length,h:parts[0].h};
      }));
      const k=each('kor');
      // 한글만 또렷하게 읽힌 칸은 그대로 쓴다. 영문·숫자가 섞였거나 흐릿한 칸(아이디, 전화번호)은
      // 영문 자료로 한 번 더 읽어 더 확실한 쪽을 쓴다.
      const plain=c=>c.c>=85&&/^[가-힣\s,.·()\-~]*$/.test(c.t);
      const e=each('eng',i=>!plain(k[i]));
      const read=k.map((c,i)=>{
        const o=e[i];
        // ‘ID’, ‘PW’ 같은 두 글자 영문 머리말은 한글 자료가 숫자로 잘못 읽는다. 한글이 하나도 없이 읽혔을 때만 영문 쪽을 쓴다.
        const short=o&&/^[A-Za-z]{2}$/.test(o.t)&&o.c>=60&&!/[가-힣]/.test(c.t);
        // 한글 자료가 영문·숫자 값을 한글 한 자와 기호가 섞인 글로 읽은 칸(‘인0311[/ /88’)은, 영문 자료가 한 낱말로 깔끔하게 읽었으면 그쪽을 쓴다.
        const han=(c.t.match(/[가-힣]/g)||[]).length,len=c.t.replace(/\s/g,'').length;
        const broken=o&&han>0&&han*4<=len&&/^[A-Za-z0-9._@\-]{4,}$/.test(o.t);
        return o&&/^[\x20-\x7e]+$/.test(o.t)&&(short||broken||/[A-Za-z0-9]{3}|^\d+$/.test(o.t)&&(!/[가-힣]/.test(c.t)||o.c>c.c+5))?o.t:c.t;
      });
      return JSON.stringify({kor,layout,read});
    }
    if(table)return JSON.stringify({kor:pass('kor',api=>api.GetTSVText(0)),eng:pass('eng',api=>api.GetTSVText(0))});
    const {words,prose}=require('./capture-table.cjs');
    // 띄어쓰기를 정한다. 읽기 엔진이 돌려주는 낱말 틀은 글꼴에 따라 좁거나 넓게 잡혀서(Windows의 맑은 고딕에서는 글자 사이가 낱말 사이만큼 벌어져 보인다)
    // 틀 사이의 틈만으로는 ‘선 생 님 들’처럼 틀린다. 그림에서 글자가 없는 세로 틈을 직접 재어, 넓은 틈이 있는 곳만 띄운다.
    // 글자 사이 틈과 낱말 사이 틈은 글꼴마다 다르지만 한 그림 안에서는 두 무리로 갈린다. 모든 줄의 틈을 글자 크기에 견준 값으로 모아 그 경계를 찾는다.
    // 그림으로 가릴 수 없는 줄(바탕과 글자의 밝기 차가 작거나 빈 틈이 없는 줄)은 예전처럼 틀 사이 틈으로 정한다.
    const spaced=all=>{
      const med=list=>{const a=[...list].sort((p,q)=>p-q);return a[a.length>>1]||0};
      const seen=all.map(line=>{
        if(line.length<2)return null;
        const H=med(line.map(w=>w.h)),Y=med(line.map(w=>w.y));
        if(H<8)return null;
        const left=Math.max(0,Math.min(...line.map(w=>w.x))-1),right=Math.min(width,Math.max(...line.map(w=>w.x+w.w))+1);
        let y0=Math.max(0,Y-2),y1=Math.min(height,Y+H+2);
        if(right-left<H||y1-y0<8)return null;
        const hist=new Uint32Array(256);let lo=255,hi=0;
        for(let y=y0;y<y1;y++)for(let x=left;x<right;x++){const v=image[y*width+x];hist[v]++;if(v<lo)lo=v;if(v>hi)hi=v}
        if(hi-lo<70)return null;
        let bg=0;for(let v=1;v<256;v++)if(hist[v]>hist[bg])bg=v;
        const far=(hi-lo)*0.35,ink=(x,y)=>Math.abs(image[y*width+x]-bg)>far;
        // 낱말 틀의 높이는 믿기 어렵다. 줄 가운데에서 위아래로 글자가 이어진 데까지를 이 줄의 글자 높이로 본다(이웃 줄이 섞이지 않게).
        const row=y=>{for(let x=left;x<right;x++)if(ink(x,y))return true;return false};
        const mid=Math.min(height-1,Math.max(0,Math.round(Y+H/2)));
        if(row(mid)){let a=mid,b=mid;while(a>y0&&row(a-1))a--;while(b+1<y1&&row(b+1))b++;y0=a;y1=b+1}
        const em=y1-y0;
        if(em<8)return null;
        const runs=[];let open=-1,any=false;
        for(let x=left;x<=right;x++){
          let dark=false;
          if(x<right)for(let y=y0;y<y1;y++)if(ink(x,y)){dark=true;break}
          if(dark){if(open>=0&&any)runs.push({a:open,b:x});open=-1;any=true}else if(open<0)open=x;
        }
        return runs.length?{em,runs,right}:null;
      });
      // 글자 크기에 견준 틈(0.75배 미만)을 모두 모아, 가장 크게 벌어진 곳을 글자 사이와 낱말 사이의 경계로 삼는다.
      const pool=seen.flatMap(s=>s?s.runs.map(r=>(r.b-r.a)/s.em):[]).filter(v=>v<0.75).sort((p,q)=>p-q);
      let R=0.38,jump=0.08;
      for(let i=1;i<pool.length;i++){const d=pool[i]-pool[i-1];if(d>jump&&pool[i-1]>=0.1&&pool[i-1]<=0.45&&pool[i]>=0.25){jump=d;R=(pool[i]+pool[i-1])/2}}
      return all.map((line,n)=>{
        const s=seen[n];
        if(!s)return prose.line(line);
        const T=R*s.em,before=new Set(),inside=new Map();
        for(const r of s.runs){
          if(r.b-r.a<T)continue;
          let k=0,d=Infinity;
          for(let i=1;i<line.length;i++){const off=Math.abs(line[i].x-r.b);if(off<d){d=off;k=i}}
          if(d<=s.em*0.9){before.add(k);continue}
          // 읽기 엔진이 두 낱말을 한 낱말로 붙여 돌려준 곳: 틈의 자리를 글자 너비(한글 1, 그 밖 0.55)로 어림해 그 낱말 안에서 띄운다.
          let j=0;for(let i=0;i<line.length;i++)if(line[i].x<=r.a)j=i;
          const t=[...line[j].t],end=j+1<line.length?line[j+1].x:s.right;
          if(t.length<2||end<=line[j].x)continue;
          const wide=t.map(ch=>/[가-힣]/.test(ch)?1:0.55),sum=wide.reduce((a,v)=>a+v,0),at=((r.a+r.b)/2-line[j].x)/(end-line[j].x)*sum;
          let cut=1,miss=Infinity,run=0;
          for(let i=0;i<t.length-1;i++){run+=wide[i];if(Math.abs(run-at)<miss){miss=Math.abs(run-at);cut=i+1}}
          inside.set(j,[...(inside.get(j)||[]),cut]);
        }
        return line.map((w,i)=>{
          let t=w.t;
          if(inside.has(i)){const cuts=new Set(inside.get(i));t=[...t].map((ch,k)=>(cuts.has(k)?' ':'')+ch).join('')}
          return (i&&before.has(i)?' ':'')+t;
        }).join('');
      });
    };
    if(!latin&&detail){
      // 쪽지를 읽을 때는 글과 함께 줄의 자리, 얼마나 또렷이 읽혔는지도 돌려준다. 손글씨인지 가리고 숫자를 맞춰 보는 데 쓴다.
      const read=words(pass('kor',api=>api.GetTSVText(0))),texts=spaced(read);
      const lines=read.map((l,n)=>{
        const x=Math.min(...l.map(w=>w.x)),y=Math.min(...l.map(w=>w.y));
        return {t:texts[n],x,y,w:Math.max(...l.map(w=>w.x+w.w))-x,h:Math.max(...l.map(w=>w.y+w.h))-y,c:l.reduce((n,w)=>n+w.c*w.t.length,0),n:l.reduce((n,w)=>n+w.t.length,0)};
      }).filter(l=>l.t);
      const n=lines.reduce((k,l)=>k+l.n,0);
      return JSON.stringify({text:lines.map(l=>l.t).join('\n').slice(0,12000),sure:n?Math.round(lines.reduce((k,l)=>k+l.c,0)/n):0,lines:lines.slice(0,400).map(({t,x,y,w,h})=>({t,x,y,w,h}))});
    }
    if(!latin)return spaced(words(pass('kor',api=>api.GetTSVText(0)))).filter(Boolean).join('\n').slice(0,12000);
    // 영문이 섞인 글(이메일 주소, 아이디·비밀번호)은 두 자료를 함께 써서 읽는다. 영문·숫자 사이에 다른 글자가 끼어 읽힌 낱말은
    // 영문 자료만으로 그 자리를 다시 읽어, 깨끗하게 읽히면 바꾼다.
    const tsv=pass('kor+eng',api=>api.GetTSVText(0)),swap=new Map();
    const odd=words(tsv).flat().filter(w=>/[A-Za-z0-9]{2}/.test(w.t)&&/[^\x20-\x7e가-힣]/.test(w.t)&&!/[가-힣]/.test(w.t)).slice(0,40);
    if(odd.length)pass('eng',api=>{
      api.SetPageSegMode(8);
      for(const w of odd){
        const m=Math.max(2,Math.round(w.h*0.2));
        api.SetRectangle(Math.max(0,w.x-m),Math.max(0,w.y-m),Math.min(width-Math.max(0,w.x-m),w.w+2*m),Math.min(height-Math.max(0,w.y-m),w.h+2*m));
        const t=(api.GetUTF8Text()||'').trim();
        if(/^[\x21-\x7e]{3,}$/.test(t)&&Math.abs(t.length-w.t.length)<=2)swap.set(w,t);
      }
    });
    // words()는 부를 때마다 새 낱말을 만들므로, 자리로 짝을 맞춰 바꾼다.
    const at=new Map([...swap].map(([w,t])=>[w.x+','+w.y,t]));
    let lines=words(tsv).map(line=>line.map(w=>at.has(w.x+','+w.y)?{...w,t:at.get(w.x+','+w.y)}:w));
    // 굵은 한글 한 줄이 위(초성·중성)와 아래(받침) 두 줄로 갈려 읽히는 일이 있다(‘방송실’ → ‘바 소 식’ / ‘ooca2’).
    // 높이가 보통 줄보다 낮은 두 줄이 위아래로 맞붙어 있고 합친 높이가 한 줄쯤이면, 그 자리를 한 줄로 다시 읽어 바꾼다.
    const box=line=>{const x=Math.min(...line.map(w=>w.x)),y=Math.min(...line.map(w=>w.y));return {x,y,r:Math.max(...line.map(w=>w.x+w.w)),b:Math.max(...line.map(w=>w.y+w.h))}};
    const B=lines.map(box),hs=B.map(b=>b.b-b.y).sort((p,q)=>p-q),H=hs[hs.length>>1]||0,split=[];
    for(let i=0;i+1<B.length&&split.length<12;i++){
      const a=B[i],b=B[i+1];
      if(H&&a.b-a.y<H*0.8&&b.b-b.y<H*0.8&&b.b-a.y<=H*1.4&&b.y-a.b<H*0.3&&Math.min(a.r,b.r)>Math.max(a.x,b.x))split.push(i++);
    }
    if(split.length)pass('kor+eng',api=>{
      api.SetPageSegMode(7);
      for(const i of split){
        const a=B[i],b=B[i+1],m=Math.max(2,Math.round(H*0.2)),X=Math.max(0,Math.min(a.x,b.x)-m),Y=Math.max(0,a.y-m);
        api.SetRectangle(X,Y,Math.min(width,Math.max(a.r,b.r)+m)-X,Math.min(height,b.b+m)-Y);
        const again=words(api.GetTSVText(0)).flat().sort((p,q)=>p.x-q.x);
        if(again.length&&/[가-힣A-Za-z0-9]/.test(again.map(w=>w.t).join(''))){lines[i]=again;lines[i+1]=null}
      }
    });
    lines=lines.filter(Boolean);
    return spaced(lines).filter(Boolean).join('\n').slice(0,12000);
  }finally{T._free(ptr)}
}
read().then(text=>parentPort.postMessage(text)).catch(()=>parentPort.postMessage(''));
