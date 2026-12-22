'use strict';
// 기존 학교 배포판과 별도인 Windows 단일 실행 파일. 자동 배포와 자동 업데이트에 참가하지 않는다.
const base=require('./electron-builder.json');
module.exports={
 ...base,
 appId:base.appId+'.schoolwizard',
 productName:'업무 대시보드 설치 마법사',
 directories:{...base.directories,output:'wizard-dist'},
 extraMetadata:{schoolWizard:true},
 win:{icon:base.win.icon,target:[{target:'portable',arch:['x64']}]},
 portable:{artifactName:'work-dashboard-school-wizard.exe',requestExecutionLevel:'user'},
 publish:null
};
