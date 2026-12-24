'use strict';
// 대시보드 안의 구글 화면에서 학교 통합 로그인 화면이 따로 여는 창(인증서·간편인증)을 실제 Electron 창으로 확인합니다.
// https 요청은 모두 이 검사가 가로채 가상 쪽을 돌려줍니다. 인터넷에는 나가지 않고, 실제 구글·교육청 로그인은 이 검사로 확인할 수 없습니다.
const {app,BrowserWindow,WebContentsView,session}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')([]);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {embedSheets}=require('../app/sheet-workspace.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sso-popup-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,what)=>{for(let i=0;i<160;i++){if(await f())return;await wait(50)}throw Error('대기 실패: '+what)};
const PART='fixture-sso',id='fixtureBookNumber0123456789';
const GOOGLE=new Set(['docs.fixture.test','accounts.fixture.test']);
const hostOf=u=>{try{return new URL(u).hostname}catch{return ''}};
const trusted=u=>/^https:/.test(String(u))&&GOOGLE.has(hostOf(u));
const urlFor=(n,tab)=>'https://docs.fixture.test/sheet?doc='+n+'#gid='+tab;
let w=null;const externals=[],asked=[];
const embed=embedSheets({View:WebContentsView,window:()=>w,partition:()=>PART,openExternal:async url=>{externals.push(url)},notify:()=>{},trusted,urlFor});
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const ses=session.fromPartition(PART);
 const page=req=>{asked.push(req.url);return new Response('<!doctype html><meta charset="utf-8"><title>가상 쪽</title><body>'+hostOf(req.url)+'</body>',{headers:{'content-type':'text/html; charset=utf-8'}})};
 ses.protocol.handle('https',page);
 ses.protocol.handle('http',()=>new Response('',{status:404}));
 w=new BrowserWindow({show:false,width:1100,height:760,webPreferences:{contextIsolation:true,sandbox:true}});
 await w.loadURL('data:text/html,<title>fixture</title>');
 assert.equal((await embed.handle('open',{id,tab:0})).open,true);
 const view=embed.view(),wc=view.webContents;
 const at=host=>()=>hostOf(wc.getURL())===host&&!wc.isLoading();
 const go=(c,url)=>{c.executeJavaScript('location.href='+JSON.stringify(url)+';true',true).catch(()=>{})};
 const open=(c,url,name)=>c.executeJavaScript('(()=>{const p=window.open('+JSON.stringify(url)+','+JSON.stringify(name||'_blank')+',"width=420,height=520");window.__last=p;return !!p})()',true);
 const others=()=>BrowserWindow.getAllWindows().filter(x=>x!==w&&!x.isDestroyed());
 await until(at('docs.fixture.test'),'시트 화면');
 // 시트 화면에서는 새 창을 열지 않는다.
 assert.equal(await open(wc,'https://cert.school.test/popup'),false);assert.equal(others().length,0);
 // 로그인이 풀려 구글 로그인 화면을 거쳐 통합 로그인 화면으로 넘어간다.
 go(wc,'https://accounts.fixture.test/login');await until(at('accounts.fixture.test'),'구글 로그인 화면');
 assert.equal(await open(wc,'https://cert.school.test/popup'),false);assert.equal(others().length,0);
 go(wc,'https://sso.school.test/login');await until(at('sso.school.test'),'통합 로그인 화면');
 assert.equal(embed.snapshot().sso,'sso.school.test');
 // 그 기관 밖의 새 창은 열지 않고 기본 브라우저로 보낸다.
 assert.equal(await open(wc,'https://evil.example/x'),false);
 await until(()=>externals.includes('https://evil.example/x'),'밖의 새 창은 브라우저로');
 assert.equal(others().length,0);assert.equal(embed.snapshot().away,'evil.example');assert.equal(embed.snapshot().popup,undefined);
 // 그 기관의 인증 창은 따로 연다. 대시보드 기능이 없고, 구글 화면과 같은 저장 공간을 쓴다.
 assert.equal(await open(wc,'https://cert.school.test/popup','cert'),true);
 await until(()=>embed.snapshot().popup===1&&others().length===1,'인증 창');
 const pop=others()[0],pc=pop.webContents;
 await until(()=>hostOf(pc.getURL())==='cert.school.test'&&!pc.isLoading(),'인증 창 쪽');
 assert.equal(pc.session,ses);
 const prefs=pc.getLastWebPreferences();
 assert.deepEqual([prefs.sandbox,prefs.contextIsolation,prefs.nodeIntegration,prefs.webSecurity,!!prefs.preload],[true,true,false,true,false]);
 assert.deepEqual(await pc.executeJavaScript('[typeof window.dashApp,typeof window.require,typeof window.process]'),['undefined','undefined','undefined']);
 assert.equal(pop.getParentWindow(),w);
 // 인증 창은 그 기관 안에서만 움직인다. 밖으로 가는 이동과 또 여는 창은 받지 않는다.
 go(pc,'https://evil.example/y');
 await until(()=>externals.includes('https://evil.example/y'),'인증 창의 밖 이동은 브라우저로');
 await wait(300);assert.equal(hostOf(pc.getURL()),'cert.school.test');
 assert.equal(await open(pc,'https://cert.school.test/again'),false);assert.equal(others().length,1);
 go(pc,'https://sso.school.test/confirm');
 await until(()=>hostOf(pc.getURL())==='sso.school.test'&&!pc.isLoading(),'인증 창의 기관 안 이동');
 // 빈 창을 먼저 열고 나중에 주소를 넣는 방식도 같은 제한을 받는다.
 assert.equal(await open(wc,'','later'),true);
 await until(()=>embed.snapshot().popup===2&&others().length===2,'빈 인증 창');
 const blank=others().find(x=>x!==pop),bc=blank.webContents;
 await wc.executeJavaScript('window.__last.location.href="https://evil.example/z";true',true);
 await until(()=>externals.includes('https://evil.example/z'),'빈 창의 밖 이동은 브라우저로');
 await wait(300);assert.notEqual(hostOf(bc.getURL()),'evil.example');
 await wc.executeJavaScript('window.__last.location.href="https://cert.school.test/step";true',true);
 await until(()=>hostOf(bc.getURL())==='cert.school.test','빈 창의 기관 안 이동');
 assert.equal(asked.some(u=>hostOf(u)==='evil.example'),false);
 // 구글 화면으로 돌아오면 로그인은 끝난 것이다. 따로 연 창을 닫고 다시 새 창을 막는다.
 go(wc,urlFor(id,0));await until(at('docs.fixture.test'),'시트로 돌아옴');
 await until(()=>others().length===0&&embed.snapshot().popup===undefined,'인증 창 닫힘');
 assert.equal(embed.snapshot().sso,undefined);
 assert.equal(await open(wc,'https://cert.school.test/popup'),false);assert.equal(others().length,0);
 // ‘.kr’ 바로 아래의 세 글자 기관(abc.kr): 같은 기관의 다른 인증 주소로 가는 이동과 인증 창을 잇는다.
 go(wc,'https://accounts.fixture.test/login');await until(at('accounts.fixture.test'),'구글 로그인 화면(세 글자 기관)');
 go(wc,'https://sso.abc.kr/login');await until(at('sso.abc.kr'),'세 글자 기관의 통합 로그인 화면');
 go(wc,'https://auth.abc.kr/step2');await until(at('auth.abc.kr'),'같은 기관의 다른 인증 주소');
 assert.equal(await open(wc,'https://cert.abc.kr/sign','cert'),true);
 await until(()=>others().length===1&&embed.snapshot().popup===1,'세 글자 기관의 인증 창');
 // 로그인 도중에 ‘다시 열기’를 누르면 인증 창을 닫고 시트를 처음부터 다시 연다.
 await embed.handle('reload');
 await until(()=>others().length===0&&embed.snapshot().popup===undefined,'다시 열 때 인증 창 닫힘');
 await until(at('docs.fixture.test'),'다시 연 시트');
 // 로그인하는 중에 시트 화면을 닫아도 따로 연 창이 남지 않는다.
 go(wc,'https://accounts.fixture.test/login');await until(at('accounts.fixture.test'),'다시 구글 로그인 화면');
 go(wc,'https://sso.school.test/login');await until(at('sso.school.test'),'다시 통합 로그인 화면');
 assert.equal(await open(wc,'https://cert.school.test/popup','cert'),true);
 await until(()=>others().length===1,'다시 인증 창');
 await embed.handle('close');
 await until(()=>others().length===0,'닫을 때 인증 창도 닫힘');
 console.log('PASS sso popup');
 app.exit(0);
}).catch(err=>{console.error(err,externals);app.exit(1)});
