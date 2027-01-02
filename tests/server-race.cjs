'use strict';
// 두 접속이 정말 겹칠 때 학교 서버가 처리하는 차례를 진짜 Postgres에서 본다(WD-113 3·4번). 가상 학교와 가상 자료만 쓴다.
// 메모리 DB(school-access.cjs)는 접속이 하나라 잠금을 기다리는 순간을 만들 수 없다.
// 쓰기: node tests/server-race.cjs [Postgres의 bin 폴더]. 폴더를 주지 않으면 환경 변수 PGBIN을 본다(Windows 검사 서버에는 들어 있다).
const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),net=require('node:net'),path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const bin=process.argv[2]||process.env.PGBIN,exe=n=>path.join(bin,process.platform==='win32'?n+'.exe':n);
if(!bin||!fs.existsSync(exe('initdb'))){console.error('Postgres가 없어 실행하지 못했습니다(통과가 아닙니다).');process.exit(2)}
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)));
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
// 검사에 필요한 만큼만 하는 접속(단순 질의). 값은 모두 글자로 받는다.
async function connect(port,name){
 const sock=net.connect(port,'127.0.0.1');let buf=Buffer.alloc(0),now=null,cols=[],rows=[],fail=null;const queue=[];
 const pack=(tag,body)=>{const n=Buffer.alloc(4);n.writeInt32BE(body.length+4);return Buffer.concat([Buffer.from(tag),n,body])};
 const next=()=>{if(!now&&queue.length){now=queue.shift();cols=[];rows=[];fail=null;sock.write(pack('Q',Buffer.from(now.sql+'\0')))}};
 const ready=new Promise((ok,no)=>{now={ok,no}});
 sock.on('error',e=>now?.no(e));
 sock.on('data',d=>{
  buf=Buffer.concat([buf,d]);
  while(buf.length>=5&&buf.length>=buf.readInt32BE(1)+1){
   const tag=String.fromCharCode(buf[0]),body=buf.subarray(5,buf.readInt32BE(1)+1);buf=buf.subarray(buf.readInt32BE(1)+1);
   if(tag==='T'){cols=[];for(let i=2,n=body.readInt16BE(0);n--;){const z=body.indexOf(0,i);cols.push(body.toString('utf8',i,z));i=z+19}}
   if(tag==='D'){const row={};for(let i=2,c=0;c<cols.length;c++){const n=body.readInt32BE(i);i+=4;row[cols[c]]=n<0?null:body.toString('utf8',i,i+=n)}rows.push(row)}
   if(tag==='E'){const f={};for(const x of body.toString('utf8').split('\0'))if(x)f[x[0]]=x.slice(1);fail=Object.assign(Error(f.M),{code:f.C})}
   if(tag==='Z'){const q=now;now=null;fail?q.no(fail):q.ok(rows);next()}
  }
 });
 const start=Buffer.from('user\0postgres\0database\0postgres\0application_name\0'+name+'\0client_encoding\0UTF8\0\0'),head=Buffer.alloc(8);
 head.writeInt32BE(start.length+8);head.writeInt32BE(196608,4);sock.write(Buffer.concat([head,start]));
 await ready;
 return {q:sql=>new Promise((ok,no)=>{queue.push({sql,ok,no});next()}),end:()=>sock.end(pack('X',Buffer.alloc(0)))}
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wd-race-')),data=path.join(dir,'data'),say=m=>console.log('PASS · '+m);
const sh=(n,args)=>{const r=spawnSync(exe(n),args,{env,stdio:'ignore',timeout:60000});if(r.status!==0)throw Error(n+' '+(r.error?.message||r.status))};
async function main(){
 sh('initdb',['-D',data,'-U','postgres','-A','trust','-E','UTF8','--locale=C']);
 const port=await new Promise(r=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})});
 fs.appendFileSync(path.join(data,'postgresql.conf'),`\nlisten_addresses='127.0.0.1'\nport=${port}\nunix_socket_directories=''\nfsync=off\n`);
 sh('pg_ctl',['-D',data,'-l',path.join(dir,'log'),'-w','start']);
 const all=[],open=async n=>{const c=await connect(port,n);all.push(c);return c};
 try{
  const root=await open('root');
  await root.q(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create table auth.identities(user_id uuid,provider text);
   create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('test.claims',true),'')::jsonb$$;
   create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;grant usage on schema auth to authenticated,anon;`);
  const folder='supabase/migrations/',files=fs.readdirSync(path.join(__dirname,'..',folder)).sort(),last=files.at(-1);
  assert.match(last,/take_back/);for(const f of files.slice(0,-1))await root.q(read(folder+f));
  const sid=randomUUID(),[boss,one,two]=[0,0,0].map(()=>randomUUID());
  for(const id of [boss,one,two])await root.q(`insert into auth.users values('${id}','${id}@school.example',now());insert into public.wd_members(user_id,school_id) values('${id}','${sid}')`);
  const as=async(id,n)=>{const c=await open(n);await c.q(`set role authenticated;select set_config('test.claims','${JSON.stringify({sub:id,app_metadata:{provider:'google'}})}',false);select set_config('request.headers','{"x-wd-progress":"1"}',false)`);return c};
  const desk=await as(boss,'desk'),lap=await as(boss,'lap'),mate=await as(one,'mate');
  const ask=async(...to)=>{const id=randomUUID();await desk.q(`select wd_new_request('${id}','${sid}','check','가상 제출',current_date,array['${to.join("','")}']::uuid[])`);return id};
  const answers=async id=>(await root.q(`select answer from public.wd_answers where request_id='${id}' order by respondent_id`)).map(x=>x.answer),left=async id=>(await root.q(`select title from public.wd_requests where id='${id}'`)).length;
  const done=id=>mate.q(`update wd_answers set answer='done' where request_id='${id}' and revision=1 returning revision`),back=(pc,id)=>pc.q(`select wd_take_back('${id}',1) as r`).then(r=>r[0].r);
  const add=(pc,id,who)=>pc.q(`insert into wd_answers(request_id,school_id,kind,respondent_id) values('${id}','${sid}','check','${who}')`);
  // 상대의 잠금을 정말 기다리고 있는지 서버에 묻는다. 기다리지 않았다면 겹친 것이 아니다.
  const waits=async n=>{for(let i=0;i<100;i++){if((await root.q(`select 1 from pg_stat_activity where application_name='${n}' and wait_event_type='Lock'`)).length)return;await sleep(30)}throw Error(n+'이(가) 기다리지 않음')};

  // 지금까지의 서버: 완료를 저장하는 동안 지우면, 기다렸다가 그 완료까지 지운다.
  const old=await ask(one);await mate.q('begin');assert.equal((await done(old)).length,1);
  const wipe=desk.q(`delete from wd_requests where id='${old}' and revision=1 returning id`);await waits('desk');await mate.q('commit');
  assert.equal((await wipe).length,1);assert.deepEqual(await answers(old),[]);console.log('확인 · 규칙이 없는 서버에서는 겹친 완료가 사라진다(WD-113 3번 재현)');
  const cancel=(pc,id)=>pc.q(`update wd_requests set title='[취소] 가상 제출' where id='${id}' and revision=1 returning revision`);
  // 지금까지의 서버: 취소를 저장하는 동안 사람을 더하면 기다리지 않고 들어가, 취소된 요청에 새 사람이 붙는다.
  const gone=await ask(one);await desk.q('begin');await cancel(desk,gone);const put=add(lap,gone,two);await sleep(200);await desk.q('commit');await put;
  assert.equal((await answers(gone)).length,2);console.log('확인 · 규칙이 없는 서버에서는 취소된 요청에 새 사람이 붙는다(WD-114 3번 재현)');
  // 두 번 실행해도 된다(WD-114 7번).
  for(let i=0;i<2;i++)await root.q(read(folder+last));

  // 완료가 먼저 잠갔다: 거두기는 기다렸다가 답을 보고 남긴다.
  const a=await ask(one,two);await mate.q('begin');assert.equal((await done(a)).length,1);
  const b1=back(desk,a);await waits('desk');await mate.q('commit');assert.equal(await b1,'answered');assert.deepEqual((await answers(a)).sort(),['done',null].sort());
  // 완료를 저장하려다 그만두었으면(되돌림) 거둔다.
  const r=await ask(one);await mate.q('begin');await done(r);const b2=back(desk,r);await waits('desk');await mate.q('rollback');assert.equal(await b2,'gone');assert.equal(await left(r),0);
  // 옛 판 앱이 바로 지우려 해도 서버가 막는다.
  const o=await ask(one);await mate.q('begin');await done(o);const b3=desk.q(`delete from wd_requests where id='${o}' and revision=1 returning id`);b3.catch(()=>{});await waits('desk');await mate.q('commit');
  await assert.rejects(b3,e=>e.code==='WD001');assert.deepEqual(await answers(o),['done']);
  // 거두기가 먼저 잠갔다: 완료는 기다렸다가 0줄이 된다. 저장됐다고 답하지 않는다.
  const g=await ask(one);await desk.q('begin');assert.equal(await back(desk,g),'gone');const late=done(g);await waits('mate');await desk.q('commit');assert.equal((await late).length,0);
  say('완료와 거두기가 겹치면 먼저 잠근 쪽이 이기고, 저장된 완료는 지워지지 않음');

  // 두 PC에서 같은 사람을 같은 순간에: 둘째는 첫째를 기다렸다가 기본 키에서 막힌다. 다른 사람이면 둘 다 들어간다.
  const p=await ask(one);await desk.q('begin');await add(desk,p,two);const dup=add(lap,p,two);dup.catch(()=>{});await waits('lap');await desk.q('commit');
  await assert.rejects(dup,e=>e.code==='23505');assert.equal((await answers(p)).length,2);
  const d=await ask(one);await Promise.all([add(desk,d,boss),add(lap,d,two)]);assert.equal((await answers(d)).length,3);
  // 더하기와 거두기가 겹치면: 더하기가 먼저면 함께 거두고, 거두기가 먼저면 더하지 못한다. 주인 없는 답은 남지 않는다.
  const x=await ask(one);await lap.q('begin');await add(lap,x,two);const b4=back(desk,x);await waits('desk');await lap.q('commit');assert.equal(await b4,'gone');assert.deepEqual(await answers(x),[]);
  const y=await ask(one);await desk.q('begin');await back(desk,y);const no=add(lap,y,two);no.catch(()=>{});await waits('lap');await desk.q('commit');await assert.rejects(no,e=>e.code==='23503');assert.deepEqual(await answers(y),[]);
  say('두 PC에서 같은 사람을 같은 순간에 더해도 한 번만 들어감');

  // 취소가 먼저 잠갔다: 더하기는 기다렸다가 거절된다. 취소를 그만두었으면(되돌림) 더한다.
  const c1=await ask(one);await desk.q('begin');await cancel(desk,c1);const n1=add(lap,c1,two);n1.catch(()=>{});await waits('lap');await desk.q('commit');
  await assert.rejects(n1,e=>e.code==='WD002');assert.equal((await answers(c1)).length,1);
  const c2=await ask(one);await desk.q('begin');await cancel(desk,c2);const n2=add(lap,c2,two);await waits('lap');await desk.q('rollback');await n2;assert.equal((await answers(c2)).length,2);
  // 더하기가 먼저 잠갔다: 취소가 기다렸다가 모두에게 취소로 보인다.
  const c3=await ask(one);await lap.q('begin');await add(lap,c3,two);const n3=cancel(desk,c3);await waits('desk');await lap.q('commit');assert.equal((await n3).length,1);assert.equal((await answers(c3)).length,2);
  let put1=0,shut=0;
  for(let i=0;i<300;i++){
   const id=await ask(one),w=cancel(desk,id),until=performance.now()+i%20/10;
   if(i%2)while(performance.now()<until);
   const how=await add(lap,id,two).then(()=>'ok',e=>e.code);await w;assert.ok(['ok','WD002'].includes(how),how);
   assert.equal((await answers(id)).length,how==='ok'?2:1);if(how==='ok')put1++;else shut++
  }
  assert.ok(shut,'취소가 먼저인 때를 겪어야 한다 '+put1+'/'+shut);
  say('취소와 더하기가 겹쳐도 취소한 요청에는 새 사람이 붙지 않음(함께 보낸 300번: 더하기 먼저 '+put1+', 취소 먼저 '+shut+')');

  // 차례를 정하지 않고 함께 보낸다. 어느 쪽이 이기든 ‘저장됐다’는 답을 받은 완료는 남아 있어야 한다.
  let won=0,lost=0;
  for(let i=0;i<300;i++){
   // 완료는 권한을 살피느라 조금 늦게 잠근다. 거두기를 0~1.9밀리초 늦게 보내 양쪽이 번갈아 이기게 한다.
   const id=await ask(one),w=done(id),until=performance.now()+i%20/10;while(performance.now()<until);
   const [saved,how]=await Promise.all([w,back(desk,id)]);
   if(saved.length){won++;assert.equal(how,'answered');assert.deepEqual(await answers(id),['done'])}else{lost++;assert.equal(how,'gone');assert.equal(await left(id),0)}
  }
  assert.ok(won&&lost,'양쪽이 모두 이겨 보아야 겹친 것이다 '+won+'/'+lost);
  say('차례 없이 함께 보낸 300번: 완료가 먼저 '+won+'번(모두 남음), 거두기가 먼저 '+lost+'번(완료는 저장됐다고 하지 않음)');
 }finally{for(const c of all)c.end();try{sh('pg_ctl',['-D',data,'-m','immediate','-w','stop'])}catch{}}
}
main().catch(e=>{console.error(e.code||'',e.stack);process.exitCode=1}).finally(()=>{try{fs.rmSync(dir,{recursive:true,force:true})}catch{}});
