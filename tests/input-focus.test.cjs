'use strict';
// 글 쓰는 칸을 눌렀는데 화면이 키보드를 받지 못하면(창은 눌리는데 글만 안 써지는 상태) 본체에 창을 다시 잡아 달라고 한다.
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
function load(){
 const sent=[],handlers={};let focused=true;
 const electron={contextBridge:{exposeInMainWorld(){}},webUtils:{},
  ipcRenderer:{send:(...a)=>sent.push(a),sendSync:()=>({}),invoke:async()=>({}),on(){},removeListener(){}}};
 const keep=Module._load,file=path.join(__dirname,'../app/preload.cjs');
 const before={window:global.window,document:global.document,raf:global.requestAnimationFrame};
 global.window={addEventListener:(name,fn)=>{handlers[name]=fn}};
 global.document={hasFocus:()=>focused,activeElement:{},body:{}};
 global.requestAnimationFrame=fn=>fn();
 Module._load=function(request,...rest){return request==='electron'?electron:keep.call(this,request,...rest)};
 try{delete require.cache[file];require(file)}finally{Module._load=keep}
 const press=(field,more={})=>handlers.pointerdown({isTrusted:true,button:0,target:{closest:()=>field},...more});
 return {sent,press,focus:v=>{focused=v},restore(){global.window=before.window;global.document=before.document;global.requestAnimationFrame=before.raf}};
}
const field=(tagName,type)=>({tagName,type,isConnected:true,getClientRects:()=>[1],focus(){}});
const later=ms=>new Promise(done=>setTimeout(done,ms));
test('글 쓰는 칸을 눌러도 화면이 초점을 못 얻으면 창을 다시 잡아 달라고 한다',async()=>{
 const p=load();
 try{
  // 평소: 눌렀을 때 초점만 맞추고, 화면이 초점을 얻었으면 더 보내지 않는다.
  p.press(field('INPUT','text'));await later(220);
  assert.deepEqual(p.sent,[['dash:input-focus']]);
  // 막힌 상태: 누른 뒤에도 화면이 초점을 얻지 못했다.
  p.sent.length=0;p.focus(false);
  p.press(field('TEXTAREA'));await later(220);
  assert.deepEqual(p.sent,[['dash:input-focus'],['dash:input-focus',true]]);
  // 고르는 칸·날짜 칸·단추와 프로그램이 낸 누름에는 걸리지 않는다(목록이 닫히면 안 된다).
  p.sent.length=0;
  p.press(null);p.press(field('INPUT','date'));p.press(field('INPUT','checkbox'));p.press(field('INPUT','text'),{isTrusted:false});p.press(field('INPUT','text'),{button:2});
  await later(220);
  assert.deepEqual(p.sent,[]);
 }finally{p.restore()}
});
test('본체는 막힌 상태일 때만, 안쪽 구글 창이 키보드를 쥐고 있지 않을 때만 창을 다시 잡는다',()=>{
 const src=require('node:fs').readFileSync(path.join(__dirname,'../app/main.cjs'),'utf8');
 const at=src.indexOf("ipcMain.on('dash:input-focus'"),body=src.slice(at,src.indexOf('\n});',at));
 assert.ok(at>0&&body.includes('senderOK(e)')&&body.includes('win.isFocused()')&&body.includes('win.isEnabled()'));
 assert.ok(body.indexOf('held||')<body.indexOf('win.blur()')&&body.includes("process.platform!=='win32'")&&body.includes('focusReset<1500'));
});
