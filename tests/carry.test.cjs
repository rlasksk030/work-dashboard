'use strict';
// 다른 저장 공간의 자료 찾기: 같은 사람의 공간만, 읽기만, 잠금 정보는 빼고.
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,strip,sets,named,person,LIMIT}=require('../app/carry.cjs');

const idA='A'.repeat(43),idB='B'.repeat(43);
const space=(id,role)=>'persist:school-'+id+'-'+role;
const state=extra=>JSON.stringify({events:[{id:'e1',cal:'me',date:'2027-03-02',title:'fixture-일정'}],sheets:[],...extra});
function fixture(present=[]){
  let saved=null,opened=[];
  const data=new Map();
  const tool=create({
    ledger:{read:()=>saved,write:v=>{saved=JSON.parse(JSON.stringify(v))}},
    exists:p=>present.includes(p),
    open:async p=>{opened.push(p);return data.get(p)||{space:null,live:null,base:null}}
  });
  return {tool,data,opened,book:()=>saved};
}

test('잠금 정보·가입 정보·로그인 흔적·시트 연결값은 옮기지 않는다',()=>{
  const out=JSON.parse(strip(state({locks:[{id:1,pw:'fixture-secret'}],lockLog:[{at:1}],accounts:[{a:1}],signups:[{b:1}],
    ui:{login:'fixture@school.example',masked:true,domain:'school.example',oneAcct:1,sheetFolders:{x:1},palette:'mint'},
    sheets:[{id:'s1',name:'fixture-표',rows:[],gsBase:'x',publish:1,pendingShare:1,audience:['a'],draftChoice:1,clash:1}]})));
  for(const k of ['locks','lockLog','accounts','signups'])assert.equal(k in out,false);
  assert.deepEqual(out.ui,{palette:'mint'});
  assert.deepEqual(out.sheets,[{id:'s1',name:'fixture-표',rows:[]}]);
  assert.equal(JSON.stringify(out).includes('fixture-secret'),false);
});
test('자료가 아닌 것과 너무 큰 것은 버린다',()=>{
  for(const bad of [null,'','{','[]','{"events":1}','"x"'])assert.equal(strip(bad),null);
  assert.equal(strip('{"events":[],"pad":"'+'x'.repeat(12*1024*1024)+'"}'),null);
});
test('쓰고 있던 쪽을 먼저 돌려준다',()=>{
  const live=state({memos:[{text:'live'}]}),base=state({memos:[{text:'base'}]});
  assert.deepEqual(sets({space:'live',live,base}).map(t=>JSON.parse(t).memos[0].text),['live','base']);
  assert.deepEqual(sets({space:null,live,base}).map(t=>JSON.parse(t).memos[0].text),['base','live']);
  assert.deepEqual(sets({space:'live',live:null,base:'{'}),[]);
  assert.deepEqual(sets(null),[]);
});
test('저장 공간 이름은 학교 로그인 공간만 받는다',()=>{
  assert.equal(named(space(idA,'teacher')),true);
  assert.equal(named(space(idA,'admin')),true);
  for(const bad of ['', 'persist:local-sheets','persist:school-sheets-'+idA+'-teacher'.replace('-teacher','-x'),'persist:school-../x-admin',space(idA,'owner'),'login'])assert.equal(named(bad),false);
});
test('로그인할 때 쓴 공간을 사람별로 적어 둔다',()=>{
  const {tool,book}=fixture();
  const me={mode:'school',subject:'fixture-sub-1',partition:space(idA,'teacher')};
  assert.equal(tool.note(me),true);
  assert.equal(tool.note(me),false);
  assert.equal(tool.note({...me,partition:space(idB,'teacher')}),true);
  assert.deepEqual(book()[person('fixture-sub-1')],[space(idA,'teacher'),space(idB,'teacher')]);
  assert.equal(JSON.stringify(book()).includes('fixture-sub-1'),false);
  for(const bad of [{mode:'local'},{mode:'school',partition:space(idA,'teacher')},{mode:'school',subject:'s',partition:'persist:x'},null])
    assert.equal(tool.note(bad),false);
});
test('로그인 없이 넣은 자료, 역할이 바뀌기 전 공간, 같은 계정의 예전 공간만 찾는다',async()=>{
  const mine=space(idA,'teacher'),role=space(idA,'admin'),old=space(idB,'teacher'),stranger=space('C'.repeat(43),'teacher');
  const {tool,data,opened}=fixture([mine,role,old,stranger]);
  const me={mode:'school',subject:'fixture-sub-1',partition:mine};
  tool.note({...me,partition:old});tool.note(me);
  tool.note({mode:'school',subject:'fixture-sub-2',partition:stranger});
  assert.deepEqual(tool.places(me),[{from:'local',partition:''},{from:'role',partition:role},{from:'old',partition:old}]);
  data.set('',{space:null,live:null,base:state({memos:[{text:'fixture-로그인 전'}]})});
  data.set(old,{space:'live',live:state({locks:[{pw:'fixture-secret'}]}),base:null});
  data.set(stranger,{space:'live',live:state({memos:[{text:'fixture-남의 것'}]}),base:null});
  const found=await tool.find(me);
  assert.deepEqual(found.map(x=>x.from),['local','old']);
  assert.deepEqual(opened,['',role,old]);
  assert.equal(JSON.stringify(found).includes('fixture-secret'),false);
  assert.equal(JSON.stringify(found).includes('남의 것'),false);
});
test('없는 공간은 열지 않고, 학교 로그인이 아니면 찾지 않는다',async()=>{
  const {tool,opened}=fixture([]);
  assert.deepEqual(await tool.find({mode:'local'}),[]);
  assert.deepEqual(await tool.find({mode:'offline',partition:space(idA,'teacher')}),[]);
  assert.deepEqual(await tool.find({mode:'school',subject:'s',partition:space(idA,'teacher')}),[]);
  assert.deepEqual(opened,['']);
});
test('읽지 못한 공간은 ‘자료 없음’과 구별하고, 한 번 더 열어 보고, 겹쳐 누르면 같은 결과를 함께 기다린다 (WD-113 carry)',async()=>{
  const mine=space(idA,'teacher'),role=space(idA,'admin'),me={mode:'school',subject:'fixture-sub-1',partition:mine},text=state();
  let calls=[],slow=0,go=null;
  const tool=create({ledger:{read:()=>null,write(){}},exists:p=>p===role,open:async(p,again)=>{
    calls.push([p,again]);if(go)await go;if(p===''&&calls.filter(c=>c[0]==='').length<=slow)throw Error('timeout');return {space:null,live:null,base:p?null:text}}});
  slow=1;assert.deepEqual((await tool.find(me)).map(x=>[x.from,x.sets.length,!!x.failed]),[['local',1,false]],'두 번째에 읽히면 그대로');assert.deepEqual(calls,[['',0],['',1],[role,0]]);
  calls=[];slow=9;assert.deepEqual(await tool.find(me),[{from:'local',sets:[],failed:true}],'빈 공간(role)은 실패가 아니다');
  calls=[];slow=0;let open;go=new Promise(r=>{open=r});const two=[tool.find(me),tool.find(me)],other=tool.find({...me});open();
  const [a,b]=await Promise.all(two);assert.equal(a,b);assert.equal(a.length,1);assert.equal((await other).length,1);assert.equal(calls.filter(c=>c[0]==='').length,2,'다른 사람의 찾기는 따로 한다');
  go=null;calls=[];await tool.find(me);assert.equal(calls.length,2,'끝난 뒤에는 새로 찾는다');
});
// 본체가 실제로 쓰는 읽기 코드를 그대로 꺼내, 저장소를 읽다가 오류가 나는 때를 만든다. 예전에는 오류를 ‘없음’으로 바꿔 한 번만 보고 끝냈다.
test('저장소를 읽다가 오류가 나면 한 번 더 열어 보고, 상했거나 너무 큰 자료도 ‘없어요’라고 하지 않는다 (WD-114 5번)',async()=>{
  const vm=require('node:vm'),path=require('node:path'),fs=require('node:fs'),app=path.join(__dirname,'..','app');
  const main=fs.readFileSync(path.join(app,'main.cjs'),'utf8'),code=main.slice(main.indexOf('function readSpace('),main.indexOf("ipcMain.handle('dash:carry'"));
  const mine=space(idA,'teacher'),role=space(idA,'admin'),me={mode:'school',subject:'fixture-sub-1',partition:mine};
  const look=async(get,both)=>{
    let tries=0,closed=0;
    class WebContentsView{constructor(){const n=++tries;this.webContents={setWindowOpenHandler(){},loadFile:async()=>{},close(){closed++},executeJavaScript:async q=>vm.runInNewContext(q,{localStorage:{getItem:k=>get(k,n)}})}}}
    const open=vm.runInNewContext(code+';readSpace',{__dirname:app,path,require:k=>k==='electron'?{WebContentsView}:require('../app/carry.cjs'),setTimeout:(f,n)=>{const t=setTimeout(f,n>5000?n:1);return t}});
    const found=await create({ledger:{read:()=>null,write(){}},exists:p=>both&&p===role,open}).find(me);assert.equal(closed,tries,'연 창은 모두 닫는다');
    return [tries,found.map(x=>[x.sets.length,!!x.failed,x.why||''])];
  };
  const base=v=>k=>k==='work-dash-v2'?v:null,boom=()=>{throw Error('fixture')};
  assert.deepEqual(await look(boom),[2,[[0,true,'']]],'두 번 모두 오류면 읽지 못했다고 한다');
  assert.deepEqual(await look((k,n)=>n===1?boom():base(state())(k)),[2,[[1,false,'']]],'두 번째에 읽히면 그대로 쓴다');
  // 한 칸만 오류여도 나머지만 보고 끝내지 않는다.
  assert.deepEqual(await look(k=>k==='work-dash-live-v1'?boom():base(state())(k)),[2,[[0,true,'']]]);
  // 정말 비어 있는 공간은 지금처럼 아무 말도 하지 않는다.
  for(const v of [null,'','null','{}'])assert.deepEqual(await look(base(v)),[1,[]],String(v));
  for(const v of ['{"events":[','깨진 글','[1]','{"memos":[]}','5'])assert.deepEqual(await look(base(v)),[1,[[0,true,'broken']]],v);
  assert.deepEqual(await look(base('{"events":[],"x":"'+'가'.repeat(LIMIT)+'"}')),[1,[[0,true,'big']]]);
  // 쓰던 쪽이 상했어도 다른 쪽 자료는 보여 주고, 상한 것이 있다고 함께 알린다.
  assert.deepEqual(await look(k=>k==='work-dash-live-v1'?'{깨짐':base(state())(k)),[1,[[1,true,'broken']]]);
});
