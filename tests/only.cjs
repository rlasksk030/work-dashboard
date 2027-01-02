'use strict';
// WD_ONLY로 고른 사례만 돌린다. 고른 것이 이 검사에 없으면 한 건도 돌리지 않고 통과로 끝나므로, 그때는 멈추고 실패로 알린다.
exports.only=(cases,text=process.env.WD_ONLY)=>{
 const want=String(text||'').split(',').map(x=>x.trim()).filter(Boolean);
 if(!want.length)return [...cases];
 const unknown=want.filter(x=>!cases.some(c=>String(c)===x));
 if(unknown.length)throw Error('WD_ONLY='+text+': 이 검사에 없는 사례입니다('+unknown.join(', ')+'). 쓸 수 있는 값: '+cases.join(', '));
 return cases.filter(c=>want.includes(String(c)));
};
