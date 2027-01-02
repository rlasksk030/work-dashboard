'use strict';
// npx --no-install electron tests/electron-bizpick.cjs
// 예산 칸을 채울 때 이미 적어 둔 사업을 목록에서 고르는지, 사업이 많으면 묶어서 보이는지 실제 화면에서 본다. 가상 사업만 쓴다.
const assert=require('node:assert/strict');
require('./ipc-guard.cjs')(['dash:carry','school:docs','sheet:embed']);
const {exercise}=require('./electron-teacher.cjs');
const line=(unit,project,leaf,b)=>({id:[unit,project,leaf].join('/'),kind:'work',name:[unit,project,leaf].filter(Boolean).join(' › '),unit,project,leaf,b});
const items=[
 ...[['체험활동',['수학여행','현장체험']],['독서교육',['책 읽는 학교','작가와의 만남']],['과학교육',['실험실 운영','과학의 날']]].flatMap(([u,P])=>P.flatMap(p=>['강사비','재료비','버스비'].map((l,i)=>line(u,p,l,300000+i*10000)))),
 line('','방송 장비','소모품비',200000),{id:'flat',kind:'work',name:'학교 환경',b:150000},
 {id:'cls',kind:'cls',name:'학급운영비',b:250000}
];
exercise('bizpick',async({js,load,width,goto,wait,click,shot,today})=>{
 await load();await wait(300);if(await js('document.getElementById("intro").open'))await click('#introOK');
 const state=()=>js('JSON.parse(localStorage.getItem("work-dash-v2"))');
 // 저장된 자료를 바꾸고 다시 연다.
 const seed=async(bud,spends,sheet)=>{await js('(()=>{const s=JSON.parse(localStorage.getItem("work-dash-v2"));s.bud={items:'+JSON.stringify(bud)+'};s.spends='+JSON.stringify(spends)+';const sheet='+JSON.stringify(sheet||null)+';if(sheet)s.sheets.find(x=>/예산/.test(x.name)).rows=sheet;localStorage.setItem("work-dash-v2",JSON.stringify(s));return true})()');await load();await wait(300);
  await desk()};
 const desk=async()=>{if(await js('!!document.querySelector("[data-pcview]")?.offsetWidth')){await click('[data-pcview]');await wait(160)}await goto('data-budget')};
 await desk();await js('(()=>{const f=document.querySelector("[data-bnew=cls]");f.elements.n.value="x";f.elements.b.value="1,000";f.requestSubmit();return true})()');await wait(150);
 const pick=(q,v)=>js('(()=>{const s=document.querySelector('+JSON.stringify(q)+');if(![...s.options].some(o=>o.value==='+JSON.stringify(v)+'))throw Error("목록에 없음");s.value='+JSON.stringify(v)+';s.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 const type=(q,v)=>js('(()=>{const i=document.querySelector('+JSON.stringify(q)+');i.value='+JSON.stringify(v)+';i.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 const groups=q=>js('(()=>{const s=document.querySelector('+JSON.stringify(q)+');return [...s.querySelectorAll("optgroup")].map(g=>[g.label,[...g.children].map(o=>o.textContent)])})()');
 const val=q=>js('document.querySelector('+JSON.stringify(q)+')?.value'),seen=q=>js('(()=>{const n=document.querySelector('+JSON.stringify(q)+');return !!n&&n.offsetWidth>0})()');
 const openAdd=()=>js('document.querySelector("#bview .badd").open=true;true');
 const spend=(id,biz,title,amt,kind='work')=>({id,kind,biz,title,amt,date:today,file:'',how:'직접'});

 // 1. 적어 둔 사업이 없으면 고를 것이 없으니 바로 적는 칸만 보인다.
 await seed([],[]);await openAdd();
 assert.deepEqual([await seen('[data-bnew=work] [data-unit]'),await seen('[data-bnew=work] [data-project]'),await js('!!document.querySelector("[data-bnew=work] select")')],[true,true,false]);

 // 2. 지출 기록: 사업을 단위사업별로 묶고, 고르기 전에는 아무 사업도 정해 두지 않는다.
 await seed(items,[spend('s1','독서교육 › 책 읽는 학교 › 재료비','가상 책갈피',30000),spend('s2','학교 환경','가상 화분',20000),spend('s3','지운 사업','가상 물품',5000)]);
 await click('#spman');
 const G=await groups('[data-sp=biz]');
 assert.deepEqual(G.map(g=>g[0]),['업무 예산','업무 예산 · 체험활동','업무 예산 · 독서교육','업무 예산 · 과학교육','업무 예산 · 방송 장비','학급 예산']);
 assert.deepEqual(G[1][1],['수학여행 › 강사비','수학여행 › 재료비','수학여행 › 버스비','현장체험 › 강사비','현장체험 › 재료비','현장체험 › 버스비']);
 assert.equal(G.flatMap(g=>g[1]).length,items.length,'빠진 사업이 없다');
 assert.equal(await val('[data-sp=biz]'),'','사업이 여러 개면 첫 사업을 미리 정하지 않는다');
 await type('[data-sp=title]','가상 물감');await type('[data-sp=amt]','12,000');
 await click('#spgo');assert.equal((await state()).spends.length,3,'사업을 고르기 전에는 빼지 않는다');
 await pick('[data-sp=biz]','work|체험활동 › 수학여행 › 재료비');
 assert.match(await js('document.querySelector("#spconf .spbalance").textContent'),/체험활동 › 수학여행 › 재료비 남은 돈이 310,000원에서 298,000원/);
 await shot('biz-select','#spconf');
 await click('#spgo');await wait(150);
 assert.deepEqual((await state()).spends.slice(0,1).map(x=>[x.biz,x.title,x.amt]),[['체험활동 › 수학여행 › 재료비','가상 물감',12000]]);

 // 3. 예산 더하기: 단위사업을 고르면 그 아래 세부사업만 남고, 세부사업부터 고르면 단위사업이 따라온다.
 await openAdd();const F='[data-bnew=work] ';
 assert.deepEqual(await groups(F+'[data-ppick]'),[['체험활동',['수학여행','현장체험']],['독서교육',['책 읽는 학교','작가와의 만남']],['과학교육',['실험실 운영','과학의 날']],['단위사업 없음',['방송 장비']]]);
 assert.equal(await seen(F+'[data-unit]'),false);
 await pick(F+'[data-upick]','독서교육');
 assert.deepEqual(await js('[...document.querySelector("'+F+'[data-ppick]").options].map(o=>o.textContent)'),['고르기','책 읽는 학교','작가와의 만남','＋ 새로 적기']);
 assert.equal(await js('document.activeElement.hasAttribute("data-upick")'),true,'고른 칸에 그대로 머문다');
 await pick(F+'[data-upick]','');await pick(F+'[data-ppick]','과학교육|과학의 날');
 assert.deepEqual([await val(F+'[data-upick]'),await val(F+'[data-unit]'),await val(F+'[data-project]')],['과학교육','과학교육','과학의 날']);
 await shot('add-pick','#bview .badd');
 const add=async(leaf,b)=>{await js('(()=>{const f=document.querySelector("[data-bnew=work]");f.elements.n.value='+JSON.stringify(leaf)+';f.elements.b.value='+JSON.stringify(b)+';f.requestSubmit();return true})()');await wait(150);await openAdd();return (await state()).bud.items.at(-1)};
 let last=await add('상품비','70,000');
 assert.deepEqual([last.name,last.unit,last.project,last.leaf,last.b],['과학교육 › 과학의 날 › 상품비','과학교육','과학의 날','상품비',70000]);
 // 있는 단위사업 아래에 새 세부사업
 await pick(F+'[data-upick]','체험활동');await pick(F+'[data-ppick]','+');
 assert.equal(await js('document.activeElement.hasAttribute("data-project")'),true,'바로 적을 수 있다');
 await type(F+'[data-project]','눈꽃 캠프');last=await add('입장료','90,000');
 assert.equal(last.name,'체험활동 › 눈꽃 캠프 › 입장료');
 // 새 단위사업이면 세부사업도 적는 칸이 된다. 적어 둔 세부사업은 단위사업을 바꿔도 남는다.
 await pick(F+'[data-ppick]','+');await type(F+'[data-project]','새싹 모임');await pick(F+'[data-upick]','+');
 assert.deepEqual([await seen(F+'[data-unit]'),await seen(F+'[data-project]'),await val(F+'[data-project]')],[true,true,'새싹 모임']);
 await type(F+'[data-unit]','마을교육');last=await add('간식비','40,000');
 assert.equal(last.name,'마을교육 › 새싹 모임 › 간식비');
 assert.ok((await js('[...document.querySelector("'+F+'[data-upick]").options].map(o=>o.textContent)')).includes('마을교육'),'새로 적은 것은 다음부터 목록에 있다');
 // 둘 다 비워 두어도 예전처럼 세부항목만으로 적는다.
 last=await add('가상 잡비','10,000');assert.equal(last.name,'가상 잡비');

 // 4. 지출을 넣으며 새 업무 예산을 더할 때도 목록에서 고른다.
 await click('#spman');await pick('[data-sp=biz]','new');
 await pick('#spconf [data-ppick]','독서교육|작가와의 만남');await type('[data-new-biz]','현수막비');await type('[data-new-limit]','60,000');
 await type('[data-sp=title]','가상 현수막');await type('[data-sp=amt]','22,000');
 await shot('new-biz','#spconf');
 await click('#spgo');await wait(150);
 assert.deepEqual([(await state()).spends[0].biz,(await state()).bud.items.at(-1).name],['독서교육 › 작가와의 만남 › 현수막비','독서교육 › 작가와의 만남 › 현수막비']);

 // 5. 쓴 내역: 사업으로 거르는 목록도 묶이고, 지운 사업의 내역도 빠지지 않는다. 고칠 때 사업을 바꿀 수 있다.
 assert.deepEqual(await groups('#splogf'),[['업무 예산',['학교 환경']],['업무 예산 · 체험활동',['수학여행 › 재료비']],['업무 예산 · 독서교육',['책 읽는 학교 › 재료비','작가와의 만남 › 현수막비']],['지금 예산에 없는 사업',['지운 사업']]]);
 await pick('#splogf','학교 환경');assert.equal(await js('document.querySelectorAll("tr[data-sprow]").length'),1);await pick('#splogf','');
 await click('tr[data-sprow=s2]');
 assert.equal(await val('[data-spfix=s2] [name=z]'),'work|학교 환경');
 await shot('spend-edit','.spact');
 await pick('[data-spfix=s2] [name=z]','cls|학급운영비');await js('document.querySelector("[data-spfix=s2]").requestSubmit();true');await wait(150);
 let x=(await state()).spends.find(s=>s.id==='s2');assert.deepEqual([x.kind,x.biz,x.title,x.amt,x.date],['cls','학급운영비','가상 화분',20000,today]);
 // 없어진 사업의 내역은 사업을 그대로 둔 채 금액만 고칠 수 있다.
 await click('tr[data-sprow=s3]');assert.equal(await val('[data-spfix=s3] [name=z]'),'work|지운 사업');
 await js('(()=>{const f=document.querySelector("[data-spfix=s3]");f.a.value="6,000";f.requestSubmit();return true})()');await wait(150);
 x=(await state()).spends.find(s=>s.id==='s3');assert.deepEqual([x.biz,x.amt],['지운 사업',6000]);

 // 6. 말로 적었는데 어느 사업인지 모르면, 사업이 많을 때는 단추를 늘어놓지 않고 묶은 목록에서 고른다.
 const count=(await state()).spends.length;
 await type('#spsayt','별마루 간식 8,000원 결제했어');await js('document.getElementById("spsay").requestSubmit();true');await wait(150);
 assert.equal((await state()).spends.length,count,'고르기 전에는 빼지 않는다');
 assert.ok(await js('document.querySelectorAll("#sayout [data-biz]").length')<=1);
 assert.deepEqual((await groups('[data-saypick]')).map(g=>g[0].replace('업무 예산 · ','')),['업무 예산','체험활동','독서교육','과학교육','방송 장비','마을교육','학급 예산']);
 await click('#sayout [data-saybiz]:not([data-biz])');assert.equal((await state()).spends.length,count,'빈 채로는 넣지 않는다');
 await shot('say-pick','#sayout');
 await pick('[data-saypick]','cls|학급운영비');await click('#sayout [data-saybiz]:not([data-biz])');await wait(150);
 assert.deepEqual((await state()).spends.slice(0,1).map(s=>[s.kind,s.biz,s.amt]),[['cls','학급운영비',8000]]);
 // 사업이 몇 개뿐이면 예전처럼 단추 하나로 고른다.
 await seed(items.slice(0,2).concat(items.at(-1)),[]);
 await type('#spsayt','나래울 리본 8,000원 결제했어');await js('document.getElementById("spsay").requestSubmit();true');await wait(150);
 assert.deepEqual([await js('document.querySelectorAll("#sayout [data-biz]").length'),await js('!!document.querySelector("[data-saypick]")')],[3,false]);
 // 7. 이름이 아주 길어도 화면을 밀어내지 않고, 시트에서 온 예산은 이름에 적힌 경로로 묶인다.
 const far=line('기초학력 향상을 위한 배움 나눔 학교 운영 지원','학습 결손 예방을 위한 맞춤형 교육활동 프로그램 운영','외부 강사 수당과 교재 교구 구입비',900000);
 await seed([...items,far],[spend('s9',far.name,'가상 교재',10000)],[['사업','배정','집행'],['돌봄 › 간식비',100000,0],['돌봄 › 교구비',80000,0],['도서관 운영',70000,0]]);
 await click('#spman');const all=await groups('[data-sp=biz]');
 assert.deepEqual(all.find(g=>g[0]==='업무 예산 · 돌봄'),['업무 예산 · 돌봄',['간식비','교구비']]);assert.ok(all[0][1].includes('도서관 운영'));
 await pick('[data-sp=biz]','work|'+far.name);await shot('long-biz','#spconf');
 await pick('[data-sp=biz]','new');await pick('#spconf [data-ppick]',far.unit+'|'+far.project);await shot('long-new','#spconf');await click('#spno');
 await openAdd();await pick(F+'[data-ppick]',far.unit+'|'+far.project);await shot('long-add','#bview .badd');
 await pick('#splogf',far.name);await shot('long-log','#bview');await click('tr[data-sprow=s9]');await shot('long-edit','.spact');
 await type('#spsayt','학습 결손 예방을 위한 맞춤형 교육활동 프로그램 운영에서 가온별 15,000원 결제했어');await js('document.getElementById("spsay").requestSubmit();true');await wait(150);
 await shot('long-say','#sayout');
 console.log('PASS',width,'사업을 목록에서 고르기 · 묶어 보기 · 쓴 내역의 사업 바꾸기');
});
