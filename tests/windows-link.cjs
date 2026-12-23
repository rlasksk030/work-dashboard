'use strict';
// GitHub의 일회용 Windows에서만 이전 공개 정식판 → 최신 정식판을 설치한다.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
process.on('uncaughtException',e=>{console.error('Windows link error',e.name,e.code||'',e.stack?.split('\n')[1]);process.exit(1)});
const {inspect}=require('../wizard/installed.cjs');
const {ensure,compare}=require('../wizard/release.cjs');
const {profile}=require('../wizard/school-setup.cjs');
const {createLogin}=require('../app/school-login.cjs');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY,'rlasksk030/work-dashboard');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.platform,'win32');
const {app,safeStorage}=require('electron');
const home=path.join(app.getPath('appData'),'업무 대시보드');
fs.mkdirSync(home,{recursive:true});app.setPath('userData',home);
const globalFile=path.join(process.env.ProgramData,'WorkDashboard','school-login.json');
const device=profile({home,globalFile,storage:safeStorage});
const doc={name:'연습 학교',schoolId:'fixture',domain:'school.example',clientId:'school.apps.googleusercontent.com',members:[{role:'admin',email:'first@school.example'}]};
function current(){
 const dir=path.join(process.env.LOCALAPPDATA,'Programs');
 for(const folder of fs.readdirSync(dir)){
  for(const name of ['업무 대시보드.exe','work-dashboard.exe']){
   const file=path.join(dir,folder,name);
   if(fs.existsSync(file)){
    const target=inspect(file);
    assert.ok(target.compatible);
    return target;
   }
  }
 }
}
async function test(){
 const stage=process.argv[2];
 assert.ok(['prepare','update'].includes(stage));
 console.log('Windows link stage',stage);
 if(stage==='prepare'){
  assert.equal(current().v,'0.1.47');
  assert.equal(device.state(),'empty');
  device.install(JSON.stringify(doc),{id:doc.clientId,secret:'test-registration-only'});
  assert.equal(device.registered().id,doc.clientId);
  assert.deepEqual(JSON.parse(device.local().data),doc);
  console.log('PASS 0.1.47 fresh profile');
 }else if(stage==='update'){
  const session=path.join(home,'school-setup.bin'),reg=path.join(home,'desktop-registration.bin');
  const bytes=fs.readFileSync(session),before=fs.readFileSync(reg);
  const gh=process.env.GITHUB_TOKEN;delete process.env.GITHUB_TOKEN;
  const target=await ensure({current,temp:os.tmpdir(),signal:new AbortController().signal,
   confirm:async()=>true,progress(label,pct){if(pct===100)console.log(label)},
   send:(url,opts)=>fetch(url,url==='https://api.github.com/repos/rlasksk030/work-dashboard/releases/latest'&&gh?
    {...opts,headers:{...opts.headers,Authorization:'Bearer '+gh}}:opts)});
  assert.ok(compare(target.v,'0.1.47')>0);
  assert.ok(bytes.equals(fs.readFileSync(session))&&before.equals(fs.readFileSync(reg)));
  console.log('PASS wizard download + SHA256 + update 0.1.47 -> '+target.v+' / protected files unchanged');
 }
 const login=createLogin({configFile:globalFile,userData:home,storage:safeStorage});
 assert.equal(login.readConfig().clientId,doc.clientId);
 assert.equal(device.state(),'existing');
 console.log('PASS protected profile read',stage);
}
app.whenReady().then(test).then(()=>app.exit(0),e=>{console.error(e.message,e.stack?.split('\n')[1]);app.exit(1)});
