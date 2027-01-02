// 품의에서 뺄 사업 고르기와 예산표에 이미 있는 줄 알아보기. 이름과 금액은 모두 지어낸 것이다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const page=fs.readFileSync(path.join(__dirname,'../app/index.html'),'utf8');
const code=page.slice(page.indexOf('const spKey='),page.indexOf('function drawSpConf('));
const budPath=(...a)=>a.map(s=>String(s||'').trim()).filter(Boolean).join(' › ');
function load(names,ui={},classes=[]){
 const work=names.map(n=>{const p=n.split(' › '),leaf=p.pop();return p.length?{name:n,unit:p[0],project:p[1]||'',leaf,man:true}:{name:n,man:true}});
 return vm.runInNewContext(code+'\n({spendFromCapture,findSpendBiz,ledgerMatch:typeof ledgerMatch==="function"?ledgerMatch:null})',{S:{ui},TODAY:new Date(2027,0,2),ymd:()=>'2027-01-02',budPath,
  budParts:()=>({work:{items:work},cls:{items:classes.map(name=>({name}))}}),spNames:()=>[...names.map(n=>'work|'+n),...classes.map(n=>'cls|'+n)]})
}
const cap=(unit,project,leaf,more)=>({kind:'품의',title:'학습 재료',bizTxt:unit,bizNames:[unit,project,leaf].filter(Boolean),path:{unit,...(project?{project}:{}),...(leaf?{leaf}:{})},amt:32000,date:'2027-01-02',...more});
const pick=(names,c,ui,cls)=>load(names,ui,cls).spendFromCapture(c).biz;

test('단위사업·세부사업·세부항목이 모두 같을 때만 사업을 미리 고른다',()=>{
 const two=['교과활동지원 › 과학실험 운영 › 도서구입비','교과활동지원 › 과학실험 운영 › 물품구입비'];
 assert.equal(pick(two,cap('교과활동지원','과학실험 운영','도서구입비')),'work|'+two[0]);
 assert.equal(pick(two,cap('교과활동지원','과학실험운영','물품 구입비')),'work|'+two[1],'띄어쓰기만 다르면 같은 이름이다');
 // 한 글자만 달라도 다른 지출일 수 있다. 어느 단계에서 다르든 비워 둔다.
 for(const c of [cap('교과활동지원','과학실험 운영','도구구입비'),cap('교과활동지원','과학실험 운영','강사비'),cap('교과활동지원','과학실습 운영','도서구입비'),cap('교과활동지완','과학실험 운영','도서구입비')])
  assert.equal(pick(two,c),'',JSON.stringify(c.path));
 const [one]=two;
 assert.equal(pick([one],cap('교과활동지원','과학실험 운영','도구구입비')),'');
 // 가운데 단계를 저장하지 않은 예산은 캡처에 적힌 세부항목과 같은지 알 수 없다.
 assert.equal(pick(['교과활동지원 › 도서구입비'],cap('교과활동지원','과학실험 운영','도서구입비')),'');
 assert.equal(pick(['교과활동지원 › 국어 수업 › 도서구입비'],cap('교과활동지원','과학실험 운영','도서구입비')),'');
 // 세부사업만 읽힌 명세서는 그 아래 예산이 하나뿐이어도 그 예산인지 알 수 없다.
 assert.equal(pick([one],cap('교과활동지원','','')),'');
});

test('단계 없이 적어 둔 사업은 세부사업 이름이 똑같을 때만 고른다',()=>{
 assert.equal(pick(['1학년 체험'],cap('1학년 체험','예술체험','미술재료')),'work|1학년 체험');
 for(const unit of ['1학년 체험 2차','11학년 체험','2학년 체험','신나는 1학년 체험','1학년 체험(2차)','체험'])
  assert.equal(pick(['1학년 체험'],cap(unit,'예술체험','미술재료')),'',unit);
 // 어느 사업에나 있을 수 있는 세부항목·산출내역 이름만 같은 것은 고르지 않는다.
 assert.equal(pick(['도서구입비'],cap('교과활동지원','과학실험 운영','도서구입비')),'');
 assert.equal(pick(['운영비'],cap('교과활동지원','운영비','강사비')),'');
 assert.equal(pick(['학급운영비'],cap('학급운영비','체험','수업'),{},['학급운영비']),'','업무 예산과 학급 예산에 같은 이름이 있으면 고르지 않는다');
});

test('앞에 붙는 꼬리표는 한쪽에 없을 때만 떼고 견준다',()=>{
 const n='통학 운영 › 통학차량(직영)운영 › 태블릿 통신비';
 assert.equal(pick([n],cap('통학 운영','[초]통학차량(직영)운영','(목적)태블릿 통신비')),'work|'+n);
 assert.equal(pick([n],cap('통학 운영','통학차량(임차)운영','태블릿 통신비')),'');
 assert.equal(pick(['학습 지원 › [초]준비물 › 종이'],cap('학습 지원','[유]준비물','종이')),'','[초]와 [유]는 다른 예산이다');
 const both=['학습 지원 › 준비물 › 종이','학습 지원 › [초]준비물 › 종이'];
 assert.equal(pick(both,cap('학습 지원','[초]준비물','종이')),'work|'+both[1]);
 assert.equal(pick(['학습 지원 › [초]준비물 › 종이','학습 지원 › [유]준비물 › 종이'],cap('학습 지원','준비물','종이')),'');
});

test('똑같은 사업이 없으면 비슷한 사업을 묻고, 한 번 고른 짝은 같은 캡처에서만 다시 쓴다',()=>{
 const two=['교과활동지원 › 미래학년군 운영 › 물품구입비','교과활동지원 › 미래학년군 운영 › 강사비'],c=cap('교과활동지원','미래학낸군 운영','물품구입비',{allocation:900000});
 const ask=load(two).spendFromCapture(c);
 assert.deepEqual([ask.biz,ask.guess],['','work|'+two[0]]);assert.equal(ask.under[0],'work|'+two[0]);
 const key='교과활동지원›미래학낸군운영›물품구입비';
 assert.equal(pick(two,c,{spBiz:{[key]:'work|'+two[0]},spSure:{[key]:'work|'+two[0]}}),'work|'+two[0]);
 assert.equal(pick(two,cap('교과활동지원','미래학낸군 운영','강사비'),{spBiz:{[key]:'work|'+two[0]},spSure:{[key]:'work|'+two[0]}}),'');
 // 예전 판이 비슷한 이름이라고 알아서 골랐던 짝은 선생님이 고른 것이라고 볼 수 없어 한 번 묻는다. 전혀 다른 이름을 고른 짝은 선생님이 고른 것이다.
 const wrong={spBiz:{'교과활동지원›과학실험운영›도구구입비':'work|교과활동지원 › 과학실험 운영 › 도서구입비'}},book=['교과활동지원 › 과학실험 운영 › 도서구입비','교과활동지원 › 과학실험 운영 › 물품구입비'];
 const old=load(book,wrong).spendFromCapture(cap('교과활동지원','과학실험 운영','도구구입비'));
 assert.deepEqual([old.biz,old.guess],['','work|'+book[0]]);
 assert.equal(pick(book,cap('교과활동지원','과학실험 운영','도구구입비'),{spBiz:{'교과활동지원›과학실험운영›도구구입비':'work|'+book[1]}}),'work|'+book[1]);
 const flat=load(['1학년 체험'],{spBiz:{'1학년체험2차':'work|1학년 체험'}}).spendFromCapture(cap('1학년 체험 2차','예술체험','미술재료',{allocation:500000}));
 assert.deepEqual([flat.biz,flat.guess],['','work|1학년 체험'],'비슷한 사업이 있으면 새 사업으로도 미리 고르지 않는다');
 assert.equal(load(['독서교육']).spendFromCapture(cap('새봄 사업','새봄 항목','재료비',{allocation:60000})).biz,'new');
});

// 예산표 줄. [이름, 예산, 쓴 돈, 단위사업, 세부사업]
const row=([n,b,x,unit='창의활동',project='동아리'])=>({n,b,x,left:b-x,unit,project});
const keep=([n,b,x,unit='창의활동',project='동아리'])=>({name:budPath(unit,project,n),unit,project,leaf:n,b,x,man:true});
const match=(rows,saved,memo={})=>{const R=rows.map(row),m=load([]).ledgerMatch;assert.ok(m,'ledgerMatch');m(R,saved.map(keep),memo);return R.map(r=>r.old?'='+r.old.leaf:r.ask?'?'+r.ask.leaf:'+')};

test('이름이 비슷하거나 금액이 같다는 이유만으로 다른 사업을 합치지 않는다',()=>{
 const base=['과학 체험 재료비',100000,40000];
 for(const n of ['미술 체험 재료비','국어 체험 재료비','과학 견학 재료비','과학 체험 도서비','과학 체험 강사비'])assert.deepEqual(match([[n,100000,40000]],[base]),['+'],n);
 assert.deepEqual(match([['미술 체험 재료비',100000,40000],['국어 체험 재료비',100000,40000]],[base]),['+','+']);
 assert.deepEqual(match([['도구구입비',500000,10000]],[['도서구입비',500000,10000]]),['+']);
 assert.deepEqual(match([['2학년 체험',100000,40000],['1학년 체험 2차',100000,40000]],[['1학년 체험',100000,40000]]),['+','+']);
 assert.deepEqual(match([['재료비',100000,40000,'창의활동','학급 놀이']],[['재료비',100000,40000]]),['+'],'세부사업이 다르면 다른 사업이다');
 assert.deepEqual(match([['과학 체험 재료비',100000,40000,'방과후활동']],[base]),['+'],'단위사업이 다르면 다른 사업이다');
 assert.deepEqual(match([['과학 체험 재료비(직영)',100000,40000]],[['과학 체험 재료비(임차)',100000,40000]]),['+']);
});

test('글자 모양이 닮은 이름은 합치지도 빠뜨리지도 않고 묻는다',()=>{
 // 잘못 읽힌 것일 수도, 정말 다른 사업일 수도 있다.
 for(const [a,b] of [['소풍 물품비','소품 물품비'],['수영 활동비','수업 활동비'],['이동 수업비','아동 수업비'],['강사 사례비','감사 사례비']]){
  assert.deepEqual(match([[b,100000,40000]],[[a,100000,40000]]),['?'+a],a+' / '+b);
  assert.deepEqual(match([[b,100000,70000]],[[a,100000,40000]]),['?'+a]);
  assert.deepEqual(match([[a,100000,40000],[b,100000,40000]],[[a,100000,40000]]),['='+a,'+'],'원래 이름의 줄이 함께 있으면 다른 줄은 새 사업이다');
 }
});

test('같은 예산표를 다시 넣거나 잘라 넣으면 같은 줄로 알아본다',()=>{
 const table=[['마음 상담비',800000,800000],['사제 나눔비',1200000,1184360],['교원 연수비',300000,0],['위원회 운영물품',100000,90000]];
 assert.deepEqual(match(table,table),table.map(r=>'='+r[0]));
 assert.deepEqual(match(table.slice(1,3),table),['=사제 나눔비','=교원 연수비']);
 // 금액이 달라진 줄도 이름이 같으면 같은 사업이다.
 assert.deepEqual(match([['교원 연수비',300000,120000]],table),['=교원 연수비']);
 // 한 글자 다르게 읽힌 줄은 앞뒤 줄의 이름·금액·순서가 모두 맞아도 그 사업을 권하며 묻는다. 정말 다른 사업일 수 있다(WD-112 10번).
 assert.deepEqual(match([['사제 나눔비',1200000,1184360],['교원 언수비',300000,0],['위원회 문영물품',100000,90000]],table),['=사제 나눔비','?교원 연수비','?위원회 운영물품']);
 // 앞뒤 줄이 맞아도 금액이 같은 형제 줄이 있으면 금액으로 가릴 수 없어 묻는다.
 assert.deepEqual(match([['과학 재료비',100000,40000],['소품 재료비',100000,40000]],[['과학 재료비',100000,40000],['소풍 재료비',100000,40000]]),['=과학 재료비','?소풍 재료비']);
 // 여러 글자가 닮은 글자로 흩어져 바뀌고 금액까지 같으면 잘못 읽힌 것이다.
 assert.deepEqual(match([['(출액)위원회 운영물풀 구입',100000,90000]],[['(총역)위원회 문영물품 구입',100000,90000]]),['=(총역)위원회 문영물품 구입']);
 // 상위 사업 줄이 잘려 나간 한 줄은 어느 사업의 줄인지 알 수 없어 묻고, 두 줄이 차례로 맞으면 같은 표다.
 assert.deepEqual(match([['교원 연수비',300000,0,'','']],table),['?교원 연수비']);
 assert.deepEqual(match([['교원 연수비',300000,0,'',''],['위원회 운영물품',100000,90000,'','']],table),['=교원 연수비','=위원회 운영물품']);
 // 전에 고쳐 넣은 이름은 기억해 둔 대로 잇는다.
 assert.deepEqual(match([['미래학낸군 물품비',50000,1000]],[['미래학년군 물품비',50000,0]],{'창의활동›동아리›미래학낸군물품비':'창의활동 › 동아리 › 미래학년군 물품비'}),['=미래학년군 물품비']);
});

test('단계가 뒤바뀌거나 차수가 한쪽에만 있으면 미리 고르지 않고 묻는다 (WD-112 5번)',()=>{
 const book=['학습 › 독서 › 강사비'],ask=(names,c,ui)=>{const r=load(names,ui).spendFromCapture(c);return [r.biz,r.guess]};
 assert.equal(pick(book,cap('학습','독서','강사비')),'work|'+book[0]);
 for(const c of [cap('독서','학습','강사비'),cap('강사비','학습','독서'),cap('학습','(1차)독서','강사비'),cap('학습','독서(1차)','강사비'),cap('(2학년)학습','독서','강사비'),cap('학습','독서','(2차)강사비'),cap('학습','(심화)독서','강사비')])assert.deepEqual(ask(book,c)[0],'',JSON.stringify(c.bizNames));
 assert.deepEqual(ask(book,cap('독서','학습','강사비')),['','work|'+book[0]],'하나뿐이면 권하며 묻는다');
 assert.deepEqual(ask(['학습 › (1차)독서 › 강사비'],cap('학습','독서','강사비')),['','work|학습 › (1차)독서 › 강사비'],'차수가 저장된 쪽에만 있어도 묻는다');
 // 학교급과 돈의 출처 꼬리표는 지금처럼 한쪽에 없어도 같은 사업이다.
 assert.equal(pick(['학습 › [초]독서 › 강사비'],cap('학습','독서','강사비')),'work|학습 › [초]독서 › 강사비');
 // 예전 판이 차례를 보지 않고 골라 기억한 짝은 한 번 묻고, 선생님이 고른 짝은 그대로 쓴다.
 const key='독서›학습›강사비',saved={[key]:'work|'+book[0]};
 assert.deepEqual(ask(book,cap('독서','학습','강사비'),{spBiz:saved}),['','work|'+book[0]]);
 assert.equal(ask(book,cap('독서','학습','강사비'),{spBiz:saved,spSure:saved})[0],'work|'+book[0]);
});

test('같은 이름이 두 단계에 이어 적힌 사업과 한 단계만 적힌 사업을 같다고 보지 않고 묻는다 (WD-113 의심 항목)',()=>{
 const one='학습 › 강사비',two='학습 › 학습 › 강사비',ask=(names,c)=>{const r=load(names).spendFromCapture(c);return [r.biz,r.guess]};
 assert.deepEqual(ask([one],cap('학습','학습','강사비')),['','work|'+one],'하나뿐이면 권하며 묻는다');
 assert.deepEqual(ask([two],cap('학습','','강사비')),['','work|'+two]);
 assert.equal(pick([two],cap('학습','학습','강사비')),'work|'+two);assert.equal(pick([one],cap('학습','','강사비')),'work|'+one);
 assert.equal(pick([one,two],cap('학습','학습','강사비')),'work|'+two);
});

test('옆줄과 금액이 같아도 이름이 다르면 그 사업을 권하며 묻는다 (WD-112 10번)',()=>{
 const book=[['미술재료',100000,10000],['다과비',120000,10000]];
 assert.deepEqual(match([['미술자료',100000,10000],['다과비',120000,10000]],book),['?미술재료','=다과비']);
 assert.deepEqual(match([['다과비',120000,10000],['미술자료',100000,10000]],[...book].reverse()),['=다과비','?미술재료']);
 assert.deepEqual(match([['수업비',100000,10000],['다과비',120000,10000]],[['수영비',100000,10000],book[1]])[1],'=다과비');
 // 전에 같은 사업이라고 이어 둔 줄은 다시 묻지 않는다.
 assert.deepEqual(match([['미술자료',100000,10000],['다과비',120000,10000]],book,{'창의활동›동아리›미술자료':'창의활동 › 동아리 › 미술재료'}),['=미술재료','=다과비']);
});
