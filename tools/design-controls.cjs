'use strict';
// 새 디자인으로 옮기는 동안 기능의 손잡이(id, data-*)가 빠졌는지 대조한다.
// 확인: node tools/design-controls.cjs          기준 새로 잡기: node tools/design-controls.cjs --save
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),base=path.join(root,'docs/design/plain/controls.json');
const html=fs.readFileSync(path.join(root,'app/index.html'),'utf8').replace(/<style[\s\S]*?<\/style>/g,'').replace(/<!--[\s\S]*?-->/g,'');
const menu=html.slice(html.indexOf('const MENU=['));
const menuBlock=menu.slice(0,menu.indexOf('const TILES'));
// 화면에 실제로 붙는 것만 모은다: <태그 … id="…"> 와 <태그 … data-…>
const tags=[...html.matchAll(/<[a-z][a-z0-9]*\b[^<>]*>/g)].map(m=>m[0]).join('\n');
const grab=re=>[...new Set([...tags.matchAll(re)].map(m=>m[1]))].sort();
const now={
 menus:[...new Set([...menuBlock.matchAll(/\['([a-z-]+)','[^']+','/g)].map(m=>m[1]))].sort(),
 ids:grab(/\sid="([A-Za-z][\w-]*)"/g),
 data:grab(/\s(data-[a-z][a-z0-9-]*)/g)
};
if(process.argv.includes('--save')){fs.writeFileSync(base,JSON.stringify(now,null,1)+'\n');console.log('기준을 저장했어요.',now.menus.length,now.ids.length,now.data.length);process.exit(0)}
const old=JSON.parse(fs.readFileSync(base,'utf8')),agreed=new Set(old.removed||[]);
let missing=0;
for(const k of ['menus','ids','data']){
 const gone=old[k].filter(x=>!now[k].includes(x)&&!agreed.has(x));missing+=gone.length;
 console.log(k,'기준',old[k].length,'지금',now[k].length,gone.length?'빠짐: '+gone.join(', '):'빠진 것 없음');
}
process.exit(missing?1:0);
