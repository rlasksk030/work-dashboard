'use strict';
// 내 자료(내 할 일·내 일정·메모·반복 업무)를 여러 PC에서 맞추는 규칙. 통신도 저장도 하지 않는 계산만 둔다.
// 항목마다 마지막으로 고친 시각을 적어 두고, 같은 항목을 양쪽에서 고쳤으면 칸마다 견줘 합친다. 같은 칸을 둘 다 고쳤을 때만 나중에 고친 쪽을 남긴다.
// 지운 항목은 '지웠다'는 표시와 시각만 남겨, 다른 PC의 옛 사본 때문에 되살아나지 않게 한다.
const {createHash}=require('node:crypto');
const VERSION=1,KEEP_GONE=180*86400000,MAX_ITEM=60000,MAX_ITEMS=6000;
// e 내 일정·할 일, m 메모, r 반복 업무, d 반복 업무 완료, s 쓴 돈, b 직접 넣은 예산, u 하나뿐인 묶음(바로가기·화면 배치·숨긴 예산).
const KEY=/^[emrdsbu]:[^\s\u0000-\u001f]{1,160}$/;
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
// 지난번에 맞춘 내용을 칸마다 짧은 값으로 적어 둔 것(b). 그 뒤로 이 PC와 다른 PC가 각각 어느 칸을 고쳤는지 가리는 데만 쓴다.
const MIX=/^[emrsb]:/;
const cell=(name,v)=>createHash('sha256').update(name+':'+stable(v)).digest('base64').slice(0,4);
const base=(k,d)=>MIX.test(k)&&d?Object.keys(d).filter(n=>n!=='id'&&d[n]!==undefined).sort().map(n=>cell(n,d[n])).join(''):undefined;
const withBase=(k,row,d,was)=>{const b=was??base(k,d);return b===undefined?row:{...row,b}};
// 지난번 내용(b) 뒤로 양쪽이 고친 칸을 모은다. 한쪽만 고친 칸은 고친 쪽, 둘 다 고친 칸은 나중 쪽(late)을 쓴다.
function mix(b,mine,theirs,late){
  const old=new Set(b.match(/.{4}/g)||[]),out={},clash=[];
  for(const n of new Set([...Object.keys(theirs),...Object.keys(mine)])){
    const m=mine[n],t=theirs[n];
    let v=t;
    if(stable(m)!==stable(t)||(m===undefined)!==(t===undefined)){
      const has=x=>x!==undefined&&old.has(cell(n,x));
      // 빈 칸은 상대 쪽 값이 지난번 값일 때만 ‘지운 것’이다.
      const mineOld=m===undefined?!has(t):has(m),theirsOld=t===undefined?!has(m):has(t);
      if(theirsOld&&!mineOld)v=m;
      else if(!mineOld){clash.push(n);if(late==='mine')v=m}
    }
    if(v!==undefined)out[n]=v;
  }
  return {d:out,clash};
}
// 화면이 보낸 장부에서 쓸 수 있는 줄만 고른다.
function ledger(raw){
  const out=Object.create(null);
  if(!plain(raw))return out;
  for(const k of Object.keys(raw)){
    const p=raw[k];
    if(!KEY.test(k)||!plain(p)||!time(p.t))continue;
    const more={...(p.u?{u:1}:{}),...(typeof p.b==='string'&&/^(?:[A-Za-z0-9+/]{4}){0,300}$/.test(p.b)?{b:p.b}:{})};
    if(p.g)out[k]={t:p.t,g:1,...more};
    else if(typeof p.h==='string'&&/^[0-9a-f]{20}$/.test(p.h))out[k]={t:p.t,h:p.h,...more};
  }
  return out;
}
// 드라이브 파일에서 쓸 수 있는 줄만 고른다. 형식이 다르면 null, 더 새 판이 쓴 파일이면 'newer'.
function remote(doc){
  if(!plain(doc)||doc.app!=='work-dashboard'||doc.kind!=='own'||!Number.isInteger(doc.v)||!plain(doc.items))return null;
  if(doc.v>VERSION)return 'newer';
  const out=Object.create(null);
  for(const k of Object.keys(doc.items).slice(0,MAX_ITEMS*2)){
    const p=doc.items[k];
    if(!KEY.test(k)||!plain(p)||!time(p.t))continue;
    if(p.d===null)out[k]={t:p.t,g:1};
    else if(plain(p.d))out[k]={t:p.t,h:digest(p.d),d:p.d};
  }
  return out;
}
// 지금 이 PC에 있는 항목을 장부와 견줘, 새로 생기거나 바뀐 것에는 지금 시각을, 사라진 것에는 '지웠다'를 적는다.
// 시계가 느린 PC에서 고쳐도 방금 본 내용보다 뒤가 되도록 앞 시각보다 1은 크게 적는다.
// fresh: 사라진 것을 지운 것으로 보지 않는다(백업을 되살렸거나, 사라진 것을 다시 받아 오기로 했을 때).
function stamp(raw,items,now,fresh=false){
  const old=ledger(raw),led=Object.create(null),data=Object.create(null);
  let gone=0,alive=0,skipped=0,count=0;
  for(const k of Object.keys(old))if(!old[k].g)alive++;
  for(const k of Object.keys(plain(items)?items:{})){
    const d=items[k];
    if(!KEY.test(k)||!plain(d))continue;
    // 너무 큰 항목과 한도를 넘는 항목은 이 PC에만 둔다. 드라이브에 이미 있던 내용은 건드리지 않는다.
    if(++count>MAX_ITEMS||stable(d).length>MAX_ITEM){skipped++;if(old[k])led[k]={...old[k],f:1};else led[k]={t:0,f:1};continue}
    const h=digest(d),p=old[k];
    led[k]=p&&!p.g&&p.h===h?(p.u?withBase(k,p,d,p.b):p):{t:Math.max(now,(p?.t||0)+1),h,...(p?.u?{u:1}:{}),...(p?.b!==undefined?{b:p.b}:{})};
    data[k]=d;
  }
  for(const k of Object.keys(old)){
    if(led[k])continue;
    const p=old[k];
    if(p.g)led[k]=p;
    else if(!fresh){led[k]={t:Math.max(now,p.t+1),g:1,...(p.u?{u:1}:{}),...(p.b!==undefined?{b:p.b}:{})};gone++}
  }
  return {led,data,gone,alive,skipped};
}
// 한꺼번에 많이 사라졌으면(다섯 개 이상이면서 절반 이상) 다른 PC에서도 지우기 전에 한 번 묻는다.
const risky=(gone,alive)=>gone>=5&&gone*2>=alive;
const newer=(a,b)=>a.t!==b.t?a.t>b.t:!!a.g!==!!b.g?!a.g:(a.h||'')>(b.h||'');
// 드라이브에 같은 이름의 파일이 둘 생겼을 때 하나로 모은다.
function fold(list){
  const out=Object.create(null);
  for(const one of list)for(const k of Object.keys(one))if(!out[k]||newer(one[k],out[k]))out[k]=one[k];
  return out;
}
// led·data: stamp가 돌려준 이 PC의 장부와 내용. there: remote()가 고른 드라이브의 줄. held: 다른 자료가 가리키고 있어 번호를 바꾸면 안 되는 항목.
// 돌려주는 것: 드라이브에 쓸 문서, 새 장부, 이 PC에 넣을 항목(put)과 뺄 항목(drop), 드라이브를 고쳐 써야 하는지(write),
// 양쪽에서 같은 칸을 고쳐 나중 것만 남긴 항목과 한쪽에서 지웠지만 고친 내용을 남긴 항목(clash).
function merge(led,data,there,now,held=[]){
  const here=Object.create(null),put=Object.create(null),drop=[],next=Object.create(null),items=Object.create(null);
  const frozen=new Set(),keep=new Set(Array.isArray(held)?held:[]);
  for(const k of Object.keys(led)){
    if(led[k].f){frozen.add(k);continue}
    here[k]=led[k];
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
  let write=false;
  const clash=[];
  for(const k of new Set([...Object.keys(here),...Object.keys(there)])){
    if(frozen.has(k)){
      // 이 PC에만 두기로 한 큰 항목: 드라이브의 줄은 그대로 둔다.
      if(there[k])items[k]=there[k].g?{t:there[k].t,d:null}:{t:there[k].t,d:there[k].d};
      continue;
    }
    const mine=here[k],theirs=there[k];
    // 하나뿐인 묶음(바로가기·화면 배치)은 처음 켠 PC가 드라이브의 것을 덮지 않는다. 드라이브 것을 받아 화면이 합친 뒤 다시 올린다.
    const adopt=k[0]==='u'&&mine&&!mine.g&&!mine.u&&theirs&&!theirs.g;
    // 지난번에 맞춘 뒤로 양쪽에서 함께 바뀐 항목. 지운 것과 고친 것이 부딪히면 고친 것을 남기고, 둘 다 고쳤으면 칸마다 합친다.
    if(mine?.b!==undefined&&theirs&&!(mine.g&&theirs.g)&&(mine.g||theirs.g||mine.h!==theirs.h)){
      const moved=p=>p.g||base(k,p===mine?data[k]:p.d)!==mine.b;
      if(moved(mine)&&moved(theirs)){
        const late=newer(theirs,mine)?'theirs':'mine',one=mine.g?{d:theirs.d}:theirs.g?{d:data[k]}:mix(mine.b,data[k],theirs.d,late);
        const d=one.d,h=digest(d),as=p=>!p.g&&p.h===h,t=as(theirs)&&late==='theirs'?theirs.t:as(mine)&&late==='mine'?mine.t:Math.max(mine.t,theirs.t)+1;
        items[k]={t,d};next[k]=withBase(k,{t,h,u:1},d);
        if(!as(theirs)||t!==theirs.t)write=true;
        if(!as(mine))put[k]=d;
        if(mine.g||theirs.g)clash.push({k,kept:1,name:String(d.title||d.text||d.name||'').slice(0,60)});
        else if(one.clash.length)clash.push({k,name:String(d.title||d.text||d.name||'').slice(0,60)});
        continue;
      }
    }
    const local=!adopt&&mine&&(!theirs||!newer(theirs,mine)),win=local?mine:theirs;
    if(win.g&&now-win.t>KEEP_GONE){if(theirs)write=true;continue}
    if(local){
      items[k]=mine.g?{t:mine.t,d:null}:{t:mine.t,d:data[k]};
      if(!theirs||theirs.t!==mine.t||!!theirs.g!==!!mine.g||(theirs.h||'')!==(mine.h||''))write=true;
    }else{
      items[k]=theirs.g?{t:theirs.t,d:null}:{t:theirs.t,d:theirs.d};
      if(theirs.g){if(mine&&!mine.g)drop.push(k)}
      else if(!mine||mine.g||mine.h!==theirs.h)put[k]=theirs.d;
    }
    next[k]=win.g?{t:win.t,g:1,u:1}:withBase(k,{t:win.t,h:win.h,u:1},local?data[k]:theirs.d);
  }
  for(const k of frozen)next[k]=led[k];
  return {doc:{app:'work-dashboard',kind:'own',v:VERSION,items},led:next,put,drop,write,clash};
}
module.exports={VERSION,KEEP_GONE,MAX_ITEM,MAX_ITEMS,stable,digest,ledger,remote,stamp,risky,fold,merge};
