'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {localReport,checkReport,openReport,chooseWindow,ozWindow}=require('../app/oz-viewer.cjs');
const file='C:\\Temp\\가상 품의.ozd';
test('OZ 파일은 로컬의 일반 파일만 허용한다',async()=>{
 assert.ok(localReport(file));
 for(const p of [null,'','../x.ozd','\\\\server\\Docs\\a.ozd','file:///x.ozd','C:\\..\\a.ozd','C:\\CON.ozd',file+'.exe',file+':x.ozd',file+'\n.ozd']){
  assert.ok(!localReport(p),p)
 }
 let closed=0;
 const io={lstat:async()=>({size:128,isFile:()=>true}),realpath:async p=>p,open:async()=>({
  read:async b=>({bytesRead:b.write('OZP\x03')}),close:async()=>closed++
 })};
 assert.ok(await checkReport(file,io));assert.equal(closed,1);
 assert.ok(!await checkReport(file,{...io,realpath:async()=>'C:\\Elsewhere\\a.ozd'}));
 assert.ok(!await checkReport(file,{...io,lstat:async()=>({size:52428801,isFile:()=>true})}));
 assert.ok(!await checkReport(file,{...io,open:async()=>({read:b=>({bytesRead:b.write('abcd')}),close:()=>closed++})}));
 assert.equal(closed,2)
});
test('OZ 열기 취소, 계정 변경, 파일 바뀜, 연결 프로그램 없음',async()=>{
 const opened=[];
 const base={allowed:()=>true,confirm:name=>name==='가상 품의.ozd',check:()=>true,launch:p=>{opened.push(p);return ''}};
 assert.equal(await openReport(file,{...base,confirm:()=>false}),'cancel');
 let valid=true;
 assert.equal(await openReport(file,{...base,allowed:()=>valid,confirm:()=>{valid=false;return true}}),'cancel');
 let i=0;assert.equal(await openReport(file,{...base,check:()=>++i===1}),'invalid');
 assert.deepEqual(opened,[]);
 assert.equal(await openReport(file,base),'opened');assert.deepEqual(opened,[file]);
 assert.equal(await openReport(file,{...base,launch:()=> 'not associated'}),'viewer')
});
const first={id:'window:12:0',name:'가상.ozd - OZ Report Viewer'};
const second={id:'window:45:0',name:'OZ Viewer 8.0 - 예제'};
const req={userGesture:true,frame:{},videoRequested:true,audioRequested:false};
const sources=async()=>[first,{id:'screen:0:1',name:'OZ Viewer'},second,{id:'window:1:0',name:'다른 창'}];
const opts={allowed:()=>true,sources,choose:names=>{assert.deepEqual(names,[first.name,second.name]);return 1}};
test('OZ 창을 고를 때 화면 전체와 다른 창은 제외하고 선택한 창을 다시 확인한다',async()=>{
 assert.equal(ozWindow({id:first.id,name:'OZ Viewer - Google Chrome'}),false);
 assert.equal(ozWindow({id:first.id,name:'오즈 리포트 뷰어'}),true);
 assert.equal(await chooseWindow(req,opts),second);
 assert.equal(await chooseWindow(req,{...opts,choose:()=>-1}),null);
 let i=0;assert.equal(await chooseWindow(req,{...opts,sources:()=>++i===1?sources():[{...second,name:first.name}]}),null);
 let active=true;assert.equal(await chooseWindow(req,{...opts,allowed:()=>active,choose:()=>{active=false;return 0}}),null)
});
test('OZ 제한 조건이 맞지 않으면 창 목록도 불러오지 않는다',async()=>{
 const blocked={...opts,sources:()=>assert.fail()};
 for(const input of [{userGesture:false},{frame:null},{audioRequested:true},{videoRequested:false}]){
  assert.equal(await chooseWindow({...req,...input},blocked),null)
 }
 assert.equal(await chooseWindow(req,{...blocked,allowed:()=>false}),null)
});
