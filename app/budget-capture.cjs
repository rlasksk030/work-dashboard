'use strict';
// 에듀파인 품의 화면과 예산세부항목 명세서 캡처에서 건명·사업·금액·날짜를 뽑습니다.
// 입력은 capture-table.cjs가 만든 줄과 칸입니다(rows: 한글 자료로 읽은 것, digits: 숫자를 한 번 더 읽은 것).
// 틀리게 읽힌 숫자를 조용히 넣지 않도록, 서로 다른 읽기가 맞을 때만 금액을 정하고 아니면 후보로 돌려줍니다.
const flat=t=>String(t).replace(/\s/g,'');
const hangul=t=>(String(t).match(/[가-힣]/g)||[]).length;
// 칸 하나가 금액 하나로 읽히면 그 값, 아니면 null. 자릿수 묶음이 어긋난 것(318,4590)은 버립니다.
function amountOf(t){
  const all=flat(t);
  if(/[가-힣a-zA-Z]/.test(all))return null;
  // 감액·반납처럼 빼는 금액(-120,000, △50,000, (30,000))은 보통 금액으로 받지 않습니다.
  // 부호를 떼고 넣으면 줄여야 할 돈이 쓸 돈으로 바뀝니다. 읽지 못한 칸으로 두어 사람이 확인하게 합니다.
  // 통화 기호가 끼어 있거나(‘(₩120,000)’) 부호가 뒤에 붙은 것(‘120,000-’)도 같다.
  const bare=all.replace(/[₩￦]/g,'');
  if(/^[^\d]*[-－−–—△▲▽▼][^\d]*\d/.test(bare)||/^[(（][\d.,]+[)）]$/.test(bare)||/\d[.,]?[-－−–—△▲▽▼]$/.test(bare))return null;
  const s=all.replace(/^[^\d]+|[^\d]+$/g,'');
  // 빈칸으로 갈려 읽힌 숫자는 뒤 묶음이 세 자리(천 단위)일 때만 한 금액으로 봅니다. ‘1 2’를 12원으로 잇지 않습니다.
  const parts=String(t).trim().replace(/^[^\d]+|[^\d]+$/g,'').split(/\s+/);
  if(parts.slice(1).some(p=>!/^[.,]?\d{3}(?:[.,]|$)/.test(p)))return null;
  // 쉼표 하나가 빠져 읽힌 것(1864,600)은 받되, 뒤쪽 묶음이 세 자리가 아니면 버립니다.
  if(!/^\d+([.,]\d{3})*$/.test(s))return null;
  const v=Number(s.replace(/[.,]/g,''));
  return Number.isSafeInteger(v)?v:null;
}
// "일십삼만오천사백" → 135400. 읽지 못하는 글자가 있으면 0.
function hangulNumber(s){
  const D={일:1,이:2,삼:3,사:4,오:5,육:6,칠:7,팔:8,구:9},U={십:10,백:100,천:1000},B={만:1e4,억:1e8};
  let total=0,section=0,digit=0;
  for(const ch of s){
    if(D[ch]){if(digit)return 0;digit=D[ch]}
    else if(U[ch]){section+=(digit||1)*U[ch];digit=0}
    else if(B[ch]){total+=(section+digit||1)*B[ch];section=0;digit=0}
    else return 0;
  }
  const v=total+section+digit;
  return Number.isSafeInteger(v)?v:0;
}
// 두 낱말이 몇 글자 다른지(머리칸이 한두 글자 틀리게 읽힌 것을 알아보는 데 씁니다).
function distance(a,b){
  if(Math.abs(a.length-b.length)>2)return 9;
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];
    for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    row=next;
  }
  return row[b.length];
}
const comma=v=>v.toLocaleString('ko-KR');
const band=row=>[Math.min(...row.map(c=>c.y)),Math.max(...row.map(c=>c.y+c.h))];
const overlap=(a,b)=>{
  const ay=a.y+a.h/2,by=b.y+b.h/2;
  if(Math.abs(ay-by)>Math.max(a.h,b.h)*0.7)return false;
  const cross=Math.min(a.x2,b.x2)-Math.max(a.x,b.x);
  return cross>Math.min(a.x2-a.x,b.x2-b.x)*0.5;
};
// 두 번 읽은 숫자를 자리별로 묶습니다. 한 자리에 kor(한글 자료)와 eng(숫자용) 값이 들어갑니다.
function slots(rows,digits){
  const out=[];
  const add=(cell,key)=>{
    const v=amountOf(cell.t);
    if(v===null)return;
    let s=out.find(s=>overlap(s,cell));
    if(!s){s={x:cell.x,x2:cell.x2,y:cell.y,h:cell.h};out.push(s)}
    s[key]??=v;
  };
  rows.flat().forEach(c=>add(c,'kor'));
  digits.flat().forEach(c=>add(c,'eng'));
  return out;
}
const inRow=(all,row)=>{const [top,bottom]=band(row);return all.filter(s=>{const y=s.y+s.h/2;return y>=top&&y<=bottom}).sort((a,b)=>a.x-b.x)};
// 여러 자리의 읽기를 모아 가장 많이 나온 값을 고릅니다. 두 번 이상 나오고 다른 값보다 많을 때만 확실하다고 봅니다.
function vote(list){
  const count=new Map();
  for(const s of list)for(const v of [s.eng,s.kor])if(v)count.set(v,(count.get(v)||0)+1);
  const ranked=[...count].sort((a,b)=>b[1]-a[1]);
  if(!ranked.length)return {amt:0,choices:[]};
  const sure=ranked[0][1]>=2&&(ranked.length===1||ranked[0][1]>ranked[1][1]);
  // rival: 고른 금액과 다른데도 두 번 넘게 읽힌 금액. 한 번만 나온 것은 틀리게 읽힌 숫자로 보고 알리지 않는다.
  // 그런 금액이 있으면(합계와 세부 금액이 다르게 적힌 표) 많이 읽힌 쪽으로 정하지 않고 후보로만 돌려준다.
  // 크기가 딴판인 수(수량 칸의 ‘2’ 같은 것)는 같은 금액을 달리 읽은 것이 아니므로 견주지 않는다.
  // 다만 금액 꼴인 수(천 원 이상)가 두 번 넘게 읽혔으면 배율이 커도 견준다(합계 1,800,000과 세부 100,000).
  const close=(a,b)=>a>=1000&&b>=1000||a>=b/10&&a<=b*10;
  const rival=sure&&ranked[1]&&ranked[1][1]>=2&&close(ranked[1][0],ranked[0][0])?ranked[1][0]:0;
  return {amt:sure&&!rival?ranked[0][0]:0,choices:ranked.map(r=>r[0]).slice(0,4),rival};
}
const textCells=row=>row.filter(c=>hangul(c.t)>=2&&amountOf(c.t)===null);
// ‘활동’은 글꼴에 따라 ‘환동’으로 읽힌다. 예산 이름에 ‘환동’은 없으므로 바로잡는다(‘환동해’는 둔다).
const tidy=t=>String(t).replace(/^[\s*_,.|ㅣ:;、」」」-]+|[\s_|ㅣ、]+$/g,'').replace(/\s+/g,' ').replace(/환(\s?)동(?!해)/g,'활$1동');

// 작은 글자는 ‘운영비’가 ‘문영비’로, ‘졸업앨범’이 ‘물업일범’으로 읽힌다. 낱말이 아닌 꼴만 적어 두고 바로잡는다.
// 비슷한 말로 고쳐 주는 방식은 쓰지 않는다. ‘연구학교’와 ‘연계학교’, ‘독도교육’과 ‘독서교육’처럼 한두 획만 다른 진짜 이름이 많다.
const MISREAD=[
  [/복지(?:무선|우천|후선)/g,'복지우선'],[/맞출(?=\s?(?:통합|교육|지원|형|학습))/g,'맞춤'],[/태[불플]릿/g,'태블릿'],
  [/통학차[랑령]/g,'통학차량'],[/차랑(?=\s?(?:\(|유류|수리|임차|구입|관리))/g,'차량'],
  [/(?<=[가-힣)\]]\s?)(?:문영|운염|문염)(?=비|\s?물품|[\s)\]]|$)/g,'운영'],[/(?<=복지|교육|활동)운업(?=[\s)\]]|$)/g,'운영'],
  [/[졸물]업[널일앨얼][범병]/g,'졸업앨범'],[/[특톡]서(?=\s?(?:활동|논술|논을|교육|토론|주간|운영))/g,'독서'],[/독서논을/g,'독서논술'],[/사제동병/g,'사제동행'],[/운영준품/g,'운영물품'],
  [/([(（])(?:출액|총역|출역)[)）\]］]/g,'$1총액)'],[/([(（])(?:복적|옥적)[)）\]］]/g,'$1목적)'],[/([(（])입차[)）\]］]/g,'$1임차)'],[/([(（])직명[)）\]］]/g,'$1직영)'],
];
const budgetWords=text=>MISREAD.reduce((t,[from,to])=>t.replace(from,to),String(text));
// 두 글자의 첫소리·가운뎃소리·끝소리 가운데 몇 개가 다른지.
const jamo=(a,b)=>{const x=a.charCodeAt(0)-0xAC00,y=b.charCodeAt(0)-0xAC00;
  return x<0||y<0||x>11171||y>11171?9:(Math.floor(x/588)!==Math.floor(y/588))+(Math.floor(x%588/28)!==Math.floor(y%588/28))+(x%28!==y%28)};
const bizName=t=>budgetWords(tidy(t));

// 예산세부항목 명세서(지출결의서에 붙는 표)
function statement(rows,all){
  // 머리칸(정책사업·단위사업·세부사업 / 목·세목·원가통계비목 / 원인행위금액·지출결의금액)은 한두 글자 틀리게 읽혀도 알아봅니다.
  const HEAD=['정책사업','단위사업','세부사업','원가통계비목','원인행위금액','지출결의금액'];
  const head=c=>{const t=flat(c.t);return /(사업|금액|비목)$|^세?목$/.test(t)||HEAD.some(k=>distance(t,k)<=2)};
  const key=rows.map(r=>flat(r.map(c=>c.t).join('')));
  const start=key.findIndex(k=>/세부항목명세서|예산세부항목/.test(k));
  const etc=key.findIndex((k,i)=>i>start&&/기타명세서|타명세서/.test(k));
  const top=rows.slice(start+1,etc<0?rows.length:etc),bottom=etc<0?[]:rows.slice(etc+1);
  const isSum=r=>/^합계/.test(flat(r[0].t));
  const sumRow=top.find(isSum);
  // 꺾인 글자가 ‘2000’ 같은 수로 잘못 읽히기도 한다. 합계 줄의 금액 칸과 같은 자리에 있는 것만 금액으로 본다.
  const under=(sumRow?inRow(all,sumRow):[]).filter(m=>Math.max(m.eng||0,m.kor||0)>=100);
  const money=top.filter(r=>!isSum(r)).flatMap(r=>inRow(all,r)).filter(m=>!under.length||under.some(s=>m.x<s.x2&&m.x2>s.x));
  // 지출결의금액은 금액 줄의 맨 오른쪽 칸입니다. 줄이 하나일 때는 그 줄과 합계 줄, 아래 표의 금액이 모두 같은 값입니다.
  const rightmost=list=>list.length?[list[list.length-1]]:[];
  const lines=top.filter(r=>!isSum(r)&&inRow(all,r).length&&!textCells(r).length);
  // 사업·과목 줄은 금액 칸보다 왼쪽에 글자만 있는 줄입니다. 머리칸이 틀리게 읽혀 남더라도,
  // 금액 줄이 하나인 명세서에서는 합계 바로 위의 두 줄이 사업 줄과 과목 줄입니다.
  // 머리칸의 ‘목’ 같은 글자가 숫자 한두 자리로 읽히기도 한다. 금액 칸의 자리는 세 자리가 넘는 금액으로만 잡는다.
  const sums=money.filter(m=>Math.max(m.eng||0,m.kor||0)>=100);
  const edge=sums.length?Math.min(...sums.map(m=>m.x)):Infinity;
  // 두 줄에 걸친 금액 칸이 사업 줄과 한 줄로 묶여 읽히기도 한다(Windows 글꼴). 금액 칸 자리보다 왼쪽의 칸만 놓고 본다.
  const left=r=>r.filter(c=>c.x<edge);
  const names=top.filter(r=>!isSum(r)).map(left).filter(r=>textCells(r).length>=2&&textCells(r).length===r.length&&!r.every(head));
  const pair=lines.length<=1?names.slice(-2):names.slice(0,2);
  // 긴 사업 이름은 칸 안에서 두 줄로 꺾인다. 그러면 글자 줄이 둘보다 많거나 적게 나오고, 아래 과목 줄을 사업으로 잘못 고를 수 있다.
  // 이때는 folded로 알려 칸마다 다시 읽게 하고, 줄이 하나뿐이면 사업 이름을 비워 둔다.
  const wordy=top.filter(r=>!isSum(r)).map(left).filter(r=>textCells(r).some(c=>!head(c)));
  const folded=lines.length<=1&&(names.length!==2||wordy.length!==2),lone=folded&&names.length<2;
  const biz=lone?[]:pair[0]?.map(c=>bizName(c.t))||[],item=pair[lone?0:1]?.map(c=>bizName(c.t))||[];
  const paid=[],people=[];
  for(const r of bottom){
    const t=textCells(r),n=inRow(all,r);
    if(/내용|지급액|수령인구분/.test(flat(r.map(c=>c.t).join(''))))continue;
    if(isSum(r)){paid.push(...rightmost(n));continue}
    if(t.length>=2){people.push({who:tidy(t[t.length-2].t),what:tidy(t[t.length-1].t)});paid.push(...rightmost(n))}
  }
  const single=lines.length<=1;
  const {rival,...picked}=vote([...rightmost(sumRow?inRow(all,sumRow):[]),...(single?money:[]),...(single||people.length===1?paid:[])]);
  const title=people.length?people[0].what+(people.length>1?' 외 '+(people.length-1)+'건':''):'';
  const help=['예산세부항목 명세서',biz.length?'사업 '+biz.filter(Boolean).join(' › '):'',item.length?'과목 '+item.filter(Boolean).join(' › '):'',
    people.length?'수령인 '+people.map(p=>p.who).join(', '):'',lines.length>1?'세부사업이 여러 줄이에요. 합계 금액으로 읽었어요.':'',
    rival?'합계와 금액이 서로 다르게 적혀 있어요.':''].filter(Boolean);
  return {kind:'명세서',title,bizTxt:biz[biz.length-1]||'',bizNames:lone?[]:[...biz].reverse().concat(item),...(biz.length?{path:{unit:biz[biz.length-1],above:biz.slice(0,-1).reverse()}}:{}),
    ...(people.length?{vendor:(people[0].who+(people.length>1?' 외 '+(people.length-1)+'곳':'')).slice(0,60)}:{}),...picked,date:'',dates:[],help,...(folded?{folded}:{})};
}

// K-에듀파인 품의 등록 화면
// 품의 화면의 사업 줄: 글자 칸 셋 이상과 금액 칸 둘 이상이 함께 있는 첫 줄(제목 아래, 합계 줄 위).
const titleAt=key=>key.findIndex(k=>/^[^가-힣]*제목/.test(k)&&!/Byte|\(0\/|개요/i.test(k));
function bizLine(rows,all){
  const key=rows.map(r=>flat(r.map(c=>c.t).join(' '))),sum=key.findIndex(k=>/합계/.test(k)),stop=sum<0?rows.length:sum;
  return rows.slice(Math.max(titleAt(key),0)+1,stop).find(r=>textCells(r).length>=3&&inRow(all,r).length>=2);
}
const isProposal=whole=>/품의번호|요구일자|세부사업잔액/.test(whole)&&/제목/.test(whole);
function proposal(rows,digits,all){
  const key=rows.map(r=>flat(r.map(c=>c.t).join(' ')));
  const whole=key.join('\n');
  const titleRow=titleAt(key);
  const title=titleRow<0?'':tidy(rows[titleRow].map(c=>c.t).join(' ').replace(/^[^가-힣]*제\s*목/,''));
  // 개요의 "금135,400원(일십삼만오천사백원)": 숫자와 한글 금액이 같은 값을 두 번 적은 것이라 서로 맞으면 확실합니다.
  let amt=0,choices=[];
  const notes=[];
  const said=whole.match(/금([\d?.,]{3,})원?\(?금?([일이삼사오육칠팔구십백천만억]{2,})원/);
  if(said){
    const word=hangulNumber(said[2]),shown=said[1].replace(/[.,]/g,''),want=String(word);
    const miss=shown.length===want.length?[...shown].filter((ch,i)=>ch!==want[i]).length:9;
    if(word&&miss<=1)amt=word;
    else if(word)choices.push(word);
    if(/^\d+$/.test(shown)&&Number(shown)!==word)choices.push(Number(shown));
  }
  const sumRow=rows.find(r=>/합계/.test(flat(r.map(c=>c.t).join(''))));
  const sumNums=sumRow?inRow(all,sumRow):[];
  const line=bizLine(rows,all);
  // 오른쪽 맞춤 금액이 옆 칸 글자와 붙어 읽히면 앞의 숫자를 떼어 냅니다.
  const names=line?textCells(line).map(c=>c.again?bizName(c.again):bizName(tidy(c.t).replace(/^[\d.,_\s]+(?=[가-힣])/,''))):[];
  const nums=line?inRow(all,line):[];
  const last=line?Math.max(...textCells(line).map(c=>c.x2)):0;
  const right=nums.filter(s=>s.x>=last);
  const tableVote=vote([...(right.length>=3?[right[2]]:[]),...(sumNums.length>=3?[sumNums[sumNums.length-1]]:[])]);
  if(!amt){
    choices=[...new Set([...choices,...tableVote.choices])].slice(0,4);
    if(tableVote.amt&&(!choices.length||choices[0]===tableVote.amt))amt=tableVote.amt;
  }else if(tableVote.choices.length&&!tableVote.choices.includes(amt)){
    notes.push('개요에 적힌 금액으로 넣었어요. 표의 요구금액은 '+comma(tableVote.choices[0])+'원으로 읽혀 원본과 대조해 주세요.');
  }
  const agreed=s=>s&&(s.eng&&s.eng===s.kor?s.eng:0);
  const have=agreed(right[0])||agreed(sumNums[0]),left=agreed(right[1])||agreed(sumNums[1]);
  // 요구일자: 완료요구일자가 아닌 첫 날짜. 회계연도와 맞지 않는 연도는 그대로 넣지 않습니다.
  const fiscal=Number(whole.match(/회계연도[^\d]{0,6}(20\d\d)/)?.[1])||0;
  const dateRow=key.findIndex(k=>/요구일자/.test(k));
  const dates=[];
  let date='';
  if(dateRow>=0){
    const read=text=>{const m=text.match(/(20\d\d)[-.]?(\d\d)[-.]?(\d\d)/);return m?{y:+m[1],m:+m[2],d:+m[3]}:null};
    const [top,bottom]=band(rows[dateRow]);
    const again=digits.find(r=>{const y=(band(r)[0]+band(r)[1])/2;return y>=top&&y<=bottom});
    // 완료요구일자 칸보다 왼쪽에 있는 날짜만 요구일자로 봅니다.
    const limit=rows[dateRow].find(c=>/완료요구/.test(flat(c.t)))?.x??Infinity;
    const before=r=>flat(r.filter(c=>c.x<limit).map(c=>c.t).join(' ')).replace(/완료요구일자.*$/,'');
    const first=read(before(rows[dateRow]).replace(/^.*?요구일자/,'')),second=again?read(before(again)):null;
    const ok=x=>x&&x.m>=1&&x.m<=12&&x.d>=1&&x.d<=31;
    const iso=x=>x.y+'-'+String(x.m).padStart(2,'0')+'-'+String(x.d).padStart(2,'0');
    const pick=[first,second].filter(ok);
    const sane=x=>!fiscal||Math.abs(x.y-fiscal)<=1;
    const same=pick.length===2&&iso(pick[0])===iso(pick[1]);
    const good=pick.find(sane);
    if(good&&(same||pick.length===1||pick.filter(sane).length===1)){date=iso(good);dates.push({label:'요구일자',date})}
    else if(pick[0]&&fiscal){
      // 월·일은 읽혔는데 연도가 회계연도와 맞지 않을 때: 회계연도(3월~다음 해 2월)에 맞춘 날짜를 제안하고 알립니다.
      const fixed={...pick[0],y:pick[0].m>=3?fiscal:fiscal+1};
      date=iso(fixed);dates.push({label:'요구일자(연도 확인)',date});
      notes.push('요구일자의 연도가 '+pick[0].y+'년으로 읽혀 회계연도 '+fiscal+'에 맞춰 넣었어요. 확인해 주세요.');
    }
  }
  const help=['에듀파인 품의 화면',names.length?'사업 '+[names[0],names[1]].filter(Boolean).join(' › '):'',names[3]?'산출내역 '+names[3]:'',
    have?'예산현액 '+comma(have)+'원':'',left?'예산잔액 '+comma(left)+'원':'',...notes].filter(Boolean);
  // 세부사업 › 세부항목 › 산출내역. 칸을 다 읽었을 때만 쓴다(하나가 빠지면 원가통계비목을 산출내역으로 잘못 안다).
  const path=names.length===4?{unit:names[0],project:names[1],leaf:names[3]}:names[0]?{unit:names[0]}:null;
  // 예산현액과 예산잔액은 두 줄에 같은 값이 적힌다. 둘이 같을 때만 새 사업의 예산으로 제안한다.
  const twice=i=>{const a=agreed(right[i]),b=agreed(sumNums[i]);return a&&a===b?a:0};
  const allocation=names.length===4&&right.length===3&&sumNums.length===3?twice(0):0,balance=allocation?twice(1):0;
  const vendor=shopName(rows.map(r=>r.map(c=>c.t).join(' ')).join('\n'));
  return {kind:'품의',title,bizTxt:names[0]||'',bizNames:[names[0],names[1],names[3],names[2]].filter(Boolean),...(path?{path}:{}),
    ...(allocation?{allocation}:{}),...(balance&&allocation>=balance+amt?{balance}:{}),...(hangul(vendor)>=2?{vendor}:{}),amt,choices,date,dates,help};
}

// 인쇄 품의서에는 품의일자 외에도 납품 기한, 잔액, 예상금액이 있다.
// 예산내역에서 품의금액 열의 내역 합과 합계가 일치할 때만 채운다.
function printForm(rows){
  const line=r=>flat(r.map(c=>c.t).join(''));
  const at=rows.findIndex(r=>line(r).includes('순번')&&r.some(c=>flat(c.t)==='품의금액'));
  const head=rows[at]||[],k=head.findIndex(c=>flat(c.t)==='품의금액');
  const note=rows.slice(0,at).map(line).join('|'),m=note.match(/품의일자[^\d|]{0,6}(20\d\d)년(\d{1,2})월(\d{1,2})일/);
  let date='',amt=0,title='',bizTxt='',project='';
  if(m){
    const d=new Date(Date.UTC(+m[1],m[2]-1,+m[3]));
    if(d.getUTCMonth()===m[2]-1&&d.getUTCDate()===+m[3])date=d.toISOString().slice(0,10);
  }
  const section=rows.findIndex(r=>line(r).includes('품목내역'));
  const item=section<0?null:rows.slice(section+1).find(r=>/^\d+-\d+/.test(line(r)));
  if(item)title=tidy(item.map(c=>c.t).join(' ').replace(/^\s*\d+\s*-\s*\d+\s*[,，]?\s*/, '').split(/\s+\d/)[0]);
  if(at>=0&&k>0&&head[k+1]){
    const mid=c=>(c.x+c.x2)/2,lo=(mid(head[k-1])+mid(head[k]))/2,hi=(mid(head[k])+mid(head[k+1]))/2;
    const sectionRows=rows.slice(at+1,section>=0?section:undefined);
    const sum=sectionRows.findIndex(r=>/^합계/.test(line(r)));
    const money=r=>{
      const cells=r.filter(c=>mid(c)>lo&&mid(c)<hi);
      return cells.length===1?amountOf(cells[0].t):null;
    };
    if(sum>0){
      const parts=sectionRows.slice(0,sum),vals=parts.map(money),total=money(sectionRows[sum]);
      if(parts.length===1){
        bizTxt=bizName(parts[0].map(c=>c.t).join(' ').replace(/^\s*\d+\s*/,'').split(/[[【\d(]/)[0]);
        // 세부항목은 그 머리칸 아래에 놓인 칸이다. 옆 칸(산출내역)의 잔글자가 붙어 읽히면 두 칸의 경계까지만 다시 읽은 글(again)을 쓴다.
        const k2=head.findIndex(c=>/^세부항[목록]$/.test(flat(c.t))),cell=k2>0&&parts[0].find(c=>c.x<head[k2].x2&&c.x2>head[k2].x);
        if(cell&&hangul(bizTxt)>=2&&(cell.again||head[k2+1]&&cell.x2<head[k2+1].x))project=bizName(groupName(String(cell.again||cell.t).replace(/\s*[(（].*$/,'')));
      }
      if(total&&vals.every(v=>v!==null)&&vals.reduce((a,b)=>a+b,0)===total)amt=total;
    }
  }
  return {kind:'품의',title,bizTxt,bizNames:[bizTxt,project].filter(Boolean),...(bizTxt?{path:{unit:bizTxt,...(hangul(project)>=2?{project}:{})}}:{}),amt,choices:[],date,dates:date?[{date,label:'품의일자'}]:[],
   help:['인쇄 품의서',title?'첫 품목을 건명으로 제안했어요.':'건명을 확인하세요.',amt?'품의금액과 합계가 일치해요.':'금액을 원본과 대조하세요.']};
}


// 제목과 품의일이 잘린 에듀파인 화면. 어두운 머리글과 작은 숫자를 칸별로 다시 읽는다.
// 품목 표의 단가와 수량, 예산잔액은 요구금액의 근거로 쓰지 않는다.
const ITEMHEAD=['수량','단위','예상단가','예상금액','내용','규격','순번'];
// 품목 표의 머리칸. 흐린 캡처에서는 ‘수랑 | 난취 | 에강한가 | 예싱금액’처럼 읽히므로 칸마다 자모로 견줘 셋 이상 맞으면 머리칸으로 본다.
const itemHead=r=>{
 const like=(t,k)=>t.length===k.length&&[...t].reduce((n,c,i)=>n+jamo(c,k[i]),0)<=k.length;
 const got=ITEMHEAD.filter(k=>r.some(c=>like(flat(c.t).replace(/[^가-힣]/g,''),k)));
 return got.length>=3&&(got.includes('예상금액')||got.includes('예상단가'))&&!r.some(c=>amountOf(c.t)!==null)
};
function itemForm(rows){
 const key=r=>flat(r.map(c=>c.t).join(''));
 const head=rows.findIndex(r=>/세부사업.*예산현액.*요구금액/.test(key(r)));
 const detail=rows.findIndex((r,i)=>i>head&&(/수량.*단가.*금액/.test(key(r))||itemHead(r)));
 if(head<0||detail<head+3)return null;
 const sum=rows.findIndex((r,i)=>i>head&&/^합계/.test(key(r)));
 if(sum<=head+1||sum>=detail)return null;
 const data=rows.slice(head+1,sum),one=data.length===1?data[0]:null;
 const lastMoney=r=>{
   const s=flat(r.at(-1)?.t||'');
   return /^[₩￦]?\d[\d,.]*원?$/.test(s)?amountOf(s.replace(/원$/,'')):null
 };
 const total=lastMoney(rows[sum]),same=(rs)=>{
   const values=rs.map(lastMoney);
   return values.length&&values.every(v=>v!==null)&&values.reduce((a,b)=>a+b,0)===total
 };
 const items=[];
 for(const row of rows.slice(detail+1)){
   if(!/^\d+$/.test(flat(row[0]?.t))||row.length<4)break;
   items.push(row)
 }
 const ok=total>0&&same(data)&&same(items);
 const names=one?.length===8?[one[0],one[2],one[3],one[4]].map(c=>bizName(c.t)):[];
 const left=flat(rows[sum].at(-2)?.t||'');
 const have=one?.length===8&&rows[sum].length===4&&amountOf(one[5].t);
 const allocation=have&&have===amountOf(rows[sum][1].t)?have:0;
 // 이 화면에는 건명이 없다. 품목이 읽혔으면 학교에서 쓰는 대로 ‘첫 품목 외 몇 건’으로 제안한다.
 const first=tidy(items[0]?.[1]?.t||''),named=hangul(first)>=2?first+(items.length>1?' 외 '+(items.length-1)+'건':''):'';
 // 예산잔액은 사업 줄과 합계 줄에 같은 값이 두 번 적힌다. 둘이 같게 읽혔을 때만 숫자로 넘긴다(초과하면 음수).
 const signed=t=>{const s=flat(t||''),m=/^[-−－]/.test(s),v=/^[-−－]?\d[\d,.]*$/.test(s)?amountOf(s.replace(/^[-−－]/,'')):null;return v===null?null:m?-v:v};
 const bal=rows[sum].length===4?signed(rows[sum].at(-2)?.t):null;
 const balance=allocation&&bal!==null&&one?.length===8&&signed(one[6].t)===bal?bal:null;
 const help=['에듀파인 요구금액',allocation?'예산현액 '+comma(allocation)+'원 · 전체 사업 예산인지 확인하세요.':'',ok?'요구금액과 품목 '+items.length+'건의 합계가 일치해요.':'요구금액과 품목 합계를 확인하세요.',
  /^[-−]?\d[\d,.]*$/.test(left)&&rows[sum].length===4?'예산잔액 '+left+'원':'',
  named?'첫 품목을 건명으로 제안했어요.':'건명은 원본을 확인해 주세요.'].filter(Boolean);
 return {kind:'품의',allocation,title:named||names[3]||'',bizTxt:names[0]||'',bizNames:names,amt:ok?total:0,
  // 세부사업 › 세부항목 › 산출내역. 예산현액은 이 줄의 예산이라, 새 사업으로 넣을 때 이 이름으로 제안한다.
  ...(names.length===4&&names[0]&&names[1]&&names[3]?{path:{unit:names[0],project:names[1],leaf:names[3]}}:{}),
  ...(balance!==null?{balance}:{}),undated:true,
  choices:!ok&&total?[total]:[],date:'',dates:[],help};
}
async function readItemTable(table,pixels,width,height,reader){
 const rows=table.rows,plain=rows.map(r=>flat(r.map(c=>c.t).join('')));
 if(!reader||!plain.some((t,i)=>/수량.*단위|단가.*금액/.test(t)||itemHead(rows[i]))||!plain.some(t=>/사업|예산|통계비목/.test(t)))return null;
 const cells=rows.flat();
 if(!cells.length||cells.length>400)return null;
 const heights=cells.map(c=>c.h).sort((a,b)=>a-b);
 const h=Math.max(8,heights[Math.floor(heights.length/2)]);
 const unit=Math.max(1,Math.min(h/18,width/2560));
 const boxes=cells.map(c=>({cx:(c.x+c.x2)/2,cy:c.y+c.h/2,w:c.x2-c.x+7*unit,h:Math.min(24*unit,c.h+6*unit),ux:1,uy:0}));
 const read=await reader(pixels,width,height,boxes);
 if(!read||read.length!==cells.length)return null;
 let j=0;
 const corrected=rows.map(r=>r.map(c=>({...c,t:read[j]?.text||c.t,box:boxes[j++],was:c.t})));
 // 금액이 함께 있는 줄(사업 줄과 품목 줄)의 이름만 한 번 더 읽는다. 단추와 머리칸은 쓰지 않으므로 그대로 둔다.
 const names=corrected.filter(r=>r.some(c=>amountOf(c.t)>=1000)).flatMap(textCells).slice(0,60);
 const sure=await sureNames(names.map(c=>({cx:c.box.cx,cy:c.box.cy,w:c.x2-c.x,tall:c.box.h,first:c.t,was:c.was})),pixels,width,height,reader);
 names.forEach((c,i)=>{c.t=sure[i].text;if(sure[i].low)c.low=true});
 const fields=itemForm(corrected);
 if(!fields)return null;
 const text=corrected.map(r=>r.map(c=>c.t).filter(Boolean).join(' | ')).join('\n');
 const faint=blurry(names.filter(c=>c.low).map(c=>bizName(c.t)));
 return {fields:{...fields,...(faint?{low:true}:{}),help:[...fields.help,faint].filter(Boolean).join(' · ')},text}
}
function budgetFromTable(table){
  const rows=(table?.rows||[]).filter(r=>r.length),digits=(table?.digits||[]).filter(r=>r.length);
  const text=rows.map(r=>r.map(c=>c.t).join(' | ')).join('\n').slice(0,12000);
  const whole=flat(text);
  const all=slots(rows,digits);
  let fields=itemForm(rows);
  if(/품의일자/.test(whole)&&/품의금액/.test(whole)&&/예산내역|품목내역/.test(whole))fields=printForm(rows);
  else if(/세부항목명세서|예산세부항목/.test(whole)||/정책사업/.test(whole)&&/단위사업/.test(whole))fields=statement(rows,all);
  else if(isProposal(whole))fields=proposal(rows,digits,all);
  if(fields){
    if(!fields.amt&&fields.choices.length)fields.help.push('금액이 '+fields.choices.map(v=>comma(v)+'원').join(' / ')+'으로 읽혔어요. 원본과 대조해 골라 주세요.');
    else if(!fields.amt)fields.help.push('금액을 직접 확인해 주세요.');
    fields.help=fields.help.join(' · ');
  }
  return {text,fields};
}
// 칸마다 읽은 글은 낱글자 사이가 벌어진다(‘교 육 활동’). 한 글자만 떨어진 곳을 붙인다.
const close=t=>{let s=tidy(t),was;do{was=s;s=s.replace(/(^|\s)([가-힣]) (?=[가-힣])/g,'$1$2')}while(s!==was);return s};
// 표의 선으로 나눈 칸(grid)에서 합계 바로 위 두 줄이 사업 줄과 과목 줄이다. 칸 수가 맞지 않으면 쓰지 않는다.
function namesFromGrid(grid){
  const at=(grid||[]).findIndex(r=>/^합계/.test(flat(r[0]||'')));
  if(at<2)return null;
  const words=r=>r.filter(t=>hangul(t)>=2&&amountOf(t)===null).map(t=>budgetWords(close(t)));
  const biz=words(grid[at-2]),item=words(grid[at-1]);
  return biz.length===3&&item.length===3?{biz,item}:null;
}
// 캡처 하나를 읽어 예산 칸을 채운다. 사업 이름이 두 줄로 꺾인 명세서만 칸마다 한 번 더 읽는다(몇 초 더 걸린다).
// 열 제목이 잘린 집행 현황. 오른쪽 정렬된 다섯 열이 반복되는 경우에만 후보를 만든다.
// 두 번째 글자 칸이 없는 줄은 사업 합계/소계이므로 세부 항목과 함께 더하지 않는다.
function ledgerRows(table,width,work){
 const list=[],parents=[],labels=table.rows||[],digits=(table.digits||[]).flat();
 for(const r of labels){
  const cells=r.filter(c=>c.x2>width*.52);
  if(cells.length!==5)continue;
  const stride=(cells[4].x2-cells[0].x2)/4;
  if(stride<width*.065||stride>width*.14||cells[4].x2<width*.93||
    cells.some((c,i)=>Math.abs(c.x2-cells[0].x2-i*stride)>stride*.34))continue;
  const name=r.find(c=>c.x>=width*.17&&c.x<width*.42&&c.x2<cells[0].x&&hangul(c.t)>=2);
  const lead=r.find(c=>c.x<width*.13&&c.x2<(name||cells[0]).x);
  // 둘째 글자 칸이 없는 줄은 합계이거나 상위 사업이다. 금액은 쓰지 않고, 아래 세부 내역의 묶음 이름으로만 쓴다.
  if(!name&&lead&&hangul(lead.t)>=2)parents.push({at:list.length,cell:lead});
  if(!name||!lead)continue;
  const other=cells.map(c=>digits.find(x=>overlap(c,x))?.t||'');
  list.push({name,cells,other,lead});
  if(list.length>80)break;
 }
 if((!work&&list.length<2)||!list.some(r=>[...r.other,...r.cells.map(c=>c.t)].some(t=>/\d[,.]\d{3}/.test(t))))return [];
 // 금액은 오른쪽 맞춤이다. 끝 숫자를 놓쳐 짧게 잡힌 칸(‘895,8’)은 그 열의 오른쪽 끝까지 늘린다.
 for(let i=0;i<5;i++){
  const ends=list.map(r=>r.cells[i].x2).sort((a,b)=>a-b),end=ends[ends.length>>1];
  if(list.length>=4)for(const r of list)if(r.cells[i].x2<end&&end-r.cells[i].x2<width*.03)r.cells[i]={...r.cells[i],x2:end}
 }
 return Object.assign(list,{parents})
}
// 나무 모양 표에서는 접기 단추가 글자로 읽혀 이름 앞에 붙는다(‘ㅁ 교육복지’, ‘모[초]통학’). 닫는 괄호가 어긋난 ‘[초)’도 바로잡는다.
const groupName=t=>budgetWords(close(String(t||'').replace(/[|›]/g,' ').replace(/^[^\[［(（가-힣A-Za-z0-9]+/,'').replace(/^\S{1,2}\s*(?=[\[［])/,'')
 .replace(/^\S\s+(?=[가-힣(（])/,'').replace(/^([\[［][^\]］)）\s]{1,4})[)）]/,'$1]')
 // ‘[초]학생맞춤’의 닫는 괄호가 빠져 읽힌 것.
 .replace(/^[\[［](초|중|고|유|특|공통)(?=[가-힣])(?!.*[\]］])/,'[$1]'))).slice(0,80);
// 세부 내역마다 바로 위 묶음(세부사업 › 세부항목)을 붙인다. 들여쓰기가 가장 깊은 상위 줄이 바로 위 묶음이고, 그보다 한 단계 얕은 줄이 그 위다.
// 세부 내역과 같은 깊이에 있는 줄은 묶음이 아니라 소계이므로 쓰지 않는다.
// 접기 단추의 왼쪽 끝을 그림에서 직접 잰다. 글자 읽기는 단추를 글자로 읽기도 하고 빼기도 해서, 읽힌 칸의 왼쪽 끝은 한 단계씩 흔들린다.
// 거의 모든 줄에 있는 세로 선(표 테두리)은 뺀다. 그림이 없으면 읽힌 칸의 위치를 그대로 쓴다.
function inkEdges(cells,pixels,width,height){
 if(!pixels||pixels.length<width*height)return cells.map(c=>c.x);
 const cols=cells.map(c=>{
  const a=Math.max(0,Math.round(c.y+c.h*.2)),b=Math.min(height,Math.round(c.y+c.h*.8)),end=Math.max(0,Math.min(width,Math.round(c.x2))),out=new Uint8Array(end);
  let bg=0,n=0;
  for(let y=a;y<b;y++)for(let x=end;x<Math.min(width,end+20);x++){bg+=pixels[y*width+x];n++}
  bg=n?bg/n:255;
  for(let x=0;x<end;x++){let d=0;for(let y=a;y<b&&d<2;y++)if(pixels[y*width+x]<bg-45)d++;out[x]=d>=2?1:0}
  return out
 });
 const lim=Math.min(...cols.map(a=>a.length)),border=new Uint8Array(lim);
 if(cells.length>=4)for(let x=0;x<lim;x++)border[x]=cols.filter(a=>a[x]).length>=cells.length*.8?1:0;
 return cols.map((a,i)=>{const x=a.findIndex((d,j)=>d&&!border[j]);return x<0?cells[i].x:x})
}
async function ledgerGroups(list,pixels,width,height,reader,normal){
 const from=list.parents||[];
 if(!from.length)return [];
 // 한 단계의 들여쓰기는 글자 높이쯤이다.
 const tol=Math.max(3,normal*.35),edge=inkEdges([...list.map(r=>r.lead),...from.map(p=>p.cell)],pixels,width,height);
 const leaf=Math.min(...edge.slice(0,list.length));
 const ps=from.map((p,i)=>({...p,x:edge[list.length+i]})).filter(p=>p.x<leaf-tol);
 if(!ps.length)return [];
 let texts=ps.map(p=>p.cell.t);
 if(reader){
  const boxes=ps.map(({cell:c})=>{const pad=Math.max(2,c.h*.18);return {cx:(c.x+c.x2)/2,cy:c.y+c.h/2,w:c.x2-c.x+2*pad+normal*.28,h:Math.min(c.h+pad*2,normal),ux:1,uy:0}});
  const read=await reader(pixels,width,height,boxes);
  // 접기 단추가 이름에 붙어 읽힌 것(‘다교육복지’)은 처음 읽기에서 단추가 따로 떨어져 읽혔을 때(‘도 교육복지’) 그 한 글자를 뗀다.
  const pick=(t,r)=>{
   r=String(r||'').trim();
   if(hangul(r)<2)return t;
   return /^\S\s+\S/.test(String(t).trim())&&!/^\S\s/.test(r)&&flat(r).length===flat(t).length?r.slice(1):r
  };
  if(read?.length===boxes.length){
   texts=texts.map((t,i)=>pick(t,read[i]?.text));
   // 왼쪽을 넓히면 접기 단추가 더 들어오므로 좌우는 그대로 두고 높이만 바꿔 다시 읽는다.
   const sure=await sureNames(ps.map(({cell:c},i)=>({cx:boxes[i].cx,cy:boxes[i].cy,w:boxes[i].w,tall:Math.min(c.h,normal/1.45),fixed:true,first:texts[i],was:''})),pixels,width,height,reader,
    (t,x)=>{const own=ps.find((p,i)=>boxes[i].cx===x.cx&&boxes[i].cy===x.cy)?.cell.t||'';return hangul(t)>=2?pick(own,t):''});
   texts=sure.map(r=>r.text);
  }
 }
 const named=ps.map((p,i)=>({...p,n:groupName(texts[i])})).map(p=>({...p,total:/(?:합|총|소)계$/.test(flat(p.n))&&flat(p.n).length<=4}));
 const levels=[];
 for(const x of named.filter(p=>!p.total).map(p=>p.x).sort((a,b)=>a-b))if(!levels.length||x-levels.at(-1)>tol)levels.push(x);
 const depth=p=>levels.filter(x=>x<p.x-tol).length,deep=levels.length-1;
 const out=[];let unit='',project='',k=0;
 for(let i=0;i<list.length;i++){
  for(;k<named.length&&named[k].at<=i;k++){
   const p=named[k],d=p.total?-1:depth(p);
   if(d===deep)project=p.n;
   else if(d===deep-1){unit=p.n;project=''}
   else unit=project='';
  }
  out.push({unit,project})
 }
 return out
}
async function readLedger(table,pixels,width,height,reader,work){
 const list=ledgerRows(table,width,work);
 if(!list.length)return null;
 const boxes=[],uncropped=[];
 // 표 선까지 잡은 칸은 높이가 두 배 가까워진다. 같은 표의 작은 숫자 칸을 기준으로 자른다.
 const hs=list.flatMap(r=>r.cells.map(c=>c.h)).sort((a,b)=>a-b);
 const normal=hs[Math.floor(hs.length*.2)]*1.45;
 for(const {name,cells} of list.slice(0,80)){
  for(const c of [name,cells[0],cells[1],cells[3]]){
   const pad=Math.max(2,c.h*.18);
   if(c!==name)uncropped.push({cx:(c.x+c.x2)/2,cy:c.y+c.h/2,w:c.x2-c.x+2*pad,h:c.h+pad*2,ux:1,uy:0});
   boxes.push({cx:(c.x+c.x2)/2,cy:c.y+c.h/2,w:c.x2-c.x+2*pad+normal*.28,h:Math.min(c.h+pad*2,normal),ux:1,uy:0})
  }
 }
 // 가는 숫자와 테두리가 붙을 때는 여백을 바꾼 결과와 대조한다.
 const alt=boxes.filter((_,i)=>i%4).map(c=>({...c,h:c.h*1.08,w:Math.max(4,c.w-normal*.2)}));
 const extra=reader?await reader(pixels,width,height,boxes.concat(alt,uncropped)):null;
 const retry=[];
 // 내역 이름도 한 번 더 읽어 대조한다. 금액은 세 칸의 합으로 대조하므로 여기서는 이름만 읽는다.
 const named=await sureNames(list.slice(0,80).map(({name:c},i)=>({cx:(c.x+c.x2)/2,cy:c.y+c.h/2,w:c.x2-c.x,tall:Math.min(c.h,normal/1.45),first:extra?.[i*4]?.text,was:c.t})),pixels,width,height,extra&&reader);
 const rows=list.slice(0,80).map(({name,cells,other},i)=>{
  const read=k=>extra?.[i*4+k]?.text||'';
  const second=k=>extra?.[boxes.length+i*3+k-1]?.text||'';
  const original=k=>extra?.[boxes.length+alt.length+i*3+k-1]?.text||'';
  const negative=(col,k)=>[cells[col].t,other[col],read(k),second(k),original(k)].some(t=>/[-－−–—△▲▽▼]|[（(].*\d.*[）)]/.test(t));
  // 집행표의 잔액만 음수를 허용한다. 부호를 보지 못한 숫자에 임의로 붙이지 않는다.
  const money=(text,k)=>{
   // 칸 옆의 표 선이 글자로 읽힌 것(‘800,000|’, ‘365,200]’)은 떼고 읽는다. 괄호와 부호는 빼는 돈일 수 있어 그대로 둔다.
   const raw=String(text||'').trim().replace(/^[|｜ㅣ\[\]{}↓↑\s]+|[|｜ㅣ\[\]{}↓↑\s]+$/g,'');
   const minus=k===3&&/^[-−－]/.test(raw);
   const digits=minus?raw.slice(1).trim():raw;
   if(!/^[₩￦]?\s*[\d,. ]+$/.test(digits))return null;
   const n=amountOf(digits);
   return n===null?null:minus?-n:n
  };
  const values=(col,k)=>{
   const signed=negative(col,k);
   if(signed&&k!==3)return [];
   return [...new Set([read(k),second(k),original(k),other[col],cells[col].t]
    .map(t=>money(t,k)).filter(v=>v!==null&&(!signed||v<0)))]
  };
  const bs=values(0,1),xs=values(1,2),ls=values(3,3);
  const fits=bs.flatMap(b=>xs.filter(x=>ls.includes(b-x)).map(x=>[b,x]));
  const matches=fits.filter(([b,x])=>[b,x,b-x].every((v,j)=>[read(j+1),second(j+1),original(j+1)].some(t=>money(t,j+1)===v)));
  // 서로 다른 판독에서 숫자를 섞어 두 가지 합이 만들어지면, 한 번에 세 칸이 맞은 경우만 제안한다.
  const whole=matches.filter(([b,x])=>[read,second,original].some(get=>
   [b,x,b-x].every((v,j)=>money(get(j+1),j+1)===v)));
  // ‘1,000,000’의 앞쪽만 잘려 ‘1,000’으로 한 번 읽힌 것은 다른 합이 아니다. 두 번 넘게 온전히 읽힌 쪽을 둔다.
  const times=(v,j)=>[read,second,original].filter(get=>money(get(j+1),j+1)===v).length;
  const together=whole.filter(f=>!whole.some(g=>g!==f&&g.every((v,j)=>v!==f[j]&&String(v).startsWith(String(f[j]))&&times(v,j)>=2&&times(f[j],j)===1)));
  // 한 번에 완성된 서로 다른 두 합이 있으면 그대로 보류한다.
  if(extra&&!together.length&&fits.length!==1&&!negative(0,1)&&!negative(1,2)&&!negative(3,3))
   retry.push({i,values:[bs,xs,ls],fits,seen:[1,2,3].map(k=>[read(k),second(k),original(k)].map(t=>money(t,k)))});
  const only=fits.length===1?fits[0]:together.length===1?together[0]:[];
  return {n:budgetWords(close(hangul(named[i].text)>=2?named[i].text:name.t)),...(named[i].low?{low:true}:{}),b:only[0]??null,x:only[1]??null,
   left:only.length?only[0]-only[1]:ls.length===1?ls[0]:null,top:Math.max(0,(name.y-name.h*.5)/height),bottom:Math.min(1,(name.y+name.h*1.5)/height)};
 });
 // 세로 표 선이 1로 붙은 경우, 맞지 않은 줄만 여백을 두 가지로 바꿔 다시 읽는다.
 // 두 판독의 세 금액이 모두 같고 기존 두 칸 이상과 일치할 때만 제안한다. 빈칸을 역산하지 않는다.
 if(retry.length){
  const crop=(i,m,wide,down)=>boxes.slice(i*4+1,i*4+4).map(c=>({...c,h:c.h*m,w:c.w*wide,cy:c.cy+normal*down}));
  const numbers=list=>list.map(c=>String(c?.text||'').trim().replace(/^[|｜ㅣ\[\]{}↓↑\s]+|[|｜ㅣ\[\]{}↓↑\s]+$/g,'')).map(t=>/^[₩￦]?\s*[\d,. ]+$/.test(t)?amountOf(t):null);
  const crops=retry.flatMap(({i})=>[...crop(i,.85,1.12,0),...crop(i,1,1.12,0)]);
  const again=await reader(pixels,width,height,crops),still=[];
  if(again?.length===crops.length)retry.forEach(({i,values,fits,seen},k)=>{
   const v=numbers(again.slice(6*k,6*k+6)),[b,x,left]=v;
   if(!v.includes(null)&&b-x===left&&v.slice(3).every((n,j)=>n===v[j])&&values.filter((a,j)=>a.includes(v[j])).length>=2&&
      (!fits.length||fits.some(([a,c])=>a===b&&c===x))){Object.assign(rows[i],{b,x,left});return}
   if(!fits.length)still.push({i,reads:[0,1,2].map(j=>[...seen[j],v[j],v[j+3]])})
  });
  // 그래도 맞는 합이 없는 줄은 칸을 조금 아래로 내려 위쪽 선을 피해 세 번 더 읽는다(‘480’이 ‘460’으로 읽히던 줄).
  // 세 칸이 저마다 두 번 넘게 같은 값으로 읽혔고 그 값들로 맞는 합이 하나뿐일 때만 쓴다. 두 칸은 가장 자주 읽힌 값이어야 한다.
  const low=still.flatMap(({i})=>[...crop(i,.8,1,.08),...crop(i,.8,1.06,.08),...crop(i,.9,1,.08)]);
  const last=low.length?await reader(pixels,width,height,low):null;
  if(last?.length===low.length)still.forEach(({i,reads},k)=>{
   const v=numbers(last.slice(9*k,9*k+9));
   const tally=reads.map((own,j)=>{const n=new Map();for(const t of [...own,v[j],v[j+3],v[j+6]])if(t!==null)n.set(t,(n.get(t)||0)+1);
    return [...n].filter(([,c])=>c>=2).sort((p,q)=>q[1]-p[1])});
   const sums=tally[0].flatMap(([p])=>tally[1].filter(([q])=>tally[2].some(([t])=>t===p-q)).map(([q])=>[p,q,p-q]));
   if(sums.length!==1||sums[0].filter((n,j)=>n===tally[j][0][0]&&tally[j][0][1]>=3).length<2)return;
   Object.assign(rows[i],{b:sums[0][0],x:sums[0][1],left:sums[0][2]})
  })
 }
 const groups=await ledgerGroups(list,pixels,width,height,reader,normal);
 rows.forEach((r,i)=>Object.assign(r,groups[i]||{unit:'',project:''}));
 return {ledger:rows,more:list.length>rows.length}
}

// 품의 화면의 사업 이름은 글자가 작아 ‘독서활동운영’이 ‘특서활동운영’으로 읽힌다. 그 줄의 글자 칸만 다른 인식기로 한 번 더 읽는다.
// 이름은 한 글자만 틀려도 다른 사업이 된다(‘저학년군’이 ‘저학낸군’으로). 숫자는 합으로 대조하지만 이름은 대조할 것이 없으므로,
// 여백을 바꿔 한 번 더 읽어 보고 다르면 세 번 더 읽어 글자마다 가장 많이 나온 것을 쓴다. 비슷한 낱말로 고쳐 주지는 않는다.
// 칸은 글자 높이(tall)를 기준으로 자른다. 첫 값은 좌우 여백, 둘째는 높이, 셋째는 위아래로 옮기는 정도다.
const CUTS=[[.8,1.5,0],[.4,1.5,.06],[.4,1.25,0],[0,1.25,.06]];
// list: {cx,cy,w,tall,first,was,fixed}. first는 이미 읽은 글, was는 다른 인식기가 읽은 글. fixed면 좌우 여백을 바꾸지 않는다.
async function sureNames(list,pixels,width,height,reader,clean=(t=>t)){
  const out=list.map(x=>({text:String(x.first||'').trim(),low:false}));
  const todo=list.map((x,i)=>i).filter(i=>hangul(out[i].text)>=2);
  if(!reader||!todo.length)return out;
  const box=(x,[pw,ph,down])=>({cx:x.cx,cy:x.cy+x.tall*down,w:x.fixed?x.w:x.w+x.tall*pw,h:x.tall*ph,ux:1,uy:0});
  const ask=async(ids,cuts)=>{const r=await reader(pixels,width,height,ids.flatMap(i=>cuts.map(c=>box(list[i],c))));
    return r?.length===ids.length*cuts.length?ids.map((i,k)=>r.slice(k*cuts.length,(k+1)*cuts.length).map(c=>String(clean(c?.text,list[i])||'').trim())):null};
  const second=await ask(todo,CUTS.slice(0,1));
  if(!second)return out;
  const split=todo.filter((i,k)=>second[k][0]&&flat(second[k][0])!==flat(out[i].text));
  if(!split.length)return out;
  const more=await ask(split,CUTS.slice(1));
  if(!more)return out;
  split.forEach((i,k)=>{out[i]=voteName([out[i].text,second[todo.indexOf(i)][0],...more[k]],list[i].was)});
  return out;
}
function voteName(reads,was){
  const all=reads.filter(t=>hangul(t)>=2),size=new Map(),n=t=>[...flat(t)].length;
  for(const t of all)size.set(n(t),(size.get(n(t))||0)+1);
  // 글자 수부터 가장 많이 나온 것을 고른다. 같으면 먼저 읽은 쪽이다.
  const len=[...size].sort((a,b)=>b[1]-a[1])[0]?.[0];
  if(!len)return {text:String(reads[0]||''),low:true};
  const same=all.filter(t=>n(t)===len),spare=was&&n(was)===len?[...flat(was)]:null;
  let text='',low=same.length*2<=all.length;
  for(let i=0;i<len;i++){
    const count=new Map();
    for(const t of same){const c=[...flat(t)][i];count.set(c,(count.get(c)||0)+1)}
    // 표가 같으면 다른 인식기가 읽은 글자 쪽을 든다.
    const order=[...count].sort((a,b)=>b[1]-a[1]||(spare?.[i]===b[0])-(spare?.[i]===a[0]));
    text+=order[0][0];
    if(order[0][1]*2<=same.length)low=true;
  }
  // 이 인식기는 없는 띄어쓰기를 만들지 않고 가끔 빠뜨린다. 세 번에 한 번 넘게 띄운 곳은 띄운다.
  const gaps=t=>{const g=new Set();let k=0;for(const c of String(t).trim()){if(/\s/.test(c))g.add(k);else k++}return g};
  const views=same.map(gaps);
  return {text:[...text].map((c,i)=>i&&views.filter(g=>g.has(i)).length*3>=views.length?' '+c:c).join(''),low};
}
async function rereadNames(table,pixels,width,height,reader){
  const rows=(table?.rows||[]).filter(r=>r.length);
  const head=rows.findIndex(r=>/세부사업.*세부항[목록]/.test(flat(r.map(c=>c.t).join(''))));
  if(!reader||!width||!height)return;
  let line,H;
  if(head>=0){
    const end=rows.findIndex((r,i)=>i>head&&/^합계?$/.test(flat(r.map(c=>c.t).join('')).replace(/[^가-힣]/g,'')));
    const body=rows.slice(head+1,end<0?head+2:end);
    if(body.length!==1)return;
    line=body[0];H=rows[head];
  }else{
    // 작은 글자의 머리칸은 ‘세브오어 | 세브하모’처럼 깨져 읽힌다. 품의 화면이면 글자와 금액이 놓인 모양으로 사업 줄을 찾는다.
    if(!isProposal(flat(rows.map(r=>r.map(c=>c.t).join('')).join(''))))return;
    line=bizLine(rows,slots(rows,(table.digits||[]).filter(r=>r.length)));
    if(!line)return;
    H=rows[rows.indexOf(line)-1]||[];
  }
  const cells=textCells(line).filter(c=>hangul(c.t)>=2);
  if(!cells.length||cells.length>8)return;
  // 위아래 표 선까지 잡힌 칸은 높이가 두 배쯤 된다. 같은 줄 칸들의 가운데 높이에 맞춘다.
  const tall=cells.map(c=>c.h).sort((a,b)=>a-b)[(cells.length-1)>>1];
  const boxes=cells.map(c=>{
    // 옆 칸까지 이어 읽힌 칸은 다음 머리칸과의 가운데까지만 본다.
    const k=H.findIndex(x=>c.x<x.x2&&c.x2>x.x),next=k>=0&&H[k+1],x2=next&&c.x2>next.x?Math.min(c.x2,(H[k].x2+next.x)/2):c.x2;
    const h=Math.min(c.h,tall*1.4);
    return {cx:(c.x+x2)/2,cy:c.y+c.h/2,w:x2-c.x+h*.4,h:h*1.25,ux:1,uy:0};
  });
  const read=await reader(pixels,width,height,boxes);
  if(read?.length!==cells.length)return;
  const sure=await sureNames(boxes.map((b,i)=>({cx:b.cx,cy:b.cy,w:b.w-b.h*.32,tall:b.h/1.25,first:read[i]?.text,was:cells[i].t})),pixels,width,height,reader);
  cells.forEach((c,i)=>{
    const t=sure[i].text;
    if(sure[i].low)c.low=true;
    // 글자가 같으면 띄어쓰기가 더 나은 처음 것을 둔다.
    if(hangul(t)>=2&&hangul(t)>=hangul(c.t)*.6&&flat(t)!==flat(c.t))c.again=t;
  });
}
// 여러 번 읽어도 갈린 이름은 확정하지 않고 어느 글자가 흐린지 알린다.
const blurry=list=>list.length?'글자가 흐린 이름이 있어요: '+[...new Set(list)].slice(0,3).map(t=>'‘'+t+'’').join(', ')+'. 원본과 같은지 확인해 주세요.':'';
async function readBudget(pixels,width,height,{readTable,readGrid,readBudgetCells},work=false){
  const table=await readTable(pixels,width,height);
  if(!table)return null;
  await rereadNames(table,pixels,width,height,readBudgetCells);
  const out=budgetFromTable(table),f=out.fields;
  const faint=f?blurry((table.rows||[]).flat().filter(c=>c.low).map(c=>bizName(c.again||c.t))):'';
  if(faint)Object.assign(f,{help:[f.help,faint].filter(Boolean).join(' · '),low:true});
  if(!f&&width&&height){
    const item=await readItemTable(table,pixels,width,height,readBudgetCells);
    if(item)return item;
  }
  if(!f&&width&&height&&!/품의금액|요구일자|요구금액/.test(flat(out.text))&&(work||!/예산현액|배정액|집행액/.test(flat(out.text)))){
    const ledger=await readLedger(table,pixels,width,height,readBudgetCells,work);
    if(ledger)Object.assign(out,ledger);
  }
  if(f?.folded){
    const found=namesFromGrid(await readGrid(pixels,width,height));
    if(found){
      const {biz,item}=found,parts=f.help.split(' · ').filter(t=>!/^(?:사업|과목) /.test(t));
      parts.splice(1,0,'사업 '+biz.join(' › '),'과목 '+item.join(' › '));
      Object.assign(f,{bizTxt:biz[2],bizNames:[...biz].reverse().concat(item),path:{unit:biz[2],above:[biz[1],biz[0]]},help:parts.join(' · ')});
    }
    delete f.folded;
  }
  return out;
}
// ‘구매처: 가온문구(가온시 나래읍 나래남로 1)’에서 상호만 남긴다. ‘문구’의 ‘구’, ‘도서’의 ‘도’를 주소로 보지 않도록,
// 행정구역 이름이 잇달아 나오거나 길 이름 뒤에 번호가 있을 때만 주소로 본다. 주소인지 분명하지 않으면 적힌 그대로 둔다.
const AREA=/^(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(?:특별자치도|특별자치시|특별시|광역시|도|시)?$|^[가-힣]{1,5}(?:특별시|광역시|시|도|군|구|읍|면|동|리)$/;
const WARES=/(?:문구|도구|가구|공구|완구|교구|기구|침구|용구|농구|축구|배구|야구|탁구|피구|친구|식구)$/;
function shopName(text){
  const line=String(text||'').match(/(?:구\s*[매배]\s*처\s*[:：;]?|(?:구\s*입\s*처|사\s*용\s*처|거\s*래\s*처|업\s*체(?:\s*명)?|상\s*호(?:\s*명)?)\s*[:：;])\s*([^\n|]{2,80})/)?.[1]||'';
  // 뒤따르는 다음 항목(‘라. 납품기한’)과 전화번호는 상호가 아니다.
  let t=line.replace(/\s[가-하]\s*[.,]\s.*$/,'').replace(/[［\[{〔【〈]/g,'(').replace(/[］\]}〕】〉]/g,')').replace(/[(]?\s*[☎☏]?\s*(?:전화|연락처|TEL)?\s*[:：]?\s*[(]?0\d{1,2}\s*[)\-.\s]\s*\d{3,4}\s*[-.\s]\s*\d{4}\s*[)]?.*$/i,'');
  const words=u=>u.split(/[\s,，]+/).filter(Boolean),place=w=>AREA.test(w)&&!WARES.test(w),road=w=>/^[가-힣\d]+(?:대로|로|길)(?:\d+(?:번)?길)?$/.test(w),number=w=>/^(?:산)?\d+(?:-\d+)?(?:번지|번|층|호)?$/.test(w);
  // 몇 번째 낱말부터 몇 개가 주소인지. 주소가 아니면 0.
  const length=(L,i)=>{
    let n=i,areas=0,sure=false;
    while(n<L.length){
      if(place(L[n])){areas++;n++;continue}
      const joined=L[n].match(/^([가-힣\d]+(?:대로|로|길|동|리))(\d+(?:-\d+)?)$/);
      if(joined||road(L[n])&&number(L[n+1]||'')||number(L[n])&&n>i){if(!number(L[n])||areas)sure=true;n++;continue}
      break
    }
    return sure||areas>1?n-i:0
  };
  t=t.replace(/[(]([^()]*)(?:[)]|$)/g,(all,inner)=>{const L=words(inner);return !L.length||length(L,0)===L.length||length(L,0)>1?' ':all});
  const L=words(t);
  for(let i=0;i<L.length;i++){
    const n=length(L,i);if(!n)continue;
    return tidy(i?L.slice(0,i).join(' '):hangul(L.slice(n).join(''))>=2?L.slice(n).join(' '):'').slice(0,60)
  }
  t=t.replace(/[^가-힣A-Za-z0-9)]+$/,'').trim();
  return hangul(t)>=2&&!/(?:습니다|합니다|바랍니다|하고자|구입하|조사\s)/.test(t)?tidy(t).slice(0,60):''
}
module.exports={budgetFromTable,shopName,readBudget,namesFromGrid,amountOf,hangulNumber,budgetWords};
