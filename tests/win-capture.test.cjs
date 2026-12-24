'use strict';
// Windows 글꼴(맑은 고딕)로 그려진 가상 캡처를 프로그램의 읽기 경로로 읽습니다.
// 그림은 Windows 검사기가 tests/electron-docshapes.cjs의 가상 자료(fixture 값)를 그려 남긴 것이라, 맥·리눅스에서도 Windows에서 읽히는 대로 확인할 수 있습니다.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {readGrid,readCapture}=require('../app/read-capture.cjs');
const load=(name,w,h)=>{const px=new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'fixtures',name))));assert.equal(px.length,w*h);return px};
test('Windows 글꼴의 계정 표: 영문·숫자 값의 한 글자(7과 /)가 달리 읽히지 않는다',{timeout:180000},async()=>{
  const grid=await readGrid(load('win-accounts-table-1400x600.gray.gz',1400,600),1400,600);
  assert.deepEqual(grid,[['구분','ID','PW'],['학교 누리집','fixture-web','fixture-7391'],['도서관 프로그램','lib_example','books-0412'],['방송실','broadcast','onair7788']]);
});
test('Windows 글꼴의 줄글 계정 안내: 굵은 한글 한 줄이 위아래 두 줄로 갈려 읽히지 않는다',{timeout:180000},async()=>{
  const text=await readCapture(load('win-accounts-prose-1000x600.gray.gz',1000,600),1000,600,true);
  assert.equal(text,'학교 누리집\n아이디: fixture-web\n비밀번호: fixture-7391\n도서관 프로그램\n아이디: lib_example\n비밀번호: books-0412\n방송실\n아이디: broadcast\n비밀번호: onair7788');
});
test('Windows 글꼴의 쪽지 캡처: 글자 사이를 띄우지 않고(‘선 생 님 들’), 낱말 사이는 띄운다',{timeout:180000},async()=>{
  const text=await readCapture(load('win-note-1120x600.gray.gz',1120,600),1120,600,false);
  assert.match(text,/\[연구\] 2027학년도 교육과정 수요조사 안내/);
  assert.match(text,/선생님들 안녕하세요\. 교육과정 수요조사 설문을 3월 12일\(금\) 16:30까지 제출해 주시/);
  assert.match(text,/3월 17일 수요일 15:00 도서실에서 교육과정 협의회가 있습니다\./);
  assert.match(text,/보낸 사람: 박다온 \(연구부\)\n받는 사람: 전체 교직원/);
});

