'use strict';
const base=require('./electron-builder.json');
// 마법사에는 정식판의 업무 화면, 자료, OCR 엔진을 넣지 않는다.
module.exports={
 appId:base.appId+'.schoolwizard',
 productName:'업무 대시보드 설치 마법사',
 directories:{output:'wizard-dist',buildResources:'build'},
 extraMetadata:{name:'work-dashboard-wizard',main:'wizard/main.cjs',version:'0.7.4',schoolWizard:true,
   productName:'업무 대시보드 설치 마법사'},
 files:['wizard/**/*','!wizard/school-token.cjs','package.json','supabase/migrations/*.sql','app/fonts/*',
  'app/school-login.cjs','app/school-team.cjs','app/school-extras.cjs','app/school-apply.cjs',
  '!node_modules/onnxruntime-web/**/*','!node_modules/onnxruntime-common/**/*','!node_modules/pdfjs-dist/**/*','!node_modules/@tesseract.js-data/**/*','!node_modules/tesseract.js-core/**/*'],
 asar:true,
 win:{icon:base.win.icon,target:[{target:'portable',arch:['x64']}]},
 portable:{artifactName:'work-dashboard-school-wizard.exe',requestExecutionLevel:'user'},
 publish:null
};
