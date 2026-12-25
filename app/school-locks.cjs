'use strict';
const { randomUUID } = require('node:crypto');

// 이 Windows 사용자 영역에 보관합니다. 다른 PC와 함께 보는 일은 school-safe.cjs가 맡습니다.
// 값은 목록에 담지 않으며 읽기 기록을 저장한 다음에만 반환합니다.
function access(store, user, op, input = {}) {
  const admin = user?.role === 'admin';
  if (!admin && user?.role !== 'teacher') throw Error();
  const data = store.read() || { items:[], log:[] };
  const item = data.items.find(x => x.id === input.id);
  if (op === 'list') return {
    items:data.items.map(({id,name,kind}) => ({id,name,kind})),
    log:admin ? data.log.slice(0,30) : []
  };
  if (op === 'show' || op === 'copy') {
    if (!item) throw Error();
    data.log.unshift({at:new Date().toISOString(), who:user.email, name:item.name, act:op === 'show' ? '보기' : '복사'});
    store.write(data);
    return { value:item.value };
  }
  if (!admin) throw Error();
  if (op === 'delete' && item) data.items.splice(data.items.indexOf(item),1);
  else if (op === 'saveAll') {
    // 자료 하나에서 읽은 여러 계정을 한 번에 넣습니다. 이름이 같은 것은 그대로 둡니다.
    const list = input.items, have = new Set(data.items.map(x => x.name));
    if (!Array.isArray(list) || !list.length || list.length > 200) throw Error();
    let put = 0;
    for (const x of list) {
      if (typeof x?.name !== 'string' || !x.name.trim() || x.name.length > 160 || typeof x.value !== 'string' || !x.value ||
          x.value.length > 2048 || !['공용 아이디','실 비밀번호','기타'].includes(x.kind)) throw Error();
      const name = x.name.trim();
      if (have.has(name)) continue;
      have.add(name);put++;
      data.items.push({ id:randomUUID(), name, kind:x.kind, value:x.value });
    }
    if (put) store.write(data);
    return { ok:true, put, skip:list.length - put };
  }
  else if (op === 'save') {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 160 ||
        typeof input.value !== 'string' || input.value.length > 2048) throw Error();
    if (input.id) {
      if (!item) throw Error();
      item.name = input.name.trim();
      if (input.value) item.value = input.value;
    } else {
      if (!input.value || !['공용 아이디','실 비밀번호','기타'].includes(input.kind)) throw Error();
      data.items.push({ id:randomUUID(), name:input.name.trim(), kind:input.kind, value:input.value });
    }
  } else throw Error();
  store.write(data);
  return { ok:true };
}
module.exports = { access };
