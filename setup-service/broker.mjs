// Separate developer project. No database, files, analytics or request logging.
export const redirect='http://localhost:57431/wd/setup';
function reply(status,body={ok:false}){
 return Response.json(body,{status,headers:{'cache-control':'no-store','referrer-policy':'no-referrer',
  'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"}});
}
export async function broker(req,id,secret,send=fetch){
 try{
  const url=new URL(req.url);
  const configured=typeof id==='string'&&/^[a-z0-9_-]{16,100}$/i.test(id)&&
   typeof secret==='string'&&/^[!-~]{16,512}$/.test(secret);
  if(url.search||req.headers.has('origin')||req.headers.has('cookie'))return reply(400);
  if(req.method==='GET'&&url.pathname.endsWith('/setup-oauth/status'))
   return reply(200,{protocol:1,ready:configured,...(configured?{client_id:id,redirect_uri:redirect}:{})});
  if(req.method!=='POST'||!url.pathname.endsWith('/setup-oauth/exchange'))return reply(404);
  if(!configured)return reply(503);
  const size=Number(req.headers.get('content-length'));
  if(req.headers.get('content-type')!=='application/json'||!Number.isInteger(size)||size<1||size>2048)return reply(400);
  const data=await req.json();
  if(Object.keys(data).sort().join(',')!=='code,verifier'||typeof data.code!=='string'||
   !/^[\w.~+-]{8,1024}$/.test(data.code)||typeof data.verifier!=='string'||!/^[\w-]{43}$/.test(data.verifier))return reply(400);
  // The provider authenticates the single-use grant and PKCE verifier. No arbitrary redirect or refresh.
  const response=await send('https://api.supabase.com/v1/oauth/token',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{Authorization:'Basic '+btoa(id+':'+secret),'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({grant_type:'authorization_code',code:data.code,code_verifier:data.verifier,redirect_uri:redirect})});
  if(!response.ok)return reply(403);
  const {access_token,expires_in,scope,project_refs}=await response.json();
  if(typeof access_token!=='string'||!/^[!-~]{20,8192}$/.test(access_token)||!(Number.isInteger(expires_in)&&expires_in>0)||
   typeof scope!=='string'||!(project_refs===null||Array.isArray(project_refs)&&project_refs.every(x=>typeof x==='string'&&/^[a-z0-9]{20}$/.test(x))))return reply(502);
  return reply(200,{access_token,expires_in,scope,project_refs});
 }catch{return reply(400)}
}
