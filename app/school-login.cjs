'use strict';
// 모든 OAuth 요청과 토큰은 메인 프로세스에서만 다룹니다.
const http = require('node:http');
const { randomBytes, randomInt, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const random = () => randomBytes(32).toString('base64url');
const hash = str => createHash('sha256').update(str).digest('base64url');
const messages = {
  config: 'S01 · 학교 로그인 설정 파일의 위치와 내용을 담당자에게 확인해 주세요.',
  denied: 'S02 · 학교 조직과 승인 명단에 등록된 교직원 계정으로 로그인해 주세요.',
  personal: 'S03 · 학교 소속을 확인할 수 없어요. 학교에서 발급받은 교육용 계정을 선택해 주세요.',
  approval: 'S04 · 학교 서버의 사용 승인이 필요해요. 담당자에게 교직원 등록을 요청해 주세요.',
  serverAuth: 'S07 · 학교 서버에서 Google 로그인을 확인하지 못했어요. 담당자에게 서버의 Google 로그인 설정 확인을 요청하세요.',
  policy: 'S05 · 학교의 Google 앱 사용 허용 여부를 계정 관리자에게 확인해 주세요.',
  school: 'S06 · 학교 서버 연결과 승인 명단을 담당자에게 확인해 주세요.',
  cancel: '로그인을 취소했어요.',
  timeout: '로그인 시간이 지났어요. 다시 시도해 주세요.',
  browser: 'P01 · 기본 브라우저를 열지 못했어요. 브라우저 설정을 확인해 주세요.',
  network: 'P02 · Google에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
  storage: 'P03 · 이 PC에 로그인 정보를 안전하게 저장할 수 없어요. 담당자에게 문의해 주세요.',
  keys: 'P04 · Google의 서명 확인 정보를 받지 못했어요. 학교 네트워크 연결을 확인해 주세요.',
  clock: 'P05 · 로그인 유효 시간이 맞지 않아요. PC 날짜와 시간을 확인한 뒤 다시 로그인해 주세요.',
  callback: 'G01 · 브라우저에서 로그인 승인이 완료되지 않았어요. Google 안내를 확인해 주세요.',
  desktop: 'G02 · Google 데스크톱 앱 설정이 필요해요. 담당자가 아래에서 설정 파일을 선택해 주세요.',
  client: 'G03 · Google 앱 등록을 확인할 수 없어요. 데스크톱 앱 ID와 등록 상태를 확인해 주세요.',
  grant: 'G04 · 로그인 승인이 만료되었거나 유효하지 않아요. 이 창에서 다시 로그인해 주세요.',
  exchange: 'G05 · Google이 로그인 요청을 완료하지 못했어요. 담당자에게 G05를 알려 주세요.',
  identity: 'G06 · Google 계정 확인 정보가 부족해요. 학교 계정으로 다시 로그인해 주세요.',
  verify: 'G07 · Google이 발급한 로그인 정보를 검증하지 못했어요. 담당자에게 G07을 알려 주세요.',
  refresh: 'G08 · 로그인 유지 권한을 받지 못했어요. 학교 계정으로 다시 로그인해 주세요.',
  registrationRead: 'F01 · 설정 파일을 읽지 못했어요. 다운로드가 끝난 원본 JSON 파일을 선택해 주세요.',
  registrationJson: 'F02 · JSON 형식을 읽지 못했어요. Google에서 받은 원본 파일을 선택해 주세요.',
  registrationRoster: 'F03 · 학교 명단 파일이에요. 다운로드 폴더에서 Google의 client_secret으로 시작하는 파일을 선택해 주세요.',
  registrationType: 'F04 · 앱 종류를 확인해 주세요. Google에서 받은 데스크톱 앱용 JSON만 사용할 수 있어요.',
  registrationId: 'F05 · 학교 설정과 앱 ID가 달라요. 같은 데스크톱 앱에서 받은 파일을 선택해 주세요.',
  registrationMissing: 'F06 · 등록값이 없거나 가려진 파일이에요. 발급할 때 저장한 데스크톱 앱 원본을 선택해 주세요.',
  registrationPreset: 'F07 · 학교 설정 파일에 앱 등록값이 이미 있어요. 담당자에게 확인해 주세요.',
  internal: 'P06 · 앱에서 로그인 처리를 마치지 못했어요. 대시보드를 다시 열어 주세요.'
};
function fail(key) { throw new Error(messages[key]); }
function temporary(e) {
  return e?.message===messages.network || e?.message===messages.keys || e?.message==='offline';
}
// 원문에는 이메일, 로그인 코드 등이 섞일 수 있어 고정된 안내만 화면에 전달한다.
const explain = (e, fallback='internal') => e?.message==='offline' ? messages.school : e?.message==='serverAuth' ? messages.serverAuth :
  e?.message==='denied' ? messages.approval :
  Object.values(messages).includes(e?.message) ? e.message : messages[fallback] || messages.internal;
function googleError(error) {
  switch (error) {
    case 'admin_policy_enforced': case 'org_internal': case 'policy_enforced': return 'policy';
    case 'invalid_client': case 'unauthorized_client': case 'deleted_client':
    case 'disabled_client': case 'redirect_uri_mismatch': return 'client';
    case 'invalid_grant': return 'grant';
    case 'temporarily_unavailable': case 'server_error': return 'network';
  }
}
async function googleResponse(response, cfg) {
  if (response.status >= 500 || response.status === 429) fail('network');
  let body;
  try { body = await response.json(); } catch { fail('exchange'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('exchange');
  if (!response.ok || body.error) {
    // ID 오류만으로 추가 설정이 필요하다고 추정하지 않는다.
    if (!cfg.clientSecret && ['invalid_request','invalid_client'].includes(body.error) &&
        typeof body.error_description === 'string' && /\bclient[_ ]secret (?:is )?(?:missing|required)\b/i.test(body.error_description)) fail('desktop');
    fail(googleError(body.error) || 'exchange');
  }
  return body;
}

function policy(data) {
  if (!data || typeof data.domain !== 'string' || !/^[a-z0-9.-]+\.[a-z]+$/i.test(data.domain)
      || !/^[a-z0-9_-]{1,64}$/i.test(data.schoolId || '') || typeof data.schoolId !== 'string'
      || typeof data.clientId !== 'string' || !/^[\w-]+\.apps\.googleusercontent\.com$/.test(data.clientId)
      || (data.clientSecret !== undefined && typeof data.clientSecret !== 'string')
      || !Array.isArray(data.members) || !data.members.length) fail('config');
  const domain = data.domain.toLowerCase();
  const members = new Map(), masked = [];
  for (const m of data.members) {
    const email = typeof m?.email === 'string' ? m.email.toLowerCase() : '';
    // 명단에서 *로 가려져 온 교사 주소는 설정에 적어만 둡니다(나나 결정 2026-12-23).
    // 실제 주소가 아니라서 로그인·공유 명단에는 넣지 않고, 관리자가 나중에 고쳐 적으면 그때부터 쓰입니다.
    if (email.includes('*')) {
      if (!/^[^\s@]+@[^\s*@]+$/.test(email) || email.split('@')[1] !== domain || m.role !== 'teacher' ||
          m.subject !== undefined || masked.length >= 500) fail('config');
      if (!masked.includes(email)) masked.push(email);
      continue;
    }
    if (!/^[^\s*@]+@[^\s*@]+$/.test(email) || email.split('@')[1] !== domain ||
        !['teacher', 'admin'].includes(m.role) || members.has(email) ||
        (m.subject !== undefined && (typeof m.subject !== 'string' || !m.subject))) fail('config');
    members.set(email, { role: m.role, subject: m.subject });
  }
  const school = hash(JSON.stringify([data.schoolId, domain]));
  const sharedFolder=data.sheets?.sharedFolderId;
  if(sharedFolder!=null && (typeof sharedFolder!=='string'||!/^[A-Za-z0-9_-]{10,180}$/.test(sharedFolder))) fail('config');
  // 학교 공용 계정은 공유 드라이브의 관리 권한만 확인하며 앱 로그인 명단과 분리합니다.
  const manager=data.sheets?.sharedDriveManager;
  if(manager!==undefined && (typeof manager!=='string'||!sharedFolder||data.sheets.enabled!==true||
      !/^[^\s*@]+@[^\s*@]+$/.test(manager)||manager.split('@')[1].toLowerCase()!==domain||
      members.has(manager.toLowerCase()))) fail('config');
  const server=require('./school-team.cjs').serverPolicy(data.server);
  const neis=data.neis?require('./school-extras.cjs').codes(data.neis):null;
  if (!members.size) fail('config');
  return { domain, school, members, masked, server, neis, sheets:data.sheets?.enabled === true, sharedFolder, sharedDriveManager:manager?.toLowerCase(),
    clientId:data.clientId, clientSecret:data.clientSecret };
}

function authorize(cfg, claims) {
  const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : '';
  const member = cfg.members.get(email);
  if (!member || claims.hd !== cfg.domain || claims.email_verified !== true ||
      typeof claims.sub !== 'string' || !claims.sub || (member.subject && claims.sub !== member.subject)) fail('denied');
  const id = hash(JSON.stringify([cfg.school, claims.sub]));
  // partition은 최초 학교 설정을 기준으로 정합니다. 앱 안에서 바꾸는 관리자 권한과 독립적입니다.
  return { email, id, role: member.role, partition: 'persist:school-' + id + '-' + member.role };
}

const fileScope = 'https://www.googleapis.com/auth/drive.file';
function receiveCode(cfg, openExternal, signal, timeout = 180000, files = false, picker = null) {
  // 고를 파일이 하나면 글자, 학교 폴더에서 함께 보는 파일 여럿이면 목록입니다.
  const setupFolder=files==='setup-folder'&&picker?.folder===true;
  const browse=setupFolder&&picker.id===undefined;
  const want=picker&&!browse?[].concat(picker.id):[],many=Array.isArray(picker?.id);
  if(picker&&(!files||(!browse&&!want.length)||want.length>5||want.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{10,180}$/.test(id))||
     typeof picker.account!=='string'||!picker.account.endsWith('@'+cfg.domain)))fail('denied');
  const state = random(), rawNonce = random(), verifier = random();
  const nonce = cfg.server && !files ? createHash('sha256').update(rawNonce).digest('hex') : rawNonce;
  return new Promise((resolve, reject) => {
    let redirect, timer, finished = false;
    const stop = (err, answer) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      server.close();
      server.closeAllConnections();
      if (err) reject(err); else resolve(answer);
    };
    const cancel = () => stop(new Error(messages.cancel));
    const server = http.createServer((req, res) => {
      const headers = { 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store',
        'Referrer-Policy':'no-referrer', 'Content-Security-Policy':"default-src 'none'", Connection:'close' };
      let url;
      try { url = new URL(req.url, redirect); } catch {}
      if (finished || !redirect || !url || req.method !== 'GET' || req.headers.host !== new URL(redirect).host ||
          url.origin + url.pathname !== redirect || url.searchParams.get('state') !== state ||
          url.searchParams.getAll('state').length !== 1) {
        res.writeHead(400, headers).end('유효한 로그인 요청이 아니에요.');
        return;
      }
      const code = url.searchParams.get('code'), error = url.searchParams.get('error');
      const given = url.searchParams.getAll('picked_file_ids');
      // 여럿일 때는 쉼표로 이어 옵니다. 보여 준 것 가운데서 하나 이상 골랐을 때만 받습니다.
      const picked = many ? given.flatMap(x=>x.split(',')) : given;
      const ok = !error && code && url.searchParams.getAll('code').length === 1 &&
        (!picker || (many ? picked.length>0 && picked.every(id=>want.includes(id)) : picked.length===1 && (browse?/^[A-Za-z0-9_-]{10,180}$/.test(picked[0]):picked[0]===picker.id)));
      const reason = error === 'access_denied' ? 'cancel' : googleError(error) || 'callback';
      res.writeHead(200, headers).end(picker?'업무 대시보드 창에서 파일 연결 결과를 확인해 주세요.':'업무 대시보드 창으로 돌아가 로그인 결과를 확인해 주세요.');
      stop(ok ? null : new Error(messages[reason]), { code, redirect, verifier, nonce, rawNonce, ...(setupFolder&&ok?{folder:picked[0]}:{}) });
    });
    // 일부 PC는 OS가 자동 할당한 포트(예: 6668)를 브라우저에서 차단한다.
    // 브라우저를 열기 전에 루프백의 동적 포트를 확보한다. 충돌해도 인증 요청은 한 번만 보낸다.
    let attempts=0;
    function listen(){
      if(finished)return;
      if(signal.aborted)return cancel();
      if(++attempts>10)return stop(new Error(messages.browser));
      server.listen(attempts===1?0:randomInt(49152,65536),'127.0.0.1');
    }
    server.on('error',err=>{
      if(!redirect&&['EADDRINUSE','EACCES'].includes(err.code))return listen();
      stop(new Error(messages.browser));
    });
    server.on('listening',async()=>{
      if(finished||signal.aborted){server.close();return cancel()}
      const port=server.address().port;
      if(!Number.isInteger(port)||port<49152||port>65535)return server.close(listen);
      redirect = 'http://127.0.0.1:' + port + '/callback';
      signal.addEventListener('abort', cancel, {once:true});
      timer = setTimeout(() => stop(new Error(messages.timeout)), timeout);
      const query = new URLSearchParams({ client_id:cfg.clientId, redirect_uri:redirect, response_type:'code',
        scope:files ? 'openid email ' + fileScope : 'openid email', access_type:'offline', prompt:'select_account consent', hd:cfg.domain,
        state, nonce, code_challenge:hash(verifier), code_challenge_method:'S256' });
      if(cfg.loginHint&&!files){
        query.set('login_hint',cfg.loginHint);query.set('prompt','consent');
      }
      // 내 자료 맞추기는 로그인한 본인 계정으로만 받으므로 계정 고르기를 건너뛰고 허용만 묻는다.
      if(cfg.ownHint&&files&&!picker){
        query.set('login_hint',cfg.ownHint);query.set('prompt','consent');
      }
      if(picker){
        // 데스크톱 파일 선택은 로그인과 분리합니다. Google은 이 흐름에서 drive.file만 받습니다.
        query.delete('nonce');
        for(const [k,v] of Object.entries({scope:fileScope,access_type:'online',prompt:'consent',
          trigger_onepick:'true',login_hint:picker.account,...(browse?{}:{file_ids:want.join(',')}),
          // 학교 공유 폴더는 폴더 선택을 켜고 종류 제한을 두지 않습니다.
          ...(many?{allow_multiple:'true'}:picker.folder?{allow_folder_selection:'true'}:{mimetypes:'application/vnd.google-apps.spreadsheet'}),
          include_granted_scopes:'false'}))query.set(k,v);
      }
      try { await openExternal('https://accounts.google.com/o/oauth2/v2/auth?' + query); }
      catch { stop(new Error(messages.browser)); }
    });
    listen();
  });
}

async function exchange(cfg, params, signal) {
  const body = new URLSearchParams({ client_id:cfg.clientId, ...params });
  if (cfg.clientSecret) body.set('client_secret', cfg.clientSecret);
  let response;
  try {
    response = await fetch('https://oauth2.googleapis.com/token', { method:'POST', body, redirect:'error',
      signal:AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
  } catch { fail(signal.aborted ? 'cancel' : 'network'); }
  return googleResponse(response, cfg);
}

let googleKeys;
async function verify(cfg, token, nonce, keySet) {
  if (typeof token !== 'string' || !token) fail('identity');
  const { jwtVerify, createRemoteJWKSet } = await import('jose');
  googleKeys ||= createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
  let payload;
  try {
    ({ payload } = await jwtVerify(token, keySet || googleKeys, {
      algorithms:['RS256'], issuer:['accounts.google.com', 'https://accounts.google.com'],
      audience:cfg.clientId, requiredClaims:['exp','iat','sub','email','email_verified','hd']
    }));
  } catch (error) {
    if (error.code === 'ERR_JWT_EXPIRED' || error.claim === 'nbf') fail('clock');
    if (error.code === 'ERR_JWT_CLAIM_VALIDATION_FAILED' && error.reason === 'missing') {
      fail(error.claim === 'hd' ? 'personal' : 'identity');
    }
    if (error.code === 'ERR_JWKS_TIMEOUT' || error.code === 'ERR_JWKS_INVALID' ||
        error.code === 'ERR_JOSE_GENERIC' || (error instanceof TypeError && error.cause)) fail('keys');
    fail('verify');
  }
  if ((nonce && payload.nonce !== nonce) || (payload.azp && payload.azp !== cfg.clientId)) fail('verify');
  return payload;
}

// 일부 갱신 응답에는 ID 토큰이 없습니다. 이 경우 같은 계정인지 Google에 재확인합니다.
async function refreshIdentity(tokens, signal) {
  if (typeof tokens.access_token !== 'string' || !tokens.access_token ||
      !Number.isInteger(tokens.expires_in) || tokens.expires_in < 90) fail('verify');
  let res;
  try {
    res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers:{ Authorization:'Bearer ' + tokens.access_token }, redirect:'error',
      signal:AbortSignal.any([signal, AbortSignal.timeout(15000)])
    });
  } catch { fail(signal.aborted ? 'cancel' : 'network'); }
  // 학교 망의 차단 화면(HTML)은 구글의 답이 아니므로 잠깐 끊긴 것으로 본다. 저장된 로그인을 지우지 않는다.
  if (/html/i.test(res.headers?.get?.('content-type') || '')) fail('network');
  if (!res.ok) fail(res.status >= 500 || res.status === 429 || res.status === 408 ? 'network' : res.status === 401 ? 'grant' : 'verify');
  const profile = await res.json();
  return { ...profile, exp:Math.floor(Date.now()/1000) + Math.min(tokens.expires_in,3600) };
}

// Windows에서 safeStorage는 현재 OS 사용자의 보호 저장소를 사용합니다.
function privateFile(file, storage) {
  function protect(action) {
    try {
      if (!storage.isEncryptionAvailable() || (process.platform === 'linux' && storage.getSelectedStorageBackend?.() === 'basic_text')) fail('storage');
      return action();
    } catch { fail('storage'); }
  }
  return {
    read() {
      let bytes;
      try { bytes = fs.readFileSync(file); } catch (e) { if (e.code === 'ENOENT') return null; fail('storage'); }
      return protect(() => JSON.parse(storage.decryptString(bytes)));
    },
    write(data) {
      protect(() => {
        const tmp = file + '.' + random() + '.tmp';
        const bytes = storage.encryptString(JSON.stringify(data));
        try {
          fs.writeFileSync(tmp, bytes, {mode:0o600, flag:'wx', flush:true});
          fs.renameSync(tmp, file);
        } finally { fs.rmSync(tmp, {force:true}); }
      });
    },
    clear() { try { fs.rmSync(file, {force:true}); } catch { fail('storage'); } }
  };
}

// 학교 공용 계정을 쓰는 사람: 학교 설정에 관리자로 적혀 있으면서 지금 역할도 관리자인 사람.
// 둘이 다르면(권한을 넘겼거나, 넘겨받고 아직 설정에 반영하지 않았으면) 교사로 다룹니다. 교사는 자기 계정만 씁니다.
const leads=(cfg,user)=>cfg?.members?.get(user?.email)?.role==='admin'&&user.role==='admin'&&(!user.team||user.team.role==='admin');
function createLogin({ configFile, userData, storage, openExternal, request=exchange, validate=verify, userInfo=refreshIdentity }) {
  const session = privateFile(path.join(userData,'school-session.bin'), storage);
  // 설치된 설정 파일이 없으면 프로그램 안에 보관한 학교 설정을 씁니다. 다시 켜거나 업데이트해도 남습니다.
  const setup = require('./school-apply.cjs').setupStore({ configFile, policy,
    kept: privateFile(path.join(userData,'school-setup.bin'), storage) });
  function readConfig() {
    let now;
    try { now = setup.current(); } catch { fail('config'); }
    if (!now.doc) return null;
    try { return policy(now.doc); } catch { fail('config'); }
  }
  // 학교 명단과 별개로 현재 OS 사용자에게만 보관합니다. 원본 경로나 등록값은 화면에 전달하지 않습니다.
  const registration=privateFile(path.join(userData,'desktop-registration.bin'),storage);
  // 최초 설치 파일에서 양식으로 되돌릴 수 있는 공개 설정만 선별합니다.
  // 로그인용 비밀값, 고정 식별자와 별도 권한 설정을 잘라낸 사본은 만들지 않습니다.
  // user가 없으면 로그인 전에 이 PC에서 직접 넣어 둔 설정만 돌려줍니다.
  function setupFields(user){
    const now=setup.current(),doc=now.doc;
    if(!doc||(!user&&now.source!=='app'))return null;
    const cfg=policy(doc);
    if(user&&(cfg.school!==user.school||cfg.clientId!==user.clientId||!cfg.members.has(user.email)))fail('denied');
    const members=[...cfg.members],admins=members.filter(([,m])=>m.role==='admin');
    // 관리자 권한을 넘겨받은 사람이 열면 관리자 칸에 그 사람 주소를 채워 둡니다. 저장해야 설정에 반영됩니다.
    const handover=!!user&&user.role==='admin'&&admins.length===1&&admins[0][0]!==user.email;
    const lead=handover?user.email:admins[0]?.[0];
    const keys=(v,allowed)=>Object.keys(v||{}).every(k=>allowed.includes(k));
    if(admins.length!==1||!keys(doc,['name','schoolId','domain','clientId','members','sheets','server','neis'])||
       !doc.members.every(m=>keys(m,['email','role']))||!keys(doc.sheets,['enabled','sharedFolderId','sharedDriveManager'])||
       !keys(doc.server,['schoolId','project','key'])||!keys(doc.neis,['office','code']))return {custom:true};
    return {
      sfName:typeof doc.name==='string'?doc.name:'',sfId:doc.schoolId,sfDomain:cfg.domain,sfClient:cfg.clientId,
      sfAdmin:lead,sfStaff:[...members.map(([email])=>email).filter(email=>email!==lead),...cfg.masked].join('\n'),...(handover?{handover:true}:{}),
      sfSheets:cfg.sheets,sfFolder:cfg.sharedFolder||'',sfDriveManager:cfg.sharedDriveManager||'',
      sfUrl:cfg.server?'https://'+cfg.server.project+'.supabase.co':'',sfPublic:cfg.server?.key||'',
      sfSchool:cfg.server?.schoolId||'',sfOffice:cfg.neis?.office||'',sfCode:cfg.neis?.code||''
    };
  }
  function prepareDesktop(file){
    const cfg=readConfig();
    if(!cfg)fail('config');
    if(cfg.clientSecret)fail('registrationPreset');
    let source,doc;
    try{
      const info=fs.lstatSync(file);
      if(!info.isFile()||!info.size||info.size>32768||path.extname(file).toLowerCase()!=='.json')fail('registrationRead');
      source=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
    }catch{fail('registrationRead')}
    try{doc=JSON.parse(source)}catch{fail('registrationJson')}
    if(doc?.members||doc?.schoolId)fail('registrationRoster');
    if(!doc||doc.web||doc.type||doc.private_key)fail('registrationType');
    const data=doc.installed??doc;
    const clientId=data.client_id??data.clientId, secret=data.client_secret??data.clientSecret;
    if(typeof clientId!=='string'||!clientId)fail('registrationType');
    if(clientId!==cfg.clientId)fail('registrationId');
    if(typeof secret!=='string'||!/^[A-Za-z0-9._~-]{12,256}$/.test(secret))fail('registrationMissing');
    // 적용을 확인한 뒤 검사했던 값만 저장합니다. 창을 열어 둔 사이 학교 설정이 바뀌면 중단합니다.
    return ()=>{
      const current=readConfig();
      if(!current||current.school!==cfg.school||current.clientId!==clientId||current.clientSecret)fail('config');
      registration.write({school:cfg.school,clientId,clientSecret:secret});
    };
  }
  function credentials(cfg){
    if(cfg.clientSecret)return cfg;
    const saved=registration.read();
    if(saved?.school!==cfg.school||saved.clientId!==cfg.clientId)return cfg;
    return {...cfg,clientSecret:saved.clientSecret};
  }
  async function signIn(restore, signal) {
    const cfg = readConfig();
    if (!cfg) fail('config');
    let saved, flow, params;
    if (restore) {
      saved = session.read();
      if (!saved || saved.school !== cfg.school || saved.clientId !== cfg.clientId) return null;
      params = { grant_type:'refresh_token', refresh_token:saved.refresh };
    } else {
      flow = await receiveCode(cfg, openExternal, signal);
      params = { grant_type:'authorization_code', code:flow.code, code_verifier:flow.verifier, redirect_uri:flow.redirect };
    }
    try {
      const tokens = await request(credentials(cfg), params, signal);
      const claims = restore && !tokens.id_token
        ? await userInfo(tokens, signal)
        : await validate(cfg, tokens.id_token, flow?.nonce);
      if (!Number.isFinite(claims.exp)) fail('identity');
      if (claims.exp * 1000 <= Date.now()+60000) fail('clock');
      const latest = readConfig();
      if (!latest || latest.school !== cfg.school || latest.clientId !== cfg.clientId) fail('config');
      const user = authorize(latest, claims);
      if (saved && saved.id !== user.id) fail('denied');
      const refresh = tokens.refresh_token || saved?.refresh;
      if (!refresh || typeof refresh !== 'string') fail('refresh');
      if (signal.aborted) fail('cancel');
      session.write({ school:cfg.school, clientId:cfg.clientId, id:user.id, refresh, ...(saved?.files ? {files:saved.files} : {}), ...(saved?.verified ? {verified:saved.verified} : {}) });
      return { ...user, ...(latest.server?{proof:{ token:tokens.id_token, nonce:flow?.rawNonce }}:{}), school:cfg.school, clientId:cfg.clientId, subject:claims.sub, expires:claims.exp * 1000 };
    } catch (e) {
      if (signal.aborted) fail('cancel');
      // 저장된 로그인을 되살릴 때 학교 망(접속 안내 화면, 차단 장비)이 구글 대신 엉뚱한 답을 준 것은
      // 승인이 취소된 것이 아니므로 잠깐 끊긴 것으로 보고 다시 시도하게 한다. 저장된 로그인은 그대로 둔다.
      if (restore && e?.message === messages.exchange) fail('network');
      if (restore && [messages.verify, messages.denied, messages.personal, messages.grant].includes(explain(e))) session.clear();
      throw e;
    }
  }
  // 학교 공용 계정 연결은 이 PC의 현재 Windows 사용자만 풀 수 있게 따로 보관합니다(나나 결정 2026-12-23).
  // 로그인 세션과 섞지 않습니다. 로그아웃하거나 다른 관리자가 로그인해도 그대로 두고(나나: "누가 로그인 하더라도 유지"),
  // 학교 설정·공용 계정·공유 폴더가 달라지거나 구글이 연결을 더 받지 않을 때만 지웁니다.
  // 공용 계정을 쓸 수 있는 사람은 전과 같이 학교 관리자뿐이고, 교사 계정에는 쓰이지 않습니다.
  const managerLink=privateFile(path.join(userData,'school-drive-link.bin'),storage);
  // 승인은 관리자마다 따로 보관합니다(맨 앞 하나와 others). 다른 관리자가 로그인하거나 연결해도 내 연결은 남고,
  // 다른 관리자가 승인해 둔 연결을 대신 쓰지는 않습니다(by가 없는 예전 연결은 승인한 사람을 알 수 없어 그대로 이어 씁니다).
  function managerAll(){
    const saved=managerLink.read();
    if(!saved)return [];
    const {others,...one}=saved;
    return [one,...(Array.isArray(others)?others:[])];
  }
  function managerKeep(list){
    try{
      if(!list.length)managerLink.clear();
      else managerLink.write({...list[0],...(list.length>1?{others:list.slice(1,6)}:{})});
    }catch{}
  }
  const othersOf=user=>{try{return managerAll().filter(x=>typeof x?.by==='string'&&x.by!==user.email)}catch{return []}};
  function managerSaved(cfg,user){
    let all;
    try{all=managerAll()}catch{return null}
    const good=all.filter(x=>x&&x.school===cfg.school&&x.clientId===cfg.clientId&&x.account===cfg.sharedDriveManager&&
      x.folder===cfg.sharedFolder&&typeof x.sub==='string'&&x.sub&&typeof x.refresh==='string'&&x.refresh);
    if(good.length!==all.length)managerKeep(good);
    return good.find(x=>x.by===user.email)||good.find(x=>typeof x.by!=='string')||null;
  }
  // 학교 공용 계정은 최초 관리자 본인이 직접 동의한 파일 작업에만 사용합니다.
  async function fileToken(user, interactive, signal, manager=false) {
    const cfg=readConfig(), saved=session.read();
    if (!cfg?.sheets || user.school!==cfg.school || user.clientId!==cfg.clientId ||
        saved?.id!==user.id || saved.clientId!==cfg.clientId || saved.school!==cfg.school) fail('denied');
    const member=cfg.members.get(user.email);
    const managerOnly=!!cfg.sharedDriveManager && leads(cfg,user);
    if (!member || manager!==managerOnly || (manager && user.role!=='admin')) fail('denied');
    const kept=manager&&!interactive ? managerSaved(cfg,user) : null;
    if (!interactive && (manager ? !kept : !saved.files)) return null;
    const flow=interactive ? await receiveCode(cfg,openExternal,signal,180000,manager?'manager':true) : null;
    let tokens;
    try{
      tokens=await request(credentials(cfg),flow ? {grant_type:'authorization_code',code:flow.code,
        code_verifier:flow.verifier,redirect_uri:flow.redirect} :
        {grant_type:'refresh_token',refresh_token:kept ? kept.refresh : saved.files},signal);
    }catch(e){
      // 구글이 보관한 연결을 더 받지 않으면(해제·만료) 지우고 다시 연결하게 합니다.
      if(kept&&explain(e)===messages.grant)managerKeep(othersOf(user));
      // 학교 망이 구글 대신 엉뚱한 답을 준 것은 연결이 풀린 것이 아니다(로그인을 되살릴 때와 같은 기준).
      if(!interactive&&e?.message===messages.exchange)fail('network');
      throw e;
    }
    const claims=flow || tokens.id_token ? await validate(cfg,tokens.id_token,flow?.nonce)
      : await userInfo(tokens,signal);
    const latest=readConfig(), now=session.read();
    if (!latest?.sheets || latest.school!==cfg.school || latest.clientId!==cfg.clientId ||
        latest.sharedDriveManager!==cfg.sharedDriveManager || latest.sharedFolder!==cfg.sharedFolder ||
        latest.members.get(user.email)?.role!==member.role || now?.id!==user.id ||
        now.school!==cfg.school || now.clientId!==cfg.clientId ||
        signal.aborted || user.expires<=Date.now() || !tokens.access_token ||
        !Number.isInteger(tokens.expires_in) || tokens.expires_in<90 ||
        !String(tokens.scope||'').split(' ').includes(fileScope)) fail('denied');
    if (manager) {
      // 공용 계정의 접근 권한은 로그인·서버 세션에 넣지 않고, 연결만 이 PC에 따로 보관합니다.
      if ((!interactive && claims.sub!==kept.sub) || user.role!=='admin' || claims.hd!==latest.domain || claims.email_verified!==true ||
          typeof claims.sub!=='string' || !claims.sub || claims.sub===user.subject ||
          claims.email?.toLowerCase()!==latest.sharedDriveManager || !Number.isFinite(claims.exp) ||
          claims.exp*1000<=Date.now()+60000 || (member.subject && member.subject!==user.subject) ||
          latest.members.get(user.email).subject!==member.subject){
        if(kept)managerKeep(othersOf(user));
        fail('denied');
      }
      const refresh=tokens.refresh_token||kept?.refresh;
      // 보관하지 못해도 이번 연결은 그대로 씁니다. 다음에 다시 연결하면 됩니다.
      if(refresh){
        managerKeep([{school:latest.school,clientId:latest.clientId,account:latest.sharedDriveManager,
          folder:latest.sharedFolder,sub:claims.sub,refresh,by:user.email},...othersOf(user)]);
      }
      return {key:tokens.access_token,until:Math.min(claims.exp*1000,Date.now()+tokens.expires_in*1000)-60000};
    }
    if (authorize(latest,claims).id!==user.id || user.subject!==claims.sub ||
        claims.email.toLowerCase()!==user.email) fail('denied');
    const files=tokens.refresh_token || now.files;
    if (!files) fail('verify');
    session.write({...now, files});
    return {key:tokens.access_token, until:Date.now()+(tokens.expires_in-60)*1000};
  }
  // 내 자료 맞추기: 로그인한 본인 계정의 드라이브에서 이 프로그램이 만든 파일만 다룬다.
  // 학교 시트 연결이나 공용 계정 연결과 섞지 않고 따로 보관하며, 관리자와 교사 모두 자기 계정만 쓴다.
  const ownLink=privateFile(path.join(userData,'own-drive-link.bin'),storage);
  async function ownToken(user, interactive, signal) {
    const cfg=readConfig(), saved=session.read();
    if (!cfg || user.school!==cfg.school || user.clientId!==cfg.clientId || saved?.id!==user.id ||
        saved.clientId!==cfg.clientId || saved.school!==cfg.school || !cfg.members.has(user.email)) fail('denied');
    let kept=null;
    try{
      const k=ownLink.read();
      if(k&&k.school===cfg.school&&k.clientId===cfg.clientId&&k.id===user.id&&k.sub===user.subject&&
         typeof k.refresh==='string'&&k.refresh)kept=k;
    }catch{}
    if (!interactive && !kept) return null;
    const flow=interactive ? await receiveCode({...cfg,ownHint:user.email},openExternal,signal,180000,true) : null;
    let tokens;
    try{
      tokens=await request(credentials(cfg),flow ? {grant_type:'authorization_code',code:flow.code,
        code_verifier:flow.verifier,redirect_uri:flow.redirect} :
        {grant_type:'refresh_token',refresh_token:kept.refresh},signal);
    }catch(e){
      // 구글이 보관한 연결을 더 받지 않으면(해제·만료) 지우고 다시 연결하게 한다. 이 PC의 자료는 그대로다.
      if(kept&&explain(e)===messages.grant)ownForget();
      if(!interactive&&e?.message===messages.exchange)fail('network');
      throw e;
    }
    const claims=flow || tokens.id_token ? await validate(cfg,tokens.id_token,flow?.nonce)
      : await userInfo(tokens,signal);
    const latest=readConfig(), now=session.read();
    if (!latest || latest.school!==cfg.school || latest.clientId!==cfg.clientId || !latest.members.has(user.email) ||
        now?.id!==user.id || now.school!==cfg.school || now.clientId!==cfg.clientId ||
        signal.aborted || user.expires<=Date.now() || !tokens.access_token ||
        !Number.isInteger(tokens.expires_in) || tokens.expires_in<90 ||
        !String(tokens.scope||'').split(' ').includes(fileScope) ||
        authorize(latest,claims).id!==user.id || user.subject!==claims.sub ||
        claims.email.toLowerCase()!==user.email) fail('denied');
    const refresh=tokens.refresh_token||kept?.refresh;
    // 보관하지 못해도 이번 연결은 그대로 쓴다. 다음에 다시 연결하면 된다.
    if(refresh)try{ownLink.write({school:latest.school,clientId:latest.clientId,id:user.id,sub:user.subject,refresh})}catch{}
    return {key:tokens.access_token, until:Date.now()+(tokens.expires_in-60)*1000};
  }
  function ownForget(){try{ownLink.clear()}catch{}}
  // 이 사람의 연결이 이 PC에 보관되어 있는지만 알려 준다.
  function ownKept(user){
    try{const k=ownLink.read();return !!k&&k.id===user.id&&k.sub===user.subject&&k.school===user.school&&k.clientId===user.clientId}catch{return false}
  }
  async function pickFile(user,signal,id,folder=false){
    // 폴더 연결은 설정 파일에 적힌 학교 공유 폴더 하나만, 공용 계정이 없는 학교에서도 씁니다.
    // 목록(id가 배열)은 학교 공유 폴더의 앱 전용 칸에 적힌 함께 보는 파일들입니다. 고른 뒤 그 폴더 안의 파일인지 다시 확인합니다.
    const school=folder||Array.isArray(id);
    const permitted=c=>(folder?id===c?.sharedFolder:school?!!c?.sharedFolder:!!c?.sharedDriveManager)&&['admin','teacher'].includes(user.role)&&
      (school&&!user.team||user.role===user.team?.role)&&c.members.has(user.email);
    const cfg=readConfig(),saved=session.read();
    if(!cfg?.sheets||!cfg.members.has(user.email)||cfg.school!==user.school||cfg.clientId!==user.clientId||
       user.expires<=Date.now()||saved?.id!==user.id||saved.school!==cfg.school||saved.clientId!==cfg.clientId||
       !permitted(cfg))fail('denied');
    const account=leads(cfg,user)&&cfg.sharedDriveManager||user.email;
    const flow=await receiveCode(cfg,openExternal,signal,300000,true,{id,account,folder:folder===true});
    const tokens=await request(credentials(cfg),{grant_type:'authorization_code',code:flow.code,
      redirect_uri:flow.redirect,code_verifier:flow.verifier},signal);
    const current=readConfig(),now=session.read();
    if(signal.aborted||!tokens?.access_token||tokens.scope!==fileScope||tokens.expires_in<90||
       !Number.isInteger(tokens.expires_in)||!current?.sheets||current.school!==cfg.school||
       current.clientId!==cfg.clientId||current.sharedDriveManager!==cfg.sharedDriveManager||
       current.sharedFolder!==cfg.sharedFolder||current.members.get(user.email)?.role!==cfg.members.get(user.email).role||
       now?.id!==user.id||now.school!==cfg.school||now.clientId!==cfg.clientId||
       !permitted(current)||user.expires<=Date.now())fail('denied');
    // 로그인 토큰을 교체하거나 저장하지 않고 일회성 파일 권한만 계정 대조에 사용합니다.
    return {key:tokens.access_token,account};
  }
  // 마지막으로 명단까지 확인한 세션 안에서만 이 PC의 일정 읽기를 허용합니다.
  // Google 갱신 성공만으로는 이 시간이나 권한을 늘리지 않습니다.
  function context(cfg,email){
    return hash(JSON.stringify([cfg.school,cfg.domain,cfg.clientId,cfg.server?.project,
      cfg.server?.schoolId,cfg.members.get(email)]));
  }
  function remember(user){
    const cfg=readConfig(),saved=session.read();
    if(!cfg||!saved||saved.id!==user.id||saved.clientId!==cfg.clientId||saved.school!==cfg.school||
       user.clientId!==cfg.clientId||user.school!==cfg.school||!cfg.members.has(user.email)||
       !!cfg.server!==!!user.team||(cfg.server&&user.serverKey!==cfg.server.project+'-'+cfg.server.schoolId)||
       !Number.isFinite(user.expires)||user.expires<=Date.now())fail('denied');
    const member=cfg.members.get(user.email);
    if(user.partition!=='persist:school-'+user.id+'-'+member.role||
       (member.subject&&member.subject!==user.subject))fail('denied');
    session.write({...saved,verified:{email:user.email,scope:context(cfg,user.email),
      at:Date.now(),until:user.expires}});
  }
  function forget(){
    const saved=session.read();
    if(saved?.verified){delete saved.verified;session.write(saved)}
  }
  // 인터넷이 안 될 때 저장된 일정을 읽기만 하는 화면. 켜 둔 화면과 같은 기간(마지막 확인 뒤 30일)까지 연다.
  // 구글이나 학교 명단이 거절하면 forget()으로 확인 기록이 지워져 바로 막힌다.
  function offline(grace=30*24*3600000){
    const cfg=readConfig(),saved=session.read(),last=saved?.verified;
    if(!cfg||!last||!saved.refresh||!saved.id||!cfg.members.has(last.email)||
       saved.school!==cfg.school||saved.clientId!==cfg.clientId||last.scope!==context(cfg,last.email)||
       !Number.isFinite(last.at)||!Number.isFinite(last.until)||last.at>Date.now())return null;
    const expires=last.at+grace;
    if(Date.now()>=expires)return null;
    return {mode:'offline',partition:'persist:school-'+saved.id+'-'+cfg.members.get(last.email).role,expires};
  }
  // 학교 설정의 관리자가 바뀌면 앞 관리자가 승인해 둔 공용 계정 연결을 지웁니다. 새 관리자가 직접 승인해야 합니다.
  const forgetManager=()=>{try{managerLink.clear()}catch{}};
  function desktopForRoster(user){
    const cfg=credentials(readConfig());
    if(user.role!=='admin'||user.school!==cfg.school||user.clientId!==cfg.clientId||!cfg.clientSecret)fail('config');
    return {id:cfg.clientId,secret:cfg.clientSecret};
  }
  return { desktopForRoster, readConfig, setupFields, setup, prepareDesktop, signIn, fileToken, ownToken, ownForget, ownKept, pickFile, remember, forget, forgetManager, offline, logout: session.clear };
}
module.exports = { createLogin, privateFile, explain, temporary, messages, policy, authorize, verify, receiveCode, leads };
