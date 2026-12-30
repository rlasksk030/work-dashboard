const { contextBridge, ipcRenderer, webUtils } = require('electron');
// 외부 창이나 시트를 닫은 뒤 Windows의 키보드 초점과 DOM의 초점이 달라질 수 있다.
// 글자나 선택 위치를 보내지 않고, 클릭의 기본 동작(커서 위치·드래그 선택)은 그대로 둔다.
// 창은 눌리는데 글만 안 써지는 상태도 있다: 확인 창이나 외부 브라우저를 다녀온 뒤, 창은 앞에 있는데 화면이 키보드를 받지 못한다.
// 글 쓰는 칸을 누른 뒤에도 화면이 초점을 얻지 못했으면 본체에 창을 다시 잡아 달라고 한다. 보내는 것은 신호 하나뿐이다.
let focusProbe=0;
window.addEventListener('pointerdown',e=>{
  if(!e.isTrusted||e.button!==0)return;
  const field=e.target.closest?.('textarea,input,[contenteditable=true]');
  if(!field||field.disabled||field.readOnly||(field.tagName==='INPUT'&&!/^(text|email|search|tel|url|password|number)$/.test(field.type)))return;
  ipcRenderer.send('dash:input-focus');
  requestAnimationFrame(()=>{
    if(field.isConnected&&document.activeElement===document.body&&field.getClientRects().length)field.focus({preventScroll:true});
  });
  clearTimeout(focusProbe);
  focusProbe=setTimeout(()=>{if(field.isConnected&&!document.hasFocus())ipcRenderer.send('dash:input-focus',true)},150);
},true);
contextBridge.exposeInMainWorld('dashApp', {
  isDesktop: true,
  account: ipcRenderer.sendSync('school:state'),
  login: restore => ipcRenderer.invoke('school:login', restore === true),
  setupFields: () => ipcRenderer.invoke('school:setup-fields'),
  // 학교 설정을 프로그램 안에 보관하고 바꿉니다(불러오기·적용·되돌리기·파일 가져오기·적다 만 칸 보관).
  setup: (op, input) => ipcRenderer.invoke('school:setup', op, input),
  workLocal: () => ipcRenderer.invoke('school:work-local'),
  carry: () => ipcRenderer.invoke('dash:carry'),
  desktopSettings: () => ipcRenderer.invoke('school:desktop-settings'),
  onSession: cb => ipcRenderer.on('school:session',(_,status)=>cb(status)),
  holdInputs: values => ipcRenderer.send('school:draft',values),
  resumeInputs: () => ipcRenderer.invoke('school:resume'),
  localAgenda: () => ipcRenderer.invoke('school:local-agenda'),
  cancelLogin: () => ipcRenderer.send('school:cancel'),
  logout: (wipe, chooseAccount) => ipcRenderer.invoke('school:logout', wipe === true, chooseAccount === true),
  neis: refresh => ipcRenderer.invoke('school:neis',refresh===true),
  findSchool: (name,office) => ipcRenderer.invoke('school:find-school',{name,office}),
  openSnip: () => ipcRenderer.invoke('dash:snip'),
  readCapture: (pixels,width,height,latin) => ipcRenderer.invoke('dash:read-capture',pixels,width,height,latin===true),
  readNote: (pixels,width,height) => ipcRenderer.invoke('dash:read-note',pixels,width,height),
  openOZ: async file => {
    try {
      const p=webUtils.getPathForFile(file);
      return p ? await ipcRenderer.invoke('dash:open-oz',p) : 'invalid';
    } catch { return 'failed' }
  },
  readBudget: (pixels,width,height,work) => ipcRenderer.invoke('dash:read-budget',pixels,width,height,work===true),
  readTable: (pixels,width,height) => ipcRenderer.invoke('dash:read-table',pixels,width,height),
  readPdf: bytes => ipcRenderer.invoke('dash:read-pdf',bytes),
  notify: count => ipcRenderer.invoke('school:notify',count),
  onBell: cb => ipcRenderer.on('school:bell',()=>cb()),
  morning: input => ipcRenderer.invoke('school:morning',input),
  onToday: cb => ipcRenderer.on('school:today',()=>cb()),
  team: (op,input) => ipcRenderer.invoke('school:team',op,input),
  onTeamChange: cb => ipcRenderer.on('school:changed',()=>cb()),
  // 내 자료 맞추기: 내 할 일·메모를 본인 구글 드라이브에 두고 다른 PC와 맞춥니다. 켠 사람만 씁니다.
  own: (op, input) => ipcRenderer.invoke('own:sync', op, input),
  sheets: (op, input) => ipcRenderer.invoke('school:sheets', op, input),
  // 창 안의 구글 시트: 자리·보이기·확대만 알리고, 구글 화면의 내용은 대시보드 화면으로 오지 않습니다.
  embed: (op, input) => ipcRenderer.invoke('sheet:embed', op, input),
  onEmbed: cb => ipcRenderer.on('sheet:embed-state',(_,state)=>cb(state)),
  roles: (op, target, expected) => ipcRenderer.invoke('school:roles', op, target, expected),
  lock: (op, row) => ipcRenderer.invoke('school:lock', op, row),
  // 학교 기본 자료(업무배정표·비상연락망·학교 계정 안내). 파일은 본체가 암호화해 보관합니다.
  docs: (op, input) => ipcRenderer.invoke('school:docs', op, input),
  version: () => ipcRenderer.invoke('update:state').then(s => s.currentVersion),
  updateState: () => ipcRenderer.invoke('update:state'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  openFolder: p => ipcRenderer.invoke('dash:open-folder', p),
  openAI: url => ipcRenderer.invoke('dash:open-ai', url),
  saveFile: (name, text) => ipcRenderer.invoke('dash:save-file', name, text),
  onUpdate: cb => ipcRenderer.on('update:state', (_e, s) => cb(s))
});
