'use strict';
// 모든 OAuth 요청과 토큰은 메인 프로세스에서만 다룹니다.
const http = require('node:http');
const { randomBytes, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const random = () => randomBytes(32).toString('base64url');
const hash = str => createHash('sha256').update(str).digest('base64url');
const messages = {
  config: '학교 로그인 설정을 확인해 주세요. 학교 담당자에게 문의해 주세요.',
  denied: '이 학교에서 승인한 교직원 계정으로 다시 로그인해 주세요.',
  cancel: '로그인을 취소했어요.',
  timeout: '로그인 시간이 지났어요. 다시 시도해 주세요.',
  browser: '기본 브라우저를 열지 못했어요. 브라우저 설정을 확인해 주세요.',
  network: 'Google에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
  verify: '로그인을 확인하지 못했어요. 학교 계정으로 다시 로그인해 주세요.',
  storage: '이 PC에서 로그인 정보를 안전하게 저장할 수 없어요. 학교 담당자에게 문의해 주세요.',
  approval: '학교 서버의 승인 명단과 계정 연결을 확인해 주세요. 처음 로그인했다면 학교 담당자에게 승인을 요청해 주세요.',
  policy: '학교에서 이 앱을 사용할 수 있는지 계정 관리자에게 확인해 주세요.'
};
function fail(key) { throw new Error(messages[key]); }
const explain = e => e?.message==='denied' ? messages.approval : Object.values(messages).includes(e?.message) ? e.message : messages.verify;

function policy(data) {
  if (!data || typeof data.domain !== 'string' || !/^[a-z0-9.-]+\.[a-z]+$/i.test(data.domain)
      || !/^[a-z0-9_-]{1,64}$/i.test(data.schoolId || '') || typeof data.schoolId !== 'string'
      || typeof data.clientId !== 'string' || !/^[\w-]+\.apps\.googleusercontent\.com$/.test(data.clientId)
      || (data.clientSecret !== undefined && typeof data.clientSecret !== 'string')
      || !Array.isArray(data.members) || !data.members.length) fail('config');
  const domain = data.domain.toLowerCase();
  const members = new Map();
  for (const m of data.members) {
    const email = typeof m?.email === 'string' ? m.email.toLowerCase() : '';
    if (!/^[^\s*@]+@[^\s*@]+$/.test(email) || email.split('@')[1] !== domain ||
        !['teacher', 'admin'].includes(m.role) || members.has(email) ||
        (m.subject !== undefined && (typeof m.subject !== 'string' || !m.subject))) fail('config');
    members.set(email, { role: m.role, subject: m.subject });
  }
  const school = hash(JSON.stringify([data.schoolId, domain]));
  const sharedFolder=data.sheets?.sharedFolderId;
  if(sharedFolder!=null && (typeof sharedFolder!=='string'||!/^[A-Za-z0-9_-]{10,180}$/.test(sharedFolder))) fail('config');
  const server=require('./school-team.cjs').serverPolicy(data.server);
  const neis=data.neis?require('./school-extras.cjs').codes(data.neis):null;
  return { domain, school, members, server, neis, sheets:data.sheets?.enabled === true, sharedFolder,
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
function receiveCode(cfg, openExternal, signal, timeout = 180000, files = false) {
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
      if (finished || !url || req.method !== 'GET' || req.headers.host !== new URL(redirect).host ||
          url.origin + url.pathname !== redirect || url.searchParams.get('state') !== state ||
          url.searchParams.getAll('state').length !== 1) {
        res.writeHead(400, headers).end('유효한 로그인 요청이 아니에요.');
        return;
      }
      const code = url.searchParams.get('code'), error = url.searchParams.get('error');
      const ok = !error && code && url.searchParams.getAll('code').length === 1;
      const reason = error === 'access_denied' ? 'cancel' : error === 'admin_policy_enforced' ? 'policy' : 'verify';
      res.writeHead(200, headers).end('업무 대시보드 창으로 돌아가 로그인 결과를 확인해 주세요.');
      stop(ok ? null : new Error(messages[reason]), { code, redirect, verifier, nonce, rawNonce });
    });
    server.on('error', () => stop(new Error(messages.browser)));
    server.listen(0, '127.0.0.1', async () => {
      if (signal.aborted) return cancel();
      redirect = 'http://127.0.0.1:' + server.address().port + '/callback';
      signal.addEventListener('abort', cancel, {once:true});
      timer = setTimeout(() => stop(new Error(messages.timeout)), timeout);
      const query = new URLSearchParams({ client_id:cfg.clientId, redirect_uri:redirect, response_type:'code',
        scope:files ? 'openid email ' + fileScope : 'openid email', access_type:'offline', prompt:'select_account consent', hd:cfg.domain,
        state, nonce, code_challenge:hash(verifier), code_challenge_method:'S256' });
      try { await openExternal('https://accounts.google.com/o/oauth2/v2/auth?' + query); }
      catch { stop(new Error(messages.browser)); }
    });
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
  if (!response.ok) fail(response.status >= 500 ? 'network' : 'verify');
  return response.json();
}

let googleKeys;
async function verify(cfg, token, nonce, keySet) {
  const { jwtVerify, createRemoteJWKSet } = await import('jose');
  googleKeys ||= createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
  const { payload } = await jwtVerify(token, keySet || googleKeys, {
    algorithms:['RS256'], issuer:['accounts.google.com', 'https://accounts.google.com'],
    audience:cfg.clientId, requiredClaims:['exp','iat','sub','email','email_verified','hd']
  });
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
  if (!res.ok) fail(res.status >= 500 ? 'network' : 'verify');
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

function createLogin({ configFile, userData, storage, openExternal, request=exchange, validate=verify, userInfo=refreshIdentity }) {
  const session = privateFile(path.join(userData,'school-session.bin'), storage);
  function readConfig() {
    try { return policy(JSON.parse(fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/,''))); }
    catch (e) { if (e.code === 'ENOENT') return null; fail('config'); }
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
      const tokens = await request(cfg, params, signal);
      const claims = restore && !tokens.id_token
        ? await userInfo(tokens, signal)
        : await validate(cfg, tokens.id_token, flow?.nonce);
      if (!Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now()+60000) fail('verify');
      const latest = readConfig();
      if (!latest || latest.school !== cfg.school || latest.clientId !== cfg.clientId) fail('config');
      const user = authorize(latest, claims);
      if (saved && saved.id !== user.id) fail('denied');
      const refresh = tokens.refresh_token || saved?.refresh;
      if (!refresh || typeof refresh !== 'string') fail('verify');
      if (signal.aborted) fail('cancel');
      session.write({ school:cfg.school, clientId:cfg.clientId, id:user.id, refresh, ...(saved?.files ? {files:saved.files} : {}) });
      return { ...user, ...(latest.server?{proof:{ token:tokens.id_token, nonce:flow?.rawNonce }}:{}), school:cfg.school, clientId:cfg.clientId, subject:claims.sub, expires:claims.exp * 1000 };
    } catch (e) {
      if (signal.aborted) fail('cancel');
      if (restore && [messages.verify, messages.denied].includes(explain(e))) session.clear();
      throw e;
    }
  }
  // 학교 로그인과 파일 동의를 분리합니다. 다른 계정의 권한은 수락하지 않습니다.
  async function fileToken(user, interactive, signal) {
    const cfg=readConfig(), saved=session.read();
    if (!cfg?.sheets || user.school!==cfg.school || user.clientId!==cfg.clientId ||
        saved?.id!==user.id || saved.clientId!==cfg.clientId || saved.school!==cfg.school) fail('denied');
    if (!interactive && !saved.files) return null;
    const flow=interactive ? await receiveCode(cfg,openExternal,signal,180000,true) : null;
    const tokens=await request(cfg,flow ? {grant_type:'authorization_code',code:flow.code,
      code_verifier:flow.verifier,redirect_uri:flow.redirect} :
      {grant_type:'refresh_token',refresh_token:saved.files},signal);
    const claims=flow || tokens.id_token ? await validate(cfg,tokens.id_token,flow?.nonce)
      : await userInfo(tokens,signal);
    const latest=readConfig(), now=session.read();
    if (!latest?.sheets || latest.clientId!==cfg.clientId || authorize(latest,claims).id!==user.id ||
        user.subject!==claims.sub || claims.email.toLowerCase()!==user.email || now?.id!==user.id ||
        signal.aborted || user.expires<=Date.now() || !tokens.access_token ||
        !Number.isInteger(tokens.expires_in) || tokens.expires_in<90 ||
        !String(tokens.scope||'').split(' ').includes(fileScope)) fail('denied');
    const files=tokens.refresh_token || now.files;
    if (!files) fail('verify');
    session.write({...now, files});
    return {key:tokens.access_token, until:Date.now()+(tokens.expires_in-60)*1000};
  }
  return { readConfig, signIn, fileToken, logout: session.clear };
}
module.exports = { createLogin, privateFile, explain, policy, authorize, verify, receiveCode };
