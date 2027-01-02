'use strict';
// npx --no-install electron tests/electron-budget.cjs
// 가상으로 그린 에듀파인 품의 화면과 예산세부항목 명세서를 캡처해, 프로그램의 실제 읽기 경로로
// 예산 칸이 채워지는지 봅니다. 예시초등학교·(주)예시상사 같은 가상 자료만 씁니다.
const assert=require('node:assert/strict');
const {BrowserWindow,ipcMain}=require('electron');
// 이 검사가 일부러 준비하지 않은 연결 통로. 그 밖의 통로가 준비되지 않은 채 불리면 검사가 실패한다.
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const {exercise}=require('./electron-teacher.cjs');
const {readTable,readGrid,readBudgetCells}=require('../app/read-capture.cjs');
ipcMain.handle('dash:read-table',async(_,pixels,w,h)=>{const g=await readGrid(pixels,w,h);if(process.env.SHOW)console.log('GRID',JSON.stringify(g));return g});
const {readBudget}=require('../app/budget-capture.cjs');
let mockLedger=false,mockFields=null;
ipcMain.handle('dash:read-budget',async(_,pixels,w,h)=>{
 if(mockFields)return {text:'가상 품의 화면 값',fields:mockFields};
 if(Array.isArray(mockLedger))return {text:'가상 예산표 값',ledger:mockLedger};
 if(mockLedger)return {text:'가상 예산표 값',ledger:[{n:'모의 사업',b:8000,x:1000,left:7000,top:0,bottom:.2,unit:'가상 묶음',project:'가상 항목'},{n:'모의 사업 둘',b:null,x:null,left:0,top:.2,bottom:.4},{n:'추가 집행',b:240000,x:286000,left:-46000,top:.4,bottom:.6}]};
 // 프로그램 본체와 같은 길(readBudget)로 읽는다. 읽힌 표는 어긋났을 때 찍어 보려고 따로 잡아 둔다.
 let table=null;const out=await readBudget(pixels,w,h,{readTable:async(...a)=>table=await readTable(...a),readGrid,readBudgetCells});
 // 명세서에서 사업 이름을 못 뽑았으면 읽힌 표를 찍어 둔다(글꼴이 다른 Windows에서 어긋난 까닭을 보려는 것).
 if(out?.fields?.kind==='명세서'&&!out.fields.bizNames.length)console.log('ROWS',JSON.stringify((table.rows||[]).map(r=>r.map(c=>[c.t,Math.round(c.x),Math.round(c.y)]))),
  'DIGITS',JSON.stringify((table.digits||[]).flat().map(c=>[c.t,Math.round(c.x),Math.round(c.y)])));
 return out});
const css=`body{margin:0;background:#fff;font:13px 'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#222}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #c8c8c8;padding:5px 8px;height:18px}
.lab{background:#eef3e6;text-align:right;width:90px}.dark th{background:#555;color:#fff;font-weight:600}.num{text-align:right}
.sum td{background:#dbe7f3;font-weight:600}.gray th{background:#bdbdbd;font-weight:400}h2{text-align:center;font:600 24px serif;margin:12px 0}`;
const proposal=`<table><tr><td class=lab>* 회계연도</td><td>2027</td><td class=lab>품의번호</td><td>00412</td><td class=lab>진행상태</td><td>원인행위</td></tr>
<tr><td class=lab>* 제목</td><td colspan=5>2027학년도 과학 실험 재료 구입(4학년)</td></tr>
<tr><td class=lab>* 개요</td><td colspan=5>1. 관련: 예시초등학교-1234(2027.4.2.)<br>2. 과학 실험 재료를 다음과 같이 구입하고자 합니다.<br>&nbsp; 가. 품목: 실험 재료<br>&nbsp; 나. 금액: 금135,400원(일십삼만오천사백원)<br>&nbsp; 다. 구매처: (주)예시상사</td></tr>
<tr><td class=lab>* 요구일자</td><td>2027-04-12</td><td class=lab>* 완료요구일자</td><td>2027-05-12</td><td class=lab>보조금지출여부</td><td>아니오</td></tr></table>
<p style="margin:14px 4px 6px">예산내역</p>
<table><tr class=dark><th>상태</th><th>세부사업</th><th>세부사업잔액</th><th>세부항목</th><th>원가통계비목</th><th>산출내역</th><th>예산현액</th><th>예산잔액</th><th>요구금액</th></tr>
<tr><td></td><td>과학교육운영</td><td class=num>1,864,600</td><td>과학실험 활성화</td><td>교육운영비</td><td>실험 재료 구입</td><td class=num>2,000,000</td><td class=num>1,864,600</td><td class=num>135,400</td></tr>
<tr class=sum><td></td><td colspan=5 style="text-align:center">합계</td><td class=num>2,000,000</td><td class=num>1,864,600</td><td class=num>135,400</td></tr></table>`;
const statement=`<h2>예산세부항목 명세서</h2>
<table><tr class=gray><th>정책사업</th><th>단위사업</th><th>세부사업</th><th rowspan=2>원인행위금액</th><th rowspan=2>지출결의금액</th></tr>
<tr class=gray><th>목</th><th>세목</th><th>원가통계비목</th></tr>
<tr><td>기본적 교육활동</td><td>교과 활동</td><td>과학교육운영</td><td rowspan=2 class=num>135,400</td><td rowspan=2 class=num>135,400</td></tr>
<tr><td>학교운영비</td><td>교육운영비</td><td>교육운영비</td></tr>
<tr><td colspan=3 style="text-align:center">합 계</td><td class=num>135,400</td><td class=num>135,400</td></tr></table>
<h2>기 타 명 세 서</h2>
<table><tr class=gray><th>수령인구분</th><th>수령인명</th><th>내용</th><th>지급액</th><th>비고</th><th>확인</th></tr>
<tr><td>통합거래처</td><td>(주)예시상사</td><td>실험 재료</td><td class=num>135,400</td><td></td><td></td></tr>
<tr><td colspan=3 style="text-align:center">합 계</td><td class=num>135,400</td><td></td><td></td></tr></table>`;
const status=`<h2>예산 집행 현황</h2><table><tr class=gray><th>연번</th><th>세부사업</th><th>예산현액</th><th>집행액</th><th>잔액</th><th>비고</th></tr>
<tr><td>1</td><td>과학교육운영</td><td class=num>2,100,000</td><td class=num>135,400</td><td class=num>1,964,600</td><td></td></tr>
<tr><td>2</td><td>독서교육</td><td class=num>500,000</td><td></td><td class=num>500,000</td><td></td></tr>
<tr><td>3</td><td>체육교육운영</td><td class=num>1,200,000</td><td class=num>450,000</td><td class=num>750,000</td><td></td></tr>
<tr class=sum><td colspan=2 style="text-align:center">합계</td><td class=num>3,800,000</td><td class=num>585,400</td><td class=num>3,214,600</td><td></td></tr></table>`;
// 사업 이름이 길어 칸 안에서 두 줄로 꺾인 명세서. 학교에서 쓰는 화면 배율(125%, 150%)로도 그려 본다.
const folded=statement.replace('<td>과학교육운영</td>','<td>기초학력 향상 지원<br>맞춤형 교육활동 운영</td>');
// 가상 화면을 그려 실제 화면 크기의 PNG로 만든다. zoom은 화면 배율이다.
async function capture(html,width,height,zoom=1){
 width=Math.round(width*zoom);height=Math.round(height*zoom);
 const w=new BrowserWindow({show:false,useContentSize:true,width,height,enableLargerThanScreen:true,webPreferences:{sandbox:true,partition:'budget-draw'}});
 try{
  await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<meta charset=utf-8><style>'+css+'</style>'+html));
  w.webContents.setZoomFactor(zoom);
  await new Promise(r=>setTimeout(r,250));
  return (await w.webContents.capturePage()).resize({width}).toPNG().toString('base64');
 }finally{w.destroy()}
}
exercise('budget',async({js,load,width,goto,wait,click,shot,today})=>{
 const shots={proposal:await capture(proposal,1500,330),statement:await capture(statement,800,380)};
 await load();await wait(300);
 if(await js('document.getElementById("intro").open'))await click('#introOK');
 const open=async()=>{
  if(await js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await click('[data-pcview]');await wait(160)}
  await goto('data-budget');
 };
 await open();
 // 예산 사업 두 개를 화면에서 적어 둔다.
 for(const [name,money] of [['과학교육운영','2,000,000'],['독서교육','500,000']]){
  await js(`(()=>{const f=document.querySelector('[data-bnew=work]');f.elements.n.value=${JSON.stringify(name)};f.elements.b.value=${JSON.stringify(money)};f.requestSubmit();return true})()`);
  await wait(150);
 }
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 assert.deepEqual((await state()).bud.items.map(x=>x.name),['과학교육운영','독서교육']);
 const feed=async png=>{
  await js(`(async()=>{const bytes=Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0));const d=new DataTransfer();
   d.items.add(new File([bytes],'capture.png',{type:'image/png'}));const i=document.getElementById('spfile');i.files=d.files;i.dispatchEvent(new Event('change'));return true})()`);
  // 글자 읽기는 몇 초 걸린다. 앞 캡처의 칸이 지워진 뒤 새 칸이 나올 때까지 기다린다.
  for(let i=0;i<300&&!await js('!!document.querySelector("#spconf [data-sp=title]")');i++)await wait(200);
  assert.ok(await js('!!document.querySelector("#spconf [data-sp=title]")'),await js('document.getElementById("spmsg").textContent'));
 };
 const field=k=>js('document.querySelector("#spconf [data-sp='+k+']").value');
 // 띄어쓰기는 글꼴에 따라 조금 다르게 읽힌다. 글자가 맞는지만 본다.
 const tight=t=>String(t).replace(/\s/g,'');
 // 1. 품의 화면
 await feed(shots.proposal);
 assert.match(await js('document.getElementById("spmsg").textContent'),/에듀파인 품의 화면에서 내용을 뽑았어요/);
 assert.equal(tight(await field('title')),'2027학년도과학실험재료구입(4학년)');
 assert.equal(await field('biz'),'work|과학교육운영');
 assert.equal(await field('amt'),'135,400');
 assert.equal(await field('date'),'2027-04-12');
 const help=await js('document.querySelector("#spconf p.small").textContent');
 assert.match(help,/예산현액 2,000,000원/);assert.match(help,/예산잔액 1,864,600원/);
 await shot('proposal','#spconf');
 const checkFields=async title=>assert.deepEqual([tight(await field('title')),await field('biz'),await field('amt'),await field('date')],
  [title,'work|과학교육운영','135,400','2027-04-12']);
 assert.ok(await js('!!document.querySelector("#spRaw details:not([open])")&&!document.querySelector("#spansgo")'));
 const originalTitle=await field('title');
 const change=(k,v)=>js(`(()=>{const e=document.querySelector('[data-sp=${k}]');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
 await checkFields(tight(originalTitle));
 await change('title','수정 / 재료');await change('amt','135,300');
 assert.equal(await field('amt'),'135,300');
 await change('amt','135,400');await checkFields('수정/재료');
 await change('title',originalTitle);await checkFields(tight(originalTitle));
 // 품의 화면의 구매처도 사용처로 읽는다.
 assert.equal(await field('who'),'(주)예시상사');
 const before=(await state()).spends.length;
 await click('#spgo');await wait(250);
 const kept=await state();assert.equal(kept.spends.length,before+1);
 assert.deepEqual([tight(kept.spends[0].title),kept.spends[0].biz,kept.spends[0].amt,kept.spends[0].date,kept.spends[0].how],
  ['2027학년도과학실험재료구입(4학년)','과학교육운영',135400,'2027-04-12','캡처']);
 assert.equal(kept.ui.spBiz['과학교육운영'],'work|과학교육운영');
 assert.match(await js('document.querySelector(".splog tbody tr").textContent'),/135,400/);
 await shot('registered','.splog');
 console.log('PASS',width,'품의 화면 캡처 → 건명·사업·금액·날짜 → 넣기');
 // 2. 예산세부항목 명세서. 선생님이 전에 고른 사업 짝을 기억해 다음에는 미리 골라 준다.
 await feed(shots.statement);
 assert.match(await js('document.getElementById("spmsg").textContent'),/예산세부항목 명세서에서 내용을 뽑았어요/);
 // 글꼴에 따라 사업 이름이 다르게 읽힐 수 있어, 읽힌 이름을 찍어 둔다(Windows에서 어긋났을 때 볼 것).
 console.log('BIZ',width,await js('JSON.stringify([...document.querySelectorAll("#spconf small,#spconf p.small")].map(n=>n.textContent.trim().slice(0,160)))'));
 assert.equal(tight(await field('title')),'실험재료');
 assert.equal(await field('amt'),'135,400');
 assert.equal(await field('biz'),'work|과학교육운영');
 assert.equal(await field('date'),today);
 assert.match(await js('document.querySelector("#spconf p.small").textContent'),/명세서에는 날짜가 없어 오늘 날짜를 넣었어요/);
 // 선생님이 사업을 다른 것으로 고쳐 넣으면 그 짝을 기억해, 같은 사업이 적힌 캡처는 다음부터 고친 사업으로 골라 준다.
 await js(`(()=>{const b=document.querySelector('#spconf [data-sp=biz]');b.value='work|독서교육';b.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
 await wait(120);await click('#spgo');await wait(250);
 assert.equal((await state()).ui.spBiz['과학교육운영'],'work|독서교육');
 await feed(shots.statement);
 assert.equal(await field('biz'),'work|독서교육');
 assert.match(tight(await js('document.querySelector("#spconf p.small").textContent')),/수령인\(주\)예시상사/);
 await shot('statement','#spconf');
 console.log('PASS',width,'명세서 캡처 → 내용·수령인·금액, 고친 사업 기억');
 // 3. 화면 배율 125%·150%와 두 줄로 꺾인 사업 이름
 if(width===1366)for(const [name,html,zoom,want] of [['배율 125%',statement,1.25,'과학교육운영'],['배율 150%',statement,1.5,'과학교육운영'],['꺾인 이름',folded,1,'기초학력향상지원맞춤형교육활동운영'],['꺾인 이름 125%',folded,1.25,'기초학력향상지원맞춤형교육활동운영']]){
  await js('window.confirm=()=>true;true');
  await click('#spno');await feed(await capture(html,800,420,zoom));
  const got=tight(await js('[...document.querySelectorAll("#spconf small")].map(n=>n.textContent).join(" ")'));
  console.log('BIZ',name,got.slice(0,200));
  assert.ok(got.includes('품의서에적힌사업·'+want),name+' '+got.slice(0,200));
  assert.equal(await field('amt'),'135,400',name);
 }
 // 4. 사업별 예산표 캡처: 사업마다 배정액·집행액을 뽑고, 확인한 뒤 한 번에 넣는다. 집행액이 빈 줄도 옆 칸 금액으로 채우지 않는다.
 if(width!==1366)return;
 await click('#spno');const table=await capture(status,1000,330);await js('window.confirm=()=>true;true');
 await js(`(async()=>{const bytes=Uint8Array.from(atob('${table}'),c=>c.charCodeAt(0));const d=new DataTransfer();
  d.items.add(new File([bytes],'status.png',{type:'image/png'}));const i=document.getElementById('spfile');i.files=d.files;i.dispatchEvent(new Event('change'));return true})()`);
 for(let i=0;i<300&&!await js('!!document.getElementById("budgo")||!!document.querySelector("#spconf [data-sp=title]")');i++)await wait(200);
 const seen=await js('[...document.querySelectorAll("#spconf tr")].slice(1).map(r=>[...r.querySelectorAll("input")].slice(2).map((e,i)=>i?e.value?e.value+"원":"?":e.value))'),said=await js('document.getElementById("spmsg").textContent');
 console.log('예산표',JSON.stringify(seen),said);
 // 글꼴에 따라 숫자가 잘못 읽힐 수 있다. 잘못 읽힌 줄은 틀린 금액 대신 빈칸으로 나와야 한다.
 const want={과학교육운영:['2,100,000원','135,400원'],독서교육:['500,000원','0원'],체육교육운영:['1,200,000원','450,000원']};
 assert.equal(seen.length,3,said);
 for(const [n,b,x] of seen){if(b!=='?')assert.deepEqual([b,x],want[tight(n)]||[b,x],n)}
 assert.ok(seen.some(r=>r[1]!=='?'));
 await shot('budget-table','#spconf');
 // 비워 둔 줄은 원본을 보고 적으면 함께 들어간다.
 await js(`(()=>{const want=${JSON.stringify(want)};for(const r of document.querySelectorAll('#spconf tr')){const I=r.querySelectorAll('input');if(I.length&&!I[3].value)want[I[2].value.replace(/\\s/g,'')].forEach((v,i)=>I[i+3].value=v)}return true})()`);
 await click('#budgo');await wait(200);
 const items=(await state()).bud.items;
 assert.deepEqual(items.filter(x=>['과학교육운영','독서교육'].includes(x.name)).map(x=>[x.name,x.b]),[['과학교육운영',2100000],['독서교육',500000]],'같은 이름의 사업은 하나로 바뀐다');
 assert.equal(items.length,3);
 mockLedger=true;
 try{
  await js(`(()=>{const bytes=Uint8Array.from(atob('${shots.proposal}'),c=>c.charCodeAt(0));const d=new DataTransfer();
   d.items.add(new File([bytes],'ledger.png',{type:'image/png'}));document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));return true})()`);
  for(let i=0;i<40&&!await js('!!document.getElementById("ledgerAdd")');i++)await wait(100);
  // 세 금액이 맞는 새 사업만 미리 선택되고(예산을 넘긴 줄과 금액을 못 읽은 줄은 비워 둔다), 읽힌 묶음 이름이 채워져 있다.
  assert.deepEqual(await js('[...document.querySelectorAll("#ledgerReview fieldset")].map(f=>[f.querySelector("input[type=checkbox]").checked,f.querySelector("[data-unit]").value,f.querySelector("[data-project]").value])'),
   [[true,'가상 묶음','가상 항목'],[false,'',''],[false,'','']]);
  assert.match(await js('document.getElementById("spmsg").textContent'),/금액이 맞는 새 사업만 미리 선택했어요/);
  const setLeft=v=>js('document.querySelector("#ledgerReview fieldset .ledgerEdit label:last-child input").value="'+v+'"');
  await js(`(()=>{const d=new DataTransfer(),i=document.getElementById('spfile');
   for(const name of ['sheet2.png','sheet3.png'])d.items.add(new File([Uint8Array.from(atob('${shots.proposal}'),c=>c.charCodeAt(0))],name,{type:'image/png'}));
   i.files=d.files;i.dispatchEvent(new Event('change'));return true})()`);
  assert.match(await js('document.getElementById("spQueue").textContent'),/2개 대기/);
  assert.equal(await js('document.querySelector("#spRaw pre").textContent'),'가상 예산표 값');
  await setLeft(10);await click('#ledgerAdd');assert.equal((await state()).bud.items.length,3);
  await setLeft(7000);await click('#ledgerAdd');
  assert.equal((await state()).bud.items.length,4);
  assert.deepEqual([(await state()).bud.items.at(-1).name,(await state()).bud.items.at(-1).x0],['가상 묶음 › 가상 항목 › 모의 사업',1000]);
  for(let i=0;i<40&&!await js('!!document.getElementById("ledgerAdd")');i++)await wait(100);
  assert.match(await js('document.getElementById("spQueue").textContent'),/sheet2.png/);
  await click('#ledgerReview fieldset:last-of-type input[type=checkbox]');await click('#ledgerAdd');
  assert.equal((await state()).bud.items.at(-1).x0,286000);
  for(let i=0;i<40&&!await js('!!document.getElementById("ledgerAdd")');i++)await wait(100);
  assert.match(await js('document.getElementById("spQueue").textContent'),/sheet3.png/);
  await click('#ledgerCancel');
  assert.equal(await js('document.getElementById("spQueue").textContent'),'');
  await js(`(()=>{const d=new DataTransfer(),i=document.getElementById('workCaptureFile');
   d.items.add(new File([Uint8Array.from(atob('${shots.proposal}'),c=>c.charCodeAt(0))],'work.png',{type:'image/png'}));
   i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  for(let i=0;i<40&&!await js('!!document.getElementById("ledgerAdd")');i++)await wait(100);
  assert.ok(await js('!!document.getElementById("ledgerAdd")'));
  assert.equal(await js('document.querySelectorAll("#ledgerReview input:checked").length'),0,'기존 사업과 불확실한 금액은 미선택');
  await click('#ledgerCancel');
 }finally{mockLedger=false}
 for(const [project,leaf,b] of [['수학여행','강사비',50000],['수학여행','여비',20000],['어울림','강사비',80000]]){
  await js(`(()=>{const f=document.querySelector('[data-bnew=work]');f.querySelector('[data-unit]').value='체험활동';f.querySelector('[data-project]').value='${project}';f.elements.n.value='${leaf}';f.elements.b.value='${b}';f.requestSubmit();return true})()`);
 }
 assert.deepEqual((await state()).bud.items.slice(-3).map(x=>[x.name,x.b]),[['체험활동 › 수학여행 › 강사비',50000],['체험활동 › 수학여행 › 여비',20000],['체험활동 › 어울림 › 강사비',80000]]);
 assert.match(await js('[...document.querySelectorAll(".budgetGroup")].map(e=>e.textContent).join(" ")'),/수학여행.*70,000/);

 console.log('PASS',width,'예산표 캡처 → 사업별 배정액·집행액과 골라 넣기');
 // 5. 건명과 날짜가 잘린 품의 화면(사업 줄과 품목만 보이는 캡처). 읽힌 값만 가상으로 넘겨 화면이 채우는 것을 본다.
 const wide={kind:'품의',allocation:60000,title:'연필 외 1건',bizTxt:'새봄 사업',bizNames:['새봄 사업','새봄 항목','운영비','재료비'],amt:12000,choices:[],date:'',dates:[],
  undated:true,balance:-390,path:{unit:'새봄 사업',project:'새봄 항목',leaf:'재료비'},help:'에듀파인 요구금액 · 첫 품목을 건명으로 제안했어요.'};
 try{
  mockFields=wide;await feed(shots.proposal);
  // 날짜가 없으면 오늘로 넣고 알린다. 비슷한 사업이 없으면 새 사업으로, 품의 화면에 적힌 세부사업 › 세부항목 › 산출내역 그대로 제안한다.
  assert.deepEqual([await field('title'),await field('biz'),await field('amt'),await field('date')],['연필 외 1건','new','12,000',today]);
  assert.match(await js('document.querySelector("#spconf p.small").textContent'),/캡처에 품의일이 없어 오늘 날짜를 넣었어요/);
  assert.deepEqual(await js('["[data-unit]","[data-project]","[data-new-biz]","[data-new-limit]"].map(q=>document.querySelector("#spconf "+q).value)'),['새봄 사업','새봄 항목','재료비','60,000']);
  assert.match(await js('document.querySelector("#spconf .bitem small").textContent'),/에듀파인 예산잔액 -390원과 같아지도록/);
  await shot('item-form','#spconf');
  await click('#spgo');await wait(250);
  let s=await state();const made=s.bud.items.at(-1);
  // 남은 돈이 에듀파인의 예산잔액과 같아지도록 앞서 쓴 돈을 함께 적는다: 60,000 − 48,390 − 12,000 = −390
  assert.deepEqual([made.name,made.b,made.x0],['새봄 사업 › 새봄 항목 › 재료비',60000,48390]);
  assert.deepEqual([s.spends[0].title,s.spends[0].biz,s.spends[0].amt,s.spends[0].date],['연필 외 1건','새봄 사업 › 새봄 항목 › 재료비',12000,today]);
  // 같은 사업 줄이 적힌 캡처를 다시 넣으면 방금 만든 사업이 골라진다.
  mockFields={...wide,title:'공책',amt:3000,balance:-3390};await feed(shots.proposal);
  assert.equal(await field('biz'),'work|새봄 사업 › 새봄 항목 › 재료비');await click('#spno');
  // 세부사업이 한 글자 다르게 읽혔으면 같은 사업일 수 있다. 새 사업으로 미리 고르지 않고 선생님이 고르게 둔다.
  mockFields={...wide,bizTxt:'새봄 사엄',bizNames:['새봄 사엄','다른 항목','운영비','다른 내역'],path:{unit:'새봄 사엄',project:'다른 항목',leaf:'다른 내역'}};await feed(shots.proposal);
  assert.equal(await field('biz'),'');
  await click('#spgo');assert.match(await js('document.getElementById("spProblem").textContent'),/사업을 선택하거나 새 업무 예산을 추가/);
  await click('#spno');
 }finally{mockFields=null}
 console.log('PASS',width,'건명·날짜가 잘린 품의 화면 → 첫 품목 건명·오늘 날짜·새 사업 경로·에듀파인 잔액 맞춤');
 // 6. 집행 현황을 다시 넣으면 한 글자 다르게 읽힌 이름은 넣어 둔 사업에 맞추고, 금액이 달라진 줄과 새 사업만 골라 둔다.
 const pasteLedger=async rows=>{
  mockLedger=rows;
  await js(`(()=>{const bytes=Uint8Array.from(atob('${shots.proposal}'),c=>c.charCodeAt(0));const d=new DataTransfer();
   d.items.add(new File([bytes],'ledger.png',{type:'image/png'}));document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));return true})()`);
  for(let i=0;i<40&&!await js('!!document.getElementById("ledgerAdd")');i++)await wait(100)
 };
 try{
  const before=await state(),kept=before.bud.items.find(x=>x.name==='가상 묶음 › 가상 항목 › 모의 사업');
  const used=n=>before.spends.filter(x=>x.biz===n).reduce((a,x)=>a+x.amt,0);
  await pasteLedger([
   {n:'모의 사엄',b:8000,x:2500,left:5500,top:0,bottom:.2,unit:'가상 묶음',project:'가상 항목'},
   {n:'새로 생긴 사업',b:5000,x:0,left:5000,top:.2,bottom:.4,unit:'가상 묶음',project:'가상 항목'},
   {n:'재료비',b:60000,x:60390,left:-390,top:.4,bottom:.6,unit:'새봄 사업',project:'새봄 항목'}]);
  // 한 글자만 닮은 이름은 잘못 읽힌 것일 수도, 다른 사업일 수도 있다. 선생님이 정하기 전에는 합치지도 빼지도 않고, 넣기도 멈춘다.
  const held=JSON.stringify((await state()).bud);
  assert.match(await js('document.querySelector("#ledgerReview [data-ledger-ask]").textContent'),/이미 넣은 ‘가상 묶음 › 가상 항목 › 모의 사업’.*이름이 비슷해요\. 같은 사업인가요\?/);
  assert.match(await js('document.getElementById("spmsg").textContent'),/이름이 비슷한 1줄은 같은 사업인지 골라 주세요/);
  await click('#ledgerAdd');await wait(120);
  assert.match(await js('document.querySelector("#ledgerReview [role=status]").textContent'),/같은 사업인지 먼저 골라 주세요/);
  assert.equal(JSON.stringify((await state()).bud),held);
  const edged=q=>js(`[...document.querySelectorAll(${JSON.stringify(q)})].map(b=>{const s=getComputedStyle(b);return s.borderTopStyle==='solid'&&parseFloat(s.borderTopWidth)>0})`);
  assert.deepEqual(await edged('#ledgerReview [data-ledger-ask] button'),[true,false]);
  await shot('ledger-ask','#ledgerReview');
  await click('#ledgerReview [data-same]');
  assert.deepEqual(await js('[...document.querySelectorAll("#ledgerReview fieldset")].map(f=>[f.querySelector("input[type=checkbox]").checked,f.dataset.change||"",f.querySelector(".ledgerEdit input").value])'),
   [[true,'changed','모의 사업'],[true,'','새로 생긴 사업'],[false,'same','재료비']]);
  assert.match(await js('document.querySelector("#ledgerReview fieldset legend").textContent'),/달라졌어요: 쓴 돈 [\d,]+원 → 2,500원 · 읽은 이름 ‘가상 묶음 › 가상 항목 › 모의 사엄’을 저장된 사업에 맞췄어요/);
  assert.match(await js('document.getElementById("spmsg").textContent'),/금액이 달라진 1줄과 새 사업 1줄을 미리 선택했어요\. 그대로인 1줄은 넣지 않아요\./);
  await js('window.confirm=()=>true;true');await click('#ledgerAdd');
  const after=await state(),moved=after.bud.items.find(x=>x.id===kept.id);
  assert.equal(after.bud.items.length,before.bud.items.length+1,'달라진 사업은 고치고 새 사업만 더한다');
  assert.deepEqual([moved.name,moved.b,moved.x0+used(moved.name)],['가상 묶음 › 가상 항목 › 모의 사업',8000,2500]);
  assert.equal(after.bud.items.at(-1).name,'가상 묶음 › 가상 항목 › 새로 생긴 사업');
  // 여러 번 읽어도 갈린 이름은 금액이 맞아도 미리 고르지 않고, 원본 줄을 펼쳐 보인다. 이미 넣은 사업과 이름이 같으면 묻지 않는다.
  await pasteLedger([{n:'저학낸군 놀이',b:7000,x:0,left:7000,top:0,bottom:.2,unit:'흐린 묶음',project:'흐린 항목',low:true},
   {n:'또렷한 놀이',b:6000,x:0,left:6000,top:.2,bottom:.4,unit:'흐린 묶음',project:'흐린 항목'},
   {n:'모의 사업',b:8000,x:2500,left:5500,top:.4,bottom:.6,unit:'가상 묶음',project:'가상 항목',low:true}]);
  assert.deepEqual(await js('[...document.querySelectorAll("#ledgerReview fieldset")].map(f=>[f.querySelector("input[type=checkbox]").checked,/이름 글자가 흐려요/.test(f.querySelector("legend").textContent),f.dataset.change||""])'),
   [[false,true,''],[true,false,''],[false,false,'same']]);
  assert.deepEqual(await js('[...document.querySelectorAll("#ledgerReview fieldset .ledgerRaw")].map(d=>d.open)'),[true,false,false]);
  await shot('ledger-faint','#ledgerReview');
  const calm=JSON.stringify((await state()).bud);await click('#ledgerCancel');assert.equal(JSON.stringify((await state()).bud),calm);
  // 세 단계가 모두 한 글자씩 다르게 읽힌 품의 화면도 넣어 둔 사업에 맞춘다.
  mockLedger=false;
  const fuzzy={kind:'품의',title:'색연필',bizTxt:'가상 묶은',bizNames:['가상 묶은','가상 향목','모의 사엄'],amt:1000,choices:[],date:today,dates:[],help:'가상 품의'};
  mockFields=fuzzy;await feed(shots.proposal);
  // 비슷하기만 한 사업은 미리 고르지 않는다. 그대로 등록하면 멈추고, 맞다고 한 번 누르면 골라진다.
  assert.equal(await field('biz'),'');
  const unpaid=(await state()).spends.length;await click('#spgo');assert.equal((await state()).spends.length,unpaid);
  assert.match(await js('document.querySelector("#spconf [data-guess]").textContent'),/이름이 똑같은 사업이 없어요\. ‘가상 묶음 › 가상 항목 › 모의 사업’에서 쓴 것인가요\?/);
  assert.deepEqual(await edged('#spconf [data-spguess]'),[true]);
  await shot('spend-ask','#spconf');
  await click('#spconf [data-spguess]');
  assert.equal(await field('biz'),'work|가상 묶음 › 가상 항목 › 모의 사업');
  assert.match(await js('document.getElementById("spconf").textContent'),/사업 이름을 저장된 ‘가상 묶음 › 가상 항목 › 모의 사업’에 맞췄어요/);
  await click('#spno');
  // 인쇄 품의서처럼 위 사업만 읽히면 고르지 않고, 그 아래 예산을 사업 칸 맨 위에 모아 준다.
  mockFields={...fuzzy,bizTxt:'가상 항목',bizNames:['가상 항목']};await feed(shots.proposal);
  assert.equal(await field('biz'),'');
  assert.deepEqual(await js('[...document.querySelectorAll("#spconf [data-under] option")].map(o=>o.textContent)'),['가상 묶음 › 가상 항목 › 모의 사업','가상 묶음 › 가상 항목 › 새로 생긴 사업']);
  assert.match(await js('document.getElementById("spconf").textContent'),/품의서에 적힌 사업 아래 예산이 2개예요/);
  await click('#spno');
 }finally{mockLedger=false;mockFields=null}
 console.log('PASS',width,'집행 현황 다시 넣기 → 달라진 줄만, 다르게 읽힌 사업 이름 맞추기');
 // 7. 다른 사업에서 차감하지 않기. 원가통계비목(교육운영비)이나 세부사업만 같은 예산은 미리 고르지 않는다.
 try{
  const keep=(await state()).bud.items.length;
  for(const [unit,project,leaf] of [['글숲 활동','글숲 논술','도서 구입'],['교실 지원','교육운영비','사진 인화'],['나눔 우선','마음 맞춤','음료류'],
   ['통학 운영','통학차량(임차)운영','태블릿 통신비'],['통학 운영','통학차량(직영)운영','태블릿 통신비']]){
   await js(`(()=>{const f=document.querySelector('[data-bnew=work]'),put=(q,v)=>f.querySelector(q).value=v;put('[data-unit]',${JSON.stringify(unit)});put('[data-project]',${JSON.stringify(project)});put('[name=n]',${JSON.stringify(leaf)});put('[name=b]','900,000');f.requestSubmit();return true})()`);
   await wait(120);
  }
  assert.equal((await state()).bud.items.length,keep+5);
  const capture=(path,title,more)=>({kind:'품의',title,bizTxt:path.unit,bizNames:[path.unit,path.project,path.leaf,'교육운영비'].filter(Boolean),path,amt:1000,choices:[],date:today,dates:[],help:'가상 품의',...more});
  const options=()=>js('[...document.querySelectorAll("#spconf [data-under] option")].map(o=>o.value.slice(5))');
  // 세부사업·세부항목이 같아도 산출내역이 다르면 비워 두고, 같은 사업 아래 예산을 맨 위에 보인다.
  mockFields=capture({unit:'글숲 활동',project:'글숲 논술',leaf:'아침 독서 물품'},'독서 기록장');await feed(shots.proposal);
  assert.equal(await field('biz'),'');assert.deepEqual(await options(),['글숲 활동 › 글숲 논술 › 도서 구입']);
  assert.match(await js('document.querySelector("#spconf small").textContent'),/글숲 활동 › 글숲 논술 › 아침 독서 물품/);
  // 한 번 고르면 산출내역까지 같은 캡처에서만 그 짝을 다시 쓴다.
  await js(`(()=>{const b=document.querySelector('#spconf [data-sp=biz]');b.value='work|글숲 활동 › 글숲 논술 › 도서 구입';b.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await click('#spgo');await wait(200);
  mockFields={...mockFields,title:'독서 공책'};await feed(shots.proposal);
  assert.equal(await field('biz'),'work|글숲 활동 › 글숲 논술 › 도서 구입');await click('#spno');
  mockFields=capture({unit:'글숲 활동',project:'글숲 논술',leaf:'작가 강연료'},'강연료');await feed(shots.proposal);
  assert.equal(await field('biz'),'');await click('#spno');
  // ‘교육운영비’라는 과목 이름만 같은 다른 사업은 후보도 아니다.
  mockFields=capture({unit:'별난 사업',project:'별난 항목',leaf:'별난 내역'},'별난 물건');await feed(shots.proposal);
  assert.equal(await field('biz'),'');assert.deepEqual(await options(),[]);await click('#spno');
  // 명세서처럼 세부사업만 적힌 캡처: 그 아래 예산이 하나여도 맞는지 한 번 묻고(다음부터는 골라 둔다), 둘이면 고르게 한다. 사용처가 읽히면 함께 적는다.
  mockFields=capture({unit:'교실 지원',above:['교과 활동']},'현상 비용',{kind:'명세서',vendor:'(주)예시사진'});await feed(shots.proposal);
  assert.equal(await field('biz'),'');await click('#spconf [data-spguess]');
  assert.equal(await field('biz'),'work|교실 지원 › 교육운영비 › 사진 인화');assert.equal(await field('who'),'(주)예시사진');
  await click('#spgo');await wait(200);
  assert.equal((await state()).spends[0].who,'(주)예시사진');
  assert.match(await js('document.querySelector(".splog").textContent'),/현상 비용 · \(주\)예시사진/);
  mockFields={...mockFields,title:'사진 현상'};await feed(shots.proposal);
  assert.equal(await field('biz'),'work|교실 지원 › 교육운영비 › 사진 인화','한 번 확인한 짝은 다음부터 골라 둔다');await click('#spno');
  mockFields=capture({unit:'통학 운영'},'통신비');await feed(shots.proposal);
  assert.equal(await field('biz'),'');assert.equal((await options()).length,2);assert.equal(await field('who'),'','사용처를 못 읽었어도 적을 칸은 보인다');
  // 못 읽은 사용처를 등록하면서 적고, 등록한 뒤에도 고친다.
  await js(`(()=>{const b=document.querySelector('#spconf [data-sp=biz]');b.value='work|통학 운영 › 통학차량(직영)운영 › 태블릿 통신비';b.dispatchEvent(new Event('change',{bubbles:true}));const w=document.querySelector('#spconf [data-sp=who]');w.value='가상문구';w.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  await click('#spgo');await wait(200);assert.equal((await state()).spends[0].who,'가상문구');
  const line=(await state()).spends[0].id;
  await click('[data-sprow="'+line+'"]');await js(`(()=>{const f=document.querySelector('[data-spfix]');f.elements.w.value='가상도서';f.requestSubmit();return true})()`);await wait(150);
  assert.equal((await state()).spends[0].who,'가상도서');
  await click('[data-sprow="'+line+'"]');await js(`(()=>{const f=document.querySelector('[data-spfix]');f.elements.w.value='';f.requestSubmit();return true})()`);await wait(150);
  assert.equal((await state()).spends[0].who,'');
  // 괄호 안만 다른 두 세부항목은 다른 예산이다. 앞 꼬리표(‘[초]’, ‘(목적)’)는 떼고 견준다.
  mockFields=capture({unit:'통학 운영',project:'[초]통학차량(직영)운영',leaf:'(목적)태블릿 통신비'},'태블릿 요금');await feed(shots.proposal);
  assert.equal(await field('biz'),'work|통학 운영 › 통학차량(직영)운영 › 태블릿 통신비');await click('#spno');
  mockFields=capture({unit:'나눔 우선',project:'[초]마음 맞춤'},'음료류');await feed(shots.proposal);
  assert.equal(await field('biz'),'work|나눔 우선 › 마음 맞춤 › 음료류');await click('#spno');
  // 잘라서 다시 넣은 집행표: 이름이 세 글자 다르게 읽혀도 같은 묶음에서 예산과 쓴 돈이 같으면 같은 사업이다.
  mockFields=null;
  await pasteLedger([{n:'(총역)위원회 문영물품 구입',b:100000,x:90000,left:10000,top:0,bottom:1,unit:'돌봄 지원',project:'[초]마음돌봄'}]);
  await click('#ledgerAdd');await wait(150);
  const count=(await state()).bud.items.length;
  assert.equal(count,keep+6);
  await pasteLedger([{n:'(출액)위원회 운영물풀 구입',b:100000,x:90000,left:10000,top:0,bottom:.5,unit:'돌봄 지원',project:'[초]마음돌봄'},
   {n:'위원회 간식',b:30000,x:10000,left:20000,top:.5,bottom:1,unit:'돌봄 지원',project:'[초]마음돌봄'}]);
  assert.deepEqual(await js('[...document.querySelectorAll("#ledgerReview fieldset")].map(f=>[f.querySelector("input[type=checkbox]").checked,f.dataset.change||""])'),[[false,'same'],[true,'']]);
  await click('#ledgerAdd');
  assert.equal((await state()).bud.items.length,count+1,'같은 사업을 두 번 만들지 않는다');
  // 이름의 일부와 금액이 같아도 다른 사업은 손대지 않고 모두 들어간다. 이름이 다른 지출 항목에서 차감하지도 않는다.
  const first=(await state()).bud.items.length;
  for(const n of ['과학 체험 재료비','미술 체험 재료비','국어 체험 재료비']){
   await pasteLedger([{n,b:100000,x:40000,left:60000,top:0,bottom:1,unit:'창의활동',project:'동아리'}]);
   await click('#ledgerAdd');await wait(150)
  }
  const clubs=(await state()).bud.items.slice(first);
  assert.deepEqual(clubs.map(i=>[i.leaf,i.b,i.x0]),[['과학 체험 재료비',100000,40000],['미술 체험 재료비',100000,40000],['국어 체험 재료비',100000,40000]]);
  // ‘다른 사업이에요’를 고르면 새 사업으로 들어간다.
  await pasteLedger([{n:'국어 체헙 재료비',b:100000,x:40000,left:60000,top:0,bottom:1,unit:'창의활동',project:'동아리'}]);
  await click('#ledgerReview [data-other]');await click('#ledgerAdd');await wait(150);
  assert.equal((await state()).bud.items.length,first+4);
  mockLedger=false;
  mockFields=capture({unit:'창의활동',project:'동아리',leaf:'과학 체험 재료실'},'실험도구 세트');await feed(shots.proposal);
  assert.equal(await field('biz'),'');
  const paid=(await state()).spends.length;await click('#spgo');assert.equal((await state()).spends.length,paid,'확인 전에는 차감하지 않는다');await click('#spno');
 }finally{mockLedger=false;mockFields=null}
 console.log('PASS',width,'엉뚱한 사업에서 차감하지 않기 · 사용처 · 잘라 넣은 집행표');
},[1366,1008,390]);
