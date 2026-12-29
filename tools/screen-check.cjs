// 실제 Chromium으로 화면을 그려 캡처 + 깨짐 자동 검사
const {app,BrowserWindow,ipcMain}=require('electron');const fs=require('fs');
// 기존 설치판과 별도인 메모리 세션에서 예시 자료만 확인합니다.
ipcMain.on('school:state',e=>{ e.returnValue={mode:process.env.LOGIN_SCREEN==='1'?'gate':'local'} });
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:app.getVersion()}));
const MODE=process.env.MODE||'pc';const W=+process.env.WIDTH||(MODE==='phone'?390:1366),H=MODE==='phone'?844:860;
const OUT=require('path').join(__dirname,'..','shots',MODE+(process.env.WIDTH||''));fs.mkdirSync(OUT,{recursive:true});
const html=fs.readFileSync(require('path').join(__dirname,'..','app','index.html'),'utf8');
const src=html.slice(html.indexOf('const MENU=['));const MENU=eval(src.slice(11,src.indexOf('];')+1));
const loginOnly=process.env.LOGIN_SCREEN==='1';
const views=loginOnly?['login']:(process.env.VIEWS?process.env.VIEWS.split(','):['home',...MENU.flatMap(g=>g[2].filter(x=>!x[3]).map(x=>x[0]))]);
const CHECK=`(()=>{const out=[];const vw=document.documentElement.clientWidth;
 const vis=e=>{const r=e.getBoundingClientRect();if(!r.width||!r.height)return false;const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[hidden]')};
 const sel=s=>{let p=[];for(let e=s;e&&e!==document.body&&p.length<3;e=e.parentElement)p.unshift(e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\\s+/)[0]:''));return p.join('>')};
 if(document.documentElement.scrollWidth>vw+2)out.push('PAGE-OVERFLOW '+document.documentElement.scrollWidth);
 for(const e of document.querySelectorAll('body *')){if(!vis(e)||e.closest('script,style,svg'))continue;const t=(e.innerText||'').trim();
  if(e.children.length===0&&t&&t.length<=8){const lh=parseFloat(getComputedStyle(e).lineHeight)||parseFloat(getComputedStyle(e).fontSize)*1.4;const rects=[...(()=>{const r=document.createRange();r.selectNodeContents(e);return r.getClientRects()})()];const lines=new Set(rects.map(r=>Math.round(r.top))).size;if(lines>1)out.push('WRAP '+JSON.stringify(t)+' @ '+sel(e))}
  const r=e.getBoundingClientRect();if(r.right>vw+2&&!e.closest('.cardtbl,.wkt,#stable,[style*="overflow"],.scrollx,.tabs2,.mnav,#tabs2,.subnav')){const ov=getComputedStyle(e.parentElement||e).overflowX;if(ov==='visible')out.push('OFFSCREEN '+JSON.stringify(t.slice(0,20))+' right='+Math.round(r.right)+' @ '+sel(e))}
  if(['BUTTON','A'].includes(e.tagName)&&t&&t.length<=12){const rs=[...e.getClientRects()];if(e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).overflow!=='visible')out.push('CLIPPED '+JSON.stringify(t)+' @ '+sel(e))}}
 return [...new Set(out)].slice(0,25)})()`;
app.whenReady().then(async()=>{const w=new BrowserWindow({width:W,height:H,show:false,webPreferences:{offscreen:false,partition:'screen-check',contextIsolation:true,sandbox:true,preload:require('path').join(__dirname,'..','app','preload.cjs')}});w.setContentSize(W,H);
 await w.loadFile(require('path').join(__dirname,'..','app','index.html'));await new Promise(r=>setTimeout(r,1500));
 // 학교에 연결하지 않은 PC는 로그인 카드가 먼저 뜬다. 카드를 넘겨야 뒤의 화면을 점검할 수 있다.
 if(!loginOnly){await w.webContents.executeJavaScript(`(()=>{const b=document.getElementById('lglocal');if(b&&!document.getElementById('loginx').hidden)b.click()})()`);await new Promise(r=>setTimeout(r,300))}
 const report={};
 for(const v of views){
  if(!loginOnly&&MODE==='phone'&&v!=='home'){await w.webContents.executeJavaScript(`(()=>{const b=document.createElement('button');b.dataset.mgo=${JSON.stringify(v)};b.style.display='none';document.body.appendChild(b);b.click();b.remove()})()`)}
  else if(!loginOnly)await w.webContents.executeJavaScript(`location.hash=${JSON.stringify(v)}`);
  await new Promise(r=>setTimeout(r,500));if(process.env.PRE){await w.webContents.executeJavaScript(process.env.PRE);await new Promise(r=>setTimeout(r,400))}await w.webContents.executeJavaScript('window.scrollTo(0,0)');
  const issues=await w.webContents.executeJavaScript(CHECK);report[v]=issues;
  const h=await w.webContents.executeJavaScript('Math.min(document.documentElement.scrollHeight,6000)');w.setContentSize(W,h);await new Promise(r=>setTimeout(r,250));
  const img=await w.webContents.capturePage();fs.writeFileSync(`${OUT}/${v}.png`,img.toPNG());w.setContentSize(W,H)}
 if(!loginOnly&&MODE==='phone'){for(const t of ['today','sched','todo','all']){await w.webContents.executeJavaScript(`(()=>{const b=document.querySelector('#mtop2 button, [data-mback]');b&&b.click()})()`).catch(()=>{});
   await w.webContents.executeJavaScript(`location.hash='home';(document.querySelector('[data-mtab="${t}"]')||{click(){}}).click()`);await new Promise(r=>setTimeout(r,400));
   report['m-'+t]=await w.webContents.executeJavaScript(CHECK);const h=await w.webContents.executeJavaScript('Math.min(document.documentElement.scrollHeight,6000)');w.setContentSize(W,h);await new Promise(r=>setTimeout(r,250));fs.writeFileSync(`${OUT}/m-${t}.png`,(await w.webContents.capturePage()).toPNG());w.setContentSize(W,H)}}
 fs.writeFileSync(OUT+'/report.json',JSON.stringify(report,null,1));
 for(const [k,v] of Object.entries(report))if(v.length)console.log('## '+k+'\n  '+v.join('\n  '));console.log('DONE');app.exit(0)});
