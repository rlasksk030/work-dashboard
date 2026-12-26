'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {groups}=require('./run-screens.cjs'),root=path.join(__dirname,'..'),flow=n=>fs.readFileSync(path.join(root,'.github/workflows',n),'utf8');
test('화면 검사는 하나도 빠짐없이 필수 목록에 한 번씩 있다',()=>{
 // electron-teacher처럼 다른 검사가 불러 쓰는 도우미(exports)는 혼자 돌지 않으므로 뺀다.
 const files=fs.readdirSync(__dirname).filter(f=>/^electron-.+\.cjs$/.test(f)&&!/^exports\./m.test(fs.readFileSync(path.join(__dirname,f),'utf8'))).map(f=>f.slice(9,-4)).sort();
 assert.deepEqual(Object.values(groups).flat().sort(),files)
});
test('PR 검사와 배포가 같은 필수 목록을 모두 돌리고, 배포는 설치 파일을 만들기 전에 돌린다',()=>{
 for(const n of ['windows-check.yml','release.yml']){
  const text=flow(n),ran=[...text.matchAll(/node tests\/run-screens\.cjs ([a-z ]+)/g)].flatMap(m=>m[1].trim().split(/\s+/));
  assert.deepEqual(ran.sort(),Object.keys(groups).sort(),n);
  assert.doesNotMatch(text,/electron(?:\.cmd)? "?tests\/electron-/,n+': 검사 이름을 따로 적지 않는다')
 }
 const text=flow('release.yml');
 assert.ok(text.lastIndexOf('run-screens.cjs')<text.indexOf('git tag'),'태그보다 먼저');
 assert.ok(text.lastIndexOf('run-screens.cjs')<text.indexOf('electron-builder --win'),'설치 파일보다 먼저')
});
