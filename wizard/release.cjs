'use strict';
// 공개된 정식 릴리스만 확인한다. 설정이나 인증 정보는 전송하지 않는다.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {Transform,Readable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {spawn}=require('node:child_process');
const repo='rlasksk030/work-dashboard';
const latest='https://api.github.com/repos/'+repo+'/releases/latest';
const max=512*1024*1024;
const version=/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
function check(ok,code='integrity'){if(!ok)throw Error(code)}
function compare(a,b){
 check(version.test(a)&&version.test(b));
 const right=b.split('.');
 for(const [i,x] of a.split('.').entries()){
  const diff=Number(x)-Number(right[i]);
  if(diff)return diff;
 }
 return 0;
}
function release(r){
 check(r?.draft===false&&r.prerelease===false&&typeof r.tag_name==='string'&&r.tag_name.startsWith('v'));
 const v=r.tag_name.slice(1);
 check(compare(v,'0.1.47')>=0&&Array.isArray(r.assets));
 const name='work-dashboard-setup-'+v+'.exe';
 const url='https://github.com/'+repo+'/releases/download/v'+v+'/'+name;
 const assets=r.assets.filter(a=>a.name===name);
 const a=assets[0];
 check(assets.length===1&&a.state==='uploaded'&&a.browser_download_url===url&&
   Number.isSafeInteger(a.size)&&a.size>0&&a.size<=max&&/^sha256:[0-9a-f]{64}$/.test(a.digest));
 return {v,url,size:a.size,sha:a.digest.slice(7),name};
}
async function metadata(signal,send=fetch){
 const r=await send(latest,{signal:AbortSignal.any([signal,AbortSignal.timeout(18000)]),redirect:'error',
  headers:{Accept:'application/vnd.github+json','User-Agent':'Work-Dashboard-Wizard'}});
 check(r.status===200,'network');
 return release(await r.json());
}
async function download(asset,folder,signal,progress,send=fetch){
 let url=asset.url,r;
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(10*60*1000)]);
 for(let i=0;i<4;i++){
  r=await send(url,{redirect:'manual',signal:deadline,headers:{'User-Agent':'Work-Dashboard-Wizard'}});
  if(![301,302,303,307,308].includes(r.status))break;
  await r.body?.cancel();
  const u=new URL(r.headers.get('location'),url);
  check(!u.username&&!u.password&&['https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(u.origin));
  url=u.href;
 }
 check(r.status===200&&r.body,'network');
 const dest=path.join(folder,asset.name);
 let bytes=0,last=-1;
 const hash=createHash('sha256');
 await pipeline(Readable.fromWeb(r.body),new Transform({transform(chunk,enc,cb){
  bytes+=chunk.length;
  if(bytes>asset.size)return cb(Error('integrity'));
  hash.update(chunk);
  const pct=Math.floor(100*bytes/asset.size);
  if(last!==pct){last=pct;progress(pct)}
  cb(null,chunk);
 }}),fs.createWriteStream(dest,{flags:'wx',mode:0o600}),{signal:deadline});
 check(bytes===asset.size&&hash.digest('hex')===asset.sha);
 return dest;
}
function run(file){
 return new Promise((resolve,reject)=>{
  const child=spawn(file,['/S'],{shell:false,stdio:'ignore',cwd:path.dirname(file)});
  child.once('error',()=>reject(Error('installer')));
  child.once('exit',code=>code===0?resolve():reject(Error('installer')));
 });
}
async function ensure({current,temp,signal,confirm,progress,send,execute=run}){
 const before=current();
 const asset=await metadata(signal,send);
 signal.throwIfAborted();
 if(before&&compare(before.v,asset.v)>=0)return before;
 check(await confirm(asset,before),'cancel');
 const folder=fs.mkdtempSync(path.join(temp,'wd-release-'));
 try{
  const file=await download(asset,folder,signal,p=>progress('정식판 v'+asset.v+' 받는 중',p),send);
  signal.throwIfAborted();
  const prior=current();
  check(prior?.file===before?.file&&prior?.v===before?.v,'changed');
  // 빈 새 폴더의 지정한 EXE만 실행한다. 차단·실패 시 다른 실행 방법으로 우회하지 않는다.
  progress('파일 확인 완료 · 정식판 설치 중',100,true);
  await execute(file);
  const now=current();
  check(now&&compare(now.v,asset.v)>=0,'installer');
  return now;
 }finally{
  // Windows가 설치 직후 EXE를 잠시 잡고 있을 수 있다. 정리 실패로 설치 판정을 바꾸지 않는다.
  try{await fs.promises.rm(folder,{recursive:true,force:true,maxRetries:6,retryDelay:250})}
  catch{console.warn('설치 임시 파일을 정리하지 못했습니다.')}
 }
}
module.exports={release,compare,metadata,download,ensure};
