'use strict';
// Windows 시험기에서만 실제 OS 알림을 호출한다. 한 건이라는 가상 숫자만 전달한다.
const {app,Notification}=require('electron');
const {notifier}=require('../app/school-extras.cjs');
const path=require('node:path');
if(process.platform!=='win32'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Windows CI only');
app.setPath('userData',require('node:fs').mkdtempSync(path.join(app.getPath('temp'),'dashboard-alert-')));
app.setAppUserModelId('kr.school.workdashboard');
let alert;
app.whenReady().then(()=>{
 if(!Notification.isSupported()){console.log('NOTIFICATION UNAVAILABLE');app.exit(0);return}
 const notify=notifier({show:options=>{
   alert=new Notification(options);
   alert.once('show',()=>{console.log('NOTIFICATION SHOW EVENT');alert.close();app.exit(0)});
   alert.once('failed',()=>{console.log('NOTIFICATION OS REFUSED');app.exit(0)});
   alert.show();return true;
 }});
 if(!notify(1))throw Error('notifier');
 console.log('NOTIFICATION REQUESTED');
 setTimeout(()=>{console.log('NOTIFICATION NO DISPLAY EVENT');app.exit(0)},7000);
}).catch(()=>app.exit(1));
