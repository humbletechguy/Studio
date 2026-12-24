import {URL as BASE,KEY} from '../../config.js';
import {decryptCredentials} from '../../lib/google-crypto.js';

export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 const auth=req.headers.authorization;
 if(typeof auth!=='string'||!auth.startsWith('Bearer '))return res.status(401).json({error:'Sign in first'});
 const service=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!service)return res.status(503).json({error:'Google connection unavailable'});
 const request=(url,options={})=>fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(10000)});
 try{
  const check=await request(BASE+'/auth/v1/user',{headers:{apikey:KEY,Authorization:auth}});
  if(!check.ok)return res.status(401).json({error:'Sign in again'});
  const user=await check.json();
  if(typeof user.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id))return res.status(401).json({error:'Sign in again'});
  const headers={apikey:service,Authorization:'Bearer '+service,Accept:'application/json'};
  const url=BASE+'/rest/v1/studio_google_credentials?user_id=eq.'+encodeURIComponent(user.id);
  const lookup=await request(url,{headers});
  if(!lookup.ok)return res.status(503).json({error:'Unable to read Google connection'});
  const rows=await lookup.json();
  if(!Array.isArray(rows)||rows.length>1)return res.status(503).json({error:'Unable to read Google connection'});
  if(!rows.length)return res.status(200).json({connected:false});
  const row=rows[0],tokens=decryptCredentials(user.id,row);
  if(typeof tokens.refreshToken!=='string'||!tokens.refreshToken)return res.status(503).json({error:'Unable to read Google connection'});
  const revoke=await request('https://oauth2.googleapis.com/revoke',{
   method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({token:tokens.refreshToken})
  });
  if(!revoke.ok){
   const failure=await revoke.json().catch(()=>({}));
   if(revoke.status!==400||failure.error!=='invalid_token')return res.status(502).json({error:'Google revocation failed; retry disconnect'});
  }
  const removed=await request(url+'&iv=eq.'+encodeURIComponent(row.iv),{method:'DELETE',headers:{...headers,Prefer:'return=representation'}});
  if(!removed.ok)return res.status(503).json({error:'Unable to remove Google connection; retry disconnect'});
  const deleted=await removed.json();
  if(!Array.isArray(deleted)||deleted.length>1)return res.status(503).json({error:'Unable to verify disconnect'});
  if(!deleted.length){
   const latest=await request(url,{headers});
   if(!latest.ok)return res.status(503).json({error:'Unable to verify disconnect'});
   const remaining=await latest.json();
   if(!Array.isArray(remaining)||remaining.length)return res.status(409).json({error:'Google connection changed; retry disconnect'});
  }
  res.setHeader('Set-Cookie','__Host-studio_google=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  return res.status(200).json({connected:false});
 }catch{return res.status(503).json({error:'Unable to disconnect Google; retry'})}
}
