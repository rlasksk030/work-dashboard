'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { policy, authorize } = require('../app/school-login.cjs');
const { roles } = require('../app/school-roles.cjs');

const first='a@school.example', second='b@school.example', third='c@school.example';
function fixture(){
  const cfg=policy({schoolId:'test',clientId:'test.apps.googleusercontent.com',domain:'school.example',
    members:[{email:first,role:'admin',subject:'1'},{email:second,role:'teacher',subject:'2'},{email:third,role:'teacher'}]});
  let data;
  const store={read:()=>structuredClone(data),write:next=>{data=structuredClone(next)}};
  const login=email=>{
    const subject=cfg.members.get(email).subject||'3';
    const user={...authorize(cfg,{hd:cfg.domain,email,sub:subject,email_verified:true}),
      school:cfg.school,clientId:cfg.clientId,subject,expires:Date.now()+60000};
    user.role=roles(cfg,store,user).role;
    return user;
  };
  const request=(user,...args)=>roles(cfg,store,user).manage(...args);
  return {cfg,store,login,request};
}
test('일반 교사는 명단을 읽거나 권한을 지정할 수 없다',()=>{
  const {login,request,store}=fixture(),user=login(second);
  for(const op of ['list','grant','revoke','transfer'])
    assert.throws(()=>request(user,op,third,'teacher'));
  assert.throws(()=>request({...user,role:'admin'},'grant',third,'teacher'));
  assert.equal(store.read(),undefined);
});
test('만료, 다른 학교, 승인 철회, 조직 설정 변경과 대상 역할 변경을 확인한다',()=>{
  const {cfg,login,request}=fixture(),a=login(first);
  for (const update of [{expires:0},{school:'other'},{clientId:'other'},{subject:'another'}])
    assert.throws(()=>request({...a,...update},'list'));
  assert.throws(()=>request(a,'transfer','outside@school.example','teacher'));
  assert.throws(()=>request(a,'transfer',second,'admin'));
  assert.throws(()=>request(a,'other',second,'teacher'));
  cfg.members.delete(first);
  assert.throws(()=>request(a,'list'));
});
test('마지막 관리자와 자기 권한을 직접 해제할 수 없고 인계는 한 번에 저장된다',()=>{
  const {login,request,store}=fixture(),a=login(first),before=login(second);
  assert.throws(()=>request(a,'revoke',first,'admin'));
  assert.throws(()=>request(a,'transfer',first,'admin'));
  let writes=0;
  const save=store.write;
  store.write=data=>{writes++;save(data)};
  assert.deepEqual(request(a,'transfer',second,'teacher'),{transferred:true});
  assert.equal(writes,1);
  assert.equal(login(first).role,'teacher');
  assert.equal(login(second).role,'admin');
  assert.equal(login(first).partition,a.partition);
  assert.equal(login(second).partition,before.partition);
  assert.throws(()=>request(a,'list'));
  assert.throws(()=>request(login(second),'revoke',second,'admin'));
});
test('권한 부여·회수·기존 관리자 인계와 고정 식별자 변경을 구분한다',()=>{
  const {cfg,login,request}=fixture(),a=login(first);
  const result=request(a,'grant',second,'teacher');
  assert.equal(result.members.filter(x=>x.role==='admin').length,2);
  assert.deepEqual(Object.keys(result.members[0]),['email','role']);
  const b=login(second);
  request(a,'revoke',second,'admin');
  assert.throws(()=>request(b,'list'));
  request(a,'grant',second,'teacher');
  cfg.members.get(second).subject='replacement';
  assert.equal(login(second).role,'teacher');
  request(a,'grant',third,'teacher');
  request(a,'transfer',third,'admin');
  assert.equal(login(first).role,'teacher');
  assert.equal(login(third).role,'admin');
});
test('인계 저장 실패와 다른 학교의 변경 기록은 권한에 반영하지 않는다',()=>{
  const {store,login,request}=fixture(),a=login(first);
  store.write=()=>{throw Error('실패')};
  assert.throws(()=>request(a,'transfer',second,'teacher'));
  assert.equal(login(first).role,'admin');
  assert.equal(login(second).role,'teacher');
  store.read=()=>({school:'other',changes:[]});
  assert.throws(()=>request(a,'list'));
});
