'use strict';
// 내 자료(내 할 일·내 일정·메모·반복 업무)를 여러 PC에서 맞추는 규칙. 통신도 저장도 하지 않는 계산만 둔다.
// 칸마다 ‘언제 어느 PC가 고쳤는지’(도장)와 항목마다 ‘어느 PC의 것을 언제까지 보았는지’(v)를 적는다.
// 상대가 내 도장을 이미 보고 고쳤으면 상대 것이 맞고, 서로 못 본 채 같은 칸을 고쳤을 때만 부딪힌 것으로 보아 나중 것을 남기고 알린다.
// 저장 요청이 얼마나 늦게 도착했는지와 상관없이, 어느 PC가 어떤 순서로 읽어도 같은 결과가 나온다.
// 지운 항목은 '지웠다'는 표시와 도장만 남겨, 다른 PC의 옛 사본 때문에 되살아나지 않게 한다.
const {createHash,randomBytes}=require('node:crypto');
const VERSION=2,KEEP_GONE=180*86400000,MAX_ITEM=60000,MAX_ITEMS=6000;
// 지웠다는 표시(도장까지 적은 것)는 오래돼도 가장 나중 것부터 이만큼 남긴다.
// 그보다 오래된 표시도 그냥 버리지 않는다. 버리면 오래 꺼 둔 PC의 사본이 새로 적은 일처럼 되살아난다. 번호만 짧게 줄여 gone에 이어 적는다.
const MAX_GONE=2000;
// 짧게 줄인 번호(여덟 글자)를 이만큼까지 적는다. 480KB로, 한 해에 3,000개씩 지워도 스무 해치다.
const TAG=8,MAX_TAGS=60000,KEEP_TAGS=64*1024;
// 파일 하나에서 읽는 줄 수. 쓰고 있는 항목(MAX_ITEMS)과 최근에 지운 표시를 모두 읽을 만큼 넉넉해야, 뒤쪽 줄이 말없이 빠지지 않는다.
const MAX_ROWS=40000;
// e 내 일정·할 일, m 메모, r 반복 업무, d 반복 업무 완료, s 쓴 돈, b 직접 넣은 예산, u 하나뿐인 묶음(바로가기·화면 배치·숨긴 예산).
const KEY=/^[emrdsbu]:[^\s\u0000-\u001f]{1,160}$/;
const WHO=/^[A-Za-z0-9?]{1,16}$/;
// OLD: 칸별 도장이 없던 0.1.112까지의 판이 쓴 내용. HAND: 새 형식 파일 안에 도장 없이 들어 있는 줄.
const OLD='0',HAND='?',NONE='-';
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const time=t=>Number.isSafeInteger(t)&&t>0;
function stable(v){
  if(Array.isArray(v))return '['+v.map(x=>stable(x===undefined?null:x)).join(',')+']';
  if(plain(v))return '{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
  return JSON.stringify(v===undefined?null:v);
}
const digest=d=>createHash('sha256').update(stable(d)).digest('hex').slice(0,20);
// 번호만 다른 같은 항목을 알아보는 값. 두 PC에 같은 글을 따로 적어 둔 경우에만 쓴다.
const body=d=>{const {id,...rest}=d;return digest(rest)};
const tagOf=k=>createHash('sha256').update(k).digest('base64url').slice(0,TAG);
// 파일에 적힌 짧은 번호들. bad: 적혀 있는데 모양이 깨졌거나 적을 때의 확인값(goneSum)과 다르다. 읽을 수 있는 번호는 그대로 쓰되,
// ‘지운 것이 없다’와는 다르므로 다 읽지 못했다고 알린다. lost: 전에 깨져 되찾지 못한 번호가 있다고 적혀 있다.
const sumOf=s=>tagOf('gone:'+s);
function tagsRead(doc){
  const has=plain(doc)&&(doc.gone!==undefined||doc.goneSum!==undefined),s=has&&typeof doc.gone==='string'?doc.gone:'';
  const all=s.length<=TAG*MAX_TAGS*2?s.match(/[^]{8}/g)||[]:[],tags=all.filter(x=>/^[A-Za-z0-9_-]{8}$/.test(x));
  const bad=has&&(typeof doc.gone!=='string'||tags.length*TAG!==s.length||doc.goneSum!==undefined&&doc.goneSum!==sumOf(s));
  return {tags,bad,lost:bad||plain(doc)&&doc.lost===1};
}
const tagsIn=doc=>tagsRead(doc).tags;
// 글이 있는 파일인데 다 읽지 못했는가. rows는 remote()가 돌려준 줄이다. torn: 지금 상해 있다, lost: 오래전에 지운 번호를 잃었다.
function damage(text,doc,rows){
  if(!String(text||'').trim())return {torn:false,lost:false};
  if(!rows||rows==='newer')return {torn:true,lost:true};
  const {bad,lost}=tagsRead(doc);
  return {torn:bad||Object.keys(rows).length!==Object.keys(doc.items).length,lost};
}
const newPc=()=>{let s='';while(s.length<10)s+=randomBytes(12).toString('base64').replace(/[^A-Za-z0-9]/g,'');return s.slice(0,10)};

// ---- 칸 ----
// 칸으로 나누어 견주는 항목. 나머지(반복 업무 완료, 하나뿐인 묶음)는 통째로 한 칸('*')으로 본다.
const MIX=/^[emrsb]:/;
const cell=(name,v)=>createHash('sha256').update(name+':'+stable(v)).digest('base64').slice(0,4);
const value=(k,d,f)=>d?f==='*'?MIX.test(k)?undefined:d:d[f]:undefined;
const names=(k,d)=>MIX.test(k)?Object.keys(d).filter(f=>f!=='id'&&d[f]!==undefined):['*'];
// 칸마다 짧은 값을 적어 둔 것. 다음에 맞출 때 이 PC에서 어느 칸을 고쳤는지 가린다.
const cells=(k,d)=>{const out={};for(const f of names(k,d))out[f]=cell(f,value(k,d,f));return out};
const cellOf=(k,d,f)=>{const v=value(k,d,f);return v===undefined?NONE:cell(f,v)};

// ---- 도장 ----
// 줄 하나: t 마지막 시각, h 내용 값, g 지움, n 처음 도장 [시각, PC], c 그 뒤로 고친 칸의 도장 {칸:[시각, PC, 예전 판의 칸 값]}, v 본 것 {PC:시각},
// x 지웠다가 되살아난 줄에서 ‘지운 PC가 어디까지 보고 지웠는지’ {PC:시각}. 지운 줄은 본 것(v)이 곧 x다.
const clock=(row,f)=>row.c?.[f]||row.n;
const seen=(v,c)=>(v?.[c[1]]||0)>=c[0];
const covers=(a,b)=>Object.keys(b).every(w=>(a[w]||0)>=b[w]);
const union=(a,b)=>{const out={...a};for(const w of Object.keys(b||{}))if(!(out[w]>=b[w]))out[w]=b[w];return out};
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const after=(a,b)=>a[0]!==b[0]?a[0]>b[0]:a[1]>b[1];
const clocks=row=>[row.n,...Object.values(row.c||{})];
const stampOK=c=>Array.isArray(c)&&time(c[0])&&typeof c[1]==='string'&&WHO.test(c[1]);
const cellOK=x=>typeof x==='string'&&/^(?:[A-Za-z0-9+/]{4}|-)$/.test(x);
// 드라이브 파일과 장부에서 읽은 도장이 쓸 수 있는 모양일 때만 쓴다.
function marks(p){
  if(!stampOK(p.n)||!plain(p.v))return null;
  const v={},c={},x={};let n=0;
  for(const w of Object.keys(p.v)){if(!WHO.test(w)||!time(p.v[w])||++n>200)return null;v[w]=p.v[w]}
  for(const w of Object.keys(plain(p.x)?p.x:{})){if(!WHO.test(w)||!time(p.x[w])||++n>400)return null;x[w]=p.x[w]}
  for(const f of Object.keys(plain(p.c)?p.c:{})){
    const at=p.c[f];
    if(!stampOK(at)||f==='__proto__'||++n>2000)return null;
    c[f]=cellOK(at[2])?[at[0],at[1],at[2]]:[at[0],at[1]];
  }
  const row={n:[p.n[0],p.n[1]],c,v:union(v,x),...(Object.keys(x).length?{x}:{})};
  for(const at of clocks(row))if(!seen(row.v,at))row.v[at[1]]=at[0];
  return row;
}
const bare=(t,who)=>({n:[t,who],c:{},v:{[who]:t}});
const lastOf=row=>Math.max(row.t||0,...clocks(row).map(c=>c[0]));

// ---- 장부와 파일 읽기 ----
function ledger(raw){
  const out=Object.create(null);
  if(!plain(raw))return out;
  const snap=p=>{
    if(!plain(p)||!time(p.t))return null;
    const m=marks(p),more={t:p.t,...(p.u?{u:1}:{}),...(p.q?{q:1}:{}),...(time(p.m)?{m:p.m}:{}),...(m||{})};
    if(typeof p.b==='string'&&/^(?:[A-Za-z0-9+/]{4}){0,300}$/.test(p.b))more.b=p.b;
    else if(plain(p.b)&&Object.keys(p.b).every(f=>f!=='__proto__'&&cellOK(p.b[f])))more.b=p.b;
    if(p.g)return {...more,g:1};
    return typeof p.h==='string'&&/^[0-9a-f]{20}$/.test(p.h)?{...more,h:p.h}:null;
  };
  for(const k of Object.keys(raw)){
    if(!KEY.test(k))continue;
    const row=snap(raw[k]);if(!row)continue;
    const was=snap(raw[k].was);if(was)row.was=was;
    out[k]=row;
  }
  return out;
}
// 이 PC를 가리키는 짧은 글자. 본체가 주지 않으면 장부에 적어 둔 것을 쓰고, 없으면 새로 만든다.
const pcOf=(raw,given)=>[given,plain(raw)&&plain(raw['#'])&&raw['#'].w].find(w=>typeof w==='string'&&WHO.test(w)&&w!==OLD&&w!==HAND)||newPc();
// 드라이브 파일에서 쓸 수 있는 줄만 고른다. 형식이 다르면 null, 더 새 판이 쓴 파일이면 'newer'.
function remote(doc){
  if(!plain(doc)||doc.app!=='work-dashboard'||doc.kind!=='own'||!Number.isInteger(doc.v)||!plain(doc.items))return null;
  if(doc.v>VERSION)return 'newer';
  const out=Object.create(null),old=doc.v<2;
  for(const k of Object.keys(doc.items).slice(0,MAX_ROWS)){
    const p=doc.items[k];
    if(!KEY.test(k)||!plain(p)||!time(p.t)||p.d!==null&&!plain(p.d))continue;
    const m=old?null:marks(p),row={t:p.t,...(m||bare(p.t,old?OLD:HAND)),...(old?{z:1}:m?{}:{y:1})};
    out[k]=p.d===null?{...row,g:1}:{...row,h:digest(p.d),d:p.d};
  }
  return out;
}
const pack=row=>({t:row.t,d:row.g?null:row.d,n:row.n,...(Object.keys(row.c||{}).length?{c:row.c}:{}),v:row.v,...(row.x&&!row.g?{x:row.x}:{})});
// 드라이브에 있는 것과 내용·도장이 같은지. 다르면 이 PC가 알아낸 것을 올려야 다른 PC도 같은 내용이 된다.
const sameRow=(a,b)=>{const one=row=>{const {t,...rest}=pack(row);return stable(rest)};return one(a)===one(b)};

// ---- 이 PC에서 바뀐 것 ----
// 지금 이 PC에 있는 항목을 장부와 견줘, 새로 생기거나 바뀐 칸에는 지금 도장을, 사라진 것에는 '지웠다'를 적는다.
// 시계가 느린 PC에서 고쳐도 방금 본 내용보다 뒤가 되도록 앞 시각보다 1은 크게 적는다.
// fresh: 사라진 것을 지운 것으로 보지 않는다(백업을 되살렸거나, 사라진 것을 다시 받아 오기로 했을 때).
function stamp(raw,items,now,fresh=false,pc){
  const old=ledger(raw),led=Object.create(null),data=Object.create(null),me=pcOf(raw,pc);
  let gone=0,alive=0,skipped=0,count=0;
  for(const k of Object.keys(old))if(!old[k].g)alive++;
  const next=p=>Math.max(now,(p?.t||0)+1,(p?.m||0)+1);
  // 마지막으로 맞춘 때의 모습. 맞추기 전에 여러 번 고쳐도 처음 것을 지킨다.
  const was=p=>{if(p.was)return p.was;const {u,m,was:_,...rest}=p;return rest};
  for(const k of Object.keys(plain(items)?items:{})){
    const d=items[k];
    if(!KEY.test(k)||!plain(d))continue;
    // 너무 큰 항목과 한도를 넘는 항목은 이 PC에만 둔다. 드라이브에 이미 있던 내용은 건드리지 않는다.
    if(++count>MAX_ITEMS||stable(d).length>MAX_ITEM){skipped++;if(old[k])led[k]={...old[k],f:1};else led[k]={t:0,f:1};continue}
    const h=digest(d),p=old[k],u=p?.u?{u:1}:{};
    data[k]=d;
    // 물어보는 중이던 것 가운데 한 번도 맞춘 적이 없는 것은 그대로 처음 넣는 것으로 본다.
    if(p?.q&&!p.u&&!p.g&&p.h===h&&p.v){led[k]={...p,b:cells(k,d),first:1};continue}
    if(p&&!p.g&&p.h===h){led[k]=!p.v&&p.was?{...p,ask:1}:p.v&&plain(p.b)?p:p.v?{...p,b:cells(k,d)}:{...p,...bare(p.t,OLD),b:cells(k,d)};continue}
    const t=next(p),b=cells(k,d);
    if(!p){led[k]={t,h,...bare(t,me),b,first:1};continue}
    const before={...u,was:was(p)};
    // 지웠다가 다시 넣은 것은 모든 칸을 새로 적은 것이다.
    if(p.g){const x=p.v||{[OLD]:p.t};led[k]={t,h,n:[t,me],c:{},v:{...x,[me]:t},x,b,...before};continue}
    // 칸별 기록이 없는 장부(예전 판)는 드라이브의 내용과 견줘 본 뒤에 어느 칸을 고쳤는지 정한다.
    if(!p.v||!plain(p.b)){led[k]={t,h,b,ask:1,...before};continue}
    const c={...p.c};
    for(const f of new Set([...Object.keys(p.b),...Object.keys(b)]))if(p.b[f]!==b[f])c[f]=touch(p,f,t,me,p.b[f]||NONE);
    led[k]={t,h,n:p.n,c,v:{...p.v,[me]:t},...(p.x?{x:p.x}:{}),b,...before};
  }
  for(const k of Object.keys(old)){
    if(led[k])continue;
    const p=old[k];
    if(p.g)led[k]=p.v?p:{...p,...bare(p.t,OLD)};
    else if(!fresh){const t=next(p);led[k]={t,g:1,...(p.u?{u:1}:{}),n:[t,me],c:{},v:{...(p.v||{[OLD]:p.t}),[me]:t},was:was(p)};gone++}
  }
  // 장부에 이 PC의 글자를 남긴다. 세는 데에는 들어가지 않게 숨겨 둔다.
  Object.defineProperty(led,'#',{value:{w:me},enumerable:true});
  return {led,data,gone,alive,skipped,pc:me};
}
// 예전 판이 쓴 칸을 처음 고칠 때는 그 칸의 예전 값을 함께 적어 둔다. 예전 판의 파일을 다시 읽어도 ‘고치지 않은 칸’임을 알 수 있다.
function touch(row,f,t,me,was){
  const c=clock(row,f),keep=c[1]===OLD?was:c[2];
  return keep===undefined?[t,me]:[t,me,keep];
}
// 예전 장부로는 어느 칸을 고쳤는지 모르는 항목. 지난번에 맞춘 내용(내용 값 h가 같은 것)을 드라이브에서 찾거나, 두 내용을 섞어 맞춰 본다.
function settle(k,row,d,docs,me){
  const old=row.was,rows=docs.map(x=>x[k]).filter(x=>x&&!x.g);
  const base0=old.v?{n:old.n,c:old.c,v:old.v,x:old.x}:bare(old.t,OLD),t=row.t;
  const done=changed=>{
    const c={...base0.c};
    for(const [f,lc] of changed)c[f]=touch(base0,f,t,me,lc);
    const {ask,...rest}=row;return {...rest,n:base0.n,c,v:{...base0.v,[me]:t},...(base0.x?{x:base0.x}:{})};
  };
  const differ=(a,b)=>[...new Set([...names(k,a),...names(k,b)])].filter(f=>cellOf(k,a,f)!==cellOf(k,b,f));
  let base=rows.find(x=>x.h===old.h)?.d;
  if(!base&&MIX.test(k))for(const x of rows){
    const part=differ(d,x.d);if(part.length>12)continue;
    for(let mask=1;mask<1<<part.length&&!base;mask++){
      const mixed={...d};
      part.forEach((f,i)=>{if(mask>>i&1){if(x.d[f]===undefined)delete mixed[f];else mixed[f]=x.d[f]}});
      if(digest(mixed)===old.h)base=mixed;
    }
    if(base)break;
  }
  if(base)return done(differ(base,d).map(f=>[f,cellOf(k,base,f)]));
  // 0.1.112의 장부에는 칸 이름 없이 값만 이어져 있다.
  if(typeof old.b==='string'){
    const had=new Set(old.b.match(/.{4}/g)||[]),before=f=>rows.map(x=>cellOf(k,x.d,f)).find(c=>had.has(c));
    const changed=names(k,d).filter(f=>!had.has(cellOf(k,d,f))).map(f=>[f,before(f)]);
    for(const x of rows)for(const f of names(k,x.d))if(value(k,d,f)===undefined&&had.has(cellOf(k,x.d,f))&&!changed.some(c=>c[0]===f))changed.push([f,cellOf(k,x.d,f)]);
    return done(changed);
  }
  // 끝내 모르면 드라이브의 모든 내용과 다른 칸을 고친 칸으로 본다. 상대도 고쳤으면 부딪힌 것으로 알려진다.
  return done(names(k,d).concat(...rows.map(x=>names(k,x.d))).filter((f,i,all)=>all.indexOf(f)===i&&!rows.some(x=>cellOf(k,x.d,f)===cellOf(k,d,f))).map(f=>[f]));
}

// ---- 합치기 ----
const newer=(a,b)=>a.t!==b.t?a.t>b.t:!!a.g!==!!b.g?!a.g:(a.h||'')>(b.h||'');
// 도장이 없는 줄에 도장을 붙인다. same(칸)이 참이면 지난번에 맞춘 뒤로 바뀌지 않은 칸이다.
function label(k,row,who,kept,v,known){
  if(row.g)return {...row,n:[row.t,who],c:{},v:union(v,{[who]:row.t})};
  const c={};
  for(const f of new Set([...names(k,row.d),...known])){const at=kept(f);if(at)c[f]=at}
  return {...row,n:[row.t,who],c,v:union(v,{[who]:row.t})};
}
// 예전 판이 쓴 줄(Z)을 새 판의 줄(P)과 견줄 수 있게 한다. 새 판이 고치기 전 값과 같으면 예전 판은 그 칸을 고치지 않은 것이다.
function labelOld(k,Z,P,cellNow){
  const upto=P.v[OLD];
  if(!upto||Z.g||P.g)return Z;
  return label(k,Z,OLD,f=>{
    const c=clock(P,f),z=cellOf(k,Z.d,f);
    return c[1]===OLD?z===cellNow(f)?[c[0],c[1]]:null:c[2]!==undefined&&c[2]===z?[upto,OLD]:null;
  },{},[...Object.keys(P.c||{}),...(P.d?names(k,P.d):Object.keys(P.b||{}))]);
}
// 도장 없이 들어 있는 줄(Y)은 이 PC가 지난번에 맞춘 내용을 보고 고친 것으로 본다.
function labelHand(k,Y,P){
  const base=P.was||P;
  if(!base.v)return Y;
  if(Y.g)return label(k,Y,HAND,null,base.v,[]);
  if(base.g||!plain(base.b))return {...Y,v:union(Y.v,base.v)};
  return label(k,Y,HAND,f=>cellOf(k,Y.d,f)===(base.b[f]||NONE)?clock(base,f).slice(0,2):null,base.v,Object.keys(base.b));
}
const LISTS=['u:links','u:budhide'];
// 두 줄을 하나로. note에는 서로 못 본 채 같은 칸을 고쳤거나, 한쪽이 지운 것을 다른 쪽이 고친 경우를 적는다.
// 고친 시각은 항상 보고 있던 것보다 뒤로 적히므로(stamp), 칸마다 나중 도장을 고르면 상대의 고침을 보고 고친 쪽이 남는다.
// 지운 PC가 이미 보고 지운 칸(x에 든 도장)은, 지운 줄 모르고 고친 칸보다 앞서지 못한다. 그래야 어떤 순서로 모아도 같은 결과가 된다.
function join(k,P,Q,note){
  const v=union(P.v,Q.v),t=Math.max(P.t,Q.t),x=union(P.g?P.v:P.x||{},Q.g?Q.v:Q.x||{}),cut=Object.keys(x).length?{x}:{};
  const fresh=c=>!seen(x,c),first=(a,b)=>fresh(a)!==fresh(b)?fresh(a):after(a,b);
  if(P.g&&Q.g)return {t,g:1,n:after(Q.n,P.n)?Q.n:P.n,c:{},v};
  if(P.g||Q.g){
    const tomb=P.g?P:Q,live=P.g?Q:P;
    // 지운 쪽이 상대가 고친 것을 모두 보고 지웠으면 지운다.
    if(!clocks(live).some(fresh))return {t,g:1,n:tomb.n,c:{},v};
    if(!seen(live.v,tomb.n))note.push({k,kept:1});
    return {...strip(live),t,v,...cut};
  }
  const d=MIX.test(k)?{id:Q.d.id??P.d.id}:null,at={},hit=[];let whole;
  const fields=MIX.test(k)?new Set([...Object.keys(Q.d),...Object.keys(P.d),...Object.keys(Q.c||{}),...Object.keys(P.c||{})]):new Set(['*']);
  fields.delete('id');
  // 지출의 사업은 이름(biz)·구분(kind)·시트(sheet)가 한 덩어리다. 이름이 다르면 셋 다 같은 쪽을 따른다. 따로 고르면 ‘학급 예산의 업무 사업’처럼 없는 사업이 된다.
  const tied=/^s:/.test(k)&&P.d.biz!==Q.d.biz;let side;
  if(tied){fields.delete('biz');const rest=[...fields];fields.clear();for(const f of ['biz',...rest])fields.add(f)}
  for(const f of fields){
    const cp=clock(P,f),cq=clock(Q,f),p=value(k,P.d,f),q=value(k,Q.d,f),equal=(p===undefined)===(q===undefined)&&stable(p)===stable(q);
    const one=same(cp,cq),byQ=covers(Q.v,P.v),byP=covers(P.v,Q.v);
    // 예전 판은 어느 칸을 고쳤는지 적지 않아 줄 전체에 저장한 시각이 붙는다. 새 판이 고치기 전의 값 그대로면 예전 판은 그 칸을 고치지 않은 것이다.
    const idle=(c,other,row)=>c[1]===OLD&&other[1]!==OLD&&other[2]!==undefined&&cellOf(k,row.d,f)===other[2],pStill=idle(cp,cq,P),qStill=idle(cq,cp,Q);
    const along=tied&&(f==='kind'||f==='sheet');
    const mine=along?side:pStill||qStill?qStill:one?equal||(byP!==byQ?byP:stable(p)>stable(q)):first(cp,cq);
    if(tied&&f==='biz')side=mine;
    // 바로가기와 숨긴 예산은 목록이라, 한쪽이 상대의 것을 모두 보고 고친 것이 아니면 양쪽 것을 모두 남긴다.
    if(!equal&&!pStill&&!qStill&&!byP&&!byQ&&LISTS.includes(k)&&Array.isArray(p?.list)&&Array.isArray(q?.list)){
      const [win,lose]=mine?[p,q]:[q,p],have=new Set(win.list.map(stable));
      whole={...win,list:[...win.list,...lose.list.filter(x=>!have.has(stable(x)))]};
    }else if(!along&&!equal&&!one&&!pStill&&!qStill&&!seen(Q.v,cp)&&!seen(P.v,cq)&&fresh(cp)===fresh(cq))hit.push(f);
    const c=mine?cp:cq,got=mine?p:q,lc=c[2]??(mine?cq:cp)[2];
    at[f]=c[1]!==OLD&&lc!==undefined?[c[0],c[1],lc]:[c[0],c[1]];
    if(f==='*')whole=whole||got;else if(got!==undefined)d[f]=got;
  }
  const n=same(P.n,Q.n)||!first(P.n,Q.n)?Q.n:P.n,c={};
  for(const f of Object.keys(at))if(!same(at[f],n)||at[f][2]!==undefined)c[f]=at[f];
  // 서로 다른 PC가 상대의 고침을 각각 보고 지웠으면 남은 것이 없다.
  if(![n,...Object.values(c)].some(fresh)){const [who,when]=Object.entries(x).reduce((a,b)=>after([b[1],b[0]],[a[1],a[0]])?b:a);return {t,g:1,n:[when,who],c:{},v}}
  if(hit.length)note.push({k,f:hit});
  const out=MIX.test(k)?d:whole;
  return {t,h:digest(out),d:out,n,c,v,...cut};
}
function strip({first,ask,was,z,y,u,m,b,q,...row}){return row}
// 드라이브에 있는 파일들(PC마다 하나, 예전 판의 파일이 더 있을 수 있다)을 하나로 모은다. 어떤 순서로 모아도 같다.
// led: 이 PC의 장부. 지운 PC가 어디까지 보고 지웠는지를 먼저 모두 모아, 그 뒤의 고침이 이미 지운 칸에 밀려나지 않게 한다.
function fold(list,note=[],led={}){
  const out=Object.create(null),keys=new Set();
  for(const one of list)for(const k of Object.keys(one))keys.add(k);
  for(const k of keys){
    const all=list.map(x=>x[k]).filter(Boolean),cuts=[...all.filter(x=>!x.z),led[k]].map(x=>x&&(x.g?x.v:x.x)).filter(Boolean);
    const cut=cuts.reduce((a,b)=>union(a,b),{}),rows=cuts.length?all.map(x=>x.g||x.z?x:{...x,x:cut}):all,old=rows.filter(x=>x.z).reduce((a,b)=>a&&!newer(b,a)?a:b,null);
    const now=rows.filter(x=>!x.z);
    if(!now.length){out[k]=old;continue}
    if(now.length>1)now.sort((a,b)=>a.t-b.t||(stable(a.n)<stable(b.n)?-1:1));
    let row=now[0];for(const x of now.slice(1))row=join(k,row,x,note);
    out[k]=old?join(k,row,labelOld(k,old,row,f=>cellOf(k,row.d,f)),note):row;
  }
  return out;
}
// 한꺼번에 많이 사라졌으면(다섯 개 이상이면서 절반 이상) 다른 PC에서도 지우기 전에 한 번 묻는다.
const risky=(gone,alive)=>gone>=5&&gone*2>=alive;
const LABEL={'u:links':'바로가기','u:layout':'오늘 화면 배치','u:budhide':'숨긴 예산'};
// led·data: stamp가 돌려준 이 PC의 장부와 내용. there: fold()가 모은 드라이브의 줄. held: 다른 자료가 가리키고 있어 번호를 바꾸면 안 되는 항목.
// more.docs 파일마다의 줄, more.own 이 PC가 쓴 파일의 줄, more.note fold가 적은 부딪힘, more.mine 이 PC의 내용을 남기기(백업을 되살린 뒤),
// more.gone 파일들에 적힌 ‘오래전에 지운 것’의 짧은 번호.
// more.torn 다른 PC의 파일이 상해 무엇을 지웠는지 다 알 수 없다. 이때 이 PC에만 남은 항목은 새로 적은 것인지 지운 것인지 가릴 수 없으므로,
//   올리지도 지우지도 않고 doubt로 돌려준다. more.push 선생님이 올리기로 정했다. more.mend 이 PC의 파일이 상해 다시 쓴다. more.lost 되찾지 못한 번호가 있다.
// 돌려주는 것: 드라이브에 쓸 문서, 새 장부, 이 PC에 넣을 항목(put)과 뺄 항목(drop), 드라이브에 써야 하는지(write),
// 양쪽에서 같은 칸을 고쳐 나중 것만 남긴 항목과 한쪽에서 지웠지만 고친 내용을 남긴 항목(clash).
function merge(led,data,there,now,held=[],more={}){
  const docs=more.docs||[there],own=more.own||there,me=pcOf(led),note=[];
  const here=Object.create(null),put=Object.create(null),drop=[],next=Object.create(null),items=Object.create(null);
  const frozen=new Set(),keep=new Set(Array.isArray(held)?held:[]);
  for(const k of Object.keys(led)){
    if(k==='#')continue;
    if(led[k].f){frozen.add(k);continue}
    here[k]=led[k].ask?settle(k,led[k],data[k],docs,me):led[k];
  }
  // 한 번도 올린 적 없는 항목이 드라이브의 다른 번호 항목과 내용이 똑같으면 드라이브 것 하나로 본다.
  const twins=new Map();
  for(const k of Object.keys(there))if(!there[k].g&&!led[k])twins.set(k[0]+body(there[k].d),k);
  for(const k of Object.keys(here)){
    const p=here[k];
    if(p.g||p.u||there[k]||keep.has(k))continue;
    const sign=k[0]+body(data[k]),twin=twins.get(sign);
    if(!twin)continue;
    twins.delete(sign);delete here[k];drop.push(k);
  }
  let write=!!more.mend;const old=[],gone=new Set(more.gone||[]),doubt=[];
  // 맞춘 적이 없는 장부(처음 켠 PC, 장부를 잃은 PC)에서는 모든 항목이 처음 보는 것이라, 그것만으로는 새로 적은 것이라고 할 수 없다.
  const blank=!Object.keys(led).some(k=>k!=='#'&&led[k].u);
  for(const k of new Set([...Object.keys(here),...Object.keys(there)])){
    let Q=there[k];
    // 이 PC에만 두기로 한 큰 항목: 드라이브의 줄은 그대로 둔다.
    if(frozen.has(k)){if(Q)items[k]=pack(Q);continue}
    let P=here[k]&&(here[k].g?here[k]:{...here[k],d:data[k]}),R;
    // 어느 파일에도 없고 오래전에 지운 것으로 적혀 있다. 이 PC에서 지난번에 맞춘 뒤로 고치지 않았으면 여기서도 지운다.
    // 그 사이 고쳤거나 맞춘 적이 없는 것(백업에서 되살린 것)은 다른 지운 항목과 똑같이 남기고 알린다.
    if(P&&!P.g&&!Q&&gone.size&&gone.has(tagOf(k))){
      if(P.u&&!P.was&&!P.first&&!P.ask&&!more.mine){drop.push(k);continue}
      note.push({k,kept:1});
    }
    // 지난번에 맞춘 뒤로 고치지 않았는데 어느 파일에도 없고, 상한 파일이 있어 지운 것인지 알 수 없다. 이 PC에 그대로 두고 물어본다.
    else if(P&&!P.g&&!Q&&more.torn&&!more.push&&!more.mine&&k[0]!=='u'&&!P.was&&(P.u||led[k].q||P.first&&blank)){
      const {first,...row}=led[k];next[k]={...row,q:1};doubt.push(k);continue;
    }
    if(!P||!Q)R=P||Q;
    // 하나뿐인 묶음(바로가기·화면 배치)은 처음 켠 PC가 드라이브의 것을 덮지 않는다. 드라이브 것을 받아 화면이 합친 뒤 다시 올린다.
    else if(k[0]==='u'&&!P.g&&!P.u&&!Q.g)R=Q;
    else{
      if(Q.z)Q=labelOld(k,Q,P,f=>P.g?NONE:cellOf(k,P.d,f));
      else if(Q.y)Q=labelHand(k,Q,P);
      // 장부 없이 처음 넣는 항목은 드라이브에서 본 것보다 뒤의 시각으로 적는다(시계가 느린 PC).
      if(P.first){const t=Math.max(P.t,Q.t+1);P={...P,t,n:[t,me],v:more.mine?{...Q.v,[me]:t}:{[me]:t}}}
      R=P.first&&!Q.g?meet(k,P,Q,me,more.mine,note):join(k,P,Q,note);
    }
    R=strip(R);
    // 어느 파일에든 이 항목의 내용이 남아 있으면 지웠다는 표시를 치우지 않는다.
    if(R.g&&now-R.n[0]>KEEP_GONE&&!docs.some(x=>x[k]&&!x[k].g))old.push([R.n[0],k]);
    if(P&&(!there[k]||!sameRow(R,there[k])))write=true;
    R.t=Math.max(R.t||0,lastOf(R));
    items[k]=pack(R);
    if(R.g){if(P&&!P.g)drop.push(k);next[k]={t:R.t,g:1,u:1,n:R.n,v:R.v};continue}
    if(!P||P.g||P.h!==R.h)put[k]=R.d;
    next[k]={t:R.t,h:R.h,u:1,n:R.n,...(Object.keys(R.c).length?{c:R.c}:{}),v:R.v,...(R.x?{x:R.x}:{}),b:P&&P.h===R.h&&P.b||cells(k,R.d)};
  }
  for(const [,k] of old.sort((a,b)=>b[0]-a[0]).slice(MAX_GONE).reverse()){delete items[k];delete next[k];gone.add(tagOf(k));if(own[k])write=true}
  // 다시 살아난 항목은 지운 번호에서 뺀다.
  if(gone.size)for(const k of Object.keys(items))if(items[k].d!==null)gone.delete(tagOf(k));
  for(const k of frozen)next[k]=led[k];
  const list=[...gone].slice(-MAX_TAGS).join('');
  // 지운 번호를 이 PC에도 적어 둔다. 드라이브의 파일이 상하면 이것으로 되살린다.
  next['#']={w:me,...(list&&list.length<=KEEP_TAGS?{g:list}:{})};
  // 파일끼리 부딪힌 것은, 이 PC가 이미 본 것이면 다시 알리지 않는다.
  const clash=[],told=new Set();
  for(const x of [...note,...(more.note||[]).filter(x=>{const P=here[x.k];return P&&!covers(P.v,there[x.k].v)})]){
    if(told.has(x.k)||!items[x.k]?.d)continue;
    told.add(x.k);const d=items[x.k].d,name=LABEL[x.k]||String(d.title||d.text||d.name||'').slice(0,60);
    clash.push(x.kept?{k:x.k,kept:1,name}:{k:x.k,name});
  }
  return {doc:{app:'work-dashboard',kind:'own',v:VERSION,pc:me,items,...(list?{gone:list,goneSum:sumOf(list)}:{}),...(more.lost?{lost:1}:{})},led:next,put,drop,write,clash,doubt};
}
// 장부 없이 같은 번호의 항목을 처음 만났을 때. 이 PC의 내용이 언제 것인지 모르므로 드라이브 것을 남기고 다른 칸이 있으면 알린다.
// 이 PC가 전에 올린 칸이거나 백업을 되살린 뒤라면 이 PC의 내용을 남긴다.
function meet(k,P,Q,me,mine,note){
  const at=[P.t,me],c={},hit=[],d=MIX.test(k)?{...Q.d}:null;let whole=Q.d;
  for(const f of new Set([...Object.keys(Q.c||{}),...names(k,Q.d),...names(k,P.d)])){
    const cq=clock(Q,f),p=value(k,P.d,f);
    if(cellOf(k,P.d,f)===cellOf(k,Q.d,f)||!mine&&cq[1]!==me){
      if(cellOf(k,P.d,f)!==cellOf(k,Q.d,f))hit.push(f);
      if(!same(cq,Q.n)||cq[2]!==undefined)c[f]=cq;
      continue;
    }
    c[f]=cq[2]!==undefined?[...at,cq[2]]:at;
    if(!d)whole=p;else if(p===undefined)delete d[f];else d[f]=p;
  }
  if(hit.length)note.push({k,f:hit});
  const out=d||whole;
  return {t:Math.max(P.t,Q.t),h:digest(out),d:out,n:Q.n,c,v:union(Q.v,P.v),...(Q.x?{x:Q.x}:{})};
}
module.exports={VERSION,KEEP_GONE,MAX_GONE,MAX_ITEM,MAX_ITEMS,stable,digest,ledger,remote,stamp,risky,fold,merge,newPc,MAX_TAGS,tagsIn,damage,tagOf};
