'use strict';
// 학교 서버 관리용 토큰은 메인 화면과 분리하고, 창을 닫을 때 즉시 폐기한다.
const {randomUUID}=require('node:crypto');
async function readToken(parent,BrowserWindow,signal){
  const w=new BrowserWindow({parent,modal:true,width:480,height:350,show:false,resizable:false,
    autoHideMenuBar:true,title:'학교 서버 설정 권한',webPreferences:{partition:'wd-setup-'+randomUUID(),
    sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:false,spellcheck:false}});
  const c=w.webContents;
  c.setWindowOpenHandler(()=>({action:'deny'}));
  c.on('will-navigate',e=>e.preventDefault());
  const close=()=>{if(!w.isDestroyed())w.destroy()};
  const cancelled=new Promise(resolve=>w.once('closed',()=>resolve('')));
  signal.addEventListener('abort',close,{once:true});
  try{
    if(signal.aborted)return '';
    const html='<!doctype html><html lang="ko"><meta charset="utf-8">'+
     '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'">'+
     '<style>body{font:15px/1.65 system-ui;margin:22px;color:#263b53}input{display:block;box-sizing:border-box;width:100%;padding:10px;margin:6px 0 16px}button{padding:10px 16px;border:1px solid #adbdca;background:white;border-radius:4px}#go{background:#395875;color:white;float:right}</style>'+
     '<label>학교 조직에만 발급한 임시 관리 토큰<input id="pat" type="password" maxlength="260" autocomplete="off" placeholder="sbp_fc…" spellcheck="false"></label>'+
     '<p>조직 조회와 새 서버 설정에 한 번 사용해요. 앱에 저장하지 않아요. 설정을 마치면 Supabase에서 바로 폐기하세요.</p>'+
     '<button id="stop">취소</button><button id="go">무료 조직 확인</button></html>';
    await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
    w.show();
    return await Promise.race([cancelled,c.executeJavaScript('('+function(){
      const input=document.getElementById('pat');
      input.focus();
      return new Promise(resolve=>{
        const done=ok=>{const v=input.value.trim();input.value='';resolve(ok?v:'')};
        document.getElementById('go').onclick=()=>done(true);
        document.getElementById('stop').onclick=()=>done(false);
        document.onkeydown=e=>{if(e.key==='Escape')done(false);if(e.key==='Enter'&&e.target===input)done(true)};
      });
    }.toString()+')()')]);
  }catch{return ''}
  finally{signal.removeEventListener('abort',close);close()}
}
module.exports={readToken};
