'use strict';
// 학교 서버 관리용 토큰은 메인 화면과 분리하고, 창을 닫을 때 즉시 폐기한다.
const {randomUUID}=require('node:crypto');
async function readToken(parent,BrowserWindow,signal,openTokens){
  const w=new BrowserWindow({parent,modal:true,width:520,height:560,show:false,resizable:false,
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
     '<button id="get">Supabase 임시 권한 발급 열기 ↗</button>'+
     '<p>담당자 본인 계정에서 학교 조직 하나만 고르고 기간은 가장 짧게 정하세요. 전체 계정 권한은 선택하지 마세요.</p>'+
     '<p>본인 프로필·조직·멤버 조회, 프로젝트 조회와 생성, 인증 설정, DB 조회와 변경, 공개 키 조회와 생성 권한이 필요합니다.</p>'+
     '<label>학교 조직에만 발급한 임시 관리 토큰<input id="pat" type="password" maxlength="260" autocomplete="off" placeholder="sbp_fc…" spellcheck="false"></label>'+
     '<p>학교 서버 설정에 한 번만 사용해요. 앱에 저장하지 않아요. 설정을 마치면 Supabase에서 바로 폐기하세요.</p>'+
     '<button id="stop">취소</button><button id="go">소유자 확인</button></html>';
    await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
    if(signal.aborted||w.isDestroyed())return '';
    // 외부 주소를 화면에서 받지 않고 등록된 발급 페이지 한 곳만 연다.
    c.setWindowOpenHandler(({url})=>{
      if(!signal.aborted&&url==='https://supabase.com/dashboard/account/tokens')
        openTokens().catch(()=>{if(!w.isDestroyed())w.setTitle('브라우저를 열지 못했어요. Supabase의 Access Tokens에서 확인하세요.')});
      return {action:'deny'};
    });
    w.show();
    return await Promise.race([cancelled,c.executeJavaScript('('+function(){
      const input=document.getElementById('pat');
      document.getElementById('get').onclick=()=>window.open('https://supabase.com/dashboard/account/tokens','_blank');
      input.focus();
      return new Promise(resolve=>{
        const done=ok=>{const v=input.value.trim();input.value='';resolve(ok?v:'')};
        const submit=()=>{
          if(!/^sbp_fc[a-zA-Z0-9_-]{20,250}$/.test(input.value.trim())){
            input.setCustomValidity('학교 조직에만 발급한 제한 토큰을 확인하세요.');input.reportValidity();return;
          }
          done(true);
        };
        input.oninput=()=>input.setCustomValidity('');
        document.getElementById('go').onclick=submit;
        document.getElementById('stop').onclick=()=>done(false);
        document.onkeydown=e=>{if(e.key==='Escape')done(false);if(e.key==='Enter'&&e.target===input)submit()};
      });
    }.toString()+')()')]);
  }catch{return ''}
  finally{signal.removeEventListener('abort',close);close()}
}
module.exports={readToken};
