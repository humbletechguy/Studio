import {URL as BASE} from '../config.js';
import {encryptCredentials,decryptCredentials} from './google-crypto.js';

const requiredScope='https://www.googleapis.com/auth/drive.file';
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export class GoogleReconnectRequired extends Error {
 constructor(){super('Google authorization must be renewed');this.name='GoogleReconnectRequired'}
}
// Server-only. Callers must supply the authenticated Studio user's ID, never a client-selected owner.
export async function getGoogleAccessToken(userId){
 if(!validId(userId))throw new Error('Invalid credential owner');
 const service=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const id=process.env.GOOGLE_CLIENT_ID,secret=process.env.GOOGLE_CLIENT_SECRET;
 if(!service||!id||!secret)throw new Error('Google connection unavailable');
 const headers={apikey:service,Authorization:'Bearer '+service,Accept:'application/json'};
 const url=BASE+'/rest/v1/studio_google_credentials?user_id=eq.'+encodeURIComponent(userId);
 const request=(url,options={})=>fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(10000)});
 async function read(){
  const r=await request(url,{headers});
  if(!r.ok)throw new Error('Credential lookup failed');
  const rows=await r.json();
  if(!Array.isArray(rows)||rows.length>1)throw new Error('Credential lookup failed');
  if(!rows.length)throw new GoogleReconnectRequired();
  return rows[0];
 }
 function decode(row){
  const t=decryptCredentials(userId,row);
  if(typeof t.accessToken!=='string'||!t.accessToken||typeof t.refreshToken!=='string'||!t.refreshToken||!Number.isFinite(t.expiresAt)||typeof t.scope!=='string'||!t.scope.split(/\s+/).includes(requiredScope))throw new GoogleReconnectRequired();
  return t;
 }
 for(let attempt=0;attempt<3;attempt++){
  const row=await read(),old=decode(row);
  if(old.expiresAt>Date.now()+60000)return old.accessToken;
  const response=await request('https://oauth2.googleapis.com/token',{
   method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
   body:new URLSearchParams({client_id:id,client_secret:secret,grant_type:'refresh_token',refresh_token:old.refreshToken})
  });
  if(!response.ok){
   const failure=await response.json().catch(()=>({}));
   if(failure.error==='invalid_grant'){
    const latest=await read();
    if(latest.iv!==row.iv)continue;
    throw new GoogleReconnectRequired();
   }
   throw new Error('Google token refresh failed');
  }
  const t=await response.json();
  const scope=t.scope??old.scope;
  if(typeof t.access_token!=='string'||!t.access_token||typeof t.token_type!=='string'||t.token_type.toLowerCase()!=='bearer'||!Number.isFinite(t.expires_in)||t.expires_in<=0||typeof scope!=='string'||!scope.split(/\s+/).includes(requiredScope))throw new Error('Invalid Google refresh response');
  if(t.refresh_token!==undefined&&(typeof t.refresh_token!=='string'||!t.refresh_token))throw new Error('Invalid Google refresh response');
  const next={accessToken:t.access_token,refreshToken:t.refresh_token??old.refreshToken,expiresAt:Date.now()+t.expires_in*1000,scope};
  const envelope=encryptCredentials(userId,next);
  const saved=await request(url+'&iv=eq.'+encodeURIComponent(row.iv),{
   method:'PATCH',headers:{...headers,'Content-Type':'application/json',Prefer:'return=representation'},
   body:JSON.stringify({...envelope,expires_at:new Date(next.expiresAt).toISOString(),updated_at:new Date().toISOString()})
  });
  if(!saved.ok)throw new Error('Credential update failed');
  const rows=await saved.json();
  if(Array.isArray(rows)&&rows.length===0)continue;
  if(!Array.isArray(rows)||rows.length!==1||!Object.keys(envelope).every(k=>rows[0][k]===envelope[k]))throw new Error('Credential update failed');
  return next.accessToken;
 }
 throw new Error('Concurrent Google credential update; retry');
}
