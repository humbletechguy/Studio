import {getGoogleAccessToken,GoogleReconnectRequired} from '../../lib/google-refresh.js';
import {URL as BASE,KEY} from '../../config.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET')return res.status(405).end();
 const auth=req.headers.authorization;
 if(!auth?.startsWith('Bearer '))return res.status(401).end();
 try{
 const user=await fetch(BASE+'/auth/v1/user',{headers:{apikey:KEY,Authorization:auth},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!user.ok)return res.status(401).end();
 const {id}=await user.json();
 const service=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const key=process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
 if(!service||!key||!process.env.GOOGLE_CLIENT_ID||!process.env.GOOGLE_CLIENT_SECRET||!process.env.GOOGLE_REDIRECT_URI)return res.json({available:false,connected:false,reason:'missing_configuration'});
 if(!/^[A-Za-z0-9_-]{43}$/.test(key))return res.json({available:false,connected:false,reason:'invalid_encryption_key'});
 const r=await fetch(BASE+'/rest/v1/studio_google_credentials?'+new URLSearchParams({user_id:'eq.'+id,select:'user_id'}),{headers:{apikey:service,Authorization:'Bearer '+service},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)return res.json({available:false,connected:false,reason:r.status===401||r.status===403?'database_authorization':'database_unavailable'});
 const rows=await r.json();
 if(rows.length!==1)return res.json({available:true,connected:false});
 try{await getGoogleAccessToken(id);return res.json({available:true,connected:true})}
 catch(err){if(err instanceof GoogleReconnectRequired)return res.json({available:true,connected:false,reason:'reconnect_required'});throw err}
 }catch{return res.status(503).json({available:false,connected:false})}
}
