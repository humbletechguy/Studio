import {URL as BASE} from '../../config.js';
import {authorizeSong,SongAccessError} from '../../lib/google-song-access.js';
import {getGoogleAccessToken} from '../../lib/google-refresh.js';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET')return res.status(405).end();
 try{
  const access=await authorizeSong(req.headers.authorization,req.query.songId);
  const id=req.query.recordingId;
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))return res.status(400).end();
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r=await fetch(BASE+'/rest/v1/studio_drive_recordings?'+new URLSearchParams({id:'eq.'+id,song_id:'eq.'+access.songId,status:'eq.verified',select:'drive_file_id,storage_owner_id,name,mime_type,size_bytes'}),{headers:{apikey:service,Authorization:'Bearer '+service},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Manifest unavailable');
  const [file]=await r.json();
  if(!file||!/^[A-Za-z0-9_-]+$/.test(file.drive_file_id))return res.status(404).end();
  const token=await getGoogleAccessToken(file.storage_owner_id);
  const headers={Authorization:'Bearer '+token};
  const range=req.headers.range;
  if(range!==undefined){if(typeof range!=='string'||!/^bytes=(?:[0-9]+-[0-9]*|-[0-9]+)$/.test(range))return res.status(416).end();headers.Range=range}
  let upstream=await fetch('https://www.googleapis.com/drive/v3/files/'+file.drive_file_id+'?alt=media',{headers,redirect:'manual',signal:AbortSignal.timeout(120000)});
  for(let hop=0;hop<3&&[301,302,303,307,308].includes(upstream.status);hop++){
   const location=upstream.headers.get('location');if(!location)throw Error('Missing audio redirect');
   const url=new URL(location);if(url.protocol!=='https:'||url.username||url.password||url.port||!(url.hostname==='googleapis.com'||url.hostname.endsWith('.googleapis.com')||url.hostname.endsWith('.googleusercontent.com')))throw Error('Invalid audio redirect');
   upstream=await fetch(url,{headers:range?{Range:range}:{},redirect:'manual',signal:AbortSignal.timeout(120000)});
  }
  if(!upstream.ok){if(upstream.status===416)return res.status(416).end();throw Error('Audio unavailable')}
  res.status(upstream.status);
  res.setHeader('Content-Type',/^audio\/[a-zA-Z0-9.+-]+$/.test(file.mime_type)?file.mime_type:'application/octet-stream');
  res.setHeader('Content-Disposition',(req.query.download==='1'?'attachment':'inline')+"; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)));
  for(const h of ['content-length','content-range','accept-ranges']){const v=upstream.headers.get(h);if(v)res.setHeader(h,v)}
  if(Number(file.size_bytes)<=3*1024*1024&&!range){const bytes=Buffer.from(await upstream.arrayBuffer());if(bytes.length!==Number(file.size_bytes))throw Error('Incomplete audio');return res.end(bytes)}
  await pipeline(Readable.fromWeb(upstream.body),res);
 }catch(e){console.warn('Studio audio retrieval failed',e instanceof SongAccessError?'authorization':e.name);if(res.headersSent){res.destroy();return}return res.status(e instanceof SongAccessError?e.status:503).end()}
}
