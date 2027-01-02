'use strict';
// 두세 대의 PC가 무작위로 고치고 지우며, 저장 요청이 무작위로 늦게 도착하거나 답이 끊길 때를 수백 번 흉내 낸다. 실제 구글에는 접속하지 않는다.
// 확인하는 것: 모두 같은 내용으로 모인다. 아무도 보지 못한 채 밀려난 고침은 반드시 알린다.
const test=require('node:test'),assert=require('node:assert/strict');
const {run}=require('../app/own-sync.cjs');
const signal=new AbortController().signal,reply=(b,status=200)=>new Response(typeof b==='string'?b:JSON.stringify(b),{status});
function world(seed){
 const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff,pick=a=>a[Math.floor(rnd()*a.length)];
 const tick=n=>new Promise(r=>{let i=0;const go=()=>++i>n?r():setImmediate(go);go()}),files=new Map();let made=0;
 const fetch=async(url,x={})=>{
  const u=new URL(url),m=x.method||'GET',id=u.pathname.split('/').pop(),f=files.get(id);let out;
  await tick(Math.floor(rnd()*6));const lose=rnd()<.04;
  if(u.pathname==='/drive/v3/files'&&m==='GET')out=reply({files:[...files].filter(([,f])=>!f.trashed).map(([id])=>({id}))});
  else if(m==='POST'){const id='file'+String(++made).padStart(8,'0');files.set(id,{text:''});out=reply({id})}
  else if(!f)out=reply({},404);
  else if(m==='GET')out=u.searchParams.get('fields')?reply({id,trashed:!!f.trashed}):reply(f.text);
  else{if(u.pathname.startsWith('/upload/'))f.text=x.body;else Object.assign(f,JSON.parse(x.body));out=reply({id})}
  await tick(Math.floor(rnd()*6));if(lose)throw Error('offline');return out;
 };
 return {rnd,pick,tick,fetch};
}
async function play(seed){
 const {rnd,pick,tick,fetch}=world(seed),pcs=Array.from({length:2+seed%2},(_,i)=>({id:'pc0000000'+i,items:{},led:{},told:new Set()})),wrote=[],cuts=[],links=[];
 let clock=1000,num=0;
 const sync=async p=>{
  const r=await run({key:'k',signal,fetch,items:structuredClone(p.items),led:structuredClone(p.led),file:p.file,pc:p.id,now:clock+=7,mode:'drop'});
  if(r.error)return r;
  for(const k of r.drop)delete p.items[k];Object.assign(p.items,structuredClone(r.put));p.led=structuredClone(r.led);p.file=r.file;for(const c of r.clash||[])p.told.add(c.k);return r;
 };
 for(const k of ['e:0','e:1','e:2'])pcs[0].items[k]={id:k.slice(2),cal:'me',title:'s',place:'s',time:'s'};
 pcs[0].items['u:links']={id:'links',list:[]};
 for(const p of pcs)while((await sync(p)).error);
 const edit=p=>{
  if(rnd()<.15){const name='l'+(++num);links.push(name);p.items['u:links']={id:'links',list:[...p.items['u:links'].list,{name}]};return}
  // 지운 것을 곧바로 되돌린다(같은 번호로 다시 넣기).
  if(p.last&&rnd()<.4){if(!p.items[p.last[0]])p.items[p.last[0]]=p.last[1];p.last=null;return}
  const k='e:'+Math.floor(rnd()*3),d=p.items[k],f=pick(['title','place','time']);if(!d)return;
  if(rnd()<.12){cuts.push({k,...d});p.last=[k,d];delete p.items[k];return}
  const v='w'+(++num);wrote.push({k,f,v,over:d[f]});p.items[k]={...d,[f]:v};
 };
 for(let i=0;i<6;i++)await Promise.all(pcs.map(async p=>{await tick(Math.floor(rnd()*20));for(let j=0;j<Math.floor(rnd()*3);j++)edit(p);if(rnd()<.8)await sync(p)}));
 for(let i=0;i<3;i++)for(const p of pcs)for(let t=0;t<9;t++)if(!(await sync(p)).error)break;
 const shown=p=>Object.fromEntries(Object.keys(p.items).sort().map(k=>[k,{...p.items[k]}]));
 for(const p of pcs)assert.deepEqual(shown(p),shown(pcs[0]),'갈라짐 '+seed);
 assert.deepEqual(pcs[0].items['u:links'].list.map(x=>x.name).sort(),links.sort(),'더한 바로가기가 사라짐 '+seed);
 const told=k=>pcs.some(p=>p.told.has(k));let lost=0;
 for(const w of wrote){
  const now=pcs[0].items[w.k];
  if(now?.[w.f]===w.v||wrote.some(o=>o.k===w.k&&o.f===w.f&&o.over===w.v)||cuts.some(c=>c.k===w.k&&c[w.f]===w.v))continue;
  lost++;assert.ok(told(w.k),'알림 없이 사라짐 '+seed+' '+JSON.stringify(w));
 }
 return lost;
}
test('순서와 도착 시각이 뒤섞여도 모두 같은 내용이 되고, 밀려난 고침은 반드시 알린다',async()=>{
 let lost=0;for(let seed=1;seed<=240;seed++)lost+=await play(seed*7919);
 assert.ok(lost>50,'부딪히는 경우를 충분히 만들었다');
});
