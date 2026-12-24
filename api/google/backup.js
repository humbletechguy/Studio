import {authorizeSong} from '../../lib/google-song-access.js';
import {driveForOwner} from '../../lib/google-drive.js';
import {getGoogleAccessToken} from '../../lib/google-refresh.js';
import {URL as BASE} from '../../config.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).end();
 try{
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
  const access=await authorizeSong(req.headers.authorization,body?.songId);
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r=await fetch(BASE+'/rest/v1/studio_records?'+new URLSearchParams({id:'eq.'+access.songId,select:'id,title,data,updated_at'}),{headers:{apikey:service,Authorization:'Bearer '+service},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Song unavailable');
  const [song]=await r.json();if(!song)throw Error('Song unavailable');
  const data=song.data||{};
  const snapshot={id:song.id,title:song.title,updatedAt:song.updated_at};
  for(const k of ['lyrics','freeformLyrics','lyricSections','chords','notes','arrangement','tempo','key','writers'])if(data[k]!==undefined)snapshot[k]=data[k];
  const drive=await driveForOwner(access.storageOwnerId);
  const folders=await drive.songFolders(access.songId,access.title);
  const token=await getGoogleAccessToken(access.storageOwnerId);
  const headers={Authorization:'Bearer '+token};
  const q="trashed = false and '"+folders.song+"' in parents and appProperties has { key='studioBackup' and value='writing' }";
  const found=await fetch('https://www.googleapis.com/drive/v3/files?'+new URLSearchParams({q,fields:'files(id)',orderBy:'createdTime'}),{headers,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!found.ok)throw Error('Drive unavailable');
  const file=(await found.json()).files?.[0];
  const boundary='studio_backup_'+crypto.randomUUID();
  const metadata={name:'Songwriting.json',mimeType:'application/json',appProperties:{studioBackup:'writing'},...(!file?{parents:[folders.song]}:{})};
  if(file&&!/^[A-Za-z0-9_-]+$/.test(file.id))throw Error('Invalid file');
  const payload='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify(snapshot,null,2)+'\r\n--'+boundary+'--\r\n';
  const saved=await fetch('https://www.googleapis.com/upload/drive/v3/files'+(file?'/'+file.id:'')+'?uploadType=multipart&fields=id',{method:file?'PATCH':'POST',headers:{...headers,'Content-Type':'multipart/related; boundary='+boundary},body:payload,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!saved.ok)throw Error('Backup failed');
  return res.json({saved:true});
 }catch(err){return res.status(err.status||503).json({error:'Songwriting backup unavailable'})}
}
