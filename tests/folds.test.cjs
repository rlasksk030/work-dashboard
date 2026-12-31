'use strict';
// 접고 펴는 칸은 모두 마지막 모양을 기억한다(data-fold). 기억하지 않는 칸은 여기에 까닭과 함께 적는다.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../app/index.html'),'utf8');
const SKIP=[
 // 열면 누가 봤는지 불러오는 칸이라 저절로 열리면 안 된다.
 'id="lockloghd"','id="docLogBox"',
 // 그때 한 번 적거나 확인하는 창 안의 칸
 '백업 글 붙여넣기','class="eventPicks"','rank(c)<2','쪽지 원문 보기','class="moreFound"','class="src nextSteps"','class="noteReview"',
 '마감일 수정','class="bookMulti"','원래 쪽지 보기',"esc(l.from||'쪽지')",'다른 선생님이 맡은 일','품의서로 넣은 것',
 // 예산 묶음은 budFold에 따로 기억한다.
 'data-bkey='
];
test('접고 펴는 칸은 모두 마지막 모양을 기억하거나, 기억하지 않는 까닭이 적혀 있다',()=>{
 const used=new Set(),lost=[];let kept=0;
 for(const m of html.matchAll(/<details(?=[\s>$'"])/g)){
  const part=html.slice(m.index,m.index+230).split('</summary>')[0];
  if(/data-fold=|foldAt\(/.test(part)){kept++;continue}
  const why=SKIP.find(x=>part.includes(x));if(why)used.add(why);else lost.push(part.slice(0,120));
 }
 assert.deepEqual(lost,[]);assert.ok(kept>=25,'기억하는 칸 '+kept);
 assert.deepEqual(SKIP.filter(x=>!used.has(x)),[],'없어진 칸은 목록에서도 지운다');
});
