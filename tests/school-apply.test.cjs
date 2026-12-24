'use strict';
// 학교 설정을 프로그램 안에 보관하고 바꾸는 규칙. 가상 학교(school.example)만 씁니다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createLogin, policy } = require('../app/school-login.cjs');

const storage = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from('enc:' + s), decryptString: b => b.toString().replace(/^enc:/, '') };
const doc = (extra = {}) => ({ name: '예시초등학교', schoolId: 'example_school', domain: 'school.example',
  clientId: 'fixture-client.apps.googleusercontent.com',
  members: [{ email: 'admin@school.example', role: 'admin' }, { email: 'teacher@school.example', role: 'teacher' }], ...extra });
const fresh = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'school-apply-'));
  const programData = path.join(dir, 'ProgramData'), userData = path.join(dir, 'userData');
  fs.mkdirSync(programData); fs.mkdirSync(userData);
  const configFile = path.join(programData, 'school-login.json');
  return { dir, userData, configFile, open: () => createLogin({ configFile, userData, storage }) };
};
const adminOf = api => { const cfg = api.readConfig(); return { email: 'admin@school.example', school: cfg.school, clientId: cfg.clientId }; };
const code = fn => { try { fn(); } catch (e) { return e.setup || e.message; } return 'ok'; };

test('설정이 없는 PC에서 저장하면 프로그램 안에 보관되고, 다시 열어도 그대로다', () => {
  const pc = fresh(); let api = pc.open();
  assert.equal(api.readConfig(), null);
  assert.deepEqual(api.setup.apply(doc(), null), { ok: true, reload: true });
  // 새 버전으로 바꿔 켠 것처럼 새로 연다. 설치 폴더는 바뀌어도 보관한 곳은 그대로다.
  api = pc.open();
  assert.equal(api.readConfig().members.size, 2);
  assert.equal(api.setup.current().source, 'app');
  assert.equal(fs.existsSync(pc.configFile), false);
  const fields = api.setupFields(null);
  assert.equal(fields.sfName, '예시초등학교'); assert.equal(fields.sfStaff, 'teacher@school.example');
  // 보관한 파일에 주소가 그대로 읽히는 글자로 남지 않는다(이 검사에서는 가짜 암호화 표시를 본다).
  assert.ok(fs.readFileSync(path.join(pc.userData, 'school-setup.bin'), 'utf8').startsWith('enc:'));
});

test('명단을 고치면 바로 반영되고, 바로 앞 설정으로 되돌릴 수 있다', () => {
  const pc = fresh(); const api = pc.open();
  api.setup.apply(doc(), null); api.setup.markUsed();
  const admin = adminOf(api);
  const more = doc({ members: [...doc().members, { email: 'new@school.example', role: 'teacher' }, { email: 'ki***@school.example', role: 'teacher' }] });
  assert.deepEqual(api.setup.apply(more, admin), { ok: true, reload: false });
  assert.equal(api.readConfig().members.size, 3);
  assert.deepEqual(api.readConfig().masked, ['ki***@school.example']);
  assert.deepEqual(api.setup.apply(more, admin), { ok: true, same: true, reload: false });
  const back = api.setup.restore(admin);
  assert.equal(back.ok, true); assert.equal(api.readConfig().members.size, 2);
  api.setup.restore(admin);
  assert.equal(api.readConfig().members.size, 3);
  // 공유 폴더처럼 연결 정보가 바뀌면 로그인부터 다시 하게 알린다.
  const linked = { ...more, sheets: { enabled: true, sharedFolderId: 'folder_fixture_0001' } };
  assert.equal(api.setup.apply(linked, admin).reload, true);
});

test('관리자 권한을 넘겨받은 사람이 저장하면 설정의 관리자가 바뀌고, 넘겨준 사람은 바꾸지 못한다', () => {
  const pc = fresh(); const api = pc.open();
  api.setup.apply(doc(), null); api.setup.markUsed();
  const cfg = api.readConfig(), who = (email, role) => ({ email, role, school: cfg.school, clientId: cfg.clientId });
  const former = who('admin@school.example', 'teacher'), next = who('teacher@school.example', 'admin');
  const swapped = doc({ members: [{ email: 'teacher@school.example', role: 'admin' }, { email: 'admin@school.example', role: 'teacher' }] });
  // 넘겨받은 사람에게는 관리자 칸에 그 사람 주소를 채운 양식을 보여 준다.
  const form = api.setupFields(next);
  assert.equal(form.handover, true); assert.equal(form.sfAdmin, 'teacher@school.example'); assert.equal(form.sfStaff, 'admin@school.example');
  assert.equal(api.setupFields(who('admin@school.example', 'admin')).handover, undefined);
  // 넘겨준 사람(설정에는 아직 관리자)은 바꾸지 못한다. 넘겨받은 사람도 남을 관리자로 적어서는 저장하지 못한다.
  assert.equal(code(() => api.setup.apply(swapped, former)), 'denied');
  assert.equal(code(() => api.setup.apply(doc({ name: '바꾼 이름' }), former)), 'denied');
  assert.equal(code(() => api.setup.apply(doc({ name: '바꾼 이름' }), next)), 'admin');
  // 넘겨받은 사람이 자기를 관리자로 저장하면 반영되고, 로그인부터 다시 연다.
  assert.deepEqual(api.setup.apply(swapped, next), { ok: true, reload: true, handover: true });
  assert.equal(api.readConfig().members.get('teacher@school.example').role, 'admin');
  assert.equal(api.readConfig().members.get('admin@school.example').role, 'teacher');
  assert.equal(api.setupFields(next).handover, undefined);
  // 앞 설정으로 되돌려 관리자를 도로 바꾸지는 못한다.
  assert.equal(code(() => api.setup.restore(next)), 'admin');
});

test('로그인한 뒤에는 학교 식별자·도메인·관리자를 바꿔 자료가 갈리게 두지 않는다', () => {
  const pc = fresh(); const api = pc.open();
  api.setup.apply(doc(), null);
  // 아직 아무도 로그인하지 않았으면 잘못 적은 식별자를 고칠 수 있다.
  assert.equal(code(() => api.setup.apply(doc({ schoolId: 'example_school_2' }), null)), 'ok');
  api.setup.markUsed();
  assert.equal(code(() => api.setup.apply(doc({ schoolId: 'other_school' }), null)), 'school');
  const admin = adminOf(api);
  assert.equal(code(() => api.setup.apply(doc({ schoolId: 'other_school' }), admin)), 'school');
  assert.equal(code(() => api.setup.apply(doc({ schoolId: 'example_school_2', clientId: 'other.apps.googleusercontent.com' }), admin)), 'client');
  const swapped = doc({ schoolId: 'example_school_2', members: [{ email: 'teacher@school.example', role: 'admin' }, { email: 'admin@school.example', role: 'teacher' }] });
  assert.equal(code(() => api.setup.apply(swapped, admin)), 'admin');
  // 관리자가 아닌 사람, 다른 학교 사람의 요청은 받지 않는다.
  assert.equal(code(() => api.setup.apply(doc({ schoolId: 'example_school_2' }), { ...admin, email: 'teacher@school.example' })), 'denied');
  assert.equal(code(() => api.setup.apply(doc({ schoolId: 'example_school_2' }), { ...admin, school: 'x' })), 'denied');
  // 양식에 없는 값(비밀값, 고정 식별자)은 받지 않는다.
  assert.equal(code(() => api.setup.apply({ ...doc({ schoolId: 'example_school_2' }), clientSecret: 'fixture-secret-000000' }, admin)), 'shape');
  assert.equal(code(() => api.setup.apply(doc({ schoolId: 'example_school_2', domain: 'outside.example' }), admin)), 'config');
  assert.equal(api.readConfig().school, policy(doc({ schoolId: 'example_school_2' })).school);
});

test('학교 담당자가 설치한 설정 파일이 있으면 그 파일을 쓰고 고친다', () => {
  const pc = fresh();
  fs.writeFileSync(pc.configFile, JSON.stringify(doc()));
  const api = pc.open(); const admin = adminOf(api);
  assert.equal(api.setup.current().source, 'file');
  // 로그인 없이는 설치된 파일을 바꾸지 못한다.
  assert.equal(code(() => api.setup.apply(doc({ name: '다른 이름' }), null)), 'denied');
  assert.equal(api.setupFields(null), null);
  const more = doc({ members: [...doc().members, { email: 'new@school.example', role: 'teacher' }] });
  assert.deepEqual(api.setup.apply(more, admin), { ok: true, reload: false });
  assert.equal(JSON.parse(fs.readFileSync(pc.configFile, 'utf8')).members.length, 3);
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(pc.configFile), 'school-login.previous.json'), 'utf8')).members.length, 2);
  assert.equal(fs.existsSync(path.join(pc.userData, 'school-setup.bin')), false);
  api.setup.restore(admin);
  assert.equal(api.readConfig().members.size, 2);
  // 비밀값이 든 별도 설정 파일은 양식으로 덮어쓰지 않는다.
  fs.writeFileSync(pc.configFile, JSON.stringify({ ...doc(), clientSecret: 'fixture-secret-000000' }));
  assert.equal(code(() => api.setup.apply(more, admin)), 'custom');
  assert.equal(JSON.parse(fs.readFileSync(pc.configFile, 'utf8')).clientSecret, 'fixture-secret-000000');
});

test('잠긴 설정 파일은 바꾸지 못했다고 알리고 원래 내용을 지킨다', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const pc = fresh();
  fs.writeFileSync(pc.configFile, JSON.stringify(doc()));
  const api = pc.open(); const admin = adminOf(api);
  fs.chmodSync(path.dirname(pc.configFile), 0o555);
  try {
    assert.equal(code(() => api.setup.apply(doc({ name: '바꾼 이름' }), admin)), 'locked');
    assert.equal(JSON.parse(fs.readFileSync(pc.configFile, 'utf8')).name, '예시초등학교');
  } finally { fs.chmodSync(path.dirname(pc.configFile), 0o755); }
});

test('다른 PC에서 받은 설정 파일을 가져오면 프로그램 안에 보관한다', () => {
  const pc = fresh(); const api = pc.open();
  const file = path.join(pc.dir, 'school-login.json');
  fs.writeFileSync(file, '\uFEFF' + JSON.stringify(doc()));
  assert.deepEqual(api.setup.importFile(file), { ok: true });
  assert.equal(pc.open().readConfig().members.size, 2);
  // 같은 학교의 새 명단으로는 바꿀 수 있고, 로그인한 뒤 다른 학교 파일로는 바꾸지 못한다.
  api.setup.markUsed();
  fs.writeFileSync(file, JSON.stringify(doc({ members: [...doc().members, { email: 'new@school.example', role: 'teacher' }] })));
  api.setup.importFile(file);
  assert.equal(api.readConfig().members.size, 3);
  assert.equal(api.setup.previous().members.length, 2);
  fs.writeFileSync(file, JSON.stringify(doc({ schoolId: 'other_school' })));
  assert.equal(code(() => api.setup.importFile(file)), 'school');
  fs.writeFileSync(file, '{"members":[]}');
  assert.equal(code(() => api.setup.importFile(file)), 'config');
  assert.equal(code(() => api.setup.importFile(path.join(pc.dir, 'none.json'))), 'read');
  assert.equal(api.readConfig().members.size, 3);
});

test('암호화 보관을 쓸 수 없는 PC에서는 저장하지 못했다고 알리고, 설정 없는 상태로 열린다', () => {
  const pc = fresh();
  const api = createLogin({ configFile: pc.configFile, userData: pc.userData, storage: { isEncryptionAvailable: () => false } });
  assert.equal(api.readConfig(), null);
  assert.equal(code(() => api.setup.apply(doc(), null)), 'storage');
  assert.equal(api.readConfig(), null);
});
