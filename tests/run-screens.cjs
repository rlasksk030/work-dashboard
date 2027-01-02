'use strict';
// 화면 검사의 필수 목록. PR 검사(windows-check.yml)와 배포(release.yml)가 이 목록 하나를 함께 쓴다.
// 새 화면 검사를 만들면 여기에 적는다. 빠지면 tests/run-screens.test.cjs가 실패한다.
// 사용: node tests/run-screens.cjs main wide rest
const {spawnSync}=require('node:child_process'),path=require('node:path');
const groups={
 main:['calendar','imports','display','login','recovery','carry','team','usability','learning','pdfread','docfile','notes','repair','handnote','files','budget','clean','empty','reset','rowmenu','share','ssopopup','ssofill','drivehold','inside','safe','batch','morning','print'],
 // 1366 너비 창이 필요하거나 Windows 글꼴로 캡처를 읽는 검사. 검사용 PC의 화면(1024×768)을 키운 뒤 돌린다.
 wide:['embed','sheets','original','docshapes','docread'],
 // PR 검사에서 main·wide와 나란히 도는 묶음. windows 작업이 가장 오래 걸리므로(제한 32분) 오래 걸리는 화면 검사는 여기에 적는다.
 rest:['setup','progress','oneinput','bizpick','assign','planwho','pupils','dutysheet','week','daily','docs','google-errors','keep','roster','staff','today','tree','windows','workday','workflow','taps','oz','personal','early','own','motion','views','quit']
};
function run(names){
 const bad=[];
 for(const t of names){
  console.log('== '+t);
  // 하나가 실패해도 끝까지 돌려 실패한 이름을 한 번에 알린다. 중간에 꺼진 것(status가 null)도 실패다.
  if(spawnSync(require('electron'),[path.join(__dirname,'electron-'+t+'.cjs')],{stdio:'inherit'}).status!==0)bad.push(t)
 }
 return bad
}
module.exports={groups};
if(require.main===module){
 const pick=process.argv.slice(2);
 if(pick.length===1&&pick[0]==='--access'){
  const required=['login','keep','team','roster'];
  if(!required.every(x=>Object.values(groups).flat().includes(x)))throw Error('로그인 필수 검사 누락');
  process.exit(run(required).length?1:0);
 }
 if(!pick.length||pick.some(g=>!Object.hasOwn(groups,g))){console.error('쓸 수 있는 묶음: '+Object.keys(groups).join(' '));process.exit(2)}
 const bad=run(pick.flatMap(g=>groups[g]));
 if(bad.length){console.error('실패: '+bad.join(', '));process.exit(1)}
 console.log('모두 통과')
}
