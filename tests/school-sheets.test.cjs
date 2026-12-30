'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {policy,createLogin}=require('../app/school-login.cjs');
const {plan,audience,schoolSheets}=require('../app/school-sheets.cjs');
const {randomUUID}=require('node:crypto');
const emails=['a','b','c'].map(n=>n+'@school.example');
const setup={schoolId:'test',domain:'school.example',clientId:'test.apps.googleusercontent.com',sheets:{enabled:true},
  members:emails.map((email,i)=>({email,role:i===2?'admin':'teacher'}))};
const cfg=policy(setup),user={school:cfg.school,clientId:cfg.clientId,email:emails[0],subject:'test',role:'teacher',expires:Date.now()+3600000};
const id='sampleFileId001',base={id,name:'표',tab:0,height:1000,width:26,rows:[['이름','합계'],['일','2'],['이','3']]};
const table=rows=>({...base,rows});
const privateOnly={scope:'private',people:[]}, all={scope:'all',people:emails.slice(1)};
test('구글에서 줄이나 칸의 차례가 바뀐 사이에는 내 칸을 다른 사람의 줄에 쓰지 않는다',()=>{
 const t=rows=>({rows,tab:0,name:'표',height:rows.length,width:rows[0].length});
 const writes=(base,mine,remote)=>{const r=plan(t(base),t(mine),t(remote));return r.conflict?'보류':r.requests.map(q=>[q.updateCells.start.rowIndex,q.updateCells.start.columnIndex])};
 const H=['담당','여부'];
 // 가의 칸만 고쳤는데 그 사이 두 줄의 차례가 바뀌었다. 둘째 줄은 이제 나의 줄이다.
 assert.equal(writes([H,['가',''],['나','']],[H,['가','완료'],['나','']],[H,['나',''],['가','']]),'보류');
 // 줄을 끼워 넣어 아래로 밀렸을 때, 줄의 이름(첫 칸)이 달라졌을 때, 칸의 차례가 바뀌었을 때도 같다.
 assert.equal(writes([H,['가',''],['나',''],['다','']],[H,['가',''],['나','완료'],['다','']],[H,['새',''],['가',''],['나','']]),'보류');
 assert.equal(writes([H,['가',''],['나','']],[H,['가','완료'],['나','']],[H,['가2',''],['나','']]),'보류');
 assert.equal(writes([['업무','가','나'],['점검','','']],[['업무','가','나'],['점검','완료','']],[['업무','나','가'],['점검','','']]),'보류');
 // 차례는 그대로이고 다른 사람이 다른 칸을 고친 것은 전처럼 함께 살린다.
 assert.deepEqual(writes([H,['가',''],['나','']],[H,['가','완료'],['나','']],[H,['가',''],['나','완료']]),[[1,1]]);
 assert.deepEqual(writes([['업무','가','나'],['점검','','']],[['업무','가','나'],['점검','완료','']],[['업무','가','나'],['점검','','완료']]),[[1,1]]);
 assert.deepEqual(writes([H,['가',''],['',''],['','']],[H,['가','완료'],['',''],['','']],[H,['가',''],['다',''],['','']]),[[1,1]]);
 // 줄의 이름이 첫 칸이 아닌 표(응답 | 담당): 첫 칸을 고쳤어도 줄이 옮겨졌으면 보류한다.
 const G=['응답','담당'];
 assert.equal(writes([G,['','가'],['','나']],[G,['완료','가'],['','나']],[G,['','나'],['','가']]),'보류');
 // 첫 칸이 모두 같은 표에서, 정렬하면서 비고까지 고쳐 줄이 글자 그대로 남지 않았을 때도 보류한다.
 const K=['구분','담당','응답','비고'];
 assert.equal(writes([K,['공통','가','',''],['공통','나','','']],[K,['공통','가','완료',''],['공통','나','','']],[K,['공통','나','','확인'],['공통','가','','대기']]),'보류');
 // 칸의 차례가 바뀌었을 때도 같다(머리글이 첫 줄이 아닌 표).
 assert.equal(writes([['','',''],['업무','가','나'],['점검','','']],[['','',''],['업무','가','나'],['점검','완료','']],[['','',''],['업무','나','가'],['점검','','']]),'보류');
 // 같은 줄의 다른 칸을 다른 사람이 채우거나 고친 것은 줄이 옮겨진 것이 아니다.
 assert.deepEqual(writes([K,['공통','가','','대기'],['공통','나','','']],[K,['공통','가','완료','대기'],['공통','나','','']],[K,['공통','가','','확인'],['공통','나','','확인']]),[[1,2]]);
 // 담당 열만 정렬해 두 사람이 바뀌었거나 담당자를 다른 사람으로 바꿨으면(다른 칸은 그대로) 누구의 줄인지 알 수 없다. 동점이어도 쓰지 않는다.
 const R=['응답','담당','상태'];
 assert.equal(writes([R,['','가','예정'],['','나','준비']],[R,['완료','가','예정'],['','나','준비']],[R,['','나','예정'],['','가','준비']]),'보류');
 assert.equal(writes([R,['','가','예정'],['','나','준비']],[R,['완료','가','예정'],['','나','준비']],[R,['','다','예정'],['','나','준비']]),'보류');
 // 칸이 많은 표에서도 담당 칸이 달라졌으면 보류한다. 상태 칸만 달라진 것은 같은 줄이다.
 const W=['응답','담당','상태','장소'];
 assert.equal(writes([W,['','가','예정','강당'],['','나','준비','강당']],[W,['완료','가','예정','강당'],['','나','준비','강당']],[W,['','다','예정','강당'],['','나','준비','강당']]),'보류');
 assert.deepEqual(writes([W,['','가','예정','강당'],['','나','준비','강당']],[W,['완료','가','예정','강당'],['','나','준비','강당']],[W,['','가','끝남','강당'],['','나','준비','강당']]),[[1,0]]);
 // 줄의 이름이나 머리글 자체를 고치는 것은 막지 않는다.
 assert.deepEqual(writes([H,['가',''],['나','']],[H,['가나',''],['나','']],[H,['가',''],['나','완료']]),[[1,0]]);
});

test('전체 공유는 승인 명단의 현재 구성원만, 일부 공유는 직접 고른 대상만 허용',()=>{
  assert.deepEqual(audience(cfg,user,all),emails.slice(1));
  assert.deepEqual(audience(cfg,user,privateOnly),[]);
  for(const choice of [{scope:'all',people:emails.slice(1,2)},{scope:'some',people:[]},
    {scope:'some',people:['other@school.example']},{scope:'some',people:[emails[0]]},
    {scope:'private',people:[emails[1]]},{scope:'all',people:['outsider@other.example']}]){
    assert.throws(()=>audience(cfg,user,choice));
  }
});
test('다른 칸의 변경과 수식은 유지하고 수정된 연속 칸만 문자열로 저장',()=>{
 const mine=structuredClone(base),remote=structuredClone(base);
 mine.rows[1]=['=12+1',''];remote.rows[2][1]='=SUM(B2:B2)';
 const m=plan(base,mine,remote);
 assert.equal(m.requests.length,1);
 const op=m.requests[0].updateCells;
 assert.deepEqual(op.start,{sheetId:0,rowIndex:1,columnIndex:0});
 assert.deepEqual(op.rows[0].values,[{userEnteredValue:{stringValue:'=12+1'}},{}]);
 assert.equal(m.rows[2][1],remote.rows[2][1]);
 assert.deepEqual(plan(base,mine,mine).requests,[]);
});
test('같은 칸·이름 충돌과 다른 사람이 편집한 줄 삭제는 쓰기 전 차단',()=>{
 const a=structuredClone(base),b=structuredClone(base);
 a.rows[1][1]='4';b.rows[1][1]='5';
 assert.ok(plan(base,a,b).conflict);
 assert.ok(plan(base,{...base,name:'가'},{...base,name:'나'}).conflict);
 assert.ok(plan(base,base,a,[{axis:'row',index:1}]).conflict);

});
test('행·열 삭제와 이름 변경을 한 요청으로 묶고 범위 초과와 헤더 삭제 거절',()=>{
 const m=plan(base,{...base,rows:[['이름'],['이']],name:'바꿈'},base,[{axis:'row',index:1},{axis:'col',index:1}]);
 assert.deepEqual(m.requests.map(x=>Object.keys(x)[0]),['deleteDimension','deleteDimension','updateSpreadsheetProperties']);
 assert.deepEqual(m.rows,[['이름'],['이']]);
 assert.throws(()=>plan(base,base,base,[{axis:'row',index:0}]));
 assert.throws(()=>plan(base,base,base,[{axis:'col',index:-1}]));
 assert.throws(()=>plan(base,table([Array(101).fill('')]),base));
});
function mock(options={}){
 const file={id,version:'1',mimeType:'application/vnd.google-apps.spreadsheet',name:base.name,ownedByMe:true,
   writersCanShare:false,capabilities:{canShare:true,canEdit:true,canTrash:true},appProperties:{wdSchool:cfg.school},...options.file};
 const calls=[],permissions=[],stop=new AbortController();
 const send=async(url,opt)=>{
  const body=opt.body?JSON.parse(opt.body):undefined;
  assert.equal(opt.redirect,'error');
  if(url.pathname==='/drive/v3/about'){
    assert.equal(opt.method,'GET');assert.equal(opt.headers.Authorization,'Bearer temporary');
    return {ok:true,json:async()=>({user:{emailAddress:options.about||options.manager}})};
  }
  assert.equal(opt.headers.Authorization,'Bearer test');
  const path=url.pathname;calls.push({method:opt.method,path,body,params:url.searchParams});
  function ok(val){return {ok:true,status:200,json:async()=>structuredClone(val)}}
  if(options.off)throw Error();
  if(path.endsWith('/files/sharedFolder10'))return ok({id:'sharedFolder10',mimeType:'application/vnd.google-apps.folder',driveId:'teamDrive01',capabilities:{canAddChildren:true}});
  if(path.endsWith('/permissions')){
    if(opt.method==='GET')return ok({permissions});
    assert.equal(url.searchParams.get('sendNotificationEmail'),'false');
    const permission={id:'p'+permissions.length,...body};
    permissions.push(permission);return ok(permission);
  }
  if(path.includes('/permissions/')){
    permissions.splice(permissions.findIndex(p=>path.endsWith('/'+p.id)),1);return {ok:true,status:204};
  }
  if(path.endsWith('/files')){
   if(opt.method==='POST'){Object.assign(file,body);return ok(file)}
   return ok({files:file.appProperties?.wdKey?[file]:[]});
  }
  if(path.endsWith('/files/'+id)){
   if(options.missing)return {ok:false,status:404};
   if(options.race)file.version=String(+file.version+1);
   if(url.searchParams.get('addParents'))file.parents=[url.searchParams.get('addParents')];
   if(body)Object.assign(file,body);return ok(file);
  }
  if(path.endsWith('/spreadsheets/'+id))return ok({properties:{title:file.name},sheets:options.tabs||[{properties:{sheetId:0,title:"탭'1",sheetType:'GRID',gridProperties:{rowCount:1000,columnCount:26}}}]});
  // 원본 그대로 보기: 가상 탭 하나를 구글 응답 모양으로 돌려주고, 한 칸 쓰기를 반영한다.
  if(path.endsWith(':getByDataFilter')){
    assert.equal(opt.method,'POST');assert.equal(body.includeGridData,true);
    const g=body.dataFilters[0].gridRange;
    if(options.weekGrid)return ok({sheets:options.grid});
    // 탭 크기(1000줄·26칸)를 넘지 않게 맞춘 범위만 청한다.
    assert.deepEqual([g.startRowIndex,g.startColumnIndex,g.endRowIndex,g.endColumnIndex],[0,0,400,26]);
    assert.ok(url.searchParams.get('fields').startsWith('sheets(properties('));
    return ok({sheets:(options.grid||[]).filter(s=>s.properties.sheetId===g.sheetId)});
  }
  if(path.endsWith('/values:batchUpdateByDataFilter')){
    const {gridRange:g}=body.data[0].dataFilter,v=body.data[0].values[0][0];
    const row=options.grid.find(s=>s.properties.sheetId===g.sheetId).data[0].rowData[g.startRowIndex]??={values:[]};
    row.values[g.startColumnIndex]={...row.values[g.startColumnIndex],formattedValue:v,userEnteredValue:v?{stringValue:v}:undefined};
    return ok({});
  }
  if(path.endsWith(':batchUpdate')&&body.requests[0].addSheet){
    const tabs=options.tabs,sheetId=77;
    tabs.push({properties:{sheetId,title:body.requests[0].addSheet.properties.title,sheetType:'GRID'}});
    return ok({replies:[{addSheet:{properties:{sheetId}}}]});
  }
  if(path.endsWith('/values:batchGetByDataFilter')){
    // namedTabs: 요청한 탭 번호의 이름으로 범위를 돌려준다(이름이 여러 꼴인 탭 검사용).
    const asked=options.namedTabs&&options.tabs?.find(t=>t.properties.sheetId===body.dataFilters?.[0]?.gridRange?.sheetId)?.properties.title;
    return ok({valueRanges:[{valueRange:{range:"'"+(asked||'내년(1월)').replace(/'/g,"''")+"'!A1:H160",values:options.weekGrid||[['구분','4'],['교육활동','시작']]}}]});
  }
  if(path.includes('/values/'))return ok({values:base.rows});
  if(path.endsWith(':batchUpdate'))return ok({});
  throw Error();
 };
 const login={pickFile:options.pickFile,readConfig:()=>({...cfg,sharedFolder:options.folder,sharedDriveManager:options.manager,sheets:!options.disabled}),// 실제 로그인처럼 공용 계정은 연결한 적이 없으면 묻지 않고는 열쇠를 주지 않습니다.
  fileToken:async(_,interactive,__,manager)=>manager&&!interactive&&!options.kept?null:{key:'test',until:Date.now()+10000}};
 const run=schoolSheets({login,user:{...user,...options.user},signal:stop.signal,active:()=>true,approved:options.approved,openExternal:options.openExternal,refreshFor:options.refreshFor,send});
 return {run,stop,calls,permissions,file};
}
test('일반 교사도 비공개 시트를 만들고 재시도에서 같은 파일을 사용',async()=>{
 const {run,calls}=mock();
 const x={choice:privateOnly,key:randomUUID(),rows:base.rows,name:'예시',confirmed:true};
 assert.equal((await run('create',x)).file.managed,true);
 assert.equal((await run('create',x)).file.id,id);
 const posts=calls.filter(c=>c.method==='POST');
 assert.equal(posts.length,1);assert.equal(posts[0].body.writersCanShare,false);
 assert.equal((await run('create',{...x,confirmed:false})).error,'confirm');
 assert.equal((await run('create',{...x,choice:{scope:'some',people:['unknown@school.example']}})).error,'people');
});
test('만든 사람만 공유와 회수 가능, 바뀐 명단이면 재확인, 관리자 우회 없음',async()=>{
 const {run,permissions}=mock();
 const change=(choice,previous)=>({id,choice,previous,confirmed:true});
 assert.deepEqual((await run('share',change(all,[]))).people,emails.slice(1));
 assert.equal(permissions.length,2);
 assert.equal((await run('share',change(privateOnly,[]))).error,'acl');
 assert.deepEqual((await run('share',change({scope:'some',people:[emails[1]]},all.people))).people,[emails[1]]);
 assert.deepEqual((await run('share',change(privateOnly,[emails[1]]))).people,[]);
 assert.equal(permissions.length,0);
 const other=mock({file:{ownedByMe:false},user:{email:emails[2],role:'admin'}});
 assert.equal((await other.run('share',change(all,[]))).error,'permission');
 assert.equal((await other.run('trash',{id,name:base.name,confirmed:true})).error,'permission');
 assert.equal(other.calls.some(c=>c.method!=='GET'),false);
});
test('명단에 없는 계정은 관리자가 확인한 주소만 학교 폴더에서 뺀다',async()=>{
 const folder='sharedFolder10',manager='drive@school.example',team={role:'admin'};
 const m=mock({folder,manager,user:{...user,email:emails[2],role:'admin',team}});
 const row=(emailAddress,role='writer',idx)=>({id:'perm'+idx,type:'user',role,emailAddress});
 assert.equal((await m.run('connect',{managerMode:true})).connected,true);
 m.permissions.push(row(manager,'organizer',0),row(emails[0],'writer',1),row(emails[2],'writer',2),
   row('moved@school.example','writer',3),row('guest@outside.example','writer',4),{id:'perm5',type:'domain',role:'reader'});
 // 명단 밖 사람이 있으면 저장 위치 확인은 멈춘다. 누구인지는 관리자에게만 알려 준다.
 assert.equal((await m.run('checkFolder')).error,'outsider');
 assert.deepEqual(await m.run('folderOthers',{managerMode:true}),{emails:['moved@school.example','guest@outside.example'],other:1});
 assert.equal((await m.run('folderOthers',{})).error,'confirm');
 const before=m.calls.length;
 // 확인하지 않았거나, 화면에서 본 주소와 다르면 빼지 않는다.
 assert.equal((await m.run('dropStaff',{managerMode:true,emails:['moved@school.example','guest@outside.example']})).error,'confirm');
 assert.equal((await m.run('dropStaff',{confirmed:true,managerMode:true,emails:['moved@school.example']})).error,'confirm');
 assert.equal(m.calls.slice(before).some(c=>c.method==='DELETE'),false);
 const done=await m.run('dropStaff',{confirmed:true,managerMode:true,emails:['guest@outside.example','moved@school.example']});
 assert.deepEqual(done,{removed:['moved@school.example','guest@outside.example'],left:[],other:1});
 assert.deepEqual(m.permissions.map(p=>p.id),['perm0','perm1','perm2','perm5']);
 // 명단의 선생님과 공용 계정, 사람이 아닌 공유는 건드리지 않았다.
 assert.deepEqual(m.calls.filter(c=>c.method==='DELETE').map(c=>c.path.split('/').pop()),['perm3','perm4']);
 // 교사는 볼 수도 뺄 수도 없다.
 const teacher=mock({folder,manager});
 assert.equal((await teacher.run('folderOthers',{})).error,'permission');
 assert.equal((await teacher.run('dropStaff',{confirmed:true,emails:[]})).error,'permission');
});
test('내 드라이브의 시트를 학교 공유 폴더로 옮긴다',async()=>{
 const folder='sharedFolder10';
 const m=mock({folder,file:{parents:['myRootFolder01']}});
 m.permissions.push(...emails.map(emailAddress=>({type:'user',role:'writer',emailAddress})));
 assert.equal((await m.run('toSchool',{id,name:m.file.name})).error,'confirm');
 assert.equal((await m.run('toSchool',{id,name:'다른 이름',confirmed:true})).error,'permission');
 assert.equal(m.calls.some(c=>c.method==='PATCH'),false);
 const r=await m.run('toSchool',{id,name:m.file.name,confirmed:true});
 assert.equal(r.file.team,true);assert.equal(r.file.managed,false);
 const patch=m.calls.find(c=>c.method==='PATCH');
 assert.equal(patch.params.get('addParents'),folder);assert.equal(patch.params.get('removeParents'),'myRootFolder01');
 // 이미 학교 폴더에 있거나 남이 만든 파일은 옮기지 않는다.
 assert.equal((await m.run('toSchool',{id,name:m.file.name,confirmed:true})).error,'permission');
 const other=mock({folder,file:{parents:['x'],ownedByMe:false}});
 assert.equal((await other.run('toSchool',{id,name:other.file.name,confirmed:true})).error,'permission');
 assert.equal(other.calls.some(c=>c.method==='PATCH'),false);
});
test('학교 폴더의 시트도 구글이 허락한 사람은 휴지통으로 보낼 수 있다',async()=>{
 const folder='sharedFolder10';
 const make=canTrash=>{
  const m=mock({folder,file:{driveId:'teamDrive01',parents:[folder],ownedByMe:false,capabilities:{canShare:false,canEdit:true,canTrash}}});
  m.permissions.push(...emails.map(emailAddress=>({type:'user',role:'writer',emailAddress})));
  return m;
 };
 const yes=make(true);
 assert.equal((await yes.run('trash',{id,name:yes.file.name})).error,'permission');
 assert.equal((await yes.run('trash',{id,confirmed:true,name:yes.file.name})).trashed,true);
 const no=make(false);
 assert.equal((await no.run('trash',{id,confirmed:true,name:no.file.name})).error,'permission');
 assert.equal(no.calls.some(c=>c.method!=='GET'),false);
});
test('원본 삭제는 소유자, 파일 이름, 명시적 확인을 모두 요구하며 휴지통만 사용',async()=>{
 const {run,file}=mock();
 for(const x of [{id,name:file.name},{id,confirmed:true,name:'다른 이름'}])assert.equal((await run('trash',x)).error,'permission');
 assert.equal((await run('trash',{id,confirmed:true,name:file.name})).trashed,true);
 assert.equal((await run('read',{id})).error,'permission');
});
test('읽기 전용, 동시 변경, 네트워크 중단, 비활성 설정, 로그아웃은 원본을 보존',async()=>{
 const edit={id,base,local:{...base,name:'수정'}};
 const ro=mock({file:{capabilities:{canEdit:false}}});
 assert.equal((await ro.run('sync',edit)).error,'permission');
 const race=mock({race:true});
 assert.ok((await race.run('sync',edit)).conflict);
 assert.ok(race.calls.every(c=>c.method==='GET'));
 const disabled=mock({disabled:true});
 assert.equal((await disabled.run('read',{id})).error,'disabled');assert.equal(disabled.calls.length,0);
 const offline=mock({off:true});assert.equal((await offline.run('read',{id})).error,'network');
 const normal=mock();
 assert.equal((await normal.run('sync',edit)).doc.name,'수정');
 assert.equal(normal.calls.at(-1).method,'POST');
 normal.stop.abort();assert.equal((await normal.run('list')).error,'account');
});
test('학교 로그인에는 파일 권한이 없고, 파일 동의에서 다른 학교 계정은 거절',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sheets-test-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const configFile=path.join(dir,'school-login.json');
 fs.writeFileSync(configFile,JSON.stringify(setup));
 const scopes=[],signal=new AbortController().signal;
 const scope='https://www.googleapis.com/auth/drive.file';
 let who=0;
 const login=createLogin({configFile,userData:dir,storage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},
   openExternal:async url=>{const q=new URL(url).searchParams;scopes.push(q.get('scope'));
     await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=test')},
   request:async()=>({id_token:'test',access_token:'test',expires_in:3600,refresh_token:'fixture',scope:'openid email '+scope}),
   validate:async()=>({hd:cfg.domain,email:emails[who],email_verified:true,sub:'sub'+who,exp:Math.floor(Date.now()/1000)+3600})});
 const u=await login.signIn(false,signal);
 assert.equal(await login.fileToken(u,false,signal),null);assert.deepEqual(scopes,['openid email']);
 who=1;await assert.rejects(login.fileToken(u,true,signal));
 who=0;assert.equal((await login.fileToken(u,true,signal)).key,'test');
 assert.equal((await login.fileToken(await login.signIn(true,signal),false,signal)).key,'test');
 assert.deepEqual(scopes,['openid email','openid email '+scope,'openid email '+scope]);
 login.logout();await assert.rejects(login.fileToken(u,false,signal));
});

test('공유 폴더는 전체 공유에만 사용하고 명단 밖의 사람이나 그룹 권한이 있으면 만들지 않는다',async()=>{
 const folder='sharedFolder10',x={choice:all,key:randomUUID(),team:true,rows:base.rows,name:'예시',confirmed:true};
 const group=mock({folder,file:{driveId:'teamDrive01',ownedByMe:false}});
 group.permissions.push({type:'domain',role:'writer'});
 assert.equal((await group.run('create',x)).error,'outsider');
 group.permissions.splice(0,1,...emails.map(emailAddress=>({type:'user',role:'writer',emailAddress})));
 group.permissions.push({type:'user',role:'writer',emailAddress:'guest@outside.example'});
 assert.equal((await group.run('create',x)).error,'outsider');
 group.permissions.pop();group.permissions[0].role='reader';
 assert.equal((await group.run('create',x)).error,'staffRole');
 group.permissions[0].role='writer';
 assert.equal(group.calls.some(c=>c.method==='POST'),false);
 // 명단의 선생님 한 명이 아직 드라이브에 없어도 막지 않는다. 밖으로 새는 것이 아니다.
 group.permissions.pop();
 const result=await group.run('create',x);
 assert.ok(result.file.team);assert.equal(result.file.managed,false);
 assert.deepEqual(group.file.parents,[folder]);
 group.permissions.push({type:'anyone',role:'reader'});
 assert.equal((await group.run('read',{id})).error,'outsider');
 for (const choice of [privateOnly,{scope:'some',people:[emails[1]]}]){
  const other=mock({folder});
  assert.equal((await other.run('create',{...x,choice,team:false})).file.team,false);
  assert.equal(other.file.parents,undefined);
 }
});
test('응답이 끊긴 뒤 같은 삭제를 다시 보내도 그리드 크기가 바뀌면 보류',()=>{
 assert.ok(plan(base,base,{...base,height:999},[{axis:'row',index:2}]).conflict);
});

test('학교 공용 AIEP 연결은 로그인과 따로 이 PC에 보관해 다시 열거나 로그아웃해도 이어지고, 공용 계정·학교 설정이 다르면 지움',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drive-consent-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const configFile=path.join(dir,'school-login.json'),manager='drive@school.example';
 const school={...setup,sheets:{enabled:true,sharedFolderId:'sharedFolder10',sharedDriveManager:manager}};
 fs.writeFileSync(configFile,JSON.stringify(school));
 const signal=new AbortController().signal,flows=[],writes=[],grants=[];
 let email=emails[2],verified=true;
 const linkFile=path.join(dir,'school-drive-link.bin');
 const login=createLogin({configFile,userData:dir,storage:{isEncryptionAvailable:()=>true,encryptString:s=>{writes.push(s);return Buffer.from(s)},decryptString:b=>b.toString()},
  openExternal:async url=>{
   const q=new URL(url).searchParams;flows.push([q.get('scope'),q.get('access_type')]);
   await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=test');
  },
  request:async(_,params)=>{grants.push(params.grant_type+':'+(params.refresh_token||''));
   return {id_token:'test',access_token:'fixture',expires_in:3600,...(params.grant_type==='authorization_code'?{refresh_token:email===manager?'drive-link':'local'}:{}),scope:'openid email https://www.googleapis.com/auth/drive.file'}},
  validate:async()=>({hd:cfg.domain,email,email_verified:verified,sub:'sub-'+email,exp:Math.floor(Date.now()/1000)+3600})});
 const u=await login.signIn(false,signal);
 assert.equal(u.role,'admin');
 const run=schoolSheets({login,user:u,signal,active:()=>true,send:()=>assert.fail('파일 요청 금지')});
 const status=await run('status');
 assert.equal(status.managerMode,true);assert.equal(status.connected,false);
 assert.equal((await run('connect')).error,'confirm');
 assert.equal((await run('connect',{managerMode:true})).error,'connect');
 email=emails[1];assert.equal((await run('connect',{managerMode:true})).error,'connect');
 email=manager;verified=false;await assert.rejects(login.fileToken(u,true,signal,true));
 verified=true;
 assert.deepEqual(await run('connect',{managerMode:true}),{connected:true});
 assert.equal((await run('status')).connected,true);
 assert.ok(flows.slice(1).every(([scope])=>scope==='openid email https://www.googleapis.com/auth/drive.file'));
 // 로그인 세션 파일에는 공용 계정 연결을 넣지 않고, 따로 둔 파일에만 보관합니다.
 assert.ok(!fs.readFileSync(path.join(dir,'school-session.bin'),'utf8').includes('drive-link'));
 const kept=JSON.parse(fs.readFileSync(linkFile,'utf8'));
 assert.deepEqual([kept.account,kept.sub,kept.refresh,kept.folder],[manager,'sub-'+manager,'drive-link','sharedFolder10']);
 assert.equal(kept.owner,undefined);assert.equal(kept.by,u.email,'승인한 관리자를 적어 둔다');
 // 프로그램을 다시 연 것처럼 새 창에서도 다시 묻지 않고 이어집니다.
 const again=schoolSheets({login,user:u,signal,active:()=>true,send:()=>assert.fail('파일 요청 금지')});
 const before=flows.length;
 assert.equal((await again('status')).connected,true);
 assert.equal(flows.length,before);assert.equal(grants.at(-1),'refresh_token:drive-link');
 // 보관한 연결로 받은 계정이 공용 계정이 아니면 쓰지 않고 지웁니다.
 email=emails[1];await assert.rejects(login.fileToken(u,false,signal,true));
 assert.equal(fs.existsSync(linkFile),false);
 assert.equal(await login.fileToken(u,false,signal,true),null);
 email=manager;assert.deepEqual(await run('connect',{managerMode:true}),{connected:true});
 assert.equal(fs.existsSync(linkFile),true);
 // 공유 폴더나 공용 계정이 달라진 학교 설정에서는 보관한 연결을 쓰지 않습니다.
 fs.writeFileSync(linkFile,JSON.stringify({...kept,folder:'otherFolder0001'}));
 assert.equal(await login.fileToken(u,false,signal,true),null);assert.equal(fs.existsSync(linkFile),false);
 assert.deepEqual(await run('connect',{managerMode:true}),{connected:true});
 assert.equal((await run('status')).staff.includes(manager),false);
 u.role='teacher';assert.equal((await run('status')).error,'account');
 await assert.rejects(login.fileToken(u,true,signal,true));
 // 권한을 넘긴 관리자(설정에는 관리자, 지금 역할은 교사)가 새로 연 연결은 교사 자리로 열린다. 공용 계정은 쓰지 않는다.
 const asked=grants.length;
 const demoted=schoolSheets({login,user:u,signal,active:()=>true,send:()=>assert.fail('파일 요청 금지')});
 const asTeacher=await demoted('status');
 assert.equal(asTeacher.error,undefined);assert.equal(asTeacher.managerMode,false);assert.equal(asTeacher.connected,false);
 assert.equal((await demoted('connect',{managerMode:true})).error,'confirm');
 assert.equal(await login.fileToken(u,false,signal),null,'공용 계정 연결을 꺼내 쓰지 않는다');
 await assert.rejects(login.fileToken(u,false,signal,true));
 assert.equal(grants.length,asked,'보관한 공용 연결로 새로 받아 오지 않았다');
 // 그 연결을 연 뒤에 역할이 다시 달라지면 이어 쓰지 않는다.
 u.role='admin';assert.equal((await demoted('status')).error,'account');
 // 다른 관리자가 승인해 둔 연결은 이어 쓰지 않지만 지우지도 않는다. 새 관리자는 직접 승인하고, 두 사람의 연결이 함께 남는다.
 const mine=fs.readFileSync(linkFile,'utf8');
 fs.writeFileSync(linkFile,JSON.stringify({...JSON.parse(mine),by:'former@school.example'}));
 assert.equal(await login.fileToken(u,false,signal,true),null);assert.equal(JSON.parse(fs.readFileSync(linkFile,'utf8')).by,'former@school.example');
 assert.deepEqual(await run('connect',{managerMode:true}),{connected:true});
 const both=JSON.parse(fs.readFileSync(linkFile,'utf8'));
 assert.deepEqual([both.by,both.others.map(x=>x.by)],[u.email,['former@school.example']]);
 assert.equal((await login.fileToken(u,false,signal,true)).key,'fixture');
 // 내 연결만 못 쓰게 되면 내 것만 지운다.
 email=emails[1];await assert.rejects(login.fileToken(u,false,signal,true));email=manager;
 const rest=JSON.parse(fs.readFileSync(linkFile,'utf8'));
 assert.deepEqual([rest.by,rest.others],['former@school.example',undefined]);
 // 승인한 사람이 적혀 있지 않은 예전 연결은 그대로 이어진다.
 const {by,...legacy}=JSON.parse(mine);fs.writeFileSync(linkFile,JSON.stringify(legacy));
 assert.equal((await login.fileToken(u,false,signal,true)).key,'fixture');
 assert.equal(JSON.parse(fs.readFileSync(linkFile,'utf8')).by,u.email);
 u.role='teacher';
 email=emails[0];const teacher=await login.signIn(false,signal);
 email=manager;
 await assert.rejects(login.fileToken(teacher,true,signal,true));
 await assert.rejects(login.fileToken(teacher,true,signal));
 await assert.rejects(login.signIn(false,signal));
 // 로그아웃해도 연결은 남고, 관리자가 다시 로그인하면 묻지 않고 이어집니다. 교사 계정에는 쓰이지 않습니다.
 login.logout();
 assert.equal(fs.existsSync(linkFile),true);
 await assert.rejects(login.fileToken(u,false,signal,true));
 email=emails[2];const back=await login.signIn(false,signal);
 email=manager;const flowsBefore=flows.length;
 assert.equal((await login.fileToken(back,false,signal,true)).key,'fixture');
 assert.equal(flows.length,flowsBefore);
 email=emails[0];const teacherAgain=await login.signIn(false,signal);
 email=manager;await assert.rejects(login.fileToken(teacherAgain,false,signal,true));
 assert.equal(fs.existsSync(linkFile),true);
 login.logout();
});
test('승인 교사가 한 명이어도 학교 공용 계정과 지정 폴더의 권한을 확인',async()=>{
 const folder='sharedFolder10',manager='drive@school.example';
 const m=mock({folder,manager,user:{...user,email:emails[2],role:'admin'},approved:()=>new Set([emails[2]])});
 const x={choice:{scope:'all',people:[]},key:randomUUID(),team:true,schoolOnly:true,folderId:folder,rows:base.rows,name:'업무 시트',confirmed:true};
 assert.deepEqual((await m.run('status')).staff,[]);
 assert.equal((await m.run('connect',{managerMode:true})).connected,true);
 m.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[0]});
 assert.equal((await m.run('create',x)).error,'outsider');
 m.permissions.pop();
 m.permissions.push({type:'user',role:'writer',emailAddress:emails[2]});
 Object.assign(m.file,{driveId:'teamDrive01',ownedByMe:false});
 assert.ok((await m.run('create',x)).file.team);
 assert.deepEqual(m.file.parents,[folder]);
});
test('학교 공용 AIEP는 앱 계정과 분리하고 폴더 지정을 요구',()=>{
 const sharedDriveManager='drive@school.example';
 const sheets={enabled:true,sharedFolderId:'sharedFolder10',sharedDriveManager};
 const config=policy({...setup,sheets});
 assert.equal(config.sharedDriveManager,sharedDriveManager);
 assert.equal(config.members.has(sharedDriveManager),false);
 for(const bad of [emails[0],emails[2],'drive@other.example','',null,{}]){
  assert.throws(()=>policy({...setup,sheets:{...sheets,sharedDriveManager:bad}}));
 }
 assert.throws(()=>policy({...setup,sheets:{enabled:true,sharedDriveManager}}));
});
test('저장 위치 확인은 조회만 수행하고 공용 관리자와 편집 명단 모두 확인',async()=>{
 const folder='sharedFolder10',manager='drive@school.example';
 const m=mock({folder,manager});
 assert.equal((await m.run('status')).schoolOnly,true);
 assert.equal((await m.run('status')).staff.includes(manager),false);
 m.permissions.push(...emails.map(emailAddress=>({type:'user',role:'writer',emailAddress})));
 assert.equal((await m.run('checkFolder')).error,'manager');
 m.permissions.push({type:'user',role:'writer',emailAddress:manager});
 assert.equal((await m.run('checkFolder')).error,'manager');
 m.permissions.at(-1).role='organizer';
 assert.deepEqual(await m.run('checkFolder'),{verified:true});
 // 아직 드라이브에 들어오지 않은 선생님은 막지 않고 몇 명인지만 알린다.
 const first=m.permissions.shift();
 const waiting=(await m.run('checkFolder')).waiting;
 assert.ok(waiting===1||waiting.length===1&&waiting[0]===first.emailAddress);
 m.permissions.unshift(first);
 m.permissions.push({type:'anyone',role:'reader'});
 assert.equal((await m.run('checkFolder')).error,'outsider');
 assert.ok(m.calls.every(c=>c.method==='GET'&&c.path.includes('/files/'+folder)));
});
test('명단의 선생님을 학교 공유 폴더에 넣기: 공용 계정을 연결한 관리자만, 명단에 있는 주소만, 알림 메일 없이',async()=>{
 const folder='sharedFolder10',manager='drive@school.example';
 const team={role:'admin'},ask={confirmed:true,managerMode:true};
 // 일반 교원은 못 한다.
 const teacher=mock({folder,manager});
 teacher.permissions.push({type:'user',role:'organizer',emailAddress:manager});
 assert.equal((await teacher.run('joinStaff',ask)).error,'permission');
 assert.ok(teacher.calls.every(c=>c.method==='GET'));
 const m=mock({folder,manager,user:{...user,email:emails[2],role:'admin',team}});
 assert.equal((await m.run('connect',{managerMode:true})).connected,true);
 m.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[2]});
 // 확인 표시 없이는 하지 않는다.
 assert.equal((await m.run('joinStaff',{managerMode:true})).error,'confirm');
 assert.equal((await m.run('joinStaff',{confirmed:true})).error,'confirm');
 assert.equal(m.permissions.length,2);
 const wait=(await m.run('checkFolder')).waiting;
 assert.ok(Array.isArray(wait)&&wait.length>0&&!wait.includes(emails[2])&&!wait.includes(manager));
 const r=await m.run('joinStaff',ask);
 assert.deepEqual([...r.added].sort(),[...wait].sort());assert.deepEqual(r.waiting,[]);
 const posts=m.calls.filter(c=>c.method==='POST'&&c.path.endsWith('/files/'+folder+'/permissions'));
 assert.equal(posts.length,wait.length);
 // 공유 드라이브에서는 콘텐츠 관리자로, 사람별로만, 알림 메일 없이 넣는다.
 assert.ok(posts.every(c=>c.body.type==='user'&&c.body.role==='fileOrganizer'&&wait.includes(c.body.emailAddress)&&
  c.params.get('sendNotificationEmail')==='false'&&c.params.get('supportsAllDrives')==='true'));
 assert.equal((await m.run('checkFolder')).waiting,undefined);
 // 다시 눌러도 더 넣지 않는다.
 const before=m.permissions.length;
 assert.deepEqual(await m.run('joinStaff',ask),{added:[],waiting:[]});
 assert.equal(m.permissions.length,before);
 // 명단에 없는 사람이 폴더에 있으면 넣지 않고 멈춘다.
 m.permissions.pop();m.permissions.push({type:'user',role:'writer',emailAddress:'guest@other.example'});
 assert.equal((await m.run('joinStaff',ask)).error,'outsider');
 assert.equal(m.permissions.length,before);
});
test('공용 계정 지정 시 교사 내 드라이브와 다른 폴더로 전환 금지, 일반 교사는 승인 폴더에 생성 가능',async()=>{
 const folder='sharedFolder10',manager='drive@school.example';
 const x={choice:all,key:randomUUID(),team:true,schoolOnly:true,folderId:folder,rows:base.rows,name:'검토 일정',confirmed:true};
 const m=mock({folder,manager});
 m.permissions.push(...emails.map(emailAddress=>({type:'user',role:'writer',emailAddress})),{type:'user',role:'organizer',emailAddress:manager});
 for(const change of [{schoolOnly:false},{team:false},{folderId:'otherFolder01'},{choice:privateOnly},{choice:{scope:'some',people:[emails[1]]}}]){
  assert.equal((await m.run('create',{...x,...change})).error,'folder');
 }
 assert.equal((await mock({folder}).run('create',x)).error,'folder');
 assert.equal((await m.run('read',{id})).error,'permission');
 assert.equal((await m.run('sync',{id,base,local:base})).error,'permission');
 assert.deepEqual((await m.run('list')).files,[]);
 assert.ok(m.calls.at(-1).params.get('q').includes("'"+folder+"' in parents"));
 assert.ok(m.calls.every(c=>c.method==='GET'));
 Object.assign(m.file,{driveId:'teamDrive01',ownedByMe:false});
 const created=await m.run('create',x);
 assert.ok(created.file.team);assert.equal(created.file.managed,false);
 assert.deepEqual(m.file.parents,[folder]);assert.equal(m.calls.filter(c=>c.method==='POST').length,1);
 m.permissions.pop();
 assert.equal((await m.run('read',{id})).error,'manager');
});

test('보이는 탭 이름만 가져오고 탭을 열기 전에는 셀을 요청하지 않는다',async()=>{
 const tabs=['첫 탭','준비','숨김','차트'].map((title,sheetId)=>({properties:{sheetId,title,hidden:sheetId===2,
   sheetType:sheetId===3?'OBJECT':'GRID',gridProperties:{rowCount:1000,columnCount:26}}}));
 const {run,calls}=mock({tabs});
 const {book}=await run('tabs',{id});
 assert.deepEqual(book.tabs,[{tab:0,name:'첫 탭'},{tab:1,name:'준비'}]);
 assert.equal((await run('read',{id,tab:2})).error,'tab');
 assert.ok(calls.every(c=>c.method==='GET'&&!c.path.includes('/values/')));
 assert.equal((await run('read',{id,tab:1})).doc.tabName,'준비');
 assert.equal((await mock({disabled:true}).run('tabs',{id})).error,'disabled');
 assert.equal((await mock({file:{ownedByMe:false,owners:[]}}).run('tabs',{id})).error,'permission');
});

function assigned(options={}){
 const manager='drive@school.example',folder='sharedFolder10';
 const team={role:'admin',dispatch:async op=>{assert.equal(op,'sheetLinks');return {links:[{id,tab:0}]}}};
 return mock({manager,folder,user:{email:emails[2],role:'admin',team},
  pickFile:async(_,signal,selected)=>{assert.equal(selected,id);return {account:manager,key:'temporary'}},...options});
}
const choose={id,confirmed:true,managerMode:true};
test('서버 지정 문서의 탭 목록은 공용 계정 확인 후 이름·탭 번호만 읽고 표 저장·공유·삭제는 차단',async()=>{
 const {run,calls}=assigned();
 assert.equal((await run('linkedTabs',{id})).error,'connect');
 await run('connect',{managerMode:true});
 const picked=await run('pickSheet',choose);
 assert.equal(picked.book.externalOnly,true);
 assert.deepEqual(picked.book.tabs,[{tab:0,name:"탭'1"}]);
 assert.deepEqual(await run('linkedTabs',{id}),picked);
 for(const op of ['tabs','read','sync','share','audience','trash']){
   assert.equal((await run(op,{...choose,registered:true})).error,'permission');
 }
 assert.ok(calls.every(c=>c.method==='GET'&&!c.path.includes('/values/')&&!c.path.includes('/permissions')));
 assert.ok(calls.filter(c=>c.path.includes('/spreadsheets/')).every(c=>c.params.get('fields')==='sheets(properties(sheetId,title,sheetType,hidden))'));
});
function gridTab(){
 const fmt=(o={})=>({backgroundColor:{red:1,green:1,blue:1},textFormat:{foregroundColor:{},fontSize:10},...o});
 const cell=(formattedValue,userEnteredValue,effectiveFormat=fmt())=>({formattedValue,userEnteredValue,effectiveFormat});
 return {properties:{sheetId:0,title:"탭'1",sheetType:'GRID',gridProperties:{rowCount:1000,columnCount:26,frozenRowCount:1}},
  merges:[{sheetId:0,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:2}],
  data:[{rowMetadata:[{pixelSize:30},{pixelSize:21},{pixelSize:21,hiddenByUser:true},{pixelSize:21}],
   columnMetadata:[{pixelSize:80},{pixelSize:240},{pixelSize:100,hiddenByUser:true},{pixelSize:100}],
   rowData:[
    {values:[cell('3월 주간 계획',{stringValue:'3월 주간 계획'},fmt({backgroundColor:{red:.85,green:.92,blue:.83},horizontalAlignment:'CENTER',textFormat:{bold:true,fontSize:14,foregroundColor:{}},borders:{bottom:{style:'SOLID_MEDIUM'}}}))]},
    {values:[cell('3. 2.',{numberValue:46083}),cell('입학식',{stringValue:'입학식'}),cell('숨긴 칸',{stringValue:'숨긴 칸'}),cell('3',{formulaValue:'=1+2'})]},
    {values:[cell('숨긴 줄',{stringValue:'숨긴 줄'})]},
    {values:[cell('',undefined),cell('가'.repeat(2100),{stringValue:'가'.repeat(2100)})]}]}]};
}
test('지정 문서의 한 탭을 원본 모양으로 읽되 숨긴 줄·칸과 수식 글자는 화면에 보내지 않는다',async()=>{
 const {run,calls}=assigned({grid:[gridTab()]});
 assert.equal((await run('view',{id,tab:0})).error,'connect');
 await run('connect',{managerMode:true});
 const {view}=await run('view',{id,tab:0});
 assert.equal(view.name,"탭'1");assert.equal(view.editable,true);assert.equal(view.frozen,1);assert.equal(view.more,false);
 assert.deepEqual(view.widths.slice(0,4),[80,240,100,100]);assert.deepEqual(view.heights.slice(0,2),[30,21]);
 assert.deepEqual(view.hiddenRows,[2]);assert.deepEqual(view.hiddenCols,[2]);
 assert.deepEqual(view.merges,[[0,0,1,2]]);
 assert.deepEqual(view.styles[0],{bg:'#d9ebd4',b:1,fs:14,ha:'C',bb:2});
 assert.deepEqual(view.cells[0],[['3월 주간 계획',1,'s']]);
 assert.deepEqual(view.cells[1],[['3. 2.',0,'n','46083'],['입학식',0,'s'],null,['3',0,'f']]);
 assert.deepEqual(view.cells[2],[]);
 assert.equal(view.cells[3][1][2],'x');assert.equal(view.cells[3][1][0].length,2001);
 const text=JSON.stringify(view);
 assert.ok(!text.includes('숨긴')&&!text.includes('=1+2'));
 assert.equal((await run('view',{id,tab:5})).error,'tab');
 assert.equal((await run('view',{id:'notAssigned123',tab:0})).error,'permission');
 assert.ok(calls.filter(c=>c.method!=='GET').every(c=>c.path.endsWith(':getByDataFilter')));
});
test('한 칸 고치기는 편집 권한·확인·지금 값 대조를 거치고 수식·숨긴 칸·병합 안쪽·긴 글은 고치지 않는다',async()=>{
 const grid=[gridTab()],{run,calls,file}=assigned({grid});
 await run('connect',{managerMode:true});
 const edit=(row,col,value,before,more={})=>run('cell',{id,tab:0,row,col,value,before,confirmed:true,...more});
 const writes=()=>calls.filter(c=>c.path.endsWith('batchUpdateByDataFilter'));
 assert.equal((await edit(1,1,'개학식','입학식',{confirmed:false})).error,'confirm');
 assert.equal((await edit(1,3,'9','3')).error,'formula');
 assert.equal((await edit(3,1,'짧게','가'.repeat(2000))).error,'formula');
 assert.equal((await edit(1,2,'x','')).error,'tab');
 assert.equal((await edit(2,0,'x','')).error,'tab');
 assert.equal((await edit(0,1,'x','')).error,'tab');
 assert.equal((await edit(900,0,'x','')).error,'tab');
 assert.equal((await edit(1,1,'가'.repeat(2001),'입학식')).error,'size');
 // 화면에서 본 뒤 원본이 바뀌었으면 쓰지 않고 지금 모습을 돌려준다.
 const stale=await edit(1,1,'개학식','시업식');
 assert.equal(stale.changed,true);assert.equal(stale.view.cells[1][1][0],'입학식');
 assert.equal(writes().length,0);
 const saved=await edit(1,1,'개학식','입학식');
 assert.equal(saved.view.cells[1][1][0],'개학식');
 assert.deepEqual(writes()[0].body,{valueInputOption:'USER_ENTERED',data:[{dataFilter:{gridRange:{sheetId:0,startRowIndex:1,endRowIndex:2,startColumnIndex:1,endColumnIndex:2}},majorDimension:'ROWS',values:[['개학식']]}]});
 // 수식처럼 보이는 글자는 실행되지 않게 글자 그대로 넣고, 숫자는 숫자로 넣는다.
 await edit(1,1,'=IMPORTRANGE("x","A1")','개학식');
 assert.equal(writes()[1].body.valueInputOption,'RAW');
 await edit(4,0,'-3','');
 assert.equal(writes()[2].body.valueInputOption,'USER_ENTERED');
 // 날짜처럼 보이는 값과 다른 칸은 화면에서 본 값(46083)으로 대조한다.
 assert.equal((await edit(1,0,'3. 3.','3. 2.')).changed,true);
 assert.equal((await edit(1,0,'3. 3.','46083')).view.cells[1][0][0],'3. 3.');
 file.capabilities.canEdit=false;
 assert.equal((await edit(1,1,'x','y')).error,'readOnly');
 assert.equal((await run('view',{id,tab:0})).view.editable,false);
});
test('지정 문서에 새 탭을 만들 때 같은 이름·쓸 수 없는 글자·읽기 전용은 만들지 않는다',async()=>{
 const tabs=[{properties:{sheetId:0,title:"탭'1",sheetType:'GRID'}}],{run,calls,file}=assigned({tabs,grid:[gridTab()]});
 await run('connect',{managerMode:true});
 const add=(name,confirmed=true)=>run('addTab',{id,name,confirmed});
 assert.equal((await add('4월',false)).error,'confirm');
 assert.equal((await add("탭'1")).error,'exists');
 assert.equal((await add('가/나')).error,'name');
 assert.equal((await add('   ')).error,'name');
 assert.equal(calls.filter(c=>c.path.endsWith(':batchUpdate')).length,0);
 const made=await add(' 4월 ');
 assert.equal(made.tab,77);assert.deepEqual(made.book.tabs.at(-1),{tab:77,name:'4월'});
 assert.equal((await add('4월')).error,'exists');
 file.capabilities.canEdit=false;
 assert.equal((await add('5월')).error,'readOnly');
 assert.equal((await run('addTab',{id:'notAssigned123',name:'5월',confirmed:true})).error,'permission');
});
test('다른 학교 파일·임의 링크·미확인·철회·다른 계정·설문·휴지통에 파일 연결 불가',async()=>{
 const a=assigned();await a.run('connect',{managerMode:true});
 assert.equal((await a.run('pickSheet',{id,managerMode:true})).error,'confirm');
 for(const op of ['linkedTabs','pickSheet']){
  assert.equal((await a.run(op,{...choose,id:'notAssigned123',registered:true})).error,'permission');
  assert.equal((await mock().run(op,{...choose,registered:true})).error,'permission');
 }
 assert.equal(a.calls.length,0);
 for(const [opts,code] of [[{about:'other@school.example'},'account'],[{file:{trashed:true}},'permission'],
  [{file:{appProperties:{wdKind:'survey'}}},'permission'],[{file:{driveId:'otherDrive',parents:[]}},'folder'],
  [{pickFile:async()=>{throw Error('private')}} ,'picker']]){
  const m=assigned(opts);await m.run('connect',{managerMode:true});
  assert.deepEqual(await m.run('pickSheet',choose),{error:code});
  assert.ok(!m.calls.some(c=>c.path.includes('/spreadsheets/')));
 }
 const t={role:'admin',dispatch:async()=>({links:[{id}]})};
 const r=assigned({user:{role:'admin',email:emails[2],team:t},
  pickFile:async()=>{t.dispatch=async()=>({links:[]});return {key:'temporary',account:'drive@school.example'}}});
 await r.run('connect',{managerMode:true});
 assert.deepEqual(await r.run('pickSheet',choose),{error:'permission'});
 assert.equal(r.calls.length,0);
});
test('지정 문서의 접근 거절만 선택을 제안하고 자동으로 브라우저를 열지 않는다',async()=>{
 let opens=0;
 const m=assigned({missing:true,pickFile:()=>{opens++}});
 await m.run('connect',{managerMode:true});
 assert.deepEqual(await m.run('linkedTabs',{id}),{error:'pickerRequired'});
 assert.equal(opens,0);
});

test('원본 창은 서버가 지정한 문서의 보이는 탭만 한 번 열며 계정과 주소를 화면에서 받지 않는다',async()=>{
 let count=0,html='',url;
 const openExternal=async u=>{
  count++;url=new URL(u);
  assert.equal(url.hostname,'127.0.0.1');
  assert.ok(!u.includes(id)&&!u.includes('@'));
  assert.equal((await fetch(url.origin+'/wrong')).status,404);
  const page=await fetch(u);
  assert.equal(page.headers.get('cache-control'),'no-store');
  assert.equal(page.headers.get('referrer-policy'),'no-referrer');
  assert.match(page.headers.get('content-security-policy'),/default-src 'none'; frame-src https:\/\/docs.google.com;/);
  html=await page.text();
 };
 const m=assigned({openExternal,tabs:[
  {properties:{sheetType:'GRID',sheetId:0,title:'준비 <b>안내</b>'}},
  {properties:{sheetType:'GRID',sheetId:2,title:'숨긴탭',hidden:true}}]});
 const x={id,tab:0,account:'other@school.example',url:'https://example.org',folders:[{tab:0,path:'기획/회의'}]};
 await m.run('connect',{managerMode:true});
 assert.equal((await m.run('original',{...x,id:'otherDocument01'})).error,'permission');
 assert.equal((await m.run('original',{...x,tab:2})).error,'tab');
 assert.equal(count,0);
 assert.deepEqual(await m.run('original',x),{opened:true});
 assert.equal(count,1);
 for(let i=0;i<40&&!html;i++)await new Promise(r=>setTimeout(r,10));
 assert.ok(html.includes('authuser=drive%40school.example'));
 assert.ok(html.includes('/spreadsheets/d/'+id+'/edit?'));
 assert.ok(html.includes('gid=0#gid=0'));
 assert.ok(html.includes('기획 › 회의'));
 assert.doesNotMatch(html,/other@|example[.]org|숨긴탭|<b>|Bearer/);
 assert.ok(m.calls.every(c=>c.method==='GET'&&!c.path.includes('/values/')));
 await assert.rejects(fetch(url));
});
test('원본 창이 열리기 전 로그인 종료 시 로컬 주소를 폐기한다',async()=>{
 const {launchWorkspace}=require('../app/sheet-workspace.cjs');
 let link;
 const ac=new AbortController();
 const value={book:{id,tabs:[{name:'예시',tab:0}]},tab:0,account:emails[1]};
 await assert.rejects(launchWorkspace(value,{signal:ac.signal,active:()=>true,openExternal:u=>{link=u;ac.abort()}}));
 await assert.rejects(fetch(link));
});

test('일반 교사는 본인에게 지정된 문서만 본인 교육용 계정으로 열고, 지정 철회 시 새로고침도 중단',async()=>{
 let granted=true,url,html;
 const teacher=emails[0];
 const m=assigned({user:{email:teacher,role:'teacher',team:{role:'teacher',dispatch:async()=>({links:granted?[{id,tab:0}]:[]})}},
  pickFile:async()=>({account:teacher,key:'temporary'}),about:teacher,refreshFor:60000,
  openExternal:async u=>{url=u;html=await (await fetch(u)).text()}});
 assert.equal((await m.run('pickSheet',choose)).error,'confirm');
 assert.equal((await m.run('pickSheet',{...choose,managerMode:false})).book.id,id);
 assert.equal((await m.run('linkedTabs',{id:'unassigned0001'})).error,'permission');
 assert.deepEqual(await m.run('original',{id,tab:0}),{opened:true});
 for(let i=0;i<40&&!html;i++)await new Promise(r=>setTimeout(r,10));
 assert.ok(html.includes('authuser=a%40school.example')&&!html.includes('drive%40school.example'));
 assert.equal((await fetch(url)).status,200);
 granted=false;
 assert.equal((await fetch(url)).status,403);
 assert.equal((await m.run('linkedTabs',{id})).error,'permission');
 assert.ok(m.calls.every(c=>c.method==='GET'&&!c.path.includes('/values/')));
 await assert.rejects(fetch(url));
});
test('새로고침은 유효한 로그인에서만 잠시 허용하며 로그아웃·만료시 주소를 폐기',async()=>{
 const {launchWorkspace}=require('../app/sheet-workspace.cjs');
 for(const abort of [true,false]){
  let url;
  const ctrl=new AbortController();
  await launchWorkspace({book:{id,tabs:[{name:'예시',tab:0}]},tab:0,account:emails[0]},
   {signal:ctrl.signal,active:()=>true,refreshFor:abort?30000:80,revalidate:async()=>true,
    openExternal:async u=>{url=u;await fetch(u)}});
  if(abort)ctrl.abort();else await new Promise(r=>setTimeout(r,150));
  await assert.rejects(fetch(url));
 }
});

test('주간업무를 직접 요청한 관리자만 지정된 학년도와 월의 표시값을 읽는다',async()=>{
 const file={name:'2026학년도 예시 주간업무계획'};
 const tabs=[{properties:{sheetId:7,title:'내년(1월)',sheetType:'GRID'}}];
 const x={...choose,tab:7,month:1,year:2027};
 const {run,calls}=assigned({file,tabs});
 await run('connect',{managerMode:true});
 for(const change of [{confirmed:false},{id:'notAssigned001'},{year:2026},{tab:8},{month:3},{managerMode:false}]){
  assert.ok((await run('weekly',{...x,...change})).error)
 }
 assert.ok(!calls.some(c=>c.path.includes('batchGetByDataFilter')));
 const got=await run('weekly',x);
 assert.deepEqual(got.rows,[['구분','4'],['교육활동','시작']]);
 const reads=calls.filter(c=>c.path.endsWith('/values:batchGetByDataFilter'));
 assert.equal(reads.length,1);
 assert.deepEqual(reads[0].body,{dataFilters:[{gridRange:{sheetId:7,startRowIndex:0,startColumnIndex:0,endColumnIndex:8}}],majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'});
 // ‘1월’ 탭이 함께 있어도 ‘내년(1월)’을 읽고, ‘1월’을 달라는 요청은 받지 않는다.
 const both=assigned({file,tabs:[{properties:{sheetId:3,title:'1월',sheetType:'GRID'}},...tabs]});
 await both.run('connect',{managerMode:true});
 assert.deepEqual((await both.run('weekly',x)).rows,[['구분','4'],['교육활동','시작']]);
 assert.ok((await both.run('weekly',{...x,tab:3})).error);
 for(const m of [assigned({file:{name:'2026학년도 예산'},tabs}),assigned({file,tabs:[{properties:{...tabs[0].properties,hidden:true}}]}),mock({file,tabs})]){
  await m.run('connect',{managerMode:true});
  assert.ok((await m.run('weekly',x)).error);
  assert.ok(!m.calls.some(c=>c.path.includes('batchGetByDataFilter')));
 }
});

test('관리자가 설정에서 연결한 주간업무 시트는 원래 쓰던 시트도 받고, 이름에 학년도가 없어도 그 달을 읽는다',async()=>{
 const folder='sharedFolder10',manager='drive@school.example';
 const tabs=[{properties:{sheetId:7,title:'내년(1월)',sheetType:'GRID'}}];
 // 서버에서 지정하지 않은 시트: 지정 목록은 비어 있고, 파일은 학교 공유 폴더 안에 있다.
 const team={role:'admin',dispatch:async op=>{assert.equal(op,'sheetLinks');return {links:[]}}};
 const make=file=>{
  const m=mock({folder,manager,tabs,user:{email:emails[2],role:'admin',team},approved:()=>new Set([emails[2]]),file});
  m.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[2]});
  return m;
 };
 const inFolder={name:'주간 계획',driveId:'teamDrive01',ownedByMe:false,parents:[folder]};
 const m=make(inFolder);
 await m.run('connect',{managerMode:true});
 assert.equal((await m.run('weeklyLink',{id,managerMode:true})).error,'confirm');
 assert.deepEqual((await m.run('weeklyLink',choose)).book,{id,name:'주간 계획',tabs:[{tab:7,name:'내년(1월)'}]});
 const x={...choose,tab:7,month:1,year:2027};
 // 설정에서 연결했다는 표시가 없으면 예전 규칙(이름·학년도)대로 거절한다.
 assert.equal((await m.run('weekly',x)).error,'permission');
 assert.ok(!m.calls.some(c=>c.path.includes('batchGetByDataFilter')));
 assert.deepEqual((await m.run('weekly',{...x,chosen:true})).rows,[['구분','4'],['교육활동','시작']]);
 // 탭 이름이 ‘12월’ 하나가 아니어도(‘12월 1주’, ‘2026년 12월 주간업무’) 이름에 그 달이 들어 있으면 고른 탭을 읽는다.
 {
  const named=[['12월 1주',21],['12월 2주',22],['2026년 12월 주간업무',23],['2월',24],['2월 준비',25],['안내',26]].map(([title,sheetId])=>({properties:{sheetId,title,sheetType:'GRID'}}));
  const w=mock({folder,manager,tabs:named,namedTabs:true,user:{email:emails[2],role:'admin',team},approved:()=>new Set([emails[2]]),file:inFolder});
  w.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[2]});
  await w.run('connect',{managerMode:true});
  const dec={...choose,chosen:true,month:12,year:2026};
  for(const tab of [21,22,23])assert.deepEqual((await w.run('weekly',{...dec,tab})).rows,[['구분','4'],['교육활동','시작']],'탭 '+tab);
  // 그 달이 아닌 탭, 달 이름이 없는 탭은 읽지 않는다. ‘12월’은 ‘2월’로 보지 않는다.
  for(const tab of [24,25,26])assert.equal((await w.run('weekly',{...dec,tab})).error,'tab','탭 '+tab);
  // ‘2월’ 탭이 따로 있으면 그것만 읽는다(‘2월 준비’, ‘12월 1주’는 아님).
  const feb={...choose,chosen:true,month:2,year:2027};
  assert.deepEqual((await w.run('weekly',{...feb,tab:24})).rows,[['구분','4'],['교육활동','시작']]);
  for(const tab of [21,25])assert.equal((await w.run('weekly',{...feb,tab})).error,'tab','탭 '+tab);
 }
 // 탭 이름에 다른 해가 적혀 있으면 읽지 않는다. 달 이름이 든 탭이 아홉 개여도 아홉 번째까지 읽는다.
 {
  const named=[['2025년 12월 주간업무',31],['2026년 12월 주간업무',32],['2027년 12월 주간업무',33],...Array.from({length:9},(_,i)=>['12월 자료 '+(i+1),40+i])]
   .map(([title,sheetId])=>({properties:{sheetId,title,sheetType:'GRID'}}));
  const w=mock({folder,manager,tabs:named,namedTabs:true,user:{email:emails[2],role:'admin',team},approved:()=>new Set([emails[2]]),file:inFolder});
  w.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[2]});
  await w.run('connect',{managerMode:true});
  const dec={...choose,chosen:true,month:12,year:2026};
  for(const tab of [31,33])assert.equal((await w.run('weekly',{...dec,tab})).error,'tab','탭 '+tab);
  for(const tab of [32,40,48])assert.deepEqual((await w.run('weekly',{...dec,tab})).rows,[['구분','4'],['교육활동','시작']],'탭 '+tab);
  assert.deepEqual((await w.run('weekly',{...dec,year:2025,tab:31})).rows,[['구분','4'],['교육활동','시작']]);
 }
 // 두 자리 학년도와, 해가 둘 적힌 이름은 그 달에 붙은 해로 가린다.
 {
  const named=[['25학년도 12월',51],['2025년 12월 (2026년 계획)',52],['2025년12월~2026년1월',53],['26학년도 12월',54]].map(([title,sheetId])=>({properties:{sheetId,title,sheetType:'GRID'}}));
  const w=mock({folder,manager,tabs:named,namedTabs:true,user:{email:emails[2],role:'admin',team},approved:()=>new Set([emails[2]]),file:inFolder});
  w.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[2]});
  await w.run('connect',{managerMode:true});
  const dec={...choose,chosen:true,month:12,year:2026};
  for(const tab of [51,52,53])assert.equal((await w.run('weekly',{...dec,tab})).error,'tab','탭 '+tab);
  assert.deepEqual((await w.run('weekly',{...dec,tab:54})).rows,[['구분','4'],['교육활동','시작']]);
  assert.deepEqual((await w.run('weekly',{...dec,month:1,tab:53})).rows,[['구분','4'],['교육활동','시작']]);
 }
 // 달에 붙은 해가 뒤에 적힌 학년도보다 먼저다(‘2025년 12월(2026학년도 준비)’는 2025년 12월이다).
 {
  const named=[['2025년 12월(2026학년도 준비)',61]].map(([title,sheetId])=>({properties:{sheetId,title,sheetType:'GRID'}}));
  const w=mock({folder,manager,tabs:named,namedTabs:true,user:{email:emails[2],role:'admin',team},approved:()=>new Set([emails[2]]),file:inFolder});
  w.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[2]});
  await w.run('connect',{managerMode:true});
  assert.equal((await w.run('weekly',{...choose,chosen:true,month:12,year:2026,tab:61})).error,'tab');
  assert.deepEqual((await w.run('weekly',{...choose,chosen:true,month:12,year:2025,tab:61})).rows,[['구분','4'],['교육활동','시작']]);
 }
 // 이름에 학년도가 적혀 있으면 그 학년도의 달만 읽는다.
 const dated=make({...inFolder,name:'2025학년도 주간 계획'});
 await dated.run('connect',{managerMode:true});
 assert.equal((await dated.run('weekly',{...x,chosen:true})).error,'permission');
 // 원래 쓰던 시트처럼 학교 공유 폴더 밖에 있어도, 앱이 읽을 수 있게 골라 준 구글 시트면 연결한다.
 for(const file of [{name:'주간 계획'},{...inFolder,parents:['otherFolder001']}]){
  const out=make(file);
  await out.run('connect',{managerMode:true});
  assert.deepEqual((await out.run('weeklyLink',choose)).book,{id,name:'주간 계획',tabs:[{tab:7,name:'내년(1월)'}],externalOnly:true});
  assert.deepEqual((await out.run('weekly',{...x,chosen:true})).rows,[['구분','4'],['교육활동','시작']]);
 }
 // 설문 응답 시트, 지운 시트, 구글 시트가 아닌 파일은 연결하지 않는다.
 for(const file of [{...inFolder,appProperties:{wdKind:'survey'}},{name:'주간 계획',trashed:true},{name:'주간 계획',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}]){
  const out=make(file);
  await out.run('connect',{managerMode:true});
  assert.equal((await out.run('weeklyLink',choose)).error,'weeklyKind');
  assert.equal((await out.run('weekly',{...x,chosen:true})).error,'weeklyKind');
  assert.ok(!out.calls.some(c=>c.path.includes('batchGetByDataFilter')));
 }
 // 구글이 아직 보여 주지 않는 시트는 ‘골라 주세요’로 답하고, 구글 화면에서 그 시트를 고른 뒤에 연결한다.
 let opened=0;
 const o={folder,manager,tabs,missing:true,about:manager,user:{email:emails[2],role:'admin',team},approved:()=>new Set([emails[2]]),file:{name:'주간 계획'}};
 o.pickFile=async(_,signal,selected,dir)=>{assert.equal(selected,id);assert.equal(dir,false);opened++;o.missing=false;return {account:manager,key:'temporary'}};
 const hidden=mock(o);
 await hidden.run('connect',{managerMode:true});
 assert.equal((await hidden.run('weeklyLink',choose)).error,'weeklyPick');
 assert.equal((await hidden.run('weekly',{...x,chosen:true})).error,'weeklyPick');
 assert.equal((await hidden.run('weeklyPick',{id,managerMode:true})).error,'confirm');
 assert.equal(opened,0);
 assert.deepEqual((await hidden.run('weeklyPick',choose)).book,{id,name:'주간 계획',tabs:[{tab:7,name:'내년(1월)'}],externalOnly:true});
 assert.equal(opened,1);
 assert.deepEqual((await hidden.run('weeklyLink',choose)).book.id,id);
 // 다른 계정으로 골랐으면 연결하지 않는다.
 const p={...o,missing:true,pickFile:async()=>({account:'other@school.example',key:'temporary'})};
 const wrong=mock(p);
 await wrong.run('connect',{managerMode:true});
 assert.equal((await wrong.run('weeklyPick',choose)).error,'account');
 // 골랐는데도 보이지 않으면 같은 안내를 되풀이하지 않는다.
 const q={...o,missing:true,pickFile:async()=>({account:manager,key:'temporary'})};
 const still=mock(q);
 await still.run('connect',{managerMode:true});
 assert.equal((await still.run('weeklyPick',choose)).error,'picker');
 // 교사 계정은 연결하지 못한다.
 const teacher=mock({folder,manager,tabs,file:inFolder});
 assert.ok((await teacher.run('weeklyLink',choose)).error);
 assert.ok((await teacher.run('weeklyPick',choose)).error);
});
test('인터넷이 잠깐 안 되어 연결을 확인하지 못한 것과 연결이 해제된 것을 나눈다',async()=>{
 // 앞의 것은 보관한 연결이 그대로다. 화면이 ‘연결 안 됨’으로 굳히지 않고 다시 확인하도록 waiting으로 알린다.
 const {messages}=require('../app/school-login.cjs');
 let mode;
 const login={readConfig:()=>cfg,fileToken:async()=>{
  if(mode==='network')throw Error(messages.network);
  if(mode==='keys')throw Error(messages.keys);
  if(mode==='grant')throw Error(messages.grant);
  if(mode==='none')return null;
  return {key:'test',until:Date.now()+60000};
 }};
 const run=schoolSheets({login,user,signal:new AbortController().signal,active:()=>true,send:()=>assert.fail('파일 요청 금지')});
 const state=async m=>{mode=m;const s=await run('status',{});return [s.connected,s.waiting]};
 assert.deepEqual(await state('network'),[false,true]);
 assert.deepEqual(await state('keys'),[false,true]);
 // 연결을 확인하지 못한 채 파일을 쓰려 하면 ‘다시 연결’이 아니라 ‘잠시 뒤 다시’로 답한다.
 mode='network';assert.equal((await run('list',{})).error,'network');
 assert.deepEqual(await state('grant'),[false,false]);
 mode='grant';assert.equal((await run('list',{})).error,'connect');
 assert.deepEqual(await state('none'),[false,false]);
 // 인터넷이 돌아오면 다시 물었을 때 바로 연결된다.
 assert.deepEqual(await state('network'),[false,true]);
 assert.deepEqual(await state('ok'),[true,false]);
});
test('구글이 잠깐 거절한 것(만료된 사용권, 요청 몰림, 학교 망 차단 화면)과 연결이 풀린 것을 나눈다',async()=>{
 const folder='sharedFolder10',setting={...cfg,sharedFolder:folder};
 const J=(b,status=200,type='application/json')=>new Response(typeof b==='string'?b:JSON.stringify(b),{status,headers:{'content-type':type}});
 const good=url=>{const p=new URL(url).pathname;
  if(p.endsWith('/permissions'))return J({permissions:[{type:'user',role:'owner',emailAddress:emails[0]}]});
  return p.endsWith('/'+folder)?J({id:folder,mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}}):J({files:[]})};
 const ask=async(bad,times=1)=>{
  let sent=0,issued=0;
  const run=schoolSheets({login:{readConfig:()=>setting,fileToken:async()=>({key:'k'+(++issued),until:Date.now()+1e6})},user,
   signal:new AbortController().signal,active:()=>true,send:async url=>sent++<times?bad():good(url)});
  return [(await run('folderFiles',{folder})).error,issued]
 };
 const denied=reason=>()=>J({error:{code:403,errors:[{reason}]}},403);
 assert.deepEqual(await ask(()=>J({},401)),[undefined,2]);
 assert.deepEqual(await ask(()=>J({},401),99),['connect',2]);
 // 401을 단 HTML은 구글이 아니라 학교 망의 차단 화면이다.
 assert.deepEqual(await ask(()=>J('<html>차단</html>',401,'text/html'),99),['network',2]);
 assert.deepEqual(await ask(denied('userRateLimitExceeded')),['network',1]);
 assert.deepEqual(await ask(()=>J('<html>차단</html>',403,'text/html')),['network',1]);
 // 진짜 권한 문제는 전과 같다.
 assert.deepEqual(await ask(denied('insufficientFilePermissions'),99),['pickFolder',1]);
});
test('학교 망이 구글 대신 엉뚱한 답을 주어도 보관한 드라이브 연결을 풀린 것으로 보지 않는다',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const {messages}=require('../app/school-login.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drive-hold-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const configFile=path.join(dir,'school-login.json');fs.writeFileSync(configFile,JSON.stringify(setup));
 let answer=null;
 const login=createLogin({configFile,userData:dir,storage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},
  openExternal:async url=>{const q=new URL(url).searchParams;await fetch(q.get('redirect_uri')+'?state='+q.get('state')+'&code=test')},
  request:async()=>{if(answer)throw Error(messages[answer]);return {id_token:'test',access_token:'test',expires_in:3600,refresh_token:'fixture',scope:'openid email https://www.googleapis.com/auth/drive.file'}},
  validate:async()=>({hd:cfg.domain,email:emails[0],email_verified:true,sub:'sub0',exp:Math.floor(Date.now()/1000)+3600})});
 const signal=new AbortController().signal,u=await login.signIn(false,signal);
 await login.fileToken(u,true,signal);
 const status=()=>schoolSheets({login,user:u,signal,active:()=>true,send:()=>assert.fail('파일 요청 금지')})('status').then(r=>[r.connected,r.waiting]);
 assert.deepEqual(await status(),[true,false]);
 answer='exchange';assert.deepEqual(await status(),[false,true]);
 answer='grant';assert.deepEqual(await status(),[false,false]);
 answer=null;assert.deepEqual(await status(),[true,false]);
});

test('주간업무 탭 이름에 작은따옴표나 느낌표가 있어도 읽는다',async()=>{
 const folder='sharedFolder10',manager='drive@school.example';
 const team={role:'admin',dispatch:async()=>({links:[]})};
 for(const title of ["'26년 5월",'5월!',"5월 '행사'!"]){
  const m=mock({folder,manager,namedTabs:true,tabs:[{properties:{sheetId:7,title,sheetType:'GRID'}}],user:{email:emails[2],role:'admin',team},approved:()=>new Set([emails[2]]),
   file:{name:'2026학년도 주간업무계획',driveId:'teamDrive01',ownedByMe:false,parents:[folder]}});
  m.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[2]});
  await m.run('connect',{managerMode:true});
  const got=await m.run('weekly',{...choose,tab:7,month:5,year:2026,chosen:true});
  assert.equal(got.error,undefined,title);assert.deepEqual(got.rows,[['구분','4'],['교육활동','시작']]);
 }
});

test('연결된 주간업무 원본에는 승인된 내 일정만 해당 날짜에 한 번 추가한다',async()=>{
 const folder='sharedFolder10',manager='drive@school.example',eventId=randomUUID();
 const tabs=[{properties:{sheetId:7,title:'12월',sheetType:'GRID'}}];
 const event={event_date:'2026-12-29',title:'협의회',owner:'가온',place:'서관',section:'업무',revision:1};
 const team={role:'admin',dispatch:async()=>({links:[{id}]}),publishedWeek:async key=>key===eventId?event:null};
 const rows=[['구분','28(월)','29(화)'],['교육활동','','기존'],['출장','','']];
 const grid=[{...tabs[0],data:[{rowData:rows.map(row=>({values:row.map(t=>({formattedValue:t,userEnteredValue:{stringValue:t}}))}))}]}];
 const o=mock({folder,manager,tabs,grid,weekGrid:rows,namedTabs:true,user:{email:emails[2],role:'admin',team},approved:()=>new Set([emails[2]]),
   file:{name:'2026학년도 주간업무계획',driveId:'teamDrive01',ownedByMe:false,parents:[folder]}});
 o.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[2]});
 await o.run('connect',{managerMode:true});
 const x={...choose,month:12,year:2026,tab:7,eventId,revision:1};
 const send=more=>o.run('weeklyAppend',{...x,...more});
 const writes=()=>o.calls.filter(c=>c.path.endsWith('batchUpdateByDataFilter'));
 for(const change of [{confirmed:false},{eventId:randomUUID()},{revision:2},{month:1},{year:2025}])assert.ok((await send(change)).error);
 const cell=grid[0].data[0].rowData[1].values[2];
 cell.userEnteredValue={formulaValue:'=B2'};assert.equal((await send()).error,'formula');
 cell.userEnteredValue={stringValue:'다른 글'};assert.equal((await send()).error,'changed');
 cell.userEnteredValue={stringValue:'기존'};assert.equal(writes().length,0);
 assert.deepEqual(await send({title:'다른 내용'}),{saved:true});
 assert.equal(grid[0].data[0].rowData[1].values[2].formattedValue,'기존\n협의회 / 서관 / 가온');
 assert.equal((await send()).already,true);
 assert.equal(writes().length,1);
 assert.equal(writes()[0].body.valueInputOption,'RAW');
 const teacher=mock({folder,manager,tabs,grid,weekGrid:rows,namedTabs:true,
    user:{team:{...team,role:'teacher'}},approved:()=>new Set([emails[0]]),file:o.file});
 teacher.permissions.push({type:'user',role:'organizer',emailAddress:manager},{type:'user',role:'writer',emailAddress:emails[0]});
 event.section='출장';
 assert.deepEqual(await teacher.run('weeklyAppend',{...x,managerMode:false}),{saved:true});
 assert.equal(grid[0].data[0].rowData[2].values[2].formattedValue,'협의회 / 서관 / 가온');
 assert.ok((await teacher.run('weeklyAppend',{...x,id:'notAssigned001',chosen:true})).error);
});
