'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {inspect}=require('../wizard/installed.cjs');
test('정식판 교체 직후 새 버전과 설정 형식을 읽고 잘못된 파일을 거절한다',t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'wd-archive-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 fs.mkdirSync(path.join(tmp,'resources'));
 const file=path.join(tmp,'업무 대시보드.exe'),archive=path.join(tmp,'resources','app.asar');
 function fixture(version,valid=true){
  const pkg=Buffer.from(JSON.stringify({name:'work-dashboard',productName:'업무 대시보드',version}));
  const src=Buffer.from(valid?'school-setup.bin desktop-registration.bin':'changed');
  const tree=Buffer.from(JSON.stringify({files:{
   'package.json':{offset:'0',size:pkg.length},app:{files:{
    'school-login.cjs':{offset:String(pkg.length),size:src.length},'school-apply.cjs':{offset:String(pkg.length+src.length),size:1}
   }}
  }}));
  const len=8+Math.ceil(tree.length/4)*4,header=Buffer.alloc(len+8);
  [4,len,len-4,tree.length].forEach((n,i)=>header.writeUInt32LE(n,i*4));
  tree.copy(header,16);
  return Buffer.concat([header,pkg,src,Buffer.from('x')]);
 }
 fs.writeFileSync(archive,fixture('0.1.47'));
 assert.deepEqual(inspect(file),{file,v:'0.1.47',compatible:true});
 fs.renameSync(archive,archive+'.old');
 fs.writeFileSync(archive,fixture('0.1.49'));
 assert.deepEqual(inspect(file),{file,v:'0.1.49',compatible:true});
 fs.writeFileSync(archive,fixture('0.2.0',false));
 assert.equal(inspect(file).compatible,false);
 const bad=fixture('0.1.49');
 bad.writeUInt32LE(0xffffffff,12);
 for(const b of [Buffer.alloc(0),bad,fixture('0.1.49').subarray(0,-10)]){
  fs.writeFileSync(archive,b);
  assert.throws(()=>inspect(file),/installer/);
 }
});
