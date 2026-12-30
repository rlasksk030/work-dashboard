'use strict';
// Electron의 ASAR 파일 캐시가 정식판 교체 전의 핸들과 버전을 유지하지 않도록
// 필요한 항목만 읽고 즉시 닫는다. 정식판의 코드를 실행하지 않는다.
const raw=process.versions.electron?require('original-fs'):require('node:fs');
const path=require('node:path');
const {compare}=require('./release.cjs');
function check(ok){if(!ok)throw Error('installer')}
function inspect(file){
 const archive=path.join(path.dirname(file),'resources','app.asar');
 let fd;
 try{
  check(raw.lstatSync(archive).isFile());
  fd=raw.openSync(archive,'r');
  const total=raw.fstatSync(fd).size;
  function read(pos,size){
   check(Number.isSafeInteger(pos)&&pos>=0&&Number.isSafeInteger(size)&&size>0&&pos+size<=total);
   const buf=Buffer.alloc(size);
   let i=0;
   while(i<size){
    const n=raw.readSync(fd,buf,i,size-i,pos+i);
    check(n>0);i+=n;
   }
   return buf;
  }
  // 두 개의 Pickle 헤더. 두 번째 헤더 뒤부터 항목의 바이트 위치를 센다.
  const start=read(0,16),len=start.readUInt32LE(4),jsonSize=start.readUInt32LE(12);
  check(start.readUInt32LE(0)===4&&len<=16*1024*1024&&len%4===0&&
   len===start.readUInt32LE(8)+4&&len>=jsonSize+8&&len<=jsonSize+11);
  const {files}=JSON.parse(read(16,jsonSize).toString('utf8'));
  function content(node){
   check(node&&!node.unpacked&&!node.link&&/^\d+$/.test(node.offset)&&node.size<=1024*1024);
   return read(8+len+Number(node.offset),node.size).toString('utf8');
  }
  const info=JSON.parse(content(files['package.json']));
  check(info.name==='work-dashboard'&&info.productName==='업무 대시보드'&&!info.schoolWizard);
  const v=info.version,modules=files.app?.files;
  let compatible=false;
  if(compare(v,'0.1.47')>=0&&modules?.['school-apply.cjs']&&modules['school-login.cjs']){
   const src=content(modules['school-login.cjs']);
   compatible=src.includes('school-setup.bin')&&src.includes('desktop-registration.bin');
  }
  return {file,v,compatible};
 }catch{throw Error('installer')}
 finally{if(fd!==undefined)raw.closeSync(fd)}
}
module.exports={inspect};
