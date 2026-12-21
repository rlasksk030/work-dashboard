// 미리보기 화면 파일을 exe용 app/index.html로 옮기면서 CSP(콘텐츠 보안 정책)를 넣습니다.
// 사용: node tools/sync-index.cjs <미리보기 index.html 경로>
const fs = require('node:fs'), path = require('node:path');
const src = process.argv[2]; if (!src) { console.error('경로를 주세요'); process.exit(1); }
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com",
  "font-src 'self' data: https://cdn.jsdelivr.net https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://*.googleapis.com https://*.supabase.co",
  "frame-src 'self' https://docs.google.com/forms/",
  "object-src 'none'",
  "base-uri 'none'"
].join('; ');
let html = fs.readFileSync(src, 'utf8').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, '');
html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
if (!html.includes('Content-Security-Policy')) { console.error('CSP를 넣지 못했어요'); process.exit(1); }
fs.writeFileSync(path.join(__dirname, '..', 'app', 'index.html'), html);
console.log('app/index.html 갱신 (CSP 포함)');
