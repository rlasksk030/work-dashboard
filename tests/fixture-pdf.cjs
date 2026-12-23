'use strict';
// 검사용 가상 PDF. 글꼴을 넣지 않고 한국어 표준 글자표(UniKS-UCS2-H)만 가리킵니다. 옛 한글 프로그램이 만든 PDF가 이런 꼴이라,
// 설치판에 한국어 글자표(cmaps)가 함께 들어 있는지까지 확인할 수 있습니다. 이름과 내용은 모두 지어낸 것입니다.
function plainPdf(){
  const hex=t=>'<'+[...t].map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('')+'>';
  const xs=[60,180,300,535],ys=[760,730,700,670],cells=[['성명','직위','담당 업무'],['김가람','교사','교육과정, 학사 일정'],['이나래','주무관','예산, 지출']];
  let body='0.8 w\n';
  for(const y of ys)body+=`${xs[0]} ${y} m ${xs[3]} ${y} l S\n`;
  for(const x of xs)body+=`${x} ${ys[0]} m ${x} ${ys[3]} l S\n`;
  body+='BT /F1 11 Tf 60 790 Td '+hex('예시초등학교 업무분장표')+' Tj ET\n';
  cells.forEach((row,r)=>row.forEach((t,c)=>{body+=`BT /F1 11 Tf ${xs[c]+6} ${ys[r]-20} Td ${hex(t)} Tj ET\n`}));
  const objs=['<</Type/Catalog/Pages 2 0 R>>','<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 7 0 R>>',
    '<</Type/Font/Subtype/Type0/BaseFont/HYGoThic-Medium/Encoding/UniKS-UCS2-H/DescendantFonts[5 0 R]>>',
    '<</Type/Font/Subtype/CIDFontType0/BaseFont/HYGoThic-Medium/CIDSystemInfo<</Registry(Adobe)/Ordering(Korea1)/Supplement 2>>/FontDescriptor 6 0 R/DW 1000>>',
    '<</Type/FontDescriptor/FontName/HYGoThic-Medium/Flags 4/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 880/Descent -120/CapHeight 700/StemV 80>>',
    `<</Length ${body.length}>>\nstream\n${body}endstream`];
  let out='%PDF-1.4\n';const at=[];
  objs.forEach((o,i)=>{at.push(out.length);out+=`${i+1} 0 obj\n${o}\nendobj\n`});
  const xref=out.length;
  out+=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`+at.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<</Size ${objs.length+1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out,'latin1'));
}
const plainRows=[['성명','직위','담당업무'],['김가람','교사','교육과정,학사일정'],['이나래','주무관','예산,지출']];
module.exports={plainPdf,plainRows};
