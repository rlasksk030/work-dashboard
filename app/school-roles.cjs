'use strict';

// 학교 명단은 읽기 전용입니다. 이 Windows 사용자에서 바꾼 권한만 별도로 보관합니다.
function directory(cfg, store) {
  const saved = store.read();
  if (saved && (saved.school !== cfg.school || !Array.isArray(saved.changes))) throw Error();
  const members = new Map();
  for (const [email, base] of cfg.members) members.set(email, { ...base });
  const seen = new Set();
  for (const change of saved?.changes || []) {
    const { email, subject, original, role } = change;
    if (seen.has(email) || !['teacher','admin'].includes(role)) throw Error();
    seen.add(email);
    const member = members.get(email);
    // 외부에서 명단의 주소·고정 식별자·기본 역할을 바꾸면 이전 지정이 따라가지 않습니다.
    if (member && member.subject === subject && member.role === original) member.role = role;
  }
  return members;
}

function roles(cfg, store, user) {
  if (!cfg || cfg.school !== user.school || cfg.clientId !== user.clientId || !(user.expires > Date.now())) throw Error();
  const members = directory(cfg, store);
  const current = members.get(user.email);
  if (!current || (current.subject && current.subject !== user.subject)) throw Error();

  function manage(op, target, expected) {
    if (current.role !== 'admin' || user.role !== 'admin') throw Error();
    const roster = () => ({ members:Array.from(members, ([email, {role}]) => ({email,role})) });
    if (op === 'list') return roster();
    const other = members.get(target);
    if (!other || target === user.email || other.role !== expected) throw Error();
    if (op === 'grant' && other.role === 'teacher') other.role = 'admin';
    else if (op === 'revoke' && other.role === 'admin') other.role = 'teacher';
    else if (op === 'transfer') {
      other.role = 'admin';
      current.role = 'teacher';
    } else throw Error();
    if (![...members.values()].some(m => m.role === 'admin')) throw Error();

    // 한 번의 원자적 교체로 인계합니다. 저장 실패 시 현재 세션 권한도 그대로입니다.
    const changes = [];
    for (const [email, {role, subject}] of members) {
      const original = cfg.members.get(email).role;
      if (role !== original) changes.push({email, original, subject, role});
    }
    store.write({school:cfg.school, changes});
    if (current.role !== 'admin') return { transferred:true };
    return roster();
  }
  return { role:current.role, manage };
}
module.exports = { roles };
