const {app,BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['school:setup','sheet:embed']);
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const p=fs.mkdtempSync(path.join(os.tmpdir(),'wd-audit-'));
app.setPath('userData',p);app.setPath('sessionData',p);
app.on('session-created',s=>s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})));
ipcMain.on('school:state',e=>e.returnValue={mode:'preview'});
ipcMain.handle('update:state',()=>({phase:'dev',currentVersion:app.getVersion()}));
const out=process.env.WD_SHOTS||path.join(p,'shots');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// 격리된 예시 자료에서만 실행합니다. 저장 후 같은 행을 다시 열어 입력값도 확인합니다.
async function checkWeek(w,js,width){
 const info=await js('('+function(){
  const $=id=>document.getElementById(id);
  const entry=document.querySelector('.weekEntry');
  if(!entry.open)entry.querySelector('summary').click();
  const input=(title,when='',where='',owner='',target='')=>{
   for(const [id,v] of Object.entries({wkft:title,wkfm:when,wkfp:where,wkfo:owner,wkfg:target}))$(id).value=v;
   $('wkform').requestSubmit();
  };
  const name='자료 준비 협의 <예시>';
  const long='학교 공동 교육과정 운영을 위한 세부 계획과 학년별 준비 사항 점검 회의';
  input(name,'11:10~12:20','회의실','가람','교직원');
  input(long,'14:00','','나래');
  input('자율 점검');
  const rows=[...document.querySelectorAll('#wkedit .wer2')];
  const find=t=>rows.find(r=>r.querySelector('.event-name').textContent===t);
  // 주간업무 줄은 되풀이되는 ‘이 PC’를 적지 않는다(v0.1.39). 적을 것이 없으면 둘째 줄도 없다.
  for(const [title,detail] of [[name,'11:10~12:20 · 회의실 · 가람 · 교직원'],[long,'14:00 · 나래'],['자율 점검','']]){
   const r=find(title),top=r.querySelector('.event-name'),sub=r.querySelector('.event-info');
   if((sub?.textContent||'')!==detail||(!detail&&sub))throw Error('상세 순서 또는 빈 줄');
   if(sub){
    const a=top.getBoundingClientRect(),b=sub.getBoundingClientRect();
    if(a.bottom>b.top||Math.abs(a.left-b.left)>1)throw Error('제목과 상세 위치');
   }
   if(r.scrollWidth>r.clientWidth+1||r.getBoundingClientRect().right>innerWidth+1)throw Error('긴 제목 넘침');
  }
  find(name).querySelector('.event-info').click();
  if($('wkft').value!==name||$('wkfm').value!=='11:10~12:20'||$('wkfg').value!=='교직원')throw Error('원래 업무 선택');
  $('wkfx').click();
  const tab=document.querySelector('.wktab');
  window.scrollBy(0,tab.getBoundingClientRect().top-86);
  return rows.length;
 }.toString()+')()');
 await wait(230);
 fs.writeFileSync(path.join(out,width+'-weekly-rows.png'),(await w.webContents.capturePage()).resize({width}).toPNG());
 // 두 담당자가 비슷한 이름이어도 '나'라는 글자 하나로 판정하지 않습니다.
 const colors=await js('('+function(){
  const $=id=>document.getElementById(id);
  const add=(title,sec,owner,time,place)=>{
   const day=$('wkfd');day.value=day.options[1].value;
   for(const [id,v] of Object.entries({wkft:title,wkfs:sec,wkfo:owner,wkfm:time,wkfp:place,wkfg:''}))$(id).value=v;
   $('wkform').requestSubmit();
  };
  add('운영 계획 검토','업무','나','09:00','회의실');
  add('교구 정리','업무','나래','10:00','자료실');
  add('업무 협의','출장','나','11:00~12:00','교육지원청');
  add('부서 자료 확인','업무','','13:00','');
  const rows=[...document.querySelectorAll('#wkedit .wer2 .event-lines')];
  const row=t=>rows.find(r=>r.querySelector('.event-name').textContent===t);
  const work=row('운영 계획 검토'),trip=row('업무 협의'),other=row('교구 정리');
  if(work.querySelector('.personal-note')?.textContent!=='내 업무'||trip.querySelector('.personal-note')?.textContent!=='내 출장'||
    other.dataset.personal||row('부서 자료 확인').dataset.personal)throw Error('담당자 판정');
  const day=work.closest('.wed'),items=[day.querySelector('h4'),work.closest('.wes').querySelector('.wesh'),
   trip.closest('.wes').querySelector('.wesh'),work.querySelector('b'),trip.querySelector('b'),other.querySelector('b')];
  const ink=items.map(i=>getComputedStyle(i).color);
  if(new Set(ink).size!==6)throw Error('색상 구분 '+JSON.stringify(ink));
  if(day.scrollWidth>day.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1)throw Error('담당 표시 넘침');
  window.scrollBy(0,day.getBoundingClientRect().top-(innerWidth>700?112:86));
  return ink;
 }.toString()+')()');
 await wait(240);
 fs.writeFileSync(path.join(out,width+'-week-colors.png'),(await w.webContents.capturePage()).resize({width}).toPNG());
 console.log('COLOR',width,colors.join(' / '));
 console.log('WEEK',width,info,'두 줄 표시·빈칸 생략·긴 제목·원래 업무 열기');
}
function audit(){
 const vw=document.documentElement.clientWidth,result={overflow:document.documentElement.scrollWidth-vw,clip:[],overlap:[],small:{},light:{}};
 result.rows={};for(const sel of ['#tabs2 a','#polls .polltools button','.wkvw button','.wktools>*','.calbar .seg2 button']){const bs=[...document.querySelectorAll(sel)].filter(e=>e.offsetWidth);if(bs.length)result.rows[sel]=bs.slice(0,sel.includes('poll')?4:6).map(b=>{let r=b.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),b.scrollWidth>b.clientWidth+1]})}
 const px=e=>e.getBoundingClientRect(),all=[...document.querySelectorAll('body *')].filter(e=>e.offsetWidth>0&&e.offsetHeight>0&&!e.closest('[hidden]')&&(!e.closest('details:not([open])')||e.matches('details:not([open])>summary'))&&getComputedStyle(e).visibility==='visible');
 const key=e=>e.tagName+'#'+(e.id||'')+'.'+e.className.toString().slice(0,32);
 const lum=s=>s.split(/[^0-9.]+/).filter(Boolean).slice(0,3).reduce((a,x,i)=>a+[.2126,.7152,.0722][i]*(x<=10?x/3294.6:((x/255+.055)/1.055)**2.4),0);
 // 내부 목록을 벗어난 행은 실제로 보이는 구간만 비교한다. 스크롤 영역 자체와 다음 버튼의 경계도 별도로 검사한다.
 const home=document.getElementById('homeX');
 if(home?.clientWidth&&home.scrollWidth>home.clientWidth+2)result.clip.push('homeX');
 const tasks=document.querySelector('#homeX .taskScroll'),more=tasks?.nextElementSibling;
 if(tasks?.offsetHeight&&more?.offsetHeight&&px(tasks).bottom>px(more).top+1)result.overlap.push('taskScroll taskBelow');
 const bounds=b=>{
  const r=px(b);
  if(!tasks?.contains(b)||!['auto','scroll'].includes(getComputedStyle(tasks).overflowY))return r;
  const box=px(tasks);
  return {top:Math.max(box.top,r.top),bottom:Math.min(box.bottom,r.bottom),left:r.left,right:r.right};
 };
 const btns=all.filter(e=>e.matches('button,a,select,summary,input[type="submit"]'));
 const rects=new Map(btns.map(b=>[b,bounds(b)]));
 for(const [i,b] of btns.entries()){
  const r=rects.get(b),k=key(b);
  if(b.offsetHeight<30&&vw<701)result.small[k]=(result.small[k]||0)+1;
  if((b.scrollWidth>b.clientWidth+3||b.scrollHeight>b.clientHeight+3)&&getComputedStyle(b).display!=='inline'&&getComputedStyle(b).overflow!=='visible'&&!b.closest('.scrollx,.mnav,.wkt,.ownwrap'))result.clip.push(k);
  for(const c of btns.slice(i+1)){
   if(b.contains(c)||c.contains(b)||b.closest('header,aside,#side,#mtop2,.mnav')||c.closest('header,aside,#side,#mtop2,.mnav'))continue;
   const z=rects.get(c);
   if(Math.min(r.right,z.right)-Math.max(r.left,z.left)>3&&Math.min(r.bottom,z.bottom)-Math.max(r.top,z.top)>3)result.overlap.push(k+' '+key(c));
  }
 }
 for(const el of all){
  if(el.children.length||!el.textContent.trim()||!el.matches('p,span,b,a,button,label,div,h1,h2,h3,h4,small,summary,th,td'))continue;
  let bg='white';
  for(let e=el;e;e=e.parentElement){const c=getComputedStyle(e).backgroundColor;if(c.startsWith('rgb(')){bg=c;break}}
  const c=getComputedStyle(el),x=lum(c.color),y=bg==='white'?1:lum(bg);
  const contrast=(Math.max(x,y)+.05)/(Math.min(x,y)+.05);
  if(contrast<4.5&&parseFloat(c.fontSize)<18){
   const k=key(el)+' '+c.color+' '+contrast.toFixed(1);result.light[k]=(result.light[k]||0)+1;
  }
 }
 return result;
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const report={};
 const menu=fs.readFileSync('app/index.html','utf8').split('const MENU=')[1].split('];')[0]+']';
 const pages=[...menu.matchAll(/\['([a-z0-9-]+)','[^']*','[^']*'/g)].map(m=>m[1]).filter(x=>!['home-layout','set-accounts'].includes(x));
 if(!pages.includes('home')||!pages.includes('req-poll')||!pages.includes('sched-cal'))throw Error('메뉴 확인 필요');
 for(const width of [1366,390,320]){
  const w=new BrowserWindow({width,height:855,show:false,useContentSize:true,webPreferences:{partition:'audit-'+width,contextIsolation:true,sandbox:true,preload:path.resolve('app/preload.cjs')}});
  const js=code=>w.webContents.executeJavaScript(code);
  await w.loadFile(path.resolve('app/index.html'));
  for(const id of pages){
   if(width!==1366&&id!=='home')await js("(()=>{let b=document.createElement('button');b.hidden=true;b.dataset.mgo='"+id+"';document.body.append(b);b.click();b.remove()})()");
   else await js("location.hash='"+id+"'");
   await wait(190);
   await js('window.scrollTo(0,0)');await wait(110);
   const idw=width+'-'+id;
   if(id==='req-poll'){
    await js("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>window.sampleText=t}});window.confirm=()=>false;document.querySelector('[data-pcopy]').click();true");
    await wait(80);
    if(!await js("window.sampleText?.includes('가능')&&document.querySelector('[data-pmsg]').textContent.includes('복사했어요')"))throw Error('복사 실패');
    if(!await js("(()=>{const b=document.querySelector('[data-pdel]');b.click();return b.isConnected})()"))throw Error('취소 실패');
    console.log('FLOW',width,'결과 복사 1회, 삭제 취소 유지');
    await js("document.querySelector('[data-pmsg]').textContent='';true");
   }
   if(id==='sched-cal'){
    const click=s=>js('document.querySelector('+JSON.stringify(s)+').click();true');
    await click('[data-cv=month]');await click('#next');await click('#today');await click('[data-cv=week]');
    if(!await js("document.querySelector('[data-cv=week]').getAttribute('aria-pressed')==='true'"))throw Error('전환 실패');
    await js("document.getElementById('drop').focus();true");await wait(90);
    if(!await js("document.getElementById('extract').offsetWidth>0"))throw Error('일정 추출 단추');
    await js("document.activeElement.blur();window.scrollTo(0,0);true");await wait(150);
   }
   if(id==='home'&&width<701){
    const widths=await js(`[...document.querySelectorAll('#mapp .mtodo .tk>a[data-openpoll]')].filter(a=>a.offsetWidth).map(a=>{
     const row=a.parentElement,t=row.querySelector('.tt').getBoundingClientRect();
     return t.width>=row.clientWidth/2&&t.right<=a.getBoundingClientRect().left+1;
    })`);
    if(!widths.length||!widths.every(Boolean))throw Error(idw+' 참여 조사 제목과 답하기 너비');
   }
   if(id==='data-folder'&&width<701){
    const names=await js(`[...document.querySelectorAll('#files .fdir .fopen')].filter(b=>b.offsetWidth).map(b=>b.offsetWidth/b.parentElement.clientWidth)`);
    if(!names.length||names.some(n=>n<.8))throw Error(idw+' 폴더 이름 너비');
   }
   if(id==='data-budget'&&!await js("document.querySelectorAll('#balanceTop .amount strong').length===2"))throw Error(idw+' 업무·학급 잔액 구분');
   report[idw]=await js('('+audit.toString()+')()');
   const img=await w.webContents.capturePage();
   fs.writeFileSync(path.join(out,idw+'.png'),img.resize({width}).toPNG());
   if(id==='data-folder'){
    await js('('+function(){
     const names=[...document.querySelectorAll('#files .file .tt')].filter(e=>e.offsetWidth).map(e=>e.getBoundingClientRect().left);
     if(names.length<2||Math.max(...names)-Math.min(...names)>1)throw Error('폴더와 파일명 시작 위치 '+names.join(','));
     for(const el of document.querySelectorAll('#side [aria-current=page],#folderTree .fnLine:has([aria-current])')){
      const css=getComputedStyle(el);
      if(el.offsetWidth&&(css.boxShadow.includes('inset')||parseFloat(css.borderLeftWidth)>1))throw Error('선택한 줄 왼쪽 강조선');
     }
     const toggle=document.getElementById('folderNavToggle');
     if(toggle.offsetWidth)toggle.click();
     const child=document.querySelector('#folderTree ul ul .fnArrow');
     if(!child?.offsetWidth)throw Error('폴더 펼치기 없음');
     child.focus();child.click();
     if(!document.activeElement.matches('.fnArrow[aria-expanded=true]'))throw Error('펼친 뒤 초점');
     if(!document.querySelector('#fcrumb').innerText.includes('2026 업무 공유 폴더')||document.querySelector('#fcrumb [data-fup]'))throw Error('펼치기만 했는데 폴더 이동');
    }+')()');
    await wait(120);
    const key=idw+'-tree';
    report[key]=await js('('+audit.toString()+')()');
    fs.writeFileSync(path.join(out,key+'.png'),(await w.webContents.capturePage()).resize({width}).toPNG());
    await js('('+function(){
     const $=s=>document.querySelector(s),toggle=$('#folderNavToggle');
     const open=()=>{if(toggle.offsetWidth&&toggle.getAttribute('aria-expanded')==='false')toggle.click()};
     const go=name=>{
      open();
      const item=[...document.querySelectorAll('#folderTree .fnName')].find(b=>b.textContent===name);
      if(!item?.offsetWidth)throw Error(name+' 폴더 없음');
      item.click();
      if($('#folderTree [aria-current]').textContent!==name||$('#fcrumb [aria-current]').textContent!==name||$('#fq').value)throw Error(name+' 선택·경로·검색 초기화');
      if(toggle.offsetWidth&&$('#folderTree').offsetWidth)throw Error('좁은 창의 폴더 목록 닫기');
     };
     $('#folderTree ul ul .fnArrow').click();
     if($('#folderTree ul ul ul'))throw Error('접기 실패');
     $('#folderTree ul ul .fnArrow').click();
     $('#fq').value='검색어';$('#fq').dispatchEvent(new Event('input'));
     go('영상·사진');
     if(document.querySelectorAll('#fcrumb [data-fup]').length!==2)throw Error('세 단계 경로');
     $('#files [data-fup]').click();
     if($('#folderTree [aria-current]').textContent!=='졸업식'||!$('#files').innerText.includes('좌석 배치'))throw Error('위 폴더로 이동');
     go('학년말 업무');
     if(!$('#files').innerText.includes('성적 처리')||$('#files').innerText.includes('좌석 배치'))throw Error('다른 폴더의 파일');
     go('2학기 평가 파일 제출');
     if($('#fcrumb [data-fup]'))throw Error('다른 등록 위치로 이동');
    }+')()');
   }
  }
  if(width!==1366){
   await js("document.querySelector('#mback').click();true");
   for(const k of ['today','sched','todo','all']){
    await js("document.querySelector('[data-mtab="+k+"]').click();true");await wait(120);
    const name=width+'-phone-'+k;
    report[name]=await js('('+audit.toString()+')()');
    fs.writeFileSync(path.join(out,name+'.png'),(await w.webContents.capturePage()).resize({width}).toPNG());
   }
  }
  if(width<701)await js("document.querySelector('[data-mtab=all]').click();document.querySelector('[data-mgo=sched-week]').click();true");
  else await js("location.hash='sched-week'");
  await wait(240);
  await checkWeek(w,js,width);
  w.destroy();fs.writeFileSync(path.join(out,'audit.json'),JSON.stringify(report,null,1));console.log(width,Object.keys(report).length);
 }
 for(const [key,r] of Object.entries(report)){
  if(r.overflow>1||r.clip.length||r.overlap.length)throw Error(key+' 레이아웃 점검 필요');
  if(key.startsWith('1366-'))continue;
  for(const [sel,boxes] of Object.entries(r.rows)){
   // 주간업무 도구는 ‘내 것만’이 더해져 320 폭에서 두 줄이 된다(v0.1.38). 나머지는 한 줄이어야 한다.
   const lines=new Set(boxes.map(b=>b[1])).size;
   if(boxes.some(b=>b[4]||b[3]<44)||lines>(sel==='.wktools>*'&&key.startsWith('320-')?2:1))throw Error(key+' '+sel+' 한 줄·터치 크기 확인');
  }
 }
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
