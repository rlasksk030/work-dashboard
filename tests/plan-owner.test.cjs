'use strict';
// 계획서에서 담당을 찾지 못한 일(WD-111 11번)과, 이름·이메일만 등록한 선생님이 사람 고르는 목록에 나오는지 본다. 이름은 모두 지어낸 것이다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../app/index.html'),'utf8');
const section=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)};
const duty=[{n:'가온별',pos:'연구부장',role:'연구부장'},{n:'나래솔',pos:'6-1 담임',role:'6-1 담임'},{n:'다은결',pos:'6-2 담임',role:'6-2 담임'}];
const parsePlan=vm.runInNewContext([section('const WK=','const TODAY='),section('//PARSER-START','//PARSER-END'),section('function gradeOwner(','const PLANEX='),section('function roleMap(){','// ‘의자 준비, 교무 실무사’'),'parsePlan'].join('\n'),
 {TODAY:new Date(2026,11,21),staff:()=>duty,staffAll:()=>duty,dutyRows:()=>duty,staffNames:()=>duty.map(x=>x.n),myName:()=>'',nameKey:n=>String(n).replace(/\s/g,''),V:'나',S:{ui:{}}});
const lost=rows=>Array.from(parsePlan([['가상 축제 운영 계획'],['일시: 2027. 1. 20.(수) 10:00'],...rows]).lost||[],x=>x.role+' → '+x.text);
const table=(...cells)=>lost([['역할','담당자','세부 내용'],...cells]);
test('업무분장표에 없는 직책은 어떤 일이 배정되지 않았는지 함께 돌려준다',()=>{
 assert.deepEqual(table(['안내','연구부장','동선 안내'],['신발 확인','별빛기획실장','신발장 정리']),['별빛기획실장 → 신발 확인 - 신발장 정리']);
 // 한 칸에 아는 사람과 모르는 직책이 함께 있으면 모르는 쪽만 묻는다.
 assert.deepEqual(table(['안내','연구부장, 별빛기획실장','동선 안내']),['별빛기획실장 → 안내 - 동선 안내']);
 assert.deepEqual(table(['안내','별빛기획실장·달빛지원팀장','동선 안내']),['별빛기획실장 → 안내 - 동선 안내','달빛지원팀장 → 안내 - 동선 안내']);
});
test('모두가 하는 일, 학교 밖 사람, 빈칸은 담당을 못 찾은 일로 묻지 않는다',()=>{
 for(const who of ['전 교직원','전체','외부 강사','학부모','학생회','미정','','-','각 학급 담임','6학년 담임'])assert.deepEqual(table(['안내',who,'동선 안내']),[],who||'빈칸');
});
test('계획서에 든 학생 명단의 이름은 담당자로 묻지 않는다',()=>{
 assert.deepEqual(lost([['역할','담당자','세부 내용'],['안내','연구부장','동선 안내'],['참가 학생 명단'],['번호','이름','성별'],['1','김표식','남'],['2','이가상','여'],['3','박모의','남']]),[]);
});
test('이름과 이메일만 등록한 선생님도 사람을 고르는 목록에 나오고, 두 번 나오지는 않는다',()=>{
 const names=(all,mates,mails=[])=>Array.from(vm.runInNewContext(section('function staff(){','// 나를 뺀 교직원 이름')+'\nstaff().map(x=>x.n)',
  {findSheet:()=>null,staffAll:()=>all,S:{ui:{mates}},nameKey:n=>String(n).replace(/\s/g,''),dutyMails:()=>mails}));
 assert.deepEqual(names(duty,{}),['가온별','나래솔','다은결']);
 assert.deepEqual(names(duty,{'라온빛':'d@school.example'}),['가온별','나래솔','다은결','라온빛']);
 assert.deepEqual(names(duty,{'가온별':'a@school.example','라온빛':'d@school.example'}),['가온별','나래솔','다은결','라온빛']);
 // 표에 있는 분의 이메일을 다른 이름으로 적은 것은 더하지 않는다.
 assert.deepEqual(names(duty,{'가온별 부장':'a@school.example'},[{n:'가온별',mail:'a@school.example'}]),['가온별','나래솔','다은결']);
 assert.deepEqual(names([{n:'가온별'},{n:'교장샘',boss:true}],{'교장샘':'h@school.example'}),['가온별'],'관리자는 예전처럼 빠진다');
 assert.deepEqual(names(duty,{'라온빛':''}),['가온별','나래솔','다은결'],'이메일이 없는 이름은 등록된 선생님이 아니다');
});
test('계획서의 학생 명단에 날짜와 시간이 있어도 일정과 담당으로 읽지 않고, 그 아래 분담은 읽는다(WD-112 3번)',()=>{
 const read=rows=>parsePlan([['가상 캠프 운영 계획'],['일시: 2027. 1. 20.(수) 10:00'],...rows.map(l=>l.split('\t'))]),names=/김가별|박나별|오다별|최라별/;
 const plan=['2. 추진 일정','일시\t추진 내용\t담당','1. 10.(일)\t준비물 확인\t연구부장','1. 20.(수) 10:00\t캠프 운영\t6학년 담임'];
 for(const [why,roll] of Object.entries({
  '머리글 없음':['3. 참가 학생 명단','1. 11.(월) 10:00\t김가별, 박나별\t교무','1. 12.(화) 11:00\t오다별, 최라별\t교무'],
  '머리글 있음':['붙임 1. 참가 학생 명단','일시\t이름\t담당','1. 12.(화)\t김가별\t가온별','1. 13.(수)\t박나별\t나래솔']})){
  const d=read([...plan,...roll,'4. 업무 분담','안전\t6학년 담임\t동선 안내']);
  assert.ok(!names.test(JSON.stringify(d)),why);
  assert.deepEqual(Array.from(d.events,e=>e.date+' '+e.title),['2027-01-10 준비물 확인','2027-01-20 캠프 운영'],why);
  assert.deepEqual(Array.from(d.items,i=>i.who+' '+i.text).sort(),['가온별 준비물 확인','나래솔 안전 - 동선 안내','나래솔 캠프 운영','다은결 안전 - 동선 안내','다은결 캠프 운영'],why)
 }
 // 명단을 다루는 일정은 그대로 일정이다.
 const d=read(['2. 추진 일정','일시\t추진 내용\t담당','1. 11.(월)\t참가 학생 명단 확정\t연구부장','1. 12.(화)\t참가 학생 사전 교육\t가온별']);
 assert.deepEqual(Array.from(d.events,e=>e.title).slice(0,2),['참가 학생 명단 확정','참가 학생 사전 교육'])
});
test('계획서 표에 학생 이름과 시상식을 함께 적으면 이름만 빼고 일정과 담당은 남긴다(WD-114 1번)',()=>{
 const names=/김가솔|최두빛/,planKeep=vm.runInNewContext([section('//PARSER-START','//PARSER-END'),section('function cutCells(','function parsePlan('),section('function planKeep(','function planAuto('),'planKeep'].join('\n'),{TODAY:new Date(2026,11,21),staffNames:()=>duty.map(x=>x.n),S:{ui:{}}});
 const top=[['가상 축제 운영 계획'],['일시: 2027. 1. 20.(수) 10:00'],['2. 추진 일정'],['일시','추진 내용','담당'],['1. 10.(일)','준비물 확인','연구부장']];
 for(const head of [[['3. 체험학습 참가 학생 명단']],[['3. 시상 계획'],['일시','내용','담당']],[['3. 수상자 명단'],['일시','수상 내용','담당']]]){
  const rows=[...top,...head,['1. 12.(화) 10:00','김가솔, 최두빛 시상식','연구부장']],d=parsePlan(rows),why=head[0][0];
  assert.ok(!names.test(JSON.stringify(d)),why+JSON.stringify(d));assert.ok(!names.test(JSON.stringify(planKeep(rows))),why);
  assert.ok(d.events.some(e=>e.date==='2027-01-12'&&e.title==='시상식'&&e.on),why+JSON.stringify(Array.from(d.events,e=>[e.date,e.title])));
  assert.ok(d.items.some(i=>i.who==='가온별'&&i.text==='시상식'),why+JSON.stringify(d.items));
  assert.deepEqual(Array.from(planKeep(rows).at(-1)),['1. 12.(화) 10:00','시상식','연구부장'],why)
 }
 // 제목에 적은 이름도 계획서 이름과 행사 이름에 넣지 않는다.
 const d=parsePlan([['김가솔, 최두빛 학생 시상 계획'],['일시: 2027. 1. 20.(수) 10:00']]);assert.ok(!names.test(JSON.stringify(d)),JSON.stringify(d));assert.equal(d.events[0].date,'2027-01-20');
 // 이름인지 분명하지 않으면 꺼 두고, 고치지 않은 글은 다른 선생님에게 보내지 않도록 표시한다.
 const one=parsePlan([...top,['1. 12.(화) 10:00','김가솔 시상식','연구부장']]),e=one.events.find(e=>e.date==='2027-01-12');
 assert.equal(e.on,false);assert.equal(e.pv,e.title);assert.match(e.warn,/학생 이름/);assert.ok(one.items.filter(i=>i.event===e).every(i=>!i.on&&i.pv===i.text))
});
