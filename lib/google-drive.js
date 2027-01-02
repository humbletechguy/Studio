import {getGoogleAccessToken} from './google-refresh.js';
const base='https://www.googleapis.com/drive/v3';
const folderCache=new Map();
const folderType='application/vnd.google-apps.folder';
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
const escapeQuery=v=>v.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
const nameOf=v=>String(v||'Untitled').replace(/[\x00-\x1f]/g,'').slice(0,180)||'Untitled';
// Internal server helpers only. Authorize song membership and storage owner before calling.
export async function driveForOwner(ownerId){
 const token=await getGoogleAccessToken(ownerId);
 async function request(url,options={}){
  const r=await fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw new Error('Google Drive request failed: '+r.status);
  return r;
 }
 async function folder(parent,key,name){
  if(parent!=='root'&&!safeId(parent))throw new Error('Invalid parent');
  if(!safeId(key))throw new Error('Invalid folder key');
  const cacheKey=ownerId+'|'+parent+'|'+key,cached=folderCache.get(cacheKey);if(cached&&cached.until>Date.now())return cached.id;
  const remember=id=>{if(folderCache.size>=256)folderCache.delete(folderCache.keys().next().value);folderCache.set(cacheKey,{id,until:Date.now()+60000});return id};
  const q="trashed = false and mimeType = '"+folderType+"' and '"+escapeQuery(parent)+"' in parents and appProperties has { key='studioKey' and value='"+escapeQuery(key)+"' }";
  const params=new URLSearchParams({q,fields:'files(id,name),nextPageToken',pageSize:'100',orderBy:'createdTime'});
  const found=await (await request(base+'/files?'+params)).json();
  if(found.files?.length){if(!safeId(found.files[0].id))throw new Error('Invalid Drive folder');return remember(found.files[0].id)}
  const created=await (await request(base+'/files?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:nameOf(name),mimeType:folderType,parents:[parent],appProperties:{studioKey:key}})})).json();
  if(!safeId(created.id))throw new Error('Invalid Drive folder');
  return remember(created.id);
 }
 async function songFolders(songId,title){
  if(!safeId(songId))throw new Error('Invalid song');
  const root=await folder('root','studio-root','The Studio');
  const songs=await folder(root,'songs','Songs');
  const song=await folder(songs,'song-'+songId,title);
  const [recordings,mixes]=await Promise.all([folder(song,'recordings','Recordings'),folder(song,'mixes','Mixes')]);
  return {root,song,recordings,mixes};
 }
 async function beginUpload({parent,name,mimeType,size,recordingId}){
  if(!safeId(parent)||!safeId(recordingId)||!Number.isSafeInteger(size)||size<=0||typeof mimeType!=='string'||!/^audio\/[a-zA-Z0-9.+-]+$/.test(mimeType))throw new Error('Invalid upload');
  const r=await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,md5Checksum',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':mimeType,'X-Upload-Content-Length':String(size)},body:JSON.stringify({name:nameOf(name),parents:[parent],mimeType,appProperties:{studioRecordingId:recordingId}})});
  const location=r.headers.get('location');
  const u=new URL(location||'https://invalid.invalid');
  if(u.protocol!=='https:'||u.hostname!=='www.googleapis.com'||!u.pathname.startsWith('/upload/drive/'))throw new Error('Invalid upload session');
  // Session URL is a credential: keep server-side and never log it.
  return location;
 }
 async function metadata(fileId){
  if(!safeId(fileId))throw new Error('Invalid file');
  return (await request(base+'/files/'+fileId+'?fields=id,size,md5Checksum,trashed,parents,appProperties')).json();
 }
 async function findRecording(parent,recordingId){
  if(!safeId(parent)||!safeId(recordingId))throw Error('Invalid recording lookup');
  const q="trashed = false and '"+escapeQuery(parent)+"' in parents and appProperties has { key='studioRecordingId' and value='"+escapeQuery(recordingId)+"' }";
  const result=await (await request(base+'/files?'+new URLSearchParams({q,fields:'files(id),nextPageToken',pageSize:'2'}))).json();
  if(result.nextPageToken||result.files?.length>1)throw Error('Multiple matching Drive recordings');
  return result.files?.[0]?.id||null;
 }
 return {songFolders,beginUpload,metadata,findRecording};
}
