'use strict';
// 화면 검사는 본체 없이 화면만 띄우므로, 화면이 부르는 연결 통로(ipc) 가운데 검사가 준비하지 않은 것이 있다.
// 일부러 준비하지 않은 통로는 검사 파일이 이름을 적어 둔다. 적어 두지 않은 통로가 준비되지 않은 채 불리면
// (통로 이름이 바뀌었거나 가상 연결을 빠뜨렸을 때) 검사가 통과로 끝나지 않게 한다.
const skipped=new Set(),missing=new Set();
let on=false;
module.exports=function guard(list=[]){
  for(const name of list)skipped.add(name);
  if(on)return;
  on=true;
  const {app}=require('electron');
  const error=console.error,exit=app.exit.bind(app);
  console.error=(...args)=>{
    const m=/No handler registered for '([^']+)'/.exec(args.map(String).join(' '));
    if(m&&!skipped.has(m[1]))missing.add(m[1]);
    return error.apply(console,args);
  };
  app.exit=code=>{
    if(missing.size)error('FAIL 준비되지 않은 연결 통로가 불렸어요: '+[...missing].join(', '));
    return exit(missing.size?1:code);
  };
};
