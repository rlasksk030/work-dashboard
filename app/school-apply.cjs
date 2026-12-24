'use strict';
// 학교 설정을 프로그램 안에 보관하고 바꿉니다(나나 결정 2026-12-23: "프로그램 내에 계속 저장되도록").
// 읽는 순서: 학교 담당자가 PC에 설치한 설정 파일이 있으면 그 파일, 없으면 프로그램 안에 보관한 설정.
// 설치 파일이 있는 PC에서는 그 파일을 고치고, 없는 PC에서는 이 Windows 사용자만 풀 수 있게 암호화해 둡니다.
// 바꾸기 전의 설정 한 벌은 남겨 두어 되돌릴 수 있습니다.
const fs = require('node:fs');
const path = require('node:path');

const KEYS = ['name', 'schoolId', 'domain', 'clientId', 'members', 'sheets', 'server', 'neis'];
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const within = (v, allowed) => v === undefined || (plain(v) && Object.keys(v).every(k => allowed.includes(k)));
const fail = code => { throw Object.assign(new Error(code), { setup: code }); };

// 양식으로 만들고 되돌릴 수 있는 모양인지 봅니다. 비밀값이나 별도 권한이 든 설정은 양식으로 바꾸지 않습니다.
function formShaped(doc) {
  return plain(doc) && Object.keys(doc).every(k => KEYS.includes(k)) && Array.isArray(doc.members) &&
    doc.members.every(m => plain(m) && Object.keys(m).every(k => ['email', 'role'].includes(k))) &&
    doc.members.filter(m => m.role === 'admin').length === 1 &&
    within(doc.sheets, ['enabled', 'sharedFolderId', 'sharedDriveManager']) &&
    within(doc.server, ['schoolId', 'project', 'key']) && within(doc.neis, ['office', 'code']);
}
const adminOf = doc => String(doc.members.find(m => m.role === 'admin').email).toLowerCase();
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function setupStore({ configFile, kept, policy }) {
  const previousFile = path.join(path.dirname(configFile), 'school-login.previous.json');
  const parse = text => JSON.parse(text.replace(/^\uFEFF/, ''));
  function installed() {
    try { return parse(fs.readFileSync(configFile, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return undefined; throw e; }
  }
  const keptNow = () => { try { return kept?.read() || null; } catch { return null; } };
  // 지금 쓰는 설정과 그 출처. 설치 파일이 읽히지 않으면 호출한 쪽이 오류로 다룹니다.
  function current() {
    const doc = installed();
    if (doc !== undefined) return { source: 'file', doc };
    const saved = keptNow();
    return saved?.doc ? { source: 'app', doc: saved.doc, used: saved.used === true } : { source: '', doc: null };
  }
  function previous() {
    const now = current();
    if (now.source === 'file') { try { return parse(fs.readFileSync(previousFile, 'utf8')); } catch { return null; } }
    return keptNow()?.previous || null;
  }
  // user: 학교 계정으로 로그인한 관리자. 로그인 없이 처음 설정하는 PC에서는 null.
  function check(next, user) {
    if (!formShaped(next)) fail('shape');
    let cfg; try { cfg = policy(next); } catch { fail('config'); }
    let now; try { now = current(); } catch { fail('custom'); }
    if (!now.doc) { if (user) fail('denied'); return { now, cfg, reload: true }; }
    if (!formShaped(now.doc)) fail('custom');
    let old; try { old = policy(now.doc); } catch { fail('custom'); }
    // 학교 식별자와 도메인이 바뀌면 계정별 자료가 다른 학교 것으로 갈려 사라진 것처럼 보입니다.
    // 한 번이라도 로그인한 설정에서는 바꾸지 못하게 합니다.
    const moved = old.school !== cfg.school;
    if (user) {
      // 지금 역할이 관리자인 사람만 바꿉니다. 호출한 쪽이 역할을 확인해 넘기면 그 역할을, 아니면 설정에 적힌 역할을 봅니다.
      // (관리자 권한을 넘겨받은 사람은 설정에 아직 교사로 적혀 있습니다. 그 사람이 저장해야 설정의 관리자가 바뀝니다.)
      if (now.source === '' || user.school !== old.school || !old.members.has(user.email) ||
          (user.role || old.members.get(user.email).role) !== 'admin') fail('denied');
      if (moved) fail('school');
      if (cfg.clientId !== old.clientId) fail('client');
      if (adminOf(next) !== user.email) fail('admin');
    } else {
      if (now.source !== 'app') fail('denied');
      if (moved && now.used) fail('school');
    }
    const part = c => [c.clientId, c.sheets, c.sharedFolder || '', c.sharedDriveManager || '', c.server || null, c.neis || null];
    // 관리자가 바뀌면 공용 계정을 쓰는 사람이 달라지므로 로그인부터 다시 엽니다.
    const handover = adminOf(now.doc) !== adminOf(next);
    return { now, cfg, handover, reload: handover || !same(part(old), part(cfg)) };
  }
  function put(next, now) {
    if (now.source === 'file') {
      try {
        fs.copyFileSync(configFile, previousFile);
        const tmp = configFile + '.' + process.pid + '.' + Date.now() + '.tmp';
        try { fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', flag: 'wx', flush: true }); fs.renameSync(tmp, configFile); }
        finally { fs.rmSync(tmp, { force: true }); }
      } catch (e) { fail(['EACCES', 'EPERM', 'EROFS'].includes(e?.code) ? 'locked' : 'storage'); }
      return;
    }
    let saved; try { saved = kept.read() || {}; } catch { fail('storage'); }
    try { kept.write({ doc: next, previous: saved.doc || saved.previous || null, used: saved.used === true, at: Date.now() }); }
    catch { fail('storage'); }
  }
  function apply(next, user) {
    const { now, reload, handover } = check(next, user);
    if (same(now.doc, next)) return { ok: true, same: true, reload: false };
    put(next, now);
    return { ok: true, reload, ...(handover ? { handover: true } : {}) };
  }
  // 바로 앞 설정으로 되돌립니다. 되돌린 뒤에는 지금 설정이 '바로 앞'이 됩니다.
  function restore(user) {
    const back = previous();
    if (!back) fail('none');
    return { ...apply(back, user), doc: back };
  }
  // 다른 PC에서 받은 설정 파일을 프로그램 안에 넣습니다. 로그인 전인 PC에서만 받고,
  // 이미 넣어 둔 설정이 있으면 같은 학교의 파일로만 바꿉니다(앞의 설정은 남겨 둡니다).
  function importFile(file) {
    let now; try { now = current(); } catch { fail('custom'); }
    if (now.source === 'file') fail('denied');
    let doc, cfg;
    try {
      const info = fs.lstatSync(file);
      if (!info.isFile() || !info.size || info.size > 262144 || path.extname(file).toLowerCase() !== '.json') fail('read');
      doc = parse(fs.readFileSync(file, 'utf8'));
    } catch { fail('read'); }
    try { cfg = policy(doc); } catch { fail('config'); }
    if (now.doc) {
      let old; try { old = policy(now.doc); } catch { old = null; }
      if (old && now.used && old.school !== cfg.school) fail('school');
    }
    try { kept.write({ doc, previous: now.doc || null, used: now.used === true, at: Date.now() }); } catch { fail('storage'); }
    return { ok: true };
  }
  // 이 설정으로 로그인에 성공하면 표시해 둡니다. 그 뒤로는 학교 식별자와 도메인을 바꿀 수 없습니다.
  function markUsed() {
    try { const saved = kept?.read(); if (saved?.doc && !saved.used) kept.write({ ...saved, used: true }); } catch {}
  }
  return { current, previous, check, apply, restore, importFile, markUsed };
}

module.exports = { setupStore, formShaped };
