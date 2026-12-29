import {createRemoteJWKSet,jwtVerify} from 'npm:jose@6.3.1';
import {directory} from './directory.mjs';
const keys=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const clientId='580946442343-7rc20kudjur3lp7oo65jq4u7k90pttnu.apps.googleusercontent.com';
async function identity(token:string){
 const {payload}=await jwtVerify(token,keys,{issuer:['accounts.google.com','https://accounts.google.com'],audience:clientId,
  algorithms:['RS256'],maxTokenAge:'3m',requiredClaims:['sub','exp','iat','email','email_verified','hd','nonce']});
 if(payload.azp&&payload.azp!==clientId)throw Error('azp');
 return payload;
}
async function rpc(args:object){
 const url=Deno.env.get('SUPABASE_URL'), key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
 const fn='edits' in args?'wd_lookup_v2':'wd_lookup_v1';
 const res=await fetch(url+'/rest/v1/rpc/'+fn,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
  redirect:'error',signal:AbortSignal.timeout(12000),body:JSON.stringify(args)});
 if(!res.ok)throw Error('db');
 return res.json();
}
Deno.serve(async req=>{
 const response=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
 if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))return response({},405);
 try{
  let bytes=0;
  const text=await new Response(req.body?.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({transform(chunk,controller){
   bytes+=chunk.byteLength;if(bytes>1900000)throw Error('size');controller.enqueue(chunk);
  }}))).text();
  return response(await directory(JSON.parse(text),identity,rpc));
 }catch{return response({error:'denied'},403)}
});