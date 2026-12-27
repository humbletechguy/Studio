import {URL as BASE,KEY} from '../config.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 const {username,password}=req.body||{};
 if(typeof username!=='string'||typeof password!=='string'||!password)return res.status(401).json({error:'Invalid username or password.'});
 const email=new Map([['sean','s.aylward12@gmail.com'],['murray','murraychi@gmail.com'],['tyler','tyler@studio.invalid'],['marcel','marcel@studio.invalid'],['alex','alex@studio.invalid']]).get(username.trim().toLowerCase());
 if(!email)return res.status(401).json({error:'Invalid username or password.'});
 try{
 const r=await fetch(BASE+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password})});
 const a=await r.json();
 if(!r.ok)return res.status(r.status===429?429:401).json({error:r.status===429?'Too many attempts. Try again later.':'Invalid username or password.'});
 return res.status(200).json(a);
 }catch{return res.status(502).json({error:'Authentication service unavailable. Try again.'})}
}
