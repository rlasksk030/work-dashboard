'use strict';
const path=require('node:path');
const {read}=require('./school-setup.cjs');
const {registrations}=require('./school-cloud.cjs');
function match(files){
 if(!Array.isArray(files)||files.length!==2)throw Error('files');
 const found={};
 try{
  const pair=registrations(files);
  for(const file of files){
   const raw=JSON.parse(read(file,32768));
   const type=raw.installed?'installed':'web';
   if(found[type]||raw[type].client_id!==pair[type].id||raw[type].client_secret!==pair[type].secret||
     raw[type].project_id!==pair[type].project)throw Error();
   found[type]=file;
  }
  if(!found.installed||!found.web)throw Error();
  return {pair,found};
 }catch{throw Error('files')}
}
function describe(files){
 const {pair,found}=match(files);
 // Only ordinary download names. No paths, file contents or arbitrary renamed filenames in the renderer.
 const label=kind=>{
  const name=path.basename(found[kind]);
  const expected='client_secret_'+pair[kind].id;
  return name.startsWith(expected)&&/^(?: \(\d{1,4}\))?\.json$/i.test(name.slice(expected.length))?name:'직접 선택한 파일';
 };
 return {client:pair.installed,server:pair.web,files:found,labels:{installed:label('installed'),web:label('web')}};
}
function selectedPath(selection,kind){
 if(!selection||!['installed','web'].includes(kind))throw Error('files');
 const checked=describe([selection.files.installed,selection.files.web]);
 for(const k of ['client','server'])for(const f of ['project','id','secret'])
  if(checked[k][f]!==selection[k][f])throw Error('files');
 if(selection.files[kind]!==checked.files[kind])throw Error('files');
 return checked.files[kind];
}
module.exports={describe,selectedPath};
