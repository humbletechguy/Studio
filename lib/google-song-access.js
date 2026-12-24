import {URL as BASE,KEY} from '../config.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export class SongAccessError extends Error {
 constructor(status){super('Song access denied');this.status=status}
}
export async function authorizeSong(auth,songId,contributorId){
 if(typeof auth!=='string'||!auth.startsWith('Bearer '))throw new SongAccessError(401);
 if(!uuid(songId)||(contributorId!==undefined&&!uuid(contributorId)))throw new SongAccessError(400);
 const request=(url,headers)=>fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
 const session=await request(BASE+'/auth/v1/user',{apikey:KEY,Authorization:auth});
 if(!session.ok)throw new SongAccessError(401);
 const user=await session.json();
 if(!uuid(user.id))throw new SongAccessError(401);
 const service=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!service)throw new SongAccessError(503);
 const headers={apikey:service,Authorization:'Bearer '+service,Accept:'application/json'};
 async function rows(table,params){
  const r=await request(BASE+'/rest/v1/'+table+'?'+new URLSearchParams(params),headers);
  if(!r.ok)throw new SongAccessError(503);
  const data=await r.json();
  if(!Array.isArray(data))throw new SongAccessError(503);
  return data;
 }
 const songs=await rows('studio_records',{id:'eq.'+songId,kind:'eq.song',select:'id,owner,title'});
 if(songs.length!==1)throw new SongAccessError(404);
 const song=songs[0];
 const shares=await rows('studio_song_shares',{song_id:'eq.'+songId,owner_id:'eq.'+song.owner,select:'collaborator_id'});
 const members=new Set([song.owner,...shares.map(s=>s.collaborator_id)].map(v=>v.toLowerCase()));
 if(!members.has(user.id.toLowerCase()))throw new SongAccessError(404);
 const contributor=contributorId??user.id;
 if(!members.has(contributor.toLowerCase()))throw new SongAccessError(403);
 return {songId:song.id,title:song.title,songOwnerId:song.owner,uploaderId:user.id,storageOwnerId:user.id,contributorId:contributor};
}
