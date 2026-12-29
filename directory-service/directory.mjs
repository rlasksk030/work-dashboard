// All data except an authenticated teacher's own connection remains server-side.
const valid=(ok)=>{if(!ok)throw Error('invalid')};
const mail=/^[a-z0-9._%+-]+@[a-z0-9.-]+$/;
export async function directory(input,identity,rpc,send=fetch){
 const {op,proof,nonce}=input;
 valid(['register','merge','find'].includes(op)&&typeof proof==='string'&&proof.length<8192&&/^[A-Za-z0-9_-]{43}$/.test(nonce));
 const c=await identity(proof),actor=c.email?.toLowerCase();
 valid(c.email_verified===true&&c.hd&&typeof c.sub==='string'&&c.sub&&c.nonce===nonce&&
  mail.test(actor)&&actor.endsWith('@'+c.hd)&&!['gmail.com','googlemail.com'].includes(c.hd));
 const ticket={actor,proof_id:nonce};
 if(op==='find')return rpc(ticket);
 const {doc,client,session,addresses}=input,s=doc.server;
 valid(/^[a-z0-9]{20}$/.test(s.project)&&/^sb_publishable_[A-Za-z0-9_-]{12,150}$/.test(s.key)&&
  /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s.schoolId)&&
  doc.domain===c.hd&&doc.members?.length===1&&doc.members[0].role==='admin'&&doc.members[0].email===actor&&
  doc.clientId===client.id&&/^[\w-]{1,200}\.apps\.googleusercontent\.com$/.test(client.id)&&
  /^[A-Za-z0-9._~-]{12,256}$/.test(client.secret)&&typeof session==='string'&&session.length<8192&&
  Array.isArray(addresses)&&addresses.length<=2000&&new Set(addresses).size===addresses.length&&
  addresses.every(x=>typeof x==='string'&&x.length<=254&&mail.test(x)&&x.endsWith('@'+c.hd)&&x!==actor&&x!==doc.sheets?.sharedDriveManager));
 // Only the school's own Supabase endpoint receives its temporary session.
 async function school(path){
  const res=await send('https://'+s.project+'.supabase.co/'+path,{headers:{apikey:s.key,Authorization:'Bearer '+session},
    redirect:'error',signal:AbortSignal.timeout(9000)});
  valid(res.ok);return res.json();
 }
 const user=await school('auth/v1/user');
 valid(/^[a-f0-9-]{36}$/.test(user.id)&&user.email?.toLowerCase()===actor&&user.email_confirmed_at&&
   user.app_metadata?.provider==='google'&&!user.is_anonymous&&user.identities?.some(x=>x.provider==='google'&&x.identity_data?.sub===c.sub));
 const rows=await school('rest/v1/wd_members?select=school_id,active,staff_role&user_id=eq.'+user.id);
 valid(rows.length===1&&rows[0].active===true&&rows[0].staff_role==='admin'&&rows[0].school_id===s.schoolId);
 // No session, login proof, Google user id or staff roster in the encrypted packet.
 const args={...ticket,site:s.project,mailboxes:addresses,bundle:{doc,client}};
 if(op==='merge'){
  if(input.keepSettings===true)args.bundle.keepSettings=true;
  const {edits}=input, allowed=new Set(addresses),seen=new Set(),ids=new Set();
  valid(Array.isArray(edits)&&edits.length<=4000);
  args.edits=edits.map(({id,mail:address,adding})=>{
   valid(typeof id==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)&&!ids.has(id)&&
    typeof address==='string'&&address.length<=254&&mail.test(address)&&address.endsWith('@'+c.hd)&&address!==actor&&
    !seen.has(address)&&adding===allowed.has(address));
   seen.add(address);ids.add(id);
   return {id,mail:address,adding};
  });
 }
 return rpc(args);
}
