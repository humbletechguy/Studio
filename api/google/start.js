import {randomBytes,createHash,createHmac} from 'node:crypto';
import {URL as BASE,KEY} from '../../config.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 const {GOOGLE_CLIENT_ID:id,GOOGLE_CLIENT_SECRET:secret,GOOGLE_REDIRECT_URI:redirect}=process.env;
 if(!id||!secret||!redirect)return res.status(503).json({error:'Google connection unavailable'});
 const token=req.headers.authorization;
 if(typeof token!=='string'||!token.startsWith('Bearer '))return res.status(401).json({error:'Sign in first'});
 try{
  const check=await fetch(BASE+'/auth/v1/user',{headers:{apikey:KEY,Authorization:token}});
  if(!check.ok)return res.status(401).json({error:'Sign in again'});
  const user=await check.json();
  if(!user.id)return res.status(401).json({error:'Sign in again'});
  const nonce=randomBytes(32).toString('base64url');
  const verifier=randomBytes(48).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const payload=Buffer.from(JSON.stringify({sub:user.id,nonce,verifier,exp:Date.now()+600000})).toString('base64url');
  const signature=createHmac('sha256',secret).update('studio-google-state:'+payload).digest('base64url');
  res.setHeader('Set-Cookie','__Host-studio_google='+payload+'.'+signature+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600');
  const params=new URLSearchParams({client_id:id,redirect_uri:redirect,response_type:'code',scope:'https://www.googleapis.com/auth/drive.file',access_type:'offline',prompt:'consent',state:nonce,code_challenge:challenge,code_challenge_method:'S256'});
  return res.status(200).json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
 }catch{return res.status(502).json({error:'Unable to start Google connection'})}
}
