import {URL as BASE} from '../../config.js';
import {authorizeSong,SongAccessError} from '../../lib/google-song-access.js';
import {prepareRecording,verifyRecording} from '../../lib/google-recording-store.js';
import {driveForOwner} from '../../lib/google-drive.js';
import {getGoogleAccessToken,GoogleReconnectRequired} from '../../lib/google-refresh.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 const auth=req.headers.authorization;
 try{
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!service)return res.status(503).json({error:'Drive storage unavailable'});
  async function db(params,method='GET',body){
   const r=await fetch(BASE+'/rest/v1/studio_drive_recordings?'+new URLSearchParams(params),{method,headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw new Error('Manifest request failed');
   return r.json();
  }
  if(req.method==='GET'){
   const access=await authorizeSong(auth,req.query.songId);
   const rows=await db({song_id:'eq.'+access.songId,status:'eq.verified',select:'id,song_id,uploader_id,contributor_id,storage_owner_id,name,mime_type,size_bytes,created_at',order:'created_at.asc'});
   return res.status(200).json({recordings:rows});
  }
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'Method not allowed'})}
  const b=typeof req.body==='string'?JSON.parse(req.body):req.body||{};
  if(b.action==='trash'){
   const access=await authorizeSong(auth,b.songId);
   if(!uuid(b.recordingId))return res.status(400).json({error:'Invalid recording'});
   const rows=await db({id:'eq.'+b.recordingId,song_id:'eq.'+access.songId,uploader_id:'eq.'+access.uploaderId,storage_owner_id:'eq.'+access.uploaderId,status:'in.(verified,failed)'});
   if(rows.length!==1)return res.status(404).json({error:'Owned recording not found'});
   const m=rows[0];if(!m.drive_file_id||!m.verified_at)return res.status(404).json({error:'Recording not found'});
   if(m.status==='failed')return res.json({trashed:true});
   const token=await getGoogleAccessToken(access.uploaderId);
   const response=await fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(m.drive_file_id)+'?fields=id,trashed',{method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({trashed:true}),redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!response.ok)return res.status(502).json({error:'Google Drive trash failed'});
   const file=await response.json();
   if(file.id!==m.drive_file_id||file.trashed!==true)throw Error('Trash not confirmed');
   const saved=await db({id:'eq.'+m.id,storage_owner_id:'eq.'+access.uploaderId,status:'eq.verified'},'PATCH',{status:'failed'});
   if(saved.length!==1)throw Error('Trash manifest update failed');
   return res.json({trashed:true});
  }
  if(b.action==='prepare'){
   const m=await prepareRecording(auth,b);
   const rows=await db({},'POST',{id:m.recordingId,song_id:m.songId,uploader_id:m.uploaderId,contributor_id:m.contributorId,storage_owner_id:m.storageOwnerId,name:m.name,mime_type:m.mimeType,size_bytes:m.size,parent_id:m.parent});
   if(rows.length!==1||rows[0].id!==m.recordingId)throw new Error('Manifest creation failed');
   // A resumable session is a narrowly scoped upload capability. Return only to its authenticated uploader.
   return res.status(201).json({recordingId:m.recordingId,uploadUrl:m.session});
  }
  if(b.action==='chunk'){
   const access=await authorizeSong(auth,b.songId);
   if(!uuid(b.recordingId)||typeof b.session!=='string'||(!b.probe&&(typeof b.bytes!=='string'||b.bytes.length>2800000)))return res.status(400).json({error:'Invalid chunk'});
   const rows=await db({id:'eq.'+b.recordingId,song_id:'eq.'+access.songId,uploader_id:'eq.'+access.uploaderId,status:'eq.pending'});
   if(rows.length!==1)return res.status(404).json({error:'Recording not found'});
   const m=rows[0],u=new URL(b.session),bytes=b.probe?Buffer.alloc(0):Buffer.from(b.bytes,'base64'),offset=b.offset;
   if(u.protocol!=='https:'||u.hostname!=='www.googleapis.com'||u.port||u.username||u.password||u.pathname!=='/upload/drive/v3/files'||!u.searchParams.get('upload_id')||(!b.probe&&(!Number.isSafeInteger(offset)||offset<0||!bytes.length||bytes.length>2097152||offset+bytes.length>Number(m.size_bytes))))return res.status(400).json({error:'Invalid upload range'});
   const response=await fetch(u,{method:'PUT',headers:{'Content-Type':m.mime_type,'Content-Range':b.probe?'bytes */'+m.size_bytes:'bytes '+offset+'-'+(offset+bytes.length-1)+'/'+m.size_bytes},body:bytes,redirect:'manual',signal:AbortSignal.timeout(25000)});
   if(response.status===308)return res.json({range:response.headers.get('range'),complete:false});
   if(response.status===404||response.status===410){
    const drive=await driveForOwner(m.storage_owner_id);const fileId=await drive.findRecording(m.parent_id,m.id);
    if(fileId)return res.json({complete:true,fileId});
    return res.status(410).json({error:'Drive upload session expired',code:'upload_expired'});
   }
   if(!response.ok)return res.status(502).json({error:'Drive transfer failed',status:response.status});
   const file=await response.json();return res.json({complete:true,fileId:file.id});
  }
  if(b.action==='verify'){
   const access=await authorizeSong(auth,b.songId);
   if(!uuid(b.recordingId)||typeof b.fileId!=='string')return res.status(400).json({error:'Invalid recording'});
   const rows=await db({id:'eq.'+b.recordingId,song_id:'eq.'+access.songId,uploader_id:'eq.'+access.uploaderId});
   if(rows.length!==1)return res.status(404).json({error:'Recording not found'});
   const m=rows[0];
   if(m.status==='verified')return res.status(200).json({recordingId:m.id,verified:true});
   const verified=await verifyRecording(auth,{recordingId:m.id,songId:m.song_id,uploaderId:m.uploader_id,storageOwnerId:m.storage_owner_id,parent:m.parent_id,size:m.size_bytes},b.fileId);
   const saved=await db({id:'eq.'+m.id,uploader_id:'eq.'+access.uploaderId,status:'eq.pending'},'PATCH',{drive_file_id:verified.fileId,checksum:verified.checksum,status:'verified',verified_at:new Date().toISOString()});
   if(saved.length!==1)throw new Error('Manifest verification failed');
   return res.status(200).json({recordingId:m.id,verified:true});
  }
  return res.status(400).json({error:'Invalid action'});
 }catch(e){
  if(e instanceof GoogleReconnectRequired)return res.status(409).json({error:'Reconnect Google Drive to save recordings',code:'google_reconnect_required'});
  console.warn('Studio recording operation failed',e instanceof SongAccessError?'authorization':e.name);
  return res.status(e instanceof SongAccessError?e.status:500).json({error:'Recording operation failed'})
 }
}
