'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { schoolFile } = require('../wizard/school-setup.cjs');

const basic = {
  name:'연습 학교', domain:'school.example', schoolId:'example',
  clientId:'example.apps.googleusercontent.com',
  members:[{email:'first@school.example',role:'admin'},{email:'other@school.example',role:'teacher'}]
};
const full = {...basic,
  sheets:{enabled:true,sharedDriveManager:'drive@school.example',sharedFolderId:'exampleFolder'},
  server:{project:'a'.repeat(20),schoolId:'11111111-1111-4111-8111-111111111111',key:'sb_publishable_'+'x'.repeat(20)},
  neis:{office:'A11',code:'1111111'}
};


test('학교 설정은 기본 파일과 선택 기능을 읽고 확인창에 명단과 키를 노출하지 않음',()=>{
  for(const cfg of [basic,full]){
    const {review,data}=schoolFile('\uFEFF'+JSON.stringify(cfg));
    assert.deepEqual(JSON.parse(data),cfg);
    assert.match(review,/연습 학교/);assert.match(review,/first@school.example/);
    assert.doesNotMatch(review,/other@|publishable/);
  }
});
test('등록 파일·비밀값·학교 밖 계정·잘못된 역할·학교 공용 계정을 구분',()=>{
  const members=basic.members;
  for(const cfg of [
    {installed:{}},{...basic,clientSecret:'example'},{...basic,name:'학교\n교사'},
    {...full,server:{...full.server,key:'not-public'}},{...full,neis:{...full.neis,key:'example'}},
    {...basic,members:[members[1]]},{...basic,members:[members[0],members[0]]},
    {...basic,members:[members[0],{...members[1],role:'admin'}]},
    {...basic,members:[{...members[0],password:'example'}]},
    {...basic,members:[{...members[0],email:'first@other.example'}]},
    {...basic,domain:'gmail.com',members:[{...members[0],email:'first@gmail.com'}]},
    {...full,sheets:{...full.sheets,sharedDriveManager:members[0].email}}
  ])assert.throws(()=>schoolFile(JSON.stringify(cfg)));
  assert.throws(()=>schoolFile(' '.repeat(256*1024)+JSON.stringify(basic)));
});
