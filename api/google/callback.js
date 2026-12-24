import {createHmac,timingSafeEqual} from 'node:crypto';

const COOKIE='__Host-studio_google';
const scope='https://www.googleapis.com/auth/drive.file';
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));

// Step 5 replaces this fail-closed boundary with encrypted server-side storage.
// The owner must come exclusively from the verified initiation envelope.
async function persistTokens({userId,accessToken,refreshToken,expiresAt,scope}) {
 return false;
}

export function verifyState(cookie,state,secret,now=Date.now()){
 if(typeof cookie!=='string'||cookie.length>4096||typeof state!=='string')return null;
 const parts=cookie.split('.');
 if(parts.length!==2||!parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p)))return null;
 const [payload,signature]=parts;
 const expected=createHmac('sha256',secret).update('studio-google-state:'+payload).digest('base64url');
 if(!equal(signature,expected))return null;
 try{
  const data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
  if(!data||typeof data.sub!=='string'||!data.sub||!Number.isSafeInteger(data.exp)||data.exp<=now||data.exp>now+600000)return null;
  if(!/^[A-Za-z0-9_-]{43}$/.test(data.nonce)||!equal(data.nonce,state))return null;
  if(typeof data.verifier!=='string'||!/^[A-Za-z0-9_-]{64}$/.test(data.verifier))return null;
  return data;
 }catch{return null}
}

export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 res.setHeader('Set-Cookie',COOKIE+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
 const {GOOGLE_CLIENT_ID:id,GOOGLE_CLIENT_SECRET:secret,GOOGLE_REDIRECT_URI:redirect}=process.env;
 if(!id||!secret||!redirect)return res.status(503).json({error:'Google connection unavailable'});
 const cookies=(typeof req.headers.cookie==='string'?req.headers.cookie:'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+'='));
 const {state,code,error}=req.query||{};
 const pending=verifyState(cookies.length===1?cookies[0].slice(COOKIE.length+1):null,state,secret);
 if(!pending)return res.status(400).json({error:'Invalid or expired Google authorization'});
 if(error!==undefined)return res.status(400).json({error:error==='access_denied'?'Google authorization denied':'Google authorization failed'});
 if(typeof code!=='string'||!code||code.length>4096)return res.status(400).json({error:'Invalid authorization code'});
 try{
  const response=await fetch('https://oauth2.googleapis.com/token',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},
   body:new URLSearchParams({client_id:id,client_secret:secret,redirect_uri:redirect,grant_type:'authorization_code',code,code_verifier:pending.verifier})
  });
  if(!response.ok)return res.status(502).json({error:'Google token exchange failed'});
  const tokens=await response.json();
  if(typeof tokens.access_token!=='string'||!tokens.access_token||typeof tokens.refresh_token!=='string'||!tokens.refresh_token||typeof tokens.token_type!=='string'||tokens.token_type.toLowerCase()!=='bearer'||!Number.isFinite(tokens.expires_in)||tokens.expires_in<=0||typeof tokens.scope!=='string'||!tokens.scope.split(/\s+/).includes(scope))return res.status(502).json({error:'Google returned incomplete authorization'});
  const saved=await persistTokens({userId:pending.sub,accessToken:tokens.access_token,refreshToken:tokens.refresh_token,expiresAt:Date.now()+tokens.expires_in*1000,scope:tokens.scope});
  if(saved!==true)return res.status(503).json({error:'Google connection is not enabled yet'});
  return res.status(200).json({connected:true});
 }catch{return res.status(502).json({error:'Unable to complete Google authorization'})}
}
