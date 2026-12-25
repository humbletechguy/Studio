// Keep existing Studio storage as the primary copy until Drive verification succeeds.
export async function uploadDriveRecording({token,songId,contributorId,file,onProgress=()=>{}}){
 const mimeType=file.type.split(';')[0]||({'wav':'audio/wav','mp3':'audio/mpeg','m4a':'audio/mp4','aiff':'audio/aiff','flac':'audio/flac','ogg':'audio/ogg','webm':'audio/webm'}[file.name.split('.').pop().toLowerCase()]);
 if(!mimeType?.startsWith('audio/')||!file.size)throw new Error('Unsupported audio file');
 async function api(body){
  const r=await fetch('/api/google/recordings',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  if(!r.ok)throw new Error('Drive recording request failed ('+r.status+')');
  return r.json();
 }
 const prepared=await api({action:'prepare',songId,contributorId,name:file.name,mimeType,size:file.size});
 const url=new URL(prepared.uploadUrl);
 if(url.protocol!=='https:'||url.hostname!=='www.googleapis.com'||!url.pathname.startsWith('/upload/drive/'))throw new Error('Invalid upload destination');
 const chunkSize=2*1024*1024;
 let offset=0,final;
 while(offset<file.size){
  const end=Math.min(offset+chunkSize,file.size);
  const bytes=new Uint8Array(await file.slice(offset,end).arrayBuffer());
  let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  const result=await api({action:'chunk',songId,recordingId:prepared.recordingId,session:prepared.uploadUrl,offset,bytes:btoa(binary)});
  if(!result.complete){
   const match=/^bytes=0-(\d+)$/.exec(result.range||'');
   const next=match?Number(match[1])+1:0;
   if(next<=offset||next>end)throw Error('Drive upload interrupted');
   offset=next;onProgress(offset/file.size);continue;
  }
  final=result.fileId;offset=end;onProgress(offset/file.size);
  if(offset!==file.size)throw Error('Drive upload completed unexpectedly');
 }
 if(!final)throw Error('Drive did not confirm upload');
 return api({action:'verify',songId,recordingId:prepared.recordingId,fileId:final});
}
